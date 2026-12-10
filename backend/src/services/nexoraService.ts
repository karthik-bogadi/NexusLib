import type { CopyStatus, UserRole } from "@prisma/client";
import type { PublicUser } from "../types/auth.js";
import type { AvailabilityInfo, BookRecord } from "../types/book.js";
import type {
  NexoraAdminTab,
  NexoraBeyondBooksTab,
  NexoraChatResponse,
  NexoraChatTurn,
  NexoraConversationContext,
  NexoraFilterPatch,
  NexoraIntentName,
  NexoraLoansTab,
  NexoraLocatorTab,
  NexoraNavigationTarget,
  NexoraNavigationView,
  PendingNexoraAction,
  RegistrationDraft,
} from "../types/nexora.js";
import { AppError } from "../utils/errors.js";
import { sanitizeText } from "../utils/validation.js";
import { AdminService, adminService } from "./adminService.js";
import { AnalyticsService, analyticsService } from "./analyticsService.js";
import {
  BeyondBooksService,
  beyondBooksService,
} from "./beyondBooksService.js";
import { BookService, bookService } from "./bookService.js";
import { CirculationService, circulationService } from "./circulationService.js";
import { CopyService, copyService } from "./copyService.js";
import { DiscoveryService, discoveryService } from "./discoveryService.js";
import { LocatorService, locatorService } from "./locatorService.js";
import { ResearchService, researchService } from "./researchService.js";
import {
  type GroqServiceOptions,
  invokeGroqStructuredJson,
} from "./groqService.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const EQUIPMENT_TERMS_REGEX =
  /\b(tripod|tripods|microphone|microphones|mic|hdmi|adapter|adapters|calculator|calculators|projector|projectors|presentation\s*remote|remote|webcam|webcams|extension\s*cable|cables?|audio\s*recorder|recording\s*equipment|equipment|resources?|hardware)\b/i;

export const NEXORA_DESTINATION_CATALOG = [
  "view='discover' (optional searchMode='ai'|'catalogue') [Public: Home, Discover, AI Discovery, Catalogue Search]",
  "view='login' [Visitor: Sign In page]",
  "view='register' [Visitor: Sign Up / Registration page]",
  "view='scan' [Authenticated: QR Scan circulation page]",
  "view='loans' (optional loansTab='active'|'history', requestedRoleDashboard='STUDENT'|'FACULTY') [Authenticated: My Loans, Borrowing History, Student/Faculty Dashboard]",
  "view='admin' (optional adminTab='overview'|'copies'|'desk'|'loans'|'users') [ADMIN only: Admin Dashboard, Physical Book Copies & QR Management, Desk QR Issue/Return, Loans & History, Users & Policies]",
  "view='beyondBooks' (beyondBooksTab='catalogue'|'my_resources'|'admin_resources'|'admin_copies'|'admin_transactions'|'admin_analytics') [Beyond Books Resource & Equipment section: catalogue=Public, my_resources=Authenticated, admin_*=ADMIN only]",
  "view='locator' (locatorTab='shelf'|'locator', optional bookId, copyId, rackCode, shelfCode, category) [Public: Smart Book Locator, Interactive Floor Map & Digital Library Shelf]",
  "target='research_compass' [Switch existing NEXORA window into Nexus Research Compass mode]",
  "target='nexora_chat' [Switch back from Research Compass into NEXORA AI chat mode]",
  "target='add_book' [ADMIN only: Add Book form modal]",
  "target='back' [All: Go back to previous page]",
  "bookTitle / bookIndex [All: Open specific book's details modal]",
] as const;

export interface NexoraDependencies {
  books?: BookService;
  discovery?: DiscoveryService;
  copies?: CopyService;
  circulation?: CirculationService;
  admin?: AdminService;
  analytics?: AnalyticsService;
  beyondBooks?: BeyondBooksService;
  locator?: LocatorService;
  research?: ResearchService;
  groqOptions?: GroqServiceOptions;
  groqJsonFn?: typeof invokeGroqStructuredJson;
}

interface PlannedIntent {
  intent: NexoraIntentName;
  language: "en" | "te";
  params: Record<string, unknown>;
}

function detectMessageLanguage(text: string): "en" | "te" {
  return /[\u0C00-\u0C7F]/.test(text) ? "te" : "en";
}

function normalizeBookRefIndex(message: string): number | null {
  const lower = message.toLowerCase();
  if (/\b(first|1st)\b/.test(lower)) return 0;
  if (/\b(second|2nd)\b/.test(lower)) return 1;
  if (/\b(third|3rd)\b/.test(lower)) return 2;
  if (/\b(fourth|4th)\b/.test(lower)) return 3;
  return null;
}

function extractEmailFromText(text: string): string | null {
  const match = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  return match ? match[0].toLowerCase() : null;
}

function extractQrTokenOrCodeFromText(text: string): {
  qrToken?: string;
  copyCode?: string;
} {
  const qrMatch = text.match(/nxqr_[A-Za-z0-9_-]{12,64}/);
  const codeMatch = text.match(/\b(NX-[A-Z0-9-]+|[A-Z]{2,4}-\d{2,4})\b/i);
  return {
    ...(qrMatch ? { qrToken: qrMatch[0] } : {}),
    ...(codeMatch ? { copyCode: codeMatch[1]!.toUpperCase() } : {}),
  };
}

function isCancelPhrase(text: string): boolean {
  return /^(cancel|stop|abort|exit|quit|never\s*mind|no\s*thanks)\b/i.test(
    text.trim()
  );
}

function isConfirmPhrase(text: string): boolean {
  return /^(yes|yeah|yep|confirm|confirmed|proceed|ok|okay|sure|do\s*it|go\s*ahead)\b/i.test(
    text.trim()
  );
}

function isSkipPhrase(text: string): boolean {
  return /^(skip|none|no|n\/a|na|pass)\b/i.test(text.trim());
}

export class NexoraService {
  private readonly books: BookService;
  private readonly discovery: DiscoveryService;
  private readonly copies: CopyService;
  private readonly circulation: CirculationService;
  private readonly admin: AdminService;
  private readonly analytics: AnalyticsService;
  private readonly beyondBooks: BeyondBooksService;
  private readonly locator: LocatorService;
  private readonly research: ResearchService;
  private readonly groqOptions?: GroqServiceOptions;
  private readonly groqJsonFn: typeof invokeGroqStructuredJson;

  constructor(deps?: NexoraDependencies) {
    this.books = deps?.books ?? bookService;
    this.discovery = deps?.discovery ?? discoveryService;
    this.copies = deps?.copies ?? copyService;
    this.circulation = deps?.circulation ?? circulationService;
    this.admin = deps?.admin ?? adminService;
    this.analytics = deps?.analytics ?? analyticsService;
    this.beyondBooks = deps?.beyondBooks ?? beyondBooksService;
    this.locator = deps?.locator ?? locatorService;
    this.research = deps?.research ?? researchService;
    if (deps?.groqOptions) {
      this.groqOptions = deps.groqOptions;
    }
    this.groqJsonFn = deps?.groqJsonFn ?? invokeGroqStructuredJson;
  }

  async handleChat(params: {
    message: string;
    history?: NexoraChatTurn[];
    context?: NexoraConversationContext;
    actor: PublicUser | null;
    publicBaseUrl?: string;
  }): Promise<NexoraChatResponse> {
    const cleanMessage = sanitizeText(params.message);
    if (!cleanMessage) {
      throw new AppError(400, "EMPTY_MESSAGE", "Please enter a message for NEXORA.");
    }
    if (cleanMessage.length > 800) {
      throw new AppError(
        400,
        "MESSAGE_TOO_LONG",
        "Message must be at most 800 characters."
      );
    }

    const context: NexoraConversationContext = {
      ...(params.context ?? {}),
    };

    // 1. Handle active pending confirmation conversationally
    if (context.pendingAction) {
      if (isCancelPhrase(cleanMessage)) {
        const nextContext: NexoraConversationContext = {
          ...context,
          pendingAction: null,
        };
        return {
          reply: "Cancelled that action. No changes were made. How else can I help?",
          intent: "cancel_pending_action",
          fallbackUsed: false,
          pendingAction: null,
          context: nextContext,
        };
      }
      if (isConfirmPhrase(cleanMessage)) {
        return this.confirmPendingAction({
          pendingAction: context.pendingAction,
          actor: params.actor,
          context,
        });
      }
    }

    // 2. Handle active conversational registration draft
    if (context.registrationDraft) {
      if (isCancelPhrase(cleanMessage)) {
        return {
          reply: "Registration cancelled. Let me know anytime if you'd like to register later.",
          intent: "cancel_pending_action",
          fallbackUsed: false,
          uiAction: null,
          context: { ...context, registrationDraft: null },
        };
      }
      return this.advanceRegistrationFlow(
        cleanMessage,
        context.registrationDraft,
        context,
        params.actor
      );
    }

    // 3. Handle active login draft
    if (context.loginDraft) {
      if (isCancelPhrase(cleanMessage)) {
        return {
          reply: "Login cancelled. Let me know if you need anything else.",
          intent: "cancel_pending_action",
          fallbackUsed: false,
          uiAction: null,
          context: { ...context, loginDraft: null },
        };
      }
      return this.advanceLoginFlow(
        cleanMessage,
        context.loginDraft,
        context,
        params.actor
      );
    }

    // 4. Plan intent using Groq AI with deterministic fallback
    const { planned, fallbackUsed } = await this.planIntent(
      cleanMessage,
      params.history ?? [],
      context,
      params.actor
    );

    // 5. Execute authorized tool against real backend services
    return this.executePlannedIntent({
      message: cleanMessage,
      planned,
      fallbackUsed,
      context,
      actor: params.actor,
      ...(params.publicBaseUrl ? { publicBaseUrl: params.publicBaseUrl } : {}),
    });
  }

  async confirmPendingAction(params: {
    pendingAction: PendingNexoraAction;
    actor: PublicUser | null;
    context?: NexoraConversationContext;
  }): Promise<NexoraChatResponse> {
    const context: NexoraConversationContext = {
      ...(params.context ?? {}),
      pendingAction: null,
    };

    if (!params.actor) {
      return {
        reply: "Authentication is required to execute this action. Please sign in first.",
        intent: "confirm_pending_action",
        fallbackUsed: false,
        pendingAction: null,
        context,
      };
    }

    const action = params.pendingAction;

    try {
      if (action.type === "ISSUE_BOOK") {
        const result = await this.circulation.issueBookByQr({
          qrCode: action.qrCode,
          actor: params.actor,
          ...(action.borrowerId && params.actor.role === "ADMIN"
            ? { borrowerId: action.borrowerId }
            : {}),
        });
        const dueText = new Date(result.transaction.dueDate).toLocaleDateString();
        return {
          reply: `Confirmed and issued "${result.transaction.bookCopy.book.title}" (Copy ${result.transaction.bookCopy.copyCode}). Due date: ${dueText}. Updated availability: ${result.counts.availableCopies} of ${result.counts.totalCopies} copies available.`,
          intent: "confirm_pending_action",
          fallbackUsed: false,
          loans: [result.transaction],
          pendingAction: null,
          context,
        };
      }

      if (action.type === "RETURN_BOOK") {
        const result = await this.circulation.returnBook({
          ...(action.qrCode ? { qrCode: action.qrCode } : {}),
          ...(action.transactionId ? { transactionId: action.transactionId } : {}),
          actor: params.actor,
        });
        return {
          reply: `Return confirmed for "${result.transaction.bookCopy.book.title}" (Copy ${result.transaction.bookCopy.copyCode}). Copy status is now AVAILABLE (${result.counts.availableCopies} of ${result.counts.totalCopies} copies available).`,
          intent: "confirm_pending_action",
          fallbackUsed: false,
          loans: [result.transaction],
          pendingAction: null,
          context,
        };
      }

      if (action.type === "UPDATE_COPY_STATUS") {
        if (params.actor.role !== "ADMIN") {
          return {
            reply: "Access denied. Only Library Administrators can update physical copy statuses.",
            intent: "confirm_pending_action",
            fallbackUsed: false,
            pendingAction: null,
            context,
          };
        }
        const res = await this.copies.updateCopyAdmin(action.copyId, {
          status: action.status,
        });
        return {
          reply: `Updated copy ${res.copy.copyCode} of "${action.bookTitle}" to ${res.copy.status}. Book availability is now ${res.counts.availableCopies} of ${res.counts.totalCopies} copies.`,
          intent: "confirm_pending_action",
          fallbackUsed: false,
          pendingAction: null,
          context,
        };
      }

      if (action.type === "UPDATE_POLICY") {
        if (params.actor.role !== "ADMIN") {
          return {
            reply: "Access denied. Only Library Administrators can modify circulation policies.",
            intent: "confirm_pending_action",
            fallbackUsed: false,
            pendingAction: null,
            context,
          };
        }
        const updated = await this.admin.updatePolicy(action.role, {
          loanDurationDays: action.loanDurationDays,
          maxActiveLoans: action.maxActiveLoans,
        });
        return {
          reply: `Updated ${updated.role} circulation policy: ${updated.loanDurationDays} days loan duration${
            updated.maxActiveLoans !== null
              ? `, max ${updated.maxActiveLoans} active loans`
              : ", unlimited active loans"
          }.`,
          intent: "confirm_pending_action",
          fallbackUsed: false,
          pendingAction: null,
          context,
        };
      }

      if (action.type === "MANAGE_LOCATION") {
        if (params.actor.role !== "ADMIN") {
          return {
            reply:
              "Access denied. Modifying library racks, shelves, or copy locations is restricted to Library Administrators (`ADMIN`).",
            intent: "confirm_pending_action",
            fallbackUsed: false,
            pendingAction: null,
            context,
          };
        }
        if (action.operation === "ASSIGN_COPY" && action.bookCopyId) {
          const moved = await this.locator.assignCopyToSlot(
            {
              bookCopyId: action.bookCopyId,
              ...(action.slotId ? { slotId: action.slotId } : {}),
              ...(action.shelfId ? { shelfId: action.shelfId } : {}),
              ...(action.slotNumber !== undefined
                ? { slotNumber: action.slotNumber }
                : {}),
            },
            params.actor
          );
          return {
            reply: `Completed: Physical copy **${moved.copyCode}** has been ${moved.action.toLowerCase()} to **${moved.location.locationLabel}**.`,
            intent: "confirm_pending_action",
            fallbackUsed: false,
            pendingAction: null,
            context: {
              ...context,
              lastCopyId: moved.copyId,
              lastCopyCode: moved.copyCode,
            },
          };
        }
        if (
          action.operation === "CREATE_RACK" &&
          action.sectionId &&
          action.code &&
          action.name
        ) {
          const rack = await this.locator.createRack({
            sectionId: action.sectionId,
            code: action.code,
            name: action.name,
          });
          return {
            reply: `Created new library rack **${rack.code}** (${rack.name}).`,
            intent: "confirm_pending_action",
            fallbackUsed: false,
            pendingAction: null,
            context,
          };
        }
        if (
          action.operation === "CREATE_SHELF" &&
          action.rackId &&
          action.code &&
          action.name
        ) {
          const shelf = await this.locator.createShelf({
            rackId: action.rackId,
            code: action.code,
            name: action.name,
            levelNumber: action.levelNumber ?? 1,
            capacity: action.capacity ?? 10,
          });
          return {
            reply: `Created new library shelf **${shelf.code}** (${shelf.name}) with ${shelf.slots.length} initial slots.`,
            intent: "confirm_pending_action",
            fallbackUsed: false,
            pendingAction: null,
            context,
          };
        }
      }

      return {
        reply: "Unsupported pending action.",
        intent: "confirm_pending_action",
        fallbackUsed: false,
        pendingAction: null,
        context,
      };
    } catch (err) {
      const msg =
        err instanceof AppError
          ? err.message
          : "The requested operation could not be completed.";
      return {
        reply: `Action failed: ${msg}`,
        intent: "confirm_pending_action",
        fallbackUsed: false,
        pendingAction: null,
        context,
      };
    }
  }

  private async advanceRegistrationFlow(
    message: string,
    draftInput: RegistrationDraft,
    context: NexoraConversationContext,
    actor: PublicUser | null
  ): Promise<NexoraChatResponse> {
    if (actor) {
      return {
        reply: `You are already signed in as ${actor.name} (${actor.role}). Sign out first if you want to register a new account.`,
        intent: "start_registration",
        fallbackUsed: false,
        context: { ...context, registrationDraft: null },
      };
    }

    const draft: RegistrationDraft = { ...draftInput };

    // Reject ADMIN role attempts immediately
    if (/\b(admin|administrator|librarian)\b/i.test(message) && !draft.role) {
      return {
        reply:
          "Administrator accounts cannot be created through public registration. Please choose either Student or Faculty for your account role.",
        intent: "start_registration",
        fallbackUsed: false,
        context: { ...context, registrationDraft: draft },
      };
    }

    // Determine which field we are currently expecting only when user replied to a prompt
    if (message.length > 0) {
      if (!draft.name) {
        if (message.length < 2 || message.length > 120) {
          return {
            reply: "Please enter a valid full name (at least 2 characters) to register.",
            intent: "start_registration",
            fallbackUsed: false,
            context: { ...context, registrationDraft: draft },
          };
        }
        draft.name = message;
      } else if (!draft.email) {
        const extracted = extractEmailFromText(message);
        if (!extracted || !EMAIL_REGEX.test(extracted)) {
          return {
            reply: "That doesn't look like a valid email address. Please enter your email (e.g. name@university.edu).",
            intent: "start_registration",
            fallbackUsed: false,
            context: { ...context, registrationDraft: draft },
          };
        }
        draft.email = extracted;
      } else if (!draft.role) {
        const lower = message.toLowerCase();
        if (/\bstudent\b/.test(lower)) {
          draft.role = "STUDENT";
        } else if (/\bfaculty\b|\bprofessor\b|\bteacher\b/.test(lower)) {
          draft.role = "FACULTY";
        } else {
          return {
            reply: "Please choose your role: are you registering as a **Student** or **Faculty** member?",
            intent: "start_registration",
            fallbackUsed: false,
            context: { ...context, registrationDraft: draft },
          };
        }
      } else if (draft.memberId === undefined && !draft.memberIdSkipped) {
        if (isSkipPhrase(message)) {
          draft.memberId = null;
          draft.memberIdSkipped = true;
        } else {
          draft.memberId = message.slice(0, 60);
        }
      } else if (draft.department === undefined && !draft.departmentSkipped) {
        if (isSkipPhrase(message)) {
          draft.department = null;
          draft.departmentSkipped = true;
        } else {
          draft.department = message.slice(0, 120);
        }
      }
    }

    // Prompt for the next missing field one at a time
    if (!draft.name) {
      return {
        reply: "I'd be happy to help you register in NexusLib. What is your **full name**?",
        intent: "start_registration",
        fallbackUsed: false,
        context: { ...context, registrationDraft: draft },
      };
    }
    if (!draft.email) {
      return {
        reply: `Thanks, ${draft.name}. What **email address** would you like to register with?`,
        intent: "start_registration",
        fallbackUsed: false,
        context: { ...context, registrationDraft: draft },
      };
    }
    if (!draft.role) {
      return {
        reply: "Are you registering as a **Student** or **Faculty** member?",
        intent: "start_registration",
        fallbackUsed: false,
        context: { ...context, registrationDraft: draft },
      };
    }
    if (draft.memberId === undefined && !draft.memberIdSkipped) {
      const label = draft.role === "FACULTY" ? "Faculty ID" : "Student ID";
      return {
        reply: `Please enter your **${label}** (or type "skip" if you prefer to omit it).`,
        intent: "start_registration",
        fallbackUsed: false,
        context: { ...context, registrationDraft: draft },
      };
    }
    if (draft.department === undefined && !draft.departmentSkipped) {
      return {
        reply: 'Which **department** are you in? (Or type "skip" to leave it blank.)',
        intent: "start_registration",
        fallbackUsed: false,
        context: { ...context, registrationDraft: draft },
      };
    }

    // All non-sensitive fields collected -> request password securely in UI widget (never in chat text!)
    return {
      reply:
        "Great—I have your registration details. Please enter a secure password (minimum 8 characters) in the protected input below, then review and confirm your account creation.",
      intent: "start_registration",
      fallbackUsed: false,
      uiAction: {
        type: "REQUEST_REGISTER_PASSWORD",
        registrationDraft: draft,
      },
      context: { ...context, registrationDraft: draft },
    };
  }

  private advanceLoginFlow(
    message: string,
    draftInput: { email?: string },
    context: NexoraConversationContext,
    actor: PublicUser | null
  ): NexoraChatResponse {
    if (actor) {
      return {
        reply: `You are already logged in as **${actor.name}** (${actor.role}).`,
        intent: "start_login",
        fallbackUsed: false,
        context: { ...context, loginDraft: null },
      };
    }

    const email = draftInput.email || extractEmailFromText(message);
    if (!email || !EMAIL_REGEX.test(email)) {
      return {
        reply: "Please enter your registered **email address** to sign in.",
        intent: "start_login",
        fallbackUsed: false,
        context: { ...context, loginDraft: {} },
      };
    }

    return {
      reply: `Signing in as **${email}**. Please enter your password securely in the protected field below (your password is sent directly to the authentication server and never shared with the AI model).`,
      intent: "start_login",
      fallbackUsed: false,
      uiAction: {
        type: "REQUEST_LOGIN_PASSWORD",
        email,
      },
      context: { ...context, loginDraft: null },
    };
  }

  private async planIntent(
    message: string,
    history: NexoraChatTurn[],
    context: NexoraConversationContext,
    actor: PublicUser | null
  ): Promise<{ planned: PlannedIntent; fallbackUsed: boolean }> {
    const detectedLang = detectMessageLanguage(message);
    const recentHistory = history.slice(-6).map((t) => ({
      role: t.role,
      content: sanitizeText(t.content).slice(0, 300),
    }));

    const recentBooksHint =
      context.recentBooks && context.recentBooks.length > 0
        ? context.recentBooks
            .slice(0, 5)
            .map((b, i) => `${i + 1}. "${b.title}"`)
            .join("; ")
        : "none";

    const systemPrompt = [
      "You are NEXORA, the AI Brain of NexusLib (an intelligent smart library platform).",
      "Users may speak or type in English OR Telugu.",
      "Classify the user's message into ONE structured intent and extract English parameters for the PostgreSQL backend.",
      "NEVER invent database facts. NEVER output passwords or secrets.",
      `Current user role: ${actor?.role ?? "VISITOR"} (authenticated: ${Boolean(actor)}).`,
      `Conversation context: lastBookTitle="${context.lastBookTitle ?? "none"}", lastSearchQuery="${context.lastSearchQuery ?? "none"}", recentBooks=[${recentBooksHint}], lastCopyCode="${context.lastCopyCode ?? "none"}".`,
      "Available intents:",
      `- navigate_to: open or go to an existing NexusLib page, dashboard, tab, modal, or specific book details screen, or go back. Actual synchronized destinations:\n  * ${NEXORA_DESTINATION_CATALOG.join("\n  * ")}`,
      "- locate_book: retrieve a book's or physical copy's exact building/floor/section/rack/shelf/slot location, available copies, nearest available copy, and open Smart Book Locator (params: bookTitle, bookIndex, copyCode, availableOnly, nearestOnly)",
      "- research_query: answer faculty research interests matching, papers related to student research interests, required research skills, without forcing window switch (params: mode ('faculty'|'papers'|'skills'|'latest_faculty'), topic)",
      "- Disambiguation rules: 'Open Research Compass' / 'Launch Research Compass' / 'I want to explore research' / 'Find research opportunities' / 'Show my research roadmap' -> navigate_to (target='research_compass'). 'Open NEXORA' / 'Switch to NEXORA' / 'Back to NEXORA' -> navigate_to (target='nexora_chat'). Normal research questions ('Find faculty interested in Machine Learning', 'Which papers are related to my research interests?', 'Show the latest faculty research interests', 'What skills do I need for Computer Vision research?', 'నాకు research papers కావాలి') -> research_query (keep in chat!).",
      "- browse_shelf: inspect racks, shelves, category shelves, unassigned copies, or location conflicts (params: mode ('rack'|'shelf'|'category'|'unassigned'|'conflicts'), rackCode, shelfCode, category)",
      "- propose_manage_location: Admin-only location changes requiring explicit confirmation (assign/move copy to shelf/slot, create rack, add shelf) (params: operation ('ASSIGN_COPY'|'CREATE_RACK'|'CREATE_SHELF'), copyCode, rackCode, shelfCode, slotNumber, sectionName)",
      "- beyond_books_query: answer equipment/resource queries inside Beyond Books (e.g. 'Find a tripod', 'Find available tripods', 'Show available equipment', 'Show my borrowed resources', 'When should I return my microphone?', 'Show my equipment borrowing history', 'Who borrowed the tripod?' [Admin only]). (params: mode ('catalogue'|'my_transactions'|'admin_who_borrowed'), query, availableOnly)",
      "- Disambiguation rules: 'Open Digital Shelf' / 'Open Digital Library Shelf' / 'Navigate to Rack A03' -> navigate_to (view='locator', locatorTab='shelf', rackCode?). 'Where is Python Crash Course?' / 'Locate Data Structures' / 'Where is copy PY-001?' -> locate_book. 'Show books in Rack A03' / 'Show books in Shelf 02' / 'Show unassigned copies' / 'Show location conflicts' -> browse_shelf. 'Move PY-001 to Shelf 03' -> propose_manage_location (Admin only). 'Open Shelf Management' -> navigate_to (view='admin', adminTab='copies'). 'Open Beyond Books' -> navigate_to (view='beyondBooks').",
      "- search_books: find/suggest/recommend books by topic, author, category, level, publishedAfter, or availability (params: query (in English), author, category, level, availableOnly, publishedAfter, sortBy)",
      "- filter_catalogue: apply, change, or clear catalogue filters or sorting (e.g. 'Filter by computer science', 'Show only available copies', 'Show only the available ones', 'Sort by book title', 'Find books published after 2020', 'Remove the availability filter', 'Show all books again') (params: category, author, level, availableOnly, publishedAfter, sortBy ('relevance'|'title'|'year'), resetAll (boolean))",
      "- get_book_details: ask about details, synopsis, ISBN, availability, recommendation, or copy count of a specific book or 'this book' / 'first one' / 'second book' (params: bookTitle, bookIndex)",
      "- get_copy_qr: show QR code / QR token for a book or physical copy (params: bookTitle, bookIndex, copyCode)",
      "- get_my_loans: user's own active loans, due dates, return schedule, or personal borrowing history (params: includeHistory)",
      "- get_circulation_policies: library borrowing rules/loan durations for students & faculty",
      "- get_book_history: borrowing history of a specific book (params: bookTitle, bookIndex)",
      "- get_admin_stats: library statistics, dashboard counts (Admin only)",
      "- get_library_analytics: Admin-only natural-language analytics questions (increased attention/trending, high demand low availability, popular/rising categories, never-borrowed books, zero-result unfulfilled searches, busiest usage hours/heatmap, monthly borrowing changes, smart purchase suggestions, online members, engagement DAU/WAU/MAU) (params: focus, range ('today'|'7d'|'30d'|'90d'|'all'))",
      "- get_admin_users: list or search registered users (Admin only; params: query, role)",
      "- get_admin_loans: list active, overdue, or all library loans (Admin only; params: loanStatus, bookTitle)",
      "- get_admin_copies: list physical copies across library or for a book (Admin only; params: bookTitle, copyStatus)",
      "- propose_issue_book: user wants to borrow/issue a specific book or QR code (params: qrCode, copyCode, bookTitle, bookIndex, borrowerEmail)",
      "- propose_return_book: user wants to return a borrowed book or QR code (params: qrCode, copyCode, bookTitle, bookIndex)",
      "- propose_update_copy_status: admin wants to mark a copy AVAILABLE/LOST/MAINTENANCE (params: copyCode, copyStatus)",
      "- propose_update_policy: admin wants to update loan duration or max loans for STUDENT/FACULTY (params: role, loanDurationDays, maxActiveLoans)",
      "- start_registration: user wants to register / create an account (params: name, email, role)",
      "- start_login: user wants to log in / sign in (params: email)",
      "- general_help: greetings, capabilities question, or unclear request",
      "Respond ONLY with JSON: {\"intent\": \"...\", \"language\": \"en\" | \"te\", \"params\": { ... }}",
    ].join("\n");

    const userPrompt = JSON.stringify({
      recentHistory,
      currentMessage: message,
    });

    try {
      const parsed = await this.groqJsonFn(
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        this.groqOptions
      );
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;
        const rawIntent = typeof obj.intent === "string" ? obj.intent.trim() : "";
        const lang = obj.language === "te" || detectedLang === "te" ? "te" : "en";
        const paramsObj =
          typeof obj.params === "object" &&
          obj.params !== null &&
          !Array.isArray(obj.params)
            ? (obj.params as Record<string, unknown>)
            : {};

        if (rawIntent) {
          return {
            planned: {
              intent: rawIntent as NexoraIntentName,
              language: lang,
              params: paramsObj,
            },
            fallbackUsed: false,
          };
        }
      }
    } catch {
      // Fall back cleanly to deterministic intent planner
    }

    return {
      planned: this.fallbackPlanIntent(message, context),
      fallbackUsed: true,
    };
  }

  private detectNavigationFallback(
    message: string,
    language: "en" | "te",
    bookIndex: number | null
  ): PlannedIntent | null {
    const lower = message.toLowerCase().trim();

    if (
      /\b(go\s+back|previous\s+page|back\s+to\s+(the\s+)?previous|step\s+back)\b/.test(lower) ||
      /మునుపటి\s*పేజీ|వెనక్కి\s*వెళ్ల/.test(message)
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { target: "back" },
      };
    }

    if (
      /\b((open|go\s*to|take\s*me\s*to|navigate\s*to|switch\s*to|return\s*to|show)\s+(the\s+)?(catalogue\s*search|ai\s*discovery))\b/.test(
        lower
      )
    ) {
      return {
        intent: "navigate_to",
        language,
        params: {
          view: "discover",
          searchMode: /\bcatalogue\s*search\b/.test(lower) ? "catalogue" : "ai",
        },
      };
    }

    if (
      /\b((open|go\s*to|take\s*me\s*to|navigate\s*to|return\s*to)\s+(the\s+)?(discover|home(\s*page)?|main\s*page|library\s*catalogue|catalogue)(\s+page|\s+tab)?)\b/.test(
        lower
      ) ||
      /డిస్కవర్(\s*పేజీ)?|హోమ్\s*పేజీ/.test(message)
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "discover" },
      };
    }

    if (
      /\b((open|go\s*to|take\s*me\s*to|navigate\s*to|show)\s+(the\s+)?(sign\s*in|login|log\s*in)\s*(page|screen|view)|sign\s*in\s+page|login\s+page)\b/.test(
        lower
      ) ||
      /(సైన్\s*ఇన్|లాగిన్)\s*పేజీ/.test(message)
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "login" },
      };
    }

    if (
      /\b((open|go\s*to|take\s*me\s*to|navigate\s*to|show)\s+(the\s+)?(sign\s*up|signup|register|registration)\s*(page|screen|view)|sign\s*up\s+page|registration\s+page|register\s+page)\b/.test(
        lower
      ) ||
      /(సైన్\s*అప్|రిజిస్ట్రేషన్|రిజిస్టర్)\s*పేజీ/.test(message)
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "register" },
      };
    }

    // Admin Dashboard & Tabs
    if (
      /\b(shelf\s*management|physical\s+book\s+copies|book\s+copies|copies\s*(&|and)\s*qr|qr\s*management(\s*section|\s*tab)?|manage\s*(book\s*)?copies)\b/.test(
        lower
      ) ||
      /ఫిజికల్\s*(బుక్\s*)?కాపీ|క్యూఆర్\s*మేనేజ్|షెల్ఫ్\s*మేనేజ్/.test(message)
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "admin", adminTab: "copies" },
      };
    }

    if (/\b(desk\s*qr|circulation\s*desk|issue\s*\/?\s*return\s*desk)\b/.test(lower)) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "admin", adminTab: "desk" },
      };
    }

    if (
      /\b((admin|all)\s+loans\s*(&|and)?\s*history|circulation\s+history\s+(tab|section)|overdue\s+loans\s+(tab|section))\b/.test(
        lower
      )
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "admin", adminTab: "loans" },
      };
    }

    if (
      /\b(users\s*(&|and)\s*policies|user\s+management(\s*tab|\s*section)?|circulation\s+policies\s+(tab|section))\b/.test(
        lower
      )
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "admin", adminTab: "users" },
      };
    }

    if (
      /\b(admin\s*dashboard|admin\s*panel|admin\s*page|admin\s*overview|librarian\s*dashboard)\b/.test(
        lower
      ) ||
      /అడ్మిన్\s*(డాష్‌బోర్డ్|డ్యాష్‌బోర్డ్|పేజీ)/.test(message)
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "admin", adminTab: "overview" },
      };
    }

    if (/\b(open\s+(the\s+)?add\s*book|add\s*(a\s*)?new\s*book\s*(modal|form|page))\b/.test(lower)) {
      return {
        intent: "navigate_to",
        language,
        params: { target: "add_book" },
      };
    }

    if (
      /\b((open|go\s*to|take\s*me\s*to|navigate\s*to)\s+(the\s+)?(qr\s*scan(ner)?|scan\s*qr(\s*page)?|qr\s*circulation)|qr\s*scanner\s*page)\b/.test(
        lower
      ) ||
      /క్యూఆర్\s*స్కాన్/.test(message)
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "scan" },
      };
    }

    // Student / Faculty / My Loans
    if (
      /\b((open|go\s*to|navigate\s*to|switch\s*to)\s+(the\s+|my\s+)?borrowing\s+history(\s*tab|\s*section)?|my\s+borrowing\s+history\s+tab)\b/.test(
        lower
      )
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "loans", loansTab: "history" },
      };
    }

    if (
      /\b(student\s*dashboard|student\s*borrowing\s*dashboard)\b/.test(lower) ||
      /స్టూడెంట్\s*(డాష్‌బోర్డ్|డ్యాష్‌బోర్డ్)/.test(message)
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "loans", requestedRoleDashboard: "STUDENT" },
      };
    }

    if (
      /\b(faculty\s*dashboard|faculty\s*borrowing\s*dashboard)\b/.test(lower) ||
      /ఫ్యాకల్టీ\s*(డాష్‌బోర్డ్|డ్యాష్‌బోర్డ్)/.test(message)
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "loans", requestedRoleDashboard: "FACULTY" },
      };
    }

    if (
      /\b((open|go\s*to|take\s*me\s*to|navigate\s*to)\s+(the\s+)?my\s*loans(\s*page|\s*section)?|my\s*loans\s*page)\b/.test(
        lower
      ) ||
      (/నా\s*లోన్స్/.test(message) && /ఓపెన్|తీసుకెళ్ల|వెళ్ల/.test(message))
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "loans", loansTab: "active" },
      };
    }

    // Beyond Books navigation & sub-tabs (checked BEFORE generic book-title fallback!)
    if (
      /\b(manage\s*resources|resource\s*management(\s*section|\s*tab)?)\b/.test(
        lower
      )
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "beyondBooks", beyondBooksTab: "admin_resources" },
      };
    }

    if (
      /\b(resource\s*transactions|equipment\s*transactions|who\s*borrowed\s*what(\s*tab|\s*section)?)\b/.test(
        lower
      )
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "beyondBooks", beyondBooksTab: "admin_transactions" },
      };
    }

    if (/\b(resource\s*analytics|equipment\s*analytics)\b/.test(lower)) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "beyondBooks", beyondBooksTab: "admin_analytics" },
      };
    }

    if (
      /\b(open|go\s*to|navigate\s*to|show|take\s*me\s*to)\s+(the\s+)?((beyond\s*books\s*)?(physical\s*(resource\s*|equipment\s*)?copies|equipment\s*copies|resource\s*copies))(\s+tab|\s+section)?\b/.test(
        lower
      ) &&
      !/\b(book|qr)\b/.test(lower)
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "beyondBooks", beyondBooksTab: "admin_copies" },
      };
    }

    if (
      /\b((open|go\s*to|take\s*me\s*to|navigate\s*to|view)\s+(the\s+)?my\s*borrowed\s*(resources|equipment))\b/.test(
        lower
      )
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "beyondBooks", beyondBooksTab: "my_resources" },
      };
    }

    if (
      /\b(beyond\s*books|equipment\s*(section|catalogue|catalog|page|tab)|resource\s*(catalogue|catalog|section|page)|educational\s*equipment)\b/.test(
        lower
      ) ||
      (/(beyond\s*books|బియాండ్\s*బుక్స్|equipment|resources|పరికరాలు|వనరులు)/i.test(
        message
      ) &&
        /తెరవ|వెళ్ల|తీసుకెళ్ల|చూప|ఓపెన్/.test(message))
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { view: "beyondBooks", beyondBooksTab: "catalogue" },
      };
    }

    // Specific Book Details Navigation (e.g. "Open the details of Python Crash Course", "Open Python Crash Course")
    const detailsMatch = message.match(
      /^(?:open|view|go\s+to|take\s+me\s+to|navigate\s+to|show)\s+(?:the\s+)?(?:(?:book\s+)?details(?:\s+page|\s+modal)?\s+(?:of|for)\s+)(.+)$/i
    );
    if (detailsMatch?.[1]) {
      const targetTitle = detailsMatch[1].replace(/[?!.]+$/, "").trim();
      return {
        intent: "navigate_to",
        language,
        params: {
          bookTitle: targetTitle,
          ...(bookIndex !== null ? { bookIndex: bookIndex + 1 } : {}),
        },
      };
    }

    const openGenericMatch = message.match(
      /^(?:open|go\s+to|navigate\s+to|take\s+me\s+to)\s+(?:the\s+)?(?:book\s+)?(.+?)(?:\s+book\s+details|\s+details)?$/i
    );
    // Research Compass <-> NEXORA AI same-window switching (EN + TE)
    if (
      /\b(open|launch|show|switch\s*to|go\s*to)\s+(the\s+)?research\s*compass\b/.test(
        lower
      ) ||
      /\b(i\s+want\s+to\s+explore\s+research|explore\s+research|find\s+research\s+opportunities|show\s+my\s+research\s+roadmap)\b/.test(
        lower
      ) ||
      /research\s*compass.*(తెరవ|ఓపెన్|వెళ్ల|చూప)/i.test(message)
    ) {
      return {
        intent: "navigate_to",
        language,
        params: {
          target: "research_compass",
          ...(message.trim().length > 26 ? { researchPrompt: message } : {}),
        },
      };
    }

    if (
      /\b(open|switch\s*to|back\s*to|return\s*to|go\s*to)\s+nexora\b/.test(lower) ||
      /nexora\s*(కి\s*(వెళ్ల|వెళ్ళు)|తెరవ|ఓపెన్)/i.test(message)
    ) {
      return {
        intent: "navigate_to",
        language,
        params: { target: "nexora_chat" },
      };
    }

    // Smart Book Locator & Digital Library Shelf navigation (EN + TE)
    const rackNavMatch = message.match(
      /^(?:navigate\s+to|go\s+to|open|take\s+me\s+to|show)\s+(?:rack\s+)?([A-Z]\d{2})\b/i
    ) || message.match(/(?:Rack|ర్యాక్)\s+([A-Z]\d{2})\s*(?:కి\s*(?:తీసుకెళ్ల|వెళ్ల)|తెరవ|ఓపెన్)/i);
    if (rackNavMatch?.[1] && /\b(rack|ర్యాక్)\b/i.test(message)) {
      return {
        intent: "navigate_to",
        language,
        params: {
          view: "locator",
          locatorTab: "shelf",
          rackCode: rackNavMatch[1].toUpperCase(),
        },
      };
    }

    if (
      /\b((open|go\s*to|take\s*me\s*to|navigate\s*to|show)\s+(the\s+)?(digital\s*(library\s*)?shelf|smart\s*book\s*locator|book\s*locator|library\s*floor\s*map|floor\s*map))\b/.test(
        lower
      ) ||
      /(digital\s*shelf|డిజిటల్\s*షెల్ఫ్|స్మార్ట్\s*బుక్\s*లొకేటర్).*(తెరవ|ఓపెన్|వెళ్ల|తీసుకెళ్ల|చూప)/i.test(
        message
      )
    ) {
      return {
        intent: "navigate_to",
        language,
        params: {
          view: "locator",
          locatorTab: /locator|floor\s*map/.test(lower) ? "locator" : "shelf",
        },
      };
    }

    if (
      openGenericMatch?.[1] &&
      !/\b(books\s+(about|on|for)|beyond\s*books|research\s*compass|nexora|digital\s*(library\s*)?shelf|smart\s*book\s*locator|shelf\s*management|rack\s+[a-z0-9]+|equipment|resources?|manage\s*resources|physical\s*copies|resource\s*transactions|resource\s*analytics|my\s*loans|discover|home|sign\s*in|sign\s*up|login|register|admin|student|faculty|qr|scan|previous|back)\b/i.test(
        openGenericMatch[1]
      )
    ) {
      const targetTitle = openGenericMatch[1].replace(/[?!.]+$/, "").trim();
      return {
        intent: "navigate_to",
        language,
        params: {
          bookTitle: targetTitle,
          ...(bookIndex !== null ? { bookIndex: bookIndex + 1 } : {}),
        },
      };
    }

    const teBookMatch = message.match(
      /(.+?)\s+(?:పుస్తకం\s+)?(?:వివరాలు\s*(?:ఓపెన్|చూప)|ఓపెన్\s*చేయండి)/
    );
    if (teBookMatch?.[1] && !/డిస్కవర్|లోన్స్|అడ్మిన్|సైన్|లాగిన్|రిజిస్ట్రేషన్|హోమ్/.test(teBookMatch[1])) {
      return {
        intent: "navigate_to",
        language,
        params: { bookTitle: teBookMatch[1].trim() },
      };
    }

    return null;
  }

  private fallbackPlanIntent(
    message: string,
    context: NexoraConversationContext
  ): PlannedIntent {
    const language = detectMessageLanguage(message);
    const lower = message.toLowerCase();
    const email = extractEmailFromText(message);
    const { qrToken, copyCode } = extractQrTokenOrCodeFromText(message);
    const bookIndex = normalizeBookRefIndex(message);

    const navIntent = this.detectNavigationFallback(message, language, bookIndex);
    if (navIntent) {
      return navIntent;
    }

    if (
      /\b(register|sign\s*up|create\s*(an?\s*)?account|new\s*account)\b/.test(lower) ||
      /నమోదు|రిజిస్టర్|ఖాతా\s*తెరవ/.test(message)
    ) {
      return {
        intent: "start_registration",
        language,
        params: { ...(email ? { email } : {}) },
      };
    }

    if (
      /\b(log\s*in|sign\s*in|login|signin)\b/.test(lower) ||
      /లాగిన్|సైన్\s*ఇన్/.test(message)
    ) {
      return {
        intent: "start_login",
        language,
        params: { ...(email ? { email } : {}) },
      };
    }

    if (
      /\b(who\s+borrowed\s+(the\s+)?.+|borrowed\s+the\s+(tripod|microphone|projector|webcam|calculator|hdmi|adapter|remote|cable|recorder|equipment|resource))\b/.test(
        lower
      ) &&
      EQUIPMENT_TERMS_REGEX.test(lower)
    ) {
      return {
        intent: "beyond_books_query",
        language,
        params: { mode: "admin_who_borrowed", query: message },
      };
    }

    // Normal Research Compass shared queries (handled inline in NEXORA chat)
    if (
      /\b(latest\s+faculty\s+research\s+interests|faculty\s+(interested|working)\s+in|find\s+faculty)\b/.test(
        lower
      )
    ) {
      return {
        intent: "research_query",
        language,
        params: {
          mode: /\blatest\b/.test(lower) ? "latest_faculty" : "faculty",
          topic: message,
        },
      };
    }

    if (
      /\b(papers?\s+(are\s+)?related\s+to\s+my\s+research|what\s+skills\s+do\s+i\s+need\s+for\s+.+\s+research|research\s+papers)\b/.test(
        lower
      ) ||
      /research\s*papers.*కావాలి/i.test(message)
    ) {
      return {
        intent: "research_query",
        language,
        params: {
          mode: /\bskills\b/.test(lower) ? "skills" : "papers",
          topic: message,
        },
      };
    }

    if (
      /\b(my\s*borrowed\s*(resources|equipment)|my\s*equipment\s*(borrowing\s*)?history|when\s+should\s+i\s+return\s+(my\s+)?(tripod|microphone|mic|hdmi|adapter|calculator|projector|webcam|remote|cable|recorder|equipment|resource))\b/.test(
        lower
      )
    ) {
      return {
        intent: "beyond_books_query",
        language,
        params: { mode: "my_transactions", query: message },
      };
    }

    if (
      EQUIPMENT_TERMS_REGEX.test(lower) &&
      /\b(find|show|available|search|borrow|any|check)\b/.test(lower)
    ) {
      return {
        intent: "beyond_books_query",
        language,
        params: {
          mode: "catalogue",
          query: message,
          availableOnly: /\bavailable\b/.test(lower),
        },
      };
    }

    // Smart Book Locator Admin modification proposals (confirm required)
    if (
      /\b(move|assign|reposition)\b/.test(lower) &&
      (copyCode || /\bshelf\b|\brack\b|\bslot\b/.test(lower)) &&
      /\b(rack|shelf|slot)\b/.test(lower)
    ) {
      const targetRack = message.match(/\brack\s+([A-Z]\d{2})\b/i)?.[1]?.toUpperCase();
      const targetShelf = message.match(/\bshelf\s+([A-Z0-9]{1,6})\b/i)?.[1]?.toUpperCase();
      const targetSlot = message.match(/\bslot\s+(\d{1,3})\b/i)?.[1];
      return {
        intent: "propose_manage_location",
        language,
        params: {
          operation: "ASSIGN_COPY",
          ...(copyCode ? { copyCode } : {}),
          ...(targetRack ? { rackCode: targetRack } : {}),
          ...(targetShelf ? { shelfCode: targetShelf } : {}),
          ...(targetSlot ? { slotNumber: Number(targetSlot) } : {}),
        },
      };
    }

    if (/\b(add|create)\s+(a\s+)?(new\s+)?shelf\b/.test(lower)) {
      const rackRef = message.match(/\b(?:in|on|to)\s+rack\s+([A-Z]\d{2})\b/i)?.[1]?.toUpperCase();
      const shelfRef = message.match(/\bshelf\s+([A-Z0-9]{1,6})\b/i)?.[1]?.toUpperCase();
      return {
        intent: "propose_manage_location",
        language,
        params: {
          operation: "CREATE_SHELF",
          ...(rackRef ? { rackCode: rackRef } : {}),
          ...(shelfRef ? { shelfCode: shelfRef } : {}),
        },
      };
    }

    if (/\b(add|create)\s+(a\s+)?(new\s+)?rack\b/.test(lower)) {
      const rackRef = message.match(/\brack\s+([A-Z]\d{2})\b/i)?.[1]?.toUpperCase();
      return {
        intent: "propose_manage_location",
        language,
        params: {
          operation: "CREATE_RACK",
          ...(rackRef ? { rackCode: rackRef } : {}),
          rawText: message,
        },
      };
    }

    // Smart Book Locator Shelf Browsing & Diagnostics
    if (/\b(unassigned\s*(copies|books|locations?)|copies\s+without\s+(a\s+)?location)\b/.test(lower)) {
      return {
        intent: "browse_shelf",
        language,
        params: { mode: "unassigned" },
      };
    }

    if (/\b(location\s*conflicts?|shelf\s*conflicts?|duplicate\s*slots?)\b/.test(lower)) {
      return {
        intent: "browse_shelf",
        language,
        params: { mode: "conflicts" },
      };
    }

    if (/\b(books\s+in\s+rack|show\s+(all\s+)?books\s+in\s+rack)\s+([A-Z0-9]+)\b/i.test(lower)) {
      const rackMatch = message.match(/\brack\s+([A-Z0-9]+)\b/i);
      return {
        intent: "browse_shelf",
        language,
        params: { mode: "rack", rackCode: rackMatch?.[1]?.toUpperCase() ?? "" },
      };
    }

    if (/\b(books\s+in\s+shelf|show\s+(all\s+)?books\s+in\s+shelf)\s+([A-Z0-9]+)\b/i.test(lower)) {
      const shelfMatch = message.match(/\bshelf\s+([A-Z0-9]+)\b/i);
      return {
        intent: "browse_shelf",
        language,
        params: { mode: "shelf", shelfCode: shelfMatch?.[1]?.toUpperCase() ?? "" },
      };
    }

    if (/\bshow\s+(me\s+)?(the\s+)?(.+?)\s+shelf\b/i.test(lower)) {
      const catMatch = message.match(/\bshow\s+(?:me\s+)?(?:the\s+)?(.+?)\s+shelf\b/i);
      return {
        intent: "browse_shelf",
        language,
        params: { mode: "category", category: catMatch?.[1]?.trim() ?? "" },
      };
    }

    // Smart Book Locator Book/Copy Location Queries (EN + TE)
    if (
      /\b(where\s+(can\s+i\s+find|is)|locate\s+(the\s+book|book)?|which\s+rack|show\s+all\s+locations\s+of|nearest\s+available\s+copy|available\s+copies\s+of)\b/.test(
        lower
      ) ||
      /ఎక్కడ\s*ఉంది|ఎక్కడ\s*కనుగొనగలను|అందుబాటులో\s*ఉన్న\s*కాపీలు/.test(message)
    ) {
      return {
        intent: "locate_book",
        language,
        params: {
          ...(copyCode ? { copyCode } : {}),
          ...(bookIndex !== null ? { bookIndex: bookIndex + 1 } : {}),
          nearestOnly: /\bnearest\b/.test(lower),
          availableOnly: /\bavailable\b/.test(lower),
          bookTitle: message,
        },
      };
    }

    if (
      /\b(analytics|insights?|demand\s*pressure|high\s*demand|low\s*availability|unfulfilled\s*search|no\s*results?|never\s*borrowed|not\s*been\s*borrowed|purchase\s*suggestion|additional\s*copies|should\s*(the\s*library|we)\s*(buy|purchase|acquire)|busiest|peak\s*(usage|hours?|period)|heatmap|trending|increased\s*attention|becoming\s*more\s*popular|reading\s*trends|engagement|members\s*(currently\s*)?online|borrowing\s*activity\s*changed)\b/.test(
        lower
      ) ||
      /విశ్లేషణ|ట్రెండ్|డిమాండ్/.test(message)
    ) {
      return { intent: "get_library_analytics", language, params: { query: message } };
    }

    if (/\b(stat|statistics|overview|dashboard\s*numbers|how\s*many\s*users)\b/.test(lower)) {
      return { intent: "get_admin_stats", language, params: {} };
    }

    if (/\b(all\s*users|registered\s*users|list\s*users|show\s*users)\b/.test(lower)) {
      return { intent: "get_admin_users", language, params: {} };
    }

    if (/\b(policy|policies|loan\s*duration|how\s*long\s*can)\b/.test(lower)) {
      if (/\b(update|change|set)\b/.test(lower)) {
        const role = /\bfaculty\b/.test(lower) ? "FACULTY" : "STUDENT";
        const daysMatch = lower.match(/(\d+)\s*days?/);
        return {
          intent: "propose_update_policy",
          language,
          params: {
            role,
            ...(daysMatch?.[1] ? { loanDurationDays: Number(daysMatch[1]) } : {}),
          },
        };
      }
      return { intent: "get_circulation_policies", language, params: {} };
    }

    if (/\b(qr|qr\s*code|token)\b/.test(lower) || /క్యూఆర్/.test(message)) {
      return {
        intent: "get_copy_qr",
        language,
        params: {
          ...(copyCode ? { copyCode } : {}),
          ...(bookIndex !== null ? { bookIndex: bookIndex + 1 } : {}),
          bookTitle: message,
        },
      };
    }

    if (
      /\b(my\s*loans|borrowed\s*books|when\s*should\s*i\s*return|due\s*date|active\s*loans|my\s*history|active\s*borrowings|currently\s*holding|returned\s*books)\b/.test(
        lower
      ) ||
      /లోన్|అప్పు|తిరిగి\s*ఇవ్వ/.test(message)
    ) {
      return { intent: "get_my_loans", language, params: { includeHistory: true } };
    }

    if (/\b(overdue|all\s*loans|circulation\s*history)\b/.test(lower)) {
      return {
        intent: "get_admin_loans",
        language,
        params: /\boverdue\b/.test(lower) ? { loanStatus: "OVERDUE" } : {},
      };
    }

    if (/\b(borrowing\s*history)\b/.test(lower)) {
      return {
        intent: "get_book_history",
        language,
        params: {
          bookTitle: message,
          ...(bookIndex !== null ? { bookIndex: bookIndex + 1 } : {}),
        },
      };
    }

    // Voice-controlled catalogue filters & sorting
    if (
      /\b(show\s+all\s+books\s+again|reset\s+filters|clear\s+filters)\b/.test(lower)
    ) {
      return {
        intent: "filter_catalogue",
        language,
        params: { resetAll: true },
      };
    }

    if (/\b(remove|clear)\s+(the\s+)?availability\s+filter\b/.test(lower)) {
      return {
        intent: "filter_catalogue",
        language,
        params: { availableOnly: false },
      };
    }

    if (
      /\b(show\s+only\s+(the\s+)?available(\s+(ones|copies|books))?|only\s+available\s+copies)\b/.test(
        lower
      ) ||
      /అందుబాటులో\s+ఉన్న\s+పుస్తకాలు\s+మాత్రమే/.test(message)
    ) {
      return {
        intent: "filter_catalogue",
        language,
        params: { availableOnly: true },
      };
    }

    if (/\bfilter\s+by\b/.test(lower)) {
      const catMatch = message.match(/filter\s+by\s+(.+)/i);
      const rawCat = catMatch?.[1]?.replace(/[?!.]+$/, "").trim() ?? "";
      return {
        intent: "filter_catalogue",
        language,
        params: { category: rawCat },
      };
    }

    if (/\bsort\s+by\s+(book\s+)?title\b/.test(lower)) {
      return {
        intent: "filter_catalogue",
        language,
        params: { sortBy: "title" },
      };
    }

    if (/\bsort\s+by\s+(published\s+)?year\b/.test(lower)) {
      return {
        intent: "filter_catalogue",
        language,
        params: { sortBy: "year" },
      };
    }

    const yearMatch = lower.match(/\bpublished\s+after\s+(\d{4})\b/);
    if (yearMatch?.[1]) {
      return {
        intent: "filter_catalogue",
        language,
        params: { publishedAfter: Number(yearMatch[1]) },
      };
    }

    if (/\b(return\s*(this|the|my|a)?\s*(book|copy)|return\s+nx)\b/.test(lower)) {
      return {
        intent: "propose_return_book",
        language,
        params: {
          ...(qrToken ? { qrCode: qrToken } : {}),
          ...(copyCode ? { copyCode } : {}),
          ...(bookIndex !== null ? { bookIndex: bookIndex + 1 } : {}),
          bookTitle: message,
        },
      };
    }

    if (/\b(borrow|issue|check\s*out)\b/.test(lower)) {
      return {
        intent: "propose_issue_book",
        language,
        params: {
          ...(qrToken ? { qrCode: qrToken } : {}),
          ...(copyCode ? { copyCode } : {}),
          ...(bookIndex !== null ? { bookIndex: bookIndex + 1 } : {}),
          bookTitle: message,
        },
      };
    }

    if (
      /\b(details|how\s*many\s*copies|copies\s*(are\s*)?available|availability\s*of|tell\s*me\s*about|tell\s*me\s*more\s*about|which\s*one\s*would\s*you\s*recommend)\b/.test(
        lower
      ) &&
      (context.lastBookId || bookIndex !== null || /of\s+.+/i.test(message))
    ) {
      return {
        intent: "get_book_details",
        language,
        params: {
          bookTitle: message,
          ...(bookIndex !== null ? { bookIndex: bookIndex + 1 } : {}),
        },
      };
    }

    if (
      /\b(find|search|show|suggest|recommend|books?|author|written\s*by|about|available|ml|python|cloud|algorithms|ai|database|beginner|beginners)\b/.test(
        lower
      ) ||
      /పుస్తక|పైథాన్|మెషిన్|క్లౌడ్|డేటా/.test(message)
    ) {
      return {
        intent: "search_books",
        language,
        params: {
          query: message,
          availableOnly: /\bavailable\b/.test(lower) && /\b(right\s*now|only|currently)\b/.test(lower),
          useAiDiscovery: true,
        },
      };
    }

    return { intent: "general_help", language, params: {} };
  }

  private async resolveTargetBook(
    params: Record<string, unknown>,
    context: NexoraConversationContext,
    rawMessage: string
  ): Promise<(BookRecord & { availability: AvailabilityInfo }) | null> {
    const bookIndexRaw = Number(params.bookIndex);
    if (
      Number.isInteger(bookIndexRaw) &&
      bookIndexRaw >= 1 &&
      context.recentBooks &&
      context.recentBooks[bookIndexRaw - 1]
    ) {
      const picked = context.recentBooks[bookIndexRaw - 1]!;
      return this.books.getBookById(picked.id);
    }

    const titleCandidate =
      typeof params.bookTitle === "string" && params.bookTitle.trim().length >= 2
        ? params.bookTitle.trim()
        : "";

    // Check if user referred to "this book" / "it" / "that book"
    const isDeictic =
      /\b(this\s*book|that\s*book|the\s*book|it|this\s*one|same\s*book)\b/i.test(
        rawMessage
      ) && context.lastBookId;
    if (isDeictic && context.lastBookId) {
      return this.books.getBookById(context.lastBookId);
    }

    if (titleCandidate) {
      // Strip helper phrasing like "Show me the QR code of Python Crash Course"
      const cleaned = titleCandidate
        .replace(
          /^(show\s*me\s*|what\s*is\s*|get\s*|find\s*|details\s*of\s*|qr\s*code\s*(of|for)\s*|how\s*many\s*copies\s*of\s*|borrowing\s*history\s*of\s*|the\s*)+/gi,
          ""
        )
        .replace(/[?!.]+$/, "")
        .trim();

      const searchQuery = cleaned.length >= 2 ? cleaned : titleCandidate;
      const res = await this.books.searchBooks({
        q: searchQuery,
        page: 1,
        limit: 5,
      });
      if (res.books[0]) {
        return res.books[0];
      }
    }

    if (context.lastBookId) {
      return this.books.getBookById(context.lastBookId);
    }

    return null;
  }

  private async executeNavigateIntent(args: {
    message: string;
    planned: PlannedIntent;
    fallbackUsed: boolean;
    context: NexoraConversationContext;
    actor: PublicUser | null;
  }): Promise<NexoraChatResponse> {
    const { message, planned, fallbackUsed, context, actor } = args;
    const p = planned.params;
    const isTe = planned.language === "te";

    const rawTarget = typeof p.target === "string" ? p.target.trim().toLowerCase() : "";
    const rawViewLower = typeof p.view === "string" ? p.view.trim().toLowerCase() : "";
    const normalizedView =
      rawViewLower === "beyondbooks" ||
      rawViewLower === "beyond_books" ||
      rawViewLower === "beyond-books"
        ? "beyondBooks"
        : rawViewLower;
    const rawAdminTab = typeof p.adminTab === "string" ? p.adminTab.trim().toLowerCase() : "";
    const rawLoansTab = typeof p.loansTab === "string" ? p.loansTab.trim().toLowerCase() : "";
    const rawSearchMode =
      p.searchMode === "catalogue" || p.searchMode === "ai" ? p.searchMode : undefined;
    const requestedRoleDashboard =
      p.requestedRoleDashboard === "STUDENT" || p.requestedRoleDashboard === "FACULTY"
        ? p.requestedRoleDashboard
        : undefined;

    if (rawTarget === "research_compass") {
      const researchPrompt =
        typeof p.researchPrompt === "string" && p.researchPrompt.trim()
          ? p.researchPrompt.trim()
          : undefined;
      return {
        reply: isTe
          ? "**Nexus Research Compass** మోడ్‌కు మారుస్తున్నాము."
          : "Switching this assistant window to **Nexus Research Compass**.",
        intent: "navigate_to",
        language: planned.language,
        fallbackUsed,
        uiAction: {
          type: "SWITCH_MODE",
          targetMode: "research",
          ...(researchPrompt ? { researchPrompt } : {}),
        },
        context,
      };
    }

    if (rawTarget === "nexora_chat") {
      return {
        reply: isTe
          ? "**NEXORA AI** చాట్ మోడ్‌కు తిరిగి మారుతున్నాము."
          : "Switching back to **NEXORA AI** chat.",
        intent: "navigate_to",
        language: planned.language,
        fallbackUsed,
        uiAction: {
          type: "SWITCH_MODE",
          targetMode: "chat",
        },
        context,
      };
    }

    if (rawTarget === "back") {
      const target: NexoraNavigationTarget = {
        kind: "back",
        label: "Previous Page",
      };
      return {
        reply: isTe
          ? "మునుపటి పేజీకి తిరిగి వెళ్తున్నాము."
          : "Returning to the previous page.",
        intent: "navigate_to",
        language: planned.language,
        fallbackUsed,
        uiAction: {
          type: "NAVIGATE",
          navigation: target,
        },
        context,
      };
    }

    if (rawTarget === "add_book") {
      if (!actor || actor.role !== "ADMIN") {
        return {
          reply: isTe
            ? "అనుమతి నిరాకరించబడింది. కొత్త పుస్తకాలను చేర్చడం లైబ్రరీ అడ్మినిస్ట్రేటర్లకు మాత్రమే పరిమితం."
            : "Access denied. Opening the Add Book form is restricted to Library Administrators (`ADMIN`).",
          intent: "navigate_to",
          language: planned.language,
          fallbackUsed,
          uiAction: null,
          context,
        };
      }
      return {
        reply: isTe
          ? "కొత్త పుస్తకాన్ని జోడించే ఫారమ్‌ను ఓపెన్ చేస్తున్నాము."
          : "Opening the **Add Book** form.",
        intent: "navigate_to",
        language: planned.language,
        fallbackUsed,
        uiAction: {
          type: "NAVIGATE",
          navigation: { kind: "add_book", label: "Add Book" },
        },
        context,
      };
    }

    const validViews: NexoraNavigationView[] = [
      "discover",
      "scan",
      "loans",
      "admin",
      "login",
      "register",
      "beyondBooks",
      "locator",
    ];
    if (validViews.includes(normalizedView as NexoraNavigationView)) {
      const view = normalizedView as NexoraNavigationView;

      if (view === "locator") {
        const rawLocTab =
          typeof p.locatorTab === "string" ? p.locatorTab.trim().toLowerCase() : "shelf";
        const locatorTab: NexoraLocatorTab =
          rawLocTab === "locator" ? "locator" : "shelf";
        const rackCode =
          typeof p.rackCode === "string" && p.rackCode.trim()
            ? p.rackCode.trim().toUpperCase()
            : undefined;
        const shelfCode =
          typeof p.shelfCode === "string" && p.shelfCode.trim()
            ? p.shelfCode.trim().toUpperCase()
            : undefined;
        const category =
          typeof p.category === "string" && p.category.trim()
            ? p.category.trim()
            : undefined;

        const targetLabel = rackCode
          ? `Digital Library Shelf · Rack ${rackCode}`
          : locatorTab === "locator"
            ? "Smart Book Locator & Floor Map"
            : "Digital Library Shelf";

        return {
          reply: isTe
            ? `**${targetLabel}** ను ఓపెన్ చేస్తున్నాము.`
            : `Opening **${targetLabel}**.`,
          intent: "navigate_to",
          language: planned.language,
          fallbackUsed,
          uiAction: {
            type: "NAVIGATE",
            navigation: {
              kind: "view",
              view: "locator",
              locatorTab,
              ...(rackCode ? { rackCode } : {}),
              ...(shelfCode ? { shelfCode } : {}),
              ...(category ? { category } : {}),
              label: targetLabel,
            },
          },
          context,
        };
      }

      if (view === "beyondBooks") {
        const rawBbTab =
          typeof p.beyondBooksTab === "string" ? p.beyondBooksTab.trim() : "catalogue";
        const validBbTabs: NexoraBeyondBooksTab[] = [
          "catalogue",
          "my_resources",
          "admin_resources",
          "admin_copies",
          "admin_transactions",
          "admin_analytics",
        ];
        const beyondBooksTab: NexoraBeyondBooksTab = validBbTabs.includes(
          rawBbTab as NexoraBeyondBooksTab
        )
          ? (rawBbTab as NexoraBeyondBooksTab)
          : "catalogue";

        if (beyondBooksTab === "my_resources" && !actor) {
          return {
            reply: isTe
              ? "మీరు తీసుకున్న Beyond Books పరికరాలను చూడటానికి దయచేసి ముందుగా సైన్ ఇన్ చేయండి."
              : "Please sign in first to view **My Borrowed Resources** in Beyond Books.",
            intent: "navigate_to",
            language: planned.language,
            fallbackUsed,
            uiAction: null,
            context,
          };
        }

        const adminOnlyBbTabs: NexoraBeyondBooksTab[] = [
          "admin_resources",
          "admin_copies",
          "admin_transactions",
          "admin_analytics",
        ];
        if (adminOnlyBbTabs.includes(beyondBooksTab)) {
          if (!actor || actor.role !== "ADMIN") {
            return {
              reply: isTe
                ? "అనుమతి నిరాకరించబడింది. Beyond Books రిసోర్స్ మేనేజ్‌మెంట్, ఫిజికల్ కాపీలు, లావాదేవీలు మరియు అనలిటిక్స్ అడ్మిన్‌లకు మాత్రమే పరిమితం."
                : "Access denied. Beyond Books management, physical copy control, resource transactions, and resource analytics are restricted to Library Administrators (`ADMIN`).",
              intent: "navigate_to",
              language: planned.language,
              fallbackUsed,
              uiAction: null,
              context,
            };
          }
        }

        const bbLabels: Record<NexoraBeyondBooksTab, string> = {
          catalogue: "Beyond Books",
          my_resources: "My Borrowed Resources (Beyond Books)",
          admin_resources: "Beyond Books · Manage Resources",
          admin_copies: "Beyond Books · Physical Copies",
          admin_transactions: "Beyond Books · Resource Transactions",
          admin_analytics: "Beyond Books · Resource Analytics",
        };
        const label = bbLabels[beyondBooksTab];

        return {
          reply: isTe
            ? `**${label}** విభాగాన్ని ఓపెన్ చేస్తున్నాము.`
            : `Opening **${label}**.`,
          intent: "navigate_to",
          language: planned.language,
          fallbackUsed,
          uiAction: {
            type: "NAVIGATE",
            navigation: {
              kind: "view",
              view: "beyondBooks",
              beyondBooksTab,
              label,
            },
          },
          context,
        };
      }

      if (view === "discover") {
        const label =
          rawSearchMode === "catalogue"
            ? "Catalogue Search"
            : rawSearchMode === "ai"
              ? "AI Discovery"
              : "Discover";
        return {
          reply: isTe
            ? "**Discover** పేజీని ఓపెన్ చేస్తున్నాము."
            : `Opening **${label}**.`,
          intent: "navigate_to",
          language: planned.language,
          fallbackUsed,
          uiAction: {
            type: "NAVIGATE",
            navigation: {
              kind: "view",
              view: "discover",
              ...(rawSearchMode ? { searchMode: rawSearchMode } : {}),
              label,
            },
          },
          context,
        };
      }

      if (view === "login" || view === "register") {
        if (actor) {
          return {
            reply: isTe
              ? `మీరు ఇప్పటికే **${actor.name}** (${actor.role}) ఖాతాతో సైన్ ఇన్ అయి ఉన్నారు.`
              : `You are already signed in as **${actor.name}** (${actor.role}).`,
            intent: "navigate_to",
            language: planned.language,
            fallbackUsed,
            uiAction: null,
            context,
          };
        }
        const label = view === "login" ? "Sign In" : "Sign Up";
        return {
          reply: isTe
            ? `**${label}** పేజీని ఓపెన్ చేస్తున్నాము.`
            : `Opening the **${label}** page.`,
          intent: "navigate_to",
          language: planned.language,
          fallbackUsed,
          uiAction: {
            type: "NAVIGATE",
            navigation: { kind: "view", view, label },
          },
          context,
        };
      }

      if (view === "scan") {
        if (!actor) {
          return {
            reply: isTe
              ? "QR స్కానర్‌ను ఉపయోగించడానికి ముందుగా సైన్ ఇన్ చేయండి."
              : "Authentication is required to open the QR Scanner. Please sign in with your Student, Faculty, or Admin account first.",
            intent: "navigate_to",
            language: planned.language,
            fallbackUsed,
            uiAction: null,
            context,
          };
        }
        return {
          reply: isTe
            ? "**QR Scan** పేజీని ఓపెన్ చేస్తున్నాము."
            : "Opening the **QR Scan** circulation page.",
          intent: "navigate_to",
          language: planned.language,
          fallbackUsed,
          uiAction: {
            type: "NAVIGATE",
            navigation: { kind: "view", view: "scan", label: "QR Scan" },
          },
          context,
        };
      }

      if (view === "loans") {
        if (!actor) {
          return {
            reply: isTe
              ? "మీ లోన్స్ మరియు డాష్‌బోర్డ్ చూడటానికి ముందుగా సైన్ ఇన్ చేయండి."
              : "Please sign in to access My Loans and your borrowing dashboard.",
            intent: "navigate_to",
            language: planned.language,
            fallbackUsed,
            uiAction: null,
            context,
          };
        }
        if (requestedRoleDashboard === "STUDENT" && actor.role !== "STUDENT") {
          return {
            reply: isTe
              ? `స్టూడెంట్ డాష్‌బోర్డ్ స్టూడెంట్ ఖాతాలకు మాత్రమే పరిమితం. మీ ప్రస్తుత పాత్ర: ${actor.role}.`
              : `The Student dashboard is restricted to Student accounts. Your current role is **${actor.role}**.`,
            intent: "navigate_to",
            language: planned.language,
            fallbackUsed,
            uiAction: null,
            context,
          };
        }
        if (requestedRoleDashboard === "FACULTY" && actor.role !== "FACULTY") {
          return {
            reply: isTe
              ? `ఫ్యాకల్టీ డాష్‌బోర్డ్ ఫ్యాకల్టీ ఖాతాలకు మాత్రమే పరిమితం. మీ ప్రస్తుత పాత్ర: ${actor.role}.`
              : `The Faculty dashboard is restricted to Faculty accounts. Your current role is **${actor.role}**.`,
            intent: "navigate_to",
            language: planned.language,
            fallbackUsed,
            uiAction: null,
            context,
          };
        }

        const loansTab: NexoraLoansTab | undefined =
          rawLoansTab === "history" || rawLoansTab === "active"
            ? (rawLoansTab as NexoraLoansTab)
            : undefined;
        const label =
          loansTab === "history"
            ? "Borrowing History"
            : requestedRoleDashboard === "FACULTY"
              ? "Faculty Dashboard"
              : requestedRoleDashboard === "STUDENT"
                ? "Student Dashboard"
                : "My Loans";

        return {
          reply: isTe
            ? `**${label}** పేజీని ఓపెన్ చేస్తున్నాము.`
            : `Navigating to **${label}**.`,
          intent: "navigate_to",
          language: planned.language,
          fallbackUsed,
          uiAction: {
            type: "NAVIGATE",
            navigation: {
              kind: "view",
              view: "loans",
              ...(loansTab ? { loansTab } : {}),
              label,
            },
          },
          context,
        };
      }

      if (view === "admin") {
        if (!actor) {
          return {
            reply: isTe
              ? "అడ్మిన్ డాష్‌బోర్డ్‌కు ప్రాప్యత కోసం లైబ్రరీ అడ్మినిస్ట్రేటర్ ఖాతాతో సైన్ ఇన్ చేయండి."
              : "Authentication is required. Please sign in with a Library Administrator account to access the Admin Dashboard.",
            intent: "navigate_to",
            language: planned.language,
            fallbackUsed,
            uiAction: null,
            context,
          };
        }
        if (actor.role !== "ADMIN") {
          return {
            reply: isTe
              ? "అనుమతి నిరాకరించబడింది. అడ్మిన్ డాష్‌బోర్డ్ మరియు ఫిజికల్ కాపీల / QR మేనేజ్‌మెంట్ విభాగాలు అడ్మిన్‌లకు మాత్రమే పరిమితం."
              : "Access denied. The Admin Dashboard and Physical Book Copies / QR management sections are restricted to Library Administrators (`ADMIN`).",
            intent: "navigate_to",
            language: planned.language,
            fallbackUsed,
            uiAction: null,
            context,
          };
        }

        const validTabs: NexoraAdminTab[] = ["overview", "copies", "desk", "loans", "users"];
        const adminTab: NexoraAdminTab = validTabs.includes(rawAdminTab as NexoraAdminTab)
          ? (rawAdminTab as NexoraAdminTab)
          : "overview";
        const tabLabels: Record<NexoraAdminTab, string> = {
          overview: "Admin Dashboard",
          copies: "Physical Book Copies & QR Management",
          desk: "Desk QR Issue / Return",
          loans: "Admin Loans & History",
          users: "Users & Policies",
        };
        const label = tabLabels[adminTab];

        return {
          reply: isTe
            ? `**${label}** విభాగాన్ని ఓపెన్ చేస్తున్నాము.`
            : `Opening **${label}** in the Admin Dashboard.`,
          intent: "navigate_to",
          language: planned.language,
          fallbackUsed,
          uiAction: {
            type: "NAVIGATE",
            navigation: {
              kind: "view",
              view: "admin",
              adminTab,
              label,
            },
          },
          context,
        };
      }
    }

    // Specific book details navigation
    const bookIndexRaw = Number(p.bookIndex);
    if (
      Number.isInteger(bookIndexRaw) &&
      bookIndexRaw >= 1 &&
      context.recentBooks &&
      context.recentBooks[bookIndexRaw - 1]
    ) {
      const picked = context.recentBooks[bookIndexRaw - 1]!;
      const book = await this.books.getBookById(picked.id);
      if (book) {
        const copies = await this.copies.listBookCopiesPublic(book.id);
        return {
          reply: isTe
            ? `**${book.title}** వివరాలను ఓపెన్ చేస్తున్నాము.`
            : `Opening book details for **${book.title}**.`,
          intent: "navigate_to",
          language: planned.language,
          fallbackUsed,
          selectedBook: { book, copies },
          uiAction: {
            type: "NAVIGATE",
            bookId: book.id,
            navigation: {
              kind: "book_details",
              bookId: book.id,
              label: book.title,
            },
          },
          context: {
            ...context,
            lastBookId: book.id,
            lastBookTitle: book.title,
          },
        };
      }
    }

    const rawBookTitle =
      typeof p.bookTitle === "string" && p.bookTitle.trim().length > 0
        ? p.bookTitle.trim()
        : message;
    const isDeictic =
      /\b(this\s*book|that\s*book|the\s*book|it|this\s*one)\b/i.test(rawBookTitle) &&
      context.lastBookId;

    if (isDeictic && context.lastBookId) {
      const book = await this.books.getBookById(context.lastBookId);
      if (book) {
        const copies = await this.copies.listBookCopiesPublic(book.id);
        return {
          reply: isTe
            ? `**${book.title}** వివరాలను ఓపెన్ చేస్తున్నాము.`
            : `Opening book details for **${book.title}**.`,
          intent: "navigate_to",
          language: planned.language,
          fallbackUsed,
          selectedBook: { book, copies },
          uiAction: {
            type: "NAVIGATE",
            bookId: book.id,
            navigation: {
              kind: "book_details",
              bookId: book.id,
              label: book.title,
            },
          },
          context: {
            ...context,
            lastBookId: book.id,
            lastBookTitle: book.title,
          },
        };
      }
    }

    const cleanedTitle = rawBookTitle
      .replace(
        /^(open|view|go\s+to|take\s+me\s+to|navigate\s+to|show)\s+(the\s+)?(book\s+)?(details\s+(of|for)\s+)?/i,
        ""
      )
      .replace(/[?!.]+$/, "")
      .trim();

    if (cleanedTitle.length >= 2) {
      const res = await this.books.searchBooks({
        q: cleanedTitle,
        page: 1,
        limit: 6,
      });

      if (res.books.length === 0) {
        return {
          reply: isTe
            ? `"${cleanedTitle}" పేరుతో NexusLib క్యాటలాగ్‌లో పుస్తకం దొరకలేదు.`
            : `I couldn't find a book matching "${cleanedTitle}" in the NexusLib catalogue.`,
          intent: "navigate_to",
          language: planned.language,
          fallbackUsed,
          uiAction: null,
          context,
        };
      }

      const lowerCleaned = cleanedTitle.toLowerCase();
      const exactMatches = res.books.filter(
        (b) => b.title.toLowerCase() === lowerCleaned
      );
      const strongMatches =
        exactMatches.length > 0
          ? exactMatches
          : res.books.filter((b) => b.title.toLowerCase().includes(lowerCleaned));

      const chosen =
        strongMatches.length === 1
          ? strongMatches[0]
          : res.books.length === 1
            ? res.books[0]
            : undefined;

      if (chosen) {
        const copies = await this.copies.listBookCopiesPublic(chosen.id);
        return {
          reply: isTe
            ? `**${chosen.title}** వివరాలను ఓపెన్ చేస్తున్నాము.`
            : `Opening book details for **${chosen.title}**.`,
          intent: "navigate_to",
          language: planned.language,
          fallbackUsed,
          selectedBook: { book: chosen, copies },
          uiAction: {
            type: "NAVIGATE",
            bookId: chosen.id,
            navigation: {
              kind: "book_details",
              bookId: chosen.id,
              label: chosen.title,
            },
          },
          context: {
            ...context,
            lastBookId: chosen.id,
            lastBookTitle: chosen.title,
            recentBooks: res.books.slice(0, 5).map((b) => ({ id: b.id, title: b.title })),
          },
        };
      }

      // Multiple candidate books matched -> ask concise clarification
      const candidates = res.books.slice(0, 4);
      const list = candidates
        .map((b, idx) => `${idx + 1}. **${b.title}** by ${b.author}`)
        .join("\n");
      return {
        reply: isTe
          ? `ఒకటి కంటే ఎక్కువ పుస్తకాలు సరిపోలాయి. ఏ పుస్తకం వివరాలు ఓపెన్ చేయాలి?\n${list}\n"first one" లేదా పూర్తి పేరు చెప్పండి.`
          : `Multiple books match "${cleanedTitle}". Which one should I open?\n${list}\nSay the exact title or **"open the first one"**.`,
        intent: "navigate_to",
        language: planned.language,
        fallbackUsed,
        books: candidates,
        uiAction: null,
        context: {
          ...context,
          recentBooks: candidates.map((b) => ({ id: b.id, title: b.title })),
        },
      };
    }

    return {
      reply: isTe
        ? "మీరు ఏ పేజీకి వెళ్లాలనుకుంటున్నారో లేదా ఏ పుస్తకం వివరాలు ఓపెన్ చేయాలో దయచేసి చెప్పండి (ఉదా: Discover, My Loans, Admin Dashboard, Sign In, లేదా పుస్తకం పేరు)."
        : "Please tell me which page or book you'd like to open (for example: Discover, Sign In, Sign Up, My Loans, QR Scan, Admin Dashboard, or a book title).",
      intent: "navigate_to",
      language: planned.language,
      fallbackUsed,
      uiAction: null,
      context,
    };
  }

  private async executePlannedIntent(args: {
    message: string;
    planned: PlannedIntent;
    fallbackUsed: boolean;
    context: NexoraConversationContext;
    actor: PublicUser | null;
    publicBaseUrl?: string;
  }): Promise<NexoraChatResponse> {
    const { message, planned, fallbackUsed, context, actor } = args;
    const p = planned.params;

    switch (planned.intent) {
      case "beyond_books_query": {
        const mode =
          p.mode === "my_transactions" || p.mode === "admin_who_borrowed"
            ? p.mode
            : "catalogue";
        const isTe = planned.language === "te";

        if (mode === "admin_who_borrowed") {
          if (!actor || actor.role !== "ADMIN") {
            return {
              reply: isTe
                ? "అనుమతి నిరాకరించబడింది. పరికరాల బారోయర్ వివరాలు లైబ్రరీ అడ్మినిస్ట్రేటర్లకు మాత్రమే అందుబాటులో ఉంటాయి."
                : "Access denied. Equipment borrower details are restricted to Library Administrators (`ADMIN`).",
              intent: "beyond_books_query",
              language: planned.language,
              fallbackUsed,
              context,
            };
          }
          const rawQ = typeof p.query === "string" ? p.query : message;
          const cleanedTerm = rawQ
            .replace(/^(who\s+borrowed|borrowed)\s+(the\s+)?/i, "")
            .replace(/[?!.]+$/, "")
            .trim();
          const txs = await this.beyondBooks.listAdminTransactions({
            activeOnly: true,
            ...(cleanedTerm.length >= 2 ? { q: cleanedTerm } : {}),
          });
          if (txs.length === 0) {
            return {
              reply: cleanedTerm
                ? `No active Beyond Books borrowings found matching "${cleanedTerm}".`
                : "No equipment resources are currently checked out.",
              intent: "beyond_books_query",
              language: planned.language,
              fallbackUsed,
              context,
            };
          }
          const lines = txs
            .slice(0, 5)
            .map(
              (t, i) =>
                `${i + 1}. **${t.resource.name}** (${t.copy?.copyCode ?? "Unit"}) — Borrowed by **${t.borrower?.name ?? "Member"}** (${t.borrower?.role ?? ""}), ${t.remainingLabel ?? t.computedStatus}`
            )
            .join("\n");
          return {
            reply: `Active Beyond Books equipment borrowings:\n${lines}`,
            intent: "beyond_books_query",
            language: planned.language,
            fallbackUsed,
            context,
          };
        }

        if (mode === "my_transactions") {
          if (!actor) {
            return {
              reply: isTe
                ? "మీరు తీసుకున్న Beyond Books పరికరాలను చూడటానికి ముందుగా సైన్ ఇన్ చేయండి."
                : "Please sign in to check your borrowed Beyond Books resources and return due times.",
              intent: "beyond_books_query",
              language: planned.language,
              fallbackUsed,
              context,
            };
          }
          const myTxs = await this.beyondBooks.getMyTransactions(actor.id);
          if (myTxs.length === 0) {
            return {
              reply:
                "You do not have any Beyond Books equipment requests or active borrowings.",
              intent: "beyond_books_query",
              language: planned.language,
              fallbackUsed,
              context,
            };
          }
          const lines = myTxs
            .slice(0, 6)
            .map(
              (t, i) =>
                `${i + 1}. **${t.resource.name}** (${t.copy?.copyCode ?? "Pending"}) — **${t.computedStatus}**${t.dueAt ? ` · Due ${new Date(t.dueAt).toLocaleString()} (${t.remainingLabel ?? ""})` : ""}`
            )
            .join("\n");
          return {
            reply: `Your Beyond Books equipment transactions (${myTxs.length}):\n${lines}`,
            intent: "beyond_books_query",
            language: planned.language,
            fallbackUsed,
            context,
          };
        }

        // Equipment catalogue search (never hits the Books table!)
        const rawSearch = typeof p.query === "string" ? p.query : message;
        const equipSearch = rawSearch
          .replace(
            /^(find|show|search|check|any|get|do\s+you\s+have)\s+(available\s+|me\s+)?(a\s+|an\s+|the\s+)?/i,
            ""
          )
          .replace(/\b(equipment|resources?|available|right\s*now)\b/gi, "")
          .replace(
            /\b(tripod|microphone|adapter|calculator|projector|remote|webcam|cable|recorder)s\b/gi,
            "$1"
          )
          .replace(/[?!.]+$/, "")
          .trim();

        const matchedResources = await this.beyondBooks.listResources({
          ...(equipSearch.length >= 2 ? { q: equipSearch } : {}),
          ...(p.availableOnly === true ? { availableOnly: true } : {}),
        });

        if (matchedResources.length === 0) {
          return {
            reply: isTe
              ? "సరిపోయే Beyond Books పరికరాలు ప్రస్తుతం దొరకలేదు."
              : `No matching equipment found in Beyond Books${equipSearch ? ` for "${equipSearch}"` : ""}.`,
            intent: "beyond_books_query",
            language: planned.language,
            fallbackUsed,
            uiAction: {
              type: "NAVIGATE",
              navigation: {
                kind: "view",
                view: "beyondBooks",
                beyondBooksTab: "catalogue",
                label: "Beyond Books",
              },
            },
            context,
          };
        }

        const list = matchedResources
          .slice(0, 6)
          .map(
            (r, i) =>
              `${i + 1}. **${r.name}** (${r.categoryName}) — **${r.availableQuantity}/${r.totalQuantity} available** · ${r.isFree ? "Free" : `Fee: ${r.borrowingFee}`} · Max ${r.durationHours}h`
          )
          .join("\n");
        return {
          reply: isTe
            ? `Beyond Books‌లో ${matchedResources.length} పరికరం/పరికరాలు లభించాయి:\n${list}`
            : `Found ${matchedResources.length} matching resource(s) in **Beyond Books**:\n${list}`,
          intent: "beyond_books_query",
          language: planned.language,
          fallbackUsed,
          context,
        };
      }

      case "get_library_analytics": {
        if (!actor || actor.role !== "ADMIN") {
          return {
            reply:
              planned.language === "te"
                ? "అనుమతి నిరాకరించబడింది. పూర్తి లైబ్రరీ అనలిటిక్స్ మరియు AI ఇన్‌సైట్స్ అడ్మిన్‌లకు మాత్రమే అందుబాటులో ఉంటాయి."
                : "Access denied. Library Analytics & NEXORA Intelligence are restricted to Library Administrators (`ADMIN`).",
            intent: "get_library_analytics",
            language: planned.language,
            fallbackUsed,
            context,
          };
        }

        const range =
          p.range === "today" ||
          p.range === "7d" ||
          p.range === "90d" ||
          p.range === "all"
            ? p.range
            : "30d";
        const analyticsData = await this.analytics.getAdminAnalytics(range);
        const qLower = message.toLowerCase();

        const deterministicPoints: string[] = [];
        if (/high\s*demand|low\s*avail|attention|trending/.test(qLower)) {
          if (analyticsData.popularityAndDemand.highDemandLowAvailability.length > 0) {
            const top = analyticsData.popularityAndDemand.highDemandLowAvailability
              .slice(0, 3)
              .map(
                (i) =>
                  `**${i.book.title}** (Score ${i.demandScore}, ${i.demandPressure} demand, ${i.book.availableCopies}/${i.book.totalCopies} avail)`
              )
              .join("; ");
            deterministicPoints.push(`High-demand / low-availability books: ${top}.`);
          } else {
            deterministicPoints.push(
              "No high-demand low-availability alerts measured yet (insufficient interaction/borrow gap recorded)."
            );
          }
        }
        if (/categor|popular|trend/.test(qLower)) {
          if (analyticsData.readingTrends.mostExploredCategories.length > 0) {
            const cats = analyticsData.readingTrends.mostExploredCategories
              .slice(0, 3)
              .map((c) => `**${c.category}** (${c.borrows} borrows, ${c.views} views, ${c.searches} searches)`)
              .join("; ");
            deterministicPoints.push(`Most active categories: ${cats}.`);
          }
          if (analyticsData.readingTrends.risingCategories.length > 0) {
            const rc = analyticsData.readingTrends.risingCategories[0]!;
            deterministicPoints.push(`Rising category: **${rc.category}** (${rc.growthLabel}).`);
          }
        }
        if (/not\s*been\s*borrowed|never\s*borrowed/.test(qLower)) {
          if (analyticsData.inventory.neverBorrowedBooks.length > 0) {
            const list = analyticsData.inventory.neverBorrowedBooks
              .slice(0, 4)
              .map((b) => `**${b.title}**`)
              .join(", ");
            deterministicPoints.push(
              `${analyticsData.inventory.neverBorrowedBooks.length} book(s) have never been borrowed: ${list}.`
            );
          } else {
            deterministicPoints.push("Every book in the catalogue has been borrowed at least once.");
          }
        }
        if (/no\s*result|unfulfilled|missing/.test(qLower)) {
          if (analyticsData.unfulfilledSearches.zeroResultQueries.length > 0) {
            const zq = analyticsData.unfulfilledSearches.zeroResultQueries
              .slice(0, 4)
              .map((q) => `"${q.query}" (${q.count}x)`)
              .join(", ");
            deterministicPoints.push(`Frequent zero-result searches: ${zq}.`);
          } else {
            deterministicPoints.push("No repeated unfulfilled (zero-result) searches recorded in this window.");
          }
        }
        if (/busiest|peak|hour|heatmap|period|online/.test(qLower)) {
          deterministicPoints.push(
            analyticsData.heatmap.peakWindow
              ? `Busiest usage period: **${analyticsData.heatmap.peakWindow}**.`
              : "Not enough timestamped activity yet to determine peak usage hours."
          );
          deterministicPoints.push(
            `Members currently online: ${analyticsData.engagement.onlineMembers} (plus ${analyticsData.engagement.onlineVisitors} visitor(s); ${analyticsData.engagement.activeMembersToday} unique member(s) active today).`
          );
        }
        if (/purchase|additional\s*copies|buy|acquire/.test(qLower)) {
          if (analyticsData.purchaseSuggestions.suggestions.length > 0) {
            const sug = analyticsData.purchaseSuggestions.suggestions
              .slice(0, 3)
              .map((s) => `**${s.title}** (${s.evidence})`)
              .join("; ");
            deterministicPoints.push(`Measured acquisition suggestions: ${sug}.`);
          } else {
            deterministicPoints.push("Insufficient demand gap or unfulfilled-search data for purchase recommendations yet.");
          }
        }
        if (/borrow.*month|circulation|changed/.test(qLower)) {
          deterministicPoints.push(
            `Last 30 days circulation: ${analyticsData.circulation.issuedThisMonth} issued, ${analyticsData.circulation.returnedThisMonth} returned, ${analyticsData.circulation.currentlyBorrowed} active (${analyticsData.circulation.overdueBooks} overdue).`
          );
        }

        const measuredSnapshot = {
          range: analyticsData.range,
          onlineMembers: analyticsData.engagement.onlineMembers,
          dau: analyticsData.engagement.dailyActiveMembers,
          wau: analyticsData.engagement.weeklyActiveMembers,
          mau: analyticsData.engagement.monthlyActiveMembers,
          searches: analyticsData.engagement.totalSearches,
          bookViews: analyticsData.engagement.totalBookViews,
          zeroResultCount: analyticsData.unfulfilledSearches.totalZeroResultSearches,
          topUnfulfilledQueries: analyticsData.unfulfilledSearches.zeroResultQueries.slice(0, 4),
          highDemandLowAvail: analyticsData.popularityAndDemand.highDemandLowAvailability
            .slice(0, 4)
            .map((i) => ({
              title: i.book.title,
              availableCopies: i.book.availableCopies,
              demandScore: i.demandScore,
              pressure: i.demandPressure,
            })),
          risingCategories: analyticsData.readingTrends.risingCategories.slice(0, 4),
          neverBorrowedCount: analyticsData.inventory.neverBorrowedBooks.length,
          neverBorrowedSample: analyticsData.inventory.neverBorrowedBooks
            .slice(0, 4)
            .map((b) => b.title),
          peakWindow: analyticsData.heatmap.peakWindow,
          circulation30d: {
            issuedThisMonth: analyticsData.circulation.issuedThisMonth,
            returnedThisMonth: analyticsData.circulation.returnedThisMonth,
            active: analyticsData.circulation.currentlyBorrowed,
            overdue: analyticsData.circulation.overdueBooks,
          },
          purchaseSuggestions: analyticsData.purchaseSuggestions.suggestions.slice(0, 4),
          dataSufficiency: analyticsData.nexoraIntelligence.dataSufficiency,
        };

        let aiSummary: string | null = null;
        try {
          const synth = await this.groqJsonFn(
            [
              {
                role: "system",
                content:
                  "You are NEXORA Library Intelligence. Answer the Admin's analytics question using ONLY the verified measured numbers in the provided JSON snapshot. Never fabricate figures, clearly state when data is insufficient, and respond with JSON {\"answer\": \"...\"}.",
              },
              {
                role: "user",
                content: JSON.stringify({
                  question: message,
                  language: planned.language,
                  measuredSnapshot,
                }),
              },
            ],
            this.groqOptions
          );
          if (
            typeof synth === "object" &&
            synth !== null &&
            typeof (synth as Record<string, unknown>).answer === "string"
          ) {
            aiSummary = ((synth as Record<string, unknown>).answer as string).trim();
          }
        } catch {
          aiSummary = null;
        }

        const fallbackReply =
          deterministicPoints.length > 0
            ? deterministicPoints.join("\n")
            : analyticsData.nexoraIntelligence.summaryBullets.join("\n");

        return {
          reply: aiSummary || fallbackReply,
          intent: "get_library_analytics",
          language: planned.language,
          fallbackUsed: aiSummary ? fallbackUsed : true,
          adminStats: analyticsData.sectionA,
          context,
        };
      }

      case "navigate_to": {
        return this.executeNavigateIntent({
          message,
          planned,
          fallbackUsed,
          context,
          actor,
        });
      }

      case "research_query": {
        const isTe = planned.language === "te";
        const mode = typeof p.mode === "string" ? p.mode : "faculty";
        const rawTopic = typeof p.topic === "string" ? p.topic : message;

        if (mode === "faculty" || mode === "latest_faculty") {
          const cleanedTopic =
            mode === "latest_faculty"
              ? undefined
              : rawTopic
                  .replace(
                    /^(find|show|which)\s+(me\s+)?(the\s+)?(faculty|professors?)\s+(interested\s+in|working\s+in|researching)?/i,
                    ""
                  )
                  .replace(/[?!.]+$/, "")
                  .trim();
          const faculty = await this.research.listFacultyProfiles(actor, cleanedTopic);
          if (faculty.length === 0) {
            return {
              reply: isTe
                ? "ప్రస్తుతం మీ ఆసక్తికి సరిపోయే ఫ్యాకల్టీ ప్రొఫైల్స్ దొరకలేదు."
                : "No faculty profiles with matching verified research interests were found.",
              intent: "research_query",
              language: planned.language,
              fallbackUsed,
              context,
            };
          }
          const lines = faculty
            .slice(0, 5)
            .map(
              (f, idx) =>
                `${idx + 1}. **${f.name}**${f.designation ? ` (${f.designation})` : ""}${
                  f.department ? ` · ${f.department}` : ""
                }\n   Interests: ${
                  f.researchInterests.length > 0
                    ? f.researchInterests.join(", ")
                    : "None listed"
                }${f.email ? ` · Contact: ${f.email}` : ""}`
            )
            .join("\n");
          return {
            reply: isTe
              ? `ధృవీకరించబడిన ఫ్యాకల్టీ పరిశోధనా రంగాలు:\n${lines}`
              : `Latest verified **NexusLib Faculty Research Profiles**:\n${lines}`,
            intent: "research_query",
            language: planned.language,
            fallbackUsed,
            context,
          };
        }

        // Papers / skills query grounded in user's saved research profile or explicit topic
        let queryTopic = rawTopic
          .replace(
            /^(which\s+papers\s+are\s+related\s+to\s+my\s+research\s+interests|what\s+skills\s+do\s+i\s+need\s+for|find\s+research\s+papers\s+(on|for|about)?)/i,
            ""
          )
          .replace(/నాకు\s*|research\s*papers\s*|కావాలి/gi, " ")
          .replace(/[?!.]+$/, "")
          .trim();

        if (!queryTopic && actor) {
          const prof = await this.research.getStudentProfile(actor.id);
          if (prof.interests.length > 0) {
            queryTopic = prof.interests.join(" ");
          }
        }
        if (!queryTopic && actor?.researchInterests && actor.researchInterests.length > 0) {
          queryTopic = actor.researchInterests.join(" ");
        }
        if (!queryTopic) {
          return {
            reply:
              "Please specify your research topic (or launch **Research Compass** to explore papers, skills, faculty, and roadmaps).",
            intent: "research_query",
            language: planned.language,
            fallbackUsed,
            context,
          };
        }

        const compass = await this.research.runCompass({
          query: queryTopic,
          actor,
        });

        if (mode === "skills") {
          const skillLines = compass.skills
            .map((s) => `• **${s.name}** (${s.category}) — ${s.whyRequired}`)
            .join("\n");
          return {
            reply: `Core skills recommended for **${compass.interestProfile.primaryInterest}**:\n${skillLines}`,
            intent: "research_query",
            language: planned.language,
            fallbackUsed: compass.fallbackUsed,
            books: compass.libraryBooks.map((b) => ({
              ...b.book,
              availability: b.availability,
            })),
            context,
          };
        }

        const paperLines =
          compass.papers.length === 0
            ? "No live academic papers could be retrieved right now (check network or try broader terms)."
            : compass.papers
                .slice(0, 4)
                .map(
                  (p, i) =>
                    `${i + 1}. **${p.title}** (${p.sourceName}${p.year ? `, ${p.year}` : ""}) — ${p.sourceUrl}`
                )
                .join("\n");

        return {
          reply: isTe
            ? `**${compass.interestProfile.primaryInterest}** పై తాజా పరిశోధనా పత్రాలు (${compass.papers.length}):\n${paperLines}`
            : `Retrieved ${compass.papers.length} live academic paper(s) for **${compass.interestProfile.primaryInterest}**:\n${paperLines}\n\nOpen **Research Compass** from the top-right toggle to simplify papers, view matching faculty, and explore the interactive Mind Map.`,
          intent: "research_query",
          language: planned.language,
          fallbackUsed: compass.fallbackUsed,
          books: compass.libraryBooks.map((b) => ({
            ...b.book,
            availability: b.availability,
          })),
          context,
        };
      }

      case "locate_book": {
        const isTe = planned.language === "te";
        const requestedCopyCode =
          typeof p.copyCode === "string" && p.copyCode.trim()
            ? p.copyCode.trim().toUpperCase()
            : "";

        if (requestedCopyCode) {
          const allCopies = await this.copies.listAllCopiesAdmin({});
          const matchCopy = allCopies.find(
            (c) => c.copyCode.toUpperCase() === requestedCopyCode
          );
          if (matchCopy) {
            const locRes = await this.locator.getBookLocations(matchCopy.book.id);
            const targetCopy = locRes.copies.find((c) => c.id === matchCopy.id);
            const locText = targetCopy?.location
              ? targetCopy.location.locationLabel
              : "Location Not Assigned";
            const stepsText =
              targetCopy?.directions.steps.map((s, idx) => `${idx + 1}. ${s}`).join("\n") ??
              "";
            return {
              reply: isTe
                ? `కాపీ **${matchCopy.copyCode}** (**${matchCopy.book.title}**) — స్థితి: **${matchCopy.status}**, స్థానం: **${locText}**.`
                : `Copy **${matchCopy.copyCode}** (**${matchCopy.book.title}**)\n• Status: **${matchCopy.status}**\n• Location: **${locText}**\n${stepsText}`,
              intent: "locate_book",
              language: planned.language,
              fallbackUsed,
              uiAction: {
                type: "NAVIGATE",
                navigation: {
                  kind: "view",
                  view: "locator",
                  locatorTab: "locator",
                  bookId: matchCopy.book.id,
                  copyId: matchCopy.id,
                  label: `Locate ${matchCopy.copyCode}`,
                },
              },
              context: {
                ...context,
                lastBookId: matchCopy.book.id,
                lastBookTitle: matchCopy.book.title,
                lastCopyId: matchCopy.id,
                lastCopyCode: matchCopy.copyCode,
              },
            };
          }
        }

        const cleanedTitle =
          typeof p.bookTitle === "string"
            ? p.bookTitle
                .replace(
                  /^(where\s+(can\s+i\s+find|is)|locate\s+(the\s+book|book)?|which\s+rack\s+(contains|has)|show\s+all\s+locations\s+(of|for)|find\s+the\s+nearest\s+available\s+copy\s+(of|for)|show\s+available\s+copies\s+(of|for)|available\s+copies\s+(of|for))\s*/i,
                  ""
                )
                .replace(/పుస్తకం\s*ఎక్కడ\s*ఉంది|ఎక్కడ\s*కనుగొనగలను|అందుబాటులో\s*ఉన్న\s*కాపీలు/g, "")
                .replace(/[?!.]+$/, "")
                .trim()
            : "";

        const book = await this.resolveTargetBook(
          { ...p, bookTitle: cleanedTitle || p.bookTitle },
          context,
          message
        );

        if (!book) {
          return {
            reply: isTe
              ? "దయచేసి మీరు కనుగొనాలనుకుంటున్న పుస్తకం పేరును చెప్పండి (ఉదా: 'Where is Python Crash Course?')."
              : "Please specify which book or copy code you want to locate (for example: *\"Where can I find Python Crash Course?\"*).",
            intent: "locate_book",
            language: planned.language,
            fallbackUsed,
            context,
          };
        }

        const locRes = await this.locator.getBookLocations(book.id);
        const nearest =
          p.nearestOnly === true
            ? await this.locator.findNearestAvailableCopy(book.id)
            : null;

        const copyLines =
          locRes.copies.length === 0
            ? "No individual physical copies registered yet."
            : locRes.copies
                .filter((c) => (p.availableOnly === true ? c.status === "AVAILABLE" : true))
                .map(
                  (c) =>
                    `• **${c.copyCode}** (${c.status}) — ${
                      c.locationAssigned && c.location
                        ? c.location.shortLabel +
                          ` (${c.location.buildingName}, ${c.location.floorName})`
                        : "Location Not Assigned"
                    }`
                )
                .join("\n");

        const focusCopy =
          nearest?.nearestCopy ??
          locRes.copies.find((c) => c.status === "AVAILABLE" && c.locationAssigned) ??
          locRes.copies[0];

        return {
          reply: isTe
            ? `**${book.title}** — అందుబాటు: **${locRes.summary.availableCopies}/${locRes.summary.totalCopies}** కాపీలు:\n${copyLines}`
            : `**${book.title}** (${locRes.summary.availableCopies} available / ${locRes.summary.totalCopies} total copies):\n${copyLines}${
                nearest ? `\n\nNearest available note: ${nearest.reason}` : ""
              }`,
          intent: "locate_book",
          language: planned.language,
          fallbackUsed,
          uiAction: {
            type: "NAVIGATE",
            navigation: {
              kind: "view",
              view: "locator",
              locatorTab: "locator",
              bookId: book.id,
              ...(focusCopy ? { copyId: focusCopy.id } : {}),
              label: `Locate ${book.title}`,
            },
          },
          context: {
            ...context,
            lastBookId: book.id,
            lastBookTitle: book.title,
            recentBooks: [{ id: book.id, title: book.title }],
          },
        };
      }

      case "browse_shelf": {
        const isTe = planned.language === "te";
        const mode = typeof p.mode === "string" ? p.mode : "category";

        if (mode === "unassigned" || mode === "conflicts") {
          if (!actor || actor.role !== "ADMIN") {
            return {
              reply: isTe
                ? "అనుమతి నిరాకరించబడింది. అన్-అసైన్డ్ కాపీలు మరియు షెల్ఫ్ కాన్ఫ్లిక్ట్స్ అడ్మిన్‌లకు మాత్రమే అందుబాటులో ఉంటాయి."
                : "Access denied. Inspecting unassigned physical copies and location conflicts is restricted to Library Administrators (`ADMIN`).",
              intent: "browse_shelf",
              language: planned.language,
              fallbackUsed,
              context,
            };
          }
          const overview = await this.locator.getAdminOverview();
          if (mode === "unassigned") {
            const list =
              overview.unassignedCopies.length === 0
                ? "All registered physical copies currently have assigned shelf slots."
                : overview.unassignedCopies
                    .slice(0, 8)
                    .map(
                      (u) =>
                        `• **${u.copyCode}** — ${u.bookTitle} (${u.status})`
                    )
                    .join("\n");
            return {
              reply: `Found **${overview.unassignedCopies.length}** unassigned physical book copy record(s):\n${list}`,
              intent: "browse_shelf",
              language: planned.language,
              fallbackUsed,
              uiAction: {
                type: "NAVIGATE",
                navigation: {
                  kind: "view",
                  view: "admin",
                  adminTab: "copies",
                  label: "Shelf Management · Unassigned Copies",
                },
              },
              context,
            };
          }

          const confList =
            overview.conflicts.length === 0
              ? "No shelf/slot location conflicts detected."
              : overview.conflicts
                  .slice(0, 8)
                  .map((c) => `• [${c.entityLabel}] ${c.message}`)
                  .join("\n");
          return {
            reply: `Location diagnostics (${overview.conflicts.length} item(s)):\n${confList}`,
            intent: "browse_shelf",
            language: planned.language,
            fallbackUsed,
            context,
          };
        }

        const rackCode =
          typeof p.rackCode === "string" && p.rackCode.trim()
            ? p.rackCode.trim().toUpperCase()
            : undefined;
        const shelfCode =
          typeof p.shelfCode === "string" && p.shelfCode.trim()
            ? p.shelfCode.trim().toUpperCase()
            : undefined;
        const category =
          typeof p.category === "string" && p.category.trim()
            ? p.category.trim()
            : undefined;

        const shelfData = await this.locator.getDigitalShelf({
          ...(category ? { category } : {}),
        });

        let matchingShelves = shelfData.shelves;
        if (rackCode) {
          matchingShelves = matchingShelves.filter(
            (sh) => sh.rackCode.toUpperCase() === rackCode
          );
        }
        if (shelfCode) {
          matchingShelves = matchingShelves.filter(
            (sh) => sh.code.toUpperCase() === shelfCode
          );
        }

        const items = matchingShelves.flatMap((sh) =>
          sh.slots
            .filter((sl) => Boolean(sl.copy))
            .map(
              (sl) =>
                `• **${sl.copy!.book.title}** (${sl.copy!.copyCode}, ${sl.copy!.status}) — Rack ${sh.rackCode} / Shelf ${sh.code} / Slot ${sl.slotCode}`
            )
        );

        return {
          reply:
            items.length === 0
              ? `No assigned books found on the Digital Library Shelf for that selection.`
              : `Books assigned to ${
                  rackCode
                    ? `Rack **${rackCode}**`
                    : shelfCode
                      ? `Shelf **${shelfCode}**`
                      : category
                        ? `**${category}** shelves`
                        : "the Digital Shelf"
                } (${items.length} copy record(s)):\n${items.slice(0, 8).join("\n")}`,
          intent: "browse_shelf",
          language: planned.language,
          fallbackUsed,
          uiAction: {
            type: "NAVIGATE",
            navigation: {
              kind: "view",
              view: "locator",
              locatorTab: "shelf",
              ...(rackCode ? { rackCode } : {}),
              ...(shelfCode ? { shelfCode } : {}),
              ...(category ? { category } : {}),
              label: "Digital Library Shelf",
            },
          },
          context,
        };
      }

      case "propose_manage_location": {
        if (!actor || actor.role !== "ADMIN") {
          return {
            reply:
              "Access denied. Creating racks, adding shelves, and moving physical copy locations require Library Administrator (`ADMIN`) authorization.",
            intent: "propose_manage_location",
            language: planned.language,
            fallbackUsed,
            context,
          };
        }

        const op = typeof p.operation === "string" ? p.operation : "ASSIGN_COPY";
        const overview = await this.locator.getAdminOverview();

        if (op === "CREATE_SHELF") {
          const rackCode =
            typeof p.rackCode === "string" ? p.rackCode.trim().toUpperCase() : "";
          const shelfCode =
            typeof p.shelfCode === "string" && p.shelfCode.trim()
              ? p.shelfCode.trim().toUpperCase()
              : "03";
          const allRacks = overview.tree.flatMap((b) =>
            b.floors.flatMap((fl) =>
              fl.sections.flatMap((sec) => sec.racks.map((rk) => rk))
            )
          );
          const rack = allRacks.find(
            (r) => !rackCode || r.code.toUpperCase() === rackCode
          );
          if (!rack) {
            return {
              reply: `No library rack found matching **${rackCode || "specified rack"}**.`,
              intent: "propose_manage_location",
              fallbackUsed,
              context,
            };
          }
          const pendingAction: PendingNexoraAction = {
            type: "MANAGE_LOCATION",
            operation: "CREATE_SHELF",
            rackId: rack.id,
            code: shelfCode,
            name: `Shelf ${shelfCode}`,
            levelNumber: rack.shelves.length + 1,
            capacity: 10,
            summary: `Create new Shelf ${shelfCode} inside Rack ${rack.code} (${rack.name}).`,
          };
          return {
            reply: `Please confirm: ${pendingAction.summary}`,
            intent: "propose_manage_location",
            fallbackUsed,
            pendingAction,
            context: { ...context, pendingAction },
          };
        }

        if (op === "CREATE_RACK") {
          const firstSection = overview.tree[0]?.floors[0]?.sections[0];
          const rackCode =
            typeof p.rackCode === "string" && p.rackCode.trim()
              ? p.rackCode.trim().toUpperCase()
              : "N01";
          if (!firstSection) {
            return {
              reply:
                "No library section exists yet. Please create a building, floor, and section first.",
              intent: "propose_manage_location",
              fallbackUsed,
              context,
            };
          }
          const pendingAction: PendingNexoraAction = {
            type: "MANAGE_LOCATION",
            operation: "CREATE_RACK",
            sectionId: firstSection.id,
            code: rackCode,
            name: `Rack ${rackCode}`,
            summary: `Create new Rack ${rackCode} in section "${firstSection.name}".`,
          };
          return {
            reply: `Please confirm: ${pendingAction.summary}`,
            intent: "propose_manage_location",
            fallbackUsed,
            pendingAction,
            context: { ...context, pendingAction },
          };
        }

        // Default: ASSIGN_COPY / move copy
        const copyCode =
          typeof p.copyCode === "string" ? p.copyCode.trim().toUpperCase() : "";
        const targetRack =
          typeof p.rackCode === "string" ? p.rackCode.trim().toUpperCase() : "";
        const targetShelf =
          typeof p.shelfCode === "string" ? p.shelfCode.trim().toUpperCase() : "";
        const targetSlotNumber =
          typeof p.slotNumber === "number" && Number.isInteger(p.slotNumber)
            ? p.slotNumber
            : undefined;

        const allCopies = await this.copies.listAllCopiesAdmin({});
        const copy = allCopies.find(
          (c) => c.copyCode.toUpperCase() === copyCode
        );
        if (!copy) {
          return {
            reply: `Could not find physical copy **${copyCode || "(missing copy code)"}**. Please specify the copy code (e.g. \`NX-...\`).`,
            intent: "propose_manage_location",
            fallbackUsed,
            context,
          };
        }

        const allShelves = overview.tree.flatMap((b) =>
          b.floors.flatMap((fl) =>
            fl.sections.flatMap((sec) =>
              sec.racks.flatMap((rk) =>
                rk.shelves.map((sh) => ({ ...sh, rackCode: rk.code }))
              )
            )
          )
        );
        const shelf = allShelves.find(
          (sh) =>
            (!targetRack || sh.rackCode.toUpperCase() === targetRack) &&
            (!targetShelf || sh.code.toUpperCase() === targetShelf)
        );
        if (!shelf) {
          return {
            reply: `Could not find target shelf${
              targetRack ? ` in Rack ${targetRack}` : ""
            }${targetShelf ? ` (${targetShelf})` : ""}.`,
            intent: "propose_manage_location",
            fallbackUsed,
            context,
          };
        }

        const targetSlot = targetSlotNumber
          ? shelf.slots.find((s) => s.slotNumber === targetSlotNumber)
          : shelf.slots.find((s) => s.isActive && !s.bookCopyId);
        if (!targetSlot) {
          return {
            reply: `No available slot found on Rack ${shelf.rackCode} / Shelf ${shelf.code}.`,
            intent: "propose_manage_location",
            fallbackUsed,
            context,
          };
        }

        const pendingAction: PendingNexoraAction = {
          type: "MANAGE_LOCATION",
          operation: "ASSIGN_COPY",
          bookCopyId: copy.id,
          copyCode: copy.copyCode,
          slotId: targetSlot.id,
          shelfId: shelf.id,
          slotNumber: targetSlot.slotNumber,
          summary: `Move copy ${copy.copyCode} ("${copy.book.title}") to Rack ${shelf.rackCode} / Shelf ${shelf.code} / Slot ${targetSlot.slotCode}.`,
        };
        return {
          reply: `Please confirm: ${pendingAction.summary}`,
          intent: "propose_manage_location",
          fallbackUsed,
          pendingAction,
          context: { ...context, pendingAction },
        };
      }

      case "start_registration": {
        if (actor) {
          return {
            reply: `You are already signed in as **${actor.name}** (${actor.role}).`,
            intent: "start_registration",
            fallbackUsed,
            context,
          };
        }
        const draft: RegistrationDraft = {};
        if (typeof p.name === "string" && p.name.trim().length >= 2) {
          draft.name = sanitizeText(p.name);
        }
        if (typeof p.email === "string" && EMAIL_REGEX.test(p.email.trim())) {
          draft.email = p.email.trim().toLowerCase();
        }
        if (typeof p.role === "string") {
          const upper = p.role.trim().toUpperCase();
          if (upper === "ADMIN") {
            return {
              reply:
                "Administrator accounts cannot be created via public registration. Please register as a **Student** or **Faculty** member.",
              intent: "start_registration",
              fallbackUsed,
              context: { ...context, registrationDraft: draft },
            };
          }
          if (upper === "STUDENT" || upper === "FACULTY") {
            draft.role = upper;
          }
        }
        return this.advanceRegistrationFlow("", draft, context, actor);
      }

      case "start_login": {
        if (actor) {
          return {
            reply: `You are already signed in as **${actor.name}** (${actor.role}).`,
            intent: "start_login",
            fallbackUsed,
            context,
          };
        }
        const email =
          (typeof p.email === "string" ? p.email.trim().toLowerCase() : null) ||
          extractEmailFromText(message);
        if (email && EMAIL_REGEX.test(email)) {
          return this.advanceLoginFlow(email, { email }, context, actor);
        }
        return {
          reply: "Sure! What is your registered **email address**?",
          intent: "start_login",
          fallbackUsed,
          context: { ...context, loginDraft: {} },
        };
      }

      case "filter_catalogue": {
        const resetAll = p.resetAll === true;
        const prevFilters: NexoraFilterPatch = resetAll
          ? {}
          : { ...(context.activeFilters ?? {}) };

        const nextPatch: NexoraFilterPatch = resetAll ? { resetAll: true } : { ...prevFilters };

        if (!resetAll) {
          if (typeof p.category === "string" && p.category.trim().length > 0) {
            // Map broad terms like "computer science" to matching category/subject or query
            const facets = await this.books.getFacets();
            const rawCat = p.category.trim();
            const exactCat = facets.categories.find(
              (c) => c.toLowerCase() === rawCat.toLowerCase() || c.toLowerCase().includes(rawCat.toLowerCase())
            );
            if (exactCat) {
              nextPatch.category = exactCat;
            } else {
              nextPatch.searchQuery = rawCat;
            }
          }
          if (typeof p.author === "string" && p.author.trim().length > 0) {
            nextPatch.author = p.author.trim();
          }
          if (typeof p.level === "string" && p.level.trim().length > 0) {
            nextPatch.level = p.level.trim().toLowerCase();
          }
          if (typeof p.availableOnly === "boolean") {
            nextPatch.availableOnly = p.availableOnly;
          }
          if (p.publishedAfter !== undefined && p.publishedAfter !== null) {
            const yr = Number(p.publishedAfter);
            if (Number.isInteger(yr) && yr >= 1450 && yr <= 2100) {
              nextPatch.publishedAfter = yr;
            }
          }
          if (p.sortBy === "title" || p.sortBy === "year" || p.sortBy === "relevance") {
            nextPatch.sortBy = p.sortBy;
          }
        }

        const effectiveQuery = resetAll ? "" : nextPatch.searchQuery ?? context.lastSearchQuery ?? "";
        const dbFilters = {
          ...(nextPatch.category ? { category: nextPatch.category } : {}),
          ...(nextPatch.author ? { author: nextPatch.author } : {}),
          ...(nextPatch.level ? { level: nextPatch.level } : {}),
          ...(nextPatch.availableOnly ? { availableOnly: true } : {}),
          ...(typeof nextPatch.publishedAfter === "number"
            ? { publishedAfter: nextPatch.publishedAfter }
            : {}),
          ...(nextPatch.sortBy ? { sortBy: nextPatch.sortBy } : {}),
        };

        const searchResult = effectiveQuery
          ? await this.books.searchBooks({
              q: effectiveQuery,
              page: 1,
              limit: 6,
              ...dbFilters,
            })
          : await this.books.listBooks({
              page: 1,
              limit: 6,
              filters: dbFilters,
            });

        const topBooks = searchResult.books.slice(0, 6);
        const nextContext: NexoraConversationContext = {
          ...context,
          activeFilters: resetAll ? {} : nextPatch,
          ...(resetAll ? { lastSearchQuery: "" } : {}),
          ...(topBooks[0]
            ? {
                lastBookId: topBooks[0].id,
                lastBookTitle: topBooks[0].title,
                recentBooks: topBooks.map((b) => ({ id: b.id, title: b.title })),
              }
            : {}),
        };

        const listSummary = topBooks
          .map(
            (b, i) =>
              `${i + 1}. **${b.title}** by ${b.author} — ${b.availability.label}`
          )
          .join("\n");

        const replyText =
          planned.language === "te"
            ? topBooks.length > 0
              ? `ఫిల్టర్ చేసిన ${topBooks.length} పుస్తకాలు ఇక్కడ ఉన్నాయి:\n${listSummary}`
              : "ఈ ఫిల్టర్లకు సరిపోయే పుస్తకాలు ప్రస్తుతం లేవు."
            : resetAll
              ? `Reset all filters and reloaded the library catalogue (${topBooks.length} books shown):\n${listSummary}`
              : topBooks.length > 0
                ? `Updated catalogue filters (${topBooks.length} matching book${
                    topBooks.length === 1 ? "" : "s"
                  }):\n${listSummary}`
                : "No books matched those filter conditions. Try relaxing one of the active filters.";

        return {
          reply: replyText,
          intent: "filter_catalogue",
          language: planned.language,
          fallbackUsed,
          books: topBooks,
          filterPatch: nextPatch,
          context: nextContext,
        };
      }

      case "search_books": {
        const query =
          typeof p.query === "string" && p.query.trim().length > 0
            ? p.query.trim()
            : message;
        const availableOnly = p.availableOnly === true;
        const author =
          typeof p.author === "string" && p.author.trim().length > 0
            ? p.author.trim()
            : undefined;
        const category =
          typeof p.category === "string" && p.category.trim().length > 0
            ? p.category.trim()
            : undefined;
        const level =
          typeof p.level === "string" && p.level.trim().length > 0
            ? p.level.trim().toLowerCase()
            : undefined;
        const publishedAfter =
          typeof p.publishedAfter === "number" && Number.isInteger(p.publishedAfter)
            ? p.publishedAfter
            : undefined;
        const sortBy: "relevance" | "title" | "year" | undefined =
          p.sortBy === "title" || p.sortBy === "year" || p.sortBy === "relevance"
            ? p.sortBy
            : undefined;

        const filters = {
          ...(availableOnly ? { availableOnly: true } : {}),
          ...(author ? { author } : {}),
          ...(category ? { category } : {}),
          ...(level ? { level } : {}),
          ...(publishedAfter !== undefined ? { publishedAfter } : {}),
          ...(sortBy ? { sortBy } : {}),
        };

        let matchedBooks: Array<BookRecord & { availability: AvailabilityInfo }> = [];
        let extraNote = "";

        const isListAllQuery =
          /^(show\s*(me\s*)?)?(all\s*)?(registered\s*)?(library\s*)?books?(\s+in\s+the\s+(library|catalogue))?$/i.test(
            query.trim()
          ) || /^(list\s+books?|browse\s+catalogue|what\s+books\s+are\s+(registered|available))$/i.test(query.trim());

        if (isListAllQuery) {
          const listed = await this.books.listBooks({
            page: 1,
            limit: 8,
            filters,
          });
          matchedBooks = listed.books;
        } else if (author || category || publishedAfter !== undefined || sortBy) {
          const searchRes = await this.books.searchBooks({
            q: author ?? query,
            page: 1,
            limit: 6,
            ...filters,
          });
          matchedBooks = searchRes.books;
        } else {
          const disc = await this.discovery.discoverBooks(query, filters);
          matchedBooks = disc.recommendedBooks.map((r) => r.book);
          if (disc.detectedSubject && disc.detectedSubject !== "General Library Catalogue") {
            extraNote = ` (Subject: ${disc.detectedSubject}${
              disc.learningLevel ? `, Level: ${disc.learningLevel}` : ""
            })`;
          }
        }

        if (matchedBooks.length === 0) {
          const fallbackSearch = await this.books.searchBooks({
            q: query,
            page: 1,
            limit: 6,
            ...filters,
          });
          matchedBooks = fallbackSearch.books;
        }

        const topBooks = matchedBooks.slice(0, 6);
        const activeFilterPatch: NexoraFilterPatch = {
          ...(availableOnly ? { availableOnly: true } : {}),
          ...(author ? { author } : {}),
          ...(category ? { category } : {}),
          ...(level ? { level } : {}),
          ...(publishedAfter !== undefined ? { publishedAfter } : {}),
          ...(sortBy ? { sortBy } : {}),
        };

        const nextContext: NexoraConversationContext = {
          ...context,
          lastSearchQuery: isListAllQuery ? "" : query,
          activeFilters: activeFilterPatch,
          ...(topBooks[0]
            ? {
                lastBookId: topBooks[0].id,
                lastBookTitle: topBooks[0].title,
                recentBooks: topBooks.map((b) => ({ id: b.id, title: b.title })),
              }
            : {}),
        };

        if (topBooks.length === 0) {
          return {
            reply:
              planned.language === "te"
                ? `NexusLib కేటలాగ్‌లో "${query}" కోసం సరిపోయే పుస్తకాలు లభించలేదు.`
                : `I searched the NexusLib PostgreSQL catalogue for "${query}", but no matching books were found${
                    availableOnly ? " with available copies right now" : ""
                  }. Try broadening your topic or clearing availability constraints.`,
            intent: "search_books",
            language: planned.language,
            fallbackUsed,
            books: [],
            context: nextContext,
          };
        }

        const listSummary = topBooks
          .map(
            (b, i) =>
              `${i + 1}. **${b.title}** by ${b.author} — ${b.availability.label}`
          )
          .join("\n");

        return {
          reply:
            planned.language === "te"
              ? `మీ అభ్యర్థనకు సరిపోయే ${topBooks.length} పుస్తకాలు NexusLib‌లో లభించాయి:\n${listSummary}`
              : `I found ${topBooks.length} matching book${
                  topBooks.length === 1 ? "" : "s"
                } in NexusLib${extraNote}:\n${listSummary}`,
          intent: "search_books",
          language: planned.language,
          fallbackUsed,
          books: topBooks,
          context: nextContext,
        };
      }

      case "get_book_details": {
        const book = await this.resolveTargetBook(p, context, message);
        if (!book) {
          return {
            reply:
              "I couldn't find that book in the NexusLib catalogue. Please provide the book's title, author, or ISBN.",
            intent: "get_book_details",
            fallbackUsed,
            context,
          };
        }

        const copies = await this.copies.listBookCopiesPublic(book.id);
        const availableCount =
          copies.length > 0
            ? copies.filter((c) => c.status === "AVAILABLE").length
            : book.availableCopies;
        const totalCount = copies.length > 0 ? copies.length : book.totalCopies;

        const copyBreakdown =
          copies.length > 0
            ? copies.map((c) => `${c.copyCode} (${c.status})`).join(", ")
            : "No individual physical copies registered.";

        return {
          reply: `**${book.title}** by ${book.author}\nCategory: ${book.category} | Edition: ${
            book.edition ?? "Standard"
          } | Shelf: ${book.shelfLocation ?? "General Stacks"}\nAvailability: **${availableCount} of ${totalCount} copies available**.\nPhysical copies: ${copyBreakdown}`,
          intent: "get_book_details",
          fallbackUsed,
          selectedBook: { book, copies },
          uiAction: { type: "OPEN_BOOK_DETAILS", bookId: book.id },
          context: {
            ...context,
            lastBookId: book.id,
            lastBookTitle: book.title,
          },
        };
      }

      case "get_copy_qr": {
        const requestedCopyCode =
          typeof p.copyCode === "string" && p.copyCode.trim().length > 0
            ? p.copyCode.trim().toUpperCase()
            : extractQrTokenOrCodeFromText(message).copyCode;

        let book = await this.resolveTargetBook(p, context, message);

        // If copyCode was provided without book context and user is ADMIN, find copy directly
        if (!book && requestedCopyCode && actor?.role === "ADMIN") {
          const allCopies = await this.copies.listAllCopiesAdmin({});
          const matchedCopy = allCopies.find(
            (c) => c.copyCode.toUpperCase() === requestedCopyCode
          );
          if (matchedCopy) {
            book = await this.books.getBookById(matchedCopy.bookId);
          }
        }

        if (!book) {
          return {
            reply:
              "Which book's QR code would you like to check? Please mention the book title (for example: \"Show me the QR code of Python Crash Course\").",
            intent: "get_copy_qr",
            fallbackUsed,
            context,
          };
        }

        const publicCopies = await this.copies.listBookCopiesPublic(book.id);
        if (publicCopies.length === 0) {
          return {
            reply: `**${book.title}** currently has no registered physical copies with QR codes.`,
            intent: "get_copy_qr",
            fallbackUsed,
            selectedBook: { book, copies: [] },
            context: { ...context, lastBookId: book.id, lastBookTitle: book.title },
          };
        }

        // Strict permission check: raw qrToken & QR generation/copying inside NEXORA is ADMIN-only
        if (actor?.role !== "ADMIN") {
          const copySummary = publicCopies
            .map((c) => `${c.copyCode} (${c.status})`)
            .join(", ");
          return {
            reply: `**${book.title}** has ${publicCopies.length} registered physical copies (${book.availableCopies} available): ${copySummary}.\nFor security, internal QR authentication tokens and QR label printing are restricted to **Library Administrators**. You can view the book's full details below or scan the physical QR label at the library shelf.`,
            intent: "get_copy_qr",
            fallbackUsed,
            selectedBook: { book, copies: publicCopies },
            uiAction: { type: "OPEN_BOOK_DETAILS", bookId: book.id },
            context: { ...context, lastBookId: book.id, lastBookTitle: book.title },
          };
        }

        // Admin user: match requested copyCode or ask if multiple copies exist
        let targetCopy = requestedCopyCode
          ? publicCopies.find((c) => c.copyCode.toUpperCase() === requestedCopyCode)
          : undefined;

        if (!targetCopy) {
          if (publicCopies.length === 1) {
            targetCopy = publicCopies[0];
          } else {
            const list = publicCopies
              .map((c) => `• **${c.copyCode}** — ${c.status}`)
              .join("\n");
            return {
              reply: `**${book.title}** has ${publicCopies.length} physical copies. Which copy's QR code would you like me to display?\n${list}`,
              intent: "get_copy_qr",
              fallbackUsed,
              selectedBook: { book, copies: publicCopies },
              context: { ...context, lastBookId: book.id, lastBookTitle: book.title },
            };
          }
        }

        const qr = await this.copies.getCopyQrCode(targetCopy!.id, args.publicBaseUrl);
        return {
          reply: `Here is the QR code and matching token for **${book.title}** (Copy **${qr.copyCode}**, Status: ${qr.status}).`,
          intent: "get_copy_qr",
          fallbackUsed,
          selectedBook: { book, copies: publicCopies },
          qrAttachment: {
            copyId: qr.copyId,
            copyCode: qr.copyCode,
            bookId: qr.book.id,
            bookTitle: qr.book.title,
            status: qr.status,
            qrPngDataUrl: qr.qrPngDataUrl,
            qrToken: qr.qrToken,
            qrUrl: qr.qrUrl,
          },
          context: {
            ...context,
            lastBookId: book.id,
            lastBookTitle: book.title,
            lastCopyId: qr.copyId,
            lastCopyCode: qr.copyCode,
          },
        };
      }

      case "get_my_loans": {
        if (!actor) {
          return {
            reply:
              'Please sign in to view your active loans, due dates, and borrowing history. You can say **"Login to my NexusLib account"** to sign in right here.',
            intent: "get_my_loans",
            fallbackUsed,
            context,
          };
        }

        const myLoans = await this.circulation.getMyLoans(actor.id);
        if (myLoans.activeLoans.length === 0 && myLoans.history.length === 0) {
          return {
            reply: `You currently have no active loans or past borrowing history. Your ${myLoans.policy.role} loan period is ${myLoans.policy.loanDurationDays} days.`,
            intent: "get_my_loans",
            fallbackUsed,
            loans: [],
            context,
          };
        }

        const activeLines =
          myLoans.activeLoans.length > 0
            ? myLoans.activeLoans
                .map(
                  (l) =>
                    `• **${l.bookCopy.book.title}** (${l.bookCopy.copyCode}) — Due ${new Date(
                      l.dueDate
                    ).toLocaleDateString()}${l.isOverdue ? " [OVERDUE]" : ""}`
                )
                .join("\n")
            : "None";

        return {
          reply: `Here are your current loans (${myLoans.activeLoans.length} active, ${myLoans.overdueCount} overdue, ${myLoans.history.length} past returns):\n${activeLines}`,
          intent: "get_my_loans",
          fallbackUsed,
          loans: [...myLoans.activeLoans, ...myLoans.history.slice(0, 5)],
          context,
        };
      }

      case "get_circulation_policies": {
        const policies = await this.admin.getPolicies();
        const summary = policies
          .map(
            (pol) =>
              `• **${pol.role}**: ${pol.loanDurationDays} days loan period${
                pol.maxActiveLoans !== null
                  ? `, max ${pol.maxActiveLoans} active loans`
                  : ", no active-loan cap configured"
              }`
          )
          .join("\n");
        return {
          reply: `Current NexusLib circulation policies:\n${summary}`,
          intent: "get_circulation_policies",
          fallbackUsed,
          context,
        };
      }

      case "get_book_history": {
        if (!actor) {
          return {
            reply: "Please sign in to check borrowing history.",
            intent: "get_book_history",
            fallbackUsed,
            context,
          };
        }

        const book = await this.resolveTargetBook(p, context, message);
        if (!book) {
          return {
            reply: "Please specify which book's borrowing history you would like to view.",
            intent: "get_book_history",
            fallbackUsed,
            context,
          };
        }

        if (actor.role === "ADMIN") {
          const loans = await this.admin.listLoans(undefined, book.id);
          if (loans.length === 0) {
            return {
              reply: `No borrowing transactions have been recorded for **${book.title}** yet.`,
              intent: "get_book_history",
              fallbackUsed,
              loans: [],
              context: { ...context, lastBookId: book.id, lastBookTitle: book.title },
            };
          }
          const lines = loans
            .slice(0, 8)
            .map(
              (l) =>
                `• ${l.bookCopy.copyCode} — ${l.borrower?.name ?? "Member"} (${l.status}, issued ${new Date(
                  l.issuedAt
                ).toLocaleDateString()})`
            )
            .join("\n");
          return {
            reply: `Borrowing history for **${book.title}** (${loans.length} transaction${
              loans.length === 1 ? "" : "s"
            }):\n${lines}`,
            intent: "get_book_history",
            fallbackUsed,
            loans,
            context: { ...context, lastBookId: book.id, lastBookTitle: book.title },
          };
        }

        // Student/Faculty only see their own borrowing history for this book
        const myLoans = await this.circulation.getMyLoans(actor.id);
        const matching = [...myLoans.activeLoans, ...myLoans.history].filter(
          (l) => l.bookCopy.book.id === book.id
        );
        return {
          reply:
            matching.length > 0
              ? `Your personal borrowing history for **${book.title}** (${matching.length} loan${
                  matching.length === 1 ? "" : "s"
                }). Full library-wide borrower records are restricted to Administrators.`
              : `You have not borrowed **${book.title}** before. Full library-wide borrower history is restricted to Administrators.`,
          intent: "get_book_history",
          fallbackUsed,
          loans: matching,
          context: { ...context, lastBookId: book.id, lastBookTitle: book.title },
        };
      }

      case "get_admin_stats": {
        if (!actor) {
          return {
            reply: "Please sign in with an Administrator account to view library statistics.",
            intent: "get_admin_stats",
            fallbackUsed,
            context,
          };
        }
        if (actor.role !== "ADMIN") {
          return {
            reply:
              "Access denied. Library-wide circulation statistics are restricted to Library Administrators (`ADMIN`).",
            intent: "get_admin_stats",
            fallbackUsed,
            context,
          };
        }
        const stats = await this.admin.getDashboardStats();
        return {
          reply: `Current NexusLib Statistics:\n• Books: **${stats.booksCount}** titles (${stats.copies.total} physical copies: ${stats.copies.available} available, ${stats.copies.borrowed} borrowed, ${stats.copies.maintenance} maintenance, ${stats.copies.lost} lost)\n• Loans: **${stats.loans.active}** active (${stats.loans.overdue} overdue), **${stats.loans.returned}** returned\n• Users: **${stats.users.total}** total (${stats.users.students} students, ${stats.users.faculty} faculty, ${stats.users.admins} admins)`,
          intent: "get_admin_stats",
          fallbackUsed,
          adminStats: stats,
          context,
        };
      }

      case "get_admin_users": {
        if (!actor || actor.role !== "ADMIN") {
          return {
            reply:
              "Access denied. Viewing registered library users is restricted to Library Administrators (`ADMIN`).",
            intent: "get_admin_users",
            fallbackUsed,
            context,
          };
        }
        const users = await this.admin.listUsers();
        const roleFilter =
          typeof p.role === "string" ? p.role.trim().toUpperCase() : "";
        const filtered = roleFilter
          ? users.filter((u) => u.role === roleFilter)
          : users;
        const lines = filtered
          .slice(0, 10)
          .map(
            (u) =>
              `• **${u.name}** (${u.role}) — ${u.email} [${u.activeLoansCount} active loans]`
          )
          .join("\n");
        return {
          reply: `Registered NexusLib users (${filtered.length} total):\n${lines}`,
          intent: "get_admin_users",
          fallbackUsed,
          context,
        };
      }

      case "get_admin_loans": {
        if (!actor || actor.role !== "ADMIN") {
          return {
            reply:
              "Access denied. Viewing all library loans and overdue records is restricted to Library Administrators (`ADMIN`).",
            intent: "get_admin_loans",
            fallbackUsed,
            context,
          };
        }
        const rawStatus =
          typeof p.loanStatus === "string" ? p.loanStatus.trim().toUpperCase() : "";
        const filter =
          rawStatus === "ACTIVE" || rawStatus === "OVERDUE" || rawStatus === "RETURNED"
            ? rawStatus
            : undefined;
        const loans = await this.admin.listLoans(filter);
        if (loans.length === 0) {
          return {
            reply: `There are currently no ${filter ? filter.toLowerCase() + " " : ""}loans in the database.`,
            intent: "get_admin_loans",
            fallbackUsed,
            loans: [],
            context,
          };
        }
        const lines = loans
          .slice(0, 8)
          .map(
            (l) =>
              `• **${l.bookCopy.book.title}** (${l.bookCopy.copyCode}) — ${
                l.borrower?.name ?? "Member"
              } [${l.status}, due ${new Date(l.dueDate).toLocaleDateString()}]`
          )
          .join("\n");
        return {
          reply: `Library loans (${loans.length} record${loans.length === 1 ? "" : "s"}):\n${lines}`,
          intent: "get_admin_loans",
          fallbackUsed,
          loans,
          context,
        };
      }

      case "get_admin_copies": {
        if (!actor || actor.role !== "ADMIN") {
          return {
            reply:
              "Access denied. Administrative physical copy management is restricted to Library Administrators (`ADMIN`).",
            intent: "get_admin_copies",
            fallbackUsed,
            context,
          };
        }
        const book = await this.resolveTargetBook(p, context, message);
        const copies = await this.copies.listAllCopiesAdmin(
          book ? { bookId: book.id } : {}
        );
        const lines = copies
          .slice(0, 10)
          .map(
            (c) =>
              `• **${c.copyCode}** — ${c.book.title} [${c.status}]`
          )
          .join("\n");
        return {
          reply: `Physical copies${book ? ` for **${book.title}**` : ""} (${copies.length} shown):\n${lines}`,
          intent: "get_admin_copies",
          fallbackUsed,
          context,
        };
      }

      case "propose_issue_book": {
        if (!actor) {
          return {
            reply: "Please sign in first before borrowing a book.",
            intent: "propose_issue_book",
            fallbackUsed,
            context,
          };
        }

        const extracted = extractQrTokenOrCodeFromText(message);
        const qrCode =
          (typeof p.qrCode === "string" && p.qrCode.trim()) || extracted.qrToken;

        if (!qrCode) {
          return {
            reply:
              "To borrow a physical copy through NEXORA, please provide the copy's **QR token** (`nxqr_...`) or scan its QR code in the **QR Scan** tab.",
            intent: "propose_issue_book",
            fallbackUsed,
            context,
          };
        }

        const lookup = await this.circulation.lookupQrCode(qrCode, actor);
        if (lookup.eligibleAction !== "ISSUE") {
          return {
            reply: lookup.message,
            intent: "propose_issue_book",
            fallbackUsed,
            context,
          };
        }

        const pendingAction: PendingNexoraAction = {
          type: "ISSUE_BOOK",
          qrCode,
          copyCode: lookup.copy.copyCode,
          bookTitle: lookup.copy.book.title,
          summary: `Issue "${lookup.copy.book.title}" (Copy ${lookup.copy.copyCode}) to ${actor.name} for ${lookup.policy.loanDurationDays} days.`,
        };

        return {
          reply: `Ready to borrow **${lookup.copy.book.title}** (Copy ${lookup.copy.copyCode}) for ${lookup.policy.loanDurationDays} days. Please confirm below to complete checkout.`,
          intent: "propose_issue_book",
          fallbackUsed,
          pendingAction,
          context: { ...context, pendingAction },
        };
      }

      case "propose_return_book": {
        if (!actor) {
          return {
            reply: "Please sign in first to return a borrowed book.",
            intent: "propose_return_book",
            fallbackUsed,
            context,
          };
        }

        const extracted = extractQrTokenOrCodeFromText(message);
        const qrCode =
          (typeof p.qrCode === "string" && p.qrCode.trim()) || extracted.qrToken;

        if (qrCode) {
          const lookup = await this.circulation.lookupQrCode(qrCode, actor);
          if (
            lookup.eligibleAction !== "RETURN" &&
            lookup.eligibleAction !== "ADMIN_RETURN"
          ) {
            return {
              reply: lookup.message,
              intent: "propose_return_book",
              fallbackUsed,
              context,
            };
          }
          const pendingAction: PendingNexoraAction = {
            type: "RETURN_BOOK",
            qrCode,
            copyCode: lookup.copy.copyCode,
            bookTitle: lookup.copy.book.title,
            summary: `Return "${lookup.copy.book.title}" (Copy ${lookup.copy.copyCode}).`,
          };
          return {
            reply: `Ready to return **${lookup.copy.book.title}** (Copy ${lookup.copy.copyCode}). Please confirm below.`,
            intent: "propose_return_book",
            fallbackUsed,
            pendingAction,
            context: { ...context, pendingAction },
          };
        }

        // Check borrower's active loans if they mentioned a title/copyCode
        const myLoans = await this.circulation.getMyLoans(actor.id);
        if (myLoans.activeLoans.length === 0) {
          return {
            reply: "You have no active borrowed books to return.",
            intent: "propose_return_book",
            fallbackUsed,
            context,
          };
        }

        return {
          reply: `To complete a self-return, please scan or provide the physical copy's QR code token (or visit the **QR Scan** tab). Your active loans are:\n${myLoans.activeLoans
            .map((l) => `• **${l.bookCopy.book.title}** (${l.bookCopy.copyCode})`)
            .join("\n")}`,
          intent: "propose_return_book",
          fallbackUsed,
          loans: myLoans.activeLoans,
          context,
        };
      }

      case "propose_update_copy_status": {
        if (!actor || actor.role !== "ADMIN") {
          return {
            reply:
              "Access denied. Only Library Administrators can change physical copy statuses.",
            intent: "propose_update_copy_status",
            fallbackUsed,
            context,
          };
        }
        const copyCode =
          typeof p.copyCode === "string" ? p.copyCode.trim().toUpperCase() : "";
        const rawStatus =
          typeof p.copyStatus === "string" ? p.copyStatus.trim().toUpperCase() : "";
        if (
          !copyCode ||
          (rawStatus !== "AVAILABLE" &&
            rawStatus !== "LOST" &&
            rawStatus !== "MAINTENANCE")
        ) {
          return {
            reply:
              "Please specify both the Copy Code (e.g. `NX-...`) and target status (`AVAILABLE`, `MAINTENANCE`, or `LOST`).",
            intent: "propose_update_copy_status",
            fallbackUsed,
            context,
          };
        }
        const allCopies = await this.copies.listAllCopiesAdmin({});
        const found = allCopies.find((c) => c.copyCode.toUpperCase() === copyCode);
        if (!found) {
          return {
            reply: `No physical copy found with code **${copyCode}**.`,
            intent: "propose_update_copy_status",
            fallbackUsed,
            context,
          };
        }
        const pendingAction: PendingNexoraAction = {
          type: "UPDATE_COPY_STATUS",
          copyId: found.id,
          copyCode: found.copyCode,
          bookTitle: found.book.title,
          status: rawStatus as CopyStatus,
          summary: `Change copy ${found.copyCode} ("${found.book.title}") status from ${found.status} to ${rawStatus}.`,
        };
        return {
          reply: `Please confirm: ${pendingAction.summary}`,
          intent: "propose_update_copy_status",
          fallbackUsed,
          pendingAction,
          context: { ...context, pendingAction },
        };
      }

      case "propose_update_policy": {
        if (!actor || actor.role !== "ADMIN") {
          return {
            reply:
              "Access denied. Only Library Administrators can update circulation policies.",
            intent: "propose_update_policy",
            fallbackUsed,
            context,
          };
        }
        const rawRole =
          typeof p.role === "string" ? p.role.trim().toUpperCase() : "";
        const days = Number(p.loanDurationDays);
        const maxLoans =
          p.maxActiveLoans !== undefined && p.maxActiveLoans !== null
            ? Number(p.maxActiveLoans)
            : null;
        if (
          (rawRole !== "STUDENT" && rawRole !== "FACULTY" && rawRole !== "ADMIN") ||
          !Number.isInteger(days) ||
          days < 1 ||
          days > 365
        ) {
          return {
            reply:
              "Please specify the target role (`STUDENT` or `FACULTY`) and a valid loan duration in days (1–365).",
            intent: "propose_update_policy",
            fallbackUsed,
            context,
          };
        }
        const pendingAction: PendingNexoraAction = {
          type: "UPDATE_POLICY",
          role: rawRole as UserRole,
          loanDurationDays: days,
          maxActiveLoans:
            maxLoans !== null && Number.isInteger(maxLoans) && maxLoans > 0
              ? maxLoans
              : null,
          summary: `Update ${rawRole} circulation policy to ${days} days${
            maxLoans ? ` (max ${maxLoans} active loans)` : " (unlimited active loans)"
          }.`,
        };
        return {
          reply: `Please confirm: ${pendingAction.summary}`,
          intent: "propose_update_policy",
          fallbackUsed,
          pendingAction,
          context: { ...context, pendingAction },
        };
      }

      case "general_help":
      default: {
        const roleNote = actor
          ? `Signed in as **${actor.name}** (${actor.role}).`
          : "You are browsing as a visitor.";
        return {
          reply: `Hi! I'm **NEXORA** — *The AI Brain of NexusLib*.\n${roleNote}\nI can search the live library catalogue, check physical copy availability, guide you through **registration** or **login**, inspect your active loans and due dates, and assist with QR & library operations. What would you like to do?`,
          intent: "general_help",
          fallbackUsed,
          context,
        };
      }
    }
  }
}

export const nexoraService = new NexoraService();
