import type { Prisma } from '../../generated/prisma/client.js';

export const meetingSelect = {
  id: true,
  userId: true,
  clientId: true,
  title: true,
  scheduledAt: true,
  durationMinutes: true,
  type: true,
  status: true,
  agenda: true,
  outcome: true,
  actionItems: true,
  followUpNotes: true,
  reminderSent: true,
  createdAt: true,
  updatedAt: true,
  client: {
    select: {
      id: true,
      fullName: true,
      phone: true,
      email: true,
      status: true,
      goalId: true,
    },
  },
} satisfies Prisma.MeetingSelect;
