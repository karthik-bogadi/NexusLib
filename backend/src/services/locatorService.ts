import { Prisma, type CopyStatus, type PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../lib/prisma.js";
import type { PublicUser } from "../types/auth.js";
import type {
  AdminLocationOverviewDto,
  BookLocationsResponseDto,
  CopyWithLocationPublicDto,
  DigitalShelfResponseDto,
  DigitalShelfRowDto,
  FloorMapLayoutDto,
  LocationDirectionsDto,
  LocationHierarchyDto,
  ResolvedLocationQrDto,
  ShelfQrDataDto,
} from "../types/locator.js";
import { AppError } from "../utils/errors.js";
import {
  buildShelfQrUrl,
  extractLocationQrIdentifier,
  generateShelfQrToken,
  renderQrCodeAssets,
  resolvePublicAppBaseUrl,
} from "../utils/qr.js";
import { sanitizeText } from "../utils/validation.js";
import { analyticsService } from "./analyticsService.js";

const CATEGORY_PALETTE = [
  "#4f46e5",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#8b5cf6",
  "#06b6d4",
  "#14b8a6",
  "#f97316",
  "#6366f1",
];

function normalizeOptionalString(val: unknown, maxLen = 180): string | null {
  if (typeof val !== "string") return null;
  const cleaned = sanitizeText(val).slice(0, maxLen).trim();
  return cleaned.length > 0 ? cleaned : null;
}

function requireCleanString(
  val: unknown,
  fieldLabel: string,
  minLen = 1,
  maxLen = 140
): string {
  if (typeof val !== "string") {
    throw new AppError(400, "VALIDATION_ERROR", `${fieldLabel} is required.`);
  }
  const cleaned = sanitizeText(val).slice(0, maxLen).trim();
  if (cleaned.length < minLen) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${fieldLabel} must be at least ${minLen} character(s).`
    );
  }
  return cleaned;
}

function parseOptionalInt(
  val: unknown,
  fieldLabel: string,
  min = 0,
  max = 5000
): number | null {
  if (val === undefined || val === null || val === "") return null;
  const num = Number(val);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      `${fieldLabel} must be an integer between ${min} and ${max}.`
    );
  }
  return num;
}

export interface SlotWithHierarchy {
  id: string;
  slotNumber: number;
  slotCode: string;
  displayOrder: number;
  isActive: boolean;
  notes: string | null;
  assignedAt: Date | null;
  shelf: {
    id: string;
    code: string;
    name: string;
    levelNumber: number;
    categoryName: string | null;
    rack: {
      id: string;
      code: string;
      name: string;
      aisleLabel: string | null;
      mapX: number | null;
      mapY: number | null;
      mapWidth: number | null;
      mapHeight: number | null;
      section: {
        id: string;
        code: string;
        name: string;
        categoryName: string | null;
        colorHex: string | null;
        floor: {
          id: string;
          code: string;
          name: string;
          floorNumber: number;
          levelLabel: string | null;
          entranceX: number | null;
          entranceY: number | null;
          building: {
            id: string;
            code: string;
            name: string;
            entranceLabel: string | null;
          };
        };
      };
    };
  };
}

export const SLOT_HIERARCHY_INCLUDE = {
  shelf: {
    include: {
      rack: {
        include: {
          section: {
            include: {
              floor: {
                include: {
                  building: true,
                },
              },
            },
          },
        },
      },
    },
  },
} as const;

export function mapShelfSlotToHierarchy(slot: SlotWithHierarchy): LocationHierarchyDto {
  const { shelf } = slot;
  const { rack } = shelf;
  const { section } = rack;
  const { floor } = section;
  const { building } = floor;

  const hasMapCoordinates =
    floor.entranceX !== null &&
    floor.entranceY !== null &&
    rack.mapX !== null &&
    rack.mapY !== null;

  return {
    buildingId: building.id,
    buildingCode: building.code,
    buildingName: building.name,
    entranceLabel: building.entranceLabel,
    floorId: floor.id,
    floorCode: floor.code,
    floorName: floor.name,
    floorNumber: floor.floorNumber,
    levelLabel: floor.levelLabel,
    sectionId: section.id,
    sectionCode: section.code,
    sectionName: section.name,
    categoryName: section.categoryName,
    sectionColorHex: section.colorHex,
    rackId: rack.id,
    rackCode: rack.code,
    rackName: rack.name,
    aisleLabel: rack.aisleLabel,
    shelfId: shelf.id,
    shelfCode: shelf.code,
    shelfName: shelf.name,
    shelfLevelNumber: shelf.levelNumber,
    shelfCategoryName: shelf.categoryName,
    slotId: slot.id,
    slotNumber: slot.slotNumber,
    slotCode: slot.slotCode,
    locationLabel: `${building.name} · ${floor.name} · ${section.name} · Rack ${rack.code} · Shelf ${shelf.code} · Slot ${slot.slotCode}`,
    shortLabel: `Rack ${rack.code} / Shelf ${shelf.code} / Slot ${slot.slotCode}`,
    hasMapCoordinates,
  };
}

export function buildDirectionsFromHierarchy(
  location: LocationHierarchyDto | null,
  copyCode: string,
  _bookTitle: string,
  slotWithCoords?: SlotWithHierarchy | null
): LocationDirectionsDto {
  if (!location) {
    return {
      locationAssigned: false,
      hasMapCoordinates: false,
      routeType: "UNASSIGNED",
      destinationLabel: "Location Not Assigned",
      steps: [
        `Physical copy ${copyCode} does not have an assigned shelf location yet.`,
        "Ask a Library Administrator to assign a building, floor, rack, shelf, and slot.",
      ],
      stepsTe: [
        `భౌతిక కాపీ ${copyCode} కు ఇంకా షెల్ఫ్ స్థానం కేటాయించబడలేదు.`,
        "లైబ్రరీ అడ్మినిస్ట్రేటర్‌ను ఈ కాపీకి ర్యాక్, షెల్ఫ్ మరియు స్లాట్ కేటాయించమని అడగండి.",
      ],
      mapHighlight: null,
    };
  }

  const entranceText = location.entranceLabel
    ? `Enter ${location.buildingName} via ${location.entranceLabel}.`
    : `Enter ${location.buildingName}.`;
  const floorText = location.levelLabel
    ? `Proceed to ${location.floorName} (${location.levelLabel}).`
    : `Proceed to ${location.floorName}.`;
  const sectionText = location.aisleLabel
    ? `Move toward the ${location.sectionName} section (${location.aisleLabel}).`
    : `Move toward the ${location.sectionName} section.`;

  const steps = [
    entranceText,
    floorText,
    sectionText,
    `Locate Rack ${location.rackCode} (${location.rackName}).`,
    `Find Shelf ${location.shelfCode} (${location.shelfName}, Level ${location.shelfLevelNumber}).`,
    `Identify Slot ${location.slotCode} (Position #${location.slotNumber}).`,
    `Verify physical copy code ${copyCode} on the spine or QR label.`,
  ];

  const stepsTe = [
    `${location.buildingName} లోకి ప్రవేశించండి.`,
    `${location.floorName} కు వెళ్ళండి.`,
    `${location.sectionName} విభాగం వైపు వెళ్ళండి.`,
    `ర్యాక్ ${location.rackCode} (${location.rackName}) ను గుర్తించండి.`,
    `షెల్ఫ్ ${location.shelfCode} (${location.shelfName}) ను చూడండి.`,
    `స్లాట్ ${location.slotCode} వద్ద కాపీ ${copyCode} ను తనిఖీ చేయండి.`,
  ];

  const mapHighlight = slotWithCoords
    ? {
        floorId: location.floorId,
        sectionId: location.sectionId,
        rackId: location.rackId,
        rackCode: location.rackCode,
        shelfId: location.shelfId,
        shelfCode: location.shelfCode,
        slotId: location.slotId,
        slotCode: location.slotCode,
        slotNumber: location.slotNumber,
        entranceX: slotWithCoords.shelf.rack.section.floor.entranceX,
        entranceY: slotWithCoords.shelf.rack.section.floor.entranceY,
        rackX: slotWithCoords.shelf.rack.mapX,
        rackY: slotWithCoords.shelf.rack.mapY,
        rackWidth: slotWithCoords.shelf.rack.mapWidth,
        rackHeight: slotWithCoords.shelf.rack.mapHeight,
      }
    : null;

  return {
    locationAssigned: true,
    hasMapCoordinates: location.hasMapCoordinates,
    routeType: location.hasMapCoordinates ? "CONFIGURED_MAP" : "HIERARCHY_ONLY",
    destinationLabel: `${location.sectionName} — Rack ${location.rackCode} — Shelf ${location.shelfCode} — Slot ${location.slotCode}`,
    steps,
    stepsTe,
    mapHighlight,
  };
}

function handlePrismaConstraintError(err: unknown): never {
  if (err instanceof AppError) throw err;
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    throw new AppError(
      409,
      "DUPLICATE_LOCATION_RECORD",
      "A location record with that code or name already exists in the same parent scope."
    );
  }
  throw err;
}

export class LocatorService {
  private readonly db: PrismaClient;

  constructor(db: PrismaClient = defaultPrisma) {
    this.db = db;
  }

  private async buildFloorMaps(floorIds?: string[]): Promise<FloorMapLayoutDto[]> {
    const where: Prisma.LibraryFloorWhereInput =
      floorIds && floorIds.length > 0 ? { id: { in: floorIds } } : {};

    const floors = await this.db.libraryFloor.findMany({
      where,
      orderBy: [{ building: { name: "asc" } }, { floorNumber: "asc" }],
      include: {
        building: true,
        sections: {
          orderBy: [{ code: "asc" }],
          include: {
            racks: {
              orderBy: [{ displayOrder: "asc" }, { code: "asc" }],
              include: {
                shelves: {
                  include: {
                    slots: {
                      where: { isActive: true },
                      include: {
                        bookCopy: {
                          select: { id: true, status: true },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    return floors.map((floor) => {
      const racks = floor.sections.flatMap((s) => s.racks);
      const hasFloorEntrance = floor.entranceX !== null && floor.entranceY !== null;
      const hasRackPositions =
        racks.length > 0 && racks.some((r) => r.mapX !== null && r.mapY !== null);
      const hasConfiguredMapLayout = hasFloorEntrance && hasRackPositions;

      return {
        floorId: floor.id,
        buildingId: floor.building.id,
        buildingName: floor.building.name,
        buildingCode: floor.building.code,
        entranceLabel: floor.building.entranceLabel,
        floorName: floor.name,
        floorCode: floor.code,
        floorNumber: floor.floorNumber,
        levelLabel: floor.levelLabel,
        mapWidth: floor.mapWidth,
        mapHeight: floor.mapHeight,
        entranceX: floor.entranceX,
        entranceY: floor.entranceY,
        routeNotes: floor.routeNotes,
        hasConfiguredMapLayout,
        sections: floor.sections.map((section, idx) => ({
          id: section.id,
          code: section.code,
          name: section.name,
          categoryName: section.categoryName,
          colorHex: section.colorHex ?? CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length]!,
          x: section.x,
          y: section.y,
          width: section.width,
          height: section.height,
          racks: section.racks.map((rack) => {
            const allSlots = rack.shelves.flatMap((sh) => sh.slots);
            const assigned = allSlots.filter((sl) => Boolean(sl.bookCopy));
            const avail = assigned.filter((sl) => sl.bookCopy?.status === "AVAILABLE");
            return {
              id: rack.id,
              code: rack.code,
              name: rack.name,
              aisleLabel: rack.aisleLabel,
              mapX: rack.mapX,
              mapY: rack.mapY,
              mapWidth: rack.mapWidth,
              mapHeight: rack.mapHeight,
              orientation: rack.orientation,
              displayOrder: rack.displayOrder,
              shelfCount: rack.shelves.length,
              assignedCopiesCount: assigned.length,
              availableCopiesCount: avail.length,
            };
          }),
        })),
      };
    });
  }

  async getDigitalShelf(filters: {
    buildingId?: string;
    floorId?: string;
    sectionId?: string;
    category?: string;
    rackId?: string;
    q?: string;
    availableOnly?: boolean;
    sortBy?: "slot" | "title" | "availability";
  } = {}): Promise<DigitalShelfResponseDto> {
    const [buildings, bookCategories, racksRaw, shelvesRaw, unassignedCopiesCount] =
      await Promise.all([
        this.db.libraryBuilding.findMany({
          orderBy: { name: "asc" },
          include: {
            floors: {
              orderBy: { floorNumber: "asc" },
              select: { id: true, code: true, name: true, floorNumber: true },
            },
          },
        }),
        this.db.book.findMany({
          select: { category: true },
          distinct: ["category"],
          orderBy: { category: "asc" },
        }),
        this.db.libraryRack.findMany({
          orderBy: [{ displayOrder: "asc" }, { code: "asc" }],
          include: {
            section: {
              include: {
                floor: {
                  include: { building: true },
                },
              },
            },
            shelves: {
              include: {
                slots: {
                  where: { isActive: true },
                  include: {
                    bookCopy: { select: { id: true, status: true } },
                  },
                },
              },
            },
          },
        }),
        this.db.libraryShelf.findMany({
          orderBy: [
            { rack: { section: { floor: { building: { name: "asc" } } } } },
            { rack: { section: { floor: { floorNumber: "asc" } } } },
            { rack: { displayOrder: "asc" } },
            { displayOrder: "asc" },
            { levelNumber: "asc" },
          ],
          include: {
            rack: {
              include: {
                section: {
                  include: {
                    floor: {
                      include: { building: true },
                    },
                  },
                },
              },
            },
            slots: {
              where: { isActive: true },
              orderBy: [{ displayOrder: "asc" }, { slotNumber: "asc" }],
              include: {
                bookCopy: {
                  include: {
                    book: true,
                  },
                },
              },
            },
          },
        }),
        this.db.bookCopy.count({
          where: { shelfSlot: { is: null } },
        }),
      ]);

    const categorySet = new Set<string>(bookCategories.map((b) => b.category));
    for (const r of racksRaw) {
      if (r.section.categoryName) categorySet.add(r.section.categoryName);
    }
    for (const sh of shelvesRaw) {
      if (sh.categoryName) categorySet.add(sh.categoryName);
    }
    const categories = Array.from(categorySet).sort((a, b) => a.localeCompare(b));

    const qLower = filters.q?.trim().toLowerCase() ?? "";
    const catLower = filters.category?.trim().toLowerCase() ?? "";

    const filteredShelves: DigitalShelfRowDto[] = [];
    const seenCopyIds = new Set<string>();
    const activeFloorIds = new Set<string>();

    let totalSlots = 0;
    let assignedSlots = 0;
    let availableCopies = 0;
    let borrowedCopies = 0;

    for (const shelf of shelvesRaw) {
      const { rack } = shelf;
      const { section } = rack;
      const { floor } = section;
      const { building } = floor;

      if (filters.buildingId && building.id !== filters.buildingId) continue;
      if (filters.floorId && floor.id !== filters.floorId) continue;
      if (filters.sectionId && section.id !== filters.sectionId) continue;
      if (filters.rackId && rack.id !== filters.rackId) continue;

      const mappedSlots = shelf.slots
        .map((slot) => {
          const slotHierarchy = mapShelfSlotToHierarchy({
            ...slot,
            shelf: {
              ...shelf,
              rack: {
                ...rack,
                section: {
                  ...section,
                  floor: {
                    ...floor,
                    building,
                  },
                },
              },
            },
          });

          const copy = slot.bookCopy;
          // Ensure a physical copy is never rendered more than once on the Digital Shelf
          if (copy && seenCopyIds.has(copy.id)) {
            return null;
          }
          if (copy) {
            seenCopyIds.add(copy.id);
          }

          return {
            slotId: slot.id,
            slotNumber: slot.slotNumber,
            slotCode: slot.slotCode,
            displayOrder: slot.displayOrder,
            isActive: slot.isActive,
            notes: slot.notes,
            assignedAt: slot.assignedAt,
            copy: copy
              ? {
                  id: copy.id,
                  copyCode: copy.copyCode,
                  status: copy.status,
                  condition: copy.condition,
                  book: {
                    id: copy.book.id,
                    title: copy.book.title,
                    author: copy.book.author,
                    isbn: copy.book.isbn,
                    category: copy.book.category,
                    subjects: copy.book.subjects,
                    keywords: copy.book.keywords,
                    level: copy.book.level,
                    publisher: copy.book.publisher,
                    publishedYear: copy.book.publishedYear,
                    edition: copy.book.edition,
                    coverImageUrl: copy.book.coverImageUrl,
                    description: copy.book.description,
                    shelfLocation: copy.book.shelfLocation,
                    totalCopies: copy.book.totalCopies,
                    availableCopies: copy.book.availableCopies,
                    isSample: copy.book.isSample,
                  },
                }
              : null,
            location: slotHierarchy,
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);

      // Filter shelf / slots by category, search query, and availability
      const matchingSlots = mappedSlots.filter((sl) => {
        if (!sl.copy) {
          // Keep empty slots when not filtering to specific books/availability unless category misses
          if (qLower || filters.availableOnly) return false;
          if (catLower) {
            const shelfCat = (
              shelf.categoryName ??
              section.categoryName ??
              ""
            ).toLowerCase();
            return shelfCat === catLower;
          }
          return true;
        }

        if (filters.availableOnly && sl.copy.status !== "AVAILABLE") {
          return false;
        }

        if (catLower) {
          const bookCat = sl.copy.book.category.toLowerCase();
          const subjMatch = sl.copy.book.subjects.some(
            (s) => s.toLowerCase() === catLower
          );
          const shelfCat = (
            shelf.categoryName ??
            section.categoryName ??
            ""
          ).toLowerCase();
          if (bookCat !== catLower && !subjMatch && shelfCat !== catLower) {
            return false;
          }
        }

        if (qLower) {
          const haystack = [
            sl.copy.book.title,
            sl.copy.book.author,
            sl.copy.book.category,
            sl.copy.copyCode,
            sl.slotCode,
            rack.code,
            shelf.code,
            section.name,
            ...sl.copy.book.keywords,
          ]
            .join(" ")
            .toLowerCase();
          if (!haystack.includes(qLower)) return false;
        }

        return true;
      });

      if (catLower || qLower || filters.availableOnly) {
        if (matchingSlots.length === 0) continue;
      }

      if (filters.sortBy === "title") {
        matchingSlots.sort((a, b) => {
          const ta = a.copy?.book.title ?? "zzz";
          const tb = b.copy?.book.title ?? "zzz";
          return ta.localeCompare(tb);
        });
      } else if (filters.sortBy === "availability") {
        matchingSlots.sort((a, b) => {
          const scoreA = a.copy?.status === "AVAILABLE" ? 0 : a.copy ? 1 : 2;
          const scoreB = b.copy?.status === "AVAILABLE" ? 0 : b.copy ? 1 : 2;
          return scoreA - scoreB || a.slotNumber - b.slotNumber;
        });
      }

      const rowAssigned = matchingSlots.filter((s) => Boolean(s.copy));
      const rowAvailable = rowAssigned.filter((s) => s.copy?.status === "AVAILABLE");
      const rowBorrowed = rowAssigned.filter((s) => s.copy?.status === "BORROWED");

      totalSlots += matchingSlots.length;
      assignedSlots += rowAssigned.length;
      availableCopies += rowAvailable.length;
      borrowedCopies += rowBorrowed.length;
      activeFloorIds.add(floor.id);

      filteredShelves.push({
        shelfId: shelf.id,
        code: shelf.code,
        name: shelf.name,
        levelNumber: shelf.levelNumber,
        categoryName: shelf.categoryName,
        capacity: shelf.capacity,
        displayOrder: shelf.displayOrder,
        rackId: rack.id,
        rackCode: rack.code,
        rackName: rack.name,
        sectionId: section.id,
        sectionCode: section.code,
        sectionName: section.name,
        sectionCategoryName: section.categoryName,
        floorId: floor.id,
        floorName: floor.name,
        floorNumber: floor.floorNumber,
        buildingId: building.id,
        buildingName: building.name,
        assignedCount: rowAssigned.length,
        availableCount: rowAvailable.length,
        slots: matchingSlots,
      });
    }

    const floorMaps = await this.buildFloorMaps(
      activeFloorIds.size > 0 ? Array.from(activeFloorIds) : undefined
    );

    const racks = racksRaw
      .filter((r) => {
        if (filters.buildingId && r.section.floor.building.id !== filters.buildingId)
          return false;
        if (filters.floorId && r.section.floor.id !== filters.floorId) return false;
        if (filters.sectionId && r.section.id !== filters.sectionId) return false;
        return true;
      })
      .map((r) => {
        const allSlots = r.shelves.flatMap((sh) => sh.slots);
        const assigned = allSlots.filter((sl) => Boolean(sl.bookCopy));
        const avail = assigned.filter((sl) => sl.bookCopy?.status === "AVAILABLE");
        return {
          id: r.id,
          code: r.code,
          name: r.name,
          aisleLabel: r.aisleLabel,
          sectionId: r.section.id,
          sectionName: r.section.name,
          categoryName: r.section.categoryName,
          floorId: r.section.floor.id,
          floorName: r.section.floor.name,
          buildingId: r.section.floor.building.id,
          buildingName: r.section.floor.building.name,
          assignedCount: assigned.length,
          availableCount: avail.length,
          shelfCount: r.shelves.length,
        };
      });

    return {
      categories,
      buildings,
      racks,
      shelves: filteredShelves,
      floorMaps,
      summary: {
        totalSlots,
        assignedSlots,
        availableCopies,
        borrowedCopies,
        unassignedCopiesCount,
      },
    };
  }

  async getBookLocations(bookId: string): Promise<BookLocationsResponseDto> {
    const book = await this.db.book.findUnique({
      where: { id: bookId },
      include: {
        copies: {
          orderBy: [{ status: "asc" }, { copyCode: "asc" }],
          include: {
            shelfSlot: {
              include: SLOT_HIERARCHY_INCLUDE,
            },
          },
        },
      },
    });

    if (!book) {
      throw new AppError(404, "BOOK_NOT_FOUND", `No book found with id '${bookId}'.`);
    }

    const floorIdSet = new Set<string>();
    const copiesWithLocation: CopyWithLocationPublicDto[] = book.copies.map((copy) => {
      const slot = copy.shelfSlot as SlotWithHierarchy | null;
      const location = slot ? mapShelfSlotToHierarchy(slot) : null;
      if (location) {
        floorIdSet.add(location.floorId);
      }
      const directions = buildDirectionsFromHierarchy(
        location,
        copy.copyCode,
        book.title,
        slot
      );

      return {
        id: copy.id,
        bookId: copy.bookId,
        copyCode: copy.copyCode,
        status: copy.status,
        condition: copy.condition,
        notes: copy.notes,
        hasQrCode: true,
        locationAssigned: Boolean(location),
        location,
        directions,
        createdAt: copy.createdAt,
      };
    });

    const floorMaps = await this.buildFloorMaps(
      floorIdSet.size > 0 ? Array.from(floorIdSet) : undefined
    );

    const availableCopies = copiesWithLocation.filter(
      (c) => c.status === "AVAILABLE"
    ).length;
    const borrowedCopies = copiesWithLocation.filter(
      (c) => c.status === "BORROWED"
    ).length;
    const lostCopies = copiesWithLocation.filter((c) => c.status === "LOST").length;
    const maintenanceCopies = copiesWithLocation.filter(
      (c) => c.status === "MAINTENANCE"
    ).length;
    const assignedCopies = copiesWithLocation.filter((c) => c.locationAssigned).length;

    return {
      book: {
        id: book.id,
        title: book.title,
        author: book.author,
        isbn: book.isbn,
        description: book.description,
        category: book.category,
        subjects: book.subjects,
        keywords: book.keywords,
        level: book.level,
        publisher: book.publisher,
        publishedYear: book.publishedYear,
        edition: book.edition,
        coverImageUrl: book.coverImageUrl,
        shelfLocation: book.shelfLocation,
        totalCopies: copiesWithLocation.length,
        availableCopies,
        isSample: book.isSample,
      },
      summary: {
        totalCopies: copiesWithLocation.length,
        availableCopies,
        borrowedCopies,
        lostCopies,
        maintenanceCopies,
        assignedCopies,
        unassignedCopies: copiesWithLocation.length - assignedCopies,
      },
      copies: copiesWithLocation,
      floorMaps,
    };
  }

  async findNearestAvailableCopy(bookId: string): Promise<{
    nearestCopy: CopyWithLocationPublicDto | null;
    reason: string;
    hasConfiguredMapLayout: boolean;
  }> {
    const details = await this.getBookLocations(bookId);
    const available = details.copies.filter((c) => c.status === "AVAILABLE");
    if (available.length === 0) {
      return {
        nearestCopy: null,
        reason: "No copies of this book are currently available to borrow.",
        hasConfiguredMapLayout: details.floorMaps.some((f) => f.hasConfiguredMapLayout),
      };
    }

    const withCoords = available.filter(
      (c) =>
        c.location &&
        c.directions.mapHighlight &&
        c.directions.mapHighlight.entranceX !== null &&
        c.directions.mapHighlight.entranceY !== null &&
        c.directions.mapHighlight.rackX !== null &&
        c.directions.mapHighlight.rackY !== null
    );

    if (withCoords.length === 0) {
      const withHierarchy = available.filter((c) => c.location !== null);
      if (withHierarchy.length > 0) {
        withHierarchy.sort(
          (a, b) =>
            (a.location!.floorNumber - b.location!.floorNumber) ||
            a.location!.rackCode.localeCompare(b.location!.rackCode) ||
            a.location!.slotNumber - b.location!.slotNumber
        );
        return {
          nearestCopy: withHierarchy[0]!,
          reason:
            "Exact floor-map route coordinates are not configured, so the lowest-floor/earliest-rack assigned copy is shown by hierarchy.",
          hasConfiguredMapLayout: false,
        };
      }
      return {
        nearestCopy: available[0]!,
        reason:
          "Available copy found, but its physical rack/shelf location has not been assigned yet.",
        hasConfiguredMapLayout: false,
      };
    }

    withCoords.sort((a, b) => {
      const ma = a.directions.mapHighlight!;
      const mb = b.directions.mapHighlight!;
      const scoreA =
        Math.abs(a.location!.floorNumber) * 1000 +
        Math.hypot(ma.rackX! - ma.entranceX!, ma.rackY! - ma.entranceY!);
      const scoreB =
        Math.abs(b.location!.floorNumber) * 1000 +
        Math.hypot(mb.rackX! - mb.entranceX!, mb.rackY! - mb.entranceY!);
      return scoreA - scoreB;
    });

    const winner = withCoords[0]!;
    return {
      nearestCopy: winner,
      reason: `Calculated using configured floor entrance & rack coordinates on ${winner.location!.floorName} (${winner.location!.shortLabel}).`,
      hasConfiguredMapLayout: true,
    };
  }

  async resolvePublicQr(rawCode: unknown): Promise<ResolvedLocationQrDto> {
    const parsed = extractLocationQrIdentifier(rawCode);

    if (parsed.kind === "SHELF") {
      const shelf = await this.db.libraryShelf.findUnique({
        where: { qrToken: parsed.token },
        include: {
          rack: {
            include: {
              section: {
                include: {
                  floor: {
                    include: { building: true },
                  },
                },
              },
            },
          },
          slots: {
            where: { isActive: true },
            orderBy: [{ displayOrder: "asc" }, { slotNumber: "asc" }],
            include: {
              bookCopy: {
                include: { book: true },
              },
            },
          },
        },
      });

      if (!shelf) {
        throw new AppError(
          404,
          "SHELF_QR_NOT_FOUND",
          "No library shelf matches this Shelf QR identifier."
        );
      }

      const { rack } = shelf;
      const { section } = rack;
      const { floor } = section;
      const { building } = floor;

      const slots = shelf.slots.map((slot) => {
        const hierarchy = mapShelfSlotToHierarchy({
          ...slot,
          shelf: {
            ...shelf,
            rack: {
              ...rack,
              section: {
                ...section,
                floor: { ...floor, building },
              },
            },
          },
        });
        return {
          slotId: slot.id,
          slotNumber: slot.slotNumber,
          slotCode: slot.slotCode,
          displayOrder: slot.displayOrder,
          isActive: slot.isActive,
          notes: slot.notes,
          assignedAt: slot.assignedAt,
          copy: slot.bookCopy
            ? {
                id: slot.bookCopy.id,
                copyCode: slot.bookCopy.copyCode,
                status: slot.bookCopy.status,
                condition: slot.bookCopy.condition,
                book: {
                  id: slot.bookCopy.book.id,
                  title: slot.bookCopy.book.title,
                  author: slot.bookCopy.book.author,
                  isbn: slot.bookCopy.book.isbn,
                  category: slot.bookCopy.book.category,
                  subjects: slot.bookCopy.book.subjects,
                  keywords: slot.bookCopy.book.keywords,
                  level: slot.bookCopy.book.level,
                  publisher: slot.bookCopy.book.publisher,
                  publishedYear: slot.bookCopy.book.publishedYear,
                  edition: slot.bookCopy.book.edition,
                  coverImageUrl: slot.bookCopy.book.coverImageUrl,
                  description: slot.bookCopy.book.description,
                  shelfLocation: slot.bookCopy.book.shelfLocation,
                  totalCopies: slot.bookCopy.book.totalCopies,
                  availableCopies: slot.bookCopy.book.availableCopies,
                  isSample: slot.bookCopy.book.isSample,
                },
              }
            : null,
          location: hierarchy,
        };
      });

      const firstSlot = slots[0];
      const syntheticHierarchy: LocationHierarchyDto = firstSlot
        ? firstSlot.location
        : {
            buildingId: building.id,
            buildingCode: building.code,
            buildingName: building.name,
            entranceLabel: building.entranceLabel,
            floorId: floor.id,
            floorCode: floor.code,
            floorName: floor.name,
            floorNumber: floor.floorNumber,
            levelLabel: floor.levelLabel,
            sectionId: section.id,
            sectionCode: section.code,
            sectionName: section.name,
            categoryName: section.categoryName,
            sectionColorHex: section.colorHex,
            rackId: rack.id,
            rackCode: rack.code,
            rackName: rack.name,
            aisleLabel: rack.aisleLabel,
            shelfId: shelf.id,
            shelfCode: shelf.code,
            shelfName: shelf.name,
            shelfLevelNumber: shelf.levelNumber,
            shelfCategoryName: shelf.categoryName,
            slotId: shelf.id,
            slotNumber: 1,
            slotCode: "01",
            locationLabel: `${building.name} · ${floor.name} · ${section.name} · Rack ${rack.code} · Shelf ${shelf.code}`,
            shortLabel: `Rack ${rack.code} / Shelf ${shelf.code}`,
            hasMapCoordinates:
              floor.entranceX !== null &&
              floor.entranceY !== null &&
              rack.mapX !== null &&
              rack.mapY !== null,
          };

      const directions = buildDirectionsFromHierarchy(
        syntheticHierarchy,
        `Shelf ${shelf.code}`,
        shelf.name
      );
      const floorMaps = await this.buildFloorMaps([floor.id]);

      return {
        kind: "SHELF",
        shelf: {
          shelfId: shelf.id,
          code: shelf.code,
          name: shelf.name,
          levelNumber: shelf.levelNumber,
          categoryName: shelf.categoryName,
          capacity: shelf.capacity,
          displayOrder: shelf.displayOrder,
          rackId: rack.id,
          rackCode: rack.code,
          rackName: rack.name,
          sectionId: section.id,
          sectionCode: section.code,
          sectionName: section.name,
          sectionCategoryName: section.categoryName,
          floorId: floor.id,
          floorName: floor.name,
          floorNumber: floor.floorNumber,
          buildingId: building.id,
          buildingName: building.name,
          assignedCount: slots.filter((s) => Boolean(s.copy)).length,
          availableCount: slots.filter((s) => s.copy?.status === "AVAILABLE").length,
          slots,
          directions,
          floorMap: floorMaps[0] ?? null,
        },
      };
    }

    // Public BOOK_COPY lookup (NO borrower PII and NO qrToken returned)
    const copy = await this.db.bookCopy.findUnique({
      where: { qrToken: parsed.token },
      include: {
        book: true,
        shelfSlot: {
          include: SLOT_HIERARCHY_INCLUDE,
        },
      },
    });

    if (!copy) {
      throw new AppError(
        404,
        "QR_COPY_NOT_FOUND",
        "No physical library copy matches this QR identifier."
      );
    }

    const slot = copy.shelfSlot as SlotWithHierarchy | null;
    const location = slot ? mapShelfSlotToHierarchy(slot) : null;
    const directions = buildDirectionsFromHierarchy(
      location,
      copy.copyCode,
      copy.book.title,
      slot
    );
    const floorMaps = location ? await this.buildFloorMaps([location.floorId]) : [];

    return {
      kind: "BOOK_COPY",
      bookCopy: {
        copy: {
          id: copy.id,
          bookId: copy.bookId,
          copyCode: copy.copyCode,
          status: copy.status,
          condition: copy.condition,
          notes: copy.notes,
          hasQrCode: true,
          locationAssigned: Boolean(location),
          location,
          directions,
          createdAt: copy.createdAt,
        },
        book: {
          id: copy.book.id,
          title: copy.book.title,
          author: copy.book.author,
          isbn: copy.book.isbn,
          description: copy.book.description,
          category: copy.book.category,
          subjects: copy.book.subjects,
          keywords: copy.book.keywords,
          level: copy.book.level,
          publisher: copy.book.publisher,
          publishedYear: copy.book.publishedYear,
          edition: copy.book.edition,
          coverImageUrl: copy.book.coverImageUrl,
          shelfLocation: copy.book.shelfLocation,
          totalCopies: copy.book.totalCopies,
          availableCopies: copy.book.availableCopies,
          isSample: copy.book.isSample,
        },
        floorMap: floorMaps[0] ?? null,
      },
    };
  }

  async getShelfQrCode(
    shelfId: string,
    publicBaseUrl?: string
  ): Promise<ShelfQrDataDto> {
    const shelf = await this.db.libraryShelf.findUnique({
      where: { id: shelfId },
      include: {
        rack: {
          include: {
            section: {
              include: {
                floor: {
                  include: { building: true },
                },
              },
            },
          },
        },
      },
    });

    if (!shelf) {
      throw new AppError(404, "SHELF_NOT_FOUND", "Library shelf not found.");
    }

    const baseUrl = publicBaseUrl ?? resolvePublicAppBaseUrl();
    const qrUrl = buildShelfQrUrl({
      baseUrl,
      shelfId: shelf.id,
      shelfQrToken: shelf.qrToken,
    });
    const assets = await renderQrCodeAssets(qrUrl);

    return {
      shelfId: shelf.id,
      shelfCode: shelf.code,
      shelfName: shelf.name,
      rackCode: shelf.rack.code,
      rackName: shelf.rack.name,
      sectionName: shelf.rack.section.name,
      floorName: shelf.rack.section.floor.name,
      buildingName: shelf.rack.section.floor.building.name,
      qrToken: shelf.qrToken,
      qrUrl,
      ...assets,
    };
  }

  // ============================================================
  // Admin Management & Location Validation
  // ============================================================

  async getAdminOverview(): Promise<AdminLocationOverviewDto> {
    const [buildings, unassignedCopiesRaw, historyRaw, booksWithCopies, floorMaps] =
      await Promise.all([
        this.db.libraryBuilding.findMany({
          orderBy: { name: "asc" },
          include: {
            floors: {
              orderBy: { floorNumber: "asc" },
              include: {
                sections: {
                  orderBy: { code: "asc" },
                  include: {
                    racks: {
                      orderBy: [{ displayOrder: "asc" }, { code: "asc" }],
                      include: {
                        shelves: {
                          orderBy: [{ displayOrder: "asc" }, { levelNumber: "asc" }],
                          include: {
                            slots: {
                              orderBy: [{ displayOrder: "asc" }, { slotNumber: "asc" }],
                              include: {
                                bookCopy: {
                                  include: {
                                    book: { select: { id: true, title: true } },
                                  },
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        }),
        this.db.bookCopy.findMany({
          where: { shelfSlot: { is: null } },
          orderBy: [{ createdAt: "desc" }],
          take: 200,
          include: {
            book: {
              select: {
                id: true,
                title: true,
                author: true,
                category: true,
                shelfLocation: true,
              },
            },
          },
        }),
        this.db.bookCopyLocationHistory.findMany({
          orderBy: { createdAt: "desc" },
          take: 40,
          include: {
            bookCopy: {
              select: {
                id: true,
                copyCode: true,
                book: { select: { title: true } },
              },
            },
            performedBy: {
              select: { id: true, name: true, email: true, role: true },
            },
          },
        }),
        this.db.book.findMany({
          where: { totalCopies: { gt: 0 } },
          select: {
            id: true,
            title: true,
            copies: {
              select: {
                id: true,
                shelfSlot: { select: { id: true } },
              },
            },
          },
        }),
        this.buildFloorMaps(),
      ]);

    const conflicts: AdminLocationOverviewDto["conflicts"] = [];

    for (const b of buildings) {
      for (const fl of b.floors) {
        if (fl.entranceX === null || fl.entranceY === null) {
          conflicts.push({
            type: "MISSING_MAP_COORDINATES",
            severity: "info",
            message: `${b.name} · ${fl.name} does not have floor entrance coordinates configured yet (showing schematic rack layout).`,
            entityId: fl.id,
            entityLabel: `${b.code}-${fl.code}`,
          });
        }
        for (const sec of fl.sections) {
          for (const rk of sec.racks) {
            if (rk.mapX === null || rk.mapY === null) {
              conflicts.push({
                type: "MISSING_MAP_COORDINATES",
                severity: "info",
                message: `Rack ${rk.code} (${rk.name}) has no X/Y map position configured.`,
                entityId: rk.id,
                entityLabel: rk.code,
              });
            }
            for (const sh of rk.shelves) {
              for (const sl of sh.slots) {
                if (!sl.isActive && sl.bookCopyId) {
                  conflicts.push({
                    type: "INACTIVE_SLOT_WITH_COPY",
                    severity: "warning",
                    message: `Inactive slot ${rk.code}/${sh.code}/${sl.slotCode} still holds copy ${sl.bookCopy?.copyCode ?? sl.bookCopyId}.`,
                    entityId: sl.id,
                    entityLabel: `${rk.code}-${sh.code}-${sl.slotCode}`,
                  });
                }
              }
            }
          }
        }
      }
    }

    for (const bk of booksWithCopies) {
      if (bk.copies.length > 0 && bk.copies.every((c) => !c.shelfSlot)) {
        conflicts.push({
          type: "BOOK_WITHOUT_ASSIGNED_COPIES",
          severity: "warning",
          message: `"${bk.title}" has ${bk.copies.length} physical copy record(s) with no assigned library slot.`,
          entityId: bk.id,
          entityLabel: bk.title,
        });
      }
    }

    return {
      tree: buildings.map((b) => ({
        id: b.id,
        code: b.code,
        name: b.name,
        description: b.description,
        entranceLabel: b.entranceLabel,
        floors: b.floors.map((fl) => ({
          id: fl.id,
          code: fl.code,
          name: fl.name,
          floorNumber: fl.floorNumber,
          levelLabel: fl.levelLabel,
          mapWidth: fl.mapWidth,
          mapHeight: fl.mapHeight,
          entranceX: fl.entranceX,
          entranceY: fl.entranceY,
          routeNotes: fl.routeNotes,
          sections: fl.sections.map((sec) => ({
            id: sec.id,
            code: sec.code,
            name: sec.name,
            categoryName: sec.categoryName,
            colorHex: sec.colorHex,
            x: sec.x,
            y: sec.y,
            width: sec.width,
            height: sec.height,
            description: sec.description,
            racks: sec.racks.map((rk) => ({
              id: rk.id,
              code: rk.code,
              name: rk.name,
              aisleLabel: rk.aisleLabel,
              mapX: rk.mapX,
              mapY: rk.mapY,
              mapWidth: rk.mapWidth,
              mapHeight: rk.mapHeight,
              orientation: rk.orientation,
              displayOrder: rk.displayOrder,
              shelves: rk.shelves.map((sh) => ({
                id: sh.id,
                code: sh.code,
                name: sh.name,
                levelNumber: sh.levelNumber,
                categoryName: sh.categoryName,
                capacity: sh.capacity,
                qrToken: sh.qrToken,
                displayOrder: sh.displayOrder,
                slots: sh.slots.map((sl) => ({
                  id: sl.id,
                  slotNumber: sl.slotNumber,
                  slotCode: sl.slotCode,
                  displayOrder: sl.displayOrder,
                  isActive: sl.isActive,
                  bookCopyId: sl.bookCopyId,
                  notes: sl.notes,
                  assignedAt: sl.assignedAt,
                  copyCode: sl.bookCopy?.copyCode ?? null,
                  copyStatus: sl.bookCopy?.status ?? null,
                  bookId: sl.bookCopy?.book.id ?? null,
                  bookTitle: sl.bookCopy?.book.title ?? null,
                })),
              })),
            })),
          })),
        })),
      })),
      unassignedCopies: unassignedCopiesRaw.map((c) => ({
        id: c.id,
        copyCode: c.copyCode,
        status: c.status,
        condition: c.condition,
        bookId: c.book.id,
        bookTitle: c.book.title,
        bookAuthor: c.book.author,
        bookCategory: c.book.category,
        bookShelfLocation: c.book.shelfLocation,
      })),
      conflicts,
      recentHistory: historyRaw.map((h) => ({
        id: h.id,
        bookCopyId: h.bookCopyId,
        copyCode: h.bookCopy.copyCode,
        bookTitle: h.bookCopy.book.title,
        action: h.action,
        locationLabel: h.locationLabel,
        notes: h.notes,
        createdAt: h.createdAt,
        performedBy: h.performedBy,
      })),
      floorMaps,
    };
  }

  async createBuilding(input: Record<string, unknown>) {
    const name = requireCleanString(input.name, "Building name", 2, 100);
    const code = requireCleanString(input.code, "Building code", 1, 24).toUpperCase();
    const description = normalizeOptionalString(input.description, 400);
    const entranceLabel = normalizeOptionalString(input.entranceLabel, 120);

    try {
      return await this.db.libraryBuilding.create({
        data: { name, code, description, entranceLabel },
      });
    } catch (err) {
      handlePrismaConstraintError(err);
    }
  }

  async createFloor(input: Record<string, unknown>) {
    const buildingId = requireCleanString(input.buildingId, "Building ID", 2, 80);
    const building = await this.db.libraryBuilding.findUnique({
      where: { id: buildingId },
      select: { id: true },
    });
    if (!building) {
      throw new AppError(404, "BUILDING_NOT_FOUND", "Library building not found.");
    }

    const name = requireCleanString(input.name, "Floor name", 2, 100);
    const code = requireCleanString(input.code, "Floor code", 1, 24).toUpperCase();
    const floorNumber = parseOptionalInt(input.floorNumber, "Floor number", -5, 50) ?? 0;
    const levelLabel = normalizeOptionalString(input.levelLabel, 80);
    const mapWidth = parseOptionalInt(input.mapWidth, "Map width", 20, 1000) ?? 100;
    const mapHeight = parseOptionalInt(input.mapHeight, "Map height", 20, 1000) ?? 100;
    const entranceX = parseOptionalInt(input.entranceX, "Entrance X", 0, mapWidth);
    const entranceY = parseOptionalInt(input.entranceY, "Entrance Y", 0, mapHeight);
    const routeNotes = normalizeOptionalString(input.routeNotes, 400);

    try {
      return await this.db.libraryFloor.create({
        data: {
          buildingId,
          name,
          code,
          floorNumber,
          levelLabel,
          mapWidth,
          mapHeight,
          entranceX,
          entranceY,
          routeNotes,
        },
      });
    } catch (err) {
      handlePrismaConstraintError(err);
    }
  }

  async updateFloor(floorId: string, input: Record<string, unknown>) {
    const existing = await this.db.libraryFloor.findUnique({ where: { id: floorId } });
    if (!existing) {
      throw new AppError(404, "FLOOR_NOT_FOUND", "Library floor not found.");
    }
    const mapWidth =
      parseOptionalInt(input.mapWidth, "Map width", 20, 1000) ?? existing.mapWidth;
    const mapHeight =
      parseOptionalInt(input.mapHeight, "Map height", 20, 1000) ?? existing.mapHeight;

    try {
      return await this.db.libraryFloor.update({
        where: { id: floorId },
        data: {
          ...(input.name !== undefined
            ? { name: requireCleanString(input.name, "Floor name", 2, 100) }
            : {}),
          ...(input.code !== undefined
            ? {
                code: requireCleanString(input.code, "Floor code", 1, 24).toUpperCase(),
              }
            : {}),
          ...(input.floorNumber !== undefined
            ? {
                floorNumber:
                  parseOptionalInt(input.floorNumber, "Floor number", -5, 50) ??
                  existing.floorNumber,
              }
            : {}),
          ...(input.levelLabel !== undefined
            ? { levelLabel: normalizeOptionalString(input.levelLabel, 80) }
            : {}),
          mapWidth,
          mapHeight,
          ...(input.entranceX !== undefined
            ? { entranceX: parseOptionalInt(input.entranceX, "Entrance X", 0, mapWidth) }
            : {}),
          ...(input.entranceY !== undefined
            ? { entranceY: parseOptionalInt(input.entranceY, "Entrance Y", 0, mapHeight) }
            : {}),
          ...(input.routeNotes !== undefined
            ? { routeNotes: normalizeOptionalString(input.routeNotes, 400) }
            : {}),
        },
      });
    } catch (err) {
      handlePrismaConstraintError(err);
    }
  }

  async createSection(input: Record<string, unknown>) {
    const floorId = requireCleanString(input.floorId, "Floor ID", 2, 80);
    const floor = await this.db.libraryFloor.findUnique({ where: { id: floorId } });
    if (!floor) {
      throw new AppError(404, "FLOOR_NOT_FOUND", "Library floor not found.");
    }

    const name = requireCleanString(input.name, "Section name", 2, 100);
    const code = requireCleanString(input.code, "Section code", 1, 24).toUpperCase();
    const categoryName = normalizeOptionalString(input.categoryName, 100);
    const colorHex = normalizeOptionalString(input.colorHex, 20);
    const x = parseOptionalInt(input.x, "Section X", 0, floor.mapWidth);
    const y = parseOptionalInt(input.y, "Section Y", 0, floor.mapHeight);
    const width = parseOptionalInt(input.width, "Section width", 5, floor.mapWidth);
    const height = parseOptionalInt(input.height, "Section height", 5, floor.mapHeight);
    const description = normalizeOptionalString(input.description, 400);

    try {
      return await this.db.librarySection.create({
        data: {
          floorId,
          name,
          code,
          categoryName,
          colorHex,
          x,
          y,
          width,
          height,
          description,
        },
      });
    } catch (err) {
      handlePrismaConstraintError(err);
    }
  }

  async createRack(input: Record<string, unknown>) {
    const sectionId = requireCleanString(input.sectionId, "Section ID", 2, 80);
    const section = await this.db.librarySection.findUnique({
      where: { id: sectionId },
      include: { floor: true },
    });
    if (!section) {
      throw new AppError(404, "SECTION_NOT_FOUND", "Library section not found.");
    }

    const code = requireCleanString(input.code, "Rack code", 1, 24).toUpperCase();
    const name = requireCleanString(input.name, "Rack name", 1, 100);
    const aisleLabel = normalizeOptionalString(input.aisleLabel, 80);
    const mapX = parseOptionalInt(input.mapX, "Rack Map X", 0, section.floor.mapWidth);
    const mapY = parseOptionalInt(input.mapY, "Rack Map Y", 0, section.floor.mapHeight);
    const mapWidth = parseOptionalInt(
      input.mapWidth,
      "Rack Width",
      2,
      section.floor.mapWidth
    );
    const mapHeight = parseOptionalInt(
      input.mapHeight,
      "Rack Height",
      2,
      section.floor.mapHeight
    );
    const orientation =
      input.orientation === "vertical" || input.orientation === "horizontal"
        ? input.orientation
        : "horizontal";
    const displayOrder =
      parseOptionalInt(input.displayOrder, "Display Order", 1, 500) ?? 1;

    try {
      return await this.db.libraryRack.create({
        data: {
          sectionId,
          code,
          name,
          aisleLabel,
          mapX,
          mapY,
          mapWidth,
          mapHeight,
          orientation,
          displayOrder,
        },
      });
    } catch (err) {
      handlePrismaConstraintError(err);
    }
  }

  async updateRack(rackId: string, input: Record<string, unknown>) {
    const existing = await this.db.libraryRack.findUnique({
      where: { id: rackId },
      include: { section: { include: { floor: true } } },
    });
    if (!existing) {
      throw new AppError(404, "RACK_NOT_FOUND", "Library rack not found.");
    }
    const { floor } = existing.section;

    try {
      return await this.db.libraryRack.update({
        where: { id: rackId },
        data: {
          ...(input.name !== undefined
            ? { name: requireCleanString(input.name, "Rack name", 1, 100) }
            : {}),
          ...(input.aisleLabel !== undefined
            ? { aisleLabel: normalizeOptionalString(input.aisleLabel, 80) }
            : {}),
          ...(input.mapX !== undefined
            ? { mapX: parseOptionalInt(input.mapX, "Rack Map X", 0, floor.mapWidth) }
            : {}),
          ...(input.mapY !== undefined
            ? { mapY: parseOptionalInt(input.mapY, "Rack Map Y", 0, floor.mapHeight) }
            : {}),
          ...(input.mapWidth !== undefined
            ? { mapWidth: parseOptionalInt(input.mapWidth, "Rack Width", 2, floor.mapWidth) }
            : {}),
          ...(input.mapHeight !== undefined
            ? { mapHeight: parseOptionalInt(input.mapHeight, "Rack Height", 2, floor.mapHeight) }
            : {}),
          ...(input.orientation === "vertical" || input.orientation === "horizontal"
            ? { orientation: input.orientation }
            : {}),
          ...(input.displayOrder !== undefined
            ? {
                displayOrder:
                  parseOptionalInt(input.displayOrder, "Display Order", 1, 500) ??
                  existing.displayOrder,
              }
            : {}),
        },
      });
    } catch (err) {
      handlePrismaConstraintError(err);
    }
  }

  async createShelf(input: Record<string, unknown>) {
    const rackId = requireCleanString(input.rackId, "Rack ID", 2, 80);
    const rack = await this.db.libraryRack.findUnique({
      where: { id: rackId },
      include: { section: true },
    });
    if (!rack) {
      throw new AppError(404, "RACK_NOT_FOUND", "Library rack not found.");
    }

    const code = requireCleanString(input.code, "Shelf code", 1, 24).toUpperCase();
    const name = requireCleanString(input.name, "Shelf name", 1, 100);
    const levelNumber = parseOptionalInt(input.levelNumber, "Level number", 1, 25) ?? 1;
    const categoryName =
      normalizeOptionalString(input.categoryName, 100) ?? rack.section.categoryName;
    const capacity = parseOptionalInt(input.capacity, "Shelf capacity", 1, 100) ?? 12;
    const displayOrder =
      parseOptionalInt(input.displayOrder, "Display order", 1, 200) ?? levelNumber;
    const initialSlotsCount =
      parseOptionalInt(input.initialSlotsCount, "Initial slots count", 0, capacity) ??
      Math.min(capacity, 8);

    try {
      return await this.db.$transaction(async (tx) => {
        const shelf = await tx.libraryShelf.create({
          data: {
            rackId,
            code,
            name,
            levelNumber,
            categoryName,
            capacity,
            qrToken: generateShelfQrToken(),
            displayOrder,
          },
        });

        for (let i = 1; i <= initialSlotsCount; i += 1) {
          await tx.shelfSlot.create({
            data: {
              shelfId: shelf.id,
              slotNumber: i,
              slotCode: String(i).padStart(2, "0"),
              displayOrder: i,
              isActive: true,
            },
          });
        }

        return tx.libraryShelf.findUniqueOrThrow({
          where: { id: shelf.id },
          include: { slots: { orderBy: { slotNumber: "asc" } } },
        });
      });
    } catch (err) {
      handlePrismaConstraintError(err);
    }
  }

  async createSlots(shelfId: string, input: Record<string, unknown>) {
    const shelf = await this.db.libraryShelf.findUnique({
      where: { id: shelfId },
      include: { slots: { orderBy: { slotNumber: "asc" } } },
    });
    if (!shelf) {
      throw new AppError(404, "SHELF_NOT_FOUND", "Library shelf not found.");
    }

    const count = parseOptionalInt(input.count, "Slot count", 1, 50);
    const slotNumber = parseOptionalInt(input.slotNumber, "Slot number", 1, 200);
    const notes = normalizeOptionalString(input.notes, 200);

    try {
      return await this.db.$transaction(async (tx) => {
        const created = [];
        if (count && !slotNumber) {
          const currentMax = shelf.slots.reduce(
            (max, s) => Math.max(max, s.slotNumber),
            0
          );
          if (shelf.slots.length + count > shelf.capacity) {
            throw new AppError(
              400,
              "SHELF_CAPACITY_EXCEEDED",
              `Adding ${count} slot(s) would exceed shelf capacity (${shelf.capacity}).`
            );
          }
          for (let offset = 1; offset <= count; offset += 1) {
            const num = currentMax + offset;
            const slotCode = String(num).padStart(2, "0");
            const s = await tx.shelfSlot.create({
              data: {
                shelfId,
                slotNumber: num,
                slotCode,
                displayOrder: num,
                isActive: true,
                notes,
              },
            });
            created.push(s);
          }
        } else {
          const targetNum =
            slotNumber ??
            shelf.slots.reduce((max, s) => Math.max(max, s.slotNumber), 0) + 1;
          const slotCode =
            normalizeOptionalString(input.slotCode, 16)?.toUpperCase() ??
            String(targetNum).padStart(2, "0");
          if (shelf.slots.length + 1 > shelf.capacity) {
            throw new AppError(
              400,
              "SHELF_CAPACITY_EXCEEDED",
              `Shelf has reached its maximum capacity of ${shelf.capacity} slots.`
            );
          }
          const s = await tx.shelfSlot.create({
            data: {
              shelfId,
              slotNumber: targetNum,
              slotCode,
              displayOrder: targetNum,
              isActive: true,
              notes,
            },
          });
          created.push(s);
        }
        return created;
      });
    } catch (err) {
      handlePrismaConstraintError(err);
    }
  }

  async assignCopyToSlot(
    input: {
      bookCopyId: string;
      slotId?: string;
      shelfId?: string;
      slotNumber?: number;
      notes?: string | null;
    },
    actor: PublicUser | null
  ): Promise<{
    copyId: string;
    copyCode: string;
    status: CopyStatus;
    action: "ASSIGNED" | "MOVED";
    location: LocationHierarchyDto;
  }> {
    const bookCopyId = requireCleanString(input.bookCopyId, "Physical Copy ID", 2, 80);
    const notes = normalizeOptionalString(input.notes, 240);

    return this.db.$transaction(async (tx) => {
      const copy = await tx.bookCopy.findUnique({
        where: { id: bookCopyId },
        include: {
          book: { select: { id: true, title: true, shelfLocation: true } },
          shelfSlot: {
            include: SLOT_HIERARCHY_INCLUDE,
          },
        },
      });

      if (!copy) {
        throw new AppError(404, "COPY_NOT_FOUND", "Physical book copy not found.");
      }

      let targetSlotId = input.slotId?.trim() ?? "";
      if (!targetSlotId && input.shelfId) {
        const shelf = await tx.libraryShelf.findUnique({
          where: { id: input.shelfId.trim() },
          include: { slots: { orderBy: { slotNumber: "asc" } } },
        });
        if (!shelf) {
          throw new AppError(404, "SHELF_NOT_FOUND", "Library shelf not found.");
        }
        if (input.slotNumber !== undefined) {
          const matching = shelf.slots.find((s) => s.slotNumber === input.slotNumber);
          if (!matching) {
            throw new AppError(
              404,
              "SLOT_NOT_FOUND",
              `Slot #${input.slotNumber} does not exist on Shelf ${shelf.code}.`
            );
          }
          targetSlotId = matching.id;
        } else {
          const firstEmpty = shelf.slots.find((s) => s.isActive && !s.bookCopyId);
          if (!firstEmpty) {
            throw new AppError(
              409,
              "NO_EMPTY_SLOT_AVAILABLE",
              `Shelf ${shelf.code} has no available empty slots.`
            );
          }
          targetSlotId = firstEmpty.id;
        }
      }

      if (!targetSlotId) {
        throw new AppError(
          400,
          "SLOT_REQUIRED",
          "Please select a destination slot or shelf."
        );
      }

      const targetSlot = await tx.shelfSlot.findUnique({
        where: { id: targetSlotId },
        include: {
          ...SLOT_HIERARCHY_INCLUDE,
          bookCopy: { select: { id: true, copyCode: true } },
        },
      });

      if (!targetSlot) {
        throw new AppError(404, "SLOT_NOT_FOUND", "Target shelf slot not found.");
      }

      if (!targetSlot.isActive) {
        throw new AppError(
          409,
          "SLOT_INACTIVE",
          `Slot ${targetSlot.slotCode} is marked inactive and cannot hold a physical copy.`
        );
      }

      if (targetSlot.bookCopyId && targetSlot.bookCopyId !== bookCopyId) {
        throw new AppError(
          409,
          "SLOT_OCCUPIED",
          `Slot ${targetSlot.slotCode} on Shelf ${targetSlot.shelf.code} is already assigned to copy ${targetSlot.bookCopy?.copyCode ?? targetSlot.bookCopyId}.`
        );
      }

      const previousSlot = copy.shelfSlot as SlotWithHierarchy | null;
      const action: "ASSIGNED" | "MOVED" = previousSlot ? "MOVED" : "ASSIGNED";

      if (previousSlot && previousSlot.id !== targetSlot.id) {
        await tx.shelfSlot.update({
          where: { id: previousSlot.id },
          data: { bookCopyId: null, assignedAt: null },
        });
      }

      const updatedSlot = await tx.shelfSlot.update({
        where: { id: targetSlot.id },
        data: {
          bookCopyId,
          assignedAt: new Date(),
          ...(notes !== null ? { notes } : {}),
        },
        include: SLOT_HIERARCHY_INCLUDE,
      });

      const location = mapShelfSlotToHierarchy(updatedSlot as SlotWithHierarchy);

      await tx.bookCopyLocationHistory.create({
        data: {
          bookCopyId,
          slotId: updatedSlot.id,
          action,
          locationLabel: location.locationLabel,
          performedById: actor?.id ?? null,
          notes,
        },
      });

      // Keep Book.shelfLocation synchronized if currently unset or moving primary copy
      const bookUpdateNeeded =
        !copy.book.shelfLocation ||
        (previousSlot &&
          copy.book.shelfLocation ===
            `${previousSlot.shelf.rack.section.code}-${previousSlot.shelf.rack.code}-${previousSlot.shelf.code}`);
      if (bookUpdateNeeded) {
        await tx.book.update({
          where: { id: copy.book.id },
          data: {
            shelfLocation: `${location.sectionCode}-${location.rackCode}-${location.shelfCode}`,
          },
        });
      }

      analyticsService.invalidateCache();

      return {
        copyId: copy.id,
        copyCode: copy.copyCode,
        status: copy.status,
        action,
        location,
      };
    });
  }

  async unassignCopyFromSlot(
    bookCopyId: string,
    actor: PublicUser | null,
    notes?: string | null
  ): Promise<{ copyId: string; copyCode: string; previousLocation: string | null }> {
    const cleanId = requireCleanString(bookCopyId, "Physical Copy ID", 2, 80);

    return this.db.$transaction(async (tx) => {
      const copy = await tx.bookCopy.findUnique({
        where: { id: cleanId },
        include: {
          shelfSlot: {
            include: SLOT_HIERARCHY_INCLUDE,
          },
        },
      });
      if (!copy) {
        throw new AppError(404, "COPY_NOT_FOUND", "Physical book copy not found.");
      }

      const slot = copy.shelfSlot as SlotWithHierarchy | null;
      if (!slot) {
        return {
          copyId: copy.id,
          copyCode: copy.copyCode,
          previousLocation: null,
        };
      }

      const hierarchy = mapShelfSlotToHierarchy(slot);
      await tx.shelfSlot.update({
        where: { id: slot.id },
        data: { bookCopyId: null, assignedAt: null },
      });

      await tx.bookCopyLocationHistory.create({
        data: {
          bookCopyId: copy.id,
          slotId: slot.id,
          action: "UNASSIGNED",
          locationLabel: hierarchy.locationLabel,
          performedById: actor?.id ?? null,
          notes: normalizeOptionalString(notes, 240),
        },
      });

      analyticsService.invalidateCache();
      return {
        copyId: copy.id,
        copyCode: copy.copyCode,
        previousLocation: hierarchy.locationLabel,
      };
    });
  }

  async findRackOrShelfByCodeOrQuery(queryText: string) {
    const clean = queryText.trim();
    if (!clean) return { racks: [], shelves: [], sections: [] };

    const [racks, shelves, sections] = await Promise.all([
      this.db.libraryRack.findMany({
        where: {
          OR: [
            { code: { equals: clean, mode: "insensitive" } },
            { name: { contains: clean, mode: "insensitive" } },
            { aisleLabel: { contains: clean, mode: "insensitive" } },
          ],
        },
        include: {
          section: {
            include: { floor: { include: { building: true } } },
          },
          shelves: {
            orderBy: [{ levelNumber: "asc" }],
            include: {
              slots: {
                where: { isActive: true },
                orderBy: [{ slotNumber: "asc" }],
                include: {
                  bookCopy: {
                    include: { book: true },
                  },
                },
              },
            },
          },
        },
      }),
      this.db.libraryShelf.findMany({
        where: {
          OR: [
            { code: { equals: clean, mode: "insensitive" } },
            { name: { contains: clean, mode: "insensitive" } },
          ],
        },
        include: {
          rack: {
            include: {
              section: {
                include: { floor: { include: { building: true } } },
              },
            },
          },
          slots: {
            where: { isActive: true },
            orderBy: [{ slotNumber: "asc" }],
            include: {
              bookCopy: {
                include: { book: true },
              },
            },
          },
        },
      }),
      this.db.librarySection.findMany({
        where: {
          OR: [
            { code: { equals: clean, mode: "insensitive" } },
            { name: { contains: clean, mode: "insensitive" } },
            { categoryName: { contains: clean, mode: "insensitive" } },
          ],
        },
        include: {
          floor: { include: { building: true } },
          racks: {
            include: {
              shelves: {
                include: {
                  slots: {
                    where: { isActive: true, bookCopyId: { not: null } },
                    include: {
                      bookCopy: { include: { book: true } },
                    },
                  },
                },
              },
            },
          },
        },
      }),
    ]);

    return { racks, shelves, sections };
  }
}

export const locatorService = new LocatorService();
