# Athenaeum Library Management System — Architecture Specification

> **Status**: Frozen (Wave 0 Contract — Hardened after Cross-Model Audit)  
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
    Services -->|"Prisma ORM 6 ($transaction + Guarded OCC)"| DB[("SQLite (WAL, connection_limit=1) / PostgreSQL 16")]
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

### 2.3 Deletion Semantics (`DELETE /api/v1/books/:id`)
`Loan.copyId -> BookCopy.id` and `Fine.loanId -> Loan.id` use `onDelete: Restrict` to preserve financial and circulation audit integrity. Therefore:
1. If any copy of the book is `CHECKED_OUT` or `RESERVED_HOLD` -> reject with `409 BOOK_HAS_ACTIVE_LOANS`.
2. If any copy of the book has historical `Loan` records -> reject with `409 BOOK_HAS_LOAN_HISTORY` (staff should mark copies `RETIRED` rather than deleting historical records).
3. Otherwise (zero loan history and zero active holds) -> hard-delete the `Book` (cascading `BookCopy`, `Reservation`, and `Favorite`).

---

## 3. Core Domain State Machines

### 3.1 Physical Copy Lifecycle (`BookCopy.status`)

```mermaid
stateDiagram-v2
    [*] --> AVAILABLE: Cataloged (no queue)
    [*] --> RESERVED_HOLD: Cataloged (allocateHoldOrRelease)
    AVAILABLE --> CHECKED_OUT: Checkout (OCC)
    AVAILABLE --> RESERVED_HOLD: allocateHoldOrRelease
    AVAILABLE --> MAINTENANCE: Staff Mark Maintenance
    AVAILABLE --> RETIRED: Staff Retire

    CHECKED_OUT --> AVAILABLE: Return (no queued reservations)
    CHECKED_OUT --> RESERVED_HOLD: Return (allocateHoldOrRelease)
    CHECKED_OUT --> LOST: Report Lost

    RESERVED_HOLD --> CHECKED_OUT: Reservation Fulfilled
    RESERVED_HOLD --> AVAILABLE: Hold Expired/Cancelled (empty queue)
    RESERVED_HOLD --> RESERVED_HOLD: Hold Expired/Cancelled (reassigned to next)

    MAINTENANCE --> AVAILABLE: Repaired (no queue)
    MAINTENANCE --> RESERVED_HOLD: Repaired (allocateHoldOrRelease)
    MAINTENANCE --> RETIRED: Unrepairable

    LOST --> AVAILABLE: Found & Restored (no queue)
    LOST --> RESERVED_HOLD: Found & Restored (allocateHoldOrRelease)
    LOST --> RETIRED: Written Off
```

**Enforcement Rules**:
- Staff manual updates via `PATCH /api/v1/copies/:copyId` MUST only allow transitions in `STAFF_MANUAL_COPY_TRANSITIONS` (exported from `@lms/shared`).
- Copies currently in `CHECKED_OUT` or `RESERVED_HOLD` CANNOT be manually mutated via `PATCH /api/v1/copies/:copyId`; they must transition through Circulation or Reservation endpoints.
- **No Queue Bypass**: Every code path that moves a copy into `AVAILABLE` (new copy creation, staff restore from `MAINTENANCE`/`LOST`, loan return, hold cancellation, hold expiration) MUST call `allocateHoldOrRelease(...)` (see §5.3).

### 3.2 Reservation Lifecycle (`Reservation.status`)

```mermaid
stateDiagram-v2
    [*] --> QUEUED: Reserve (0 available copies)
    QUEUED --> READY_FOR_PICKUP: allocateHoldOrRelease
    QUEUED --> CANCELLED: Member/Staff Cancels

    READY_FOR_PICKUP --> FULFILLED: Pickup Confirmed -> Loan Created
    READY_FOR_PICKUP --> EXPIRED: Hold Deadline Passed (Sweep)
    READY_FOR_PICKUP --> CANCELLED: Member/Staff Cancels Hold
```

---

## 4. Concurrency Control & Guarded Atomic Transitions

### 4.1 Mandatory SQLite Configuration
Because Prisma's default connection pool opens multiple SQLite connections that contend on SQLite's single-writer lock (causing `P1008` socket timeouts or `P2028` transaction-closed errors under concurrent `$transaction` bursts):
1. **`?connection_limit=1` is MANDATORY** in every SQLite `DATABASE_URL` (e.g., `DATABASE_URL="file:./dev.db?connection_limit=1"` for dev and test databases).
2. **Per-Connection PRAGMAs**: On Prisma client initialization, configure SQLite via `$queryRawUnsafe` (NOT `$executeRawUnsafe`, because SQLite `PRAGMA` statements return result rows):
   ```ts
   await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
   await prisma.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
   await prisma.$queryRawUnsafe('PRAGMA foreign_keys = ON;');
   ```
3. **Global Error Mapping**: The Fastify global error handler MUST map Prisma concurrency/timeout errors (`P2028`, `P2034`, `P1008`) to HTTP `409 Conflict` with error code `CONCURRENCY_CONFLICT` (never HTTP `500`).

### 4.2 Guarded Atomic Transitions (Required for EVERY Stateful Mutation)
**Every** state mutation in the system MUST execute inside `prisma.$transaction` using a conditional `updateMany` guarded on the expected current status (plus `version` + `{ increment: 1 }` for `BookCopy`). If `updated.count !== 1`, abort and throw HTTP `409 Conflict` (`CONCURRENCY_CONFLICT` or the specific domain 409 code):

| Entity | Operation | Required Guard (`updateMany` `where`) | On `count === 0` |
| :--- | :--- | :--- | :--- |
| `BookCopy` | Checkout | `{ id, status: 'AVAILABLE', version }` (`version: { increment: 1 }`) | `409 CONCURRENCY_CONFLICT` / `COPY_NOT_AVAILABLE` |
| `BookCopy` | Return / Release / Hold Assign | `{ id, status: expectedStatus, version }` (`version: { increment: 1 }`) | `409 CONCURRENCY_CONFLICT` |
| `BookCopy` | Fulfill Hold | `{ id, status: 'RESERVED_HOLD', version }` (`version: { increment: 1 }`) | `409 CONCURRENCY_CONFLICT` |
| `BookCopy` | Report Lost | `{ id, status: 'CHECKED_OUT', version }` (`version: { increment: 1 }`) | `409 CONCURRENCY_CONFLICT` |
| `BookCopy` | Staff `PATCH /copies/:copyId` | `{ id, status: expectedStatus, version }` (`version: { increment: 1 }`) | `409 CONCURRENCY_CONFLICT` |
| `Loan` | Return | `{ id, status: { in: ['ACTIVE', 'OVERDUE'] } }` | `409 LOAN_ALREADY_RETURNED` / `LOAN_NOT_ACTIVE` |
| `Loan` | Renew | `{ id, status: 'ACTIVE', renewalCount: expectedCount }` | `409 CONCURRENCY_CONFLICT` |
| `Loan` | Report Lost | `{ id, status: { in: ['ACTIVE', 'OVERDUE'] } }` | `409 LOAN_NOT_ACTIVE` |
| `Reservation` | Promote (`QUEUED -> READY_FOR_PICKUP`) | `{ id, status: 'QUEUED' }` | Retry next queued reservation or `409 CONCURRENCY_CONFLICT` |
| `Reservation` | Cancel | `{ id, status: { in: ['QUEUED', 'READY_FOR_PICKUP'] } }` | `409 RESERVATION_NOT_CANCELLABLE` |
| `Reservation` | Fulfill | `{ id, status: 'READY_FOR_PICKUP' }` | `409 RESERVATION_NOT_READY` |
| `Reservation` | Expire (Sweep) | `{ id, status: 'READY_FOR_PICKUP', holdExpiresAt: { lt: now } }` | Skip (already handled concurrently) |
| `Fine` | Pay / Waive | `{ id, status: 'UNPAID' }` | `409 FINE_ALREADY_SETTLED` |

This prevents:
- Double-borrowing the last copy (10 concurrent checkouts on `book-03` / `book-12` -> strictly **1** `201 Created` and **9** `409` with `COPY_NOT_AVAILABLE` or `CONCURRENCY_CONFLICT`).
- Double-return & double-fine on concurrent return submissions.
- Two concurrent returns promoting the same `QUEUED` reservation and stranding a copy in `RESERVED_HOLD` forever.
- Double-paying or double-waiving a fine.

---

## 5. Business Rules Engine

### 5.1 Five-Point Checkout Eligibility Check
Evaluated atomically inside checkout (and reservation fulfillment) and exposed read-only via `GET /api/v1/members/:id`:
1. **Account Status**: `user.status === 'ACTIVE'` (`FROZEN` -> `403 ACCOUNT_FROZEN`; `SUSPENDED` -> `403 ACCOUNT_SUSPENDED`).
2. **Concurrent Loan Limit**: active + overdue loan count `< policy.maxConcurrentLoans` (default 5) -> else `409 MAX_LOANS_REACHED`.
3. **Unpaid Fine Threshold**: sum of `UNPAID` fines `<= policy.maxUnpaidFineCents` (default 2000 cents / \$20.00) -> else `409 UNPAID_FINES_EXCEEDED`.
4. **Overdue Loan Block**: if `policy.blockLoanOnOverdue === true`, user must have `0` loans where `status === 'OVERDUE'` or (`status === 'ACTIVE'` and `dueAt < now`) -> else `409 OVERDUE_LOANS_EXIST`.
5. **No Duplicate Book Loan**: user must not already have an `ACTIVE` or `OVERDUE` loan for any copy of the same `bookId` -> else `409 DUPLICATE_BOOK_LOAN`.

### 5.2 Renewal Rules (`POST /api/v1/circulation/loans/:loanId/renew`)
1. Borrower account must be `ACTIVE` (`403 ACCOUNT_FROZEN` if frozen; `403 ACCOUNT_SUSPENDED` if suspended).
2. Loan must belong to the requesting member (or caller is `LIBRARIAN`/`ADMIN`).
3. Loan must be `ACTIVE` and NOT past `dueAt` (`409 RENEWAL_BLOCKED_OVERDUE` if overdue).
4. `loan.renewalCount < policy.maxRenewals` (default 2) -> else `409 MAX_RENEWALS_REACHED`.
5. Book must have **zero** `QUEUED` reservations -> else `409 RENEWAL_BLOCKED_RESERVATION`.
6. Guarded `updateMany` (`where: { id, status: 'ACTIVE', renewalCount }`) extends `dueAt` by `policy.renewalPeriodDays` (default 7 days), increments `renewalCount`, logs `LOAN_RENEWED`.

### 5.3 Canonical Hold Allocator: `allocateHoldOrRelease(tx, copy, bookId, policy)`
To eliminate all queue-bypass races, **every** path that transitions a physical copy into an available pool MUST invoke `allocateHoldOrRelease` inside the same database transaction:
- Loan return (`POST /api/v1/circulation/return`)
- Hold cancellation (`POST /api/v1/reservations/:id/cancel` when previous status was `READY_FOR_PICKUP`)
- Hold expiration sweep (`POST /api/v1/reservations/sweep-expired` and lazy sweep)
- New copy cataloging (`POST /api/v1/books/:id/copies`)
- Staff copy restoration (`PATCH /api/v1/copies/:copyId` when target status is `AVAILABLE` from `MAINTENANCE` or `LOST`)

**Algorithm inside `tx`**:
1. Query earliest `QUEUED` reservation for `bookId` (`orderBy: [{ queuePosition: 'asc' }, { createdAt: 'asc' }]`).
2. If found:
   - Guarded promote: `tx.reservation.updateMany({ where: { id: next.id, status: 'QUEUED' }, data: { status: 'READY_FOR_PICKUP', assignedCopyId: copy.id, holdExpiresAt: addDays(now, policy.reservationHoldDays) } })`.
   - If `count === 0` (promoted concurrently), loop to fetch the next `QUEUED` reservation.
   - Guarded copy update: `tx.bookCopy.updateMany({ where: { id: copy.id, status: copy.status, version: copy.version }, data: { status: 'RESERVED_HOLD', condition: nextCondition, version: { increment: 1 } } })`.
   - Create `Notification(type: 'RESERVATION_READY')` for `next.userId`.
   - Return `{ copyStatus: 'RESERVED_HOLD', assignedReservation }`.
3. If no `QUEUED` reservation exists:
   - Guarded copy update: `tx.bookCopy.updateMany({ where: { id: copy.id, status: copy.status, version: copy.version }, data: { status: 'AVAILABLE', condition: nextCondition, version: { increment: 1 } } })`.
   - Return `{ copyStatus: 'AVAILABLE', assignedReservation: null }`.

### 5.4 Atomic Return Pipeline (`POST /api/v1/circulation/return`)
Executed in a single `prisma.$transaction`:
1. Guarded update `Loan` (`where: { id, status: { in: ['ACTIVE', 'OVERDUE'] } }`) -> `status = 'RETURNED'`, `returnedAt = now`. If `count !== 1`, throw `409 LOAN_ALREADY_RETURNED`.
2. **Overdue Fine Calculation**: if `now > loan.dueAt`, compute `overdueDays = Math.ceil((now - dueAt) / 86400000)` and `amountCents = overdueDays * policy.dailyOverdueFineCents`. If `amountCents > 0`, create `Fine(reason: 'OVERDUE', status: 'UNPAID')` and `Notification(type: 'FINE_ASSESSED')`.
3. Call `allocateHoldOrRelease(tx, copy, bookId, policy)` (transitions `CHECKED_OUT` -> `RESERVED_HOLD` or `AVAILABLE` with OCC `version` guard).
4. Write `AuditLog(action: 'LOAN_RETURNED')`.

### 5.5 Lazy & Explicit Expiration Sweep
`sweepExpiredService()` runs explicitly via `POST /api/v1/reservations/sweep-expired` and lazily before key circulation/reservation operations:
1. Marks `ACTIVE` loans with `dueAt < now` as `OVERDUE` (via guarded `updateMany`) and emits an `OVERDUE_ALERT` notification.
2. Finds `READY_FOR_PICKUP` reservations with `holdExpiresAt < now`, expires each via guarded `updateMany`, emits `RESERVATION_EXPIRED`, and calls `allocateHoldOrRelease` to reassign the held copy to the next queued reader or release it to `AVAILABLE`.

---

## 6. Security, Session Revocation & RBAC Architecture

- **Password Hashing**: `bcryptjs` (cost factor 10). Passwords are never returned or logged.
- **Token Architecture & Immediate Revocation (`User.tokenVersion`)**:
  - **Access Token**: Short-lived JWT (`15m`), signed with `JWT_SECRET`, payload `{ sub: user.id, role: user.role, tokenVersion: user.tokenVersion }`, passed via `Authorization: Bearer <token>`.
  - **Refresh Token**: Long-lived JWT (`7d`), signed with `JWT_REFRESH_SECRET`, payload `{ sub: user.id, tokenVersion: user.tokenVersion, type: 'refresh' }`, stored in an `HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`, `Secure` (when `NODE_ENV === 'production'`) cookie named `lms_refresh_token`.
  - **Per-Request DB Freshness Check**: The auth guard MUST load `{ id, email, cardNumber, fullName, role, status, tokenVersion }` from `User` by PK on every authenticated request:
    - If user does not exist or `user.tokenVersion !== jwt.tokenVersion` -> `401 TOKEN_INVALID`.
    - If `user.status === 'SUSPENDED'` -> `403 ACCOUNT_SUSPENDED`.
    - Attach fresh DB `role` and `status` to `request.user` (so role changes, freezes, and suspensions take effect immediately with zero staleness window).
  - **`POST /api/v1/auth/refresh`**: Verifies refresh cookie JWT, re-loads user from DB, verifies `user.tokenVersion === refreshJwt.tokenVersion` (else `401 TOKEN_INVALID`), rejects `SUSPENDED` (`403 ACCOUNT_SUSPENDED`), and issues fresh access + refresh tokens.
  - **`POST /api/v1/auth/logout`**: If authenticated (via Bearer token or valid refresh cookie), increments `User.tokenVersion` in DB to immediately revoke all active tokens, AND clears the `lms_refresh_token` cookie.
  - **Suspension Revocation**: `PATCH /api/v1/members/:id/status` setting `status = 'SUSPENDED'` MUST also increment `User.tokenVersion` so all active sessions are immediately invalidated.
- **Account Status Semantics (`ACTIVE` vs `FROZEN` vs `SUSPENDED`)**:
  - `ACTIVE`: Full permissions for assigned role.
  - `FROZEN`: Allowed to login, refresh, browse, view own loans/reservations/fines/notifications, manage favorites, cancel reservations, and **pay fines** (`POST /api/v1/fines/:id/pay`). Blocked (`403 ACCOUNT_FROZEN`) from checkout, renew, and placing new reservations.
  - `SUSPENDED`: Blocked (`403 ACCOUNT_SUSPENDED`) from login, refresh, and all authenticated endpoints; existing sessions immediately revoked via `tokenVersion` bump.
- **RBAC Guard Hierarchy**:
  - Public (`GUEST`): `GET /health`, `POST /auth/*`, `GET /categories`, `GET /books`, `GET /books/:id`.
  - Authenticated (`MEMBER`+): `/auth/me`, self checkout/renew, own loans/reservations/fines/notifications/favorites, `GET /admin/policy`.
  - Staff (`LIBRARIAN`, `ADMIN`): catalog/copy CRUD, staff proxy checkout/return/report-lost, all loans/reservations/fines/members views, reservation fulfill/sweep, fine waive, member status updates (`LIBRARIAN` may ONLY update `MEMBER` accounts), read-only analytics.
  - Admin (`ADMIN` only): `PATCH /admin/policy`, `GET /admin/audit-logs`, `POST /admin/users`, modifying staff (`LIBRARIAN`/`ADMIN`) status.
- **Hardening**: `@fastify/helmet`, strict CORS origin matching `CORS_ORIGIN`, `@fastify/rate-limit` (stricter limit on `/auth/login` and `/auth/register`), centralized error handler preventing stack trace leaks, strict `http(s)` URL validation on `coverUrl`.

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
