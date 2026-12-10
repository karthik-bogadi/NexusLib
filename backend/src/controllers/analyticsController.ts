import type { AnalyticsEventType } from "@prisma/client";
import type { Request, Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import {
  type AnalyticsService,
  analyticsService,
} from "../services/analyticsService.js";
import type { AnalyticsRange } from "../types/analytics.js";
import { AppError } from "../utils/errors.js";
import { sanitizeText } from "../utils/validation.js";

const VALID_RANGES: AnalyticsRange[] = ["today", "7d", "30d", "90d", "all"];
const VALID_CLIENT_EVENTS: AnalyticsEventType[] = [
  "BOOK_VIEW",
  "CATEGORY_INTERACT",
  "SEARCH",
  "ZERO_RESULT_SEARCH",
];

function validateRangeParam(raw: unknown): AnalyticsRange {
  if (raw === undefined || raw === "") {
    return "30d";
  }
  if (typeof raw === "string" && VALID_RANGES.includes(raw as AnalyticsRange)) {
    return raw as AnalyticsRange;
  }
  throw new AppError(
    400,
    "INVALID_RANGE",
    "Date range must be one of: today, 7d, 30d, 90d, all."
  );
}

function validateSessionKey(raw: unknown): string {
  if (typeof raw !== "string") {
    throw new AppError(400, "INVALID_SESSION_KEY", "sessionKey is required.");
  }
  const clean = sanitizeText(raw).slice(0, 100);
  if (clean.length < 4) {
    throw new AppError(
      400,
      "INVALID_SESSION_KEY",
      "sessionKey must be at least 4 characters."
    );
  }
  return clean;
}

export function createAnalyticsControllers(
  service: AnalyticsService = analyticsService
) {
  return {
    getPublicInsights: async (_req: Request, res: Response): Promise<void> => {
      const data = await service.getPublicInsights();
      res.json({
        success: true,
        data,
      });
    },

    getAdminAnalytics: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      if (!req.user || req.user.role !== "ADMIN") {
        throw new AppError(
          403,
          "FORBIDDEN",
          "Admin analytics require Library Administrator access."
        );
      }
      const range = validateRangeParam(req.query.range);
      const data = await service.getAdminAnalytics(range);
      res.json({
        success: true,
        data,
      });
    },

    heartbeat: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const sessionKey = validateSessionKey(body.sessionKey);
      const result = await service.upsertPresence({
        sessionKey,
        user: req.user ?? null,
      });
      res.json({
        success: true,
        data: result,
      });
    },

    leavePresence: async (req: Request, res: Response): Promise<void> => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const sessionKey = validateSessionKey(body.sessionKey);
      await service.removePresence(sessionKey);
      res.json({
        success: true,
      });
    },

    trackEvent: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const eventType = body.eventType;
      if (
        typeof eventType !== "string" ||
        !VALID_CLIENT_EVENTS.includes(eventType as AnalyticsEventType)
      ) {
        throw new AppError(400, "INVALID_EVENT_TYPE", "Invalid analytics eventType.");
      }

      const sessionKey =
        typeof body.sessionKey === "string"
          ? sanitizeText(body.sessionKey).slice(0, 100)
          : null;
      const bookId =
        typeof body.bookId === "string" ? sanitizeText(body.bookId).slice(0, 80) : null;
      const category =
        typeof body.category === "string"
          ? sanitizeText(body.category).slice(0, 100)
          : null;
      const subject =
        typeof body.subject === "string"
          ? sanitizeText(body.subject).slice(0, 100)
          : null;
      const query =
        typeof body.query === "string" ? sanitizeText(body.query).slice(0, 160) : null;
      const resultCount =
        typeof body.resultCount === "number" && Number.isFinite(body.resultCount)
          ? Math.max(0, Math.floor(body.resultCount))
          : null;

      await service.recordEvent({
        eventType: eventType as AnalyticsEventType,
        userId: req.user?.id ?? null,
        userRole: req.user?.role ?? null,
        sessionKey,
        bookId,
        category,
        subject,
        query,
        resultCount,
      });

      res.status(202).json({
        success: true,
      });
    },
  };
}
