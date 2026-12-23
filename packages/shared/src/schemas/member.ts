import { z } from 'zod';
import { UserRoleSchema, UserStatusSchema } from '../enums.js';
import { UserSummarySchema } from './auth.js';
import { LoanDetailSchema, MemberEligibilitySchema } from './circulation.js';
import { createPaginatedResponseSchema, PaginationQuerySchema } from './common.js';
import { FineDetailSchema } from './fine.js';
import { ReservationDetailSchema } from './reservation.js';

export const MemberListQuerySchema = PaginationQuerySchema.extend({
  q: z.string().trim().max(200).optional(),
  role: UserRoleSchema.optional(),
  status: UserStatusSchema.optional(),
});
export type MemberListQuery = z.infer<typeof MemberListQuerySchema>;

export const MemberListItemSchema = UserSummarySchema.extend({
  activeLoanCount: z.number().int().nonnegative(),
  overdueLoanCount: z.number().int().nonnegative(),
  unpaidFineCents: z.number().int().nonnegative(),
  activeReservationCount: z.number().int().nonnegative(),
});
export type MemberListItem = z.infer<typeof MemberListItemSchema>;

export const MemberListResponseSchema = createPaginatedResponseSchema(MemberListItemSchema);
export type MemberListResponse = z.infer<typeof MemberListResponseSchema>;

export const MemberDetailSchema = MemberListItemSchema.extend({
  eligibility: MemberEligibilitySchema,
  recentLoans: z.array(LoanDetailSchema),
  activeReservations: z.array(ReservationDetailSchema),
  unpaidFines: z.array(FineDetailSchema),
});
export type MemberDetail = z.infer<typeof MemberDetailSchema>;

export const UpdateMemberStatusRequestSchema = z.object({
  status: UserStatusSchema,
  reason: z.string().trim().max(500).optional(),
});
export type UpdateMemberStatusRequest = z.infer<typeof UpdateMemberStatusRequestSchema>;

export const UpdateMemberStatusResponseSchema = z.object({
  user: UserSummarySchema,
});
export type UpdateMemberStatusResponse = z.infer<typeof UpdateMemberStatusResponseSchema>;

export const CreateStaffUserRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(8, 'Password must be at least 8 characters').max(72),
  fullName: z.string().trim().min(2).max(100),
  role: z.enum(['LIBRARIAN', 'ADMIN']),
});
export type CreateStaffUserRequest = z.infer<typeof CreateStaffUserRequestSchema>;

export const CreateStaffUserResponseSchema = z.object({
  user: UserSummarySchema,
});
export type CreateStaffUserResponse = z.infer<typeof CreateStaffUserResponseSchema>;
