import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clearStoredAuthToken,
  discoverBooksWithAI,
  fetchAdminAnalytics,
  fetchBeyondBooksResources,
  fetchBookLocations,
  fetchDigitalShelf,
  fetchPublicInsights,
  getStoredAuthToken,
  getTabSessionKey,
  loginAccount,
  resolveLocationQr,
  runResearchCompass,
  sendNexoraMessage,
  setStoredAuthToken,
  updateFacultyResearchInterests,
} from "../src/api/booksApi.ts";
import {
  clearTrackedViewsForTests,
  shouldRecordBookView,
} from "../src/utils/analyticsTracker.ts";
import {
  copyTextToClipboard,
  EXAMPLE_DISCOVERY_QUERIES,
  formatLevelLabel,
  getCoverPalette,
  getInitials,
  hasActiveFilters,
  resolveBookAvailability,
} from "../src/utils/bookHelpers.ts";
import {
  buildConciseSpokenSummary,
  DEFAULT_SILENCE_TIMEOUT_MS,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  joinTranscriptSegments,
  mapSpeechErrorToMessage,
} from "../src/utils/voice.ts";

describe("Frontend bookHelpers utilities", () => {
  it("formats learning levels and initials cleanly", () => {
    assert.equal(formatLevelLabel("beginner"), "Beginner");
    assert.equal(formatLevelLabel(null), "All Levels");
    assert.equal(getInitials("Introduction to Algorithms"), "IT");
    assert.equal(getInitials("Python"), "PY");
    assert.equal(getInitials(""), "NL");
  });

  it("generates deterministic cover palettes by category", () => {
    const p1 = getCoverPalette("Machine Learning");
    const p2 = getCoverPalette("Machine Learning");
    assert.deepEqual(p1, p2);
    assert.ok(p1.bgStart.startsWith("#"));
  });

  it("detects active filters and exposes sample discovery prompts", () => {
    assert.equal(
      hasActiveFilters({
        category: "",
        author: "",
        availableOnly: false,
        level: "",
      }),
      false
    );
    assert.equal(
      hasActiveFilters({
        category: "Machine Learning",
        author: "",
        availableOnly: false,
        level: "",
      }),
      true
    );
    assert.equal(EXAMPLE_DISCOVERY_QUERIES.length, 4);
  });

  it("resolves book availability safely even when book.availability is omitted", () => {
    const computed = resolveBookAvailability({
      availableCopies: 3,
      totalCopies: 5,
    });
    assert.equal(computed.status, "available");
    assert.equal(computed.label, "3 of 5 copies available");

    const fromFallback = resolveBookAvailability(
      { availableCopies: 0, totalCopies: 2 },
      {
        status: "unavailable",
        availableCopies: 0,
        totalCopies: 2,
        label: "Checked out (0 of 2 available)",
      }
    );
    assert.equal(fromFallback.status, "unavailable");
    assert.equal(fromFallback.label, "Checked out (0 of 2 available)");
  });

  it("normalizes AI discovery responses even when book.availability is absent", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: {
            query: "I want books related to machine learning.",
            interpretedQuery: "Books related to machine learning",
            detectedSubject: "Machine Learning",
            relatedConcepts: ["deep learning"],
            keywords: ["machine learning"],
            learningLevel: null,
            totalResults: 1,
            fallbackUsed: false,
            fallbackReason: null,
            recommendedBooks: [
              {
                book: {
                  id: "bk_1",
                  title: "Machine Learning Basics",
                  author: "Test Author",
                  isbn: null,
                  description: "Introductory guide.",
                  category: "Machine Learning",
                  subjects: ["Machine Learning"],
                  keywords: ["machine learning"],
                  level: "beginner",
                  publisher: null,
                  publishedYear: 2024,
                  edition: null,
                  coverImageUrl: null,
                  shelfLocation: null,
                  totalCopies: 4,
                  availableCopies: 3,
                  isSample: true,
                  createdAt: "2026-01-01T00:00:00.000Z",
                  updatedAt: "2026-01-01T00:00:00.000Z",
                },
                relevanceScore: 0.9,
                relevanceReason: "Matches Machine Learning.",
                matchedKeywords: ["machine learning"],
                availability: {
                  status: "available",
                  availableCopies: 3,
                  totalCopies: 4,
                  label: "3 of 4 copies available",
                },
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )) as typeof fetch;

    try {
      const result = await discoverBooksWithAI("I want books related to machine learning.", {});
      assert.equal(result.recommendedBooks.length, 1);
      assert.equal(result.recommendedBooks[0]?.book.availability.status, "available");
      assert.equal(result.recommendedBooks[0]?.book.availability.label, "3 of 4 copies available");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("stores auth token in tab-scoped sessionStorage without touching localStorage", async () => {
    const sessionMap = new Map<string, string>();
    const localMap = new Map<string, string>([["nexuslib_auth_token", "other-tab-token"]]);
    (globalThis as { sessionStorage?: Storage }).sessionStorage = {
      getItem: (k: string) => sessionMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        sessionMap.set(k, v);
      },
      removeItem: (k: string) => {
        sessionMap.delete(k);
      },
      clear: () => sessionMap.clear(),
      key: () => null,
      length: 0,
    };
    (globalThis as { localStorage?: Storage }).localStorage = {
      getItem: (k: string) => localMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        localMap.set(k, v);
      },
      removeItem: (k: string) => {
        localMap.delete(k);
      },
      clear: () => localMap.clear(),
      key: () => null,
      length: 0,
    };

    const originalFetch = globalThis.fetch;
    let capturedAuthHeader = "";
    globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      capturedAuthHeader = headers.Authorization ?? "";
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            user: {
              id: "u_1",
              name: "Student Test",
              email: "stu@test.edu",
              role: "STUDENT",
              memberId: "STU-1",
              department: "CS",
              isActive: true,
              createdAt: "2026-01-01T00:00:00.000Z",
            },
            token: "jwt-sample-token",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    try {
      setStoredAuthToken("tab-scoped-jwt");
      assert.equal(getStoredAuthToken(), "tab-scoped-jwt");
      const loginRes = await loginAccount({ email: "stu@test.edu", password: "Password123!" });
      assert.equal(capturedAuthHeader, "Bearer tab-scoped-jwt");
      assert.equal(loginRes.user.role, "STUDENT");
      clearStoredAuthToken();
      assert.equal(getStoredAuthToken(), null);
      // Verify localStorage was left completely untouched
      assert.equal(localMap.get("nexuslib_auth_token"), "other-tab-token");
    } finally {
      globalThis.fetch = originalFetch;
      delete (globalThis as { sessionStorage?: Storage }).sessionStorage;
      delete (globalThis as { localStorage?: Storage }).localStorage;
    }
  });

  it("copies QR token text to clipboard cleanly", async () => {
    let copiedText = "";
    const originalNav = globalThis.navigator;
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        clipboard: {
          writeText: async (text: string) => {
            copiedText = text;
          },
        },
      },
    });
    try {
      const ok = await copyTextToClipboard("nxqr_sample_token_123456");
      assert.equal(ok, true);
      assert.equal(copiedText, "nxqr_sample_token_123456");
    } finally {
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: originalNav,
      });
    }
  });

  it("sends NEXORA chat payload cleanly and returns structured response", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: {
            reply: "Found 1 matching book.",
            intent: "search_books",
            fallbackUsed: false,
            books: [],
            context: { lastBookTitle: "Python Crash Course" },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )) as typeof fetch;

    try {
      const res = await sendNexoraMessage({
        message: "Find Python books",
        history: [],
        context: {},
      });
      assert.equal(res.intent, "search_books");
      assert.equal(res.context.lastBookTitle, "Python Crash Course");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("summarizes spoken responses concisely and handles unsupported browsers / mic errors cleanly", () => {
    const shortSummary = buildConciseSpokenSummary("**Found 2 books** in NexusLib.");
    assert.equal(shortSummary, "Found 2 books in NexusLib.");

    const longListSummary = buildConciseSpokenSummary(
      "I found 5 matching books in NexusLib.\n1. **Python Crash Course**\n2. **Fluent Python**",
      { booksCount: 5, topBookTitle: "Python Crash Course" }
    );
    assert.ok(longListSummary.includes("Python Crash Course"));
    assert.ok(longListSummary.includes("5 matching books"));

    assert.match(mapSpeechErrorToMessage("not-allowed"), /permission was denied/i);
    assert.match(mapSpeechErrorToMessage("no-speech"), /No speech/i);
    assert.equal(isSpeechRecognitionSupported(), false);
    assert.equal(isSpeechSynthesisSupported(), false);

    // Continuous transcript accumulation across pauses & sufficiently long silence threshold
    assert.ok(DEFAULT_SILENCE_TIMEOUT_MS >= 2500);
    const merged = joinTranscriptSegments(
      "Find beginner books",
      "about machine learning",
      "",
      "  in Python  "
    );
    assert.equal(merged, "Find beginner books about machine learning in Python");
  });

  it("deduplicates rapid book views and fetches analytics endpoints cleanly", async () => {
    clearTrackedViewsForTests();
    const sessionKey = getTabSessionKey();
    assert.ok(sessionKey.length >= 8);
    assert.equal(shouldRecordBookView("bk_123", 1000), true);
    assert.equal(shouldRecordBookView("bk_123", 2500), false);
    assert.equal(shouldRecordBookView("bk_123", 7000), true);

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request) => {
      const target = String(url);
      if (target.includes("/api/analytics/public")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              generatedAt: new Date().toISOString(),
              community: {
                onlineMembers: 2,
                registeredMembers: 10,
                totalTitles: 15,
                totalCopies: 30,
                borrowedThisMonth: 4,
                returnedThisMonth: 2,
              },
              mostLoved: {
                mostViewed: [],
                mostBorrowed: [],
                mostSearched: [],
                trendingWeek: [],
              },
              readingTrends: {
                popularCategories: [],
                popularSubjects: [],
                studentCategories: [],
                facultyCategories: [],
                roleTrendsNote: "",
              },
              booksInDemand: [],
              milestones: [],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            generatedAt: new Date().toISOString(),
            range: "30d",
            sectionA: {
              booksCount: 15,
              copies: { total: 30, available: 25, borrowed: 5, maintenance: 0, lost: 0 },
              loans: { active: 5, overdue: 0, returned: 3 },
              users: { total: 10, admins: 1, students: 7, faculty: 2 },
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    try {
      const pub = await fetchPublicInsights();
      assert.equal(pub.community.onlineMembers, 2);
      assert.equal(pub.community.totalTitles, 15);

      const adm = await fetchAdminAnalytics("30d");
      assert.equal(adm.sectionA.booksCount, 15);
      assert.equal(adm.range, "30d");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("queries Beyond Books independent resource endpoint cleanly", async () => {
    const originalFetch = globalThis.fetch;
    let calledUrl = "";
    globalThis.fetch = (async (url: string | URL | Request) => {
      calledUrl = String(url);
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            resources: [
              {
                id: "res_1",
                categoryId: "cat_1",
                categoryName: "Video Equipment",
                name: "Tripod",
                description: "Adjustable tripod",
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
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    try {
      const res = await fetchBeyondBooksResources({
        q: "Tripod",
        availableOnly: true,
        freeOnly: "free",
      });
      assert.ok(calledUrl.includes("/api/beyond-books/resources"));
      assert.ok(calledUrl.includes("availableOnly=true"));
      assert.equal(res.resources.length, 1);
      assert.equal(res.resources[0]!.name, "Tripod");
      assert.equal(res.resources[0]!.availableQuantity, 2);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("parses NEXORA Beyond Books navigation payload cleanly", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            reply: "Opening **Beyond Books** (Resource Catalogue).",
            intent: "navigate_to",
            language: "en",
            fallbackUsed: false,
            uiAction: {
              type: "NAVIGATE",
              navigation: {
                kind: "view",
                view: "beyondBooks",
                beyondBooksTab: "catalogue",
                label: "Beyond Books",
              },
            },
            context: {},
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    try {
      const response = await sendNexoraMessage({ message: "Open Beyond Books" });
      assert.equal(response.intent, "navigate_to");
      assert.equal(response.uiAction?.type, "NAVIGATE");
      if (response.uiAction?.type === "NAVIGATE") {
        assert.equal(response.uiAction.navigation.view, "beyondBooks");
        assert.equal(response.uiAction.navigation.beyondBooksTab, "catalogue");
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("queries Smart Book Locator & Digital Shelf endpoints and parses locator navigation", async () => {
    const originalFetch = globalThis.fetch;
    const calledUrls: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request) => {
      const u = String(url);
      calledUrls.push(u);
      if (u.includes("/api/locations/digital-shelf")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              categories: ["Programming Languages"],
              buildings: [],
              racks: [],
              shelves: [],
              floorMaps: [],
              summary: {
                totalSlots: 8,
                assignedSlots: 6,
                availableCopies: 5,
                borrowedCopies: 1,
                unassignedCopiesCount: 0,
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (u.includes("/api/locations/books/")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              book: { id: "bk_1", title: "Python Crash Course" },
              summary: {
                totalCopies: 1,
                availableCopies: 1,
                borrowedCopies: 0,
                lostCopies: 0,
                maintenanceCopies: 0,
                assignedCopies: 1,
                unassignedCopies: 0,
              },
              copies: [],
              floorMaps: [],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (u.includes("/api/locations/qr/resolve")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: { kind: "SHELF" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            reply: "Opening **Digital Library Shelf · Rack A03**.",
            intent: "navigate_to",
            language: "en",
            fallbackUsed: false,
            uiAction: {
              type: "NAVIGATE",
              navigation: {
                kind: "view",
                view: "locator",
                locatorTab: "shelf",
                rackCode: "A03",
                label: "Digital Library Shelf · Rack A03",
              },
            },
            context: {},
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    try {
      const shelf = await fetchDigitalShelf({ category: "Programming Languages", availableOnly: true });
      assert.equal(shelf.summary.assignedSlots, 6);
      assert.ok(calledUrls[0]!.includes("/api/locations/digital-shelf"));

      const bookLoc = await fetchBookLocations("bk_1");
      assert.equal(bookLoc.summary.assignedCopies, 1);

      const qr = await resolveLocationQr("nxsh_test1234567890");
      assert.equal(qr.kind, "SHELF");

      const nav = await sendNexoraMessage({ message: "Navigate to Rack A03" });
      assert.equal(nav.uiAction?.type, "NAVIGATE");
      if (nav.uiAction?.type === "NAVIGATE") {
        assert.equal(nav.uiAction.navigation.view, "locator");
        assert.equal(nav.uiAction.navigation.rackCode, "A03");
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("supports Research Compass queries, faculty interest updates, and SWITCH_MODE actions", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes("/api/research/compass")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              query: "AI research",
              language: "en",
              fallbackUsed: false,
              interestProfile: {
                primaryInterest: "Artificial Intelligence",
                hierarchyPath: ["Artificial Intelligence", "Machine Learning"],
                domains: ["Machine Learning"],
                academicLevel: "beginner",
                keywords: ["ai", "ml"],
              },
              recommendedDirections: [],
              papers: [],
              libraryBooks: [],
              matchedFaculty: [],
              skills: [],
              roadmap: [],
              opportunities: [],
              emailDrafts: [],
              mindMap: { id: "root", label: "Artificial Intelligence", kind: "ROOT", children: [] },
              retrievalWarnings: [],
              generatedAt: new Date().toISOString(),
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (u.includes("/api/auth/me/research-interests")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              user: {
                id: "u_fac",
                name: "Dr. Meera",
                email: "meera@uni.edu",
                role: "FACULTY",
                memberId: "FAC-1",
                department: "AI",
                researchInterests: ["AI", "Computer Vision"],
                isActive: true,
                createdAt: new Date().toISOString(),
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            reply: "Switching to Research Compass.",
            intent: "navigate_to",
            language: "en",
            fallbackUsed: false,
            uiAction: {
              type: "SWITCH_MODE",
              targetMode: "research",
            },
            context: {},
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    try {
      const compass = await runResearchCompass({ query: "AI research", academicLevel: "beginner" });
      assert.equal(compass.interestProfile.primaryInterest, "Artificial Intelligence");

      const fac = await updateFacultyResearchInterests({
        researchInterests: ["AI", "Computer Vision"],
      });
      assert.deepEqual(fac.user.researchInterests, ["AI", "Computer Vision"]);

      const switchRes = await sendNexoraMessage({ message: "Open Research Compass" });
      assert.equal(switchRes.uiAction?.type, "SWITCH_MODE");
      if (switchRes.uiAction?.type === "SWITCH_MODE") {
        assert.equal(switchRes.uiAction.targetMode, "research");
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
