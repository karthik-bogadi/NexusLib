import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import { type AnalyticsService, analyticsService } from "../services/analyticsService.js";
import {
  type DiscoveryService,
  discoveryService,
} from "../services/discoveryService.js";
import { validateDiscoveryPayload } from "../utils/validation.js";

export function createDiscoveryControllers(
  service: DiscoveryService = discoveryService,
  analytics: AnalyticsService = analyticsService
) {
  return {
    discoverBooks: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      const { query, filters } = validateDiscoveryPayload(req.body);
      const result = await service.discoverBooks(query, filters);

      const sessionKey = req.header("x-session-key") ?? null;
      const count = result.totalResults;
      void analytics.recordEvent({
        eventType: count === 0 ? "ZERO_RESULT_SEARCH" : "SEARCH",
        userId: req.user?.id ?? null,
        userRole: req.user?.role ?? null,
        sessionKey,
        query: query.trim(),
        category: filters?.category ?? null,
        subject: result.detectedSubject ?? null,
        resultCount: count,
      });

      res.json({
        success: true,
        data: result,
      });
    },
  };
}
