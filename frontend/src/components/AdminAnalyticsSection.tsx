import { useCallback, useEffect, useState } from "react";
import { ApiClientError, fetchAdminAnalytics } from "../api/booksApi";
import type {
  AdminAnalyticsPayload,
  AnalyticsRange,
  BookPopularityItem,
  DemandPressureLevel,
} from "../types/analytics";
import type { Book } from "../types/library";
import {
  ActivityHeatmap,
  DonutChart,
  HorizontalBarChart,
  LineTrendChart,
} from "./AnalyticsCharts";
import {
  AlertIcon,
  BookOpenIcon,
  BotIcon,
  RefreshIcon,
  SparklesIcon,
} from "./Icons";

interface AdminAnalyticsSectionProps {
  refreshToken: number;
  onOpenBookDetails?: (book: Book) => void;
  onAskNexora?: (question: string) => void;
}

type AnalyticsFocusTab =
  | "all"
  | "engagement"
  | "circulation"
  | "inventory"
  | "intelligence";

type PopularityListTab =
  | "highDemand"
  | "mostViewed"
  | "mostSearched"
  | "mostBorrowed"
  | "trendingWeek"
  | "trendingMonth"
  | "leastAccessed";

const RANGE_OPTIONS: Array<{ value: AnalyticsRange; label: string }> = [
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "all", label: "All time" },
];

function formatPressureClass(level: DemandPressureLevel): string {
  switch (level) {
    case "HIGH":
      return "avail-unavailable";
    case "MODERATE":
      return "avail-limited";
    case "LOW":
      return "avail-available";
  }
}

export function AdminAnalyticsSection({
  refreshToken,
  onOpenBookDetails,
  onAskNexora,
}: AdminAnalyticsSectionProps) {
  const [range, setRange] = useState<AnalyticsRange>("30d");
  const [focusTab, setFocusTab] = useState<AnalyticsFocusTab>("all");
  const [popularityTab, setPopularityTab] =
    useState<PopularityListTab>("highDemand");
  const [data, setData] = useState<AdminAnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async (targetRange: AnalyticsRange) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminAnalytics(targetRange);
      setData(res);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Unable to load detailed library analytics."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAnalytics(range);
  }, [loadAnalytics, range, refreshToken]);

  const showBlock = (key: Exclude<AnalyticsFocusTab, "all">) =>
    focusTab === "all" || focusTab === key;

  const activePopularityItems: BookPopularityItem[] = data
    ? popularityTab === "highDemand"
      ? data.popularityAndDemand.highDemandLowAvailability
      : popularityTab === "mostViewed"
        ? data.popularityAndDemand.mostViewed
        : popularityTab === "mostSearched"
          ? data.popularityAndDemand.mostSearched
          : popularityTab === "mostBorrowed"
            ? data.popularityAndDemand.mostBorrowed
            : popularityTab === "trendingWeek"
              ? data.popularityAndDemand.trendingWeek
              : popularityTab === "trendingMonth"
                ? data.popularityAndDemand.trendingMonth
                : data.popularityAndDemand.leastAccessed
    : [];

  return (
    <div className="admin-analytics-stack" aria-label="Detailed Admin Analytics">
      <div className="analytics-toolbar">
        <div>
          <h3 className="analytics-toolbar-title">
            Library Intelligence &amp; Deep Analytics
          </h3>
          {data && (
            <p className="analytics-updated-stamp">
              Last updated: {new Date(data.generatedAt).toLocaleString()} · Range:{" "}
              {RANGE_OPTIONS.find((o) => o.value === data.range)?.label ?? data.range}
            </p>
          )}
        </div>

        <div className="analytics-toolbar-controls">
          <label className="analytics-range-label">
            <span>Period</span>
            <select
              value={range}
              onChange={(e) => setRange(e.target.value as AnalyticsRange)}
              aria-label="Analytics date range"
            >
              {RANGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className="secondary-btn btn-sm"
            onClick={() => void loadAnalytics(range)}
            disabled={loading}
          >
            <RefreshIcon className="icon-xs" />
            <span>{loading ? "Refreshing..." : "Refresh"}</span>
          </button>
        </div>
      </div>

      <div className="tab-row" role="tablist" aria-label="Analytics sections">
        {(
          [
            ["all", "All Analytics Sections"],
            ["engagement", "Engagement & Demand"],
            ["circulation", "Circulation & Trends"],
            ["inventory", "Inventory & Health"],
            ["intelligence", "Search Gaps, Heatmap & NEXORA"],
          ] as Array<[AnalyticsFocusTab, string]>
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={focusTab === k}
            className={`mode-pill ${focusTab === k ? "active" : ""}`}
            onClick={() => setFocusTab(k)}
          >
            {lbl}
          </button>
        ))}
      </div>

      {error && (
        <div className="form-error-banner" role="alert">
          <AlertIcon className="icon-xs" />
          <span>{error}</span>
          <button
            type="button"
            className="link-btn"
            onClick={() => void loadAnalytics(range)}
          >
            Retry
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="state-card">Calculating live Neon analytics...</div>
      ) : (
        data && (
          <>
            {showBlock("engagement") && (
              <>
                {/* Section B: Library Engagement */}
                <section className="admin-panel-card analytics-section-card">
                  <div className="analytics-card-head">
                    <div>
                      <h3>Library Engagement</h3>
                      <p className="dashboard-sub">
                        Live session presence (active within{" "}
                        {Math.round(data.engagement.presenceThresholdSeconds / 60)}{" "}
                        minutes) &amp; member activity metrics.
                      </p>
                    </div>
                    <span className="availability-pill avail-available">
                      {data.engagement.onlineMembers} Member
                      {data.engagement.onlineMembers === 1 ? "" : "s"} Online ·{" "}
                      {data.engagement.onlineVisitors} Visitor
                      {data.engagement.onlineVisitors === 1 ? "" : "s"}
                    </span>
                  </div>

                  <div className="analytics-mini-kpi-grid">
                    <div className="analytics-mini-kpi">
                      <span>Members Online Now</span>
                      <strong>{data.engagement.onlineMembers}</strong>
                      <small>{data.engagement.onlineTotal} total active sessions</small>
                    </div>
                    <div className="analytics-mini-kpi">
                      <span>Active Today / DAU</span>
                      <strong>{data.engagement.activeMembersToday}</strong>
                      <small>
                        WAU: {data.engagement.weeklyActiveMembers} · MAU:{" "}
                        {data.engagement.monthlyActiveMembers}
                      </small>
                    </div>
                    <div className="analytics-mini-kpi">
                      <span>Total Searches</span>
                      <strong>{data.engagement.totalSearches}</strong>
                      <small>{data.engagement.zeroResultSearches} zero-result</small>
                    </div>
                    <div className="analytics-mini-kpi">
                      <span>Book Detail Views</span>
                      <strong>{data.engagement.totalBookViews}</strong>
                      <small>
                        Registrations in period:{" "}
                        {data.engagement.registrationsOverTime.reduce(
                          (s, r) => s + r.count,
                          0
                        )}
                      </small>
                    </div>
                  </div>

                  <div className="analytics-two-col">
                    <div>
                      <LineTrendChart
                        title="Active Usage by Hour of Day"
                        data={data.engagement.peakUsageHours.map((h) => ({
                          label: `${String(h.hour).padStart(2, "0")}h`,
                          values: [h.count],
                        }))}
                        series={[{ name: "Platform Events & Loans", color: "var(--accent)" }]}
                        emptyMessage="No hourly usage recorded yet."
                      />
                    </div>
                    <div>
                      <h4 className="analytics-chart-title">
                        Student vs Faculty Engagement
                      </h4>
                      <div className="table-scroll">
                        <table className="admin-table compact-table">
                          <thead>
                            <tr>
                              <th>Role</th>
                              <th>Searches</th>
                              <th>Views</th>
                              <th>Borrows</th>
                            </tr>
                          </thead>
                          <tbody>
                            {data.engagement.roleEngagement.map((r) => (
                              <tr key={r.role}>
                                <td>
                                  <strong>{r.role}</strong>
                                </td>
                                <td>{r.searches}</td>
                                <td>{r.views}</td>
                                <td>{r.borrows}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </section>

                {/* Section C: Book Popularity & Demand */}
                <section className="admin-panel-card analytics-section-card">
                  <div className="analytics-card-head">
                    <div>
                      <h3>Book Popularity &amp; Demand</h3>
                      <p className="dashboard-sub">
                        {data.popularityAndDemand.demandPressureFormula}
                      </p>
                    </div>
                  </div>

                  <div className="tab-row compact-tabs" role="tablist">
                    {(
                      [
                        ["highDemand", "High Demand / Low Avail"],
                        ["mostViewed", "Most Viewed"],
                        ["mostSearched", "Most Searched"],
                        ["mostBorrowed", "Most Borrowed"],
                        ["trendingWeek", "Trending This Week"],
                        ["trendingMonth", "Trending This Month"],
                        ["leastAccessed", "Least Accessed"],
                      ] as Array<[PopularityListTab, string]>
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        role="tab"
                        aria-selected={popularityTab === k}
                        className={`mode-pill ${popularityTab === k ? "active" : ""}`}
                        onClick={() => setPopularityTab(k)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>

                  {activePopularityItems.length === 0 ? (
                    <p className="analytics-empty-inline">
                      Not enough recorded activity yet for this ranking.
                    </p>
                  ) : (
                    <div className="analytics-ranked-grid">
                      {activePopularityItems.map((item, idx) => (
                        <article key={item.book.id} className="analytics-book-row">
                          <span className="analytics-rank-num">#{idx + 1}</span>
                          <div className="analytics-book-main">
                            <strong>{item.book.title}</strong>
                            <span className="table-sub">
                              {item.book.author} · {item.book.category} · Avail:{" "}
                              {item.book.availableCopies}/{item.book.totalCopies}
                            </span>
                            <span className="table-sub">
                              Views: {item.views} · Searches: {item.searches} · Borrows:{" "}
                              {item.borrows} · Score: {item.demandScore}
                            </span>
                          </div>
                          <div className="analytics-book-right">
                            <span
                              className={`availability-pill ${formatPressureClass(
                                item.demandPressure
                              )}`}
                            >
                              {item.demandPressure} DEMAND
                            </span>
                            {onOpenBookDetails && (
                              <button
                                type="button"
                                className="secondary-btn btn-sm"
                                onClick={() => onOpenBookDetails(item.book)}
                              >
                                <BookOpenIcon className="icon-xs" />
                                <span>Details</span>
                              </button>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}

            {showBlock("circulation") && (
              <>
                {/* Section D: Circulation Analytics */}
                <section className="admin-panel-card analytics-section-card">
                  <div className="analytics-card-head">
                    <div>
                      <h3>Circulation Analytics</h3>
                      <p className="dashboard-sub">
                        Live loan velocity, return trends, average loan duration, and member borrowing breakdown.
                      </p>
                    </div>
                  </div>

                  <div className="analytics-mini-kpi-grid">
                    <div className="analytics-mini-kpi">
                      <span>Today (Issued / Returned)</span>
                      <strong>
                        {data.circulation.issuedToday} / {data.circulation.returnedToday}
                      </strong>
                      <small>Since midnight</small>
                    </div>
                    <div className="analytics-mini-kpi">
                      <span>This Week</span>
                      <strong>
                        {data.circulation.issuedThisWeek} / {data.circulation.returnedThisWeek}
                      </strong>
                      <small>Issued / Returned (7d)</small>
                    </div>
                    <div className="analytics-mini-kpi">
                      <span>This Month</span>
                      <strong>
                        {data.circulation.issuedThisMonth} /{" "}
                        {data.circulation.returnedThisMonth}
                      </strong>
                      <small>Issued / Returned (30d)</small>
                    </div>
                    <div className="analytics-mini-kpi">
                      <span>Avg Borrow Duration</span>
                      <strong>
                        {data.circulation.averageBorrowDurationDays !== null
                          ? `${data.circulation.averageBorrowDurationDays}d`
                          : "—"}
                      </strong>
                      <small>
                        Active: {data.circulation.currentlyBorrowed} · Overdue:{" "}
                        {data.circulation.overdueBooks}
                      </small>
                    </div>
                  </div>

                  <div className="analytics-two-col">
                    <LineTrendChart
                      title="Monthly Borrowing & Return Trends"
                      data={data.circulation.monthlyTrends.map((m) => ({
                        label: m.month,
                        values: [m.issued, m.returned],
                      }))}
                      series={[
                        { name: "Issued", color: "var(--accent)" },
                        { name: "Returned", color: "#059669" },
                      ]}
                      emptyMessage="No monthly borrowing history recorded yet."
                    />

                    <div>
                      <h4 className="analytics-chart-title">
                        Student vs Faculty Borrowing &amp; Top Members (Admin Only)
                      </h4>
                      <div className="table-scroll">
                        <table className="admin-table compact-table">
                          <thead>
                            <tr>
                              <th>Role / Member</th>
                              <th>Active</th>
                              <th>Overdue</th>
                              <th>Total Borrows</th>
                            </tr>
                          </thead>
                          <tbody>
                            {data.circulation.studentVsFaculty.map((row) => (
                              <tr key={row.role}>
                                <td>
                                  <strong>{row.role} (Aggregate)</strong>
                                </td>
                                <td>{row.active}</td>
                                <td>{row.overdue}</td>
                                <td>{row.total}</td>
                              </tr>
                            ))}
                            {data.circulation.topBorrowers.map((b) => (
                              <tr key={b.userId}>
                                <td>
                                  {b.name}{" "}
                                  <span className="table-sub">
                                    ({b.role}
                                    {b.department ? ` · ${b.department}` : ""})
                                  </span>
                                </td>
                                <td>{b.activeBorrows}</td>
                                <td>{b.overdueBorrows}</td>
                                <td>{b.totalBorrows}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </section>

                {/* Section F: Reading Trends */}
                <section className="admin-panel-card analytics-section-card">
                  <div className="analytics-card-head">
                    <div>
                      <h3>Reading Trends</h3>
                      <p className="dashboard-sub">
                        Most explored categories, popular subjects, and Student vs Faculty reading preferences.
                      </p>
                    </div>
                  </div>

                  <div className="analytics-two-col">
                    <div>
                      <h4 className="analytics-chart-title">
                        Most Explored Categories (Weighted Activity)
                      </h4>
                      <HorizontalBarChart
                        items={data.readingTrends.mostExploredCategories.map((c) => ({
                          label: c.category,
                          value: Math.round(c.totalScore),
                          sublabel: `${c.borrows} borrows · ${c.views} views · ${c.searches} searches`,
                        }))}
                        emptyMessage="No category interactions recorded yet."
                      />
                    </div>
                    <div>
                      <h4 className="analytics-chart-title">
                        Rising Categories &amp; Role Interests
                      </h4>
                      {data.readingTrends.risingCategories.length > 0 ? (
                        <ul className="analytics-bullet-list">
                          {data.readingTrends.risingCategories.map((rc) => (
                            <li key={rc.category}>
                              <strong>{rc.category}</strong> — {rc.growthLabel}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="analytics-empty-inline">
                          Not enough multi-period activity to detect rising categories yet.
                        </p>
                      )}

                      <div className="analytics-role-interest-row">
                        <div>
                          <span className="detail-meta-label">Student Interests</span>
                          <p className="analytics-small-note">
                            {data.readingTrends.studentInterests.length > 0
                              ? data.readingTrends.studentInterests
                                  .map((i) => `${i.category} (${i.interactions + i.borrows})`)
                                  .join(", ")
                              : "No student reading data yet"}
                          </p>
                        </div>
                        <div>
                          <span className="detail-meta-label">Faculty Interests</span>
                          <p className="analytics-small-note">
                            {data.readingTrends.facultyInterests.length > 0
                              ? data.readingTrends.facultyInterests
                                  .map((i) => `${i.category} (${i.interactions + i.borrows})`)
                                  .join(", ")
                              : "No faculty reading data yet"}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              </>
            )}

            {showBlock("inventory") && (
              /* Section E: Inventory & Collection Health */
              <section className="admin-panel-card analytics-section-card">
                <div className="analytics-card-head">
                  <div>
                    <h3>Inventory &amp; Collection Health</h3>
                    <p className="dashboard-sub">
                      Physical copy distribution, scarcity alerts, maintenance/damage tracking, and catalogue growth.
                    </p>
                  </div>
                </div>

                {data.inventory.alerts.length > 0 && (
                  <div className="analytics-alerts-list">
                    {data.inventory.alerts.map((al, i) => (
                      <div
                        key={i}
                        className={`analytics-alert-item ${
                          al.severity === "warning" ? "warn" : "info"
                        }`}
                      >
                        <AlertIcon className="icon-xs" />
                        <span>{al.message}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="analytics-two-col">
                  <DonutChart
                    centerLabel="Total Copies"
                    centerValue={data.sectionA.copies.total}
                    segments={[
                      {
                        label: "Available",
                        value: data.inventory.availableCopies,
                        color: "#059669",
                      },
                      {
                        label: "Borrowed",
                        value: data.inventory.borrowedCopies,
                        color: "var(--accent)",
                      },
                      {
                        label: "Maintenance",
                        value: data.inventory.maintenanceCopies,
                        color: "#d97706",
                      },
                      {
                        label: "Lost",
                        value: data.inventory.lostCopies,
                        color: "#dc2626",
                      },
                    ]}
                  />

                  <div>
                    <h4 className="analytics-chart-title">
                      Category Distribution (Titles &amp; Copies)
                    </h4>
                    <HorizontalBarChart
                      items={data.inventory.categoryDistribution
                        .slice(0, 7)
                        .map((c) => ({
                          label: c.category,
                          value: c.titlesCount,
                          sublabel: `${c.availableCopies}/${c.totalCopies} avail copies`,
                        }))}
                      accentColor="#0f766e"
                    />
                  </div>
                </div>

                <div className="analytics-health-subgrid">
                  <div className="analytics-health-box">
                    <h4>Zero Available Copies ({data.inventory.zeroAvailableBooks.length})</h4>
                    {data.inventory.zeroAvailableBooks.length === 0 ? (
                      <p className="analytics-empty-inline">All books currently have at least 1 available copy.</p>
                    ) : (
                      <ul className="analytics-bullet-list">
                        {data.inventory.zeroAvailableBooks.slice(0, 6).map((b) => (
                          <li key={b.id}>{b.title}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="analytics-health-box">
                    <h4>Single Available Copy ({data.inventory.singleAvailableBooks.length})</h4>
                    {data.inventory.singleAvailableBooks.length === 0 ? (
                      <p className="analytics-empty-inline">No single-copy bottlenecks right now.</p>
                    ) : (
                      <ul className="analytics-bullet-list">
                        {data.inventory.singleAvailableBooks.slice(0, 6).map((b) => (
                          <li key={b.id}>{b.title}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="analytics-health-box">
                    <h4>Maintenance / Damaged ({data.inventory.maintenanceBooks.length + data.inventory.damagedBooks.length})</h4>
                    {data.inventory.maintenanceBooks.length === 0 &&
                    data.inventory.damagedBooks.length === 0 ? (
                      <p className="analytics-empty-inline">
                        No copies currently flagged for maintenance or damage.
                      </p>
                    ) : (
                      <ul className="analytics-bullet-list">
                        {data.inventory.maintenanceBooks.map((m) => (
                          <li key={m.copyCode}>
                            {m.title} ({m.copyCode}) — Maintenance
                          </li>
                        ))}
                        {data.inventory.damagedBooks.map((d) => (
                          <li key={`dmg-${d.copyCode}`}>
                            {d.title} ({d.copyCode}) — {d.condition}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="analytics-health-box">
                    <h4>Never Borrowed ({data.inventory.neverBorrowedBooks.length})</h4>
                    {data.inventory.neverBorrowedBooks.length === 0 ? (
                      <p className="analytics-empty-inline">Every catalogue title has circulation history.</p>
                    ) : (
                      <ul className="analytics-bullet-list">
                        {data.inventory.neverBorrowedBooks.slice(0, 6).map((b) => (
                          <li key={b.id}>{b.title}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </section>
            )}

            {showBlock("intelligence") && (
              <>
                {/* Section G & H: Unfulfilled Searches & Smart Purchase Suggestions */}
                <div className="analytics-two-col">
                  <section className="admin-panel-card analytics-section-card">
                    <h3>Unfulfilled Search Insights</h3>
                    <p className="dashboard-sub">
                      {data.unfulfilledSearches.totalZeroResultSearches} zero-result search(es) recorded.{" "}
                      {data.unfulfilledSearches.privacyNote}
                    </p>
                    {data.unfulfilledSearches.zeroResultQueries.length === 0 ? (
                      <p className="analytics-empty-inline">
                        No repeated unsuccessful search queries recorded in this period.
                      </p>
                    ) : (
                      <div className="table-scroll">
                        <table className="admin-table compact-table">
                          <thead>
                            <tr>
                              <th>Query Term</th>
                              <th>Repeats</th>
                              <th>Last Seen</th>
                            </tr>
                          </thead>
                          <tbody>
                            {data.unfulfilledSearches.zeroResultQueries.map((q) => (
                              <tr key={q.query}>
                                <td>
                                  <strong>{q.query}</strong>
                                </td>
                                <td>{q.count}</td>
                                <td>
                                  {new Date(q.lastSearchedAt).toLocaleDateString()}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {data.unfulfilledSearches.lowResultQueries.length > 0 && (
                      <div className="analytics-low-res-box">
                        <span className="detail-meta-label">Sparse Matches (&le;2 books): </span>
                        {data.unfulfilledSearches.lowResultQueries
                          .map((q) => `${q.query} (${q.count}x)`)
                          .join(", ")}
                      </div>
                    )}
                  </section>

                  <section className="admin-panel-card analytics-section-card">
                    <h3>Smart Purchase Suggestions</h3>
                    <p className="dashboard-sub">
                      Evidence-based acquisition recommendations (advisory only; does not modify inventory).
                    </p>
                    {data.purchaseSuggestions.suggestions.length === 0 ? (
                      <p className="analytics-empty-inline">
                        Not enough demand pressure or catalogue gap evidence yet for acquisition recommendations.
                      </p>
                    ) : (
                      <div className="analytics-suggestions-list">
                        {data.purchaseSuggestions.suggestions.map((s, idx) => (
                          <div key={idx} className="analytics-suggestion-card">
                            <div className="analytics-suggestion-head">
                              <strong>{s.title}</strong>
                              <span
                                className={`availability-pill ${
                                  s.priority === "HIGH"
                                    ? "avail-unavailable"
                                    : "avail-limited"
                                }`}
                              >
                                {s.priority}
                              </span>
                            </div>
                            <p>{s.reason}</p>
                            <small>{s.evidence}</small>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>

                {/* Section I: Library Activity Heatmap */}
                <section className="admin-panel-card analytics-section-card">
                  <div className="analytics-card-head">
                    <div>
                      <h3>Library Activity Heatmap</h3>
                      <p className="dashboard-sub">
                        Usage intensity by day of week and hour of day.
                        {data.heatmap.peakWindow
                          ? ` Peak window: ${data.heatmap.peakWindow}.`
                          : ""}
                      </p>
                    </div>
                  </div>
                  <ActivityHeatmap
                    cells={data.heatmap.cells}
                    maxCount={data.heatmap.maxCount}
                  />
                </section>

                {/* Section J: NEXORA – Library Intelligence */}
                <section className="admin-panel-card analytics-section-card nexora-intelligence-card">
                  <div className="analytics-card-head">
                    <div>
                      <div className="hero-eyebrow">
                        <SparklesIcon className="icon-xs" />
                        <span>AI &amp; MEASURED INTELLIGENCE</span>
                      </div>
                      <h3>NEXORA – Library Intelligence</h3>
                      <p className="dashboard-sub">{data.nexoraIntelligence.note}</p>
                    </div>
                  </div>

                  <ul className="analytics-bullet-list">
                    {data.nexoraIntelligence.summaryBullets.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>

                  {onAskNexora && (
                    <div className="analytics-nexora-prompts">
                      {[
                        "Which books have high demand but low availability?",
                        "Which searches are frequently returning no results?",
                        "Which books should the library consider purchasing additional copies of?",
                        "What are the busiest library usage periods?",
                      ].map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          className="example-chip"
                          onClick={() => onAskNexora(prompt)}
                        >
                          <BotIcon className="icon-xs" />
                          <span>{prompt}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </>
        )
      )}
    </div>
  );
}
