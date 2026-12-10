import type { CopyStatus, UserRole } from "@prisma/client";
import type { BookCopyPublicDto, LoanTransactionDto } from "./auth.js";
import type { AvailabilityInfo, BookRecord } from "./book.js";

export type NexoraIntentName =
  | "navigate_to"
  | "research_query"
  | "locate_book"
  | "browse_shelf"
  | "propose_manage_location"
  | "beyond_books_query"
  | "get_library_analytics"
  | "search_books"
  | "filter_catalogue"
  | "get_book_details"
  | "get_copy_qr"
  | "get_my_loans"
  | "get_circulation_policies"
  | "get_book_history"
  | "get_admin_stats"
  | "get_admin_users"
  | "get_admin_loans"
  | "get_admin_copies"
  | "propose_issue_book"
  | "propose_return_book"
  | "propose_update_copy_status"
  | "propose_update_policy"
  | "start_registration"
  | "start_login"
  | "confirm_pending_action"
  | "cancel_pending_action"
  | "general_help";

export interface NexoraFilterPatch {
  category?: string;
  author?: string;
  level?: string;
  availableOnly?: boolean;
  publishedAfter?: number | null;
  sortBy?: "relevance" | "title" | "year";
  resetAll?: boolean;
  searchQuery?: string;
}

export interface RegistrationDraft {
  name?: string;
  email?: string;
  role?: "STUDENT" | "FACULTY";
  memberId?: string | null;
  memberIdSkipped?: boolean;
  department?: string | null;
  departmentSkipped?: boolean;
  passwordCaptured?: boolean;
  awaitingConfirmation?: boolean;
}

export interface LoginDraft {
  email?: string;
}

export type PendingNexoraAction =
  | {
      type: "ISSUE_BOOK";
      qrCode: string;
      copyCode: string;
      bookTitle: string;
      borrowerId?: string;
      borrowerName?: string;
      summary: string;
    }
  | {
      type: "RETURN_BOOK";
      qrCode?: string;
      transactionId?: string;
      copyCode: string;
      bookTitle: string;
      summary: string;
    }
  | {
      type: "UPDATE_COPY_STATUS";
      copyId: string;
      copyCode: string;
      bookTitle: string;
      status: CopyStatus;
      summary: string;
    }
  | {
      type: "UPDATE_POLICY";
      role: UserRole;
      loanDurationDays: number;
      maxActiveLoans: number | null;
      summary: string;
    }
  | {
      type: "MANAGE_LOCATION";
      operation: "ASSIGN_COPY" | "CREATE_RACK" | "CREATE_SHELF";
      bookCopyId?: string;
      copyCode?: string;
      slotId?: string;
      shelfId?: string;
      slotNumber?: number;
      sectionId?: string;
      rackId?: string;
      code?: string;
      name?: string;
      levelNumber?: number;
      capacity?: number;
      summary: string;
    };

export interface NexoraConversationContext {
  lastBookId?: string;
  lastBookTitle?: string;
  lastSearchQuery?: string;
  activeFilters?: NexoraFilterPatch;
  recentBooks?: Array<{ id: string; title: string }>;
  lastCopyId?: string;
  lastCopyCode?: string;
  registrationDraft?: RegistrationDraft | null;
  loginDraft?: LoginDraft | null;
  pendingAction?: PendingNexoraAction | null;
}

export interface NexoraChatTurn {
  role: "user" | "assistant";
  content: string;
}

export type NexoraNavigationView =
  | "discover"
  | "scan"
  | "loans"
  | "admin"
  | "login"
  | "register"
  | "beyondBooks"
  | "locator";

export type NexoraAdminTab = "overview" | "copies" | "desk" | "loans" | "users";
export type NexoraLoansTab = "active" | "history";
export type NexoraLocatorTab = "locator" | "shelf";
export type NexoraBeyondBooksTab =
  | "catalogue"
  | "my_resources"
  | "admin_resources"
  | "admin_copies"
  | "admin_transactions"
  | "admin_analytics";

export interface NexoraNavigationTarget {
  kind: "view" | "book_details" | "add_book" | "back";
  view?: NexoraNavigationView;
  adminTab?: NexoraAdminTab;
  loansTab?: NexoraLoansTab;
  beyondBooksTab?: NexoraBeyondBooksTab;
  locatorTab?: NexoraLocatorTab;
  rackCode?: string;
  shelfCode?: string;
  category?: string;
  copyId?: string;
  searchMode?: "ai" | "catalogue";
  bookId?: string;
  label: string;
}

export interface NexoraUiAction {
  type:
    | "REQUEST_LOGIN_PASSWORD"
    | "REQUEST_REGISTER_PASSWORD"
    | "OPEN_BOOK_DETAILS"
    | "NAVIGATE"
    | "SWITCH_MODE";
  email?: string;
  registrationDraft?: RegistrationDraft;
  bookId?: string;
  navigation?: NexoraNavigationTarget;
  targetMode?: "chat" | "research";
  researchPrompt?: string;
}

export interface NexoraQrAttachment {
  copyId: string;
  copyCode: string;
  bookId: string;
  bookTitle: string;
  status: CopyStatus;
  qrPngDataUrl: string;
  qrToken: string;
  qrUrl: string;
}

export interface NexoraBookSummary {
  book: BookRecord & { availability: AvailabilityInfo };
  copies?: BookCopyPublicDto[];
}

export interface NexoraChatResponse {
  reply: string;
  intent: NexoraIntentName;
  language?: "en" | "te";
  fallbackUsed: boolean;
  books?: Array<BookRecord & { availability: AvailabilityInfo }>;
  selectedBook?: NexoraBookSummary;
  qrAttachment?: NexoraQrAttachment;
  loans?: LoanTransactionDto[];
  filterPatch?: NexoraFilterPatch;
  adminStats?: {
    booksCount: number;
    copies: {
      total: number;
      available: number;
      borrowed: number;
      maintenance: number;
      lost: number;
    };
    loans: { active: number; overdue: number; returned: number };
    users: { total: number; admins: number; students: number; faculty: number };
  };
  pendingAction?: PendingNexoraAction | null;
  uiAction?: NexoraUiAction | null;
  context: NexoraConversationContext;
}
