import type { PrismaClient, UserRole } from "@prisma/client";
import type { NextFunction, Request, Response } from "express";
import { prisma as defaultPrisma } from "../lib/prisma.js";
import type { PublicUser } from "../types/auth.js";
import { AppError } from "../utils/errors.js";
import { verifyAuthToken } from "../utils/jwt.js";

export interface AuthenticatedRequest extends Request {
  user?: PublicUser;
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.header("authorization");
  if (!authHeader || !authHeader.toLowerCase().startsWith("bearer ")) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function createAuthMiddleware(db: PrismaClient = defaultPrisma) {
  const requireAuth = async (
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    const token = extractBearerToken(req);
    if (!token) {
      next(
        new AppError(
          401,
          "AUTH_REQUIRED",
          "Authentication required. Please sign in to continue."
        )
      );
      return;
    }

    const claims = verifyAuthToken(token);
    const user = await db.user.findUnique({
      where: { id: claims.sub },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        memberId: true,
        department: true,
        designation: true,
        researchInterests: true,
        isActive: true,
        createdAt: true,
      },
    });

    if (!user) {
      next(
        new AppError(
          401,
          "USER_NOT_FOUND",
          "Authenticated account no longer exists."
        )
      );
      return;
    }

    if (!user.isActive) {
      next(
        new AppError(
          403,
          "ACCOUNT_DISABLED",
          "Your library account has been deactivated. Contact a librarian."
        )
      );
      return;
    }

    req.user = user;
    next();
  };

  const requireRole =
    (...allowedRoles: UserRole[]) =>
    (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
      if (!req.user) {
        next(
          new AppError(
            401,
            "AUTH_REQUIRED",
            "Authentication required. Please sign in to continue."
          )
        );
        return;
      }

      if (!allowedRoles.includes(req.user.role)) {
        next(
          new AppError(
            403,
            "FORBIDDEN",
            `Access denied. Required role: ${allowedRoles.join(" or ")}.`
          )
        );
        return;
      }

      next();
    };

  const optionalAuth = async (
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    const token = extractBearerToken(req);
    if (!token) {
      next();
      return;
    }

    try {
      const claims = verifyAuthToken(token);
      const user = await db.user.findUnique({
        where: { id: claims.sub },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          memberId: true,
          department: true,
          designation: true,
          researchInterests: true,
          isActive: true,
          createdAt: true,
        },
      });
      if (user && user.isActive) {
        req.user = user;
      }
      next();
    } catch {
      next(
        new AppError(
          401,
          "INVALID_OR_EXPIRED_TOKEN",
          "Authentication session is invalid or has expired. Please sign in again."
        )
      );
    }
  };

  return { requireAuth, requireRole, optionalAuth };
}

const defaultAuth = createAuthMiddleware();
export const requireAuth = defaultAuth.requireAuth;
export const requireRole = defaultAuth.requireRole;
export const optionalAuth = defaultAuth.optionalAuth;
