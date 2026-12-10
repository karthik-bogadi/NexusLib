import type {
  AIQueryAnalysis,
  BookFilterOptions,
  DiscoveryResult,
} from "../types/book.js";
import { BookService, bookService } from "./bookService.js";
import {
  type GroqServiceOptions,
  GroqUnavailableError,
  rerankCandidatesWithGroq,
  understandQueryWithGroq,
} from "./groqService.js";
import {
  type AIRerankOverride,
  analyzeQueryWithKeywordFallback,
  scoreAndRankBooks,
  tokenizeText,
} from "./recommendationService.js";

export interface DiscoveryDependencies {
  books?: BookService;
  groqOptions?: GroqServiceOptions;
  understandFn?: typeof understandQueryWithGroq;
  rerankFn?: typeof rerankCandidatesWithGroq;
}

export class DiscoveryService {
  private readonly books: BookService;
  private readonly groqOptions?: GroqServiceOptions;
  private readonly understandFn: typeof understandQueryWithGroq;
  private readonly rerankFn: typeof rerankCandidatesWithGroq;

  constructor(deps?: DiscoveryDependencies) {
    this.books = deps?.books ?? bookService;
    if (deps?.groqOptions) {
      this.groqOptions = deps.groqOptions;
    }
    this.understandFn = deps?.understandFn ?? understandQueryWithGroq;
    this.rerankFn = deps?.rerankFn ?? rerankCandidatesWithGroq;
  }

  async discoverBooks(
    query: string,
    filters: BookFilterOptions = {}
  ): Promise<DiscoveryResult> {
    const facets = await this.books.getFacets();

    let analysis: AIQueryAnalysis;
    let fallbackUsed = false;
    let fallbackReason: string | null = null;

    try {
      analysis = await this.understandFn(query, facets.categories, this.groqOptions);
    } catch (err) {
      fallbackUsed = true;
      fallbackReason =
        err instanceof GroqUnavailableError
          ? err.reason
          : "AI service is temporarily unavailable; using keyword-based library matching.";
      console.warn(
        `[Discovery] Falling back to keyword analysis: ${fallbackReason}`
      );
      analysis = analyzeQueryWithKeywordFallback(query, facets.categories);
    }

    const keywordTokens = analysis.keywords.flatMap((kw) => tokenizeText(kw));
    const searchTerms = Array.from(
      new Set([
        ...tokenizeText(query),
        analysis.detectedSubject,
        ...analysis.keywords,
        ...keywordTokens,
        ...analysis.relatedConcepts,
        ...(analysis.authorHint ? [analysis.authorHint] : []),
      ])
    ).filter((term) => term.length >= 2 && term.toLowerCase() !== "general library catalogue");

    const candidates = await this.books.findCandidatesForDiscovery(searchTerms, filters);

    let aiOverrides: Map<string, AIRerankOverride> | undefined;
    if (!fallbackUsed && candidates.length > 0) {
      try {
        aiOverrides = await this.rerankFn(query, analysis, candidates, this.groqOptions);
      } catch {
        // Keep deterministic ranking if secondary rerank step fails
        aiOverrides = undefined;
      }
    }

    const recommendedBooks = scoreAndRankBooks(candidates, query, analysis, aiOverrides).slice(
      0,
      12
    );

    console.info(
      `[Discovery] subject="${analysis.detectedSubject}" level="${analysis.learningLevel ?? "any"}" candidates=${candidates.length} recommended=${recommendedBooks.length} fallback=${fallbackUsed}`
    );

    return {
      query,
      interpretedQuery: analysis.interpretedQuery,
      detectedSubject: analysis.detectedSubject,
      relatedConcepts: analysis.relatedConcepts,
      keywords: analysis.keywords,
      learningLevel: analysis.learningLevel,
      recommendedBooks,
      totalResults: recommendedBooks.length,
      fallbackUsed,
      fallbackReason,
    };
  }
}

export const discoveryService = new DiscoveryService();
