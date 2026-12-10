import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  GroqUnavailableError,
  rerankCandidatesWithGroq,
  understandQueryWithGroq,
} from "../src/services/groqService.js";
import {
  analyzeQueryWithKeywordFallback,
  formatAvailability,
  scoreAndRankBooks,
} from "../src/services/recommendationService.js";
import type { AIQueryAnalysis, BookRecord } from "../src/types/book.js";

function makeBook(overrides: Partial<BookRecord> & { id: string; title: string }): BookRecord {
  const now = new Date("2026-01-01T00:00:00.000Z");
  return {
    author: "Test Author",
    isbn: null,
    description: "Comprehensive academic book.",
    category: "Computer Science",
    subjects: ["Computer Science"],
    keywords: [],
    level: "intermediate",
    publisher: "Academic Press",
    publishedYear: 2023,
    edition: "1st Edition",
    coverImageUrl: null,
    shelfLocation: "CS-100",
    totalCopies: 3,
    availableCopies: 2,
    isSample: true,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe("Availability formatting", () => {
  it("reports available, limited, and unavailable statuses accurately", () => {
    assert.deepEqual(formatAvailability({ availableCopies: 3, totalCopies: 5 }), {
      status: "available",
      availableCopies: 3,
      totalCopies: 5,
      label: "3 of 5 copies available",
    });

    assert.deepEqual(formatAvailability({ availableCopies: 1, totalCopies: 4 }), {
      status: "limited",
      availableCopies: 1,
      totalCopies: 4,
      label: "Limited (1 of 4 available)",
    });

    assert.deepEqual(formatAvailability({ availableCopies: 0, totalCopies: 2 }), {
      status: "unavailable",
      availableCopies: 0,
      totalCopies: 2,
      label: "Checked out (0 of 2 available)",
    });
  });
});

describe("Keyword fallback query analyzer", () => {
  it("extracts subject, keywords, and beginner level for natural-language ML query", () => {
    const analysis = analyzeQueryWithKeywordFallback(
      "I want books to learn machine learning from basics.",
      ["Machine Learning", "Cloud Computing"]
    );

    assert.equal(analysis.detectedSubject, "Machine Learning");
    assert.equal(analysis.learningLevel, "beginner");
    assert.ok(analysis.keywords.includes("machine learning"));
    assert.ok(analysis.interpretedQuery.toLowerCase().includes("beginner"));
  });

  it("extracts reference level for DSA reference query", () => {
    const analysis = analyzeQueryWithKeywordFallback(
      "I need reference books for data structures and algorithms."
    );

    assert.equal(analysis.learningLevel, "reference");
    assert.equal(analysis.detectedSubject, "Algorithms & Data Structures");
    assert.ok(analysis.keywords.includes("algorithms"));
    assert.ok(analysis.keywords.includes("data structures"));
  });

  it("extracts English academic subjects and keywords from Telugu natural-language queries", () => {
    const pyAnalysis = analyzeQueryWithKeywordFallback("నాకు పైథాన్ పుస్తకాలు కావాలి");
    assert.equal(pyAnalysis.detectedSubject, "Programming Languages");
    assert.ok(pyAnalysis.keywords.includes("python"));

    const mlAnalysis = analyzeQueryWithKeywordFallback("మెషిన్ లెర్నింగ్ ప్రారంభ పుస్తకాలు");
    assert.equal(mlAnalysis.detectedSubject, "Machine Learning");
    assert.equal(mlAnalysis.learningLevel, "beginner");
    assert.ok(mlAnalysis.keywords.includes("machine learning"));
  });
});

describe("Recommendation ranking", () => {
  it("prioritizes matching level, subject, keywords, and available copies", () => {
    const beginnerML = makeBook({
      id: "book-ml-beginner",
      title: "Hands-On Machine Learning",
      author: "Aurélien Géron",
      category: "Machine Learning",
      subjects: ["Machine Learning", "Python"],
      keywords: ["machine learning", "basics", "beginner", "neural networks"],
      level: "beginner",
      totalCopies: 5,
      availableCopies: 3,
    });

    const advancedMLUnavailable = makeBook({
      id: "book-ml-advanced",
      title: "Statistical Pattern Recognition Theory",
      author: "Christopher Bishop",
      category: "Machine Learning",
      subjects: ["Machine Learning", "Theory"],
      keywords: ["bayesian", "theory"],
      level: "advanced",
      totalCopies: 2,
      availableCopies: 0,
    });

    const unrelated = makeBook({
      id: "book-db",
      title: "Database Internals",
      author: "Alex Petrov",
      category: "Databases",
      subjects: ["Databases", "SQL"],
      keywords: ["storage", "b-tree"],
      level: "intermediate",
      totalCopies: 4,
      availableCopies: 4,
    });

    const analysis: AIQueryAnalysis = {
      interpretedQuery: "Beginner-friendly machine learning books",
      detectedSubject: "Machine Learning",
      relatedConcepts: ["neural networks", "supervised learning"],
      keywords: ["machine learning", "basics", "beginner"],
      learningLevel: "beginner",
      authorHint: null,
    };

    const ranked = scoreAndRankBooks(
      [advancedMLUnavailable, unrelated, beginnerML],
      "I want beginner machine learning basics",
      analysis
    );

    assert.equal(ranked.length, 2);
    assert.equal(ranked[0]?.book.id, "book-ml-beginner");
    assert.equal(ranked[1]?.book.id, "book-ml-advanced");
    assert.ok(ranked[0]!.relevanceScore > ranked[1]!.relevanceScore);
    assert.ok(ranked[0]!.relevanceReason.includes("3 of 5 copies available"));
  });
});

describe("Groq AI service integration & resilience", () => {
  it("parses structured JSON query understanding from Groq response", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  interpretedQuery: "Find beginner books on machine learning fundamentals.",
                  detectedSubject: "Machine Learning",
                  relatedConcepts: ["supervised learning", "neural networks"],
                  keywords: ["machine learning", "scikit-learn", "basics"],
                  learningLevel: "beginner",
                  authorHint: null,
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );

    const result = await understandQueryWithGroq(
      "I want books to learn machine learning from basics.",
      ["Machine Learning", "Databases"],
      {
        apiKey: "test-key-not-real",
        model: "llama-3.3-70b-versatile",
        fetchFn: mockFetch,
      }
    );

    assert.equal(result.detectedSubject, "Machine Learning");
    assert.equal(result.learningLevel, "beginner");
    assert.deepEqual(result.keywords, ["machine learning", "scikit-learn", "basics"]);
  });

  it("throws GroqUnavailableError when API key is missing, rate limited, or returns malformed JSON", async () => {
    await assert.rejects(
      () =>
        understandQueryWithGroq("python books", [], {
          apiKey: "",
        }),
      GroqUnavailableError
    );

    const rateLimitFetch: typeof fetch = async () =>
      new Response("rate limited", { status: 429 });
    await assert.rejects(
      () =>
        understandQueryWithGroq("python books", [], {
          apiKey: "test-key",
          fetchFn: rateLimitFetch,
        }),
      /rate limit/i
    );

    const badJsonFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "not valid json at all" } }],
        }),
        { status: 200 }
      );
    await assert.rejects(
      () =>
        understandQueryWithGroq("python books", [], {
          apiKey: "test-key",
          fetchFn: badJsonFetch,
        }),
      GroqUnavailableError
    );
  });

  it("discards any hallucinated book IDs returned by Groq reranker", async () => {
    const realBook = makeBook({
      id: "real-db-id-1",
      title: "Python Crash Course",
      category: "Programming Languages",
    });

    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  ranked: [
                    {
                      id: "invented-hallucinated-id",
                      relevanceReason: "Fake book invented by LLM",
                    },
                    {
                      id: "real-db-id-1",
                      relevanceReason: "Clear project-based Python explanations.",
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200 }
      );

    const overrides = await rerankCandidatesWithGroq(
      "Explain Python programming",
      {
        interpretedQuery: "Books explaining Python programming",
        detectedSubject: "Python",
        relatedConcepts: [],
        keywords: ["python"],
        learningLevel: null,
        authorHint: null,
      },
      [realBook],
      {
        apiKey: "test-key",
        fetchFn: mockFetch,
      }
    );

    assert.equal(overrides.has("invented-hallucinated-id"), false);
    assert.equal(overrides.has("real-db-id-1"), true);
    assert.equal(
      overrides.get("real-db-id-1")?.relevanceReason,
      "Clear project-based Python explanations."
    );
  });
});
