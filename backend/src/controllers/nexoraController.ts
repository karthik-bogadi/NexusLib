import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authMiddleware.js";
import { type NexoraService, nexoraService } from "../services/nexoraService.js";
import type {
  NexoraChatTurn,
  NexoraConversationContext,
  PendingNexoraAction,
} from "../types/nexora.js";
import { AppError } from "../utils/errors.js";
import { resolvePublicAppBaseUrl } from "../utils/qr.js";

function sanitizeHistory(raw: unknown): NexoraChatTurn[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const clean: NexoraChatTurn[] = [];
  for (const item of raw.slice(-12)) {
    if (typeof item !== "object" || item === null) continue;
    const rec = item as Record<string, unknown>;
    if (
      (rec.role === "user" || rec.role === "assistant") &&
      typeof rec.content === "string"
    ) {
      clean.push({
        role: rec.role,
        content: rec.content.slice(0, 600),
      });
    }
  }
  return clean;
}

export function createNexoraControllers(service: NexoraService = nexoraService) {
  return {
    chat: async (req: AuthenticatedRequest, res: Response): Promise<void> => {
      if (typeof req.body !== "object" || req.body === null || Array.isArray(req.body)) {
        throw new AppError(400, "INVALID_REQUEST", "Request body must be a JSON object.");
      }
      const body = req.body as Record<string, unknown>;
      if (typeof body.message !== "string") {
        throw new AppError(400, "INVALID_MESSAGE", "Field 'message' must be a string.");
      }

      // Reject accidental password submission to AI chat endpoint
      if ("password" in body) {
        throw new AppError(
          400,
          "PASSWORD_NOT_ALLOWED_IN_CHAT",
          "Passwords must be submitted only through the protected authentication form, never in AI chat."
        );
      }

      const history = sanitizeHistory(body.history);
      const context =
        typeof body.context === "object" &&
        body.context !== null &&
        !Array.isArray(body.context)
          ? (body.context as NexoraConversationContext)
          : undefined;

      const originHeader = req.header("origin") ?? req.header("referer");
      const forwardedHost = req.header("x-forwarded-host");
      const forwardedProto = req.header("x-forwarded-proto");
      const hostHeader = req.header("host");

      let publicBaseUrl: string | undefined;
      try {
        publicBaseUrl = resolvePublicAppBaseUrl({
          ...(originHeader ? { originHeader } : {}),
          ...(forwardedHost ? { forwardedHost } : {}),
          ...(forwardedProto ? { forwardedProto } : {}),
          ...(hostHeader ? { hostHeader } : {}),
        });
      } catch {
        publicBaseUrl = undefined;
      }

      const result = await service.handleChat({
        message: body.message,
        history,
        ...(context ? { context } : {}),
        actor: req.user ?? null,
        ...(publicBaseUrl ? { publicBaseUrl } : {}),
      });

      res.json({
        success: true,
        data: result,
      });
    },

    confirmAction: async (
      req: AuthenticatedRequest,
      res: Response
    ): Promise<void> => {
      if (!req.user) {
        throw new AppError(401, "AUTH_REQUIRED", "Authentication required.");
      }
      if (typeof req.body !== "object" || req.body === null || Array.isArray(req.body)) {
        throw new AppError(400, "INVALID_REQUEST", "Request body must be a JSON object.");
      }
      const body = req.body as Record<string, unknown>;
      if (
        typeof body.pendingAction !== "object" ||
        body.pendingAction === null ||
        Array.isArray(body.pendingAction)
      ) {
        throw new AppError(
          400,
          "INVALID_ACTION",
          "Field 'pendingAction' is required."
        );
      }

      const context =
        typeof body.context === "object" &&
        body.context !== null &&
        !Array.isArray(body.context)
          ? (body.context as NexoraConversationContext)
          : undefined;

      const result = await service.confirmPendingAction({
        pendingAction: body.pendingAction as PendingNexoraAction,
        actor: req.user,
        ...(context ? { context } : {}),
      });

      res.json({
        success: true,
        data: result,
      });
    },
  };
}
