import type { AvailabilityInfo, Book } from "../types/library";

export interface CoverPalette {
  bgStart: string;
  bgEnd: string;
  accent: string;
}

const COVER_PALETTES: CoverPalette[] = [
  { bgStart: "#1e293b", bgEnd: "#312e81", accent: "#a5b4fc" },
  { bgStart: "#0f292e", bgEnd: "#134e4a", accent: "#5eead4" },
  { bgStart: "#2e1065", bgEnd: "#4c1d95", accent: "#ddd6fe" },
  { bgStart: "#1e3a5f", bgEnd: "#1d4ed8", accent: "#93c5fd" },
  { bgStart: "#3b1d2a", bgEnd: "#831843", accent: "#f9a8d4" },
  { bgStart: "#27272a", bgEnd: "#3f3f46", accent: "#fcd34d" },
];

export function getCoverPalette(category: string): CoverPalette {
  let hash = 0;
  for (let i = 0; i < category.length; i += 1) {
    hash = (hash * 31 + category.charCodeAt(i)) >>> 0;
  }
  return COVER_PALETTES[hash % COVER_PALETTES.length] ?? COVER_PALETTES[0];
}

export function formatLevelLabel(level: string | null | undefined): string {
  if (!level) return "All Levels";
  return level.charAt(0).toUpperCase() + level.slice(1).toLowerCase();
}

export function getInitials(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "NL";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ""}${words[1][0] ?? ""}`.toUpperCase();
}

export function hasActiveFilters(filters: {
  category: string;
  author: string;
  availableOnly: boolean;
  level: string;
  publishedAfter?: string;
  sortBy?: string;
}): boolean {
  return Boolean(
    filters.category ||
      filters.author ||
      filters.availableOnly ||
      filters.level ||
      filters.publishedAfter ||
      (filters.sortBy && filters.sortBy !== "relevance")
  );
}

export function resolveBookAvailability(
  book: Pick<Book, "availableCopies" | "totalCopies"> & {
    availability?: AvailabilityInfo | null;
  },
  fallbackAvailability?: AvailabilityInfo | null
): AvailabilityInfo {
  if (book.availability && typeof book.availability.status === "string") {
    return book.availability;
  }
  if (fallbackAvailability && typeof fallbackAvailability.status === "string") {
    return fallbackAvailability;
  }
  const availableCopies = Number.isFinite(book.availableCopies)
    ? book.availableCopies
    : 0;
  const totalCopies = Number.isFinite(book.totalCopies) ? book.totalCopies : 0;

  if (availableCopies <= 0) {
    return {
      status: "unavailable",
      availableCopies,
      totalCopies,
      label: `Checked out (0 of ${totalCopies} available)`,
    };
  }
  if (availableCopies === 1 && totalCopies > 1) {
    return {
      status: "limited",
      availableCopies,
      totalCopies,
      label: `Limited (1 of ${totalCopies} available)`,
    };
  }
  return {
    status: "available",
    availableCopies,
    totalCopies,
    label: `${availableCopies} of ${totalCopies} copies available`,
  };
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for non-HTTPS LAN origins
  }

  try {
    if (typeof document !== "undefined") {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand("copy");
      document.body.removeChild(textarea);
      return copied;
    }
  } catch {
    return false;
  }

  return false;
}

export const EXAMPLE_DISCOVERY_QUERIES: string[] = [
  "I want books to learn machine learning from basics.",
  "Suggest books about cloud computing and distributed systems.",
  "Find books written by authors who explain Python programming.",
  "I need reference books for data structures and algorithms.",
];
