import type {
  ResourceChargeStatus,
  ResourceCopyStatus,
  ResourceDepositStatus,
  ResourceTransactionStatus,
  UserRole,
} from "@prisma/client";

export type ComputedResourceTransactionStatus =
  | ResourceTransactionStatus
  | "DUE_SOON"
  | "OVERDUE";

export interface ResourceCategoryDto {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  resourceCount: number;
  createdAt: Date;
}

export interface ResourceCopyPublicDto {
  id: string;
  resourceId: string;
  copyCode: string;
  status: ResourceCopyStatus;
  condition: string | null;
  notes: string | null;
}

export interface ResourceCopyAdminDto extends ResourceCopyPublicDto {
  createdAt: Date;
  updatedAt: Date;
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
    issuedAt: Date | null;
    dueAt: Date | null;
    computedStatus: ComputedResourceTransactionStatus;
    remainingLabel: string | null;
  } | null;
}

export interface ResourceDto {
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
  createdAt: Date;
  updatedAt: Date;
}

export interface ResourceAuditLogDto {
  id: string;
  action: string;
  details: string;
  actorName: string;
  actorRole: UserRole;
  createdAt: Date;
}

export interface ResourceTransactionDto {
  id: string;
  resourceId: string;
  resourceCopyId: string | null;
  status: ResourceTransactionStatus;
  computedStatus: ComputedResourceTransactionStatus;
  isDueSoon: boolean;
  isOverdue: boolean;
  remainingHours: number | null;
  remainingLabel: string | null;
  requestedAt: Date;
  approvedAt: Date | null;
  issuedAt: Date | null;
  dueAt: Date | null;
  returnedAt: Date | null;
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
  auditLogs?: ResourceAuditLogDto[];
}

export interface BeyondBooksAnalyticsDto {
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
