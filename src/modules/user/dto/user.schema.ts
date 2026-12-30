import { z } from 'zod';
import {
  ApprovalStatus,
  Role,
  UserStatus,
} from '../../../generated/prisma/client.js';

export const uuidParamSchema = z
  .string()
  .uuid('Parameter id must be a valid UUID');

export const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  status: z.nativeEnum(UserStatus).optional(),
  approvalStatus: z.nativeEnum(ApprovalStatus).optional(),
  role: z.nativeEnum(Role).optional(),
});

export type ListUsersQueryInput = z.infer<typeof listUsersQuerySchema>;

export const listUnapprovedUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
});

export type ListUnapprovedUsersQueryInput = z.infer<
  typeof listUnapprovedUsersQuerySchema
>;

export const updateMyProfileSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100).optional(),
    bio: z.string().trim().max(500).nullable().optional(),
    industry: z.string().trim().max(100).nullable().optional(),
    businessType: z.string().trim().max(100).nullable().optional(),
    profession: z.string().trim().max(120).nullable().optional(),
    city: z.string().trim().max(100).nullable().optional(),
    fullAddress: z.string().trim().max(250).nullable().optional(),
    phone: z.string().trim().max(32).nullable().optional(),
    onboardingCompleted: z.boolean().optional(),
    fcmToken: z.string().trim().min(1).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one profile field to update',
  });

export type UpdateMyProfileInput = z.infer<typeof updateMyProfileSchema>;

export const updateUserByAdminSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100).optional(),
    email: z.string().trim().toLowerCase().email().optional(),
    bio: z.string().trim().max(500).nullable().optional(),
    industry: z.string().trim().max(100).nullable().optional(),
    businessType: z.string().trim().max(100).nullable().optional(),
    profession: z.string().trim().max(120).nullable().optional(),
    city: z.string().trim().max(100).nullable().optional(),
    fullAddress: z.string().trim().max(250).nullable().optional(),
    phone: z.string().trim().max(32).nullable().optional(),
    role: z.nativeEnum(Role).optional(),
    status: z.nativeEnum(UserStatus).optional(),
    approvalStatus: z.nativeEnum(ApprovalStatus).optional(),
    onboardingCompleted: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one user field to update',
  });

export type UpdateUserByAdminInput = z.infer<typeof updateUserByAdminSchema>;

export const updateUserStatusSchema = z.object({
  status: z.nativeEnum(UserStatus),
});

export type UpdateUserStatusInput = z.infer<typeof updateUserStatusSchema>;

export const updateUserApprovalSchema = z.object({
  approvalStatus: z.nativeEnum(ApprovalStatus),
});

export type UpdateUserApprovalInput = z.infer<typeof updateUserApprovalSchema>;

const safeImageUrl = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(
    (url) =>
      url.startsWith('https://') ||
      url.startsWith('http://') ||
      url.startsWith('/uploads/') ||
      url.startsWith('/images/'),
    {
      message: 'Image URL must be an http(s) URL or relative upload path',
    },
  );

export const updateProfileImgSchema = z
  .object({
    avatarUrl: safeImageUrl.nullable().optional(),
    coverImageUrl: safeImageUrl.nullable().optional(),
  })
  .refine(
    (data) =>
      data.avatarUrl !== undefined || data.coverImageUrl !== undefined,
    {
      message: 'Provide avatarUrl or coverImageUrl to update',
    },
  );

export type UpdateProfileImgInput = z.infer<typeof updateProfileImgSchema>;
