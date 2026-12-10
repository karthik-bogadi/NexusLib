import crypto from "node:crypto";
import os from "node:os";
import QRCode from "qrcode";
import { AppError } from "./errors.js";
import { sanitizeText } from "./validation.js";

export function generateSecureQrToken(): string {
  return `nxqr_${crypto.randomBytes(18).toString("base64url")}`;
}

export function generateShelfQrToken(): string {
  return `nxsh_${crypto.randomBytes(18).toString("base64url")}`;
}

export function generateCopyCode(bookTitle: string, sequenceHint: number): string {
  const slug = bookTitle
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 4)
    .toUpperCase()
    .padEnd(4, "X");
  const suffix = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `NX-${slug}-${String(sequenceHint).padStart(2, "0")}-${suffix}`;
}

function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "::1" ||
    lower === "0.0.0.0"
  );
}

function detectLanIpv4(): string | null {
  const interfaces = os.networkInterfaces();
  const candidates: Array<{ name: string; address: string; priority: number }> = [];

  for (const [name, list] of Object.entries(interfaces)) {
    if (!list) continue;
    for (const info of list) {
      if (info.family !== "IPv4" || info.internal) continue;
      let priority = 10;
      if (/wi-fi|wifi|wlan|ethernet|en0|eth0/i.test(name)) {
        priority = 1;
      } else if (info.address.startsWith("192.168.") && !info.address.startsWith("192.168.56.")) {
        priority = 2;
      } else if (info.address.startsWith("10.")) {
        priority = 3;
      }
      candidates.push({ name, address: info.address, priority });
    }
  }

  candidates.sort((a, b) => a.priority - b.priority);
  return candidates[0]?.address ?? null;
}

export function resolvePublicAppBaseUrl(requestOriginOrHost?: {
  originHeader?: string;
  forwardedHost?: string;
  forwardedProto?: string;
  hostHeader?: string;
}): string {
  const configured = (
    process.env.PUBLIC_APP_URL ??
    process.env.FRONTEND_URL ??
    process.env.APP_BASE_URL ??
    ""
  ).trim();

  if (configured) {
    try {
      const parsed = new URL(configured);
      if (!isLocalHostname(parsed.hostname)) {
        return parsed.origin;
      }
    } catch {
      // Ignore malformed configured URL and continue resolution
    }
  }

  let detectedPort = process.env.FRONTEND_PORT?.trim() || "5173";
  let detectedProto = "http";

  if (requestOriginOrHost?.originHeader) {
    try {
      const parsed = new URL(requestOriginOrHost.originHeader);
      if (parsed.port) detectedPort = parsed.port;
      if (parsed.protocol === "https:") detectedProto = "https";
      if (!isLocalHostname(parsed.hostname)) {
        return parsed.origin;
      }
    } catch {
      // Ignore invalid origin header
    }
  }

  const forwardedHost = requestOriginOrHost?.forwardedHost?.split(",")[0]?.trim();
  const candidateHost = forwardedHost || requestOriginOrHost?.hostHeader?.trim();
  if (candidateHost) {
    const proto = requestOriginOrHost?.forwardedProto?.split(",")[0]?.trim() || detectedProto;
    try {
      const parsed = new URL(`${proto}://${candidateHost}`);
      if (parsed.port && parsed.port !== String(process.env.PORT || 5000)) {
        detectedPort = parsed.port;
      }
      if (!isLocalHostname(parsed.hostname)) {
        return parsed.origin;
      }
    } catch {
      // Ignore invalid host header
    }
  }

  const lanIp = detectLanIpv4();
  if (lanIp) {
    return `${detectedProto}://${lanIp}:${detectedPort}`;
  }

  throw new AppError(
    503,
    "PUBLIC_URL_UNCONFIGURED",
    "Unable to resolve an externally reachable URL for QR generation. Set PUBLIC_APP_URL."
  );
}

export function buildBookCopyQrUrl(params: {
  baseUrl: string;
  bookId: string;
  copyId: string;
  qrToken: string;
}): string {
  const url = new URL(params.baseUrl);
  url.pathname = "/";
  url.searchParams.set("bookId", params.bookId);
  url.searchParams.set("copyId", params.copyId);
  url.searchParams.set("qr", params.qrToken);
  return url.toString();
}

export function buildShelfQrUrl(params: {
  baseUrl: string;
  shelfId: string;
  shelfQrToken: string;
}): string {
  const url = new URL(params.baseUrl);
  url.pathname = "/";
  url.searchParams.set("locator", "shelf");
  url.searchParams.set("shelfId", params.shelfId);
  url.searchParams.set("shelfQr", params.shelfQrToken);
  return url.toString();
}

export function extractQrTokenFromInput(rawInput: unknown): string {
  if (typeof rawInput !== "string") {
    throw new AppError(400, "INVALID_QR_CODE", "QR code value is required.");
  }

  const trimmed = sanitizeText(rawInput);
  if (trimmed.length < 8 || trimmed.length > 1024) {
    throw new AppError(400, "INVALID_QR_CODE", "QR code format is invalid.");
  }

  // Support HTTP/HTTPS QR URLs such as https://nexuslib.example/?bookId=...&copyId=...&qr=nxqr_...
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsedUrl = new URL(trimmed);
      const tokenParam =
        parsedUrl.searchParams.get("qr") ??
        parsedUrl.searchParams.get("qrToken") ??
        parsedUrl.searchParams.get("token");
      if (tokenParam && tokenParam.trim().length > 0) {
        return validateQrTokenFormat(tokenParam.trim());
      }
    } catch {
      throw new AppError(400, "INVALID_QR_CODE", "QR code URL is malformed.");
    }
  }

  // Support JSON-encoded QR payloads such as {"qrToken":"nxqr_..."}
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as { qrToken?: unknown };
      if (typeof parsed.qrToken === "string" && parsed.qrToken.trim().length > 0) {
        return validateQrTokenFormat(parsed.qrToken.trim());
      }
    } catch {
      throw new AppError(400, "INVALID_QR_CODE", "QR code JSON payload is malformed.");
    }
  }

  // Support URI format such as nexuslib://copy/nxqr_...
  if (trimmed.startsWith("nexuslib://copy/")) {
    return validateQrTokenFormat(trimmed.slice("nexuslib://copy/".length).trim());
  }

  return validateQrTokenFormat(trimmed);
}

function validateQrTokenFormat(token: string): string {
  if (/^nxsh_[A-Za-z0-9_-]{12,64}$/.test(token)) {
    throw new AppError(
      400,
      "SHELF_QR_NOT_COPY",
      "This is a Digital Shelf QR code, not an individual physical book copy QR label. Use Smart Book Locator to view the shelf, or scan a book copy QR to borrow/return."
    );
  }
  if (!/^nxqr_[A-Za-z0-9_-]{12,64}$/.test(token)) {
    throw new AppError(
      400,
      "INVALID_QR_CODE",
      "Unrecognized NexusLib QR identifier."
    );
  }
  return token;
}

export function extractLocationQrIdentifier(rawInput: unknown): {
  kind: "SHELF" | "COPY";
  token: string;
} {
  if (typeof rawInput !== "string") {
    throw new AppError(400, "INVALID_QR_CODE", "QR code value is required.");
  }
  const trimmed = sanitizeText(rawInput);
  if (trimmed.length < 8 || trimmed.length > 1024) {
    throw new AppError(400, "INVALID_QR_CODE", "QR code format is invalid.");
  }

  let candidate = trimmed;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsedUrl = new URL(trimmed);
      const shelfParam = parsedUrl.searchParams.get("shelfQr")?.trim();
      const copyParam =
        parsedUrl.searchParams.get("qr")?.trim() ??
        parsedUrl.searchParams.get("qrToken")?.trim() ??
        parsedUrl.searchParams.get("token")?.trim();
      candidate = shelfParam || copyParam || trimmed;
    } catch {
      throw new AppError(400, "INVALID_QR_CODE", "QR code URL is malformed.");
    }
  } else if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as { shelfQrToken?: unknown; qrToken?: unknown };
      if (typeof parsed.shelfQrToken === "string" && parsed.shelfQrToken.trim()) {
        candidate = parsed.shelfQrToken.trim();
      } else if (typeof parsed.qrToken === "string" && parsed.qrToken.trim()) {
        candidate = parsed.qrToken.trim();
      }
    } catch {
      throw new AppError(400, "INVALID_QR_CODE", "QR code JSON payload is malformed.");
    }
  } else if (trimmed.startsWith("nexuslib://shelf/")) {
    candidate = trimmed.slice("nexuslib://shelf/".length).trim();
  } else if (trimmed.startsWith("nexuslib://copy/")) {
    candidate = trimmed.slice("nexuslib://copy/".length).trim();
  }

  if (/^nxsh_[A-Za-z0-9_-]{12,64}$/.test(candidate)) {
    return { kind: "SHELF", token: candidate };
  }
  if (/^nxqr_[A-Za-z0-9_-]{12,64}$/.test(candidate)) {
    return { kind: "COPY", token: candidate };
  }

  throw new AppError(
    400,
    "INVALID_QR_CODE",
    "Unrecognized NexusLib Book or Shelf QR identifier."
  );
}

export async function renderQrCodeAssets(qrContent: string): Promise<{
  qrPngDataUrl: string;
  qrSvg: string;
}> {
  const [qrPngDataUrl, qrSvg] = await Promise.all([
    QRCode.toDataURL(qrContent, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 280,
      color: {
        dark: "#0f172a",
        light: "#ffffff",
      },
    }),
    QRCode.toString(qrContent, {
      type: "svg",
      errorCorrectionLevel: "M",
      margin: 2,
    }),
  ]);

  return { qrPngDataUrl, qrSvg };
}
