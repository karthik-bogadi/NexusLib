import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import type { JwtClaims } from "../types/auth.js";
import { AppError } from "./errors.js";

const DEFAULT_TOKEN_EXPIRY = "12h";

export function resolveJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (process.env.NODE_ENV === "production") {
    throw new AppError(
      503,
      "AUTH_UNCONFIGURED",
      "JWT_SECRET must be configured in production."
    );
  }
  const seed = process.env.DATABASE_URL?.trim() || "nexuslib-local-dev-key";
  return crypto.createHmac("sha256", seed).update("nexuslib-jwt-v1").digest("hex");
}

export function signAuthToken(claims: JwtClaims): string {
  const secret = resolveJwtSecret();
  return jwt.sign(
    {
      role: claims.role,
      email: claims.email,
    },
    secret,
    {
      subject: claims.sub,
      expiresIn: DEFAULT_TOKEN_EXPIRY,
      issuer: "nexuslib-api",
    }
  );
}

export function verifyAuthToken(token: string): JwtClaims {
  const secret = resolveJwtSecret();
  try {
    const decoded = jwt.verify(token, secret, {
      issuer: "nexuslib-api",
    });
    if (
      typeof decoded !== "object" ||
      decoded === null ||
      typeof decoded.sub !== "string" ||
      typeof decoded.role !== "string" ||
      typeof decoded.email !== "string"
    ) {
      throw new AppError(401, "INVALID_TOKEN", "Authentication token is invalid.");
    }
    return {
      sub: decoded.sub,
      role: decoded.role as JwtClaims["role"],
      email: decoded.email,
    };
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    throw new AppError(
      401,
      "INVALID_OR_EXPIRED_TOKEN",
      "Authentication session is invalid or has expired. Please sign in again."
    );
  }
}
