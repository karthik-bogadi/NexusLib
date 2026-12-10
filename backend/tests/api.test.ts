import assert from "node:assert/strict";
import { IncomingMessage, ServerResponse } from "node:http";
import { PassThrough } from "node:stream";
import { before, describe, it } from "node:test";
import type { PrismaClient } from "@prisma/client";
import type { Express } from "express";
import { createApp } from "../src/app.js";
import { BookService } from "../src/services/bookService.js";
import { DiscoveryService } from "../src/services/discoveryService.js";
import { GroqUnavailableError } from "../src/services/groqService.js";
import type { BookRecord } from "../src/types/book.js";

async function invokeApp(
  app: Express,
  method: string,
  urlPath: string,
  options: {
    headers?: Record<string, string>;
    body?: unknown;
  } = {}
): Promise<{ status: number; json: () => unknown }> {
  const reqSocket = new PassThrough();
  const resSocket = new PassThrough();
  resSocket.resume();

  const req = new IncomingMessage(reqSocket as never);
  req.method = method.toUpperCase();
  req.url = urlPath;

  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(options.headers ?? {})) {
    headers[k.toLowerCase()] = v;
  }

  let bodyBuffer: Buffer | null = null;
  if (options.body !== undefined) {
    const serialized =
      typeof options.body === "string" ? options.body : JSON.stringify(options.body);
    bodyBuffer = Buffer.from(serialized, "utf8");
    headers["content-type"] = headers["content-type"] ?? "application/json";
    headers["content-length"] = String(bodyBuffer.length);
  }
  req.headers = headers;

  const res = new ServerResponse(req);
  const chunks: Buffer[] = [];
  res.assignSocket(resSocket as never);

  resSocket.on("data", (chunk: Buffer) => {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  });

  await new Promise<void>((resolve, reject) => {
    res.on("finish", () => resolve());
    res.on("error", reject);

    app(req, res);

    setImmediate(() => {
      if (bodyBuffer) {
        req.push(bodyBuffer);
      }
      req.push(null);
    });
  });

  const rawOutput = Buffer.concat(chunks).toString("utf8");
  const headerSplitIndex = rawOutput.indexOf("\r\n\r\n");
  const bodyText =
    headerSplitIndex !== -1 ? rawOutput.slice(headerSplitIndex + 4) : rawOutput;

  return {
    status: res.statusCode,
    json: () => JSON.parse(bodyText),
  };
}

function createInMemoryPrisma(initialBooks: BookRecord[]): PrismaClient {
  const store = [...initialBooks];

  function matchesWhere(book: BookRecord, where: Record<string, unknown> | undefined): boolean {
    if (!where || Object.keys(where).length === 0) return true;

    if (Array.isArray(where.AND)) {
      return where.AND.every((clause) => matchesWhere(book, clause as Record<string, unknown>));
    }
    if (Array.isArray(where.OR)) {
      return where.OR.some((clause) => matchesWhere(book, clause as Record<string, unknown>));
    }

    for (const [field, condition] of Object.entries(where)) {
      if (field === "AND" || field === "OR") continue;
      const cond = condition as Record<string, unknown>;
      const value = (book as unknown as Record<string, unknown>)[field];

      if ("equals" in cond && typeof cond.equals === "string") {
        if (typeof value !== "string") return false;
        if (cond.mode === "insensitive") {
          if (value.toLowerCase() !== cond.equals.toLowerCase()) return false;
        } else if (value !== cond.equals) {
          return false;
        }
      }

      if ("contains" in cond && typeof cond.contains === "string") {
        if (typeof value !== "string") return false;
        if (cond.mode === "insensitive") {
          if (!value.toLowerCase().includes(cond.contains.toLowerCase())) return false;
        } else if (!value.includes(cond.contains)) {
          return false;
        }
      }

      if ("gt" in cond && typeof cond.gt === "number") {
        if (typeof value !== "number" || value <= cond.gt) return false;
      }

      if ("hasSome" in cond && Array.isArray(cond.hasSome)) {
        if (!Array.isArray(value)) return false;
        const set = new Set(value.map((v) => String(v)));
        const anyHit = cond.hasSome.some((target) => set.has(String(target)));
        if (!anyHit) return false;
      }
    }

    return true;
  }

  const fakeClient = {
    book: {
      count: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        store.filter((b) => matchesWhere(b, where)).length,

      findMany: async ({
        where,
        skip = 0,
        take,
      }: {
        where?: Record<string, unknown>;
        skip?: number;
        take?: number;
      } = {}) => {
        const filtered = store.filter((b) => matchesWhere(b, where));
        return typeof take === "number"
          ? filtered.slice(skip, skip + take)
          : filtered.slice(skip);
      },

      findUnique: async ({ where }: { where: { id?: string; isbn?: string } }) => {
        if (where.id) return store.find((b) => b.id === where.id) ?? null;
        if (where.isbn) return store.find((b) => b.isbn === where.isbn) ?? null;
        return null;
      },

      create: async ({ data }: { data: Omit<BookRecord, "id" | "createdAt" | "updatedAt"> }) => {
        const now = new Date();
        const created: BookRecord = {
          ...data,
          id: `book_${store.length + 1}`,
          createdAt: now,
          updatedAt: now,
        };
        store.push(created);
        return created;
      },
    },
  };

  return fakeClient as unknown as PrismaClient;
}

const SEED_DATA: BookRecord[] = [
  {
    id: "bk_ml_1",
    title: "Hands-On Machine Learning with Scikit-Learn, Keras, and TensorFlow",
    author: "Aurélien Géron",
    isbn: "9781098125974",
    description:
      "Practical guide to machine learning from basics to neural networks using Python.",
    category: "Machine Learning",
    subjects: ["Machine Learning", "Python", "Artificial Intelligence"],
    keywords: ["machine learning", "basics", "python", "scikit-learn", "beginner"],
    level: "beginner",
    publisher: "O'Reilly Media",
    publishedYear: 2022,
    edition: "3rd Edition",
    coverImageUrl: null,
    shelfLocation: "CS-ML-101",
    totalCopies: 5,
    availableCopies: 3,
    isSample: true,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
  },
  {
    id: "bk_cloud_1",
    title: "Designing Data-Intensive Applications",
    author: "Martin Kleppmann",
    isbn: "9781449373320",
    description:
      "Architecture of reliable, scalable distributed systems and cloud computing backends.",
    category: "Distributed Systems",
    subjects: ["Distributed Systems", "Cloud Computing", "Databases"],
    keywords: ["distributed systems", "cloud computing", "replication", "consensus"],
    level: "intermediate",
    publisher: "O'Reilly Media",
    publishedYear: 2017,
    edition: "1st Edition",
    coverImageUrl: null,
    shelfLocation: "CS-DS-301",
    totalCopies: 4,
    availableCopies: 0,
    isSample: true,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
  },
  {
    id: "bk_py_1",
    title: "Python Crash Course",
    author: "Eric Matthes",
    isbn: "9781718502703",
    description:
      "Step-by-step explanations of Python programming fundamentals and projects.",
    category: "Programming Languages",
    subjects: ["Python", "Programming"],
    keywords: ["python", "programming", "beginner", "basics"],
    level: "beginner",
    publisher: "No Starch Press",
    publishedYear: 2023,
    edition: "3rd Edition",
    coverImageUrl: null,
    shelfLocation: "CS-PY-101",
    totalCopies: 6,
    availableCopies: 5,
    isSample: true,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
  },
  {
    id: "bk_algo_1",
    title: "Introduction to Algorithms",
    author: "Thomas H. Cormen",
    isbn: "9780262046305",
    description:
      "Authoritative reference book covering data structures, graph algorithms, and complexity.",
    category: "Algorithms & Data Structures",
    subjects: ["Data Structures", "Algorithms"],
    keywords: ["algorithms", "data structures", "reference", "graphs"],
    level: "reference",
    publisher: "MIT Press",
    publishedYear: 2022,
    edition: "4th Edition",
    coverImageUrl: null,
    shelfLocation: "CS-AL-401",
    totalCopies: 4,
    availableCopies: 2,
    isSample: true,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
  },
];

describe("NexusLib REST API & Discovery endpoints", () => {
  let app: Express;
  let groqShouldFail = false;

  before(() => {
    const fakePrisma = createInMemoryPrisma(SEED_DATA);
    const bookService = new BookService(fakePrisma);
    const discoveryService = new DiscoveryService({
      books: bookService,
      understandFn: async (query) => {
        if (groqShouldFail) {
          throw new GroqUnavailableError("Simulated Groq timeout");
        }
        return {
          interpretedQuery: `Find books matching: ${query}`,
          detectedSubject: query.toLowerCase().includes("cloud")
            ? "Distributed Systems"
            : "Machine Learning",
          relatedConcepts: ["python", "basics"],
          keywords: ["machine learning", "cloud computing", "distributed systems", "python"],
          learningLevel: query.toLowerCase().includes("basic") ? "beginner" : null,
          authorHint: null,
        };
      },
      rerankFn: async (_query, _analysis, candidates) => {
        const map = new Map();
        if (candidates[0]) {
          map.set(candidates[0].id, {
            id: candidates[0].id,
            aiScoreBoost: 0.1,
            relevanceReason: "Directly addresses your topic and skill level.",
          });
        }
        return map;
      },
    });

    app = createApp({ books: bookService, discovery: discoveryService });
  });

  it("preserves GET / and GET /api/health endpoints", async () => {
    const rootRes = await invokeApp(app, "GET", "/");
    assert.equal(rootRes.status, 200);
    const rootBody = rootRes.json() as { message: string; status: string };
    assert.equal(rootBody.message, "Welcome to NexusLib API");
    assert.equal(rootBody.status, "Running");

    const healthRes = await invokeApp(app, "GET", "/api/health");
    assert.equal(healthRes.status, 200);
    const healthBody = healthRes.json() as { success: boolean; message: string };
    assert.equal(healthBody.success, true);
  });

  it("lists catalogue books with pagination, facets, and availability", async () => {
    const res = await invokeApp(app, "GET", "/api/books?page=1&limit=2");
    assert.equal(res.status, 200);
    const body = res.json() as {
      success: boolean;
      data: {
        books: Array<{ id: string; availability: { status: string; label: string } }>;
        pagination: { total: number; totalPages: number };
        facets: { categories: string[] };
      };
    };

    assert.equal(body.success, true);
    assert.equal(body.data.books.length, 2);
    assert.equal(body.data.pagination.total, 4);
    assert.equal(body.data.pagination.totalPages, 2);
    assert.ok(body.data.facets.categories.includes("Machine Learning"));
    assert.ok(body.data.books[0]?.availability.label);
  });

  it("gets book details by ID and returns 404 for unknown ID", async () => {
    const found = await invokeApp(app, "GET", "/api/books/bk_algo_1");
    assert.equal(found.status, 200);
    const foundJson = found.json() as { data: { book: { title: string } } };
    assert.equal(foundJson.data.book.title, "Introduction to Algorithms");

    const missing = await invokeApp(app, "GET", "/api/books/nonexistent_id_99");
    assert.equal(missing.status, 404);
  });

  it("searches books by title, author, subject, and handles empty search", async () => {
    const byTitle = await invokeApp(app, "GET", "/api/books/search?q=Crash+Course");
    const titleJson = byTitle.json() as { data: { books: Array<{ id: string }> } };
    assert.equal(titleJson.data.books[0]?.id, "bk_py_1");

    const byAuthor = await invokeApp(app, "GET", "/api/books/search?q=Kleppmann");
    const authorJson = byAuthor.json() as { data: { books: Array<{ id: string }> } };
    assert.equal(authorJson.data.books[0]?.id, "bk_cloud_1");

    const bySubject = await invokeApp(app, "GET", "/api/books/search?q=Algorithms");
    const subjectJson = bySubject.json() as { data: { books: Array<{ id: string }> } };
    assert.equal(subjectJson.data.books[0]?.id, "bk_algo_1");

    const emptySearch = await invokeApp(app, "GET", "/api/books/search?q=");
    assert.equal(emptySearch.status, 200);
    const emptyJson = emptySearch.json() as { data: { query: string; books: unknown[] } };
    assert.equal(emptyJson.data.query, "");
    assert.equal(emptyJson.data.books.length, 4);
  });

  it("validates invalid inputs across search, discovery, and book creation", async () => {
    const longSearch = await invokeApp(app, "GET", `/api/books/search?q=${"a".repeat(250)}`);
    assert.equal(longSearch.status, 400);

    const invalidPage = await invokeApp(app, "GET", "/api/books?page=0");
    assert.equal(invalidPage.status, 400);

    const emptyDiscovery = await invokeApp(app, "POST", "/api/discovery/search", {
      body: { query: "   " },
    });
    assert.equal(emptyDiscovery.status, 400);

    const unauthorizedCreate = await invokeApp(app, "POST", "/api/books", {
      body: { title: "Test" },
    });
    assert.equal(unauthorizedCreate.status, 401);

    const invalidCreate = await invokeApp(app, "POST", "/api/books", {
      headers: { "x-admin-role": "librarian" },
      body: {
        title: "Valid Title",
        author: "Valid Author",
        description: "Valid description long enough.",
        category: "Testing",
        totalCopies: 2,
        availableCopies: 5,
      },
    });
    assert.equal(invalidCreate.status, 400);
  });

  it("creates a new book when authorized and rejects duplicate ISBN", async () => {
    const createRes = await invokeApp(app, "POST", "/api/books", {
      headers: { "x-admin-role": "librarian" },
      body: {
        title: "Deep Learning with Python",
        author: "François Chollet",
        isbn: "9781617296864",
        description: "Hands-on guide to deep learning concepts using Python and Keras.",
        category: "Machine Learning",
        subjects: ["Deep Learning", "Python"],
        keywords: ["keras", "deep learning", "python"],
        level: "intermediate",
        totalCopies: 3,
        availableCopies: 2,
      },
    });
    assert.equal(createRes.status, 201);
    const createdJson = createRes.json() as {
      data: { book: { id: string; isbn: string; availability: { label: string } } };
    };
    assert.equal(createdJson.data.book.isbn, "9781617296864");
    assert.equal(createdJson.data.book.availability.label, "2 of 3 copies available");

    const dupRes = await invokeApp(app, "POST", "/api/books", {
      headers: { "x-admin-role": "librarian" },
      body: {
        title: "Duplicate Book",
        author: "Author",
        isbn: "978-1617296864",
        description: "Attempting duplicate ISBN insertion.",
        category: "Machine Learning",
        totalCopies: 1,
        availableCopies: 1,
      },
    });
    assert.equal(dupRes.status, 409);
  });

  it("returns AI discovery recommendations with real DB records and falls back cleanly when Groq fails", async () => {
    groqShouldFail = false;
    const aiRes = await invokeApp(app, "POST", "/api/discovery/search", {
      body: {
        query: "I want books to learn machine learning from basics.",
      },
    });
    assert.equal(aiRes.status, 200);
    const aiBody = aiRes.json() as {
      data: {
        fallbackUsed: boolean;
        detectedSubject: string;
        keywords: string[];
        recommendedBooks: Array<{
          book: { id: string; title: string; availability: { status: string; label: string } };
          relevanceReason: string;
          availability: { availableCopies: number; totalCopies: number };
        }>;
      };
    };
    assert.equal(aiBody.data.fallbackUsed, false);
    assert.equal(aiBody.data.detectedSubject, "Machine Learning");
    assert.ok(aiBody.data.recommendedBooks.length >= 1);
    assert.ok(aiBody.data.recommendedBooks[0]?.relevanceReason.length > 0);
    assert.ok(aiBody.data.recommendedBooks[0]?.book.availability.status);
    assert.ok(aiBody.data.recommendedBooks[0]?.book.availability.label);

    // Simulate Groq outage -> keyword fallback must still return real DB books
    groqShouldFail = true;
    const fallbackRes = await invokeApp(app, "POST", "/api/discovery/search", {
      body: {
        query: "I need reference books for data structures and algorithms.",
      },
    });
    assert.equal(fallbackRes.status, 200);
    const fallbackBody = fallbackRes.json() as {
      data: {
        fallbackUsed: boolean;
        learningLevel: string | null;
        recommendedBooks: Array<{ book: { id: string } }>;
      };
    };
    assert.equal(fallbackBody.data.fallbackUsed, true);
    assert.equal(fallbackBody.data.learningLevel, "reference");
    assert.equal(fallbackBody.data.recommendedBooks[0]?.book.id, "bk_algo_1");
  });
});
