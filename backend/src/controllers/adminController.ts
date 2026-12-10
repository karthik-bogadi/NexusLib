import type { UserRole } from "@prisma/client";
import type { Request, Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import { type AdminService, adminService } from "../services/adminService.js";
import { validatePolicyUpdatePayload } from "../utils/authValidation.js";
import { AppError } from "../utils/errors.js";
import { sanitizeText, validateBookId } from "../utils/validation.js";

const VALID_ROLES: readonly UserRole[] = ["ADMIN", "STUDENT", "FACULTY"];

function parseUserRoleParam(raw: unknown): UserRole {
  const upper = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (!(VALID_ROLES as readonly string[]).includes(upper)) {
    throw new AppError(400, "INVALID_ROLE", "Role must be ADMIN, STUDENT, or FACULTY.");
  }
  return upper as UserRole;
}

export function createAdminControllers(service: AdminService = adminService) {
  return {
    getStats: async (_req: Request, res: Response): Promise<void> => {
      const stats = await service.getDashboardStats();
      res.json({
        success: true,
        data: stats,
      });
    },

    listUsers: async (_req: Request, res: Response): Promise<void> => {
      const users = await service.listUsers();
      res.json({
        success: true,
        data: { users },
      });
    },

    createUser: async (req: Request, res: Response): Promise<void> => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const name = typeof body.name === "string" ? sanitizeText(body.name) : "";
      const email =
        typeof body.email === "string" ? sanitizeText(body.email).toLowerCase() : "";
      const password = typeof body.password === "string" ? body.password : "";
      const role = parseUserRoleParam(body.role);

      if (name.length < 2 || !email.includes("@") || password.length < 8) {
        throw new AppError(
          400,
          "INVALID_USER_INPUT",
          "Valid name, email, and password (min 8 chars) are required."
        );
      }

      const memberId =
        typeof body.memberId === "string" && sanitizeText(body.memberId).length > 0
          ? sanitizeText(body.memberId).slice(0, 60)
          : null;
      const department =
        typeof body.department === "string" && sanitizeText(body.department).length > 0
          ? sanitizeText(body.department).slice(0, 120)
          : null;

      const user = await service.createUserByAdmin({
        name,
        email,
        password,
        role,
        memberId,
        department,
      });

      res.status(201).json({
        success: true,
        message: `Created ${user.role} account for ${user.name}.`,
        data: { user },
      });
    },

    updateUser: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      if (!req.user) {
        throw new AppError(401, "AUTH_REQUIRED", "Authentication required.");
      }
      const targetUserId = validateBookId(req.params.id);
      const body = (req.body ?? {}) as Record<string, unknown>;

      const updateInput: {
        isActive?: boolean;
        role?: UserRole;
        department?: string | null;
      } = {};

      if (body.isActive !== undefined) {
        if (typeof body.isActive !== "boolean") {
          throw new AppError(400, "INVALID_INPUT", "Field 'isActive' must be boolean.");
        }
        updateInput.isActive = body.isActive;
      }

      if (body.role !== undefined) {
        updateInput.role = parseUserRoleParam(body.role);
      }

      if (body.department !== undefined) {
        updateInput.department =
          typeof body.department === "string" && sanitizeText(body.department).length > 0
            ? sanitizeText(body.department).slice(0, 120)
            : null;
      }

      const user = await service.updateUserByAdmin(targetUserId, req.user.id, updateInput);
      res.json({
        success: true,
        message: "User account updated.",
        data: { user },
      });
    },

    listLoans: async (req: Request, res: Response): Promise<void> => {
      const rawStatus =
        typeof req.query.status === "string"
          ? req.query.status.trim().toUpperCase()
          : "";
      let filter: "ACTIVE" | "OVERDUE" | "RETURNED" | undefined;
      if (rawStatus === "ACTIVE" || rawStatus === "OVERDUE" || rawStatus === "RETURNED") {
        filter = rawStatus;
      } else if (rawStatus.length > 0) {
        throw new AppError(
          400,
          "INVALID_STATUS",
          "Loan status filter must be ACTIVE, OVERDUE, or RETURNED."
        );
      }

      const loans = await service.listLoans(filter);
      res.json({
        success: true,
        data: { loans },
      });
    },

    getPolicies: async (_req: Request, res: Response): Promise<void> => {
      const policies = await service.getPolicies();
      res.json({
        success: true,
        data: { policies },
      });
    },

    updatePolicy: async (req: Request, res: Response): Promise<void> => {
      const role = parseUserRoleParam(req.params.role);
      const input = validatePolicyUpdatePayload(req.body);
      const policy = await service.updatePolicy(role, input);

      res.json({
        success: true,
        message: `Updated circulation policy for ${role}.`,
        data: { policy },
      });
    },
  };
}
