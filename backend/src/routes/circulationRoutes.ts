import { Router } from "express";
import { createCirculationControllers } from "../controllers/circulationController.js";
import { requireAuth as defaultRequireAuth } from "../middleware/authMiddleware.js";
import type { CirculationService } from "../services/circulationService.js";

export function createCirculationRouter(
  service?: CirculationService,
  requireAuth = defaultRequireAuth
): Router {
  const router = Router();
  const controllers = createCirculationControllers(service);

  router.post("/qr/lookup", requireAuth, controllers.lookupQr);
  router.post("/issue", requireAuth, controllers.issueBook);
  router.post("/return", requireAuth, controllers.returnBook);
  router.get("/my-loans", requireAuth, controllers.myLoans);

  return router;
}

export default createCirculationRouter();
