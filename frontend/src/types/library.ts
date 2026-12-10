export type LearningLevel = "beginner" | "intermediate" | "advanced" | "reference";

export type SearchMode = "ai" | "catalogue";

export interface AvailabilityInfo {
  status: "available" | "limited" | "unavailable";
  availableCopies: number;
  totalCopies: number;
  label: string;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  isbn: string | null;
  description: string;
  category: string;
  subjects: string[];
  keywords: string[];
  level: string | null;
  publisher: string | null;
  publishedYear: number | null;
  edition: string | null;
  coverImageUrl: string | null;
  shelfLocation: string | null;
  totalCopies: number;
  availableCopies: number;
  isSample: boolean;
  createdAt: string;
  updatedAt: string;
  availability: AvailabilityInfo;
  relevanceScore?: number;
  matchedKeywords?: string[];
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface BookFacets {
  categories: string[];
  authors: string[];
  levels: string[];
}

export interface ActiveFilters {
  category: string;
  author: string;
  availableOnly: boolean;
  level: string;
  publishedAfter?: string;
  sortBy?: "relevance" | "title" | "year";
}

export interface RecommendedBook {
  book: Book;
  relevanceScore: number;
  relevanceReason: string;
  matchedKeywords: string[];
  availability: AvailabilityInfo;
}

export interface DiscoveryResult {
  query: string;
  interpretedQuery: string;
  detectedSubject: string;
  relatedConcepts: string[];
  keywords: string[];
  learningLevel: LearningLevel | null;
  recommendedBooks: RecommendedBook[];
  totalResults: number;
  fallbackUsed: boolean;
  fallbackReason: string | null;
}

export interface CreateBookPayload {
  title: string;
  author: string;
  isbn?: string;
  description: string;
  category: string;
  subjects: string[];
  keywords: string[];
  level?: LearningLevel | "";
  publisher?: string;
  publishedYear?: number;
  edition?: string;
  coverImageUrl?: string;
  shelfLocation?: string;
  totalCopies: number;
  availableCopies: number;
}

export type UserRole = "ADMIN" | "STUDENT" | "FACULTY";
export type CopyStatus = "AVAILABLE" | "BORROWED" | "LOST" | "MAINTENANCE";
export type LoanStatus = "ACTIVE" | "RETURNED" | "OVERDUE";

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  memberId: string | null;
  department: string | null;
  designation?: string | null;
  researchInterests?: string[];
  isActive: boolean;
  createdAt: string;
}

export interface CirculationPolicy {
  role: UserRole;
  loanDurationDays: number;
  maxActiveLoans: number | null;
}

export interface BookCopyPublic {
  id: string;
  bookId: string;
  copyCode: string;
  status: CopyStatus;
  condition: string | null;
  notes: string | null;
  hasQrCode?: boolean;
  location?: LocationHierarchyDto | null;
  createdAt: string;
}

export interface LocationHierarchyDto {
  buildingId: string;
  buildingCode: string;
  buildingName: string;
  entranceLabel: string | null;
  floorId: string;
  floorCode: string;
  floorName: string;
  floorNumber: number;
  levelLabel: string | null;
  sectionId: string;
  sectionCode: string;
  sectionName: string;
  categoryName: string | null;
  sectionColorHex: string | null;
  rackId: string;
  rackCode: string;
  rackName: string;
  aisleLabel: string | null;
  shelfId: string;
  shelfCode: string;
  shelfName: string;
  shelfLevelNumber: number;
  shelfCategoryName: string | null;
  slotId: string;
  slotNumber: number;
  slotCode: string;
  locationLabel: string;
  shortLabel: string;
  hasMapCoordinates: boolean;
}

export interface FloorMapLayoutDto {
  floorId: string;
  buildingId: string;
  buildingName: string;
  buildingCode: string;
  entranceLabel: string | null;
  floorName: string;
  floorCode: string;
  floorNumber: number;
  levelLabel: string | null;
  mapWidth: number;
  mapHeight: number;
  entranceX: number | null;
  entranceY: number | null;
  routeNotes: string | null;
  hasConfiguredMapLayout: boolean;
  sections: Array<{
    id: string;
    code: string;
    name: string;
    categoryName: string | null;
    colorHex: string | null;
    x: number | null;
    y: number | null;
    width: number | null;
    height: number | null;
    racks: Array<{
      id: string;
      code: string;
      name: string;
      aisleLabel: string | null;
      mapX: number | null;
      mapY: number | null;
      mapWidth: number | null;
      mapHeight: number | null;
      orientation: string | null;
      displayOrder: number;
      shelfCount: number;
      assignedCopiesCount: number;
      availableCopiesCount: number;
    }>;
  }>;
}

export interface LocationDirectionsDto {
  locationAssigned: boolean;
  hasMapCoordinates: boolean;
  routeType: "CONFIGURED_MAP" | "HIERARCHY_ONLY" | "UNASSIGNED";
  destinationLabel: string;
  steps: string[];
  stepsTe: string[];
  mapHighlight?: {
    floorId: string;
    sectionId: string;
    rackId: string;
    rackCode: string;
    shelfId: string;
    shelfCode: string;
    slotId: string;
    slotCode: string;
    slotNumber: number;
    entranceX: number | null;
    entranceY: number | null;
    rackX: number | null;
    rackY: number | null;
    rackWidth: number | null;
    rackHeight: number | null;
  } | null;
}

export interface CopyWithLocationPublic extends BookCopyPublic {
  locationAssigned: boolean;
  location: LocationHierarchyDto | null;
  directions: LocationDirectionsDto;
}

export interface DigitalShelfSlotItem {
  slotId: string;
  slotNumber: number;
  slotCode: string;
  displayOrder: number;
  isActive: boolean;
  notes: string | null;
  assignedAt: string | null;
  copy: {
    id: string;
    copyCode: string;
    status: CopyStatus;
    condition: string | null;
    book: Book;
  } | null;
  location: LocationHierarchyDto;
}

export interface DigitalShelfRow {
  shelfId: string;
  code: string;
  name: string;
  levelNumber: number;
  categoryName: string | null;
  capacity: number;
  displayOrder: number;
  rackId: string;
  rackCode: string;
  rackName: string;
  sectionId: string;
  sectionCode: string;
  sectionName: string;
  sectionCategoryName: string | null;
  floorId: string;
  floorName: string;
  floorNumber: number;
  buildingId: string;
  buildingName: string;
  assignedCount: number;
  availableCount: number;
  slots: DigitalShelfSlotItem[];
}

export interface DigitalShelfResponse {
  categories: string[];
  buildings: Array<{
    id: string;
    code: string;
    name: string;
    floors: Array<{
      id: string;
      code: string;
      name: string;
      floorNumber: number;
    }>;
  }>;
  racks: Array<{
    id: string;
    code: string;
    name: string;
    aisleLabel: string | null;
    sectionId: string;
    sectionName: string;
    categoryName: string | null;
    floorId: string;
    floorName: string;
    buildingId: string;
    buildingName: string;
    assignedCount: number;
    availableCount: number;
    shelfCount: number;
  }>;
  shelves: DigitalShelfRow[];
  floorMaps: FloorMapLayoutDto[];
  summary: {
    totalSlots: number;
    assignedSlots: number;
    availableCopies: number;
    borrowedCopies: number;
    unassignedCopiesCount: number;
  };
}

export interface BookLocationsResponse {
  book: Book;
  summary: {
    totalCopies: number;
    availableCopies: number;
    borrowedCopies: number;
    lostCopies: number;
    maintenanceCopies: number;
    assignedCopies: number;
    unassignedCopies: number;
  };
  copies: CopyWithLocationPublic[];
  floorMaps: FloorMapLayoutDto[];
}

export interface ShelfQrData {
  shelfId: string;
  shelfCode: string;
  shelfName: string;
  rackCode: string;
  rackName: string;
  sectionName: string;
  floorName: string;
  buildingName: string;
  qrToken: string;
  qrUrl: string;
  qrPngDataUrl: string;
  qrSvg: string;
}

export interface ResolvedLocationQr {
  kind: "SHELF" | "BOOK_COPY";
  shelf?: DigitalShelfRow & {
    directions: LocationDirectionsDto;
    floorMap: FloorMapLayoutDto | null;
  };
  bookCopy?: {
    copy: CopyWithLocationPublic;
    book: Book;
    floorMap: FloorMapLayoutDto | null;
  };
}

export interface AdminLocationOverview {
  tree: Array<{
    id: string;
    code: string;
    name: string;
    description: string | null;
    entranceLabel: string | null;
    floors: Array<{
      id: string;
      code: string;
      name: string;
      floorNumber: number;
      levelLabel: string | null;
      mapWidth: number;
      mapHeight: number;
      entranceX: number | null;
      entranceY: number | null;
      routeNotes: string | null;
      sections: Array<{
        id: string;
        code: string;
        name: string;
        categoryName: string | null;
        colorHex: string | null;
        x: number | null;
        y: number | null;
        width: number | null;
        height: number | null;
        description: string | null;
        racks: Array<{
          id: string;
          code: string;
          name: string;
          aisleLabel: string | null;
          mapX: number | null;
          mapY: number | null;
          mapWidth: number | null;
          mapHeight: number | null;
          orientation: string | null;
          displayOrder: number;
          shelves: Array<{
            id: string;
            code: string;
            name: string;
            levelNumber: number;
            categoryName: string | null;
            capacity: number;
            qrToken: string;
            displayOrder: number;
            slots: Array<{
              id: string;
              slotNumber: number;
              slotCode: string;
              displayOrder: number;
              isActive: boolean;
              bookCopyId: string | null;
              notes: string | null;
              assignedAt: string | null;
              copyCode: string | null;
              copyStatus: CopyStatus | null;
              bookId: string | null;
              bookTitle: string | null;
            }>;
          }>;
        }>;
      }>;
    }>;
  }>;
  unassignedCopies: Array<{
    id: string;
    copyCode: string;
    status: CopyStatus;
    condition: string | null;
    bookId: string;
    bookTitle: string;
    bookAuthor: string;
    bookCategory: string;
    bookShelfLocation: string | null;
  }>;
  conflicts: Array<{
    type:
      | "INACTIVE_SLOT_WITH_COPY"
      | "CATEGORY_MISMATCH"
      | "BOOK_WITHOUT_ASSIGNED_COPIES"
      | "MISSING_MAP_COORDINATES";
    severity: "warning" | "info";
    message: string;
    entityId: string;
    entityLabel: string;
  }>;
  recentHistory: Array<{
    id: string;
    bookCopyId: string;
    copyCode: string;
    bookTitle: string;
    action: string;
    locationLabel: string;
    notes: string | null;
    createdAt: string;
    performedBy: {
      id: string;
      name: string;
      email: string;
      role: UserRole;
    } | null;
  }>;
  floorMaps: FloorMapLayoutDto[];
}

export interface BookCopyAdmin extends BookCopyPublic {
  qrToken: string;
  book: {
    id: string;
    title: string;
    author: string;
    isbn: string | null;
    shelfLocation: string | null;
  };
  activeTransaction: {
    id: string;
    dueDate: string;
    borrower: {
      id: string;
      name: string;
      email: string;
      role: UserRole;
    };
  } | null;
}

export interface CopyQrData {
  copyId: string;
  copyCode: string;
  qrToken: string;
  qrUrl?: string;
  status: CopyStatus;
  book: {
    id: string;
    title: string;
    author: string;
    isbn: string | null;
    shelfLocation: string | null;
  };
  qrPngDataUrl: string;
  qrSvg: string;
}

export interface LoanTransaction {
  id: string;
  status: LoanStatus;
  isOverdue: boolean;
  issuedAt: string;
  dueDate: string;
  returnedAt: string | null;
  notes: string | null;
  bookCopy: {
    id: string;
    copyCode: string;
    status: CopyStatus;
    book: {
      id: string;
      title: string;
      author: string;
      isbn: string | null;
      category: string;
      shelfLocation: string | null;
    };
  };
  borrower?: {
    id: string;
    name: string;
    email: string;
    role: UserRole;
    memberId: string | null;
  };
  issuedBy?: {
    id: string;
    name: string;
    email: string;
  } | null;
  returnedBy?: {
    id: string;
    name: string;
    email: string;
  } | null;
}

export interface QrLookupResult {
  copy: {
    id: string;
    copyCode: string;
    status: CopyStatus;
    condition: string | null;
    book: {
      id: string;
      title: string;
      author: string;
      isbn: string | null;
      category: string;
      shelfLocation: string | null;
      availableCopies: number;
      totalCopies: number;
    };
  };
  eligibleAction:
    | "ISSUE"
    | "RETURN"
    | "ADMIN_RETURN"
    | "BORROWED_BY_OTHER"
    | "UNAVAILABLE";
  message: string;
  activeTransaction: {
    id: string;
    issuedAt: string;
    dueDate: string;
    isOverdue: boolean;
    borrower?: {
      id: string;
      name: string;
      email: string;
      role: UserRole;
    };
  } | null;
  policy: CirculationPolicy;
}

export interface AdminDashboardStats {
  booksCount: number;
  copies: {
    total: number;
    available: number;
    borrowed: number;
    maintenance: number;
    lost: number;
  };
  loans: {
    active: number;
    overdue: number;
    returned: number;
  };
  users: {
    total: number;
    admins: number;
    students: number;
    faculty: number;
  };
}

export interface AdminUserSummary extends UserProfile {
  activeLoansCount: number;
  totalLoansCount: number;
}

export interface NexoraChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface RegistrationDraft {
  name?: string;
  email?: string;
  role?: "STUDENT" | "FACULTY";
  memberId?: string | null;
  memberIdSkipped?: boolean;
  department?: string | null;
  departmentSkipped?: boolean;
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

export interface NexoraConversationContext {
  lastBookId?: string;
  lastBookTitle?: string;
  lastSearchQuery?: string;
  activeFilters?: NexoraFilterPatch;
  recentBooks?: Array<{ id: string; title: string }>;
  lastCopyId?: string;
  lastCopyCode?: string;
  registrationDraft?: RegistrationDraft | null;
  loginDraft?: { email?: string } | null;
  pendingAction?: PendingNexoraAction | null;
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

export interface NexoraChatResponse {
  reply: string;
  intent: string;
  language?: "en" | "te";
  fallbackUsed: boolean;
  books?: Book[];
  selectedBook?: {
    book: Book;
    copies?: BookCopyPublic[];
  };
  qrAttachment?: NexoraQrAttachment;
  loans?: LoanTransaction[];
  filterPatch?: NexoraFilterPatch;
  adminStats?: AdminDashboardStats;
  pendingAction?: PendingNexoraAction | null;
  uiAction?: NexoraUiAction | null;
  context: NexoraConversationContext;
}
