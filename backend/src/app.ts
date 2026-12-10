import type { PrismaClient } from "@prisma/client";
import cors from "cors";
import express from "express";
import { createAuthMiddleware } from "./middleware/authMiddleware.js";
import { createAdminRouter } from "./routes/adminRoutes.js";
import { createAnalyticsRouter } from "./routes/analyticsRoutes.js";
import { createAuthRouter } from "./routes/authRoutes.js";
import { createBeyondBooksRouter } from "./routes/beyondBooksRoutes.js";
import { createBookRouter } from "./routes/bookRoutes.js";
import { createCirculationRouter } from "./routes/circulationRoutes.js";
import { createCopyRouter } from "./routes/copyRoutes.js";
import { createDiscoveryRouter } from "./routes/discoveryRoutes.js";
import { createLocatorRouter } from "./routes/locatorRoutes.js";
import { createNexoraRouter } from "./routes/nexoraRoutes.js";
import { createResearchRouter } from "./routes/researchRoutes.js";
import type { AdminService } from "./services/adminService.js";
import { AnalyticsService, analyticsService } from "./services/analyticsService.js";
import type { AuthService } from "./services/authService.js";
import type { BeyondBooksService } from "./services/beyondBooksService.js";
import type { BookService } from "./services/bookService.js";
import type { CirculationService } from "./services/circulationService.js";
import type { CopyService } from "./services/copyService.js";
import type { DiscoveryService } from "./services/discoveryService.js";
import type { LocatorService } from "./services/locatorService.js";
import type { NexoraService } from "./services/nexoraService.js";
import type { ResearchService } from "./services/researchService.js";
import { errorHandler, notFoundHandler } from "./utils/errors.js";

export interface AppDependencies {
  db?: PrismaClient;
  books?: BookService;
  discovery?: DiscoveryService;
  locator?: LocatorService;
  research?: ResearchService;
  auth?: AuthService;
  copies?: CopyService;
  circulation?: CirculationService;
  admin?: AdminService;
  nexora?: NexoraService;
  analytics?: AnalyticsService;
  beyondBooks?: BeyondBooksService;
}

export function createApp(deps?: AppDependencies): express.Express {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: "256kb" }));

  app.get("/", (_req, res) => {
    res.json({
      message: "Welcome to NexusLib API",
      status: "Running",
    });
  });

  app.get("/api/health", (_req, res) => {
    res.json({
      success: true,
      message: "NexusLib backend is healthy",
    });
  });

  const authMw = deps?.db ? createAuthMiddleware(deps.db) : undefined;
  const requireAuth = authMw?.requireAuth;
  const requireRole = authMw?.requireRole;
  const optionalAuth = authMw?.optionalAuth;
  const analytics =
    deps?.analytics ??
    (deps?.db
      ? new AnalyticsService(deps.db)
      : deps?.books || deps?.discovery
        ? new AnalyticsService({} as PrismaClient)
        : analyticsService);

  app.use("/api/auth", createAuthRouter(deps?.auth, requireAuth));
  app.use(
    "/api/books",
    createBookRouter(
      deps?.books,
      deps?.copies,
      requireAuth,
      requireRole,
      optionalAuth,
      analytics
    )
  );
  app.use(
    "/api/discovery",
    createDiscoveryRouter(deps?.discovery, optionalAuth, analytics)
  );
  app.use("/api/copies", createCopyRouter(deps?.copies, requireAuth, requireRole));
  app.use("/api/circulation", createCirculationRouter(deps?.circulation, requireAuth));
  app.use("/api/admin", createAdminRouter(deps?.admin, requireAuth, requireRole));
  app.use(
    "/api/analytics",
    createAnalyticsRouter(analytics, optionalAuth, requireAuth, requireRole)
  );
  app.use(
    "/api/beyond-books",
    createBeyondBooksRouter(deps?.beyondBooks, optionalAuth, requireAuth, requireRole)
  );
  app.use("/api/locations", createLocatorRouter(deps?.locator, requireAuth, requireRole));
  app.use(
    "/api/research",
    createResearchRouter(deps?.research, optionalAuth, requireAuth)
  );
  app.use("/api/nexora", createNexoraRouter(deps?.nexora, optionalAuth, requireAuth));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
