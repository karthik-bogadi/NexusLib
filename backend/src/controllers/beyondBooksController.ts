import type {
  ResourceChargeStatus,
  ResourceCopyStatus,
  ResourceDepositStatus,
  UserRole,
} from "@prisma/client";
import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import {
  type BeyondBooksService,
  beyondBooksService,
} from "../services/beyondBooksService.js";
import { AppError } from "../utils/errors.js";
import { sanitizeText } from "../utils/validation.js";

const VALID_ROLES: UserRole[] = ["STUDENT", "FACULTY", "ADMIN"];
const VALID_COPY_STATUSES: ResourceCopyStatus[] = [
  "AVAILABLE",
  "BORROWED",
  "MAINTENANCE",
  "LOST",
  "DAMAGED",
];
const VALID_DEPOSIT_STATUSES: ResourceDepositStatus[] = [
  "NOT_REQUIRED",
  "PENDING",
  "HELD",
  "REFUND_PENDING",
  "REFUNDED",
  "FORFEITED",
];
const VALID_CHARGE_STATUSES: ResourceChargeStatus[] = [
  "NOT_APPLICABLE",
  "PENDING",
  "APPROVED",
  "SETTLED",
];

function validateOptionalImageUrl(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === "") return null;
  if (typeof raw !== "string") {
    throw new AppError(400, "INVALID_IMAGE_URL", "Invalid resource image URL.");
  }
  const trimmed = raw.trim();
  if (trimmed.length > 260_000) {
    throw new AppError(
      400,
      "IMAGE_TOO_LARGE",
      "Resource image data must be under 250 KB."
    );
  }
  const allowed =
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("/") ||
    /^data:image\/(png|jpeg|jpg|webp|svg\+xml);/i.test(trimmed);
  if (!allowed) {
    throw new AppError(
      400,
      "INVALID_IMAGE_URL",
      "Image URL must be http(s), relative path, or safe image data URL."
    );
  }
  return trimmed;
}

function parseNonNegativeNumber(raw: unknown, field: string, fallback = 0): number {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 100000) {
    throw new AppError(400, "INVALID_AMOUNT", `${field} must be between 0 and 100000.`);
  }
  return Number(n.toFixed(2));
}

function validateIdParam(raw: unknown, label = "id"): string {
  if (typeof raw !== "string" || !/^[a-zA-Z0-9_-]{4,80}$/.test(raw.trim())) {
    throw new AppError(400, "INVALID_ID", `Invalid ${label} parameter.`);
  }
  return raw.trim();
}

export function createBeyondBooksControllers(
  service: BeyondBooksService = beyondBooksService
) {
  return {
    listCategories: async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
      const categories = await service.listCategories();
      res.json({ success: true, data: { categories } });
    },

    createCategory: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (typeof body.name !== "string") {
        throw new AppError(400, "MISSING_NAME", "Category name is required.");
      }
      const category = await service.createCategory({
        name: body.name,
        ...(typeof body.description === "string"
          ? { description: body.description }
          : {}),
      });
      res.status(201).json({ success: true, data: { category } });
    },

    listResources: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      const q = req.query as Record<string, unknown>;
      const includeArchived =
        req.user?.role === "ADMIN" && q.includeArchived === "true";

      const resources = await service.listResources({
        ...(typeof q.q === "string" ? { q: q.q } : {}),
        ...(typeof q.categoryId === "string" && q.categoryId.trim()
          ? { categoryId: q.categoryId.trim() }
          : {}),
        ...(q.availableOnly === "true" ? { availableOnly: true } : {}),
        ...(q.freeOnly === "true" ? { freeOnly: true } : {}),
        ...(q.freeOnly === "false" ? { freeOnly: false } : {}),
        ...(q.depositRequired === "true" ? { depositRequired: true } : {}),
        ...(q.depositRequired === "false" ? { depositRequired: false } : {}),
        includeArchived,
      });
      res.json({ success: true, data: { resources } });
    },

    getResourceDetails: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      const id = validateIdParam(req.params.id, "resourceId");
      const result = await service.getResourceDetails(id);
      res.json({ success: true, data: result });
    },

    createResource: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (typeof body.name !== "string" || body.name.trim().length < 2) {
        throw new AppError(400, "INVALID_NAME", "Resource name is required.");
      }
      if (typeof body.categoryId !== "string" || !body.categoryId.trim()) {
        throw new AppError(400, "INVALID_CATEGORY", "Resource category is required.");
      }
      if (
        typeof body.description !== "string" ||
        body.description.trim().length < 5
      ) {
        throw new AppError(
          400,
          "INVALID_DESCRIPTION",
          "Resource description must be at least 5 characters."
        );
      }

      const eligibleRoles: UserRole[] = Array.isArray(body.eligibleRoles)
        ? body.eligibleRoles.filter((r): r is UserRole =>
            VALID_ROLES.includes(r as UserRole)
          )
        : ["STUDENT", "FACULTY", "ADMIN"];

      const durationHours = Number(body.durationHours ?? 24);
      if (!Number.isInteger(durationHours) || durationHours < 1 || durationHours > 24 * 60) {
        throw new AppError(
          400,
          "INVALID_DURATION",
          "Borrowing duration (hours) must be between 1 and 1440."
        );
      }

      const imageUrl = validateOptionalImageUrl(body.imageUrl);
      const created = await service.createResource(
        {
          name: body.name,
          categoryId: body.categoryId.trim(),
          description: body.description,
          ...(imageUrl !== undefined ? { imageUrl } : {}),
          isFree: body.isFree !== false,
          borrowingFee: parseNonNegativeNumber(body.borrowingFee, "borrowingFee", 0),
          depositRequired: body.depositRequired === true,
          refundableDeposit: parseNonNegativeNumber(
            body.refundableDeposit,
            "refundableDeposit",
            0
          ),
          latePenaltyPerHour: parseNonNegativeNumber(
            body.latePenaltyPerHour,
            "latePenaltyPerHour",
            0
          ),
          damageCharge: parseNonNegativeNumber(body.damageCharge, "damageCharge", 0),
          lostReplacementCost: parseNonNegativeNumber(
            body.lostReplacementCost,
            "lostReplacementCost",
            0
          ),
          durationHours,
          ...(body.dueSoonHours !== undefined
            ? { dueSoonHours: Math.max(1, Number(body.dueSoonHours) || 1) }
            : {}),
          requiresApproval: body.requiresApproval === true,
          eligibleRoles,
          initialCopiesCount:
            body.initialCopiesCount !== undefined
              ? Math.max(0, Math.min(50, Math.floor(Number(body.initialCopiesCount) || 0)))
              : 1,
          ...(typeof body.copyPrefix === "string" && body.copyPrefix.trim()
            ? { copyPrefix: body.copyPrefix.trim() }
            : {}),
        },
        req.user!
      );

      res.status(201).json({ success: true, data: { resource: created } });
    },

    updateResource: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      const id = validateIdParam(req.params.id, "resourceId");
      const body = (req.body ?? {}) as Record<string, unknown>;
      const imageUrl = validateOptionalImageUrl(body.imageUrl);

      const eligibleRoles = Array.isArray(body.eligibleRoles)
        ? body.eligibleRoles.filter((r): r is UserRole =>
            VALID_ROLES.includes(r as UserRole)
          )
        : undefined;

      const updated = await service.updateResource(
        id,
        {
          ...(typeof body.name === "string" ? { name: body.name } : {}),
          ...(typeof body.categoryId === "string" ? { categoryId: body.categoryId } : {}),
          ...(typeof body.description === "string" ? { description: body.description } : {}),
          ...(imageUrl !== undefined ? { imageUrl } : {}),
          ...(typeof body.isFree === "boolean" ? { isFree: body.isFree } : {}),
          ...(body.borrowingFee !== undefined
            ? { borrowingFee: parseNonNegativeNumber(body.borrowingFee, "borrowingFee") }
            : {}),
          ...(typeof body.depositRequired === "boolean"
            ? { depositRequired: body.depositRequired }
            : {}),
          ...(body.refundableDeposit !== undefined
            ? {
                refundableDeposit: parseNonNegativeNumber(
                  body.refundableDeposit,
                  "refundableDeposit"
                ),
              }
            : {}),
          ...(body.latePenaltyPerHour !== undefined
            ? {
                latePenaltyPerHour: parseNonNegativeNumber(
                  body.latePenaltyPerHour,
                  "latePenaltyPerHour"
                ),
              }
            : {}),
          ...(body.damageCharge !== undefined
            ? { damageCharge: parseNonNegativeNumber(body.damageCharge, "damageCharge") }
            : {}),
          ...(body.lostReplacementCost !== undefined
            ? {
                lostReplacementCost: parseNonNegativeNumber(
                  body.lostReplacementCost,
                  "lostReplacementCost"
                ),
              }
            : {}),
          ...(body.durationHours !== undefined
            ? { durationHours: Math.max(1, Math.floor(Number(body.durationHours) || 24)) }
            : {}),
          ...(body.dueSoonHours !== undefined
            ? { dueSoonHours: Math.max(1, Math.floor(Number(body.dueSoonHours) || 4)) }
            : {}),
          ...(typeof body.requiresApproval === "boolean"
            ? { requiresApproval: body.requiresApproval }
            : {}),
          ...(eligibleRoles && eligibleRoles.length > 0 ? { eligibleRoles } : {}),
          ...(typeof body.isArchived === "boolean" ? { isArchived: body.isArchived } : {}),
        },
        req.user!
      );

      res.json({ success: true, data: { resource: updated } });
    },

    addCopies: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      const resourceId = validateIdParam(req.params.id, "resourceId");
      const body = (req.body ?? {}) as Record<string, unknown>;
      const quantity = Number(body.quantity ?? 1);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 30) {
        throw new AppError(400, "INVALID_QUANTITY", "Quantity must be an integer between 1 and 30.");
      }
      const result = await service.addCopies(
        resourceId,
        {
          quantity,
          ...(typeof body.condition === "string" ? { condition: body.condition } : {}),
          ...(typeof body.notes === "string" ? { notes: body.notes } : {}),
          ...(typeof body.prefix === "string" ? { prefix: body.prefix } : {}),
        },
        req.user!
      );
      res.status(201).json({ success: true, data: result });
    },

    updateCopy: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      const copyId = validateIdParam(req.params.copyId, "copyId");
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (
        body.status !== undefined &&
        !VALID_COPY_STATUSES.includes(body.status as ResourceCopyStatus)
      ) {
        throw new AppError(400, "INVALID_STATUS", "Invalid physical resource copy status.");
      }

      const result = await service.updateCopyAdmin(
        copyId,
        {
          ...(body.status !== undefined ? { status: body.status as ResourceCopyStatus } : {}),
          ...(body.condition !== undefined
            ? {
                condition:
                  typeof body.condition === "string"
                    ? sanitizeText(body.condition).slice(0, 120)
                    : null,
              }
            : {}),
          ...(body.notes !== undefined
            ? {
                notes:
                  typeof body.notes === "string"
                    ? sanitizeText(body.notes).slice(0, 240)
                    : null,
              }
            : {}),
        },
        req.user!
      );
      res.json({ success: true, data: result });
    },

    listAdminCopies: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      const resourceId =
        typeof req.query.resourceId === "string" && req.query.resourceId.trim()
          ? req.query.resourceId.trim()
          : undefined;
      const copies = await service.listAdminCopies(resourceId);
      res.json({ success: true, data: { copies } });
    },

    borrowResource: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      const resourceId = validateIdParam(req.params.id, "resourceId");
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await service.borrowOrRequestResource({
        resourceId,
        ...(typeof body.preferredCopyId === "string" && body.preferredCopyId.trim()
          ? { preferredCopyId: body.preferredCopyId.trim() }
          : {}),
        ...(typeof body.notes === "string" ? { notes: body.notes } : {}),
        actor: req.user!,
      });
      res.status(201).json({ success: true, data: result });
    },

    getMyTransactions: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      const transactions = await service.getMyTransactions(req.user!.id);
      res.json({ success: true, data: { transactions } });
    },

    cancelMyRequest: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      const txId = validateIdParam(req.params.id, "transactionId");
      const transaction = await service.cancelMyRequest(txId, req.user!);
      res.json({ success: true, data: { transaction } });
    },

    listAdminTransactions: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      const q = req.query as Record<string, unknown>;
      const role =
        typeof q.role === "string" && VALID_ROLES.includes(q.role as UserRole)
          ? (q.role as UserRole)
          : undefined;
      const transactions = await service.listAdminTransactions({
        ...(typeof q.status === "string" && q.status.trim() ? { status: q.status.trim() } : {}),
        ...(role ? { role } : {}),
        ...(typeof q.resourceId === "string" && q.resourceId.trim()
          ? { resourceId: q.resourceId.trim() }
          : {}),
        ...(typeof q.q === "string" && q.q.trim() ? { q: q.q.trim() } : {}),
        ...(q.activeOnly === "true" ? { activeOnly: true } : {}),
        ...(q.overdueOnly === "true" ? { overdueOnly: true } : {}),
      });
      res.json({ success: true, data: { transactions } });
    },

    approveTransaction: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      const txId = validateIdParam(req.params.id, "transactionId");
      const transaction = await service.approveTransaction(txId, req.user!);
      res.json({ success: true, data: { transaction } });
    },

    rejectTransaction: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      const txId = validateIdParam(req.params.id, "transactionId");
      const body = (req.body ?? {}) as Record<string, unknown>;
      const transaction = await service.rejectTransaction(
        txId,
        req.user!,
        typeof body.notes === "string" ? body.notes : null
      );
      res.json({ success: true, data: { transaction } });
    },

    issueTransaction: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      const txId = validateIdParam(req.params.id, "transactionId");
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await service.issueTransaction(
        txId,
        req.user!,
        typeof body.copyId === "string" && body.copyId.trim()
          ? body.copyId.trim()
          : undefined
      );
      res.json({ success: true, data: result });
    },

    returnTransaction: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      const txId = validateIdParam(req.params.id, "transactionId");
      const body = (req.body ?? {}) as Record<string, unknown>;
      const copyStatusAfterReturn =
        body.copyStatusAfterReturn &&
        VALID_COPY_STATUSES.includes(body.copyStatusAfterReturn as ResourceCopyStatus)
          ? (body.copyStatusAfterReturn as ResourceCopyStatus)
          : undefined;
      const result = await service.returnTransaction(txId, req.user!, {
        ...(typeof body.returnCondition === "string"
          ? { returnCondition: body.returnCondition }
          : {}),
        ...(copyStatusAfterReturn ? { copyStatusAfterReturn } : {}),
        ...(typeof body.notes === "string" ? { notes: body.notes } : {}),
      });
      res.json({ success: true, data: result });
    },

    updateTransactionFinancials: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      const txId = validateIdParam(req.params.id, "transactionId");
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (
        body.depositStatus !== undefined &&
        !VALID_DEPOSIT_STATUSES.includes(body.depositStatus as ResourceDepositStatus)
      ) {
        throw new AppError(400, "INVALID_DEPOSIT_STATUS", "Invalid deposit status.");
      }
      if (
        body.chargeStatus !== undefined &&
        !VALID_CHARGE_STATUSES.includes(body.chargeStatus as ResourceChargeStatus)
      ) {
        throw new AppError(400, "INVALID_CHARGE_STATUS", "Invalid charge status.");
      }
      const transaction = await service.updateTransactionFinancials(txId, req.user!, {
        ...(body.depositStatus
          ? { depositStatus: body.depositStatus as ResourceDepositStatus }
          : {}),
        ...(body.penaltyAmount !== undefined
          ? { penaltyAmount: parseNonNegativeNumber(body.penaltyAmount, "penaltyAmount") }
          : {}),
        ...(body.damageAmount !== undefined
          ? { damageAmount: parseNonNegativeNumber(body.damageAmount, "damageAmount") }
          : {}),
        ...(body.chargeStatus
          ? { chargeStatus: body.chargeStatus as ResourceChargeStatus }
          : {}),
        ...(body.notes !== undefined
          ? { notes: typeof body.notes === "string" ? body.notes : null }
          : {}),
      });
      res.json({ success: true, data: { transaction } });
    },

    getAdminAnalytics: async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
      const analytics = await service.getAdminAnalytics();
      res.json({ success: true, data: analytics });
    },
  };
}
