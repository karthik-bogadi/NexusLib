import assert from "node:assert/strict";
import { IncomingMessage, ServerResponse } from "node:http";
import { PassThrough } from "node:stream";
import { before, describe, it } from "node:test";
import type { CopyStatus, LoanStatus, PrismaClient, UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";
import type { Express } from "express";
import { createApp } from "../src/app.js";
import { AdminService } from "../src/services/adminService.js";
import { AuthService } from "../src/services/authService.js";
import { BookService } from "../src/services/bookService.js";
import { CirculationService } from "../src/services/circulationService.js";
import { CopyService } from "../src/services/copyService.js";
import { DiscoveryService } from "../src/services/discoveryService.js";
import type { BookRecord } from "../src/types/book.js";
import { verifyAuthToken } from "../src/utils/jwt.js";
import { extractQrTokenFromInput } from "../src/utils/qr.js";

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
      if (bodyBuffer) req.push(bodyBuffer);
      req.push(null);
    });
  });

  const rawOutput = Buffer.concat(chunks).toString("utf8");
  const idx = rawOutput.indexOf("\r\n\r\n");
  const bodyText = idx !== -1 ? rawOutput.slice(idx + 4) : rawOutput;

  return {
    status: res.statusCode,
    json: () => JSON.parse(bodyText),
  };
}

interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  memberId: string | null;
  department: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface StoredCopy {
  id: string;
  bookId: string;
  copyCode: string;
  qrToken: string;
  status: CopyStatus;
  condition: string | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface StoredTransaction {
  id: string;
  bookCopyId: string;
  borrowerId: string;
  issuedById: string | null;
  returnedById: string | null;
  status: LoanStatus;
  issuedAt: Date;
  dueDate: Date;
  returnedAt: Date | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface StoredPolicy {
  id: string;
  role: UserRole;
  loanDurationDays: number;
  maxActiveLoans: number | null;
  updatedAt: Date;
}

function createCirculationTestDb(initialBooks: BookRecord[], adminHash: string): PrismaClient {
  const books = [...initialBooks];
  const users: StoredUser[] = [
    {
      id: "user_admin_1",
      name: "Chief Librarian",
      email: "admin@nexuslib.local",
      passwordHash: adminHash,
      role: "ADMIN",
      memberId: "LIB-001",
      department: "Library",
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];
  const copies: StoredCopy[] = [];
  const transactions: StoredTransaction[] = [];
  const policies: StoredPolicy[] = [
    { id: "pol_1", role: "STUDENT", loanDurationDays: 14, maxActiveLoans: null, updatedAt: new Date() },
    { id: "pol_2", role: "FACULTY", loanDurationDays: 21, maxActiveLoans: null, updatedAt: new Date() },
    { id: "pol_3", role: "ADMIN", loanDurationDays: 14, maxActiveLoans: null, updatedAt: new Date() },
  ];

  function projectSelect<T extends Record<string, unknown>>(
    row: T,
    select?: Record<string, unknown>
  ): Record<string, unknown> {
    if (!select) return { ...row };
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(select)) {
      if (v === true) out[k] = row[k];
    }
    return out;
  }

  function matchCopyWhere(c: StoredCopy, where: Record<string, unknown> = {}): boolean {
    if (where.id && c.id !== where.id) return false;
    if (where.bookId && c.bookId !== where.bookId) return false;
    if (where.qrToken && c.qrToken !== where.qrToken) return false;
    if (where.status) {
      if (typeof where.status === "string" && c.status !== where.status) return false;
      if (typeof where.status === "object" && where.status !== null && "not" in where.status) {
        if (c.status === (where.status as { not: string }).not) return false;
      }
    }
    return true;
  }

  function matchTxWhere(t: StoredTransaction, where: Record<string, unknown> = {}): boolean {
    if (where.id && t.id !== where.id) return false;
    if (where.bookCopyId && t.bookCopyId !== where.bookCopyId) return false;
    if (where.borrowerId && t.borrowerId !== where.borrowerId) return false;
    if (where.returnedAt === null && t.returnedAt !== null) return false;
    if (
      typeof where.returnedAt === "object" &&
      where.returnedAt !== null &&
      "not" in where.returnedAt &&
      t.returnedAt === null
    ) {
      return false;
    }
    if (
      typeof where.dueDate === "object" &&
      where.dueDate !== null &&
      "lt" in where.dueDate &&
      t.dueDate >= (where.dueDate as { lt: Date }).lt
    ) {
      return false;
    }
    return true;
  }

  const db: Record<string, unknown> = {
    $transaction: async <T>(fn: (tx: PrismaClient) => Promise<T>): Promise<T> =>
      fn(db as unknown as PrismaClient),

    book: {
      count: async () => books.length,
      findMany: async () => [...books],
      findUnique: async ({ where }: { where: { id?: string } }) =>
        books.find((b) => b.id === where.id) ?? null,
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<BookRecord>;
      }) => {
        const b = books.find((item) => item.id === where.id);
        if (!b) throw new Error("Book not found");
        Object.assign(b, data, { updatedAt: new Date() });
        return b;
      },
    },

    user: {
      count: async ({ where }: { where?: { role?: UserRole } } = {}) =>
        users.filter((u) => (!where?.role ? true : u.role === where.role)).length,

      findUnique: async ({
        where,
        select,
      }: {
        where: { id?: string; email?: string; memberId?: string };
        select?: Record<string, unknown>;
      }) => {
        const u = users.find(
          (item) =>
            (where.id && item.id === where.id) ||
            (where.email && item.email === where.email) ||
            (where.memberId && item.memberId === where.memberId)
        );
        if (!u) return null;
        return projectSelect(u as unknown as Record<string, unknown>, select);
      },

      findMany: async () =>
        users.map((u) => ({
          ...u,
          borrowTransactions: transactions.filter((t) => t.borrowerId === u.id),
        })),

      create: async ({
        data,
        select,
      }: {
        data: Omit<StoredUser, "id" | "createdAt" | "updatedAt" | "isActive">;
        select?: Record<string, unknown>;
      }) => {
        const created: StoredUser = {
          ...data,
          id: `user_${users.length + 1}`,
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        users.push(created);
        return projectSelect(created as unknown as Record<string, unknown>, select);
      },

      update: async ({
        where,
        data,
        select,
      }: {
        where: { id: string };
        data: Partial<StoredUser>;
        select?: Record<string, unknown>;
      }) => {
        const u = users.find((item) => item.id === where.id);
        if (!u) throw new Error("User not found");
        Object.assign(u, data, { updatedAt: new Date() });
        return projectSelect(u as unknown as Record<string, unknown>, select);
      },
    },

    bookCopy: {
      count: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        copies.filter((c) => matchCopyWhere(c, where)).length,

      findMany: async ({
        where,
        include,
        select,
      }: {
        where?: Record<string, unknown>;
        include?: Record<string, unknown>;
        select?: Record<string, unknown>;
      } = {}) => {
        return copies
          .filter((c) => matchCopyWhere(c, where))
          .map((c) => {
            if (select) {
              return projectSelect(c as unknown as Record<string, unknown>, select);
            }
            const book = books.find((b) => b.id === c.bookId)!;
            const activeTxs = transactions
              .filter((t) => t.bookCopyId === c.id && t.returnedAt === null)
              .map((t) => ({
                ...t,
                borrower: users.find((u) => u.id === t.borrowerId),
              }));
            return include ? { ...c, book, transactions: activeTxs } : { ...c };
          });
      },

      findUnique: async ({
        where,
        include,
      }: {
        where: { id?: string; qrToken?: string };
        include?: Record<string, unknown>;
      }) => {
        const c = copies.find(
          (item) =>
            (where.id && item.id === where.id) ||
            (where.qrToken && item.qrToken === where.qrToken)
        );
        if (!c) return null;
        const book = books.find((b) => b.id === c.bookId)!;
        const activeTxs = transactions
          .filter((t) => t.bookCopyId === c.id && t.returnedAt === null)
          .map((t) => ({
            ...t,
            borrower: users.find((u) => u.id === t.borrowerId),
          }));
        return include ? { ...c, book, transactions: activeTxs } : { ...c };
      },

      create: async ({
        data,
      }: {
        data: Omit<StoredCopy, "id" | "createdAt" | "updatedAt">;
      }) => {
        const created: StoredCopy = {
          ...data,
          id: `copy_${copies.length + 1}`,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        copies.push(created);
        return created;
      },

      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<StoredCopy>;
      }) => {
        const c = copies.find((item) => item.id === where.id);
        if (!c) throw new Error("Copy not found");
        Object.assign(c, data, { updatedAt: new Date() });
        return c;
      },

      updateMany: async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Partial<StoredCopy>;
      }) => {
        const matched = copies.filter((c) => matchCopyWhere(c, where));
        for (const c of matched) {
          Object.assign(c, data, { updatedAt: new Date() });
        }
        return { count: matched.length };
      },
    },

    borrowTransaction: {
      count: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        transactions.filter((t) => matchTxWhere(t, where)).length,

      findFirst: async ({
        where,
        include,
      }: {
        where?: Record<string, unknown>;
        include?: Record<string, unknown>;
      } = {}) => {
        const t = transactions.find((item) => matchTxWhere(item, where));
        if (!t) return null;
        if (!include) return t;
        const copy = copies.find((c) => c.id === t.bookCopyId)!;
        const book = books.find((b) => b.id === copy.bookId)!;
        return {
          ...t,
          bookCopy: { ...copy, book },
          borrower: users.find((u) => u.id === t.borrowerId),
          issuedBy: t.issuedById ? users.find((u) => u.id === t.issuedById) : null,
          returnedBy: t.returnedById ? users.find((u) => u.id === t.returnedById) : null,
        };
      },

      findUnique: async ({
        where,
        include,
      }: {
        where: { id: string };
        include?: Record<string, unknown>;
      }) => {
        const t = transactions.find((item) => item.id === where.id);
        if (!t) return null;
        if (!include) return t;
        const copy = copies.find((c) => c.id === t.bookCopyId)!;
        const book = books.find((b) => b.id === copy.bookId)!;
        return {
          ...t,
          bookCopy: { ...copy, book },
          borrower: users.find((u) => u.id === t.borrowerId),
          issuedBy: t.issuedById ? users.find((u) => u.id === t.issuedById) : null,
          returnedBy: t.returnedById ? users.find((u) => u.id === t.returnedById) : null,
        };
      },

      findMany: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        transactions
          .filter((t) => matchTxWhere(t, where))
          .map((t) => {
            const copy = copies.find((c) => c.id === t.bookCopyId)!;
            const book = books.find((b) => b.id === copy.bookId)!;
            return {
              ...t,
              bookCopy: { ...copy, book },
              borrower: users.find((u) => u.id === t.borrowerId),
              issuedBy: t.issuedById ? users.find((u) => u.id === t.issuedById) : null,
              returnedBy: t.returnedById ? users.find((u) => u.id === t.returnedById) : null,
            };
          }),

      create: async ({
        data,
      }: {
        data: Omit<StoredTransaction, "id" | "createdAt" | "updatedAt" | "returnedAt" | "returnedById">;
      }) => {
        const created: StoredTransaction = {
          ...data,
          id: `tx_${transactions.length + 1}`,
          returnedById: null,
          returnedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        transactions.push(created);
        return {
          ...created,
          issuedBy: created.issuedById
            ? users.find((u) => u.id === created.issuedById) ?? null
            : null,
        };
      },

      updateMany: async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Partial<StoredTransaction>;
      }) => {
        const matched = transactions.filter((t) => matchTxWhere(t, where));
        for (const t of matched) {
          Object.assign(t, data, { updatedAt: new Date() });
        }
        return { count: matched.length };
      },
    },

    circulationPolicy: {
      findUnique: async ({ where }: { where: { role: UserRole } }) =>
        policies.find((p) => p.role === where.role) ?? null,
      findMany: async () => [...policies],
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { role: UserRole };
        create: { role: UserRole; loanDurationDays: number; maxActiveLoans: number | null };
        update: { loanDurationDays: number; maxActiveLoans: number | null };
      }) => {
        const existing = policies.find((p) => p.role === where.role);
        if (existing) {
          Object.assign(existing, update, { updatedAt: new Date() });
          return existing;
        }
        const created: StoredPolicy = {
          id: `pol_${policies.length + 1}`,
          ...create,
          updatedAt: new Date(),
        };
        policies.push(created);
        return created;
      },
    },
  };

  return db as unknown as PrismaClient;
}

describe("Role-Based Auth, QR Generation, and Book Issue/Return Circulation", () => {
  let app: Express;
  let db: PrismaClient;
  let adminToken = "";
  let studentToken = "";
  let facultyToken = "";
  let firstCopyId = "";
  let firstQrToken = "";
  let secondQrToken = "";

  const seededBook: BookRecord = {
    id: "bk_test_1",
    title: "Designing Data-Intensive Applications",
    author: "Martin Kleppmann",
    isbn: "9781449373320",
    description: "Reliable distributed systems architecture.",
    category: "Distributed Systems",
    subjects: ["Distributed Systems", "Cloud Computing"],
    keywords: ["distributed systems", "consensus"],
    level: "intermediate",
    publisher: "O'Reilly",
    publishedYear: 2017,
    edition: "1st",
    coverImageUrl: null,
    shelfLocation: "CS-DS-301",
    totalCopies: 0,
    availableCopies: 0,
    isSample: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  before(async () => {
    const adminHash = await bcrypt.hash("AdminSecret123!", 10);
    db = createCirculationTestDb([seededBook], adminHash);
    const books = new BookService(db);
    const discovery = new DiscoveryService({ books });
    const auth = new AuthService(db);
    const copies = new CopyService(db);
    const circulation = new CirculationService(db);
    const admin = new AdminService(db);

    app = createApp({ db, books, discovery, auth, copies, circulation, admin });
  });

  it("prevents public registration as ADMIN and registers STUDENT & FACULTY with bcrypt-hashed passwords", async () => {
    const adminAttempt = await invokeApp(app, "POST", "/api/auth/register", {
      body: {
        name: "Sneaky User",
        email: "sneaky@test.edu",
        password: "Password123!",
        role: "ADMIN",
      },
    });
    assert.equal(adminAttempt.status, 403);

    const stuRes = await invokeApp(app, "POST", "/api/auth/register", {
      body: {
        name: "Aarav Student",
        email: "aarav@test.edu",
        password: "StudentPass123!",
        role: "STUDENT",
        memberId: "STU-101",
      },
    });
    assert.equal(stuRes.status, 201);
    const stuBody = stuRes.json() as {
      data: { user: { role: string; passwordHash?: string }; token: string };
    };
    assert.equal(stuBody.data.user.role, "STUDENT");
    assert.equal(stuBody.data.user.passwordHash, undefined);
    studentToken = stuBody.data.token;

    // Verify JWT claims and bcrypt password hashing in DB
    const claims = verifyAuthToken(studentToken);
    assert.equal(claims.role, "STUDENT");
    const storedUser = await db.user.findUnique({ where: { email: "aarav@test.edu" } });
    assert.ok(storedUser);
    assert.ok(storedUser.passwordHash.startsWith("$2"));
    assert.notEqual(storedUser.passwordHash, "StudentPass123!");
    assert.equal(await bcrypt.compare("StudentPass123!", storedUser.passwordHash), true);

    const facRes = await invokeApp(app, "POST", "/api/auth/register", {
      body: {
        name: "Dr. Meera Faculty",
        email: "meera@test.edu",
        password: "FacultyPass123!",
        role: "FACULTY",
        memberId: "FAC-201",
      },
    });
    assert.equal(facRes.status, 201);
    facultyToken = (facRes.json() as { data: { token: string } }).data.token;
  });

  it("authenticates users via login, rejects wrong password, and enforces JWT role authorization", async () => {
    const badLogin = await invokeApp(app, "POST", "/api/auth/login", {
      body: { email: "admin@nexuslib.local", password: "WrongPassword" },
    });
    assert.equal(badLogin.status, 401);

    const adminLogin = await invokeApp(app, "POST", "/api/auth/login", {
      body: { email: "admin@nexuslib.local", password: "AdminSecret123!" },
    });
    assert.equal(adminLogin.status, 200);
    adminToken = (adminLogin.json() as { data: { token: string } }).data.token;

    // Unauthenticated access to protected routes fails with 401
    const unauthMe = await invokeApp(app, "GET", "/api/auth/me");
    assert.equal(unauthMe.status, 401);

    // Student cannot access Admin endpoints (403 Forbidden)
    const studentStats = await invokeApp(app, "GET", "/api/admin/stats", {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.equal(studentStats.status, 403);

    // Authenticated /me returns user profile
    const meRes = await invokeApp(app, "GET", "/api/auth/me", {
      headers: { Authorization: `Bearer ${facultyToken}` },
    });
    assert.equal(meRes.status, 200);
    assert.equal(
      (meRes.json() as { data: { user: { role: string } } }).data.user.role,
      "FACULTY"
    );
  });

  it("allows admin to register physical copies, generate QR assets, and hides qrToken from public copy endpoint", async () => {
    // Student cannot register copies
    const forbiddenCopy = await invokeApp(app, "POST", "/api/books/bk_test_1/copies", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { quantity: 1 },
    });
    assert.equal(forbiddenCopy.status, 403);

    const regRes = await invokeApp(app, "POST", "/api/books/bk_test_1/copies", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { quantity: 2, condition: "New" },
    });
    assert.equal(regRes.status, 201);
    const regJson = regRes.json() as {
      data: {
        copies: Array<{ id: string; copyCode: string; qrToken: string }>;
        counts: { totalCopies: number; availableCopies: number };
      };
    };
    assert.equal(regJson.data.copies.length, 2);
    assert.equal(regJson.data.counts.totalCopies, 2);
    assert.equal(regJson.data.counts.availableCopies, 2);

    firstCopyId = regJson.data.copies[0]!.id;
    firstQrToken = regJson.data.copies[0]!.qrToken;
    secondQrToken = regJson.data.copies[1]!.qrToken;

    assert.notEqual(firstCopyId, firstQrToken);
    assert.ok(firstQrToken.startsWith("nxqr_"));

    // Public book copies endpoint must NOT leak raw qrToken
    const publicCopiesRes = await invokeApp(app, "GET", "/api/books/bk_test_1/copies");
    assert.equal(publicCopiesRes.status, 200);
    const pubJson = publicCopiesRes.json() as {
      data: { copies: Array<{ qrToken?: string; copyCode: string; hasQrCode?: boolean }> };
    };
    assert.equal(pubJson.data.copies.length, 2);
    assert.equal(pubJson.data.copies[0]?.qrToken, undefined);
    assert.equal(pubJson.data.copies[0]?.hasQrCode, true);

    // Admin QR asset generation returns PNG data URL, SVG, and non-localhost book details QR URL
    const qrRes = await invokeApp(app, "GET", `/api/copies/${firstCopyId}/qr`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(qrRes.status, 200);
    const qrJson = qrRes.json() as {
      data: { qrPngDataUrl: string; qrSvg: string; qrToken: string; qrUrl: string };
    };
    assert.ok(qrJson.data.qrPngDataUrl.startsWith("data:image/png;base64,"));
    assert.ok(qrJson.data.qrSvg.includes("<svg"));
    assert.ok(qrJson.data.qrUrl.startsWith("http"));
    assert.equal(qrJson.data.qrUrl.includes("localhost"), false);
    assert.equal(qrJson.data.qrUrl.includes("127.0.0.1"), false);
    const parsedQrUrl = new URL(qrJson.data.qrUrl);
    assert.equal(parsedQrUrl.searchParams.get("bookId"), "bk_test_1");
    assert.equal(parsedQrUrl.searchParams.get("copyId"), firstCopyId);
    assert.equal(parsedQrUrl.searchParams.get("qr"), firstQrToken);
    assert.equal(extractQrTokenFromInput(qrJson.data.qrToken), firstQrToken);
    assert.equal(extractQrTokenFromInput(qrJson.data.qrUrl), firstQrToken);

    // Discover View QR endpoint also returns matching token for non-admin viewer without creating duplicate tokens
    const viewerQrRes = await invokeApp(app, "GET", `/api/copies/${firstCopyId}/qr`);
    assert.equal(viewerQrRes.status, 200);
    const viewerQrJson = viewerQrRes.json() as { data: { qrToken: string; qrUrl: string } };
    assert.equal(viewerQrJson.data.qrToken, firstQrToken);
    assert.equal(viewerQrJson.data.qrUrl, qrJson.data.qrUrl);
  });

  it("handles invalid QR codes gracefully and completes QR issue & return while keeping availability consistent", async () => {
    const invalidFormat = await invokeApp(app, "POST", "/api/circulation/qr/lookup", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { qrCode: "invalid-token-123" },
    });
    assert.equal(invalidFormat.status, 400);

    const unknownQr = await invokeApp(app, "POST", "/api/circulation/qr/lookup", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { qrCode: "nxqr_nonexistent_token_99999" },
    });
    assert.equal(unknownQr.status, 404);

    // Student issues first copy via QR
    const issueRes = await invokeApp(app, "POST", "/api/circulation/issue", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { qrCode: firstQrToken },
    });
    assert.equal(issueRes.status, 201);
    const issueJson = issueRes.json() as {
      data: {
        transaction: { id: string; dueDate: string; bookCopy: { status: string } };
        counts: { totalCopies: number; availableCopies: number };
      };
    };
    assert.equal(issueJson.data.transaction.bookCopy.status, "BORROWED");
    assert.equal(issueJson.data.counts.availableCopies, 1);

    // Duplicate issue attempt on the same copy must fail with 409
    const dupIssue = await invokeApp(app, "POST", "/api/circulation/issue", {
      headers: { Authorization: `Bearer ${facultyToken}` },
      body: { qrCode: firstQrToken },
    });
    assert.equal(dupIssue.status, 409);

    // Another borrower (faculty) cannot return student's copy (403)
    const wrongReturn = await invokeApp(app, "POST", "/api/circulation/return", {
      headers: { Authorization: `Bearer ${facultyToken}` },
      body: { qrCode: firstQrToken },
    });
    assert.equal(wrongReturn.status, 403);

    // Student returns copy via QR
    const returnRes = await invokeApp(app, "POST", "/api/circulation/return", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { qrCode: firstQrToken },
    });
    assert.equal(returnRes.status, 200);
    const returnJson = returnRes.json() as {
      data: {
        transaction: { status: string; returnedAt: string };
        counts: { totalCopies: number; availableCopies: number };
      };
    };
    assert.equal(returnJson.data.transaction.status, "RETURNED");
    assert.equal(returnJson.data.counts.availableCopies, 2);

    // Returning an already-returned copy fails cleanly with 409
    const repeatReturn = await invokeApp(app, "POST", "/api/circulation/return", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { qrCode: firstQrToken },
    });
    assert.equal(repeatReturn.status, 409);
  });

  it("prevents concurrent double-borrowing on the same physical copy", async () => {
    const [res1, res2] = await Promise.all([
      invokeApp(app, "POST", "/api/circulation/issue", {
        headers: { Authorization: `Bearer ${studentToken}` },
        body: { qrCode: secondQrToken },
      }),
      invokeApp(app, "POST", "/api/circulation/issue", {
        headers: { Authorization: `Bearer ${facultyToken}` },
        body: { qrCode: secondQrToken },
      }),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);

    const bookRes = await invokeApp(app, "GET", "/api/books/bk_test_1");
    const bookJson = bookRes.json() as {
      data: { book: { availableCopies: number; totalCopies: number } };
    };
    assert.equal(bookJson.data.book.totalCopies, 2);
    assert.equal(bookJson.data.book.availableCopies, 1);
  });

  it("allows admin to configure faculty borrowing policy and perform admin-assisted returns", async () => {
    const policyRes = await invokeApp(app, "PATCH", "/api/admin/policies/FACULTY", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { loanDurationDays: 30, maxActiveLoans: 10 },
    });
    assert.equal(policyRes.status, 200);
    assert.equal(
      (policyRes.json() as { data: { policy: { loanDurationDays: number } } }).data.policy
        .loanDurationDays,
      30
    );

    // Admin can assist return of the currently borrowed second copy via QR
    const adminReturn = await invokeApp(app, "POST", "/api/circulation/return", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { qrCode: secondQrToken },
    });
    assert.equal(adminReturn.status, 200);
    const adminReturnJson = adminReturn.json() as {
      data: {
        transaction: { returnedBy: { email: string } | null };
        counts: { availableCopies: number };
      };
    };
    assert.equal(adminReturnJson.data.transaction.returnedBy?.email, "admin@nexuslib.local");
    assert.equal(adminReturnJson.data.counts.availableCopies, 2);
  });

  it("keeps totalCopies as all registered copies and availableCopies strictly as AVAILABLE across borrow, return, lost, and maintenance", async () => {
    // Register 3rd physical copy -> 3 total, 3 available
    const regThird = await invokeApp(app, "POST", "/api/books/bk_test_1/copies", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { quantity: 1, condition: "Good" },
    });
    assert.equal(regThird.status, 201);
    const thirdCopy = (
      regThird.json() as {
        data: {
          copies: Array<{ id: string; qrToken: string }>;
          counts: { totalCopies: number; availableCopies: number };
        };
      }
    ).data;
    assert.equal(thirdCopy.counts.totalCopies, 3);
    assert.equal(thirdCopy.counts.availableCopies, 3);

    // Borrow 1st copy -> 3 total, 2 available
    const issue1 = await invokeApp(app, "POST", "/api/circulation/issue", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { qrCode: firstQrToken },
    });
    assert.equal(issue1.status, 201);
    assert.equal((issue1.json() as { data: { counts: { totalCopies: number; availableCopies: number } } }).data.counts.totalCopies, 3);
    assert.equal((issue1.json() as { data: { counts: { totalCopies: number; availableCopies: number } } }).data.counts.availableCopies, 2);

    // Borrow 2nd copy -> 3 total, 1 available
    const issue2 = await invokeApp(app, "POST", "/api/circulation/issue", {
      headers: { Authorization: `Bearer ${facultyToken}` },
      body: { qrCode: secondQrToken },
    });
    assert.equal(issue2.status, 201);
    assert.equal((issue2.json() as { data: { counts: { totalCopies: number; availableCopies: number } } }).data.counts.totalCopies, 3);
    assert.equal((issue2.json() as { data: { counts: { totalCopies: number; availableCopies: number } } }).data.counts.availableCopies, 1);

    // Return 1st copy -> 3 total, 2 available
    const ret1 = await invokeApp(app, "POST", "/api/circulation/return", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { qrCode: firstQrToken },
    });
    assert.equal(ret1.status, 200);
    assert.equal((ret1.json() as { data: { counts: { totalCopies: number; availableCopies: number } } }).data.counts.totalCopies, 3);
    assert.equal((ret1.json() as { data: { counts: { totalCopies: number; availableCopies: number } } }).data.counts.availableCopies, 2);

    // Mark 3rd copy LOST -> total stays 3, available drops to 1
    const lostRes = await invokeApp(app, "PATCH", `/api/copies/${thirdCopy.copies[0]!.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { status: "LOST" },
    });
    assert.equal(lostRes.status, 200);
    assert.equal((lostRes.json() as { data: { counts: { totalCopies: number; availableCopies: number } } }).data.counts.totalCopies, 3);
    assert.equal((lostRes.json() as { data: { counts: { totalCopies: number; availableCopies: number } } }).data.counts.availableCopies, 1);

    // Mark 1st copy MAINTENANCE -> total stays 3, available drops to 0
    const maintRes = await invokeApp(app, "PATCH", `/api/copies/${firstCopyId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { status: "MAINTENANCE" },
    });
    assert.equal(maintRes.status, 200);
    assert.equal((maintRes.json() as { data: { counts: { totalCopies: number; availableCopies: number } } }).data.counts.totalCopies, 3);
    assert.equal((maintRes.json() as { data: { counts: { totalCopies: number; availableCopies: number } } }).data.counts.availableCopies, 0);
  });
});
