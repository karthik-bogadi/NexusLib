import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { generateShelfQrToken } from "../src/utils/qr.js";

const prisma = new PrismaClient();

async function seedLibraryLocations(): Promise<void> {
  const existingCount = await prisma.libraryBuilding.count();
  if (existingCount > 0) {
    console.log("Library locations already initialized — skipping duplicate seed.");
    return;
  }

  console.log("Seeding NexusLib Smart Book Locator library hierarchy...");

  const mainBuilding = await prisma.libraryBuilding.create({
    data: {
      code: "MAIN",
      name: "Main Library",
      description: "Central academic library housing computing, engineering, and reference collections.",
      entranceLabel: "Main North Atrium Entrance",
    },
  });

  const groundFloor = await prisma.libraryFloor.create({
    data: {
      buildingId: mainBuilding.id,
      code: "GF",
      name: "Ground Floor",
      floorNumber: 0,
      levelLabel: "Level 0 — Core Computing & AI",
      mapWidth: 100,
      mapHeight: 100,
      entranceX: 8,
      entranceY: 50,
      routeNotes: "Proceed past the self-check QR kiosk along the central aisle.",
    },
  });

  const firstFloor = await prisma.libraryFloor.create({
    data: {
      buildingId: mainBuilding.id,
      code: "1F",
      name: "First Floor",
      floorNumber: 1,
      levelLabel: "Level 1 — Systems, Cloud & Math",
      mapWidth: 100,
      mapHeight: 100,
      entranceX: 8,
      entranceY: 50,
      routeNotes: "Take the atrium stairs/elevator up one level to the reading gallery.",
    },
  });

  const sections = {
    prog: await prisma.librarySection.create({
      data: {
        floorId: groundFloor.id,
        code: "PRG",
        name: "Programming & Software Wing",
        categoryName: "Programming Languages",
        colorHex: "#4f46e5",
        x: 16,
        y: 8,
        width: 38,
        height: 38,
        description: "Python, systems languages, and practical coding references.",
      },
    }),
    aiml: await prisma.librarySection.create({
      data: {
        floorId: groundFloor.id,
        code: "AIM",
        name: "AI & Machine Learning Wing",
        categoryName: "Machine Learning",
        colorHex: "#7c3aed",
        x: 58,
        y: 8,
        width: 38,
        height: 38,
        description: "Machine learning, pattern recognition, and applied AI texts.",
      },
    }),
    algo: await prisma.librarySection.create({
      data: {
        floorId: groundFloor.id,
        code: "ALG",
        name: "Algorithms & CS Core Wing",
        categoryName: "Algorithms & Data Structures",
        colorHex: "#0ea5e9",
        x: 16,
        y: 54,
        width: 38,
        height: 38,
        description: "Algorithm design, data structures, and complexity foundations.",
      },
    }),
    csse: await prisma.librarySection.create({
      data: {
        floorId: groundFloor.id,
        code: "CSE",
        name: "Computer Science & Architecture",
        categoryName: "Computer Science",
        colorHex: "#10b981",
        x: 58,
        y: 54,
        width: 38,
        height: 38,
        description: "Computer networks, software engineering, and analytics.",
      },
    }),
    data: await prisma.librarySection.create({
      data: {
        floorId: firstFloor.id,
        code: "DAT",
        name: "Databases & Distributed Systems",
        categoryName: "Databases",
        colorHex: "#f59e0b",
        x: 18,
        y: 12,
        width: 38,
        height: 38,
        description: "Relational databases, data-intensive apps, and distributed computing.",
      },
    }),
    cloudMath: await prisma.librarySection.create({
      data: {
        floorId: firstFloor.id,
        code: "CLM",
        name: "Cloud Computing & Mathematics",
        categoryName: "Cloud Computing",
        colorHex: "#ec4899",
        x: 60,
        y: 12,
        width: 36,
        height: 38,
        description: "Cloud-native architecture and mathematical foundations for AI.",
      },
    }),
    ops: await prisma.librarySection.create({
      data: {
        floorId: firstFloor.id,
        code: "OPS",
        name: "Operations & Reference Wing",
        categoryName: "Operations",
        colorHex: "#06b6d4",
        x: 18,
        y: 56,
        width: 78,
        height: 34,
        description: "Operations management and interdisciplinary textbooks.",
      },
    }),
  };

  async function createRackWithShelves(params: {
    sectionId: string;
    code: string;
    name: string;
    aisleLabel: string;
    mapX: number;
    mapY: number;
    mapWidth: number;
    mapHeight: number;
    displayOrder: number;
    shelves: Array<{ code: string; name: string; levelNumber: number; categoryName: string; slots: number }>;
  }) {
    const rack = await prisma.libraryRack.create({
      data: {
        sectionId: params.sectionId,
        code: params.code,
        name: params.name,
        aisleLabel: params.aisleLabel,
        mapX: params.mapX,
        mapY: params.mapY,
        mapWidth: params.mapWidth,
        mapHeight: params.mapHeight,
        orientation: "horizontal",
        displayOrder: params.displayOrder,
      },
    });

    const createdShelves = [];
    for (let idx = 0; idx < params.shelves.length; idx += 1) {
      const shSpec = params.shelves[idx]!;
      const shelf = await prisma.libraryShelf.create({
        data: {
          rackId: rack.id,
          code: shSpec.code,
          name: shSpec.name,
          levelNumber: shSpec.levelNumber,
          categoryName: shSpec.categoryName,
          capacity: shSpec.slots,
          qrToken: generateShelfQrToken(),
          displayOrder: idx + 1,
        },
      });
      const slots = [];
      for (let s = 1; s <= shSpec.slots; s += 1) {
        slots.push(
          await prisma.shelfSlot.create({
            data: {
              shelfId: shelf.id,
              slotNumber: s,
              slotCode: String(s).padStart(2, "0"),
              displayOrder: s,
              isActive: true,
            },
          })
        );
      }
      createdShelves.push({ shelf, slots });
    }
    return { rack, shelves: createdShelves };
  }

  const rackA01 = await createRackWithShelves({
    sectionId: sections.prog.id,
    code: "A01",
    name: "Programming Bay A01",
    aisleLabel: "Aisle 1 North",
    mapX: 20,
    mapY: 18,
    mapWidth: 14,
    mapHeight: 10,
    displayOrder: 1,
    shelves: [
      { code: "01", name: "Shelf 01 (Python)", levelNumber: 1, categoryName: "Programming Languages", slots: 8 },
      { code: "02", name: "Shelf 02 (Advanced Python)", levelNumber: 2, categoryName: "Programming Languages", slots: 8 },
    ],
  });

  const rackA02 = await createRackWithShelves({
    sectionId: sections.prog.id,
    code: "A02",
    name: "Programming Reserve Bay A02",
    aisleLabel: "Aisle 1 South",
    mapX: 36,
    mapY: 31,
    mapWidth: 14,
    mapHeight: 10,
    displayOrder: 2,
    shelves: [
      { code: "01", name: "Shelf 01 (Overflow & Reserve)", levelNumber: 1, categoryName: "Programming Languages", slots: 8 },
    ],
  });

  const rackA03 = await createRackWithShelves({
    sectionId: sections.aiml.id,
    code: "A03",
    name: "Machine Learning Core Rack A03",
    aisleLabel: "Aisle 2 North",
    mapX: 62,
    mapY: 18,
    mapWidth: 14,
    mapHeight: 10,
    displayOrder: 3,
    shelves: [
      { code: "01", name: "Shelf 01 (ML Foundations)", levelNumber: 1, categoryName: "Machine Learning", slots: 8 },
      { code: "02", name: "Shelf 02 (Hands-On ML)", levelNumber: 2, categoryName: "Machine Learning", slots: 8 },
    ],
  });

  const rackA04 = await createRackWithShelves({
    sectionId: sections.aiml.id,
    code: "A04",
    name: "Pattern Recognition Rack A04",
    aisleLabel: "Aisle 2 South",
    mapX: 78,
    mapY: 31,
    mapWidth: 14,
    mapHeight: 10,
    displayOrder: 4,
    shelves: [
      { code: "01", name: "Shelf 01 (Statistical ML)", levelNumber: 1, categoryName: "Machine Learning", slots: 6 },
    ],
  });

  const rackB01 = await createRackWithShelves({
    sectionId: sections.algo.id,
    code: "B01",
    name: "Algorithms Rack B01",
    aisleLabel: "Aisle 3 West",
    mapX: 20,
    mapY: 64,
    mapWidth: 14,
    mapHeight: 10,
    displayOrder: 5,
    shelves: [
      { code: "01", name: "Shelf 01 (Intro & Guides)", levelNumber: 1, categoryName: "Algorithms & Data Structures", slots: 8 },
      { code: "02", name: "Shelf 02 (Reference Texts)", levelNumber: 2, categoryName: "Algorithms & Data Structures", slots: 8 },
    ],
  });

  const rackB02 = await createRackWithShelves({
    sectionId: sections.csse.id,
    code: "B02",
    name: "Systems & Engineering Rack B02",
    aisleLabel: "Aisle 4 East",
    mapX: 62,
    mapY: 64,
    mapWidth: 14,
    mapHeight: 10,
    displayOrder: 6,
    shelves: [
      { code: "01", name: "Shelf 01 (Computer Science)", levelNumber: 1, categoryName: "Computer Science", slots: 8 },
      { code: "02", name: "Shelf 02 (Software Engineering)", levelNumber: 2, categoryName: "Software Engineering", slots: 8 },
    ],
  });

  const rackC01 = await createRackWithShelves({
    sectionId: sections.data.id,
    code: "C01",
    name: "Databases & Data Systems C01",
    aisleLabel: "Level 1 Aisle A",
    mapX: 24,
    mapY: 22,
    mapWidth: 14,
    mapHeight: 10,
    displayOrder: 7,
    shelves: [
      { code: "01", name: "Shelf 01 (Databases)", levelNumber: 1, categoryName: "Databases", slots: 8 },
      { code: "02", name: "Shelf 02 (Distributed Systems)", levelNumber: 2, categoryName: "Distributed Systems", slots: 8 },
    ],
  });

  const rackC02 = await createRackWithShelves({
    sectionId: sections.cloudMath.id,
    code: "C02",
    name: "Cloud & Mathematics C02",
    aisleLabel: "Level 1 Aisle B",
    mapX: 66,
    mapY: 22,
    mapWidth: 14,
    mapHeight: 10,
    displayOrder: 8,
    shelves: [
      { code: "01", name: "Shelf 01 (Cloud Computing)", levelNumber: 1, categoryName: "Cloud Computing", slots: 8 },
      { code: "02", name: "Shelf 02 (Mathematics & AI)", levelNumber: 2, categoryName: "Mathematics & AI", slots: 8 },
    ],
  });

  const rackD01 = await createRackWithShelves({
    sectionId: sections.ops.id,
    code: "D01",
    name: "Operations Reference D01",
    aisleLabel: "Level 1 South Gallery",
    mapX: 46,
    mapY: 68,
    mapWidth: 16,
    mapHeight: 10,
    displayOrder: 9,
    shelves: [
      { code: "01", name: "Shelf 01 (Operations)", levelNumber: 1, categoryName: "Operations", slots: 6 },
    ],
  });

  const slotQueues = new Map<string, string[]>();
  function pushQueue(key: string, slotIds: string[]) {
    slotQueues.set(key, [...(slotQueues.get(key) ?? []), ...slotIds]);
  }

  pushQueue(
    "Programming Languages",
    rackA01.shelves[0]!.slots.slice(0, 6).map((s) => s.id)
  );
  // Put extra Python / Fluent Python copies onto A02 (multiple copy locations!) and A01 Shelf 02
  pushQueue(
    "Programming Languages",
    rackA01.shelves[1]!.slots.map((s) => s.id)
  );
  pushQueue(
    "Programming Languages",
    rackA02.shelves[0]!.slots.map((s) => s.id)
  );
  pushQueue(
    "Machine Learning",
    rackA03.shelves[1]!.slots.slice(0, 5).map((s) => s.id)
  );
  pushQueue(
    "Machine Learning",
    rackA03.shelves[0]!.slots.map((s) => s.id)
  );
  pushQueue(
    "Machine Learning",
    rackA04.shelves[0]!.slots.map((s) => s.id)
  );
  pushQueue(
    "Algorithms & Data Structures",
    rackB01.shelves[0]!.slots.map((s) => s.id)
  );
  pushQueue(
    "Algorithms & Data Structures",
    rackB01.shelves[1]!.slots.map((s) => s.id)
  );
  pushQueue(
    "Computer Science",
    rackB02.shelves[0]!.slots.map((s) => s.id)
  );
  pushQueue(
    "Software Engineering",
    rackB02.shelves[1]!.slots.map((s) => s.id)
  );
  pushQueue(
    "Databases",
    rackC01.shelves[0]!.slots.map((s) => s.id)
  );
  pushQueue(
    "Distributed Systems",
    rackC01.shelves[1]!.slots.map((s) => s.id)
  );
  pushQueue(
    "Cloud Computing",
    rackC02.shelves[0]!.slots.map((s) => s.id)
  );
  pushQueue(
    "Mathematics & AI",
    rackC02.shelves[1]!.slots.map((s) => s.id)
  );
  pushQueue(
    "Operations",
    rackD01.shelves[0]!.slots.slice(0, 2).map((s) => s.id)
  );

  const books = await prisma.book.findMany({
    orderBy: [{ category: "asc" }, { title: "asc" }],
    include: {
      copies: { orderBy: { copyCode: "asc" } },
    },
  });

  let assignedCount = 0;
  for (const book of books) {
    const queue = slotQueues.get(book.category);
    if (!queue) continue;

    for (const copy of book.copies) {
      // Leave the 3rd Operations copy unassigned so Unassigned Copies & Location Not Assigned can be inspected immediately
      if (book.category === "Operations" && queue.length === 0) {
        continue;
      }
      const nextSlotId = queue.shift();
      if (!nextSlotId) break;

      await prisma.shelfSlot.update({
        where: { id: nextSlotId },
        data: {
          bookCopyId: copy.id,
          assignedAt: new Date(),
        },
      });
      assignedCount += 1;
    }
  }

  console.log(`Seeded Main Library (2 floors, 7 sections, 9 racks) and assigned ${assignedCount} physical copy slot locations.`);
}

seedLibraryLocations()
  .catch((err) => {
    console.error("Failed to seed library locations:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
