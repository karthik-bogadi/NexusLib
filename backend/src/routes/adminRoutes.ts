import { Router } from "express";
import { createAdminControllers } from "../controllers/adminController.js";
import {
  requireAuth as defaultRequireAuth,
  requireRole as defaultRequireRole,
} from "../middleware/authMiddleware.js";
import type { AdminService } from "../services/adminService.js";

export function createAdminRouter(
  service?: AdminService,
  requireAuth = defaultRequireAuth,
  requireRole = defaultRequireRole
): Router {
  const router = Router();
  const controllers = createAdminControllers(service);

  router.use(requireAuth, requireRole("ADMIN"));

  router.get("/stats", controllers.getStats);
  router.get("/users", controllers.listUsers);
  router.post("/users", controllers.createUser);
  router.patch("/users/:id", controllers.updateUser);
  router.get("/loans", controllers.listLoans);
  router.get("/policies", controllers.getPolicies);
  router.patch("/policies/:role", controllers.updatePolicy);

  return router;
}

export default createAdminRouter();
