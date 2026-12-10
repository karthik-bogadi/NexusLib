import type { CopyStatus, LoanStatus, UserRole } from "@prisma/client";
import type { LocationHierarchyDto } from "./locator.js";

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  memberId: string | null;
  department: string | null;
  designation?: string | null;
  researchInterests?: string[];
  isActive: boolean;
  createdAt: Date;
}

export interface JwtClaims {
  sub: string;
  role: UserRole;
  email: string;
}

export interface RegisterUserInput {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  memberId?: string | null;
  department?: string | null;
  designation?: string | null;
  researchInterests?: string[];
}

export interface LoginUserInput {
  email: string;
  password: string;
}

export interface CirculationPolicyDto {
  role: UserRole;
  loanDurationDays: number;
  maxActiveLoans: number | null;
}

export interface BookCopyPublicDto {
  id: string;
  bookId: string;
  copyCode: string;
  status: CopyStatus;
  condition: string | null;
  notes: string | null;
  hasQrCode: boolean;
  location?: LocationHierarchyDto | null;
  createdAt: Date;
}

export interface BookCopyAdminDto extends BookCopyPublicDto {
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
    dueDate: Date;
    borrower: {
      id: string;
      name: string;
      email: string;
      role: UserRole;
    };
  } | null;
}

export interface LoanTransactionDto {
  id: string;
  status: LoanStatus;
  isOverdue: boolean;
  issuedAt: Date;
  dueDate: Date;
  returnedAt: Date | null;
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
