import { z } from 'zod';
import {
  GoalCategory,
  GoalFrequency,
  GoalPriority,
  GoalStatus,
  GoalType,
} from '../../../generated/prisma/client.js';

const emptyStringToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const emptyStringToNull = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? null : value;

const booleanQueryField = z.preprocess((value) => {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return emptyStringToUndefined(value);
}, z.boolean().optional());

export const uuidParamSchema = z
  .string()
  .uuid('Parameter id must be a valid UUID');

/**
 * Schema for creating a new Goal from the Create New Goal modal or API.
 * Ownership (`userId`) is always set from the authenticated JWT (`user.sub`).
 */
export const createGoalSchema = z.strictObject({
  title: z
    .string()
    .trim()
    .min(1, 'Goal title is required')
    .max(200, 'Goal title must not exceed 200 characters'),
  description: z.preprocess(
    emptyStringToNull,
    z.string().trim().max(2000, 'Description must not exceed 2000 characters').nullable().optional(),
  ),
  clientTarget: z.number().int().min(0).max(10000).optional(),
  frequency: z.nativeEnum(GoalFrequency).optional(),
  priority: z.nativeEnum(GoalPriority).optional(),
  type: z.nativeEnum(GoalType).optional(),
  category: z.nativeEnum(GoalCategory).optional(),
  customCategory: z.preprocess(
    emptyStringToNull,
    z.string().trim().max(100).nullable().optional(),
  ),
  status: z.nativeEnum(GoalStatus).optional(),
  targetDate: z.preprocess(
    emptyStringToNull,
    z.coerce.date().nullable().optional(),
  ),
  progressPercentage: z.number().int().min(0).max(100).optional(),
  isPublic: z.boolean().optional(),
  alignedToVision: z.boolean().optional(),
});

export type CreateGoalInput = z.infer<typeof createGoalSchema>;

/**
 * Schema for partially updating an existing Goal.
 */
export const updateGoalSchema = z
  .strictObject({
    title: z
      .string()
      .trim()
      .min(1, 'Goal title cannot be empty')
      .max(200, 'Goal title must not exceed 200 characters')
      .optional(),
    description: z.preprocess(
      emptyStringToNull,
      z.string().trim().max(2000, 'Description must not exceed 2000 characters').nullable().optional(),
    ),
    clientTarget: z.number().int().min(0).max(10000).optional(),
    frequency: z.nativeEnum(GoalFrequency).optional(),
    priority: z.nativeEnum(GoalPriority).optional(),
    type: z.nativeEnum(GoalType).optional(),
    category: z.nativeEnum(GoalCategory).optional(),
    customCategory: z.preprocess(
      emptyStringToNull,
      z.string().trim().max(100).nullable().optional(),
    ),
    status: z.nativeEnum(GoalStatus).optional(),
    targetDate: z.preprocess(
      emptyStringToNull,
      z.coerce.date().nullable().optional(),
    ),
    progressPercentage: z.number().int().min(0).max(100).optional(),
    isPublic: z.boolean().optional(),
    alignedToVision: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });

export type UpdateGoalInput = z.infer<typeof updateGoalSchema>;

/**
 * Schema for updating only a Goal's workflow status.
 */
export const updateGoalStatusSchema = z.strictObject({
  status: z.nativeEnum(GoalStatus),
});

export type UpdateGoalStatusInput = z.infer<typeof updateGoalStatusSchema>;

/**
 * Schema for the Goal Details Break timer (`increment`, `set`, or `reset`).
 */
export const updateGoalBreakTimeSchema = z
  .strictObject({
    mode: z.enum(['increment', 'set', 'reset']).default('increment'),
    seconds: z.number().int().min(0).max(86400 * 30).optional(),
  })
  .refine((data) => data.mode === 'reset' || data.seconds !== undefined, {
    message: 'seconds is required unless mode is "reset"',
    path: ['seconds'],
  });

export type UpdateGoalBreakTimeInput = z.infer<
  typeof updateGoalBreakTimeSchema
>;

/**
 * Schema for filtering the Mission dashboard summary by optional frequency.
 */
export const goalSummaryQuerySchema = z.object({
  frequency: z.preprocess(
    emptyStringToUndefined,
    z.nativeEnum(GoalFrequency).optional(),
  ),
});

export type GoalSummaryQueryInput = z.infer<typeof goalSummaryQuerySchema>;

/**
 * Schema for listing Goals with pagination, searchTerm, frequency, priority,
 * category, type, status, and date filters.
 */
export const queryGoalSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  searchTerm: z.preprocess(
    emptyStringToUndefined,
    z.string().trim().min(1).max(120).optional(),
  ),
  frequency: z.preprocess(
    emptyStringToUndefined,
    z.nativeEnum(GoalFrequency).optional(),
  ),
  priority: z.preprocess(
    emptyStringToUndefined,
    z.nativeEnum(GoalPriority).optional(),
  ),
  category: z.preprocess(
    emptyStringToUndefined,
    z.nativeEnum(GoalCategory).optional(),
  ),
  type: z.preprocess(
    emptyStringToUndefined,
    z.nativeEnum(GoalType).optional(),
  ),
  status: z.preprocess(
    emptyStringToUndefined,
    z.nativeEnum(GoalStatus).optional(),
  ),
  isPublic: booleanQueryField,
  alignedToVision: booleanQueryField,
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
      'frequency',
      'priority',
      'category',
      'status',
      'clientTarget',
      'progressPercentage',
      'breakTimeSeconds',
      'targetDate',
      'createdAt',
      'updatedAt',
    ])
    .default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export type QueryGoalInput = z.infer<typeof queryGoalSchema>;

/**
 * Schema for adding a milestone to a Goal.
 */
export const createGoalMilestoneSchema = z.strictObject({
  title: z
    .string()
    .trim()
    .min(1, 'Milestone title is required')
    .max(200, 'Milestone title must not exceed 200 characters'),
  dueDate: z.preprocess(
    emptyStringToNull,
    z.coerce.date().nullable().optional(),
  ),
  sortOrder: z.number().int().min(0).max(10000).optional(),
  isCompleted: z.boolean().optional(),
});

export type CreateGoalMilestoneInput = z.infer<
  typeof createGoalMilestoneSchema
>;

/**
 * Schema for updating an existing GoalMilestone.
 */
export const updateGoalMilestoneSchema = z
  .strictObject({
    title: z
      .string()
      .trim()
      .min(1, 'Milestone title cannot be empty')
      .max(200, 'Milestone title must not exceed 200 characters')
      .optional(),
    dueDate: z.preprocess(
      emptyStringToNull,
      z.coerce.date().nullable().optional(),
    ),
    sortOrder: z.number().int().min(0).max(10000).optional(),
    isCompleted: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });

export type UpdateGoalMilestoneInput = z.infer<
  typeof updateGoalMilestoneSchema
>;
