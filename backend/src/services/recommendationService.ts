import type {
  AIQueryAnalysis,
  AvailabilityInfo,
  BookRecord,
  LearningLevel,
  RecommendedBook,
} from "../types/book.js";

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "book",
  "books",
  "by",
  "can",
  "do",
  "explain",
  "find",
  "for",
  "from",
  "give",
  "good",
  "guide",
  "help",
  "how",
  "i",
  "in",
  "into",
  "is",
  "it",
  "learn",
  "learning",
  "looking",
  "me",
  "need",
  "of",
  "on",
  "or",
  "please",
  "recommend",
  "recommendation",
  "recommendations",
  "show",
  "some",
  "suggest",
  "that",
  "the",
  "their",
  "to",
  "understand",
  "want",
  "who",
  "with",
  "write",
  "written",
  "about",
]);

const CONCEPT_SYNONYMS: Record<string, { subject: string; expansions: string[] }> = {
  ml: {
    subject: "Machine Learning",
    expansions: ["machine learning", "neural networks", "scikit-learn", "supervised learning"],
  },
  "machine learning": {
    subject: "Machine Learning",
    expansions: ["machine learning", "deep learning", "data science", "neural networks"],
  },
  ai: {
    subject: "Artificial Intelligence",
    expansions: ["artificial intelligence", "machine learning", "deep learning"],
  },
  cloud: {
    subject: "Cloud Computing",
    expansions: ["cloud computing", "cloud native", "microservices", "kubernetes", "distributed systems"],
  },
  "cloud computing": {
    subject: "Cloud Computing",
    expansions: ["cloud computing", "distributed systems", "cloud native", "scalability"],
  },
  distributed: {
    subject: "Distributed Systems",
    expansions: ["distributed systems", "consensus", "replication", "fault tolerance"],
  },
  python: {
    subject: "Python Programming",
    expansions: ["python", "programming", "software development"],
  },
  dsa: {
    subject: "Algorithms & Data Structures",
    expansions: ["data structures", "algorithms", "complexity", "graphs"],
  },
  algorithms: {
    subject: "Algorithms & Data Structures",
    expansions: ["algorithms", "data structures", "dynamic programming", "graphs"],
  },
  "data structures": {
    subject: "Algorithms & Data Structures",
    expansions: ["data structures", "algorithms", "trees", "hash tables"],
  },
  database: {
    subject: "Databases",
    expansions: ["databases", "sql", "postgresql", "transactions"],
  },
  databases: {
    subject: "Databases",
    expansions: ["databases", "sql", "relational model", "indexing"],
  },
  sql: {
    subject: "Databases",
    expansions: ["sql", "databases", "relational model"],
  },
  math: {
    subject: "Mathematics & AI",
    expansions: ["mathematics", "linear algebra", "probability", "calculus"],
  },
  architecture: {
    subject: "Software Engineering",
    expansions: ["software architecture", "design patterns", "clean code", "solid"],
  },
};

const TELUGU_TERM_MAP: Array<{ pattern: RegExp; englishTerms: string[]; subject?: string; level?: LearningLevel }> = [
  { pattern: /పైథాన్|పైతాన్/i, englishTerms: ["python", "programming"], subject: "Programming Languages" },
  { pattern: /మెషిన్\s*లెర్నింగ్|మెషీన్\s*లెర్నింగ్/i, englishTerms: ["machine learning", "ai"], subject: "Machine Learning" },
  { pattern: /కృత్రిమ\s*మేధస్సు|ఆర్టిఫిషియల్\s*ఇంటెలిజెన్స్/i, englishTerms: ["artificial intelligence", "machine learning"], subject: "Machine Learning" },
  { pattern: /క్లౌడ్/i, englishTerms: ["cloud computing", "distributed systems"], subject: "Cloud Computing" },
  { pattern: /డిస్ట్రిబ్యూటెడ్/i, englishTerms: ["distributed systems", "cloud computing"], subject: "Distributed Systems" },
  { pattern: /డేటా\s*స్ట్రక్చర్స్|డేటా\s*స్ట్రక్చర్/i, englishTerms: ["data structures", "algorithms"], subject: "Algorithms & Data Structures" },
  { pattern: /అల్గారిథమ్స్|అల్గారిథమ్/i, englishTerms: ["algorithms", "data structures"], subject: "Algorithms & Data Structures" },
  { pattern: /డేటాబేస్|ఎస్క్యూఎల్/i, englishTerms: ["databases", "sql"], subject: "Databases" },
  { pattern: /డేటా\s*సైన్స్/i, englishTerms: ["data science", "machine learning"], subject: "Machine Learning" },
  { pattern: /ప్రోగ్రామింగ్/i, englishTerms: ["programming", "python"], subject: "Programming Languages" },
  { pattern: /ప్రారంభ|బేసిక్స్|సులభమైన/i, englishTerms: ["beginner", "basics"], level: "beginner" },
  { pattern: /రిఫరెన్స్/i, englishTerms: ["reference"], level: "reference" },
];

export function formatAvailability(book: Pick<BookRecord, "availableCopies" | "totalCopies">): AvailabilityInfo {
  const { availableCopies, totalCopies } = book;
  if (availableCopies <= 0) {
    return {
      status: "unavailable",
      availableCopies,
      totalCopies,
      label: `Checked out (0 of ${totalCopies} available)`,
    };
  }
  if (availableCopies === 1 && totalCopies > 1) {
    return {
      status: "limited",
      availableCopies,
      totalCopies,
      label: `Limited (1 of ${totalCopies} available)`,
    };
  }
  return {
    status: "available",
    availableCopies,
    totalCopies,
    label: `${availableCopies} of ${totalCopies} copies available`,
  };
}

export function tokenizeText(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s+#-]/g, " ")
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

export function detectLearningLevelFromText(query: string): LearningLevel | null {
  const lower = query.toLowerCase();
  if (
    /\b(beginner|beginners|basic|basics|intro|introduction|start|starting|scratch|101|fundamental|fundamentals|novice)\b/.test(
      lower
    )
  ) {
    return "beginner";
  }
  if (/\b(reference|handbook|manual|encyclopedia|authoritative|textbook)\b/.test(lower)) {
    return "reference";
  }
  if (/\b(advanced|graduate|research|theory|deep dive|rigorous|mathematical)\b/.test(lower)) {
    return "advanced";
  }
  if (/\b(intermediate|practical|production|patterns|experienced)\b/.test(lower)) {
    return "intermediate";
  }
  return null;
}

export function analyzeQueryWithKeywordFallback(
  query: string,
  catalogueCategories: string[] = []
): AIQueryAnalysis {
  const lower = query.toLowerCase();
  const baseTokens = tokenizeText(query);
  let learningLevel = detectLearningLevelFromText(query);

  const keywordSet = new Set<string>(baseTokens);
  const relatedConcepts = new Set<string>();
  let detectedSubject = "General Library Catalogue";

  for (const mapping of TELUGU_TERM_MAP) {
    if (mapping.pattern.test(query)) {
      if (mapping.subject && detectedSubject === "General Library Catalogue") {
        detectedSubject = mapping.subject;
      }
      if (mapping.level && !learningLevel) {
        learningLevel = mapping.level;
      }
      for (const term of mapping.englishTerms) {
        keywordSet.add(term);
        relatedConcepts.add(term);
      }
    }
  }

  for (const [phrase, mapping] of Object.entries(CONCEPT_SYNONYMS)) {
    if (lower.includes(phrase)) {
      if (detectedSubject === "General Library Catalogue") {
        detectedSubject = mapping.subject;
      } else {
        relatedConcepts.add(mapping.subject);
      }
      for (const exp of mapping.expansions) {
        keywordSet.add(exp);
        relatedConcepts.add(exp);
      }
    }
  }

  // Match against existing catalogue categories if still generic
  if (detectedSubject === "General Library Catalogue") {
    for (const category of catalogueCategories) {
      const catLower = category.toLowerCase();
      if (baseTokens.some((tok) => catLower.includes(tok))) {
        detectedSubject = category;
        break;
      }
    }
  }

  if (detectedSubject === "General Library Catalogue" && baseTokens.length > 0) {
    detectedSubject = baseTokens
      .slice(0, 3)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  }

  const keywords = Array.from(keywordSet).slice(0, 10);
  const levelText = learningLevel ? `${learningLevel}-level ` : "";
  const interpretedQuery = `Find ${levelText}books related to ${detectedSubject}${
    keywords.length > 0 ? ` covering ${keywords.slice(0, 5).join(", ")}` : ""
  }.`;

  return {
    interpretedQuery,
    detectedSubject,
    relatedConcepts: Array.from(relatedConcepts).slice(0, 6),
    keywords,
    learningLevel,
    authorHint: null,
  };
}

function normalizePhrase(input: string): string {
  return input.toLowerCase().trim();
}

export interface AIRerankOverride {
  id: string;
  aiScoreBoost: number;
  relevanceReason?: string;
}

export function scoreAndRankBooks(
  books: BookRecord[],
  rawQuery: string,
  analysis: AIQueryAnalysis,
  aiOverrides?: Map<string, AIRerankOverride>
): RecommendedBook[] {
  const queryLower = rawQuery.toLowerCase().trim();
  const queryTokens = tokenizeText(rawQuery);
  const analysisKeywords = analysis.keywords.map(normalizePhrase).filter(Boolean);
  const relatedConcepts = analysis.relatedConcepts.map(normalizePhrase).filter(Boolean);
  const subjectLower = normalizePhrase(analysis.detectedSubject);
  const authorHintLower = analysis.authorHint ? normalizePhrase(analysis.authorHint) : null;

  const allSearchTerms = Array.from(
    new Set([...queryTokens, ...analysisKeywords, ...relatedConcepts])
  ).filter((t) => t.length >= 2);

  const scored: RecommendedBook[] = [];

  for (const book of books) {
    const titleLower = book.title.toLowerCase();
    const authorLower = book.author.toLowerCase();
    const descLower = book.description.toLowerCase();
    const categoryLower = book.category.toLowerCase();
    const subjectsLower = book.subjects.map((s) => s.toLowerCase());
    const keywordsLower = book.keywords.map((k) => k.toLowerCase());

    let textPoints = 0;
    let subjectPoints = 0;
    let keywordPoints = 0;
    let levelPoints = 0;
    let availabilityPoints = 0;

    const matchedKeywords = new Set<string>();
    const reasonParts: string[] = [];

    // 1. Exact phrase / title / author match
    if (queryLower.length >= 3) {
      if (titleLower.includes(queryLower)) {
        textPoints += 0.35;
        reasonParts.push("title closely matches your search");
      }
      if (authorLower.includes(queryLower)) {
        textPoints += 0.35;
        reasonParts.push(`written by ${book.author}`);
      }
    }

    if (authorHintLower && authorLower.includes(authorHintLower)) {
      textPoints += 0.25;
      reasonParts.push(`matches author ${book.author}`);
    }

    // 2. Subject & Category match
    const subjectCandidates = [subjectLower, ...relatedConcepts].filter(
      (s) => s.length > 0 && s !== "general library catalogue"
    );
    let subjectMatched = false;
    for (const candidate of subjectCandidates) {
      if (
        categoryLower.includes(candidate) ||
        candidate.includes(categoryLower) ||
        subjectsLower.some((s) => s.includes(candidate) || candidate.includes(s))
      ) {
        subjectMatched = true;
        break;
      }
    }
    if (subjectMatched) {
      subjectPoints += 0.25;
      reasonParts.push(`aligns with ${book.category}`);
    }

    // 3. Token & Keyword match across title, subjects, keywords, description
    let tokenMatchScore = 0;
    for (const term of allSearchTerms) {
      let matchedThisTerm = false;
      if (titleLower.includes(term)) {
        tokenMatchScore += 0.09;
        matchedThisTerm = true;
      }
      if (authorLower.includes(term)) {
        tokenMatchScore += 0.08;
        matchedThisTerm = true;
      }
      if (subjectsLower.some((s) => s.includes(term))) {
        tokenMatchScore += 0.07;
        matchedThisTerm = true;
      }
      if (keywordsLower.some((k) => k.includes(term) || term.includes(k))) {
        tokenMatchScore += 0.07;
        matchedThisTerm = true;
      }
      if (descLower.includes(term)) {
        tokenMatchScore += 0.04;
        matchedThisTerm = true;
      }
      if (matchedThisTerm) {
        matchedKeywords.add(term);
      }
    }
    keywordPoints = Math.min(0.42, tokenMatchScore);

    // 4. Learning level match
    if (analysis.learningLevel && book.level) {
      if (book.level.toLowerCase() === analysis.learningLevel) {
        levelPoints += 0.14;
        reasonParts.push(`tailored for ${analysis.learningLevel} level`);
      } else if (
        analysis.learningLevel === "beginner" &&
        book.level.toLowerCase() === "advanced"
      ) {
        levelPoints -= 0.08;
      }
    }

    // 5. Availability signal
    const availability = formatAvailability(book);
    if (book.availableCopies > 0) {
      availabilityPoints += 0.08;
    } else {
      availabilityPoints -= 0.03;
    }

    const aiOverride = aiOverrides?.get(book.id);
    const aiBoost = aiOverride ? aiOverride.aiScoreBoost : 0;

    const rawMatchSignal = textPoints + subjectPoints + keywordPoints;
    if (rawMatchSignal <= 0 && !aiOverride) {
      continue;
    }

    const totalScore = Math.max(
      0.05,
      Math.min(0.99, rawMatchSignal + levelPoints + availabilityPoints + aiBoost)
    );

    const matchedList = Array.from(matchedKeywords).slice(0, 5);
    if (matchedList.length > 0) {
      reasonParts.push(`covers ${matchedList.slice(0, 3).join(", ")}`);
    }

    const fallbackReason =
      reasonParts.length > 0
        ? `${reasonParts.join("; ").replace(/^./, (c) => c.toUpperCase())}. ${availability.label}.`
        : `Relevant ${book.category} title in the catalogue. ${availability.label}.`;

    const relevanceReason =
      aiOverride?.relevanceReason && aiOverride.relevanceReason.trim().length > 0
        ? `${aiOverride.relevanceReason.trim()} (${availability.label})`
        : fallbackReason;

    scored.push({
      book: {
        ...book,
        availability,
      },
      relevanceScore: Number(totalScore.toFixed(3)),
      relevanceReason,
      matchedKeywords: matchedList,
      availability,
    });
  }

  scored.sort((a, b) => {
    if (b.relevanceScore !== a.relevanceScore) {
      return b.relevanceScore - a.relevanceScore;
    }
    if (b.book.availableCopies !== a.book.availableCopies) {
      return b.book.availableCopies - a.book.availableCopies;
    }
    return a.book.title.localeCompare(b.book.title);
  });

  return scored;
}
