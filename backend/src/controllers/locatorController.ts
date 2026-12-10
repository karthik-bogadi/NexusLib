import type { Request, Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import { type LocatorService, locatorService } from "../services/locatorService.js";
import { AppError } from "../utils/errors.js";
import { resolvePublicAppBaseUrl } from "../utils/qr.js";
import { validateBookId } from "../utils/validation.js";

export function createLocatorControllers(service: LocatorService = locatorService) {
  return {
    getDigitalShelf: async (req: Request, res: Response): Promise<void> => {
      const q = typeof req.query.q === "string" ? req.query.q : undefined;
      const buildingId =
        typeof req.query.buildingId === "string" && req.query.buildingId.trim()
          ? req.query.buildingId.trim()
          : undefined;
      const floorId =
        typeof req.query.floorId === "string" && req.query.floorId.trim()
          ? req.query.floorId.trim()
          : undefined;
      const sectionId =
        typeof req.query.sectionId === "string" && req.query.sectionId.trim()
          ? req.query.sectionId.trim()
          : undefined;
      const rackId =
        typeof req.query.rackId === "string" && req.query.rackId.trim()
          ? req.query.rackId.trim()
          : undefined;
      const category =
        typeof req.query.category === "string" && req.query.category.trim()
          ? req.query.category.trim()
          : undefined;
      const availableOnly = req.query.availableOnly === "true";
      const sortBy =
        req.query.sortBy === "title" || req.query.sortBy === "availability"
          ? req.query.sortBy
          : "slot";

      const data = await service.getDigitalShelf({
        ...(q ? { q } : {}),
        ...(buildingId ? { buildingId } : {}),
        ...(floorId ? { floorId } : {}),
        ...(sectionId ? { sectionId } : {}),
        ...(rackId ? { rackId } : {}),
        ...(category ? { category } : {}),
        ...(availableOnly ? { availableOnly } : {}),
        sortBy,
      });

      res.json({ success: true, data });
    },

    getBookLocations: async (req: Request, res: Response): Promise<void> => {
      const bookId = validateBookId(req.params.bookId);
      const data = await service.getBookLocations(bookId);
      res.json({ success: true, data });
    },

    findNearestCopy: async (req: Request, res: Response): Promise<void> => {
      const bookId = validateBookId(req.params.bookId);
      const data = await service.findNearestAvailableCopy(bookId);
      res.json({ success: true, data });
    },

    resolvePublicQr: async (req: Request, res: Response): Promise<void> => {
      const code =
        typeof req.query.code === "string"
          ? req.query.code
          : typeof req.body?.code === "string"
            ? req.body.code
            : "";
      const data = await service.resolvePublicQr(code);
      res.json({ success: true, data });
    },

    getShelfQrCode: async (req: Request, res: Response): Promise<void> => {
      const shelfId = validateBookId(req.params.shelfId);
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
      const qr = await service.getShelfQrCode(shelfId, publicBaseUrl);
      res.json({ success: true, data: qr });
    },

    getAdminOverview: async (_req: Request, res: Response): Promise<void> => {
      const data = await service.getAdminOverview();
      res.json({ success: true, data });
    },

    createBuilding: async (req: Request, res: Response): Promise<void> => {
      const building = await service.createBuilding(
        (req.body ?? {}) as Record<string, unknown>
      );
      res.status(201).json({
        success: true,
        message: `Building ${building.name} created.`,
        data: { building },
      });
    },

    createFloor: async (req: Request, res: Response): Promise<void> => {
      const floor = await service.createFloor(
        (req.body ?? {}) as Record<string, unknown>
      );
      res.status(201).json({
        success: true,
        message: `Floor ${floor.name} created.`,
        data: { floor },
      });
    },

    updateFloor: async (req: Request, res: Response): Promise<void> => {
      const floorId = validateBookId(req.params.floorId);
      const floor = await service.updateFloor(
        floorId,
        (req.body ?? {}) as Record<string, unknown>
      );
      res.json({
        success: true,
        message: `Floor ${floor.name} updated.`,
        data: { floor },
      });
    },

    createSection: async (req: Request, res: Response): Promise<void> => {
      const section = await service.createSection(
        (req.body ?? {}) as Record<string, unknown>
      );
      res.status(201).json({
        success: true,
        message: `Section ${section.name} created.`,
        data: { section },
      });
    },

    createRack: async (req: Request, res: Response): Promise<void> => {
      const rack = await service.createRack(
        (req.body ?? {}) as Record<string, unknown>
      );
      res.status(201).json({
        success: true,
        message: `Rack ${rack.code} created.`,
        data: { rack },
      });
    },

    updateRack: async (req: Request, res: Response): Promise<void> => {
      const rackId = validateBookId(req.params.rackId);
      const rack = await service.updateRack(
        rackId,
        (req.body ?? {}) as Record<string, unknown>
      );
      res.json({
        success: true,
        message: `Rack ${rack.code} updated.`,
        data: { rack },
      });
    },

    createShelf: async (req: Request, res: Response): Promise<void> => {
      const shelf = await service.createShelf(
        (req.body ?? {}) as Record<string, unknown>
      );
      res.status(201).json({
        success: true,
        message: `Shelf ${shelf.code} created.`,
        data: { shelf },
      });
    },

    createSlots: async (req: Request, res: Response): Promise<void> => {
      const shelfId = validateBookId(req.params.shelfId);
      const slots = await service.createSlots(
        shelfId,
        (req.body ?? {}) as Record<string, unknown>
      );
      res.status(201).json({
        success: true,
        message: `Created ${slots.length} slot(s).`,
        data: { slots },
      });
    },

    assignCopyToSlot: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (typeof body.bookCopyId !== "string" || !body.bookCopyId.trim()) {
        throw new AppError(400, "VALIDATION_ERROR", "bookCopyId is required.");
      }
      const slotNumberRaw =
        body.slotNumber !== undefined && body.slotNumber !== ""
          ? Number(body.slotNumber)
          : undefined;

      const result = await service.assignCopyToSlot(
        {
          bookCopyId: body.bookCopyId.trim(),
          ...(typeof body.slotId === "string" && body.slotId.trim()
            ? { slotId: body.slotId.trim() }
            : {}),
          ...(typeof body.shelfId === "string" && body.shelfId.trim()
            ? { shelfId: body.shelfId.trim() }
            : {}),
          ...(slotNumberRaw !== undefined && Number.isInteger(slotNumberRaw)
            ? { slotNumber: slotNumberRaw }
            : {}),
          ...(typeof body.notes === "string" ? { notes: body.notes } : {}),
        },
        req.user ?? null
      );

      res.json({
        success: true,
        message: `Copy ${result.copyCode} ${result.action.toLowerCase()} to ${result.location.shortLabel}.`,
        data: result,
      });
    },

    unassignCopy: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (typeof body.bookCopyId !== "string" || !body.bookCopyId.trim()) {
        throw new AppError(400, "VALIDATION_ERROR", "bookCopyId is required.");
      }
      const result = await service.unassignCopyFromSlot(
        body.bookCopyId.trim(),
        req.user ?? null,
        typeof body.notes === "string" ? body.notes : null
      );
      res.json({
        success: true,
        message: `Removed shelf slot assignment for copy ${result.copyCode}.`,
        data: result,
      });
    },
  };
}
