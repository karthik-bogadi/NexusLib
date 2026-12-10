import { Router } from "express";
import { createDiscoveryControllers } from "../controllers/discoveryController.js";
import { optionalAuth as defaultOptionalAuth } from "../middleware/authMiddleware.js";
import type { AnalyticsService } from "../services/analyticsService.js";
import type { DiscoveryService } from "../services/discoveryService.js";

export function createDiscoveryRouter(
  service?: DiscoveryService,
  optionalAuth = defaultOptionalAuth,
  analytics?: AnalyticsService
): Router {
  const discoveryRouter = Router();
  const controllers = createDiscoveryControllers(service, analytics);

  discoveryRouter.post("/search", optionalAuth, controllers.discoverBooks);

  return discoveryRouter;
}

export default createDiscoveryRouter();
