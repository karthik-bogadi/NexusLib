import type { CopyStatus } from "@prisma/client";
import type { Request, Response } from "express";
import { type CopyService, copyService } from "../services/copyService.js";
import {
  validateRegisterCopiesPayload,
  validateUpdateCopyPayload,
} from "../utils/authValidation.js";
import { AppError } from "../utils/errors.js";
import { resolvePublicAppBaseUrl } from "../utils/qr.js";
import { validateBookId } from "../utils/validation.js";

export function createCopyControllers(service: CopyService = copyService) {
  return {
    listBookCopiesPublic: async (req: Request, res: Response): Promise<void> => {
      const bookId = validateBookId(req.params.id);
      const copies = await service.listBookCopiesPublic(bookId);
      res.json({
        success: true,
        data: { copies },
      });
    },

    registerBookCopies: async (req: Request, res: Response): Promise<void> => {
      const bookId = validateBookId(req.params.id);
      const input = validateRegisterCopiesPayload(req.body);
      const result = await service.registerCopies(bookId, input);

      res.status(201).json({
        success: true,
        message: `Registered ${result.copies.length} physical cop${result.copies.length === 1 ? "y" : "ies"}.`,
        data: result,
      });
    },

    listAllCopiesAdmin: async (req: Request, res: Response): Promise<void> => {
      const bookId =
        typeof req.query.bookId === "string" && req.query.bookId.trim().length > 0
          ? validateBookId(req.query.bookId)
          : undefined;

      let status: CopyStatus | undefined;
      if (typeof req.query.status === "string" && req.query.status.trim().length > 0) {
        const upper = req.query.status.trim().toUpperCase();
        if (
          upper !== "AVAILABLE" &&
          upper !== "BORROWED" &&
          upper !== "LOST" &&
          upper !== "MAINTENANCE"
        ) {
          throw new AppError(400, "INVALID_STATUS", "Invalid copy status filter.");
        }
        status = upper as CopyStatus;
      }

      const copies = await service.listAllCopiesAdmin({
        ...(bookId ? { bookId } : {}),
        ...(status ? { status } : {}),
      });

      res.json({
        success: true,
        data: { copies },
      });
    },

    updateCopyAdmin: async (req: Request, res: Response): Promise<void> => {
      const copyId = validateBookId(req.params.copyId);
      const input = validateUpdateCopyPayload(req.body);
      const result = await service.updateCopyAdmin(copyId, input);

      res.json({
        success: true,
        message: "Book copy updated.",
        data: result,
      });
    },

    getCopyQrCode: async (req: Request, res: Response): Promise<void> => {
      const copyId = validateBookId(req.params.copyId);
      const originHeader = req.header("origin") ?? req.header("referer");
      const forwardedHost = req.header("x-forwarded-host");
      const forwardedProto = req.header("x-forwarded-proto");
      const hostHeader = req.header("host");
      const publicBaseUrl = resolvePublicAppBaseUrl({
        ...(originHeader ? { originHeader } : {}),
        ...(forwardedHost ? { forwardedHost } : {}),
        ...(forwardedProto ? { forwardedProto } : {}),
        ...(hostHeader ? { hostHeader } : {}),
      });
      const qrData = await service.getCopyQrCode(copyId, publicBaseUrl);

      res.json({
        success: true,
        data: qrData,
      });
    },
  };
}
