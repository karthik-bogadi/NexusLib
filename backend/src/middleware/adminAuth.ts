import crypto from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type { NextFunction, Request, Response } from "express";
import { prisma as defaultPrisma } from "../lib/prisma.js";
import { AppError } from "../utils/errors.js";
import { verifyAuthToken } from "../utils/jwt.js";
import { extractBearerToken } from "./authMiddleware.js";

function safeCompare(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function extractPresentedKey(req: Request): string | null {
  const headerKey = req.header("x-admin-key");
  if (headerKey && headerKey.trim().length > 0) {
    return headerKey.trim();
  }
  const authHeader = req.header("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    return token.length > 0 ? token : null;
  }
  return null;
}

export function createCatalogueAdminMiddleware(db: PrismaClient = defaultPrisma) {
  return async (
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    // 1. Prefer JWT authentication for logged-in ADMIN users
    const bearer = extractBearerToken(req);
    if (bearer) {
      try {
        const claims = verifyAuthToken(bearer);
        const user = await db.user.findUnique({
          where: { id: claims.sub },
          select: { id: true, role: true, isActive: true },
        });
        if (!user || !user.isActive) {
          next(
            new AppError(
              401,
              "UNAUTHORIZED_ADMIN",
              "Valid active administrator account is required."
            )
          );
          return;
        }
        if (user.role !== "ADMIN") {
          next(
            new AppError(
              403,
              "FORBIDDEN",
              "Only library administrators can modify the book catalogue."
            )
          );
          return;
        }
        next();
        return;
      } catch (err) {
        // Fall through to ADMIN_API_KEY check only if Bearer wasn't a JWT and ADMIN_API_KEY is set
        if (!process.env.ADMIN_API_KEY?.trim()) {
          next(err);
          return;
        }
      }
    }

    // 2. Fallback to ADMIN_API_KEY if configured
    const configuredAdminKey = process.env.ADMIN_API_KEY?.trim();
    if (configuredAdminKey && configuredAdminKey.length > 0) {
      const presented = extractPresentedKey(req);
      if (!presented || !safeCompare(presented, configuredAdminKey)) {
        next(
          new AppError(
            401,
            "UNAUTHORIZED_ADMIN",
            "Valid administrative credentials are required to manage the catalogue."
          )
        );
        return;
      }
      next();
      return;
    }

    if (process.env.NODE_ENV === "production") {
      next(
        new AppError(
          401,
          "UNAUTHORIZED_ADMIN",
          "Administrator login or ADMIN_API_KEY is required."
        )
      );
      return;
    }

    // 3. Preserve development/test header compatibility when ADMIN_API_KEY is unset
    const roleHeader = req.header("x-admin-role")?.trim().toLowerCase();
    if (roleHeader !== "admin" && roleHeader !== "librarian") {
      next(
        new AppError(
          401,
          "UNAUTHORIZED_ADMIN",
          "Administrative authorization required. Sign in as an Admin or provide x-admin-key."
        )
      );
      return;
    }

    next();
  };
}

export const requireCatalogueAdmin = createCatalogueAdminMiddleware();
