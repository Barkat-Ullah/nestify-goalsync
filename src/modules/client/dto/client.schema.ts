import { z } from 'zod';
import { ClientStatus } from '../../../generated/prisma/client.js';

const emptyStringToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const emptyStringToNull = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? null : value;

export const uuidParamSchema = z
  .string()
  .uuid('Parameter id must be a valid UUID');

/**
 * Schema for creating a new Client (standalone CRM contact or linked to a Goal).
 * Ownership (`userId`) is always derived from the authenticated JWT (`user.sub`).
 */
export const createClientSchema = z.strictObject({
  fullName: z
    .string()
    .trim()
    .min(1, 'Client full name is required')
    .max(150, 'Client full name must not exceed 150 characters'),
  email: z.preprocess(
    emptyStringToNull,
    z.string().trim().toLowerCase().email('Invalid email address').nullable().optional(),
  ),
  phone: z.preprocess(
    emptyStringToNull,
    z.string().trim().max(40, 'Phone number must not exceed 40 characters').nullable().optional(),
  ),
  company: z.preprocess(
    emptyStringToNull,
    z.string().trim().max(150, 'Company must not exceed 150 characters').nullable().optional(),
  ),
  notes: z.preprocess(
    emptyStringToNull,
    z.string().trim().max(2000, 'Notes must not exceed 2000 characters').nullable().optional(),
  ),
  tags: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
  status: z.nativeEnum(ClientStatus).optional(),
  goalId: z.preprocess(
    emptyStringToNull,
    z.string().uuid('goalId must be a valid UUID').nullable().optional(),
  ),
  timeSpentSeconds: z.number().int().min(0).max(86400 * 30).optional(),
});

export type CreateClientInput = z.infer<typeof createClientSchema>;

/**
 * Schema for partial updates on an existing Client.
 * Rejects unknown keys and empty update payloads.
 */
export const updateClientSchema = z
  .strictObject({
    fullName: z
      .string()
      .trim()
      .min(1, 'Client full name cannot be empty')
      .max(150, 'Client full name must not exceed 150 characters')
      .optional(),
    email: z.preprocess(
      emptyStringToNull,
      z.string().trim().toLowerCase().email('Invalid email address').nullable().optional(),
    ),
    phone: z.preprocess(
      emptyStringToNull,
      z.string().trim().max(40, 'Phone number must not exceed 40 characters').nullable().optional(),
    ),
    company: z.preprocess(
      emptyStringToNull,
      z.string().trim().max(150, 'Company must not exceed 150 characters').nullable().optional(),
    ),
    notes: z.preprocess(
      emptyStringToNull,
      z.string().trim().max(2000, 'Notes must not exceed 2000 characters').nullable().optional(),
    ),
    tags: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
    status: z.nativeEnum(ClientStatus).optional(),
    goalId: z.preprocess(
      emptyStringToNull,
      z.string().uuid('goalId must be a valid UUID').nullable().optional(),
    ),
    timeSpentSeconds: z.number().int().min(0).max(86400 * 30).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });

export type UpdateClientInput = z.infer<typeof updateClientSchema>;

/**
 * Schema for updating only a Client's pipeline/session status.
 */
export const updateClientStatusSchema = z.strictObject({
  status: z.nativeEnum(ClientStatus),
});

export type UpdateClientStatusInput = z.infer<typeof updateClientStatusSchema>;

/**
 * Schema for tracking client session timer updates (Increment, Set, or Reset).
 */
export const updateClientTimeSpentSchema = z
  .strictObject({
    mode: z.enum(['increment', 'set', 'reset']).default('increment'),
    seconds: z.number().int().min(0).max(86400 * 30).optional(),
  })
  .refine((data) => data.mode === 'reset' || data.seconds !== undefined, {
    message: 'seconds is required unless mode is "reset"',
    path: ['seconds'],
  });

export type UpdateClientTimeSpentInput = z.infer<
  typeof updateClientTimeSpentSchema
>;

/**
 * Schema for listing/searching Clients with pagination and filters.
 */
export const queryClientSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  searchTerm: z.preprocess(
    emptyStringToUndefined,
    z.string().trim().min(1).max(120).optional(),
  ),
  status: z.preprocess(
    emptyStringToUndefined,
    z.nativeEnum(ClientStatus).optional(),
  ),
  goalId: z.preprocess(
    emptyStringToUndefined,
    z.string().uuid('goalId must be a valid UUID').optional(),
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
      'fullName',
      'email',
      'company',
      'status',
      'timeSpentSeconds',
      'createdAt',
      'updatedAt',
    ])
    .default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export type QueryClientInput = z.infer<typeof queryClientSchema>;
