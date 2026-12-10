import type { LoanStatus, PrismaClient, UserRole } from "@prisma/client";
import { prisma as defaultPrisma } from "../lib/prisma.js";
import type {
  CirculationPolicyDto,
  LoanTransactionDto,
  PublicUser,
} from "../types/auth.js";
import { AppError } from "../utils/errors.js";
import { extractQrTokenFromInput } from "../utils/qr.js";
import { syncBookCopyCounts } from "./copyService.js";

const DEFAULT_LOAN_DAYS = 14;

function computeIsOverdue(status: LoanStatus, dueDate: Date, returnedAt: Date | null): boolean {
  if (returnedAt !== null || status === "RETURNED") {
    return false;
  }
  return dueDate.getTime() < Date.now();
}

export class CirculationService {
  private readonly db: PrismaClient;

  constructor(db: PrismaClient = defaultPrisma) {
    this.db = db;
  }

  async lookupQrCode(
    rawQrCode: unknown,
    actor: PublicUser
  ): Promise<{
    copy: {
      id: string;
      copyCode: string;
      status: string;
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
      issuedAt: Date;
      dueDate: Date;
      isOverdue: boolean;
      borrower?: {
        id: string;
        name: string;
        email: string;
        role: UserRole;
      };
    } | null;
    policy: CirculationPolicyDto;
  }> {
    const qrToken = extractQrTokenFromInput(rawQrCode);

    const copy = await this.db.bookCopy.findUnique({
      where: { qrToken },
      include: {
        book: {
          select: {
            id: true,
            title: true,
            author: true,
            isbn: true,
            category: true,
            shelfLocation: true,
            availableCopies: true,
            totalCopies: true,
          },
        },
        transactions: {
          where: { returnedAt: null },
          take: 1,
          include: {
            borrower: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
              },
            },
          },
        },
      },
    });

    if (!copy) {
      throw new AppError(
        404,
        "QR_COPY_NOT_FOUND",
        "No physical library copy matches this QR code."
      );
    }

    const policyRow = await this.db.circulationPolicy.findUnique({
      where: { role: actor.role },
    });
    const policy: CirculationPolicyDto = policyRow
      ? {
          role: policyRow.role,
          loanDurationDays: policyRow.loanDurationDays,
          maxActiveLoans: policyRow.maxActiveLoans,
        }
      : {
          role: actor.role,
          loanDurationDays: DEFAULT_LOAN_DAYS,
          maxActiveLoans: null,
        };

    const activeTx = copy.transactions[0] ?? null;

    let eligibleAction:
      | "ISSUE"
      | "RETURN"
      | "ADMIN_RETURN"
      | "BORROWED_BY_OTHER"
      | "UNAVAILABLE";
    let message: string;

    if (copy.status === "AVAILABLE" && !activeTx) {
      eligibleAction = "ISSUE";
      message = `Copy ${copy.copyCode} is available to borrow for ${policy.loanDurationDays} days.`;
    } else if (activeTx) {
      if (activeTx.borrowerId === actor.id) {
        eligibleAction = "RETURN";
        message = "This copy is currently checked out to you and is ready for return.";
      } else if (actor.role === "ADMIN") {
        eligibleAction = "ADMIN_RETURN";
        message = `Checked out to ${activeTx.borrower.name}. Librarian can process return.`;
      } else {
        eligibleAction = "BORROWED_BY_OTHER";
        message = "This copy is currently borrowed by another library member.";
      }
    } else {
      eligibleAction = "UNAVAILABLE";
      message = `This copy is currently marked as ${copy.status.toLowerCase()} and cannot be borrowed.`;
    }

    return {
      copy: {
        id: copy.id,
        copyCode: copy.copyCode,
        status: copy.status,
        condition: copy.condition,
        book: copy.book,
      },
      eligibleAction,
      message,
      activeTransaction: activeTx
        ? {
            id: activeTx.id,
            issuedAt: activeTx.issuedAt,
            dueDate: activeTx.dueDate,
            isOverdue: computeIsOverdue(activeTx.status, activeTx.dueDate, activeTx.returnedAt),
            ...(actor.role === "ADMIN" || activeTx.borrowerId === actor.id
              ? { borrower: activeTx.borrower }
              : {}),
          }
        : null,
      policy,
    };
  }

  async issueBookByQr(params: {
    qrCode: unknown;
    actor: PublicUser;
    borrowerId?: string;
    notes?: string | null;
  }): Promise<{
    transaction: LoanTransactionDto;
    counts: { totalCopies: number; availableCopies: number };
  }> {
    const qrToken = extractQrTokenFromInput(params.qrCode);

    // Non-admin users may NEVER issue on behalf of another user
    if (
      params.borrowerId &&
      params.borrowerId !== params.actor.id &&
      params.actor.role !== "ADMIN"
    ) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Only library administrators can issue books on behalf of other users."
      );
    }

    const targetBorrowerId =
      params.actor.role === "ADMIN" && params.borrowerId
        ? params.borrowerId.trim()
        : params.actor.id;

    return this.db.$transaction(async (tx) => {
      const borrower = await tx.user.findUnique({
        where: { id: targetBorrowerId },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          memberId: true,
          isActive: true,
        },
      });

      if (!borrower) {
        throw new AppError(404, "BORROWER_NOT_FOUND", "Target borrower account not found.");
      }

      if (!borrower.isActive) {
        throw new AppError(
          403,
          "BORROWER_DISABLED",
          "Borrower account is deactivated and cannot borrow books."
        );
      }

      const copy = await tx.bookCopy.findUnique({
        where: { qrToken },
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
      });

      if (!copy) {
        throw new AppError(
          404,
          "QR_COPY_NOT_FOUND",
          "Invalid QR code: no matching physical book copy was found."
        );
      }

      const existingActive = await tx.borrowTransaction.findFirst({
        where: {
          bookCopyId: copy.id,
          returnedAt: null,
        },
        select: { id: true },
      });

      if (existingActive || copy.status !== "AVAILABLE") {
        throw new AppError(
          409,
          "COPY_NOT_AVAILABLE",
          copy.status === "BORROWED" || existingActive
            ? "This physical copy already has an active borrowing transaction."
            : `This copy cannot be borrowed (status: ${copy.status}).`
        );
      }

      const policy = await tx.circulationPolicy.findUnique({
        where: { role: borrower.role },
      });
      const loanDays = policy?.loanDurationDays ?? DEFAULT_LOAN_DAYS;
      const maxActiveLoans = policy?.maxActiveLoans ?? null;

      if (maxActiveLoans !== null) {
        const activeCount = await tx.borrowTransaction.count({
          where: {
            borrowerId: borrower.id,
            returnedAt: null,
          },
        });
        if (activeCount >= maxActiveLoans) {
          throw new AppError(
            409,
            "LOAN_LIMIT_REACHED",
            `Borrowing limit reached (${maxActiveLoans} active loans allowed for ${borrower.role}).`
          );
        }
      }

      // Atomic conditional update prevents concurrent double-borrowing on the same copy
      const claimed = await tx.bookCopy.updateMany({
        where: {
          id: copy.id,
          status: "AVAILABLE",
        },
        data: {
          status: "BORROWED",
        },
      });

      if (claimed.count !== 1) {
        throw new AppError(
          409,
          "CONCURRENT_BORROW_CONFLICT",
          "This book copy was just borrowed by another request."
        );
      }

      const issuedAt = new Date();
      const dueDate = new Date(issuedAt.getTime() + loanDays * 24 * 60 * 60 * 1000);
      const issuedById = params.actor.role === "ADMIN" ? params.actor.id : null;

      const createdTx = await tx.borrowTransaction.create({
        data: {
          bookCopyId: copy.id,
          borrowerId: borrower.id,
          issuedById,
          status: "ACTIVE",
          issuedAt,
          dueDate,
          notes: params.notes ?? null,
        },
        include: {
          issuedBy: { select: { id: true, name: true, email: true } },
        },
      });

      const counts = await syncBookCopyCounts(tx, copy.bookId);

      return {
        transaction: {
          id: createdTx.id,
          status: createdTx.status,
          isOverdue: false,
          issuedAt: createdTx.issuedAt,
          dueDate: createdTx.dueDate,
          returnedAt: createdTx.returnedAt,
          notes: createdTx.notes,
          bookCopy: {
            id: copy.id,
            copyCode: copy.copyCode,
            status: "BORROWED",
            book: copy.book,
          },
          borrower: {
            id: borrower.id,
            name: borrower.name,
            email: borrower.email,
            role: borrower.role,
            memberId: borrower.memberId,
          },
          issuedBy: createdTx.issuedBy,
          returnedBy: null,
        },
        counts,
      };
    });
  }

  async returnBook(params: {
    qrCode?: unknown;
    transactionId?: string;
    actor: PublicUser;
    notes?: string | null;
  }): Promise<{
    transaction: LoanTransactionDto;
    counts: { totalCopies: number; availableCopies: number };
  }> {
    const hasQr = params.qrCode !== undefined && params.qrCode !== null && params.qrCode !== "";
    const qrToken = hasQr ? extractQrTokenFromInput(params.qrCode) : null;
    const txId =
      typeof params.transactionId === "string" && params.transactionId.trim().length > 0
        ? params.transactionId.trim()
        : null;

    if (!qrToken && !txId) {
      throw new AppError(
        400,
        "MISSING_RETURN_IDENTIFIER",
        "Either a valid QR code or a transaction ID is required to return a book."
      );
    }

    if (txId && !qrToken && params.actor.role !== "ADMIN") {
      throw new AppError(
        403,
        "QR_REQUIRED_FOR_RETURN",
        "Borrowers must scan or enter the physical copy's QR code to return a book."
      );
    }

    return this.db.$transaction(async (tx) => {
      let activeLoan;

      if (qrToken) {
        const copy = await tx.bookCopy.findUnique({
          where: { qrToken },
          select: { id: true, status: true, copyCode: true },
        });
        if (!copy) {
          throw new AppError(
            404,
            "QR_COPY_NOT_FOUND",
            "Invalid QR code: no matching physical book copy was found."
          );
        }

        activeLoan = await tx.borrowTransaction.findFirst({
          where: {
            bookCopyId: copy.id,
            returnedAt: null,
          },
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
          },
        });

        if (!activeLoan) {
          throw new AppError(
            409,
            "NO_ACTIVE_LOAN",
            `Copy ${copy.copyCode} is not currently borrowed or has already been returned.`
          );
        }
      } else {
        activeLoan = await tx.borrowTransaction.findUnique({
          where: { id: txId! },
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
          },
        });

        if (!activeLoan) {
          throw new AppError(404, "LOAN_NOT_FOUND", "Borrowing transaction not found.");
        }
        if (activeLoan.returnedAt !== null || activeLoan.status === "RETURNED") {
          throw new AppError(
            409,
            "ALREADY_RETURNED",
            "This borrowing transaction has already been returned."
          );
        }
      }

      if (params.actor.role !== "ADMIN" && activeLoan.borrowerId !== params.actor.id) {
        throw new AppError(
          403,
          "NOT_LOAN_BORROWER",
          "You can only return copies borrowed under your own account."
        );
      }

      const returnedAt = new Date();
      const returnedById = params.actor.role === "ADMIN" ? params.actor.id : null;

      // Atomic conditional update prevents concurrent duplicate return operations
      const claimedReturn = await tx.borrowTransaction.updateMany({
        where: {
          id: activeLoan.id,
          returnedAt: null,
        },
        data: {
          status: "RETURNED",
          returnedAt,
          returnedById,
          ...(params.notes ? { notes: params.notes } : {}),
        },
      });

      if (claimedReturn.count !== 1) {
        throw new AppError(
          409,
          "ALREADY_RETURNED",
          "This book copy was already returned."
        );
      }

      await tx.bookCopy.update({
        where: { id: activeLoan.bookCopyId },
        data: { status: "AVAILABLE" },
      });

      const counts = await syncBookCopyCounts(tx, activeLoan.bookCopy.bookId);

      const returnedBy =
        returnedById !== null
          ? {
              id: params.actor.id,
              name: params.actor.name,
              email: params.actor.email,
            }
          : null;

      return {
        transaction: {
          id: activeLoan.id,
          status: "RETURNED",
          isOverdue: false,
          issuedAt: activeLoan.issuedAt,
          dueDate: activeLoan.dueDate,
          returnedAt,
          notes: params.notes ?? activeLoan.notes,
          bookCopy: {
            id: activeLoan.bookCopy.id,
            copyCode: activeLoan.bookCopy.copyCode,
            status: "AVAILABLE",
            book: activeLoan.bookCopy.book,
          },
          borrower: activeLoan.borrower,
          issuedBy: activeLoan.issuedBy,
          returnedBy,
        },
        counts,
      };
    });
  }

  async getMyLoans(userId: string): Promise<{
    activeLoans: LoanTransactionDto[];
    history: LoanTransactionDto[];
    overdueCount: number;
    policy: CirculationPolicyDto;
  }> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true },
    });
    if (!user) {
      throw new AppError(404, "USER_NOT_FOUND", "User account not found.");
    }

    const [rows, policyRow] = await Promise.all([
      this.db.borrowTransaction.findMany({
        where: { borrowerId: userId },
        orderBy: [{ issuedAt: "desc" }],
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
          issuedBy: { select: { id: true, name: true, email: true } },
          returnedBy: { select: { id: true, name: true, email: true } },
        },
      }),
      this.db.circulationPolicy.findUnique({ where: { role: user.role } }),
    ]);

    const mapped: LoanTransactionDto[] = rows.map((row) => {
      const isOverdue = computeIsOverdue(row.status, row.dueDate, row.returnedAt);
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
        issuedBy: row.issuedBy,
        returnedBy: row.returnedBy,
      };
    });

    const activeLoans = mapped.filter((l) => l.returnedAt === null);
    const history = mapped.filter((l) => l.returnedAt !== null);
    const overdueCount = activeLoans.filter((l) => l.isOverdue).length;

    const policy: CirculationPolicyDto = policyRow
      ? {
          role: policyRow.role,
          loanDurationDays: policyRow.loanDurationDays,
          maxActiveLoans: policyRow.maxActiveLoans,
        }
      : {
          role: user.role,
          loanDurationDays: DEFAULT_LOAN_DAYS,
          maxActiveLoans: null,
        };

    return { activeLoans, history, overdueCount, policy };
  }
}

export const circulationService = new CirculationService();
