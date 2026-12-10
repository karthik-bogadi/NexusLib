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
import { GroqUnavailableError } from "../src/services/groqService.js";
import { NexoraService } from "../src/services/nexoraService.js";
import type { BookRecord } from "../src/types/book.js";
import type { NexoraChatResponse } from "../src/types/nexora.js";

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
  return { status: res.statusCode, json: () => JSON.parse(text) };
}

function createNexoraTestDb(
  initialBooks: BookRecord[],
  adminHash: string,
  studentHash: string,
  facultyHash: string
): PrismaClient {
  const books = [...initialBooks];
  const users = [
    {
      id: "u_admin",
      name: "Admin Librarian",
      email: "admin@nexuslib.local",
      passwordHash: adminHash,
      role: "ADMIN" as UserRole,
      memberId: "LIB-1",
      department: "Library",
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: "u_student",
      name: "Aarav Student",
      email: "student@nexuslib.local",
      passwordHash: studentHash,
      role: "STUDENT" as UserRole,
      memberId: "STU-1",
      department: "CS",
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: "u_faculty",
      name: "Dr. Meera Faculty",
      email: "faculty@nexuslib.local",
      passwordHash: facultyHash,
      role: "FACULTY" as UserRole,
      memberId: "FAC-1",
      department: "AI",
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];
  const copies = [
    {
      id: "cp_py_1",
      bookId: "bk_py",
      copyCode: "NX-PYTH-01-AA11",
      qrToken: "nxqr_python_copy_one_token_1234",
      status: "AVAILABLE" as CopyStatus,
      condition: "New",
      notes: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: "cp_ml_1",
      bookId: "bk_ml",
      copyCode: "NX-MLRN-01-BB22",
      qrToken: "nxqr_ml_copy_one_token_567890",
      status: "AVAILABLE" as CopyStatus,
      condition: "Good",
      notes: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];
  const transactions: Array<{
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
  }> = [];
  const policies = [
    { id: "p_1", role: "STUDENT" as UserRole, loanDurationDays: 14, maxActiveLoans: null, updatedAt: new Date() },
    { id: "p_2", role: "FACULTY" as UserRole, loanDurationDays: 21, maxActiveLoans: null, updatedAt: new Date() },
    { id: "p_3", role: "ADMIN" as UserRole, loanDurationDays: 14, maxActiveLoans: null, updatedAt: new Date() },
  ];

  function matchesBookWhere(book: BookRecord, where: Record<string, unknown> = {}): boolean {
    if (Array.isArray(where.AND)) {
      return where.AND.every((c) => matchesBookWhere(book, c as Record<string, unknown>));
    }
    if (Array.isArray(where.OR)) {
      return where.OR.some((c) => matchesBookWhere(book, c as Record<string, unknown>));
    }
    for (const [k, v] of Object.entries(where)) {
      const cond = v as Record<string, unknown>;
      const val = (book as unknown as Record<string, unknown>)[k];
      if (cond && "contains" in cond && typeof val === "string") {
        if (!val.toLowerCase().includes(String(cond.contains).toLowerCase())) return false;
      }
      if (cond && "equals" in cond && typeof val === "string") {
        if (val.toLowerCase() !== String(cond.equals).toLowerCase()) return false;
      }
      if (cond && "gt" in cond && typeof val === "number") {
        if (val <= Number(cond.gt)) return false;
      }
      if (cond && "hasSome" in cond && Array.isArray(val) && Array.isArray(cond.hasSome)) {
        const set = new Set(val.map(String));
        if (!cond.hasSome.some((t) => set.has(String(t)))) return false;
      }
    }
    return true;
  }

  const db: Record<string, unknown> = {
    $transaction: async <T>(fn: (tx: PrismaClient) => Promise<T>): Promise<T> =>
      fn(db as unknown as PrismaClient),

    book: {
      count: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        books.filter((b) => matchesBookWhere(b, where)).length,
      findMany: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        books.filter((b) => matchesBookWhere(b, where)),
      findUnique: async ({ where }: { where: { id?: string } }) =>
        books.find((b) => b.id === where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Partial<BookRecord> }) => {
        const b = books.find((item) => item.id === where.id);
        if (!b) throw new Error("Book not found");
        Object.assign(b, data);
        return b;
      },
    },

    user: {
      count: async ({ where }: { where?: { role?: UserRole } } = {}) =>
        users.filter((u) => (!where?.role ? true : u.role === where.role)).length,
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) =>
        users.find((u) => (where.id && u.id === where.id) || (where.email && u.email === where.email)) ?? null,
      findMany: async () =>
        users.map((u) => ({
          ...u,
          borrowTransactions: transactions.filter((t) => t.borrowerId === u.id),
        })),
      create: async ({ data }: { data: any }) => {
        const created = {
          ...data,
          id: `u_${users.length + 1}`,
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        users.push(created);
        return created;
      },
    },

    bookCopy: {
      count: async ({ where }: { where?: { bookId?: string; status?: CopyStatus } } = {}) =>
        copies.filter(
          (c) =>
            (!where?.bookId || c.bookId === where.bookId) &&
            (!where?.status || c.status === where.status)
        ).length,
      findMany: async ({ where, include }: { where?: { bookId?: string }; include?: unknown } = {}) =>
        copies
          .filter((c) => !where?.bookId || c.bookId === where.bookId)
          .map((c) => ({
            ...c,
            ...(include
              ? {
                  book: books.find((b) => b.id === c.bookId)!,
                  transactions: transactions
                    .filter((t) => t.bookCopyId === c.id && t.returnedAt === null)
                    .map((t) => ({ ...t, borrower: users.find((u) => u.id === t.borrowerId)! })),
                }
              : {}),
          })),
      findUnique: async ({ where, include }: { where: { id?: string; qrToken?: string }; include?: unknown }) => {
        const c = copies.find((item) => (where.id && item.id === where.id) || (where.qrToken && item.qrToken === where.qrToken));
        if (!c) return null;
        return include
          ? {
              ...c,
              book: books.find((b) => b.id === c.bookId)!,
              transactions: transactions
                .filter((t) => t.bookCopyId === c.id && t.returnedAt === null)
                .map((t) => ({ ...t, borrower: users.find((u) => u.id === t.borrowerId)! })),
            }
          : c;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<(typeof copies)[0]> }) => {
        const c = copies.find((item) => item.id === where.id)!;
        Object.assign(c, data);
        return c;
      },
      updateMany: async ({ where, data }: { where: { id: string; status: CopyStatus }; data: Partial<(typeof copies)[0]> }) => {
        const matched = copies.filter((c) => c.id === where.id && c.status === where.status);
        matched.forEach((c) => Object.assign(c, data));
        return { count: matched.length };
      },
    },

    borrowTransaction: {
      count: async ({ where }: { where?: { borrowerId?: string; returnedAt?: null | { not: null } } } = {}) =>
        transactions.filter(
          (t) =>
            (!where?.borrowerId || t.borrowerId === where.borrowerId) &&
            (where?.returnedAt === undefined ||
              (where.returnedAt === null ? t.returnedAt === null : t.returnedAt !== null))
        ).length,
      findFirst: async ({ where, include }: { where?: { bookCopyId?: string; returnedAt?: null }; include?: unknown } = {}) => {
        const t = transactions.find(
          (item) =>
            (!where?.bookCopyId || item.bookCopyId === where.bookCopyId) &&
            (where?.returnedAt !== null || item.returnedAt === null)
        );
        if (!t) return null;
        if (!include) return t;
        const copy = copies.find((c) => c.id === t.bookCopyId)!;
        return {
          ...t,
          bookCopy: { ...copy, book: books.find((b) => b.id === copy.bookId)! },
          borrower: users.find((u) => u.id === t.borrowerId)!,
          issuedBy: null,
        };
      },
      findMany: async ({ where }: { where?: { borrowerId?: string } } = {}) =>
        transactions
          .filter((t) => !where?.borrowerId || t.borrowerId === where.borrowerId)
          .map((t) => {
            const copy = copies.find((c) => c.id === t.bookCopyId)!;
            return {
              ...t,
              bookCopy: { ...copy, book: books.find((b) => b.id === copy.bookId)! },
              borrower: users.find((u) => u.id === t.borrowerId)!,
              issuedBy: null,
              returnedBy: null,
            };
          }),
      create: async ({ data }: { data: any }) => {
        const created = {
          ...data,
          id: `tx_${transactions.length + 1}`,
          returnedById: null,
          returnedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        transactions.push(created);
        return { ...created, issuedBy: null };
      },
      updateMany: async ({ where, data }: { where: { id: string; returnedAt: null }; data: any }) => {
        const matched = transactions.filter((t) => t.id === where.id && t.returnedAt === null);
        matched.forEach((t) => Object.assign(t, data));
        return { count: matched.length };
      },
    },

    circulationPolicy: {
      findUnique: async ({ where }: { where: { role: UserRole } }) =>
        policies.find((p) => p.role === where.role) ?? null,
      findMany: async () => [...policies],
      upsert: async ({ where, update }: { where: { role: UserRole }; update: any }) => {
        const p = policies.find((item) => item.role === where.role)!;
        Object.assign(p, update);
        return p;
      },
    },
  };

  return db as unknown as PrismaClient;
}

describe("NEXORA AI Assistant Agent Workflows & Permissions", () => {
  let app: Express;
  let adminToken = "";
  let studentToken = "";
  let facultyToken = "";

  const sampleBooks: BookRecord[] = [
    {
      id: "bk_py",
      title: "Python Crash Course",
      author: "Eric Matthes",
      isbn: "9781718502703",
      description: "Beginner-friendly Python programming textbook.",
      category: "Programming Languages",
      subjects: ["Python", "Programming"],
      keywords: ["python", "programming", "beginner"],
      level: "beginner",
      publisher: "No Starch Press",
      publishedYear: 2023,
      edition: "3rd Edition",
      coverImageUrl: null,
      shelfLocation: "CS-PY-101",
      totalCopies: 1,
      availableCopies: 1,
      isSample: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: "bk_ml",
      title: "Hands-On Machine Learning",
      author: "Aurélien Géron",
      isbn: "9781098125974",
      description: "Practical machine learning with Scikit-Learn and TensorFlow.",
      category: "Machine Learning",
      subjects: ["Machine Learning", "Python"],
      keywords: ["machine learning", "ai", "tensorflow"],
      level: "beginner",
      publisher: "O'Reilly Media",
      publishedYear: 2022,
      edition: "3rd Edition",
      coverImageUrl: null,
      shelfLocation: "CS-ML-101",
      totalCopies: 1,
      availableCopies: 1,
      isSample: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  before(async () => {
    const [adminHash, studentHash, facultyHash] = await Promise.all([
      bcrypt.hash("AdminPass123!", 10),
      bcrypt.hash("StudentPass123!", 10),
      bcrypt.hash("FacultyPass123!", 10),
    ]);
    const db = createNexoraTestDb(sampleBooks, adminHash, studentHash, facultyHash);
    const books = new BookService(db);
    const discovery = new DiscoveryService({
      books,
      understandFn: async (q) => ({
        interpretedQuery: `Books matching ${q}`,
        detectedSubject: q.toLowerCase().includes("python")
          ? "Programming Languages"
          : "Machine Learning",
        relatedConcepts: ["python", "machine learning"],
        keywords: ["python", "machine learning"],
        learningLevel: "beginner",
        authorHint: null,
      }),
      rerankFn: async () => new Map(),
    });
    const auth = new AuthService(db);
    const copies = new CopyService(db);
    const circulation = new CirculationService(db);
    const admin = new AdminService(db);
    const beyondBooksStub: any = {
      listResources: async ({ q }: { q?: string } = {}) =>
        [
          {
            id: "res_tripod",
            categoryId: "rcat_1",
            categoryName: "Video Equipment",
            name: "Tripod",
            description: "Adjustable studio tripod",
            imageUrl: null,
            isFree: true,
            borrowingFee: 0,
            depositRequired: false,
            refundableDeposit: 0,
            latePenaltyPerHour: 0,
            damageCharge: 0,
            lostReplacementCost: 0,
            durationHours: 48,
            dueSoonHours: 4,
            requiresApproval: false,
            eligibleRoles: ["STUDENT", "FACULTY", "ADMIN"],
            totalQuantity: 3,
            availableQuantity: 2,
            isArchived: false,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ].filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase())),
      getMyTransactions: async (userId: string) =>
        userId === "u_student"
          ? [
              {
                id: "rtx_1",
                resourceId: "res_mic",
                resourceCopyId: "rcp_mic_1",
                status: "ISSUED",
                computedStatus: "ISSUED",
                isDueSoon: false,
                isOverdue: false,
                remainingHours: 10,
                remainingLabel: "10h 0m remaining",
                requestedAt: new Date(),
                approvedAt: new Date(),
                issuedAt: new Date(),
                dueAt: new Date(Date.now() + 10 * 3600 * 1000),
                returnedAt: null,
                returnCondition: null,
                notes: null,
                depositAmount: 0,
                depositStatus: "NOT_REQUIRED",
                borrowingFeeAmount: 0,
                penaltyAmount: 0,
                damageAmount: 0,
                chargeStatus: "NOT_APPLICABLE",
                resource: {
                  id: "res_mic",
                  name: "Wireless Microphone",
                  imageUrl: null,
                  categoryName: "Audio Equipment",
                  isFree: true,
                  durationHours: 24,
                  depositRequired: false,
                  refundableDeposit: 0,
                },
                copy: { id: "rcp_mic_1", copyCode: "MIC-001", status: "BORROWED" },
              },
            ]
          : [],
      listAdminTransactions: async () => [
        {
          id: "rtx_2",
          resourceId: "res_tripod",
          resourceCopyId: "rcp_tr_1",
          status: "ISSUED",
          computedStatus: "ISSUED",
          isDueSoon: false,
          isOverdue: false,
          remainingHours: 18,
          remainingLabel: "18h 0m remaining",
          requestedAt: new Date(),
          approvedAt: new Date(),
          issuedAt: new Date(),
          dueAt: new Date(Date.now() + 18 * 3600 * 1000),
          returnedAt: null,
          returnCondition: null,
          notes: null,
          depositAmount: 0,
          depositStatus: "NOT_REQUIRED",
          borrowingFeeAmount: 0,
          penaltyAmount: 0,
          damageAmount: 0,
          chargeStatus: "NOT_APPLICABLE",
          resource: {
            id: "res_tripod",
            name: "Tripod",
            imageUrl: null,
            categoryName: "Video Equipment",
            isFree: true,
            durationHours: 48,
            depositRequired: false,
            refundableDeposit: 0,
          },
          copy: { id: "rcp_tr_1", copyCode: "TRIPOD-001", status: "BORROWED" },
          borrower: {
            id: "usr_student",
            name: "Rohan Verma",
            memberId: "STU-100",
            role: "STUDENT",
            department: "CSE",
          },
        },
      ],
    };

    // Simulate Groq outage in unit test to also verify deterministic intent fallback
    const nexora = new NexoraService({
      books,
      discovery,
      copies,
      circulation,
      admin,
      beyondBooks: beyondBooksStub,
      groqJsonFn: async () => {
        throw new GroqUnavailableError("Simulated Groq unavailable");
      },
    });

    app = createApp({ db, books, discovery, auth, copies, circulation, admin, nexora });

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

  it("answers visitor book questions, searches catalogue, and retains follow-up context", async () => {
    const searchRes = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Find books about machine learning." },
    });
    assert.equal(searchRes.status, 200);
    const body = searchRes.json().data as NexoraChatResponse;
    assert.equal(body.intent, "search_books");
    assert.ok(body.books && body.books.length >= 1);
    assert.ok(body.context.lastBookId);

    // Follow-up referring to "this book"
    const followUp = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: {
        message: "How many copies of this book are available?",
        context: body.context,
      },
    });
    assert.equal(followUp.status, 200);
    const followBody = followUp.json().data as NexoraChatResponse;
    assert.equal(followBody.intent, "get_book_details");
    assert.ok(followBody.selectedBook);
    assert.equal(followBody.selectedBook.book.id, body.context.lastBookId);
  });

  it("conducts multi-turn conversational registration without ever accepting passwords in chat", async () => {
    // Rejects accidental password sent directly to /api/nexora/chat
    const blockedPwd = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Register me", password: "PlainTextPassword123" },
    });
    assert.equal(blockedPwd.status, 400);

    let ctx = {};
    const step1 = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "I want to register in NexusLib.", context: ctx },
    });
    assert.match(step1.json().data.reply, /full name/i);
    ctx = step1.json().data.context;

    const step2 = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Priya Verma", context: ctx },
    });
    assert.match(step2.json().data.reply, /email/i);
    ctx = step2.json().data.context;

    const step3 = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "priya@uni.edu", context: ctx },
    });
    assert.match(step3.json().data.reply, /student.*faculty/i);
    ctx = step3.json().data.context;

    // Attempting ADMIN role during registration must be rejected
    const adminReject = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Admin", context: ctx },
    });
    assert.match(adminReject.json().data.reply, /cannot be created/i);
    ctx = adminReject.json().data.context;

    const step4 = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Student", context: ctx },
    });
    assert.match(step4.json().data.reply, /Student ID/i);
    ctx = step4.json().data.context;

    const step5 = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "STU-2026-999", context: ctx },
    });
    assert.match(step5.json().data.reply, /department/i);
    ctx = step5.json().data.context;

    const step6 = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Computer Science", context: ctx },
    });
    const finalPrompt = step6.json().data as NexoraChatResponse;
    assert.equal(finalPrompt.uiAction?.type, "REQUEST_REGISTER_PASSWORD");
    assert.equal(finalPrompt.uiAction?.registrationDraft?.email, "priya@uni.edu");
    assert.equal(finalPrompt.uiAction?.registrationDraft?.role, "STUDENT");
  });

  it("initiates secure login flow and rejects unauthenticated protected queries", async () => {
    const loginStart = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Login to my NexusLib account" },
    });
    assert.match(loginStart.json().data.reply, /email/i);

    const emailStep = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: {
        message: "student@nexuslib.local",
        context: loginStart.json().data.context,
      },
    });
    assert.equal(emailStep.json().data.uiAction?.type, "REQUEST_LOGIN_PASSWORD");
    assert.equal(emailStep.json().data.uiAction?.email, "student@nexuslib.local");

    // Visitor asking for active loans is politely denied
    const unauthLoans = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Show my active loans" },
    });
    assert.match(unauthLoans.json().data.reply, /sign in/i);
  });

  it("enforces role permissions: blocks student/faculty from admin stats and hides qrToken from non-admins", async () => {
    const studentStats = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { message: "Show the current library statistics" },
    });
    assert.equal(studentStats.status, 200);
    assert.match(studentStats.json().data.reply, /access denied|restricted/i);
    assert.equal(studentStats.json().data.adminStats, undefined);

    const facultyUsers = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${facultyToken}` },
      body: { message: "Show all registered users" },
    });
    assert.match(facultyUsers.json().data.reply, /access denied|restricted/i);

    // Non-admin requesting QR code must NOT receive raw qrToken
    const studentQr = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { message: "Show me the QR code of Python Crash Course" },
    });
    const studentQrData = studentQr.json().data as NexoraChatResponse;
    assert.equal(studentQrData.qrAttachment, undefined);
    assert.match(studentQrData.reply, /restricted/i);

    // Admin requesting QR code receives actual QR image and matching token
    const adminQr = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { message: "Show me the QR code of Python Crash Course" },
    });
    const adminQrData = adminQr.json().data as NexoraChatResponse;
    assert.ok(adminQrData.qrAttachment);
    assert.equal(adminQrData.qrAttachment.qrToken, "nxqr_python_copy_one_token_1234");
    assert.ok(adminQrData.qrAttachment.qrPngDataUrl.startsWith("data:image/png;base64,"));

    // Admin requesting stats receives live counts
    const adminStats = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { message: "Show the current library statistics" },
    });
    assert.ok(adminStats.json().data.adminStats);
    assert.equal(adminStats.json().data.adminStats.booksCount, 2);
  });

  it("requires explicit confirmation before issuing or returning via NEXORA and verifies result", async () => {
    const proposeIssue = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { message: "Borrow nxqr_python_copy_one_token_1234" },
    });
    const propData = proposeIssue.json().data as NexoraChatResponse;
    assert.ok(propData.pendingAction);
    assert.equal(propData.pendingAction.type, "ISSUE_BOOK");

    // Confirm action via /api/nexora/confirm
    const confirmed = await invokeApp(app, "POST", "/api/nexora/confirm", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: {
        pendingAction: propData.pendingAction,
        context: propData.context,
      },
    });
    assert.equal(confirmed.status, 200);
    assert.match(confirmed.json().data.reply, /Confirmed and issued/i);

    // Student can now view their active loan via NEXORA
    const myLoans = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { message: "Show my active loans" },
    });
    assert.equal(myLoans.json().data.loans.length, 1);
    assert.equal(myLoans.json().data.loans[0].bookCopy.copyCode, "NX-PYTH-01-AA11");
  });

  it("supports Telugu voice queries and voice-controlled catalogue filters with follow-up context", async () => {
    // 1. Telugu query returns language="te" and real English book records untranslated
    const teluguRes = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "నాకు పైథాన్ పుస్తకాలు కావాలి" },
    });
    assert.equal(teluguRes.status, 200);
    const teluguData = teluguRes.json().data as NexoraChatResponse;
    assert.equal(teluguData.language, "te");
    assert.ok(teluguData.books && teluguData.books.some((b) => b.title === "Python Crash Course"));

    // 2. Follow-up voice filter: "Show only the available ones."
    const availFilter = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: {
        message: "Show only the available ones.",
        context: teluguData.context,
      },
    });
    assert.equal(availFilter.status, 200);
    const availData = availFilter.json().data as NexoraChatResponse;
    assert.equal(availData.intent, "filter_catalogue");
    assert.equal(availData.filterPatch?.availableOnly, true);

    // 3. Sort by book title
    const sortRes = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: {
        message: "Sort by book title.",
        context: availData.context,
      },
    });
    assert.equal(sortRes.json().data.filterPatch?.sortBy, "title");

    // 4. Published after 2020 filter
    const yearRes = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: {
        message: "Find books published after 2020.",
        context: sortRes.json().data.context,
      },
    });
    assert.equal(yearRes.json().data.filterPatch?.publishedAfter, 2020);

    // 5. Reset filters ("Show all books again")
    const resetRes = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: {
        message: "Show all books again.",
        context: yearRes.json().data.context,
      },
    });
    assert.equal(resetRes.json().data.filterPatch?.resetAll, true);
  });

  it("navigates across all NexusLib pages, tabs, and book details in English & Telugu while preserving RBAC and distinguishing actions", async () => {
    // Public pages for visitors
    const discRes = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Open Discover." },
    });
    assert.equal(discRes.json().data.intent, "navigate_to");
    assert.equal(discRes.json().data.uiAction?.type, "NAVIGATE");
    assert.equal(discRes.json().data.uiAction?.navigation?.view, "discover");

    const loginPageRes = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Take me to the Sign In page." },
    });
    assert.equal(loginPageRes.json().data.uiAction?.navigation?.view, "login");

    const signupPageRes = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Open the Sign Up page." },
    });
    assert.equal(signupPageRes.json().data.uiAction?.navigation?.view, "register");

    const homeRes = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Return to the home page." },
    });
    assert.equal(homeRes.json().data.uiAction?.navigation?.view, "discover");

    const backRes = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Go back to the previous page." },
    });
    assert.equal(backRes.json().data.uiAction?.navigation?.kind, "back");

    // Unauthorized navigation must stay blocked
    const visitorLoans = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Go to My Loans." },
    });
    assert.equal(visitorLoans.json().data.uiAction, null);

    const studentAdminNav = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { message: "Open the Admin dashboard." },
    });
    assert.equal(studentAdminNav.json().data.uiAction, null);
    assert.match(studentAdminNav.json().data.reply, /access denied|restricted/i);

    const studentQrMgmtNav = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { message: "Navigate to the QR management section." },
    });
    assert.equal(studentQrMgmtNav.json().data.uiAction, null);

    const studentFacultyDash = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { message: "Open the Faculty dashboard." },
    });
    assert.equal(studentFacultyDash.json().data.uiAction, null);

    // Authorized Student, Faculty, and Admin dashboards & Admin tabs
    const studentMyLoansNav = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { message: "Go to My Loans." },
    });
    assert.equal(studentMyLoansNav.json().data.uiAction?.navigation?.view, "loans");

    const studentDashNav = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { message: "Take me to the Student dashboard." },
    });
    assert.equal(studentDashNav.json().data.uiAction?.navigation?.view, "loans");

    const facultyDashNav = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${facultyToken}` },
      body: { message: "Open the Faculty dashboard." },
    });
    assert.equal(facultyDashNav.json().data.uiAction?.navigation?.view, "loans");

    const adminDashNav = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { message: "Open the Admin dashboard." },
    });
    assert.equal(adminDashNav.json().data.uiAction?.navigation?.view, "admin");
    assert.equal(adminDashNav.json().data.uiAction?.navigation?.adminTab, "overview");

    const adminCopiesNav = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { message: "Show me the Physical Book Copies section." },
    });
    assert.equal(adminCopiesNav.json().data.uiAction?.navigation?.view, "admin");
    assert.equal(adminCopiesNav.json().data.uiAction?.navigation?.adminTab, "copies");

    const adminQrNav = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { message: "Navigate to the QR management section." },
    });
    assert.equal(adminQrNav.json().data.uiAction?.navigation?.adminTab, "copies");

    // Specific book details navigation
    const bookNav = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Open the details of Python Crash Course." },
    });
    assert.equal(bookNav.json().data.uiAction?.type, "NAVIGATE");
    assert.equal(bookNav.json().data.uiAction?.navigation?.kind, "book_details");
    assert.equal(bookNav.json().data.selectedBook?.book.title, "Python Crash Course");

    const directBookNav = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Open Hands-On Machine Learning" },
    });
    assert.equal(directBookNav.json().data.uiAction?.navigation?.kind, "book_details");
    assert.equal(
      directBookNav.json().data.selectedBook?.book.title,
      "Hands-On Machine Learning"
    );

    // Telugu voice navigation
    const teDiscoverNav = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "నన్ను డిస్కవర్ పేజీకి తీసుకెళ్లండి." },
    });
    assert.equal(teDiscoverNav.json().data.language, "te");
    assert.equal(teDiscoverNav.json().data.uiAction?.navigation?.view, "discover");

    const teSignupNav = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "సైన్ అప్ పేజీకి వెళ్లాలి." },
    });
    assert.equal(teSignupNav.json().data.language, "te");
    assert.equal(teSignupNav.json().data.uiAction?.navigation?.view, "register");

    const teLoansNav = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { message: "నా లోన్స్ ఓపెన్ చేయండి." },
    });
    assert.equal(teLoansNav.json().data.language, "te");
    assert.equal(teLoansNav.json().data.uiAction?.navigation?.view, "loans");

    const teAdminNav = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { message: "అడ్మిన్ డాష్‌బోర్డ్ ఓపెన్ చేయండి." },
    });
    assert.equal(teAdminNav.json().data.language, "te");
    assert.equal(teAdminNav.json().data.uiAction?.navigation?.view, "admin");

    // Distinguish actions vs navigation
    const findBooksRes = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Find Python books" },
    });
    assert.equal(findBooksRes.json().data.intent, "search_books");

    const showLoansRes = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { message: "Show my active loans" },
    });
    assert.equal(showLoansRes.json().data.intent, "get_my_loans");

    const registerActionRes = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Register me" },
    });
    assert.equal(registerActionRes.json().data.intent, "start_registration");
  });

  it("recognizes Beyond Books navigation & equipment queries in English and Telugu with strict RBAC", async () => {
    // Public Beyond Books navigation (never treats "Beyond Books" as a book title)
    for (const phrase of [
      "Open Beyond Books",
      "Go to Beyond Books.",
      "Navigate to equipment catalogue.",
      "Take me to the equipment section.",
      "Show educational equipment.",
    ]) {
      const res = await invokeApp(app, "POST", "/api/nexora/chat", {
        body: { message: phrase },
      });
      assert.equal(res.status, 200);
      assert.equal(res.json().data.intent, "navigate_to", `Expected navigate_to for "${phrase}"`);
      assert.equal(res.json().data.uiAction?.type, "NAVIGATE");
      assert.equal(res.json().data.uiAction?.navigation?.view, "beyondBooks");
      assert.equal(res.json().data.uiAction?.navigation?.beyondBooksTab, "catalogue");
    }

    // Telugu Beyond Books navigation
    for (const tePhrase of [
      "Beyond Books తెరవండి.",
      "Beyond Books కి వెళ్లండి.",
      "Equipment section తెరవండి.",
      "Resources చూపించండి.",
      "Equipment catalogue కి తీసుకెళ్లండి.",
    ]) {
      const res = await invokeApp(app, "POST", "/api/nexora/chat", {
        body: { message: tePhrase },
      });
      assert.equal(res.json().data.language, "te");
      assert.equal(res.json().data.uiAction?.navigation?.view, "beyondBooks");
    }

    // Admin-only Beyond Books tabs protected from Student/Faculty
    for (const adminPhrase of [
      "Open Manage Resources",
      "Open Physical Copies",
      "Open Resource Transactions",
      "Open Resource Analytics",
    ]) {
      const stuBlocked = await invokeApp(app, "POST", "/api/nexora/chat", {
        headers: { Authorization: `Bearer ${studentToken}` },
        body: { message: adminPhrase },
      });
      assert.equal(stuBlocked.json().data.uiAction, null);
      assert.match(stuBlocked.json().data.reply, /access denied|restricted/i);

      const admAllowed = await invokeApp(app, "POST", "/api/nexora/chat", {
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { message: adminPhrase },
      });
      assert.equal(admAllowed.json().data.uiAction?.type, "NAVIGATE");
      assert.equal(admAllowed.json().data.uiAction?.navigation?.view, "beyondBooks");
    }

    // Equipment queries stay strictly in Beyond Books
    const findTripod = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Find a tripod" },
    });
    assert.equal(findTripod.json().data.intent, "beyond_books_query");
    assert.match(findTripod.json().data.reply, /Tripod/i);

    // Borrower personal equipment check (Visitor blocked, Student sees own microphone)
    const visMyEquip = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Show my borrowed resources" },
    });
    assert.match(visMyEquip.json().data.reply, /sign in/i);

    const stuReturnMic = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { message: "When should I return my microphone?" },
    });
    assert.equal(stuReturnMic.json().data.intent, "beyond_books_query");
    assert.match(stuReturnMic.json().data.reply, /Wireless Microphone/i);

    // "Who borrowed the tripod?" -> Admin allowed, Student denied
    const stuWho = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { message: "Who borrowed the tripod?" },
    });
    assert.match(stuWho.json().data.reply, /access denied|restricted/i);

    const admWho = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { message: "Who borrowed the tripod?" },
    });
    assert.equal(admWho.json().data.intent, "beyond_books_query");
    assert.match(admWho.json().data.reply, /Rohan Verma/);
  });
});
