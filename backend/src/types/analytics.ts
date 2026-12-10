import type { AnalyticsEventType, CopyStatus, UserRole } from "@prisma/client";
import type { AvailabilityInfo, BookRecord } from "./book.js";

export type AnalyticsRange = "today" | "7d" | "30d" | "90d" | "all";
export type DemandPressureLevel = "HIGH" | "MODERATE" | "LOW";

export interface AnalyticsEventInput {
  eventType: AnalyticsEventType;
  userId?: string | null;
  userRole?: UserRole | null;
  sessionKey?: string | null;
  bookId?: string | null;
  query?: string | null;
  category?: string | null;
  subject?: string | null;
  resultCount?: number | null;
}

export interface BookPopularityItem {
  book: BookRecord & { availability: AvailabilityInfo };
  views: number;
  searches: number;
  borrows: number;
  recentActivityCount: number;
  demandScore: number;
  demandPressure: DemandPressureLevel;
}

export interface AdminAnalyticsPayload {
  generatedAt: string;
  range: AnalyticsRange;
  sectionA: {
    booksCount: number;
    copies: {
      total: number;
      available: number;
      borrowed: number;
      maintenance: number;
      lost: number;
    };
    loans: {
      active: number;
      overdue: number;
      returned: number;
    };
    users: {
      total: number;
      admins: number;
      students: number;
      faculty: number;
    };
  };
  engagement: {
    onlineMembers: number;
    onlineVisitors: number;
    onlineTotal: number;
    presenceThresholdSeconds: number;
    activeMembersToday: number;
    dailyActiveMembers: number;
    weeklyActiveMembers: number;
    monthlyActiveMembers: number;
    totalSearches: number;
    totalBookViews: number;
    zeroResultSearches: number;
    registrationsOverTime: Array<{
      date: string;
      count: number;
      students: number;
      faculty: number;
    }>;
    peakUsageHours: Array<{ hour: number; count: number }>;
    roleEngagement: Array<{
      role: UserRole | "VISITOR";
      events: number;
      searches: number;
      views: number;
      borrows: number;
    }>;
  };
  popularityAndDemand: {
    mostViewed: BookPopularityItem[];
    mostSearched: BookPopularityItem[];
    mostBorrowed: BookPopularityItem[];
    trendingWeek: BookPopularityItem[];
    trendingMonth: BookPopularityItem[];
    leastAccessed: BookPopularityItem[];
    highDemandLowAvailability: BookPopularityItem[];
    demandPressureFormula: string;
  };
  circulation: {
    issuedToday: number;
    returnedToday: number;
    issuedThisWeek: number;
    returnedThisWeek: number;
    issuedThisMonth: number;
    returnedThisMonth: number;
    currentlyBorrowed: number;
    overdueBooks: number;
    averageBorrowDurationDays: number | null;
    monthlyTrends: Array<{ month: string; issued: number; returned: number }>;
    studentVsFaculty: Array<{
      role: "STUDENT" | "FACULTY" | "ADMIN";
      active: number;
      total: number;
      overdue: number;
    }>;
    topBorrowers: Array<{
      userId: string;
      name: string;
      role: UserRole;
      department: string | null;
      totalBorrows: number;
      activeBorrows: number;
      overdueBorrows: number;
    }>;
  };
  inventory: {
    availableCopies: number;
    borrowedCopies: number;
    maintenanceCopies: number;
    lostCopies: number;
    zeroAvailableBooks: Array<BookRecord & { availability: AvailabilityInfo }>;
    singleAvailableBooks: Array<BookRecord & { availability: AvailabilityInfo }>;
    maintenanceBooks: Array<{
      bookId: string;
      title: string;
      author: string;
      copyCode: string;
      condition: string | null;
      notes: string | null;
    }>;
    damagedBooks: Array<{
      bookId: string;
      title: string;
      author: string;
      copyCode: string;
      condition: string | null;
      status: CopyStatus;
    }>;
    neverBorrowedBooks: Array<BookRecord & { availability: AvailabilityInfo }>;
    categoryDistribution: Array<{
      category: string;
      titlesCount: number;
      totalCopies: number;
      availableCopies: number;
    }>;
    collectionGrowth: Array<{
      month: string;
      addedTitles: number;
      cumulativeTitles: number;
    }>;
    alerts: Array<{ severity: "warning" | "info"; message: string }>;
  };
  readingTrends: {
    mostExploredCategories: Array<{
      category: string;
      searches: number;
      views: number;
      borrows: number;
      totalScore: number;
    }>;
    popularSubjects: Array<{
      subject: string;
      interactions: number;
      borrows: number;
    }>;
    studentInterests: Array<{
      category: string;
      interactions: number;
      borrows: number;
    }>;
    facultyInterests: Array<{
      category: string;
      interactions: number;
      borrows: number;
    }>;
    categoryBorrowingTrends: Array<{
      category: string;
      thisMonth: number;
      previousMonth: number;
    }>;
    risingCategories: Array<{
      category: string;
      currentCount: number;
      previousCount: number;
      growthLabel: string;
    }>;
  };
  unfulfilledSearches: {
    totalZeroResultSearches: number;
    zeroResultQueries: Array<{
      query: string;
      count: number;
      lastSearchedAt: string;
    }>;
    lowResultQueries: Array<{
      query: string;
      count: number;
      avgResults: number;
    }>;
    missingSubjects: Array<{ term: string; searchCount: number }>;
    privacyNote: string;
  };
  purchaseSuggestions: {
    suggestions: Array<{
      type: "ADDITIONAL_COPIES" | "NEW_ACQUISITION" | "CATEGORY_EXPANSION";
      priority: "HIGH" | "MEDIUM";
      title: string;
      bookId?: string;
      category?: string;
      reason: string;
      evidence: string;
    }>;
  };
  heatmap: {
    cells: Array<{ dayOfWeek: number; hourOfDay: number; count: number }>;
    maxCount: number;
    peakWindow: string | null;
  };
  nexoraIntelligence: {
    summaryBullets: string[];
    dataSufficiency: "sufficient" | "limited";
    note: string;
  };
}

export interface PublicInsightsPayload {
  generatedAt: string;
  community: {
    onlineMembers: number;
    registeredMembers: number;
    totalTitles: number;
    totalCopies: number;
    borrowedThisMonth: number;
    returnedThisMonth: number;
  };
  mostLoved: {
    mostViewed: BookPopularityItem[];
    mostBorrowed: BookPopularityItem[];
    mostSearched: BookPopularityItem[];
    trendingWeek: BookPopularityItem[];
  };
  readingTrends: {
    popularCategories: Array<{
      category: string;
      interactions: number;
      borrows: number;
    }>;
    popularSubjects: Array<{ subject: string; interactions: number }>;
    studentCategories: Array<{ category: string; count: number }>;
    facultyCategories: Array<{ category: string; count: number }>;
    roleTrendsNote: string;
  };
  booksInDemand: BookPopularityItem[];
  milestones: Array<{
    id: string;
    title: string;
    value: number;
    unit: string;
    description: string;
  }>;
}
