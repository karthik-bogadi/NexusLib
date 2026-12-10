import { Router } from "express";
import { createLocatorControllers } from "../controllers/locatorController.js";
import {
  requireAuth as defaultRequireAuth,
  requireRole as defaultRequireRole,
} from "../middleware/authMiddleware.js";
import type { LocatorService } from "../services/locatorService.js";

export function createLocatorRouter(
  service?: LocatorService,
  requireAuth = defaultRequireAuth,
  requireRole = defaultRequireRole
): Router {
  const router = Router();
  const c = createLocatorControllers(service);

  // Public read-only locator, Digital Shelf, directions, and public QR lookup
  router.get("/digital-shelf", c.getDigitalShelf);
  router.get("/books/:bookId", c.getBookLocations);
  router.get("/books/:bookId/nearest", c.findNearestCopy);
  router.get("/qr/resolve", c.resolvePublicQr);
  router.post("/qr/resolve", c.resolvePublicQr);

  // Admin-only structure, slot assignment, diagnostics, and Shelf QR label generation
  router.get(
    "/shelves/:shelfId/qr",
    requireAuth,
    requireRole("ADMIN"),
    c.getShelfQrCode
  );
  router.get(
    "/admin/overview",
    requireAuth,
    requireRole("ADMIN"),
    c.getAdminOverview
  );
  router.post(
    "/admin/buildings",
    requireAuth,
    requireRole("ADMIN"),
    c.createBuilding
  );
  router.post("/admin/floors", requireAuth, requireRole("ADMIN"), c.createFloor);
  router.patch(
    "/admin/floors/:floorId",
    requireAuth,
    requireRole("ADMIN"),
    c.updateFloor
  );
  router.post(
    "/admin/sections",
    requireAuth,
    requireRole("ADMIN"),
    c.createSection
  );
  router.post("/admin/racks", requireAuth, requireRole("ADMIN"), c.createRack);
  router.patch(
    "/admin/racks/:rackId",
    requireAuth,
    requireRole("ADMIN"),
    c.updateRack
  );
  router.post("/admin/shelves", requireAuth, requireRole("ADMIN"), c.createShelf);
  router.post(
    "/admin/shelves/:shelfId/slots",
    requireAuth,
    requireRole("ADMIN"),
    c.createSlots
  );
  router.post(
    "/admin/assign-copy",
    requireAuth,
    requireRole("ADMIN"),
    c.assignCopyToSlot
  );
  router.post(
    "/admin/unassign-copy",
    requireAuth,
    requireRole("ADMIN"),
    c.unassignCopy
  );

  return router;
}

export default createLocatorRouter();
