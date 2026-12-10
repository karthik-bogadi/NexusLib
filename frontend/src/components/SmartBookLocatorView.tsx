import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ApiClientError,
  fetchBookLocations,
  fetchBooks,
  fetchCopyQrCode,
  findNearestBookCopy,
  resolveLocationQr,
} from "../api/booksApi";
import type {
  Book,
  BookLocationsResponse,
  CopyQrData,
  CopyWithLocationPublic,
  NexoraLocatorTab,
  ResolvedLocationQr,
} from "../types/library";
import { copyTextToClipboard, getCoverPalette, getInitials } from "../utils/bookHelpers";
import { DigitalLibraryShelf } from "./DigitalLibraryShelf";
import {
  AlertIcon,
  ArrowLeftIcon,
  BookOpenIcon,
  BookshelfIcon,
  CheckIcon,
  CloseIcon,
  CompassIcon,
  CopyIcon,
  MapPinIcon,
  QrCodeIcon,
  RefreshIcon,
} from "./Icons";
import { InteractiveFloorMap } from "./InteractiveFloorMap";

export interface LocatorViewRequest {
  tab?: NexoraLocatorTab | "qr";
  bookId?: string | null;
  copyId?: string | null;
  category?: string;
  rackCode?: string;
  shelfCode?: string;
  initialQrCode?: string | null;
  seq: number;
}

interface SmartBookLocatorViewProps {
  request?: LocatorViewRequest | null;
  refreshToken?: number;
  onBackToDiscover: () => void;
  onOpenBookDetails: (book: Book, copyId?: string) => void;
  onOpenAddBook?: () => void;
  onCatalogueChanged?: () => void;
}

export function SmartBookLocatorView({
  request,
  refreshToken = 0,
  onBackToDiscover,
  onOpenBookDetails,
  onOpenAddBook,
  onCatalogueChanged,
}: SmartBookLocatorViewProps) {
  const [activeTab, setActiveTab] = useState<NexoraLocatorTab | "qr">(
    request?.tab ?? (request?.bookId ? "locator" : "shelf")
  );
  const [books, setBooks] = useState<Book[]>([]);
  const [selectedBookId, setSelectedBookId] = useState<string>(
    request?.bookId ?? ""
  );
  const [bookLoc, setBookLoc] = useState<BookLocationsResponse | null>(null);
  const [selectedCopyId, setSelectedCopyId] = useState<string | null>(
    request?.copyId ?? null
  );
  const [nearestHint, setNearestHint] = useState<string | null>(null);

  // Digital shelf handoff filters
  const [shelfFilterState, setShelfFilterState] = useState<{
    category?: string;
    rackCode?: string;
    shelfCode?: string;
  }>({
    category: request?.category,
    rackCode: request?.rackCode,
    shelfCode: request?.shelfCode,
  });

  // QR Identification tab state
  const [qrInput, setQrInput] = useState(request?.initialQrCode ?? "");
  const [qrResolved, setQrResolved] = useState<ResolvedLocationQr | null>(null);
  const [copyQrPreview, setCopyQrPreview] = useState<CopyQrData | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  const [activeFloorId, setActiveFloorId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!request) return;
    if (request.tab) {
      setActiveTab(request.tab);
    } else if (request.bookId) {
      setActiveTab("locator");
    }
    if (request.bookId !== undefined) {
      setSelectedBookId(request.bookId ?? "");
    }
    if (request.copyId !== undefined) {
      setSelectedCopyId(request.copyId ?? null);
    }
    setShelfFilterState({
      category: request.category,
      rackCode: request.rackCode,
      shelfCode: request.shelfCode,
    });
    if (request.initialQrCode) {
      setQrInput(request.initialQrCode);
      setActiveTab("qr");
      void resolveLocationQr(request.initialQrCode)
        .then((res) => {
          setQrResolved(res);
          setError(null);
        })
        .catch((err) => {
          setError(err instanceof ApiClientError ? err.message : "Invalid QR code.");
        });
    }
  }, [request]);

  // Load book list for switcher
  useEffect(() => {
    void fetchBooks({}, 1, 50)
      .then((res) => {
        setBooks(res.books);
        if (!selectedBookId && !request?.bookId && res.books[0]) {
          setSelectedBookId(res.books[0].id);
        }
      })
      .catch(() => {
        // Non-fatal
      });
  }, [refreshToken, request?.bookId, selectedBookId]);

  const loadSelectedBookLocation = useCallback(async () => {
    if (!selectedBookId) {
      setBookLoc(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [locRes, nearestRes] = await Promise.all([
        fetchBookLocations(selectedBookId),
        findNearestBookCopy(selectedBookId).catch(() => null),
      ]);
      setBookLoc(locRes);
      setNearestHint(nearestRes?.reason ?? null);

      const preferred =
        (selectedCopyId
          ? locRes.copies.find((c) => c.id === selectedCopyId)
          : null) ??
        nearestRes?.nearestCopy ??
        locRes.copies.find((c) => c.locationAssigned) ??
        locRes.copies[0] ??
        null;

      if (preferred) {
        setSelectedCopyId(preferred.id);
        setActiveFloorId(preferred.location?.floorId ?? null);
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Unable to load book locations."
      );
    } finally {
      setLoading(false);
    }
  }, [selectedBookId, selectedCopyId]);

  useEffect(() => {
    if (activeTab === "locator" && selectedBookId) {
      void loadSelectedBookLocation();
    }
  }, [activeTab, loadSelectedBookLocation, refreshToken, selectedBookId]);

  const selectedCopy: CopyWithLocationPublic | null =
    bookLoc?.copies.find((c) => c.id === selectedCopyId) ??
    bookLoc?.copies[0] ??
    null;

  const handleQrResolveSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!qrInput.trim()) return;
    setError(null);
    setLoading(true);
    try {
      const res = await resolveLocationQr(qrInput.trim());
      setQrResolved(res);
    } catch (err) {
      setQrResolved(null);
      setError(
        err instanceof ApiClientError ? err.message : "Could not resolve QR."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleOpenCopyQr = async (copyId: string) => {
    setError(null);
    try {
      const qr = await fetchCopyQrCode(copyId);
      setCopyQrPreview(qr);
      setCopiedToken(false);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Unable to load copy QR."
      );
    }
  };

  return (
    <section className="sl-shell" aria-label="Smart Book Locator and Digital Shelf">
      {/* Header */}
      <div className="sl-hero-card">
        <div className="sl-hero-top">
          <div className="sl-hero-left">
            <button
              type="button"
              className="secondary-btn btn-sm"
              onClick={onBackToDiscover}
            >
              <ArrowLeftIcon className="icon-xs" />
              <span>Back to Discover</span>
            </button>
            <span className="badge badge-category">
              SMART BOOK LOCATOR &amp; DIGITAL SHELF
            </span>
          </div>

          <div className="sl-hero-right">
            <div className="sl-subtabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "locator"}
                className={`dashboard-tab ${
                  activeTab === "locator" ? "active" : ""
                }`}
                onClick={() => setActiveTab("locator")}
              >
                <CompassIcon className="icon-xs" />
                <span>Book Locator &amp; Floor Map</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "shelf"}
                className={`dashboard-tab ${activeTab === "shelf" ? "active" : ""}`}
                onClick={() => setActiveTab("shelf")}
              >
                <BookshelfIcon className="icon-xs" />
                <span>Digital Library Shelf</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "qr"}
                className={`dashboard-tab ${activeTab === "qr" ? "active" : ""}`}
                onClick={() => setActiveTab("qr")}
              >
                <QrCodeIcon className="icon-xs" />
                <span>QR Shelf / Book Lookup</span>
              </button>
            </div>

            {activeTab === "locator" && (
              <button
                type="button"
                className="secondary-btn btn-sm"
                onClick={() => void loadSelectedBookLocation()}
              >
                <RefreshIcon className="icon-xs" />
                <span>Refresh</span>
              </button>
            )}
          </div>
        </div>

        <h1 className="sl-hero-title">
          {activeTab === "shelf"
            ? "Digital Library Shelf"
            : activeTab === "qr"
              ? "QR Shelf & Physical Copy Lookup"
              : "Smart Book Locator & Navigator"}
        </h1>
        <p className="sl-hero-subtitle">
          {activeTab === "shelf"
            ? "Explore physical library racks, shelves, ordered slots, and live copy availability by category."
            : activeTab === "qr"
              ? "Look up a Shelf QR (nxsh_...) or Book Copy QR (nxqr_...) to view exact rack/shelf/slot locations."
              : "Inspect every physical copy's exact building, floor, section, rack, shelf, and slot with guided navigation."}
        </p>
      </div>

      {error && (
        <div className="form-error-banner" role="alert">
          <AlertIcon className="icon-xs" />
          <span>{error}</span>
        </div>
      )}

      {/* TAB 1: BOOK LOCATOR & INTERACTIVE FLOOR MAP */}
      {activeTab === "locator" && (
        <div className="sl-locator-layout">
          <div className="sl-book-selector-bar">
            <label className="form-field">
              <span>Select Catalogue Book to Locate</span>
              <select
                value={selectedBookId}
                onChange={(e) => {
                  setSelectedBookId(e.target.value);
                  setSelectedCopyId(null);
                }}
              >
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title} — {b.author} ({b.availableCopies}/{b.totalCopies} avail)
                  </option>
                ))}
              </select>
            </label>
          </div>

          {loading ? (
            <div className="state-card">
              <CompassIcon className="icon-lg" />
              <p>Retrieving physical copy positions &amp; floor maps...</p>
            </div>
          ) : bookLoc ? (
            <>
              {/* Selected Book Summary + Physical Copies Panel */}
              <div className="sl-summary-grid">
                <div className="sl-selected-book-card">
                  <div className="sl-book-head">
                    <div
                      className="sl-book-cover"
                      style={
                        bookLoc.book.coverImageUrl
                          ? undefined
                          : {
                              background: `linear-gradient(145deg, ${
                                getCoverPalette(bookLoc.book.category).bgStart
                              }, ${getCoverPalette(bookLoc.book.category).bgEnd})`,
                            }
                      }
                    >
                      {bookLoc.book.coverImageUrl ? (
                        <img
                          src={bookLoc.book.coverImageUrl}
                          alt={bookLoc.book.title}
                        />
                      ) : (
                        <span
                          style={{
                            color: getCoverPalette(bookLoc.book.category).accent,
                          }}
                        >
                          {getInitials(bookLoc.book.title)}
                        </span>
                      )}
                    </div>

                    <div className="sl-book-meta">
                      <div className="book-badges">
                        <span className="badge badge-category">
                          {bookLoc.book.category}
                        </span>
                        {bookLoc.book.isbn && (
                          <span className="badge badge-level-subtle">
                            ISBN {bookLoc.book.isbn}
                          </span>
                        )}
                      </div>
                      <h2>{bookLoc.book.title}</h2>
                      <p className="detail-author">by {bookLoc.book.author}</p>

                      <div className="sl-copy-stats-row">
                        <span className="availability-pill avail-available">
                          {bookLoc.summary.availableCopies} Available
                        </span>
                        <span className="availability-pill avail-limited">
                          {bookLoc.summary.borrowedCopies} Borrowed
                        </span>
                        <span className="copies-count">
                          {bookLoc.summary.totalCopies} Total Physical Copies
                        </span>
                      </div>
                    </div>
                  </div>

                  {nearestHint && (
                    <p className="sl-nearest-note">
                      <CompassIcon className="icon-xs" />
                      <span>{nearestHint}</span>
                    </p>
                  )}

                  <div className="sl-book-actions">
                    <button
                      type="button"
                      className="secondary-btn btn-sm"
                      onClick={() => onOpenBookDetails(bookLoc.book, selectedCopy?.id)}
                    >
                      <BookOpenIcon className="icon-xs" />
                      <span>View Book Details</span>
                    </button>
                    <button
                      type="button"
                      className="secondary-btn btn-sm"
                      onClick={() => {
                        setShelfFilterState({
                          category: bookLoc.book.category,
                          rackCode: selectedCopy?.location?.rackCode,
                          shelfCode: selectedCopy?.location?.shelfCode,
                        });
                        setActiveTab("shelf");
                      }}
                    >
                      <BookshelfIcon className="icon-xs" />
                      <span>Open on Digital Shelf</span>
                    </button>
                  </div>
                </div>

                {/* All Physical Copies of This Book (Multi-Copy Location Support) */}
                <div className="sl-copies-card">
                  <div className="sl-copies-head">
                    <h3>
                      Physical Copies &amp; Assigned Locations ({bookLoc.copies.length})
                    </h3>
                    <small className="table-sub">
                      Click any copy to highlight its rack/shelf and view directions
                    </small>
                  </div>

                  {bookLoc.copies.length === 0 ? (
                    <p className="table-sub">
                      No physical copies are registered for this book yet.
                    </p>
                  ) : (
                    <div className="sl-copy-list">
                      {bookLoc.copies.map((copy) => {
                        const isSel = selectedCopy?.id === copy.id;
                        return (
                          <div
                            key={copy.id}
                            className={`sl-copy-row ${isSel ? "selected" : ""}`}
                            onClick={() => {
                              setSelectedCopyId(copy.id);
                              setActiveFloorId(copy.location?.floorId ?? null);
                            }}
                          >
                            <div className="sl-copy-row-top">
                              <code>{copy.copyCode}</code>
                              <span
                                className={`availability-pill ${
                                  copy.status === "AVAILABLE"
                                    ? "avail-available"
                                    : copy.status === "BORROWED"
                                      ? "avail-limited"
                                      : "avail-unavailable"
                                }`}
                              >
                                {copy.status === "BORROWED"
                                  ? "Borrowed · Home Slot Retained"
                                  : copy.status}
                              </span>
                            </div>

                            <div className="sl-copy-location-text">
                              <MapPinIcon className="icon-xs" />
                              {copy.locationAssigned && copy.location ? (
                                <span>
                                  {copy.location.buildingName} &middot;{" "}
                                  {copy.location.floorName} &middot;{" "}
                                  <strong>{copy.location.shortLabel}</strong>
                                </span>
                              ) : (
                                <span className="sl-unassigned-label">
                                  Location Not Assigned
                                </span>
                              )}
                            </div>

                            <div className="sl-copy-row-actions">
                              <button
                                type="button"
                                className="secondary-btn btn-sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleOpenCopyQr(copy.id);
                                }}
                              >
                                <QrCodeIcon className="icon-xs" />
                                <span>Copy QR</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Interactive Map & Step-by-Step Navigation */}
              <InteractiveFloorMap
                floorMaps={bookLoc.floorMaps}
                activeFloorId={activeFloorId}
                highlightedRackId={selectedCopy?.location?.rackId}
                highlightedRackCode={selectedCopy?.location?.rackCode}
                highlightedShelfCode={selectedCopy?.location?.shelfCode}
                highlightedSlotCode={selectedCopy?.location?.slotCode}
                directions={selectedCopy?.directions}
                onSelectFloor={(fId) => setActiveFloorId(fId)}
                onSelectRack={(_rackId, rackCode) => {
                  setShelfFilterState({
                    category: "",
                    rackCode,
                  });
                  setActiveTab("shelf");
                }}
              />
            </>
          ) : null}
        </div>
      )}

      {/* TAB 2: DIGITAL LIBRARY SHELF */}
      {activeTab === "shelf" && (
        <DigitalLibraryShelf
          initialCategory={shelfFilterState.category ?? ""}
          initialRackCode={shelfFilterState.rackCode ?? ""}
          initialShelfCode={shelfFilterState.shelfCode ?? ""}
          highlightedBookId={selectedBookId || null}
          highlightedCopyId={selectedCopyId}
          refreshToken={refreshToken}
          onLocateBook={(book, copyId) => {
            setSelectedBookId(book.id);
            setSelectedCopyId(copyId ?? null);
            setActiveTab("locator");
          }}
          onOpenBookDetails={(book, copyId) => onOpenBookDetails(book, copyId)}
          onOpenAddBook={onOpenAddBook}
          onCatalogueChanged={onCatalogueChanged}
        />
      )}

      {/* TAB 3: PUBLIC QR SHELF & BOOK COPY LOCATION LOOKUP */}
      {activeTab === "qr" && (
        <div className="sl-qr-lookup-wrap">
          <form className="admin-panel-card" onSubmit={handleQrResolveSubmit}>
            <h3>Identify Shelf or Book Copy Location via QR</h3>
            <p className="dashboard-sub">
              Paste or scan a Shelf QR (<code>nxsh_...</code>) or Physical Book Copy QR (
              <code>nxqr_...</code>) or its URL. Shelf lookup is read-only and never issues or returns a book.
            </p>
            <div className="qr-manual-row">
              <input
                type="text"
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                placeholder="Enter nxsh_... or nxqr_... identifier or scanned URL"
              />
              <button
                type="submit"
                className="primary-btn"
                disabled={loading}
              >
                <QrCodeIcon className="icon-xs" />
                <span>Locate via QR</span>
              </button>
            </div>
          </form>

          {qrResolved?.kind === "SHELF" && qrResolved.shelf && (
            <div className="admin-panel-card">
              <div className="sl-copies-head">
                <div>
                  <span className="badge badge-category">SHELF QR RESOLVED</span>
                  <h3>
                    {qrResolved.shelf.buildingName} &middot;{" "}
                    {qrResolved.shelf.floorName} &middot; Rack{" "}
                    {qrResolved.shelf.rackCode} &middot; Shelf{" "}
                    {qrResolved.shelf.code}
                  </h3>
                  <p className="dashboard-sub">
                    {qrResolved.shelf.assignedCount} assigned books ({qrResolved.shelf.availableCount} available)
                  </p>
                </div>
                <button
                  type="button"
                  className="primary-btn btn-sm"
                  onClick={() => {
                    setShelfFilterState({
                      rackCode: qrResolved.shelf!.rackCode,
                      shelfCode: qrResolved.shelf!.code,
                    });
                    setActiveTab("shelf");
                  }}
                >
                  Open Shelf View
                </button>
              </div>

              <div className="sl-qr-slots-grid">
                {qrResolved.shelf.slots.map((slot) => (
                  <div key={slot.slotId} className="sl-qr-slot-card">
                    <span className="badge badge-level-subtle">
                      Slot {slot.slotCode}
                    </span>
                    {slot.copy ? (
                      <>
                        <strong>{slot.copy.book.title}</strong>
                        <small>{slot.copy.book.author}</small>
                        <div className="sl-copy-row-top">
                          <code>{slot.copy.copyCode}</code>
                          <span
                            className={`availability-pill ${
                              slot.copy.status === "AVAILABLE"
                                ? "avail-available"
                                : "avail-limited"
                            }`}
                          >
                            {slot.copy.status}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="secondary-btn btn-sm"
                          onClick={() =>
                            onOpenBookDetails(slot.copy!.book, slot.copy!.id)
                          }
                        >
                          Open Book Details
                        </button>
                      </>
                    ) : (
                      <small className="table-sub">Empty Slot</small>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {qrResolved?.kind === "BOOK_COPY" && qrResolved.bookCopy && (
            <div className="admin-panel-card">
              <span className="badge badge-category">BOOK COPY QR RESOLVED</span>
              <h3>{qrResolved.bookCopy.book.title}</h3>
              <p className="dashboard-sub">
                Copy <code>{qrResolved.bookCopy.copy.copyCode}</code> &middot; Status:{" "}
                <strong>{qrResolved.bookCopy.copy.status}</strong> &middot;{" "}
                {qrResolved.bookCopy.copy.locationAssigned &&
                qrResolved.bookCopy.copy.location
                  ? qrResolved.bookCopy.copy.location.locationLabel
                  : "Location Not Assigned"}
              </p>
              <div className="ds-inspector-actions">
                <button
                  type="button"
                  className="primary-btn btn-sm"
                  onClick={() => {
                    setSelectedBookId(qrResolved.bookCopy!.book.id);
                    setSelectedCopyId(qrResolved.bookCopy!.copy.id);
                    setActiveTab("locator");
                  }}
                >
                  Open in Floor Map &amp; Directions
                </button>
                <button
                  type="button"
                  className="secondary-btn btn-sm"
                  onClick={() =>
                    onOpenBookDetails(
                      qrResolved.bookCopy!.book,
                      qrResolved.bookCopy!.copy.id
                    )
                  }
                >
                  Open Full Book Details
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Copy QR Quick Preview Modal */}
      {copyQrPreview && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCopyQrPreview(null);
          }}
        >
          <div className="modal-card qr-modal">
            <button
              type="button"
              className="modal-close-btn"
              onClick={() => setCopyQrPreview(null)}
              aria-label="Close Copy QR"
            >
              <CloseIcon className="icon-sm" />
            </button>
            <h3>{copyQrPreview.book.title}</h3>
            <p className="dashboard-sub">
              Copy <strong>{copyQrPreview.copyCode}</strong> &middot;{" "}
              {copyQrPreview.status}
            </p>
            <div className="qr-preview-box">
              <img
                src={copyQrPreview.qrPngDataUrl}
                alt={`QR for ${copyQrPreview.copyCode}`}
                className="qr-preview-img"
              />
              <div className="qr-token-copy-row">
                <code className="qr-preview-token">{copyQrPreview.qrToken}</code>
                <button
                  type="button"
                  className="secondary-btn btn-sm copy-token-btn"
                  onClick={async () => {
                    const ok = await copyTextToClipboard(copyQrPreview.qrToken);
                    if (ok) setCopiedToken(true);
                  }}
                >
                  {copiedToken ? (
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
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
