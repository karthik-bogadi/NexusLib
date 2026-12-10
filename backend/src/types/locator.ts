import type { CopyStatus, UserRole } from "@prisma/client";

export interface LocationHierarchyDto {
  buildingId: string;
  buildingCode: string;
  buildingName: string;
  entranceLabel: string | null;
  floorId: string;
  floorCode: string;
  floorName: string;
  floorNumber: number;
  levelLabel: string | null;
  sectionId: string;
  sectionCode: string;
  sectionName: string;
  categoryName: string | null;
  sectionColorHex: string | null;
  rackId: string;
  rackCode: string;
  rackName: string;
  aisleLabel: string | null;
  shelfId: string;
  shelfCode: string;
  shelfName: string;
  shelfLevelNumber: number;
  shelfCategoryName: string | null;
  slotId: string;
  slotNumber: number;
  slotCode: string;
  locationLabel: string;
  shortLabel: string;
  hasMapCoordinates: boolean;
}

export interface FloorMapLayoutDto {
  floorId: string;
  buildingId: string;
  buildingName: string;
  buildingCode: string;
  entranceLabel: string | null;
  floorName: string;
  floorCode: string;
  floorNumber: number;
  levelLabel: string | null;
  mapWidth: number;
  mapHeight: number;
  entranceX: number | null;
  entranceY: number | null;
  routeNotes: string | null;
  hasConfiguredMapLayout: boolean;
  sections: Array<{
    id: string;
    code: string;
    name: string;
    categoryName: string | null;
    colorHex: string | null;
    x: number | null;
    y: number | null;
    width: number | null;
    height: number | null;
    racks: Array<{
      id: string;
      code: string;
      name: string;
      aisleLabel: string | null;
      mapX: number | null;
      mapY: number | null;
      mapWidth: number | null;
      mapHeight: number | null;
      orientation: string | null;
      displayOrder: number;
      shelfCount: number;
      assignedCopiesCount: number;
      availableCopiesCount: number;
    }>;
  }>;
}

export interface LocationDirectionsDto {
  locationAssigned: boolean;
  hasMapCoordinates: boolean;
  routeType: "CONFIGURED_MAP" | "HIERARCHY_ONLY" | "UNASSIGNED";
  destinationLabel: string;
  steps: string[];
  stepsTe: string[];
  mapHighlight?: {
    floorId: string;
    sectionId: string;
    rackId: string;
    rackCode: string;
    shelfId: string;
    shelfCode: string;
    slotId: string;
    slotCode: string;
    slotNumber: number;
    entranceX: number | null;
    entranceY: number | null;
    rackX: number | null;
    rackY: number | null;
    rackWidth: number | null;
    rackHeight: number | null;
  } | null;
}

export interface CopyWithLocationPublicDto {
  id: string;
  bookId: string;
  copyCode: string;
  status: CopyStatus;
  condition: string | null;
  notes: string | null;
  hasQrCode: boolean;
  locationAssigned: boolean;
  location: LocationHierarchyDto | null;
  directions: LocationDirectionsDto;
  createdAt: Date;
}

export interface DigitalShelfSlotItemDto {
  slotId: string;
  slotNumber: number;
  slotCode: string;
  displayOrder: number;
  isActive: boolean;
  notes: string | null;
  assignedAt: Date | null;
  copy: {
    id: string;
    copyCode: string;
    status: CopyStatus;
    condition: string | null;
    book: {
      id: string;
      title: string;
      author: string;
      isbn: string | null;
      category: string;
      subjects: string[];
      keywords: string[];
      level: string | null;
      publisher: string | null;
      publishedYear: number | null;
      edition: string | null;
      coverImageUrl: string | null;
      description: string;
      shelfLocation: string | null;
      totalCopies: number;
      availableCopies: number;
      isSample: boolean;
    };
  } | null;
  location: LocationHierarchyDto;
}

export interface DigitalShelfRowDto {
  shelfId: string;
  code: string;
  name: string;
  levelNumber: number;
  categoryName: string | null;
  capacity: number;
  displayOrder: number;
  rackId: string;
  rackCode: string;
  rackName: string;
  sectionId: string;
  sectionCode: string;
  sectionName: string;
  sectionCategoryName: string | null;
  floorId: string;
  floorName: string;
  floorNumber: number;
  buildingId: string;
  buildingName: string;
  assignedCount: number;
  availableCount: number;
  slots: DigitalShelfSlotItemDto[];
}

export interface DigitalShelfResponseDto {
  categories: string[];
  buildings: Array<{
    id: string;
    code: string;
    name: string;
    floors: Array<{
      id: string;
      code: string;
      name: string;
      floorNumber: number;
    }>;
  }>;
  racks: Array<{
    id: string;
    code: string;
    name: string;
    aisleLabel: string | null;
    sectionId: string;
    sectionName: string;
    categoryName: string | null;
    floorId: string;
    floorName: string;
    buildingId: string;
    buildingName: string;
    assignedCount: number;
    availableCount: number;
    shelfCount: number;
  }>;
  shelves: DigitalShelfRowDto[];
  floorMaps: FloorMapLayoutDto[];
  summary: {
    totalSlots: number;
    assignedSlots: number;
    availableCopies: number;
    borrowedCopies: number;
    unassignedCopiesCount: number;
  };
}

export interface BookLocationsResponseDto {
  book: {
    id: string;
    title: string;
    author: string;
    isbn: string | null;
    description: string;
    category: string;
    subjects: string[];
    keywords: string[];
    level: string | null;
    publisher: string | null;
    publishedYear: number | null;
    edition: string | null;
    coverImageUrl: string | null;
    shelfLocation: string | null;
    totalCopies: number;
    availableCopies: number;
    isSample: boolean;
  };
  summary: {
    totalCopies: number;
    availableCopies: number;
    borrowedCopies: number;
    lostCopies: number;
    maintenanceCopies: number;
    assignedCopies: number;
    unassignedCopies: number;
  };
  copies: CopyWithLocationPublicDto[];
  floorMaps: FloorMapLayoutDto[];
}

export interface ShelfQrDataDto {
  shelfId: string;
  shelfCode: string;
  shelfName: string;
  rackCode: string;
  rackName: string;
  sectionName: string;
  floorName: string;
  buildingName: string;
  qrToken: string;
  qrUrl: string;
  qrPngDataUrl: string;
  qrSvg: string;
}

export interface ResolvedLocationQrDto {
  kind: "SHELF" | "BOOK_COPY";
  shelf?: DigitalShelfRowDto & {
    directions: LocationDirectionsDto;
    floorMap: FloorMapLayoutDto | null;
  };
  bookCopy?: {
    copy: CopyWithLocationPublicDto;
    book: BookLocationsResponseDto["book"];
    floorMap: FloorMapLayoutDto | null;
  };
}

export interface AdminLocationOverviewDto {
  tree: Array<{
    id: string;
    code: string;
    name: string;
    description: string | null;
    entranceLabel: string | null;
    floors: Array<{
      id: string;
      code: string;
      name: string;
      floorNumber: number;
      levelLabel: string | null;
      mapWidth: number;
      mapHeight: number;
      entranceX: number | null;
      entranceY: number | null;
      routeNotes: string | null;
      sections: Array<{
        id: string;
        code: string;
        name: string;
        categoryName: string | null;
        colorHex: string | null;
        x: number | null;
        y: number | null;
        width: number | null;
        height: number | null;
        description: string | null;
        racks: Array<{
          id: string;
          code: string;
          name: string;
          aisleLabel: string | null;
          mapX: number | null;
          mapY: number | null;
          mapWidth: number | null;
          mapHeight: number | null;
          orientation: string | null;
          displayOrder: number;
          shelves: Array<{
            id: string;
            code: string;
            name: string;
            levelNumber: number;
            categoryName: string | null;
            capacity: number;
            qrToken: string;
            displayOrder: number;
            slots: Array<{
              id: string;
              slotNumber: number;
              slotCode: string;
              displayOrder: number;
              isActive: boolean;
              bookCopyId: string | null;
              notes: string | null;
              assignedAt: Date | null;
              copyCode: string | null;
              copyStatus: CopyStatus | null;
              bookId: string | null;
              bookTitle: string | null;
            }>;
          }>;
        }>;
      }>;
    }>;
  }>;
  unassignedCopies: Array<{
    id: string;
    copyCode: string;
    status: CopyStatus;
    condition: string | null;
    bookId: string;
    bookTitle: string;
    bookAuthor: string;
    bookCategory: string;
    bookShelfLocation: string | null;
  }>;
  conflicts: Array<{
    type:
      | "INACTIVE_SLOT_WITH_COPY"
      | "CATEGORY_MISMATCH"
      | "BOOK_WITHOUT_ASSIGNED_COPIES"
      | "MISSING_MAP_COORDINATES";
    severity: "warning" | "info";
    message: string;
    entityId: string;
    entityLabel: string;
  }>;
  recentHistory: Array<{
    id: string;
    bookCopyId: string;
    copyCode: string;
    bookTitle: string;
    action: string;
    locationLabel: string;
    notes: string | null;
    createdAt: Date;
    performedBy: {
      id: string;
      name: string;
      email: string;
      role: UserRole;
    } | null;
  }>;
  floorMaps: FloorMapLayoutDto[];
}
