import type {
  AdminAnalyticsPayload,
  AnalyticsRange,
  PublicInsightsPayload,
} from "../types/analytics";
import type {
  BeyondBooksAnalytics,
  ResourceCategory,
  ResourceChargeStatus,
  ResourceCopyAdmin,
  ResourceCopyPublic,
  ResourceCopyStatus,
  ResourceDepositStatus,
  ResourceItem,
  ResourceTransaction,
} from "../types/beyondBooks";
import type {
  ActiveFilters,
  AdminDashboardStats,
  AdminLocationOverview,
  AdminUserSummary,
  Book,
  BookCopyAdmin,
  BookCopyPublic,
  BookFacets,
  BookLocationsResponse,
  CirculationPolicy,
  CopyQrData,
  CopyStatus,
  CreateBookPayload,
  DigitalShelfResponse,
  DiscoveryResult,
  LoanStatus,
  LoanTransaction,
  NexoraChatResponse,
  NexoraChatTurn,
  NexoraConversationContext,
  PaginationMeta,
  PendingNexoraAction,
  QrLookupResult,
  ResolvedLocationQr,
  ShelfQrData,
  UserProfile,
  UserRole,
} from "../types/library";
import type {
  MatchedFacultyItem,
  PaperSimplification,
  ResearchCompassResponse,
  ResearchLevel,
  StudentResearchProfile,
} from "../types/research";

const ANALYTICS_SESSION_KEY = "nexuslib_analytics_tab_session_id";
let fallbackAnalyticsSessionId: string | null = null;

export function getTabSessionKey(): string {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      let existing = window.sessionStorage.getItem(ANALYTICS_SESSION_KEY);
      if (!existing || existing.length < 8) {
        const rand =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `nx-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        window.sessionStorage.setItem(ANALYTICS_SESSION_KEY, rand);
        existing = rand;
      }
      return existing;
    }
  } catch {
    // Fallback below when sessionStorage is unavailable (e.g. Node unit tests)
  }
  if (!fallbackAnalyticsSessionId) {
    fallbackAnalyticsSessionId = `nx-mem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
  return fallbackAnalyticsSessionId;
}

const TOKEN_STORAGE_KEY = "nexuslib_auth_token";

export function getStoredAuthToken(): string | null {
  try {
    return typeof sessionStorage !== "undefined"
      ? sessionStorage.getItem(TOKEN_STORAGE_KEY)
      : null;
  } catch {
    return null;
  }
}

export function setStoredAuthToken(token: string): void {
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function clearStoredAuthToken(): void {
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

const API_BASE =
  (
    (import.meta as { env?: Record<string, unknown> }).env
      ?.VITE_API_BASE_URL as string | undefined
  )?.replace(/\/$/, "") ?? "";

interface ApiErrorShape {
  success: false;
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

interface ApiSuccessShape<T> {
  success: true;
  data: T;
  message?: string;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredAuthToken();
  const sessionKey = getTabSessionKey();
  const authHeader: Record<string, string> = token
    ? { Authorization: `Bearer ${token}` }
    : {};

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        "X-Session-Key": sessionKey,
        ...authHeader,
        ...init?.headers,
      },
    });
  } catch {
    throw new ApiClientError(
      0,
      "NETWORK_ERROR",
      "Unable to reach the NexusLib server. Ensure the backend is running."
    );
  }

  let body: ApiSuccessShape<T> | ApiErrorShape | null = null;
  try {
    body = (await response.json()) as ApiSuccessShape<T> | ApiErrorShape;
  } catch {
    throw new ApiClientError(
      response.status,
      "INVALID_RESPONSE",
      `Server returned an invalid response (HTTP ${response.status}).`
    );
  }

  if (!response.ok || !body || !body.success) {
    const errObj = body && "error" in body ? body.error : undefined;
    throw new ApiClientError(
      response.status,
      errObj?.code ?? "API_ERROR",
      errObj?.message ?? `Request failed with status ${response.status}.`,
      errObj?.details
    );
  }

  return body.data;
}

function buildFilterQueryString(
  filters: Partial<ActiveFilters>,
  extra: Record<string, string | number | undefined> = {}
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(extra)) {
    if (value !== undefined && value !== "") {
      params.set(key, String(value));
    }
  }
  if (filters.category) {
    params.set("category", filters.category);
  }
  if (filters.author) {
    params.set("author", filters.author);
  }
  if (filters.availableOnly) {
    params.set("availableOnly", "true");
  }
  if (filters.level) {
    params.set("level", filters.level);
  }
  if (filters.publishedAfter) {
    params.set("publishedAfter", filters.publishedAfter);
  }
  if (filters.sortBy && filters.sortBy !== "relevance") {
    params.set("sortBy", filters.sortBy);
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export async function fetchBooks(
  filters: Partial<ActiveFilters>,
  page = 1,
  limit = 12
): Promise<{
  books: Book[];
  pagination: PaginationMeta;
  facets: BookFacets;
}> {
  const qs = buildFilterQueryString(filters, { page, limit });
  return requestJson(`/api/books${qs}`);
}

export async function searchCatalogueBooks(
  q: string,
  filters: Partial<ActiveFilters>,
  page = 1,
  limit = 12
): Promise<{
  query: string;
  books: Book[];
  pagination: PaginationMeta;
  facets: BookFacets;
}> {
  const qs = buildFilterQueryString(filters, { q, page, limit });
  return requestJson(`/api/books/search${qs}`);
}

export async function discoverBooksWithAI(
  query: string,
  filters: Partial<ActiveFilters>
): Promise<DiscoveryResult> {
  const filterPayload: Record<string, unknown> = {};
  if (filters.category) filterPayload.category = filters.category;
  if (filters.author) filterPayload.author = filters.author;
  if (filters.availableOnly) filterPayload.availableOnly = true;
  if (filters.level) filterPayload.level = filters.level;
  if (filters.publishedAfter) filterPayload.publishedAfter = Number(filters.publishedAfter);
  if (filters.sortBy && filters.sortBy !== "relevance") filterPayload.sortBy = filters.sortBy;

  const raw = await requestJson<DiscoveryResult>("/api/discovery/search", {
    method: "POST",
    body: JSON.stringify({
      query,
      filters: filterPayload,
    }),
  });

  const recommendedBooks = Array.isArray(raw.recommendedBooks)
    ? raw.recommendedBooks.map((item) => ({
        ...item,
        book: {
          ...item.book,
          availability: item.book?.availability ?? item.availability,
        },
      }))
    : [];

  return {
    ...raw,
    relatedConcepts: Array.isArray(raw.relatedConcepts) ? raw.relatedConcepts : [],
    keywords: Array.isArray(raw.keywords) ? raw.keywords : [],
    recommendedBooks,
    totalResults:
      typeof raw.totalResults === "number"
        ? raw.totalResults
        : recommendedBooks.length,
  };
}

export async function fetchBookById(id: string): Promise<{ book: Book }> {
  return requestJson(`/api/books/${encodeURIComponent(id)}`);
}

export async function createBook(
  payload: CreateBookPayload,
  adminKey?: string
): Promise<{ book: Book }> {
  const token = getStoredAuthToken();
  const headers: Record<string, string> = token
    ? {}
    : { "x-admin-role": "librarian" };
  if (adminKey && adminKey.trim().length > 0) {
    headers["x-admin-key"] = adminKey.trim();
  }

  return requestJson("/api/books", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
}

export async function updateBook(
  bookId: string,
  payload: CreateBookPayload
): Promise<{ book: Book }> {
  return requestJson(`/api/books/${encodeURIComponent(bookId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function fetchBookCopiesPublic(
  bookId: string
): Promise<{ copies: BookCopyPublic[] }> {
  return requestJson(`/api/books/${encodeURIComponent(bookId)}/copies`);
}

export async function registerBookCopies(
  bookId: string,
  payload: { quantity: number; condition?: string; notes?: string }
): Promise<{
  copies: BookCopyAdmin[];
  counts: { totalCopies: number; availableCopies: number };
}> {
  return requestJson(`/api/books/${encodeURIComponent(bookId)}/copies`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// Auth API
export async function registerAccount(payload: {
  name: string;
  email: string;
  password: string;
  role: "STUDENT" | "FACULTY";
  memberId?: string;
  department?: string;
  designation?: string;
  researchInterests?: string[];
}): Promise<{ user: UserProfile; token: string }> {
  return requestJson("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function loginAccount(payload: {
  email: string;
  password: string;
}): Promise<{ user: UserProfile; token: string }> {
  return requestJson("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchCurrentProfile(): Promise<{
  user: UserProfile;
  policy: CirculationPolicy;
  activeLoansCount: number;
}> {
  return requestJson("/api/auth/me");
}

export async function logoutAccount(): Promise<void> {
  try {
    await requestJson("/api/auth/logout", { method: "POST" });
  } catch {
    // Clear local session regardless of network outcome
  }
}

// Circulation & QR API
export async function lookupQrCode(qrCode: string): Promise<QrLookupResult> {
  return requestJson("/api/circulation/qr/lookup", {
    method: "POST",
    body: JSON.stringify({ qrCode }),
  });
}

export async function issueBookByQr(payload: {
  qrCode: string;
  borrowerId?: string;
  notes?: string;
}): Promise<{
  transaction: LoanTransaction;
  counts: { totalCopies: number; availableCopies: number };
}> {
  return requestJson("/api/circulation/issue", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function returnBookByQrOrId(payload: {
  qrCode?: string;
  transactionId?: string;
  notes?: string;
}): Promise<{
  transaction: LoanTransaction;
  counts: { totalCopies: number; availableCopies: number };
}> {
  return requestJson("/api/circulation/return", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchMyLoans(): Promise<{
  activeLoans: LoanTransaction[];
  history: LoanTransaction[];
  overdueCount: number;
  policy: CirculationPolicy;
}> {
  return requestJson("/api/circulation/my-loans");
}

// Admin API
export async function fetchAdminStats(): Promise<AdminDashboardStats> {
  return requestJson("/api/admin/stats");
}

export async function fetchAdminCopies(filters?: {
  bookId?: string;
  status?: CopyStatus;
}): Promise<{ copies: BookCopyAdmin[] }> {
  const params = new URLSearchParams();
  if (filters?.bookId) params.set("bookId", filters.bookId);
  if (filters?.status) params.set("status", filters.status);
  const qs = params.toString();
  return requestJson(`/api/copies${qs ? `?${qs}` : ""}`);
}

export async function updateAdminCopy(
  copyId: string,
  payload: { status?: CopyStatus; condition?: string; notes?: string }
): Promise<{
  copy: BookCopyPublic;
  counts: { totalCopies: number; availableCopies: number };
}> {
  return requestJson(`/api/copies/${encodeURIComponent(copyId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function fetchCopyQrCode(copyId: string): Promise<CopyQrData> {
  return requestJson(`/api/copies/${encodeURIComponent(copyId)}/qr`);
}

export async function fetchAdminUsers(): Promise<{ users: AdminUserSummary[] }> {
  return requestJson("/api/admin/users");
}

export async function createAdminUser(payload: {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  memberId?: string;
  department?: string;
}): Promise<{ user: UserProfile }> {
  return requestJson("/api/admin/users", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateAdminUser(
  userId: string,
  payload: { isActive?: boolean; role?: UserRole; department?: string }
): Promise<{ user: UserProfile }> {
  return requestJson(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminLoans(
  status?: LoanStatus
): Promise<{ loans: LoanTransaction[] }> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : "";
  return requestJson(`/api/admin/loans${qs}`);
}

export async function fetchPolicies(): Promise<{ policies: CirculationPolicy[] }> {
  return requestJson("/api/admin/policies");
}

export async function updatePolicy(
  role: UserRole,
  payload: { loanDurationDays: number; maxActiveLoans: number | null }
): Promise<{ policy: CirculationPolicy }> {
  return requestJson(`/api/admin/policies/${encodeURIComponent(role)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

// NEXORA AI Assistant API
export async function sendNexoraMessage(payload: {
  message: string;
  history: NexoraChatTurn[];
  context: NexoraConversationContext;
}): Promise<NexoraChatResponse> {
  return requestJson("/api/nexora/chat", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function confirmNexoraAction(payload: {
  pendingAction: PendingNexoraAction;
  context: NexoraConversationContext;
}): Promise<NexoraChatResponse> {
  return requestJson("/api/nexora/confirm", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function checkBackendHealth(): Promise<{ healthy: boolean }> {
  try {
    const res = await fetch(`${API_BASE}/api/health`);
    return { healthy: res.ok };
  } catch {
    return { healthy: false };
  }
}

export async function fetchPublicInsights(): Promise<PublicInsightsPayload> {
  return requestJson("/api/analytics/public");
}

export async function fetchAdminAnalytics(
  range: AnalyticsRange = "30d"
): Promise<AdminAnalyticsPayload> {
  const params = new URLSearchParams({ range });
  return requestJson(`/api/analytics/admin?${params.toString()}`);
}

export async function sendPresenceHeartbeat(): Promise<void> {
  try {
    await requestJson("/api/analytics/presence", {
      method: "POST",
      body: JSON.stringify({ sessionKey: getTabSessionKey() }),
    });
  } catch {
    // Heartbeat failures are non-fatal
  }
}

export async function leavePresenceHeartbeat(): Promise<void> {
  try {
    await requestJson("/api/analytics/presence/leave", {
      method: "POST",
      body: JSON.stringify({ sessionKey: getTabSessionKey() }),
    });
  } catch {
    // Ignore cleanup errors
  }
}

export async function trackAnalyticsEvent(payload: {
  eventType: "BOOK_VIEW" | "CATEGORY_INTERACT" | "SEARCH" | "ZERO_RESULT_SEARCH";
  bookId?: string;
  category?: string;
  subject?: string;
  query?: string;
  resultCount?: number;
}): Promise<void> {
  try {
    await requestJson("/api/analytics/events", {
      method: "POST",
      body: JSON.stringify({
        ...payload,
        sessionKey: getTabSessionKey(),
      }),
    });
  } catch {
    // Analytics errors never disrupt user actions
  }
}

// ============================================================
// Beyond Books — Independent Resource & Equipment API Client
// ============================================================

export async function fetchBeyondBooksCategories(): Promise<{
  categories: ResourceCategory[];
}> {
  return requestJson("/api/beyond-books/categories");
}

export async function createBeyondBooksCategory(payload: {
  name: string;
  description?: string;
}): Promise<{ category: ResourceCategory }> {
  return requestJson("/api/beyond-books/admin/categories", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchBeyondBooksResources(filters: {
  q?: string;
  categoryId?: string;
  availableOnly?: boolean;
  freeOnly?: "all" | "free" | "chargeable";
  depositRequired?: "all" | "yes" | "no";
  includeArchived?: boolean;
}): Promise<{ resources: ResourceItem[] }> {
  const params = new URLSearchParams();
  if (filters.q?.trim()) params.set("q", filters.q.trim());
  if (filters.categoryId) params.set("categoryId", filters.categoryId);
  if (filters.availableOnly) params.set("availableOnly", "true");
  if (filters.freeOnly === "free") params.set("freeOnly", "true");
  if (filters.freeOnly === "chargeable") params.set("freeOnly", "false");
  if (filters.depositRequired === "yes") params.set("depositRequired", "true");
  if (filters.depositRequired === "no") params.set("depositRequired", "false");
  if (filters.includeArchived) params.set("includeArchived", "true");
  const qs = params.toString();
  return requestJson(`/api/beyond-books/resources${qs ? `?${qs}` : ""}`);
}

export async function fetchBeyondBooksResourceDetails(id: string): Promise<{
  resource: ResourceItem;
  copies: ResourceCopyPublic[];
}> {
  return requestJson(`/api/beyond-books/resources/${encodeURIComponent(id)}`);
}

export async function borrowBeyondBooksResource(
  resourceId: string,
  payload: { preferredCopyId?: string; notes?: string } = {}
): Promise<{
  transaction: ResourceTransaction;
  counts: { totalQuantity: number; availableQuantity: number };
}> {
  return requestJson(`/api/beyond-books/resources/${encodeURIComponent(resourceId)}/borrow`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchMyBeyondBooksTransactions(): Promise<{
  transactions: ResourceTransaction[];
}> {
  return requestJson("/api/beyond-books/my-transactions");
}

export async function cancelBeyondBooksRequest(txId: string): Promise<{
  transaction: ResourceTransaction;
}> {
  return requestJson(`/api/beyond-books/transactions/${encodeURIComponent(txId)}/cancel`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function createBeyondBooksResource(
  payload: Record<string, unknown>
): Promise<{ resource: ResourceItem }> {
  return requestJson("/api/beyond-books/admin/resources", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateBeyondBooksResource(
  id: string,
  payload: Record<string, unknown>
): Promise<{ resource: ResourceItem }> {
  return requestJson(`/api/beyond-books/admin/resources/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function addBeyondBooksCopies(
  resourceId: string,
  payload: { quantity: number; condition?: string; notes?: string; prefix?: string }
): Promise<{
  copies: ResourceCopyPublic[];
  counts: { totalQuantity: number; availableQuantity: number };
}> {
  return requestJson(`/api/beyond-books/admin/resources/${encodeURIComponent(resourceId)}/copies`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchBeyondBooksAdminCopies(resourceId?: string): Promise<{
  copies: ResourceCopyAdmin[];
}> {
  const qs = resourceId ? `?resourceId=${encodeURIComponent(resourceId)}` : "";
  return requestJson(`/api/beyond-books/admin/copies${qs}`);
}

export async function updateBeyondBooksAdminCopy(
  copyId: string,
  payload: { status?: ResourceCopyStatus; condition?: string | null; notes?: string | null }
): Promise<{
  copy: ResourceCopyPublic;
  counts: { totalQuantity: number; availableQuantity: number };
}> {
  return requestJson(`/api/beyond-books/admin/copies/${encodeURIComponent(copyId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function fetchBeyondBooksAdminTransactions(filters?: {
  status?: string;
  role?: string;
  resourceId?: string;
  q?: string;
  activeOnly?: boolean;
  overdueOnly?: boolean;
}): Promise<{ transactions: ResourceTransaction[] }> {
  const params = new URLSearchParams();
  if (filters?.status) params.set("status", filters.status);
  if (filters?.role) params.set("role", filters.role);
  if (filters?.resourceId) params.set("resourceId", filters.resourceId);
  if (filters?.q?.trim()) params.set("q", filters.q.trim());
  if (filters?.activeOnly) params.set("activeOnly", "true");
  if (filters?.overdueOnly) params.set("overdueOnly", "true");
  const qs = params.toString();
  return requestJson(`/api/beyond-books/admin/transactions${qs ? `?${qs}` : ""}`);
}

export async function approveBeyondBooksTransaction(txId: string): Promise<{
  transaction: ResourceTransaction;
}> {
  return requestJson(`/api/beyond-books/admin/transactions/${encodeURIComponent(txId)}/approve`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function rejectBeyondBooksTransaction(
  txId: string,
  notes?: string
): Promise<{ transaction: ResourceTransaction }> {
  return requestJson(`/api/beyond-books/admin/transactions/${encodeURIComponent(txId)}/reject`, {
    method: "POST",
    body: JSON.stringify(notes ? { notes } : {}),
  });
}

export async function issueBeyondBooksTransaction(
  txId: string,
  copyId?: string
): Promise<{
  transaction: ResourceTransaction;
  counts: { totalQuantity: number; availableQuantity: number };
}> {
  return requestJson(`/api/beyond-books/admin/transactions/${encodeURIComponent(txId)}/issue`, {
    method: "POST",
    body: JSON.stringify(copyId ? { copyId } : {}),
  });
}

export async function returnBeyondBooksTransaction(
  txId: string,
  payload: {
    returnCondition?: string;
    copyStatusAfterReturn?: ResourceCopyStatus;
    notes?: string;
  }
): Promise<{
  transaction: ResourceTransaction;
  counts: { totalQuantity: number; availableQuantity: number };
}> {
  return requestJson(`/api/beyond-books/admin/transactions/${encodeURIComponent(txId)}/return`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateBeyondBooksTransactionFinancials(
  txId: string,
  payload: {
    depositStatus?: ResourceDepositStatus;
    penaltyAmount?: number;
    damageAmount?: number;
    chargeStatus?: ResourceChargeStatus;
    notes?: string;
  }
): Promise<{ transaction: ResourceTransaction }> {
  return requestJson(`/api/beyond-books/admin/transactions/${encodeURIComponent(txId)}/financials`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function fetchBeyondBooksAdminAnalytics(): Promise<BeyondBooksAnalytics> {
  return requestJson("/api/beyond-books/admin/analytics");
}

// ============================================================
// Smart Book Locator, Digital Shelf & Location Management API
// ============================================================

export async function updateBookDetails(
  bookId: string,
  payload: Partial<CreateBookPayload>
): Promise<{ book: Book }> {
  return requestJson(`/api/books/${encodeURIComponent(bookId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function deleteBookRecord(
  bookId: string
): Promise<{ id: string; title: string }> {
  return requestJson(`/api/books/${encodeURIComponent(bookId)}`, {
    method: "DELETE",
  });
}

export async function fetchDigitalShelf(filters?: {
  buildingId?: string;
  floorId?: string;
  sectionId?: string;
  rackId?: string;
  category?: string;
  q?: string;
  availableOnly?: boolean;
  sortBy?: "slot" | "title" | "availability";
}): Promise<DigitalShelfResponse> {
  const params = new URLSearchParams();
  if (filters?.buildingId) params.set("buildingId", filters.buildingId);
  if (filters?.floorId) params.set("floorId", filters.floorId);
  if (filters?.sectionId) params.set("sectionId", filters.sectionId);
  if (filters?.rackId) params.set("rackId", filters.rackId);
  if (filters?.category) params.set("category", filters.category);
  if (filters?.q?.trim()) params.set("q", filters.q.trim());
  if (filters?.availableOnly) params.set("availableOnly", "true");
  if (filters?.sortBy) params.set("sortBy", filters.sortBy);
  const qs = params.toString();
  return requestJson(`/api/locations/digital-shelf${qs ? `?${qs}` : ""}`);
}

export async function fetchBookLocations(
  bookId: string
): Promise<BookLocationsResponse> {
  return requestJson(`/api/locations/books/${encodeURIComponent(bookId)}`);
}

export async function findNearestBookCopy(bookId: string): Promise<{
  nearestCopy: BookLocationsResponse["copies"][number] | null;
  reason: string;
  hasConfiguredMapLayout: boolean;
}> {
  return requestJson(`/api/locations/books/${encodeURIComponent(bookId)}/nearest`);
}

export async function resolveLocationQr(
  code: string
): Promise<ResolvedLocationQr> {
  return requestJson(
    `/api/locations/qr/resolve?code=${encodeURIComponent(code)}`
  );
}

export async function fetchShelfQrCode(shelfId: string): Promise<ShelfQrData> {
  return requestJson(`/api/locations/shelves/${encodeURIComponent(shelfId)}/qr`);
}

export async function fetchAdminLocationOverview(): Promise<AdminLocationOverview> {
  return requestJson("/api/locations/admin/overview");
}

export async function createLibraryBuilding(payload: {
  name: string;
  code: string;
  description?: string;
  entranceLabel?: string;
}) {
  return requestJson<{ building: unknown }>("/api/locations/admin/buildings", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function createLibraryFloor(payload: {
  buildingId: string;
  name: string;
  code: string;
  floorNumber?: number;
  levelLabel?: string;
  mapWidth?: number;
  mapHeight?: number;
  entranceX?: number | null;
  entranceY?: number | null;
  routeNotes?: string;
}) {
  return requestJson<{ floor: unknown }>("/api/locations/admin/floors", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateLibraryFloor(
  floorId: string,
  payload: Record<string, unknown>
) {
  return requestJson<{ floor: unknown }>(
    `/api/locations/admin/floors/${encodeURIComponent(floorId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );
}

export async function createLibrarySection(payload: {
  floorId: string;
  name: string;
  code: string;
  categoryName?: string;
  colorHex?: string;
  x?: number | null;
  y?: number | null;
  width?: number | null;
  height?: number | null;
  description?: string;
}) {
  return requestJson<{ section: unknown }>("/api/locations/admin/sections", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function createLibraryRack(payload: {
  sectionId: string;
  code: string;
  name: string;
  aisleLabel?: string;
  mapX?: number | null;
  mapY?: number | null;
  mapWidth?: number | null;
  mapHeight?: number | null;
  orientation?: "horizontal" | "vertical";
  displayOrder?: number;
}) {
  return requestJson<{ rack: unknown }>("/api/locations/admin/racks", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateLibraryRack(
  rackId: string,
  payload: Record<string, unknown>
) {
  return requestJson<{ rack: unknown }>(
    `/api/locations/admin/racks/${encodeURIComponent(rackId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );
}

export async function createLibraryShelf(payload: {
  rackId: string;
  code: string;
  name: string;
  levelNumber?: number;
  categoryName?: string;
  capacity?: number;
  initialSlotsCount?: number;
}) {
  return requestJson<{ shelf: unknown }>("/api/locations/admin/shelves", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function createShelfSlots(
  shelfId: string,
  payload: { count?: number; slotNumber?: number; slotCode?: string; notes?: string }
) {
  return requestJson<{ slots: unknown[] }>(
    `/api/locations/admin/shelves/${encodeURIComponent(shelfId)}/slots`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

export async function assignCopyLocation(payload: {
  bookCopyId: string;
  slotId?: string;
  shelfId?: string;
  slotNumber?: number;
  notes?: string;
}) {
  return requestJson<{
    copyId: string;
    copyCode: string;
    action: "ASSIGNED" | "MOVED";
  }>("/api/locations/admin/assign-copy", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function unassignCopyLocation(payload: {
  bookCopyId: string;
  notes?: string;
}) {
  return requestJson<{ copyId: string; copyCode: string }>(
    "/api/locations/admin/unassign-copy",
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

// ============================================================
// Nexus Research Compass & Faculty Research Interests API
// ============================================================

export async function updateFacultyResearchInterests(payload: {
  researchInterests: string[];
  designation?: string | null;
}): Promise<{ user: UserProfile }> {
  return requestJson("/api/auth/me/research-interests", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function runResearchCompass(payload: {
  query: string;
  academicLevel?: ResearchLevel;
}): Promise<ResearchCompassResponse> {
  return requestJson("/api/research/compass", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function simplifyResearchPaper(payload: {
  title: string;
  abstract?: string | null;
  level?: ResearchLevel;
}): Promise<{ simplification: PaperSimplification }> {
  return requestJson("/api/research/simplify-paper", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchResearchFacultyProfiles(
  topic?: string
): Promise<{ faculty: MatchedFacultyItem[] }> {
  const qs = topic?.trim() ? `?topic=${encodeURIComponent(topic.trim())}` : "";
  return requestJson(`/api/research/faculty${qs}`);
}

export async function fetchMyResearchProfile(): Promise<{
  profile: StudentResearchProfile;
}> {
  return requestJson("/api/research/profile");
}

export async function updateMyResearchProfile(payload: {
  interests?: string[];
  preferredDomains?: string[];
  academicLevel?: ResearchLevel;
}): Promise<{ profile: StudentResearchProfile }> {
  return requestJson("/api/research/profile", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}
