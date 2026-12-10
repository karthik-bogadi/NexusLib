import { useCallback, useEffect, useState } from "react";
import {
  ApiClientError,
  fetchMyLoans,
  updateFacultyResearchInterests,
} from "../api/booksApi";
import { useAuth } from "../context/AuthContext";
import type { CirculationPolicy, LoanTransaction } from "../types/library";
import {
  AlertIcon,
  BookOpenIcon,
  CheckIcon,
  ClockIcon,
  CloseIcon,
  PlusIcon,
  QrCodeIcon,
  SparklesIcon,
} from "./Icons";

interface LoansViewProps {
  onOpenScanner: () => void;
  requestedTab?: { tab: "active" | "history"; seq: number } | null;
}

export function LoansView({ onOpenScanner, requestedTab }: LoansViewProps) {
  const { user, refreshProfile } = useAuth();
  const [activeLoans, setActiveLoans] = useState<LoanTransaction[]>([]);
  const [history, setHistory] = useState<LoanTransaction[]>([]);
  const [overdueCount, setOverdueCount] = useState(0);
  const [policy, setPolicy] = useState<CirculationPolicy | null>(null);
  const [tab, setTab] = useState<"active" | "history">(requestedTab?.tab ?? "active");

  // Faculty Research Areas & Interests Editor
  const [interests, setInterests] = useState<string[]>(user?.researchInterests ?? []);
  const [newInterest, setNewInterest] = useState("");
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState("");
  const [facultyDesignation, setFacultyDesignation] = useState(user?.designation ?? "");
  const [savingResearch, setSavingResearch] = useState(false);
  const [researchBanner, setResearchBanner] = useState<string | null>(null);
  const [researchError, setResearchError] = useState<string | null>(null);

  useEffect(() => {
    setInterests(user?.researchInterests ?? []);
    setFacultyDesignation(user?.designation ?? "");
  }, [user?.researchInterests, user?.designation]);

  useEffect(() => {
    if (requestedTab) {
      setTab(requestedTab.tab);
    }
  }, [requestedTab]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLoans = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchMyLoans();
      setActiveLoans(data.activeLoans);
      setHistory(data.history);
      setOverdueCount(data.overdueCount);
      setPolicy(data.policy);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load your loans."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLoans();
  }, [loadLoans]);

  const roleTitle =
    user?.role === "FACULTY"
      ? "Faculty Borrowing Dashboard"
      : user?.role === "ADMIN"
        ? "Librarian Personal Loans"
        : "Student Borrowing Dashboard";

  const displayedList = tab === "active" ? activeLoans : history;

  const persistFacultyInterests = async (nextList: string[], nextDesig: string) => {
    setSavingResearch(true);
    setResearchBanner(null);
    setResearchError(null);
    try {
      await updateFacultyResearchInterests({
        researchInterests: nextList,
        designation: nextDesig.trim() || null,
      });
      await refreshProfile();
      setResearchBanner(
        "Research areas updated and synchronized with Research Compass, Faculty Matching & NEXORA."
      );
    } catch (err) {
      setResearchError(
        err instanceof ApiClientError
          ? err.message
          : "Could not save research interests."
      );
    } finally {
      setSavingResearch(false);
    }
  };

  const handleAddFacultyInterests = () => {
    const incoming = newInterest
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    if (incoming.length === 0) return;

    const merged = [...interests];
    for (const item of incoming) {
      if (!merged.some((m) => m.toLowerCase() === item.toLowerCase())) {
        merged.push(item);
      }
    }
    const sliced = merged.slice(0, 20);
    setInterests(sliced);
    setNewInterest("");
    void persistFacultyInterests(sliced, facultyDesignation);
  };

  const handleRemoveFacultyInterest = (idx: number) => {
    const nextList = interests.filter((_, i) => i !== idx);
    setInterests(nextList);
    if (editingIndex === idx) setEditingIndex(null);
    void persistFacultyInterests(nextList, facultyDesignation);
  };

  const handleSaveEditedInterest = (idx: number) => {
    const cleaned = editingValue.trim();
    if (cleaned.length < 2) return;
    const nextList = interests.map((item, i) => (i === idx ? cleaned : item));
    setInterests(nextList);
    setEditingIndex(null);
    setEditingValue("");
    void persistFacultyInterests(nextList, facultyDesignation);
  };

  return (
    <section className="dashboard-section" aria-label={roleTitle}>
      <div className="dashboard-hero">
        <div>
          <span className="badge badge-category">{user?.role} ACCOUNT</span>
          <h2>{roleTitle}</h2>
          <p className="dashboard-sub">
            {user?.name}
            {user?.memberId ? ` · ID: ${user.memberId}` : ""}
            {user?.department ? ` · ${user.department}` : ""}
          </p>
        </div>

        <button type="button" className="primary-btn" onClick={onOpenScanner}>
          <QrCodeIcon className="icon-xs" />
          <span>Scan QR to Borrow / Return</span>
        </button>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">Active Borrowed Books</span>
          <strong className="kpi-value">{activeLoans.length}</strong>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Overdue Loans</span>
          <strong className={`kpi-value ${overdueCount > 0 ? "text-danger" : ""}`}>
            {overdueCount}
          </strong>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Completed Returns</span>
          <strong className="kpi-value">{history.length}</strong>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Configured Loan Period</span>
          <strong className="kpi-value">
            {policy ? `${policy.loanDurationDays} days` : "14 days"}
          </strong>
          {policy?.maxActiveLoans !== null && policy?.maxActiveLoans !== undefined && (
            <span className="kpi-note">Max {policy.maxActiveLoans} active</span>
          )}
        </div>
      </div>

      {user?.role === "FACULTY" && (
        <div className="admin-panel-card rc-faculty-panel">
          <div className="admin-section-bar">
            <div>
              <span className="badge badge-category">FACULTY RESEARCH PROFILE</span>
              <h3>Research Areas &amp; Interests</h3>
              <p className="dashboard-sub">
                Keep your research domains current so students discover your mentorship in Research Compass and NEXORA.
              </p>
            </div>
            <button
              type="button"
              className="primary-btn btn-sm"
              disabled={savingResearch}
              onClick={() => void persistFacultyInterests(interests, facultyDesignation)}
            >
              <CheckIcon className="icon-xs" />
              <span>{savingResearch ? "Saving..." : "Save Profile"}</span>
            </button>
          </div>

          {researchBanner && (
            <div className="success-banner" role="status">
              <span>{researchBanner}</span>
              <button
                type="button"
                className="banner-dismiss"
                onClick={() => setResearchBanner(null)}
              >
                Dismiss
              </button>
            </div>
          )}

          {researchError && (
            <div className="form-error-banner" role="alert">
              <AlertIcon className="icon-xs" />
              <span>{researchError}</span>
            </div>
          )}

          <div className="rc-faculty-edit-grid">
            <label className="form-field">
              <span>Designation</span>
              <input
                type="text"
                value={facultyDesignation}
                onChange={(e) => setFacultyDesignation(e.target.value)}
                placeholder="e.g. Associate Professor"
              />
            </label>

            <div className="form-field">
              <span>Add Research Interest(s)</span>
              <div className="rc-add-interest-row">
                <input
                  type="text"
                  value={newInterest}
                  onChange={(e) => setNewInterest(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddFacultyInterests();
                    }
                  }}
                  placeholder="e.g. Deep Learning, Computer Vision"
                />
                <button
                  type="button"
                  className="secondary-btn btn-sm"
                  disabled={savingResearch || newInterest.trim().length < 2}
                  onClick={handleAddFacultyInterests}
                >
                  <PlusIcon className="icon-xs" />
                  <span>Add</span>
                </button>
              </div>
            </div>
          </div>

          <div className="rc-interests-list">
            {interests.length === 0 ? (
              <p className="dashboard-sub">
                No research interests added yet. Add topics above to appear in student Faculty Matching.
              </p>
            ) : (
              interests.map((tag, idx) =>
                editingIndex === idx ? (
                  <div key={idx} className="rc-interest-edit-chip">
                    <input
                      type="text"
                      value={editingValue}
                      onChange={(e) => setEditingValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleSaveEditedInterest(idx);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="secondary-btn btn-sm"
                      onClick={() => handleSaveEditedInterest(idx)}
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      className="secondary-btn btn-sm"
                      onClick={() => setEditingIndex(null)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div key={idx} className="rc-interest-chip">
                    <SparklesIcon className="icon-xs" />
                    <button
                      type="button"
                      className="rc-chip-label-btn"
                      title="Click to edit interest"
                      onClick={() => {
                        setEditingIndex(idx);
                        setEditingValue(tag);
                      }}
                    >
                      {tag}
                    </button>
                    <button
                      type="button"
                      className="rc-chip-remove-btn"
                      aria-label={`Remove ${tag}`}
                      title="Remove interest"
                      disabled={savingResearch}
                      onClick={() => handleRemoveFacultyInterest(idx)}
                    >
                      <CloseIcon className="icon-xs" />
                    </button>
                  </div>
                )
              )
            )}
          </div>
        </div>
      )}

      <div className="tab-row" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "active"}
          className={`mode-pill ${tab === "active" ? "active" : ""}`}
          onClick={() => setTab("active")}
        >
          <ClockIcon className="icon-xs" />
          <span>Active Loans ({activeLoans.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "history"}
          className={`mode-pill ${tab === "history" ? "active" : ""}`}
          onClick={() => setTab("history")}
        >
          <BookOpenIcon className="icon-xs" />
          <span>Borrowing History ({history.length})</span>
        </button>
      </div>

      {loading ? (
        <div className="state-card">Loading your borrowing records...</div>
      ) : error ? (
        <div className="state-card error-state" role="alert">
          <AlertIcon className="icon-md" />
          <p>{error}</p>
          <button type="button" className="primary-btn" onClick={loadLoans}>
            Retry
          </button>
        </div>
      ) : displayedList.length === 0 ? (
        <div className="state-card empty-state">
          <BookOpenIcon className="icon-lg" />
          <h3>
            {tab === "active"
              ? "You have no active borrowed books"
              : "No past borrowing history yet"}
          </h3>
          <p>
            Scan a physical copy&apos;s QR code in the library to borrow a book instantly.
          </p>
        </div>
      ) : (
        <div className="loans-list">
          {displayedList.map((loan) => (
            <article key={loan.id} className="loan-item-card">
              <div className="loan-item-main">
                <div className="book-badges">
                  <span className="badge badge-category">
                    {loan.bookCopy.book.category}
                  </span>
                  <span className="badge badge-level-subtle">
                    Copy {loan.bookCopy.copyCode}
                  </span>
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
                      ? "Returned"
                      : loan.isOverdue
                        ? "Overdue"
                        : "Active Loan"}
                  </span>
                </div>

                <h3>{loan.bookCopy.book.title}</h3>
                <p className="book-author">by {loan.bookCopy.book.author}</p>

                <div className="loan-dates-row">
                  <span>
                    Issued: {new Date(loan.issuedAt).toLocaleDateString()}
                  </span>
                  <span>
                    Due: <strong>{new Date(loan.dueDate).toLocaleDateString()}</strong>
                  </span>
                  {loan.returnedAt && (
                    <span>
                      Returned: {new Date(loan.returnedAt).toLocaleDateString()}
                    </span>
                  )}
                  {loan.bookCopy.book.shelfLocation && (
                    <span>Shelf: {loan.bookCopy.book.shelfLocation}</span>
                  )}
                </div>
              </div>

              {!loan.returnedAt && (
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={onOpenScanner}
                >
                  <QrCodeIcon className="icon-xs" />
                  <span>Return via QR</span>
                </button>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
