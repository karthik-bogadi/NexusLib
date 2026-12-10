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
import { LocatorService } from "../src/services/locatorService.js";
import { NexoraService } from "../src/services/nexoraService.js";
import type { BookRecord } from "../src/types/book.js";

async function invokeApp(
  app: Express,
  method: string,
  urlPath: string,
  options: { headers?: Record<string, string>; body?: unknown } = {}
): Promise<{ status: number; json: () => any }> {
  const reqSocket = new PassThrough();
  const resSocket = new PassThrough();
  resSocket.resume();

  const req = new IncomingMessage(reqSocket as never);
  req.method = method.toUpperCase();
  req.url = urlPath;
  req.headers = {
    host: "library.campus.edu",
    ...(options.headers
      ? Object.fromEntries(
          Object.entries(options.headers).map(([k, v]) => [k.toLowerCase(), v])
        )
      : {}),
  };

  if (options.body !== undefined) {
    const raw = JSON.stringify(options.body);
    req.headers["content-type"] = "application/json";
    req.headers["content-length"] = Buffer.byteLength(raw).toString();
    req.push(raw);
  }
  req.push(null);

  const res = new ServerResponse(req);
  res.assignSocket(resSocket as never);

  const chunks: Buffer[] = [];
  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);

  res.write = ((chunk: unknown, ...rest: unknown[]) => {
    if (chunk) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }
    return (origWrite as (...a: unknown[]) => boolean)(chunk, ...rest);
  }) as typeof res.write;

  return new Promise((resolve) => {
    res.end = ((chunk?: unknown, ...rest: unknown[]) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      const result = (origEnd as (...a: unknown[]) => ServerResponse)(
        chunk,
        ...rest
      );
      const rawText = Buffer.concat(chunks).toString("utf8");
      resolve({
        status: res.statusCode,
        json: () => JSON.parse(rawText || "{}"),
      });
      return result;
    }) as typeof res.end;

    app(req as never, res as never);
  });
}

function createLocatorTestDb(
  adminHash: string,
  studentHash: string,
  facultyHash: string
): PrismaClient {
  let idSeq = 100;
  const nextId = (prefix: string) => `${prefix}_${++idSeq}`;

  const books: BookRecord[] = [
    {
      id: "bk_py",
      title: "Python Crash Course",
      author: "Eric Matthes",
      isbn: "9781718502703",
      description: "Hands-on project-based Python introduction.",
      category: "Programming Languages",
      subjects: ["Python", "Programming"],
      keywords: ["python", "programming"],
      level: "beginner",
      publisher: "No Starch Press",
      publishedYear: 2023,
      edition: "3rd Edition",
      coverImageUrl: null,
      shelfLocation: "PRG-A01-01",
      totalCopies: 2,
      availableCopies: 1,
      isSample: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: "bk_dsa",
      title: "Introduction to Algorithms",
      author: "Thomas H. Cormen",
      isbn: "9780262046305",
      description: "Comprehensive algorithms textbook.",
      category: "Algorithms & Data Structures",
      subjects: ["Algorithms", "Data Structures"],
      keywords: ["algorithms", "dsa"],
      level: "reference",
      publisher: "MIT Press",
      publishedYear: 2022,
      edition: "4th Edition",
      coverImageUrl: null,
      shelfLocation: null,
      totalCopies: 1,
      availableCopies: 1,
      isSample: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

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
      name: "Priya Student",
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
      name: "Prof. Rao",
      email: "faculty@nexuslib.local",
      passwordHash: facultyHash,
      role: "FACULTY" as UserRole,
      memberId: "FAC-1",
      department: "CS",
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  const copies: Array<{
    id: string;
    bookId: string;
    copyCode: string;
    qrToken: string;
    status: CopyStatus;
    condition: string | null;
    notes: string | null;
    createdAt: Date;
    updatedAt: Date;
  }> = [
    {
      id: "cp_py_1",
      bookId: "bk_py",
      copyCode: "PY-001",
      qrToken: "nxqr_LocCopyPy001Token1234",
      status: "AVAILABLE",
      condition: "New",
      notes: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: "cp_py_2",
      bookId: "bk_py",
      copyCode: "PY-002",
      qrToken: "nxqr_LocCopyPy002Token1234",
      status: "BORROWED",
      condition: "Good",
      notes: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: "cp_dsa_1",
      bookId: "bk_dsa",
      copyCode: "DSA-001",
      qrToken: "nxqr_LocCopyDsa001Token123",
      status: "AVAILABLE",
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
  }> = [
    {
      id: "tx_py_2",
      bookCopyId: "cp_py_2",
      borrowerId: "u_student",
      issuedById: null,
      returnedById: null,
      status: "ACTIVE",
      issuedAt: new Date(),
      dueDate: new Date(Date.now() + 7 * 86400_000),
      returnedAt: null,
      notes: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  const buildings: any[] = [];
  const floors: any[] = [];
  const sections: any[] = [];
  const racks: any[] = [];
  const shelves: any[] = [];
  const slots: any[] = [];
  const histories: any[] = [];
  const policies = [
    { role: "STUDENT" as UserRole, loanDurationDays: 14, maxActiveLoans: 5, updatedAt: new Date() },
    { role: "FACULTY" as UserRole, loanDurationDays: 30, maxActiveLoans: null, updatedAt: new Date() },
  ];

  function hydrateSlot(sl: any) {
    const sh = shelves.find((x) => x.id === sl.shelfId)!;
    const rk = racks.find((x) => x.id === sh.rackId)!;
    const sec = sections.find((x) => x.id === rk.sectionId)!;
    const fl = floors.find((x) => x.id === sec.floorId)!;
    const b = buildings.find((x) => x.id === fl.buildingId)!;
    const cp = sl.bookCopyId ? copies.find((x) => x.id === sl.bookCopyId) ?? null : null;
    const bk = cp ? books.find((x) => x.id === cp.bookId) ?? null : null;

    return {
      ...sl,
      bookCopy: cp ? { ...cp, book: bk } : null,
      shelf: {
        ...sh,
        rack: {
          ...rk,
          section: {
            ...sec,
            floor: {
              ...fl,
              building: b,
            },
          },
        },
      },
    };
  }

  const db: any = {
    $transaction: async (fn: (tx: any) => Promise<unknown>) => fn(db),
    user: {
      findUnique: async ({ where }: any) => {
        if (where.id) return users.find((u) => u.id === where.id) ?? null;
        if (where.email) return users.find((u) => u.email === where.email) ?? null;
        return null;
      },
      findMany: async () => [...users],
    },
    circulationPolicy: {
      findUnique: async ({ where }: any) =>
        policies.find((p) => p.role === where.role) ?? null,
    },
    book: {
      count: async () => books.length,
      findUnique: async ({ where, include }: any) => {
        const b = books.find((x) => x.id === where.id) ?? null;
        if (!b) return null;
        if (include?.copies) {
          return {
            ...b,
            copies: copies
              .filter((c) => c.bookId === b.id)
              .map((c) => {
                const sl = slots.find((s) => s.bookCopyId === c.id);
                return {
                  ...c,
                  shelfSlot: sl ? hydrateSlot(sl) : null,
                };
              }),
          };
        }
        return b;
      },
      findMany: async ({ where, distinct }: any = {}) => {
        let out = [...books];
        if (where?.totalCopies?.gt !== undefined) {
          out = out.filter((b) => b.totalCopies > where.totalCopies.gt);
        }
        if (where?.AND) {
          // Basic title/category search for Nexora resolveTargetBook
          const textConds = where.AND.find((c: any) => Array.isArray(c?.OR))?.OR;
          if (textConds) {
            const terms = textConds
              .map((t: any) => t.title?.contains || t.author?.contains)
              .filter(Boolean);
            if (terms.length > 0) {
              out = out.filter((b) =>
                terms.some((term: string) =>
                  b.title.toLowerCase().includes(term.toLowerCase()) ||
                  b.author.toLowerCase().includes(term.toLowerCase())
                )
              );
            }
          }
        }
        if (distinct?.includes("category")) {
          const seen = new Set<string>();
          out = out.filter((b) => {
            if (seen.has(b.category)) return false;
            seen.add(b.category);
            return true;
          });
        }
        return out.map((b) => ({
          ...b,
          copies: copies
            .filter((c) => c.bookId === b.id)
            .map((c) => {
              const sl = slots.find((s) => s.bookCopyId === c.id);
              return { ...c, shelfSlot: sl ? { id: sl.id } : null };
            }),
        }));
      },
      update: async ({ where, data }: any) => {
        const idx = books.findIndex((b) => b.id === where.id);
        Object.assign(books[idx], data, { updatedAt: new Date() });
        return books[idx];
      },
    },
    bookCopy: {
      count: async ({ where }: any = {}) => {
        if (where?.shelfSlot?.is === null) {
          return copies.filter((c) => !slots.some((s) => s.bookCopyId === c.id)).length;
        }
        return copies.filter(
          (c) =>
            (!where?.bookId || c.bookId === where.bookId) &&
            (!where?.status || c.status === where.status)
        ).length;
      },
      findUnique: async ({ where, include }: any) => {
        const c = where.id
          ? copies.find((x) => x.id === where.id)
          : copies.find((x) => x.qrToken === where.qrToken);
        if (!c) return null;
        const bk = books.find((b) => b.id === c.bookId)!;
        const sl = slots.find((s) => s.bookCopyId === c.id);
        const activeTxs = transactions
          .filter((t) => t.bookCopyId === c.id && t.returnedAt === null)
          .map((t) => ({
            ...t,
            borrower: users.find((u) => u.id === t.borrowerId)!,
          }));
        return {
          ...c,
          book: bk,
          shelfSlot: sl && include?.shelfSlot ? hydrateSlot(sl) : null,
          transactions: activeTxs,
        };
      },
      findMany: async ({ where }: any = {}) => {
        let out = [...copies];
        if (where?.shelfSlot?.is === null) {
          out = out.filter((c) => !slots.some((s) => s.bookCopyId === c.id));
        }
        if (where?.bookId) out = out.filter((c) => c.bookId === where.bookId);
        if (where?.status) out = out.filter((c) => c.status === where.status);
        return out.map((c) => {
          const bk = books.find((b) => b.id === c.bookId)!;
          const sl = slots.find((s) => s.bookCopyId === c.id);
          return {
            ...c,
            book: bk,
            shelfSlot: sl ? hydrateSlot(sl) : null,
            transactions: [],
          };
        });
      },
      update: async ({ where, data }: any) => {
        const idx = copies.findIndex((c) => c.id === where.id);
        Object.assign(copies[idx], data, { updatedAt: new Date() });
        return copies[idx];
      },
    },
    borrowTransaction: {
      findFirst: async ({ where }: any) =>
        transactions.find(
          (t) =>
            (!where.bookCopyId || t.bookCopyId === where.bookCopyId) &&
            (where.returnedAt === null ? t.returnedAt === null : true)
        ) ?? null,
    },
    libraryBuilding: {
      count: async () => buildings.length,
      findUnique: async ({ where }: any) =>
        buildings.find((b) => b.id === where.id) ?? null,
      create: async ({ data }: any) => {
        if (buildings.some((b) => b.code === data.code || b.name === data.name)) {
          const err: any = new Error("Unique constraint failed");
          err.code = "P2002";
          throw err;
        }
        const row = {
          id: nextId("bld"),
          description: null,
          entranceLabel: null,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        buildings.push(row);
        return row;
      },
      findMany: async ({ include }: any = {}) =>
        buildings.map((b) => ({
          ...b,
          floors: include?.floors
            ? floors
                .filter((fl) => fl.buildingId === b.id)
                .map((fl) => ({
                  ...fl,
                  sections: include.floors.include?.sections
                    ? sections
                        .filter((sec) => sec.floorId === fl.id)
                        .map((sec) => ({
                          ...sec,
                          racks: racks
                            .filter((rk) => rk.sectionId === sec.id)
                            .map((rk) => ({
                              ...rk,
                              shelves: shelves
                                .filter((sh) => sh.rackId === rk.id)
                                .map((sh) => ({
                                  ...sh,
                                  slots: slots
                                    .filter((sl) => sl.shelfId === sh.id)
                                    .sort((a, b) => a.slotNumber - b.slotNumber)
                                    .map((sl) => {
                                      const cp = sl.bookCopyId
                                        ? copies.find((c) => c.id === sl.bookCopyId) ?? null
                                        : null;
                                      const bk = cp
                                        ? books.find((x) => x.id === cp.bookId) ?? null
                                        : null;
                                      return {
                                        ...sl,
                                        bookCopy: cp ? { ...cp, book: bk } : null,
                                      };
                                    }),
                                })),
                            })),
                        }))
                    : undefined,
                }))
            : undefined,
        })),
    },
    libraryFloor: {
      findUnique: async ({ where }: any) =>
        floors.find((f) => f.id === where.id) ?? null,
      create: async ({ data }: any) => {
        const row = {
          id: nextId("flr"),
          levelLabel: null,
          mapWidth: 100,
          mapHeight: 100,
          entranceX: null,
          entranceY: null,
          routeNotes: null,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        floors.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const idx = floors.findIndex((f) => f.id === where.id);
        Object.assign(floors[idx], data, { updatedAt: new Date() });
        return floors[idx];
      },
      findMany: async ({ where }: any = {}) =>
        floors
          .filter((fl) => !where?.id?.in || where.id.in.includes(fl.id))
          .map((fl) => ({
            ...fl,
            building: buildings.find((b) => b.id === fl.buildingId)!,
            sections: sections
              .filter((sec) => sec.floorId === fl.id)
              .map((sec) => ({
                ...sec,
                racks: racks
                  .filter((rk) => rk.sectionId === sec.id)
                  .map((rk) => ({
                    ...rk,
                    shelves: shelves
                      .filter((sh) => sh.rackId === rk.id)
                      .map((sh) => ({
                        ...sh,
                        slots: slots
                          .filter((sl) => sl.shelfId === sh.id && sl.isActive)
                          .map((sl) => ({
                            ...sl,
                            bookCopy: sl.bookCopyId
                              ? copies.find((c) => c.id === sl.bookCopyId) ?? null
                              : null,
                          })),
                      })),
                  })),
              })),
          })),
    },
    librarySection: {
      findUnique: async ({ where }: any) => {
        const sec = sections.find((s) => s.id === where.id);
        if (!sec) return null;
        return { ...sec, floor: floors.find((f) => f.id === sec.floorId)! };
      },
      create: async ({ data }: any) => {
        const row = {
          id: nextId("sec"),
          categoryName: null,
          colorHex: null,
          x: null,
          y: null,
          width: null,
          height: null,
          description: null,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        sections.push(row);
        return row;
      },
    },
    libraryRack: {
      findUnique: async ({ where }: any) => {
        const rk = racks.find((r) => r.id === where.id);
        if (!rk) return null;
        const sec = sections.find((s) => s.id === rk.sectionId)!;
        const fl = floors.find((f) => f.id === sec.floorId)!;
        return { ...rk, section: { ...sec, floor: fl } };
      },
      create: async ({ data }: any) => {
        const row = {
          id: nextId("rk"),
          aisleLabel: null,
          mapX: null,
          mapY: null,
          mapWidth: null,
          mapHeight: null,
          orientation: "horizontal",
          displayOrder: 1,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        racks.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const idx = racks.findIndex((r) => r.id === where.id);
        Object.assign(racks[idx], data, { updatedAt: new Date() });
        return racks[idx];
      },
      findMany: async () =>
        racks.map((rk) => {
          const sec = sections.find((s) => s.id === rk.sectionId)!;
          const fl = floors.find((f) => f.id === sec.floorId)!;
          const b = buildings.find((x) => x.id === fl.buildingId)!;
          return {
            ...rk,
            section: { ...sec, floor: { ...fl, building: b } },
            shelves: shelves
              .filter((sh) => sh.rackId === rk.id)
              .map((sh) => ({
                ...sh,
                slots: slots
                  .filter((sl) => sl.shelfId === sh.id && sl.isActive)
                  .map((sl) => ({
                    ...sl,
                    bookCopy: sl.bookCopyId
                      ? copies.find((c) => c.id === sl.bookCopyId) ?? null
                      : null,
                  })),
              })),
          };
        }),
    },
    libraryShelf: {
      findUnique: async ({ where }: any) => {
        const sh = where.id
          ? shelves.find((s) => s.id === where.id)
          : shelves.find((s) => s.qrToken === where.qrToken);
        if (!sh) return null;
        const rk = racks.find((r) => r.id === sh.rackId)!;
        const sec = sections.find((s) => s.id === rk.sectionId)!;
        const fl = floors.find((f) => f.id === sec.floorId)!;
        const b = buildings.find((x) => x.id === fl.buildingId)!;
        return {
          ...sh,
          rack: { ...rk, section: { ...sec, floor: { ...fl, building: b } } },
          slots: slots
            .filter((sl) => sl.shelfId === sh.id)
            .sort((a, b) => a.slotNumber - b.slotNumber)
            .map((sl) => {
              const cp = sl.bookCopyId
                ? copies.find((c) => c.id === sl.bookCopyId) ?? null
                : null;
              const bk = cp ? books.find((x) => x.id === cp.bookId) ?? null : null;
              return { ...sl, bookCopy: cp ? { ...cp, book: bk } : null };
            }),
        };
      },
      findUniqueOrThrow: async ({ where }: any) => {
        const res = await db.libraryShelf.findUnique({ where });
        if (!res) throw new Error("Not found");
        return res;
      },
      create: async ({ data }: any) => {
        const row = {
          id: nextId("shf"),
          levelNumber: 1,
          categoryName: null,
          capacity: 12,
          displayOrder: 1,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        shelves.push(row);
        return row;
      },
      findMany: async () =>
        shelves.map((sh) => {
          const rk = racks.find((r) => r.id === sh.rackId)!;
          const sec = sections.find((s) => s.id === rk.sectionId)!;
          const fl = floors.find((f) => f.id === sec.floorId)!;
          const b = buildings.find((x) => x.id === fl.buildingId)!;
          return {
            ...sh,
            rack: { ...rk, section: { ...sec, floor: { ...fl, building: b } } },
            slots: slots
              .filter((sl) => sl.shelfId === sh.id && sl.isActive)
              .sort((a, b) => a.slotNumber - b.slotNumber)
              .map((sl) => {
                const cp = sl.bookCopyId
                  ? copies.find((c) => c.id === sl.bookCopyId) ?? null
                  : null;
                const bk = cp ? books.find((x) => x.id === cp.bookId) ?? null : null;
                return { ...sl, bookCopy: cp ? { ...cp, book: bk } : null };
              }),
          };
        }),
    },
    shelfSlot: {
      findUnique: async ({ where }: any) => {
        const sl = slots.find((s) => s.id === where.id);
        return sl ? hydrateSlot(sl) : null;
      },
      create: async ({ data }: any) => {
        if (slots.some((s) => s.shelfId === data.shelfId && s.slotNumber === data.slotNumber)) {
          const err: any = new Error("Unique constraint failed");
          err.code = "P2002";
          throw err;
        }
        const row = {
          id: nextId("slt"),
          bookCopyId: null,
          isActive: true,
          notes: null,
          assignedAt: null,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        slots.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const idx = slots.findIndex((s) => s.id === where.id);
        Object.assign(slots[idx], data, { updatedAt: new Date() });
        return hydrateSlot(slots[idx]);
      },
    },
    bookCopyLocationHistory: {
      create: async ({ data }: any) => {
        const row = {
          id: nextId("hist"),
          createdAt: new Date(),
          ...data,
        };
        histories.unshift(row);
        return row;
      },
      findMany: async () =>
        histories.map((h) => {
          const cp = copies.find((c) => c.id === h.bookCopyId)!;
          const bk = books.find((b) => b.id === cp.bookId)!;
          const actor = h.performedById
            ? users.find((u) => u.id === h.performedById) ?? null
            : null;
          return {
            ...h,
            bookCopy: { id: cp.id, copyCode: cp.copyCode, book: { title: bk.title } },
            performedBy: actor,
          };
        }),
    },
  };

  return db as unknown as PrismaClient;
}

describe("Smart Book Locator, Digital Library Shelf & QR Navigation", () => {
  let app: Express;
  let adminToken = "";
  let studentToken = "";
  let facultyToken = "";
  let shelfIdA03 = "";
  let shelfQrTokenA03 = "";
  let slot1Id = "";
  let slot2Id = "";
  let slot3Id = "";
  let floorId = "";
  let rackA03Id = "";

  before(async () => {
    const [adminHash, studentHash, facultyHash] = await Promise.all([
      bcrypt.hash("AdminPass123!", 10),
      bcrypt.hash("StudentPass123!", 10),
      bcrypt.hash("FacultyPass123!", 10),
    ]);
    const db = createLocatorTestDb(adminHash, studentHash, facultyHash);
    const locator = new LocatorService(db);
    const books = new BookService(db);
    const copies = new CopyService(db);
    const circulation = new CirculationService(db);
    const admin = new AdminService(db);
    const auth = new AuthService(db);
    const discovery = new DiscoveryService({ books });
    const nexora = new NexoraService({
      books,
      discovery,
      copies,
      circulation,
      admin,
      locator,
      groqJsonFn: async () => {
        throw new GroqUnavailableError("Offline deterministic test");
      },
    });

    app = createApp({
      db,
      books,
      discovery,
      copies,
      circulation,
      admin,
      auth,
      locator,
      nexora,
    });

    const loginAdmin = await invokeApp(app, "POST", "/api/auth/login", {
      body: { email: "admin@nexuslib.local", password: "AdminPass123!" },
    });
    adminToken = loginAdmin.json().data.token;

    const loginStudent = await invokeApp(app, "POST", "/api/auth/login", {
      body: { email: "student@nexuslib.local", password: "StudentPass123!" },
    });
    studentToken = loginStudent.json().data.token;

    const loginFaculty = await invokeApp(app, "POST", "/api/auth/login", {
      body: { email: "faculty@nexuslib.local", password: "FacultyPass123!" },
    });
    facultyToken = loginFaculty.json().data.token;
  });

  it("enforces Admin-only authorization on structure & location management endpoints", async () => {
    const visitorCreate = await invokeApp(app, "POST", "/api/locations/admin/buildings", {
      body: { code: "MAIN", name: "Main Library" },
    });
    assert.equal(visitorCreate.status, 401);

    const studentCreate = await invokeApp(app, "POST", "/api/locations/admin/buildings", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { code: "MAIN", name: "Main Library" },
    });
    assert.equal(studentCreate.status, 403);

    const facultyAssign = await invokeApp(app, "POST", "/api/locations/admin/assign-copy", {
      headers: { Authorization: `Bearer ${facultyToken}` },
      body: { bookCopyId: "cp_py_1", slotId: "slt_1" },
    });
    assert.equal(facultyAssign.status, 403);
  });

  it("creates Building -> Floor -> Section -> Rack -> Shelf -> Slots, assigns copies, rejects duplicate slots, and retains borrowed copy home slot", async () => {
    const bRes = await invokeApp(app, "POST", "/api/locations/admin/buildings", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { code: "MAIN", name: "Main Library", entranceLabel: "North Entrance" },
    });
    assert.equal(bRes.status, 201);
    const buildingId = bRes.json().data.building.id;

    const flRes = await invokeApp(app, "POST", "/api/locations/admin/floors", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        buildingId,
        code: "GF",
        name: "Ground Floor",
        floorNumber: 0,
        entranceX: 10,
        entranceY: 50,
      },
    });
    assert.equal(flRes.status, 201);
    floorId = flRes.json().data.floor.id;

    const secRes = await invokeApp(app, "POST", "/api/locations/admin/sections", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        floorId,
        code: "PRG",
        name: "Computer Science Section",
        categoryName: "Programming Languages",
      },
    });
    assert.equal(secRes.status, 201);
    const sectionId = secRes.json().data.section.id;

    const rkRes = await invokeApp(app, "POST", "/api/locations/admin/racks", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        sectionId,
        code: "A03",
        name: "Programming Bay A03",
        mapX: 45,
        mapY: 30,
      },
    });
    assert.equal(rkRes.status, 201);
    rackA03Id = rkRes.json().data.rack.id;

    const shRes = await invokeApp(app, "POST", "/api/locations/admin/shelves", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        rackId: rackA03Id,
        code: "01",
        name: "Shelf 01",
        levelNumber: 1,
        capacity: 5,
        initialSlotsCount: 3,
      },
    });
    assert.equal(shRes.status, 201);
    shelfIdA03 = shRes.json().data.shelf.id;
    shelfQrTokenA03 = shRes.json().data.shelf.qrToken;
    assert.ok(shelfQrTokenA03.startsWith("nxsh_"));
    slot1Id = shRes.json().data.shelf.slots[0].id;
    slot2Id = shRes.json().data.shelf.slots[1].id;
    slot3Id = shRes.json().data.shelf.slots[2].id;

    // Assign PY-001 (AVAILABLE) -> Slot 01, PY-002 (BORROWED) -> Slot 02
    const a1 = await invokeApp(app, "POST", "/api/locations/admin/assign-copy", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { bookCopyId: "cp_py_1", slotId: slot1Id },
    });
    assert.equal(a1.status, 200);
    assert.equal(a1.json().data.action, "ASSIGNED");

    const a2 = await invokeApp(app, "POST", "/api/locations/admin/assign-copy", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { bookCopyId: "cp_py_2", slotId: slot2Id },
    });
    assert.equal(a2.status, 200);

    // Reject duplicate slot assignment onto Slot 01
    const dupRes = await invokeApp(app, "POST", "/api/locations/admin/assign-copy", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { bookCopyId: "cp_dsa_1", slotId: slot1Id },
    });
    assert.equal(dupRes.status, 409);

    // Verify book locations: PY-002 retains physical home slot even though BORROWED,
    // and DSA-001 (unassigned) is explicitly reported Location Not Assigned
    const pyLoc = await invokeApp(app, "GET", "/api/locations/books/bk_py");
    assert.equal(pyLoc.status, 200);
    assert.equal(pyLoc.json().data.summary.availableCopies, 1);
    assert.equal(pyLoc.json().data.summary.borrowedCopies, 1);
    const borrowedCopy = pyLoc.json().data.copies.find((c: any) => c.copyCode === "PY-002");
    assert.equal(borrowedCopy.status, "BORROWED");
    assert.equal(borrowedCopy.locationAssigned, true);
    assert.equal(borrowedCopy.location.rackCode, "A03");
    assert.equal(borrowedCopy.directions.routeType, "CONFIGURED_MAP");

    const dsaLoc = await invokeApp(app, "GET", "/api/locations/books/bk_dsa");
    assert.equal(dsaLoc.json().data.copies[0].locationAssigned, false);
    assert.equal(dsaLoc.json().data.copies[0].directions.routeType, "UNASSIGNED");
  });

  it("renders Digital Shelf grouped properly and switches honestly to schematic mode when map coordinates are removed", async () => {
    const shelfRes = await invokeApp(
      app,
      "GET",
      "/api/locations/digital-shelf?category=Programming%20Languages"
    );
    assert.equal(shelfRes.status, 200);
    assert.equal(shelfRes.json().data.shelves.length, 1);
    assert.equal(shelfRes.json().data.shelves[0].rackCode, "A03");
    assert.equal(shelfRes.json().data.summary.unassignedCopiesCount, 1);
    assert.equal(shelfRes.json().data.floorMaps[0].hasConfiguredMapLayout, true);

    // Clear entrance coordinates -> floor map must truthfully report schematic mode
    const patchFloor = await invokeApp(app, "PATCH", `/api/locations/admin/floors/${floorId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { entranceX: null, entranceY: null },
    });
    assert.equal(patchFloor.status, 200);

    const pyLoc = await invokeApp(app, "GET", "/api/locations/books/bk_py");
    assert.equal(pyLoc.json().data.floorMaps[0].hasConfiguredMapLayout, false);
    assert.equal(pyLoc.json().data.copies[0].directions.routeType, "HIERARCHY_ONLY");
  });

  it("separates Shelf QR from Book Copy QR cleanly and blocks Shelf QR from book issue", async () => {
    const shelfQrLookup = await invokeApp(
      app,
      "GET",
      `/api/locations/qr/resolve?code=${encodeURIComponent(shelfQrTokenA03)}`
    );
    assert.equal(shelfQrLookup.status, 200);
    assert.equal(shelfQrLookup.json().data.kind, "SHELF");
    assert.equal(shelfQrLookup.json().data.shelf.rackCode, "A03");

    const copyQrLookup = await invokeApp(
      app,
      "GET",
      `/api/locations/qr/resolve?code=${encodeURIComponent("nxqr_LocCopyPy001Token1234")}`
    );
    assert.equal(copyQrLookup.status, 200);
    assert.equal(copyQrLookup.json().data.kind, "BOOK_COPY");
    assert.equal(copyQrLookup.json().data.bookCopy.copy.copyCode, "PY-001");
    assert.equal(copyQrLookup.json().data.bookCopy.copy.qrToken, undefined);

    // Attempting to borrow using a Shelf QR must fail clearly
    const issueWithShelfQr = await invokeApp(app, "POST", "/api/circulation/issue", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { qrCode: shelfQrTokenA03 },
    });
    assert.equal(issueWithShelfQr.status, 400);
    assert.equal(issueWithShelfQr.json().error.code, "SHELF_QR_NOT_COPY");
  });

  it("supports NEXORA English & Telugu location queries, shelf navigation, and Admin-confirmed slot moves", async () => {
    // Book location query -> opens Smart Book Locator with real copy coordinates
    const wherePy = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Where can I find Python Crash Course?" },
    });
    assert.equal(wherePy.status, 200);
    assert.equal(wherePy.json().data.intent, "locate_book");
    assert.equal(wherePy.json().data.uiAction?.navigation?.view, "locator");
    assert.match(wherePy.json().data.reply, /Rack A03/);

    // Telugu Shelf Navigation -> opens Digital Shelf
    const teShelf = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Digital Shelf తెరవండి." },
    });
    assert.equal(teShelf.json().data.language, "te");
    assert.equal(teShelf.json().data.uiAction?.navigation?.view, "locator");
    assert.equal(teShelf.json().data.uiAction?.navigation?.locatorTab, "shelf");

    // Student blocked from moving physical copies through NEXORA
    const studentMove = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { message: "Move PY-001 to Rack A03 Shelf 01 Slot 03" },
    });
    assert.match(studentMove.json().data.reply, /access denied|administrator/i);

    // Admin proposes moving PY-001 -> Slot 03 -> explicit confirmation required -> moves cleanly!
    const adminProposeMove = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { message: "Move PY-001 to Rack A03 Shelf 01 Slot 03" },
    });
    assert.equal(adminProposeMove.json().data.pendingAction?.type, "MANAGE_LOCATION");

    const confirmMove = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        message: "confirm",
        context: adminProposeMove.json().data.context,
      },
    });
    assert.match(confirmMove.json().data.reply, /Completed/i);

    const verifyMoved = await invokeApp(app, "GET", "/api/locations/books/bk_py");
    const py1After = verifyMoved
      .json()
      .data.copies.find((c: any) => c.copyCode === "PY-001");
    assert.equal(py1After.location.slotNumber, 3);
  });
});
