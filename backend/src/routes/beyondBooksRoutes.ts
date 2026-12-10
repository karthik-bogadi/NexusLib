import { Router } from "express";
import { createBeyondBooksControllers } from "../controllers/beyondBooksController.js";
import {
  optionalAuth as defaultOptionalAuth,
  requireAuth as defaultRequireAuth,
  requireRole as defaultRequireRole,
} from "../middleware/authMiddleware.js";
import type { BeyondBooksService } from "../services/beyondBooksService.js";

export function createBeyondBooksRouter(
  service?: BeyondBooksService,
  optionalAuth = defaultOptionalAuth,
  requireAuth = defaultRequireAuth,
  requireRole = defaultRequireRole
): Router {
  const router = Router();
  const c = createBeyondBooksControllers(service);

  // Public catalogue discovery & details
  router.get("/categories", c.listCategories);
  router.get("/resources", optionalAuth, c.listResources);
  router.get("/resources/:id", optionalAuth, c.getResourceDetails);

  // Authenticated borrower endpoints
  router.post("/resources/:id/borrow", requireAuth, c.borrowResource);
  router.get("/my-transactions", requireAuth, c.getMyTransactions);
  router.post("/transactions/:id/cancel", requireAuth, c.cancelMyRequest);

  // Admin-only management, transactions, financials & analytics
  router.post("/admin/categories", requireAuth, requireRole("ADMIN"), c.createCategory);
  router.post("/admin/resources", requireAuth, requireRole("ADMIN"), c.createResource);
  router.patch("/admin/resources/:id", requireAuth, requireRole("ADMIN"), c.updateResource);
  router.post("/admin/resources/:id/copies", requireAuth, requireRole("ADMIN"), c.addCopies);
  router.get("/admin/copies", requireAuth, requireRole("ADMIN"), c.listAdminCopies);
  router.patch("/admin/copies/:copyId", requireAuth, requireRole("ADMIN"), c.updateCopy);
  router.get("/admin/transactions", requireAuth, requireRole("ADMIN"), c.listAdminTransactions);
  router.post(
    "/admin/transactions/:id/approve",
    requireAuth,
    requireRole("ADMIN"),
    c.approveTransaction
  );
  router.post(
    "/admin/transactions/:id/reject",
    requireAuth,
    requireRole("ADMIN"),
    c.rejectTransaction
  );
  router.post(
    "/admin/transactions/:id/issue",
    requireAuth,
    requireRole("ADMIN"),
    c.issueTransaction
  );
  router.post(
    "/admin/transactions/:id/return",
    requireAuth,
    requireRole("ADMIN"),
    c.returnTransaction
  );
  router.patch(
    "/admin/transactions/:id/financials",
    requireAuth,
    requireRole("ADMIN"),
    c.updateTransactionFinancials
  );
  router.get(
    "/admin/analytics",
    requireAuth,
    requireRole("ADMIN"),
    c.getAdminAnalytics
  );

  return router;
}

export default createBeyondBooksRouter();
