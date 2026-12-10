import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  addBeyondBooksCopies,
  ApiClientError,
  approveBeyondBooksTransaction,
  borrowBeyondBooksResource,
  cancelBeyondBooksRequest,
  createBeyondBooksCategory,
  createBeyondBooksResource,
  fetchBeyondBooksAdminAnalytics,
  fetchBeyondBooksAdminCopies,
  fetchBeyondBooksAdminTransactions,
  fetchBeyondBooksCategories,
  fetchBeyondBooksResourceDetails,
  fetchBeyondBooksResources,
  fetchMyBeyondBooksTransactions,
  issueBeyondBooksTransaction,
  rejectBeyondBooksTransaction,
  returnBeyondBooksTransaction,
  updateBeyondBooksAdminCopy,
  updateBeyondBooksResource,
  updateBeyondBooksTransactionFinancials,
} from "../api/booksApi";
import { useAuth } from "../context/AuthContext";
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
import type { UserRole } from "../types/library";
import {
  DonutChart,
  HorizontalBarChart,
  LineTrendChart,
} from "./AnalyticsCharts";
import {
  AlertIcon,
  ArrowLeftIcon,
  CheckIcon,
  ClockIcon,
  CloseIcon,
  LayersIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  ShieldIcon,
} from "./Icons";

interface BeyondBooksViewProps {
  onBackToDiscover: () => void;
  onRequireLogin: () => void;
  onRequireRegister: () => void;
  requestedTab?: { tab: BeyondBooksTab; seq: number } | null;
}

export type BeyondBooksTab =
  | "catalogue"
  | "my_resources"
  | "admin_resources"
  | "admin_copies"
  | "admin_transactions"
  | "admin_analytics";

function formatDurationHours(hours: number): string {
  if (hours >= 24 && hours % 24 === 0) {
    const days = hours / 24;
    return `${days} day${days === 1 ? "" : "s"}`;
  }
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

function getTxBadgeClass(status: string): string {
  if (status === "OVERDUE" || status === "REJECTED") return "avail-unavailable";
  if (status === "DUE_SOON" || status === "REQUESTED" || status === "APPROVED") {
    return "avail-limited";
  }
  if (status === "RETURNED" || status === "ISSUED") return "avail-available";
  return "badge-level-subtle";
}

function getCopyBadgeClass(status: ResourceCopyStatus): string {
  if (status === "AVAILABLE") return "avail-available";
  if (status === "BORROWED" || status === "MAINTENANCE") return "avail-limited";
  return "avail-unavailable";
}

export function BeyondBooksView({
  onBackToDiscover,
  onRequireLogin,
  onRequireRegister,
  requestedTab,
}: BeyondBooksViewProps) {
  const { user } = useAuth();
  const isAdmin = user?.role === "ADMIN";

  const [tab, setTab] = useState<BeyondBooksTab>(requestedTab?.tab ?? "catalogue");

  useEffect(() => {
    if (requestedTab) {
      setTab(requestedTab.tab);
    }
  }, [requestedTab]);
  const [categories, setCategories] = useState<ResourceCategory[]>([]);
  const [resources, setResources] = useState<ResourceItem[]>([]);
  const [loadingCatalogue, setLoadingCatalogue] = useState(true);

  // Filters (strictly isolated from book catalogue filters)
  const [searchQ, setSearchQ] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [freeFilter, setFreeFilter] = useState<"all" | "free" | "chargeable">("all");
  const [depositFilter, setDepositFilter] = useState<"all" | "yes" | "no">("all");

  // Detail & Borrow modal
  const [selectedDetail, setSelectedDetail] = useState<{
    resource: ResourceItem;
    copies: ResourceCopyPublic[];
  } | null>(null);
  const [preferredCopyId, setPreferredCopyId] = useState("");
  const [borrowNotes, setBorrowNotes] = useState("");
  const [borrowBusy, setBorrowBusy] = useState(false);

  // Borrower "My Borrowed Resources"
  const [myTransactions, setMyTransactions] = useState<ResourceTransaction[]>([]);
  const [loadingMyTx, setLoadingMyTx] = useState(false);

  // Admin state
  const [adminCopies, setAdminCopies] = useState<ResourceCopyAdmin[]>([]);
  const [adminTransactions, setAdminTransactions] = useState<ResourceTransaction[]>([]);
  const [adminAnalytics, setAdminAnalytics] = useState<BeyondBooksAnalytics | null>(
    null
  );
  const [txStatusFilter, setTxStatusFilter] = useState("");
  const [txRoleFilter, setTxRoleFilter] = useState("");
  const [txSearch, setTxSearch] = useState("");
  const [whoBorrowedOnly, setWhoBorrowedOnly] = useState(false);
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [copyResourceFilter, setCopyResourceFilter] = useState("");

  // Admin Category & Resource Form
  const [newCatName, setNewCatName] = useState("");
  const [newCatDesc, setNewCatDesc] = useState("");
  const [editingResourceId, setEditingResourceId] = useState<string | null>(null);
  const [resName, setResName] = useState("");
  const [resCatId, setResCatId] = useState("");
  const [resDesc, setResDesc] = useState("");
  const [resImageUrl, setResImageUrl] = useState("");
  const [resIsFree, setResIsFree] = useState(true);
  const [resFee, setResFee] = useState("0");
  const [resDepositReq, setResDepositReq] = useState(false);
  const [resDepositAmt, setResDepositAmt] = useState("0");
  const [resLatePenalty, setResLatePenalty] = useState("0");
  const [resDamageCharge, setResDamageCharge] = useState("0");
  const [resLostCost, setResLostCost] = useState("0");
  const [resDurationHours, setResDurationHours] = useState("24");
  const [resRequiresApproval, setResRequiresApproval] = useState(false);
  const [resEligibleStudent, setResEligibleStudent] = useState(true);
  const [resEligibleFaculty, setResEligibleFaculty] = useState(true);
  const [resInitialCopies, setResInitialCopies] = useState("2");

  // Add Copies Form
  const [addCopyResourceId, setAddCopyResourceId] = useState("");
  const [addCopyQty, setAddCopyQty] = useState("1");
  const [addCopyCondition, setAddCopyCondition] = useState("Good");

  // Admin Return Modal state
  const [returnModalTx, setReturnModalTx] = useState<ResourceTransaction | null>(null);
  const [returnConditionText, setReturnConditionText] = useState("Good");
  const [returnCopyStatus, setReturnCopyStatus] =
    useState<ResourceCopyStatus>("AVAILABLE");
  const [returnNotes, setReturnNotes] = useState("");

  // Admin Financials Modal state
  const [finModalTx, setFinModalTx] = useState<ResourceTransaction | null>(null);
  const [finDepositStatus, setFinDepositStatus] =
    useState<ResourceDepositStatus>("NOT_REQUIRED");
  const [finPenaltyAmt, setFinPenaltyAmt] = useState("0");
  const [finDamageAmt, setFinDamageAmt] = useState("0");
  const [finChargeStatus, setFinChargeStatus] =
    useState<ResourceChargeStatus>("NOT_APPLICABLE");
  const [finNotes, setFinNotes] = useState("");

  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadCatalogue = useCallback(async () => {
    setLoadingCatalogue(true);
    setError(null);
    try {
      const [catRes, resRes] = await Promise.all([
        fetchBeyondBooksCategories(),
        fetchBeyondBooksResources({
          q: searchQ,
          categoryId: categoryFilter,
          availableOnly,
          freeOnly: freeFilter,
          depositRequired: depositFilter,
          includeArchived: isAdmin && tab === "admin_resources",
        }),
      ]);
      setCategories(catRes.categories);
      setResources(resRes.resources);
      if (!resCatId && catRes.categories[0]) {
        setResCatId(catRes.categories[0].id);
      }
      if (!addCopyResourceId && resRes.resources[0]) {
        setAddCopyResourceId(resRes.resources[0].id);
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Unable to load Beyond Books resources."
      );
    } finally {
      setLoadingCatalogue(false);
    }
  }, [
    addCopyResourceId,
    availableOnly,
    categoryFilter,
    depositFilter,
    freeFilter,
    isAdmin,
    resCatId,
    searchQ,
    tab,
  ]);

  const loadMyTransactions = useCallback(async () => {
    if (!user) {
      setMyTransactions([]);
      return;
    }
    setLoadingMyTx(true);
    try {
      const res = await fetchMyBeyondBooksTransactions();
      setMyTransactions(res.transactions);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not load your Beyond Books borrowings."
      );
    } finally {
      setLoadingMyTx(false);
    }
  }, [user]);

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const [copiesRes, txRes, anaRes] = await Promise.all([
        fetchBeyondBooksAdminCopies(copyResourceFilter || undefined),
        fetchBeyondBooksAdminTransactions({
          status: txStatusFilter || undefined,
          role: txRoleFilter || undefined,
          q: txSearch || undefined,
          activeOnly: whoBorrowedOnly,
          overdueOnly,
        }),
        fetchBeyondBooksAdminAnalytics(),
      ]);
      setAdminCopies(copiesRes.copies);
      setAdminTransactions(txRes.transactions);
      setAdminAnalytics(anaRes);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to load Beyond Books Admin data."
      );
    }
  }, [
    copyResourceFilter,
    isAdmin,
    overdueOnly,
    txRoleFilter,
    txSearch,
    txStatusFilter,
    whoBorrowedOnly,
  ]);

  useEffect(() => {
    void loadCatalogue();
  }, [loadCatalogue]);

  useEffect(() => {
    if (user && tab === "my_resources") {
      void loadMyTransactions();
    }
  }, [loadMyTransactions, tab, user]);

  useEffect(() => {
    if (
      isAdmin &&
      (tab === "admin_copies" ||
        tab === "admin_transactions" ||
        tab === "admin_analytics" ||
        tab === "admin_resources")
    ) {
      void loadAdminData();
    }
  }, [isAdmin, loadAdminData, tab]);

  const openResourceDetails = async (resourceId: string) => {
    setError(null);
    try {
      const detail = await fetchBeyondBooksResourceDetails(resourceId);
      setSelectedDetail(detail);
      setPreferredCopyId("");
      setBorrowNotes("");
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not load resource details."
      );
    }
  };

  const handleBorrowConfirm = async () => {
    if (!selectedDetail || !user) return;
    setBorrowBusy(true);
    setError(null);
    setBanner(null);
    try {
      const res = await borrowBeyondBooksResource(selectedDetail.resource.id, {
        ...(preferredCopyId ? { preferredCopyId } : {}),
        ...(borrowNotes.trim() ? { notes: borrowNotes.trim() } : {}),
      });
      setBanner(
        res.transaction.status === "ISSUED"
          ? `Successfully borrowed "${selectedDetail.resource.name}" (${res.transaction.copy?.copyCode ?? ""}). Due ${new Date(res.transaction.dueAt!).toLocaleString()}.`
          : `Borrow request submitted for "${selectedDetail.resource.name}". Status: REQUESTED.`
      );
      setSelectedDetail(null);
      await loadCatalogue();
      await loadMyTransactions();
      if (isAdmin) await loadAdminData();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not complete resource borrowing."
      );
    } finally {
      setBorrowBusy(false);
    }
  };

  const handleCancelRequest = async (txId: string) => {
    setError(null);
    setBanner(null);
    try {
      await cancelBeyondBooksRequest(txId);
      setBanner("Resource borrowing request cancelled.");
      await loadMyTransactions();
      await loadCatalogue();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to cancel request.");
    }
  };

  const handleCreateCategory = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBanner(null);
    try {
      await createBeyondBooksCategory({
        name: newCatName.trim(),
        description: newCatDesc.trim() || undefined,
      });
      setBanner(`Added category "${newCatName.trim()}".`);
      setNewCatName("");
      setNewCatDesc("");
      await loadCatalogue();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to add category.");
    }
  };

  const resetResourceForm = () => {
    setEditingResourceId(null);
    setResName("");
    setResDesc("");
    setResImageUrl("");
    setResIsFree(true);
    setResFee("0");
    setResDepositReq(false);
    setResDepositAmt("0");
    setResLatePenalty("0");
    setResDamageCharge("0");
    setResLostCost("0");
    setResDurationHours("24");
    setResRequiresApproval(false);
    setResEligibleStudent(true);
    setResEligibleFaculty(true);
    setResInitialCopies("2");
  };

  const startEditResource = (r: ResourceItem) => {
    setEditingResourceId(r.id);
    setResName(r.name);
    setResCatId(r.categoryId);
    setResDesc(r.description);
    setResImageUrl(r.imageUrl ?? "");
    setResIsFree(r.isFree);
    setResFee(String(r.borrowingFee));
    setResDepositReq(r.depositRequired);
    setResDepositAmt(String(r.refundableDeposit));
    setResLatePenalty(String(r.latePenaltyPerHour));
    setResDamageCharge(String(r.damageCharge));
    setResLostCost(String(r.lostReplacementCost));
    setResDurationHours(String(r.durationHours));
    setResRequiresApproval(r.requiresApproval);
    setResEligibleStudent(r.eligibleRoles.includes("STUDENT"));
    setResEligibleFaculty(r.eligibleRoles.includes("FACULTY"));
  };

  const handleImageUpload = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 180 * 1024) {
      setError("Selected image must be smaller than 180 KB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setResImageUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveResource = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBanner(null);

    const eligibleRoles: UserRole[] = ["ADMIN"];
    if (resEligibleStudent) eligibleRoles.push("STUDENT");
    if (resEligibleFaculty) eligibleRoles.push("FACULTY");

    const payload = {
      name: resName.trim(),
      categoryId: resCatId,
      description: resDesc.trim(),
      imageUrl: resImageUrl.trim() || null,
      isFree: resIsFree,
      borrowingFee: resIsFree ? 0 : Number(resFee) || 0,
      depositRequired: resDepositReq,
      refundableDeposit: resDepositReq ? Number(resDepositAmt) || 0 : 0,
      latePenaltyPerHour: Number(resLatePenalty) || 0,
      damageCharge: Number(resDamageCharge) || 0,
      lostReplacementCost: Number(resLostCost) || 0,
      durationHours: Number(resDurationHours) || 24,
      requiresApproval: resRequiresApproval,
      eligibleRoles,
      ...(editingResourceId
        ? {}
        : { initialCopiesCount: Number(resInitialCopies) || 1 }),
    };

    try {
      if (editingResourceId) {
        await updateBeyondBooksResource(editingResourceId, payload);
        setBanner(`Updated resource "${resName.trim()}".`);
      } else {
        await createBeyondBooksResource(payload);
        setBanner(`Created new resource "${resName.trim()}".`);
      }
      resetResourceForm();
      await loadCatalogue();
      await loadAdminData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save resource.");
    }
  };

  const handleToggleArchive = async (r: ResourceItem) => {
    try {
      await updateBeyondBooksResource(r.id, { isArchived: !r.isArchived });
      setBanner(`${r.name} ${r.isArchived ? "restored" : "archived"}.`);
      await loadCatalogue();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not update archive status.");
    }
  };

  const handleAddCopies = async (e: FormEvent) => {
    e.preventDefault();
    if (!addCopyResourceId) return;
    setError(null);
    try {
      const res = await addBeyondBooksCopies(addCopyResourceId, {
        quantity: Number(addCopyQty) || 1,
        condition: addCopyCondition.trim() || "Good",
      });
      setBanner(`Added ${res.copies.length} copy/copies. Total: ${res.counts.totalQuantity}.`);
      await loadCatalogue();
      await loadAdminData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to add copies.");
    }
  };

  const handleCopyStatusChange = async (
    copyId: string,
    status: ResourceCopyStatus
  ) => {
    setError(null);
    try {
      await updateBeyondBooksAdminCopy(copyId, { status });
      setBanner(`Updated copy status to ${status}.`);
      await loadCatalogue();
      await loadAdminData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update copy.");
    }
  };

  const handleAdminReturnSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!returnModalTx) return;
    setError(null);
    try {
      await returnBeyondBooksTransaction(returnModalTx.id, {
        returnCondition: returnConditionText.trim() || "Good",
        copyStatusAfterReturn: returnCopyStatus,
        notes: returnNotes.trim() || undefined,
      });
      setBanner(`Recorded return for "${returnModalTx.resource.name}".`);
      setReturnModalTx(null);
      await loadCatalogue();
      await loadAdminData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to record return.");
    }
  };

  const handleFinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!finModalTx) return;
    setError(null);
    try {
      await updateBeyondBooksTransactionFinancials(finModalTx.id, {
        depositStatus: finDepositStatus,
        penaltyAmount: Number(finPenaltyAmt) || 0,
        damageAmount: Number(finDamageAmt) || 0,
        chargeStatus: finChargeStatus,
        notes: finNotes.trim() || undefined,
      });
      setBanner(`Updated deposit/charge ledger for "${finModalTx.resource.name}".`);
      setFinModalTx(null);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update financials.");
    }
  };

  return (
    <section
      className="beyond-books-page"
      aria-label="Beyond Books — Educational Equipment & Resources"
    >
      <div className="beyond-books-hero">
        <div>
          <div className="bb-hero-top-row">
            <button
              type="button"
              className="secondary-btn btn-sm bb-back-btn"
              onClick={onBackToDiscover}
            >
              <ArrowLeftIcon className="icon-xs" />
              <span>Back to Discover</span>
            </button>
            <div className="hero-eyebrow bb-eyebrow">
              <LayersIcon className="icon-xs" />
              <span>INDEPENDENT RESOURCE &amp; EQUIPMENT CIRCULATION</span>
            </div>
          </div>
          <h1>Beyond Books – Explore More. Borrow More. Learn More.</h1>
          <p className="hero-subtitle">
            Access educational equipment and resources beyond traditional books.
          </p>
        </div>

        <button
          type="button"
          className="secondary-btn btn-sm"
          onClick={() => {
            void loadCatalogue();
            if (user && tab === "my_resources") void loadMyTransactions();
            if (isAdmin) void loadAdminData();
          }}
        >
          <RefreshIcon className="icon-xs" />
          <span>Refresh</span>
        </button>
      </div>

      <div className="tab-row" role="tablist" aria-label="Beyond Books sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "catalogue"}
          className={`mode-pill ${tab === "catalogue" ? "active" : ""}`}
          onClick={() => setTab("catalogue")}
        >
          Resource Catalogue
        </button>

        {user && (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "my_resources"}
            className={`mode-pill ${tab === "my_resources" ? "active" : ""}`}
            onClick={() => setTab("my_resources")}
          >
            <ClockIcon className="icon-xs" />
            <span>My Borrowed Resources</span>
          </button>
        )}

        {isAdmin && (
          <>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "admin_resources"}
              className={`mode-pill ${tab === "admin_resources" ? "active" : ""}`}
              onClick={() => setTab("admin_resources")}
            >
              <ShieldIcon className="icon-xs" />
              <span>Manage Resources</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "admin_copies"}
              className={`mode-pill ${tab === "admin_copies" ? "active" : ""}`}
              onClick={() => setTab("admin_copies")}
            >
              Physical Copies
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "admin_transactions"}
              className={`mode-pill ${tab === "admin_transactions" ? "active" : ""}`}
              onClick={() => setTab("admin_transactions")}
            >
              Resource Transactions &amp; Who Borrowed What
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "admin_analytics"}
              className={`mode-pill ${tab === "admin_analytics" ? "active" : ""}`}
              onClick={() => setTab("admin_analytics")}
            >
              Resource Analytics
            </button>
          </>
        )}
      </div>

      {banner && (
        <div className="success-banner" role="status">
          <span>{banner}</span>
          <button
            type="button"
            className="banner-dismiss"
            onClick={() => setBanner(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="form-error-banner" role="alert">
          <AlertIcon className="icon-xs" />
          <span>{error}</span>
          <button type="button" className="link-btn" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* ==================== TAB 1: RESOURCE CATALOGUE ==================== */}
      {tab === "catalogue" && (
        <div className="bb-section-stack">
          <div
            className="filter-bar bb-filter-card"
            aria-label="Resource search and filters"
          >
            <div className="bb-search-section">
              <label htmlFor="bb-search-input" className="bb-field-heading">
                Search Resources
              </label>
              <div className="bb-search-input-wrap">
                <SearchIcon className="icon-xs" />
                <input
                  id="bb-search-input"
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Search equipment by name, category or keyword..."
                />
              </div>
            </div>

            <div className="bb-filters-header">
              <span className="bb-field-heading">Filters</span>
              <button
                type="button"
                className="secondary-btn btn-sm"
                onClick={() => {
                  setSearchQ("");
                  setCategoryFilter("");
                  setFreeFilter("all");
                  setDepositFilter("all");
                  setAvailableOnly(false);
                }}
              >
                <RefreshIcon className="icon-xs" />
                <span>Refilter</span>
              </button>
            </div>

            <div className="bb-filters-grid">
              <label className="bb-filter-cell" htmlFor="bb-cat-select">
                <span>Category</span>
                <select
                  id="bb-cat-select"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                >
                  <option value="">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.resourceCount})
                    </option>
                  ))}
                </select>
              </label>

              <label className="bb-filter-cell" htmlFor="bb-free-select">
                <span>Borrowing Policy</span>
                <select
                  id="bb-free-select"
                  value={freeFilter}
                  onChange={(e) =>
                    setFreeFilter(e.target.value as "all" | "free" | "chargeable")
                  }
                >
                  <option value="all">Free &amp; Chargeable</option>
                  <option value="free">Free Borrowing</option>
                  <option value="chargeable">Chargeable Only</option>
                </select>
              </label>

              <label className="bb-filter-cell" htmlFor="bb-deposit-select">
                <span>Deposit Policy</span>
                <select
                  id="bb-deposit-select"
                  value={depositFilter}
                  onChange={(e) =>
                    setDepositFilter(e.target.value as "all" | "yes" | "no")
                  }
                >
                  <option value="all">Any Deposit Policy</option>
                  <option value="no">No Deposit Required</option>
                  <option value="yes">Deposit Required</option>
                </select>
              </label>

              <div className="bb-filter-cell">
                <span>Availability</span>
                <label className="bb-checkbox-cell">
                  <input
                    type="checkbox"
                    checked={availableOnly}
                    onChange={(e) => setAvailableOnly(e.target.checked)}
                  />
                  <span>Available Only</span>
                </label>
              </div>
            </div>
          </div>

          {loadingCatalogue ? (
            <div className="state-card">Loading Beyond Books equipment...</div>
          ) : resources.length === 0 ? (
            <div className="state-card empty-state">
              <LayersIcon className="icon-lg" />
              <h3>No matching equipment or resources found</h3>
              <p>Try clearing your resource filters or search keywords.</p>
            </div>
          ) : (
            <div className="bb-resources-grid">
              {resources.map((res) => (
                <article key={res.id} className="book-card bb-resource-card">
                  <div className="bb-card-media">
                    {res.imageUrl ? (
                      <img src={res.imageUrl} alt={res.name} />
                    ) : (
                      <div className="bb-media-fallback">
                        <LayersIcon className="icon-lg" />
                      </div>
                    )}
                    <span
                      className={`availability-pill bb-avail-badge ${
                        res.availableQuantity > 0
                          ? "avail-available"
                          : "avail-unavailable"
                      }`}
                    >
                      {res.availableQuantity > 0
                        ? `${res.availableQuantity} of ${res.totalQuantity} Available`
                        : `0 of ${res.totalQuantity} Available`}
                    </span>
                  </div>

                  <div className="book-card-body">
                    <div className="book-badges">
                      <span className="badge badge-category">{res.categoryName}</span>
                      <span
                        className={`badge ${
                          res.isFree ? "badge-level-subtle" : "avail-limited"
                        }`}
                      >
                        {res.isFree ? "Free" : `Fee: ${res.borrowingFee}`}
                      </span>
                      {res.depositRequired && res.refundableDeposit > 0 && (
                        <span className="badge badge-level-subtle">
                          Deposit: {res.refundableDeposit} (Refundable)
                        </span>
                      )}
                    </div>

                    <h3 className="book-title">{res.name}</h3>
                    <p className="book-description">{res.description}</p>

                    <div className="bb-policy-meta">
                      <span>Max duration: {formatDurationHours(res.durationHours)}</span>
                      <span>
                        Eligible: {res.eligibleRoles.join(", ")}
                      </span>
                    </div>
                  </div>

                  <div className="book-card-footer">
                    <button
                      type="button"
                      className="secondary-btn btn-sm"
                      onClick={() => void openResourceDetails(res.id)}
                    >
                      View Details
                    </button>
                    <button
                      type="button"
                      className="primary-btn btn-sm"
                      disabled={res.availableQuantity === 0}
                      onClick={() => void openResourceDetails(res.id)}
                    >
                      {res.requiresApproval ? "Request Resource" : "Borrow Resource"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: MY BORROWED RESOURCES ==================== */}
      {tab === "my_resources" && user && (
        <div className="bb-section-stack">
          <div className="dashboard-hero">
            <div>
              <h2>My Borrowed Resources</h2>
              <p className="dashboard-sub">
                Your personal Beyond Books equipment loans, requests, due countdowns, and return history.
              </p>
            </div>
          </div>

          {loadingMyTx ? (
            <div className="state-card">Loading your Beyond Books transactions...</div>
          ) : myTransactions.length === 0 ? (
            <div className="state-card empty-state">
              <LayersIcon className="icon-lg" />
              <h3>No equipment borrowings yet</h3>
              <p>
                Explore the Resource Catalogue to borrow calculators, tripods, microphones, projectors, and more.
              </p>
              <button
                type="button"
                className="primary-btn"
                onClick={() => setTab("catalogue")}
              >
                Browse Resources
              </button>
            </div>
          ) : (
            <div className="loans-list">
              {myTransactions.map((tx) => (
                <article key={tx.id} className="loan-item-card bb-tx-card">
                  {tx.resource.imageUrl && (
                    <img
                      src={tx.resource.imageUrl}
                      alt={tx.resource.name}
                      className="bb-tx-thumb"
                    />
                  )}
                  <div className="loan-item-main">
                    <div className="book-badges">
                      <span className="badge badge-category">
                        {tx.resource.categoryName}
                      </span>
                      {tx.copy && (
                        <span className="badge badge-level-subtle">
                          Copy {tx.copy.copyCode}
                        </span>
                      )}
                      <span
                        className={`availability-pill ${getTxBadgeClass(
                          tx.computedStatus
                        )}`}
                      >
                        {tx.computedStatus.replace("_", " ")}
                      </span>
                    </div>

                    <h3>{tx.resource.name}</h3>

                    <div className="loan-dates-row">
                      {tx.issuedAt && (
                        <span>
                          Borrowed: {new Date(tx.issuedAt).toLocaleString()}
                        </span>
                      )}
                      {tx.dueAt && (
                        <span>
                          Due: <strong>{new Date(tx.dueAt).toLocaleString()}</strong>
                        </span>
                      )}
                      {tx.remainingLabel && (
                        <span className={tx.isOverdue ? "text-danger" : ""}>
                          <strong>{tx.remainingLabel}</strong>
                        </span>
                      )}
                      {tx.returnedAt && (
                        <span>
                          Returned: {new Date(tx.returnedAt).toLocaleString()}
                        </span>
                      )}
                    </div>

                    <div className="loan-dates-row">
                      <span>
                        Deposit:{" "}
                        {tx.depositAmount > 0
                          ? `${tx.depositAmount} (${tx.depositStatus})`
                          : "None"}
                      </span>
                      <span>
                        Charges:{" "}
                        {tx.borrowingFeeAmount + tx.penaltyAmount + tx.damageAmount > 0
                          ? `Fee ${tx.borrowingFeeAmount} · Penalty ${tx.penaltyAmount} · Damage ${tx.damageAmount} (${tx.chargeStatus})`
                          : "Free"}
                      </span>
                      {tx.returnCondition && (
                        <span>Return Condition: {tx.returnCondition}</span>
                      )}
                    </div>
                  </div>

                  {(tx.status === "REQUESTED" || tx.status === "APPROVED") && (
                    <button
                      type="button"
                      className="secondary-btn btn-sm"
                      onClick={() => void handleCancelRequest(tx.id)}
                    >
                      Cancel Request
                    </button>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 3: ADMIN MANAGE RESOURCES & POLICIES ==================== */}
      {tab === "admin_resources" && isAdmin && (
        <div className="bb-section-stack">
          <div className="bb-admin-forms-layout">
            <form
              className="admin-panel-card bb-admin-form"
              onSubmit={handleCreateCategory}
            >
              <h3>Add Resource Category</h3>
              <label className="bb-field-label">
                <span>Category Name</span>
                <input
                  type="text"
                  required
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="e.g. Robotics Kits"
                />
              </label>
              <label className="bb-field-label">
                <span>Description</span>
                <input
                  type="text"
                  value={newCatDesc}
                  onChange={(e) => setNewCatDesc(e.target.value)}
                  placeholder="Short description..."
                />
              </label>
              <button type="submit" className="secondary-btn bb-full-btn">
                <PlusIcon className="icon-xs" />
                <span>Add Category</span>
              </button>
            </form>

            <form
              className="admin-panel-card bb-admin-form"
              onSubmit={handleSaveResource}
            >
              <div className="analytics-card-head">
                <h3>
                  {editingResourceId
                    ? "Edit Resource & Policy"
                    : "Add New Beyond Books Resource"}
                </h3>
                {editingResourceId && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={resetResourceForm}
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              <div className="bb-form-group-box">
                <h4 className="bb-form-group-title">
                  Group 1 – Basic Resource Information
                </h4>
                <div className="bb-form-grid-2">
                  <label className="bb-field-label">
                    <span>Resource Name *</span>
                    <input
                      type="text"
                      required
                      value={resName}
                      onChange={(e) => setResName(e.target.value)}
                      placeholder="e.g. Studio Tripod"
                    />
                  </label>

                  <label className="bb-field-label">
                    <span>Category *</span>
                    <select
                      value={resCatId}
                      onChange={(e) => setResCatId(e.target.value)}
                      required
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="bb-field-label">
                  <span>Description *</span>
                  <textarea
                    rows={3}
                    required
                    value={resDesc}
                    onChange={(e) => setResDesc(e.target.value)}
                    placeholder="Usage details and accessories included..."
                  />
                </label>
              </div>

              <div className="bb-form-group-box">
                <h4 className="bb-form-group-title">Group 2 – Resource Image</h4>
                <div className="bb-form-grid-2">
                  <label className="bb-field-label">
                    <span>Image URL</span>
                    <input
                      type="text"
                      value={resImageUrl}
                      onChange={(e) => setResImageUrl(e.target.value)}
                      placeholder="https://... or upload below"
                    />
                  </label>
                  <label className="bb-field-label">
                    <span>Upload Image (&le; 180 KB)</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleImageUpload(e.target.files?.[0])}
                    />
                  </label>
                </div>
              </div>

              <div className="bb-form-group-box">
                <h4 className="bb-form-group-title">
                  Group 3 – Borrowing Duration and Physical Copies
                </h4>
                <div className="bb-form-grid-2">
                  <label className="bb-field-label">
                    <span>Max Borrowing Duration (hours)</span>
                    <input
                      type="number"
                      min={1}
                      max={1440}
                      value={resDurationHours}
                      onChange={(e) => setResDurationHours(e.target.value)}
                    />
                  </label>

                  {!editingResourceId && (
                    <label className="bb-field-label">
                      <span>Initial Physical Copies</span>
                      <input
                        type="number"
                        min={0}
                        max={50}
                        value={resInitialCopies}
                        onChange={(e) => setResInitialCopies(e.target.value)}
                      />
                    </label>
                  )}
                </div>
              </div>

              <div className="bb-form-group-box">
                <h4 className="bb-form-group-title">Group 4 – Financial Policy</h4>
                <div className="bb-form-grid-2">
                  <label className="bb-field-label">
                    <span>Borrowing Fee</span>
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      disabled={resIsFree}
                      value={resFee}
                      onChange={(e) => setResFee(e.target.value)}
                    />
                  </label>
                  <label className="bb-field-label">
                    <span>Refundable Deposit</span>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      disabled={!resDepositReq}
                      value={resDepositAmt}
                      onChange={(e) => setResDepositAmt(e.target.value)}
                    />
                  </label>
                  <label className="bb-field-label">
                    <span>Late Penalty per Hour</span>
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      value={resLatePenalty}
                      onChange={(e) => setResLatePenalty(e.target.value)}
                    />
                  </label>
                  <label className="bb-field-label">
                    <span>Damage / Lost Cost</span>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={resDamageCharge}
                      onChange={(e) => setResDamageCharge(e.target.value)}
                    />
                  </label>
                </div>
              </div>

              <div className="bb-form-group-box">
                <h4 className="bb-form-group-title">
                  Group 5 – Borrowing Permissions and Conditions
                </h4>
                <div className="bb-policy-toggles">
                  <label className="bb-checkbox-cell">
                    <input
                      type="checkbox"
                      checked={resIsFree}
                      onChange={(e) => setResIsFree(e.target.checked)}
                    />
                    <span>Free Borrowing</span>
                  </label>
                  <label className="bb-checkbox-cell">
                    <input
                      type="checkbox"
                      checked={resDepositReq}
                      onChange={(e) => setResDepositReq(e.target.checked)}
                    />
                    <span>Refundable Deposit Required</span>
                  </label>
                  <label className="bb-checkbox-cell">
                    <input
                      type="checkbox"
                      checked={resRequiresApproval}
                      onChange={(e) => setResRequiresApproval(e.target.checked)}
                    />
                    <span>Requires Admin Approval</span>
                  </label>
                  <label className="bb-checkbox-cell">
                    <input
                      type="checkbox"
                      checked={resEligibleStudent}
                      onChange={(e) => setResEligibleStudent(e.target.checked)}
                    />
                    <span>Student Eligible</span>
                  </label>
                  <label className="bb-checkbox-cell">
                    <input
                      type="checkbox"
                      checked={resEligibleFaculty}
                      onChange={(e) => setResEligibleFaculty(e.target.checked)}
                    />
                    <span>Faculty Eligible</span>
                  </label>
                </div>
              </div>

              <button type="submit" className="primary-btn bb-full-btn">
                <PlusIcon className="icon-xs" />
                <span>
                  {editingResourceId ? "Save Changes" : "Create Resource"}
                </span>
              </button>
            </form>
          </div>

          <div className="admin-panel-card">
            <h3>All Resources &amp; Configured Policies</h3>
            <div className="table-scroll">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Resource</th>
                    <th>Category</th>
                    <th>Copies (Avail / Total)</th>
                    <th>Duration &amp; Flow</th>
                    <th>Fee &amp; Deposit Policy</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {resources.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.name}</strong>
                        {r.isArchived && (
                          <div className="table-sub">ARCHIVED</div>
                        )}
                      </td>
                      <td>{r.categoryName}</td>
                      <td>
                        {r.availableQuantity} / {r.totalQuantity}
                      </td>
                      <td>
                        {formatDurationHours(r.durationHours)} ·{" "}
                        {r.requiresApproval ? "Approval required" : "Instant borrow"}
                      </td>
                      <td>
                        {r.isFree ? "Free" : `Fee: ${r.borrowingFee}`} ·{" "}
                        {r.depositRequired
                          ? `Deposit: ${r.refundableDeposit}`
                          : "No deposit"}
                      </td>
                      <td>
                        <div className="inline-btns">
                          <button
                            type="button"
                            className="secondary-btn btn-sm"
                            onClick={() => startEditResource(r)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="secondary-btn btn-sm"
                            onClick={() => void handleToggleArchive(r)}
                          >
                            {r.isArchived ? "Restore" : "Archive"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 4: ADMIN PHYSICAL COPIES ==================== */}
      {tab === "admin_copies" && isAdmin && (
        <div className="bb-section-stack">
          <form
            className="admin-panel-card bb-admin-form"
            onSubmit={handleAddCopies}
          >
            <h3>Register Physical Resource Copies</h3>
            <div className="bb-copy-reg-grid">
              <label className="bb-field-label">
                <span>Resource</span>
                <select
                  value={addCopyResourceId}
                  onChange={(e) => setAddCopyResourceId(e.target.value)}
                >
                  {resources.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.availableQuantity}/{r.totalQuantity})
                    </option>
                  ))}
                </select>
              </label>
              <label className="bb-field-label">
                <span>Quantity to Add</span>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={addCopyQty}
                  onChange={(e) => setAddCopyQty(e.target.value)}
                />
              </label>
              <label className="bb-field-label">
                <span>Initial Condition</span>
                <input
                  type="text"
                  value={addCopyCondition}
                  onChange={(e) => setAddCopyCondition(e.target.value)}
                />
              </label>
            </div>
            <button type="submit" className="primary-btn bb-full-btn">
              <PlusIcon className="icon-xs" />
              <span>Add Physical Copies</span>
            </button>
          </form>

          <div className="admin-panel-card">
            <div className="analytics-card-head">
              <h3>Physical Equipment Copies ({adminCopies.length})</h3>
              <select
                value={copyResourceFilter}
                onChange={(e) => setCopyResourceFilter(e.target.value)}
                aria-label="Filter copies by resource"
              >
                <option value="">All Resources</option>
                {resources.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="table-scroll">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Copy ID</th>
                    <th>Resource</th>
                    <th>Status</th>
                    <th>Condition</th>
                    <th>Current Borrower &amp; Due</th>
                  </tr>
                </thead>
                <tbody>
                  {adminCopies.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <code>{c.copyCode}</code>
                      </td>
                      <td>
                        <strong>{c.resource.name}</strong>
                        <div className="table-sub">{c.resource.categoryName}</div>
                      </td>
                      <td>
                        <select
                          value={c.status}
                          disabled={c.status === "BORROWED"}
                          onChange={(e) =>
                            void handleCopyStatusChange(
                              c.id,
                              e.target.value as ResourceCopyStatus
                            )
                          }
                          aria-label={`Status for ${c.copyCode}`}
                        >
                          <option value="AVAILABLE">AVAILABLE</option>
                          <option value="BORROWED" disabled>
                            BORROWED
                          </option>
                          <option value="MAINTENANCE">MAINTENANCE</option>
                          <option value="DAMAGED">DAMAGED</option>
                          <option value="LOST">LOST</option>
                        </select>
                      </td>
                      <td>{c.condition || "Good"}</td>
                      <td>
                        {c.currentBorrower ? (
                          <div>
                            <strong>{c.currentBorrower.name}</strong> (
                            {c.currentBorrower.role})
                            <div className="table-sub">
                              {c.currentBorrower.remainingLabel}
                            </div>
                          </div>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 5: RESOURCE TRANSACTIONS & WHO BORROWED WHAT ==================== */}
      {tab === "admin_transactions" && isAdmin && (
        <div className="bb-section-stack">
          <div className="admin-panel-card bb-filter-card">
            <div className="analytics-card-head">
              <h3>Resource Transactions &amp; Borrowing Management</h3>
              <button
                type="button"
                className="secondary-btn btn-sm"
                onClick={() => {
                  setTxSearch("");
                  setTxRoleFilter("");
                  setTxStatusFilter("");
                  setWhoBorrowedOnly(false);
                  setOverdueOnly(false);
                }}
              >
                <RefreshIcon className="icon-xs" />
                <span>Clear Filters</span>
              </button>
            </div>

            <div className="bb-search-section">
              <label htmlFor="bb-tx-search" className="bb-field-heading">
                Search Member / Resource / Copy
              </label>
              <div className="bb-search-input-wrap">
                <SearchIcon className="icon-xs" />
                <input
                  id="bb-tx-search"
                  type="text"
                  value={txSearch}
                  onChange={(e) => setTxSearch(e.target.value)}
                  placeholder="Search by member name, ID, resource name, or copy code (e.g. TRIPOD-001)..."
                />
              </div>
            </div>

            <div className="bb-tx-filter-grid">
              <label className="bb-filter-cell" htmlFor="bb-tx-role">
                <span>Role</span>
                <select
                  id="bb-tx-role"
                  value={txRoleFilter}
                  onChange={(e) => setTxRoleFilter(e.target.value)}
                >
                  <option value="">All Roles</option>
                  <option value="STUDENT">Student</option>
                  <option value="FACULTY">Faculty</option>
                  <option value="ADMIN">Admin</option>
                </select>
              </label>

              <label className="bb-filter-cell" htmlFor="bb-tx-status">
                <span>Status</span>
                <select
                  id="bb-tx-status"
                  value={txStatusFilter}
                  onChange={(e) => setTxStatusFilter(e.target.value)}
                >
                  <option value="">All Statuses</option>
                  <option value="REQUESTED">Requested</option>
                  <option value="APPROVED">Approved</option>
                  <option value="ISSUED">Issued</option>
                  <option value="DUE_SOON">Due Soon</option>
                  <option value="OVERDUE">Overdue</option>
                  <option value="RETURNED">Returned</option>
                  <option value="REJECTED">Rejected</option>
                  <option value="CANCELLED">Cancelled</option>
                </select>
              </label>

              <div className="bb-filter-cell">
                <span>Active Filter</span>
                <label className="bb-checkbox-cell">
                  <input
                    type="checkbox"
                    checked={whoBorrowedOnly}
                    onChange={(e) => setWhoBorrowedOnly(e.target.checked)}
                  />
                  <span>Who Borrowed What (Active Only)</span>
                </label>
              </div>

              <div className="bb-filter-cell">
                <span>Overdue Filter</span>
                <label className="bb-checkbox-cell">
                  <input
                    type="checkbox"
                    checked={overdueOnly}
                    onChange={(e) => setOverdueOnly(e.target.checked)}
                  />
                  <span>Overdue Only</span>
                </label>
              </div>
            </div>
          </div>

          <div className="admin-panel-card">
            <h3>Resource Transactions ({adminTransactions.length})</h3>
            {adminTransactions.length === 0 ? (
              <p className="analytics-empty-inline">
                No matching Beyond Books transactions found.
              </p>
            ) : (
              <div className="table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Resource &amp; Copy</th>
                      <th>Borrowed / Due / Returned</th>
                      <th>Status</th>
                      <th>Deposit &amp; Charges</th>
                      <th>Admin Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {adminTransactions.map((tx) => (
                      <tr key={tx.id}>
                        <td>
                          <strong>{tx.borrower?.name ?? "—"}</strong>
                          <div className="table-sub">
                            {tx.borrower?.role}
                            {tx.borrower?.memberId
                              ? ` · ${tx.borrower.memberId}`
                              : ""}
                          </div>
                        </td>
                        <td>
                          <strong>{tx.resource.name}</strong>
                          <div className="table-sub">
                            {tx.copy ? `Copy ${tx.copy.copyCode}` : "Unassigned"}
                          </div>
                        </td>
                        <td>
                          {tx.issuedAt && (
                            <div className="table-sub">
                              Out: {new Date(tx.issuedAt).toLocaleString()}
                            </div>
                          )}
                          {tx.dueAt && (
                            <div className="table-sub">
                              Due: {new Date(tx.dueAt).toLocaleString()} (
                              {tx.remainingLabel ?? ""})
                            </div>
                          )}
                          {tx.returnedAt && (
                            <div className="table-sub">
                              In: {new Date(tx.returnedAt).toLocaleString()} ·{" "}
                              {tx.returnCondition ?? ""}
                            </div>
                          )}
                        </td>
                        <td>
                          <span
                            className={`availability-pill ${getTxBadgeClass(
                              tx.computedStatus
                            )}`}
                          >
                            {tx.computedStatus}
                          </span>
                        </td>
                        <td>
                          <div className="table-sub">
                            Deposit: {tx.depositAmount} ({tx.depositStatus})
                          </div>
                          <div className="table-sub">
                            Charges:{" "}
                            {tx.borrowingFeeAmount +
                              tx.penaltyAmount +
                              tx.damageAmount}{" "}
                            ({tx.chargeStatus})
                          </div>
                        </td>
                        <td>
                          <div className="inline-btns">
                            {tx.status === "REQUESTED" && (
                              <>
                                <button
                                  type="button"
                                  className="secondary-btn btn-sm"
                                  onClick={() =>
                                    void approveBeyondBooksTransaction(tx.id).then(() =>
                                      loadAdminData()
                                    )
                                  }
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  className="secondary-btn btn-sm"
                                  onClick={() =>
                                    void rejectBeyondBooksTransaction(tx.id).then(() =>
                                      loadAdminData()
                                    )
                                  }
                                >
                                  Reject
                                </button>
                              </>
                            )}
                            {(tx.status === "REQUESTED" || tx.status === "APPROVED") && (
                              <button
                                type="button"
                                className="primary-btn btn-sm"
                                onClick={() =>
                                  void issueBeyondBooksTransaction(tx.id)
                                    .then(() => {
                                      setBanner(`Issued "${tx.resource.name}".`);
                                      return Promise.all([loadCatalogue(), loadAdminData()]);
                                    })
                                    .catch((e) =>
                                      setError(
                                        e instanceof ApiClientError
                                          ? e.message
                                          : "Failed to issue copy."
                                      )
                                    )
                                }
                              >
                                Issue
                              </button>
                            )}
                            {tx.status === "ISSUED" && (
                              <button
                                type="button"
                                className="primary-btn btn-sm"
                                onClick={() => {
                                  setReturnModalTx(tx);
                                  setReturnConditionText("Good");
                                  setReturnCopyStatus("AVAILABLE");
                                  setReturnNotes("");
                                }}
                              >
                                Record Return
                              </button>
                            )}
                            <button
                              type="button"
                              className="secondary-btn btn-sm"
                              onClick={() => {
                                setFinModalTx(tx);
                                setFinDepositStatus(tx.depositStatus);
                                setFinPenaltyAmt(String(tx.penaltyAmount));
                                setFinDamageAmt(String(tx.damageAmount));
                                setFinChargeStatus(tx.chargeStatus);
                                setFinNotes(tx.notes ?? "");
                              }}
                            >
                              Deposits / Fines
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 6: INDEPENDENT RESOURCE ANALYTICS ==================== */}
      {tab === "admin_analytics" && isAdmin && (
        <div className="bb-section-stack">
          {!adminAnalytics ? (
            <div className="state-card">Loading Beyond Books resource analytics...</div>
          ) : (
            <>
              <div className="kpi-grid">
                <div className="kpi-card">
                  <span className="kpi-label">Resource Catalogue</span>
                  <strong className="kpi-value">
                    {adminAnalytics.summary.totalResourceTypes}
                  </strong>
                  <span className="kpi-note">
                    {adminAnalytics.summary.totalCategories} categories ·{" "}
                    {adminAnalytics.summary.totalCopies} total physical copies
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">Copy Utilization</span>
                  <strong className="kpi-value">
                    {adminAnalytics.summary.utilizationPercentage}%
                  </strong>
                  <span className="kpi-note">
                    {adminAnalytics.summary.availableCopies} avail ·{" "}
                    {adminAnalytics.summary.borrowedCopies} borrowed ·{" "}
                    {adminAnalytics.summary.maintenanceCopies} maint
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">Resource Transactions</span>
                  <strong className="kpi-value">
                    {adminAnalytics.summary.activeTransactions}
                  </strong>
                  <span className="kpi-note">
                    {adminAnalytics.summary.dueSoonTransactions} due soon ·{" "}
                    {adminAnalytics.summary.overdueTransactions} overdue ·{" "}
                    {adminAnalytics.summary.returnedTransactions} returned
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">Avg Borrow Duration</span>
                  <strong className="kpi-value">
                    {adminAnalytics.summary.averageBorrowDurationHours !== null
                      ? `${adminAnalytics.summary.averageBorrowDurationHours}h`
                      : "—"}
                  </strong>
                  <span className="kpi-note">
                    {adminAnalytics.summary.lostCopies} lost ·{" "}
                    {adminAnalytics.summary.damagedCopies} damaged
                  </span>
                </div>
              </div>

              <div className="analytics-two-col">
                <div className="admin-panel-card">
                  <h3>Physical Copy Statuses</h3>
                  <DonutChart
                    centerLabel="Copies"
                    centerValue={adminAnalytics.summary.totalCopies}
                    segments={[
                      {
                        label: "Available",
                        value: adminAnalytics.summary.availableCopies,
                        color: "#059669",
                      },
                      {
                        label: "Borrowed",
                        value: adminAnalytics.summary.borrowedCopies,
                        color: "var(--accent)",
                      },
                      {
                        label: "Maintenance",
                        value: adminAnalytics.summary.maintenanceCopies,
                        color: "#d97706",
                      },
                      {
                        label: "Lost / Damaged",
                        value:
                          adminAnalytics.summary.lostCopies +
                          adminAnalytics.summary.damagedCopies,
                        color: "#dc2626",
                      },
                    ]}
                  />
                </div>

                <div className="admin-panel-card">
                  <h3>Most Used Categories</h3>
                  <HorizontalBarChart
                    items={adminAnalytics.categoryUsage.map((c) => ({
                      label: c.categoryName,
                      value: c.transactions,
                      sublabel: `${c.totalCopies} copies`,
                    }))}
                  />
                </div>
              </div>

              <div className="analytics-two-col">
                <div className="admin-panel-card">
                  <h3>Most Borrowed Resources</h3>
                  <HorizontalBarChart
                    items={adminAnalytics.mostBorrowedResources.map((r) => ({
                      label: r.name,
                      value: r.borrows,
                      sublabel: `${r.availableQuantity}/${r.totalQuantity} avail`,
                    }))}
                    emptyMessage="No resource borrowings recorded yet."
                  />
                </div>
                <div className="admin-panel-card">
                  <LineTrendChart
                    title="Resource Demand Over Time"
                    data={adminAnalytics.demandOverTime.map((d) => ({
                      label: d.month,
                      values: [d.requests, d.issued, d.returned],
                    }))}
                    series={[
                      { name: "Requests", color: "#d97706" },
                      { name: "Issued", color: "var(--accent)" },
                      { name: "Returned", color: "#059669" },
                    ]}
                  />
                </div>
              </div>

              <div className="admin-panel-card">
                <h3>Resource Utilization Insights</h3>
                <div className="analytics-health-subgrid">
                  <div className="analytics-health-box">
                    <h4>Most Frequently Used</h4>
                    <p className="analytics-small-note">
                      {adminAnalytics.utilizationInsights.mostFrequentlyUsed.join(", ") ||
                        "No usage recorded yet."}
                    </p>
                  </div>
                  <div className="analytics-health-box">
                    <h4>Rarely Borrowed</h4>
                    <p className="analytics-small-note">
                      {adminAnalytics.utilizationInsights.rarelyBorrowed.join(", ") ||
                        "All resources have been utilized."}
                    </p>
                  </div>
                  <div className="analytics-health-box">
                    <h4>Needs Additional Copies</h4>
                    <p className="analytics-small-note">
                      {adminAnalytics.utilizationInsights.needsAdditionalCopies.join(", ") ||
                        "No zero-stock high-demand bottlenecks right now."}
                    </p>
                  </div>
                  <div className="analytics-health-box">
                    <h4>Needs Maintenance / Damaged</h4>
                    <p className="analytics-small-note">
                      {adminAnalytics.utilizationInsights.needsMaintenance.join(", ") ||
                        "No equipment currently flagged for damage or maintenance."}
                    </p>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ==================== MODAL: RESOURCE DETAILS & BORROW ==================== */}
      {selectedDetail && (
        <div
          className="modal-backdrop"
          onClick={() => setSelectedDetail(null)}
          role="dialog"
          aria-modal="true"
          aria-label={selectedDetail.resource.name}
        >
          <div
            className="modal-card bb-modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="modal-close-btn"
              onClick={() => setSelectedDetail(null)}
              aria-label="Close resource details"
            >
              <CloseIcon className="icon-sm" />
            </button>

            <div className="modal-body-stack">
              {selectedDetail.resource.imageUrl && (
                <div className="bb-detail-media">
                  <img
                    src={selectedDetail.resource.imageUrl}
                    alt={selectedDetail.resource.name}
                  />
                </div>
              )}

              <div className="book-badges">
                <span className="badge badge-category">
                  {selectedDetail.resource.categoryName}
                </span>
                <span
                  className={`availability-pill ${
                    selectedDetail.resource.availableQuantity > 0
                      ? "avail-available"
                      : "avail-unavailable"
                  }`}
                >
                  {selectedDetail.resource.availableQuantity} of{" "}
                  {selectedDetail.resource.totalQuantity} Available
                </span>
              </div>

              <h2>{selectedDetail.resource.name}</h2>
              <p className="detail-description">
                {selectedDetail.resource.description}
              </p>

              <div className="detail-meta-grid">
                <div>
                  <span className="detail-meta-label">Max Borrowing Duration</span>
                  <strong>
                    {formatDurationHours(selectedDetail.resource.durationHours)}
                  </strong>
                </div>
                <div>
                  <span className="detail-meta-label">Borrowing Cost</span>
                  <strong>
                    {selectedDetail.resource.isFree
                      ? "Free"
                      : `${selectedDetail.resource.borrowingFee}`}
                  </strong>
                </div>
                <div>
                  <span className="detail-meta-label">Refundable Deposit</span>
                  <strong>
                    {selectedDetail.resource.depositRequired &&
                    selectedDetail.resource.refundableDeposit > 0
                      ? `${selectedDetail.resource.refundableDeposit}`
                      : "Not Required"}
                  </strong>
                </div>
                <div>
                  <span className="detail-meta-label">Eligible Roles</span>
                  <strong>
                    {selectedDetail.resource.eligibleRoles.join(", ")}
                  </strong>
                </div>
              </div>

              <div className="detail-copies-section">
                <h3>
                  Physical Equipment Units ({selectedDetail.copies.length})
                </h3>
                <div className="detail-copies-list">
                  {selectedDetail.copies.map((c) => (
                    <div key={c.id} className="detail-copy-row">
                      <span>
                        <code>{c.copyCode}</code> · Condition: {c.condition || "Good"}
                      </span>
                      <span
                        className={`availability-pill ${getCopyBadgeClass(c.status)}`}
                      >
                        {c.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {!user ? (
                <div className="state-card">
                  <p>Sign in with your Student or Faculty account to borrow this equipment.</p>
                  <div className="inline-btns">
                    <button
                      type="button"
                      className="primary-btn btn-sm"
                      onClick={onRequireLogin}
                    >
                      Sign In
                    </button>
                    <button
                      type="button"
                      className="secondary-btn btn-sm"
                      onClick={onRequireRegister}
                    >
                      Register
                    </button>
                  </div>
                </div>
              ) : !selectedDetail.resource.eligibleRoles.includes(user.role) ? (
                <div className="form-error-banner">
                  Your account role ({user.role}) is not eligible to borrow this resource.
                </div>
              ) : selectedDetail.resource.availableQuantity === 0 ? (
                <div className="form-error-banner">
                  No copies are currently available for borrowing.
                </div>
              ) : (
                <div className="admin-panel-card bb-admin-form">
                  <label className="bb-field-label">
                    <span>Optional Preferred Copy</span>
                    <select
                      value={preferredCopyId}
                      onChange={(e) => setPreferredCopyId(e.target.value)}
                    >
                      <option value="">Auto-assign next available unit</option>
                      {selectedDetail.copies
                        .filter((c) => c.status === "AVAILABLE")
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.copyCode} ({c.condition || "Good"})
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="bb-field-label">
                    <span>Purpose / Notes (optional)</span>
                    <input
                      type="text"
                      value={borrowNotes}
                      onChange={(e) => setBorrowNotes(e.target.value)}
                      placeholder="e.g. Robotics lab presentation"
                    />
                  </label>
                  <button
                    type="button"
                    className="primary-btn bb-full-btn"
                    disabled={borrowBusy}
                    onClick={() => void handleBorrowConfirm()}
                  >
                    <CheckIcon className="icon-xs" />
                    <span>
                      {borrowBusy
                        ? "Processing..."
                        : selectedDetail.resource.requiresApproval
                          ? "Confirm & Submit Request"
                          : "Confirm & Borrow Resource"}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: ADMIN RETURN & CONDITION ==================== */}
      {returnModalTx && isAdmin && (
        <div
          className="modal-backdrop"
          onClick={() => setReturnModalTx(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="modal-card bb-modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="modal-close-btn"
              onClick={() => setReturnModalTx(null)}
              aria-label="Close return modal"
            >
              <CloseIcon className="icon-sm" />
            </button>
            <form className="bb-admin-form" onSubmit={handleAdminReturnSubmit}>
              <h3 className="bb-modal-heading">Record Equipment Return</h3>
              <p className="dashboard-sub">
                {returnModalTx.resource.name} ({returnModalTx.copy?.copyCode ?? ""}) — Borrowed by{" "}
                {returnModalTx.borrower?.name}
              </p>
              <label className="bb-field-label">
                <span>Return Condition</span>
                <input
                  type="text"
                  required
                  value={returnConditionText}
                  onChange={(e) => setReturnConditionText(e.target.value)}
                />
              </label>
              <label className="bb-field-label">
                <span>Copy Status After Return</span>
                <select
                  value={returnCopyStatus}
                  onChange={(e) =>
                    setReturnCopyStatus(e.target.value as ResourceCopyStatus)
                  }
                >
                  <option value="AVAILABLE">AVAILABLE (Ready for next borrower)</option>
                  <option value="MAINTENANCE">MAINTENANCE (Inspection required)</option>
                  <option value="DAMAGED">DAMAGED (Record damage)</option>
                  <option value="LOST">LOST (Reported missing)</option>
                </select>
              </label>
              <label className="bb-field-label">
                <span>Admin Notes</span>
                <input
                  type="text"
                  value={returnNotes}
                  onChange={(e) => setReturnNotes(e.target.value)}
                />
              </label>
              <button type="submit" className="primary-btn bb-full-btn">
                Confirm Return
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: ADMIN DEPOSIT & CHARGES ==================== */}
      {finModalTx && isAdmin && (
        <div
          className="modal-backdrop"
          onClick={() => setFinModalTx(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="modal-card bb-modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="modal-close-btn"
              onClick={() => setFinModalTx(null)}
              aria-label="Close financial ledger modal"
            >
              <CloseIcon className="icon-sm" />
            </button>
            <form className="bb-admin-form" onSubmit={handleFinSubmit}>
              <h3 className="bb-modal-heading">Manage Deposit &amp; Approved Charges</h3>
              <p className="dashboard-sub">
                {finModalTx.resource.name} · Borrower: {finModalTx.borrower?.name}
              </p>
              <label className="bb-field-label">
                <span>Deposit Status (Amount: {finModalTx.depositAmount})</span>
                <select
                  value={finDepositStatus}
                  onChange={(e) =>
                    setFinDepositStatus(e.target.value as ResourceDepositStatus)
                  }
                >
                  <option value="NOT_REQUIRED">NOT_REQUIRED</option>
                  <option value="PENDING">PENDING</option>
                  <option value="HELD">HELD</option>
                  <option value="REFUND_PENDING">REFUND_PENDING</option>
                  <option value="REFUNDED">REFUNDED</option>
                  <option value="FORFEITED">FORFEITED</option>
                </select>
              </label>
              <div className="bb-form-grid-2">
                <label className="bb-field-label">
                  <span>Late Penalty Amount</span>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={finPenaltyAmt}
                    onChange={(e) => setFinPenaltyAmt(e.target.value)}
                  />
                </label>
                <label className="bb-field-label">
                  <span>Damage / Lost Charge</span>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={finDamageAmt}
                    onChange={(e) => setFinDamageAmt(e.target.value)}
                  />
                </label>
              </div>
              <label className="bb-field-label">
                <span>Charge Approval / Settlement Status</span>
                <select
                  value={finChargeStatus}
                  onChange={(e) =>
                    setFinChargeStatus(e.target.value as ResourceChargeStatus)
                  }
                >
                  <option value="NOT_APPLICABLE">NOT_APPLICABLE</option>
                  <option value="PENDING">PENDING</option>
                  <option value="APPROVED">APPROVED</option>
                  <option value="SETTLED">SETTLED</option>
                </select>
              </label>
              <label className="bb-field-label">
                <span>Audit Notes</span>
                <input
                  type="text"
                  value={finNotes}
                  onChange={(e) => setFinNotes(e.target.value)}
                />
              </label>
              <button type="submit" className="primary-btn bb-full-btn">
                Save Financial Record
              </button>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
