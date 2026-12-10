import { useEffect, useState } from "react";
import {
  ApiClientError,
  fetchBookCopiesPublic,
  fetchCopyQrCode,
  trackAnalyticsEvent,
} from "../api/booksApi";
import { useAuth } from "../context/AuthContext";
import type { Book, BookCopyPublic, CopyQrData, CopyStatus } from "../types/library";
import { shouldRecordBookView } from "../utils/analyticsTracker";
import {
  copyTextToClipboard,
  formatLevelLabel,
  getCoverPalette,
  getInitials,
  resolveBookAvailability,
} from "../utils/bookHelpers";
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  MapPinIcon,
  PrinterIcon,
  QrCodeIcon,
  SparklesIcon,
} from "./Icons";

interface BookDetailModalProps {
  book: Book | null;
  relevanceReason?: string;
  highlightedCopyId?: string | null;
  onClose: () => void;
  onFindBook?: (book: Book, copyId?: string) => void;
}

function formatCopyStatusLabel(status: CopyStatus): string {
  switch (status) {
    case "AVAILABLE":
      return "Available";
    case "BORROWED":
      return "Borrowed";
    case "LOST":
      return "Lost";
    case "MAINTENANCE":
      return "Maintenance";
  }
}

export function BookDetailModal({
  book,
  relevanceReason,
  highlightedCopyId = null,
  onClose,
  onFindBook,
}: BookDetailModalProps) {
  const { user } = useAuth();
  const isAdmin = user?.role === "ADMIN";

  const [copies, setCopies] = useState<BookCopyPublic[]>([]);
  const [loadingCopies, setLoadingCopies] = useState(false);
  const [selectedQr, setSelectedQr] = useState<CopyQrData | null>(null);
  const [loadingQrId, setLoadingQrId] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [copiedTokenId, setCopiedTokenId] = useState<string | null>(null);

  useEffect(() => {
    if (!book) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [book, onClose]);

  useEffect(() => {
    if (!book) {
      setCopies([]);
      setSelectedQr(null);
      setQrError(null);
      setCopiedTokenId(null);
      return;
    }
    let cancelled = false;
    setLoadingCopies(true);
    setSelectedQr(null);
    setQrError(null);
    setCopiedTokenId(null);

    if (shouldRecordBookView(book.id)) {
      void trackAnalyticsEvent({
        eventType: "BOOK_VIEW",
        bookId: book.id,
        category: book.category,
        subject: book.subjects[0],
      });
    }

    fetchBookCopiesPublic(book.id)
      .then((res) => {
        if (!cancelled) {
          setCopies(res.copies);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCopies([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingCopies(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [book]);

  if (!book) {
    return null;
  }

  // Prefer live physical-copy counts once loaded so stale card counts never linger
  const liveTotalCopies =
    !loadingCopies && copies.length > 0 ? copies.length : book.totalCopies;
  const liveAvailableCopies =
    !loadingCopies && copies.length > 0
      ? copies.filter((c) => c.status === "AVAILABLE").length
      : book.availableCopies;

  const palette = getCoverPalette(book.category);
  const availability = resolveBookAvailability({
    availableCopies: liveAvailableCopies,
    totalCopies: liveTotalCopies,
  });
  const availabilityClass =
    availability.status === "available"
      ? "avail-available"
      : availability.status === "limited"
        ? "avail-limited"
        : "avail-unavailable";

  const handleViewQr = async (copyId: string) => {
    if (selectedQr?.copyId === copyId) {
      setSelectedQr(null);
      return;
    }
    setQrError(null);
    setLoadingQrId(copyId);
    try {
      const qrData = await fetchCopyQrCode(copyId);
      setSelectedQr(qrData);
    } catch (err) {
      setQrError(
        err instanceof ApiClientError ? err.message : "Unable to load QR code."
      );
    } finally {
      setLoadingQrId(null);
    }
  };

  const handleCopyToken = async (copyId: string, token: string) => {
    const ok = await copyTextToClipboard(token);
    if (ok) {
      setCopiedTokenId(copyId);
      setTimeout(() => {
        setCopiedTokenId((curr) => (curr === copyId ? null : curr));
      }, 2000);
    }
  };

  const handleDownloadPng = () => {
    if (!selectedQr || !isAdmin) return;
    const link = document.createElement("a");
    link.href = selectedQr.qrPngDataUrl;
    link.download = `${selectedQr.copyCode}-qr.png`;
    link.click();
  };

  const handleDownloadSvg = () => {
    if (!selectedQr || !isAdmin) return;
    const blob = new Blob([selectedQr.qrSvg], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${selectedQr.copyCode}-qr.svg`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handlePrintQr = () => {
    if (!selectedQr || !isAdmin) return;
    const win = window.open("", "_blank", "width=460,height=560");
    if (!win) {
      window.print();
      return;
    }
    const safeTitle = selectedQr.book.title.replace(/[<>&"]/g, "");
    const safeAuthor = selectedQr.book.author.replace(/[<>&"]/g, "");
    const safeCode = selectedQr.copyCode.replace(/[<>&"]/g, "");
    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>NexusLib QR Label - ${safeCode}</title>
          <style>
            body { font-family: system-ui, sans-serif; padding: 24px; text-align: center; }
            .label-box { border: 2px solid #0f172a; border-radius: 12px; padding: 20px; display: inline-block; max-width: 340px; }
            h2 { margin: 0 0 6px; font-size: 16px; }
            p { margin: 4px 0; font-size: 13px; color: #334155; }
            img { width: 220px; height: 220px; margin: 12px 0; }
            code { display: block; font-size: 11px; color: #475569; word-break: break-all; }
          </style>
        </head>
        <body>
          <div class="label-box">
            <p><strong>NexusLib Smart Library</strong></p>
            <h2>${safeTitle}</h2>
            <p>${safeAuthor}</p>
            <img src="${selectedQr.qrPngDataUrl}" alt="QR Code" />
            <p><strong>Copy: ${safeCode}</strong></p>
            <code>${selectedQr.qrToken}</code>
          </div>
          <script>window.onload = function() { window.print(); };</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="book-detail-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="modal-card detail-modal">
        <button
          type="button"
          className="modal-close-btn"
          onClick={onClose}
          aria-label="Close book details"
        >
          <CloseIcon className="icon-sm" />
        </button>

        <div className="detail-header">
          <div
            className="detail-cover"
            style={
              book.coverImageUrl
                ? undefined
                : {
                    background: `linear-gradient(145deg, ${palette.bgStart}, ${palette.bgEnd})`,
                  }
            }
          >
            {book.coverImageUrl ? (
              <img src={book.coverImageUrl} alt={`Cover of ${book.title}`} />
            ) : (
              <div className="cover-placeholder">
                <span
                  className="cover-initials"
                  style={{ color: palette.accent }}
                >
                  {getInitials(book.title)}
                </span>
                <span className="cover-category">{book.category}</span>
              </div>
            )}
          </div>

          <div className="detail-title-col">
            <div className="book-badges">
              <span className="badge badge-category">{book.category}</span>
              {book.level && (
                <span className="badge badge-level-subtle">
                  {formatLevelLabel(book.level)}
                </span>
              )}
              {book.isSample && (
                <span className="badge badge-sample">
                  Sample / Demo Record
                </span>
              )}
            </div>

            <h2 id="book-detail-title" className="detail-title">
              {book.title}
            </h2>
            <p className="detail-author">by {book.author}</p>

            <div className="book-availability-row">
              <span className={`availability-pill ${availabilityClass}`}>
                <span className="availability-dot" aria-hidden="true" />
                {availability.label}
              </span>
              {onFindBook && (
                <button
                  type="button"
                  className="primary-btn btn-sm"
                  onClick={() => onFindBook(book, highlightedCopyId ?? undefined)}
                >
                  <MapPinIcon className="icon-xs" />
                  <span>Find This Book</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {book.isSample && (
          <div className="sample-notice">
            This entry is a clearly labelled sample/demo record created for development and testing—not an inventory claim for a physical library.
          </div>
        )}

        {relevanceReason && (
          <div className="relevance-box">
            <div className="relevance-head">
              <SparklesIcon className="icon-xs" />
              <span>AI Discovery Relevance</span>
            </div>
            <p className="relevance-text">{relevanceReason}</p>
          </div>
        )}

        <div className="detail-section">
          <h3>Synopsis</h3>
          <p className="detail-description">{book.description}</p>
        </div>

        <dl className="detail-specs">
          <div>
            <dt>ISBN</dt>
            <dd>{book.isbn ?? "Not listed"}</dd>
          </div>
          <div>
            <dt>Publisher</dt>
            <dd>{book.publisher ?? "Not listed"}</dd>
          </div>
          <div>
            <dt>Published Year</dt>
            <dd>{book.publishedYear ?? "Not listed"}</dd>
          </div>
          <div>
            <dt>Edition</dt>
            <dd>{book.edition ?? "Standard"}</dd>
          </div>
          <div>
            <dt>Shelf Location</dt>
            <dd>{book.shelfLocation ?? "General Stacks"}</dd>
          </div>
          <div>
            <dt>Copies</dt>
            <dd>
              {liveAvailableCopies} available of {liveTotalCopies} total
            </dd>
          </div>
        </dl>

        {(book.subjects.length > 0 || book.keywords.length > 0) && (
          <div className="detail-section">
            <h3>Subjects &amp; Keywords</h3>
            <div className="keyword-pills">
              {book.subjects.map((sub) => (
                <span key={`sub-${sub}`} className="badge badge-subject">
                  {sub}
                </span>
              ))}
              {book.keywords.map((kw) => (
                <span key={`kw-${kw}`} className="keyword-pill">
                  {kw}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="detail-section">
          <h3>Physical Library Copies &amp; QR Information</h3>
          {loadingCopies ? (
            <p className="detail-copies-note">Loading copy inventory...</p>
          ) : copies.length === 0 ? (
            <p className="detail-copies-note">
              No individual physical copy QR labels registered yet.
            </p>
          ) : (
            <div className="detail-copies-list">
              {copies.map((c) => {
                const isExpanded = selectedQr?.copyId === c.id;
                const isHighlighted = highlightedCopyId === c.id;
                return (
                  <div
                    key={c.id}
                    className={`detail-copy-item ${isHighlighted ? "highlighted-copy" : ""}`}
                  >
                    <div className="detail-copy-row">
                      <div className="detail-copy-main">
                        <code className="detail-copy-code">{c.copyCode}</code>
                        <span
                          className={`availability-pill ${
                            c.status === "AVAILABLE"
                              ? "avail-available"
                              : c.status === "BORROWED"
                                ? "avail-limited"
                                : "avail-unavailable"
                          }`}
                        >
                          {formatCopyStatusLabel(c.status)}
                        </span>
                        {c.condition && (
                          <span className="detail-copy-cond">{c.condition}</span>
                        )}
                        <span
                          className={`badge ${
                            c.location ? "badge-category" : "badge-level-subtle"
                          }`}
                        >
                          {c.location ? c.location.shortLabel : "Location Not Assigned"}
                        </span>
                        {isHighlighted && (
                          <span className="badge badge-subject">Scanned Copy</span>
                        )}
                      </div>

                      <div className="detail-copy-qr">
                        {onFindBook && (
                          <button
                            type="button"
                            className="secondary-btn btn-sm"
                            onClick={() => onFindBook(book, c.id)}
                          >
                            <MapPinIcon className="icon-xs" />
                            <span>Locate</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="secondary-btn btn-sm"
                          disabled={loadingQrId === c.id}
                          onClick={() => void handleViewQr(c.id)}
                        >
                          <QrCodeIcon className="icon-xs" />
                          <span>
                            {loadingQrId === c.id
                              ? "Loading..."
                              : isExpanded
                                ? "Hide QR"
                                : "View QR"}
                          </span>
                        </button>
                      </div>
                    </div>

                    {isExpanded && selectedQr && (
                      <div className="detail-qr-inline-panel">
                        <div className="qr-preview-box">
                          <img
                            src={selectedQr.qrPngDataUrl}
                            alt={`QR code for ${selectedQr.copyCode}`}
                            className="qr-preview-img"
                          />
                          <p className="detail-copy-cond">
                            Copy <strong>{selectedQr.copyCode}</strong>
                          </p>
                          <div className="qr-token-copy-row">
                            <code className="qr-preview-token">
                              {selectedQr.qrToken}
                            </code>
                            <button
                              type="button"
                              className="secondary-btn btn-sm copy-token-btn"
                              onClick={() =>
                                void handleCopyToken(c.id, selectedQr.qrToken)
                              }
                            >
                              {copiedTokenId === c.id ? (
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

                        <div className="qr-modal-actions">
                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                className="secondary-btn btn-sm"
                                onClick={handleDownloadPng}
                              >
                                <DownloadIcon className="icon-xs" />
                                <span>Download PNG</span>
                              </button>
                              <button
                                type="button"
                                className="secondary-btn btn-sm"
                                onClick={handleDownloadSvg}
                              >
                                <DownloadIcon className="icon-xs" />
                                <span>Download SVG</span>
                              </button>
                              <button
                                type="button"
                                className="primary-btn btn-sm"
                                onClick={handlePrintQr}
                              >
                                <PrinterIcon className="icon-xs" />
                                <span>Print Label</span>
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            className="secondary-btn btn-sm"
                            onClick={() => setSelectedQr(null)}
                          >
                            <CloseIcon className="icon-xs" />
                            <span>Close</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {qrError && (
            <div className="form-error-banner" role="alert">
              {qrError}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
