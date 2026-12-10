import { useRef, useState, type FormEvent } from "react";
import type { SearchMode } from "../types/library";
import { EXAMPLE_DISCOVERY_QUERIES } from "../utils/bookHelpers";
import { useVoiceRecognition, type VoiceLanguage } from "../utils/voice";
import {
  AlertIcon,
  CloseIcon,
  MicIcon,
  MicOffIcon,
  SearchIcon,
  SparklesIcon,
} from "./Icons";

interface SearchHeroProps {
  query: string;
  mode: SearchMode;
  isLoading: boolean;
  onQueryChange: (value: string) => void;
  onModeChange: (mode: SearchMode) => void;
  onSearch: (overrideQuery?: string) => void;
  onClear: () => void;
}

export function SearchHero({
  query,
  mode,
  isLoading,
  onQueryChange,
  onModeChange,
  onSearch,
  onClear,
}: SearchHeroProps) {
  const [voiceLang, setVoiceLang] = useState<VoiceLanguage>("en-US");
  const preVoiceQueryRef = useRef("");

  const voice = useVoiceRecognition({
    language: voiceLang,
    onTranscript: (text) => {
      onQueryChange(text);
    },
    onAutoSubmit: (finalText) => {
      const cleaned = finalText.trim();
      if (!cleaned) return;
      onQueryChange(cleaned);
      onSearch(cleaned);
    },
    onCancel: () => {
      onQueryChange(preVoiceQueryRef.current);
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (voice.status === "listening") {
      voice.stopWithoutSubmit();
    }
    onSearch();
  };

  const handleExampleClick = (example: string) => {
    if (voice.status === "listening") {
      voice.stopWithoutSubmit();
    }
    onQueryChange(example);
    if (mode !== "ai") {
      onModeChange("ai");
    }
    onSearch(example);
  };

  const handleMicToggle = () => {
    if (voice.status === "listening") {
      voice.finishListening();
    } else {
      preVoiceQueryRef.current = query;
      voice.startListening();
    }
  };

  return (
    <section className="hero-panel" aria-label="Intelligent Book Discovery">
      <div className="hero-eyebrow">
        <SparklesIcon className="icon-sm" />
        <span>AI-Powered Academic &amp; Research Discovery</span>
      </div>

      <h1 className="hero-title">
        Discover the right books for your research and coursework.
      </h1>
      <p className="hero-subtitle">
        Ask a natural-language question for intelligent subject &amp; skill-level matching, or switch to direct catalogue search by title, author, or ISBN.
      </p>

      <div className="mode-toggle" role="tablist" aria-label="Search mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "ai"}
          className={`mode-pill ${mode === "ai" ? "active" : ""}`}
          onClick={() => onModeChange("ai")}
        >
          <SparklesIcon className="icon-xs" />
          <span>AI Discovery Assistant</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "catalogue"}
          className={`mode-pill ${mode === "catalogue" ? "active" : ""}`}
          onClick={() => onModeChange("catalogue")}
        >
          <SearchIcon className="icon-xs" />
          <span>Catalogue Search</span>
        </button>
      </div>

      <form className="search-form" onSubmit={handleSubmit} role="search">
        <div className="search-input-wrap search-input-with-voice">
          <span className="search-leading-icon">
            {mode === "ai" ? (
              <SparklesIcon className="icon-md" />
            ) : (
              <SearchIcon className="icon-md" />
            )}
          </span>
          <input
            type="text"
            className="search-input"
            value={query}
            maxLength={mode === "ai" ? 500 : 200}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={
              mode === "ai"
                ? "Ask naturally, e.g. 'I want books to learn machine learning from basics'"
                : "Search by book title, author, subject, keyword, or ISBN..."
            }
            aria-label="Ask Naturally — Search NexusLib books"
          />

          <div className="search-input-actions">
            {query.trim().length > 0 && (
              <button
                type="button"
                className="clear-input-btn inline-action-btn"
                onClick={onClear}
                aria-label="Clear search"
                title="Clear search"
              >
                <CloseIcon className="icon-sm" />
              </button>
            )}

            <select
              className="voice-lang-select"
              value={voiceLang}
              onChange={(e) => setVoiceLang(e.target.value as VoiceLanguage)}
              aria-label="Voice recognition language"
              title="Voice recognition language (English / Telugu)"
              disabled={voice.status === "listening"}
            >
              <option value="en-US">EN</option>
              <option value="te-IN">తెలుగు</option>
            </select>

            <button
              type="button"
              className={`voice-mic-btn ${
                voice.status === "listening" ? "listening" : ""
              }`}
              onClick={handleMicToggle}
              aria-label={
                voice.status === "listening"
                  ? "Stop voice input"
                  : "Speak to Ask Naturally (NEXORA Voice)"
              }
              aria-pressed={voice.status === "listening"}
              title={
                voice.supported
                  ? voice.status === "listening"
                    ? "Stop listening"
                    : "Speak your search query (NEXORA Voice)"
                  : "Speech recognition unavailable in this browser"
              }
            >
              {voice.status === "listening" ? (
                <MicOffIcon className="icon-sm" />
              ) : (
                <MicIcon className="icon-sm" />
              )}
            </button>
          </div>
        </div>

        <button
          type="submit"
          className="search-submit-btn"
          disabled={isLoading || (mode === "ai" && query.trim().length === 0)}
        >
          {isLoading ? (
            <>
              <span className="spinner" aria-hidden="true" />
              <span>Searching...</span>
            </>
          ) : (
            <>
              <SearchIcon className="icon-sm" />
              <span>{mode === "ai" ? "Discover Books" : "Search Catalogue"}</span>
            </>
          )}
        </button>
      </form>

      {(voice.status === "listening" ||
        voice.status === "recognized" ||
        voice.errorMessage) && (
        <div
          className={`voice-status-bar ${
            voice.errorMessage
              ? "voice-error"
              : voice.status === "listening"
                ? "voice-listening"
                : "voice-recognized"
          }`}
          role="status"
        >
          {voice.status === "listening" && (
            <>
              <span className="voice-pulse-dot" aria-hidden="true" />
              <span>
                Listening continuously ({voiceLang === "te-IN" ? "తెలుగు" : "English"}) — pause naturally or click Finish:{" "}
                {voice.interimText ? `"${voice.interimText}"` : "Speak your query now."}
              </span>
              <div className="voice-bar-actions">
                <button
                  type="button"
                  className="link-btn"
                  onClick={voice.finishListening}
                >
                  Finish
                </button>
                <button
                  type="button"
                  className="link-btn muted"
                  onClick={voice.cancelListening}
                >
                  Cancel
                </button>
              </div>
            </>
          )}
          {voice.status === "recognized" && !voice.errorMessage && (
            <span>
              Speech completed and submitted automatically. You can edit above to refine your search.
            </span>
          )}
          {voice.errorMessage && (
            <>
              <AlertIcon className="icon-xs" />
              <span>{voice.errorMessage}</span>
              <button
                type="button"
                className="link-btn"
                onClick={voice.clearError}
              >
                Dismiss
              </button>
            </>
          )}
        </div>
      )}

      <div className="example-queries" aria-label="Sample discovery prompts">
        <span className="example-label">Try asking:</span>
        <div className="example-chips">
          {EXAMPLE_DISCOVERY_QUERIES.map((example) => (
            <button
              key={example}
              type="button"
              className="example-chip"
              onClick={() => handleExampleClick(example)}
              disabled={isLoading}
            >
              {example}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
