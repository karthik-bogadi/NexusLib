import { Router } from "express";
import { createAnalyticsControllers } from "../controllers/analyticsController.js";
import {
  optionalAuth as defaultOptionalAuth,
  requireAuth as defaultRequireAuth,
  requireRole as defaultRequireRole,
} from "../middleware/authMiddleware.js";
import type { AnalyticsService } from "../services/analyticsService.js";

export function createAnalyticsRouter(
  service?: AnalyticsService,
  optionalAuth = defaultOptionalAuth,
  requireAuth = defaultRequireAuth,
  requireRole = defaultRequireRole
): Router {
  const router = Router();
  const controllers = createAnalyticsControllers(service);

  router.get("/public", controllers.getPublicInsights);
  router.post("/presence", optionalAuth, controllers.heartbeat);
  router.post("/presence/leave", controllers.leavePresence);
  router.post("/events", optionalAuth, controllers.trackEvent);
  router.get("/admin", requireAuth, requireRole("ADMIN"), controllers.getAdminAnalytics);

  return router;
}

export default createAnalyticsRouter();
