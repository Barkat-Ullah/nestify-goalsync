import type { Prisma } from '../../generated/prisma/client.js';

export const clientSelect = {
  id: true,
  userId: true,
  goalId: true,
  fullName: true,
  email: true,
  phone: true,
  company: true,
  notes: true,
  tags: true,
  status: true,
  timeSpentSeconds: true,
  createdAt: true,
  updatedAt: true,
  goal: {
    select: {
      id: true,
      title: true,
      frequency: true,
      priority: true,
    },
  },
  _count: {
    select: {
      meetings: true,
    },
  },
} satisfies Prisma.ClientSelect;

export const clientDetailSelect = {
  ...clientSelect,
  meetings: {
    select: {
      id: true,
      title: true,
      scheduledAt: true,
      durationMinutes: true,
      type: true,
      status: true,
      outcome: true,
      createdAt: true,
    },
    orderBy: { scheduledAt: 'desc' },
    take: 20,
  },
} satisfies Prisma.ClientSelect;
