import assert from "node:assert/strict";
import { IncomingMessage, ServerResponse } from "node:http";
import { PassThrough } from "node:stream";
import { before, describe, it } from "node:test";
import type {
  PrismaClient,
  ResourceCopyStatus,
  ResourceTransactionStatus,
  UserRole,
} from "@prisma/client";
import bcrypt from "bcryptjs";
import type { Express } from "express";
import { createApp } from "../src/app.js";
import { AuthService } from "../src/services/authService.js";
import {
  BeyondBooksService,
  formatRemainingTime,
} from "../src/services/beyondBooksService.js";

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

function createBeyondBooksTestDb(
  adminHash: string,
  studentHash: string,
  facultyHash: string
): PrismaClient {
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
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "usr_stu",
      name: "Neha Sharma",
      email: "student@nexuslib.local",
      passwordHash: studentHash,
      role: "STUDENT" as UserRole,
      memberId: "STU-101",
      department: "CSE",
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "usr_fac",
      name: "Dr. Kumar",
      email: "faculty@nexuslib.local",
      passwordHash: facultyHash,
      role: "FACULTY" as UserRole,
      memberId: "FAC-201",
      department: "ECE",
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const categories: any[] = [
    {
      id: "rcat_1",
      name: "Video Equipment",
      slug: "video-equipment",
      description: "Tripods and cameras",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "rcat_2",
      name: "Educational Tools",
      slug: "educational-tools",
      description: "Calculators",
      createdAt: now,
      updatedAt: now,
    },
  ];

  const resources: any[] = [
    {
      id: "res_tripod",
      categoryId: "rcat_1",
      name: "Tripod",
      description: "Sturdy adjustable tripod.",
      imageUrl: null,
      isFree: true,
      borrowingFee: 0,
      depositRequired: false,
      refundableDeposit: 0,
      latePenaltyPerHour: 0,
      damageCharge: 0,
      lostReplacementCost: 0,
      durationHours: 24,
      dueSoonHours: 4,
      requiresApproval: false,
      eligibleRoles: ["STUDENT", "FACULTY", "ADMIN"] as UserRole[],
      totalQuantity: 1,
      availableQuantity: 1,
      isArchived: false,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const copies: any[] = [
    {
      id: "rcp_tripod_1",
      resourceId: "res_tripod",
      copyCode: "TRIPOD-001",
      status: "AVAILABLE" as ResourceCopyStatus,
      condition: "Good",
      notes: null,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const transactions: any[] = [];
  const auditLogs: any[] = [];

  const attachTxIncludes = (t: any, include: any = {}) => {
    const resObj = resources.find((r) => r.id === t.resourceId)!;
    const catObj = categories.find((c) => c.id === resObj.categoryId);
    const copyObj = t.resourceCopyId
      ? copies.find((c) => c.id === t.resourceCopyId) ?? null
      : null;
    const borrowerObj = users.find((u) => u.id === t.borrowerId);
    return {
      ...t,
      resource: { ...resObj, category: catObj },
      resourceCopy: copyObj,
      ...(include.borrower ? { borrower: borrowerObj } : {}),
      ...(include.auditLogs
        ? {
            auditLogs: auditLogs
              .filter((a) => a.transactionId === t.id)
              .map((a) => ({
                ...a,
                actor: users.find((u) => u.id === a.actorId) ?? null,
              })),
          }
        : {}),
    };
  };

  const db: any = {
    $transaction: async (fn: (tx: any) => Promise<any>) => fn(db),
    user: {
      findUnique: async ({ where }: any) =>
        users.find((u) => (where.id && u.id === where.id) || (where.email && u.email === where.email)) ?? null,
    },
    resourceCategory: {
      count: async () => categories.length,
      findMany: async () =>
        categories.map((c) => ({
          ...c,
          _count: {
            resources: resources.filter((r) => r.categoryId === c.id).length,
          },
        })),
      findFirst: async ({ where }: any) =>
        categories.find(
          (c) =>
            where?.OR?.some(
              (cond: any) => cond.name === c.name || cond.slug === c.slug
            ) ?? false
        ) ?? null,
      findUnique: async ({ where }: any) =>
        categories.find((c) => c.id === where.id) ?? null,
      create: async ({ data }: any) => {
        const created = {
          id: `rcat_${categories.length + 1}`,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        categories.push(created);
        return created;
      },
      upsert: async ({ where, create }: any) => {
        const ex = categories.find((c) => c.slug === where.slug);
        if (ex) return ex;
        const created = {
          id: `rcat_${categories.length + 1}`,
          ...create,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        categories.push(created);
        return created;
      },
    },
    resource: {
      findMany: async ({ where }: any = {}) =>
        resources
          .filter((r) => {
            if (where?.isArchived !== undefined && r.isArchived !== where.isArchived) return false;
            if (where?.categoryId && r.categoryId !== where.categoryId) return false;
            if (where?.availableQuantity?.gt !== undefined && r.availableQuantity <= where.availableQuantity.gt) return false;
            if (where?.isFree !== undefined && r.isFree !== where.isFree) return false;
            if (where?.depositRequired !== undefined && r.depositRequired !== where.depositRequired) return false;
            return true;
          })
          .map((r) => ({
            ...r,
            category: categories.find((c) => c.id === r.categoryId),
          })),
      findUnique: async ({ where, include }: any) => {
        const r = resources.find((item) => item.id === where.id);
        if (!r) return null;
        return {
          ...r,
          category: categories.find((c) => c.id === r.categoryId),
          ...(include?.copies
            ? { copies: copies.filter((c) => c.resourceId === r.id) }
            : {}),
        };
      },
      create: async ({ data }: any) => {
        const created = {
          id: `res_${resources.length + 1}`,
          ...data,
          isArchived: data.isArchived ?? false,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        resources.push(created);
        return {
          ...created,
          category: categories.find((c) => c.id === created.categoryId),
        };
      },
      update: async ({ where, data }: any) => {
        const r = resources.find((item) => item.id === where.id)!;
        Object.assign(r, data, { updatedAt: new Date() });
        return {
          ...r,
          category: categories.find((c) => c.id === r.categoryId),
        };
      },
    },
    resourceCopy: {
      count: async ({ where }: any = {}) =>
        copies.filter(
          (c) =>
            (!where?.resourceId || c.resourceId === where.resourceId) &&
            (!where?.status || c.status === where.status)
        ).length,
      findMany: async ({ where }: any = {}) =>
        copies
          .filter((c) => !where?.resourceId || c.resourceId === where.resourceId)
          .map((c) => {
            const resObj = resources.find((r) => r.id === c.resourceId)!;
            return {
              ...c,
              resource: {
                ...resObj,
                category: categories.find((cat) => cat.id === resObj.categoryId),
              },
              transactions: transactions
                .filter(
                  (t) =>
                    t.resourceCopyId === c.id &&
                    t.status === "ISSUED" &&
                    t.returnedAt === null
                )
                .map((t) => ({
                  ...t,
                  borrower: users.find((u) => u.id === t.borrowerId),
                })),
            };
          }),
      findFirst: async ({ where }: any) =>
        copies.find(
          (c) =>
            (!where?.id || c.id === where.id) &&
            (!where?.resourceId || c.resourceId === where.resourceId) &&
            (!where?.status || c.status === where.status)
        ) ?? null,
      findUnique: async ({ where, include }: any) => {
        const c = copies.find(
          (item) =>
            (where.id && item.id === where.id) ||
            (where.copyCode && item.copyCode === where.copyCode)
        );
        if (!c) return null;
        return {
          ...c,
          ...(include?.resource
            ? { resource: resources.find((r) => r.id === c.resourceId) }
            : {}),
        };
      },
      create: async ({ data }: any) => {
        const created = {
          id: `rcp_${copies.length + 1}`,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        copies.push(created);
        return created;
      },
      update: async ({ where, data }: any) => {
        const c = copies.find((item) => item.id === where.id)!;
        Object.assign(c, data, { updatedAt: new Date() });
        return c;
      },
      updateMany: async ({ where, data }: any) => {
        const matched = copies.filter(
          (c) => c.id === where.id && (!where.status || c.status === where.status)
        );
        matched.forEach((c) => Object.assign(c, data, { updatedAt: new Date() }));
        return { count: matched.length };
      },
    },
    resourceBorrowTransaction: {
      findMany: async ({ where, include }: any = {}) =>
        transactions
          .filter(
            (t) =>
              (!where?.borrowerId || t.borrowerId === where.borrowerId) &&
              (!where?.resourceId || t.resourceId === where.resourceId) &&
              (!where?.status || t.status === where.status) &&
              (where?.returnedAt !== null || t.returnedAt === null)
          )
          .map((t) => attachTxIncludes(t, include)),
      findFirst: async ({ where }: any) =>
        transactions.find(
          (t) =>
            (!where?.resourceCopyId || t.resourceCopyId === where.resourceCopyId) &&
            (!where?.status || t.status === where.status) &&
            (where?.returnedAt !== null || t.returnedAt === null)
        ) ?? null,
      findUnique: async ({ where, include }: any) => {
        const t = transactions.find((item) => item.id === where.id);
        return t ? attachTxIncludes(t, include) : null;
      },
      create: async ({ data, include }: any) => {
        const created = {
          id: `rtx_${transactions.length + 1}`,
          requestedAt: new Date(),
          approvedAt: null,
          issuedAt: null,
          dueAt: null,
          returnedAt: null,
          returnCondition: null,
          notes: null,
          resourceCopyId: null,
          depositAmount: 0,
          depositStatus: "NOT_REQUIRED",
          borrowingFeeAmount: 0,
          penaltyAmount: 0,
          damageAmount: 0,
          chargeStatus: "NOT_APPLICABLE",
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        transactions.push(created);
        return attachTxIncludes(created, include);
      },
      update: async ({ where, data, include }: any) => {
        const t = transactions.find((item) => item.id === where.id)!;
        Object.assign(t, data, { updatedAt: new Date() });
        return attachTxIncludes(t, include);
      },
      updateMany: async ({ where, data }: any) => {
        const matched = transactions.filter(
          (t) =>
            t.id === where.id &&
            (!where.status || t.status === where.status) &&
            (where.returnedAt !== null || t.returnedAt === null)
        );
        matched.forEach((t) => Object.assign(t, data, { updatedAt: new Date() }));
        return { count: matched.length };
      },
    },
    resourceAuditLog: {
      create: async ({ data }: any) => {
        const created = {
          id: `ral_${auditLogs.length + 1}`,
          ...data,
          createdAt: new Date(),
        };
        auditLogs.push(created);
        return created;
      },
    },
  };

  return db as unknown as PrismaClient;
}

describe("Beyond Books — Resource & Equipment Borrowing System", () => {
  let app: Express;
  let adminToken = "";
  let studentToken = "";
  let facultyToken = "";

  before(async () => {
    const [adminHash, studentHash, facultyHash] = await Promise.all([
      bcrypt.hash("AdminPass123!", 10),
      bcrypt.hash("StudentPass123!", 10),
      bcrypt.hash("FacultyPass123!", 10),
    ]);
    const db = createBeyondBooksTestDb(adminHash, studentHash, facultyHash);
    const auth = new AuthService(db);
    const beyondBooks = new BeyondBooksService(db);

    app = createApp({ db, auth, beyondBooks });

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

  it("computes due-soon and overdue statuses accurately on the backend", () => {
    const now = new Date("2026-12-10T10:00:00Z");
    const dueSoon = formatRemainingTime(
      new Date("2026-12-10T12:00:00Z"),
      "ISSUED",
      4,
      now
    );
    assert.equal(dueSoon.computedStatus, "DUE_SOON");
    assert.equal(dueSoon.isDueSoon, true);
    assert.equal(dueSoon.isOverdue, false);

    const overdue = formatRemainingTime(
      new Date("2026-12-10T07:00:00Z"),
      "ISSUED",
      4,
      now
    );
    assert.equal(overdue.computedStatus, "OVERDUE");
    assert.equal(overdue.isOverdue, true);
    assert.match(overdue.remainingLabel ?? "", /Overdue by 3h/);
  });

  it("allows visitors to explore resources while blocking borrowing and private records", async () => {
    const catRes = await invokeApp(app, "GET", "/api/beyond-books/categories");
    assert.equal(catRes.status, 200);
    assert.ok(catRes.json().data.categories.length >= 2);

    const resList = await invokeApp(app, "GET", "/api/beyond-books/resources");
    assert.equal(resList.status, 200);
    assert.equal(resList.json().data.resources[0].name, "Tripod");

    const unauthBorrow = await invokeApp(
      app,
      "POST",
      "/api/beyond-books/resources/res_tripod/borrow",
      { body: {} }
    );
    assert.equal(unauthBorrow.status, 401);

    const unauthMine = await invokeApp(app, "GET", "/api/beyond-books/my-transactions");
    assert.equal(unauthMine.status, 401);

    const studentAdminRes = await invokeApp(
      app,
      "GET",
      "/api/beyond-books/admin/analytics",
      { headers: { Authorization: `Bearer ${studentToken}` } }
    );
    assert.equal(studentAdminRes.status, 403);
  });

  it("prevents concurrent double-borrowing on the last available resource copy and keeps privacy intact", async () => {
    // Student & Faculty simultaneously borrow the single available Tripod copy
    const [stuTry, facTry] = await Promise.all([
      invokeApp(app, "POST", "/api/beyond-books/resources/res_tripod/borrow", {
        headers: { Authorization: `Bearer ${studentToken}` },
        body: { notes: "Lab shoot" },
      }),
      invokeApp(app, "POST", "/api/beyond-books/resources/res_tripod/borrow", {
        headers: { Authorization: `Bearer ${facultyToken}` },
        body: { notes: "Lecture capture" },
      }),
    ]);

    const statuses = [stuTry.status, facTry.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);

    const winnerTxId =
      stuTry.status === 201
        ? stuTry.json().data.transaction.id
        : facTry.json().data.transaction.id;
    const winnerToken = stuTry.status === 201 ? studentToken : facultyToken;
    const loserToken = stuTry.status === 201 ? facultyToken : studentToken;

    // Loser sees 0 transactions on their private history
    const loserMine = await invokeApp(app, "GET", "/api/beyond-books/my-transactions", {
      headers: { Authorization: `Bearer ${loserToken}` },
    });
    assert.equal(loserMine.json().data.transactions.length, 0);

    // Winner sees active ISSUED transaction & availableQuantity is now 0
    const winnerMine = await invokeApp(app, "GET", "/api/beyond-books/my-transactions", {
      headers: { Authorization: `Bearer ${winnerToken}` },
    });
    assert.equal(winnerMine.json().data.transactions.length, 1);
    assert.equal(winnerMine.json().data.transactions[0].status, "ISSUED");

    const detailAfter = await invokeApp(
      app,
      "GET",
      "/api/beyond-books/resources/res_tripod"
    );
    assert.equal(detailAfter.json().data.resource.availableQuantity, 0);

    // Admin records return and restores availableQuantity to 1
    const retRes = await invokeApp(
      app,
      "POST",
      `/api/beyond-books/admin/transactions/${winnerTxId}/return`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { returnCondition: "Good", copyStatusAfterReturn: "AVAILABLE" },
      }
    );
    assert.equal(retRes.status, 200);
    assert.equal(retRes.json().data.counts.availableQuantity, 1);
  });

  it("supports Admin resource creation, approval workflow, deposit refund tracking, and independent resource analytics", async () => {
    const createRes = await invokeApp(app, "POST", "/api/beyond-books/admin/resources", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        name: "4K Projector",
        categoryId: "rcat_2",
        description: "High-lumen lecture hall projector.",
        isFree: true,
        depositRequired: true,
        refundableDeposit: 500,
        latePenaltyPerHour: 25,
        damageCharge: 200,
        durationHours: 12,
        requiresApproval: true,
        eligibleRoles: ["FACULTY", "ADMIN"],
        initialCopiesCount: 2,
      },
    });
    assert.equal(createRes.status, 201);
    const projectorId = createRes.json().data.resource.id;
    assert.equal(createRes.json().data.resource.totalQuantity, 2);

    // Student is NOT eligible for Faculty-only projector
    const stuDenied = await invokeApp(
      app,
      "POST",
      `/api/beyond-books/resources/${projectorId}/borrow`,
      { headers: { Authorization: `Bearer ${studentToken}` }, body: {} }
    );
    assert.equal(stuDenied.status, 403);

    // Faculty submits approval request
    const reqRes = await invokeApp(
      app,
      "POST",
      `/api/beyond-books/resources/${projectorId}/borrow`,
      { headers: { Authorization: `Bearer ${facultyToken}` }, body: {} }
    );
    assert.equal(reqRes.status, 201);
    const txId = reqRes.json().data.transaction.id;
    assert.equal(reqRes.json().data.transaction.status, "REQUESTED");
    assert.equal(reqRes.json().data.transaction.depositStatus, "PENDING");

    // Admin approves & issues -> deposit HELD
    const appRes = await invokeApp(
      app,
      "POST",
      `/api/beyond-books/admin/transactions/${txId}/approve`,
      { headers: { Authorization: `Bearer ${adminToken}` }, body: {} }
    );
    assert.equal(appRes.json().data.transaction.status, "APPROVED");

    const issRes = await invokeApp(
      app,
      "POST",
      `/api/beyond-books/admin/transactions/${txId}/issue`,
      { headers: { Authorization: `Bearer ${adminToken}` }, body: {} }
    );
    assert.equal(issRes.json().data.transaction.status, "ISSUED");
    assert.equal(issRes.json().data.transaction.depositStatus, "HELD");
    assert.equal(issRes.json().data.counts.availableQuantity, 1);

    // Admin records return -> REFUND_PENDING, then explicitly marks REFUNDED
    const retProj = await invokeApp(
      app,
      "POST",
      `/api/beyond-books/admin/transactions/${txId}/return`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { returnCondition: "Excellent", copyStatusAfterReturn: "AVAILABLE" },
      }
    );
    assert.equal(retProj.json().data.transaction.depositStatus, "REFUND_PENDING");

    const refundRes = await invokeApp(
      app,
      "PATCH",
      `/api/beyond-books/admin/transactions/${txId}/financials`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { depositStatus: "REFUNDED" },
      }
    );
    assert.equal(refundRes.json().data.transaction.depositStatus, "REFUNDED");

    // Admin Beyond Books analytics reflects independent totals accurately
    const anaRes = await invokeApp(app, "GET", "/api/beyond-books/admin/analytics", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(anaRes.status, 200);
    assert.equal(anaRes.json().data.summary.totalResourceTypes, 2);
    assert.equal(anaRes.json().data.summary.totalCopies, 3);
    assert.equal(anaRes.json().data.summary.returnedTransactions, 2);
  });
});
