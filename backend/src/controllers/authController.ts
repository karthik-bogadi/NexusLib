import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import { type AuthService, authService } from "../services/authService.js";
import { AppError } from "../utils/errors.js";
import {
  validateLoginPayload,
  validateRegisterPayload,
  validateUpdateResearchInterestsPayload,
} from "../utils/authValidation.js";

export function createAuthControllers(service: AuthService = authService) {
  return {
    register: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      const input = validateRegisterPayload(req.body);
      const result = await service.register(input);

      res.status(201).json({
        success: true,
        message: "Account registered successfully.",
        data: result,
      });
    },

    login: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      const input = validateLoginPayload(req.body);
      const result = await service.login(input);

      res.json({
        success: true,
        message: "Signed in successfully.",
        data: result,
      });
    },

    me: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      if (!req.user) {
        throw new AppError(401, "AUTH_REQUIRED", "Authentication required.");
      }
      const profile = await service.getProfile(req.user.id);
      res.json({
        success: true,
        data: profile,
      });
    },

    logout: async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
      res.json({
        success: true,
        message: "Signed out successfully.",
      });
    },

    updateMyResearchInterests: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      if (!req.user) {
        throw new AppError(401, "AUTH_REQUIRED", "Authentication required.");
      }
      if (req.user.role !== "FACULTY") {
        throw new AppError(
          403,
          "FACULTY_ONLY",
          "Only authenticated Faculty accounts can update research areas & interests."
        );
      }
      const input = validateUpdateResearchInterestsPayload(req.body);
      const user = await service.updateFacultyResearchInterests(req.user.id, input);
      res.json({
        success: true,
        message: "Research interests updated successfully.",
        data: { user },
      });
    },
  };
}
