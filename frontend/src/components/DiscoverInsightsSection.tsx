import { useCallback, useEffect, useState } from "react";
import { fetchPublicInsights } from "../api/booksApi";
import type { PublicInsightsPayload } from "../types/analytics";
import type { Book } from "../types/library";
import { HorizontalBarChart } from "./AnalyticsCharts";
import { BookCard } from "./BookCard";
import { BookOpenIcon, RefreshIcon, SparklesIcon } from "./Icons";

interface DiscoverInsightsSectionProps {
  refreshToken: number;
  onSelectBook: (book: Book) => void;
}

type LovedTab = "mostViewed" | "mostBorrowed" | "mostSearched" | "trendingWeek";

export function DiscoverInsightsSection({
  refreshToken,
  onSelectBook,
}: DiscoverInsightsSectionProps) {
  const [insights, setInsights] = useState<PublicInsightsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [lovedTab, setLovedTab] = useState<LovedTab>("mostViewed");

  const loadInsights = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const data = await fetchPublicInsights();
      setInsights(data);
    } catch {
      // Keep public insights isolated: never disrupt Discover catalogue if insights fail
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInsights();
  }, [loadInsights, refreshToken]);

  if (failed && !insights) {
    return (
      <section
        className="discover-insights-section"
        aria-label="NexusLib Library Insights"
      >
        <div className="analytics-toolbar">
          <div>
            <h2>NexusLib – Library Insights</h2>
            <p className="dashboard-sub">
              Explore what&apos;s happening across our library community.
            </p>
          </div>
          <button
            type="button"
            className="secondary-btn btn-sm"
            onClick={() => void loadInsights()}
          >
            <RefreshIcon className="icon-xs" />
            <span>Retry Insights</span>
          </button>
        </div>
      </section>
    );
  }

  if (loading && !insights) {
    return (
      <section
        className="discover-insights-section"
        aria-label="NexusLib Library Insights"
      >
        <div className="state-card">Loading live community insights...</div>
      </section>
    );
  }

  if (!insights) {
    return null;
  }

  const lovedList =
    lovedTab === "mostViewed"
      ? insights.mostLoved.mostViewed
      : lovedTab === "mostBorrowed"
        ? insights.mostLoved.mostBorrowed
        : lovedTab === "mostSearched"
          ? insights.mostLoved.mostSearched
          : insights.mostLoved.trendingWeek;

  return (
    <section
      className="discover-insights-section"
      aria-label="NexusLib Library Insights"
    >
      <div className="insights-header-band">
        <div>
          <div className="hero-eyebrow">
            <SparklesIcon className="icon-xs" />
            <span>LIVE AGGREGATE COMMUNITY ANALYTICS</span>
          </div>
          <h2>NexusLib – Library Insights</h2>
          <p className="dashboard-sub">
            Explore what&apos;s happening across our library community.
          </p>
        </div>
        <div className="insights-header-meta">
          <span className="analytics-updated-stamp">
            Last updated: {new Date(insights.generatedAt).toLocaleString()}
          </span>
          <button
            type="button"
            className="secondary-btn btn-sm"
            onClick={() => void loadInsights()}
            disabled={loading}
          >
            <RefreshIcon className="icon-xs" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Section A – NexusLib Community */}
      <div className="analytics-mini-kpi-grid community-kpi-grid">
        <div className="analytics-mini-kpi">
          <span>Members Online</span>
          <strong>{insights.community.onlineMembers}</strong>
          <small>Active anonymous aggregate count</small>
        </div>
        <div className="analytics-mini-kpi">
          <span>Registered Members</span>
          <strong>{insights.community.registeredMembers}</strong>
          <small>Active NexusLib readers</small>
        </div>
        <div className="analytics-mini-kpi">
          <span>Catalogue Titles</span>
          <strong>{insights.community.totalTitles}</strong>
          <small>{insights.community.totalCopies} total physical copies</small>
        </div>
        <div className="analytics-mini-kpi">
          <span>Monthly Circulation</span>
          <strong>{insights.community.borrowedThisMonth}</strong>
          <small>{insights.community.returnedThisMonth} returned this month</small>
        </div>
      </div>

      {/* Section B – Most Loved Books */}
      <div className="admin-panel-card analytics-section-card">
        <div className="analytics-card-head">
          <h3>Most Loved Books</h3>
          <div className="tab-row compact-tabs" role="tablist">
            {(
              [
                ["mostViewed", "Most Viewed"],
                ["mostBorrowed", "Most Borrowed"],
                ["mostSearched", "Most Searched"],
                ["trendingWeek", "Trending This Week"],
              ] as Array<[LovedTab, string]>
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={lovedTab === k}
                className={`mode-pill ${lovedTab === k ? "active" : ""}`}
                onClick={() => setLovedTab(k)}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {lovedList.length === 0 ? (
          <p className="analytics-empty-inline">
            Not enough community interactions recorded yet for this ranking.
          </p>
        ) : (
          <div className="books-grid insights-books-grid">
            {lovedList.map((item) => (
              <BookCard
                key={item.book.id}
                book={item.book}
                relevanceReason={`${item.views} views · ${item.searches} searches · ${item.borrows} borrows`}
                onViewDetails={(book) => onSelectBook(book)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Section C & D: Community Reading Trends + Books in Demand */}
      <div className="analytics-two-col">
        <div className="admin-panel-card analytics-section-card">
          <h3>Community Reading Trends</h3>
          <HorizontalBarChart
            items={insights.readingTrends.popularCategories.map((c) => ({
              label: c.category,
              value: c.interactions + c.borrows,
              sublabel: `${c.borrows} borrows`,
            }))}
            emptyMessage="No category trends recorded yet."
          />

          {insights.readingTrends.popularSubjects.length > 0 && (
            <div className="analytics-subject-chips">
              {insights.readingTrends.popularSubjects.map((s) => (
                <span key={s.subject} className="keyword-chip">
                  {s.subject} ({s.interactions})
                </span>
              ))}
            </div>
          )}

          {(insights.readingTrends.studentCategories.length > 0 ||
            insights.readingTrends.facultyCategories.length > 0) && (
            <div className="analytics-role-interest-row">
              {insights.readingTrends.studentCategories.length > 0 && (
                <div>
                  <span className="detail-meta-label">Student Interests</span>
                  <p className="analytics-small-note">
                    {insights.readingTrends.studentCategories
                      .map((c) => `${c.category} (${c.count})`)
                      .join(", ")}
                  </p>
                </div>
              )}
              {insights.readingTrends.facultyCategories.length > 0 && (
                <div>
                  <span className="detail-meta-label">Faculty Interests</span>
                  <p className="analytics-small-note">
                    {insights.readingTrends.facultyCategories
                      .map((c) => `${c.category} (${c.count})`)
                      .join(", ")}
                  </p>
                </div>
              )}
            </div>
          )}
          <p className="analytics-small-note">{insights.readingTrends.roleTrendsNote}</p>
        </div>

        <div className="admin-panel-card analytics-section-card">
          <h3>Books in Demand</h3>
          <p className="dashboard-sub">
            Popular titles across searches, views, and active borrowings.
          </p>
          {insights.booksInDemand.length === 0 ? (
            <p className="analytics-empty-inline">
              No high-demand titles recorded yet.
            </p>
          ) : (
            <div className="analytics-demand-compact-list">
              {insights.booksInDemand.map((item) => (
                <div key={item.book.id} className="analytics-demand-compact-item">
                  <div>
                    <strong>{item.book.title}</strong>
                    <span className="table-sub">
                      {item.book.author} · {item.book.availability.label}
                    </span>
                  </div>
                  <div className="analytics-book-right">
                    <span
                      className={`availability-pill ${
                        item.demandPressure === "HIGH"
                          ? "avail-unavailable"
                          : item.demandPressure === "MODERATE"
                            ? "avail-limited"
                            : "avail-available"
                      }`}
                    >
                      {item.demandPressure} DEMAND
                    </span>
                    <button
                      type="button"
                      className="secondary-btn btn-sm"
                      onClick={() => onSelectBook(item.book)}
                    >
                      <BookOpenIcon className="icon-xs" />
                      <span>Details</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Section E – NexusLib Milestones */}
      {insights.milestones.length > 0 && (
        <div className="admin-panel-card analytics-section-card">
          <h3>NexusLib Milestones</h3>
          <div className="analytics-milestones-grid">
            {insights.milestones.map((m) => (
              <div key={m.id} className="analytics-milestone-card">
                <strong>
                  {m.value} {m.unit}
                </strong>
                <span>{m.title}</span>
                <small>{m.description}</small>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
