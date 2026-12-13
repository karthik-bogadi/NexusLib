# 📚 NexusLib – AI-Powered Smart Library Management System

<p align="center">
  <strong>More Than a Library. A Smarter Campus Resource Ecosystem.</strong>
</p>

<p align="center">
  An intelligent, AI-powered library platform that transforms traditional library operations into a connected ecosystem for book discovery, resource sharing, and academic exploration.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React-Frontend-61DAFB?style=for-the-badge&logo=react&logoColor=black" />
  <img src="https://img.shields.io/badge/Node.js-Backend-339933?style=for-the-badge&logo=node.js&logoColor=white" />
  <img src="https://img.shields.io/badge/TypeScript-Language-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img src="https://img.shields.io/badge/PostgreSQL-Database-4169E1?style=for-the-badge&logo=postgresql&logoColor=white" />
  <img src="https://img.shields.io/badge/Groq-AI-F55036?style=for-the-badge" />
</p>

<p align="center">
  <strong>Developed by Team Bite and Bind</strong><br/>
  Prasad V. Potluri Siddhartha Institute of Technology (PVPSIT)
</p>

---

## 🌟 Overview

Traditional libraries are primarily designed around book catalogues and borrowing operations. However, modern students need much more than access to books. They need intelligent recommendations, convenient resource access, academic research support, and assistance with everyday library activities.

**NexusLib** is an AI-powered Smart Library Management System designed to address these needs through a unified digital platform.

It combines traditional library management with artificial intelligence, QR-code technology, secure authentication, and conversational automation.

With NexusLib, users can discover books through natural language, manage borrowing operations using QR codes, and interact with **NEXORA**, an intelligent AI library assistant.

Our vision extends beyond books to create a smarter, more accessible, and resource-rich campus learning environment.

## 🎯 Key Features

### 1. 🤖 AI-Powered Book Discovery & Recommendations

Discover books using both traditional search and natural-language queries.

- Search books by title, author, ISBN, subject, and keywords.
- Use natural-language queries to describe learning requirements.
- Identify subjects, keywords, and learning levels using Groq AI.
- Receive relevant book recommendations ranked by relevance.
- Explore detailed book information, descriptions, publishers, editions, and availability.
- Filter books by categories and other supported criteria.

**Example:**

Instead of searching for an exact title, a student can ask:

> "I want beginner-friendly books to learn Machine Learning."

NexusLib understands the learning requirement and retrieves relevant books from its database.

### 2. 📱 QR-Based Book Issue & Return

A digital circulation system that connects individual physical book copies with QR codes.

**Admin functionalities:**
- Register and manage physical book copies.
- Generate unique QR codes for individual copies.
- Preview, download, and print QR labels.
- Manage copy status and circulation operations.

**Student and Faculty functionalities:**
- Scan QR codes to identify physical copies.
- Check availability and borrowing eligibility.
- Confirm book issue and return operations.
- View borrowing history and due dates.
- Track current borrowing information.

**How it works:**

1. Admin registers a physical book copy.
2. NexusLib generates a unique QR code.
3. Student or Faculty scans the QR code.
4. The backend validates availability and borrowing eligibility.
5. The user confirms the operation.
6. The borrowing transaction is created.
7. Copy status and book availability are updated.

The return process similarly validates the active borrowing transaction and updates the copy status.

### 3. 🔐 Role-Based Authentication & Authorization

Secure access management for different categories of library users.

| Role | Capabilities |
|---|---|
| Admin / Librarian | Manage books, physical copies, users, QR codes, and circulation |
| Student | Discover books, borrow, return, and track borrowing history |
| Faculty | Discover books, borrow, return, and track borrowing history |
| Visitor | Browse the public book catalogue |

Security features:
- Student and Faculty registration.
- Secure login and logout.
- Password hashing using bcryptjs.
- JWT-based authentication.
- Protected backend APIs.
- Role-based authorization.
- Admin account provisioning and user management.

### 4. 🧠 NEXORA – The AI Brain of NexusLib

**Ask anything. Find everything. Let NEXORA do it.**

NEXORA is the intelligent conversational assistant integrated into NexusLib.

Unlike a basic chatbot that only provides predefined responses, NEXORA is designed to interact with the application's backend, retrieve live library information, and execute authorized operations.

**Core capabilities:**

- Conversational interaction through a floating chat interface.
- Natural-language intent understanding using Groq AI.
- Retrieval of current library information from the database.
- Book discovery and availability queries.
- Access to physical copy and borrowing information.
- Role-aware information retrieval.
- Conversational registration and login workflows.
- Authorized backend action execution.
- Confirmation-based handling of consequential operations.
- Book cards and QR information within supported responses.

**Example interactions:**

```text
User: Find beginner-friendly Python books.

NEXORA: Here are some matching books
available in the library.
```

```text
User: Show me available Machine Learning books.

NEXORA: Retrieves current availability
and displays matching books.
```

```text
User: I want to register in NexusLib.

NEXORA: Guides the user through
the registration workflow.
```

**Controlled AI execution workflow:**

```text
Natural Language Request
          |
          v
    Groq AI Processing
          |
          v
    Intent Understanding
          |
          v
 Permission & Validation
          |
          v
 Backend API Execution
          |
          v
    Result Verification
          |
          v
 Accurate AI Response
```

NEXORA uses the following backend endpoints for its conversational workflows:

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/nexora/chat` | Conversational interaction |
| POST | `/api/nexora/confirm` | Confirmation of supported actions |

**Security consideration:** Passwords are collected through protected application inputs and should never be sent to the Groq API or retained in conversation history.

Voice interaction is currently under development.

---

## 🚀 Upcoming Innovations

NexusLib aims to evolve into a complete campus resource and academic discovery ecosystem.

The following are proposed innovation modules, not claims of completed functionality.

### 5. 📦 Beyond Books – Library of Things

**Borrow more than books!**

Students often need equipment for academic activities, projects, presentations, and college events. Purchasing equipment for occasional use is not always practical.

Beyond Books proposes a campus resource-sharing system where students can access shared equipment through the library.

**Proposed resources:**
- Cameras and tripods.
- Microphones and headphones.
- HDMI adapters.
- Calculators.
- Project toolkits.
- Other useful academic equipment.

**Planned functionalities:**
- Equipment catalogue and search.
- Item descriptions and condition information.
- Availability checking.
- QR-based borrowing and returns.
- Due-date and borrowing-status tracking.
- Admin inventory management.

**Proposed borrowing policy:**

Free borrowing for students, with appropriate overdue and damage policies approved by the institution.

> Borrow what you need. Return when you're done. Share more, spend less.

### 6. 🔬 Nexus Research Compass

**From curiosity to research discovery.**

Research Compass aims to help students explore academic research based on their interests, learning levels, and goals.

**Proposed functionalities:**

- Student interest profiling.
- Relevant research paper discovery.
- AI-powered research paper simplification.
- Research topic exploration.
- Visual learning roadmaps and prerequisite identification.
- Faculty matching based on verified research interests.
- Discovery of verified research and project opportunities.

**Example:**

A student interested in Artificial Intelligence can enter their interests and receive:

1. Relevant research directions.
2. Recommended research papers.
3. Simplified explanations of complex concepts.
4. A structured learning roadmap.
5. Relevant faculty profiles and research opportunities.

The objective is to help students move beyond searching for papers and start exploring meaningful research opportunities.

---

## 🏗️ System Architecture

NexusLib follows a frontend–backend–database architecture with dedicated AI and QR service integrations.

```text
                USERS
       Student | Faculty | Admin
                  |
                  v
        REACT + TYPESCRIPT
             FRONTEND
                  |
                  v
         NODE.JS + EXPRESS
              BACKEND
                  |
          +-------+-------+
          |       |       |
          v       v       v
       PRISMA   GROQ    QR SERVICES
          |      AI      qrcode
          |               jsQR
          v
     NEON POSTGRESQL
         DATABASE
```

**Architecture components:**

| Component | Responsibility |
|---|---|
| React Frontend | User interface and interactions |
| Express Backend | API handling and business logic |
| Prisma ORM | Database operations |
| Neon PostgreSQL | Persistent application data |
| Groq API | Natural-language processing and AI assistance |
| JWT | Authentication |
| qrcode | QR code generation |
| jsQR | QR code scanning |

## 🛠️ Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React, Vite, TypeScript, CSS |
| Backend | Node.js, Express.js, TypeScript |
| Database | Neon PostgreSQL |
| ORM | Prisma ORM |
| AI Integration | Groq API |
| Authentication | JWT, bcryptjs |
| QR Generation | qrcode |
| QR Scanning | jsQR |
| Development | Git, GitHub, npm |


## 🔒 Security & Reliability

Security and accurate data handling are important parts of NexusLib.

- Passwords are hashed using bcryptjs.
- JWT authentication protects user sessions.
- Role-based authorization restricts access to protected operations.
- Public registration does not allow users to create Admin accounts.
- Backend validation checks borrowing eligibility.
- QR codes identify individual physical copies.
- NEXORA uses backend-controlled workflows for supported operations.
- Consequential AI-triggered operations require explicit confirmation and authorization.
- Library information is retrieved from the database rather than relying on fabricated AI responses.

---


## 🎯 Project Vision

Our vision is to transform the traditional college library into an intelligent and resource-rich learning ecosystem.

We aim to create an environment where:

- Students discover knowledge more efficiently.
- Physical resources can be shared across the campus.
- AI assists users with everyday library activities.
- Academic research becomes easier to explore.
- Librarians can manage operations more effectively.
- Technology makes the library more accessible and student-friendly.

**NexusLib – From borrowing books to unlocking possibilities.**

---

