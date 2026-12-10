import type { BookFilterOptions, CreateBookInput, LearningLevel } from "../types/book.js";
import { AppError } from "./errors.js";

export const MAX_SEARCH_QUERY_LENGTH = 200;
export const MAX_DISCOVERY_QUERY_LENGTH = 500;
export const DEFAULT_PAGE_LIMIT = 12;
export const MAX_PAGE_LIMIT = 50;

const VALID_LEVELS: readonly LearningLevel[] = [
  "beginner",
  "intermediate",
  "advanced",
  "reference",
];

export function sanitizeText(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
}

export function coerceQueryString(value: unknown): string | undefined {
  if (typeof value === "string") {
    const cleaned = sanitizeText(value);
    return cleaned.length > 0 ? cleaned : undefined;
  }
  return undefined;
}

export function parseLearningLevel(value: unknown): LearningLevel | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = sanitizeText(value).toLowerCase();
  if ((VALID_LEVELS as readonly string[]).includes(normalized)) {
    return normalized as LearningLevel;
  }
  return null;
}

export function parsePagination(query: Record<string, unknown>): {
  page: number;
  limit: number;
} {
  const rawPage = query.page;
  const rawLimit = query.limit;

  let page = 1;
  if (rawPage !== undefined && rawPage !== "") {
    const parsedPage = Number(rawPage);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 || parsedPage > 10000) {
      throw new AppError(400, "INVALID_PAGINATION", "Parameter 'page' must be a positive integer.");
    }
    page = parsedPage;
  }

  let limit = DEFAULT_PAGE_LIMIT;
  if (rawLimit !== undefined && rawLimit !== "") {
    const parsedLimit = Number(rawLimit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > MAX_PAGE_LIMIT) {
      throw new AppError(
        400,
        "INVALID_PAGINATION",
        `Parameter 'limit' must be an integer between 1 and ${MAX_PAGE_LIMIT}.`
      );
    }
    limit = parsedLimit;
  }

  return { page, limit };
}

export function parseBookFilters(query: Record<string, unknown>): BookFilterOptions {
  const filters: BookFilterOptions = {};

  const category = coerceQueryString(query.category);
  if (category) {
    if (category.length > 100) {
      throw new AppError(400, "INVALID_FILTER", "Filter 'category' is too long.");
    }
    filters.category = category;
  }

  const author = coerceQueryString(query.author);
  if (author) {
    if (author.length > 150) {
      throw new AppError(400, "INVALID_FILTER", "Filter 'author' is too long.");
    }
    filters.author = author;
  }

  if (query.availableOnly !== undefined && query.availableOnly !== "") {
    const raw = String(query.availableOnly).toLowerCase().trim();
    if (raw === "true" || raw === "1") {
      filters.availableOnly = true;
    } else if (raw === "false" || raw === "0") {
      filters.availableOnly = false;
    } else {
      throw new AppError(400, "INVALID_FILTER", "Filter 'availableOnly' must be true or false.");
    }
  }

  if (query.level !== undefined && query.level !== "") {
    const parsedLevel = parseLearningLevel(query.level);
    if (!parsedLevel) {
      throw new AppError(
        400,
        "INVALID_FILTER",
        `Filter 'level' must be one of: ${VALID_LEVELS.join(", ")}.`
      );
    }
    filters.level = parsedLevel;
  }

  if (query.publishedAfter !== undefined && query.publishedAfter !== "") {
    const year = Number(query.publishedAfter);
    if (!Number.isInteger(year) || year < 1450 || year > 2100) {
      throw new AppError(
        400,
        "INVALID_FILTER",
        "Filter 'publishedAfter' must be a valid integer year."
      );
    }
    filters.publishedAfter = year;
  }

  if (query.sortBy !== undefined && query.sortBy !== "") {
    const rawSort = String(query.sortBy).toLowerCase().trim();
    if (rawSort === "relevance" || rawSort === "title" || rawSort === "year") {
      filters.sortBy = rawSort;
    } else {
      throw new AppError(
        400,
        "INVALID_FILTER",
        "Filter 'sortBy' must be one of: relevance, title, year."
      );
    }
  }

  return filters;
}

export function validateSearchQuery(rawQuery: unknown): string {
  if (rawQuery === undefined || rawQuery === null) {
    return "";
  }
  if (typeof rawQuery !== "string") {
    throw new AppError(400, "INVALID_QUERY", "Search query parameter 'q' must be a string.");
  }
  const cleaned = sanitizeText(rawQuery);
  if (cleaned.length > MAX_SEARCH_QUERY_LENGTH) {
    throw new AppError(
      400,
      "QUERY_TOO_LONG",
      `Search query must be at most ${MAX_SEARCH_QUERY_LENGTH} characters.`
    );
  }
  return cleaned;
}

export function validateDiscoveryPayload(body: unknown): {
  query: string;
  filters: BookFilterOptions;
} {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new AppError(400, "INVALID_REQUEST", "Request body must be a JSON object.");
  }

  const record = body as Record<string, unknown>;
  if (typeof record.query !== "string") {
    throw new AppError(400, "INVALID_QUERY", "Field 'query' is required and must be a string.");
  }

  const query = sanitizeText(record.query);
  if (query.length === 0) {
    throw new AppError(400, "EMPTY_QUERY", "Please enter a non-empty search query.");
  }
  if (query.length > MAX_DISCOVERY_QUERY_LENGTH) {
    throw new AppError(
      400,
      "QUERY_TOO_LONG",
      `Discovery query must be at most ${MAX_DISCOVERY_QUERY_LENGTH} characters.`
    );
  }

  const filtersInput =
    typeof record.filters === "object" && record.filters !== null && !Array.isArray(record.filters)
      ? (record.filters as Record<string, unknown>)
      : {};

  const filters = parseBookFilters(filtersInput);
  return { query, filters };
}

export function validateBookId(id: unknown): string {
  if (typeof id !== "string") {
    throw new AppError(400, "INVALID_BOOK_ID", "Book ID is required.");
  }
  const cleaned = sanitizeText(id);
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(cleaned)) {
    throw new AppError(400, "INVALID_BOOK_ID", "Book ID format is invalid.");
  }
  return cleaned;
}

function normalizeAndValidateIsbn(rawIsbn: unknown): string | null {
  if (rawIsbn === undefined || rawIsbn === null) {
    return null;
  }
  if (typeof rawIsbn !== "string") {
    throw new AppError(400, "INVALID_BOOK_DATA", "Field 'isbn' must be a string.");
  }
  const trimmed = rawIsbn.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const compact = trimmed.replace(/[-\s]/g, "").toUpperCase();
  if (!/^(?:\d{9}[\dX]|\d{13})$/.test(compact)) {
    throw new AppError(
      400,
      "INVALID_ISBN",
      "ISBN must be a valid 10-digit or 13-digit ISBN."
    );
  }
  return compact;
}

function validateOptionalUrl(rawUrl: unknown, fieldName: string): string | null {
  if (rawUrl === undefined || rawUrl === null) {
    return null;
  }
  if (typeof rawUrl !== "string") {
    throw new AppError(400, "INVALID_BOOK_DATA", `Field '${fieldName}' must be a string.`);
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("Invalid protocol");
    }
    return parsed.toString();
  } catch {
    throw new AppError(
      400,
      "INVALID_URL",
      `Field '${fieldName}' must be a valid http:// or https:// URL.`
    );
  }
}

function validateStringArray(
  raw: unknown,
  fieldName: string,
  maxItems: number
): string[] {
  if (raw === undefined || raw === null) {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw new AppError(
      400,
      "INVALID_BOOK_DATA",
      `Field '${fieldName}' must be an array of strings.`
    );
  }
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") {
      throw new AppError(
        400,
        "INVALID_BOOK_DATA",
        `Every element in '${fieldName}' must be a string.`
      );
    }
    const text = sanitizeText(item);
    if (text.length > 0) {
      if (text.length > 60) {
        throw new AppError(
          400,
          "INVALID_BOOK_DATA",
          `Items in '${fieldName}' must be at most 60 characters.`
        );
      }
      const key = text.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        cleaned.push(text);
      }
    }
  }
  if (cleaned.length > maxItems) {
    throw new AppError(
      400,
      "INVALID_BOOK_DATA",
      `Field '${fieldName}' cannot exceed ${maxItems} items.`
    );
  }
  return cleaned;
}

export function validateCreateBookPayload(body: unknown): CreateBookInput {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new AppError(400, "INVALID_REQUEST", "Request body must be a JSON object.");
  }

  const data = body as Record<string, unknown>;
  const errors: string[] = [];

  const title = typeof data.title === "string" ? sanitizeText(data.title) : "";
  if (title.length < 2 || title.length > 300) {
    errors.push("title must be between 2 and 300 characters");
  }

  const author = typeof data.author === "string" ? sanitizeText(data.author) : "";
  if (author.length < 2 || author.length > 200) {
    errors.push("author must be between 2 and 200 characters");
  }

  const description =
    typeof data.description === "string" ? sanitizeText(data.description) : "";
  if (description.length < 10 || description.length > 4000) {
    errors.push("description must be between 10 and 4000 characters");
  }

  const category = typeof data.category === "string" ? sanitizeText(data.category) : "";
  if (category.length < 2 || category.length > 100) {
    errors.push("category must be between 2 and 100 characters");
  }

  if (errors.length > 0) {
    throw new AppError(400, "INVALID_BOOK_DATA", "Book validation failed.", errors);
  }

  const isbn = normalizeAndValidateIsbn(data.isbn);
  const subjects = validateStringArray(data.subjects, "subjects", 20);
  const keywords = validateStringArray(data.keywords, "keywords", 30);

  let level: LearningLevel | null = null;
  if (data.level !== undefined && data.level !== null && data.level !== "") {
    level = parseLearningLevel(data.level);
    if (!level) {
      throw new AppError(
        400,
        "INVALID_BOOK_DATA",
        `Field 'level' must be one of: ${VALID_LEVELS.join(", ")}.`
      );
    }
  }

  const publisher =
    typeof data.publisher === "string" && sanitizeText(data.publisher).length > 0
      ? sanitizeText(data.publisher).slice(0, 150)
      : null;

  let publishedYear: number | null = null;
  if (data.publishedYear !== undefined && data.publishedYear !== null && data.publishedYear !== "") {
    const year = Number(data.publishedYear);
    const maxYear = new Date().getFullYear() + 1;
    if (!Number.isInteger(year) || year < 1450 || year > maxYear) {
      throw new AppError(
        400,
        "INVALID_BOOK_DATA",
        `Field 'publishedYear' must be an integer between 1450 and ${maxYear}.`
      );
    }
    publishedYear = year;
  }

  const edition =
    typeof data.edition === "string" && sanitizeText(data.edition).length > 0
      ? sanitizeText(data.edition).slice(0, 60)
      : null;

  const coverImageUrl = validateOptionalUrl(data.coverImageUrl, "coverImageUrl");

  const shelfLocation =
    typeof data.shelfLocation === "string" && sanitizeText(data.shelfLocation).length > 0
      ? sanitizeText(data.shelfLocation).slice(0, 50)
      : null;

  const totalCopiesRaw = data.totalCopies ?? 1;
  const totalCopies = Number(totalCopiesRaw);
  if (!Number.isInteger(totalCopies) || totalCopies < 0 || totalCopies > 1000) {
    throw new AppError(
      400,
      "INVALID_BOOK_DATA",
      "Field 'totalCopies' must be an integer between 0 and 1000."
    );
  }

  const availableCopiesRaw = data.availableCopies ?? totalCopies;
  const availableCopies = Number(availableCopiesRaw);
  if (
    !Number.isInteger(availableCopies) ||
    availableCopies < 0 ||
    availableCopies > totalCopies
  ) {
    throw new AppError(
      400,
      "INVALID_BOOK_DATA",
      "Field 'availableCopies' must be an integer between 0 and totalCopies."
    );
  }

  const isSample = typeof data.isSample === "boolean" ? data.isSample : false;

  return {
    title,
    author,
    isbn,
    description,
    category,
    subjects: subjects.length > 0 ? subjects : [category],
    keywords,
    level,
    publisher,
    publishedYear,
    edition,
    coverImageUrl,
    shelfLocation,
    totalCopies,
    availableCopies,
    isSample,
  };
}
