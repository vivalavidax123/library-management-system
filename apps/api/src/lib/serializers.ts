import type {
  AuditAction,
  AuditLogItem,
  BookCopySummary,
  BookDetail,
  BookListItem,
  BookUserContext,
  CopyCondition,
  CopyDetail,
  CopyStatus,
  FineDetail,
  FineReason,
  FineStatus,
  FineSummary,
  LibraryPolicy,
  LoanDetail,
  LoanStatus,
  NotificationItem,
  NotificationType,
  PaginationMeta,
  ReservationDetail,
  ReservationStatus,
  UserRole,
  UserStatus,
  UserSummary,
} from '@lms/shared';
import type {
  AuditLog,
  Book,
  BookCopy,
  Category,
  Fine,
  LibraryPolicy as PrismaLibraryPolicy,
  Loan,
  Notification,
  Reservation,
  User,
} from '@prisma/client';
import { computeOverdueDays } from './dates.js';

export function buildPaginationMeta(
  page: number,
  pageSize: number,
  total: number,
): PaginationMeta {
  return {
    page,
    pageSize,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
  };
}

export function serializeUserSummary(
  user: Pick<User, 'id' | 'email' | 'cardNumber' | 'fullName' | 'role' | 'status' | 'createdAt'>,
): UserSummary {
  return {
    id: user.id,
    email: user.email,
    cardNumber: user.cardNumber,
    fullName: user.fullName,
    role: user.role as UserRole,
    status: user.status as UserStatus,
    createdAt: user.createdAt.toISOString(),
  };
}

export function serializeCopySummary(
  copy: Pick<BookCopy, 'id' | 'bookId' | 'barcode' | 'status' | 'condition' | 'version' | 'acquiredAt'>,
): BookCopySummary {
  return {
    id: copy.id,
    bookId: copy.bookId,
    barcode: copy.barcode,
    status: copy.status as CopyStatus,
    condition: copy.condition as CopyCondition,
    version: copy.version,
    acquiredAt: copy.acquiredAt.toISOString(),
  };
}

export function serializeCopyDetail(
  copy: Pick<BookCopy, 'id' | 'bookId' | 'barcode' | 'status' | 'condition' | 'version' | 'acquiredAt'> & {
    book?: Pick<Book, 'title' | 'isbn' | 'author'>;
  },
): CopyDetail {
  return {
    ...serializeCopySummary(copy),
    ...(copy.book
      ? {
          bookTitle: copy.book.title,
          bookIsbn: copy.book.isbn,
          bookAuthor: copy.book.author,
        }
      : {}),
  };
}

export interface BookWithAggregates extends Book {
  category: Pick<Category, 'id' | 'name' | 'code'>;
  copies: Array<Pick<BookCopy, 'id' | 'bookId' | 'barcode' | 'status' | 'condition' | 'version' | 'acquiredAt'>>;
  _count?: {
    reservations?: number;
  };
}

export function serializeBookListItem(
  book: BookWithAggregates,
  counts: {
    activeReservationCount: number;
    activeLoanCount: number;
  },
): BookListItem {
  const totalCopies = book.copies.length;
  const availableCopies = book.copies.filter((c) => c.status === 'AVAILABLE').length;

  return {
    id: book.id,
    isbn: book.isbn,
    title: book.title,
    author: book.author,
    publisher: book.publisher,
    publishYear: book.publishYear,
    language: book.language,
    callNumber: book.callNumber,
    categoryId: book.categoryId,
    categoryName: book.category.name,
    categoryCode: book.category.code,
    coverUrl: book.coverUrl,
    coverColor: book.coverColor,
    summary: book.summary,
    locationShelf: book.locationShelf,
    createdAt: book.createdAt.toISOString(),
    totalCopies,
    availableCopies,
    activeReservationCount: counts.activeReservationCount,
    activeLoanCount: counts.activeLoanCount,
  };
}

export function serializeBookDetail(
  book: BookWithAggregates,
  counts: {
    activeReservationCount: number;
    activeLoanCount: number;
  },
  userContext?: BookUserContext,
): BookDetail {
  const base = serializeBookListItem(book, counts);
  const copies = [...book.copies]
    .sort((a, b) => a.barcode.localeCompare(b.barcode))
    .map(serializeCopySummary);

  return {
    ...base,
    copies,
    ...(userContext ? { userContext } : {}),
  };
}

export interface LoanWithRelations extends Loan {
  copy: Pick<BookCopy, 'id' | 'bookId' | 'barcode' | 'status' | 'condition'> & {
    book: Pick<Book, 'id' | 'title' | 'author' | 'isbn' | 'callNumber' | 'coverColor'>;
  };
  user: Pick<User, 'id' | 'fullName' | 'email' | 'cardNumber'>;
}

export function serializeLoanDetail(
  loan: LoanWithRelations,
  maxRenewals: number,
  queuedReservationBookIds: ReadonlySet<string>,
  now: Date = new Date(),
): LoanDetail {
  const isActiveOrOverdue = loan.status === 'ACTIVE' || loan.status === 'OVERDUE';
  const isOverdue = isActiveOrOverdue
    ? loan.status === 'OVERDUE' || now.getTime() > loan.dueAt.getTime()
    : loan.returnedAt !== null && loan.returnedAt.getTime() > loan.dueAt.getTime();

  const overdueDays = isActiveOrOverdue
    ? computeOverdueDays(loan.dueAt, now)
    : loan.returnedAt !== null
      ? computeOverdueDays(loan.dueAt, loan.returnedAt)
      : 0;

  const canRenew =
    loan.status === 'ACTIVE' &&
    now.getTime() <= loan.dueAt.getTime() &&
    loan.renewalCount < maxRenewals &&
    !queuedReservationBookIds.has(loan.copy.bookId);

  return {
    id: loan.id,
    userId: loan.userId,
    copyId: loan.copyId,
    status: loan.status as LoanStatus,
    borrowedAt: loan.borrowedAt.toISOString(),
    dueAt: loan.dueAt.toISOString(),
    returnedAt: loan.returnedAt ? loan.returnedAt.toISOString() : null,
    renewalCount: loan.renewalCount,
    processedById: loan.processedById,
    book: {
      id: loan.copy.book.id,
      title: loan.copy.book.title,
      author: loan.copy.book.author,
      isbn: loan.copy.book.isbn,
      callNumber: loan.copy.book.callNumber,
      coverColor: loan.copy.book.coverColor,
    },
    copy: {
      id: loan.copy.id,
      barcode: loan.copy.barcode,
      status: loan.copy.status as CopyStatus,
      condition: loan.copy.condition as CopyCondition,
    },
    user: {
      id: loan.user.id,
      fullName: loan.user.fullName,
      email: loan.user.email,
      cardNumber: loan.user.cardNumber,
    },
    isOverdue,
    overdueDays,
    canRenew,
  };
}

export interface ReservationWithRelations extends Reservation {
  book: Pick<Book, 'id' | 'title' | 'author' | 'isbn' | 'callNumber' | 'coverColor'>;
  user: Pick<User, 'id' | 'fullName' | 'email' | 'cardNumber'>;
  assignedCopy: Pick<BookCopy, 'id' | 'barcode'> | null;
}

export function serializeReservationDetail(
  reservation: ReservationWithRelations,
  liveQueuePosition?: number,
): ReservationDetail {
  const resolvedPos = Math.max(1, liveQueuePosition ?? reservation.queuePosition);
  return {
    id: reservation.id,
    userId: reservation.userId,
    bookId: reservation.bookId,
    assignedCopyId: reservation.assignedCopyId,
    status: reservation.status as ReservationStatus,
    queuePosition: resolvedPos,
    holdExpiresAt: reservation.holdExpiresAt ? reservation.holdExpiresAt.toISOString() : null,
    createdAt: reservation.createdAt.toISOString(),
    book: {
      id: reservation.book.id,
      title: reservation.book.title,
      author: reservation.book.author,
      isbn: reservation.book.isbn,
      callNumber: reservation.book.callNumber,
      coverColor: reservation.book.coverColor,
    },
    user: {
      id: reservation.user.id,
      fullName: reservation.user.fullName,
      email: reservation.user.email,
      cardNumber: reservation.user.cardNumber,
    },
    assignedCopy: reservation.assignedCopy
      ? {
          id: reservation.assignedCopy.id,
          barcode: reservation.assignedCopy.barcode,
        }
      : null,
  };
}

export function serializeFineSummary(fine: Fine): FineSummary {
  return {
    id: fine.id,
    userId: fine.userId,
    loanId: fine.loanId,
    amountCents: fine.amountCents,
    reason: fine.reason as FineReason,
    status: fine.status as FineStatus,
    waivedById: fine.waivedById,
    waiveReason: fine.waiveReason,
    paidAt: fine.paidAt ? fine.paidAt.toISOString() : null,
    createdAt: fine.createdAt.toISOString(),
  };
}

export interface FineWithRelations extends Fine {
  user: Pick<User, 'id' | 'fullName' | 'email' | 'cardNumber'>;
  loan: Pick<Loan, 'id' | 'dueAt' | 'returnedAt'> & {
    copy: Pick<BookCopy, 'barcode'> & {
      book: Pick<Book, 'title'>;
    };
  };
}

export function serializeFineDetail(fine: FineWithRelations): FineDetail {
  return {
    ...serializeFineSummary(fine),
    user: {
      id: fine.user.id,
      fullName: fine.user.fullName,
      email: fine.user.email,
      cardNumber: fine.user.cardNumber,
    },
    loan: {
      id: fine.loan.id,
      dueAt: fine.loan.dueAt.toISOString(),
      returnedAt: fine.loan.returnedAt ? fine.loan.returnedAt.toISOString() : null,
      bookTitle: fine.loan.copy.book.title,
      copyBarcode: fine.loan.copy.barcode,
    },
  };
}

export function serializeNotification(notification: Notification): NotificationItem {
  return {
    id: notification.id,
    userId: notification.userId,
    type: notification.type as NotificationType,
    title: notification.title,
    content: notification.content,
    isRead: notification.isRead,
    createdAt: notification.createdAt.toISOString(),
  };
}

export function serializePolicy(policy: PrismaLibraryPolicy): LibraryPolicy {
  return {
    id: policy.id,
    maxConcurrentLoans: policy.maxConcurrentLoans,
    loanPeriodDays: policy.loanPeriodDays,
    maxRenewals: policy.maxRenewals,
    renewalPeriodDays: policy.renewalPeriodDays,
    dailyOverdueFineCents: policy.dailyOverdueFineCents,
    maxUnpaidFineCents: policy.maxUnpaidFineCents,
    reservationHoldDays: policy.reservationHoldDays,
    blockLoanOnOverdue: policy.blockLoanOnOverdue,
    updatedAt: policy.updatedAt.toISOString(),
  };
}

export function serializeAuditLog(
  log: AuditLog & { actor: Pick<User, 'fullName' | 'role'> | null },
): AuditLogItem {
  return {
    id: log.id,
    actorId: log.actorId,
    actorName: log.actor ? log.actor.fullName : null,
    actorRole: log.actor ? (log.actor.role as UserRole) : null,
    action: log.action as AuditAction,
    targetType: log.targetType,
    targetId: log.targetId,
    metadataJson: log.metadataJson,
    createdAt: log.createdAt.toISOString(),
  };
}
