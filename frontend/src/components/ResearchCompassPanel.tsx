import { useEffect, useState } from "react";
import {
  ApiClientError,
  runResearchCompass,
  simplifyResearchPaper,
} from "../api/booksApi";
import type { Book } from "../types/library";
import type {
  FacultyEmailDraft,
  PaperSimplification,
  ResearchCompassResponse,
  ResearchLevel,
} from "../types/research";
import { copyTextToClipboard } from "../utils/bookHelpers";
import {
  AlertIcon,
  BookOpenIcon,
  CheckIcon,
  CompassIcon,
  CopyIcon,
  SparklesIcon,
} from "./Icons";
import { ResearchMindMap } from "./ResearchMindMap";

export interface ResearchSessionState {
  data: ResearchCompassResponse | null;
  lastQuery: string;
  activeTab: ResearchTabKey;
}

export type ResearchTabKey =
  | "overview"
  | "papers"
  | "mindmap"
  | "faculty"
  | "roadmap"
  | "opportunities";

interface ResearchCompassPanelProps {
  session: ResearchSessionState;
  onSessionChange: (next: ResearchSessionState) => void;
  incomingPrompt?: { text: string; seq: number } | null;
  onOpenBookDetails: (book: Book) => void;
  onQuickSubmitExternalRef?: React.MutableRefObject<
    (queryText: string) => Promise<void>
  >;
  isLoading: boolean;
  setIsLoading: (loading: boolean) => void;
}

const SUGGESTED_RESEARCH_PROMPTS = [
  "I want to explore Artificial Intelligence research.",
  "Find research papers in Computer Vision.",
  "Help me identify a research topic.",
  "Find faculty working in Machine Learning.",
  "Create a research roadmap for me.",
];

export function ResearchCompassPanel({
  session,
  onSessionChange,
  incomingPrompt,
  onOpenBookDetails,
  onQuickSubmitExternalRef,
  isLoading,
  setIsLoading,
}: ResearchCompassPanelProps) {
  const [error, setError] = useState<string | null>(null);
  const [academicLevel, setAcademicLevel] = useState<ResearchLevel>("beginner");
  const [expandedPaperId, setExpandedPaperId] = useState<string | null>(null);
  const [simplifyingPaperId, setSimplifyingPaperId] = useState<string | null>(null);
  const [draftEdits, setDraftEdits] = useState<Record<string, FacultyEmailDraft>>({});
  const [activeDraftFacultyId, setActiveDraftFacultyId] = useState<string | null>(
    null
  );
  const [copiedDraftId, setCopiedDraftId] = useState<string | null>(null);

  const executeResearchQuery = async (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (!trimmed || isLoading) return;
    setError(null);
    setIsLoading(true);
    try {
      const result = await runResearchCompass({
        query: trimmed,
        academicLevel,
      });
      const initialDrafts: Record<string, FacultyEmailDraft> = {};
      for (const d of result.emailDrafts) {
        initialDrafts[d.facultyId] = d;
      }
      setDraftEdits(initialDrafts);
      setExpandedPaperId(result.papers[0]?.id ?? null);
      onSessionChange({
        data: result,
        lastQuery: trimmed,
        activeTab: "overview",
      });
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Unable to complete research retrieval right now."
      );
    } finally {
      setIsLoading(false);
    }
  };

  if (onQuickSubmitExternalRef) {
    onQuickSubmitExternalRef.current = executeResearchQuery;
  }

  useEffect(() => {
    if (incomingPrompt?.text.trim()) {
      void executeResearchQuery(incomingPrompt.text);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingPrompt?.seq]);

  const handleResimplifyPaper = async (
    paperId: string,
    title: string,
    abstract: string | null,
    level: ResearchLevel
  ) => {
    if (!session.data) return;
    setSimplifyingPaperId(paperId);
    try {
      const { simplification } = await simplifyResearchPaper({
        title,
        abstract,
        level,
      });
      const updatedPapers = session.data.papers.map((p) =>
        p.id === paperId ? { ...p, simplification } : p
      );
      onSessionChange({
        ...session,
        data: { ...session.data, papers: updatedPapers },
      });
    } catch {
      // Keep existing simplification on transient failure
    } finally {
      setSimplifyingPaperId(null);
    }
  };

  const setActiveTab = (tab: ResearchTabKey) => {
    onSessionChange({ ...session, activeTab: tab });
  };

  const renderSimplification = (
    sim: PaperSimplification,
    paperId: string,
    title: string,
    abstract: string | null
  ) => (
    <div className="rc-paper-simp">
      <div className="rc-simp-bar">
        <span className="badge badge-level-subtle">
          {sim.groundedInAbstract
            ? "Grounded in Retrieved Abstract"
            : "Abstract Unavailable — Metadata Summary"}
        </span>
        <div className="rc-level-mini-btns">
          {(["beginner", "intermediate", "advanced"] as ResearchLevel[]).map(
            (lvl) => (
              <button
                key={lvl}
                type="button"
                className="secondary-btn btn-sm"
                disabled={simplifyingPaperId === paperId}
                onClick={() =>
                  void handleResimplifyPaper(paperId, title, abstract, lvl)
                }
              >
                {simplifyingPaperId === paperId ? "..." : lvl}
              </button>
            )
          )}
        </div>
      </div>

      <dl className="rc-simp-list">
        <div>
          <dt>What problem does it address?</dt>
          <dd>{sim.problem}</dd>
        </div>
        <div>
          <dt>Why is it important?</dt>
          <dd>{sim.whyImportant}</dd>
        </div>
        <div>
          <dt>Approach / Methodology</dt>
          <dd>{sim.approach}</dd>
        </div>
        <div>
          <dt>Key Findings</dt>
          <dd>{sim.keyFindings}</dd>
        </div>
        <div>
          <dt>Limitations</dt>
          <dd>{sim.limitations}</dd>
        </div>
        <div>
          <dt>Takeaway</dt>
          <dd>{sim.beginnerTakeaway}</dd>
        </div>
      </dl>
    </div>
  );

  const data = session.data;

  return (
    <div className="rc-panel-body">
      {/* Level selector & intro when empty */}
      {!data && !isLoading && (
        <div className="rc-welcome-box">
          <div className="rc-welcome-badge">
            <CompassIcon className="icon-md" />
          </div>
          <h3>Nexus Research Compass</h3>
          <p className="rc-welcome-sub">From curiosity to research discovery.</p>
          <p className="rc-welcome-hint">
            Describe your domain, academic year, or research question below using text or voice (EN / తెలుగు).
          </p>

          <label className="rc-level-row">
            <span>Academic Level:</span>
            <select
              value={academicLevel}
              onChange={(e) => setAcademicLevel(e.target.value as ResearchLevel)}
            >
              <option value="beginner">Beginner / Exploring</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced / Thesis</option>
            </select>
          </label>

          <div className="rc-starters">
            {SUGGESTED_RESEARCH_PROMPTS.map((p) => (
              <button
                key={p}
                type="button"
                className="example-chip"
                onClick={() => void executeResearchQuery(p)}
              >
                {p}
              </button>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="form-error-banner" role="alert">
          <AlertIcon className="icon-xs" />
          <span>{error}</span>
        </div>
      )}

      {isLoading && (
        <div className="rc-loading-box">
          <div className="nexora-bubble nexora-typing">
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span>
              Querying OpenAlex, arXiv, NSF Awards &amp; NexusLib faculty/catalogue...
            </span>
          </div>
        </div>
      )}

      {data && !isLoading && (
        <div className="rc-results-shell">
          <div className="rc-tabs-strip" role="tablist" aria-label="Research sections">
            {(
              [
                { id: "overview", label: "Overview" },
                { id: "papers", label: `Papers (${data.papers.length})` },
                { id: "mindmap", label: "Mind Map" },
                { id: "faculty", label: `Faculty (${data.matchedFaculty.length})` },
                { id: "roadmap", label: "Roadmap" },
                { id: "opportunities", label: `Opportunities (${data.opportunities.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={session.activeTab === t.id}
                className={`rc-tab-pill ${
                  session.activeTab === t.id ? "active" : ""
                }`}
                onClick={() => setActiveTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {data.retrievalWarnings.length > 0 && (
            <div className="rc-warning-note">
              {data.retrievalWarnings.map((w, i) => (
                <div key={i}>{w}</div>
              ))}
            </div>
          )}

          {/* OVERVIEW TAB */}
          {session.activeTab === "overview" && (
            <div className="rc-section-stack">
              <div className="rc-card">
                <span className="badge badge-category">1. INTEREST PROFILE</span>
                <h4>{data.interestProfile.primaryInterest}</h4>
                <p className="rc-path-text">
                  {data.interestProfile.hierarchyPath.join(" → ")}
                </p>
                <div className="rc-mini-pills">
                  <span className="badge badge-level-subtle">
                    Level: {data.interestProfile.academicLevel}
                  </span>
                  {data.interestProfile.keywords.slice(0, 5).map((kw) => (
                    <span key={kw} className="keyword-pill">
                      {kw}
                    </span>
                  ))}
                </div>
              </div>

              <div className="rc-card">
                <span className="badge badge-category">
                  2. RECOMMENDED RESEARCH DIRECTIONS
                </span>
                <div className="rc-dir-list">
                  {data.recommendedDirections.map((dir) => (
                    <div key={dir.name} className="rc-dir-item">
                      <strong>{dir.name}</strong>
                      <p>{dir.description}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rc-card">
                <span className="badge badge-category">
                  RELEVANT NEXUSLIB LIBRARY BOOKS ({data.libraryBooks.length})
                </span>
                {data.libraryBooks.length === 0 ? (
                  <p className="dashboard-sub">
                    No direct catalogue books found for this topic; explore the external papers tab.
                  </p>
                ) : (
                  <div className="nexora-cards-list">
                    {data.libraryBooks.map((item) => (
                      <div key={item.book.id} className="nexora-mini-book">
                        <div className="nexora-mini-book-info">
                          <strong>{item.book.title}</strong>
                          <span>
                            {item.book.author} &middot; {item.book.category}
                          </span>
                          <span
                            className={`availability-pill ${
                              item.availability.status === "available"
                                ? "avail-available"
                                : "avail-limited"
                            }`}
                          >
                            {item.availability.label}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="secondary-btn btn-sm"
                          onClick={() =>
                            onOpenBookDetails({
                              ...item.book,
                              availability: item.availability,
                            })
                          }
                        >
                          <BookOpenIcon className="icon-xs" />
                          <span>Open</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PAPERS TAB */}
          {session.activeTab === "papers" && (
            <div className="rc-section-stack">
              {data.papers.length === 0 ? (
                <div className="rc-card">
                  <p className="dashboard-sub">
                    External academic paper sources returned no results for this query. Try more specific keywords.
                  </p>
                </div>
              ) : (
                data.papers.map((paper) => {
                  const isOpenPaper = expandedPaperId === paper.id;
                  return (
                    <article key={paper.id} className="rc-card rc-paper-card">
                      <div className="rc-paper-meta">
                        <span
                          className={`badge ${
                            paper.verificationStatus === "VERIFIED_PUBLICATION"
                              ? "badge-category"
                              : "badge-level-subtle"
                          }`}
                        >
                          {paper.sourceName} &middot;{" "}
                          {paper.verificationStatus === "VERIFIED_PUBLICATION"
                            ? "Verified Publication"
                            : paper.verificationStatus === "PREPRINT"
                              ? "Preprint"
                              : "Incomplete Metadata"}
                        </span>
                        {paper.year && (
                          <span className="rc-year-badge">{paper.year}</span>
                        )}
                      </div>

                      <h4>{paper.title}</h4>
                      <p className="rc-authors">
                        {paper.authors.length > 0
                          ? paper.authors.join(", ")
                          : "Authors not listed"}
                        {paper.venue ? ` · ${paper.venue}` : ""}
                      </p>

                      {paper.abstract && (
                        <p className="rc-abstract">
                          {paper.abstract.length > 220 && !isOpenPaper
                            ? `${paper.abstract.slice(0, 220)}...`
                            : paper.abstract}
                        </p>
                      )}

                      <div className="rc-paper-actions">
                        <a
                          href={paper.doiUrl ?? paper.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="secondary-btn btn-sm"
                        >
                          Original Paper
                        </a>
                        {paper.openAccessPdfUrl && (
                          <a
                            href={paper.openAccessPdfUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="secondary-btn btn-sm"
                          >
                            Open PDF
                          </a>
                        )}
                        <button
                          type="button"
                          className="primary-btn btn-sm"
                          onClick={() =>
                            setExpandedPaperId(isOpenPaper ? null : paper.id)
                          }
                        >
                          <SparklesIcon className="icon-xs" />
                          <span>
                            {isOpenPaper ? "Hide Breakdown" : "Simplify Paper"}
                          </span>
                        </button>
                      </div>

                      {isOpenPaper &&
                        renderSimplification(
                          paper.simplification,
                          paper.id,
                          paper.title,
                          paper.abstract
                        )}
                    </article>
                  );
                })
              )}
            </div>
          )}

          {/* MIND MAP TAB */}
          {session.activeTab === "mindmap" && (
            <ResearchMindMap
              root={data.mindMap}
              onSelectPaperId={(pid) => {
                setExpandedPaperId(pid);
                setActiveTab("papers");
              }}
              onSelectBookId={(bid) => {
                const match = data.libraryBooks.find((b) => b.book.id === bid);
                if (match) {
                  onOpenBookDetails({
                    ...match.book,
                    availability: match.availability,
                  });
                }
              }}
              onSelectFacultyId={(fid) => {
                setActiveDraftFacultyId(fid);
                setActiveTab("faculty");
              }}
            />
          )}

          {/* FACULTY MATCHING + EMAIL CONTACT ASSISTANCE */}
          {session.activeTab === "faculty" && (
            <div className="rc-section-stack">
              {data.matchedFaculty.length === 0 ? (
                <div className="rc-card">
                  <p className="dashboard-sub">
                    No active Faculty members with matching research interests are stored in NexusLib yet.
                  </p>
                </div>
              ) : (
                data.matchedFaculty.map((fac) => {
                  const draft = draftEdits[fac.id];
                  const showDraft = activeDraftFacultyId === fac.id;
                  return (
                    <div key={fac.id} className="rc-card">
                      <div className="rc-paper-meta">
                        <span className="badge badge-category">
                          {fac.department ?? "Faculty"}
                        </span>
                        {fac.matchScore > 0 && (
                          <span className="badge badge-level-subtle">
                            Matched Profile
                          </span>
                        )}
                      </div>
                      <h4>{fac.name}</h4>
                      {fac.designation && (
                        <p className="rc-authors">{fac.designation}</p>
                      )}
                      <p className="rc-abstract">{fac.matchReason}</p>
                      {fac.researchInterests.length > 0 && (
                        <div className="rc-mini-pills">
                          {fac.researchInterests.map((ri) => (
                            <span key={ri} className="keyword-pill">
                              {ri}
                            </span>
                          ))}
                        </div>
                      )}
                      <p className="rc-contact-line">
                        {fac.email ? (
                          <span>Email: {fac.email}</span>
                        ) : (
                          <span>{fac.contactProtectedNote}</span>
                        )}
                      </p>

                      {draft && (
                        <div className="rc-draft-wrap">
                          <button
                            type="button"
                            className="secondary-btn btn-sm"
                            onClick={() =>
                              setActiveDraftFacultyId(showDraft ? null : fac.id)
                            }
                          >
                            {showDraft
                              ? "Hide Email Draft"
                              : "Draft Contact Email"}
                          </button>

                          {showDraft && (
                            <div className="rc-email-draft-box">
                              <small className="dashboard-sub">
                                Editable draft (never sent automatically):
                              </small>
                              <input
                                type="text"
                                value={draft.subject}
                                onChange={(e) =>
                                  setDraftEdits((prev) => ({
                                    ...prev,
                                    [fac.id]: { ...draft, subject: e.target.value },
                                  }))
                                }
                                aria-label="Email subject"
                              />
                              <textarea
                                rows={5}
                                value={draft.body}
                                onChange={(e) =>
                                  setDraftEdits((prev) => ({
                                    ...prev,
                                    [fac.id]: { ...draft, body: e.target.value },
                                  }))
                                }
                                aria-label="Email body"
                              />
                              <button
                                type="button"
                                className="secondary-btn btn-sm"
                                onClick={async () => {
                                  const ok = await copyTextToClipboard(
                                    `Subject: ${draft.subject}\n\n${draft.body}`
                                  );
                                  if (ok) {
                                    setCopiedDraftId(fac.id);
                                    setTimeout(() => setCopiedDraftId(null), 2000);
                                  }
                                }}
                              >
                                {copiedDraftId === fac.id ? (
                                  <>
                                    <CheckIcon className="icon-xs" />
                                    <span>Copied Draft!</span>
                                  </>
                                ) : (
                                  <>
                                    <CopyIcon className="icon-xs" />
                                    <span>Copy Email Draft</span>
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* ROADMAP & SKILLS */}
          {session.activeTab === "roadmap" && (
            <div className="rc-section-stack">
              <div className="rc-card">
                <span className="badge badge-category">RESEARCH ROADMAP</span>
                <ol className="rc-roadmap-list">
                  {data.roadmap.map((step) => (
                    <li key={step.stepNumber}>
                      <span className="sl-step-num">{step.stepNumber}</span>
                      <div>
                        <strong>{step.title}</strong>
                        <p>{step.description}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="rc-card">
                <span className="badge badge-category">REQUIRED SKILLS</span>
                <div className="rc-dir-list">
                  {data.skills.map((sk) => (
                    <div key={sk.name} className="rc-dir-item">
                      <strong>
                        {sk.name} <small>({sk.category})</small>
                      </strong>
                      <p>{sk.whyRequired}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* OPPORTUNITIES TAB */}
          {session.activeTab === "opportunities" && (
            <div className="rc-section-stack">
              {data.opportunities.length === 0 ? (
                <div className="rc-card">
                  <p className="dashboard-sub">
                    No verified external grant or mentorship opportunities were retrieved for this query.
                  </p>
                </div>
              ) : (
                data.opportunities.map((opp) => (
                  <div key={opp.id} className="rc-card">
                    <div className="rc-paper-meta">
                      <span
                        className={`badge ${
                          opp.status === "OPEN_OR_ACTIVE"
                            ? "badge-category"
                            : "badge-level-subtle"
                        }`}
                      >
                        {opp.sourceName} &middot;{" "}
                        {opp.status === "OPEN_OR_ACTIVE"
                          ? "Active / Open"
                          : opp.status === "HISTORICAL"
                            ? "Historical"
                            : "Directory"}
                      </span>
                      {opp.deadlineOrEndDate && (
                        <span className="rc-year-badge">
                          End: {opp.deadlineOrEndDate}
                        </span>
                      )}
                    </div>
                    <h4>{opp.title}</h4>
                    <p className="rc-authors">
                      {opp.organization}
                      {opp.location ? ` · ${opp.location}` : ""}
                    </p>
                    {opp.fundingInfo && (
                      <p className="rc-abstract">
                        <strong>Funding / ID:</strong> {opp.fundingInfo}
                      </p>
                    )}
                    <p className="rc-abstract">{opp.description}</p>
                    {opp.eligibility && (
                      <p className="rc-contact-line">
                        Eligibility: {opp.eligibility}
                      </p>
                    )}
                    {opp.url && (
                      <a
                        href={opp.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="secondary-btn btn-sm"
                      >
                        Open Verified Listing
                      </a>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
