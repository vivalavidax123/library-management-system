import type { EligibilityCheckItem, MemberEligibility } from '@lms/shared';
import type { LibraryPolicy as PrismaLibraryPolicy, User } from '@prisma/client';
import { AppError } from '../lib/errors.js';
import type { PrismaDbClient } from '../lib/prisma.js';

export type EligibilityUser = Pick<User, 'id' | 'status'>;

export interface EligibilitySnapshot {
  eligibility: MemberEligibility;
  hasDuplicateBookLoan: boolean;
}

/**
 * Evaluates all 5 checkout eligibility rules (4 general + optional duplicate book check).
 * Used both read-only in GET /api/v1/members/:id and atomically inside checkout/fulfill tx.
 */
export async function evaluateBorrowerEligibility(
  client: PrismaDbClient,
  user: EligibilityUser,
  policy: PrismaLibraryPolicy,
  bookId?: string,
  now: Date = new Date(),
): Promise<EligibilitySnapshot> {
  const [activeLoans, unpaidFineAgg] = await Promise.all([
    client.loan.findMany({
      where: {
        userId: user.id,
        status: { in: ['ACTIVE', 'OVERDUE'] },
      },
      select: {
        id: true,
        status: true,
        dueAt: true,
        copy: {
          select: { bookId: true },
        },
      },
    }),
    client.fine.aggregate({
      where: {
        userId: user.id,
        status: 'UNPAID',
      },
      _sum: { amountCents: true },
    }),
  ]);

  const activeLoanCount = activeLoans.length;
  const overdueLoanCount = activeLoans.filter(
    (loan) => loan.status === 'OVERDUE' || loan.dueAt.getTime() < now.getTime(),
  ).length;
  const unpaidFineCents = unpaidFineAgg._sum.amountCents ?? 0;
  const hasDuplicateBookLoan = bookId
    ? activeLoans.some((loan) => loan.copy.bookId === bookId)
    : false;

  const accountActive = user.status === 'ACTIVE';
  const underLoanLimit = activeLoanCount < policy.maxConcurrentLoans;
  const withinFineLimit = unpaidFineCents <= policy.maxUnpaidFineCents;
  const noBlockingOverdues = !policy.blockLoanOnOverdue || overdueLoanCount === 0;

  const checks: EligibilityCheckItem[] = [
    {
      rule: 'ACCOUNT_STATUS',
      passed: accountActive,
      message: accountActive
        ? 'Account status is active'
        : `Account is currently ${user.status.toLowerCase()}`,
    },
    {
      rule: 'MAX_CONCURRENT_LOANS',
      passed: underLoanLimit,
      message: underLoanLimit
        ? `${activeLoanCount} of ${policy.maxConcurrentLoans} concurrent loans used`
        : `Maximum concurrent loan limit (${policy.maxConcurrentLoans}) reached`,
    },
    {
      rule: 'UNPAID_FINE_LIMIT',
      passed: withinFineLimit,
      message: withinFineLimit
        ? `Unpaid fines ($${(unpaidFineCents / 100).toFixed(2)}) within $${(policy.maxUnpaidFineCents / 100).toFixed(2)} threshold`
        : `Unpaid fines ($${(unpaidFineCents / 100).toFixed(2)}) exceed the $${(policy.maxUnpaidFineCents / 100).toFixed(2)} limit`,
    },
    {
      rule: 'OVERDUE_LOANS',
      passed: noBlockingOverdues,
      message: noBlockingOverdues
        ? overdueLoanCount === 0
          ? 'No overdue loans'
          : `${overdueLoanCount} overdue loan(s), borrowing allowed by policy`
        : `Account has ${overdueLoanCount} overdue loan(s) blocking new checkouts`,
    },
  ];

  if (bookId !== undefined) {
    checks.push({
      rule: 'NO_DUPLICATE_BOOK_LOAN',
      passed: !hasDuplicateBookLoan,
      message: hasDuplicateBookLoan
        ? 'Member already has an active loan for this book'
        : 'No duplicate active loan for this book',
    });
  }

  const eligible = checks.every((c) => c.passed);

  return {
    eligibility: {
      eligible,
      checks,
      activeLoanCount,
      maxConcurrentLoans: policy.maxConcurrentLoans,
      unpaidFineCents,
      maxUnpaidFineCents: policy.maxUnpaidFineCents,
      overdueLoanCount,
    },
    hasDuplicateBookLoan,
  };
}

/**
 * Atomically enforces all 5 checkout eligibility rules in canonical spec order.
 * Throws exact 403/409 AppError codes on failure.
 */
export async function assertBorrowerEligible(
  client: PrismaDbClient,
  user: EligibilityUser,
  policy: PrismaLibraryPolicy,
  bookId: string,
  now: Date = new Date(),
): Promise<void> {
  if (user.status === 'SUSPENDED') {
    throw AppError.forbidden(
      'ACCOUNT_SUSPENDED',
      'Borrower account is suspended and cannot check out books',
    );
  }
  if (user.status === 'FROZEN') {
    throw AppError.forbidden(
      'ACCOUNT_FROZEN',
      'Borrower account is frozen and cannot check out books',
    );
  }

  const { eligibility, hasDuplicateBookLoan } = await evaluateBorrowerEligibility(
    client,
    user,
    policy,
    bookId,
    now,
  );

  if (eligibility.activeLoanCount >= policy.maxConcurrentLoans) {
    throw AppError.conflict(
      'MAX_LOANS_REACHED',
      `Borrower has reached the maximum concurrent loan limit of ${policy.maxConcurrentLoans}`,
    );
  }

  if (eligibility.unpaidFineCents > policy.maxUnpaidFineCents) {
    throw AppError.conflict(
      'UNPAID_FINES_EXCEEDED',
      `Unpaid fines ($${(eligibility.unpaidFineCents / 100).toFixed(2)}) exceed the maximum allowed ($${(policy.maxUnpaidFineCents / 100).toFixed(2)})`,
    );
  }

  if (policy.blockLoanOnOverdue && eligibility.overdueLoanCount > 0) {
    throw AppError.conflict(
      'OVERDUE_LOANS_EXIST',
      'Borrower has overdue loans that must be returned before checking out new books',
    );
  }

  if (hasDuplicateBookLoan) {
    throw AppError.conflict(
      'DUPLICATE_BOOK_LOAN',
      'Borrower already has an active loan for another copy of this book',
    );
  }
}
