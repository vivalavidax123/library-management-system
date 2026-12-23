# Athenaeum LMS — Frozen RESTful API v1 Specification

> **Base URL**: `/api/v1`  
> **Interactive OpenAPI Docs**: `/docs`  
> **Contract Package**: `@lms/shared` (all request, query, param, and response shapes MUST match the exported Zod schemas)

---

## Global Conventions

### Authentication
- Access token: `Authorization: Bearer <accessToken>`
- Refresh token: `HttpOnly` cookie `lms_refresh_token` (`SameSite=Lax`, `Path=/api/v1/auth`)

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
- `409 Conflict` -> `CONFLICT`, `CONCURRENCY_CONFLICT`, `EMAIL_ALREADY_EXISTS`, `ISBN_ALREADY_EXISTS`, `BARCODE_ALREADY_EXISTS`, `CATEGORY_ALREADY_EXISTS`, `BOOK_HAS_ACTIVE_LOANS`, `INVALID_STATUS_TRANSITION`, `COPY_NOT_AVAILABLE`, `MAX_LOANS_REACHED`, `UNPAID_FINES_EXCEEDED`, `OVERDUE_LOANS_EXIST`, `DUPLICATE_BOOK_LOAN`, `LOAN_ALREADY_RETURNED`, `LOAN_NOT_ACTIVE`, `MAX_RENEWALS_REACHED`, `RENEWAL_BLOCKED_OVERDUE`, `RENEWAL_BLOCKED_RESERVATION`, `COPIES_AVAILABLE_NO_RESERVATION_NEEDED`, `RESERVATION_ALREADY_EXISTS`, `RESERVATION_NOT_READY`, `RESERVATION_EXPIRED`, `RESERVATION_NOT_CANCELLABLE`, `BOOK_ALREADY_BORROWED`, `FINE_ALREADY_SETTLED`
- `429 Too Many Requests` -> `RATE_LIMITED`
- `500 Internal Server Error` -> `INTERNAL_ERROR`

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
| `POST` | `/api/v1/auth/login` | Public | `LoginRequestSchema` | `AuthResponseSchema` (`200`) | Verifies bcrypt password; rejects `SUSPENDED` accounts; sets refresh cookie |
| `POST` | `/api/v1/auth/refresh` | Refresh Cookie | — | `RefreshResponseSchema` (`200`) | Verifies refresh cookie & issues fresh access + rotated refresh token |
| `POST` | `/api/v1/auth/logout` | Public/Auth | — | `LogoutResponseSchema` (`200`) | Clears `lms_refresh_token` cookie |
| `GET` | `/api/v1/auth/me` | `MEMBER`+ | — | `MeResponseSchema` (`200`) | Returns current authenticated user profile |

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
| `DELETE` | `/api/v1/books/:id` | `LIBRARIAN`, `ADMIN` | Params: `IdParamSchema` | `DeleteBookResponseSchema` (`200`) | Rejects with `409 BOOK_HAS_ACTIVE_LOANS` if any copy is `CHECKED_OUT` or `RESERVED_HOLD` |
| `POST` | `/api/v1/books/:id/copies` | `LIBRARIAN`, `ADMIN` | Params: `IdParamSchema`, Body: `CreateCopiesRequestSchema` | `CreateCopiesResponseSchema` (`201`) | Auto-generates unique `BC-XXXX` barcodes if `barcode` omitted |
| `PATCH` | `/api/v1/copies/:copyId` | `LIBRARIAN`, `ADMIN` | Params: `CopyIdParamSchema`, Body: `UpdateCopyRequestSchema` | `CopyDetailSchema` (`200`) | Enforces `STAFF_MANUAL_COPY_TRANSITIONS`; rejects invalid transitions with `409 INVALID_STATUS_TRANSITION` |

---

## 5. Circulation (`/api/v1/circulation`)

| Method | Path | Auth | Request / Query Schema | Response Schema (Status) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/circulation/checkout` | `MEMBER`+ | Body: `CheckoutRequestSchema` | `CheckoutResponseSchema` (`201`) | `MEMBER` checks out for self only (`memberCardNumber` ignored/forbidden if different); `LIBRARIAN`/`ADMIN` can pass `memberCardNumber`. Enforces 5-point eligibility + OCC atomic copy lock |
| `POST` | `/api/v1/circulation/return` | `LIBRARIAN`, `ADMIN` (or borrower for self-return if enabled? **Staff only: `LIBRARIAN`, `ADMIN`**) | Body: `ReturnRequestSchema` | `ReturnResponseSchema` (`200`) | Runs atomic Return Pipeline (return loan -> overdue fine -> reservation hold allocation) |
| `POST` | `/api/v1/circulation/loans/:loanId/renew` | `MEMBER`+ | Params: `LoanIdParamSchema` | `RenewResponseSchema` (`200`) | Owner or staff; checks overdue, `maxRenewals`, and active `QUEUED` reservations |
| `GET` | `/api/v1/circulation/loans` | `MEMBER`+ | Query: `LoanListQuerySchema` | `LoanListResponseSchema` (`200`) | `MEMBER` sees ONLY own loans (enforced server-side); `LIBRARIAN`/`ADMIN` can filter all loans |
| `POST` | `/api/v1/circulation/loans/:loanId/report-lost` | `LIBRARIAN`, `ADMIN` | Params: `LoanIdParamSchema`, Body: `ReportLostRequestSchema` | `ReportLostResponseSchema` (`200`) | Marks loan `LOST`, copy `LOST`, assesses `LOST_BOOK` fine (default 5000 cents if unspecified) |

---

## 6. Reservations (`/api/v1/reservations`)

| Method | Path | Auth | Request / Query Schema | Response Schema (Status) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/reservations` | `MEMBER`+ | Body: `CreateReservationRequestSchema` | `ReservationMutationResponseSchema` (`201`) | Rejects if `availableCopies > 0` (`409 COPIES_AVAILABLE_NO_RESERVATION_NEEDED`), if user already borrows book (`409 BOOK_ALREADY_BORROWED`), or already holds active reservation (`409 RESERVATION_ALREADY_EXISTS`). Also checks `ACTIVE` account status |
| `GET` | `/api/v1/reservations` | `MEMBER`+ | Query: `ReservationListQuerySchema` | `ReservationListResponseSchema` (`200`) | `MEMBER` sees ONLY own reservations; `LIBRARIAN`/`ADMIN` see all |
| `POST` | `/api/v1/reservations/:id/cancel` | `MEMBER`+ | Params: `IdParamSchema` | `ReservationMutationResponseSchema` (`200`) | Owner or staff; if `READY_FOR_PICKUP`, atomically reassigns held copy to next queued reader or releases to `AVAILABLE` |
| `POST` | `/api/v1/reservations/:id/fulfill` | `LIBRARIAN`, `ADMIN` | Params: `IdParamSchema` | `FulfillReservationResponseSchema` (`200`) | Must be `READY_FOR_PICKUP` and not expired; runs borrower eligibility checks, creates `Loan`, sets copy `CHECKED_OUT`, sets reservation `FULFILLED` |
| `POST` | `/api/v1/reservations/sweep-expired` | `LIBRARIAN`, `ADMIN` | — | `SweepExpiredResponseSchema` (`200`) | Marks overdue loans & expires overdue holds with automatic queue rollover |

---

## 7. Fines (`/api/v1/fines`)

| Method | Path | Auth | Request / Query Schema | Response Schema (Status) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/fines` | `MEMBER`+ | Query: `FineListQuerySchema` | `FineListResponseSchema` (`200`) | `MEMBER` sees ONLY own fines; `LIBRARIAN`/`ADMIN` see all |
| `POST` | `/api/v1/fines/:id/pay` | `MEMBER`+ | Params: `IdParamSchema` | `FineActionResponseSchema` (`200`) | Owner or staff; transitions `UNPAID` -> `PAID`, sets `paidAt`, creates notification + audit log |
| `POST` | `/api/v1/fines/:id/waive` | `LIBRARIAN`, `ADMIN` | Params: `IdParamSchema`, Body: `WaiveFineRequestSchema` | `FineActionResponseSchema` (`200`) | Transitions `UNPAID` -> `WAIVED`, stores `waivedById` & `waiveReason`, creates notification + audit log |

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
| `PATCH` | `/api/v1/members/:id/status` | `LIBRARIAN`, `ADMIN` | Params: `IdParamSchema`, Body: `UpdateMemberStatusRequestSchema` | `UpdateMemberStatusResponseSchema` (`200`) | Freeze/unfreeze/suspend member; `LIBRARIAN` cannot modify `ADMIN` accounts; cannot suspend self |

---

## 11. Admin & Analytics (`/api/v1/admin`)

| Method | Path | Auth | Request / Query Schema | Response Schema (Status) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/admin/policy` | `MEMBER`+ (read) | — | `LibraryPolicyResponseSchema` (`200`) | Readable by authenticated users (for My Account quota display) & staff |
| `PATCH` | `/api/v1/admin/policy` | `ADMIN` | Body: `UpdateLibraryPolicyRequestSchema` | `LibraryPolicyResponseSchema` (`200`) | Updates default policy & logs `POLICY_UPDATED` with diff |
| `GET` | `/api/v1/admin/analytics` | `LIBRARIAN`, `ADMIN` | — | `AnalyticsOverviewSchema` (`200`) | KPIs, 30-day circulation trend, category distribution, top 10 books |
| `GET` | `/api/v1/admin/audit-logs` | `ADMIN` | Query: `AuditLogQuerySchema` | `AuditLogListResponseSchema` (`200`) | Paginated, filterable audit trail ordered by `createdAt DESC` |
| `POST` | `/api/v1/admin/users` | `ADMIN` | Body: `CreateStaffUserRequestSchema` | `CreateStaffUserResponseSchema` (`201`) | Creates `LIBRARIAN` (`LIB-XXXX`) or `ADMIN` (`ADM-XXXX`) account; logs `USER_CREATED` |
