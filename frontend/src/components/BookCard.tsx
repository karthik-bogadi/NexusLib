import { useState } from "react";
import type { AvailabilityInfo, Book } from "../types/library";
import {
  formatLevelLabel,
  getCoverPalette,
  getInitials,
  resolveBookAvailability,
} from "../utils/bookHelpers";
import { BookOpenIcon, MapPinIcon, SparklesIcon } from "./Icons";

interface BookCardProps {
  book: Book;
  availability?: AvailabilityInfo;
  relevanceReason?: string;
  relevanceScore?: number;
  onViewDetails: (book: Book, relevanceReason?: string) => void;
  onLocateBook?: (book: Book) => void;
}

export function BookCard({
  book,
  availability: availabilityProp,
  relevanceReason,
  relevanceScore,
  onViewDetails,
  onLocateBook,
}: BookCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const palette = getCoverPalette(book.category);
  const showCoverImage = Boolean(book.coverImageUrl && !imgFailed);
  const availability = resolveBookAvailability(book, availabilityProp);

  const availabilityClass =
    availability.status === "available"
      ? "avail-available"
      : availability.status === "limited"
        ? "avail-limited"
        : "avail-unavailable";

  return (
    <article className="book-card">
      <div className="book-card-top">
        <div
          className="book-cover"
          style={
            showCoverImage
              ? undefined
              : {
                  background: `linear-gradient(145deg, ${palette.bgStart}, ${palette.bgEnd})`,
                }
          }
        >
          {showCoverImage ? (
            <img
              src={book.coverImageUrl!}
              alt={`Cover of ${book.title}`}
              onError={() => setImgFailed(true)}
            />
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

        <div className="book-card-header-meta">
          <div className="book-badges">
            <span className="badge badge-category">{book.category}</span>
            {book.level && (
              <span className="badge badge-level-subtle">
                {formatLevelLabel(book.level)}
              </span>
            )}
            {book.isSample && (
              <span
                className="badge badge-sample"
                title="Sample/demo catalogue record for development and testing"
              >
                Sample Record
              </span>
            )}
          </div>

          <h3 className="book-title">{book.title}</h3>
          <p className="book-author">by {book.author}</p>

          <div className="book-availability-row">
            <span className={`availability-pill ${availabilityClass}`}>
              <span className="availability-dot" aria-hidden="true" />
              {availability.status === "available"
                ? "Available"
                : availability.status === "limited"
                  ? "Limited"
                  : "Checked Out"}
            </span>
            <span className="copies-count">
              {availability.availableCopies} / {availability.totalCopies} copies
            </span>
          </div>
        </div>
      </div>

      <p className="book-description">{book.description}</p>

      {relevanceReason && (
        <div className="relevance-box">
          <div className="relevance-head">
            <SparklesIcon className="icon-xs" />
            <span>Why recommended</span>
            {typeof relevanceScore === "number" && (
              <span className="relevance-match-pct">
                {Math.round(relevanceScore * 100)}% match
              </span>
            )}
          </div>
          <p className="relevance-text">{relevanceReason}</p>
        </div>
      )}

      <div className="book-card-footer">
        <div className="book-meta-mini">
          {book.publishedYear && <span>{book.publishedYear}</span>}
          {book.edition && <span>{book.edition}</span>}
          {book.shelfLocation && <span>Shelf {book.shelfLocation}</span>}
        </div>
        <div className="book-card-actions">
          {onLocateBook && (
            <button
              type="button"
              className="secondary-btn btn-sm locate-book-btn"
              onClick={() => onLocateBook(book)}
              title="Open Smart Book Locator & Digital Shelf for this book"
            >
              <MapPinIcon className="icon-xs" />
              <span>Locate Book</span>
            </button>
          )}
          <button
            type="button"
            className="view-details-btn"
            onClick={() => onViewDetails(book, relevanceReason)}
          >
            <BookOpenIcon className="icon-xs" />
            <span>View Details</span>
          </button>
        </div>
      </div>
    </article>
  );
}
