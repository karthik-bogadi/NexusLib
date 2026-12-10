import type { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../lib/prisma.js";
import type { PublicUser } from "../types/auth.js";
import type {
  FacultyEmailDraft,
  MatchedFacultyItem,
  PaperSimplification,
  ResearchBookRecommendation,
  ResearchCompassResponse,
  ResearchInterestProfile,
  ResearchLevel,
  ResearchMindMapNode,
  ResearchOpportunityItem,
  ResearchPaperItem,
  ResearchRoadmapStep,
  ResearchSkillItem,
  StudentResearchProfileDto,
} from "../types/research.js";
import { AppError } from "../utils/errors.js";
import { sanitizeText } from "../utils/validation.js";
import { BookService, bookService } from "./bookService.js";
import { type GroqServiceOptions, invokeGroqStructuredJson } from "./groqService.js";
import { analyzeQueryWithKeywordFallback, formatAvailability, tokenizeText } from "./recommendationService.js";

export interface ResearchDependencies {
  db?: PrismaClient;
  books?: BookService;
  fetchFn?: typeof fetch;
  groqOptions?: GroqServiceOptions;
  groqJsonFn?: typeof invokeGroqStructuredJson;
}

const REQUEST_TIMEOUT_MS = 6500;
const RESEARCH_USER_AGENT = "NexusLib-ResearchCompass/1.0 (mailto:library@nexuslib.edu)";

function detectLanguage(text: string): "en" | "te" {
  return /[\u0C00-\u0C7F]/.test(text) ? "te" : "en";
}

function detectAcademicLevel(text: string): ResearchLevel {
  const lower = text.toLowerCase();
  if (
    /\b(phd|doctoral|advanced|expert|deep\s+dive|state\s+of\s+the\s+art|sota|postgrad)\b/.test(
      lower
    )
  ) {
    return "advanced";
  }
  if (
    /\b(intermediate|third\s*year|3rd\s*year|final\s*year|4th\s*year|masters?|experience)\b/.test(
      lower
    )
  ) {
    return "intermediate";
  }
  return "beginner";
}

function normalizeSearchPhrase(rawQuery: string): {
  searchQuery: string;
  keywords: string[];
  domains: string[];
} {
  const cleaned = rawQuery
    .replace(
      /\b(i['’]?m|i\s+am|a|an|the|second[\s-]year|first[\s-]year|third[\s-]year|final[\s-]year|student|interested\s+in|want\s+to\s+explore|explore|research|papers?|on|about|find|help\s+me|identify|topic|faculty|working\s+in|create\s+a|roadmap|for\s+me|beginner|intermediate|advanced|please|can\s+you|show|my)\b/gi,
      " "
    )
    .replace(/నాకు|పుస్తకాలు|కావాలి|తెరవండి/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const effective = cleaned.length >= 2 ? cleaned : rawQuery.trim();
  const fallback = analyzeQueryWithKeywordFallback(rawQuery, []);
  const keywords = Array.from(
    new Set([
      ...effective.split(/[,;/]+/).map((s) => s.trim()).filter((s) => s.length >= 2),
      ...fallback.keywords,
      ...tokenizeText(effective),
    ])
  ).slice(0, 10);

  const domainCandidates = Array.from(
    new Set(
      [fallback.detectedSubject, ...fallback.relatedConcepts]
        .map((s) => s.trim())
        .filter((s) => s.length >= 2 && s.toLowerCase() !== "general")
    )
  );

  const searchQuery =
    domainCandidates[0] && effective.length > 50
      ? domainCandidates.slice(0, 2).join(" ")
      : effective.slice(0, 110);

  return {
    searchQuery: searchQuery || "Artificial Intelligence",
    keywords,
    domains: domainCandidates.length > 0 ? domainCandidates : [searchQuery || "Research"],
  };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function reconstructOpenAlexAbstract(
  invertedIndex: Record<string, number[]> | null | undefined
): string | null {
  if (!invertedIndex || typeof invertedIndex !== "object") return null;
  const positioned: Array<[number, string]> = [];
  for (const [word, indices] of Object.entries(invertedIndex)) {
    if (!Array.isArray(indices)) continue;
    for (const pos of indices) {
      if (typeof pos === "number") {
        positioned.push([pos, word]);
      }
    }
  }
  if (positioned.length === 0) return null;
  positioned.sort((a, b) => a[0] - b[0]);
  return positioned.map(([, w]) => w).join(" ").slice(0, 1400);
}

function deterministicSimplifyPaper(
  title: string,
  abstract: string | null,
  level: ResearchLevel
): PaperSimplification {
  if (!abstract || abstract.trim().length < 20) {
    return {
      problem: `Explores challenges in "${title}".`,
      whyImportant: "Directly linked to your selected research topic based on metadata.",
      approach:
        "Full abstract was not supplied by the upstream publisher API. Open the source link to read the methodology.",
      keyFindings:
        "See the verified publication page for experimental results and citations.",
      limitations: "Abstract unavailable for automated breakdown.",
      beginnerTakeaway:
        "Start by reading the introduction and conclusion on the linked paper page.",
      groundedInAbstract: false,
    };
  }

  const sentences = abstract
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 12);

  const problem = sentences[0] ?? abstract.slice(0, 220);
  const approach =
    sentences.find((s) =>
      /\b(propose|method|model|framework|architecture|algorithm|using|approach|train|evaluate)\b/i.test(
        s
      )
    ) ??
    sentences[1] ??
    problem;
  const findings =
    sentences.find((s) =>
      /\b(show|result|achiev|outperform|improv|accurac|demonstrat|find)\b/i.test(
        s
      )
    ) ??
    sentences[sentences.length - 1] ??
    approach;

  return {
    problem,
    whyImportant:
      sentences.length > 1
        ? sentences[1]!
        : `Addresses foundational questions within ${title}.`,
    approach,
    keyFindings: findings,
    limitations:
      sentences.find((s) => /\b(limit|challeng|future|however|constraint)\b/i.test(s)) ??
      "Evaluated under dataset and scope assumptions stated by the authors.",
    beginnerTakeaway:
      level === "beginner"
        ? "Focus on the problem setup, input/output diagram, and how their method compares against baseline approaches."
        : "Examine the methodology formulation, evaluation metrics, and reproducibility details.",
    groundedInAbstract: true,
  };
}

export class ResearchService {
  private readonly db: PrismaClient;
  private readonly books: BookService;
  private readonly fetchFn: typeof fetch;
  private readonly groqOptions?: GroqServiceOptions;
  private readonly groqJsonFn: typeof invokeGroqStructuredJson;

  constructor(deps?: ResearchDependencies) {
    this.db = deps?.db ?? defaultPrisma;
    this.books = deps?.books ?? bookService;
    this.fetchFn = deps?.fetchFn ?? fetch;
    if (deps?.groqOptions) {
      this.groqOptions = deps.groqOptions;
    }
    this.groqJsonFn = deps?.groqJsonFn ?? invokeGroqStructuredJson;
  }

  private async fetchWithTimeout(
    url: string,
    headers: Record<string, string> = {}
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      return await this.fetchFn(url, {
        headers: {
          "User-Agent": RESEARCH_USER_AGENT,
          Accept: "application/json, application/atom+xml, text/xml",
          ...headers,
        },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchOpenAlexPapers(
    searchQuery: string,
    level: ResearchLevel
  ): Promise<{ papers: ResearchPaperItem[]; warning?: string }> {
    try {
      const url = `https://api.openalex.org/works?search=${encodeURIComponent(
        searchQuery
      )}&per-page=5&sort=relevance_score:desc`;
      const res = await this.fetchWithTimeout(url);
      if (!res.ok) {
        return {
          papers: [],
          warning: `OpenAlex API returned HTTP ${res.status}.`,
        };
      }
      const data = (await res.json()) as { results?: Array<Record<string, any>> };
      const results = Array.isArray(data.results) ? data.results : [];

      const papers: ResearchPaperItem[] = [];
      for (const work of results) {
        const title =
          typeof work.display_name === "string" ? work.display_name.trim() : "";
        if (!title) continue;

        const authors = Array.isArray(work.authorships)
          ? work.authorships
              .map((a: any) => a?.author?.display_name)
              .filter((n: unknown): n is string => typeof n === "string" && n.length > 0)
              .slice(0, 6)
          : [];

        const doiUrl =
          typeof work.doi === "string" && work.doi.startsWith("http")
            ? work.doi
            : typeof work.id === "string"
              ? work.id
              : null;

        const oaUrl =
          typeof work.open_access?.oa_url === "string"
            ? work.open_access.oa_url
            : typeof work.primary_location?.pdf_url === "string"
              ? work.primary_location.pdf_url
              : null;

        const venue =
          typeof work.primary_location?.source?.display_name === "string"
            ? work.primary_location.source.display_name
            : null;

        const abstract = reconstructOpenAlexAbstract(work.abstract_inverted_index);

        papers.push({
          id: `oa_${String(work.id ?? title).replace(/[^a-zA-Z0-9_-]/g, "").slice(-16)}`,
          title,
          authors,
          year: typeof work.publication_year === "number" ? work.publication_year : null,
          venue,
          abstract,
          doiUrl,
          openAccessPdfUrl: oaUrl,
          sourceUrl: doiUrl ?? (typeof work.id === "string" ? work.id : "https://openalex.org"),
          sourceName: "OpenAlex",
          verificationStatus: work.doi ? "VERIFIED_PUBLICATION" : "INCOMPLETE_METADATA",
          citationCount:
            typeof work.cited_by_count === "number" ? work.cited_by_count : null,
          simplification: deterministicSimplifyPaper(title, abstract, level),
        });
      }
      return { papers };
    } catch (err) {
      return {
        papers: [],
        warning: `OpenAlex lookup unavailable (${err instanceof Error ? err.message : "network error"}).`,
      };
    }
  }

  private async fetchArxivPapers(
    searchQuery: string,
    level: ResearchLevel
  ): Promise<{ papers: ResearchPaperItem[]; warning?: string }> {
    try {
      const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(
        searchQuery
      )}&start=0&max_results=4&sortBy=relevance`;
      const res = await this.fetchWithTimeout(url);
      if (!res.ok) {
        return { papers: [], warning: `arXiv API returned HTTP ${res.status}.` };
      }
      const xml = await res.text();
      const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];

      const papers: ResearchPaperItem[] = [];
      for (const entry of entries) {
        const titleRaw = entry.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "";
        const title = decodeHtmlEntities(titleRaw);
        if (!title) continue;

        const idRaw = entry.match(/<id>([\s\S]*?)<\/id>/)?.[1]?.trim() ?? "";
        const summaryRaw = entry.match(/<summary>([\s\S]*?)<\/summary>/)?.[1] ?? "";
        const abstract = summaryRaw ? decodeHtmlEntities(summaryRaw).slice(0, 1400) : null;

        const publishedRaw = entry.match(/<published>(\d{4})/)?.[1];
        const year = publishedRaw ? Number(publishedRaw) : null;

        const authorMatches = Array.from(
          entry.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/g)
        );
        const authors = authorMatches
          .map((m) => decodeHtmlEntities(m[1] ?? ""))
          .filter(Boolean)
          .slice(0, 6);

        const pdfMatch = entry.match(
          /<link[^>]*title="pdf"[^>]*href="([^"]+)"/i
        )?.[1];
        const sourceUrl = idRaw || pdfMatch || "https://arxiv.org";

        papers.push({
          id: `ax_${sourceUrl.replace(/[^a-zA-Z0-9_-]/g, "").slice(-16)}`,
          title,
          authors,
          year,
          venue: "arXiv Preprint Repository",
          abstract,
          doiUrl: null,
          openAccessPdfUrl: pdfMatch ?? (idRaw ? idRaw.replace("/abs/", "/pdf/") : null),
          sourceUrl,
          sourceName: "arXiv",
          verificationStatus: "PREPRINT",
          citationCount: null,
          simplification: deterministicSimplifyPaper(title, abstract, level),
        });
      }
      return { papers };
    } catch (err) {
      return {
        papers: [],
        warning: `arXiv lookup unavailable (${err instanceof Error ? err.message : "network error"}).`,
      };
    }
  }

  private async fetchVerifiedOpportunities(
    searchQuery: string,
    matchedFaculty: MatchedFacultyItem[]
  ): Promise<{ opportunities: ResearchOpportunityItem[]; warnings: string[] }> {
    const opportunities: ResearchOpportunityItem[] = [];
    const warnings: string[] = [];

    // 1. NSF Public Awards API (verified grants & research projects)
    try {
      const nsfUrl = `https://api.nsf.gov/services/v1/awards.json?keyword=${encodeURIComponent(
        searchQuery
      )}&rpp=4&printFields=id,title,agency,awardeeName,awardeeCity,awardeeStateCode,expDate,estimatedTotalAmt,abstractText`;
      const res = await this.fetchWithTimeout(nsfUrl);
      if (res.ok) {
        const json = (await res.json()) as {
          response?: { award?: Array<Record<string, any>> };
        };
        const awards = Array.isArray(json.response?.award)
          ? json.response!.award
          : [];
        const now = Date.now();
        for (const aw of awards.slice(0, 4)) {
          const awId = typeof aw.id === "string" ? aw.id.trim() : "";
          const title = typeof aw.title === "string" ? aw.title.trim() : "";
          if (!title || !awId) continue;

          const expRaw = typeof aw.expDate === "string" ? aw.expDate.trim() : null;
          let status: ResearchOpportunityItem["status"] = "DIRECTORY_LISTING";
          if (expRaw) {
            const parsedExp = Date.parse(expRaw);
            if (!Number.isNaN(parsedExp)) {
              status = parsedExp >= now ? "OPEN_OR_ACTIVE" : "HISTORICAL";
            }
          }

          const city = typeof aw.awardeeCity === "string" ? aw.awardeeCity : "";
          const state = typeof aw.awardeeStateCode === "string" ? aw.awardeeStateCode : "";
          const loc = [city, state].filter(Boolean).join(", ") || null;

          opportunities.push({
            id: `nsf_${awId}`,
            title,
            organization:
              typeof aw.awardeeName === "string"
                ? aw.awardeeName
                : typeof aw.agency === "string"
                  ? aw.agency
                  : "National Science Foundation",
            sourceName: "NSF Awards API",
            sourceKind: "EXTERNAL_VERIFIED",
            status,
            eligibility: "Students / Researchers at participating awardee institution (verify REU/assistantship availability)",
            location: loc,
            deadlineOrEndDate: expRaw,
            fundingInfo: aw.estimatedTotalAmt
              ? `Award #${awId} (est. USD ${aw.estimatedTotalAmt})`
              : `NSF Award #${awId}`,
            url: `https://www.nsf.gov/awardsearch/showAward?AWD_ID=${encodeURIComponent(
              awId
            )}`,
            description:
              typeof aw.abstractText === "string"
                ? aw.abstractText.slice(0, 260)
                : "Verified NSF funded research grant matching your topic.",
          });
        }
      } else {
        warnings.push(`NSF Awards API returned HTTP ${res.status}.`);
      }
    } catch (err) {
      warnings.push(
        `External grant directory (NSF Awards API) unavailable (${err instanceof Error ? err.message : "network error"}).`
      );
    }

    // 2. Campus Faculty Mentorship from NexusLib DB (verified internal records)
    for (const fac of matchedFaculty.slice(0, 2)) {
      opportunities.push({
        id: `fac_opp_${fac.id}`,
        title: `Research Mentorship & Guided Study — ${fac.name}`,
        organization: fac.department
          ? `NexusLib Campus Faculty (${fac.department})`
          : "NexusLib Campus Faculty",
        sourceName: "NexusLib Faculty Directory (PostgreSQL)",
        sourceKind: "INTERNAL_FACULTY",
        status: "OPEN_OR_ACTIVE",
        eligibility: "NexusLib Students & Researchers",
        location: fac.department ?? "Campus Research Wing",
        deadlineOrEndDate: null,
        fundingInfo: null,
        url: null,
        description: `Verified faculty interests: ${fac.researchInterests.join(", ")}. Contact via verified academic email draft.`,
      });
    }

    return { opportunities, warnings };
  }

  async listFacultyProfiles(
    actor: PublicUser | null,
    filterTopic?: string
  ): Promise<MatchedFacultyItem[]> {
    const facultyRows = await this.db.user.findMany({
      where: { role: "FACULTY", isActive: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        email: true,
        department: true,
        designation: true,
        researchInterests: true,
      },
    });

    const terms = filterTopic
      ? tokenizeText(filterTopic).concat(
          filterTopic
            .toLowerCase()
            .split(/[,;]+/)
            .map((s) => s.trim())
            .filter((s) => s.length >= 2)
        )
      : [];
    const uniqueTerms = Array.from(new Set(terms));

    const results: MatchedFacultyItem[] = facultyRows.map((fac) => {
      const interests = Array.isArray(fac.researchInterests)
        ? fac.researchInterests
        : [];
      const matchingDomains = interests.filter((interest) => {
        const lowerInt = interest.toLowerCase();
        return uniqueTerms.some(
          (term) => lowerInt.includes(term) || term.includes(lowerInt)
        );
      });

      const deptMatch =
        fac.department &&
        uniqueTerms.some((t) => fac.department!.toLowerCase().includes(t));

      const matchScore =
        matchingDomains.length * 20 + (deptMatch ? 10 : 0);

      const matchReason =
        matchingDomains.length > 0
          ? `Matches verified faculty research interests: ${matchingDomains.join(", ")}.`
          : deptMatch
            ? `Department (${fac.department}) aligns with your research area.`
            : interests.length > 0
              ? `Verified faculty research areas: ${interests.join(", ")}.`
              : "Faculty account registered (no specific research areas listed yet).";

      return {
        id: fac.id,
        name: fac.name,
        department: fac.department,
        designation: fac.designation ?? null,
        researchInterests: interests,
        matchingDomains,
        matchScore,
        matchReason,
        // Never expose direct personal/institutional faculty email to anonymous visitors
        email: actor ? fac.email : null,
        ...(actor
          ? {}
          : {
              contactProtectedNote:
                "Sign in with a Student or Faculty account to view institutional email and generate contact drafts.",
            }),
      };
    });

    if (uniqueTerms.length > 0) {
      const matchedOnly = results.filter((r) => r.matchScore > 0);
      if (matchedOnly.length > 0) {
        return matchedOnly.sort((a, b) => b.matchScore - a.matchScore);
      }
    }

    return results.sort((a, b) => b.matchScore - a.matchScore);
  }

  private buildMindMap(params: {
    profile: ResearchInterestProfile;
    directions: ResearchCompassResponse["recommendedDirections"];
    papers: ResearchPaperItem[];
    libraryBooks: ResearchBookRecommendation[];
    faculty: MatchedFacultyItem[];
    skills: ResearchSkillItem[];
    opportunities: ResearchOpportunityItem[];
  }): ResearchMindMapNode {
    return {
      id: "root",
      label: params.profile.primaryInterest,
      kind: "ROOT",
      subtitle: `${params.profile.academicLevel.toUpperCase()} Research Compass`,
      details: `Path: ${params.profile.hierarchyPath.join(" → ")}`,
      children: [
        {
          id: "branch-directions",
          label: "Research Directions",
          kind: "BRANCH",
          subtitle: `${params.directions.length} topic(s)`,
          children: params.directions.map((d, idx) => ({
            id: `dir-${idx}`,
            label: d.name,
            kind: "DIRECTION",
            subtitle: `${d.fitLevel} focus`,
            details: d.description,
          })),
        },
        {
          id: "branch-papers",
          label: "Research Papers",
          kind: "BRANCH",
          subtitle: `${params.papers.length} retrieved`,
          children: params.papers.slice(0, 5).map((p) => ({
            id: `paper-${p.id}`,
            label: p.title.length > 42 ? `${p.title.slice(0, 39)}...` : p.title,
            kind: "PAPER",
            refId: p.id,
            subtitle: `${p.sourceName}${p.year ? ` · ${p.year}` : ""}`,
            details: p.simplification.problem,
            url: p.openAccessPdfUrl ?? p.doiUrl ?? p.sourceUrl,
          })),
        },
        {
          id: "branch-faculty",
          label: "Matching Faculty",
          kind: "BRANCH",
          subtitle: `${params.faculty.length} mentor(s)`,
          children: params.faculty.slice(0, 5).map((f) => ({
            id: `fac-${f.id}`,
            label: f.name,
            kind: "FACULTY",
            refId: f.id,
            subtitle: f.department ?? "Faculty",
            details: f.matchReason,
          })),
        },
        {
          id: "branch-books",
          label: "Library Books",
          kind: "BRANCH",
          subtitle: `${params.libraryBooks.length} in NexusLib`,
          children: params.libraryBooks.slice(0, 5).map((b) => ({
            id: `book-${b.book.id}`,
            label:
              b.book.title.length > 40
                ? `${b.book.title.slice(0, 37)}...`
                : b.book.title,
            kind: "BOOK",
            refId: b.book.id,
            subtitle: b.availability.label,
            details: b.relevanceReason,
          })),
        },
        {
          id: "branch-skills",
          label: "Required Skills",
          kind: "BRANCH",
          subtitle: `${params.skills.length} skill(s)`,
          children: params.skills.slice(0, 6).map((s, idx) => ({
            id: `skill-${idx}`,
            label: s.name,
            kind: "SKILL",
            subtitle: s.category,
            details: s.whyRequired,
          })),
        },
        {
          id: "branch-opportunities",
          label: "Opportunities",
          kind: "BRANCH",
          subtitle: `${params.opportunities.length} verified`,
          children: params.opportunities.slice(0, 5).map((o) => ({
            id: `opp-${o.id}`,
            label: o.title.length > 40 ? `${o.title.slice(0, 37)}...` : o.title,
            kind: "OPPORTUNITY",
            refId: o.id,
            subtitle: o.sourceName,
            details: o.description,
            url: o.url,
          })),
        },
      ],
    };
  }

  private async synthesizeWithGroqOrFallback(params: {
    rawQuery: string;
    language: "en" | "te";
    profile: ResearchInterestProfile;
    papers: ResearchPaperItem[];
    faculty: MatchedFacultyItem[];
    books: ResearchBookRecommendation[];
  }): Promise<{
    fallbackUsed: boolean;
    directions: ResearchCompassResponse["recommendedDirections"];
    skills: ResearchSkillItem[];
    roadmap: ResearchRoadmapStep[];
    paperSimplifications: Map<string, PaperSimplification>;
    refinedPath?: string[];
  }> {
    try {
      const compactPapers = params.papers.slice(0, 5).map((p) => ({
        id: p.id,
        title: p.title,
        abstract: (p.abstract ?? "").slice(0, 650),
      }));

      const systemPrompt = [
        "You are Nexus Research Compass inside NexusLib.",
        "Given the student's research query, level, and REAL retrieved academic paper abstracts, produce structured educational guidance.",
        "STRICT GROUNDING: NEVER invent new paper titles, authors, DOIs, URLs, or faculty. For `paperSimplifications`, use ONLY facts directly present in each paper's `title` and `abstract` (if `abstract` is empty, explicitly state abstract is unavailable).",
        `Output language for prose descriptions: ${params.language === "te" ? "Telugu where helpful with standard technical terms" : "English"}.`,
        'Respond ONLY with JSON: {"hierarchyPath": string[], "directions": [{"name": string, "description": string}], "skills": [{"name": string, "category": string, "whyRequired": string}], "roadmap": [{"stepNumber": number, "title": string, "description": string, "skills": string[]}], "paperSimplifications": [{"id": string, "problem": string, "whyImportant": string, "approach": string, "keyFindings": string, "limitations": string, "beginnerTakeaway": string}]}',
      ].join("\n");

      const parsed = await this.groqJsonFn(
        [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: JSON.stringify({
              query: params.rawQuery,
              academicLevel: params.profile.academicLevel,
              domains: params.profile.domains,
              retrievedPapers: compactPapers,
            }),
          },
        ],
        this.groqOptions
      );

      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;
        const refinedPath = Array.isArray(obj.hierarchyPath)
          ? obj.hierarchyPath
              .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
              .slice(0, 5)
          : undefined;

        const directions = Array.isArray(obj.directions)
          ? obj.directions
              .filter((d): d is Record<string, unknown> => typeof d === "object" && d !== null)
              .slice(0, 5)
              .map((d) => ({
                name: String(d.name ?? "").trim(),
                description: String(d.description ?? "").trim(),
                fitLevel: params.profile.academicLevel,
              }))
              .filter((d) => d.name.length > 0)
          : [];

        const skills = Array.isArray(obj.skills)
          ? obj.skills
              .filter((s): s is Record<string, unknown> => typeof s === "object" && s !== null)
              .slice(0, 7)
              .map((s) => ({
                name: String(s.name ?? "").trim(),
                category: String(s.category ?? "Core Skill").trim(),
                whyRequired: String(s.whyRequired ?? "").trim(),
              }))
              .filter((s) => s.name.length > 0)
          : [];

        const roadmap = Array.isArray(obj.roadmap)
          ? obj.roadmap
              .filter((r): r is Record<string, unknown> => typeof r === "object" && r !== null)
              .slice(0, 8)
              .map((r, idx) => ({
                stepNumber: Number.isInteger(Number(r.stepNumber))
                  ? Number(r.stepNumber)
                  : idx + 1,
                title: String(r.title ?? "").trim(),
                description: String(r.description ?? "").trim(),
                skills: Array.isArray(r.skills)
                  ? r.skills.filter((sk): sk is string => typeof sk === "string")
                  : [],
              }))
              .filter((r) => r.title.length > 0)
          : [];

        const paperSimplifications = new Map<string, PaperSimplification>();
        const validPaperMap = new Map(params.papers.map((p) => [p.id, p]));
        if (Array.isArray(obj.paperSimplifications)) {
          for (const item of obj.paperSimplifications) {
            if (typeof item !== "object" || item === null) continue;
            const rec = item as Record<string, unknown>;
            const pid = typeof rec.id === "string" ? rec.id : "";
            const original = validPaperMap.get(pid);
            if (!original || !original.abstract) continue;
            paperSimplifications.set(pid, {
              problem: String(rec.problem ?? original.simplification.problem),
              whyImportant: String(
                rec.whyImportant ?? original.simplification.whyImportant
              ),
              approach: String(rec.approach ?? original.simplification.approach),
              keyFindings: String(
                rec.keyFindings ?? original.simplification.keyFindings
              ),
              limitations: String(
                rec.limitations ?? original.simplification.limitations
              ),
              beginnerTakeaway: String(
                rec.beginnerTakeaway ?? original.simplification.beginnerTakeaway
              ),
              groundedInAbstract: true,
            });
          }
        }

        if (directions.length > 0 && roadmap.length > 0) {
          return {
            fallbackUsed: false,
            directions,
            skills:
              skills.length > 0
                ? skills
                : this.buildFallbackSkills(params.profile),
            roadmap,
            paperSimplifications,
            ...(refinedPath && refinedPath.length >= 2 ? { refinedPath } : {}),
          };
        }
      }
    } catch {
      // Deterministic grounded fallback below
    }

    return {
      fallbackUsed: true,
      directions: params.profile.domains.slice(0, 4).map((dom) => ({
        name: dom,
        description: `Core research sub-area matching "${params.profile.primaryInterest}" suitable for ${params.profile.academicLevel} exploration.`,
        fitLevel: params.profile.academicLevel,
      })),
      skills: this.buildFallbackSkills(params.profile),
      roadmap: this.buildFallbackRoadmap(params.profile, params.faculty.length > 0),
      paperSimplifications: new Map(),
    };
  }

  private buildFallbackSkills(profile: ResearchInterestProfile): ResearchSkillItem[] {
    const primaryLower = profile.primaryInterest.toLowerCase();
    if (/vision|ai|machine\s*learning|deep\s*learning|neural|data/.test(primaryLower)) {
      return [
        {
          name: "Python Programming",
          category: "Implementation",
          whyRequired: "Primary language for prototyping models, data pipelines, and reproducible experiments.",
        },
        {
          name: "Linear Algebra & Probability",
          category: "Foundations",
          whyRequired: "Essential to understand optimization, embeddings, and evaluation metrics in research papers.",
        },
        {
          name: "PyTorch / TensorFlow",
          category: "Frameworks",
          whyRequired: "Standard deep learning frameworks used across modern empirical publications.",
        },
        {
          name: "Literature Review & Experimentation",
          category: "Research Practice",
          whyRequired: "Reading abstracts critically, reproducing baselines, and designing ablation studies.",
        },
      ];
    }
    return [
      {
        name: `${profile.primaryInterest} Fundamentals`,
        category: "Core Theory",
        whyRequired: "Builds formal vocabulary and conceptual clarity before tackling specialized papers.",
      },
      {
        name: "Scientific Literature Reading",
        category: "Methodology",
        whyRequired: "Helps identify research gaps, baselines, and open evaluation problems.",
      },
      {
        name: "Data Analysis & Reproducibility",
        category: "Practice",
        whyRequired: "Enables testing hypotheses and validating findings against published results.",
      },
    ];
  }

  private buildFallbackRoadmap(
    profile: ResearchInterestProfile,
    hasFaculty: boolean
  ): ResearchRoadmapStep[] {
    const focus = profile.primaryInterest;
    const isBeginner = profile.academicLevel === "beginner";
    return [
      {
        stepNumber: 1,
        title: `${focus} Fundamentals`,
        description: isBeginner
          ? "Start with foundational concepts, key terminology, and textbook chapters in the NexusLib catalogue."
          : "Review recent survey literature and benchmark definitions in this domain.",
        skills: [`${focus} Basics`],
      },
      {
        stepNumber: 2,
        title: "Core Tooling & Mathematics",
        description:
          "Strengthen mathematical/statistical foundations and practical implementation tools required for experiments.",
        skills: ["Quantitative Foundations", "Implementation Tooling"],
      },
      {
        stepNumber: 3,
        title: "Explore Specializations & Sub-Problems",
        description: `Narrow focus across ${profile.domains.slice(0, 3).join(", ")} to pick a concrete problem.`,
        skills: ["Literature Survey"],
      },
      {
        stepNumber: 4,
        title: "Read & Simplify Seed Research Papers",
        description:
          "Analyze 3–5 retrieved papers from OpenAlex/arXiv, noting datasets, methodology, and open limitations.",
        skills: ["Paper Reading", "Baseline Reproduction"],
      },
      {
        stepNumber: 5,
        title: hasFaculty
          ? "Connect with Matched Faculty & Apply for Projects"
          : "Identify Faculty Mentors & Research Opportunities",
        description:
          "Share your summarized reading notes and problem statement using the editable faculty outreach draft.",
        skills: ["Research Proposal", "Academic Communication"],
      },
    ];
  }

  async runCompass(params: {
    query: string;
    academicLevel?: ResearchLevel;
    actor: PublicUser | null;
  }): Promise<ResearchCompassResponse> {
    const rawQuery = sanitizeText(params.query).slice(0, 600);
    if (rawQuery.length < 2) {
      throw new AppError(
        400,
        "INVALID_RESEARCH_QUERY",
        "Please describe your research interests (at least 2 characters)."
      );
    }

    const language = detectLanguage(rawQuery);
    const academicLevel = params.academicLevel ?? detectAcademicLevel(rawQuery);
    const { searchQuery, keywords, domains } = normalizeSearchPhrase(rawQuery);

    const profile: ResearchInterestProfile = {
      primaryInterest: domains[0] ?? searchQuery,
      hierarchyPath: Array.from(new Set([domains[0] ?? searchQuery, ...domains.slice(1), searchQuery])).slice(0, 4),
      domains,
      academicLevel,
      keywords,
    };

    const retrievalWarnings: string[] = [];

    // Fetch live academic papers (OpenAlex + arXiv), DB books, and verified Faculty in parallel
    const [oaRes, axRes, dbCandidates, matchedFaculty] = await Promise.all([
      this.fetchOpenAlexPapers(searchQuery, academicLevel),
      this.fetchArxivPapers(searchQuery, academicLevel),
      this.books.findCandidatesForDiscovery([searchQuery, ...domains, ...keywords], {}),
      this.listFacultyProfiles(params.actor, [rawQuery, searchQuery, ...domains].join(" ")),
    ]);

    if (oaRes.warning) retrievalWarnings.push(oaRes.warning);
    if (axRes.warning) retrievalWarnings.push(axRes.warning);

    // Deduplicate retrieved papers cleanly by normalized title / DOI
    const seenPaperKeys = new Set<string>();
    const combinedPapers: ResearchPaperItem[] = [];
    for (const p of [...oaRes.papers, ...axRes.papers]) {
      const key = (p.doiUrl ?? p.title).toLowerCase().replace(/[^a-z0-9]/g, "");
      if (seenPaperKeys.has(key)) continue;
      seenPaperKeys.add(key);
      combinedPapers.push(p);
    }

    // Score & pick accurate NexusLib library books matching research domain
    const libraryBooks: ResearchBookRecommendation[] = dbCandidates
      .slice(0, 5)
      .map((book) => ({
        book,
        availability: formatAvailability(book),
        relevanceReason: `NexusLib catalogue match (${book.category}) for ${profile.primaryInterest} research.`,
      }));

    // Live verified research & funding opportunities + internal faculty mentorship
    const [oppRes, aiSynthesis] = await Promise.all([
      this.fetchVerifiedOpportunities(searchQuery, matchedFaculty),
      this.synthesizeWithGroqOrFallback({
        rawQuery,
        language,
        profile,
        papers: combinedPapers,
        faculty: matchedFaculty,
        books: libraryBooks,
      }),
    ]);

    retrievalWarnings.push(...oppRes.warnings);

    // Merge Groq grounded simplifications onto retrieved real papers
    const enrichedPapers = combinedPapers.map((p) => {
      const refined = aiSynthesis.paperSimplifications.get(p.id);
      return refined ? { ...p, simplification: refined } : p;
    });

    if (aiSynthesis.refinedPath && aiSynthesis.refinedPath.length >= 2) {
      profile.hierarchyPath = aiSynthesis.refinedPath;
    }

    // Build editable contact email drafts strictly from verified DB faculty records
    const emailDrafts: FacultyEmailDraft[] = matchedFaculty
      .slice(0, 3)
      .map((fac) => ({
        facultyId: fac.id,
        facultyName: fac.name,
        facultyEmail: fac.email,
        subject: `Research Inquiry (${academicLevel}): ${profile.primaryInterest}`,
        body: [
          `Dear ${fac.name},`,
          "",
          `I am ${params.actor?.name ?? "[Your Name]"} (${params.actor?.department ?? "Student Researcher"}) exploring ${profile.primaryInterest} (${academicLevel} level).`,
          `I noticed your verified research interests in ${
            fac.matchingDomains.length > 0
              ? fac.matchingDomains.join(", ")
              : fac.researchInterests.join(", ") || fac.department || "this domain"
          }.`,
          enrichedPapers[0]
            ? `I have been reviewing recent literature such as "${enrichedPapers[0].title}" and would value your guidance on potential beginner/student research projects.`
            : "I would greatly appreciate the opportunity to discuss introductory reading or potential student research projects in your group.",
          "",
          "Thank you for your time,",
          `${params.actor?.name ?? "[Your Name]"}${params.actor?.memberId ? ` (${params.actor.memberId})` : ""}`,
        ].join("\n"),
      }));

    const mindMap = this.buildMindMap({
      profile,
      directions: aiSynthesis.directions,
      papers: enrichedPapers,
      libraryBooks,
      faculty: matchedFaculty,
      skills: aiSynthesis.skills,
      opportunities: oppRes.opportunities,
    });

    const response: ResearchCompassResponse = {
      query: rawQuery,
      language,
      fallbackUsed: aiSynthesis.fallbackUsed,
      interestProfile: profile,
      recommendedDirections: aiSynthesis.directions,
      papers: enrichedPapers,
      libraryBooks,
      matchedFaculty,
      skills: aiSynthesis.skills,
      roadmap: aiSynthesis.roadmap,
      opportunities: oppRes.opportunities,
      emailDrafts,
      mindMap,
      retrievalWarnings,
      generatedAt: new Date().toISOString(),
    };

    // Persist research session for signed-in users cleanly (non-blocking if mock DB lacks table)
    if (params.actor && typeof (this.db as any).researchSession?.create === "function") {
      void (this.db as any).researchSession
        .create({
          data: {
            userId: params.actor.id,
            query: rawQuery,
            language,
            interestProfile: profile as any,
            resultPayload: {
              primaryInterest: profile.primaryInterest,
              paperCount: enrichedPapers.length,
            } as any,
          },
        })
        .catch(() => {
          // Non-fatal persistence error
        });
    }

    return response;
  }

  async simplifyPaper(params: {
    title: string;
    abstract?: string | null;
    level?: ResearchLevel;
  }): Promise<PaperSimplification> {
    const title = sanitizeText(params.title).slice(0, 300);
    if (title.length < 3) {
      throw new AppError(400, "INVALID_TITLE", "Paper title is required.");
    }
    const abstract = params.abstract ? sanitizeText(params.abstract).slice(0, 2000) : null;
    const level: ResearchLevel = params.level ?? "beginner";

    if (!abstract || abstract.length < 20) {
      return deterministicSimplifyPaper(title, abstract, level);
    }

    try {
      const parsed = await this.groqJsonFn(
        [
          {
            role: "system",
            content:
              'Explain the retrieved academic paper clearly for the requested level using ONLY facts in the provided title and abstract. Respond with JSON: {"problem": string, "whyImportant": string, "approach": string, "keyFindings": string, "limitations": string, "beginnerTakeaway": string}',
          },
          {
            role: "user",
            content: JSON.stringify({ title, abstract, level }),
          },
        ],
        this.groqOptions
      );

      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        const o = parsed as Record<string, unknown>;
        if (typeof o.problem === "string" && typeof o.approach === "string") {
          return {
            problem: o.problem,
            whyImportant: String(o.whyImportant ?? ""),
            approach: o.approach,
            keyFindings: String(o.keyFindings ?? ""),
            limitations: String(o.limitations ?? ""),
            beginnerTakeaway: String(o.beginnerTakeaway ?? ""),
            groundedInAbstract: true,
          };
        }
      }
    } catch {
      // Deterministic fallback below
    }

    return deterministicSimplifyPaper(title, abstract, level);
  }

  async getStudentProfile(userId: string): Promise<StudentResearchProfileDto> {
    const [profileRow, sessions] = await Promise.all([
      this.db.studentResearchProfile.findUnique({ where: { userId } }),
      this.db.researchSession.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 8,
      }),
    ]);

    return {
      interests: profileRow?.interests ?? [],
      academicLevel:
        profileRow?.academicLevel === "intermediate" ||
        profileRow?.academicLevel === "advanced"
          ? profileRow.academicLevel
          : "beginner",
      preferredDomains: profileRow?.preferredDomains ?? [],
      recentSessions: sessions.map((s) => ({
        id: s.id,
        query: s.query,
        language: s.language,
        primaryInterest:
          ((s.interestProfile as Record<string, unknown>)?.primaryInterest as string) ??
          s.query,
        createdAt: s.createdAt,
      })),
    };
  }

  async updateStudentProfile(
    userId: string,
    input: {
      interests?: string[];
      academicLevel?: ResearchLevel;
      preferredDomains?: string[];
    }
  ): Promise<StudentResearchProfileDto> {
    await this.db.studentResearchProfile.upsert({
      where: { userId },
      create: {
        userId,
        interests: input.interests ?? [],
        academicLevel: input.academicLevel ?? "beginner",
        preferredDomains: input.preferredDomains ?? [],
      },
      update: {
        ...(input.interests !== undefined ? { interests: input.interests } : {}),
        ...(input.academicLevel !== undefined
          ? { academicLevel: input.academicLevel }
          : {}),
        ...(input.preferredDomains !== undefined
          ? { preferredDomains: input.preferredDomains }
          : {}),
      },
    });
    return this.getStudentProfile(userId);
  }
}

export const researchService = new ResearchService();
