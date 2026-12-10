import assert from "node:assert/strict";
import { IncomingMessage, ServerResponse } from "node:http";
import { PassThrough } from "node:stream";
import { before, describe, it } from "node:test";
import type { CopyStatus, LoanStatus, PrismaClient, UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";
import type { Express } from "express";
import { createApp } from "../src/app.js";
import { AdminService } from "../src/services/adminService.js";
import {
  AnalyticsService,
  computeDemandMetrics,
} from "../src/services/analyticsService.js";
import { AuthService } from "../src/services/authService.js";
import { BookService } from "../src/services/bookService.js";
import { CirculationService } from "../src/services/circulationService.js";
import { CopyService } from "../src/services/copyService.js";
import { DiscoveryService } from "../src/services/discoveryService.js";
import { GroqUnavailableError } from "../src/services/groqService.js";
import { NexoraService } from "../src/services/nexoraService.js";
import type { BookRecord } from "../src/types/book.js";

async function invokeApp(
  app: Express,
  method: string,
  urlPath: string,
  options: {
    headers?: Record<string, string>;
    body?: unknown;
  } = {}
): Promise<{ status: number; json: () => any }> {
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
  resSocket.on("data", (c: Buffer) => chunks.push(c));

  await new Promise<void>((resolve, reject) => {
    res.on("finish", () => resolve());
    res.on("error", reject);
    app(req, res);
    setImmediate(() => {
      if (bodyBuffer) req.push(bodyBuffer);
      req.push(null);
    });
  });

  const raw = Buffer.concat(chunks).toString("utf8");
  const idx = raw.indexOf("\r\n\r\n");
  const text = idx !== -1 ? raw.slice(idx + 4) : raw;
  return {
    status: res.statusCode,
    json: () => JSON.parse(text),
  };
}

function createAnalyticsTestDb(
  booksInput: BookRecord[],
  adminHash: string,
  studentHash: string,
  facultyHash: string
): PrismaClient {
  const books = booksInput.map((b) => ({ ...b }));
  const now = new Date();
  const users = [
    {
      id: "usr_admin",
      name: "Admin User",
      email: "admin@nexuslib.local",
      passwordHash: adminHash,
      role: "ADMIN" as UserRole,
      memberId: "ADM-01",
      department: "Library",
      isActive: true,
      createdAt: new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000),
      updatedAt: now,
    },
    {
      id: "usr_stu1",
      name: "Aarav Patel",
      email: "student@nexuslib.local",
      passwordHash: studentHash,
      role: "STUDENT" as UserRole,
      memberId: "STU-01",
      department: "Computer Science",
      isActive: true,
      createdAt: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000),
      updatedAt: now,
    },
    {
      id: "usr_fac1",
      name: "Dr. Rao",
      email: "faculty@nexuslib.local",
      passwordHash: facultyHash,
      role: "FACULTY" as UserRole,
      memberId: "FAC-01",
      department: "AI Research",
      isActive: true,
      createdAt: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
      updatedAt: now,
    },
  ];

  const copies = [
    {
      id: "cp_1",
      bookId: "bk_1",
      copyCode: "NX-PYTH-01",
      qrToken: "nxqr_secret_token_copy_0001",
      status: "BORROWED" as CopyStatus,
      condition: "Good",
      notes: null as string | null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "cp_2",
      bookId: "bk_1",
      copyCode: "NX-PYTH-02",
      qrToken: "nxqr_secret_token_copy_0002",
      status: "AVAILABLE" as CopyStatus,
      condition: "Good",
      notes: null as string | null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "cp_3",
      bookId: "bk_2",
      copyCode: "NX-DSA-01",
      qrToken: "nxqr_secret_token_copy_0003",
      status: "MAINTENANCE" as CopyStatus,
      condition: "Slightly Damaged Cover",
      notes: "Rebinding spine",
      createdAt: now,
      updatedAt: now,
    },
  ];

  const transactions = [
    // Returned historical loan
    {
      id: "tx_returned",
      bookCopyId: "cp_2",
      borrowerId: "usr_stu1",
      issuedById: null,
      returnedById: null,
      status: "RETURNED" as LoanStatus,
      issuedAt: new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000),
      dueDate: new Date(now.getTime() + 6 * 24 * 60 * 60 * 1000),
      returnedAt: new Date(now.getTime() - 4 * 24 * 60 * 60 * 1000),
      notes: null,
      createdAt: now,
      updatedAt: now,
    },
    // Active overdue loan
    {
      id: "tx_overdue",
      bookCopyId: "cp_1",
      borrowerId: "usr_stu1",
      issuedById: null,
      returnedById: null,
      status: "ACTIVE" as LoanStatus,
      issuedAt: new Date(now.getTime() - 20 * 24 * 60 * 60 * 1000),
      dueDate: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
      returnedAt: null,
      notes: null,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const events: Array<any> = [];
  const sessions = new Map<string, any>([
    // Pre-existing expired session from 10 minutes ago — MUST NOT count as online!
    [
      "expired_tab_session",
      {
        sessionKey: "expired_tab_session",
        userId: "usr_fac1",
        userRole: "FACULTY" as UserRole,
        isMember: true,
        lastActiveAt: new Date(now.getTime() - 10 * 60 * 1000),
        expiresAt: new Date(now.getTime() - 7 * 60 * 1000),
      },
    ],
  ]);

  const matchesWhere = (b: BookRecord, w: any): boolean => {
    if (!w) return true;
    if (Array.isArray(w.AND)) return w.AND.every((c: any) => matchesWhere(b, c));
    if (Array.isArray(w.OR)) return w.OR.some((c: any) => matchesWhere(b, c));
    if (w.title?.contains) return b.title.toLowerCase().includes(String(w.title.contains).toLowerCase());
    if (w.author?.contains) return b.author.toLowerCase().includes(String(w.author.contains).toLowerCase());
    if (w.description?.contains) return b.description.toLowerCase().includes(String(w.description.contains).toLowerCase());
    if (w.category?.contains) return b.category.toLowerCase().includes(String(w.category.contains).toLowerCase());
    if (w.subjects?.hasSome) return w.subjects.hasSome.some((t: string) => b.subjects.some((s) => s.toLowerCase().includes(t.toLowerCase())));
    if (w.keywords?.hasSome) return w.keywords.hasSome.some((t: string) => b.keywords.some((k) => k.toLowerCase().includes(t.toLowerCase())));
    return true;
  };

  const db: any = {
    book: {
      findMany: async ({ where }: any = {}) =>
        where ? books.filter((b) => matchesWhere(b, where)) : books,
      findUnique: async ({ where }: any) => books.find((b) => b.id === where.id) ?? null,
      count: async () => books.length,
    },
    user: {
      findMany: async () => users,
      findUnique: async ({ where }: any) =>
        users.find((u) => (where.id && u.id === where.id) || (where.email && u.email === where.email)) ?? null,
      count: async ({ where }: any = {}) =>
        users.filter((u) => (!where?.role || u.role === where.role) && (where?.isActive === undefined || u.isActive === where.isActive)).length,
    },
    bookCopy: {
      findMany: async () =>
        copies.map((c) => ({
          ...c,
          book: books.find((b) => b.id === c.bookId)!,
        })),
      count: async ({ where }: any = {}) =>
        copies.filter((c) => !where?.status || c.status === where.status).length,
    },
    borrowTransaction: {
      findMany: async () =>
        transactions.map((t) => {
          const cp = copies.find((c) => c.id === t.bookCopyId)!;
          return {
            ...t,
            bookCopy: {
              ...cp,
              book: books.find((b) => b.id === cp.bookId)!,
            },
            borrower: users.find((u) => u.id === t.borrowerId)!,
          };
        }),
      count: async ({ where }: any = {}) =>
        transactions.filter(
          (t) =>
            (where?.returnedAt === undefined ||
              (where.returnedAt === null ? t.returnedAt === null : t.returnedAt !== null)) &&
            (!where?.dueDate?.lt || t.dueDate < where.dueDate.lt)
        ).length,
    },
    analyticsEvent: {
      create: async ({ data }: any) => {
        const created = { id: `ev_${events.length + 1}`, ...data };
        events.push(created);
        return created;
      },
      findMany: async () => [...events].reverse(),
    },
    activePresenceSession: {
      upsert: async ({ where, create, update }: any) => {
        const existing = sessions.get(where.sessionKey);
        const merged = existing ? { ...existing, ...update } : create;
        sessions.set(where.sessionKey, merged);
        return merged;
      },
      deleteMany: async ({ where }: any) => {
        sessions.delete(where.sessionKey);
        return { count: 1 };
      },
      findMany: async ({ where }: any = {}) =>
        Array.from(sessions.values()).filter(
          (s) =>
            (!where?.expiresAt?.gt || s.expiresAt > where.expiresAt.gt) &&
            (!where?.lastActiveAt?.gte || s.lastActiveAt >= where.lastActiveAt.gte)
        ),
    },
    circulationPolicy: {
      findUnique: async () => null,
      findMany: async () => [],
    },
  };

  return db as PrismaClient;
}

describe("NexusLib Analytics & Discover Insights Suite", () => {
  let app: Express;
  let adminToken = "";
  let studentToken = "";
  let facultyToken = "";

  const booksData: BookRecord[] = [
    {
      id: "bk_1",
      title: "Python Crash Course",
      author: "Eric Matthes",
      isbn: "9781718502703",
      description: "Beginner Python guide.",
      category: "Programming Languages",
      subjects: ["Python"],
      keywords: ["python", "beginner"],
      level: "beginner",
      publisher: "No Starch Press",
      publishedYear: 2023,
      edition: "3rd",
      coverImageUrl: null,
      shelfLocation: "A1",
      totalCopies: 2,
      availableCopies: 1,
      isSample: true,
      createdAt: new Date(Date.now() - 12 * 24 * 60 * 60 * 1000),
      updatedAt: new Date(),
    },
    {
      id: "bk_2",
      title: "Introduction to Algorithms",
      author: "Thomas H. Cormen",
      isbn: "9780262046305",
      description: "Comprehensive algorithms textbook.",
      category: "Computer Science",
      subjects: ["Algorithms", "Data Structures"],
      keywords: ["algorithms", "clrs"],
      level: "advanced",
      publisher: "MIT Press",
      publishedYear: 2022,
      edition: "4th",
      coverImageUrl: null,
      shelfLocation: "A2",
      totalCopies: 1,
      availableCopies: 0,
      isSample: true,
      createdAt: new Date(Date.now() - 6 * 24 * 60 * 60 * 1000),
      updatedAt: new Date(),
    },
  ];

  before(async () => {
    const [adminHash, studentHash, facultyHash] = await Promise.all([
      bcrypt.hash("AdminPass123!", 10),
      bcrypt.hash("StudentPass123!", 10),
      bcrypt.hash("FacultyPass123!", 10),
    ]);
    const db = createAnalyticsTestDb(booksData, adminHash, studentHash, facultyHash);
    const books = new BookService(db);
    const discovery = new DiscoveryService({
      books,
      understandFn: async (q) => ({
        interpretedQuery: q,
        detectedSubject: "Quantum Computing",
        relatedConcepts: [],
        keywords: q.split(/\s+/),
        learningLevel: null,
        authorHint: null,
      }),
      rerankFn: async () => new Map(),
    });
    const auth = new AuthService(db);
    const copies = new CopyService(db);
    const circulation = new CirculationService(db);
    const admin = new AdminService(db);
    const analytics = new AnalyticsService(db);
    const nexora = new NexoraService({
      books,
      discovery,
      copies,
      circulation,
      admin,
      analytics,
      groqJsonFn: async () => {
        throw new GroqUnavailableError("Offline test");
      },
    });

    app = createApp({ db, books, discovery, auth, copies, circulation, admin, analytics, nexora });

    const [aRes, sRes, fRes] = await Promise.all([
      invokeApp(app, "POST", "/api/auth/login", {
        body: { email: "admin@nexuslib.local", password: "AdminPass123!" },
      }),
      invokeApp(app, "POST", "/api/auth/login", {
        body: { email: "student@nexuslib.local", password: "StudentPass123!" },
      }),
      invokeApp(app, "POST", "/api/auth/login", {
        body: { email: "faculty@nexuslib.local", password: "FacultyPass123!" },
      }),
    ]);

    adminToken = aRes.json().data.token;
    studentToken = sRes.json().data.token;
    facultyToken = fRes.json().data.token;
  });

  it("computes Demand Pressure transparently without inflating single-search titles", () => {
    const singleSearch = computeDemandMetrics({
      views: 0,
      searches: 1,
      borrows: 0,
      availableCopies: 0,
    });
    assert.equal(singleSearch.demandPressure, "LOW");

    const highGap = computeDemandMetrics({
      views: 3,
      searches: 2,
      borrows: 2,
      availableCopies: 1,
    });
    assert.equal(highGap.demandPressure, "HIGH");
    assert.ok(highGap.demandScore >= 8);
  });

  it("rejects unauthorized access to Admin analytics and validates range params", async () => {
    const visitorRes = await invokeApp(app, "GET", "/api/analytics/admin");
    assert.equal(visitorRes.status, 401);

    const studentRes = await invokeApp(app, "GET", "/api/analytics/admin", {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.equal(studentRes.status, 403);

    const facultyRes = await invokeApp(app, "GET", "/api/analytics/admin", {
      headers: { Authorization: `Bearer ${facultyToken}` },
    });
    assert.equal(facultyRes.status, 403);

    const badRange = await invokeApp(app, "GET", "/api/analytics/admin?range=bogus", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(badRange.status, 400);
  });

  it("tracks active online presence cleanly, records searches/views, and computes exact Admin & Public analytics", async () => {
    // Heartbeat: Student online across 2 tabs counts as 1 unique online member, plus 1 anonymous visitor
    await invokeApp(app, "POST", "/api/analytics/presence", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { sessionKey: "stu_tab_1" },
    });
    await invokeApp(app, "POST", "/api/analytics/presence", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { sessionKey: "stu_tab_2" },
    });
    await invokeApp(app, "POST", "/api/analytics/presence", {
      body: { sessionKey: "anon_visitor_1" },
    });

    // Record real book views (twice rapidly from same session -> deduplicated to 1!) and searches (1 hit + 2 unfulfilled)
    await invokeApp(app, "POST", "/api/analytics/events", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: {
        eventType: "BOOK_VIEW",
        bookId: "bk_1",
        category: "Programming Languages",
        sessionKey: "stu_tab_1",
      },
    });
    await invokeApp(app, "POST", "/api/analytics/events", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: {
        eventType: "BOOK_VIEW",
        bookId: "bk_1",
        category: "Programming Languages",
        sessionKey: "stu_tab_1",
      },
    });
    await invokeApp(app, "GET", "/api/books/search?q=Python", {
      headers: {
        Authorization: `Bearer ${studentToken}`,
        "X-Session-Key": "stu_tab_1",
      },
    });
    await invokeApp(app, "GET", "/api/books/search?q=Quantum%20Optics", {
      headers: {
        Authorization: `Bearer ${facultyToken}`,
        "X-Session-Key": "fac_tab_1",
      },
    });
    await invokeApp(app, "GET", "/api/books/search?q=Quantum%20Optics", {
      headers: {
        Authorization: `Bearer ${facultyToken}`,
        "X-Session-Key": "fac_tab_1",
      },
    });

    // Verify Admin Analytics exact values
    const adminRes = await invokeApp(app, "GET", "/api/analytics/admin?range=30d", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminRes.status, 200);
    const adminData = adminRes.json().data;

    // Section A reconciles accurately
    assert.equal(adminData.sectionA.booksCount, 2);
    assert.equal(adminData.sectionA.copies.total, 3);
    assert.equal(adminData.sectionA.copies.available, 1);
    assert.equal(adminData.sectionA.copies.borrowed, 1);
    assert.equal(adminData.sectionA.copies.maintenance, 1);
    assert.equal(adminData.sectionA.copies.lost, 0);
    assert.equal(adminData.sectionA.loans.active, 1);
    assert.equal(adminData.sectionA.loans.overdue, 1);
    assert.equal(adminData.sectionA.loans.returned, 1);
    assert.equal(adminData.sectionA.users.total, 3);

    // Expired Faculty session NOT counted online; unique Student (1) + Visitor (1) counted accurately
    assert.equal(adminData.engagement.onlineMembers, 1);
    assert.equal(adminData.engagement.onlineVisitors, 1);
    assert.equal(adminData.engagement.totalBookViews, 1);
    assert.equal(adminData.engagement.zeroResultSearches, 2);

    // High Demand / Low Availability detects bk_1 (2 borrows + 1 view + 1 search, only 1 available copy)
    assert.ok(
      adminData.popularityAndDemand.highDemandLowAvailability.some(
        (i: any) => i.book.id === "bk_1" && i.demandPressure === "HIGH"
      )
    );

    // Unfulfilled Search Insights + Smart Purchase Suggestions capture "Quantum Optics" (2x)
    assert.equal(adminData.unfulfilledSearches.zeroResultQueries[0].query, "Quantum Optics");
    assert.equal(adminData.unfulfilledSearches.zeroResultQueries[0].count, 2);
    assert.ok(
      adminData.purchaseSuggestions.suggestions.some((s: any) =>
        s.title.includes("Quantum Optics")
      )
    );

    // Inventory Health accurately tracks damaged/maintenance copies & never-borrowed bk_2
    assert.equal(adminData.inventory.maintenanceBooks.length, 1);
    assert.equal(adminData.inventory.damagedBooks.length, 1);
    assert.ok(adminData.inventory.neverBorrowedBooks.some((b: any) => b.id === "bk_2"));

    // Public Insights contain ONLY privacy-safe aggregates (zero emails, zero QR tokens, zero borrower names!)
    const publicRes = await invokeApp(app, "GET", "/api/analytics/public");
    assert.equal(publicRes.status, 200);
    const pubJson = JSON.stringify(publicRes.json().data);
    assert.equal(pubJson.includes("student@nexuslib.local"), false);
    assert.equal(pubJson.includes("nxqr_secret_token"), false);
    assert.equal(pubJson.includes("Aarav Patel"), false);
    assert.equal(publicRes.json().data.community.onlineMembers, 1);
    assert.equal(publicRes.json().data.community.totalTitles, 2);

    // Leave presence clears student tab cleanly
    await invokeApp(app, "POST", "/api/analytics/presence/leave", {
      body: { sessionKey: "stu_tab_1" },
    });
    await invokeApp(app, "POST", "/api/analytics/presence/leave", {
      body: { sessionKey: "stu_tab_2" },
    });
    const afterLeave = await invokeApp(app, "GET", "/api/analytics/public");
    assert.equal(afterLeave.json().data.community.onlineMembers, 0);

    // NEXORA Library Intelligence blocks Student but answers Admin with verified data
    const stuNexora = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { message: "Which books have high demand but low availability?" },
    });
    assert.match(stuNexora.json().data.reply, /access denied|restricted/i);

    const adminNexora = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { message: "Which books have high demand but low availability?" },
    });
    assert.equal(adminNexora.json().data.intent, "get_library_analytics");
    assert.match(adminNexora.json().data.reply, /Python Crash Course/i);
  });
});
