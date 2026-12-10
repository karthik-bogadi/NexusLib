import { Router } from "express";
import { createCopyControllers } from "../controllers/copyController.js";
import {
  requireAuth as defaultRequireAuth,
  requireRole as defaultRequireRole,
} from "../middleware/authMiddleware.js";
import type { CopyService } from "../services/copyService.js";

export function createCopyRouter(
  service?: CopyService,
  requireAuth = defaultRequireAuth,
  requireRole = defaultRequireRole
): Router {
  const router = Router();
  const controllers = createCopyControllers(service);

  router.get("/", requireAuth, requireRole("ADMIN"), controllers.listAllCopiesAdmin);
  router.patch("/:copyId", requireAuth, requireRole("ADMIN"), controllers.updateCopyAdmin);
  router.get("/:copyId/qr", controllers.getCopyQrCode);

  return router;
}

export default createCopyRouter();
