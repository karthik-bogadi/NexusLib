import type { AvailabilityInfo, BookRecord } from "./book.js";

export type ResearchLevel = "beginner" | "intermediate" | "advanced";

export interface ResearchInterestProfile {
  primaryInterest: string;
  hierarchyPath: string[];
  domains: string[];
  academicLevel: ResearchLevel;
  keywords: string[];
}

export interface PaperSimplification {
  problem: string;
  whyImportant: string;
  approach: string;
  keyFindings: string;
  limitations: string;
  beginnerTakeaway: string;
  groundedInAbstract: boolean;
}

export interface ResearchPaperItem {
  id: string;
  title: string;
  authors: string[];
  year: number | null;
  venue: string | null;
  abstract: string | null;
  doiUrl: string | null;
  openAccessPdfUrl: string | null;
  sourceUrl: string;
  sourceName: "OpenAlex" | "arXiv" | "Crossref";
  verificationStatus: "VERIFIED_PUBLICATION" | "PREPRINT" | "INCOMPLETE_METADATA";
  citationCount: number | null;
  simplification: PaperSimplification;
}

export interface MatchedFacultyItem {
  id: string;
  name: string;
  department: string | null;
  designation: string | null;
  researchInterests: string[];
  matchingDomains: string[];
  matchScore: number;
  matchReason: string;
  email: string | null;
  contactProtectedNote?: string;
}

export interface ResearchSkillItem {
  name: string;
  category: string;
  whyRequired: string;
}

export interface ResearchRoadmapStep {
  stepNumber: number;
  title: string;
  description: string;
  skills: string[];
}

export interface ResearchOpportunityItem {
  id: string;
  title: string;
  organization: string;
  sourceName: string;
  sourceKind: "EXTERNAL_VERIFIED" | "INTERNAL_FACULTY";
  status: "OPEN_OR_ACTIVE" | "DIRECTORY_LISTING" | "HISTORICAL";
  eligibility: string | null;
  location: string | null;
  deadlineOrEndDate: string | null;
  fundingInfo: string | null;
  url: string | null;
  description: string;
}

export interface ResearchBookRecommendation {
  book: BookRecord;
  availability: AvailabilityInfo;
  relevanceReason: string;
}

export interface FacultyEmailDraft {
  facultyId: string;
  facultyName: string;
  facultyEmail: string | null;
  subject: string;
  body: string;
}

export type ResearchMindMapNodeKind =
  | "ROOT"
  | "BRANCH"
  | "DIRECTION"
  | "PAPER"
  | "BOOK"
  | "FACULTY"
  | "SKILL"
  | "OPPORTUNITY";

export interface ResearchMindMapNode {
  id: string;
  label: string;
  kind: ResearchMindMapNodeKind;
  subtitle?: string;
  details?: string;
  refId?: string;
  url?: string | null;
  children?: ResearchMindMapNode[];
}

export interface ResearchCompassResponse {
  query: string;
  language: "en" | "te";
  fallbackUsed: boolean;
  interestProfile: ResearchInterestProfile;
  recommendedDirections: Array<{
    name: string;
    description: string;
    fitLevel: ResearchLevel;
  }>;
  papers: ResearchPaperItem[];
  libraryBooks: ResearchBookRecommendation[];
  matchedFaculty: MatchedFacultyItem[];
  skills: ResearchSkillItem[];
  roadmap: ResearchRoadmapStep[];
  opportunities: ResearchOpportunityItem[];
  emailDrafts: FacultyEmailDraft[];
  mindMap: ResearchMindMapNode;
  retrievalWarnings: string[];
  generatedAt: string;
}

export interface StudentResearchProfileDto {
  interests: string[];
  academicLevel: ResearchLevel;
  preferredDomains: string[];
  recentSessions: Array<{
    id: string;
    query: string;
    language: string;
    primaryInterest: string;
    createdAt: Date;
  }>;
}
