import type { Prisma } from '../../generated/prisma/client.js';

export const dailyProgressSelect = {
  id: true,
  userId: true,
  date: true,
  goalsWorkedOn: true,
  meetingsLogged: true,
  tasksCompleted: true,
  tasksTotal: true,
  productivityScore: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.DailyProgressSelect;

export const goalCheckInSelect = {
  id: true,
  userId: true,
  goalId: true,
  date: true,
  progressDelta: true,
  note: true,
  createdAt: true,
  goal: {
    select: {
      id: true,
      title: true,
      frequency: true,
      priority: true,
      status: true,
      progressPercentage: true,
    },
  },
} satisfies Prisma.GoalCheckInSelect;
