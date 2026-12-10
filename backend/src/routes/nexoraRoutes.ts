import { Router } from "express";
import { createNexoraControllers } from "../controllers/nexoraController.js";
import {
  optionalAuth as defaultOptionalAuth,
  requireAuth as defaultRequireAuth,
} from "../middleware/authMiddleware.js";
import type { NexoraService } from "../services/nexoraService.js";

export function createNexoraRouter(
  service?: NexoraService,
  optionalAuth = defaultOptionalAuth,
  requireAuth = defaultRequireAuth
): Router {
  const router = Router();
  const controllers = createNexoraControllers(service);

  router.post("/chat", optionalAuth, controllers.chat);
  router.post("/confirm", requireAuth, controllers.confirmAction);

  return router;
}

export default createNexoraRouter();
