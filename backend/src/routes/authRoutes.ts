import { Router } from "express";
import { createAuthControllers } from "../controllers/authController.js";
import { requireAuth as defaultRequireAuth } from "../middleware/authMiddleware.js";
import type { AuthService } from "../services/authService.js";

export function createAuthRouter(
  service?: AuthService,
  requireAuth = defaultRequireAuth
): Router {
  const router = Router();
  const controllers = createAuthControllers(service);

  router.post("/register", controllers.register);
  router.post("/login", controllers.login);
  router.get("/me", requireAuth, controllers.me);
  router.patch(
    "/me/research-interests",
    requireAuth,
    controllers.updateMyResearchInterests
  );
  router.post("/logout", requireAuth, controllers.logout);

  return router;
}

export default createAuthRouter();
