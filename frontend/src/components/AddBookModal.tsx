import { useState, type FormEvent } from "react";
import { ApiClientError, createBook } from "../api/booksApi";
import type { Book, LearningLevel } from "../types/library";
import { CloseIcon } from "./Icons";

interface AddBookModalProps {
  open: boolean;
  onClose: () => void;
  onBookCreated: (book: Book) => void;
}

export function AddBookModal({
  open,
  onClose,
  onBookCreated,
}: AddBookModalProps) {
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [isbn, setIsbn] = useState("");
  const [category, setCategory] = useState("Computer Science");
  const [level, setLevel] = useState<LearningLevel | "">("beginner");
  const [subjectsText, setSubjectsText] = useState("");
  const [keywordsText, setKeywordsText] = useState("");
  const [publisher, setPublisher] = useState("");
  const [publishedYear, setPublishedYear] = useState("2024");
  const [edition, setEdition] = useState("");
  const [shelfLocation, setShelfLocation] = useState("");
  const [totalCopies, setTotalCopies] = useState("3");
  const [availableCopies, setAvailableCopies] = useState("3");
  const [description, setDescription] = useState("");
  const [adminKey, setAdminKey] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return null;
  }

  const splitCommaList = (raw: string): string[] =>
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const parsedTotal = Number(totalCopies);
      const parsedAvailable = Number(availableCopies);
      const parsedYear = publishedYear.trim() ? Number(publishedYear) : undefined;

      const { book } = await createBook(
        {
          title: title.trim(),
          author: author.trim(),
          ...(isbn.trim() ? { isbn: isbn.trim() } : {}),
          description: description.trim(),
          category: category.trim(),
          subjects: splitCommaList(subjectsText),
          keywords: splitCommaList(keywordsText),
          ...(level ? { level } : {}),
          ...(publisher.trim() ? { publisher: publisher.trim() } : {}),
          ...(parsedYear ? { publishedYear: parsedYear } : {}),
          ...(edition.trim() ? { edition: edition.trim() } : {}),
          ...(shelfLocation.trim() ? { shelfLocation: shelfLocation.trim() } : {}),
          totalCopies: parsedTotal,
          availableCopies: parsedAvailable,
        },
        adminKey
      );

      onBookCreated(book);
      setTitle("");
      setAuthor("");
      setIsbn("");
      setDescription("");
      setSubjectsText("");
      setKeywordsText("");
      onClose();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError("Failed to add book to catalogue.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-book-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="modal-card form-modal">
        <button
          type="button"
          className="modal-close-btn"
          onClick={onClose}
          aria-label="Close add book form"
        >
          <CloseIcon className="icon-sm" />
        </button>

        <h2 id="add-book-title" className="detail-title">
          Add Book to Catalogue
        </h2>
        <p className="modal-subtitle">
          Authorized librarian/admin entry stored directly in PostgreSQL.
        </p>

        {error && (
          <div className="form-error-banner" role="alert">
            {error}
          </div>
        )}

        <form className="add-book-form" onSubmit={handleSubmit}>
          <div className="form-grid">
            <label className="form-field span-2">
              <span>Title *</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={300}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Deep Learning with Python"
              />
            </label>

            <label className="form-field">
              <span>Author *</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={200}
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="e.g. François Chollet"
              />
            </label>

            <label className="form-field">
              <span>ISBN (10 or 13 digits)</span>
              <input
                type="text"
                value={isbn}
                onChange={(e) => setIsbn(e.target.value)}
                placeholder="e.g. 9781617296864"
              />
            </label>

            <label className="form-field">
              <span>Category *</span>
              <input
                type="text"
                required
                minLength={2}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
            </label>

            <label className="form-field">
              <span>Learning Level</span>
              <select
                value={level}
                onChange={(e) => setLevel(e.target.value as LearningLevel | "")}
              >
                <option value="">Unspecified</option>
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
                <option value="reference">Reference</option>
              </select>
            </label>

            <label className="form-field">
              <span>Subjects (comma-separated)</span>
              <input
                type="text"
                value={subjectsText}
                onChange={(e) => setSubjectsText(e.target.value)}
                placeholder="Machine Learning, Python"
              />
            </label>

            <label className="form-field">
              <span>Keywords (comma-separated)</span>
              <input
                type="text"
                value={keywordsText}
                onChange={(e) => setKeywordsText(e.target.value)}
                placeholder="neural networks, keras, basics"
              />
            </label>

            <label className="form-field">
              <span>Publisher</span>
              <input
                type="text"
                value={publisher}
                onChange={(e) => setPublisher(e.target.value)}
                placeholder="Manning Publications"
              />
            </label>

            <label className="form-field">
              <span>Published Year</span>
              <input
                type="number"
                min={1450}
                max={2030}
                value={publishedYear}
                onChange={(e) => setPublishedYear(e.target.value)}
              />
            </label>

            <label className="form-field">
              <span>Edition</span>
              <input
                type="text"
                value={edition}
                onChange={(e) => setEdition(e.target.value)}
                placeholder="2nd Edition"
              />
            </label>

            <label className="form-field">
              <span>Shelf Location</span>
              <input
                type="text"
                value={shelfLocation}
                onChange={(e) => setShelfLocation(e.target.value)}
                placeholder="CS-ML-105"
              />
            </label>

            <label className="form-field">
              <span>Total Copies *</span>
              <input
                type="number"
                required
                min={0}
                max={1000}
                value={totalCopies}
                onChange={(e) => setTotalCopies(e.target.value)}
              />
            </label>

            <label className="form-field">
              <span>Available Copies *</span>
              <input
                type="number"
                required
                min={0}
                max={1000}
                value={availableCopies}
                onChange={(e) => setAvailableCopies(e.target.value)}
              />
            </label>

            <label className="form-field span-2">
              <span>Description *</span>
              <textarea
                required
                minLength={10}
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Summarize scope, target audience, and key topics covered..."
              />
            </label>

            <label className="form-field span-2">
              <span>Admin API Key (optional in development)</span>
              <input
                type="password"
                value={adminKey}
                onChange={(e) => setAdminKey(e.target.value)}
                placeholder="Required only if ADMIN_API_KEY is set on the backend"
              />
            </label>
          </div>

          <div className="form-actions">
            <button
              type="button"
              className="secondary-btn"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="primary-btn"
              disabled={submitting}
            >
              {submitting ? "Saving..." : "Save to Catalogue"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
