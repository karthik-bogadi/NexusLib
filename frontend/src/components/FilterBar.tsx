import type { ActiveFilters, BookFacets } from "../types/library";
import { formatLevelLabel, hasActiveFilters } from "../utils/bookHelpers";
import { FilterIcon, RefreshIcon } from "./Icons";

interface FilterBarProps {
  filters: ActiveFilters;
  facets: BookFacets;
  disabled?: boolean;
  onChange: (next: ActiveFilters) => void;
  onReset: () => void;
}

const DEFAULT_LEVELS = ["beginner", "intermediate", "advanced", "reference"];

export function FilterBar({
  filters,
  facets,
  disabled = false,
  onChange,
  onReset,
}: FilterBarProps) {
  const levelOptions = facets.levels.length > 0 ? facets.levels : DEFAULT_LEVELS;
  const filtersActive = hasActiveFilters(filters);

  return (
    <section className="filter-bar" aria-label="Catalogue filters">
      <div className="filter-bar-head">
        <div className="filter-title">
          <FilterIcon className="icon-xs" />
          <span>Refine Results</span>
        </div>
        {filtersActive && (
          <button
            type="button"
            className="reset-filters-btn"
            onClick={onReset}
            disabled={disabled}
          >
            <RefreshIcon className="icon-xs" />
            <span>Reset filters</span>
          </button>
        )}
      </div>

      <div className="filter-controls">
        <label className="filter-field">
          <span>Category / Subject</span>
          <select
            value={filters.category}
            disabled={disabled}
            onChange={(e) =>
              onChange({ ...filters, category: e.target.value })
            }
          >
            <option value="">All Categories</option>
            {facets.categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </label>

        <label className="filter-field">
          <span>Author</span>
          <select
            value={filters.author}
            disabled={disabled}
            onChange={(e) =>
              onChange({ ...filters, author: e.target.value })
            }
          >
            <option value="">All Authors</option>
            {facets.authors.map((author) => (
              <option key={author} value={author}>
                {author}
              </option>
            ))}
          </select>
        </label>

        <label className="filter-field">
          <span>Learning Level</span>
          <select
            value={filters.level}
            disabled={disabled}
            onChange={(e) =>
              onChange({ ...filters, level: e.target.value })
            }
          >
            <option value="">All Levels</option>
            {levelOptions.map((lvl) => (
              <option key={lvl} value={lvl}>
                {formatLevelLabel(lvl)}
              </option>
            ))}
          </select>
        </label>

        <label className="filter-checkbox-field">
          <input
            type="checkbox"
            checked={filters.availableOnly}
            disabled={disabled}
            onChange={(e) =>
              onChange({ ...filters, availableOnly: e.target.checked })
            }
          />
          <span>Available copies only</span>
        </label>
      </div>

      {(filters.publishedAfter || (filters.sortBy && filters.sortBy !== "relevance")) && (
        <div className="voice-active-filter-pills">
          {filters.publishedAfter && (
            <span className="badge badge-subject">
              Published after {filters.publishedAfter}
            </span>
          )}
          {filters.sortBy && filters.sortBy !== "relevance" && (
            <span className="badge badge-level">
              Sorted by {filters.sortBy === "title" ? "Book Title" : "Published Year"}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
