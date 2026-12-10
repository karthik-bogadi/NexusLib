import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ApiClientError,
  assignCopyLocation,
  createLibraryBuilding,
  createLibraryFloor,
  createLibraryRack,
  createLibrarySection,
  createLibraryShelf,
  createShelfSlots,
  fetchAdminLocationOverview,
  fetchShelfQrCode,
  unassignCopyLocation,
  updateLibraryFloor,
  updateLibraryRack,
} from "../api/booksApi";
import type { AdminLocationOverview, ShelfQrData } from "../types/library";
import { copyTextToClipboard } from "../utils/bookHelpers";
import {
  AlertIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  MapPinIcon,
  PlusIcon,
  PrinterIcon,
  QrCodeIcon,
  RefreshIcon,
} from "./Icons";

interface AdminLocationManagerProps {
  onCatalogueChanged: () => void;
}

type LocationSubTab = "assign" | "structure" | "shelves" | "diagnostics";

export function AdminLocationManager({
  onCatalogueChanged,
}: AdminLocationManagerProps) {
  const [subTab, setSubTab] = useState<LocationSubTab>("assign");
  const [overview, setOverview] = useState<AdminLocationOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // Assignment form state
  const [assignCopyId, setAssignCopyId] = useState("");
  const [assignSlotId, setAssignSlotId] = useState("");
  const [assignNotes, setAssignNotes] = useState("");

  // Building / Floor / Section / Rack forms
  const [bCode, setBCode] = useState("");
  const [bName, setBName] = useState("");
  const [bEntrance, setBEntrance] = useState("");

  const [fBuildingId, setFBuildingId] = useState("");
  const [fCode, setFCode] = useState("");
  const [fName, setFName] = useState("");
  const [fNumber, setFNumber] = useState("0");
  const [fEntranceX, setFEntranceX] = useState("8");
  const [fEntranceY, setFEntranceY] = useState("50");
  const [fNotes, setFNotes] = useState("");

  const [sFloorId, setSFloorId] = useState("");
  const [sCode, setSCode] = useState("");
  const [sName, setSName] = useState("");
  const [sCategory, setSCategory] = useState("");

  const [rSectionId, setRSectionId] = useState("");
  const [rCode, setRCode] = useState("");
  const [rName, setRName] = useState("");
  const [rAisle, setRAisle] = useState("");
  const [rMapX, setRMapX] = useState("24");
  const [rMapY, setRMapY] = useState("24");

  // Shelf & Slot creation
  const [shRackId, setShRackId] = useState("");
  const [shCode, setShCode] = useState("");
  const [shName, setShName] = useState("");
  const [shLevel, setShLevel] = useState("1");
  const [shCategory, setShCategory] = useState("");
  const [shCapacity, setShCapacity] = useState("10");
  const [shInitialSlots, setShInitialSlots] = useState("6");

  const [slotTargetShelfId, setSlotTargetShelfId] = useState("");
  const [slotBatchCount, setSlotBatchCount] = useState("4");

  // Edit Floor/Rack map coordinates quickly
  const [editFloorId, setEditFloorId] = useState("");
  const [editEntranceX, setEditEntranceX] = useState("8");
  const [editEntranceY, setEditEntranceY] = useState("50");
  const [editRackId, setEditRackId] = useState("");
  const [editRackX, setEditRackX] = useState("20");
  const [editRackY, setEditRackY] = useState("20");

  // Shelf QR modal
  const [shelfQr, setShelfQr] = useState<ShelfQrData | null>(null);
  const [copiedShelfToken, setCopiedShelfToken] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminLocationOverview();
      setOverview(data);

      const firstB = data.tree[0];
      if (firstB && !fBuildingId) setFBuildingId(firstB.id);
      const allFloors = data.tree.flatMap((b) => b.floors);
      if (allFloors[0] && !sFloorId) setSFloorId(allFloors[0].id);
      if (allFloors[0] && !editFloorId) {
        setEditFloorId(allFloors[0].id);
        setEditEntranceX(String(allFloors[0].entranceX ?? 8));
        setEditEntranceY(String(allFloors[0].entranceY ?? 50));
      }
      const allSecs = allFloors.flatMap((fl) => fl.sections);
      if (allSecs[0] && !rSectionId) setRSectionId(allSecs[0].id);
      const allRacks = allSecs.flatMap((sec) => sec.racks);
      if (allRacks[0] && !shRackId) setShRackId(allRacks[0].id);
      if (allRacks[0] && !editRackId) {
        setEditRackId(allRacks[0].id);
        setEditRackX(String(allRacks[0].mapX ?? 20));
        setEditRackY(String(allRacks[0].mapY ?? 20));
      }
      const allShelves = allRacks.flatMap((rk) => rk.shelves);
      if (allShelves[0] && !slotTargetShelfId)
        setSlotTargetShelfId(allShelves[0].id);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to load Admin location overview."
      );
    } finally {
      setLoading(false);
    }
  }, [
    editFloorId,
    editRackId,
    fBuildingId,
    rSectionId,
    sFloorId,
    shRackId,
    slotTargetShelfId,
  ]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleAssignSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!assignCopyId || !assignSlotId) return;
    setError(null);
    setBanner(null);
    try {
      const res = await assignCopyLocation({
        bookCopyId: assignCopyId,
        slotId: assignSlotId,
        ...(assignNotes.trim() ? { notes: assignNotes.trim() } : {}),
      });
      setBanner(
        `Copy ${res.copyCode} successfully ${res.action.toLowerCase()}.`
      );
      setAssignNotes("");
      onCatalogueChanged();
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not assign copy slot."
      );
    }
  };

  const handleUnassign = async (bookCopyId: string) => {
    setError(null);
    setBanner(null);
    try {
      const res = await unassignCopyLocation({ bookCopyId });
      setBanner(`Cleared shelf slot for copy ${res.copyCode}.`);
      onCatalogueChanged();
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to unassign copy."
      );
    }
  };

  const handleCreateBuilding = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBanner(null);
    try {
      await createLibraryBuilding({
        code: bCode,
        name: bName,
        ...(bEntrance.trim() ? { entranceLabel: bEntrance.trim() } : {}),
      });
      setBanner(`Created building "${bName}".`);
      setBCode("");
      setBName("");
      setBEntrance("");
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to create building."
      );
    }
  };

  const handleCreateFloor = async (e: FormEvent) => {
    e.preventDefault();
    if (!fBuildingId) return;
    setError(null);
    setBanner(null);
    try {
      await createLibraryFloor({
        buildingId: fBuildingId,
        code: fCode,
        name: fName,
        floorNumber: Number(fNumber) || 0,
        entranceX: fEntranceX !== "" ? Number(fEntranceX) : null,
        entranceY: fEntranceY !== "" ? Number(fEntranceY) : null,
        ...(fNotes.trim() ? { routeNotes: fNotes.trim() } : {}),
      });
      setBanner(`Created floor "${fName}".`);
      setFCode("");
      setFName("");
      setFNotes("");
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to create floor."
      );
    }
  };

  const handleCreateSection = async (e: FormEvent) => {
    e.preventDefault();
    if (!sFloorId) return;
    setError(null);
    setBanner(null);
    try {
      await createLibrarySection({
        floorId: sFloorId,
        code: sCode,
        name: sName,
        ...(sCategory.trim() ? { categoryName: sCategory.trim() } : {}),
      });
      setBanner(`Created section "${sName}".`);
      setSCode("");
      setSName("");
      setSCategory("");
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to create section."
      );
    }
  };

  const handleCreateRack = async (e: FormEvent) => {
    e.preventDefault();
    if (!rSectionId) return;
    setError(null);
    setBanner(null);
    try {
      await createLibraryRack({
        sectionId: rSectionId,
        code: rCode,
        name: rName,
        ...(rAisle.trim() ? { aisleLabel: rAisle.trim() } : {}),
        ...(rMapX !== "" ? { mapX: Number(rMapX) } : {}),
        ...(rMapY !== "" ? { mapY: Number(rMapY) } : {}),
        mapWidth: 14,
        mapHeight: 10,
      });
      setBanner(`Created rack ${rCode.toUpperCase()}.`);
      setRCode("");
      setRName("");
      setRAisle("");
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to create rack."
      );
    }
  };

  const handleUpdateFloorCoords = async (e: FormEvent) => {
    e.preventDefault();
    if (!editFloorId) return;
    setError(null);
    setBanner(null);
    try {
      await updateLibraryFloor(editFloorId, {
        entranceX: editEntranceX !== "" ? Number(editEntranceX) : null,
        entranceY: editEntranceY !== "" ? Number(editEntranceY) : null,
      });
      setBanner("Updated floor entrance coordinates.");
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to update floor."
      );
    }
  };

  const handleUpdateRackCoords = async (e: FormEvent) => {
    e.preventDefault();
    if (!editRackId) return;
    setError(null);
    setBanner(null);
    try {
      await updateLibraryRack(editRackId, {
        mapX: editRackX !== "" ? Number(editRackX) : null,
        mapY: editRackY !== "" ? Number(editRackY) : null,
      });
      setBanner("Updated rack map position.");
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to update rack."
      );
    }
  };

  const handleCreateShelf = async (e: FormEvent) => {
    e.preventDefault();
    if (!shRackId) return;
    setError(null);
    setBanner(null);
    try {
      await createLibraryShelf({
        rackId: shRackId,
        code: shCode,
        name: shName,
        levelNumber: Number(shLevel) || 1,
        ...(shCategory.trim() ? { categoryName: shCategory.trim() } : {}),
        capacity: Number(shCapacity) || 10,
        initialSlotsCount: Number(shInitialSlots) || 6,
      });
      setBanner(`Created Shelf ${shCode.toUpperCase()} with initial slots.`);
      setShCode("");
      setShName("");
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to create shelf."
      );
    }
  };

  const handleCreateSlots = async (e: FormEvent) => {
    e.preventDefault();
    if (!slotTargetShelfId) return;
    setError(null);
    setBanner(null);
    try {
      const res = await createShelfSlots(slotTargetShelfId, {
        count: Number(slotBatchCount) || 1,
      });
      setBanner(`Added ${res.slots.length} new slot(s).`);
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to add slots."
      );
    }
  };

  const handleOpenShelfQr = async (shelfId: string) => {
    setError(null);
    try {
      const qr = await fetchShelfQrCode(shelfId);
      setShelfQr(qr);
      setCopiedShelfToken(false);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to generate Shelf QR."
      );
    }
  };

  const allBuildings = overview?.tree ?? [];
  const allFloors = allBuildings.flatMap((b) =>
    b.floors.map((fl) => ({ ...fl, buildingName: b.name, buildingCode: b.code }))
  );
  const allSections = allFloors.flatMap((fl) =>
    fl.sections.map((sec) => ({
      ...sec,
      floorLabel: `${fl.buildingCode} · ${fl.floorNumber}F (${fl.name})`,
    }))
  );
  const allRacks = allSections.flatMap((sec) =>
    sec.racks.map((rk) => ({
      ...rk,
      sectionLabel: `${sec.floorLabel} · ${sec.name}`,
    }))
  );
  const allShelves = allRacks.flatMap((rk) =>
    rk.shelves.map((sh) => ({
      ...sh,
      rackCode: rk.code,
      rackLabel: `${rk.sectionLabel} · Rack ${rk.code}`,
    }))
  );
  const allSlots = allShelves.flatMap((sh) =>
    sh.slots.map((sl) => ({
      ...sl,
      shelfCode: sh.code,
      rackCode: sh.rackCode,
      fullLabel: `Rack ${sh.rackCode} / Shelf ${sh.code} / Slot ${sl.slotCode} ${
        sl.copyCode ? `[Occupied by ${sl.copyCode}]` : "[Empty]"
      }`,
    }))
  );
  const assignedCopies = allSlots.filter((sl) => Boolean(sl.bookCopyId));
  const allCopiesSelectable = [
    ...(overview?.unassignedCopies.map((c) => ({
      id: c.id,
      label: `[UNASSIGNED] ${c.copyCode} — ${c.bookTitle} (${c.status})`,
    })) ?? []),
    ...assignedCopies.map((sl) => ({
      id: sl.bookCopyId!,
      label: `[${sl.rackCode}/${sl.shelfCode}/#${sl.slotCode}] ${sl.copyCode} — ${sl.bookTitle ?? ""} (${sl.copyStatus})`,
    })),
  ];

  return (
    <div className="admin-panel-card sl-admin-manager">
      <div className="admin-section-bar">
        <div>
          <span className="badge badge-category">
            SMART BOOK LOCATOR INFRASTRUCTURE
          </span>
          <h3>Physical Library Locations, Floor Maps &amp; Shelf Slots</h3>
          <p className="dashboard-sub">
            Configure buildings, floors, sections, racks, shelves, and assign physical BookCopy records to slots. Borrowed copies retain their home slot.
          </p>
        </div>

        <button
          type="button"
          className="secondary-btn btn-sm"
          onClick={() => void loadOverview()}
        >
          <RefreshIcon className="icon-xs" />
          <span>Refresh Locations</span>
        </button>
      </div>

      <div className="dashboard-tabs" role="tablist">
        <button
          type="button"
          className={`dashboard-tab ${subTab === "assign" ? "active" : ""}`}
          onClick={() => setSubTab("assign")}
        >
          Assign &amp; Move Copies ({overview?.unassignedCopies.length ?? 0} unassigned)
        </button>
        <button
          type="button"
          className={`dashboard-tab ${subTab === "structure" ? "active" : ""}`}
          onClick={() => setSubTab("structure")}
        >
          Buildings, Floors, Sections &amp; Racks
        </button>
        <button
          type="button"
          className={`dashboard-tab ${subTab === "shelves" ? "active" : ""}`}
          onClick={() => setSubTab("shelves")}
        >
          Shelves, Slots &amp; Shelf QR ({allShelves.length})
        </button>
        <button
          type="button"
          className={`dashboard-tab ${subTab === "diagnostics" ? "active" : ""}`}
          onClick={() => setSubTab("diagnostics")}
        >
          Unassigned, Conflicts &amp; History ({overview?.conflicts.length ?? 0})
        </button>
      </div>

      {banner && (
        <div className="success-banner" role="status">
          <span>{banner}</span>
          <button
            type="button"
            className="banner-dismiss"
            onClick={() => setBanner(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="form-error-banner" role="alert">
          <AlertIcon className="icon-xs" />
          <span>{error}</span>
        </div>
      )}

      {loading && !overview ? (
        <p className="dashboard-sub">Loading library location hierarchy...</p>
      ) : (
        <>
          {/* SUBTAB 1: ASSIGN & MOVE COPY SLOTS */}
          {subTab === "assign" && (
            <div className="sl-admin-subgrid">
              <form className="sl-admin-box" onSubmit={handleAssignSubmit}>
                <h4>Assign or Reposition Physical Copy</h4>
                <div className="form-grid">
                  <label className="form-field span-2">
                    <span>Physical Book Copy *</span>
                    <select
                      required
                      value={assignCopyId}
                      onChange={(e) => setAssignCopyId(e.target.value)}
                    >
                      <option value="">Select physical copy...</option>
                      {allCopiesSelectable.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="form-field span-2">
                    <span>Destination Shelf Slot *</span>
                    <select
                      required
                      value={assignSlotId}
                      onChange={(e) => setAssignSlotId(e.target.value)}
                    >
                      <option value="">Select empty destination slot...</option>
                      {allSlots
                        .filter((sl) => sl.isActive && !sl.bookCopyId)
                        .map((sl) => (
                          <option key={sl.id} value={sl.id}>
                            Rack {sl.rackCode} &middot; Shelf {sl.shelfCode}{" "}
                            &middot; Slot {sl.slotCode}
                          </option>
                        ))}
                    </select>
                  </label>

                  <label className="form-field span-2">
                    <span>Movement Note (optional)</span>
                    <input
                      type="text"
                      value={assignNotes}
                      onChange={(e) => setAssignNotes(e.target.value)}
                      placeholder="e.g. Shifted to ground-floor reserve shelf"
                    />
                  </label>
                </div>

                <div className="form-actions">
                  <button type="submit" className="primary-btn btn-sm">
                    <MapPinIcon className="icon-xs" />
                    <span>Save Copy Location</span>
                  </button>
                </div>
              </form>

              <div className="sl-admin-box">
                <h4>Assigned Copy Locations ({assignedCopies.length})</h4>
                <div className="table-scroll">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Copy Code</th>
                        <th>Book</th>
                        <th>Location</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {assignedCopies.slice(0, 25).map((sl) => (
                        <tr key={sl.id}>
                          <td>
                            <code>{sl.copyCode}</code>
                          </td>
                          <td>{sl.bookTitle}</td>
                          <td>
                            Rack {sl.rackCode} / Shelf {sl.shelfCode} / Slot{" "}
                            {sl.slotCode}
                          </td>
                          <td>{sl.copyStatus}</td>
                          <td>
                            {sl.bookCopyId && (
                              <button
                                type="button"
                                className="secondary-btn btn-sm"
                                onClick={() => void handleUnassign(sl.bookCopyId!)}
                              >
                                Clear
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* SUBTAB 2: LIBRARY BUILDINGS, FLOORS, SECTIONS & RACKS */}
          {subTab === "structure" && (
            <div className="sl-admin-structure-grid">
              <form className="sl-admin-box" onSubmit={handleCreateBuilding}>
                <h4>1. Add Library Building</h4>
                <div className="form-grid">
                  <label className="form-field">
                    <span>Code *</span>
                    <input
                      type="text"
                      required
                      value={bCode}
                      onChange={(e) => setBCode(e.target.value)}
                      placeholder="ANNEX"
                    />
                  </label>
                  <label className="form-field">
                    <span>Building Name *</span>
                    <input
                      type="text"
                      required
                      value={bName}
                      onChange={(e) => setBName(e.target.value)}
                      placeholder="Engineering Annex"
                    />
                  </label>
                  <label className="form-field span-2">
                    <span>Entrance Label</span>
                    <input
                      type="text"
                      value={bEntrance}
                      onChange={(e) => setBEntrance(e.target.value)}
                      placeholder="South Gate Lobby"
                    />
                  </label>
                </div>
                <div className="form-actions">
                  <button type="submit" className="primary-btn btn-sm">
                    <PlusIcon className="icon-xs" />
                    <span>Add Building</span>
                  </button>
                </div>
              </form>

              <form className="sl-admin-box" onSubmit={handleCreateFloor}>
                <h4>2. Add Floor &amp; Entrance Point</h4>
                <div className="form-grid">
                  <label className="form-field span-2">
                    <span>Building *</span>
                    <select
                      required
                      value={fBuildingId}
                      onChange={(e) => setFBuildingId(e.target.value)}
                    >
                      {allBuildings.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.code})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="form-field">
                    <span>Floor Code *</span>
                    <input
                      type="text"
                      required
                      value={fCode}
                      onChange={(e) => setFCode(e.target.value)}
                      placeholder="2F"
                    />
                  </label>
                  <label className="form-field">
                    <span>Floor Name *</span>
                    <input
                      type="text"
                      required
                      value={fName}
                      onChange={(e) => setFName(e.target.value)}
                      placeholder="Second Floor"
                    />
                  </label>
                  <label className="form-field">
                    <span>Floor #</span>
                    <input
                      type="number"
                      value={fNumber}
                      onChange={(e) => setFNumber(e.target.value)}
                    />
                  </label>
                  <label className="form-field">
                    <span>Entrance X / Y (0–100)</span>
                    <div className="sl-inline-pair">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={fEntranceX}
                        onChange={(e) => setFEntranceX(e.target.value)}
                      />
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={fEntranceY}
                        onChange={(e) => setFEntranceY(e.target.value)}
                      />
                    </div>
                  </label>
                  <label className="form-field span-2">
                    <span>Route Notes</span>
                    <input
                      type="text"
                      value={fNotes}
                      onChange={(e) => setFNotes(e.target.value)}
                      placeholder="Take central lift to Level 2"
                    />
                  </label>
                </div>
                <div className="form-actions">
                  <button type="submit" className="primary-btn btn-sm">
                    <PlusIcon className="icon-xs" />
                    <span>Add Floor</span>
                  </button>
                </div>
              </form>

              <form className="sl-admin-box" onSubmit={handleCreateSection}>
                <h4>3. Add Section &amp; Link Category</h4>
                <div className="form-grid">
                  <label className="form-field span-2">
                    <span>Floor *</span>
                    <select
                      required
                      value={sFloorId}
                      onChange={(e) => setSFloorId(e.target.value)}
                    >
                      {allFloors.map((fl) => (
                        <option key={fl.id} value={fl.id}>
                          {fl.buildingName} &middot; {fl.name} ({fl.code})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="form-field">
                    <span>Section Code *</span>
                    <input
                      type="text"
                      required
                      value={sCode}
                      onChange={(e) => setSCode(e.target.value)}
                      placeholder="ELE"
                    />
                  </label>
                  <label className="form-field">
                    <span>Section Name *</span>
                    <input
                      type="text"
                      required
                      value={sName}
                      onChange={(e) => setSName(e.target.value)}
                      placeholder="Electronics Wing"
                    />
                  </label>
                  <label className="form-field span-2">
                    <span>Linked NexusLib Category</span>
                    <input
                      type="text"
                      value={sCategory}
                      onChange={(e) => setSCategory(e.target.value)}
                      placeholder="e.g. Machine Learning"
                    />
                  </label>
                </div>
                <div className="form-actions">
                  <button type="submit" className="primary-btn btn-sm">
                    <PlusIcon className="icon-xs" />
                    <span>Add Section</span>
                  </button>
                </div>
              </form>

              <form className="sl-admin-box" onSubmit={handleCreateRack}>
                <h4>4. Add Rack &amp; Map Coordinates</h4>
                <div className="form-grid">
                  <label className="form-field span-2">
                    <span>Section *</span>
                    <select
                      required
                      value={rSectionId}
                      onChange={(e) => setRSectionId(e.target.value)}
                    >
                      {allSections.map((sec) => (
                        <option key={sec.id} value={sec.id}>
                          {sec.floorLabel} &middot; {sec.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="form-field">
                    <span>Rack Code *</span>
                    <input
                      type="text"
                      required
                      value={rCode}
                      onChange={(e) => setRCode(e.target.value)}
                      placeholder="E01"
                    />
                  </label>
                  <label className="form-field">
                    <span>Rack Name *</span>
                    <input
                      type="text"
                      required
                      value={rName}
                      onChange={(e) => setRName(e.target.value)}
                      placeholder="Electronics Bay E01"
                    />
                  </label>
                  <label className="form-field">
                    <span>Aisle Label</span>
                    <input
                      type="text"
                      value={rAisle}
                      onChange={(e) => setRAisle(e.target.value)}
                      placeholder="Aisle 5"
                    />
                  </label>
                  <label className="form-field">
                    <span>Map X / Y (0–100)</span>
                    <div className="sl-inline-pair">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={rMapX}
                        onChange={(e) => setRMapX(e.target.value)}
                      />
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={rMapY}
                        onChange={(e) => setRMapY(e.target.value)}
                      />
                    </div>
                  </label>
                </div>
                <div className="form-actions">
                  <button type="submit" className="primary-btn btn-sm">
                    <PlusIcon className="icon-xs" />
                    <span>Add Rack</span>
                  </button>
                </div>
              </form>

              <form className="sl-admin-box" onSubmit={handleUpdateFloorCoords}>
                <h4>Configure Existing Floor Map Coordinates</h4>
                <div className="form-grid">
                  <label className="form-field span-2">
                    <span>Floor</span>
                    <select
                      value={editFloorId}
                      onChange={(e) => {
                        setEditFloorId(e.target.value);
                        const match = allFloors.find((f) => f.id === e.target.value);
                        if (match) {
                          setEditEntranceX(
                            match.entranceX !== null ? String(match.entranceX) : ""
                          );
                          setEditEntranceY(
                            match.entranceY !== null ? String(match.entranceY) : ""
                          );
                        }
                      }}
                    >
                      {allFloors.map((fl) => (
                        <option key={fl.id} value={fl.id}>
                          {fl.buildingName} &middot; {fl.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="form-field">
                    <span>Entrance X (empty clears)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={editEntranceX}
                      onChange={(e) => setEditEntranceX(e.target.value)}
                    />
                  </label>
                  <label className="form-field">
                    <span>Entrance Y</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={editEntranceY}
                      onChange={(e) => setEditEntranceY(e.target.value)}
                    />
                  </label>
                </div>
                <div className="form-actions">
                  <button type="submit" className="secondary-btn btn-sm">
                    Update Floor Coordinates
                  </button>
                </div>
              </form>

              <form className="sl-admin-box" onSubmit={handleUpdateRackCoords}>
                <h4>Configure Existing Rack Coordinates</h4>
                <div className="form-grid">
                  <label className="form-field span-2">
                    <span>Rack</span>
                    <select
                      value={editRackId}
                      onChange={(e) => {
                        setEditRackId(e.target.value);
                        const match = allRacks.find((r) => r.id === e.target.value);
                        if (match) {
                          setEditRackX(match.mapX !== null ? String(match.mapX) : "");
                          setEditRackY(match.mapY !== null ? String(match.mapY) : "");
                        }
                      }}
                    >
                      {allRacks.map((rk) => (
                        <option key={rk.id} value={rk.id}>
                          Rack {rk.code} — {rk.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="form-field">
                    <span>Map X</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={editRackX}
                      onChange={(e) => setEditRackX(e.target.value)}
                    />
                  </label>
                  <label className="form-field">
                    <span>Map Y</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={editRackY}
                      onChange={(e) => setEditRackY(e.target.value)}
                    />
                  </label>
                </div>
                <div className="form-actions">
                  <button type="submit" className="secondary-btn btn-sm">
                    Update Rack Coordinates
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* SUBTAB 3: SHELVES, BATCH SLOTS & SHELF QR */}
          {subTab === "shelves" && (
            <div className="sl-admin-subgrid">
              <div>
                <form className="sl-admin-box" onSubmit={handleCreateShelf}>
                  <h4>Create Shelf (Generates Unique Shelf QR)</h4>
                  <div className="form-grid">
                    <label className="form-field span-2">
                      <span>Parent Rack *</span>
                      <select
                        required
                        value={shRackId}
                        onChange={(e) => setShRackId(e.target.value)}
                      >
                        {allRacks.map((rk) => (
                          <option key={rk.id} value={rk.id}>
                            Rack {rk.code} ({rk.name})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="form-field">
                      <span>Shelf Code *</span>
                      <input
                        type="text"
                        required
                        value={shCode}
                        onChange={(e) => setShCode(e.target.value)}
                        placeholder="03"
                      />
                    </label>
                    <label className="form-field">
                      <span>Shelf Name *</span>
                      <input
                        type="text"
                        required
                        value={shName}
                        onChange={(e) => setShName(e.target.value)}
                        placeholder="Shelf 03 (Deep Learning)"
                      />
                    </label>
                    <label className="form-field">
                      <span>Level #</span>
                      <input
                        type="number"
                        min={1}
                        max={25}
                        value={shLevel}
                        onChange={(e) => setShLevel(e.target.value)}
                      />
                    </label>
                    <label className="form-field">
                      <span>Category Label</span>
                      <input
                        type="text"
                        value={shCategory}
                        onChange={(e) => setShCategory(e.target.value)}
                        placeholder="e.g. Machine Learning"
                      />
                    </label>
                    <label className="form-field">
                      <span>Capacity</span>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={shCapacity}
                        onChange={(e) => setShCapacity(e.target.value)}
                      />
                    </label>
                    <label className="form-field">
                      <span>Initial Slots</span>
                      <input
                        type="number"
                        min={0}
                        max={50}
                        value={shInitialSlots}
                        onChange={(e) => setShInitialSlots(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="form-actions">
                    <button type="submit" className="primary-btn btn-sm">
                      <PlusIcon className="icon-xs" />
                      <span>Create Shelf &amp; Slots</span>
                    </button>
                  </div>
                </form>

                <form className="sl-admin-box" onSubmit={handleCreateSlots}>
                  <h4>Add Additional Slots to Existing Shelf</h4>
                  <div className="form-grid">
                    <label className="form-field span-2">
                      <span>Shelf</span>
                      <select
                        value={slotTargetShelfId}
                        onChange={(e) => setSlotTargetShelfId(e.target.value)}
                      >
                        {allShelves.map((sh) => (
                          <option key={sh.id} value={sh.id}>
                            Rack {sh.rackCode} · Shelf {sh.code} ({sh.slots.length}/
                            {sh.capacity} slots)
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="form-field span-2">
                      <span>Slots to Add (1–20)</span>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={slotBatchCount}
                        onChange={(e) => setSlotBatchCount(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="form-actions">
                    <button type="submit" className="secondary-btn btn-sm">
                      <PlusIcon className="icon-xs" />
                      <span>Append Numbered Slots</span>
                    </button>
                  </div>
                </form>
              </div>

              <div className="sl-admin-box">
                <h4>Configured Shelves &amp; Shelf QR Labels ({allShelves.length})</h4>
                <div className="table-scroll">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Rack &amp; Shelf</th>
                        <th>Category</th>
                        <th>Occupancy</th>
                        <th>Shelf QR</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allShelves.map((sh) => {
                        const occupied = sh.slots.filter((s) => Boolean(s.bookCopyId)).length;
                        return (
                          <tr key={sh.id}>
                            <td>
                              <strong>
                                Rack {sh.rackCode} / Shelf {sh.code}
                              </strong>
                              <div className="table-sub">{sh.name}</div>
                            </td>
                            <td>{sh.categoryName ?? "—"}</td>
                            <td>
                              {occupied}/{sh.slots.length} slots (cap {sh.capacity})
                            </td>
                            <td>
                              <button
                                type="button"
                                className="secondary-btn btn-sm"
                                onClick={() => void handleOpenShelfQr(sh.id)}
                              >
                                <QrCodeIcon className="icon-xs" />
                                <span>Shelf QR</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* SUBTAB 4: DIAGNOSTICS — UNASSIGNED COPIES, CONFLICTS & LOCATION HISTORY */}
          {subTab === "diagnostics" && overview && (
            <div className="sl-admin-subgrid">
              <div className="sl-admin-box">
                <h4>
                  Unassigned Physical Copies ({overview.unassignedCopies.length})
                </h4>
                {overview.unassignedCopies.length === 0 ? (
                  <p className="table-sub">
                    Every physical copy has an assigned library location.
                  </p>
                ) : (
                  <div className="table-scroll">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Copy Code</th>
                          <th>Book</th>
                          <th>Status</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overview.unassignedCopies.map((u) => (
                          <tr key={u.id}>
                            <td>
                              <code>{u.copyCode}</code>
                            </td>
                            <td>
                              <strong>{u.bookTitle}</strong>
                              <div className="table-sub">{u.bookCategory}</div>
                            </td>
                            <td>{u.status}</td>
                            <td>
                              <button
                                type="button"
                                className="primary-btn btn-sm"
                                onClick={() => {
                                  setAssignCopyId(u.id);
                                  setSubTab("assign");
                                }}
                              >
                                Assign Slot
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <h4 style={{ marginTop: "1rem" }}>
                  Location Diagnostics &amp; Conflicts ({overview.conflicts.length})
                </h4>
                {overview.conflicts.length === 0 ? (
                  <p className="table-sub">No location anomalies detected.</p>
                ) : (
                  <ul className="sl-conflicts-list">
                    {overview.conflicts.map((c, idx) => (
                      <li key={idx} className={`sl-conflict-item ${c.severity}`}>
                        <strong>{c.entityLabel}:</strong> {c.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="sl-admin-box">
                <h4>
                  Recent Copy Location History ({overview.recentHistory.length})
                </h4>
                {overview.recentHistory.length === 0 ? (
                  <p className="table-sub">
                    Location assignment/movement events will appear here.
                  </p>
                ) : (
                  <div className="table-scroll">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Action</th>
                          <th>Copy &amp; Book</th>
                          <th>Location</th>
                          <th>By / Date</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overview.recentHistory.map((h) => (
                          <tr key={h.id}>
                            <td>
                              <span className="badge badge-level-subtle">
                                {h.action}
                              </span>
                            </td>
                            <td>
                              <code>{h.copyCode}</code>
                              <div className="table-sub">{h.bookTitle}</div>
                            </td>
                            <td>{h.locationLabel}</td>
                            <td>
                              <div>{h.performedBy?.name ?? "System"}</div>
                              <div className="table-sub">
                                {new Date(h.createdAt).toLocaleString()}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Shelf QR Modal */}
      {shelfQr && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShelfQr(null);
          }}
        >
          <div className="modal-card qr-modal">
            <button
              type="button"
              className="modal-close-btn"
              onClick={() => setShelfQr(null)}
              aria-label="Close Shelf QR"
            >
              <CloseIcon className="icon-sm" />
            </button>
            <h3>
              Shelf QR Label — Rack {shelfQr.rackCode} / Shelf{" "}
              {shelfQr.shelfCode}
            </h3>
            <p className="dashboard-sub">
              {shelfQr.buildingName} &middot; {shelfQr.floorName} &middot;{" "}
              {shelfQr.sectionName}
            </p>
            <div className="qr-preview-box">
              <img
                src={shelfQr.qrPngDataUrl}
                alt={`Shelf QR for ${shelfQr.shelfName}`}
                className="qr-preview-img"
              />
              <div className="qr-token-copy-row">
                <code className="qr-preview-token">{shelfQr.qrToken}</code>
                <button
                  type="button"
                  className="secondary-btn btn-sm copy-token-btn"
                  onClick={async () => {
                    const ok = await copyTextToClipboard(shelfQr.qrToken);
                    if (ok) setCopiedShelfToken(true);
                  }}
                >
                  {copiedShelfToken ? (
                    <>
                      <CheckIcon className="icon-xs" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <CopyIcon className="icon-xs" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <small className="table-sub">{shelfQr.qrUrl}</small>
            </div>
            <div className="qr-modal-actions">
              <button
                type="button"
                className="secondary-btn btn-sm"
                onClick={() => {
                  const link = document.createElement("a");
                  link.href = shelfQr.qrPngDataUrl;
                  link.download = `shelf-${shelfQr.rackCode}-${shelfQr.shelfCode}-qr.png`;
                  link.click();
                }}
              >
                <DownloadIcon className="icon-xs" />
                <span>Download PNG</span>
              </button>
              <button
                type="button"
                className="secondary-btn btn-sm"
                onClick={() => {
                  const blob = new Blob([shelfQr.qrSvg], {
                    type: "image/svg+xml",
                  });
                  const url = URL.createObjectURL(blob);
                  const link = document.createElement("a");
                  link.href = url;
                  link.download = `shelf-${shelfQr.rackCode}-${shelfQr.shelfCode}-qr.svg`;
                  link.click();
                  URL.revokeObjectURL(url);
                }}
              >
                <DownloadIcon className="icon-xs" />
                <span>Download SVG</span>
              </button>
              <button
                type="button"
                className="primary-btn btn-sm"
                onClick={() => window.print()}
              >
                <PrinterIcon className="icon-xs" />
                <span>Print Label</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
