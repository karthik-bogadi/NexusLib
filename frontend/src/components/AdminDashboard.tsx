import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ApiClientError,
  createAdminUser,
  fetchAdminCopies,
  fetchAdminLoans,
  fetchAdminStats,
  fetchAdminUsers,
  fetchBooks,
  fetchCopyQrCode,
  fetchPolicies,
  registerBookCopies,
  returnBookByQrOrId,
  updateAdminCopy,
  updateAdminUser,
  updatePolicy,
} from "../api/booksApi";
import type {
  AdminDashboardStats,
  AdminUserSummary,
  Book,
  BookCopyAdmin,
  CirculationPolicy,
  CopyQrData,
  CopyStatus,
  LoanStatus,
  LoanTransaction,
  UserRole,
} from "../types/library";
import {
  AlertIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  PlusIcon,
  PrinterIcon,
  QrCodeIcon,
  RefreshIcon,
  ShieldIcon,
} from "./Icons";
import { copyTextToClipboard } from "../utils/bookHelpers";
import { AdminAnalyticsSection } from "./AdminAnalyticsSection";
import { AdminLocationManager } from "./AdminLocationManager";
import { QRScannerPanel } from "./QRScannerPanel";

interface AdminDashboardProps {
  onOpenAddBook: () => void;
  onCatalogueChanged: () => void;
  requestedTab?: { tab: AdminTab; seq: number } | null;
  analyticsRefreshToken?: number;
  onOpenBookDetails?: (book: Book) => void;
  onAskNexora?: (question: string) => void;
}

type AdminTab = "overview" | "copies" | "desk" | "loans" | "users";

export function AdminDashboard({
  onOpenAddBook,
  onCatalogueChanged,
  requestedTab,
  analyticsRefreshToken = 0,
  onOpenBookDetails,
  onAskNexora,
}: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>(requestedTab?.tab ?? "overview");

  useEffect(() => {
    if (requestedTab) {
      setTab(requestedTab.tab);
    }
  }, [requestedTab]);
  const [stats, setStats] = useState<AdminDashboardStats | null>(null);
  const [books, setBooks] = useState<Book[]>([]);
  const [copies, setCopies] = useState<BookCopyAdmin[]>([]);
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [loans, setLoans] = useState<LoanTransaction[]>([]);
  const [policies, setPolicies] = useState<CirculationPolicy[]>([]);

  const [selectedBookId, setSelectedBookId] = useState("");
  const [copyQty, setCopyQty] = useState("1");
  const [copyCondition, setCopyCondition] = useState("Good");
  const [copyNotes, setCopyNotes] = useState("");
  const [loanFilter, setLoanFilter] = useState<LoanStatus | "">("");

  const [qrPreview, setQrPreview] = useState<CopyQrData | null>(null);
  const [copiedCopyId, setCopiedCopyId] = useState<string | null>(null);

  // New user provisioning form
  const [newUserName, setNewUserName] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserRole, setNewUserRole] = useState<UserRole>("STUDENT");
  const [newUserMemberId, setNewUserMemberId] = useState("");
  const [newUserDept, setNewUserDept] = useState("");

  const [loading, setLoading] = useState(true);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsRes, booksRes, copiesRes, usersRes, loansRes, policiesRes] =
        await Promise.all([
          fetchAdminStats(),
          fetchBooks({}, 1, 50),
          fetchAdminCopies(),
          fetchAdminUsers(),
          fetchAdminLoans(loanFilter || undefined),
          fetchPolicies(),
        ]);
      setStats(statsRes);
      setBooks(booksRes.books);
      setCopies(copiesRes.copies);
      setUsers(usersRes.users);
      setLoans(loansRes.loans);
      setPolicies(policiesRes.policies);

      if (!selectedBookId && booksRes.books[0]) {
        setSelectedBookId(booksRes.books[0].id);
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to load admin dashboard data."
      );
    } finally {
      setLoading(false);
    }
  }, [loanFilter, selectedBookId]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  const handleRegisterCopies = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedBookId) return;
    setError(null);
    setBanner(null);
    setBusyMessage("Registering physical copies & generating QR tokens...");
    try {
      const qty = Math.max(1, Math.min(25, Number(copyQty) || 1));
      const res = await registerBookCopies(selectedBookId, {
        quantity: qty,
        condition: copyCondition.trim() || "Good",
        ...(copyNotes.trim() ? { notes: copyNotes.trim() } : {}),
      });
      setBanner(
        `Registered ${res.copies.length} new physical cop${res.copies.length === 1 ? "y" : "ies"} with unique QR codes.`
      );
      setCopyNotes("");
      onCatalogueChanged();
      await loadAdminData();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to register copies."
      );
    } finally {
      setBusyMessage(null);
    }
  };

  const handleUpdateCopyStatus = async (copyId: string, status: CopyStatus) => {
    setError(null);
    setBanner(null);
    try {
      await updateAdminCopy(copyId, { status });
      setBanner(`Updated physical copy status to ${status}.`);
      onCatalogueChanged();
      await loadAdminData();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not update copy status."
      );
    }
  };

  const handleOpenQrPreview = async (copyId: string) => {
    setError(null);
    try {
      const data = await fetchCopyQrCode(copyId);
      setQrPreview(data);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to generate QR code."
      );
    }
  };

  const handleCopyAdminToken = async (copyId: string, token: string) => {
    const ok = await copyTextToClipboard(token);
    if (ok) {
      setCopiedCopyId(copyId);
      setTimeout(() => {
        setCopiedCopyId((curr) => (curr === copyId ? null : curr));
      }, 2000);
    }
  };

  const handleDownloadPng = () => {
    if (!qrPreview) return;
    const link = document.createElement("a");
    link.href = qrPreview.qrPngDataUrl;
    link.download = `${qrPreview.copyCode}-qr.png`;
    link.click();
  };

  const handleDownloadSvg = () => {
    if (!qrPreview) return;
    const blob = new Blob([qrPreview.qrSvg], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${qrPreview.copyCode}-qr.svg`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handlePrintQr = () => {
    if (!qrPreview) return;
    const win = window.open("", "_blank", "width=460,height=560");
    if (!win) {
      window.print();
      return;
    }
    const safeTitle = qrPreview.book.title.replace(/[<>&"]/g, "");
    const safeAuthor = qrPreview.book.author.replace(/[<>&"]/g, "");
    const safeCode = qrPreview.copyCode.replace(/[<>&"]/g, "");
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
            <img src="${qrPreview.qrPngDataUrl}" alt="QR Code" />
            <p><strong>Copy: ${safeCode}</strong></p>
            <code>${qrPreview.qrToken}</code>
          </div>
          <script>window.onload = function() { window.print(); };</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  const handleAdminReturnLoan = async (transactionId: string) => {
    setError(null);
    setBanner(null);
    try {
      await returnBookByQrOrId({ transactionId });
      setBanner("Marked loan as returned and restored copy availability.");
      onCatalogueChanged();
      await loadAdminData();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to complete return."
      );
    }
  };

  const handleToggleUserActive = async (targetUser: AdminUserSummary) => {
    setError(null);
    setBanner(null);
    try {
      await updateAdminUser(targetUser.id, { isActive: !targetUser.isActive });
      setBanner(
        `${targetUser.name} account ${!targetUser.isActive ? "activated" : "deactivated"}.`
      );
      await loadAdminData();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not update user account."
      );
    }
  };

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBanner(null);
    try {
      await createAdminUser({
        name: newUserName.trim(),
        email: newUserEmail.trim(),
        password: newUserPassword,
        role: newUserRole,
        ...(newUserMemberId.trim() ? { memberId: newUserMemberId.trim() } : {}),
        ...(newUserDept.trim() ? { department: newUserDept.trim() } : {}),
      });
      setBanner(`Provisioned ${newUserRole} account for ${newUserName.trim()}.`);
      setNewUserName("");
      setNewUserEmail("");
      setNewUserPassword("");
      setNewUserMemberId("");
      setNewUserDept("");
      await loadAdminData();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not create user."
      );
    }
  };

  const handleSavePolicy = async (
    role: UserRole,
    loanDurationDays: number,
    maxActiveLoans: number | null
  ) => {
    setError(null);
    setBanner(null);
    try {
      await updatePolicy(role, { loanDurationDays, maxActiveLoans });
      setBanner(`Updated ${role} borrowing policy.`);
      await loadAdminData();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not update policy."
      );
    }
  };

  return (
    <section className="dashboard-section" aria-label="Library Admin Dashboard">
      <div className="dashboard-hero">
        <div>
          <span className="badge badge-category">
            <ShieldIcon className="icon-xs" /> LIBRARIAN ADMIN
          </span>
          <h2>NexusLib Operations &amp; Circulation Control</h2>
          <p className="dashboard-sub">
            Manage catalogue copies, generate &amp; print QR labels, assist borrowing/returns, and configure policies.
          </p>
        </div>

        <div className="admin-hero-actions">
          <button type="button" className="secondary-btn" onClick={loadAdminData}>
            <RefreshIcon className="icon-xs" />
            <span>Refresh</span>
          </button>
          <button type="button" className="primary-btn" onClick={onOpenAddBook}>
            <PlusIcon className="icon-xs" />
            <span>Add Book</span>
          </button>
        </div>
      </div>

      <div className="tab-row" role="tablist" aria-label="Admin sections">
        {(
          [
            ["overview", "Overview Stats"],
            ["copies", `Copies & QR (${copies.length})`],
            ["desk", "Desk QR Issue / Return"],
            ["loans", `Loans & History (${loans.length})`],
            ["users", `Users & Policies (${users.length})`],
          ] as Array<[AdminTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`mode-pill ${tab === key ? "active" : ""}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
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

      {busyMessage && <div className="sample-notice">{busyMessage}</div>}

      {error && (
        <div className="form-error-banner" role="alert">
          <AlertIcon className="icon-xs" /> <span>{error}</span>
        </div>
      )}

      {loading && !stats ? (
        <div className="state-card">Loading administration console...</div>
      ) : (
        <>
          {tab === "overview" && stats && (
            <div className="admin-overview">
              <div className="kpi-grid">
                <div className="kpi-card">
                  <span className="kpi-label">Catalogue Titles</span>
                  <strong className="kpi-value">{stats.booksCount}</strong>
                  <span className="kpi-note">
                    {stats.copies.total} registered physical copies
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">Copy Availability</span>
                  <strong className="kpi-value">{stats.copies.available}</strong>
                  <span className="kpi-note">
                    {stats.copies.borrowed} borrowed · {stats.copies.maintenance} maint ·{" "}
                    {stats.copies.lost} lost
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">Active &amp; Overdue Loans</span>
                  <strong className="kpi-value">{stats.loans.active}</strong>
                  <span className="kpi-note">
                    {stats.loans.overdue} overdue · {stats.loans.returned} returned
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">Registered Members</span>
                  <strong className="kpi-value">{stats.users.total}</strong>
                  <span className="kpi-note">
                    {stats.users.students} students · {stats.users.faculty} faculty ·{" "}
                    {stats.users.admins} admins
                  </span>
                </div>
              </div>

              <AdminAnalyticsSection
                refreshToken={analyticsRefreshToken}
                onOpenBookDetails={onOpenBookDetails}
                onAskNexora={onAskNexora}
              />

              <div className="admin-panel-card">
                <h3>Recent Circulation Activity</h3>
                {loans.length === 0 ? (
                  <p className="dashboard-sub">No borrowing transactions recorded yet.</p>
                ) : (
                  <div className="table-scroll">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Book &amp; Copy</th>
                          <th>Borrower</th>
                          <th>Issued</th>
                          <th>Due Date</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {loans.slice(0, 8).map((loan) => (
                          <tr key={loan.id}>
                            <td>
                              <strong>{loan.bookCopy.book.title}</strong>
                              <div className="table-sub">{loan.bookCopy.copyCode}</div>
                            </td>
                            <td>
                              {loan.borrower?.name ?? "—"}
                              <div className="table-sub">{loan.borrower?.role}</div>
                            </td>
                            <td>{new Date(loan.issuedAt).toLocaleDateString()}</td>
                            <td>{new Date(loan.dueDate).toLocaleDateString()}</td>
                            <td>
                              <span
                                className={`availability-pill ${
                                  loan.returnedAt
                                    ? "avail-available"
                                    : loan.isOverdue
                                      ? "avail-unavailable"
                                      : "avail-limited"
                                }`}
                              >
                                {loan.returnedAt
                                  ? "RETURNED"
                                  : loan.isOverdue
                                    ? "OVERDUE"
                                    : "ACTIVE"}
                              </span>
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

          {tab === "copies" && (
            <div className="admin-copies-layout">
              <form className="admin-panel-card" onSubmit={handleRegisterCopies}>
                <h3>Register Physical Copies &amp; Generate QR Codes</h3>
                <div className="form-grid">
                  <label className="form-field span-2">
                    <span>Select Book *</span>
                    <select
                      value={selectedBookId}
                      onChange={(e) => setSelectedBookId(e.target.value)}
                      required
                    >
                      {books.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.title} — {b.author} ({b.availableCopies}/{b.totalCopies} avail)
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="form-field">
                    <span>Quantity (1–25) *</span>
                    <input
                      type="number"
                      min={1}
                      max={25}
                      value={copyQty}
                      onChange={(e) => setCopyQty(e.target.value)}
                      required
                    />
                  </label>

                  <label className="form-field">
                    <span>Condition</span>
                    <input
                      type="text"
                      value={copyCondition}
                      onChange={(e) => setCopyCondition(e.target.value)}
                      placeholder="New / Good"
                    />
                  </label>

                  <label className="form-field span-2">
                    <span>Copy Notes (optional)</span>
                    <input
                      type="text"
                      value={copyNotes}
                      onChange={(e) => setCopyNotes(e.target.value)}
                      placeholder="e.g. Acquired for Fall semester reserve"
                    />
                  </label>
                </div>

                <div className="form-actions">
                  <button type="submit" className="primary-btn">
                    <PlusIcon className="icon-xs" />
                    <span>Register Copies &amp; QR</span>
                  </button>
                </div>
              </form>

              <div className="admin-panel-card">
                <h3>Physical Book Copies ({copies.length})</h3>
                <div className="table-scroll">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Copy Code</th>
                        <th>Book</th>
                        <th>Physical Location</th>
                        <th>Status</th>
                        <th>QR Token</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {copies.map((copy) => (
                        <tr key={copy.id}>
                          <td>
                            <code>{copy.copyCode}</code>
                          </td>
                          <td>
                            <strong>{copy.book.title}</strong>
                            <div className="table-sub">
                              {copy.book.author}
                              {copy.activeTransaction
                                ? ` · Loaned to ${copy.activeTransaction.borrower.name}`
                                : ""}
                            </div>
                          </td>
                          <td>
                            {copy.location ? (
                              <span className="badge badge-category">
                                {copy.location.shortLabel}
                              </span>
                            ) : (
                              <span className="table-sub">Not Assigned</span>
                            )}
                          </td>
                          <td>
                            <select
                              value={copy.status}
                              disabled={copy.status === "BORROWED"}
                              onChange={(e) =>
                                void handleUpdateCopyStatus(
                                  copy.id,
                                  e.target.value as CopyStatus
                                )
                              }
                            >
                              <option value="AVAILABLE">AVAILABLE</option>
                              {copy.status === "BORROWED" && (
                                <option value="BORROWED">BORROWED</option>
                              )}
                              <option value="MAINTENANCE">MAINTENANCE</option>
                              <option value="LOST">LOST</option>
                            </select>
                          </td>
                          <td>
                            <div className="admin-token-cell">
                              <code className="qr-token-mini">{copy.qrToken}</code>
                              <button
                                type="button"
                                className="secondary-btn btn-sm copy-token-btn"
                                onClick={() =>
                                  void handleCopyAdminToken(copy.id, copy.qrToken)
                                }
                                title="Copy QR token"
                              >
                                {copiedCopyId === copy.id ? (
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
                          </td>
                          <td>
                            <button
                              type="button"
                              className="secondary-btn btn-sm"
                              onClick={() => void handleOpenQrPreview(copy.id)}
                            >
                              <QrCodeIcon className="icon-xs" />
                              <span>QR Label</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <AdminLocationManager
                onCatalogueChanged={() => {
                  onCatalogueChanged();
                  void loadAdminData();
                }}
              />
            </div>
          )}

          {tab === "desk" && (
            <div className="admin-panel-card">
              <h3>Librarian-Assisted QR Issue &amp; Return Desk</h3>
              <p className="dashboard-sub">
                Scan a copy&apos;s QR code to issue on behalf of any active Student or Faculty member, or process returns.
              </p>
              <QRScannerPanel
                borrowerOptions={users}
                onTransactionComplete={() => {
                  onCatalogueChanged();
                  void loadAdminData();
                }}
              />
            </div>
          )}

          {tab === "loans" && (
            <div className="admin-panel-card">
              <div className="admin-section-bar">
                <h3>All Library Loans &amp; Circulation History</h3>
                <select
                  value={loanFilter}
                  onChange={(e) =>
                    setLoanFilter(e.target.value as LoanStatus | "")
                  }
                >
                  <option value="">All Transactions</option>
                  <option value="ACTIVE">Active Loans</option>
                  <option value="OVERDUE">Overdue Loans</option>
                  <option value="RETURNED">Returned History</option>
                </select>
              </div>

              <div className="table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Book &amp; Copy</th>
                      <th>Borrower</th>
                      <th>Issued / Due</th>
                      <th>Handled By</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loans.map((loan) => (
                      <tr key={loan.id}>
                        <td>
                          <strong>{loan.bookCopy.book.title}</strong>
                          <div className="table-sub">{loan.bookCopy.copyCode}</div>
                        </td>
                        <td>
                          {loan.borrower?.name ?? "—"}
                          <div className="table-sub">
                            {loan.borrower?.email} ({loan.borrower?.role})
                          </div>
                        </td>
                        <td>
                          <div>{new Date(loan.issuedAt).toLocaleDateString()}</div>
                          <div className="table-sub">
                            Due {new Date(loan.dueDate).toLocaleDateString()}
                          </div>
                        </td>
                        <td>
                          <div className="table-sub">
                            Issued: {loan.issuedBy ? loan.issuedBy.name : "Self QR"}
                          </div>
                          {loan.returnedAt && (
                            <div className="table-sub">
                              Returned:{" "}
                              {loan.returnedBy ? loan.returnedBy.name : "Self QR"}
                            </div>
                          )}
                        </td>
                        <td>
                          <span
                            className={`availability-pill ${
                              loan.returnedAt
                                ? "avail-available"
                                : loan.isOverdue
                                  ? "avail-unavailable"
                                  : "avail-limited"
                            }`}
                          >
                            {loan.returnedAt
                              ? "RETURNED"
                              : loan.isOverdue
                                ? "OVERDUE"
                                : "ACTIVE"}
                          </span>
                        </td>
                        <td>
                          {!loan.returnedAt && (
                            <button
                              type="button"
                              className="secondary-btn btn-sm"
                              onClick={() => void handleAdminReturnLoan(loan.id)}
                            >
                              Mark Returned
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "users" && (
            <div className="admin-users-layout">
              <div className="admin-panel-card">
                <h3>Configurable Borrowing Policies</h3>
                <p className="dashboard-sub">
                  Adjust loan durations and optional active-loan limits for Students and Faculty without code changes.
                </p>
                <div className="policy-grid">
                  {policies.map((pol) => (
                    <PolicyEditorCard
                      key={pol.role}
                      policy={pol}
                      onSave={handleSavePolicy}
                    />
                  ))}
                </div>
              </div>

              <form className="admin-panel-card" onSubmit={handleCreateUser}>
                <h3>Provision New Account</h3>
                <div className="form-grid">
                  <label className="form-field">
                    <span>Full Name *</span>
                    <input
                      type="text"
                      required
                      value={newUserName}
                      onChange={(e) => setNewUserName(e.target.value)}
                    />
                  </label>
                  <label className="form-field">
                    <span>Email *</span>
                    <input
                      type="email"
                      required
                      value={newUserEmail}
                      onChange={(e) => setNewUserEmail(e.target.value)}
                    />
                  </label>
                  <label className="form-field">
                    <span>Role *</span>
                    <select
                      value={newUserRole}
                      onChange={(e) => setNewUserRole(e.target.value as UserRole)}
                    >
                      <option value="STUDENT">STUDENT</option>
                      <option value="FACULTY">FACULTY</option>
                      <option value="ADMIN">ADMIN</option>
                    </select>
                  </label>
                  <label className="form-field">
                    <span>Initial Password (min 8 chars) *</span>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newUserPassword}
                      onChange={(e) => setNewUserPassword(e.target.value)}
                    />
                  </label>
                  <label className="form-field">
                    <span>Member ID</span>
                    <input
                      type="text"
                      value={newUserMemberId}
                      onChange={(e) => setNewUserMemberId(e.target.value)}
                    />
                  </label>
                  <label className="form-field">
                    <span>Department</span>
                    <input
                      type="text"
                      value={newUserDept}
                      onChange={(e) => setNewUserDept(e.target.value)}
                    />
                  </label>
                </div>
                <div className="form-actions">
                  <button type="submit" className="primary-btn">
                    <PlusIcon className="icon-xs" />
                    <span>Create Account</span>
                  </button>
                </div>
              </form>

              <div className="admin-panel-card">
                <h3>Registered Library Users ({users.length})</h3>
                <div className="table-scroll">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Member</th>
                        <th>Role</th>
                        <th>Department / ID</th>
                        <th>Loans</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {users.map((u) => (
                        <tr key={u.id}>
                          <td>
                            <strong>{u.name}</strong>
                            <div className="table-sub">{u.email}</div>
                          </td>
                          <td>
                            <span className="badge badge-category">{u.role}</span>
                          </td>
                          <td>
                            <div>{u.department ?? "—"}</div>
                            <div className="table-sub">{u.memberId ?? "No ID"}</div>
                          </td>
                          <td>
                            {u.activeLoansCount} active / {u.totalLoansCount} total
                          </td>
                          <td>
                            <span
                              className={`availability-pill ${
                                u.isActive ? "avail-available" : "avail-unavailable"
                              }`}
                            >
                              {u.isActive ? "Active" : "Disabled"}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="secondary-btn btn-sm"
                              onClick={() => void handleToggleUserActive(u)}
                            >
                              {u.isActive ? "Disable" : "Activate"}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <AdminLocationManager
                onCatalogueChanged={() => {
                  onCatalogueChanged();
                  void loadAdminData();
                }}
              />
            </div>
          )}
        </>
      )}

      {qrPreview && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="qr-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQrPreview(null);
          }}
        >
          <div className="modal-card qr-modal">
            <button
              type="button"
              className="modal-close-btn"
              onClick={() => setQrPreview(null)}
              aria-label="Close QR preview"
            >
              <CloseIcon className="icon-sm" />
            </button>

            <h2 id="qr-modal-title" className="detail-title">
              Physical Copy QR Label
            </h2>
            <p className="modal-subtitle">
              {qrPreview.book.title} &middot; Copy <strong>{qrPreview.copyCode}</strong>
            </p>

            <div className="qr-preview-box">
              <img
                src={qrPreview.qrPngDataUrl}
                alt={`QR code for ${qrPreview.copyCode}`}
                className="qr-preview-img"
              />
              <code className="qr-preview-token">{qrPreview.qrToken}</code>
            </div>

            <div className="qr-modal-actions">
              <button
                type="button"
                className="secondary-btn"
                onClick={handleDownloadPng}
              >
                <DownloadIcon className="icon-xs" />
                <span>Download PNG</span>
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={handleDownloadSvg}
              >
                <DownloadIcon className="icon-xs" />
                <span>Download SVG</span>
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={handlePrintQr}
              >
                <PrinterIcon className="icon-xs" />
                <span>Print Label</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function PolicyEditorCard({
  policy,
  onSave,
}: {
  policy: CirculationPolicy;
  onSave: (
    role: UserRole,
    loanDurationDays: number,
    maxActiveLoans: number | null
  ) => Promise<void>;
}) {
  const [days, setDays] = useState(String(policy.loanDurationDays));
  const [maxLoans, setMaxLoans] = useState(
    policy.maxActiveLoans !== null ? String(policy.maxActiveLoans) : ""
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsedDays = Math.max(1, Number(days) || 14);
    const parsedMax =
      maxLoans.trim().length > 0 ? Math.max(1, Number(maxLoans)) : null;
    void onSave(policy.role, parsedDays, parsedMax);
  };

  return (
    <form className="policy-card" onSubmit={handleSubmit}>
      <h4>{policy.role}</h4>
      <label className="form-field">
        <span>Loan Duration (days)</span>
        <input
          type="number"
          min={1}
          max={365}
          value={days}
          onChange={(e) => setDays(e.target.value)}
        />
      </label>
      <label className="form-field">
        <span>Max Active Loans (blank = unlimited)</span>
        <input
          type="number"
          min={1}
          max={100}
          value={maxLoans}
          placeholder="Unlimited"
          onChange={(e) => setMaxLoans(e.target.value)}
        />
      </label>
      <button type="submit" className="secondary-btn btn-sm">
        Save Policy
      </button>
    </form>
  );
}
