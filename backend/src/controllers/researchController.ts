import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import {
  type ResearchService,
  researchService,
} from "../services/researchService.js";
import type { ResearchLevel } from "../types/research.js";
import { parseResearchInterestsInput } from "../utils/authValidation.js";
import { AppError } from "../utils/errors.js";

function parseLevel(raw: unknown): ResearchLevel | undefined {
  if (raw === "beginner" || raw === "intermediate" || raw === "advanced") {
    return raw;
  }
  return undefined;
}

export function createResearchControllers(
  service: ResearchService = researchService
) {
  return {
    runCompass: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const query = typeof body.query === "string" ? body.query : "";
      const academicLevel = parseLevel(body.academicLevel);

      const data = await service.runCompass({
        query,
        ...(academicLevel ? { academicLevel } : {}),
        actor: req.user ?? null,
      });

      res.json({ success: true, data });
    },

    simplifyPaper: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const title = typeof body.title === "string" ? body.title : "";
      const abstract = typeof body.abstract === "string" ? body.abstract : null;
      const level = parseLevel(body.level) ?? "beginner";

      const simplification = await service.simplifyPaper({
        title,
        abstract,
        level,
      });

      res.json({ success: true, data: { simplification } });
    },

    listFaculty: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      const topic =
        typeof req.query.topic === "string" && req.query.topic.trim()
          ? req.query.topic.trim()
          : undefined;

      const faculty = await service.listFacultyProfiles(
        req.user ?? null,
        topic
      );

      res.json({ success: true, data: { faculty } });
    },

    getMyResearchProfile: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      if (!req.user) {
        throw new AppError(401, "AUTH_REQUIRED", "Authentication required.");
      }
      const profile = await service.getStudentProfile(req.user.id);
      res.json({ success: true, data: { profile } });
    },

    updateMyResearchProfile: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      if (!req.user) {
        throw new AppError(401, "AUTH_REQUIRED", "Authentication required.");
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const interests =
        body.interests !== undefined
          ? parseResearchInterestsInput(body.interests)
          : undefined;
      const preferredDomains =
        body.preferredDomains !== undefined
          ? parseResearchInterestsInput(body.preferredDomains)
          : undefined;
      const academicLevel = parseLevel(body.academicLevel);

      const profile = await service.updateStudentProfile(req.user.id, {
        ...(interests !== undefined ? { interests } : {}),
        ...(preferredDomains !== undefined ? { preferredDomains } : {}),
        ...(academicLevel ? { academicLevel } : {}),
      });

      res.json({
        success: true,
        message: "Research profile updated.",
        data: { profile },
      });
    },
  };
}
