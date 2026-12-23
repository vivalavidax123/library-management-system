# Athenaeum Library Management System — Security & Code Audit Report

> **Auditor**: `auditor-claude` (Cross-Model Verifier & Security/Domain Auditor)  
> **Scope**: Full-stack monorepo (`packages/shared`, `apps/api/prisma`, `apps/api/src`, `apps/web/src`, `docs/`)  
> **Audit Phases**: Wave 0 Contract & Schema Audit + Wave 3 Implementation, Security & Concurrency Audit  
> **Status**: **PASSED — 0 Open P0/P1 Defects** (All 9 P1 findings across Wave 0 & Wave 3 fixed and regression-verified)

---

## 1. Executive Summary

A two-phase cross-model audit was conducted across the frozen domain contracts, Prisma schema, Fastify 5 backend (`apps/api/src/**`), and React 19 frontend (`apps/web/src/**`):

- **Wave 0 Contract Audit (5 P1 defects found & resolved in commit `af58ea7`)**:
  Empirically stress-tested SQLite OCC concurrency and verified state machine completeness, FK delete behavior, hold queue bypasses, and session revocation semantics before Wave 1 began.
- **Wave 3 Implementation & Security Audit (4 P1 defects found & resolved by `backend-claude` and `frontend-gemini`)**:
  Audited every backend route, service, plugin, and frontend page/form for authentication & session security, RBAC/IDOR isolation, XSS/CSRF/cookie hardening, concurrency races, and contract mismatches.
- **Automated Verification Suite (`apps/api/tests/`)**:
  Authored and executed isolated unit, integration, and concurrency stress test suites covering all 12 `/api/v1` modules, all 5 `allocateHoldOrRelease` paths, full RBAC matrix, `FROZEN`/`SUSPENDED` semantics, and 7 high-contention race scenarios.

---

## 2. Findings & Resolution Ledger

### 2.1 Wave 0 Contract & Architecture Findings (All Resolved)

| ID | Severity | Area | Finding | Resolution & Verification |
| :--- | :--- | :--- | :--- | :--- |
| **W0-P1-1** | **P1** | SQLite Concurrency | 10-way concurrent `$transaction` checkout against default SQLite pool yielded `1 OK` + `9 x P1008/P2028` (HTTP 500 after ~10s). | Mandated `?connection_limit=1` in `.env`/`.env.example`, PRAGMAs via `$queryRawUnsafe`, and mapped `P2028`/`P2034`/`P1008` → `409 CONCURRENCY_CONFLICT`. Verified `1 x 201` + `9 x 409` in ~40ms. |
| **W0-P1-2** | **P1** | State Guards | Guarded atomic transitions were specified only for checkout, risking double-returns, double fines, and double reservation promotion. | Froze conditional `updateMany` guard matrix across all `BookCopy` (`version` OCC), `Loan`, `Reservation`, and `Fine` transitions (`architecture.md` §4.2). |
| **W0-P1-3** | **P1** | Queue Bypass | Adding new copies (`POST /books/:id/copies`) and restoring `MAINTENANCE`/`LOST` copies bypassed `QUEUED` reservations. | Froze canonical `allocateHoldOrRelease(tx, copy, bookId, policy)` mandatory on all 5 paths entering `AVAILABLE`. |
| **W0-P1-4** | **P1** | FK Delete Integrity | `DELETE /books/:id` cascaded `BookCopy` into `Loan` (`onDelete: Restrict`), causing Prisma `P2003` HTTP 500 on books with loan history. | Added `BOOK_HAS_LOAN_HISTORY` (`409`) to `@lms/shared` and enforced explicit check before hard delete. |
| **W0-P1-5** | **P1** | Session Revocation | Stateless JWTs left up to 15m/7d staleness window on suspend/freeze/logout. | Added `User.tokenVersion`, per-request DB freshness check, `tokenVersion` bump on suspend & logout, and explicit `FROZEN` vs `SUSPENDED` semantics. |

### 2.2 Wave 3 Backend & Frontend Audit Findings (All Resolved)

| ID | Severity | Component | Finding | Resolution & Verification |
| :--- | :--- | :--- | :--- | :--- |
| **P1-B1** | **P1** | `apps/api/src/modules/auth/auth.routes.ts` | **Revoked-token logout replay DoS**: `POST /api/v1/auth/logout` verified JWT signature/expiry without checking `tokenVersion` in `user.updateMany({ where: { id } })`, allowing an attacker holding an already-revoked (unexpired) token to repeatedly increment `tokenVersion` and evict new legitimate sessions. | Guarded both Bearer and cookie revocation updates with `where: { id: payload.sub, tokenVersion: payload.tokenVersion }`. Verified via automated regression test in `tests/integration/auth-rbac.test.ts`. |
| **P1-B2** | **P1** | `apps/api/src/config/env.ts` | **Default dev JWT secrets permitted in production**: `EnvSchema` fell back to hardcoded development JWT signing secrets even when `NODE_ENV === 'production'`. | Added `.superRefine()` on `EnvSchema` failing startup in `production` if either secret matches dev default, is `< 32` chars, or `JWT_SECRET === JWT_REFRESH_SECRET`. Verified via unit tests in `tests/unit/domain-rules.test.ts`. |
| **P1-F1** | **P1** | `apps/web/src/pages/MyLibraryPage.tsx` | **Staff `/my` data-scoping leak**: `MyLibraryPage` queried `listLoans`, `reservationsApi.list`, and `finesApi.list` without `userId: user?.id`. For `LIBRARIAN`/`ADMIN`, the API returns all patrons' records when `userId` is omitted, inflating their personal loan quota and exposing other patrons' fines/reservations to accidental clicks on `/my`. | Passed `userId: user?.id` to all three queries, included `user?.id` in `queryKey`s, and gated with `enabled: Boolean(user?.id)`. |
| **P1-F2** | **P1** | `apps/web/src/pages/StaffCatalogPage.tsx` | **Auto-generated copy barcode validation failure**: `ManageCopiesModal` initialized `barcode: ''` without `setValueAs`, causing `zodResolver(CreateCopiesRequestSchema)` to reject blank barcodes against `/^[A-Z0-9-]{3,40}$/` and blocking auto-generated `BC-XXXX` copy creation. | Defaulted/reset `barcode` to `undefined`, added `setValueAs` trimming/uppercasing or returning `undefined` on empty input, and cleared `barcode` when `count > 1`. |

### 2.3 Non-Blocking P2 Observations (Informational / Future Hardening)

| ID | Severity | Component | Observation |
| :--- | :--- | :--- | :--- |
| **P2-1** | **P2** | `apps/api/src/services/hold-allocator.service.ts` | If a member is `SUSPENDED` after joining a `QUEUED` waitlist, `allocateHoldOrRelease` will still promote them to `READY_FOR_PICKUP` (staff can cancel or let the 3-day sweep roll it over). Skipping `user.status === 'SUSPENDED'` in the candidate query is a clean future optimization. |
| **P2-2** | **P2** | `apps/api/src/services/circulation.service.ts` | `returnBook` checks `loanId` first and silently ignores `barcode` if both are sent and mismatched (unlike `checkoutBook`, which validates `bookId` + `barcode` consistency). |
| **P2-3** | **P2** | `apps/api/src/app.ts` | `@fastify/helmet` sets `contentSecurityPolicy: false` (standard for Swagger UI compatibility on `/docs`; production reverse proxy / Nginx in Wave 4 can set strict CSP on the SPA origin). |
| **P2-4** | **P2** | `apps/web/src/pages/LoginPage.tsx` | `fromPath` comes from React Router `location.state` (not untrusted URL query params), so external open redirect is not exploitable; adding `fromPath.startsWith('/') && !fromPath.startsWith('//')` is good defense-in-depth. |
| **P2-5** | **P2** | `apps/web/src/pages/StaffCatalogPage.tsx` | *(Resolved during Wave 3)* Disabled copy condition `<select>` for `CHECKED_OUT` and `RESERVED_HOLD` copies to match backend `INVALID_STATUS_TRANSITION` enforcement. |

---

## 3. Security Checklist Verification

| Security Control | Status | Verification Evidence |
| :--- | :--- | :--- |
| **Password Storage** | PASS | `bcryptjs` cost 10 (`auth.routes.ts`, `admin.routes.ts`, `seed.ts`); `passwordHash` excluded from all serializers (`UserSummarySchema`). |
| **JWT & Cookie Hardening** | PASS | Distinct access (`15m`) & refresh (`7d`) secrets enforced in prod (`env.ts`); `lms_refresh_token` uses `HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`, `Secure` in production. |
| **Immediate Session Revocation** | PASS | Per-request DB user load checks `tokenVersion` & `status`; logout & suspend bump `tokenVersion`; logout guarded by `tokenVersion` against replay DoS. |
| **RBAC & IDOR Protection** | PASS | Server-side `MEMBER` scoping on loans, reservations, fines, notifications, favorites, member profile, and checkout `memberCardNumber`; `LIBRARIAN` restricted to modifying `MEMBER` accounts only; `ADMIN`-only policy/audit/staff provisioning. |
| **SQL / Injection Safety** | PASS | All queries use parameterized Prisma ORM APIs; `$queryRawUnsafe` used solely for static constant SQLite PRAGMAs and `SELECT 1`. |
| **XSS & URL Protocol Safety** | PASS | Zero `dangerouslySetInnerHTML`, `innerHTML`, or `eval` across `apps/web/src`; `coverUrl` restricted strictly to `http://` and `https://` via `SafeHttpUrlSchema`. |
| **Rate Limiting & Error Hygiene** | PASS | `@fastify/rate-limit` (300/min global, 20/min on `/auth/login` & `/auth/register`); centralized error handler strips stack traces and returns canonical `ApiErrorResponse`. |
| **Concurrency & Financial Integrity** | PASS | SQLite `connection_limit=1` + WAL + OCC `BookCopy.version` + guarded `updateMany` across all stateful entities; zero double-checkouts, double-returns, double-fines, or double-hold assignments under concurrent bursts. |

---

## 4. Automated Test Suite Summary

All suites execute against isolated temporary SQLite databases (`file:./test-*.db?connection_limit=1`) that are reset, seeded, and deleted in `afterAll`, preserving `dev.db`:

| Suite File | Tests | Focus Area | Status |
| :--- | :--- | :--- | :--- |
| `apps/api/tests/smoke.test.ts` | 7 | End-to-end API smoke, OpenAPI `/docs/json`, core workflows | PASS (7/7) |
| `apps/api/tests/unit/domain-rules.test.ts` | 9 | Overdue ceiling math, state transition maps, `SafeHttpUrlSchema`, `EnvSchema` prod guard, 5-point eligibility engine, live queue rank | PASS (9/9) |
| `apps/api/tests/integration/auth-rbac.test.ts` | 4 | Registration normalization, cookie flags, revoked-token logout replay protection, `FROZEN`/`SUSPENDED` matrix, full `MEMBER`/`LIBRARIAN`/`ADMIN` RBAC & IDOR matrix | PASS (4/4) |
| `apps/api/tests/integration/catalog-circulation-holds.test.ts` | 4 | Categories/Books/Copies CRUD, safe delete (`BOOK_HAS_ACTIVE_LOANS`/`BOOK_HAS_LOAN_HISTORY`), all 5 `allocateHoldOrRelease` paths, `maxRenewals`, zero-circulating rejection, fines, favorites, notifications, policy diff audit logs, analytics | PASS (4/4) |
| `apps/api/tests/concurrency/race-conditions.test.ts` | 8 | 10-way checkout races (`bookId` & `barcode`), 5-way duplicate-book race, 5-way double-return & single-fine race, dual-copy queued return race, 5-way fine pay & pay-vs-waive race, 5-way duplicate reservation race, fulfill-vs-cancel race | PASS (8/8) |

### Quality Gates Verification

- `pnpm typecheck`: **PASS** (0 errors across `@lms/shared`, `@lms/api`, `@lms/web`)
- `pnpm lint`: **PASS** (0 errors, 0 warnings across entire monorepo including all test files)
- `pnpm test`: **PASS** (`5/5` test files, `32/32` tests passed in isolated temp SQLite DBs; zero leftover `test-*.db` files)
- `pnpm build`: **PASS** (`@lms/shared`, `@lms/api`, and `@lms/web` Vite production bundle built cleanly)
