import type {
  CheckoutRequest,
  CheckoutResponse,
  RenewResponse,
  ReportLostRequest,
  ReportLostResponse,
  ReturnRequest,
  ReturnResponse,
} from '@lms/shared';
import type { BookCopy, PrismaClient } from '@prisma/client';
import { addDays, computeOverdueDays } from '../lib/dates.js';
import { AppError } from '../lib/errors.js';
import {
  serializeCopySummary,
  serializeFineSummary,
  serializeLoanDetail,
} from '../lib/serializers.js';
import type { AuthenticatedUser } from '../plugins/auth.js';
import { recordAudit } from './audit.service.js';
import { assertBorrowerEligible } from './eligibility.service.js';
import { allocateHoldOrRelease } from './hold-allocator.service.js';
import { createNotification } from './notification.service.js';
import { getPolicy } from './policy.service.js';
import { sweepExpiredAndOverdue } from './sweep.service.js';

const LOAN_INCLUDE = {
  copy: {
    include: {
      book: {
        select: {
          id: true,
          title: true,
          author: true,
          isbn: true,
          callNumber: true,
          coverColor: true,
        },
      },
    },
  },
  user: {
    select: {
      id: true,
      fullName: true,
      email: true,
      cardNumber: true,
    },
  },
} as const;

export async function checkoutBook(
  prisma: PrismaClient,
  actor: AuthenticatedUser,
  input: CheckoutRequest,
): Promise<CheckoutResponse> {
  // Enforce RBAC on memberCardNumber before touching DB
  if (input.memberCardNumber && actor.role === 'MEMBER' && input.memberCardNumber !== actor.cardNumber) {
    throw AppError.forbidden(
      'FORBIDDEN',
      'Members may only check out books using their own library card',
    );
  }

  // Lightweight lazy sweep (0 writes when nothing expired)
  await sweepExpiredAndOverdue(prisma);

  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const borrower = input.memberCardNumber
      ? await tx.user.findUnique({ where: { cardNumber: input.memberCardNumber } })
      : await tx.user.findUnique({ where: { id: actor.id } });

    if (!borrower) {
      throw AppError.notFound('Member account not found for the supplied card number');
    }

    const policy = await getPolicy(tx);

    let targetCopy: BookCopy | null = null;
    let targetBookId: string;
    let targetBookTitle: string;

    if (input.barcode) {
      const copyWithBook = await tx.bookCopy.findUnique({
        where: { barcode: input.barcode },
        include: { book: { select: { id: true, title: true } } },
      });

      if (!copyWithBook) {
        throw AppError.notFound(`Physical copy with barcode "${input.barcode}" not found`);
      }

      if (input.bookId && copyWithBook.bookId !== input.bookId) {
        throw AppError.badRequest(
          'VALIDATION_ERROR',
          'Supplied barcode does not belong to the specified bookId',
        );
      }

      targetBookId = copyWithBook.bookId;
      targetBookTitle = copyWithBook.book.title;

      await assertBorrowerEligible(tx, borrower, policy, targetBookId, now);

      if (copyWithBook.status !== 'AVAILABLE') {
        throw AppError.conflict(
          'COPY_NOT_AVAILABLE',
          `Copy "${input.barcode}" is currently ${copyWithBook.status} and not available for checkout`,
        );
      }

      targetCopy = copyWithBook;
    } else {
      const book = await tx.book.findUnique({
        where: { id: input.bookId! },
        select: { id: true, title: true },
      });

      if (!book) {
        throw AppError.notFound('Book not found');
      }

      targetBookId = book.id;
      targetBookTitle = book.title;

      await assertBorrowerEligible(tx, borrower, policy, targetBookId, now);

      const availableCopy = await tx.bookCopy.findFirst({
        where: {
          bookId: book.id,
          status: 'AVAILABLE',
        },
        orderBy: { barcode: 'asc' },
      });

      if (!availableCopy) {
        throw AppError.conflict(
          'COPY_NOT_AVAILABLE',
          'No available copies of this book are currently on the shelf',
        );
      }

      targetCopy = availableCopy;
    }

    // Guarded OCC update on BookCopy
    const updated = await tx.bookCopy.updateMany({
      where: {
        id: targetCopy.id,
        status: 'AVAILABLE',
        version: targetCopy.version,
      },
      data: {
        status: 'CHECKED_OUT',
        version: { increment: 1 },
      },
    });

    if (updated.count !== 1) {
      throw AppError.conflict(
        'COPY_NOT_AVAILABLE',
        'This copy was checked out concurrently by another reader',
      );
    }

    const dueAt = addDays(now, policy.loanPeriodDays);
    const createdLoan = await tx.loan.create({
      data: {
        userId: borrower.id,
        copyId: targetCopy.id,
        status: 'ACTIVE',
        borrowedAt: now,
        dueAt,
        renewalCount: 0,
        processedById: actor.role !== 'MEMBER' ? actor.id : null,
      },
      include: LOAN_INCLUDE,
    });

    const updatedCopy = await tx.bookCopy.findUniqueOrThrow({
      where: { id: targetCopy.id },
    });

    await createNotification(tx, {
      userId: borrower.id,
      type: 'LOAN_CREATED',
      title: `Loan Confirmed: ${targetBookTitle}`,
      content: `Copy ${updatedCopy.barcode} has been checked out to card ${borrower.cardNumber}. Due date: ${dueAt.toISOString().slice(0, 10)}.`,
    });

    await recordAudit(tx, {
      actorId: actor.id,
      action: 'LOAN_CHECKOUT',
      targetType: 'Loan',
      targetId: createdLoan.id,
      metadata: {
        memberCardNumber: borrower.cardNumber,
        borrowerId: borrower.id,
        barcode: updatedCopy.barcode,
        bookId: targetBookId,
      },
    });

    const queuedCount = await tx.reservation.count({
      where: { bookId: targetBookId, status: 'QUEUED' },
    });
    const queuedSet = queuedCount > 0 ? new Set([targetBookId]) : new Set<string>();

    return {
      loan: serializeLoanDetail(createdLoan, policy.maxRenewals, queuedSet, now),
      copy: serializeCopySummary(updatedCopy),
    };
  });
}

export async function returnBook(
  prisma: PrismaClient,
  actor: AuthenticatedUser,
  input: ReturnRequest,
): Promise<ReturnResponse> {
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    let loanRecord;

    if (input.loanId) {
      loanRecord = await tx.loan.findUnique({
        where: { id: input.loanId },
        include: {
          copy: { include: { book: true } },
          user: true,
        },
      });

      if (!loanRecord) {
        throw AppError.notFound('Loan record not found');
      }

      if (loanRecord.status === 'RETURNED') {
        throw AppError.conflict('LOAN_ALREADY_RETURNED', 'This loan has already been returned');
      }
      if (loanRecord.status !== 'ACTIVE' && loanRecord.status !== 'OVERDUE') {
        throw AppError.conflict(
          'LOAN_NOT_ACTIVE',
          `Loan is in status ${loanRecord.status} and cannot be returned`,
        );
      }
    } else {
      const copy = await tx.bookCopy.findUnique({
        where: { barcode: input.barcode! },
        include: { book: true },
      });

      if (!copy) {
        throw AppError.notFound(`Physical copy with barcode "${input.barcode}" not found`);
      }

      loanRecord = await tx.loan.findFirst({
        where: {
          copyId: copy.id,
          status: { in: ['ACTIVE', 'OVERDUE'] },
        },
        include: {
          copy: { include: { book: true } },
          user: true,
        },
        orderBy: { borrowedAt: 'desc' },
      });

      if (!loanRecord) {
        const recentReturned = await tx.loan.findFirst({
          where: { copyId: copy.id, status: 'RETURNED' },
          orderBy: { returnedAt: 'desc' },
        });
        if (recentReturned) {
          throw AppError.conflict(
            'LOAN_ALREADY_RETURNED',
            `Copy "${input.barcode}" has already been returned`,
          );
        }
        throw AppError.conflict(
          'LOAN_NOT_ACTIVE',
          `Copy "${input.barcode}" does not have an active loan`,
        );
      }
    }

    // 1. Guarded Loan transition ACTIVE/OVERDUE -> RETURNED
    const loanUpdate = await tx.loan.updateMany({
      where: {
        id: loanRecord.id,
        status: { in: ['ACTIVE', 'OVERDUE'] },
      },
      data: {
        status: 'RETURNED',
        returnedAt: now,
      },
    });

    if (loanUpdate.count !== 1) {
      throw AppError.conflict(
        'LOAN_ALREADY_RETURNED',
        'Loan was already returned or closed concurrently',
      );
    }

    const policy = await getPolicy(tx);

    // 2. Overdue fine calculation
    let createdFine = null;
    const overdueDays = computeOverdueDays(loanRecord.dueAt, now);
    const fineAmountCents = overdueDays * policy.dailyOverdueFineCents;

    if (fineAmountCents > 0) {
      createdFine = await tx.fine.create({
        data: {
          userId: loanRecord.userId,
          loanId: loanRecord.id,
          amountCents: fineAmountCents,
          reason: 'OVERDUE',
          status: 'UNPAID',
        },
      });

      await createNotification(tx, {
        userId: loanRecord.userId,
        type: 'FINE_ASSESSED',
        title: `Overdue Fine Assessed: $${(fineAmountCents / 100).toFixed(2)}`,
        content: `An overdue fine of $${(fineAmountCents / 100).toFixed(2)} (${overdueDays} day(s) late) was assessed for returning "${loanRecord.copy.book.title}" (${loanRecord.copy.barcode}).`,
      });
    }

    // 3. Canonical hold allocation / release (OCC-guarded)
    const allocation = await allocateHoldOrRelease(
      tx,
      loanRecord.copy,
      loanRecord.copy.bookId,
      policy,
      {
        nextCondition: input.condition,
        now,
      },
    );

    // 4. Audit log
    await recordAudit(tx, {
      actorId: actor.id,
      action: 'LOAN_RETURNED',
      targetType: 'Loan',
      targetId: loanRecord.id,
      metadata: {
        memberCardNumber: loanRecord.user.cardNumber,
        barcode: allocation.copy.barcode,
        bookId: loanRecord.copy.bookId,
        overdueDays,
        fineCents: fineAmountCents,
        resultingCopyStatus: allocation.copy.status,
        assignedReservationId: allocation.assignedReservation?.id ?? null,
      },
    });

    const refreshedLoan = await tx.loan.findUniqueOrThrow({
      where: { id: loanRecord.id },
      include: LOAN_INCLUDE,
    });

    return {
      loan: serializeLoanDetail(refreshedLoan, policy.maxRenewals, new Set<string>(), now),
      copy: serializeCopySummary(allocation.copy),
      fine: createdFine ? serializeFineSummary(createdFine) : null,
      assignedReservation: allocation.assignedReservation,
    };
  });
}

export async function renewLoan(
  prisma: PrismaClient,
  actor: AuthenticatedUser,
  loanId: string,
): Promise<RenewResponse> {
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const loan = await tx.loan.findUnique({
      where: { id: loanId },
      include: {
        ...LOAN_INCLUDE,
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            cardNumber: true,
            status: true,
          },
        },
      },
    });

    if (!loan) {
      throw AppError.notFound('Loan not found');
    }

    if (actor.role === 'MEMBER' && loan.userId !== actor.id) {
      throw AppError.forbidden('FORBIDDEN', 'You may only renew your own loans');
    }

    if (loan.user.status === 'SUSPENDED') {
      throw AppError.forbidden(
        'ACCOUNT_SUSPENDED',
        'Borrower account is suspended and cannot renew loans',
      );
    }
    if (loan.user.status === 'FROZEN') {
      throw AppError.forbidden(
        'ACCOUNT_FROZEN',
        'Borrower account is frozen and cannot renew loans',
      );
    }

    if (loan.status === 'OVERDUE' || (loan.status === 'ACTIVE' && now.getTime() > loan.dueAt.getTime())) {
      throw AppError.conflict(
        'RENEWAL_BLOCKED_OVERDUE',
        'Overdue loans cannot be renewed. Please return the book.',
      );
    }

    if (loan.status !== 'ACTIVE') {
      throw AppError.conflict(
        'LOAN_NOT_ACTIVE',
        `Loan is in status ${loan.status} and cannot be renewed`,
      );
    }

    const policy = await getPolicy(tx);

    if (loan.renewalCount >= policy.maxRenewals) {
      throw AppError.conflict(
        'MAX_RENEWALS_REACHED',
        `This loan has already reached the maximum of ${policy.maxRenewals} renewal(s)`,
      );
    }

    const queuedCount = await tx.reservation.count({
      where: {
        bookId: loan.copy.bookId,
        status: 'QUEUED',
      },
    });

    if (queuedCount > 0) {
      throw AppError.conflict(
        'RENEWAL_BLOCKED_RESERVATION',
        'Renewal is blocked because another reader is waiting in the reservation queue for this book',
      );
    }

    const newDueAt = addDays(loan.dueAt, policy.renewalPeriodDays);
    const updated = await tx.loan.updateMany({
      where: {
        id: loan.id,
        status: 'ACTIVE',
        renewalCount: loan.renewalCount,
      },
      data: {
        dueAt: newDueAt,
        renewalCount: { increment: 1 },
      },
    });

    if (updated.count !== 1) {
      throw AppError.conflict(
        'CONCURRENCY_CONFLICT',
        'Loan was modified concurrently. Please retry.',
      );
    }

    await recordAudit(tx, {
      actorId: actor.id,
      action: 'LOAN_RENEWED',
      targetType: 'Loan',
      targetId: loan.id,
      metadata: {
        previousDueAt: loan.dueAt.toISOString(),
        newDueAt: newDueAt.toISOString(),
        renewalCount: loan.renewalCount + 1,
      },
    });

    const refreshedLoan = await tx.loan.findUniqueOrThrow({
      where: { id: loan.id },
      include: LOAN_INCLUDE,
    });

    return {
      loan: serializeLoanDetail(refreshedLoan, policy.maxRenewals, new Set<string>(), now),
    };
  });
}

export async function reportLoanLost(
  prisma: PrismaClient,
  actor: AuthenticatedUser,
  loanId: string,
  input: ReportLostRequest,
): Promise<ReportLostResponse> {
  const now = new Date();
  const replacementFineCents = input.replacementFineCents ?? 5000;

  return prisma.$transaction(async (tx) => {
    const loan = await tx.loan.findUnique({
      where: { id: loanId },
      include: {
        copy: { include: { book: true } },
        user: true,
      },
    });

    if (!loan) {
      throw AppError.notFound('Loan not found');
    }

    if (loan.status !== 'ACTIVE' && loan.status !== 'OVERDUE') {
      throw AppError.conflict(
        'LOAN_NOT_ACTIVE',
        `Loan is in status ${loan.status} and cannot be reported lost`,
      );
    }

    const loanUpdate = await tx.loan.updateMany({
      where: {
        id: loan.id,
        status: { in: ['ACTIVE', 'OVERDUE'] },
      },
      data: {
        status: 'LOST',
      },
    });

    if (loanUpdate.count !== 1) {
      throw AppError.conflict('LOAN_NOT_ACTIVE', 'Loan status changed concurrently');
    }

    const copyUpdate = await tx.bookCopy.updateMany({
      where: {
        id: loan.copy.id,
        status: 'CHECKED_OUT',
        version: loan.copy.version,
      },
      data: {
        status: 'LOST',
        version: { increment: 1 },
      },
    });

    if (copyUpdate.count !== 1) {
      throw AppError.conflict(
        'CONCURRENCY_CONFLICT',
        'Physical copy status changed concurrently',
      );
    }

    const createdFine = await tx.fine.create({
      data: {
        userId: loan.userId,
        loanId: loan.id,
        amountCents: replacementFineCents,
        reason: 'LOST_BOOK',
        status: 'UNPAID',
      },
    });

    await createNotification(tx, {
      userId: loan.userId,
      type: 'FINE_ASSESSED',
      title: `Lost Book Replacement Fine: $${(replacementFineCents / 100).toFixed(2)}`,
      content: `Copy ${loan.copy.barcode} of "${loan.copy.book.title}" was marked lost and a replacement fine of $${(replacementFineCents / 100).toFixed(2)} was assessed.`,
    });

    await recordAudit(tx, {
      actorId: actor.id,
      action: 'LOAN_REPORTED_LOST',
      targetType: 'Loan',
      targetId: loan.id,
      metadata: {
        barcode: loan.copy.barcode,
        bookId: loan.copy.bookId,
        fineId: createdFine.id,
        replacementFineCents,
        ...(input.notes ? { notes: input.notes } : {}),
      },
    });

    const policy = await getPolicy(tx);
    const [refreshedLoan, updatedCopy] = await Promise.all([
      tx.loan.findUniqueOrThrow({ where: { id: loan.id }, include: LOAN_INCLUDE }),
      tx.bookCopy.findUniqueOrThrow({ where: { id: loan.copy.id } }),
    ]);

    return {
      loan: serializeLoanDetail(refreshedLoan, policy.maxRenewals, new Set<string>(), now),
      copy: serializeCopySummary(updatedCopy),
      fine: serializeFineSummary(createdFine),
    };
  });
}
