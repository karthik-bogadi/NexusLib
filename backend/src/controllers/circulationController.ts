import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import {
  type CirculationService,
  circulationService,
} from "../services/circulationService.js";
import { AppError } from "../utils/errors.js";
import { sanitizeText } from "../utils/validation.js";

export function createCirculationControllers(
  service: CirculationService = circulationService
) {
  return {
    lookupQr: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      if (!req.user) {
        throw new AppError(401, "AUTH_REQUIRED", "Authentication required.");
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await service.lookupQrCode(body.qrCode, req.user);

      res.json({
        success: true,
        data: result,
      });
    },

    issueBook: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      if (!req.user) {
        throw new AppError(401, "AUTH_REQUIRED", "Authentication required.");
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const borrowerId =
        typeof body.borrowerId === "string" && body.borrowerId.trim().length > 0
          ? body.borrowerId.trim()
          : undefined;
      const notes =
        typeof body.notes === "string" && sanitizeText(body.notes).length > 0
          ? sanitizeText(body.notes).slice(0, 240)
          : null;

      const result = await service.issueBookByQr({
        qrCode: body.qrCode,
        actor: req.user,
        ...(borrowerId ? { borrowerId } : {}),
        notes,
      });

      res.status(201).json({
        success: true,
        message: "Book issued successfully.",
        data: result,
      });
    },

    returnBook: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      if (!req.user) {
        throw new AppError(401, "AUTH_REQUIRED", "Authentication required.");
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const transactionId =
        typeof body.transactionId === "string" && body.transactionId.trim().length > 0
          ? body.transactionId.trim()
          : undefined;
      const notes =
        typeof body.notes === "string" && sanitizeText(body.notes).length > 0
          ? sanitizeText(body.notes).slice(0, 240)
          : null;

      const result = await service.returnBook({
        qrCode: body.qrCode,
        ...(transactionId ? { transactionId } : {}),
        actor: req.user,
        notes,
      });

      res.json({
        success: true,
        message: "Book returned successfully.",
        data: result,
      });
    },

    myLoans: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      if (!req.user) {
        throw new AppError(401, "AUTH_REQUIRED", "Authentication required.");
      }
      const result = await service.getMyLoans(req.user.id);
      res.json({
        success: true,
        data: result,
      });
    },
  };
}
