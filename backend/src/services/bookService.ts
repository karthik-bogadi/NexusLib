import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../lib/prisma.js";
import type {
  BookFacets,
  BookFilterOptions,
  BookRecord,
  BookSearchParams,
  CreateBookInput,
  PaginationMeta,
} from "../types/book.js";
import { AppError } from "../utils/errors.js";
import {
  analyzeQueryWithKeywordFallback,
  formatAvailability,
  scoreAndRankBooks,
  tokenizeText,
} from "./recommendationService.js";

function toTitleCase(input: string): string {
  return input
    .split(/\s+/)
    .map((w) => (w.length > 0 ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w))
    .join(" ");
}

export function buildFilterConditions(
  filters: BookFilterOptions
): Prisma.BookWhereInput[] {
  const conditions: Prisma.BookWhereInput[] = [];

  if (filters.category) {
    conditions.push({
      OR: [
        { category: { equals: filters.category, mode: "insensitive" } },
        { subjects: { hasSome: [filters.category, toTitleCase(filters.category)] } },
      ],
    });
  }

  if (filters.author) {
    conditions.push({
      author: { contains: filters.author, mode: "insensitive" },
    });
  }

  if (filters.availableOnly) {
    conditions.push({
      availableCopies: { gt: 0 },
    });
  }

  if (filters.level) {
    conditions.push({
      level: { equals: filters.level, mode: "insensitive" },
    });
  }

  if (filters.publishedAfter !== undefined) {
    conditions.push({
      publishedYear: { gt: filters.publishedAfter },
    });
  }

  return conditions;
}

function buildPaginationMeta(
  page: number,
  limit: number,
  total: number
): PaginationMeta {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    page,
    limit,
    total,
    totalPages,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  };
}

function buildTextMatchConditions(terms: string[]): Prisma.BookWhereInput[] {
  const orConditions: Prisma.BookWhereInput[] = [];

  for (const term of terms) {
    if (term.length < 2) {
      continue;
    }
    const variants = Array.from(
      new Set([term, term.toLowerCase(), toTitleCase(term)])
    );
    orConditions.push(
      { title: { contains: term, mode: "insensitive" } },
      { author: { contains: term, mode: "insensitive" } },
      { category: { contains: term, mode: "insensitive" } },
      { description: { contains: term, mode: "insensitive" } },
      { isbn: { contains: term, mode: "insensitive" } },
      { subjects: { hasSome: variants } },
      { keywords: { hasSome: variants } }
    );
  }

  return orConditions;
}

export class BookService {
  private readonly db: PrismaClient;

  constructor(db: PrismaClient = defaultPrisma) {
    this.db = db;
  }

  async getFacets(): Promise<BookFacets> {
    const rows = await this.db.book.findMany({
      select: {
        category: true,
        author: true,
        level: true,
      },
    });

    const categories = Array.from(new Set(rows.map((r) => r.category))).sort((a, b) =>
      a.localeCompare(b)
    );
    const authors = Array.from(new Set(rows.map((r) => r.author))).sort((a, b) =>
      a.localeCompare(b)
    );
    const levels = Array.from(
      new Set(rows.map((r) => r.level).filter((lvl): lvl is string => Boolean(lvl)))
    ).sort((a, b) => a.localeCompare(b));

    return { categories, authors, levels };
  }

  async listBooks(params: {
    page: number;
    limit: number;
    filters: BookFilterOptions;
  }): Promise<{
    books: Array<BookRecord & { availability: ReturnType<typeof formatAvailability> }>;
    pagination: PaginationMeta;
    facets: BookFacets;
  }> {
    const { page, limit, filters } = params;
    const conditions = buildFilterConditions(filters);
    const where: Prisma.BookWhereInput =
      conditions.length > 0 ? { AND: conditions } : {};

    const orderBy: Prisma.BookOrderByWithRelationInput[] =
      filters.sortBy === "title"
        ? [{ title: "asc" }]
        : filters.sortBy === "year"
          ? [{ publishedYear: "desc" }, { title: "asc" }]
          : [{ availableCopies: "desc" }, { title: "asc" }];

    const [total, records, facets] = await Promise.all([
      this.db.book.count({ where }),
      this.db.book.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.getFacets(),
    ]);

    return {
      books: records.map((book) => ({
        ...book,
        availability: formatAvailability(book),
      })),
      pagination: buildPaginationMeta(page, limit, total),
      facets,
    };
  }

  async getBookById(
    id: string
  ): Promise<BookRecord & { availability: ReturnType<typeof formatAvailability> }> {
    const book = await this.db.book.findUnique({ where: { id } });
    if (!book) {
      throw new AppError(404, "BOOK_NOT_FOUND", `No book found with id '${id}'.`);
    }
    return {
      ...book,
      availability: formatAvailability(book),
    };
  }

  async createBook(
    input: CreateBookInput
  ): Promise<BookRecord & { availability: ReturnType<typeof formatAvailability> }> {
    if (input.isbn) {
      const existing = await this.db.book.findUnique({
        where: { isbn: input.isbn },
      });
      if (existing) {
        throw new AppError(
          409,
          "DUPLICATE_ISBN",
          `A book with ISBN '${input.isbn}' already exists in the catalogue.`
        );
      }
    }

    const created = await this.db.book.create({
      data: {
        title: input.title,
        author: input.author,
        isbn: input.isbn ?? null,
        description: input.description,
        category: input.category,
        subjects: input.subjects,
        keywords: input.keywords,
        level: input.level ?? null,
        publisher: input.publisher ?? null,
        publishedYear: input.publishedYear ?? null,
        edition: input.edition ?? null,
        coverImageUrl: input.coverImageUrl ?? null,
        shelfLocation: input.shelfLocation ?? null,
        totalCopies: input.totalCopies,
        availableCopies: input.availableCopies,
        isSample: input.isSample ?? false,
      },
    });

    return {
      ...created,
      availability: formatAvailability(created),
    };
  }

  async updateBook(
    id: string,
    input: Partial<CreateBookInput>
  ): Promise<BookRecord & { availability: ReturnType<typeof formatAvailability> }> {
    const existing = await this.db.book.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError(404, "BOOK_NOT_FOUND", `No book found with id '${id}'.`);
    }

    if (input.isbn && input.isbn !== existing.isbn) {
      const duplicate = await this.db.book.findUnique({
        where: { isbn: input.isbn },
      });
      if (duplicate) {
        throw new AppError(
          409,
          "DUPLICATE_ISBN",
          `A book with ISBN '${input.isbn}' already exists in the catalogue.`
        );
      }
    }

    const updated = await this.db.book.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.author !== undefined ? { author: input.author } : {}),
        ...(input.isbn !== undefined ? { isbn: input.isbn ?? null } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.subjects !== undefined ? { subjects: input.subjects } : {}),
        ...(input.keywords !== undefined ? { keywords: input.keywords } : {}),
        ...(input.level !== undefined ? { level: input.level ?? null } : {}),
        ...(input.publisher !== undefined ? { publisher: input.publisher ?? null } : {}),
        ...(input.publishedYear !== undefined
          ? { publishedYear: input.publishedYear ?? null }
          : {}),
        ...(input.edition !== undefined ? { edition: input.edition ?? null } : {}),
        ...(input.coverImageUrl !== undefined
          ? { coverImageUrl: input.coverImageUrl ?? null }
          : {}),
        ...(input.shelfLocation !== undefined
          ? { shelfLocation: input.shelfLocation ?? null }
          : {}),
      },
    });

    return {
      ...updated,
      availability: formatAvailability(updated),
    };
  }

  async deleteBook(id: string): Promise<{ id: string; title: string }> {
    const existing = await this.db.book.findUnique({
      where: { id },
      include: {
        copies: {
          select: {
            id: true,
            _count: { select: { transactions: true } },
          },
        },
      },
    });

    if (!existing) {
      throw new AppError(404, "BOOK_NOT_FOUND", `No book found with id '${id}'.`);
    }

    const totalTransactions = existing.copies.reduce(
      (acc, c) => acc + c._count.transactions,
      0
    );
    if (totalTransactions > 0) {
      throw new AppError(
        409,
        "BOOK_HAS_CIRCULATION_HISTORY",
        `Cannot delete "${existing.title}" because its physical copies have ${totalTransactions} borrowing transaction record(s). Mark copies as Maintenance or Lost instead.`
      );
    }

    await this.db.book.delete({ where: { id } });
    return { id: existing.id, title: existing.title };
  }

  async searchBooks(params: BookSearchParams): Promise<{
    query: string;
    books: Array<
      BookRecord & {
        availability: ReturnType<typeof formatAvailability>;
        relevanceScore?: number;
        matchedKeywords?: string[];
      }
    >;
    pagination: PaginationMeta;
    facets: BookFacets;
  }> {
    const query = (params.q ?? "").trim();
    const filterConditions = buildFilterConditions(params);

    if (query.length === 0) {
      const listResult = await this.listBooks({
        page: params.page,
        limit: params.limit,
        filters: params,
      });
      return {
        query: "",
        ...listResult,
      };
    }

    const tokens = tokenizeText(query);
    const searchTerms = Array.from(new Set([query, ...tokens])).slice(0, 12);
    const textConditions = buildTextMatchConditions(searchTerms);

    const where: Prisma.BookWhereInput = {
      AND: [
        ...filterConditions,
        ...(textConditions.length > 0 ? [{ OR: textConditions }] : []),
      ],
    };

    const [candidates, facets] = await Promise.all([
      this.db.book.findMany({ where }),
      this.getFacets(),
    ]);

    const fallbackAnalysis = analyzeQueryWithKeywordFallback(query, facets.categories);
    const ranked = scoreAndRankBooks(candidates, query, fallbackAnalysis);

    if (params.sortBy === "title") {
      ranked.sort((a, b) => a.book.title.localeCompare(b.book.title));
    } else if (params.sortBy === "year") {
      ranked.sort(
        (a, b) => (b.book.publishedYear ?? 0) - (a.book.publishedYear ?? 0)
      );
    }

    const total = ranked.length;
    const start = (params.page - 1) * params.limit;
    const pageItems = ranked.slice(start, start + params.limit);

    return {
      query,
      books: pageItems.map((item) => ({
        ...item.book,
        availability: item.availability,
        relevanceScore: item.relevanceScore,
        matchedKeywords: item.matchedKeywords,
      })),
      pagination: buildPaginationMeta(params.page, params.limit, total),
      facets,
    };
  }

  async findCandidatesForDiscovery(
    terms: string[],
    filters: BookFilterOptions
  ): Promise<BookRecord[]> {
    const filterConditions = buildFilterConditions(filters);
    const cleanTerms = Array.from(
      new Set(terms.map((t) => t.trim()).filter((t) => t.length >= 2))
    ).slice(0, 18);

    const textConditions = buildTextMatchConditions(cleanTerms);

    const where: Prisma.BookWhereInput = {
      AND: [
        ...filterConditions,
        ...(textConditions.length > 0 ? [{ OR: textConditions }] : []),
      ],
    };

    return this.db.book.findMany({
      where,
      take: 30,
      orderBy: [{ availableCopies: "desc" }, { title: "asc" }],
    });
  }
}

export const bookService = new BookService();
