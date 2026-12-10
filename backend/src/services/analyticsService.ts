import type {
  AnalyticsEvent,
  AnalyticsEventType,
  CopyStatus,
  PrismaClient,
  UserRole,
} from "@prisma/client";
import { prisma as defaultPrisma } from "../lib/prisma.js";
import type {
  AdminAnalyticsPayload,
  AnalyticsEventInput,
  AnalyticsRange,
  BookPopularityItem,
  DemandPressureLevel,
  PublicInsightsPayload,
} from "../types/analytics.js";
import type { BookRecord } from "../types/book.js";
import type { PublicUser } from "../types/auth.js";
import { sanitizeText } from "../utils/validation.js";
import { formatAvailability } from "./recommendationService.js";

export const PRESENCE_THRESHOLD_SECONDS = 180; // 3-minute inactivity window
const CACHE_TTL_MS = 10_000; // Short 10s cache, invalidated on every state-changing operation
const EVENT_DEDUP_WINDOW_MS = 5_000;
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const DEMAND_PRESSURE_FORMULA =
  "Demand Score = (4 × Borrows) + (2 × Detail Views) + (1.5 × Searches). HIGH when score ≥ 8 with ≤ 1 available copy (minimum 2 interactions or 1 borrow).";

export function parseAnalyticsRange(raw: unknown): AnalyticsRange {
  if (
    raw === "today" ||
    raw === "7d" ||
    raw === "30d" ||
    raw === "90d" ||
    raw === "all"
  ) {
    return raw;
  }
  return "30d";
}

export function resolveRangeStart(range: AnalyticsRange, now: Date): Date | null {
  switch (range) {
    case "today": {
      const start = new Date(now);
      start.setHours(0, 0, 0, 0);
      return start;
    }
    case "7d":
      return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    case "30d":
      return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    case "90d":
      return new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    case "all":
      return null;
  }
}

export function computeDemandMetrics(input: {
  views: number;
  searches: number;
  borrows: number;
  availableCopies: number;
}): { demandScore: number; demandPressure: DemandPressureLevel } {
  const { views, searches, borrows, availableCopies } = input;
  const demandScore = Number(
    (borrows * 4 + views * 2 + searches * 1.5).toFixed(1)
  );
  const totalInteractions = views + searches + borrows;

  if (totalInteractions < 2 && borrows === 0) {
    return { demandScore, demandPressure: "LOW" };
  }

  if (
    (demandScore >= 8 && availableCopies <= 1) ||
    (demandScore >= 14 && availableCopies <= 2)
  ) {
    return { demandScore, demandPressure: "HIGH" };
  }

  if (demandScore >= 4) {
    return { demandScore, demandPressure: "MODERATE" };
  }

  return { demandScore, demandPressure: "LOW" };
}

function formatMonthKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function formatDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function bookMatchesQuery(book: BookRecord, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return false;
  if (book.title.toLowerCase().includes(q)) return true;
  if (book.author.toLowerCase().includes(q)) return true;
  if (book.category.toLowerCase().includes(q)) return true;
  if (book.subjects.some((s) => s.toLowerCase().includes(q))) return true;
  if (book.keywords.some((k) => k.toLowerCase().includes(q))) return true;
  return false;
}

function isDamagedCopyRecord(condition: string | null, notes: string | null): boolean {
  const combined = `${condition ?? ""} ${notes ?? ""}`.trim();
  if (!combined) return false;
  return /\b(damag|torn|water|broken|missing\s*page|defective|poor)\w*/i.test(
    combined
  );
}

interface CacheEntry<T> {
  expiresAt: number;
  payload: T;
}

export class AnalyticsService {
  private readonly db: PrismaClient;
  private readonly recentEventMap = new Map<string, number>();
  private readonly adminCache = new Map<string, CacheEntry<AdminAnalyticsPayload>>();
  private publicCache: CacheEntry<PublicInsightsPayload> | null = null;

  constructor(db: PrismaClient = defaultPrisma) {
    this.db = db;
  }

  invalidateCache(): void {
    this.adminCache.clear();
    this.publicCache = null;
  }

  async recordEvent(input: AnalyticsEventInput): Promise<void> {
    try {
      if (!this.db?.analyticsEvent?.create) {
        return;
      }
      const now = new Date();
      const cleanQuery = input.query
        ? sanitizeText(input.query).slice(0, 160)
        : null;
      const cleanCategory = input.category
        ? sanitizeText(input.category).slice(0, 100)
        : null;
      const cleanSubject = input.subject
        ? sanitizeText(input.subject).slice(0, 100)
        : null;
      const cleanSession = input.sessionKey
        ? sanitizeText(input.sessionKey).slice(0, 100)
        : null;

      // Deduplicate rapid accidental double-fires on views / category toggles
      if (
        cleanSession &&
        (input.eventType === "BOOK_VIEW" ||
          input.eventType === "CATEGORY_INTERACT")
      ) {
        const dedupKey = `${input.eventType}:${cleanSession}:${input.bookId ?? ""}:${cleanCategory ?? ""}`;
        const prevTs = this.recentEventMap.get(dedupKey);
        if (prevTs && now.getTime() - prevTs < EVENT_DEDUP_WINDOW_MS) {
          return;
        }
        this.recentEventMap.set(dedupKey, now.getTime());
        if (this.recentEventMap.size > 500) {
          const cutoff = now.getTime() - EVENT_DEDUP_WINDOW_MS;
          for (const [k, ts] of this.recentEventMap.entries()) {
            if (ts < cutoff) this.recentEventMap.delete(k);
          }
        }
      }

      await this.db.analyticsEvent.create({
        data: {
          eventType: input.eventType,
          userId: input.userId ?? null,
          userRole: input.userRole ?? null,
          sessionKey: cleanSession,
          bookId: input.bookId ?? null,
          query: cleanQuery,
          category: cleanCategory,
          subject: cleanSubject,
          resultCount:
            typeof input.resultCount === "number" ? input.resultCount : null,
          hourOfDay: now.getHours(),
          dayOfWeek: now.getDay(),
          createdAt: now,
        },
      });

      this.invalidateCache();
    } catch {
      // Analytics tracking must never break core library workflows
    }
  }

  async upsertPresence(params: {
    sessionKey: string;
    user: PublicUser | null;
  }): Promise<{ onlineMembers: number; onlineVisitors: number }> {
    const cleanKey = sanitizeText(params.sessionKey).slice(0, 100);
    if (!cleanKey) {
      return { onlineMembers: 0, onlineVisitors: 0 };
    }

    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + PRESENCE_THRESHOLD_SECONDS * 1000
    );

    await this.db.activePresenceSession.upsert({
      where: { sessionKey: cleanKey },
      create: {
        sessionKey: cleanKey,
        userId: params.user?.id ?? null,
        userRole: params.user?.role ?? null,
        isMember: Boolean(params.user),
        lastActiveAt: now,
        expiresAt,
      },
      update: {
        userId: params.user?.id ?? null,
        userRole: params.user?.role ?? null,
        isMember: Boolean(params.user),
        lastActiveAt: now,
        expiresAt,
      },
    });

    this.invalidateCache();
    const counts = await this.getOnlinePresenceCounts(now);
    return {
      onlineMembers: counts.onlineMembers,
      onlineVisitors: counts.onlineVisitors,
    };
  }

  async removePresence(sessionKey: string): Promise<void> {
    const cleanKey = sanitizeText(sessionKey).slice(0, 100);
    if (!cleanKey) return;
    try {
      await this.db.activePresenceSession.deleteMany({
        where: { sessionKey: cleanKey },
      });
      this.invalidateCache();
    } catch {
      // Non-fatal cleanup
    }
  }

  private async getOnlinePresenceCounts(now: Date): Promise<{
    onlineMembers: number;
    onlineVisitors: number;
    onlineTotal: number;
  }> {
    const activeCutoff = new Date(
      now.getTime() - PRESENCE_THRESHOLD_SECONDS * 1000
    );
    const sessions = await this.db.activePresenceSession.findMany({
      where: {
        expiresAt: { gt: now },
        lastActiveAt: { gte: activeCutoff },
      },
      select: {
        userId: true,
        isMember: true,
      },
    });

    const uniqueMemberIds = new Set<string>();
    let onlineVisitors = 0;

    for (const s of sessions) {
      if (s.isMember && s.userId) {
        uniqueMemberIds.add(s.userId);
      } else {
        onlineVisitors += 1;
      }
    }

    const onlineMembers = uniqueMemberIds.size;
    return {
      onlineMembers,
      onlineVisitors,
      onlineTotal: onlineMembers + onlineVisitors,
    };
  }

  private buildBookPopularityList(params: {
    books: BookRecord[];
    events: AnalyticsEvent[];
    transactions: Array<{
      bookCopyId: string;
      issuedAt: Date;
      bookCopy: { bookId: string };
    }>;
    now: Date;
  }): {
    allItems: BookPopularityItem[];
    weekTrending: BookPopularityItem[];
    monthTrending: BookPopularityItem[];
  } {
    const { books, events, transactions, now } = params;
    const weekAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;
    const monthAgo = now.getTime() - 30 * 24 * 60 * 60 * 1000;

    const map = new Map<
      string,
      {
        book: BookRecord;
        views: number;
        searches: number;
        borrows: number;
        weekScore: number;
        monthScore: number;
      }
    >();

    for (const book of books) {
      map.set(book.id, {
        book,
        views: 0,
        searches: 0,
        borrows: 0,
        weekScore: 0,
        monthScore: 0,
      });
    }

    for (const ev of events) {
      const ts = ev.createdAt.getTime();
      const inWeek = ts >= weekAgo;
      const inMonth = ts >= monthAgo;

      if (ev.eventType === "BOOK_VIEW" && ev.bookId) {
        const entry = map.get(ev.bookId);
        if (entry) {
          entry.views += 1;
          if (inWeek) entry.weekScore += 2;
          if (inMonth) entry.monthScore += 2;
        }
      } else if (ev.eventType === "SEARCH") {
        if (ev.bookId) {
          const entry = map.get(ev.bookId);
          if (entry) {
            entry.searches += 1;
            if (inWeek) entry.weekScore += 1.5;
            if (inMonth) entry.monthScore += 1.5;
          }
        } else if (ev.query && ev.query.trim().length >= 2) {
          for (const entry of map.values()) {
            if (bookMatchesQuery(entry.book, ev.query)) {
              entry.searches += 1;
              if (inWeek) entry.weekScore += 1.5;
              if (inMonth) entry.monthScore += 1.5;
            }
          }
        }
      }
    }

    for (const tx of transactions) {
      const entry = map.get(tx.bookCopy.bookId);
      if (entry) {
        entry.borrows += 1;
        const ts = tx.issuedAt.getTime();
        if (ts >= weekAgo) entry.weekScore += 4;
        if (ts >= monthAgo) entry.monthScore += 4;
      }
    }

    const allItems: BookPopularityItem[] = Array.from(map.values()).map((entry) => {
      const { demandScore, demandPressure } = computeDemandMetrics({
        views: entry.views,
        searches: entry.searches,
        borrows: entry.borrows,
        availableCopies: entry.book.availableCopies,
      });
      return {
        book: {
          ...entry.book,
          availability: formatAvailability(entry.book),
        },
        views: entry.views,
        searches: entry.searches,
        borrows: entry.borrows,
        recentActivityCount: entry.views + entry.searches + entry.borrows,
        demandScore,
        demandPressure,
      };
    });

    const weekTrending = allItems
      .filter((item) => (map.get(item.book.id)?.weekScore ?? 0) > 0)
      .sort(
        (a, b) =>
          (map.get(b.book.id)?.weekScore ?? 0) -
          (map.get(a.book.id)?.weekScore ?? 0)
      );

    const monthTrending = allItems
      .filter((item) => (map.get(item.book.id)?.monthScore ?? 0) > 0)
      .sort(
        (a, b) =>
          (map.get(b.book.id)?.monthScore ?? 0) -
          (map.get(a.book.id)?.monthScore ?? 0)
      );

    return { allItems, weekTrending, monthTrending };
  }

  async getAdminAnalytics(rangeInput: unknown = "30d"): Promise<AdminAnalyticsPayload> {
    const range = parseAnalyticsRange(rangeInput);
    const cached = this.adminCache.get(range);
    const now = new Date();
    if (cached && cached.expiresAt > now.getTime()) {
      return cached.payload;
    }

    const rangeStart = resolveRangeStart(range, now);
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);

    const [books, copies, users, allTransactions, allEvents, presence] =
      await Promise.all([
        this.db.book.findMany({ orderBy: { createdAt: "asc" } }),
        this.db.bookCopy.findMany({
          include: {
            book: { select: { id: true, title: true, author: true } },
          },
        }),
        this.db.user.findMany({
          select: {
            id: true,
            name: true,
            role: true,
            department: true,
            isActive: true,
            createdAt: true,
          },
        }),
        this.db.borrowTransaction.findMany({
          orderBy: { issuedAt: "desc" },
          include: {
            bookCopy: {
              select: {
                id: true,
                bookId: true,
                copyCode: true,
                book: {
                  select: { id: true, title: true, author: true, category: true },
                },
              },
            },
            borrower: {
              select: {
                id: true,
                name: true,
                role: true,
                department: true,
              },
            },
          },
        }),
        this.db.analyticsEvent.findMany({
          orderBy: { createdAt: "desc" },
          take: 5000,
        }),
        this.getOnlinePresenceCounts(now),
      ]);

    const eventsInRange = rangeStart
      ? allEvents.filter((e) => e.createdAt >= rangeStart)
      : allEvents;
    const txInRange = rangeStart
      ? allTransactions.filter((t) => t.issuedAt >= rangeStart)
      : allTransactions;

    // Section A: Mandatory 4 lifetime metrics matching AdminService.getDashboardStats
    const availCopyCount = copies.filter((c) => c.status === "AVAILABLE").length;
    const borrowedCopyCount = copies.filter((c) => c.status === "BORROWED").length;
    const maintCopyCount = copies.filter((c) => c.status === "MAINTENANCE").length;
    const lostCopyCount = copies.filter((c) => c.status === "LOST").length;

    const activeLoansCount = allTransactions.filter((t) => t.returnedAt === null).length;
    const overdueLoansCount = allTransactions.filter(
      (t) => t.returnedAt === null && t.dueDate < now
    ).length;
    const returnedLoansCount = allTransactions.filter(
      (t) => t.returnedAt !== null
    ).length;

    const adminsCount = users.filter((u) => u.role === "ADMIN").length;
    const studentsCount = users.filter((u) => u.role === "STUDENT").length;
    const facultyCount = users.filter((u) => u.role === "FACULTY").length;

    // Section B: Library Engagement
    const dauUsers = new Set<string>();
    const wauUsers = new Set<string>();
    const mauUsers = new Set<string>();

    for (const ev of allEvents) {
      if (!ev.userId) continue;
      if (ev.createdAt >= startOfToday) dauUsers.add(ev.userId);
      if (ev.createdAt >= sevenDaysAgo) wauUsers.add(ev.userId);
      if (ev.createdAt >= thirtyDaysAgo) mauUsers.add(ev.userId);
    }
    for (const tx of allTransactions) {
      if (tx.issuedAt >= startOfToday) dauUsers.add(tx.borrowerId);
      if (tx.issuedAt >= sevenDaysAgo) wauUsers.add(tx.borrowerId);
      if (tx.issuedAt >= thirtyDaysAgo) mauUsers.add(tx.borrowerId);
    }

    const totalSearches = eventsInRange.filter(
      (e) => e.eventType === "SEARCH" || e.eventType === "ZERO_RESULT_SEARCH"
    ).length;
    const totalBookViews = eventsInRange.filter(
      (e) => e.eventType === "BOOK_VIEW"
    ).length;
    const zeroResultSearchesCount = eventsInRange.filter(
      (e) => e.eventType === "ZERO_RESULT_SEARCH"
    ).length;

    const regMap = new Map<
      string,
      { date: string; count: number; students: number; faculty: number }
    >();
    for (const u of users) {
      if (rangeStart && u.createdAt < rangeStart) continue;
      const dayKey = formatDayKey(u.createdAt);
      const curr = regMap.get(dayKey) ?? {
        date: dayKey,
        count: 0,
        students: 0,
        faculty: 0,
      };
      curr.count += 1;
      if (u.role === "STUDENT") curr.students += 1;
      if (u.role === "FACULTY") curr.faculty += 1;
      regMap.set(dayKey, curr);
    }
    const registrationsOverTime = Array.from(regMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date)
    );

    const hourBuckets = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
    for (const ev of eventsInRange) {
      if (ev.hourOfDay >= 0 && ev.hourOfDay < 24) {
        hourBuckets[ev.hourOfDay]!.count += 1;
      }
    }
    for (const tx of txInRange) {
      const h = tx.issuedAt.getHours();
      if (h >= 0 && h < 24) {
        hourBuckets[h]!.count += 1;
      }
    }

    const roleStatsMap = new Map<
      UserRole | "VISITOR",
      { events: number; searches: number; views: number; borrows: number }
    >();
    for (const role of ["STUDENT", "FACULTY", "ADMIN", "VISITOR"] as const) {
      roleStatsMap.set(role, { events: 0, searches: 0, views: 0, borrows: 0 });
    }
    for (const ev of eventsInRange) {
      const key = ev.userRole ?? "VISITOR";
      const row = roleStatsMap.get(key)!;
      row.events += 1;
      if (ev.eventType === "SEARCH" || ev.eventType === "ZERO_RESULT_SEARCH") {
        row.searches += 1;
      }
      if (ev.eventType === "BOOK_VIEW") row.views += 1;
    }
    for (const tx of txInRange) {
      const key = tx.borrower.role;
      const row = roleStatsMap.get(key)!;
      row.borrows += 1;
      row.events += 1;
    }
    const roleEngagement = Array.from(roleStatsMap.entries()).map(([role, stats]) => ({
      role,
      ...stats,
    }));

    // Section C: Book Popularity & Demand Pressure
    const { allItems, weekTrending, monthTrending } = this.buildBookPopularityList({
      books,
      events: eventsInRange,
      transactions: txInRange,
      now,
    });

    const mostViewed = [...allItems]
      .filter((i) => i.views > 0)
      .sort((a, b) => b.views - a.views)
      .slice(0, 6);
    const mostSearched = [...allItems]
      .filter((i) => i.searches > 0)
      .sort((a, b) => b.searches - a.searches)
      .slice(0, 6);
    const mostBorrowed = [...allItems]
      .filter((i) => i.borrows > 0)
      .sort((a, b) => b.borrows - a.borrows)
      .slice(0, 6);
    const leastAccessed = [...allItems]
      .sort((a, b) => a.recentActivityCount - b.recentActivityCount)
      .slice(0, 6);
    const highDemandLowAvailability = allItems
      .filter(
        (i) =>
          i.demandPressure === "HIGH" ||
          (i.demandScore >= 4 && i.book.availableCopies <= 1)
      )
      .sort((a, b) => b.demandScore - a.demandScore)
      .slice(0, 8);

    // Section D: Circulation Analytics
    const issuedToday = allTransactions.filter((t) => t.issuedAt >= startOfToday).length;
    const returnedToday = allTransactions.filter(
      (t) => t.returnedAt && t.returnedAt >= startOfToday
    ).length;
    const issuedThisWeek = allTransactions.filter(
      (t) => t.issuedAt >= sevenDaysAgo
    ).length;
    const returnedThisWeek = allTransactions.filter(
      (t) => t.returnedAt && t.returnedAt >= sevenDaysAgo
    ).length;
    const issuedThisMonth = allTransactions.filter(
      (t) => t.issuedAt >= thirtyDaysAgo
    ).length;
    const returnedThisMonth = allTransactions.filter(
      (t) => t.returnedAt && t.returnedAt >= thirtyDaysAgo
    ).length;

    const completedDurations = allTransactions
      .filter((t) => t.returnedAt !== null)
      .map((t) =>
        Math.max(
          0,
          (t.returnedAt!.getTime() - t.issuedAt.getTime()) / (1000 * 60 * 60 * 24)
        )
      );
    const averageBorrowDurationDays =
      completedDurations.length > 0
        ? Number(
            (
              completedDurations.reduce((a, b) => a + b, 0) /
              completedDurations.length
            ).toFixed(1)
          )
        : null;

    const monthlyCircMap = new Map<
      string,
      { month: string; issued: number; returned: number }
    >();
    for (const tx of allTransactions) {
      const mIssued = formatMonthKey(tx.issuedAt);
      const currI = monthlyCircMap.get(mIssued) ?? {
        month: mIssued,
        issued: 0,
        returned: 0,
      };
      currI.issued += 1;
      monthlyCircMap.set(mIssued, currI);

      if (tx.returnedAt) {
        const mRet = formatMonthKey(tx.returnedAt);
        const currR = monthlyCircMap.get(mRet) ?? {
          month: mRet,
          issued: 0,
          returned: 0,
        };
        currR.returned += 1;
        monthlyCircMap.set(mRet, currR);
      }
    }
    const monthlyTrends = Array.from(monthlyCircMap.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .slice(-6);

    const roleBorrowBreakdown = (["STUDENT", "FACULTY", "ADMIN"] as const).map(
      (role) => {
        const rows = allTransactions.filter((t) => t.borrower.role === role);
        return {
          role,
          active: rows.filter((t) => t.returnedAt === null).length,
          total: rows.length,
          overdue: rows.filter((t) => t.returnedAt === null && t.dueDate < now).length,
        };
      }
    );

    const borrowerAgg = new Map<
      string,
      {
        userId: string;
        name: string;
        role: UserRole;
        department: string | null;
        totalBorrows: number;
        activeBorrows: number;
        overdueBorrows: number;
      }
    >();
    for (const tx of allTransactions) {
      const curr = borrowerAgg.get(tx.borrowerId) ?? {
        userId: tx.borrowerId,
        name: tx.borrower.name,
        role: tx.borrower.role,
        department: tx.borrower.department,
        totalBorrows: 0,
        activeBorrows: 0,
        overdueBorrows: 0,
      };
      curr.totalBorrows += 1;
      if (tx.returnedAt === null) {
        curr.activeBorrows += 1;
        if (tx.dueDate < now) curr.overdueBorrows += 1;
      }
      borrowerAgg.set(tx.borrowerId, curr);
    }
    const topBorrowers = Array.from(borrowerAgg.values())
      .sort((a, b) => b.totalBorrows - a.totalBorrows)
      .slice(0, 6);

    // Section E: Inventory & Collection Health
    const borrowedBookIds = new Set(allTransactions.map((t) => t.bookCopy.bookId));
    const booksWithAvailability = books.map((b) => ({
      ...b,
      availability: formatAvailability(b),
    }));

    const zeroAvailableBooks = booksWithAvailability.filter(
      (b) => b.availableCopies === 0
    );
    const singleAvailableBooks = booksWithAvailability.filter(
      (b) => b.availableCopies === 1
    );
    const maintenanceBooks = copies
      .filter((c) => c.status === "MAINTENANCE")
      .map((c) => ({
        bookId: c.bookId,
        title: c.book.title,
        author: c.book.author,
        copyCode: c.copyCode,
        condition: c.condition,
        notes: c.notes,
      }));
    const damagedBooks = copies
      .filter((c) => isDamagedCopyRecord(c.condition, c.notes))
      .map((c) => ({
        bookId: c.bookId,
        title: c.book.title,
        author: c.book.author,
        copyCode: c.copyCode,
        condition: c.condition,
        status: c.status,
      }));
    const neverBorrowedBooks = booksWithAvailability.filter(
      (b) => !borrowedBookIds.has(b.id)
    );

    const catDistMap = new Map<
      string,
      { category: string; titlesCount: number; totalCopies: number; availableCopies: number }
    >();
    for (const b of books) {
      const curr = catDistMap.get(b.category) ?? {
        category: b.category,
        titlesCount: 0,
        totalCopies: 0,
        availableCopies: 0,
      };
      curr.titlesCount += 1;
      curr.totalCopies += b.totalCopies;
      curr.availableCopies += b.availableCopies;
      catDistMap.set(b.category, curr);
    }
    const categoryDistribution = Array.from(catDistMap.values()).sort(
      (a, b) => b.titlesCount - a.titlesCount
    );

    const growthMap = new Map<string, number>();
    for (const b of books) {
      const m = formatMonthKey(b.createdAt);
      growthMap.set(m, (growthMap.get(m) ?? 0) + 1);
    }
    let cumulative = 0;
    const collectionGrowth = Array.from(growthMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, addedTitles]) => {
        cumulative += addedTitles;
        return { month, addedTitles, cumulativeTitles: cumulative };
      });

    const alerts: Array<{ severity: "warning" | "info"; message: string }> = [];
    if (zeroAvailableBooks.length > 0) {
      alerts.push({
        severity: "warning",
        message: `${zeroAvailableBooks.length} book title(s) currently have 0 available copies.`,
      });
    }
    if (overdueLoansCount > 0) {
      alerts.push({
        severity: "warning",
        message: `${overdueLoansCount} loan(s) are currently overdue for return.`,
      });
    }
    if (maintCopyCount > 0 || lostCopyCount > 0) {
      alerts.push({
        severity: "info",
        message: `${maintCopyCount} copy/copies in maintenance and ${lostCopyCount} marked lost.`,
      });
    }

    // Section F: Reading Trends & Category Analytics
    const bookById = new Map(books.map((b) => [b.id, b]));
    const catStatsMap = new Map<
      string,
      {
        category: string;
        searches: number;
        views: number;
        borrows: number;
        totalScore: number;
        studentInteractions: number;
        studentBorrows: number;
        facultyInteractions: number;
        facultyBorrows: number;
        thisMonth: number;
        prevMonth: number;
      }
    >();

    const ensureCat = (category: string) => {
      let row = catStatsMap.get(category);
      if (!row) {
        row = {
          category,
          searches: 0,
          views: 0,
          borrows: 0,
          totalScore: 0,
          studentInteractions: 0,
          studentBorrows: 0,
          facultyInteractions: 0,
          facultyBorrows: 0,
          thisMonth: 0,
          prevMonth: 0,
        };
        catStatsMap.set(category, row);
      }
      return row;
    };

    const subjectStatsMap = new Map<
      string,
      { subject: string; interactions: number; borrows: number }
    >();

    for (const ev of eventsInRange) {
      let cat = ev.category;
      if (!cat && ev.bookId) {
        cat = bookById.get(ev.bookId)?.category ?? null;
      }
      if (cat) {
        const row = ensureCat(cat);
        if (ev.eventType === "BOOK_VIEW") {
          row.views += 1;
          row.totalScore += 2;
        } else {
          row.searches += 1;
          row.totalScore += 1.5;
        }
        if (ev.userRole === "STUDENT") row.studentInteractions += 1;
        if (ev.userRole === "FACULTY") row.facultyInteractions += 1;
        if (ev.createdAt >= thirtyDaysAgo) row.thisMonth += 1;
        else if (ev.createdAt >= sixtyDaysAgo) row.prevMonth += 1;
      }

      const subList: string[] = [];
      if (ev.subject) subList.push(ev.subject);
      else if (ev.bookId) {
        const bk = bookById.get(ev.bookId);
        if (bk) subList.push(...bk.subjects.slice(0, 2));
      }
      for (const s of subList) {
        const curr = subjectStatsMap.get(s) ?? {
          subject: s,
          interactions: 0,
          borrows: 0,
        };
        curr.interactions += 1;
        subjectStatsMap.set(s, curr);
      }
    }

    for (const tx of txInRange) {
      const cat = tx.bookCopy.book.category;
      const row = ensureCat(cat);
      row.borrows += 1;
      row.totalScore += 4;
      if (tx.borrower.role === "STUDENT") row.studentBorrows += 1;
      if (tx.borrower.role === "FACULTY") row.facultyBorrows += 1;
      if (tx.issuedAt >= thirtyDaysAgo) row.thisMonth += 1;
      else if (tx.issuedAt >= sixtyDaysAgo) row.prevMonth += 1;

      const bk = bookById.get(tx.bookCopy.bookId);
      if (bk) {
        for (const s of bk.subjects.slice(0, 2)) {
          const curr = subjectStatsMap.get(s) ?? {
            subject: s,
            interactions: 0,
            borrows: 0,
          };
          curr.borrows += 1;
          curr.interactions += 1;
          subjectStatsMap.set(s, curr);
        }
      }
    }

    const catValues = Array.from(catStatsMap.values());
    const mostExploredCategories = [...catValues]
      .sort((a, b) => b.totalScore - a.totalScore)
      .slice(0, 8)
      .map((c) => ({
        category: c.category,
        searches: c.searches,
        views: c.views,
        borrows: c.borrows,
        totalScore: Number(c.totalScore.toFixed(1)),
      }));

    const popularSubjects = Array.from(subjectStatsMap.values())
      .sort((a, b) => b.interactions - a.interactions)
      .slice(0, 8);

    const studentInterests = [...catValues]
      .filter((c) => c.studentInteractions + c.studentBorrows > 0)
      .map((c) => ({
        category: c.category,
        interactions: c.studentInteractions,
        borrows: c.studentBorrows,
      }))
      .sort((a, b) => b.interactions + b.borrows - (a.interactions + a.borrows))
      .slice(0, 6);

    const facultyInterests = [...catValues]
      .filter((c) => c.facultyInteractions + c.facultyBorrows > 0)
      .map((c) => ({
        category: c.category,
        interactions: c.facultyInteractions,
        borrows: c.facultyBorrows,
      }))
      .sort((a, b) => b.interactions + b.borrows - (a.interactions + a.borrows))
      .slice(0, 6);

    const categoryBorrowingTrends = catValues
      .map((c) => ({
        category: c.category,
        thisMonth: c.thisMonth,
        previousMonth: c.prevMonth,
      }))
      .sort((a, b) => b.thisMonth - a.thisMonth)
      .slice(0, 8);

    const risingCategories = catValues
      .filter((c) => c.thisMonth > c.prevMonth && c.thisMonth > 0)
      .map((c) => ({
        category: c.category,
        currentCount: c.thisMonth,
        previousCount: c.prevMonth,
        growthLabel:
          c.prevMonth === 0
            ? `+${c.thisMonth} new this month`
            : `+${Math.round(((c.thisMonth - c.prevMonth) / c.prevMonth) * 100)}% vs prior 30d`,
      }))
      .sort((a, b) => b.currentCount - a.currentCount)
      .slice(0, 5);

    // Section G: Unfulfilled Search Insights
    const zeroMap = new Map<string, { query: string; count: number; lastSearchedAt: Date }>();
    const lowMap = new Map<string, { query: string; count: number; totalResults: number }>();

    for (const ev of eventsInRange) {
      if (!ev.query) continue;
      const norm = ev.query.trim().toLowerCase();
      if (!norm) continue;
      if (ev.eventType === "ZERO_RESULT_SEARCH" || ev.resultCount === 0) {
        const curr = zeroMap.get(norm) ?? {
          query: ev.query.trim(),
          count: 0,
          lastSearchedAt: ev.createdAt,
        };
        curr.count += 1;
        if (ev.createdAt > curr.lastSearchedAt) curr.lastSearchedAt = ev.createdAt;
        zeroMap.set(norm, curr);
      } else if (
        ev.eventType === "SEARCH" &&
        typeof ev.resultCount === "number" &&
        ev.resultCount > 0 &&
        ev.resultCount <= 2
      ) {
        const curr = lowMap.get(norm) ?? {
          query: ev.query.trim(),
          count: 0,
          totalResults: 0,
        };
        curr.count += 1;
        curr.totalResults += ev.resultCount;
        lowMap.set(norm, curr);
      }
    }

    const zeroResultQueries = Array.from(zeroMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 8)
      .map((q) => ({
        query: q.query,
        count: q.count,
        lastSearchedAt: q.lastSearchedAt.toISOString(),
      }));

    const lowResultQueries = Array.from(lowMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6)
      .map((q) => ({
        query: q.query,
        count: q.count,
        avgResults: Number((q.totalResults / q.count).toFixed(1)),
      }));

    const missingSubjects = zeroResultQueries.slice(0, 5).map((q) => ({
      term: q.query,
      searchCount: q.count,
    }));

    // Section H: Smart Purchase Suggestions (Evidence-based, strictly non-mutating)
    const suggestions: AdminAnalyticsPayload["purchaseSuggestions"]["suggestions"] = [];
    for (const item of highDemandLowAvailability.slice(0, 4)) {
      suggestions.push({
        type: "ADDITIONAL_COPIES",
        priority: item.book.availableCopies === 0 ? "HIGH" : "MEDIUM",
        title: `Add copies of "${item.book.title}"`,
        bookId: item.book.id,
        category: item.book.category,
        reason: `Strong demand (${item.demandScore} score) with only ${item.book.availableCopies} of ${item.book.totalCopies} copy/copies available.`,
        evidence: `${item.borrows} borrows · ${item.views} views · ${item.searches} searches`,
      });
    }
    for (const zq of zeroResultQueries.filter((q) => q.count >= 2).slice(0, 3)) {
      suggestions.push({
        type: "NEW_ACQUISITION",
        priority: zq.count >= 3 ? "HIGH" : "MEDIUM",
        title: `Acquire titles covering "${zq.query}"`,
        reason: `Readers searched "${zq.query}" ${zq.count} times with 0 matching catalogue titles.`,
        evidence: `${zq.count} unfulfilled searches recorded`,
      });
    }
    for (const rc of risingCategories.slice(0, 2)) {
      suggestions.push({
        type: "CATEGORY_EXPANSION",
        priority: "MEDIUM",
        title: `Expand "${rc.category}" collection`,
        category: rc.category,
        reason: `Rising reader demand in ${rc.category} (${rc.growthLabel}).`,
        evidence: `${rc.currentCount} interactions/borrows in last 30 days`,
      });
    }

    // Section I: Library Activity Heatmap (7 days × 24 hours)
    const heatMatrix = new Map<string, number>();
    for (const ev of eventsInRange) {
      const k = `${ev.dayOfWeek}:${ev.hourOfDay}`;
      heatMatrix.set(k, (heatMatrix.get(k) ?? 0) + 1);
    }
    for (const tx of txInRange) {
      const k = `${tx.issuedAt.getDay()}:${tx.issuedAt.getHours()}`;
      heatMatrix.set(k, (heatMatrix.get(k) ?? 0) + 1);
    }
    const cells: Array<{ dayOfWeek: number; hourOfDay: number; count: number }> = [];
    let maxHeat = 0;
    let peakCell: { dayOfWeek: number; hourOfDay: number; count: number } | null = null;
    for (let d = 0; d < 7; d += 1) {
      for (let h = 0; h < 24; h += 1) {
        const count = heatMatrix.get(`${d}:${h}`) ?? 0;
        cells.push({ dayOfWeek: d, hourOfDay: h, count });
        if (count > maxHeat) {
          maxHeat = count;
          peakCell = { dayOfWeek: d, hourOfDay: h, count };
        }
      }
    }
    const peakWindow =
      peakCell && maxHeat > 0
        ? `${DAY_NAMES[peakCell.dayOfWeek]} ${String(peakCell.hourOfDay).padStart(2, "0")}:00–${String((peakCell.hourOfDay + 1) % 24).padStart(2, "0")}:00 (${maxHeat} activities)`
        : null;

    // Section J: NEXORA – Library Intelligence factual summary
    const summaryBullets: string[] = [];
    if (highDemandLowAvailability[0]) {
      const top = highDemandLowAvailability[0];
      summaryBullets.push(
        `High demand alert: "${top.book.title}" has Demand Score ${top.demandScore} (${top.borrows} borrows, ${top.views} views) with only ${top.book.availableCopies} available copy/copies.`
      );
    }
    if (risingCategories[0]) {
      summaryBullets.push(
        `Fastest growing category: "${risingCategories[0].category}" (${risingCategories[0].growthLabel}).`
      );
    }
    if (neverBorrowedBooks.length > 0) {
      summaryBullets.push(
        `${neverBorrowedBooks.length} catalogue title(s) have never been borrowed (e.g., "${neverBorrowedBooks[0]!.title}").`
      );
    }
    if (zeroResultQueries[0]) {
      summaryBullets.push(
        `Top unfulfilled search: "${zeroResultQueries[0].query}" (${zeroResultQueries[0].count} zero-result query/queries).`
      );
    }
    if (peakWindow) {
      summaryBullets.push(`Busiest measured usage window: ${peakWindow}.`);
    }
    if (issuedThisMonth > 0 || returnedThisMonth > 0) {
      summaryBullets.push(
        `Last 30 days circulation: ${issuedThisMonth} book(s) issued and ${returnedThisMonth} returned.`
      );
    }
    if (summaryBullets.length === 0) {
      summaryBullets.push(
        "Not enough recorded activity yet to generate usage trends. As members search, view books, and borrow/return copies, live intelligence will appear here."
      );
    }

    const dataSufficiency =
      allEvents.length + allTransactions.length >= 3 ? "sufficient" : "limited";

    const payload: AdminAnalyticsPayload = {
      generatedAt: now.toISOString(),
      range,
      sectionA: {
        booksCount: books.length,
        copies: {
          total: copies.length,
          available: availCopyCount,
          borrowed: borrowedCopyCount,
          maintenance: maintCopyCount,
          lost: lostCopyCount,
        },
        loans: {
          active: activeLoansCount,
          overdue: overdueLoansCount,
          returned: returnedLoansCount,
        },
        users: {
          total: users.length,
          admins: adminsCount,
          students: studentsCount,
          faculty: facultyCount,
        },
      },
      engagement: {
        onlineMembers: presence.onlineMembers,
        onlineVisitors: presence.onlineVisitors,
        onlineTotal: presence.onlineTotal,
        presenceThresholdSeconds: PRESENCE_THRESHOLD_SECONDS,
        activeMembersToday: dauUsers.size,
        dailyActiveMembers: dauUsers.size,
        weeklyActiveMembers: wauUsers.size,
        monthlyActiveMembers: mauUsers.size,
        totalSearches,
        totalBookViews,
        zeroResultSearches: zeroResultSearchesCount,
        registrationsOverTime,
        peakUsageHours: hourBuckets,
        roleEngagement,
      },
      popularityAndDemand: {
        mostViewed,
        mostSearched,
        mostBorrowed,
        trendingWeek: weekTrending.slice(0, 6),
        trendingMonth: monthTrending.slice(0, 6),
        leastAccessed,
        highDemandLowAvailability,
        demandPressureFormula: DEMAND_PRESSURE_FORMULA,
      },
      circulation: {
        issuedToday,
        returnedToday,
        issuedThisWeek,
        returnedThisWeek,
        issuedThisMonth,
        returnedThisMonth,
        currentlyBorrowed: activeLoansCount,
        overdueBooks: overdueLoansCount,
        averageBorrowDurationDays,
        monthlyTrends,
        studentVsFaculty: roleBorrowBreakdown,
        topBorrowers,
      },
      inventory: {
        availableCopies: availCopyCount,
        borrowedCopies: borrowedCopyCount,
        maintenanceCopies: maintCopyCount,
        lostCopies: lostCopyCount,
        zeroAvailableBooks,
        singleAvailableBooks,
        maintenanceBooks,
        damagedBooks,
        neverBorrowedBooks,
        categoryDistribution,
        collectionGrowth,
        alerts,
      },
      readingTrends: {
        mostExploredCategories,
        popularSubjects,
        studentInterests,
        facultyInterests,
        categoryBorrowingTrends,
        risingCategories,
      },
      unfulfilledSearches: {
        totalZeroResultSearches: zeroResultSearchesCount,
        zeroResultQueries,
        lowResultQueries,
        missingSubjects,
        privacyNote:
          "Aggregate search terms only; no personal member identifiers are exposed.",
      },
      purchaseSuggestions: { suggestions },
      heatmap: {
        cells,
        maxCount: maxHeat,
        peakWindow,
      },
      nexoraIntelligence: {
        summaryBullets,
        dataSufficiency,
        note:
          dataSufficiency === "sufficient"
            ? "Derived directly from recorded Neon PostgreSQL transactions and analytics events."
            : "Limited activity recorded so far; trends reflect only verified database records.",
      },
    };

    this.adminCache.set(range, {
      expiresAt: now.getTime() + CACHE_TTL_MS,
      payload,
    });

    return payload;
  }

  async getPublicInsights(): Promise<PublicInsightsPayload> {
    const now = new Date();
    if (this.publicCache && this.publicCache.expiresAt > now.getTime()) {
      return this.publicCache.payload;
    }

    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [
      books,
      totalCopiesCount,
      registeredMembersCount,
      newMembersThisMonthCount,
      allTransactions,
      recentEvents,
      presence,
    ] = await Promise.all([
      this.db.book.findMany({ orderBy: { createdAt: "desc" } }),
      this.db.bookCopy.count(),
      this.db.user.count({ where: { isActive: true } }),
      this.db.user.count({ where: { createdAt: { gte: thirtyDaysAgo } } }),
      this.db.borrowTransaction.findMany({
        select: {
          bookCopyId: true,
          issuedAt: true,
          returnedAt: true,
          bookCopy: {
            select: {
              bookId: true,
              book: { select: { category: true, subjects: true } },
            },
          },
          borrower: { select: { role: true } },
        },
      }),
      this.db.analyticsEvent.findMany({
        orderBy: { createdAt: "desc" },
        take: 2500,
      }),
      this.getOnlinePresenceCounts(now),
    ]);

    const borrowedThisMonth = allTransactions.filter(
      (t) => t.issuedAt >= thirtyDaysAgo
    ).length;
    const returnedThisMonth = allTransactions.filter(
      (t) => t.returnedAt && t.returnedAt >= thirtyDaysAgo
    ).length;
    const totalReturnedAllTime = allTransactions.filter(
      (t) => t.returnedAt !== null
    ).length;

    const { allItems, weekTrending } = this.buildBookPopularityList({
      books,
      events: recentEvents,
      transactions: allTransactions,
      now,
    });

    const mostViewed = [...allItems]
      .filter((i) => i.views > 0)
      .sort((a, b) => b.views - a.views)
      .slice(0, 4);
    const mostBorrowed = [...allItems]
      .filter((i) => i.borrows > 0)
      .sort((a, b) => b.borrows - a.borrows)
      .slice(0, 4);
    const mostSearched = [...allItems]
      .filter((i) => i.searches > 0)
      .sort((a, b) => b.searches - a.searches)
      .slice(0, 4);
    const trendingWeek = weekTrending.slice(0, 4);

    // Aggregate reading trends (privacy-safe)
    const bookById = new Map(books.map((b) => [b.id, b]));
    const catMap = new Map<
      string,
      { category: string; interactions: number; borrows: number; studentCount: number; facultyCount: number }
    >();
    const subjMap = new Map<string, number>();

    const touchCat = (cat: string) => {
      let row = catMap.get(cat);
      if (!row) {
        row = {
          category: cat,
          interactions: 0,
          borrows: 0,
          studentCount: 0,
          facultyCount: 0,
        };
        catMap.set(cat, row);
      }
      return row;
    };

    let studentTotal = 0;
    let facultyTotal = 0;

    for (const ev of recentEvents) {
      const cat = ev.category || (ev.bookId ? bookById.get(ev.bookId)?.category : null);
      if (cat) {
        const row = touchCat(cat);
        row.interactions += 1;
        if (ev.userRole === "STUDENT") {
          row.studentCount += 1;
          studentTotal += 1;
        }
        if (ev.userRole === "FACULTY") {
          row.facultyCount += 1;
          facultyTotal += 1;
        }
      }
      if (ev.subject) {
        subjMap.set(ev.subject, (subjMap.get(ev.subject) ?? 0) + 1);
      }
    }

    for (const tx of allTransactions) {
      const row = touchCat(tx.bookCopy.book.category);
      row.borrows += 1;
      row.interactions += 1;
      if (tx.borrower.role === "STUDENT") {
        row.studentCount += 1;
        studentTotal += 1;
      }
      if (tx.borrower.role === "FACULTY") {
        row.facultyCount += 1;
        facultyTotal += 1;
      }
      for (const s of tx.bookCopy.book.subjects.slice(0, 2)) {
        subjMap.set(s, (subjMap.get(s) ?? 0) + 1);
      }
    }

    // Fallback to catalogue distribution if no events recorded yet so community category chart stays factual
    if (catMap.size === 0) {
      for (const b of books) {
        touchCat(b.category);
      }
    }

    const catList = Array.from(catMap.values());
    const popularCategories = [...catList]
      .sort((a, b) => b.interactions + b.borrows - (a.interactions + a.borrows))
      .slice(0, 6)
      .map((c) => ({
        category: c.category,
        interactions: c.interactions,
        borrows: c.borrows,
      }));

    const popularSubjects = Array.from(subjMap.entries())
      .sort(([, a], [, b]) => b - a)
      .slice(0, 6)
      .map(([subject, interactions]) => ({ subject, interactions }));

    // Privacy-safe Student / Faculty category trends only when sufficient aggregate volume (>= 2)
    const studentCategories =
      studentTotal >= 2
        ? [...catList]
            .filter((c) => c.studentCount > 0)
            .sort((a, b) => b.studentCount - a.studentCount)
            .slice(0, 4)
            .map((c) => ({ category: c.category, count: c.studentCount }))
        : [];

    const facultyCategories =
      facultyTotal >= 2
        ? [...catList]
            .filter((c) => c.facultyCount > 0)
            .sort((a, b) => b.facultyCount - a.facultyCount)
            .slice(0, 4)
            .map((c) => ({ category: c.category, count: c.facultyCount }))
        : [];

    const booksInDemand = [...allItems]
      .filter((i) => i.demandScore > 0 || i.book.availableCopies <= 1)
      .sort((a, b) => b.demandScore - a.demandScore)
      .slice(0, 6);

    const milestones: PublicInsightsPayload["milestones"] = [];
    if (allTransactions.length >= 1) {
      milestones.push({
        id: "total-borrowings",
        title: "Total Successful Borrowings",
        value: allTransactions.length,
        unit: "loans",
        description: "Recorded library book issues completed via NexusLib.",
      });
    }
    if (totalReturnedAllTime >= 1) {
      milestones.push({
        id: "total-returns",
        title: "Books Successfully Returned",
        value: totalReturnedAllTime,
        unit: "returns",
        description: "Copies safely checked back in for the community.",
      });
    }
    if (books.length >= 5) {
      milestones.push({
        id: "catalogue-titles",
        title: "Curated Catalogue Titles",
        value: books.length,
        unit: "titles",
        description: `${totalCopiesCount} physical copies indexed across subjects.`,
      });
    }
    if (newMembersThisMonthCount >= 1) {
      milestones.push({
        id: "new-members-month",
        title: "New Members This Month",
        value: newMembersThisMonthCount,
        unit: "members",
        description: "Readers joined in the past 30 days.",
      });
    }

    const payload: PublicInsightsPayload = {
      generatedAt: now.toISOString(),
      community: {
        onlineMembers: presence.onlineMembers,
        registeredMembers: registeredMembersCount,
        totalTitles: books.length,
        totalCopies: totalCopiesCount,
        borrowedThisMonth,
        returnedThisMonth,
      },
      mostLoved: {
        mostViewed,
        mostBorrowed,
        mostSearched,
        trendingWeek,
      },
      readingTrends: {
        popularCategories,
        popularSubjects,
        studentCategories,
        facultyCategories,
        roleTrendsNote:
          studentCategories.length > 0 || facultyCategories.length > 0
            ? "Aggregate role-level reading interest (no personal identities included)."
            : "Student & Faculty category breakdown will appear once enough aggregate activity is recorded.",
      },
      booksInDemand,
      milestones,
    };

    this.publicCache = {
      expiresAt: now.getTime() + CACHE_TTL_MS,
      payload,
    };

    return payload;
  }
}

export const analyticsService = new AnalyticsService();
