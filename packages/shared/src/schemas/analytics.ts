import { z } from 'zod';
import { IdSchema } from './common.js';

export const AnalyticsKpisSchema = z.object({
  totalBooks: z.number().int().nonnegative(),
  totalCopies: z.number().int().nonnegative(),
  availableCopies: z.number().int().nonnegative(),
  checkedOutCopies: z.number().int().nonnegative(),
  reservedHoldCopies: z.number().int().nonnegative(),
  utilizationRate: z.number().min(0).max(100),
  activeLoans: z.number().int().nonnegative(),
  overdueLoans: z.number().int().nonnegative(),
  overdueRate: z.number().min(0).max(100),
  activeReservations: z.number().int().nonnegative(),
  readyForPickupCount: z.number().int().nonnegative(),
  totalMembers: z.number().int().nonnegative(),
  unpaidFinesCents: z.number().int().nonnegative(),
  collectedFinesCents: z.number().int().nonnegative(),
});
export type AnalyticsKpis = z.infer<typeof AnalyticsKpisSchema>;

export const CirculationTrendPointSchema = z.object({
  date: z.string(), // YYYY-MM-DD
  checkouts: z.number().int().nonnegative(),
  returns: z.number().int().nonnegative(),
});
export type CirculationTrendPoint = z.infer<typeof CirculationTrendPointSchema>;

export const CategoryDistributionItemSchema = z.object({
  categoryId: IdSchema,
  categoryName: z.string(),
  categoryCode: z.string(),
  bookCount: z.number().int().nonnegative(),
  copyCount: z.number().int().nonnegative(),
  activeLoanCount: z.number().int().nonnegative(),
});
export type CategoryDistributionItem = z.infer<typeof CategoryDistributionItemSchema>;

export const TopBookItemSchema = z.object({
  bookId: IdSchema,
  title: z.string(),
  author: z.string(),
  isbn: z.string(),
  categoryName: z.string(),
  loanCount: z.number().int().nonnegative(),
  availableCopies: z.number().int().nonnegative(),
  totalCopies: z.number().int().nonnegative(),
});
export type TopBookItem = z.infer<typeof TopBookItemSchema>;

export const AnalyticsOverviewSchema = z.object({
  kpis: AnalyticsKpisSchema,
  circulationTrend: z.array(CirculationTrendPointSchema),
  categoryDistribution: z.array(CategoryDistributionItemSchema),
  topBooks: z.array(TopBookItemSchema),
});
export type AnalyticsOverview = z.infer<typeof AnalyticsOverviewSchema>;
