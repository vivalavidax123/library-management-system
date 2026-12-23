# Athenaeum Library Management System — Architecture Specification

> **Status**: Frozen (Wave 0 Contract)  
> **Single Source of Truth**: `packages/shared` (`@lms/shared`) + `apps/api/prisma/schema.prisma`

---

## 1. System Overview & Monorepo Topology

The Library Management System (LMS) is a full-stack TypeScript monorepo managed with `pnpm` workspaces:

```text
library-management-system/
├── packages/shared/       # @lms/shared — Frozen Zod v3 schemas, domain enums, error codes, transition maps
├── apps/api/              # @lms/api    — Fastify 5 + Prisma 6 + SQLite (WAL) / PostgreSQL REST API
├── apps/web/              # @lms/web    — React 19 + Vite 6 + Tailwind CSS 4 + TanStack Query v5 SPA
└── docs/
    ├── architecture.md    # System architecture, ER model, state machines, concurrency & security design
    └── api-spec.md        # Frozen RESTful API v1 endpoint specification
```

### Runtime Architecture

```mermaid
flowchart LR
    Browser["React 19 SPA (Vite 6, Port 5173)"] -->|"HTTP JSON + HttpOnly Refresh Cookie (/api/v1/*)"| API["Fastify 5 API (Port 3001)"]
    API -->|"Zod v3 Type Provider + @lms/shared"| Services["Domain Services & State Machines"]
    Services -->|"Prisma ORM 6 ($transaction + OCC)"| DB[("SQLite (WAL, dev/test) / PostgreSQL 16 (Docker prod)")]
    API -->|"/docs"| Swagger["OpenAPI 3.1 Swagger UI"]
```

---

## 2. Database Design & SQLite Enum Strategy

### 2.1 Why String Columns for Enums
Prisma's SQLite connector does not support native `enum` column types. To keep `apps/api/prisma/schema.prisma` 100% portable between SQLite (zero-dependency dev/test) and PostgreSQL 16 (production Docker Compose in Wave 4):
- All enum columns (`User.role`, `User.status`, `BookCopy.status`, `BookCopy.condition`, `Loan.status`, `Reservation.status`, `Fine.reason`, `Fine.status`, `Notification.type`, `AuditLog.action`) are stored as `String`.
- Every write and response payload is strictly validated against the canonical Zod enums exported from `@lms/shared/src/enums.ts`.

### 2.2 Entity-Relationship Model

```mermaid
erDiagram
    User ||--o{ Loan : "borrows"
    User ||--o{ Loan : "processes (staff)"
    User ||--o{ Reservation : "places"
    User ||--o{ Fine : "owes"
    User ||--o{ Fine : "waives (staff)"
    User ||--o{ Notification : "receives"
    User ||--o{ Favorite : "bookmarks"
    User ||--o{ AuditLog : "performs"

    Category ||--o{ Book : "classifies"
    Book ||--o{ BookCopy : "owns"
    Book ||--o{ Reservation : "queued_for"
    Book ||--o{ Favorite : "bookmarked_by"

    BookCopy ||--o{ Loan : "loaned_in"
    BookCopy ||--o{ Reservation : "held_for"
    Loan ||--o{ Fine : "incurs"
```

---

## 3. Core Domain State Machines

### 3.1 Physical Copy Lifecycle (`BookCopy.status`)

```mermaid
stateDiagram-v2
    [*] --> AVAILABLE: Cataloged
    AVAILABLE --> CHECKED_OUT: Checkout (OCC)
    AVAILABLE --> RESERVED_HOLD: Return / Reassign Hold
    AVAILABLE --> MAINTENANCE: Staff Mark Maintenance
    AVAILABLE --> RETIRED: Staff Retire

    CHECKED_OUT --> AVAILABLE: Return (no queued reservations)
    CHECKED_OUT --> RESERVED_HOLD: Return (assigned to queue head)
    CHECKED_OUT --> LOST: Report Lost

    RESERVED_HOLD --> CHECKED_OUT: Reservation Fulfilled
    RESERVED_HOLD --> AVAILABLE: Hold Expired/Cancelled (empty queue)
    RESERVED_HOLD --> RESERVED_HOLD: Hold Expired/Cancelled (reassigned to next)

    MAINTENANCE --> AVAILABLE: Repaired
    MAINTENANCE --> RETIRED: Unrepairable

    LOST --> AVAILABLE: Found & Restored
    LOST --> RETIRED: Written Off
```

**Enforcement Rules**:
- Staff manual updates via `PATCH /api/v1/copies/:copyId` MUST only allow transitions in `STAFF_MANUAL_COPY_TRANSITIONS` (exported from `@lms/shared`).
- Copies currently in `CHECKED_OUT` or `RESERVED_HOLD` CANNOT be manually mutated via `PATCH /api/v1/copies/:copyId`; they must transition through Circulation or Reservation endpoints.

### 3.2 Reservation Lifecycle (`Reservation.status`)

```mermaid
stateDiagram-v2
    [*] --> QUEUED: Reserve (0 available copies)
    QUEUED --> READY_FOR_PICKUP: Copy Returned & Assigned
    QUEUED --> CANCELLED: Member/Staff Cancels

    READY_FOR_PICKUP --> FULFILLED: Pickup Confirmed -> Loan Created
    READY_FOR_PICKUP --> EXPIRED: Hold Deadline Passed (Sweep)
    READY_FOR_PICKUP --> CANCELLED: Member/Staff Cancels Hold
```

**Reassignment Invariant**: Whenever a `READY_FOR_PICKUP` reservation transitions to `CANCELLED` or `EXPIRED`, the system atomically checks the remaining `QUEUED` reservations for that `bookId` (ordered by `queuePosition ASC, createdAt ASC`). If a next reader exists, the copy remains `RESERVED_HOLD` and is reassigned to them with a fresh `holdExpiresAt` and `RESERVATION_READY` notification; otherwise, the copy transitions back to `AVAILABLE`.

---

## 4. Concurrency Control & Anti-Double-Borrowing Strategy

To prevent double-checkout races when multiple requests concurrently target the last `AVAILABLE` copy of a book:

1. **SQLite WAL Mode**: On startup, API configures `PRAGMA journal_mode = WAL;` and `PRAGMA busy_timeout = 5000;` so concurrent readers/writers serialize safely without immediate `SQLITE_BUSY` failures.
2. **Optimistic Concurrency Control (OCC) via `BookCopy.version`**:
   - Inside `prisma.$transaction`:
     1. Locate target copy (`status = 'AVAILABLE'`) and read its `id` and `version`.
     2. Perform conditional atomic update:
        ```ts
        const updated = await tx.bookCopy.updateMany({
          where: { id: copy.id, status: 'AVAILABLE', version: copy.version },
          data: { status: 'CHECKED_OUT', version: { increment: 1 } },
        });
        if (updated.count !== 1) {
          throw new AppError(409, 'CONCURRENCY_CONFLICT', 'Copy was just checked out by another request');
        }
        ```
     3. Create the `Loan`, `Notification`, and `AuditLog` within the same transaction.
   - If the caller requested checkout by `bookId` (rather than explicit `barcode`) and `updated.count === 0`, the service may retry once against another `AVAILABLE` copy of the same book; if none remain, return `409 CONCURRENCY_CONFLICT` (or `409 COPY_NOT_AVAILABLE`) with guidance to place a reservation.
3. **Guarantee**: Under 10 concurrent requests for a 1-available-copy book (e.g. `book-03` or `book-12`), **strictly 1 request succeeds (`201 Created`)** and **9 requests fail (`409 Conflict`)**.

---

## 5. Business Rules Engine

### 5.1 Five-Point Checkout Eligibility Check
Evaluated atomically inside checkout and exposed read-only via `GET /api/v1/members/:id`:
1. **Account Status**: `user.status === 'ACTIVE'` (reject `FROZEN` -> `403 ACCOUNT_FROZEN`, `SUSPENDED` -> `403 ACCOUNT_SUSPENDED`).
2. **Concurrent Loan Limit**: active + overdue loan count `< policy.maxConcurrentLoans` (default 5) -> else `409 MAX_LOANS_REACHED`.
3. **Unpaid Fine Threshold**: sum of `UNPAID` fines `<= policy.maxUnpaidFineCents` (default 2000 cents / \$20.00) -> else `409 UNPAID_FINES_EXCEEDED`.
4. **Overdue Loan Block**: if `policy.blockLoanOnOverdue === true`, user must have `0` loans where `status === 'OVERDUE'` or (`status === 'ACTIVE'` and `dueAt < now`) -> else `409 OVERDUE_LOANS_EXIST`.
5. **No Duplicate Book Loan**: user must not already have an `ACTIVE` or `OVERDUE` loan for any copy of the same `bookId` -> else `409 DUPLICATE_BOOK_LOAN`.

### 5.2 Renewal Rules (`POST /api/v1/circulation/loans/:loanId/renew`)
1. Loan must belong to the requesting member (or caller is `LIBRARIAN`/`ADMIN`).
2. Loan must be `ACTIVE` and NOT past `dueAt` (`409 RENEWAL_BLOCKED_OVERDUE` if overdue).
3. `loan.renewalCount < policy.maxRenewals` (default 2) -> else `409 MAX_RENEWALS_REACHED`.
4. Book must have **zero** `QUEUED` reservations -> else `409 RENEWAL_BLOCKED_RESERVATION`.
5. Extends `dueAt` by `policy.renewalPeriodDays` (default 7 days) from current `dueAt`, increments `renewalCount`, logs `LOAN_RENEWED`.

### 5.3 Atomic Return Pipeline (`POST /api/v1/circulation/return`)
Executed in a single database transaction:
1. Mark `Loan`: `status = 'RETURNED'`, `returnedAt = now`.
2. **Overdue Fine Calculation**: if `now > loan.dueAt`, compute `overdueDays = Math.ceil((now - dueAt) / 86400000)` and `amountCents = overdueDays * policy.dailyOverdueFineCents`. If `amountCents > 0`, create `Fine(reason: 'OVERDUE', status: 'UNPAID')` and `Notification(type: 'FINE_ASSESSED')`.
3. **Reservation Hold Allocation**: query earliest `QUEUED` reservation for `copy.bookId` (`orderBy: [{ queuePosition: 'asc' }, { createdAt: 'asc' }]`).
   - If found: transition copy to `RESERVED_HOLD` (incrementing `version`), update reservation to `READY_FOR_PICKUP` with `assignedCopyId = copy.id` and `holdExpiresAt = now + policy.reservationHoldDays`, create `Notification(type: 'RESERVATION_READY')`.
   - Else: transition copy to `AVAILABLE` (incrementing `version`), optionally updating `condition`.
4. Write `AuditLog(action: 'LOAN_RETURNED')`.

### 5.4 Lazy & Explicit Expiration Sweep
`sweepExpiredService()` runs both explicitly via `POST /api/v1/reservations/sweep-expired` and lazily before key circulation/reservation queries:
1. Marks any `ACTIVE` loans with `dueAt < now` as `OVERDUE` (and creates an `OVERDUE_ALERT` notification if not already sent for that loan).
2. Marks any `READY_FOR_PICKUP` reservations with `holdExpiresAt < now` as `EXPIRED`, sends `RESERVATION_EXPIRED` notification, and immediately reassigns the held copy to the next `QUEUED` member or releases it to `AVAILABLE`.

---

## 6. Security & RBAC Architecture

- **Password Hashing**: `bcryptjs` (cost factor 10). Passwords are never returned in API payloads or logged.
- **Token Architecture**:
  - **Access Token**: Short-lived JWT (`15m`), signed with `JWT_SECRET`, sent by frontend in `Authorization: Bearer <token>`.
  - **Refresh Token**: Long-lived JWT (`7d`), signed with `JWT_REFRESH_SECRET`, stored strictly in an `HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth` cookie (`lms_refresh_token`).
- **RBAC Guard Hierarchy**:
  - Public (`GUEST`): `GET /health`, `POST /auth/*`, `GET /categories`, `GET /books`, `GET /books/:id`.
  - Authenticated (`MEMBER`+): `/auth/me`, self checkout/renew, own loans/reservations/fines/notifications/favorites.
  - Staff (`LIBRARIAN`, `ADMIN`): catalog/copy CRUD, staff proxy checkout/return/report-lost, all loans/reservations/fines/members views, reservation fulfill/sweep, fine waive, member status freeze/unfreeze, read-only analytics.
  - Admin (`ADMIN` only): `PATCH /admin/policy`, `GET /admin/audit-logs`, `POST /admin/users`.
- **Hardening**: `@fastify/helmet`, strict CORS origin matching `CORS_ORIGIN`, `@fastify/rate-limit` (stricter limit on `/auth/login` and `/auth/register`), centralized error handler preventing stack trace leaks.

---

## 7. Seeded Test Fixtures

Running `pnpm db:seed` (fully idempotent) populates:
- **8 Categories**, **32 Books**, **88 Physical Copies** (`BC-0001`..`BC-0088`)
- **Concurrency Race Fixtures** (exactly 1 `AVAILABLE` copy):
  - `book-03` (*Clean Architecture*, copy `BC-0008`)
  - `book-12` (*The Silk Roads*, copy `BC-0035`)
- **Zero-Available / Reservation Fixtures** (0 `AVAILABLE` copies):
  - `book-09` (*Sapiens* — Alice queued #1, Charlie queued #2)
  - `book-30` (*Thinking, Fast and Slow* — 0 reservations, ready for fresh reservation)
- **5 Seeded Accounts**:
  - `admin@library.local` / `Admin123!` (`ADM-0001`, `ADMIN`)
  - `librarian@library.local` / `Librarian123!` (`LIB-0001`, `LIBRARIAN`)
  - `alice@reader.local` / `Reader123!` (`MEM-1001`, `MEMBER`)
  - `bob@reader.local` / `Reader123!` (`MEM-1002`, `MEMBER`)
  - `charlie@reader.local` / `Reader123!` (`MEM-1003`, `MEMBER`)
