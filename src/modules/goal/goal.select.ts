import type { Prisma } from '../../generated/prisma/client.js';

export const goalSelect = {
  id: true,
  userId: true,
  title: true,
  description: true,
  type: true,
  frequency: true,
  priority: true,
  category: true,
  customCategory: true,
  status: true,
  clientTarget: true,
  breakTimeSeconds: true,
  dayStartedAt: true,
  dayEndedAt: true,
  targetDate: true,
  progressPercentage: true,
  isPublic: true,
  alignedToVision: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
  _count: {
    select: {
      clients: true,
      milestones: true,
      checkIns: true,
    },
  },
} satisfies Prisma.GoalSelect;

export const goalMilestoneSelect = {
  id: true,
  goalId: true,
  title: true,
  isCompleted: true,
  dueDate: true,
  completedAt: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.GoalMilestoneSelect;

export const goalDetailSelect = {
  ...goalSelect,
  milestones: {
    select: goalMilestoneSelect,
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  },
  clients: {
    select: {
      id: true,
      fullName: true,
      phone: true,
      email: true,
      company: true,
      notes: true,
      status: true,
      timeSpentSeconds: true,
      createdAt: true,
      updatedAt: true,
    },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.GoalSelect;
