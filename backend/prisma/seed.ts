import "dotenv/config";
import crypto from "node:crypto";
import { CopyStatus, PrismaClient, UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

export interface SampleBookSeed {
  title: string;
  author: string;
  isbn: string;
  description: string;
  category: string;
  subjects: string[];
  keywords: string[];
  level: "beginner" | "intermediate" | "advanced" | "reference";
  publisher: string;
  publishedYear: number;
  edition: string;
  shelfLocation: string;
  totalCopies: number;
  availableCopies: number;
  isSample: boolean;
}

export const SAMPLE_BOOKS: SampleBookSeed[] = [
  {
    title: "Hands-On Machine Learning with Scikit-Learn, Keras, and TensorFlow",
    author: "Aurélien Géron",
    isbn: "9781098125974",
    description:
      "A practical, beginner-friendly introduction to machine learning and deep learning using Python, covering linear regression, classification, decision trees, ensembles, and neural networks from foundational concepts to production workflows.",
    category: "Machine Learning",
    subjects: ["Machine Learning", "Deep Learning", "Artificial Intelligence", "Python"],
    keywords: [
      "machine learning",
      "basics",
      "scikit-learn",
      "tensorflow",
      "neural networks",
      "supervised learning",
      "python",
      "beginner",
    ],
    level: "beginner",
    publisher: "O'Reilly Media",
    publishedYear: 2022,
    edition: "3rd Edition",
    shelfLocation: "CS-ML-101",
    totalCopies: 5,
    availableCopies: 3,
    isSample: true,
  },
  {
    title: "Machine Learning for Absolute Beginners: A Plain English Introduction",
    author: "Oliver Theobald",
    isbn: "9781722854577",
    description:
      "Designed for students with no prior mathematics or coding background, this guide explains core machine learning concepts, data scrubbing, regression, clustering, and model evaluation in clear, accessible language.",
    category: "Machine Learning",
    subjects: ["Machine Learning", "Data Science", "Foundations"],
    keywords: [
      "machine learning",
      "absolute beginners",
      "basics",
      "introductory",
      "regression",
      "clustering",
      "data science",
    ],
    level: "beginner",
    publisher: "Scatterplot Press",
    publishedYear: 2021,
    edition: "3rd Edition",
    shelfLocation: "CS-ML-102",
    totalCopies: 4,
    availableCopies: 4,
    isSample: true,
  },
  {
    title: "Pattern Recognition and Machine Learning",
    author: "Christopher M. Bishop",
    isbn: "9780387310732",
    description:
      "A comprehensive mathematical treatment of statistical pattern recognition and machine learning, covering Bayesian inference, graphical models, kernel methods, and probabilistic models for graduate researchers.",
    category: "Machine Learning",
    subjects: ["Machine Learning", "Statistical Learning", "Pattern Recognition", "Mathematics"],
    keywords: [
      "bayesian",
      "probability",
      "graphical models",
      "kernel methods",
      "research",
      "theory",
      "machine learning",
    ],
    level: "advanced",
    publisher: "Springer",
    publishedYear: 2006,
    edition: "1st Edition",
    shelfLocation: "CS-ML-210",
    totalCopies: 3,
    availableCopies: 1,
    isSample: true,
  },
  {
    title: "Designing Data-Intensive Applications",
    author: "Martin Kleppmann",
    isbn: "9781449373320",
    description:
      "Explores the principles behind reliable, scalable, and maintainable distributed systems, covering replication, partitioning, consensus, distributed transactions, batch processing, and stream processing.",
    category: "Distributed Systems",
    subjects: ["Distributed Systems", "Cloud Computing", "Database Internals", "Architecture"],
    keywords: [
      "distributed systems",
      "cloud computing",
      "replication",
      "consensus",
      "partitioning",
      "scalability",
      "streaming",
    ],
    level: "intermediate",
    publisher: "O'Reilly Media",
    publishedYear: 2017,
    edition: "1st Edition",
    shelfLocation: "CS-DS-301",
    totalCopies: 4,
    availableCopies: 2,
    isSample: true,
  },
  {
    title: "Cloud Native Patterns: Designing Change-Tolerant Software",
    author: "Cornelia Davis",
    isbn: "9781617294297",
    description:
      "Guides engineers through building resilient applications for cloud computing platforms using microservices, event-driven architectures, configuration management, service discovery, and Kubernetes patterns.",
    category: "Cloud Computing",
    subjects: ["Cloud Computing", "Distributed Systems", "Microservices", "Software Architecture"],
    keywords: [
      "cloud computing",
      "cloud native",
      "microservices",
      "kubernetes",
      "resilience",
      "distributed systems",
    ],
    level: "intermediate",
    publisher: "Manning Publications",
    publishedYear: 2019,
    edition: "1st Edition",
    shelfLocation: "CS-CC-114",
    totalCopies: 3,
    availableCopies: 3,
    isSample: true,
  },
  {
    title: "Distributed Systems: Principles and Paradigms",
    author: "Andrew S. Tanenbaum & Maarten van Steen",
    isbn: "9781543057386",
    description:
      "A foundational academic textbook examining distributed architectures, communication protocols, naming, synchronization, fault tolerance, and consistency models in modern networked and cloud environments.",
    category: "Distributed Systems",
    subjects: ["Distributed Systems", "Cloud Computing", "Computer Networks"],
    keywords: [
      "distributed systems",
      "fault tolerance",
      "consistency",
      "cloud computing",
      "synchronization",
      "textbook",
    ],
    level: "intermediate",
    publisher: "CreateSpace / Pearson",
    publishedYear: 2017,
    edition: "3rd Edition",
    shelfLocation: "CS-DS-305",
    totalCopies: 2,
    availableCopies: 0,
    isSample: true,
  },
  {
    title: "Python Crash Course: A Hands-On, Project-Based Introduction to Programming",
    author: "Eric Matthes",
    isbn: "9781718502703",
    description:
      "Clear, step-by-step explanations of Python programming fundamentals—variables, lists, dictionaries, functions, classes, testing, and real-world projects in data visualization and web apps.",
    category: "Programming Languages",
    subjects: ["Python", "Programming", "Software Development"],
    keywords: [
      "python",
      "programming",
      "basics",
      "beginner",
      "projects",
      "functions",
      "classes",
    ],
    level: "beginner",
    publisher: "No Starch Press",
    publishedYear: 2023,
    edition: "3rd Edition",
    shelfLocation: "CS-PY-101",
    totalCopies: 6,
    availableCopies: 5,
    isSample: true,
  },
  {
    title: "Fluent Python: Clear, Concise, and Effective Programming",
    author: "Luciano Ramalho",
    isbn: "9781492056355",
    description:
      "Deep dive into Python's data model, iterators, generators, decorators, concurrency, and idiomatic patterns for developers seeking to write expressive, maintainable Python code.",
    category: "Programming Languages",
    subjects: ["Python", "Software Engineering", "Concurrency"],
    keywords: [
      "python",
      "fluent",
      "idiomatic",
      "generators",
      "decorators",
      "async",
      "programming",
    ],
    level: "intermediate",
    publisher: "O'Reilly Media",
    publishedYear: 2022,
    edition: "2nd Edition",
    shelfLocation: "CS-PY-204",
    totalCopies: 4,
    availableCopies: 2,
    isSample: true,
  },
  {
    title: "Introduction to Algorithms",
    author: "Thomas H. Cormen, Charles E. Leiserson, Ronald L. Rivest & Clifford Stein",
    isbn: "9780262046305",
    description:
      "The authoritative reference book on algorithms and data structures, providing rigorous analysis and pseudocode for sorting, graph algorithms, dynamic programming, greedy methods, and NP-completeness.",
    category: "Algorithms & Data Structures",
    subjects: ["Data Structures", "Algorithms", "Computer Science Theory"],
    keywords: [
      "algorithms",
      "data structures",
      "reference",
      "clrs",
      "graphs",
      "dynamic programming",
      "complexity",
    ],
    level: "reference",
    publisher: "MIT Press",
    publishedYear: 2022,
    edition: "4th Edition",
    shelfLocation: "CS-AL-401",
    totalCopies: 5,
    availableCopies: 2,
    isSample: true,
  },
  {
    title: "The Algorithm Design Manual",
    author: "Steven S. Skiena",
    isbn: "9783030542559",
    description:
      "Combines practical algorithm design techniques with an extensive catalog of algorithmic problems, making it an essential reference for data structures, graph optimization, and combinatorial search.",
    category: "Algorithms & Data Structures",
    subjects: ["Algorithms", "Data Structures", "Problem Solving"],
    keywords: [
      "algorithms",
      "data structures",
      "reference",
      "combinatorics",
      "graphs",
      "design",
    ],
    level: "reference",
    publisher: "Springer",
    publishedYear: 2020,
    edition: "3rd Edition",
    shelfLocation: "CS-AL-405",
    totalCopies: 3,
    availableCopies: 3,
    isSample: true,
  },
  {
    title: "Grokking Algorithms: An Illustrated Guide for Programmers and Other Curious People",
    author: "Aditya Y. Bhargava",
    isbn: "9781633438538",
    description:
      "An illustrated, approachable introduction to essential data structures and algorithms—binary search, recursion, hash tables, breadth-first search, Dijkstra's algorithm, and dynamic programming.",
    category: "Algorithms & Data Structures",
    subjects: ["Algorithms", "Data Structures", "Python"],
    keywords: [
      "algorithms",
      "data structures",
      "beginner",
      "illustrated",
      "recursion",
      "hash tables",
    ],
    level: "beginner",
    publisher: "Manning Publications",
    publishedYear: 2024,
    edition: "2nd Edition",
    shelfLocation: "CS-AL-102",
    totalCopies: 4,
    availableCopies: 4,
    isSample: true,
  },
  {
    title: "Database System Concepts",
    author: "Abraham Silberschatz, Henry F. Korth & S. Sudarshan",
    isbn: "9780078022159",
    description:
      "Comprehensive academic reference covering relational database design, SQL, indexing, query optimization, transaction management, concurrency control, and distributed databases.",
    category: "Databases",
    subjects: ["Databases", "SQL", "Transaction Processing", "Data Modeling"],
    keywords: [
      "databases",
      "postgresql",
      "sql",
      "indexing",
      "transactions",
      "relational model",
      "reference",
    ],
    level: "reference",
    publisher: "McGraw-Hill Education",
    publishedYear: 2019,
    edition: "7th Edition",
    shelfLocation: "CS-DB-201",
    totalCopies: 3,
    availableCopies: 2,
    isSample: true,
  },
  {
    title: "Mathematics for Machine Learning",
    author: "Marc Peter Deisenroth, A. Aldo Faisal & Cheng Soon Ong",
    isbn: "9781108455145",
    description:
      "Bridges the mathematical gap for students entering machine learning, building intuition in linear algebra, analytic geometry, matrix decompositions, vector calculus, probability, and optimization.",
    category: "Mathematics & AI",
    subjects: ["Mathematics", "Linear Algebra", "Machine Learning", "Probability"],
    keywords: [
      "linear algebra",
      "calculus",
      "probability",
      "machine learning",
      "mathematics",
      "optimization",
    ],
    level: "intermediate",
    publisher: "Cambridge University Press",
    publishedYear: 2020,
    edition: "1st Edition",
    shelfLocation: "MA-ML-108",
    totalCopies: 4,
    availableCopies: 3,
    isSample: true,
  },
  {
    title: "Clean Architecture: A Craftsman's Guide to Software Structure and Design",
    author: "Robert C. Martin",
    isbn: "9780134494166",
    description:
      "Presents universal rules of software architecture, SOLID design principles, component boundaries, and maintainable system layering for full-stack and backend engineers.",
    category: "Software Engineering",
    subjects: ["Software Architecture", "Design Patterns", "Software Engineering"],
    keywords: [
      "architecture",
      "solid",
      "design patterns",
      "clean code",
      "maintainability",
      "backend",
    ],
    level: "intermediate",
    publisher: "Pearson",
    publishedYear: 2017,
    edition: "1st Edition",
    shelfLocation: "CS-SE-212",
    totalCopies: 3,
    availableCopies: 1,
    isSample: true,
  },
];

function generateQrToken(): string {
  return `nxqr_${crypto.randomBytes(18).toString("base64url")}`;
}

function buildCopyCode(isbn: string | null, index: number): string {
  const prefix = isbn ? isbn.slice(-4) : "BOOK";
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `NX-${prefix}-C${index + 1}-${rand}`;
}

export async function seedSampleBooksIfEmpty(): Promise<number> {
  const existingCount = await prisma.book.count();
  if (existingCount > 0) {
    return 0;
  }

  let inserted = 0;
  for (const book of SAMPLE_BOOKS) {
    await prisma.book.upsert({
      where: { isbn: book.isbn },
      update: {},
      create: book,
    });
    inserted += 1;
  }
  return inserted;
}

export async function seedCirculationSetup(): Promise<{
  policiesSeeded: number;
  copiesCreated: number;
  usersSeeded: number;
}> {
  let policiesSeeded = 0;
  const defaultPolicies: Array<{ role: UserRole; loanDurationDays: number }> = [
    { role: UserRole.STUDENT, loanDurationDays: 14 },
    { role: UserRole.FACULTY, loanDurationDays: 14 },
    { role: UserRole.ADMIN, loanDurationDays: 14 },
  ];

  for (const policy of defaultPolicies) {
    const existing = await prisma.circulationPolicy.findUnique({
      where: { role: policy.role },
    });
    if (!existing) {
      await prisma.circulationPolicy.create({
        data: {
          role: policy.role,
          loanDurationDays: policy.loanDurationDays,
          maxActiveLoans: null,
        },
      });
      policiesSeeded += 1;
    }
  }

  let copiesCreated = 0;
  const books = await prisma.book.findMany({
    include: { _count: { select: { copies: true } } },
  });

  for (const book of books) {
    if (book._count.copies > 0) {
      continue;
    }
    const targetTotal = Math.max(book.totalCopies, 1);
    const targetAvailable = Math.min(Math.max(book.availableCopies, 0), targetTotal);

    for (let i = 0; i < targetTotal; i += 1) {
      const isAvailable = i < targetAvailable;
      await prisma.bookCopy.create({
        data: {
          bookId: book.id,
          copyCode: buildCopyCode(book.isbn, i),
          qrToken: generateQrToken(),
          status: isAvailable ? CopyStatus.AVAILABLE : CopyStatus.MAINTENANCE,
          condition: "Good",
          notes: isAvailable
            ? "Available on shelf"
            : "Reserved / shelf maintenance copy",
        },
      });
      copiesCreated += 1;
    }
  }

  let usersSeeded = 0;
  const adminCount = await prisma.user.count({ where: { role: UserRole.ADMIN } });
  if (adminCount === 0) {
    const adminPassword = process.env.INITIAL_ADMIN_PASSWORD?.trim() || "Admin@NexusLib2026";
    const passwordHash = await bcrypt.hash(adminPassword, 12);
    await prisma.user.create({
      data: {
        name: "NexusLib Chief Librarian",
        email: process.env.INITIAL_ADMIN_EMAIL?.trim() || "admin@nexuslib.local",
        passwordHash,
        role: UserRole.ADMIN,
        memberId: "LIB-ADMIN-001",
        department: "Central Library",
      },
    });
    usersSeeded += 1;
  }

  if (process.env.NODE_ENV !== "production") {
    const devUsers: Array<{
      email: string;
      name: string;
      role: UserRole;
      memberId: string;
      department: string;
      password: string;
    }> = [
      {
        email: "student@nexuslib.local",
        name: "Aarav Sharma (Sample Student)",
        role: UserRole.STUDENT,
        memberId: "STU-2026-101",
        department: "Computer Science",
        password: "Student@NexusLib2026",
      },
      {
        email: "faculty@nexuslib.local",
        name: "Dr. Meera Nair (Sample Faculty)",
        role: UserRole.FACULTY,
        memberId: "FAC-2026-014",
        department: "AI & Data Science",
        password: "Faculty@NexusLib2026",
      },
    ];

    for (const devUser of devUsers) {
      const exists = await prisma.user.findUnique({ where: { email: devUser.email } });
      if (!exists) {
        const passwordHash = await bcrypt.hash(devUser.password, 12);
        await prisma.user.create({
          data: {
            name: devUser.name,
            email: devUser.email,
            passwordHash,
            role: devUser.role,
            memberId: devUser.memberId,
            department: devUser.department,
          },
        });
        usersSeeded += 1;
      }
    }
  }

  return { policiesSeeded, copiesCreated, usersSeeded };
}

const isExecutedDirectly =
  process.argv[1]?.endsWith("seed.ts") || process.argv[1]?.endsWith("seed.js");

if (isExecutedDirectly) {
  seedSampleBooksIfEmpty()
    .then(async (bookCount) => {
      const circ = await seedCirculationSetup();
      console.log(
        `Seed complete: books=${bookCount}, policies=${circ.policiesSeeded}, physicalCopies=${circ.copiesCreated}, users=${circ.usersSeeded}`
      );
    })
    .catch((err) => {
      console.error("Failed to seed database:", err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
