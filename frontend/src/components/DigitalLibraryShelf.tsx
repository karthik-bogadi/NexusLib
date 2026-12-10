import { useCallback, useEffect, useState } from "react";
import {
  ApiClientError,
  assignCopyLocation,
  deleteBookRecord,
  fetchAdminLocationOverview,
  fetchDigitalShelf,
  fetchShelfQrCode,
  updateAdminCopy,
  updateBookDetails,
} from "../api/booksApi";
import { useAuth } from "../context/AuthContext";
import type {
  AdminLocationOverview,
  Book,
  CopyStatus,
  DigitalShelfResponse,
  DigitalShelfRow,
  DigitalShelfSlotItem,
  ShelfQrData,
} from "../types/library";
import { copyTextToClipboard, getCoverPalette } from "../utils/bookHelpers";
import {
  AlertIcon,
  BookshelfIcon,
  CheckIcon,
  CloseIcon,
  CompassIcon,
  CopyIcon,
  DownloadIcon,
  MapPinIcon,
  PlusIcon,
  PrinterIcon,
  QrCodeIcon,
  RefreshIcon,
  SearchIcon,
  ShieldIcon,
  TrashIcon,
} from "./Icons";

interface DigitalLibraryShelfProps {
  initialCategory?: string;
  initialRackCode?: string;
  initialShelfCode?: string;
  highlightedBookId?: string | null;
  highlightedCopyId?: string | null;
  refreshToken?: number;
  onLocateBook: (book: Book, copyId?: string) => void;
  onOpenBookDetails: (book: Book, copyId?: string) => void;
  onOpenAddBook?: () => void;
  onCatalogueChanged?: () => void;
}

function getShortSpineTitle(title: string): string {
  const cleaned = title.split(":")[0]?.trim() || title;
  return cleaned.length > 26 ? `${cleaned.slice(0, 24)}…` : cleaned;
}

export function DigitalLibraryShelf({
  initialCategory = "",
  initialRackCode = "",
  initialShelfCode = "",
  highlightedBookId = null,
  highlightedCopyId = null,
  refreshToken = 0,
  onLocateBook,
  onOpenBookDetails,
  onOpenAddBook,
  onCatalogueChanged,
}: DigitalLibraryShelfProps) {
  const { user } = useAuth();
  const isAdmin = user?.role === "ADMIN";

  const [shelfData, setShelfData] = useState<DigitalShelfResponse | null>(null);
  const [adminOverview, setAdminOverview] = useState<AdminLocationOverview | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // Filters
  const [buildingId, setBuildingId] = useState("");
  const [floorId, setFloorId] = useState("");
  const [category, setCategory] = useState(initialCategory);
  const [rackId, setRackId] = useState("");
  const [searchQ, setSearchQ] = useState("");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [sortBy, setSortBy] = useState<"slot" | "title" | "availability">("slot");

  // Selection & Modals
  const [selectedSlot, setSelectedSlot] = useState<DigitalShelfSlotItem | null>(
    null
  );
  const [shelfQrModal, setShelfQrModal] = useState<ShelfQrData | null>(null);
  const [copiedShelfQr, setCopiedShelfQr] = useState(false);

  // Admin inline controls for selected spine / empty slot
  const [assignCopyId, setAssignCopyId] = useState("");
  const [editBookCategory, setEditBookCategory] = useState("");
  const [moveTargetSlotId, setMoveTargetSlotId] = useState("");
  const [adminBusy, setAdminBusy] = useState(false);

  useEffect(() => {
    setCategory(initialCategory);
  }, [initialCategory]);

  const loadShelf = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchDigitalShelf({
        ...(buildingId ? { buildingId } : {}),
        ...(floorId ? { floorId } : {}),
        ...(category ? { category } : {}),
        ...(rackId ? { rackId } : {}),
        ...(searchQ.trim() ? { q: searchQ.trim() } : {}),
        ...(availableOnly ? { availableOnly: true } : {}),
        sortBy,
      });
      setShelfData(data);

      // If caller specified a rackCode (from floor map or NEXORA) apply rack filter once
      if (!rackId && initialRackCode) {
        const matchedRack = data.racks.find(
          (r) => r.code.toLowerCase() === initialRackCode.toLowerCase()
        );
        if (matchedRack) {
          setRackId(matchedRack.id);
        }
      }

      if (isAdmin) {
        const adm = await fetchAdminLocationOverview();
        setAdminOverview(adm);
      } else {
        setAdminOverview(null);
      }

      // Auto-select highlighted copy/book or matching initialShelfCode slot
      setSelectedSlot((curr) => {
        const allSlots = data.shelves.flatMap((sh) => sh.slots);
        if (highlightedCopyId) {
          const hit = allSlots.find((s) => s.copy?.id === highlightedCopyId);
          if (hit) return hit;
        }
        if (highlightedBookId) {
          const hit = allSlots.find((s) => s.copy?.book.id === highlightedBookId);
          if (hit) return hit;
        }
        if (initialShelfCode && !curr) {
          const matchingShelf = data.shelves.find(
            (sh) =>
              sh.code.toLowerCase() === initialShelfCode.toLowerCase() ||
              sh.rackCode.toLowerCase() === initialRackCode.toLowerCase()
          );
          const firstAssigned = matchingShelf?.slots.find((s) => s.copy);
          if (firstAssigned) return firstAssigned;
        }
        if (curr) {
          const refreshed = allSlots.find((s) => s.slotId === curr.slotId);
          if (refreshed) return refreshed;
        }
        return allSlots.find((s) => Boolean(s.copy)) ?? null;
      });
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Unable to load Digital Library Shelf."
      );
    } finally {
      setLoading(false);
    }
  }, [
    availableOnly,
    buildingId,
    category,
    floorId,
    highlightedBookId,
    highlightedCopyId,
    initialRackCode,
    initialShelfCode,
    isAdmin,
    rackId,
    searchQ,
    sortBy,
  ]);

  useEffect(() => {
    void loadShelf();
  }, [loadShelf, refreshToken]);

  useEffect(() => {
    if (selectedSlot?.copy?.book) {
      setEditBookCategory(selectedSlot.copy.book.category);
    }
  }, [selectedSlot]);

  const handleResetFilters = () => {
    setBuildingId("");
    setFloorId("");
    setCategory("");
    setRackId("");
    setSearchQ("");
    setAvailableOnly(false);
    setSortBy("slot");
  };

  const handleGenerateShelfQr = async (shelf: DigitalShelfRow) => {
    if (!isAdmin) return;
    setError(null);
    try {
      const qr = await fetchShelfQrCode(shelf.shelfId);
      setShelfQrModal(qr);
      setCopiedShelfQr(false);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load Shelf QR."
      );
    }
  };

  const handleAdminAssignSelectedEmptySlot = async () => {
    if (!isAdmin || !selectedSlot || !assignCopyId) return;
    setAdminBusy(true);
    setError(null);
    setBanner(null);
    try {
      const res = await assignCopyLocation({
        bookCopyId: assignCopyId,
        slotId: selectedSlot.slotId,
      });
      setBanner(
        `Assigned copy ${res.copyCode} to Slot ${selectedSlot.slotCode}.`
      );
      setAssignCopyId("");
      onCatalogueChanged?.();
      await loadShelf();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to assign copy."
      );
    } finally {
      setAdminBusy(false);
    }
  };

  const handleAdminMoveCopy = async () => {
    if (!isAdmin || !selectedSlot?.copy || !moveTargetSlotId) return;
    setAdminBusy(true);
    setError(null);
    setBanner(null);
    try {
      const res = await assignCopyLocation({
        bookCopyId: selectedSlot.copy.id,
        slotId: moveTargetSlotId,
      });
      setBanner(`Moved copy ${res.copyCode} cleanly.`);
      setMoveTargetSlotId("");
      onCatalogueChanged?.();
      await loadShelf();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to move copy."
      );
    } finally {
      setAdminBusy(false);
    }
  };

  const handleAdminToggleCopyStatus = async (
    copyId: string,
    status: CopyStatus
  ) => {
    if (!isAdmin) return;
    setAdminBusy(true);
    setError(null);
    setBanner(null);
    try {
      await updateAdminCopy(copyId, { status });
      setBanner(`Updated copy status to ${status}.`);
      onCatalogueChanged?.();
      await loadShelf();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not update status."
      );
    } finally {
      setAdminBusy(false);
    }
  };

  const handleAdminUpdateBookCategory = async () => {
    if (!isAdmin || !selectedSlot?.copy?.book || !editBookCategory.trim()) return;
    setAdminBusy(true);
    setError(null);
    setBanner(null);
    try {
      await updateBookDetails(selectedSlot.copy.book.id, {
        category: editBookCategory.trim(),
      });
      setBanner(
        `Updated "${selectedSlot.copy.book.title}" category to "${editBookCategory.trim()}".`
      );
      onCatalogueChanged?.();
      await loadShelf();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to update book category."
      );
    } finally {
      setAdminBusy(false);
    }
  };

  const handleAdminDeleteBook = async () => {
    if (!isAdmin || !selectedSlot?.copy?.book) return;
    const book = selectedSlot.copy.book;
    if (
      !window.confirm(
        `Delete "${book.title}" from the catalogue? This only succeeds if no borrowing history exists.`
      )
    ) {
      return;
    }
    setAdminBusy(true);
    setError(null);
    setBanner(null);
    try {
      await deleteBookRecord(book.id);
      setBanner(`Deleted "${book.title}" from NexusLib catalogue.`);
      setSelectedSlot(null);
      onCatalogueChanged?.();
      await loadShelf();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Unable to delete book."
      );
    } finally {
      setAdminBusy(false);
    }
  };

  const availableEmptySlots =
    adminOverview?.tree.flatMap((b) =>
      b.floors.flatMap((fl) =>
        fl.sections.flatMap((sec) =>
          sec.racks.flatMap((rk) =>
            rk.shelves.flatMap((sh) =>
              sh.slots
                .filter((sl) => sl.isActive && !sl.bookCopyId)
                .map((sl) => ({
                  id: sl.id,
                  label: `${rk.code} · Shelf ${sh.code} · Slot ${sl.slotCode}`,
                }))
            )
          )
        )
      )
    ) ?? [];

  const activeFloors =
    shelfData?.buildings
      .filter((b) => !buildingId || b.id === buildingId)
      .flatMap((b) => b.floors.map((f) => ({ ...f, buildingCode: b.code }))) ?? [];

  return (
    <div className="ds-container">
      {/* Shelf Control Bar */}
      <div className="ds-controls-card">
        <div className="ds-controls-top">
          <div className="ds-search-box">
            <SearchIcon className="icon-sm" />
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Search shelves by book title, author, category, rack, or copy code..."
            />
          </div>

          <div className="ds-controls-selects">
            <select
              value={buildingId}
              onChange={(e) => {
                setBuildingId(e.target.value);
                setFloorId("");
                setRackId("");
              }}
              aria-label="Filter by Building"
            >
              <option value="">All Buildings</option>
              {shelfData?.buildings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>

            <select
              value={floorId}
              onChange={(e) => {
                setFloorId(e.target.value);
                setRackId("");
              }}
              aria-label="Filter by Floor"
            >
              <option value="">All Floors</option>
              {activeFloors.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.buildingCode} &middot; {f.name}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as "slot" | "title" | "availability")
              }
              aria-label="Sort Shelf Order"
            >
              <option value="slot">Order: Physical Slot</option>
              <option value="title">Order: Book Title</option>
              <option value="availability">Order: Available First</option>
            </select>

            <label className="ds-avail-check">
              <input
                type="checkbox"
                checked={availableOnly}
                onChange={(e) => setAvailableOnly(e.target.checked)}
              />
              <span>Available Only</span>
            </label>

            <button
              type="button"
              className="secondary-btn btn-sm"
              onClick={handleResetFilters}
            >
              Reset
            </button>

            <button
              type="button"
              className="secondary-btn btn-sm"
              onClick={() => void loadShelf()}
            >
              <RefreshIcon className="icon-xs" />
              <span>Refresh</span>
            </button>

            {isAdmin && onOpenAddBook && (
              <button
                type="button"
                className="primary-btn btn-sm"
                onClick={onOpenAddBook}
              >
                <PlusIcon className="icon-xs" />
                <span>Add Book</span>
              </button>
            )}
          </div>
        </div>

        {/* Category Navigation Strip */}
        <div className="ds-category-strip" role="navigation" aria-label="Shelf Categories">
          <button
            type="button"
            className={`ds-cat-pill ${category === "" ? "active" : ""}`}
            onClick={() => setCategory("")}
          >
            All Categories
          </button>
          {shelfData?.categories.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`ds-cat-pill ${
                category.toLowerCase() === cat.toLowerCase() ? "active" : ""
              }`}
              onClick={() => setCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Rack Selector Strip */}
        {shelfData && shelfData.racks.length > 0 && (
          <div className="ds-rack-strip" role="navigation" aria-label="Library Racks">
            <button
              type="button"
              className={`ds-rack-pill ${rackId === "" ? "active" : ""}`}
              onClick={() => setRackId("")}
            >
              All Racks ({shelfData.racks.length})
            </button>
            {shelfData.racks.map((rk) => (
              <button
                key={rk.id}
                type="button"
                className={`ds-rack-pill ${rackId === rk.id ? "active" : ""}`}
                onClick={() => setRackId(rackId === rk.id ? "" : rk.id)}
              >
                <strong>Rack {rk.code}</strong>
                <span>
                  {rk.availableCount}/{rk.assignedCount} avail
                </span>
              </button>
            ))}
          </div>
        )}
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

      {/* Main Split Workspace: Bookcase + Spine Inspector */}
      <div className="ds-workspace">
        <div className="ds-bookcase-col">
          {loading ? (
            <div className="state-card">
              <BookshelfIcon className="icon-lg" />
              <p>Loading physical shelves &amp; copy slots...</p>
            </div>
          ) : !shelfData || shelfData.shelves.length === 0 ? (
            <div className="state-card empty-state">
              <BookshelfIcon className="icon-lg" />
              <h3>No Shelf Slots Match Current Filters</h3>
              <p>
                {category || searchQ || availableOnly || rackId
                  ? "No physical book copies are assigned to shelves matching those filters."
                  : "No racks or shelves have been configured in the library yet."}
              </p>
              <button
                type="button"
                className="primary-btn btn-sm"
                onClick={handleResetFilters}
              >
                Show All Library Shelves
              </button>
            </div>
          ) : (
            <div className="ds-bookcase-list">
              {shelfData.shelves.map((shelf) => (
                <section
                  key={shelf.shelfId}
                  className="ds-shelf-unit"
                  aria-label={`Rack ${shelf.rackCode} Shelf ${shelf.code}`}
                >
                  <div className="ds-shelf-header">
                    <div className="ds-shelf-title-group">
                      <span className="ds-rack-badge">
                        {shelf.buildingName} &middot; {shelf.floorName} &middot;{" "}
                        {shelf.sectionName}
                      </span>
                      <h4>
                        Rack {shelf.rackCode} &middot; Shelf {shelf.code}{" "}
                        <small>({shelf.name})</small>
                      </h4>
                    </div>

                    <div className="ds-shelf-meta-actions">
                      {(shelf.categoryName ?? shelf.sectionCategoryName) && (
                        <span className="badge badge-category">
                          {shelf.categoryName ?? shelf.sectionCategoryName}
                        </span>
                      )}
                      <span className="copies-count">
                        {shelf.availableCount}/{shelf.assignedCount} avail (
                        {shelf.slots.length} slots)
                      </span>
                      {isAdmin && (
                        <button
                          type="button"
                          className="secondary-btn btn-sm"
                          onClick={() => void handleGenerateShelfQr(shelf)}
                        >
                          <QrCodeIcon className="icon-xs" />
                          <span>Shelf QR</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Physical Bookshelf Row & Wooden/Architectural Ledge */}
                  <div className="ds-plank-frame">
                    {shelf.slots.length === 0 ? (
                      <div className="ds-empty-shelf-msg">
                        Shelf has no configured slots yet.
                      </div>
                    ) : (
                      <div className="ds-spines-row">
                        {shelf.slots.map((slot) => {
                          const copy = slot.copy;
                          const isSelected = selectedSlot?.slotId === slot.slotId;
                          const isHighlightedTarget =
                            Boolean(
                              highlightedCopyId && copy?.id === highlightedCopyId
                            ) ||
                            Boolean(
                              highlightedBookId &&
                                copy?.book.id === highlightedBookId
                            );

                          if (!copy) {
                            return (
                              <button
                                key={slot.slotId}
                                type="button"
                                className={`ds-empty-slot ${
                                  isSelected ? "selected" : ""
                                }`}
                                onClick={() => setSelectedSlot(slot)}
                                title={`Empty Slot ${slot.slotCode}`}
                              >
                                <span className="ds-slot-num">#{slot.slotCode}</span>
                                <span className="ds-empty-slot-label">Empty</span>
                              </button>
                            );
                          }

                          const palette = getCoverPalette(copy.book.category);
                          // Realistic subtle spine height variance based on title length
                          const heightPx = 152 + ((copy.book.title.length * 7) % 28);
                          const statusClass =
                            copy.status === "AVAILABLE"
                              ? "spine-available"
                              : copy.status === "BORROWED"
                                ? "spine-borrowed"
                                : "spine-unavailable";

                          return (
                            <button
                              key={slot.slotId}
                              type="button"
                              className={`ds-book-spine ${statusClass} ${
                                isSelected ? "selected" : ""
                              } ${isHighlightedTarget ? "target-glow" : ""}`}
                              style={{
                                height: `${heightPx}px`,
                                background: `linear-gradient(165deg, ${palette.bgStart}, ${palette.bgEnd})`,
                                borderTopColor: palette.accent,
                              }}
                              onClick={() => setSelectedSlot(slot)}
                              title={`${copy.book.title} (${copy.copyCode}) — ${copy.status} — Slot ${slot.slotCode}`}
                            >
                              <span
                                className="ds-spine-dot"
                                aria-label={copy.status}
                              />
                              <span className="ds-spine-title">
                                {getShortSpineTitle(copy.book.title)}
                              </span>
                              <span className="ds-spine-code">
                                #{slot.slotCode}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <div className="ds-shelf-plank" aria-hidden="true" />
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>

        {/* Selected Spine / Copy Inspector Panel */}
        <aside className="ds-inspector-col" aria-label="Selected book spine details">
          {!selectedSlot ? (
            <div className="ds-inspector-card ds-inspector-empty">
              <CompassIcon className="icon-lg" />
              <h4>Select Any Book Spine</h4>
              <p>
                Click a physical book spine on the shelves to inspect its book
                details, physical copy availability, exact rack/shelf/slot, and
                step-by-step navigation.
              </p>
            </div>
          ) : selectedSlot.copy ? (
            <div className="ds-inspector-card">
              <div className="ds-inspector-badges">
                <span className="badge badge-category">
                  {selectedSlot.copy.book.category}
                </span>
                <span
                  className={`availability-pill ${
                    selectedSlot.copy.status === "AVAILABLE"
                      ? "avail-available"
                      : selectedSlot.copy.status === "BORROWED"
                        ? "avail-limited"
                        : "avail-unavailable"
                  }`}
                >
                  {selectedSlot.copy.status === "BORROWED"
                    ? "Borrowed (Home Slot Retained)"
                    : selectedSlot.copy.status}
                </span>
              </div>

              <h3>{selectedSlot.copy.book.title}</h3>
              <p className="ds-inspector-author">
                by {selectedSlot.copy.book.author}
              </p>

              <div className="ds-location-grid">
                <div>
                  <span>Copy Code</span>
                  <strong>
                    <code>{selectedSlot.copy.copyCode}</code>
                  </strong>
                </div>
                <div>
                  <span>Building</span>
                  <strong>{selectedSlot.location.buildingName}</strong>
                </div>
                <div>
                  <span>Floor</span>
                  <strong>{selectedSlot.location.floorName}</strong>
                </div>
                <div>
                  <span>Section</span>
                  <strong>{selectedSlot.location.sectionName}</strong>
                </div>
                <div>
                  <span>Rack &amp; Shelf</span>
                  <strong>
                    Rack {selectedSlot.location.rackCode} &middot; Shelf{" "}
                    {selectedSlot.location.shelfCode}
                  </strong>
                </div>
                <div>
                  <span>Slot Position</span>
                  <strong>
                    Slot {selectedSlot.slotCode} (#{selectedSlot.slotNumber})
                  </strong>
                </div>
              </div>

              <div className="ds-inspector-actions">
                <button
                  type="button"
                  className="primary-btn btn-sm"
                  onClick={() =>
                    onLocateBook(selectedSlot.copy!.book, selectedSlot.copy!.id)
                  }
                >
                  <MapPinIcon className="icon-xs" />
                  <span>Find on Floor Map</span>
                </button>
                <button
                  type="button"
                  className="secondary-btn btn-sm"
                  onClick={() =>
                    onOpenBookDetails(
                      selectedSlot.copy!.book,
                      selectedSlot.copy!.id
                    )
                  }
                >
                  <span>View Details &amp; QR</span>
                </button>
              </div>

              {isAdmin && (
                <div className="ds-admin-box">
                  <div className="ds-admin-box-head">
                    <ShieldIcon className="icon-xs" />
                    <strong>Admin Shelf Controls</strong>
                  </div>

                  <label className="form-field">
                    <span>Copy Availability Status</span>
                    <select
                      value={selectedSlot.copy.status}
                      disabled={
                        adminBusy || selectedSlot.copy.status === "BORROWED"
                      }
                      onChange={(e) =>
                        void handleAdminToggleCopyStatus(
                          selectedSlot.copy!.id,
                          e.target.value as CopyStatus
                        )
                      }
                    >
                      <option value="AVAILABLE">AVAILABLE</option>
                      {selectedSlot.copy.status === "BORROWED" && (
                        <option value="BORROWED">BORROWED</option>
                      )}
                      <option value="MAINTENANCE">MAINTENANCE</option>
                      <option value="LOST">LOST</option>
                    </select>
                  </label>

                  <div className="ds-admin-row">
                    <label className="form-field">
                      <span>Reposition Copy to Empty Slot</span>
                      <select
                        value={moveTargetSlotId}
                        onChange={(e) => setMoveTargetSlotId(e.target.value)}
                      >
                        <option value="">Choose destination slot...</option>
                        {availableEmptySlots.map((sl) => (
                          <option key={sl.id} value={sl.id}>
                            {sl.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      className="secondary-btn btn-sm"
                      disabled={adminBusy || !moveTargetSlotId}
                      onClick={() => void handleAdminMoveCopy()}
                    >
                      Move
                    </button>
                  </div>

                  <div className="ds-admin-row">
                    <label className="form-field">
                      <span>Book Category</span>
                      <input
                        type="text"
                        value={editBookCategory}
                        onChange={(e) => setEditBookCategory(e.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className="secondary-btn btn-sm"
                      disabled={adminBusy}
                      onClick={() => void handleAdminUpdateBookCategory()}
                    >
                      Save
                    </button>
                  </div>

                  <button
                    type="button"
                    className="secondary-btn btn-sm ds-danger-btn"
                    disabled={adminBusy}
                    onClick={() => void handleAdminDeleteBook()}
                  >
                    <TrashIcon className="icon-xs" />
                    <span>Delete Book (If Unused)</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="ds-inspector-card">
              <span className="badge badge-level-subtle">EMPTY SHELF SLOT</span>
              <h3>
                Rack {selectedSlot.location.rackCode} &middot; Shelf{" "}
                {selectedSlot.location.shelfCode} &middot; Slot{" "}
                {selectedSlot.slotCode}
              </h3>
              <p className="ds-inspector-author">
                {selectedSlot.location.buildingName} &middot;{" "}
                {selectedSlot.location.floorName} &middot;{" "}
                {selectedSlot.location.sectionName}
              </p>

              {isAdmin ? (
                <div className="ds-admin-box">
                  <div className="ds-admin-box-head">
                    <ShieldIcon className="icon-xs" />
                    <strong>Assign Unassigned Copy Here</strong>
                  </div>
                  {adminOverview && adminOverview.unassignedCopies.length > 0 ? (
                    <>
                      <select
                        value={assignCopyId}
                        onChange={(e) => setAssignCopyId(e.target.value)}
                      >
                        <option value="">Select unassigned physical copy...</option>
                        {adminOverview.unassignedCopies.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.copyCode} — {c.bookTitle} ({c.status})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="primary-btn btn-sm"
                        disabled={adminBusy || !assignCopyId}
                        onClick={() => void handleAdminAssignSelectedEmptySlot()}
                      >
                        Assign to Slot {selectedSlot.slotCode}
                      </button>
                    </>
                  ) : (
                    <p className="table-sub">
                      All registered physical copies already have shelf slot
                      assignments.
                    </p>
                  )}
                </div>
              ) : (
                <p className="table-sub">
                  This physical shelf position is currently empty.
                </p>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Admin Shelf QR Modal */}
      {shelfQrModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShelfQrModal(null);
          }}
        >
          <div className="modal-card qr-modal">
            <button
              type="button"
              className="modal-close-btn"
              onClick={() => setShelfQrModal(null)}
              aria-label="Close Shelf QR"
            >
              <CloseIcon className="icon-sm" />
            </button>
            <h3>
              Shelf QR Label — Rack {shelfQrModal.rackCode} / Shelf{" "}
              {shelfQrModal.shelfCode}
            </h3>
            <p className="dashboard-sub">
              {shelfQrModal.buildingName} &middot; {shelfQrModal.floorName} &middot;{" "}
              {shelfQrModal.sectionName}
            </p>
            <div className="qr-preview-box">
              <img
                src={shelfQrModal.qrPngDataUrl}
                alt={`Shelf QR for ${shelfQrModal.shelfName}`}
                className="qr-preview-img"
              />
              <div className="qr-token-copy-row">
                <code className="qr-preview-token">{shelfQrModal.qrToken}</code>
                <button
                  type="button"
                  className="secondary-btn btn-sm copy-token-btn"
                  onClick={async () => {
                    const ok = await copyTextToClipboard(shelfQrModal.qrToken);
                    if (ok) setCopiedShelfQr(true);
                  }}
                >
                  {copiedShelfQr ? (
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
              <small className="table-sub">{shelfQrModal.qrUrl}</small>
            </div>
            <div className="qr-modal-actions">
              <button
                type="button"
                className="secondary-btn btn-sm"
                onClick={() => {
                  const link = document.createElement("a");
                  link.href = shelfQrModal.qrPngDataUrl;
                  link.download = `shelf-${shelfQrModal.rackCode}-${shelfQrModal.shelfCode}-qr.png`;
                  link.click();
                }}
              >
                <DownloadIcon className="icon-xs" />
                <span>Download PNG</span>
              </button>
              <button
                type="button"
                className="primary-btn btn-sm"
                onClick={() => window.print()}
              >
                <PrinterIcon className="icon-xs" />
                <span>Print Shelf QR</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
