import type {
  Prisma,
  PrismaClient,
  ResourceChargeStatus,
  ResourceCopyStatus,
  ResourceDepositStatus,
  ResourceTransactionStatus,
  UserRole,
} from "@prisma/client";
import { prisma as defaultPrisma } from "../lib/prisma.js";
import type { PublicUser } from "../types/auth.js";
import type {
  BeyondBooksAnalyticsDto,
  ComputedResourceTransactionStatus,
  ResourceCategoryDto,
  ResourceCopyAdminDto,
  ResourceCopyPublicDto,
  ResourceDto,
  ResourceTransactionDto,
} from "../types/beyondBooks.js";
import { AppError } from "../utils/errors.js";
import { sanitizeText } from "../utils/validation.js";

type DbOrTx = PrismaClient | Prisma.TransactionClient;

function makeResourceSvgDataUrl(label: string, bgHex: string, iconPath: string): string {
  const safeLabel = label.replace(/[<>&"]/g, "");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bgHex}"/><stop offset="100%" stop-color="#0f172a"/></linearGradient></defs><rect width="320" height="180" rx="14" fill="url(#g)"/><circle cx="160" cy="74" r="36" fill="rgba(255,255,255,0.14)"/><g transform="translate(136,50) scale(2)" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${iconPath}</g><text x="160" y="144" text-anchor="middle" font-family="system-ui,sans-serif" font-size="14" font-weight="700" fill="#ffffff">${safeLabel}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function formatRemainingTime(
  dueAt: Date | null,
  status: ResourceTransactionStatus,
  dueSoonHours: number,
  now = new Date()
): {
  computedStatus: ComputedResourceTransactionStatus;
  isDueSoon: boolean;
  isOverdue: boolean;
  remainingHours: number | null;
  remainingLabel: string | null;
} {
  if (status !== "ISSUED" || !dueAt) {
    return {
      computedStatus: status,
      isDueSoon: false,
      isOverdue: false,
      remainingHours: null,
      remainingLabel: null,
    };
  }

  const diffMs = dueAt.getTime() - now.getTime();
  const absMinutes = Math.max(1, Math.round(Math.abs(diffMs) / (60 * 1000)));
  const hours = Number((diffMs / (60 * 60 * 1000)).toFixed(1));

  const formatDuration = (mins: number) => {
    const d = Math.floor(mins / (60 * 24));
    const h = Math.floor((mins % (60 * 24)) / 60);
    const m = mins % 60;
    if (d > 0) return `${d}d ${h}h`;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
  };

  if (diffMs < 0) {
    return {
      computedStatus: "OVERDUE",
      isDueSoon: false,
      isOverdue: true,
      remainingHours: hours,
      remainingLabel: `Overdue by ${formatDuration(absMinutes)}`,
    };
  }

  const isDueSoon = diffMs <= dueSoonHours * 60 * 60 * 1000;
  return {
    computedStatus: isDueSoon ? "DUE_SOON" : "ISSUED",
    isDueSoon,
    isOverdue: false,
    remainingHours: hours,
    remainingLabel: `${formatDuration(absMinutes)} remaining`,
  };
}

export async function syncResourceQuantities(
  db: DbOrTx,
  resourceId: string
): Promise<{ totalQuantity: number; availableQuantity: number }> {
  const [totalQuantity, availableQuantity] = await Promise.all([
    db.resourceCopy.count({ where: { resourceId } }),
    db.resourceCopy.count({ where: { resourceId, status: "AVAILABLE" } }),
  ]);

  await db.resource.update({
    where: { id: resourceId },
    data: { totalQuantity, availableQuantity },
  });

  return { totalQuantity, availableQuantity };
}

export class BeyondBooksService {
  private readonly db: PrismaClient;
  private initSeedPromise: Promise<void> | null = null;
  private seededChecked = false;

  constructor(db: PrismaClient = defaultPrisma) {
    this.db = db;
  }

  async ensureInitialCatalogue(): Promise<void> {
    if (this.seededChecked) return;
    if (this.initSeedPromise) {
      await this.initSeedPromise;
      return;
    }

    this.initSeedPromise = (async () => {
      try {
        if (!this.db?.resourceCategory?.count) {
          this.seededChecked = true;
          return;
        }
        const existingCount = await this.db.resourceCategory.count();
        if (existingCount > 0) {
          this.seededChecked = true;
          return;
        }

        const categories = [
          { name: "Audio Equipment", description: "Microphones, audio recorders, and sound accessories" },
          { name: "Video Equipment", description: "Tripods, webcams, and recording gear" },
          { name: "Presentation Equipment", description: "Projectors, remotes, and seminar kits" },
          { name: "Computer Accessories", description: "HDMI adapters, hubs, and power cables" },
          { name: "Educational Tools", description: "Calculators and academic study hardware" },
          { name: "Laboratory Accessories", description: "Lab instruments and testing tools" },
          { name: "Other Resources", description: "Additional campus educational accessories" },
        ];

        const createdCats = new Map<string, string>();
        for (const cat of categories) {
          const row = await this.db.resourceCategory.upsert({
            where: { slug: slugify(cat.name) },
            create: {
              name: cat.name,
              slug: slugify(cat.name),
              description: cat.description,
            },
            update: {},
          });
          createdCats.set(cat.name, row.id);
        }

        const initialResources = [
          {
            category: "Video Equipment",
            name: "Tripod",
            description: "Adjustable lightweight camera & smartphone tripod for project recordings and presentations.",
            imageUrl: makeResourceSvgDataUrl("Studio Tripod", "#1d4ed8", '<path d="M12 3v9M5 21l7-9 7 9M9 6h6"/>'),
            durationHours: 48,
            copies: ["TRIPOD-001", "TRIPOD-002", "TRIPOD-003"],
          },
          {
            category: "Audio Equipment",
            name: "Wireless Microphone",
            description: "Clip-on wireless lapel microphone kit for lectures, demos, and seminar video capture.",
            imageUrl: makeResourceSvgDataUrl("Wireless Mic", "#7c3aed", '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v4M8 21h8"/>'),
            durationHours: 24,
            copies: ["MIC-001", "MIC-002"],
          },
          {
            category: "Computer Accessories",
            name: "HDMI Adapter",
            description: "USB-C to HDMI 4K display adapter for classroom projectors and lab monitors.",
            imageUrl: makeResourceSvgDataUrl("HDMI Adapter", "#0f766e", '<rect x="4" y="7" width="16" height="10" rx="2"/><path d="M8 7V4M16 7V4M12 17v3"/>'),
            durationHours: 24,
            copies: ["HDMI-001", "HDMI-002", "HDMI-003"],
          },
          {
            category: "Educational Tools",
            name: "Scientific Calculator",
            description: "Non-programmable scientific calculator approved for engineering and mathematics coursework.",
            imageUrl: makeResourceSvgDataUrl("Scientific Calculator", "#0369a1", '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 11h2M14 11h2M8 15h2M14 15h2"/>'),
            durationHours: 72,
            copies: ["CALC-001", "CALC-002", "CALC-003"],
          },
          {
            category: "Presentation Equipment",
            name: "Projector",
            description: "Compact HD portable seminar projector with HDMI and carrying case.",
            imageUrl: makeResourceSvgDataUrl("Portable Projector", "#4338ca", '<rect x="2" y="7" width="20" height="10" rx="2"/><circle cx="15" cy="12" r="3"/><path d="M6 12h2"/>'),
            durationHours: 8,
            copies: ["PROJ-001", "PROJ-002"],
          },
          {
            category: "Presentation Equipment",
            name: "Presentation Remote",
            description: "Wireless slide clicker with laser pointer and USB receiver.",
            imageUrl: makeResourceSvgDataUrl("Presenter Remote", "#b45309", '<rect x="8" y="3" width="8" height="18" rx="4"/><circle cx="12" cy="8" r="1.5"/>'),
            durationHours: 24,
            copies: ["REMOTE-001", "REMOTE-002"],
          },
          {
            category: "Video Equipment",
            name: "Webcam",
            description: "1080p USB conference webcam with dual stereo microphones for remote viva & study rooms.",
            imageUrl: makeResourceSvgDataUrl("HD Webcam", "#047857", '<circle cx="12" cy="10" r="6"/><circle cx="12" cy="10" r="2"/><path d="M7 20h10M12 16v4"/>'),
            durationHours: 48,
            copies: ["WEBCAM-001", "WEBCAM-002"],
          },
          {
            category: "Computer Accessories",
            name: "Extension Cable",
            description: "Heavy-duty surge-protected 4-socket power extension cord for seminar tables.",
            imageUrl: makeResourceSvgDataUrl("Extension Cable", "#475569", '<path d="M5 12h14M12 5v14"/><rect x="3" y="8" width="18" height="8" rx="2"/>'),
            durationHours: 24,
            copies: ["CABLE-001", "CABLE-002"],
          },
          {
            category: "Audio Equipment",
            name: "Audio Recording Equipment",
            description: "Portable stereo digital voice recorder for interviews and lecture archiving.",
            imageUrl: makeResourceSvgDataUrl("Audio Recorder", "#9333ea", '<rect x="7" y="2" width="10" height="20" rx="2"/><circle cx="12" cy="14" r="2.5"/><path d="M10 6h4"/>'),
            durationHours: 48,
            copies: ["RECORDER-001", "RECORDER-002"],
          },
        ];

        for (const item of initialResources) {
          const catId = createdCats.get(item.category);
          if (!catId) continue;

          const createdRes = await this.db.resource.create({
            data: {
              categoryId: catId,
              name: item.name,
              description: item.description,
              imageUrl: item.imageUrl,
              isFree: true,
              borrowingFee: 0,
              depositRequired: false,
              refundableDeposit: 0,
              latePenaltyPerHour: 0,
              damageCharge: 0,
              lostReplacementCost: 0,
              durationHours: item.durationHours,
              dueSoonHours: Math.min(4, Math.max(1, Math.floor(item.durationHours / 4))),
              requiresApproval: false,
              eligibleRoles: ["STUDENT", "FACULTY", "ADMIN"],
              totalQuantity: item.copies.length,
              availableQuantity: item.copies.length,
              isArchived: false,
            },
          });

          for (const code of item.copies) {
            await this.db.resourceCopy.create({
              data: {
                resourceId: createdRes.id,
                copyCode: code,
                status: "AVAILABLE",
                condition: "Good",
              },
            });
          }
        }
        this.seededChecked = true;
      } catch {
        this.seededChecked = true;
      } finally {
        this.initSeedPromise = null;
      }
    })();

    await this.initSeedPromise;
  }

  private mapResource(row: any): ResourceDto {
    return {
      id: row.id,
      categoryId: row.categoryId,
      categoryName: row.category?.name ?? "Uncategorized",
      name: row.name,
      description: row.description,
      imageUrl: row.imageUrl ?? null,
      isFree: row.isFree,
      borrowingFee: row.borrowingFee,
      depositRequired: row.depositRequired,
      refundableDeposit: row.refundableDeposit,
      latePenaltyPerHour: row.latePenaltyPerHour,
      damageCharge: row.damageCharge,
      lostReplacementCost: row.lostReplacementCost,
      durationHours: row.durationHours,
      dueSoonHours: row.dueSoonHours,
      requiresApproval: row.requiresApproval,
      eligibleRoles: row.eligibleRoles,
      totalQuantity: row.totalQuantity,
      availableQuantity: row.availableQuantity,
      isArchived: row.isArchived,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private mapTransaction(row: any, now = new Date()): ResourceTransactionDto {
    const dueSoonHours = row.resource?.dueSoonHours ?? 4;
    const timing = formatRemainingTime(row.dueAt ?? null, row.status, dueSoonHours, now);

    return {
      id: row.id,
      resourceId: row.resourceId,
      resourceCopyId: row.resourceCopyId ?? null,
      status: row.status,
      computedStatus: timing.computedStatus,
      isDueSoon: timing.isDueSoon,
      isOverdue: timing.isOverdue,
      remainingHours: timing.remainingHours,
      remainingLabel: timing.remainingLabel,
      requestedAt: row.requestedAt,
      approvedAt: row.approvedAt ?? null,
      issuedAt: row.issuedAt ?? null,
      dueAt: row.dueAt ?? null,
      returnedAt: row.returnedAt ?? null,
      returnCondition: row.returnCondition ?? null,
      notes: row.notes ?? null,
      depositAmount: row.depositAmount,
      depositStatus: row.depositStatus,
      borrowingFeeAmount: row.borrowingFeeAmount,
      penaltyAmount: row.penaltyAmount,
      damageAmount: row.damageAmount,
      chargeStatus: row.chargeStatus,
      resource: {
        id: row.resource.id,
        name: row.resource.name,
        imageUrl: row.resource.imageUrl ?? null,
        categoryName: row.resource.category?.name ?? "Resource",
        isFree: row.resource.isFree,
        durationHours: row.resource.durationHours,
        depositRequired: row.resource.depositRequired,
        refundableDeposit: row.resource.refundableDeposit,
      },
      copy: row.resourceCopy
        ? {
            id: row.resourceCopy.id,
            copyCode: row.resourceCopy.copyCode,
            status: row.resourceCopy.status,
          }
        : null,
      ...(row.borrower
        ? {
            borrower: {
              id: row.borrower.id,
              name: row.borrower.name,
              memberId: row.borrower.memberId ?? null,
              role: row.borrower.role,
              department: row.borrower.department ?? null,
            },
          }
        : {}),
      ...(Array.isArray(row.auditLogs)
        ? {
            auditLogs: row.auditLogs.map((a: any) => ({
              id: a.id,
              action: a.action,
              details: a.details,
              actorName: a.actor?.name ?? "Admin",
              actorRole: a.actor?.role ?? "ADMIN",
              createdAt: a.createdAt,
            })),
          }
        : {}),
    };
  }

  async listCategories(): Promise<ResourceCategoryDto[]> {
    await this.ensureInitialCatalogue();
    const cats = await this.db.resourceCategory.findMany({
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: { resources: true },
        },
      },
    });
    return cats.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      description: c.description ?? null,
      resourceCount: c._count.resources,
      createdAt: c.createdAt,
    }));
  }

  async createCategory(input: {
    name: string;
    description?: string | null;
  }): Promise<ResourceCategoryDto> {
    const cleanName = sanitizeText(input.name).slice(0, 80);
    if (cleanName.length < 2) {
      throw new AppError(400, "INVALID_CATEGORY", "Category name must be at least 2 characters.");
    }
    const slug = slugify(cleanName);
    const existing = await this.db.resourceCategory.findFirst({
      where: { OR: [{ name: cleanName }, { slug }] },
    });
    if (existing) {
      throw new AppError(409, "CATEGORY_EXISTS", `Category "${cleanName}" already exists.`);
    }

    const created = await this.db.resourceCategory.create({
      data: {
        name: cleanName,
        slug,
        description: input.description ? sanitizeText(input.description).slice(0, 240) : null,
      },
    });
    return {
      id: created.id,
      name: created.name,
      slug: created.slug,
      description: created.description ?? null,
      resourceCount: 0,
      createdAt: created.createdAt,
    };
  }

  async listResources(filters: {
    q?: string;
    categoryId?: string;
    availableOnly?: boolean;
    freeOnly?: boolean;
    depositRequired?: boolean;
    includeArchived?: boolean;
  }): Promise<ResourceDto[]> {
    await this.ensureInitialCatalogue();
    const where: Prisma.ResourceWhereInput = {
      ...(filters.includeArchived ? {} : { isArchived: false }),
      ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
      ...(filters.availableOnly ? { availableQuantity: { gt: 0 } } : {}),
      ...(filters.freeOnly === true ? { isFree: true } : {}),
      ...(filters.freeOnly === false ? { isFree: false } : {}),
      ...(typeof filters.depositRequired === "boolean"
        ? { depositRequired: filters.depositRequired }
        : {}),
      ...(filters.q && filters.q.trim().length > 0
        ? {
            OR: [
              { name: { contains: filters.q.trim(), mode: "insensitive" } },
              { description: { contains: filters.q.trim(), mode: "insensitive" } },
              { category: { name: { contains: filters.q.trim(), mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const rows = await this.db.resource.findMany({
      where,
      orderBy: [{ availableQuantity: "desc" }, { name: "asc" }],
      include: { category: true },
    });
    return rows.map((r) => this.mapResource(r));
  }

  async getResourceDetails(resourceId: string): Promise<{
    resource: ResourceDto;
    copies: ResourceCopyPublicDto[];
  }> {
    await this.ensureInitialCatalogue();
    const row = await this.db.resource.findUnique({
      where: { id: resourceId },
      include: {
        category: true,
        copies: {
          orderBy: [{ status: "asc" }, { copyCode: "asc" }],
          select: {
            id: true,
            resourceId: true,
            copyCode: true,
            status: true,
            condition: true,
            notes: true,
          },
        },
      },
    });
    if (!row) {
      throw new AppError(404, "RESOURCE_NOT_FOUND", "Resource not found.");
    }
    return {
      resource: this.mapResource(row),
      copies: row.copies,
    };
  }

  async createResource(
    input: {
      name: string;
      categoryId: string;
      description: string;
      imageUrl?: string | null;
      isFree: boolean;
      borrowingFee: number;
      depositRequired: boolean;
      refundableDeposit: number;
      latePenaltyPerHour: number;
      damageCharge: number;
      lostReplacementCost: number;
      durationHours: number;
      dueSoonHours?: number;
      requiresApproval: boolean;
      eligibleRoles: UserRole[];
      initialCopiesCount?: number;
      copyPrefix?: string;
    },
    actor: PublicUser
  ): Promise<ResourceDto> {
    const category = await this.db.resourceCategory.findUnique({
      where: { id: input.categoryId },
    });
    if (!category) {
      throw new AppError(404, "CATEGORY_NOT_FOUND", "Resource category not found.");
    }

    const qty = Math.max(0, Math.min(50, Math.floor(input.initialCopiesCount ?? 1)));
    const prefix = slugify(input.copyPrefix || input.name)
      .toUpperCase()
      .replace(/-/g, "")
      .slice(0, 8) || "RES";

    const created = await this.db.$transaction(async (tx) => {
      const resource = await tx.resource.create({
        data: {
          categoryId: input.categoryId,
          name: sanitizeText(input.name).slice(0, 120),
          description: sanitizeText(input.description).slice(0, 1000),
          imageUrl: input.imageUrl ?? null,
          isFree: input.isFree,
          borrowingFee: input.isFree ? 0 : Math.max(0, input.borrowingFee),
          depositRequired: input.depositRequired,
          refundableDeposit: input.depositRequired
            ? Math.max(0, input.refundableDeposit)
            : 0,
          latePenaltyPerHour: Math.max(0, input.latePenaltyPerHour),
          damageCharge: Math.max(0, input.damageCharge),
          lostReplacementCost: Math.max(0, input.lostReplacementCost),
          durationHours: Math.max(1, Math.min(24 * 60, input.durationHours)),
          dueSoonHours: Math.max(
            1,
            Math.min(48, (input.dueSoonHours ?? Math.floor(input.durationHours / 4)) || 1)
          ),
          requiresApproval: input.requiresApproval,
          eligibleRoles:
            input.eligibleRoles.length > 0
              ? input.eligibleRoles
              : ["STUDENT", "FACULTY", "ADMIN"],
          totalQuantity: qty,
          availableQuantity: qty,
        },
        include: { category: true },
      });

      const stamp = Date.now().toString(36).slice(-3).toUpperCase();
      for (let i = 1; i <= qty; i += 1) {
        const num = String(i).padStart(3, "0");
        const candidateCode = `${prefix}-${num}`;
        const collision = await tx.resourceCopy.findUnique({
          where: { copyCode: candidateCode },
        });
        await tx.resourceCopy.create({
          data: {
            resourceId: resource.id,
            copyCode: collision ? `${prefix}-${stamp}-${num}` : candidateCode,
            status: "AVAILABLE",
            condition: "Good",
          },
        });
      }

      await tx.resourceAuditLog.create({
        data: {
          resourceId: resource.id,
          actorId: actor.id,
          action: "RESOURCE_CREATED",
          details: `Created resource "${resource.name}" with ${qty} initial copy/copies.`,
        },
      });

      return resource;
    });

    return this.mapResource(created);
  }

  async updateResource(
    resourceId: string,
    input: Partial<{
      name: string;
      categoryId: string;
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
      isArchived: boolean;
    }>,
    actor: PublicUser
  ): Promise<ResourceDto> {
    const existing = await this.db.resource.findUnique({
      where: { id: resourceId },
    });
    if (!existing) {
      throw new AppError(404, "RESOURCE_NOT_FOUND", "Resource not found.");
    }

    const updated = await this.db.$transaction(async (tx) => {
      const nextIsFree = input.isFree !== undefined ? input.isFree : existing.isFree;
      const nextDepositReq =
        input.depositRequired !== undefined
          ? input.depositRequired
          : existing.depositRequired;

      const row = await tx.resource.update({
        where: { id: resourceId },
        data: {
          ...(input.categoryId ? { categoryId: input.categoryId } : {}),
          ...(input.name ? { name: sanitizeText(input.name).slice(0, 120) } : {}),
          ...(input.description
            ? { description: sanitizeText(input.description).slice(0, 1000) }
            : {}),
          ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
          ...(input.isFree !== undefined ? { isFree: input.isFree } : {}),
          borrowingFee: nextIsFree
            ? 0
            : Math.max(0, input.borrowingFee ?? existing.borrowingFee),
          ...(input.depositRequired !== undefined
            ? { depositRequired: input.depositRequired }
            : {}),
          refundableDeposit: nextDepositReq
            ? Math.max(0, input.refundableDeposit ?? existing.refundableDeposit)
            : 0,
          ...(input.latePenaltyPerHour !== undefined
            ? { latePenaltyPerHour: Math.max(0, input.latePenaltyPerHour) }
            : {}),
          ...(input.damageCharge !== undefined
            ? { damageCharge: Math.max(0, input.damageCharge) }
            : {}),
          ...(input.lostReplacementCost !== undefined
            ? { lostReplacementCost: Math.max(0, input.lostReplacementCost) }
            : {}),
          ...(input.durationHours !== undefined
            ? { durationHours: Math.max(1, input.durationHours) }
            : {}),
          ...(input.dueSoonHours !== undefined
            ? { dueSoonHours: Math.max(1, input.dueSoonHours) }
            : {}),
          ...(input.requiresApproval !== undefined
            ? { requiresApproval: input.requiresApproval }
            : {}),
          ...(input.eligibleRoles ? { eligibleRoles: input.eligibleRoles } : {}),
          ...(input.isArchived !== undefined ? { isArchived: input.isArchived } : {}),
        },
        include: { category: true },
      });

      await tx.resourceAuditLog.create({
        data: {
          resourceId: resourceId,
          actorId: actor.id,
          action: "RESOURCE_UPDATED",
          details: `Updated resource settings/policy for "${row.name}".`,
        },
      });

      return row;
    });

    return this.mapResource(updated);
  }

  async addCopies(
    resourceId: string,
    input: { quantity: number; condition?: string; notes?: string; prefix?: string },
    actor: PublicUser
  ): Promise<{ copies: ResourceCopyPublicDto[]; counts: { totalQuantity: number; availableQuantity: number } }> {
    const resource = await this.db.resource.findUnique({ where: { id: resourceId } });
    if (!resource) {
      throw new AppError(404, "RESOURCE_NOT_FOUND", "Resource not found.");
    }

    const qty = Math.max(1, Math.min(30, Math.floor(input.quantity)));
    const prefix =
      slugify(input.prefix || resource.name)
        .toUpperCase()
        .replace(/-/g, "")
        .slice(0, 8) || "RES";

    return this.db.$transaction(async (tx) => {
      const existingCount = await tx.resourceCopy.count({ where: { resourceId } });
      const created: ResourceCopyPublicDto[] = [];
      const randTag = Math.random().toString(36).slice(2, 5).toUpperCase();

      for (let i = 1; i <= qty; i += 1) {
        const seq = String(existingCount + i).padStart(3, "0");
        const candidate = `${prefix}-${seq}`;
        const dup = await tx.resourceCopy.findUnique({ where: { copyCode: candidate } });
        const row = await tx.resourceCopy.create({
          data: {
            resourceId,
            copyCode: dup ? `${prefix}-${seq}-${randTag}` : candidate,
            status: "AVAILABLE",
            condition: input.condition ? sanitizeText(input.condition).slice(0, 100) : "Good",
            notes: input.notes ? sanitizeText(input.notes).slice(0, 240) : null,
          },
          select: {
            id: true,
            resourceId: true,
            copyCode: true,
            status: true,
            condition: true,
            notes: true,
          },
        });
        created.push(row);
      }

      const counts = await syncResourceQuantities(tx, resourceId);
      await tx.resourceAuditLog.create({
        data: {
          resourceId,
          actorId: actor.id,
          action: "COPIES_ADDED",
          details: `Added ${qty} physical copy/copies to "${resource.name}".`,
        },
      });

      return { copies: created, counts };
    });
  }

  async updateCopyAdmin(
    copyId: string,
    input: { status?: ResourceCopyStatus; condition?: string | null; notes?: string | null },
    actor: PublicUser
  ): Promise<{ copy: ResourceCopyPublicDto; counts: { totalQuantity: number; availableQuantity: number } }> {
    const existing = await this.db.resourceCopy.findUnique({
      where: { id: copyId },
      include: { resource: { select: { name: true } } },
    });
    if (!existing) {
      throw new AppError(404, "COPY_NOT_FOUND", "Resource physical copy not found.");
    }

    if (
      existing.status === "BORROWED" &&
      input.status &&
      input.status !== "BORROWED"
    ) {
      const activeTx = await this.db.resourceBorrowTransaction.findFirst({
        where: { resourceCopyId: copyId, status: "ISSUED", returnedAt: null },
      });
      if (activeTx) {
        throw new AppError(
          409,
          "COPY_CURRENTLY_ISSUED",
          "Cannot change copy status while an active borrowing transaction exists. Record return first."
        );
      }
    }

    return this.db.$transaction(async (tx) => {
      const updated = await tx.resourceCopy.update({
        where: { id: copyId },
        data: {
          ...(input.status ? { status: input.status } : {}),
          ...(input.condition !== undefined ? { condition: input.condition } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
        },
        select: {
          id: true,
          resourceId: true,
          copyCode: true,
          status: true,
          condition: true,
          notes: true,
        },
      });

      const counts = await syncResourceQuantities(tx, existing.resourceId);
      await tx.resourceAuditLog.create({
        data: {
          resourceId: existing.resourceId,
          actorId: actor.id,
          action: "COPY_UPDATED",
          details: `Copy ${existing.copyCode} (${existing.resource.name}) updated to ${updated.status}.`,
        },
      });

      return { copy: updated, counts };
    });
  }

  async listAdminCopies(resourceId?: string): Promise<ResourceCopyAdminDto[]> {
    const now = new Date();
    const rows = await this.db.resourceCopy.findMany({
      where: resourceId ? { resourceId } : {},
      orderBy: [{ resource: { name: "asc" } }, { copyCode: "asc" }],
      include: {
        resource: { include: { category: true } },
        transactions: {
          where: { status: "ISSUED", returnedAt: null },
          take: 1,
          include: {
            borrower: {
              select: { id: true, name: true, memberId: true, role: true },
            },
          },
        },
      },
    });

    return rows.map((c) => {
      const activeTx = c.transactions[0];
      const timing = activeTx
        ? formatRemainingTime(
            activeTx.dueAt ?? null,
            activeTx.status,
            c.resource.dueSoonHours,
            now
          )
        : null;

      return {
        id: c.id,
        resourceId: c.resourceId,
        copyCode: c.copyCode,
        status: c.status,
        condition: c.condition ?? null,
        notes: c.notes ?? null,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        resource: {
          id: c.resource.id,
          name: c.resource.name,
          categoryName: c.resource.category?.name ?? "Resource",
        },
        currentBorrower: activeTx
          ? {
              transactionId: activeTx.id,
              userId: activeTx.borrower.id,
              name: activeTx.borrower.name,
              memberId: activeTx.borrower.memberId ?? null,
              role: activeTx.borrower.role,
              issuedAt: activeTx.issuedAt ?? null,
              dueAt: activeTx.dueAt ?? null,
              computedStatus: timing!.computedStatus,
              remainingLabel: timing!.remainingLabel,
            }
          : null,
      };
    });
  }

  async borrowOrRequestResource(params: {
    resourceId: string;
    preferredCopyId?: string;
    notes?: string | null;
    actor: PublicUser;
  }): Promise<{
    transaction: ResourceTransactionDto;
    counts: { totalQuantity: number; availableQuantity: number };
  }> {
    const { resourceId, preferredCopyId, notes, actor } = params;

    return this.db.$transaction(async (tx) => {
      const resource = await tx.resource.findUnique({
        where: { id: resourceId },
        include: { category: true },
      });
      if (!resource) {
        throw new AppError(404, "RESOURCE_NOT_FOUND", "Resource not found.");
      }
      if (resource.isArchived) {
        throw new AppError(
          409,
          "RESOURCE_ARCHIVED",
          "This resource is currently archived and unavailable for borrowing."
        );
      }
      if (!resource.eligibleRoles.includes(actor.role)) {
        throw new AppError(
          403,
          "ROLE_NOT_ELIGIBLE",
          `Your role (${actor.role}) is not eligible to borrow "${resource.name}".`
        );
      }

      const depositAmount =
        resource.depositRequired && resource.refundableDeposit > 0
          ? resource.refundableDeposit
          : 0;
      const feeAmount =
        !resource.isFree && resource.borrowingFee > 0 ? resource.borrowingFee : 0;

      if (resource.requiresApproval) {
        const availableCount = await tx.resourceCopy.count({
          where: { resourceId, status: "AVAILABLE" },
        });
        if (availableCount === 0) {
          throw new AppError(
            409,
            "NO_COPIES_AVAILABLE",
            `No physical copies of "${resource.name}" are currently available.`
          );
        }

        const createdReq = await tx.resourceBorrowTransaction.create({
          data: {
            resourceId,
            borrowerId: actor.id,
            status: "REQUESTED",
            notes: notes ? sanitizeText(notes).slice(0, 300) : null,
            depositAmount,
            depositStatus: depositAmount > 0 ? "PENDING" : "NOT_REQUIRED",
            borrowingFeeAmount: feeAmount,
            chargeStatus: feeAmount > 0 ? "PENDING" : "NOT_APPLICABLE",
          },
          include: {
            resource: { include: { category: true } },
            resourceCopy: true,
            borrower: {
              select: { id: true, name: true, memberId: true, role: true, department: true },
            },
          },
        });

        await tx.resourceAuditLog.create({
          data: {
            transactionId: createdReq.id,
            resourceId,
            actorId: actor.id,
            action: "REQUEST_CREATED",
            details: `${actor.name} (${actor.role}) requested "${resource.name}".`,
          },
        });

        const counts = await syncResourceQuantities(tx, resourceId);
        return {
          transaction: this.mapTransaction(createdReq),
          counts,
        };
      }

      // Atomic immediate issue: claim a single AVAILABLE copy safely
      const candidateCopy = preferredCopyId
        ? await tx.resourceCopy.findFirst({
            where: { id: preferredCopyId, resourceId },
          })
        : await tx.resourceCopy.findFirst({
            where: { resourceId, status: "AVAILABLE" },
            orderBy: { copyCode: "asc" },
          });

      if (!candidateCopy || candidateCopy.status !== "AVAILABLE") {
        throw new AppError(
          409,
          "NO_COPIES_AVAILABLE",
          `No eligible physical copies of "${resource.name}" are currently available.`
        );
      }

      const claimed = await tx.resourceCopy.updateMany({
        where: { id: candidateCopy.id, status: "AVAILABLE" },
        data: { status: "BORROWED" },
      });

      if (claimed.count !== 1) {
        throw new AppError(
          409,
          "CONCURRENT_BORROW_CONFLICT",
          "This physical copy was just assigned to another borrower. Please try again."
        );
      }

      const now = new Date();
      const dueAt = new Date(now.getTime() + resource.durationHours * 60 * 60 * 1000);

      const createdTx = await tx.resourceBorrowTransaction.create({
        data: {
          resourceId,
          resourceCopyId: candidateCopy.id,
          borrowerId: actor.id,
          status: "ISSUED",
          approvedAt: now,
          issuedAt: now,
          dueAt,
          notes: notes ? sanitizeText(notes).slice(0, 300) : null,
          depositAmount,
          depositStatus: depositAmount > 0 ? "HELD" : "NOT_REQUIRED",
          borrowingFeeAmount: feeAmount,
          chargeStatus: feeAmount > 0 ? "PENDING" : "NOT_APPLICABLE",
        },
        include: {
          resource: { include: { category: true } },
          resourceCopy: true,
          borrower: {
            select: { id: true, name: true, memberId: true, role: true, department: true },
          },
        },
      });

      const counts = await syncResourceQuantities(tx, resourceId);

      await tx.resourceAuditLog.create({
        data: {
          transactionId: createdTx.id,
          resourceId,
          actorId: actor.id,
          action: "RESOURCE_ISSUED",
          details: `Issued copy ${candidateCopy.copyCode} of "${resource.name}" to ${actor.name} (${actor.role}). Due ${dueAt.toISOString()}.`,
        },
      });

      return {
        transaction: this.mapTransaction(createdTx, now),
        counts,
      };
    });
  }

  async getMyTransactions(userId: string): Promise<ResourceTransactionDto[]> {
    const now = new Date();
    const rows = await this.db.resourceBorrowTransaction.findMany({
      where: { borrowerId: userId },
      orderBy: [{ requestedAt: "desc" }],
      include: {
        resource: { include: { category: true } },
        resourceCopy: true,
      },
    });
    return rows.map((r) => this.mapTransaction(r, now));
  }

  async cancelMyRequest(txId: string, actor: PublicUser): Promise<ResourceTransactionDto> {
    return this.db.$transaction(async (tx) => {
      const existing = await tx.resourceBorrowTransaction.findUnique({
        where: { id: txId },
        include: { resource: { include: { category: true } }, resourceCopy: true },
      });
      if (!existing) {
        throw new AppError(404, "TRANSACTION_NOT_FOUND", "Borrowing request not found.");
      }
      if (existing.borrowerId !== actor.id && actor.role !== "ADMIN") {
        throw new AppError(403, "FORBIDDEN", "You can only cancel your own resource requests.");
      }
      if (existing.status !== "REQUESTED" && existing.status !== "APPROVED") {
        throw new AppError(
          409,
          "CANNOT_CANCEL",
          "Only pending requested or approved reservations can be cancelled before issue."
        );
      }

      const updated = await tx.resourceBorrowTransaction.update({
        where: { id: txId },
        data: {
          status: "CANCELLED",
          depositStatus:
            existing.depositStatus === "PENDING" ? "NOT_REQUIRED" : existing.depositStatus,
          chargeStatus:
            existing.chargeStatus === "PENDING" ? "NOT_APPLICABLE" : existing.chargeStatus,
        },
        include: { resource: { include: { category: true } }, resourceCopy: true },
      });

      await tx.resourceAuditLog.create({
        data: {
          transactionId: txId,
          resourceId: existing.resourceId,
          actorId: actor.id,
          action: "REQUEST_CANCELLED",
          details: `Cancelled by ${actor.name} (${actor.role}).`,
        },
      });

      return this.mapTransaction(updated);
    });
  }

  async listAdminTransactions(filters: {
    status?: string;
    role?: UserRole;
    resourceId?: string;
    q?: string;
    activeOnly?: boolean;
    overdueOnly?: boolean;
  }): Promise<ResourceTransactionDto[]> {
    const now = new Date();
    const rows = await this.db.resourceBorrowTransaction.findMany({
      where: {
        ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
        ...(filters.activeOnly ? { status: "ISSUED", returnedAt: null } : {}),
        ...(filters.overdueOnly
          ? { status: "ISSUED", returnedAt: null, dueAt: { lt: now } }
          : {}),
        ...(filters.role ? { borrower: { role: filters.role } } : {}),
      },
      orderBy: [{ requestedAt: "desc" }],
      take: 250,
      include: {
        resource: { include: { category: true } },
        resourceCopy: true,
        borrower: {
          select: { id: true, name: true, memberId: true, role: true, department: true },
        },
        auditLogs: {
          orderBy: { createdAt: "desc" },
          take: 10,
          include: {
            actor: { select: { name: true, role: true } },
          },
        },
      },
    });

    let mapped = rows.map((r) => this.mapTransaction(r, now));
    if (filters.status) {
      mapped = mapped.filter((t) => t.computedStatus === filters.status || t.status === filters.status);
    }
    if (filters.q && filters.q.trim().length > 0) {
      const q = filters.q.trim().toLowerCase();
      mapped = mapped.filter(
        (t) =>
          t.resource.name.toLowerCase().includes(q) ||
          (t.copy?.copyCode.toLowerCase().includes(q) ?? false) ||
          (t.borrower?.name.toLowerCase().includes(q) ?? false) ||
          (t.borrower?.memberId?.toLowerCase().includes(q) ?? false)
      );
    }
    return mapped;
  }

  async approveTransaction(txId: string, admin: PublicUser): Promise<ResourceTransactionDto> {
    return this.db.$transaction(async (tx) => {
      const existing = await tx.resourceBorrowTransaction.findUnique({
        where: { id: txId },
      });
      if (!existing) {
        throw new AppError(404, "TRANSACTION_NOT_FOUND", "Resource transaction not found.");
      }
      if (existing.status !== "REQUESTED") {
        throw new AppError(409, "INVALID_STATUS_TRANSITION", "Only REQUESTED transactions can be approved.");
      }
      const updated = await tx.resourceBorrowTransaction.update({
        where: { id: txId },
        data: {
          status: "APPROVED",
          approvedById: admin.id,
          approvedAt: new Date(),
        },
        include: {
          resource: { include: { category: true } },
          resourceCopy: true,
          borrower: {
            select: { id: true, name: true, memberId: true, role: true, department: true },
          },
        },
      });
      await tx.resourceAuditLog.create({
        data: {
          transactionId: txId,
          resourceId: existing.resourceId,
          actorId: admin.id,
          action: "REQUEST_APPROVED",
          details: `Approved by Admin ${admin.name}.`,
        },
      });
      return this.mapTransaction(updated);
    });
  }

  async rejectTransaction(
    txId: string,
    admin: PublicUser,
    notes?: string | null
  ): Promise<ResourceTransactionDto> {
    return this.db.$transaction(async (tx) => {
      const existing = await tx.resourceBorrowTransaction.findUnique({
        where: { id: txId },
      });
      if (!existing) {
        throw new AppError(404, "TRANSACTION_NOT_FOUND", "Resource transaction not found.");
      }
      if (existing.status !== "REQUESTED" && existing.status !== "APPROVED") {
        throw new AppError(409, "INVALID_STATUS_TRANSITION", "Only pending requests can be rejected.");
      }
      const updated = await tx.resourceBorrowTransaction.update({
        where: { id: txId },
        data: {
          status: "REJECTED",
          depositStatus:
            existing.depositStatus === "PENDING" ? "NOT_REQUIRED" : existing.depositStatus,
          chargeStatus:
            existing.chargeStatus === "PENDING" ? "NOT_APPLICABLE" : existing.chargeStatus,
          ...(notes ? { notes: sanitizeText(notes).slice(0, 300) } : {}),
        },
        include: {
          resource: { include: { category: true } },
          resourceCopy: true,
          borrower: {
            select: { id: true, name: true, memberId: true, role: true, department: true },
          },
        },
      });
      await tx.resourceAuditLog.create({
        data: {
          transactionId: txId,
          resourceId: existing.resourceId,
          actorId: admin.id,
          action: "REQUEST_REJECTED",
          details: notes ? `Rejected: ${sanitizeText(notes)}` : `Rejected by Admin ${admin.name}.`,
        },
      });
      return this.mapTransaction(updated);
    });
  }

  async issueTransaction(
    txId: string,
    admin: PublicUser,
    copyId?: string
  ): Promise<{ transaction: ResourceTransactionDto; counts: { totalQuantity: number; availableQuantity: number } }> {
    return this.db.$transaction(async (tx) => {
      const existing = await tx.resourceBorrowTransaction.findUnique({
        where: { id: txId },
        include: { resource: { include: { category: true } } },
      });
      if (!existing) {
        throw new AppError(404, "TRANSACTION_NOT_FOUND", "Resource transaction not found.");
      }
      if (existing.status !== "REQUESTED" && existing.status !== "APPROVED") {
        throw new AppError(
          409,
          "INVALID_STATUS_TRANSITION",
          "Only REQUESTED or APPROVED requests can be issued."
        );
      }

      const candidate = copyId
        ? await tx.resourceCopy.findFirst({
            where: { id: copyId, resourceId: existing.resourceId },
          })
        : await tx.resourceCopy.findFirst({
            where: { resourceId: existing.resourceId, status: "AVAILABLE" },
            orderBy: { copyCode: "asc" },
          });

      if (!candidate || candidate.status !== "AVAILABLE") {
        throw new AppError(409, "NO_COPIES_AVAILABLE", "No available physical copy found to issue.");
      }

      const claimed = await tx.resourceCopy.updateMany({
        where: { id: candidate.id, status: "AVAILABLE" },
        data: { status: "BORROWED" },
      });
      if (claimed.count !== 1) {
        throw new AppError(409, "COPY_RACE_CONFLICT", "Physical copy was already assigned.");
      }

      const now = new Date();
      const dueAt = new Date(
        now.getTime() + existing.resource.durationHours * 60 * 60 * 1000
      );

      const updated = await tx.resourceBorrowTransaction.update({
        where: { id: txId },
        data: {
          resourceCopyId: candidate.id,
          status: "ISSUED",
          approvedById: existing.approvedById ?? admin.id,
          approvedAt: existing.approvedAt ?? now,
          issuedById: admin.id,
          issuedAt: now,
          dueAt,
          depositStatus:
            existing.depositAmount > 0 ? "HELD" : existing.depositStatus,
        },
        include: {
          resource: { include: { category: true } },
          resourceCopy: true,
          borrower: {
            select: { id: true, name: true, memberId: true, role: true, department: true },
          },
        },
      });

      const counts = await syncResourceQuantities(tx, existing.resourceId);
      await tx.resourceAuditLog.create({
        data: {
          transactionId: txId,
          resourceId: existing.resourceId,
          actorId: admin.id,
          action: "RESOURCE_ISSUED_BY_ADMIN",
          details: `Admin ${admin.name} issued copy ${candidate.copyCode}. Due ${dueAt.toISOString()}.`,
        },
      });

      return { transaction: this.mapTransaction(updated, now), counts };
    });
  }

  async returnTransaction(
    txId: string,
    admin: PublicUser,
    input: {
      returnCondition?: string | null;
      copyStatusAfterReturn?: ResourceCopyStatus;
      notes?: string | null;
    }
  ): Promise<{ transaction: ResourceTransactionDto; counts: { totalQuantity: number; availableQuantity: number } }> {
    return this.db.$transaction(async (tx) => {
      const existing = await tx.resourceBorrowTransaction.findUnique({
        where: { id: txId },
        include: {
          resource: { include: { category: true } },
          resourceCopy: true,
        },
      });
      if (!existing) {
        throw new AppError(404, "TRANSACTION_NOT_FOUND", "Resource transaction not found.");
      }
      if (existing.status !== "ISSUED" || existing.returnedAt !== null) {
        throw new AppError(409, "NOT_ISSUED", "Only active ISSUED transactions can be returned.");
      }

      const returnedAt = new Date();
      const nextCopyStatus: ResourceCopyStatus =
        input.copyStatusAfterReturn &&
        ["AVAILABLE", "MAINTENANCE", "DAMAGED", "LOST"].includes(
          input.copyStatusAfterReturn
        )
          ? input.copyStatusAfterReturn
          : "AVAILABLE";

      const claimedReturn = await tx.resourceBorrowTransaction.updateMany({
        where: { id: txId, status: "ISSUED", returnedAt: null },
        data: {
          status: "RETURNED",
          returnedAt,
          returnedById: admin.id,
          returnCondition: input.returnCondition
            ? sanitizeText(input.returnCondition).slice(0, 120)
            : "Good",
          depositStatus:
            existing.depositStatus === "HELD"
              ? "REFUND_PENDING"
              : existing.depositStatus,
          ...(input.notes ? { notes: sanitizeText(input.notes).slice(0, 300) } : {}),
        },
      });
      if (claimedReturn.count !== 1) {
        throw new AppError(409, "ALREADY_RETURNED", "Transaction was already returned.");
      }

      if (existing.resourceCopyId) {
        await tx.resourceCopy.update({
          where: { id: existing.resourceCopyId },
          data: {
            status: nextCopyStatus,
            ...(input.returnCondition
              ? { condition: sanitizeText(input.returnCondition).slice(0, 120) }
              : {}),
          },
        });
      }

      const counts = await syncResourceQuantities(tx, existing.resourceId);

      const updated = await tx.resourceBorrowTransaction.findUnique({
        where: { id: txId },
        include: {
          resource: { include: { category: true } },
          resourceCopy: true,
          borrower: {
            select: { id: true, name: true, memberId: true, role: true, department: true },
          },
        },
      });

      await tx.resourceAuditLog.create({
        data: {
          transactionId: txId,
          resourceId: existing.resourceId,
          actorId: admin.id,
          action: "RESOURCE_RETURNED",
          details: `Returned (${nextCopyStatus}) · Condition: ${input.returnCondition || "Good"}. Recorded by Admin ${admin.name}.`,
        },
      });

      return { transaction: this.mapTransaction(updated!, returnedAt), counts };
    });
  }

  async updateTransactionFinancials(
    txId: string,
    admin: PublicUser,
    input: {
      depositStatus?: ResourceDepositStatus;
      penaltyAmount?: number;
      damageAmount?: number;
      chargeStatus?: ResourceChargeStatus;
      notes?: string | null;
    }
  ): Promise<ResourceTransactionDto> {
    return this.db.$transaction(async (tx) => {
      const existing = await tx.resourceBorrowTransaction.findUnique({
        where: { id: txId },
      });
      if (!existing) {
        throw new AppError(404, "TRANSACTION_NOT_FOUND", "Resource transaction not found.");
      }

      const updated = await tx.resourceBorrowTransaction.update({
        where: { id: txId },
        data: {
          ...(input.depositStatus ? { depositStatus: input.depositStatus } : {}),
          ...(input.penaltyAmount !== undefined
            ? { penaltyAmount: Math.max(0, input.penaltyAmount) }
            : {}),
          ...(input.damageAmount !== undefined
            ? { damageAmount: Math.max(0, input.damageAmount) }
            : {}),
          ...(input.chargeStatus ? { chargeStatus: input.chargeStatus } : {}),
          ...(input.notes !== undefined
            ? { notes: input.notes ? sanitizeText(input.notes).slice(0, 300) : null }
            : {}),
        },
        include: {
          resource: { include: { category: true } },
          resourceCopy: true,
          borrower: {
            select: { id: true, name: true, memberId: true, role: true, department: true },
          },
          auditLogs: {
            orderBy: { createdAt: "desc" },
            take: 10,
            include: { actor: { select: { name: true, role: true } } },
          },
        },
      });

      await tx.resourceAuditLog.create({
        data: {
          transactionId: txId,
          resourceId: existing.resourceId,
          actorId: admin.id,
          action: "FINANCIAL_STATUS_UPDATED",
          details: `Admin ${admin.name} updated deposit=${updated.depositStatus}, penalty=${updated.penaltyAmount}, damage=${updated.damageAmount}, chargeStatus=${updated.chargeStatus}.`,
        },
      });

      return this.mapTransaction(updated);
    });
  }

  async getAdminAnalytics(): Promise<BeyondBooksAnalyticsDto> {
    await this.ensureInitialCatalogue();
    const now = new Date();

    const [categories, resources, copies, transactions] = await Promise.all([
      this.db.resourceCategory.findMany({ orderBy: { name: "asc" } }),
      this.db.resource.findMany({ include: { category: true } }),
      this.db.resourceCopy.findMany(),
      this.db.resourceBorrowTransaction.findMany({
        include: {
          resource: { include: { category: true } },
        },
        orderBy: { requestedAt: "desc" },
      }),
    ]);

    const availableCopies = copies.filter((c) => c.status === "AVAILABLE").length;
    const borrowedCopies = copies.filter((c) => c.status === "BORROWED").length;
    const maintenanceCopies = copies.filter((c) => c.status === "MAINTENANCE").length;
    const lostCopies = copies.filter((c) => c.status === "LOST").length;
    const damagedCopies = copies.filter((c) => c.status === "DAMAGED").length;

    const activeTxList = transactions.filter(
      (t) => t.status === "ISSUED" && t.returnedAt === null
    );
    const dueSoonCount = activeTxList.filter((t) => {
      const timing = formatRemainingTime(
        t.dueAt ?? null,
        t.status,
        t.resource.dueSoonHours,
        now
      );
      return timing.isDueSoon;
    }).length;
    const overdueCount = activeTxList.filter(
      (t) => t.dueAt !== null && t.dueAt < now
    ).length;

    const returnedList = transactions.filter((t) => t.status === "RETURNED");
    const durationsHours = returnedList
      .filter((t) => t.issuedAt && t.returnedAt)
      .map((t) =>
        Math.max(
          0,
          (t.returnedAt!.getTime() - t.issuedAt!.getTime()) / (60 * 60 * 1000)
        )
      );
    const averageBorrowDurationHours =
      durationsHours.length > 0
        ? Number(
            (
              durationsHours.reduce((a, b) => a + b, 0) / durationsHours.length
            ).toFixed(1)
          )
        : null;

    const resBorrowCount = new Map<string, number>();
    const resRequestCount = new Map<string, number>();
    const catTxCount = new Map<string, number>();
    const monthlyMap = new Map<
      string,
      { month: string; requests: number; issued: number; returned: number }
    >();

    for (const tx of transactions) {
      resRequestCount.set(
        tx.resourceId,
        (resRequestCount.get(tx.resourceId) ?? 0) + 1
      );
      if (tx.issuedAt) {
        resBorrowCount.set(
          tx.resourceId,
          (resBorrowCount.get(tx.resourceId) ?? 0) + 1
        );
      }
      const catName = tx.resource.category?.name ?? "Resource";
      catTxCount.set(catName, (catTxCount.get(catName) ?? 0) + 1);

      const mKey = `${tx.requestedAt.getFullYear()}-${String(
        tx.requestedAt.getMonth() + 1
      ).padStart(2, "0")}`;
      const mRow = monthlyMap.get(mKey) ?? {
        month: mKey,
        requests: 0,
        issued: 0,
        returned: 0,
      };
      mRow.requests += 1;
      if (tx.issuedAt) mRow.issued += 1;
      if (tx.returnedAt) mRow.returned += 1;
      monthlyMap.set(mKey, mRow);
    }

    const activeResources = resources.filter((r) => !r.isArchived);
    const mostBorrowedResources = activeResources
      .map((r) => ({
        resourceId: r.id,
        name: r.name,
        categoryName: r.category?.name ?? "Resource",
        borrows: resBorrowCount.get(r.id) ?? 0,
        availableQuantity: r.availableQuantity,
        totalQuantity: r.totalQuantity,
      }))
      .filter((r) => r.borrows > 0)
      .sort((a, b) => b.borrows - a.borrows)
      .slice(0, 6);

    const mostRequestedResources = activeResources
      .map((r) => ({
        resourceId: r.id,
        name: r.name,
        categoryName: r.category?.name ?? "Resource",
        requests: resRequestCount.get(r.id) ?? 0,
      }))
      .filter((r) => r.requests > 0)
      .sort((a, b) => b.requests - a.requests)
      .slice(0, 6);

    const categoryUsage = categories.map((c) => {
      const catResources = activeResources.filter((r) => r.categoryId === c.id);
      return {
        categoryName: c.name,
        resourceCount: catResources.length,
        totalCopies: catResources.reduce((acc, r) => acc + r.totalQuantity, 0),
        transactions: catTxCount.get(c.name) ?? 0,
      };
    });

    const frequentlyDamagedResources = activeResources
      .map((r) => {
        const resCopies = copies.filter((c) => c.resourceId === r.id);
        return {
          resourceId: r.id,
          name: r.name,
          damagedCount: resCopies.filter((c) => c.status === "DAMAGED").length,
          maintenanceCount: resCopies.filter((c) => c.status === "MAINTENANCE")
            .length,
        };
      })
      .filter((r) => r.damagedCount > 0 || r.maintenanceCount > 0);

    return {
      generatedAt: now.toISOString(),
      summary: {
        totalCategories: categories.length,
        totalResourceTypes: activeResources.length,
        totalCopies: copies.length,
        availableCopies,
        borrowedCopies,
        maintenanceCopies,
        lostCopies,
        damagedCopies,
        activeTransactions: activeTxList.length,
        requestedTransactions: transactions.filter((t) => t.status === "REQUESTED")
          .length,
        dueSoonTransactions: dueSoonCount,
        overdueTransactions: overdueCount,
        returnedTransactions: returnedList.length,
        utilizationPercentage:
          copies.length > 0
            ? Number(((borrowedCopies / copies.length) * 100).toFixed(1))
            : 0,
        averageBorrowDurationHours,
      },
      mostBorrowedResources,
      mostRequestedResources,
      categoryUsage,
      frequentlyDamagedResources,
      demandOverTime: Array.from(monthlyMap.values())
        .sort((a, b) => a.month.localeCompare(b.month))
        .slice(-6),
      utilizationInsights: {
        mostFrequentlyUsed: mostBorrowedResources
          .slice(0, 3)
          .map((r) => `${r.name} (${r.borrows} borrows)`),
        rarelyBorrowed: activeResources
          .filter((r) => (resBorrowCount.get(r.id) ?? 0) === 0)
          .slice(0, 4)
          .map((r) => r.name),
        frequentlyUnavailable: activeResources
          .filter((r) => r.totalQuantity > 0 && r.availableQuantity === 0)
          .map((r) => r.name),
        needsAdditionalCopies: activeResources
          .filter(
            (r) =>
              r.availableQuantity === 0 && (resRequestCount.get(r.id) ?? 0) >= 1
          )
          .map((r) => r.name),
        needsMaintenance: frequentlyDamagedResources.map(
          (r) =>
            `${r.name} (${r.damagedCount} damaged, ${r.maintenanceCount} maintenance)`
        ),
      },
    };
  }
}

export const beyondBooksService = new BeyondBooksService();
