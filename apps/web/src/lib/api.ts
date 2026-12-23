import type {
  AnalyticsOverview,
  AuditLogListResponse,
  AuditLogQuery,
  AuthResponse,
  BookDetail,
  BookListQuery,
  BookListResponse,
  Category,
  CategoryListResponse,
  CheckoutRequest,
  CheckoutResponse,
  CopyDetail,
  CreateBookRequest,
  CreateCategoryRequest,
  CreateCopiesRequest,
  CreateCopiesResponse,
  CreateReservationRequest,
  CreateStaffUserRequest,
  CreateStaffUserResponse,
  DeleteBookResponse,
  ErrorCode,
  FavoriteListResponse,
  FavoriteMutationResponse,
  FineActionResponse,
  FineListQuery,
  FineListResponse,
  FulfillReservationResponse,
  HealthResponse,
  LibraryPolicyResponse,
  LoanListQuery,
  LoanListResponse,
  LoginRequest,
  LogoutResponse,
  MarkAllReadResponse,
  MarkNotificationReadResponse,
  MemberDetail,
  MemberListQuery,
  MemberListResponse,
  MeResponse,
  NotificationListQuery,
  NotificationListResponse,
  RefreshResponse,
  RegisterRequest,
  RenewResponse,
  ReportLostRequest,
  ReportLostResponse,
  ReservationListQuery,
  ReservationListResponse,
  ReservationMutationResponse,
  ReturnRequest,
  ReturnResponse,
  SweepExpiredResponse,
  UpdateBookRequest,
  UpdateCopyRequest,
  UpdateLibraryPolicyRequest,
  UpdateMemberStatusRequest,
  UpdateMemberStatusResponse,
  WaiveFineRequest,
} from '@lms/shared';
import { getFriendlyErrorMessage } from './format';

const API_BASE = '/api/v1';

let accessToken: string | null = null;
let refreshPromise: Promise<RefreshResponse | null> | null = null;
const authFailureListeners = new Set<() => void>();

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function onAuthFailure(listener: () => void): () => void {
  authFailureListeners.add(listener);
  return () => {
    authFailureListeners.delete(listener);
  };
}

function notifyAuthFailure(): void {
  accessToken = null;
  for (const listener of authFailureListeners) {
    listener();
  }
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ErrorCode | string;
  readonly details?: unknown;
  readonly friendlyMessage: string;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.friendlyMessage = getFriendlyErrorMessage(code, message);
  }
}

function buildQueryString(params?: Record<string, unknown>): string {
  if (!params) return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

async function parseErrorResponse(res: Response): Promise<ApiClientError> {
  try {
    const body = (await res.json()) as {
      error?: { code?: string; message?: string; details?: unknown };
      message?: string;
    };
    if (body && body.error) {
      return new ApiClientError(
        res.status,
        body.error.code ?? 'INTERNAL_ERROR',
        body.error.message ?? res.statusText,
        body.error.details,
      );
    }
    return new ApiClientError(
      res.status,
      res.status === 401 ? 'UNAUTHORIZED' : 'INTERNAL_ERROR',
      body?.message ?? (res.statusText || 'Request failed'),
    );
  } catch {
    return new ApiClientError(
      res.status,
      res.status === 401 ? 'UNAUTHORIZED' : 'INTERNAL_ERROR',
      res.statusText || 'Network or server error',
    );
  }
}

/**
 * Single-flight refresh call using the HttpOnly `lms_refresh_token` cookie.
 * Multiple simultaneous 401 responses coalesce onto the exact same refresh request.
 */
export async function performSingleFlightRefresh(): Promise<RefreshResponse | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) {
          return null;
        }
        const data = (await res.json()) as RefreshResponse;
        setAccessToken(data.accessToken);
        return data;
      } catch {
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, unknown>;
  skipAuthRefresh?: boolean;
  signal?: AbortSignal;
}

async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, query, skipAuthRefresh = false, signal } = options;
  const url = `${API_BASE}${path}${buildQueryString(query)}`;

  const execute = async (): Promise<Response> => {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (accessToken) {
      headers['Authorization'] = `Bearer ${accessToken}`;
    }

    return fetch(url, {
      method,
      credentials: 'include',
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  };

  let res = await execute();

  if (res.status === 401 && !skipAuthRefresh && !path.startsWith('/auth/')) {
    const refreshed = await performSingleFlightRefresh();
    if (refreshed) {
      res = await execute();
    } else {
      notifyAuthFailure();
    }
  }

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return (await res.json()) as T;
}

export const healthApi = {
  check: () => apiRequest<HealthResponse>('/health', { skipAuthRefresh: true }),
};

export const authApi = {
  register: (payload: RegisterRequest) =>
    apiRequest<AuthResponse>('/auth/register', {
      method: 'POST',
      body: payload,
      skipAuthRefresh: true,
    }),
  login: (payload: LoginRequest) =>
    apiRequest<AuthResponse>('/auth/login', {
      method: 'POST',
      body: payload,
      skipAuthRefresh: true,
    }),
  refresh: () => performSingleFlightRefresh(),
  logout: () =>
    apiRequest<LogoutResponse>('/auth/logout', {
      method: 'POST',
      skipAuthRefresh: true,
    }),
  me: () => apiRequest<MeResponse>('/auth/me'),
};

export const categoriesApi = {
  list: () => apiRequest<CategoryListResponse>('/categories'),
  create: (payload: CreateCategoryRequest) =>
    apiRequest<Category>('/categories', { method: 'POST', body: payload }),
};

export const booksApi = {
  list: (query?: Partial<BookListQuery>) =>
    apiRequest<BookListResponse>('/books', { query: query as Record<string, unknown> }),
  get: (id: string) => apiRequest<BookDetail>(`/books/${encodeURIComponent(id)}`),
  create: (payload: CreateBookRequest) =>
    apiRequest<BookDetail>('/books', { method: 'POST', body: payload }),
  update: (id: string, payload: UpdateBookRequest) =>
    apiRequest<BookDetail>(`/books/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    }),
  delete: (id: string) =>
    apiRequest<DeleteBookResponse>(`/books/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  createCopies: (bookId: string, payload: CreateCopiesRequest) =>
    apiRequest<CreateCopiesResponse>(`/books/${encodeURIComponent(bookId)}/copies`, {
      method: 'POST',
      body: payload,
    }),
  updateCopy: (copyId: string, payload: UpdateCopyRequest) =>
    apiRequest<CopyDetail>(`/copies/${encodeURIComponent(copyId)}`, {
      method: 'PATCH',
      body: payload,
    }),
};

export const circulationApi = {
  checkout: (payload: CheckoutRequest) =>
    apiRequest<CheckoutResponse>('/circulation/checkout', { method: 'POST', body: payload }),
  returnCopy: (payload: ReturnRequest) =>
    apiRequest<ReturnResponse>('/circulation/return', { method: 'POST', body: payload }),
  renewLoan: (loanId: string) =>
    apiRequest<RenewResponse>(`/circulation/loans/${encodeURIComponent(loanId)}/renew`, {
      method: 'POST',
    }),
  listLoans: (query?: Partial<LoanListQuery>) =>
    apiRequest<LoanListResponse>('/circulation/loans', {
      query: query as Record<string, unknown>,
    }),
  reportLost: (loanId: string, payload: ReportLostRequest = {}) =>
    apiRequest<ReportLostResponse>(
      `/circulation/loans/${encodeURIComponent(loanId)}/report-lost`,
      { method: 'POST', body: payload },
    ),
};

export const reservationsApi = {
  create: (payload: CreateReservationRequest) =>
    apiRequest<ReservationMutationResponse>('/reservations', { method: 'POST', body: payload }),
  list: (query?: Partial<ReservationListQuery>) =>
    apiRequest<ReservationListResponse>('/reservations', {
      query: query as Record<string, unknown>,
    }),
  cancel: (id: string) =>
    apiRequest<ReservationMutationResponse>(`/reservations/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
    }),
  fulfill: (id: string) =>
    apiRequest<FulfillReservationResponse>(`/reservations/${encodeURIComponent(id)}/fulfill`, {
      method: 'POST',
    }),
  sweepExpired: () =>
    apiRequest<SweepExpiredResponse>('/reservations/sweep-expired', { method: 'POST' }),
};

export const finesApi = {
  list: (query?: Partial<FineListQuery>) =>
    apiRequest<FineListResponse>('/fines', { query: query as Record<string, unknown> }),
  pay: (id: string) =>
    apiRequest<FineActionResponse>(`/fines/${encodeURIComponent(id)}/pay`, { method: 'POST' }),
  waive: (id: string, payload: WaiveFineRequest) =>
    apiRequest<FineActionResponse>(`/fines/${encodeURIComponent(id)}/waive`, {
      method: 'POST',
      body: payload,
    }),
};

export const notificationsApi = {
  list: (query?: Partial<NotificationListQuery>) =>
    apiRequest<NotificationListResponse>('/notifications', {
      query: query as Record<string, unknown>,
    }),
  markRead: (id: string) =>
    apiRequest<MarkNotificationReadResponse>(`/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
    }),
  markAllRead: () =>
    apiRequest<MarkAllReadResponse>('/notifications/read-all', { method: 'POST' }),
};

export const favoritesApi = {
  list: () => apiRequest<FavoriteListResponse>('/favorites'),
  add: (bookId: string) =>
    apiRequest<FavoriteMutationResponse>(`/favorites/${encodeURIComponent(bookId)}`, {
      method: 'POST',
    }),
  remove: (bookId: string) =>
    apiRequest<FavoriteMutationResponse>(`/favorites/${encodeURIComponent(bookId)}`, {
      method: 'DELETE',
    }),
};

export const membersApi = {
  list: (query?: Partial<MemberListQuery>) =>
    apiRequest<MemberListResponse>('/members', { query: query as Record<string, unknown> }),
  get: (id: string) => apiRequest<MemberDetail>(`/members/${encodeURIComponent(id)}`),
  updateStatus: (id: string, payload: UpdateMemberStatusRequest) =>
    apiRequest<UpdateMemberStatusResponse>(`/members/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: payload,
    }),
};

export const adminApi = {
  getPolicy: () => apiRequest<LibraryPolicyResponse>('/admin/policy'),
  updatePolicy: (payload: UpdateLibraryPolicyRequest) =>
    apiRequest<LibraryPolicyResponse>('/admin/policy', { method: 'PATCH', body: payload }),
  getAnalytics: () => apiRequest<AnalyticsOverview>('/admin/analytics'),
  getAuditLogs: (query?: Partial<AuditLogQuery>) =>
    apiRequest<AuditLogListResponse>('/admin/audit-logs', {
      query: query as Record<string, unknown>,
    }),
  createStaffUser: (payload: CreateStaffUserRequest) =>
    apiRequest<CreateStaffUserResponse>('/admin/users', { method: 'POST', body: payload }),
};
