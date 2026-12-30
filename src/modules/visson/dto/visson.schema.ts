import { z } from 'zod';

const emptyStringToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const optionalTrimmedString = (min: number, max: number) =>
  z.preprocess(
    emptyStringToUndefined,
    z.string().trim().min(min).max(max).optional(),
  );

const isoDateField = z.preprocess(
  emptyStringToUndefined,
  z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'targetDate must be in YYYY-MM-DD format')
    .optional(),
);

const optionalYearField = z.preprocess(
  emptyStringToUndefined,
  z.coerce.number().int().min(2000).max(2100).optional(),
);

export const uuidParamSchema = z
  .string()
  .uuid('Parameter id must be a valid UUID');

export const createVisionBoardSchema = z
  .object({
    title: optionalTrimmedString(1, 150),
    description: optionalTrimmedString(1, 1000),
    targetYear: optionalYearField,
    targetDate: isoDateField,
  })
  .optional()
  .transform((value) => value ?? {});

export type CreateVisionBoardInput = z.infer<typeof createVisionBoardSchema>;

export const updateVisionBoardSchema = z
  .object({
    title: optionalTrimmedString(1, 150),
    description: z.preprocess(
      (value) => (value === '' ? null : value),
      z.string().trim().max(1000).nullable().optional(),
    ),
    targetYear: optionalYearField,
    targetDate: z.preprocess(
      (value) => (value === '' ? null : value),
      z
        .string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/, 'targetDate must be in YYYY-MM-DD format')
        .nullable()
        .optional(),
    ),
  })
  .optional()
  .transform((value) => value ?? {});

export type UpdateVisionBoardInput = z.infer<typeof updateVisionBoardSchema>;

export const listVisionBoardQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  searchTerm: optionalTrimmedString(1, 120),
  search: optionalTrimmedString(1, 120),
  sortBy: z
    .enum([
      'id',
      'userId',
      'title',
      'targetYear',
      'targetDate',
      'createdAt',
      'updatedAt',
    ])
    .default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  createdAt: z.preprocess(
    emptyStringToUndefined,
    z
      .string()
      .trim()
      .regex(
        /^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/,
        'createdAt must be in YYYY-MM or YYYY-MM-DD format',
      )
      .optional(),
  ),
  targetYear: optionalYearField,
  year: optionalYearField,
});

export type ListVisionBoardQueryInput = z.infer<
  typeof listVisionBoardQuerySchema
>;

export const upsertVisionMissionSchema = z.object({
  visionStatement: z
    .string()
    .trim()
    .min(3, 'Vision statement must be at least 3 characters')
    .max(2000, 'Vision statement must not exceed 2000 characters'),
  missionStatement: z
    .string()
    .trim()
    .min(3, 'Mission statement must be at least 3 characters')
    .max(2000, 'Mission statement must not exceed 2000 characters'),
  inspirationalQuote: z
    .string()
    .trim()
    .max(500, 'Inspirational quote must not exceed 500 characters')
    .nullable()
    .optional(),
});

export type UpsertVisionMissionInput = z.infer<
  typeof upsertVisionMissionSchema
>;
