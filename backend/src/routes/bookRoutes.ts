import { Router } from "express";
import { createBookControllers } from "../controllers/bookController.js";
import { createCopyControllers } from "../controllers/copyController.js";
import { requireCatalogueAdmin } from "../middleware/adminAuth.js";
import {
  optionalAuth as defaultOptionalAuth,
  requireAuth as defaultRequireAuth,
  requireRole as defaultRequireRole,
} from "../middleware/authMiddleware.js";
import type { AnalyticsService } from "../services/analyticsService.js";
import type { BookService } from "../services/bookService.js";
import type { CopyService } from "../services/copyService.js";

export function createBookRouter(
  service?: BookService,
  copyService?: CopyService,
  requireAuth = defaultRequireAuth,
  requireRole = defaultRequireRole,
  optionalAuth = defaultOptionalAuth,
  analytics?: AnalyticsService
): Router {
  const bookRouter = Router();
  const controllers = createBookControllers(service, analytics);
  const copyControllers = createCopyControllers(copyService);

  // Register /search before /:id so Express 5 does not treat "search" as an :id parameter
  bookRouter.get("/search", optionalAuth, controllers.searchBooks);
  bookRouter.get("/", optionalAuth, controllers.listBooks);
  bookRouter.get("/:id/copies", copyControllers.listBookCopiesPublic);
  bookRouter.post(
    "/:id/copies",
    requireAuth,
    requireRole("ADMIN"),
    copyControllers.registerBookCopies
  );
  bookRouter.get("/:id", controllers.getBookById);
  bookRouter.post("/", requireCatalogueAdmin, controllers.createBook);
  bookRouter.patch("/:id", requireAuth, requireRole("ADMIN"), controllers.updateBook);
  bookRouter.delete("/:id", requireAuth, requireRole("ADMIN"), controllers.deleteBook);

  return bookRouter;
}

export default createBookRouter();
