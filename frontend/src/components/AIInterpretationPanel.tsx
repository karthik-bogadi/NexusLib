import type { DiscoveryResult } from "../types/library";
import { formatLevelLabel } from "../utils/bookHelpers";
import { AlertIcon, SparklesIcon } from "./Icons";

interface AIInterpretationPanelProps {
  discovery: DiscoveryResult;
}

export function AIInterpretationPanel({ discovery }: AIInterpretationPanelProps) {
  const keywords = Array.isArray(discovery.keywords) ? discovery.keywords : [];
  const detectedSubject = discovery.detectedSubject || "General Library Catalogue";
  const interpretedQuery =
    discovery.interpretedQuery || `Search results for "${discovery.query}"`;

  return (
    <section className="ai-panel" aria-label="AI Query Interpretation">
      {discovery.fallbackUsed && (
        <div className="fallback-banner" role="status">
          <AlertIcon className="icon-sm" />
          <div>
            <strong>Keyword Fallback Active:</strong>{" "}
            <span>
              {discovery.fallbackReason ??
                "Groq AI is currently unavailable. Showing verified keyword-based catalogue matches."}
            </span>
          </div>
        </div>
      )}

      <div className="ai-panel-header">
        <div className="ai-panel-title">
          <SparklesIcon className="icon-sm" />
          <span>
            {discovery.fallbackUsed
              ? "Query Analysis (Keyword Fallback)"
              : "AI Query Understanding"}
          </span>
        </div>
        <span className="ai-grounding-note">
          Grounded strictly in PostgreSQL catalogue records
        </span>
      </div>

      <p className="ai-interpreted-text">{interpretedQuery}</p>

      <div className="ai-metadata-grid">
        <div className="ai-meta-item">
          <span className="ai-meta-label">Detected Subject</span>
          <span className="badge badge-subject">{detectedSubject}</span>
        </div>

        {discovery.learningLevel && (
          <div className="ai-meta-item">
            <span className="ai-meta-label">Learning Level</span>
            <span className="badge badge-level">
              {formatLevelLabel(discovery.learningLevel)}
            </span>
          </div>
        )}

        {keywords.length > 0 && (
          <div className="ai-meta-item ai-meta-keywords">
            <span className="ai-meta-label">Extracted Keywords</span>
            <div className="keyword-pills">
              {keywords.map((kw) => (
                <span key={kw} className="keyword-pill">
                  {kw}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
