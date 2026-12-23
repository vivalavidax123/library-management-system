import { z } from 'zod';
import { CopyConditionSchema, CopyStatusSchema, ReservationStatusSchema } from '../enums.js';
import {
  createPaginatedResponseSchema,
  IdSchema,
  IsoDateTimeSchema,
  PaginationQuerySchema,
  QueryBooleanSchema,
} from './common.js';

export const BOOK_SORT_OPTIONS = [
  'newest',
  'title_asc',
  'title_desc',
  'popular',
  'year_desc',
] as const;
export const BookSortSchema = z.enum(BOOK_SORT_OPTIONS);
export type BookSort = z.infer<typeof BookSortSchema>;

export const BookListQuerySchema = PaginationQuerySchema.extend({
  q: z.string().trim().max(200).optional(),
  categoryId: IdSchema.optional(),
  availableOnly: QueryBooleanSchema.optional(),
  sort: BookSortSchema.default('newest'),
});
export type BookListQuery = z.infer<typeof BookListQuerySchema>;

export const BookCopySummarySchema = z.object({
  id: IdSchema,
  bookId: IdSchema,
  barcode: z.string().min(1),
  status: CopyStatusSchema,
  condition: CopyConditionSchema,
  version: z.number().int().positive(),
  acquiredAt: IsoDateTimeSchema,
});
export type BookCopySummary = z.infer<typeof BookCopySummarySchema>;

const hexColorRegex = /^#[0-9A-Fa-f]{6}$/;

export const SafeHttpUrlSchema = z
  .string()
  .url()
  .refine((url) => /^https?:\/\//i.test(url), {
    message: 'URL must use http or https protocol',
  });

export const BookListItemSchema = z.object({
  id: IdSchema,
  isbn: z.string(),
  title: z.string(),
  author: z.string(),
  publisher: z.string(),
  publishYear: z.number().int(),
  language: z.string(),
  callNumber: z.string(),
  categoryId: IdSchema,
  categoryName: z.string(),
  categoryCode: z.string(),
  coverUrl: SafeHttpUrlSchema.nullable(),
  coverColor: z.string(),
  summary: z.string(),
  locationShelf: z.string(),
  createdAt: IsoDateTimeSchema,
  totalCopies: z.number().int().nonnegative(),
  availableCopies: z.number().int().nonnegative(),
  activeReservationCount: z.number().int().nonnegative(),
  activeLoanCount: z.number().int().nonnegative(),
});
export type BookListItem = z.infer<typeof BookListItemSchema>;

export const BookUserContextSchema = z.object({
  isFavorited: z.boolean(),
  activeLoanId: IdSchema.nullable(),
  activeReservationId: IdSchema.nullable(),
  reservationStatus: ReservationStatusSchema.nullable(),
  queuePosition: z.number().int().positive().nullable(),
});
export type BookUserContext = z.infer<typeof BookUserContextSchema>;

export const BookDetailSchema = BookListItemSchema.extend({
  copies: z.array(BookCopySummarySchema),
  userContext: BookUserContextSchema.optional(),
});
export type BookDetail = z.infer<typeof BookDetailSchema>;

export const BookListResponseSchema = createPaginatedResponseSchema(BookListItemSchema);
export type BookListResponse = z.infer<typeof BookListResponseSchema>;

export const CreateBookRequestSchema = z.object({
  isbn: z
    .string()
    .trim()
    .regex(/^[0-9-]{10,20}$/, 'ISBN must be 10-20 digits/hyphens'),
  title: z.string().trim().min(1).max(300),
  author: z.string().trim().min(1).max(200),
  publisher: z.string().trim().min(1).max(200),
  publishYear: z.number().int().min(1400).max(2100),
  language: z.string().trim().min(1).max(50).default('English'),
  callNumber: z.string().trim().min(1).max(50),
  categoryId: IdSchema,
  coverUrl: SafeHttpUrlSchema.nullable().optional(),
  coverColor: z.string().regex(hexColorRegex, 'Must be a valid hex color').default('#1B4332'),
  summary: z.string().trim().min(1).max(4000),
  locationShelf: z.string().trim().min(1).max(100),
  initialCopyCount: z.number().int().min(0).max(50).default(0),
});
export type CreateBookRequest = z.infer<typeof CreateBookRequestSchema>;

export const UpdateBookRequestSchema = CreateBookRequestSchema.omit({
  initialCopyCount: true,
}).partial();
export type UpdateBookRequest = z.infer<typeof UpdateBookRequestSchema>;

export const DeleteBookResponseSchema = z.object({
  deleted: z.literal(true),
  id: IdSchema,
});
export type DeleteBookResponse = z.infer<typeof DeleteBookResponseSchema>;
