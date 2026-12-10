export type LearningLevel = "beginner" | "intermediate" | "advanced" | "reference";

export interface BookRecord {
  id: string;
  title: string;
  author: string;
  isbn: string | null;
  description: string;
  category: string;
  subjects: string[];
  keywords: string[];
  level: string | null;
  publisher: string | null;
  publishedYear: number | null;
  edition: string | null;
  coverImageUrl: string | null;
  shelfLocation: string | null;
  totalCopies: number;
  availableCopies: number;
  isSample: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AvailabilityInfo {
  status: "available" | "limited" | "unavailable";
  availableCopies: number;
  totalCopies: number;
  label: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface BookFacets {
  categories: string[];
  authors: string[];
  levels: string[];
}

export interface BookFilterOptions {
  category?: string;
  author?: string;
  availableOnly?: boolean;
  level?: string;
  publishedAfter?: number;
  sortBy?: "relevance" | "title" | "year";
}

export interface BookSearchParams extends BookFilterOptions {
  q?: string;
  page: number;
  limit: number;
}

export interface CreateBookInput {
  title: string;
  author: string;
  isbn?: string | null;
  description: string;
  category: string;
  subjects: string[];
  keywords: string[];
  level?: LearningLevel | null;
  publisher?: string | null;
  publishedYear?: number | null;
  edition?: string | null;
  coverImageUrl?: string | null;
  shelfLocation?: string | null;
  totalCopies: number;
  availableCopies: number;
  isSample?: boolean;
}

export interface AIQueryAnalysis {
  interpretedQuery: string;
  detectedSubject: string;
  relatedConcepts: string[];
  keywords: string[];
  learningLevel: LearningLevel | null;
  authorHint: string | null;
}

export interface RecommendedBook {
  book: BookRecord & { availability: AvailabilityInfo };
  relevanceScore: number;
  relevanceReason: string;
  matchedKeywords: string[];
  availability: AvailabilityInfo;
}

export interface DiscoveryResult {
  query: string;
  interpretedQuery: string;
  detectedSubject: string;
  relatedConcepts: string[];
  keywords: string[];
  learningLevel: LearningLevel | null;
  recommendedBooks: RecommendedBook[];
  totalResults: number;
  fallbackUsed: boolean;
  fallbackReason: string | null;
}
