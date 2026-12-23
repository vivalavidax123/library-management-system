import { z } from 'zod';
import { BookListItemSchema } from './book.js';
import { IdSchema, IsoDateTimeSchema } from './common.js';

export const BookIdParamSchema = z.object({
  bookId: IdSchema,
});
export type BookIdParam = z.infer<typeof BookIdParamSchema>;

export const FavoriteItemSchema = z.object({
  id: IdSchema,
  userId: IdSchema,
  bookId: IdSchema,
  createdAt: IsoDateTimeSchema,
  book: BookListItemSchema,
});
export type FavoriteItem = z.infer<typeof FavoriteItemSchema>;

export const FavoriteListResponseSchema = z.object({
  items: z.array(FavoriteItemSchema),
});
export type FavoriteListResponse = z.infer<typeof FavoriteListResponseSchema>;

export const FavoriteMutationResponseSchema = z.object({
  bookId: IdSchema,
  isFavorited: z.boolean(),
});
export type FavoriteMutationResponse = z.infer<typeof FavoriteMutationResponseSchema>;
