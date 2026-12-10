import type { UserRole } from "./library";

export type ResourceCopyStatus =
  | "AVAILABLE"
  | "BORROWED"
  | "MAINTENANCE"
  | "LOST"
  | "DAMAGED";

export type ResourceTransactionStatus =
  | "REQUESTED"
  | "APPROVED"
  | "ISSUED"
  | "RETURNED"
  | "REJECTED"
  | "CANCELLED";

export type ComputedResourceTransactionStatus =
  | ResourceTransactionStatus
  | "DUE_SOON"
  | "OVERDUE";

export type ResourceDepositStatus =
  | "NOT_REQUIRED"
  | "PENDING"
  | "HELD"
  | "REFUND_PENDING"
  | "REFUNDED"
  | "FORFEITED";

export type ResourceChargeStatus =
  | "NOT_APPLICABLE"
  | "PENDING"
  | "APPROVED"
  | "SETTLED";

export interface ResourceCategory {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  resourceCount: number;
  createdAt: string;
}

export interface ResourceCopyPublic {
  id: string;
  resourceId: string;
  copyCode: string;
  status: ResourceCopyStatus;
  condition: string | null;
  notes: string | null;
}

export interface ResourceCopyAdmin extends ResourceCopyPublic {
  createdAt: string;
  updatedAt: string;
  resource: {
    id: string;
    name: string;
    categoryName: string;
  };
  currentBorrower: {
    transactionId: string;
    userId: string;
    name: string;
    memberId: string | null;
    role: UserRole;
    issuedAt: string | null;
    dueAt: string | null;
    computedStatus: ComputedResourceTransactionStatus;
    remainingLabel: string | null;
  } | null;
}

export interface ResourceItem {
  id: string;
  categoryId: string;
  categoryName: string;
  name: string;
  description: string;
  imageUrl: string | null;
  isFree: boolean;
  borrowingFee: number;
  depositRequired: boolean;
  refundableDeposit: number;
  latePenaltyPerHour: number;
  damageCharge: number;
  lostReplacementCost: number;
  durationHours: number;
  dueSoonHours: number;
  requiresApproval: boolean;
  eligibleRoles: UserRole[];
  totalQuantity: number;
  availableQuantity: number;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ResourceAuditLogItem {
  id: string;
  action: string;
  details: string;
  actorName: string;
  actorRole: UserRole;
  createdAt: string;
}

export interface ResourceTransaction {
  id: string;
  resourceId: string;
  resourceCopyId: string | null;
  status: ResourceTransactionStatus;
  computedStatus: ComputedResourceTransactionStatus;
  isDueSoon: boolean;
  isOverdue: boolean;
  remainingHours: number | null;
  remainingLabel: string | null;
  requestedAt: string;
  approvedAt: string | null;
  issuedAt: string | null;
  dueAt: string | null;
  returnedAt: string | null;
  returnCondition: string | null;
  notes: string | null;
  depositAmount: number;
  depositStatus: ResourceDepositStatus;
  borrowingFeeAmount: number;
  penaltyAmount: number;
  damageAmount: number;
  chargeStatus: ResourceChargeStatus;
  resource: {
    id: string;
    name: string;
    imageUrl: string | null;
    categoryName: string;
    isFree: boolean;
    durationHours: number;
    depositRequired: boolean;
    refundableDeposit: number;
  };
  copy: {
    id: string;
    copyCode: string;
    status: ResourceCopyStatus;
  } | null;
  borrower?: {
    id: string;
    name: string;
    memberId: string | null;
    role: UserRole;
    department: string | null;
  };
  auditLogs?: ResourceAuditLogItem[];
}

export interface BeyondBooksAnalytics {
  generatedAt: string;
  summary: {
    totalCategories: number;
    totalResourceTypes: number;
    totalCopies: number;
    availableCopies: number;
    borrowedCopies: number;
    maintenanceCopies: number;
    lostCopies: number;
    damagedCopies: number;
    activeTransactions: number;
    requestedTransactions: number;
    dueSoonTransactions: number;
    overdueTransactions: number;
    returnedTransactions: number;
    utilizationPercentage: number;
    averageBorrowDurationHours: number | null;
  };
  mostBorrowedResources: Array<{
    resourceId: string;
    name: string;
    categoryName: string;
    borrows: number;
    availableQuantity: number;
    totalQuantity: number;
  }>;
  mostRequestedResources: Array<{
    resourceId: string;
    name: string;
    categoryName: string;
    requests: number;
  }>;
  categoryUsage: Array<{
    categoryName: string;
    resourceCount: number;
    totalCopies: number;
    transactions: number;
  }>;
  frequentlyDamagedResources: Array<{
    resourceId: string;
    name: string;
    damagedCount: number;
    maintenanceCount: number;
  }>;
  demandOverTime: Array<{
    month: string;
    requests: number;
    issued: number;
    returned: number;
  }>;
  utilizationInsights: {
    mostFrequentlyUsed: string[];
    rarelyBorrowed: string[];
    frequentlyUnavailable: string[];
    needsAdditionalCopies: string[];
    needsMaintenance: string[];
  };
}
