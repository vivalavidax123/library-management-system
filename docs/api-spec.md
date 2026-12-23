# Athenaeum LMS — Frozen RESTful API v1 Specification

> **Base URL**: `/api/v1`  
> **Interactive OpenAPI Docs**: `/docs`  
> **Contract Package**: `@lms/shared` (all request, query, param, and response shapes MUST match the exported Zod schemas; Prisma `Date` fields MUST be serialized with `.toISOString()` before response validation)

---

## Global Conventions

### Authentication & Session Revocation
- Access token: `Authorization: Bearer <accessToken>` (JWT claims: `{ sub, role, tokenVersion }`).
- Refresh token: `HttpOnly` cookie `lms_refresh_token` (`SameSite=Lax`, `Path=/api/v1/auth`, `Secure` in production, JWT claims: `{ sub, tokenVersion, type: 'refresh' }`).
- Every authenticated request re-loads user `{ role, status, tokenVersion }` from the database:
  - `tokenVersion` mismatch -> `401 TOKEN_INVALID`.
  - `status === 'SUSPENDED'` -> `403 ACCOUNT_SUSPENDED`.
  - `status === 'FROZEN'` -> allowed for read endpoints, favorites, reservation cancellation, and fine payment; rejected with `403 ACCOUNT_FROZEN` on checkout, renew, and creating reservations.

### Standardized Error Envelope
All `4xx` / `5xx` responses return:
```json
{
  "error": {
    "code": "ERROR_CODE_FROM_SHARED",
    "message": "Human-readable explanation",
    "details": {}
  }
}
```
Common HTTP status codes:
- `400 Bad Request` -> `VALIDATION_ERROR`, `WAIVE_REASON_REQUIRED`
- `401 Unauthorized` -> `UNAUTHORIZED`, `INVALID_CREDENTIALS`, `TOKEN_EXPIRED`, `TOKEN_INVALID`
- `403 Forbidden` -> `FORBIDDEN`, `ACCOUNT_FROZEN`, `ACCOUNT_SUSPENDED`
- `404 Not Found` -> `NOT_FOUND`
- `409 Conflict` -> `CONFLICT`, `CONCURRENCY_CONFLICT`, `EMAIL_ALREADY_EXISTS`, `ISBN_ALREADY_EXISTS`, `BARCODE_ALREADY_EXISTS`, `CATEGORY_ALREADY_EXISTS`, `BOOK_HAS_ACTIVE_LOANS`, `BOOK_HAS_LOAN_HISTORY`, `INVALID_STATUS_TRANSITION`, `COPY_NOT_AVAILABLE`, `MAX_LOANS_REACHED`, `UNPAID_FINES_EXCEEDED`, `OVERDUE_LOANS_EXIST`, `DUPLICATE_BOOK_LOAN`, `LOAN_ALREADY_RETURNED`, `LOAN_NOT_ACTIVE`, `MAX_RENEWALS_REACHED`, `RENEWAL_BLOCKED_OVERDUE`, `RENEWAL_BLOCKED_RESERVATION`, `COPIES_AVAILABLE_NO_RESERVATION_NEEDED`, `RESERVATION_ALREADY_EXISTS`, `RESERVATION_NOT_READY`, `RESERVATION_EXPIRED`, `RESERVATION_NOT_CANCELLABLE`, `BOOK_ALREADY_BORROWED`, `FINE_ALREADY_SETTLED`
- `429 Too Many Requests` -> `RATE_LIMITED`
- `500 Internal Server Error` -> `INTERNAL_ERROR`

Prisma concurrency/timeout error codes (`P2028`, `P2034`, `P1008`) MUST be mapped by the global error handler to `409 CONCURRENCY_CONFLICT`.

### Pagination Envelope
All paginated list endpoints return `{ items: T[], meta: { page, pageSize, total, totalPages } }`.

---

## 1. Health

| Method | Path | Auth | Request Schema | Response Schema (Status) |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Public | — | `HealthResponseSchema` (`200` / `503`) |

---

## 2. Authentication (`/api/v1/auth`)

| Method | Path | Auth | Request Schema | Response Schema (Status) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/register` | Public | `RegisterRequestSchema` | `AuthResponseSchema` (`201`) | Creates `MEMBER` with unique `MEM-XXXX` cardNumber; sets refresh cookie |
| `POST` | `/api/v1/auth/login` | Public | `LoginRequestSchema` | `AuthResponseSchema` (`200`) | Verifies bcrypt password; rejects `SUSPENDED` (`403 ACCOUNT_SUSPENDED`); allows `FROZEN`; sets refresh cookie |
| `POST` | `/api/v1/auth/refresh` | Refresh Cookie | — | `RefreshResponseSchema` (`200`) | Verifies refresh cookie JWT, re-loads user from DB, checks `tokenVersion` (`401 TOKEN_INVALID`) & rejects `SUSPENDED` (`403 ACCOUNT_SUSPENDED`), issues fresh access + refresh tokens |
| `POST` | `/api/v1/auth/logout` | Public/Auth | — | `LogoutResponseSchema` (`200`) | If authenticated (Bearer or valid refresh cookie), increments `User.tokenVersion` to revoke active sessions; clears `lms_refresh_token` cookie |
| `GET` | `/api/v1/auth/me` | `MEMBER`+ | — | `MeResponseSchema` (`200`) | Returns current authenticated user profile from DB |

---

## 3. Categories (`/api/v1/categories`)

| Method | Path | Auth | Request Schema | Response Schema (Status) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/categories` | Public | — | `CategoryListResponseSchema` (`200`) | Includes `bookCount` per category |
| `POST` | `/api/v1/categories` | `LIBRARIAN`, `ADMIN` | `CreateCategoryRequestSchema` | `CategorySchema` (`201`) | `409 CATEGORY_ALREADY_EXISTS` on duplicate name/code |

---

## 4. Books & Physical Copies (`/api/v1/books`, `/api/v1/copies`)

| Method | Path | Auth | Request / Query Schema | Response Schema (Status) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/books` | Public | Query: `BookListQuerySchema` | `BookListResponseSchema` (`200`) | Searches `title`, `author`, `isbn`, `callNumber`; aggregates copy & reservation counts |
| `GET` | `/api/v1/books/:id` | Public (opt Auth) | Params: `IdParamSchema` | `BookDetailSchema` (`200`) | Populates `userContext` when valid Bearer token is present |
| `POST` | `/api/v1/books` | `LIBRARIAN`, `ADMIN` | Body: `CreateBookRequestSchema` | `BookDetailSchema` (`201`) | Optionally creates `initialCopyCount` barcoded copies atomically |
| `PATCH` | `/api/v1/books/:id` | `LIBRARIAN`, `ADMIN` | Params: `IdParamSchema`, Body: `UpdateBookRequestSchema` | `BookDetailSchema` (`200`) | Logs `BOOK_UPDATED` |
| `DELETE` | `/api/v1/books/:id` | `LIBRARIAN`, `ADMIN` | Params: `IdParamSchema` | `DeleteBookResponseSchema` (`200`) | Rejects `409 BOOK_HAS_ACTIVE_LOANS` if any copy is `CHECKED_OUT`/`RESERVED_HOLD`; rejects `409 BOOK_HAS_LOAN_HISTORY` if any copy has historical `Loan` rows; otherwise hard-deletes |
| `POST` | `/api/v1/books/:id/copies` | `LIBRARIAN`, `ADMIN` | Params: `IdParamSchema`, Body: `CreateCopiesRequestSchema` | `CreateCopiesResponseSchema` (`201`) | Auto-generates unique `BC-XXXX` barcodes if `barcode` omitted; runs `allocateHoldOrRelease` for each created copy so queued reservations are immediately allocated (`RESERVED_HOLD`) |
| `PATCH` | `/api/v1/copies/:copyId` | `LIBRARIAN`, `ADMIN` | Params: `CopyIdParamSchema`, Body: `UpdateCopyRequestSchema` | `CopyDetailSchema` (`200`) | Enforces `STAFF_MANUAL_COPY_TRANSITIONS` via OCC-guarded `updateMany` (`version`); when transitioning `MAINTENANCE`/`LOST` -> `AVAILABLE`, routes through `allocateHoldOrRelease` (may result in `RESERVED_HOLD` if queue exists) |

---

## 5. Circulation (`/api/v1/circulation`)

| Method | Path | Auth | Request / Query Schema | Response Schema (Status) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/circulation/checkout` | `MEMBER`+ | Body: `CheckoutRequestSchema` | `CheckoutResponseSchema` (`201`) | If `MEMBER` passes `memberCardNumber` not matching own card -> `403 FORBIDDEN`. `LIBRARIAN`/`ADMIN` can pass `memberCardNumber`. Enforces 5-point eligibility (incl. `403 ACCOUNT_FROZEN`) + guarded OCC copy lock (`409 COPY_NOT_AVAILABLE` or `409 CONCURRENCY_CONFLICT` on race loss) |
| `POST` | `/api/v1/circulation/return` | `LIBRARIAN`, `ADMIN` | Body: `ReturnRequestSchema` | `ReturnResponseSchema` (`200`) | Guarded `Loan` update (`409 LOAN_ALREADY_RETURNED` on duplicate return) -> overdue fine -> `allocateHoldOrRelease` |
| `POST` | `/api/v1/circulation/loans/:loanId/renew` | `MEMBER`+ | Params: `LoanIdParamSchema` | `RenewResponseSchema` (`200`) | Owner or staff; rejects `FROZEN` borrower (`403 ACCOUNT_FROZEN`); checks overdue, `maxRenewals`, and active `QUEUED` reservations; guarded `updateMany` on `(id, status: 'ACTIVE', renewalCount)` |
| `GET` | `/api/v1/circulation/loans` | `MEMBER`+ | Query: `LoanListQuerySchema` | `LoanListResponseSchema` (`200`) | `MEMBER` sees ONLY own loans (enforced server-side); `LIBRARIAN`/`ADMIN` can filter all loans |
| `POST` | `/api/v1/circulation/loans/:loanId/report-lost` | `LIBRARIAN`, `ADMIN` | Params: `LoanIdParamSchema`, Body: `ReportLostRequestSchema` | `ReportLostResponseSchema` (`200`) | Guarded `Loan` & `BookCopy` updates -> marks both `LOST`, assesses `LOST_BOOK` fine (default 5000 cents if unspecified) |

---

## 6. Reservations (`/api/v1/reservations`)

| Method | Path | Auth | Request / Query Schema | Response Schema (Status) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/reservations` | `MEMBER`+ | Body: `CreateReservationRequestSchema` | `ReservationMutationResponseSchema` (`201`) | Rejects `FROZEN` (`403 ACCOUNT_FROZEN`), rejects if `availableCopies > 0` (`409 COPIES_AVAILABLE_NO_RESERVATION_NEEDED`), if user already borrows book (`409 BOOK_ALREADY_BORROWED`), or already holds active reservation (`409 RESERVATION_ALREADY_EXISTS`) |
| `GET` | `/api/v1/reservations` | `MEMBER`+ | Query: `ReservationListQuerySchema` | `ReservationListResponseSchema` (`200`) | `MEMBER` sees ONLY own reservations; `LIBRARIAN`/`ADMIN` see all |
| `POST` | `/api/v1/reservations/:id/cancel` | `MEMBER`+ | Params: `IdParamSchema` | `ReservationMutationResponseSchema` (`200`) | Owner or staff (allowed even when `FROZEN`); guarded `updateMany`; if previously `READY_FOR_PICKUP`, routes held copy through `allocateHoldOrRelease` |
| `POST` | `/api/v1/reservations/:id/fulfill` | `LIBRARIAN`, `ADMIN` | Params: `IdParamSchema` | `FulfillReservationResponseSchema` (`200`) | Guarded `Reservation` (`READY_FOR_PICKUP`) & `BookCopy` (`RESERVED_HOLD`, `version`) updates; checks hold not expired (`409 RESERVATION_EXPIRED`) & borrower 5-point eligibility; creates `Loan` |
| `POST` | `/api/v1/reservations/sweep-expired` | `LIBRARIAN`, `ADMIN` | — | `SweepExpiredResponseSchema` (`200`) | Marks overdue loans & expires overdue holds using guarded `updateMany` + `allocateHoldOrRelease` rollover |

---

## 7. Fines (`/api/v1/fines`)

| Method | Path | Auth | Request / Query Schema | Response Schema (Status) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/fines` | `MEMBER`+ | Query: `FineListQuerySchema` | `FineListResponseSchema` (`200`) | `MEMBER` sees ONLY own fines; `LIBRARIAN`/`ADMIN` see all |
| `POST` | `/api/v1/fines/:id/pay` | `MEMBER`+ | Params: `IdParamSchema` | `FineActionResponseSchema` (`200`) | Owner or staff (allowed when `FROZEN`); guarded `updateMany(where: { id, status: 'UNPAID' })` -> `PAID` (`409 FINE_ALREADY_SETTLED` if already settled) |
| `POST` | `/api/v1/fines/:id/waive` | `LIBRARIAN`, `ADMIN` | Params: `IdParamSchema`, Body: `WaiveFineRequestSchema` | `FineActionResponseSchema` (`200`) | Guarded `updateMany(where: { id, status: 'UNPAID' })` -> `WAIVED`, stores `waivedById` & `waiveReason` |

---

## 8. Notifications (`/api/v1/notifications`)

| Method | Path | Auth | Request / Query Schema | Response Schema (Status) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/notifications` | `MEMBER`+ | Query: `NotificationListQuerySchema` | `NotificationListResponseSchema` (`200`) | Scoped strictly to authenticated user; includes total `unreadCount` |
| `PATCH` | `/api/v1/notifications/:id/read` | `MEMBER`+ | Params: `IdParamSchema` | `MarkNotificationReadResponseSchema` (`200`) | Marks single owned notification as read (`404` if not owned) |
| `POST` | `/api/v1/notifications/read-all` | `MEMBER`+ | — | `MarkAllReadResponseSchema` (`200`) | Marks all unread notifications of authenticated user as read |

---

## 9. Favorites (`/api/v1/favorites`)

| Method | Path | Auth | Request / Param Schema | Response Schema (Status) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/favorites` | `MEMBER`+ | — | `FavoriteListResponseSchema` (`200`) | Returns authenticated user's bookmarked books with live availability counts |
| `POST` | `/api/v1/favorites/:bookId` | `MEMBER`+ | Params: `BookIdParamSchema` | `FavoriteMutationResponseSchema` (`201`) | Idempotent upsert; returns `{ bookId, isFavorited: true }` |
| `DELETE` | `/api/v1/favorites/:bookId` | `MEMBER`+ | Params: `BookIdParamSchema` | `FavoriteMutationResponseSchema` (`200`) | Idempotent delete; returns `{ bookId, isFavorited: false }` |

---

## 10. Members (`/api/v1/members`)

| Method | Path | Auth | Request / Query Schema | Response Schema (Status) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/members` | `LIBRARIAN`, `ADMIN` | Query: `MemberListQuerySchema` | `MemberListResponseSchema` (`200`) | Search by name, email, or `cardNumber` (used by Staff Circulation Desk) |
| `GET` | `/api/v1/members/:id` | `LIBRARIAN`, `ADMIN` (or self) | Params: `IdParamSchema` | `MemberDetailSchema` (`200`) | Returns full 5-point `eligibility` breakdown, recent loans, reservations, unpaid fines |
| `PATCH` | `/api/v1/members/:id/status` | `LIBRARIAN`, `ADMIN` | Params: `IdParamSchema`, Body: `UpdateMemberStatusRequestSchema` | `UpdateMemberStatusResponseSchema` (`200`) | `LIBRARIAN` may ONLY modify `MEMBER` accounts (attempting to modify `LIBRARIAN`/`ADMIN` -> `403 FORBIDDEN`). Nobody may modify their own status (`403 FORBIDDEN`). Setting `SUSPENDED` increments `User.tokenVersion` to immediately revoke sessions |

---

## 11. Admin & Analytics (`/api/v1/admin`)

| Method | Path | Auth | Request / Query Schema | Response Schema (Status) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/admin/policy` | `MEMBER`+ (read) | — | `LibraryPolicyResponseSchema` (`200`) | Readable by authenticated users (for My Account quota display) & staff |
| `PATCH` | `/api/v1/admin/policy` | `ADMIN` | Body: `UpdateLibraryPolicyRequestSchema` | `LibraryPolicyResponseSchema` (`200`) | Updates default policy & logs `POLICY_UPDATED` with diff |
| `GET` | `/api/v1/admin/analytics` | `LIBRARIAN`, `ADMIN` | — | `AnalyticsOverviewSchema` (`200`) | KPIs, 30-day circulation trend, category distribution, top 10 books |
| `GET` | `/api/v1/admin/audit-logs` | `ADMIN` | Query: `AuditLogQuerySchema` | `AuditLogListResponseSchema` (`200`) | Paginated, filterable audit trail ordered by `createdAt DESC` |
| `POST` | `/api/v1/admin/users` | `ADMIN` | Body: `CreateStaffUserRequestSchema` | `CreateStaffUserResponseSchema` (`201`) | Creates `LIBRARIAN` (`LIB-XXXX`) or `ADMIN` (`ADM-XXXX`) account; logs `USER_CREATED` |
