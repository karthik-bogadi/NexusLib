import jsQR from "jsqr";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  ApiClientError,
  issueBookByQr,
  lookupQrCode,
  returnBookByQrOrId,
} from "../api/booksApi";
import { useAuth } from "../context/AuthContext";
import type {
  AdminUserSummary,
  LoanTransaction,
  QrLookupResult,
} from "../types/library";
import {
  AlertIcon,
  CameraIcon,
  CheckCircleIcon,
  QrCodeIcon,
  RefreshIcon,
} from "./Icons";

interface QRScannerPanelProps {
  borrowerOptions?: AdminUserSummary[];
  onTransactionComplete?: () => void;
}

export function QRScannerPanel({
  borrowerOptions = [],
  onTransactionComplete,
}: QRScannerPanelProps) {
  const { user, refreshProfile } = useAuth();
  const [manualCode, setManualCode] = useState("");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [lookupResult, setLookupResult] = useState<QrLookupResult | null>(null);
  const [scannedToken, setScannedToken] = useState<string>("");
  const [selectedBorrowerId, setSelectedBorrowerId] = useState<string>("");
  const [notes, setNotes] = useState("");

  const [isLookingUp, setIsLookingUp] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [confirmation, setConfirmation] = useState<{
    action: "ISSUED" | "RETURNED";
    transaction: LoanTransaction;
    counts: { totalCopies: number; availableCopies: number };
  } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const handleLookup = useCallback(async (rawCode: string) => {
    const cleaned = rawCode.trim();
    if (!cleaned) {
      setError("Please scan or enter a QR code token.");
      return;
    }

    setError(null);
    setConfirmation(null);
    setIsLookingUp(true);
    try {
      const result = await lookupQrCode(cleaned);
      setLookupResult(result);
      setScannedToken(cleaned);
      setManualCode(cleaned);
    } catch (err) {
      setLookupResult(null);
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Unable to verify QR code."
      );
    } finally {
      setIsLookingUp(false);
    }
  }, []);

  const startCamera = async () => {
    setCameraError(null);
    setError(null);

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraError(
        "Camera scanning is not supported in this browser/context. Use manual QR entry below."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      setCameraActive(true);

      // Attach stream once video element mounts
      setTimeout(() => {
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        void video.play();

        const scanFrame = () => {
          const v = videoRef.current;
          const canvas = canvasRef.current;
          if (!v || !canvas || !streamRef.current) return;

          if (v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth > 0) {
            canvas.width = v.videoWidth;
            canvas.height = v.videoHeight;
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
              const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
                inversionAttempts: "dontInvert",
              });
              if (decoded && decoded.data) {
                stopCamera();
                void handleLookup(decoded.data);
                return;
              }
            }
          }
          rafRef.current = requestAnimationFrame(scanFrame);
        };

        rafRef.current = requestAnimationFrame(scanFrame);
      }, 60);
    } catch {
      stopCamera();
      setCameraError(
        "Camera permission was denied or no camera device was detected. You can paste or type the QR code token manually below."
      );
    }
  };

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    void handleLookup(manualCode);
  };

  const handleConfirmIssue = async () => {
    if (!scannedToken) return;
    setError(null);
    setIsSubmitting(true);
    try {
      const res = await issueBookByQr({
        qrCode: scannedToken,
        ...(user?.role === "ADMIN" && selectedBorrowerId
          ? { borrowerId: selectedBorrowerId }
          : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      setConfirmation({
        action: "ISSUED",
        transaction: res.transaction,
        counts: res.counts,
      });
      setLookupResult(null);
      setNotes("");
      await refreshProfile();
      onTransactionComplete?.();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to issue book."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmReturn = async () => {
    if (!scannedToken) return;
    setError(null);
    setIsSubmitting(true);
    try {
      const res = await returnBookByQrOrId({
        qrCode: scannedToken,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      setConfirmation({
        action: "RETURNED",
        transaction: res.transaction,
        counts: res.counts,
      });
      setLookupResult(null);
      setNotes("");
      await refreshProfile();
      onTransactionComplete?.();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to return book."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetScanner = () => {
    setLookupResult(null);
    setConfirmation(null);
    setError(null);
    setManualCode("");
    setScannedToken("");
    setNotes("");
  };

  return (
    <div className="qr-panel">
      <div className="qr-scanner-grid">
        <div className="qr-input-card">
          <div className="section-head-inline">
            <QrCodeIcon className="icon-md" />
            <div>
              <h3>Scan Physical Book QR Code</h3>
              <p>
                Use your device camera or paste the QR token printed on the physical copy label.
              </p>
            </div>
          </div>

          <div className="camera-controls">
            {!cameraActive ? (
              <button
                type="button"
                className="primary-btn"
                onClick={startCamera}
              >
                <CameraIcon className="icon-xs" />
                <span>Start Camera Scanner</span>
              </button>
            ) : (
              <button
                type="button"
                className="secondary-btn"
                onClick={stopCamera}
              >
                <span>Stop Camera</span>
              </button>
            )}
          </div>

          {cameraError && (
            <div className="fallback-banner" role="status">
              <AlertIcon className="icon-sm" />
              <span>{cameraError}</span>
            </div>
          )}

          {cameraActive && (
            <div className="camera-viewport">
              <video ref={videoRef} className="camera-video" playsInline muted />
              <canvas ref={canvasRef} className="hidden-canvas" />
              <p className="camera-hint">Point your camera at a NexusLib book QR code...</p>
            </div>
          )}

          <form className="manual-qr-form" onSubmit={handleManualSubmit}>
            <label className="form-field">
              <span>Manual QR Token Fallback (e.g. nxqr_...)</span>
              <div className="manual-qr-row">
                <input
                  type="text"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="Paste or type QR code token..."
                />
                <button
                  type="submit"
                  className="secondary-btn"
                  disabled={isLookingUp || manualCode.trim().length === 0}
                >
                  {isLookingUp ? "Checking..." : "Verify QR"}
                </button>
              </div>
            </label>
          </form>

          {error && (
            <div className="form-error-banner" role="alert">
              <AlertIcon className="icon-xs" /> <span>{error}</span>
            </div>
          )}
        </div>

        <div className="qr-result-card">
          {confirmation ? (
            <div className="confirmation-box" role="status">
              <div className="confirmation-header">
                <CheckCircleIcon className="icon-lg" />
                <div>
                  <h3>
                    {confirmation.action === "ISSUED"
                      ? "Book Issued Successfully"
                      : "Book Returned Successfully"}
                  </h3>
                  <p>
                    Transaction ID: <code>{confirmation.transaction.id}</code>
                  </p>
                </div>
              </div>

              <dl className="detail-specs">
                <div>
                  <dt>Book Title</dt>
                  <dd>{confirmation.transaction.bookCopy.book.title}</dd>
                </div>
                <div>
                  <dt>Copy Code</dt>
                  <dd>{confirmation.transaction.bookCopy.copyCode}</dd>
                </div>
                <div>
                  <dt>Borrower</dt>
                  <dd>
                    {confirmation.transaction.borrower?.name ?? user?.name}
                  </dd>
                </div>
                <div>
                  <dt>
                    {confirmation.action === "ISSUED" ? "Due Date" : "Returned At"}
                  </dt>
                  <dd>
                    {confirmation.action === "ISSUED"
                      ? new Date(confirmation.transaction.dueDate).toLocaleDateString()
                      : confirmation.transaction.returnedAt
                        ? new Date(confirmation.transaction.returnedAt).toLocaleString()
                        : "Just now"}
                  </dd>
                </div>
                <div>
                  <dt>Copy Status</dt>
                  <dd>{confirmation.transaction.bookCopy.status}</dd>
                </div>
                <div>
                  <dt>Book Availability</dt>
                  <dd>
                    {confirmation.counts.availableCopies} of{" "}
                    {confirmation.counts.totalCopies} available
                  </dd>
                </div>
              </dl>

              <button type="button" className="primary-btn" onClick={resetScanner}>
                <RefreshIcon className="icon-xs" />
                <span>Scan Another Book</span>
              </button>
            </div>
          ) : lookupResult ? (
            <div className="lookup-box">
              <div className="book-badges">
                <span className="badge badge-category">
                  {lookupResult.copy.book.category}
                </span>
                <span className="badge badge-level-subtle">
                  Copy {lookupResult.copy.copyCode}
                </span>
                <span
                  className={`availability-pill ${
                    lookupResult.copy.status === "AVAILABLE"
                      ? "avail-available"
                      : lookupResult.copy.status === "BORROWED"
                        ? "avail-limited"
                        : "avail-unavailable"
                  }`}
                >
                  {lookupResult.copy.status}
                </span>
              </div>

              <h3 className="lookup-title">{lookupResult.copy.book.title}</h3>
              <p className="book-author">by {lookupResult.copy.book.author}</p>
              <p className="lookup-message">{lookupResult.message}</p>

              {lookupResult.activeTransaction && (
                <div className="lookup-loan-meta">
                  <span>
                    Due:{" "}
                    <strong>
                      {new Date(
                        lookupResult.activeTransaction.dueDate
                      ).toLocaleDateString()}
                    </strong>
                  </span>
                  {lookupResult.activeTransaction.borrower && (
                    <span>
                      Borrower:{" "}
                      <strong>
                        {lookupResult.activeTransaction.borrower.name}
                      </strong>
                    </span>
                  )}
                </div>
              )}

              {lookupResult.eligibleAction === "ISSUE" &&
                user?.role === "ADMIN" &&
                borrowerOptions.length > 0 && (
                  <label className="form-field">
                    <span>Issue on behalf of user (optional — defaults to you)</span>
                    <select
                      value={selectedBorrowerId}
                      onChange={(e) => setSelectedBorrowerId(e.target.value)}
                    >
                      <option value="">Myself ({user.name})</option>
                      {borrowerOptions
                        .filter((u) => u.isActive)
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name} ({u.role} · {u.email})
                          </option>
                        ))}
                    </select>
                  </label>
                )}

              {(lookupResult.eligibleAction === "ISSUE" ||
                lookupResult.eligibleAction === "RETURN" ||
                lookupResult.eligibleAction === "ADMIN_RETURN") && (
                <label className="form-field">
                  <span>Transaction Notes (optional)</span>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Verified cover condition"
                  />
                </label>
              )}

              <div className="lookup-actions">
                {lookupResult.eligibleAction === "ISSUE" && (
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={handleConfirmIssue}
                    disabled={isSubmitting}
                  >
                    {isSubmitting
                      ? "Issuing..."
                      : `Confirm Borrow (${lookupResult.policy.loanDurationDays} days)`}
                  </button>
                )}

                {(lookupResult.eligibleAction === "RETURN" ||
                  lookupResult.eligibleAction === "ADMIN_RETURN") && (
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={handleConfirmReturn}
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? "Returning..." : "Confirm Return"}
                  </button>
                )}

                <button
                  type="button"
                  className="secondary-btn"
                  onClick={resetScanner}
                  disabled={isSubmitting}
                >
                  Clear
                </button>
              </div>
            </div>
          ) : (
            <div className="lookup-placeholder">
              <QrCodeIcon className="icon-lg" />
              <h3>Ready to Scan</h3>
              <p>
                Scan a book copy&apos;s QR code or enter its token to verify availability and borrow or return it.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
