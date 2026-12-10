import type { CopyStatus, UserRole } from "@prisma/client";
import type { LoginUserInput, RegisterUserInput } from "../types/auth.js";
import { AppError } from "./errors.js";
import { sanitizeText } from "./validation.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseResearchInterestsInput(raw: unknown): string[] {
  const items: string[] = [];
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry === "string") {
        items.push(...entry.split(/[,;\n]+/));
      }
    }
  } else if (typeof raw === "string") {
    items.push(...raw.split(/[,;\n]+/));
  } else if (raw !== undefined && raw !== null) {
    throw new AppError(
      400,
      "INVALID_RESEARCH_INTERESTS",
      "Research interests must be a comma-separated string or array of topics."
    );
  }

  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const item of items) {
    const cleaned = sanitizeText(item).slice(0, 60).trim();
    if (cleaned.length < 2) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(cleaned);
    if (normalized.length >= 20) break;
  }
  return normalized;
}

export function validateUpdateResearchInterestsPayload(body: unknown): {
  researchInterests: string[];
  designation?: string | null;
} {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new AppError(400, "INVALID_REQUEST", "Request body must be a JSON object.");
  }
  const data = body as Record<string, unknown>;
  const researchInterests = parseResearchInterestsInput(data.researchInterests);
  const designation =
    data.designation !== undefined
      ? typeof data.designation === "string" && sanitizeText(data.designation).trim().length > 0
        ? sanitizeText(data.designation).slice(0, 100).trim()
        : null
      : undefined;

  return {
    researchInterests,
    ...(designation !== undefined ? { designation } : {}),
  };
}

export function validateRegisterPayload(body: unknown): RegisterUserInput {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new AppError(400, "INVALID_REQUEST", "Request body must be a JSON object.");
  }
  const data = body as Record<string, unknown>;

  const name = typeof data.name === "string" ? sanitizeText(data.name) : "";
  if (name.length < 2 || name.length > 120) {
    throw new AppError(400, "INVALID_NAME", "Name must be between 2 and 120 characters.");
  }

  const email =
    typeof data.email === "string" ? sanitizeText(data.email).toLowerCase() : "";
  if (!EMAIL_REGEX.test(email) || email.length > 180) {
    throw new AppError(400, "INVALID_EMAIL", "Please provide a valid email address.");
  }

  const password = typeof data.password === "string" ? data.password : "";
  if (password.length < 8 || password.length > 128) {
    throw new AppError(
      400,
      "INVALID_PASSWORD",
      "Password must be between 8 and 128 characters."
    );
  }

  const rawRole =
    typeof data.role === "string" ? data.role.trim().toUpperCase() : "STUDENT";
  if (rawRole === "ADMIN") {
    throw new AppError(
      403,
      "ADMIN_REGISTRATION_FORBIDDEN",
      "Administrator accounts cannot be created via public registration."
    );
  }
  if (rawRole !== "STUDENT" && rawRole !== "FACULTY") {
    throw new AppError(
      400,
      "INVALID_ROLE",
      "Role must be either STUDENT or FACULTY."
    );
  }

  const memberId =
    typeof data.memberId === "string" && sanitizeText(data.memberId).length > 0
      ? sanitizeText(data.memberId).slice(0, 60)
      : null;

  const department =
    typeof data.department === "string" && sanitizeText(data.department).length > 0
      ? sanitizeText(data.department).slice(0, 120)
      : null;

  const designation =
    typeof data.designation === "string" && sanitizeText(data.designation).length > 0
      ? sanitizeText(data.designation).slice(0, 100)
      : null;

  const researchInterests =
    rawRole === "FACULTY"
      ? parseResearchInterestsInput(data.researchInterests)
      : [];

  return {
    name,
    email,
    password,
    role: rawRole as UserRole,
    memberId,
    department,
    designation,
    researchInterests,
  };
}

export function validateLoginPayload(body: unknown): LoginUserInput {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new AppError(400, "INVALID_REQUEST", "Request body must be a JSON object.");
  }
  const data = body as Record<string, unknown>;

  const email =
    typeof data.email === "string" ? sanitizeText(data.email).toLowerCase() : "";
  if (!EMAIL_REGEX.test(email)) {
    throw new AppError(400, "INVALID_EMAIL", "Valid email is required.");
  }

  const password = typeof data.password === "string" ? data.password : "";
  if (password.length === 0 || password.length > 128) {
    throw new AppError(400, "INVALID_PASSWORD", "Password is required.");
  }

  return { email, password };
}

export function validateRegisterCopiesPayload(body: unknown): {
  quantity: number;
  condition: string | null;
  notes: string | null;
} {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { quantity: 1, condition: "Good", notes: null };
  }
  const data = body as Record<string, unknown>;
  const rawQty = data.quantity ?? 1;
  const quantity = Number(rawQty);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 25) {
    throw new AppError(
      400,
      "INVALID_QUANTITY",
      "Quantity must be an integer between 1 and 25."
    );
  }

  const condition =
    typeof data.condition === "string" && sanitizeText(data.condition).length > 0
      ? sanitizeText(data.condition).slice(0, 80)
      : "Good";

  const notes =
    typeof data.notes === "string" && sanitizeText(data.notes).length > 0
      ? sanitizeText(data.notes).slice(0, 240)
      : null;

  return { quantity, condition, notes };
}

export function validateUpdateCopyPayload(body: unknown): {
  status?: CopyStatus;
  condition?: string | null;
  notes?: string | null;
} {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new AppError(400, "INVALID_REQUEST", "Request body must be a JSON object.");
  }
  const data = body as Record<string, unknown>;
  const result: {
    status?: CopyStatus;
    condition?: string | null;
    notes?: string | null;
  } = {};

  if (data.status !== undefined) {
    const raw = typeof data.status === "string" ? data.status.trim().toUpperCase() : "";
    if (
      raw !== "AVAILABLE" &&
      raw !== "LOST" &&
      raw !== "MAINTENANCE"
    ) {
      throw new AppError(
        400,
        "INVALID_COPY_STATUS",
        "Copy status can only be set to AVAILABLE, LOST, or MAINTENANCE."
      );
    }
    result.status = raw as CopyStatus;
  }

  if (data.condition !== undefined) {
    result.condition =
      typeof data.condition === "string" && sanitizeText(data.condition).length > 0
        ? sanitizeText(data.condition).slice(0, 80)
        : null;
  }

  if (data.notes !== undefined) {
    result.notes =
      typeof data.notes === "string" && sanitizeText(data.notes).length > 0
        ? sanitizeText(data.notes).slice(0, 240)
        : null;
  }

  if (
    result.status === undefined &&
    result.condition === undefined &&
    result.notes === undefined
  ) {
    throw new AppError(400, "EMPTY_UPDATE", "At least one field to update is required.");
  }

  return result;
}

export function validatePolicyUpdatePayload(body: unknown): {
  loanDurationDays: number;
  maxActiveLoans: number | null;
} {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new AppError(400, "INVALID_REQUEST", "Request body must be a JSON object.");
  }
  const data = body as Record<string, unknown>;
  const loanDurationDays = Number(data.loanDurationDays);
  if (
    !Number.isInteger(loanDurationDays) ||
    loanDurationDays < 1 ||
    loanDurationDays > 365
  ) {
    throw new AppError(
      400,
      "INVALID_POLICY",
      "loanDurationDays must be an integer between 1 and 365."
    );
  }

  let maxActiveLoans: number | null = null;
  if (data.maxActiveLoans !== undefined && data.maxActiveLoans !== null && data.maxActiveLoans !== "") {
    const parsedMax = Number(data.maxActiveLoans);
    if (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > 100) {
      throw new AppError(
        400,
        "INVALID_POLICY",
        "maxActiveLoans must be null or an integer between 1 and 100."
      );
    }
    maxActiveLoans = parsedMax;
  }

  return { loanDurationDays, maxActiveLoans };
}
