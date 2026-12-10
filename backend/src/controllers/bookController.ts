import type { Request, Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import { type AnalyticsService, analyticsService } from "../services/analyticsService.js";
import { type BookService, bookService } from "../services/bookService.js";
import {
  parseBookFilters,
  parsePagination,
  validateBookId,
  validateCreateBookPayload,
  validateSearchQuery,
} from "../utils/validation.js";

export function createBookControllers(
  service: BookService = bookService,
  analytics: AnalyticsService = analyticsService
) {
  return {
    listBooks: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      const queryObj = req.query as Record<string, unknown>;
      const { page, limit } = parsePagination(queryObj);
      const filters = parseBookFilters(queryObj);

      const result = await service.listBooks({ page, limit, filters });

      if (filters.category && page === 1) {
        const sessionKey = req.header("x-session-key") ?? null;
        void analytics.recordEvent({
          eventType: "CATEGORY_INTERACT",
          userId: req.user?.id ?? null,
          userRole: req.user?.role ?? null,
          sessionKey,
          category: filters.category,
          resultCount: result.pagination.total,
        });
      }

      res.json({
        success: true,
        data: result,
      });
    },

    searchBooks: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      const queryObj = req.query as Record<string, unknown>;
      const q = validateSearchQuery(queryObj.q);
      const { page, limit } = parsePagination(queryObj);
      const filters = parseBookFilters(queryObj);

      const result = await service.searchBooks({
        q,
        page,
        limit,
        ...filters,
      });

      if (page === 1 && q.trim().length > 0) {
        const sessionKey = req.header("x-session-key") ?? null;
        const total = result.pagination.total;
        void analytics.recordEvent({
          eventType: total === 0 ? "ZERO_RESULT_SEARCH" : "SEARCH",
          userId: req.user?.id ?? null,
          userRole: req.user?.role ?? null,
          sessionKey,
          query: q.trim(),
          category: filters.category ?? null,
          resultCount: total,
        });
      }

      res.json({
        success: true,
        data: result,
      });
    },

    getBookById: async (req: Request, res: Response): Promise<void> => {
      const id = validateBookId(req.params.id);
      const book = await service.getBookById(id);

      res.json({
        success: true,
        data: { book },
      });
    },

    createBook: async (req: Request, res: Response): Promise<void> => {
      const input = validateCreateBookPayload(req.body);
      const book = await service.createBook(input);
      analytics.invalidateCache();

      res.status(201).json({
        success: true,
        message: "Book added to NexusLib catalogue.",
        data: { book },
      });
    },

    updateBook: async (req: Request, res: Response): Promise<void> => {
      const id = validateBookId(req.params.id);
      const input = validateCreateBookPayload(req.body);
      const book = await service.updateBook(id, input);
      analytics.invalidateCache();

      res.json({
        success: true,
        message: "Book updated in NexusLib catalogue.",
        data: { book },
      });
    },

    deleteBook: async (req: Request, res: Response): Promise<void> => {
      const id = validateBookId(req.params.id);
      const deleted = await service.deleteBook(id);
      analytics.invalidateCache();

      res.json({
        success: true,
        message: `Deleted "${deleted.title}" from NexusLib catalogue.`,
        data: deleted,
      });
    },
  };
}
