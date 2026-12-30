import { z } from 'zod';
import { MeetingStatus, MeetingType } from '../../../generated/prisma/client.js';

const emptyStringToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const emptyStringToNull = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? null : value;

export const uuidParamSchema = z
  .string()
  .uuid('Parameter id must be a valid UUID');

/**
 * Schema for logging a new meeting tied to an owned Client record.
 */
export const createMeetingSchema = z.strictObject({
  clientId: z.string().uuid('clientId must be a valid UUID'),
  title: z
    .string()
    .trim()
    .min(1, 'Meeting title is required')
    .max(200, 'Meeting title must not exceed 200 characters'),
  scheduledAt: z.coerce.date(),
  durationMinutes: z.number().int().min(1).max(1440).optional(),
  type: z.nativeEnum(MeetingType).optional(),
  status: z.nativeEnum(MeetingStatus).optional(),
  agenda: z.preprocess(
    emptyStringToNull,
    z.string().trim().max(2000).nullable().optional(),
  ),
  outcome: z.preprocess(
    emptyStringToNull,
    z.string().trim().max(2000).nullable().optional(),
  ),
  actionItems: z.array(z.string().trim().min(1).max(300)).max(30).optional(),
  followUpNotes: z.preprocess(
    emptyStringToNull,
    z.string().trim().max(2000).nullable().optional(),
  ),
  reminderSent: z.boolean().optional(),
});

export type CreateMeetingInput = z.infer<typeof createMeetingSchema>;

/**
 * Schema for partially updating an existing meeting.
 */
export const updateMeetingSchema = z
  .strictObject({
    clientId: z.string().uuid('clientId must be a valid UUID').optional(),
    title: z
      .string()
      .trim()
      .min(1, 'Meeting title cannot be empty')
      .max(200, 'Meeting title must not exceed 200 characters')
      .optional(),
    scheduledAt: z.coerce.date().optional(),
    durationMinutes: z.number().int().min(1).max(1440).optional(),
    type: z.nativeEnum(MeetingType).optional(),
    status: z.nativeEnum(MeetingStatus).optional(),
    agenda: z.preprocess(
      emptyStringToNull,
      z.string().trim().max(2000).nullable().optional(),
    ),
    outcome: z.preprocess(
      emptyStringToNull,
      z.string().trim().max(2000).nullable().optional(),
    ),
    actionItems: z.array(z.string().trim().min(1).max(300)).max(30).optional(),
    followUpNotes: z.preprocess(
      emptyStringToNull,
      z.string().trim().max(2000).nullable().optional(),
    ),
    reminderSent: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });

export type UpdateMeetingInput = z.infer<typeof updateMeetingSchema>;

/**
 * Schema for updating meeting status and optionally capturing outcome notes.
 */
export const updateMeetingStatusSchema = z.strictObject({
  status: z.nativeEnum(MeetingStatus),
  outcome: z.preprocess(
    emptyStringToNull,
    z.string().trim().max(2000).nullable().optional(),
  ),
  followUpNotes: z.preprocess(
    emptyStringToNull,
    z.string().trim().max(2000).nullable().optional(),
  ),
  actionItems: z.array(z.string().trim().min(1).max(300)).max(30).optional(),
});

export type UpdateMeetingStatusInput = z.infer<
  typeof updateMeetingStatusSchema
>;

/**
 * Schema for listing meetings with pagination, searchTerm, client/status/type filters,
 * and scheduled date bounds.
 */
export const queryMeetingSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  searchTerm: z.preprocess(
    emptyStringToUndefined,
    z.string().trim().min(1).max(120).optional(),
  ),
  clientId: z.preprocess(
    emptyStringToUndefined,
    z.string().uuid('clientId must be a valid UUID').optional(),
  ),
  type: z.preprocess(
    emptyStringToUndefined,
    z.nativeEnum(MeetingType).optional(),
  ),
  status: z.preprocess(
    emptyStringToUndefined,
    z.nativeEnum(MeetingStatus).optional(),
  ),
  scheduledFrom: z.preprocess(
    emptyStringToUndefined,
    z.coerce.date().optional(),
  ),
  scheduledTo: z.preprocess(
    emptyStringToUndefined,
    z.coerce.date().optional(),
  ),
  createdAt: z.preprocess(
    emptyStringToUndefined,
    z
      .string()
      .regex(
        /^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/,
        'createdAt must be in YYYY-MM or YYYY-MM-DD format',
      )
      .optional(),
  ),
  sortBy: z
    .enum([
      'id',
      'title',
      'scheduledAt',
      'durationMinutes',
      'type',
      'status',
      'createdAt',
      'updatedAt',
    ])
    .default('scheduledAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export type QueryMeetingInput = z.infer<typeof queryMeetingSchema>;
