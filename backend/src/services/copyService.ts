import type { CopyStatus, Prisma, PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../lib/prisma.js";
import type { BookCopyAdminDto, BookCopyPublicDto } from "../types/auth.js";
import { AppError } from "../utils/errors.js";
import { analyticsService } from "./analyticsService.js";
import {
  SLOT_HIERARCHY_INCLUDE,
  type SlotWithHierarchy,
  mapShelfSlotToHierarchy,
} from "./locatorService.js";
import {
  buildBookCopyQrUrl,
  generateCopyCode,
  generateSecureQrToken,
  renderQrCodeAssets,
  resolvePublicAppBaseUrl,
} from "../utils/qr.js";

type DbOrTx = PrismaClient | Prisma.TransactionClient;

export async function syncBookCopyCounts(
  db: DbOrTx,
  bookId: string
): Promise<{ totalCopies: number; availableCopies: number }> {
  const [totalCopies, availableCopies] = await Promise.all([
    db.bookCopy.count({
      where: {
        bookId,
      },
    }),
    db.bookCopy.count({
      where: {
        bookId,
        status: "AVAILABLE",
      },
    }),
  ]);

  await db.book.update({
    where: { id: bookId },
    data: {
      totalCopies,
      availableCopies,
    },
  });

  analyticsService.invalidateCache();
  return { totalCopies, availableCopies };
}

export class CopyService {
  private readonly db: PrismaClient;

  constructor(db: PrismaClient = defaultPrisma) {
    this.db = db;
  }

  async listBookCopiesPublic(bookId: string): Promise<BookCopyPublicDto[]> {
    const book = await this.db.book.findUnique({
      where: { id: bookId },
      select: { id: true },
    });
    if (!book) {
      throw new AppError(404, "BOOK_NOT_FOUND", `No book found with id '${bookId}'.`);
    }

    const rows = await this.db.bookCopy.findMany({
      where: { bookId },
      orderBy: [{ status: "asc" }, { copyCode: "asc" }],
      select: {
        id: true,
        bookId: true,
        copyCode: true,
        status: true,
        condition: true,
        notes: true,
        createdAt: true,
        shelfSlot: {
          include: SLOT_HIERARCHY_INCLUDE,
        },
      },
    });

    return rows.map((row) => ({
      id: row.id,
      bookId: row.bookId,
      copyCode: row.copyCode,
      status: row.status,
      condition: row.condition,
      notes: row.notes,
      createdAt: row.createdAt,
      hasQrCode: true,
      location: row.shelfSlot
        ? mapShelfSlotToHierarchy(row.shelfSlot as SlotWithHierarchy)
        : null,
    }));
  }

  async registerCopies(
    bookId: string,
    input: { quantity: number; condition: string | null; notes: string | null }
  ): Promise<{
    copies: BookCopyAdminDto[];
    counts: { totalCopies: number; availableCopies: number };
  }> {
    return this.db.$transaction(async (tx) => {
      const book = await tx.book.findUnique({
        where: { id: bookId },
        select: {
          id: true,
          title: true,
          author: true,
          isbn: true,
          shelfLocation: true,
        },
      });
      if (!book) {
        throw new AppError(404, "BOOK_NOT_FOUND", `No book found with id '${bookId}'.`);
      }

      const existingCount = await tx.bookCopy.count({ where: { bookId } });
      const created: BookCopyAdminDto[] = [];

      for (let i = 0; i < input.quantity; i += 1) {
        const copy = await tx.bookCopy.create({
          data: {
            bookId,
            copyCode: generateCopyCode(book.title, existingCount + i + 1),
            qrToken: generateSecureQrToken(),
            status: "AVAILABLE",
            condition: input.condition,
            notes: input.notes,
          },
        });
        created.push({
          id: copy.id,
          bookId: copy.bookId,
          copyCode: copy.copyCode,
          qrToken: copy.qrToken,
          status: copy.status,
          condition: copy.condition,
          notes: copy.notes,
          hasQrCode: true,
          createdAt: copy.createdAt,
          book: {
            id: book.id,
            title: book.title,
            author: book.author,
            isbn: book.isbn,
            shelfLocation: book.shelfLocation,
          },
          activeTransaction: null,
        });
      }

      const counts = await syncBookCopyCounts(tx, bookId);
      return { copies: created, counts };
    });
  }

  async listAllCopiesAdmin(filters: {
    bookId?: string;
    status?: CopyStatus;
  }): Promise<BookCopyAdminDto[]> {
    const where: Prisma.BookCopyWhereInput = {};
    if (filters.bookId) {
      where.bookId = filters.bookId;
    }
    if (filters.status) {
      where.status = filters.status;
    }

    const rows = await this.db.bookCopy.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      take: 200,
      include: {
        book: {
          select: {
            id: true,
            title: true,
            author: true,
            isbn: true,
            shelfLocation: true,
          },
        },
        shelfSlot: {
          include: SLOT_HIERARCHY_INCLUDE,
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

    return rows.map((row) => {
      const activeTx = row.transactions[0];
      return {
        id: row.id,
        bookId: row.bookId,
        copyCode: row.copyCode,
        qrToken: row.qrToken,
        status: row.status,
        condition: row.condition,
        notes: row.notes,
        hasQrCode: true,
        location: (row as { shelfSlot?: SlotWithHierarchy | null }).shelfSlot
          ? mapShelfSlotToHierarchy(
              (row as { shelfSlot: SlotWithHierarchy }).shelfSlot
            )
          : null,
        createdAt: row.createdAt,
        book: row.book,
        activeTransaction: activeTx
          ? {
              id: activeTx.id,
              dueDate: activeTx.dueDate,
              borrower: activeTx.borrower,
            }
          : null,
      };
    });
  }

  async updateCopyAdmin(
    copyId: string,
    input: { status?: CopyStatus; condition?: string | null; notes?: string | null }
  ): Promise<{
    copy: BookCopyPublicDto;
    counts: { totalCopies: number; availableCopies: number };
  }> {
    return this.db.$transaction(async (tx) => {
      const existing = await tx.bookCopy.findUnique({
        where: { id: copyId },
      });
      if (!existing) {
        throw new AppError(404, "COPY_NOT_FOUND", "Physical book copy not found.");
      }

      if (input.status && existing.status === "BORROWED") {
        const activeLoan = await tx.borrowTransaction.findFirst({
          where: { bookCopyId: copyId, returnedAt: null },
          select: { id: true },
        });
        if (activeLoan) {
          throw new AppError(
            409,
            "COPY_CURRENTLY_BORROWED",
            "Cannot change status of a borrowed copy until its active loan is returned."
          );
        }
      }

      const data: Prisma.BookCopyUpdateInput = {};
      if (input.status !== undefined) data.status = input.status;
      if (input.condition !== undefined) data.condition = input.condition;
      if (input.notes !== undefined) data.notes = input.notes;

      const updated = await tx.bookCopy.update({
        where: { id: copyId },
        data,
        select: {
          id: true,
          bookId: true,
          copyCode: true,
          status: true,
          condition: true,
          notes: true,
          createdAt: true,
        },
      });

      const counts = await syncBookCopyCounts(tx, existing.bookId);
      return {
        copy: {
          ...updated,
          hasQrCode: true,
        },
        counts,
      };
    });
  }

  async getCopyQrCode(
    copyId: string,
    publicBaseUrl?: string
  ): Promise<{
    copyId: string;
    copyCode: string;
    qrToken: string;
    qrUrl: string;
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
  }> {
    const copy = await this.db.bookCopy.findUnique({
      where: { id: copyId },
      include: {
        book: {
          select: {
            id: true,
            title: true,
            author: true,
            isbn: true,
            shelfLocation: true,
          },
        },
      },
    });

    if (!copy) {
      throw new AppError(404, "COPY_NOT_FOUND", "Physical book copy not found.");
    }

    const baseUrl = publicBaseUrl ?? resolvePublicAppBaseUrl();
    const qrUrl = buildBookCopyQrUrl({
      baseUrl,
      bookId: copy.book.id,
      copyId: copy.id,
      qrToken: copy.qrToken,
    });
    const { qrPngDataUrl, qrSvg } = await renderQrCodeAssets(qrUrl);

    return {
      copyId: copy.id,
      copyCode: copy.copyCode,
      qrToken: copy.qrToken,
      qrUrl,
      status: copy.status,
      book: copy.book,
      qrPngDataUrl,
      qrSvg,
    };
  }
}

export const copyService = new CopyService();
