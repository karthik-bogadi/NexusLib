import type { AIQueryAnalysis, BookRecord, LearningLevel } from "../types/book.js";
import type { AIRerankOverride } from "./recommendationService.js";
import { parseLearningLevel, sanitizeText } from "../utils/validation.js";

const GROQ_CHAT_COMPLETIONS_URL = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_GROQ_TIMEOUT_MS = 8000;
const FALLBACK_GROQ_MODELS = ["openai/gpt-oss-20b", "qwen/qwen3.8-27b"] as const;

let cachedResolvedModel: string | null = null;

export interface GroqServiceOptions {
  apiKey?: string | undefined;
  model?: string | undefined;
  timeoutMs?: number | undefined;
  fetchFn?: typeof fetch | undefined;
}

export class GroqUnavailableError extends Error {
  public readonly reason: string;

  constructor(reason: string) {
    super(reason);
    this.name = "GroqUnavailableError";
    this.reason = reason;
  }
}

interface GroqChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
}

function resolveGroqConfig(options?: GroqServiceOptions): {
  apiKey: string;
  model: string;
  timeoutMs: number;
  fetchFn: typeof fetch;
} {
  const apiKey = (options?.apiKey ?? process.env.groq_ai_api ?? "").trim();
  if (!apiKey) {
    throw new GroqUnavailableError("AI service is not configured.");
  }

  const model = (options?.model ?? process.env.GROQ_MODEL ?? "llama-3.3-70b-versatile").trim();
  const timeoutMs = options?.timeoutMs ?? DEFAULT_GROQ_TIMEOUT_MS;
  const fetchFn = options?.fetchFn ?? fetch;

  return { apiKey, model, timeoutMs, fetchFn };
}

function extractJsonObject(rawContent: string): unknown {
  const trimmed = rawContent.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // Strip markdown code fences if a model wraps JSON in ```json ... ```
    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch && fenceMatch[1]) {
      return JSON.parse(fenceMatch[1].trim());
    }
    const firstBrace = trimmed.indexOf("{");
    const lastBrace = trimmed.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    }
    throw new Error("Response did not contain valid JSON");
  }
}

function cleanStringList(raw: unknown, maxItems: number): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item === "string") {
      const cleaned = sanitizeText(item).slice(0, 60);
      if (cleaned.length >= 2) {
        const key = cleaned.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          result.push(cleaned);
        }
      }
    }
    if (result.length >= maxItems) {
      break;
    }
  }
  return result;
}

async function sendChatCompletion(
  apiKey: string,
  model: string,
  timeoutMs: number,
  fetchFn: typeof fetch,
  messages: Array<{ role: "system" | "user"; content: string }>
): Promise<Response> {
  try {
    return await fetchFn(GROQ_CHAT_COMPLETIONS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        max_completion_tokens: 1400,
        response_format: { type: "json_object" },
        messages,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
      throw new GroqUnavailableError("AI request timed out.");
    }
    throw new GroqUnavailableError("Unable to reach AI discovery service.");
  }
}

async function callGroqJson(
  messages: Array<{ role: "system" | "user"; content: string }>,
  options?: GroqServiceOptions
): Promise<unknown> {
  const { apiKey, model, timeoutMs, fetchFn } = resolveGroqConfig(options);

  // Use cached active fallback model only when no explicit test model override was supplied
  const initialModel =
    !options?.model && cachedResolvedModel ? cachedResolvedModel : model;

  let response = await sendChatCompletion(apiKey, initialModel, timeoutMs, fetchFn, messages);

  // If configured GROQ_MODEL returns 404 (deprecated/unavailable on account), try active Groq models
  if (response.status === 404 && !options?.model) {
    for (const fallbackModel of FALLBACK_GROQ_MODELS) {
      if (fallbackModel === initialModel) continue;
      const retryRes = await sendChatCompletion(
        apiKey,
        fallbackModel,
        timeoutMs,
        fetchFn,
        messages
      );
      response = retryRes;
      if (retryRes.ok) {
        cachedResolvedModel = fallbackModel;
        console.warn(
          `Configured GROQ_MODEL '${model}' returned 404; using active Groq model '${fallbackModel}'.`
        );
        break;
      }
      if (retryRes.status !== 404) {
        break;
      }
    }
  }

  if (response.status === 429) {
    throw new GroqUnavailableError("AI service rate limit reached.");
  }
  if (response.status === 401 || response.status === 403) {
    throw new GroqUnavailableError("AI service authentication failed.");
  }
  if (!response.ok) {
    throw new GroqUnavailableError(`AI service returned status ${response.status}.`);
  }

  let payload: GroqChatCompletionResponse;
  try {
    payload = (await response.json()) as GroqChatCompletionResponse;
  } catch {
    throw new GroqUnavailableError("AI service returned unreadable response.");
  }

  const content = payload.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.trim().length === 0) {
    throw new GroqUnavailableError("AI service returned an empty response.");
  }

  try {
    return extractJsonObject(content);
  } catch {
    throw new GroqUnavailableError("AI service returned malformed JSON.");
  }
}

export async function invokeGroqStructuredJson(
  messages: Array<{ role: "system" | "user"; content: string }>,
  options?: GroqServiceOptions
): Promise<unknown> {
  return callGroqJson(messages, options);
}

export async function understandQueryWithGroq(
  query: string,
  catalogueCategories: string[],
  options?: GroqServiceOptions
): Promise<AIQueryAnalysis> {
  const categoryList =
    catalogueCategories.length > 0
      ? catalogueCategories.join(", ")
      : "Machine Learning, Cloud Computing, Distributed Systems, Programming Languages, Algorithms & Data Structures, Databases, Software Engineering, Mathematics & AI";

  const systemPrompt = [
    "You are NexusLib's library query-understanding assistant.",
    "Analyze the student or researcher's natural-language book request (which may be in English or Telugu).",
    "NEVER invent book titles, authors, ISBNs, availability, or catalogue entries.",
    "Always output English academic detectedSubject, relatedConcepts, and keywords that match our English PostgreSQL library catalogue.",
    `Available library categories include: ${categoryList}.`,
    "Respond ONLY with a valid JSON object matching this exact schema:",
    JSON.stringify({
      interpretedQuery: "concise restatement of what books the user wants",
      detectedSubject: "primary academic or technical subject",
      relatedConcepts: ["up to 5 related subject concepts"],
      keywords: ["up to 8 lowercase search keywords or short phrases"],
      learningLevel: "beginner | intermediate | advanced | reference | null",
      authorHint: "author name if explicitly mentioned, otherwise null",
    }),
  ].join("\n");

  const parsed = await callGroqJson(
    [
      { role: "system", content: systemPrompt },
      { role: "user", content: `Library search query: "${query}"` },
    ],
    options
  );

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new GroqUnavailableError("AI query analysis had unexpected structure.");
  }

  const obj = parsed as Record<string, unknown>;
  const interpretedQuery =
    typeof obj.interpretedQuery === "string" && sanitizeText(obj.interpretedQuery).length > 0
      ? sanitizeText(obj.interpretedQuery).slice(0, 300)
      : `Find library books matching: ${query}`;

  const detectedSubject =
    typeof obj.detectedSubject === "string" && sanitizeText(obj.detectedSubject).length > 0
      ? sanitizeText(obj.detectedSubject).slice(0, 100)
      : "General Library Catalogue";

  const relatedConcepts = cleanStringList(obj.relatedConcepts, 6);
  const keywords = cleanStringList(obj.keywords, 10);

  let learningLevel: LearningLevel | null = null;
  if (typeof obj.learningLevel === "string" && obj.learningLevel.toLowerCase() !== "null") {
    learningLevel = parseLearningLevel(obj.learningLevel);
  }

  let authorHint: string | null = null;
  if (typeof obj.authorHint === "string" && obj.authorHint.toLowerCase() !== "null") {
    const cleanedAuthor = sanitizeText(obj.authorHint).slice(0, 100);
    if (cleanedAuthor.length >= 2) {
      authorHint = cleanedAuthor;
    }
  }

  return {
    interpretedQuery,
    detectedSubject,
    relatedConcepts,
    keywords,
    learningLevel,
    authorHint,
  };
}

export async function rerankCandidatesWithGroq(
  query: string,
  analysis: AIQueryAnalysis,
  candidates: BookRecord[],
  options?: GroqServiceOptions
): Promise<Map<string, AIRerankOverride>> {
  const overrides = new Map<string, AIRerankOverride>();
  if (candidates.length === 0) {
    return overrides;
  }

  const candidateIds = new Set(candidates.map((b) => b.id));
  const compactCatalogSlice = candidates.slice(0, 10).map((b) => ({
    id: b.id,
    title: b.title,
    author: b.author,
    category: b.category,
    level: b.level,
    subjects: b.subjects.slice(0, 5),
    description: b.description.slice(0, 220),
  }));

  const systemPrompt = [
    "You are NexusLib's library recommendation ranker.",
    "Rank ONLY from the provided real library database records by their exact 'id'.",
    "NEVER invent new books, authors, ISBNs, or copy counts.",
    "Write a concise 1-sentence relevanceReason grounded strictly in the provided book's title, category, level, and description.",
    "Respond ONLY with JSON:",
    JSON.stringify({
      ranked: [
        {
          id: "exact book id from input",
          relevanceReason: "concise explanation of why this book fits the user query",
        },
      ],
    }),
  ].join("\n");

  const userPayload = JSON.stringify({
    userQuery: query,
    detectedSubject: analysis.detectedSubject,
    learningLevel: analysis.learningLevel,
    candidates: compactCatalogSlice,
  });

  const parsed = await callGroqJson(
    [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPayload },
    ],
    options
  );

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return overrides;
  }

  const rankedRaw = (parsed as Record<string, unknown>).ranked;
  if (!Array.isArray(rankedRaw)) {
    return overrides;
  }

  const total = rankedRaw.length;
  rankedRaw.forEach((entry, index) => {
    if (typeof entry !== "object" || entry === null) {
      return;
    }
    const item = entry as Record<string, unknown>;
    const id = typeof item.id === "string" ? item.id.trim() : "";
    // Strictly reject any ID not present in the PostgreSQL candidate set
    if (!candidateIds.has(id) || overrides.has(id)) {
      return;
    }
    const reason =
      typeof item.relevanceReason === "string"
        ? sanitizeText(item.relevanceReason).slice(0, 240)
        : undefined;

    const aiScoreBoost = Number((((total - index) / Math.max(total, 1)) * 0.12).toFixed(3));
    const override: AIRerankOverride = {
      id,
      aiScoreBoost,
    };
    if (reason && reason.length > 0) {
      override.relevanceReason = reason;
    }
    overrides.set(id, override);
  });

  return overrides;
}
