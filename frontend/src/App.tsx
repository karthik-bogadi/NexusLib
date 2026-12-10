import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiClientError,
  checkBackendHealth,
  discoverBooksWithAI,
  fetchBookById,
  fetchBooks,
  searchCatalogueBooks,
  sendPresenceHeartbeat,
} from "./api/booksApi";
import { AddBookModal } from "./components/AddBookModal";
import { AdminDashboard } from "./components/AdminDashboard";
import { AIInterpretationPanel } from "./components/AIInterpretationPanel";
import { LoginView, RegisterView } from "./components/AuthViews";
import { BeyondBooksView } from "./components/BeyondBooksView";
import { BookCard } from "./components/BookCard";
import { BookDetailModal } from "./components/BookDetailModal";
import { BookSkeletonGrid } from "./components/BookSkeletonGrid";
import { DiscoverInsightsSection } from "./components/DiscoverInsightsSection";
import { FilterBar } from "./components/FilterBar";
import {
  AlertIcon,
  BookOpenIcon,
  BookshelfIcon,
  ClockIcon,
  LayersIcon,
  LogOutIcon,
  PlusIcon,
  QrCodeIcon,
  RefreshIcon,
  ShieldIcon,
  UserIcon,
} from "./components/Icons";
import { LoansView } from "./components/LoansView";
import { NexoraAssistant } from "./components/NexoraAssistant";
import { QRScannerPanel } from "./components/QRScannerPanel";
import { SearchHero } from "./components/SearchHero";
import {
  type LocatorViewRequest,
  SmartBookLocatorView,
} from "./components/SmartBookLocatorView";
import { useAuth } from "./context/AuthContext";
import type {
  ActiveFilters,
  Book,
  BookFacets,
  DiscoveryResult,
  NexoraAdminTab,
  NexoraBeyondBooksTab,
  NexoraFilterPatch,
  NexoraLoansTab,
  NexoraNavigationTarget,
  PaginationMeta,
  SearchMode,
  UserProfile,
} from "./types/library";
import "./App.css";

type AppView =
  | "discover"
  | "scan"
  | "loans"
  | "admin"
  | "login"
  | "register"
  | "beyondBooks"
  | "locator";

const EMPTY_FILTERS: ActiveFilters = {
  category: "",
  author: "",
  availableOnly: false,
  level: "",
};

const EMPTY_FACETS: BookFacets = {
  categories: [],
  authors: [],
  levels: [],
};

export function App() {
  const { user, activeLoansCount, logout } = useAuth();
  const [activeView, setActiveView] = useState<AppView>("discover");

  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<SearchMode>("ai");
  const [filters, setFilters] = useState<ActiveFilters>(EMPTY_FILTERS);
  const [page, setPage] = useState(1);

  const [books, setBooks] = useState<Book[]>([]);
  const [facets, setFacets] = useState<BookFacets>(EMPTY_FACETS);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [discovery, setDiscovery] = useState<DiscoveryResult | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [backendHealthy, setBackendHealthy] = useState<boolean | null>(null);

  const [selectedBook, setSelectedBook] = useState<{
    book: Book;
    relevanceReason?: string;
    highlightedCopyId?: string | null;
  } | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [requestedAdminTab, setRequestedAdminTab] = useState<{
    tab: NexoraAdminTab;
    seq: number;
  } | null>(null);
  const [requestedLoansTab, setRequestedLoansTab] = useState<{
    tab: NexoraLoansTab;
    seq: number;
  } | null>(null);
  const [requestedBeyondBooksTab, setRequestedBeyondBooksTab] = useState<{
    tab: NexoraBeyondBooksTab;
    seq: number;
  } | null>(null);
  const [locatorRequest, setLocatorRequest] =
    useState<LocatorViewRequest | null>(null);
  const [analyticsRefreshToken, setAnalyticsRefreshToken] = useState(0);
  const [nexoraPrompt, setNexoraPrompt] = useState<{
    text: string;
    seq: number;
  } | null>(null);

  const requestCounter = useRef(0);
  const viewHistoryRef = useRef<AppView[]>([]);
  const navSeqRef = useRef(0);
  const promptSeqRef = useRef(0);

  const navigateToView = useCallback(
    (nextView: AppView) => {
      setActiveView((curr) => {
        if (curr !== nextView) {
          viewHistoryRef.current.push(curr);
          if (viewHistoryRef.current.length > 20) {
            viewHistoryRef.current.shift();
          }
        }
        return nextView;
      });
    },
    []
  );

  const loadCatalogue = useCallback(
    async (
      searchText: string,
      activeFilters: ActiveFilters,
      targetPage: number
    ) => {
      const reqId = ++requestCounter.current;
      setIsLoading(true);
      setError(null);
      setDiscovery(null);

      try {
        const trimmed = searchText.trim();
        const result =
          trimmed.length > 0
            ? await searchCatalogueBooks(trimmed, activeFilters, targetPage, 12)
            : await fetchBooks(activeFilters, targetPage, 12);

        if (reqId !== requestCounter.current) return;
        setBooks(result.books);
        setPagination(result.pagination);
        setFacets(result.facets);
        setBackendHealthy(true);
      } catch (err) {
        if (reqId !== requestCounter.current) return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : "Unable to load books from NexusLib."
        );
      } finally {
        if (reqId === requestCounter.current) {
          setIsLoading(false);
        }
      }
    },
    []
  );

  const runAIDiscovery = useCallback(
    async (searchText: string, activeFilters: ActiveFilters) => {
      const trimmed = searchText.trim();
      if (!trimmed) {
        await loadCatalogue("", activeFilters, 1);
        return;
      }

      const reqId = ++requestCounter.current;
      setIsLoading(true);
      setError(null);

      try {
        const result = await discoverBooksWithAI(trimmed, activeFilters);
        if (reqId !== requestCounter.current) return;
        setDiscovery(result);
        setPagination(null);
        setBackendHealthy(true);
      } catch (err) {
        if (reqId !== requestCounter.current) return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : "Discovery search failed. Please retry."
        );
      } finally {
        if (reqId === requestCounter.current) {
          setIsLoading(false);
        }
      }
    },
    [loadCatalogue]
  );

  useEffect(() => {
    void loadCatalogue("", EMPTY_FILTERS, 1);
    void checkBackendHealth().then(({ healthy }) => setBackendHealthy(healthy));
  }, [loadCatalogue]);

  // Keep online presence updated cleanly with a 45s heartbeat while visible
  useEffect(() => {
    void sendPresenceHeartbeat();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void sendPresenceHeartbeat();
      }
    }, 45_000);
    return () => window.clearInterval(timer);
  }, [user?.id]);

  // Open Discover Book Details or Shelf Locator when visiting scanned QR URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const locatorMode = params.get("locator")?.trim();
    const shelfQr = params.get("shelfQr")?.trim();
    if (locatorMode === "shelf" || shelfQr) {
      setLocatorRequest({
        tab: shelfQr ? "qr" : "shelf",
        initialQrCode: shelfQr ?? null,
        seq: ++navSeqRef.current,
      });
      setActiveView("locator");
      return;
    }

    const paramBookId = params.get("bookId")?.trim();
    const copyId = params.get("copyId")?.trim() || null;

    const pathMatch = window.location.pathname.match(/^\/books\/([^/]+)$/);
    const targetBookId = paramBookId || (pathMatch?.[1] ? decodeURIComponent(pathMatch[1]) : "");
    if (!targetBookId) {
      return;
    }

    setActiveView("discover");
    fetchBookById(targetBookId)
      .then(({ book }) => {
        setSelectedBook({
          book,
          highlightedCopyId: copyId,
        });
      })
      .catch(() => {
        setError("The scanned QR code points to a book that could not be found.");
      });
  }, []);

  const handleCloseBookDetail = useCallback(() => {
    setSelectedBook(null);
    const params = new URLSearchParams(window.location.search);
    if (
      params.has("bookId") ||
      params.has("copyId") ||
      params.has("qr") ||
      /^\/books\/[^/]+$/.test(window.location.pathname)
    ) {
      window.history.replaceState({}, "", "/");
    }
  }, []);

  const refreshActiveCatalogue = useCallback(() => {
    setAnalyticsRefreshToken((c) => c + 1);
    if (mode === "ai" && discovery !== null && query.trim().length > 0) {
      void runAIDiscovery(query, filters);
    } else {
      void loadCatalogue(query, filters, page);
    }
  }, [discovery, filters, loadCatalogue, mode, page, query, runAIDiscovery]);

  const handleSearch = (overrideQuery?: string) => {
    const activeQuery = (overrideQuery ?? query).trim();
    setPage(1);

    if (mode === "ai" && activeQuery.length > 0) {
      void runAIDiscovery(activeQuery, filters);
    } else {
      void loadCatalogue(activeQuery, filters, 1);
    }
  };

  const handleClearSearch = () => {
    setQuery("");
    setPage(1);
    setDiscovery(null);
    void loadCatalogue("", filters, 1);
  };

  const handleModeChange = (nextMode: SearchMode) => {
    setMode(nextMode);
    if (nextMode === "catalogue") {
      setDiscovery(null);
      setPage(1);
      void loadCatalogue(query, filters, 1);
    } else if (query.trim().length > 0) {
      void runAIDiscovery(query, filters);
    }
  };

  const handleFiltersChange = (nextFilters: ActiveFilters) => {
    setFilters(nextFilters);
    setPage(1);
    if (mode === "ai" && discovery !== null && query.trim().length > 0) {
      void runAIDiscovery(query, nextFilters);
    } else {
      void loadCatalogue(query, nextFilters, 1);
    }
  };

  const handleResetFilters = () => {
    handleFiltersChange(EMPTY_FILTERS);
  };

  const handleApplyNexoraFilterPatch = useCallback(
    (patch: NexoraFilterPatch) => {
      let nextFilters: ActiveFilters;
      let nextQuery = query;

      if (patch.resetAll) {
        nextFilters = EMPTY_FILTERS;
        nextQuery = "";
        setQuery("");
        setMode("catalogue");
      } else {
        nextFilters = {
          ...filters,
          ...(patch.category !== undefined ? { category: patch.category } : {}),
          ...(patch.author !== undefined ? { author: patch.author } : {}),
          ...(patch.level !== undefined ? { level: patch.level } : {}),
          ...(patch.availableOnly !== undefined
            ? { availableOnly: patch.availableOnly }
            : {}),
          ...(patch.publishedAfter !== undefined
            ? {
                publishedAfter:
                  patch.publishedAfter === null ? "" : String(patch.publishedAfter),
              }
            : {}),
          ...(patch.sortBy !== undefined ? { sortBy: patch.sortBy } : {}),
        };
        if (patch.searchQuery !== undefined) {
          nextQuery = patch.searchQuery;
          setQuery(patch.searchQuery);
        }
      }

      setFilters(nextFilters);
      setPage(1);
      setActiveView("discover");

      if (mode === "ai" && !patch.resetAll && nextQuery.trim().length > 0 && !nextFilters.publishedAfter && !nextFilters.sortBy) {
        void runAIDiscovery(nextQuery, nextFilters);
      } else {
        void loadCatalogue(nextQuery, nextFilters, 1);
      }
    },
    [filters, loadCatalogue, mode, query, runAIDiscovery]
  );

  const handleNexoraNavigate = useCallback(
    (target: NexoraNavigationTarget) => {
      if (target.kind === "back") {
        if (selectedBook) {
          handleCloseBookDetail();
          return;
        }
        if (isAddModalOpen) {
          setIsAddModalOpen(false);
          return;
        }
        const prevView = viewHistoryRef.current.pop() ?? "discover";
        setActiveView(prevView);
        if (prevView === "discover") {
          refreshActiveCatalogue();
        }
        return;
      }

      if (target.kind === "add_book") {
        if (user?.role === "ADMIN") {
          setIsAddModalOpen(true);
        }
        return;
      }

      if (target.kind === "book_details" && target.bookId) {
        void fetchBookById(target.bookId)
          .then(({ book }) => {
            setSelectedBook({ book });
          })
          .catch(() => {
            setError("Could not open the requested book details.");
          });
        return;
      }

      if (target.kind === "view" && target.view) {
        if (target.view === "admin" && user?.role !== "ADMIN") {
          return;
        }
        if ((target.view === "loans" || target.view === "scan") && !user) {
          return;
        }
        if (target.view === "beyondBooks") {
          const bbTab = target.beyondBooksTab ?? "catalogue";
          if (bbTab === "my_resources" && !user) {
            return;
          }
          if (
            (bbTab === "admin_resources" ||
              bbTab === "admin_copies" ||
              bbTab === "admin_transactions" ||
              bbTab === "admin_analytics") &&
            user?.role !== "ADMIN"
          ) {
            return;
          }
        }

        if (selectedBook) {
          handleCloseBookDetail();
        }
        if (isAddModalOpen) {
          setIsAddModalOpen(false);
        }

        if (target.view === "discover") {
          if (target.searchMode === "catalogue") {
            setMode("catalogue");
            setDiscovery(null);
            setPage(1);
            void loadCatalogue(query, filters, 1);
          } else if (target.searchMode === "ai") {
            setMode("ai");
            if (query.trim().length > 0) {
              void runAIDiscovery(query, filters);
            }
          } else if (activeView !== "discover") {
            refreshActiveCatalogue();
          }
          navigateToView("discover");
          return;
        }

        if (target.view === "admin" && target.adminTab) {
          setRequestedAdminTab({ tab: target.adminTab, seq: ++navSeqRef.current });
        }
        if (target.view === "loans" && target.loansTab) {
          setRequestedLoansTab({ tab: target.loansTab, seq: ++navSeqRef.current });
        }
        if (target.view === "beyondBooks") {
          setRequestedBeyondBooksTab({
            tab: target.beyondBooksTab ?? "catalogue",
            seq: ++navSeqRef.current,
          });
        }
        if (target.view === "locator") {
          setLocatorRequest({
            tab: target.locatorTab ?? (target.bookId ? "locator" : "shelf"),
            bookId: target.bookId ?? null,
            copyId: target.copyId ?? null,
            category: target.category,
            rackCode: target.rackCode,
            shelfCode: target.shelfCode,
            seq: ++navSeqRef.current,
          });
        }

        navigateToView(target.view);
      }
    },
    [
      activeView,
      filters,
      handleCloseBookDetail,
      isAddModalOpen,
      loadCatalogue,
      navigateToView,
      query,
      refreshActiveCatalogue,
      runAIDiscovery,
      selectedBook,
      user,
    ]
  );

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    void loadCatalogue(query, filters, nextPage);
  };

  const handleRetry = () => {
    if (mode === "ai" && query.trim().length > 0) {
      void runAIDiscovery(query, filters);
    } else {
      void loadCatalogue(query, filters, page);
    }
  };

  const handleBookCreated = (created: Book) => {
    setStatusBanner(`Added "${created.title}" to the NexusLib catalogue.`);
    if (mode === "ai" && discovery && query.trim().length > 0) {
      void runAIDiscovery(query, filters);
    } else {
      void loadCatalogue(query, filters, 1);
    }
  };

  const handleAuthSuccess = (signedInUser: UserProfile) => {
    setStatusBanner(`Welcome back, ${signedInUser.name}.`);
    if (signedInUser.role === "ADMIN") {
      setActiveView("admin");
    } else {
      setActiveView("discover");
    }
  };

  const handleLogout = async () => {
    await logout();
    setStatusBanner("You have been signed out.");
    setActiveView("discover");
  };

  const showingDiscovery = discovery !== null;
  const visibleCount = showingDiscovery
    ? discovery.recommendedBooks.length
    : books.length;
  const totalCount = showingDiscovery
    ? discovery.totalResults
    : (pagination?.total ?? books.length);

  return (
    <div className="app-shell">
      <header className="top-nav">
        <div className="top-nav-inner">
          <button
            type="button"
            className="brand brand-btn"
            onClick={() => {
              if (activeView !== "discover") {
                navigateToView("discover");
                refreshActiveCatalogue();
              }
            }}
          >
            <div className="brand-mark" aria-hidden="true">
              <BookOpenIcon className="icon-md" />
            </div>
            <div>
              <span className="brand-name">NexusLib</span>
              <span className="brand-tagline">Intelligent Smart Library</span>
            </div>
          </button>

          <nav className="nav-links" aria-label="Primary navigation">
            <button
              type="button"
              className={`nav-link-btn ${activeView === "discover" ? "active" : ""}`}
              onClick={() => {
                if (activeView !== "discover") {
                  navigateToView("discover");
                  refreshActiveCatalogue();
                }
              }}
            >
              <BookOpenIcon className="icon-xs" />
              <span>Discover</span>
            </button>

            {user && (
              <>
                <button
                  type="button"
                  className={`nav-link-btn ${activeView === "scan" ? "active" : ""}`}
                  onClick={() => navigateToView("scan")}
                >
                  <QrCodeIcon className="icon-xs" />
                  <span>QR Scan</span>
                </button>

                <button
                  type="button"
                  className={`nav-link-btn ${activeView === "loans" ? "active" : ""}`}
                  onClick={() => navigateToView("loans")}
                >
                  <ClockIcon className="icon-xs" />
                  <span>My Loans ({activeLoansCount})</span>
                </button>

                {user.role === "ADMIN" && (
                  <button
                    type="button"
                    className={`nav-link-btn ${activeView === "admin" ? "active" : ""}`}
                    onClick={() => navigateToView("admin")}
                  >
                    <ShieldIcon className="icon-xs" />
                    <span>Admin</span>
                  </button>
                )}
              </>
            )}
          </nav>

          <div className="nav-actions">
            <span
              className={`health-indicator ${
                backendHealthy === true
                  ? "healthy"
                  : backendHealthy === false
                    ? "offline"
                    : ""
              }`}
              title="Backend API status"
            >
              <span className="health-dot" aria-hidden="true" />
              <span>
                {backendHealthy === true
                  ? "API Connected"
                  : backendHealthy === false
                    ? "API Offline"
                    : "Connecting..."}
              </span>
            </span>

            {user?.role === "ADMIN" && (
              <button
                type="button"
                className="add-book-nav-btn"
                onClick={() => setIsAddModalOpen(true)}
              >
                <PlusIcon className="icon-xs" />
                <span>Add Book</span>
              </button>
            )}

            {user ? (
              <div className="user-session-group">
                <span className="user-pill" title={user.email}>
                  <UserIcon className="icon-xs" />
                  <span>
                    {user.name.split(" ")[0]} · {user.role}
                  </span>
                </span>
                <button
                  type="button"
                  className="secondary-btn btn-sm"
                  onClick={() => void handleLogout()}
                  aria-label="Sign out"
                >
                  <LogOutIcon className="icon-xs" />
                  <span>Logout</span>
                </button>
              </div>
            ) : (
              <div className="auth-nav-btns">
                <button
                  type="button"
                  className="secondary-btn btn-sm"
                  onClick={() => navigateToView("login")}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  className="primary-btn btn-sm"
                  onClick={() => navigateToView("register")}
                >
                  Register
                </button>
              </div>
            )}

            <button
              type="button"
              className={`beyond-books-nav-btn ${
                activeView === "beyondBooks" ? "active" : ""
              }`}
              onClick={() => navigateToView("beyondBooks")}
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const x = Math.round(((e.clientX - rect.left) / rect.width) * 100);
                const y = Math.round(((e.clientY - rect.top) / rect.height) * 100);
                e.currentTarget.style.setProperty("--bb-mx", `${x}%`);
                e.currentTarget.style.setProperty("--bb-my", `${y}%`);
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.removeProperty("--bb-mx");
                e.currentTarget.style.removeProperty("--bb-my");
              }}
              aria-current={activeView === "beyondBooks" ? "page" : undefined}
              title="Beyond Books — Educational Equipment & Resources"
            >
              <LayersIcon className="icon-xs bb-btn-icon" />
              <span>Beyond Books</span>
            </button>
          </div>
        </div>
      </header>

      <main className="main-content">
        {statusBanner && (
          <div className="success-banner" role="status">
            <span>{statusBanner}</span>
            <button
              type="button"
              className="banner-dismiss"
              onClick={() => setStatusBanner(null)}
            >
              Dismiss
            </button>
          </div>
        )}

        {activeView === "login" && (
          <LoginView
            onSuccess={handleAuthSuccess}
            onSwitchMode={() => navigateToView("register")}
            onCancel={() => navigateToView("discover")}
          />
        )}

        {activeView === "register" && (
          <RegisterView
            onSuccess={handleAuthSuccess}
            onSwitchMode={() => navigateToView("login")}
            onCancel={() => navigateToView("discover")}
          />
        )}

        {activeView === "beyondBooks" && (
          <BeyondBooksView
            onBackToDiscover={() => navigateToView("discover")}
            onRequireLogin={() => navigateToView("login")}
            onRequireRegister={() => navigateToView("register")}
            requestedTab={requestedBeyondBooksTab}
          />
        )}

        {activeView === "locator" && (
          <SmartBookLocatorView
            request={locatorRequest}
            refreshToken={analyticsRefreshToken}
            onBackToDiscover={() => navigateToView("discover")}
            onOpenBookDetails={(book, copyId) =>
              setSelectedBook({ book, highlightedCopyId: copyId ?? null })
            }
            onOpenAddBook={
              user?.role === "ADMIN" ? () => setIsAddModalOpen(true) : undefined
            }
            onCatalogueChanged={refreshActiveCatalogue}
          />
        )}

        {activeView === "scan" && (
          <section className="dashboard-section" aria-label="QR Code Circulation">
            {!user ? (
              <div className="state-card">
                <QrCodeIcon className="icon-lg" />
                <h3>Sign in required for QR borrowing &amp; returns</h3>
                <p>
                  Please sign in with your Student, Faculty, or Admin account to scan book QR codes.
                </p>
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => setActiveView("login")}
                >
                  Sign In
                </button>
              </div>
            ) : (
              <>
                <div className="dashboard-hero">
                  <div>
                    <span className="badge badge-category">QR CIRCULATION</span>
                    <h2>Borrow or Return via QR Code</h2>
                    <p className="dashboard-sub">
                      Scan a physical book&apos;s QR code to borrow an available copy or return an active loan.
                    </p>
                  </div>
                </div>
                <QRScannerPanel onTransactionComplete={refreshActiveCatalogue} />
              </>
            )}
          </section>
        )}

        {activeView === "loans" && (
          <>
            {!user ? (
              <div className="state-card">
                <ClockIcon className="icon-lg" />
                <h3>Sign in to view your loans</h3>
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => setActiveView("login")}
                >
                  Sign In
                </button>
              </div>
            ) : (
              <LoansView
                onOpenScanner={() => navigateToView("scan")}
                requestedTab={requestedLoansTab}
              />
            )}
          </>
        )}

        {activeView === "admin" && (
          <>
            {user?.role !== "ADMIN" ? (
              <div className="state-card error-state" role="alert">
                <ShieldIcon className="icon-lg" />
                <h3>Administrator Access Required</h3>
                <p>
                  This dashboard is restricted to authorized Library Admin accounts.
                </p>
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => navigateToView("discover")}
                >
                  Return to Discovery
                </button>
              </div>
            ) : (
              <AdminDashboard
                onOpenAddBook={() => setIsAddModalOpen(true)}
                onCatalogueChanged={refreshActiveCatalogue}
                requestedTab={requestedAdminTab}
                analyticsRefreshToken={analyticsRefreshToken}
                onOpenBookDetails={(book) => setSelectedBook({ book })}
                onAskNexora={(text) =>
                  setNexoraPrompt({ text, seq: ++promptSeqRef.current })
                }
              />
            )}
          </>
        )}

        {activeView === "discover" && (
          <>
            <SearchHero
              query={query}
              mode={mode}
              isLoading={isLoading}
              onQueryChange={setQuery}
              onModeChange={handleModeChange}
              onSearch={handleSearch}
              onClear={handleClearSearch}
            />

            <FilterBar
              filters={filters}
              facets={facets}
              disabled={isLoading}
              onChange={handleFiltersChange}
              onReset={handleResetFilters}
            />

            {showingDiscovery && !isLoading && !error && (
              <AIInterpretationPanel discovery={discovery} />
            )}

            <section className="results-section" aria-label="Book results">
              <div className="results-header">
                <div>
                  <h2 className="results-heading">
                    {showingDiscovery
                      ? "Recommended Books"
                      : query.trim().length > 0
                        ? "Catalogue Search Results"
                        : "Library Catalogue"}
                  </h2>
                  {!isLoading && !error && (
                    <p className="results-count">
                      {totalCount === 0
                        ? "No matching books found"
                        : showingDiscovery
                          ? `Showing ${visibleCount} ranked recommendation${visibleCount === 1 ? "" : "s"}`
                          : `Showing ${visibleCount} of ${totalCount} book${totalCount === 1 ? "" : "s"}`}
                    </p>
                  )}
                </div>

                <div className="results-header-actions">
                  <button
                    type="button"
                    className="secondary-btn btn-sm"
                    onClick={() => {
                      setLocatorRequest({
                        tab: "shelf",
                        category: filters.category || undefined,
                        seq: ++navSeqRef.current,
                      });
                      navigateToView("locator");
                    }}
                  >
                    <BookshelfIcon className="icon-xs" />
                    <span>Digital Library Shelf</span>
                  </button>
                </div>
              </div>

              {isLoading ? (
                <BookSkeletonGrid count={6} />
              ) : error ? (
                <div className="state-card error-state" role="alert">
                  <AlertIcon className="icon-lg" />
                  <h3>Could not retrieve library records</h3>
                  <p>{error}</p>
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={handleRetry}
                  >
                    <RefreshIcon className="icon-xs" />
                    <span>Retry</span>
                  </button>
                </div>
              ) : visibleCount === 0 ? (
                <div className="state-card empty-state">
                  <BookOpenIcon className="icon-lg" />
                  <h3>No matching books in the catalogue</h3>
                  <p>
                    Try broadening your keywords, clearing active filters, or switching between AI Discovery and Catalogue Search.
                  </p>
                  <div className="empty-actions">
                    {query.trim().length > 0 && (
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={handleClearSearch}
                      >
                        Clear search
                      </button>
                    )}
                    <button
                      type="button"
                      className="primary-btn"
                      onClick={handleResetFilters}
                    >
                      Reset filters
                    </button>
                  </div>
                </div>
              ) : showingDiscovery ? (
                <div className="books-grid">
                  {discovery.recommendedBooks.map((item) => (
                    <BookCard
                      key={item.book.id}
                      book={item.book}
                      availability={item.availability}
                      relevanceReason={item.relevanceReason}
                      relevanceScore={item.relevanceScore}
                      onViewDetails={(book, reason) =>
                        setSelectedBook({
                          book: {
                            ...book,
                            availability: book.availability ?? item.availability,
                          },
                          relevanceReason: reason,
                        })
                      }
                      onLocateBook={(b) => {
                        setLocatorRequest({
                          tab: "locator",
                          bookId: b.id,
                          seq: ++navSeqRef.current,
                        });
                        navigateToView("locator");
                      }}
                    />
                  ))}
                </div>
              ) : (
                <>
                  <div className="books-grid">
                    {books.map((book) => (
                      <BookCard
                        key={book.id}
                        book={book}
                        relevanceScore={book.relevanceScore}
                        onViewDetails={(b) => setSelectedBook({ book: b })}
                        onLocateBook={(b) => {
                          setLocatorRequest({
                            tab: "locator",
                            bookId: b.id,
                            seq: ++navSeqRef.current,
                          });
                          navigateToView("locator");
                        }}
                      />
                    ))}
                  </div>

                  {pagination && pagination.totalPages > 1 && (
                    <nav className="pagination" aria-label="Catalogue pagination">
                      <button
                        type="button"
                        className="secondary-btn"
                        disabled={!pagination.hasPreviousPage}
                        onClick={() => handlePageChange(pagination.page - 1)}
                      >
                        Previous
                      </button>
                      <span className="pagination-info">
                        Page {pagination.page} of {pagination.totalPages}
                      </span>
                      <button
                        type="button"
                        className="secondary-btn"
                        disabled={!pagination.hasNextPage}
                        onClick={() => handlePageChange(pagination.page + 1)}
                      >
                        Next
                      </button>
                    </nav>
                  )}
                </>
              )}
            </section>

            <DiscoverInsightsSection
              refreshToken={analyticsRefreshToken}
              onSelectBook={(book) => setSelectedBook({ book })}
            />
          </>
        )}
      </main>

      <footer className="app-footer">
        <p>
          NexusLib Intelligent Library Platform &middot; AI query understanding via Groq &middot; Verified catalogue stored in PostgreSQL
        </p>
      </footer>

      <BookDetailModal
        book={selectedBook?.book ?? null}
        relevanceReason={selectedBook?.relevanceReason}
        highlightedCopyId={selectedBook?.highlightedCopyId}
        onClose={handleCloseBookDetail}
        onFindBook={(b, copyId) => {
          handleCloseBookDetail();
          setLocatorRequest({
            tab: "locator",
            bookId: b.id,
            copyId: copyId ?? null,
            seq: ++navSeqRef.current,
          });
          navigateToView("locator");
        }}
      />

      <AddBookModal
        open={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onBookCreated={handleBookCreated}
      />

      <NexoraAssistant
        onOpenBookDetails={(book) => setSelectedBook({ book })}
        onDataChanged={refreshActiveCatalogue}
        onApplyFilterPatch={handleApplyNexoraFilterPatch}
        onNavigate={handleNexoraNavigate}
        externalPrompt={nexoraPrompt}
      />
    </div>
  );
}

export default App;
