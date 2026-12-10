import type { PrismaClient, UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";
import { prisma as defaultPrisma } from "../lib/prisma.js";
import type {
  CirculationPolicyDto,
  LoanTransactionDto,
  PublicUser,
} from "../types/auth.js";
import { AppError } from "../utils/errors.js";
import { analyticsService } from "./analyticsService.js";

export class AdminService {
  private readonly db: PrismaClient;

  constructor(db: PrismaClient = defaultPrisma) {
    this.db = db;
  }

  async getDashboardStats(): Promise<{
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
  }> {
    const now = new Date();
    const [
      booksCount,
      availableCopies,
      borrowedCopies,
      maintenanceCopies,
      lostCopies,
      activeLoans,
      overdueLoans,
      returnedLoans,
      admins,
      students,
      faculty,
    ] = await Promise.all([
      this.db.book.count(),
      this.db.bookCopy.count({ where: { status: "AVAILABLE" } }),
      this.db.bookCopy.count({ where: { status: "BORROWED" } }),
      this.db.bookCopy.count({ where: { status: "MAINTENANCE" } }),
      this.db.bookCopy.count({ where: { status: "LOST" } }),
      this.db.borrowTransaction.count({ where: { returnedAt: null } }),
      this.db.borrowTransaction.count({
        where: { returnedAt: null, dueDate: { lt: now } },
      }),
      this.db.borrowTransaction.count({ where: { returnedAt: { not: null } } }),
      this.db.user.count({ where: { role: "ADMIN" } }),
      this.db.user.count({ where: { role: "STUDENT" } }),
      this.db.user.count({ where: { role: "FACULTY" } }),
    ]);

    return {
      booksCount,
      copies: {
        total: availableCopies + borrowedCopies + maintenanceCopies + lostCopies,
        available: availableCopies,
        borrowed: borrowedCopies,
        maintenance: maintenanceCopies,
        lost: lostCopies,
      },
      loans: {
        active: activeLoans,
        overdue: overdueLoans,
        returned: returnedLoans,
      },
      users: {
        total: admins + students + faculty,
        admins,
        students,
        faculty,
      },
    };
  }

  async listUsers(): Promise<
    Array<PublicUser & { activeLoansCount: number; totalLoansCount: number }>
  > {
    const users = await this.db.user.findMany({
      orderBy: [{ createdAt: "desc" }],
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        memberId: true,
        department: true,
        isActive: true,
        createdAt: true,
        borrowTransactions: {
          select: { returnedAt: true },
        },
      },
    });

    return users.map((u) => {
      const activeLoansCount = u.borrowTransactions.filter(
        (t) => t.returnedAt === null
      ).length;
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        memberId: u.memberId,
        department: u.department,
        isActive: u.isActive,
        createdAt: u.createdAt,
        activeLoansCount,
        totalLoansCount: u.borrowTransactions.length,
      };
    });
  }

  async createUserByAdmin(input: {
    name: string;
    email: string;
    password: string;
    role: UserRole;
    memberId?: string | null;
    department?: string | null;
  }): Promise<PublicUser> {
    const existing = await this.db.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });
    if (existing) {
      throw new AppError(409, "EMAIL_ALREADY_EXISTS", "Email is already registered.");
    }

    const passwordHash = await bcrypt.hash(input.password, 12);
    const created = await this.db.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash,
        role: input.role,
        memberId: input.memberId ?? null,
        department: input.department ?? null,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        memberId: true,
        department: true,
        isActive: true,
        createdAt: true,
      },
    });
    analyticsService.invalidateCache();
    return created;
  }

  async updateUserByAdmin(
    targetUserId: string,
    actorId: string,
    input: { isActive?: boolean; role?: UserRole; department?: string | null }
  ): Promise<PublicUser> {
    if (targetUserId === actorId && input.isActive === false) {
      throw new AppError(
        400,
        "CANNOT_DISABLE_SELF",
        "You cannot deactivate your own administrator account."
      );
    }
    if (targetUserId === actorId && input.role && input.role !== "ADMIN") {
      throw new AppError(
        400,
        "CANNOT_DEMOTE_SELF",
        "You cannot remove your own ADMIN role."
      );
    }

    const existing = await this.db.user.findUnique({
      where: { id: targetUserId },
      select: { id: true },
    });
    if (!existing) {
      throw new AppError(404, "USER_NOT_FOUND", "User account not found.");
    }

    const updated = await this.db.user.update({
      where: { id: targetUserId },
      data: {
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.role !== undefined ? { role: input.role } : {}),
        ...(input.department !== undefined ? { department: input.department } : {}),
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        memberId: true,
        department: true,
        isActive: true,
        createdAt: true,
      },
    });
    analyticsService.invalidateCache();
    return updated;
  }

  async listLoans(
    filter?: "ACTIVE" | "OVERDUE" | "RETURNED",
    bookId?: string
  ): Promise<LoanTransactionDto[]> {
    const now = new Date();
    const where: Record<string, unknown> =
      filter === "ACTIVE"
        ? { returnedAt: null }
        : filter === "OVERDUE"
          ? { returnedAt: null, dueDate: { lt: now } }
          : filter === "RETURNED"
            ? { returnedAt: { not: null } }
            : {};

    if (bookId) {
      where.bookCopy = { bookId };
    }

    const rows = await this.db.borrowTransaction.findMany({
      where,
      orderBy: [{ issuedAt: "desc" }],
      take: 200,
      include: {
        bookCopy: {
          include: {
            book: {
              select: {
                id: true,
                title: true,
                author: true,
                isbn: true,
                category: true,
                shelfLocation: true,
              },
            },
          },
        },
        borrower: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            memberId: true,
          },
        },
        issuedBy: { select: { id: true, name: true, email: true } },
        returnedBy: { select: { id: true, name: true, email: true } },
      },
    });

    return rows.map((row) => {
      const isOverdue = row.returnedAt === null && row.dueDate.getTime() < now.getTime();
      return {
        id: row.id,
        status: isOverdue ? "OVERDUE" : row.status,
        isOverdue,
        issuedAt: row.issuedAt,
        dueDate: row.dueDate,
        returnedAt: row.returnedAt,
        notes: row.notes,
        bookCopy: {
          id: row.bookCopy.id,
          copyCode: row.bookCopy.copyCode,
          status: row.bookCopy.status,
          book: row.bookCopy.book,
        },
        borrower: row.borrower,
        issuedBy: row.issuedBy,
        returnedBy: row.returnedBy,
      };
    });
  }

  async getPolicies(): Promise<CirculationPolicyDto[]> {
    const rows = await this.db.circulationPolicy.findMany({
      orderBy: { role: "asc" },
    });
    const byRole = new Map(rows.map((r) => [r.role, r]));
    const roles: UserRole[] = ["STUDENT", "FACULTY", "ADMIN"];
    return roles.map((role) => {
      const existing = byRole.get(role);
      return existing
        ? {
            role: existing.role,
            loanDurationDays: existing.loanDurationDays,
            maxActiveLoans: existing.maxActiveLoans,
          }
        : {
            role,
            loanDurationDays: 14,
            maxActiveLoans: null,
          };
    });
  }

  async updatePolicy(
    role: UserRole,
    input: { loanDurationDays: number; maxActiveLoans: number | null }
  ): Promise<CirculationPolicyDto> {
    const updated = await this.db.circulationPolicy.upsert({
      where: { role },
      create: {
        role,
        loanDurationDays: input.loanDurationDays,
        maxActiveLoans: input.maxActiveLoans,
      },
      update: {
        loanDurationDays: input.loanDurationDays,
        maxActiveLoans: input.maxActiveLoans,
      },
    });

    return {
      role: updated.role,
      loanDurationDays: updated.loanDurationDays,
      maxActiveLoans: updated.maxActiveLoans,
    };
  }
}

export const adminService = new AdminService();
