import assert from "node:assert/strict";
import { IncomingMessage, ServerResponse } from "node:http";
import { PassThrough } from "node:stream";
import { before, describe, it } from "node:test";
import type { PrismaClient, UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";
import type { Express } from "express";
import { createApp } from "../src/app.js";
import { AuthService } from "../src/services/authService.js";
import { BookService } from "../src/services/bookService.js";
import { GroqUnavailableError } from "../src/services/groqService.js";
import { NexoraService } from "../src/services/nexoraService.js";
import { ResearchService } from "../src/services/researchService.js";
import type { BookRecord } from "../src/types/book.js";

async function invokeApp(
  app: Express,
  method: string,
  urlPath: string,
  options: { headers?: Record<string, string>; body?: unknown } = {}
): Promise<{ status: number; json: () => any }> {
  const reqSocket = new PassThrough();
  const resSocket = new PassThrough();
  resSocket.resume();

  const req = new IncomingMessage(reqSocket as never);
  req.method = method.toUpperCase();
  req.url = urlPath;
  req.headers = {
    host: "library.campus.edu",
    ...(options.headers
      ? Object.fromEntries(
          Object.entries(options.headers).map(([k, v]) => [k.toLowerCase(), v])
        )
      : {}),
  };

  if (options.body !== undefined) {
    const raw = JSON.stringify(options.body);
    req.headers["content-type"] = "application/json";
    req.headers["content-length"] = Buffer.byteLength(raw).toString();
    req.push(raw);
  }
  req.push(null);

  const res = new ServerResponse(req);
  res.assignSocket(resSocket as never);

  const chunks: Buffer[] = [];
  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);

  res.write = ((chunk: unknown, ...rest: unknown[]) => {
    if (chunk) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }
    return (origWrite as (...a: unknown[]) => boolean)(chunk, ...rest);
  }) as typeof res.write;

  return new Promise((resolve) => {
    res.end = ((chunk?: unknown, ...rest: unknown[]) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      const result = (origEnd as (...a: unknown[]) => ServerResponse)(
        chunk,
        ...rest
      );
      const rawText = Buffer.concat(chunks).toString("utf8");
      resolve({
        status: res.statusCode,
        json: () => JSON.parse(rawText || "{}"),
      });
      return result;
    }) as typeof res.end;

    app(req as never, res as never);
  });
}

function createResearchTestDb(
  facultyHash: string,
  studentHash: string
): PrismaClient {
  let idSeq = 100;
  const nextId = (p: string) => `${p}_${++idSeq}`;

  const books: BookRecord[] = [
    {
      id: "bk_cv",
      title: "Hands-On Machine Learning with Scikit-Learn, Keras, and TensorFlow",
      author: "Aurélien Géron",
      isbn: "9781098125974",
      description: "Covers neural networks, CNNs, computer vision, and deep learning.",
      category: "Machine Learning",
      subjects: ["Artificial Intelligence", "Machine Learning", "Computer Vision"],
      keywords: ["deep learning", "computer vision", "neural networks"],
      level: "beginner",
      publisher: "O'Reilly Media",
      publishedYear: 2022,
      edition: "3rd Edition",
      coverImageUrl: null,
      shelfLocation: "CS-ML-101",
      totalCopies: 4,
      availableCopies: 3,
      isSample: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  const users: Array<{
    id: string;
    name: string;
    email: string;
    passwordHash: string;
    role: UserRole;
    memberId: string | null;
    department: string | null;
    designation: string | null;
    researchInterests: string[];
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  }> = [
    {
      id: "u_fac_1",
      name: "Dr. Meera Nair",
      email: "meera@university.edu",
      passwordHash: facultyHash,
      role: "FACULTY",
      memberId: "FAC-1",
      department: "AI & Data Science",
      designation: "Associate Professor",
      researchInterests: ["Machine Learning", "Computer Vision"],
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: "u_stu_1",
      name: "Aarav Student",
      email: "student@university.edu",
      passwordHash: studentHash,
      role: "STUDENT",
      memberId: "STU-1",
      department: "IT",
      designation: null,
      researchInterests: [],
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  const studentProfiles: any[] = [];
  const researchSessions: any[] = [];

  const db: any = {
    circulationPolicy: { findUnique: async () => null },
    borrowTransaction: { count: async () => 0 },
    user: {
      findUnique: async ({ where }: any) => {
        if (where.id) return users.find((u) => u.id === where.id) ?? null;
        if (where.email) return users.find((u) => u.email === where.email) ?? null;
        if (where.memberId) return users.find((u) => u.memberId === where.memberId) ?? null;
        return null;
      },
      findMany: async ({ where }: any = {}) =>
        users.filter(
          (u) =>
            (!where?.role || u.role === where.role) &&
            (where?.isActive === undefined || u.isActive === where.isActive)
        ),
      create: async ({ data }: any) => {
        const row = {
          id: nextId("usr"),
          designation: null,
          researchInterests: [],
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        users.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const idx = users.findIndex((u) => u.id === where.id);
        Object.assign(users[idx], data, { updatedAt: new Date() });
        return users[idx];
      },
    },
    book: {
      findMany: async () => [...books],
      findUnique: async ({ where }: any) =>
        books.find((b) => b.id === where.id) ?? null,
    },
    studentResearchProfile: {
      findUnique: async ({ where }: any) =>
        studentProfiles.find((p) => p.userId === where.userId) ?? null,
      upsert: async ({ where, create, update }: any) => {
        const existing = studentProfiles.find((p) => p.userId === where.userId);
        if (existing) {
          Object.assign(existing, update, { updatedAt: new Date() });
          return existing;
        }
        const created = { id: nextId("srp"), ...create, createdAt: new Date(), updatedAt: new Date() };
        studentProfiles.push(created);
        return created;
      },
    },
    researchSession: {
      create: async ({ data }: any) => {
        const row = { id: nextId("rses"), ...data, createdAt: new Date() };
        researchSessions.unshift(row);
        return row;
      },
      findMany: async ({ where }: any) =>
        researchSessions.filter((s) => s.userId === where.userId),
    },
  };

  return db as unknown as PrismaClient;
}

const mockAcademicFetch = (async (url: string | URL | Request) => {
  const u = String(url);
  if (u.includes("api.openalex.org/works")) {
    return new Response(
      JSON.stringify({
        results: [
          {
            id: "https://openalex.org/W123456789",
            display_name: "Deep Residual Learning for Image Recognition",
            publication_year: 2016,
            doi: "https://doi.org/10.1109/CVPR.2016.90",
            cited_by_count: 150000,
            primary_location: {
              source: { display_name: "IEEE CVPR" },
            },
            open_access: {
              oa_url: "https://arxiv.org/pdf/1512.03385.pdf",
            },
            authorships: [
              { author: { display_name: "Kaiming He" } },
              { author: { display_name: "Xiangyu Zhang" } },
            ],
            abstract_inverted_index: {
              "Deeper": [0],
              "neural": [1],
              "networks": [2],
              "are": [3],
              "harder": [4],
              "to": [5],
              "train.": [6],
              "We": [7],
              "propose": [8],
              "a": [9],
              "residual": [10],
              "learning": [11],
              "framework": [12],
              "for": [13],
              "image": [14],
              "classification.": [15],
            },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }
  if (u.includes("export.arxiv.org/api/query")) {
    return new Response(
      `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <id>http://arxiv.org/abs/2010.11929</id>
          <published>2020-10-22T17:55:00Z</published>
          <title>An Image is Worth 16x16 Words: Transformers for Image Recognition</title>
          <summary>While the Transformer architecture has become the standard for NLP, its applications to computer vision remain limited. We show Vision Transformers achieve strong accuracy on ImageNet.</summary>
          <author><name>Alexey Dosovitskiy</name></author>
          <link title="pdf" href="http://arxiv.org/pdf/2010.11929v2" />
        </entry>
      </feed>`,
      { status: 200, headers: { "Content-Type": "application/atom+xml" } }
    );
  }
  if (u.includes("api.nsf.gov/services/v1/awards.json")) {
    return new Response(
      JSON.stringify({
        response: {
          award: [
            {
              id: "2400123",
              title: "REU Site: Undergraduate Research in Computer Vision and AI",
              agency: "NSF",
              awardeeName: "State University",
              awardeeCity: "Austin",
              awardeeStateCode: "TX",
              expDate: "12/31/2027",
              estimatedTotalAmt: "400000",
              abstractText: "Supports undergraduate research training in AI and computer vision.",
            },
          ],
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }
  return new Response("{}", { status: 404 });
}) as typeof fetch;

describe("Nexus Research Compass & NEXORA Integration", () => {
  let app: Express;
  let facultyToken = "";
  let studentToken = "";

  before(async () => {
    const [facHash, stuHash] = await Promise.all([
      bcrypt.hash("FacultyPass123!", 10),
      bcrypt.hash("StudentPass123!", 10),
    ]);
    const db = createResearchTestDb(facHash, stuHash);
    const auth = new AuthService(db);
    const books = new BookService(db);
    const research = new ResearchService({
      db,
      books,
      fetchFn: mockAcademicFetch,
      groqJsonFn: async () => {
        throw new GroqUnavailableError("Deterministic offline fallback");
      },
    });
    const nexora = new NexoraService({
      books,
      research,
      groqJsonFn: async () => {
        throw new GroqUnavailableError("Deterministic offline fallback");
      },
    });

    app = createApp({ db, auth, books, research, nexora });

    const facLogin = await invokeApp(app, "POST", "/api/auth/login", {
      body: { email: "meera@university.edu", password: "FacultyPass123!" },
    });
    facultyToken = facLogin.json().data.token;

    const stuLogin = await invokeApp(app, "POST", "/api/auth/login", {
      body: { email: "student@university.edu", password: "StudentPass123!" },
    });
    studentToken = stuLogin.json().data.token;
  });

  it("registers new Faculty with research interests and restricts interest updates strictly to authenticated Faculty owner", async () => {
    const regFac = await invokeApp(app, "POST", "/api/auth/register", {
      body: {
        name: "Dr. Vikram Rao",
        email: "vikram@university.edu",
        password: "StrongPassword123!",
        role: "FACULTY",
        department: "Cybersecurity",
        designation: "Assistant Professor",
        researchInterests: "Cybersecurity, Cloud Computing, Network Defense",
      },
    });
    assert.equal(regFac.status, 201);
    assert.deepEqual(regFac.json().data.user.researchInterests, [
      "Cybersecurity",
      "Cloud Computing",
      "Network Defense",
    ]);

    // Student blocked from updating faculty research interests
    const studentPatch = await invokeApp(
      app,
      "PATCH",
      "/api/auth/me/research-interests",
      {
        headers: { Authorization: `Bearer ${studentToken}` },
        body: { researchInterests: ["Robotics"] },
      }
    );
    assert.equal(studentPatch.status, 403);

    // Authenticated faculty updates their own interests -> immediately reflected in Research Compass
    const newFacToken = regFac.json().data.token;
    const facPatch = await invokeApp(
      app,
      "PATCH",
      "/api/auth/me/research-interests",
      {
        headers: { Authorization: `Bearer ${newFacToken}` },
        body: {
          researchInterests: ["Computer Vision", "Edge AI"],
          designation: "Professor of AI",
        },
      }
    );
    assert.equal(facPatch.status, 200);
    assert.deepEqual(facPatch.json().data.user.researchInterests, [
      "Computer Vision",
      "Edge AI",
    ]);

    const compassAfterUpdate = await invokeApp(app, "POST", "/api/research/compass", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { query: "I want to explore Computer Vision research as a beginner" },
    });
    assert.equal(compassAfterUpdate.status, 200);
    const matchedNames = compassAfterUpdate
      .json()
      .data.matchedFaculty.map((f: any) => f.name);
    assert.ok(matchedNames.includes("Dr. Vikram Rao"));
  });

  it("retrieves grounded OpenAlex/arXiv papers, NSF opportunities, NexusLib books, mind map, and enforces visitor privacy", async () => {
    const visitorCompass = await invokeApp(app, "POST", "/api/research/compass", {
      body: {
        query:
          "I'm a second-year IT student interested in Artificial Intelligence and Computer Vision. I'm a beginner.",
      },
    });
    assert.equal(visitorCompass.status, 200);
    const vd = visitorCompass.json().data;
    assert.equal(vd.interestProfile.academicLevel, "beginner");
    assert.equal(vd.papers.length, 2);
    assert.ok(vd.papers.some((p: any) => p.sourceName === "OpenAlex"));
    assert.ok(vd.papers.some((p: any) => p.sourceName === "arXiv"));
    assert.ok(vd.papers[0].simplification.groundedInAbstract);
    assert.ok(vd.libraryBooks.length >= 1);
    assert.ok(vd.opportunities.some((o: any) => o.sourceName === "NSF Awards API"));
    assert.ok(vd.mindMap.children.length === 6);

    // Visitor must NOT receive faculty institutional emails directly
    for (const fac of vd.matchedFaculty) {
      assert.equal(fac.email, null);
    }

    // Signed-in Student receives matched faculty institutional contact & editable email draft
    const studentCompass = await invokeApp(app, "POST", "/api/research/compass", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { query: "Find Computer Vision research papers and faculty" },
    });
    assert.equal(studentCompass.status, 200);
    const sd = studentCompass.json().data;
    assert.ok(sd.matchedFaculty[0].email.includes("@university.edu"));
    assert.ok(sd.emailDrafts.length >= 1);

    // Student cannot read another account via profile endpoint (uses req.user.id only); visitor rejected
    const visProfile = await invokeApp(app, "GET", "/api/research/profile");
    assert.equal(visProfile.status, 401);

    const saveStuProf = await invokeApp(app, "PUT", "/api/research/profile", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { interests: ["Computer Vision", "AI"], academicLevel: "beginner" },
    });
    assert.equal(saveStuProf.status, 200);
    assert.deepEqual(saveStuProf.json().data.profile.interests, [
      "Computer Vision",
      "AI",
    ]);
  });

  it("supports NEXORA English & Telugu Research Compass mode switching and shared research queries", async () => {
    const openRc = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Open Research Compass." },
    });
    assert.equal(openRc.status, 200);
    assert.equal(openRc.json().data.uiAction?.type, "SWITCH_MODE");
    assert.equal(openRc.json().data.uiAction?.targetMode, "research");

    const teOpenRc = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Research Compass తెరవండి." },
    });
    assert.equal(teOpenRc.json().data.language, "te");
    assert.equal(teOpenRc.json().data.uiAction?.type, "SWITCH_MODE");
    assert.equal(teOpenRc.json().data.uiAction?.targetMode, "research");

    const backNexora = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "Switch to NEXORA." },
    });
    assert.equal(backNexora.json().data.uiAction?.type, "SWITCH_MODE");
    assert.equal(backNexora.json().data.uiAction?.targetMode, "chat");

    const teBackNexora = await invokeApp(app, "POST", "/api/nexora/chat", {
      body: { message: "NEXORA కి వెళ్ళు." },
    });
    assert.equal(teBackNexora.json().data.language, "te");
    assert.equal(teBackNexora.json().data.uiAction?.targetMode, "chat");

    // Inline shared query does NOT unnecessarily hijack window mode
    const findFac = await invokeApp(app, "POST", "/api/nexora/chat", {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { message: "Find faculty interested in Machine Learning." },
    });
    assert.equal(findFac.status, 200);
    assert.equal(findFac.json().data.intent, "research_query");
    assert.match(findFac.json().data.reply, /Dr\. Meera Nair/);
    assert.equal(findFac.json().data.uiAction, undefined);
  });
});
