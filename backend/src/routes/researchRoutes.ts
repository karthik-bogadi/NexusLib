import { Router } from "express";
import { createResearchControllers } from "../controllers/researchController.js";
import {
  optionalAuth as defaultOptionalAuth,
  requireAuth as defaultRequireAuth,
} from "../middleware/authMiddleware.js";
import type { ResearchService } from "../services/researchService.js";

export function createResearchRouter(
  service?: ResearchService,
  optionalAuth = defaultOptionalAuth,
  requireAuth = defaultRequireAuth
): Router {
  const router = Router();
  const c = createResearchControllers(service);

  router.post("/compass", optionalAuth, c.runCompass);
  router.post("/simplify-paper", optionalAuth, c.simplifyPaper);
  router.get("/faculty", optionalAuth, c.listFaculty);
  router.get("/profile", requireAuth, c.getMyResearchProfile);
  router.put("/profile", requireAuth, c.updateMyResearchProfile);

  return router;
}

export default createResearchRouter();
