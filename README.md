# Athenaeum — Modern Library Management System (LMS)

[![CI](https://img.shields.io/badge/CI-GitHub%20Actions-2088FF?logo=githubactions&logoColor=white)](.github/workflows/ci.yml)
[![Node](https://img.shields.io/badge/Node.js-22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Fastify](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white)](https://fastify.dev/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Prisma](https://img.shields.io/badge/Prisma-6.19-2D3748?logo=prisma&logoColor=white)](https://www.prisma.io/)

**Athenaeum** is a full-stack, production-grade Library Management System engineered as a TypeScript pnpm monorepo. It supports unauthenticated public catalog discovery (OPAC), patron self-service circulation, librarian counter operations with instant barcode checkout/return and hold-shelf allocation, and administrator analytics, global circulation policy controls, and immutable audit logging.

---

## Multi-Model Engineering Workflow (Gemini + Claude)

This repository was designed, built, audited, and verified end-to-end across five structured waves combining **Gemini** and **Claude** specialists against frozen contracts:

| Wave | Scope | Lead Agents / Models | Key Deliverables |
| :--- | :--- | :--- | :--- |
| **Wave 0** | Architecture, Contracts & Schema Audit | `architect-gemini` + `auditor-claude` | Frozen `@lms/shared` Zod contracts, 11-model Prisma schema & idempotent seed (`32` books, `88` barcoded copies), `docs/architecture.md`, `docs/api-spec.md`, and 5 pre-implementation P1 concurrency/integrity fixes. |
| **Wave 1** | Production REST API v1 | `backend-claude` | Complete Fastify 5 API across 12 modules, JWT + HttpOnly refresh cookies with `tokenVersion` revocation, OCC `BookCopy.version` transactions, 5-point eligibility engine, and canonical `allocateHoldOrRelease` waitlist engine. |
| **Wave 2** | Editorial Web SPA | `frontend-gemini` | React 19 + Vite 6 + Tailwind CSS 4 editorial application with warm archival light/dark themes, OPAC discovery, patron `/my` portal, staff circulation/operations/catalog desks, and Recharts admin dashboard. |
| **Wave 3** | Security Audit, Stress Tests & Live E2E QA | `auditor-claude` + `qa-visual-gemini` | 32 automated Vitest unit, integration, RBAC/IDOR, and 10-way concurrency stress tests; 31 live Chromium E2E & visual checks across all 4 roles & 7 routes (0 console/network errors); all 4 Wave 3 P1 findings fixed & re-verified. |
| **Wave 4** | Production DevOps & Release Gate | `devops-gemini` | PostgreSQL 16 Prisma schema, multi-stage API & Nginx/Vite Dockerfiles, `docker-compose.yml`, GitHub Actions CI, `db:reset` fix, full quality gate verification, and release documentation. |

---

## Architecture & Feature Matrix

### Monorepo Layout

```text
library-management-system/
├── packages/shared/       # @lms/shared — Canonical Zod schemas, enums, state transition maps & error codes
├── apps/api/              # @lms/api — Fastify 5 REST API v1, Prisma ORM (SQLite dev / PostgreSQL 16 prod), Vitest suites
├── apps/web/              # @lms/web — React 19 + Vite 6 + Tailwind CSS 4 + TanStack Query v5 + Recharts SPA
├── docs/                  # Architecture blueprint, OpenAPI spec narrative, and Security/Code Audit Report
├── e2e/                   # Live Chromium E2E & visual QA verification report
├── .github/workflows/     # GitHub Actions CI pipeline
└── docker-compose.yml     # Production PostgreSQL 16 + Fastify API + Nginx SPA stack
```

### Core Capabilities

| Domain | Highlights |
| :--- | :--- |
| **OPAC Public Catalog** | Paginated discovery across 32 curated volumes & 88 physical copies (`BC-0001`..`BC-0088`), full-text search (title, author, ISBN, call number), category pills, `Available Now` filter, book detail holdings table, and archival Light/Dark themes. |
| **Auth, RBAC & Session Security** | Dual JWT access tokens (`15m`, memory) + `HttpOnly` `SameSite=Lax` refresh cookies (`7d`), `bcryptjs` hashing, `User.tokenVersion` instant revocation on logout/suspension, production secret guard (`>= 32` chars & distinct), strict `MEMBER` / `LIBRARIAN` / `ADMIN` RBAC & IDOR isolation. |
| **Concurrency-Safe Circulation** | Optimistic Concurrency Control (`BookCopy.version`) + guarded `updateMany` transitions inside `$transaction` blocks prevent double-checkouts, double-returns, double-fines, and stranded holds under concurrent bursts. |
| **5-Point Eligibility Engine** | Real-time patron verification checking account status (`ACTIVE`), max concurrent loans, unpaid fine ceiling, overdue loan blocks, and duplicate-book prevention. |
| **FIFO Waitlist & Hold Shelf** | Canonical `allocateHoldOrRelease` automatically promotes the next `QUEUED` patron to `READY_FOR_PICKUP` across all 5 paths entering `AVAILABLE` (book return, hold cancellation, hold expiry sweep, adding copies, restoring `MAINTENANCE`/`LOST` copies). |
| **Fines, Favorites & Notifications** | Automatic overdue fine calculation (`ceil` overdue days × daily rate), patron payment & staff waiver workflows, reading-list favorites, and live in-app notifications. |
| **Admin Analytics & Audit Trail** | Live KPI cards, 30-day borrow-vs-return trend chart, holdings-by-category chart, editable global `LibraryPolicy`, staff provisioning, and immutable `AuditLog` trail. |

---

## Quick Start

### Option 1: Local Development (SQLite — Zero External Services)

**Prerequisites:** Node.js `>= 20` (tested on `22.x`) and `pnpm >= 9` (lockfile uses `pnpm 12.21.0`).

```bash
# 1. Install all workspace dependencies
pnpm install

# 2. Configure API environment (if apps/api/.env does not already exist)
cp apps/api/.env.example apps/api/.env

# 3. Build shared contracts, generate Prisma Client, push schema & seed demo data
pnpm --filter @lms/shared build
pnpm db:generate
pnpm db:push
pnpm db:seed

# 4. Launch API (http://localhost:3001) and Web SPA (http://localhost:5173) concurrently
pnpm dev
```

- **Web Application (Vite Dev Server):** [http://localhost:5173](http://localhost:5173) (proxies `/api` and `/docs` to `:3001`)
- **REST API v1 Health Check:** [http://localhost:3001/api/v1/health](http://localhost:3001/api/v1/health)
- **Swagger UI (OpenAPI 3.1):** [http://localhost:3001/docs](http://localhost:3001/docs)

To wipe and freshly re-seed the local SQLite database at any time (stop `pnpm dev` first):

```bash
pnpm db:reset
```

---

### Option 2: Production Stack (Docker Compose + PostgreSQL 16 + Nginx)

```bash
# 1. Create production environment file from template
cp .env.docker.example .env

# 2. Replace POSTGRES_PASSWORD, JWT_SECRET, and JWT_REFRESH_SECRET in .env
#    (In NODE_ENV=production, JWT_SECRET and JWT_REFRESH_SECRET MUST be distinct and >= 32 chars)
#    Tip: openssl rand -hex 32

# 3. Build and start PostgreSQL 16, Fastify API, and Nginx web frontend
docker compose up --build -d

# 4. Check container health
docker compose ps
```

- **Production Web App (Nginx SPA + Reverse Proxy):** [http://localhost:8080](http://localhost:8080)
- **Proxied API Health Check:** [http://localhost:8080/api/v1/health](http://localhost:8080/api/v1/health)
- **Proxied Swagger UI:** [http://localhost:8080/docs](http://localhost:8080/docs)

On startup, the API container automatically synchronizes `apps/api/prisma/schema.postgresql.prisma` via `prisma db push`, runs the idempotent demo seed when `SEED_ON_BOOT=true` (set to `false` once seeded in production), and serves traffic as a non-root user (`nodejs`) with a built-in `/api/v1/health` healthcheck.

To stop containers (add `-v` to also remove the `postgres_data` volume):

```bash
docker compose down
```

---

## Seeded Demo Accounts

All 5 demo accounts are idempotently seeded and available via one-click **Quick Demo Account** buttons on `/login`:

| Name | Email | Password | Card Number | Role | Seeded State / Testing Fixture |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Eleanor Vance** | `admin@library.local` | `Admin123!` | `ADM-0001` | `ADMIN` | Full access to `/admin` KPI analytics, global policy controls, staff provisioning, and audit trail. |
| **Marcus Chen** | `librarian@library.local` | `Librarian123!` | `LIB-0001` | `LIBRARIAN` | Access to `/staff/circulation`, `/staff/operations`, `/staff/catalog`; holds `BC-0027` (*Sapiens*) & `BC-0082` (*Thinking, Fast and Slow*) to test Hold Shelf allocation on return. |
| **Alice Lin** | `alice@reader.local` | `Reader123!` | `MEM-1001` | `MEMBER` | Eligible member; 2 active loans, `#1` in waitlist queue for *Sapiens* (`book-09`), favorites & notifications. |
| **Bob Patel** | `bob@reader.local` | `Reader123!` | `MEM-1002` | `MEMBER` | Blocked member; 1 overdue loan (*Sapiens*, `BC-0026`) and 1 `$3.00` unpaid overdue fine ready to test Pay/Waive flows. |
| **Charlie Rivera** | `charlie@reader.local` | `Reader123!` | `MEM-1003` | `MEMBER` | Eligible member; `#2` in waitlist queue for *Sapiens* (`book-09`) to test queue promotion. |

---

## API Documentation (OpenAPI / Swagger UI)

Fastify automatically generates an OpenAPI 3.1 specification from the frozen `@lms/shared` Zod schemas:

- **Interactive Swagger UI:** `/docs` (`http://localhost:3001/docs` in local dev, `http://localhost:8080/docs` in Docker Compose)
- **OpenAPI JSON Schema:** `/docs/json`
- **API Endpoint Reference:** See [`docs/api-spec.md`](docs/api-spec.md)

---

## Verification & Quality Summary

| Gate / Suite | Scope | Result |
| :--- | :--- | :--- |
| **Automated Test Suite (`pnpm test`)** | 5 Vitest suites (`smoke`, `unit/domain-rules`, `integration/auth-rbac`, `integration/catalog-circulation-holds`, `concurrency/race-conditions`) running on isolated temp SQLite DBs | **32 / 32 PASS** |
| **Live Browser E2E & Visual QA** | Real Chromium via Playwright across Guest, Alice, Bob, Librarian, and Admin on all 7 core routes (desktop `1440×900` & mobile `390×844`, Light & Dark themes) | **31 / 31 PASS** (0 console errors, 0 HTTP 4xx/5xx) |
| **Security & Concurrency Audit** | Two-phase cross-model audit (Wave 0 contract/OCC stress test + Wave 3 full-stack security & RBAC/IDOR review) | **0 Open P0/P1 Defects** (9/9 P1 findings resolved) |
| **Static & Build Gates** | `pnpm typecheck`, `pnpm lint`, `pnpm build`, PostgreSQL Prisma schema validation, and `docker compose config` | **ALL PASS** |

---

## Project Documentation

- **[Architecture Blueprint (`docs/architecture.md`)](docs/architecture.md)** — Monorepo design, ER model, state transition guards, OCC concurrency protocol, and UI architecture.
- **[REST API v1 Specification (`docs/api-spec.md`)](docs/api-spec.md)** — Endpoint contracts, authentication & RBAC matrix, error codes, and payload schemas.
- **[Security & Code Audit Report (`docs/audit-report.md`)](docs/audit-report.md)** — Complete Wave 0 + Wave 3 P1 findings ledger, security checklist, and concurrency test matrix.
- **[E2E & Visual QA Verification Report (`e2e/verification-report.md`)](e2e/verification-report.md)** — Detailed Chromium E2E journeys, visual/responsive checks, and telemetry.
