
# 🎯 GoalSync — Personal Growth & Client Management Platform

## 📖 Overview

**GoalSync** is a comprehensive **Personal Growth & Client Management Platform** built for professionals, coaches, consultants, and goal-driven individuals. Upon registration, every user receives a **free 3-month trial** to experience the full platform — from building their vision and mission board, to logging daily client meetings, tracking progress, and engaging with a growth-focused community through social features.

GoalSync covers the complete productivity lifecycle — goal setting with vision and mission alignment, daily client detail tracking, meeting logs, progress analytics, a social follow/following network, real-time direct messaging, and group chat — all in one unified platform.


## 👥 Role-Based Access Control

| Role | Responsibilities |
|------|-----------------|
| **ADMIN** | Platform oversight, subscription management, user management, analytics dashboard, content moderation |
| **USER** | Full access to client management, goal tracking, vision/mission board, social features, messaging |

---

## ✨ Features

### 🔐 Auth & User Management
- JWT-based authentication with refresh token support
- OTP-based email verification via Nodemailer
- Smooth onboarding flow with profile setup
- User status management: Active / Inactive / Suspended / Blocked
- Profile and cover image upload via Cloudinary / AWS S3
- FCM token support for push notifications
- Device-aware session tracking

### 🎁 Free 3-Month Trial System
- Every new user automatically receives **3 months of full platform access** upon registration
- Trial countdown tracked per user account
- Trial expiry triggers subscription upgrade prompt
- Stripe-backed upgrade flow when trial ends
- Trial status visible in user dashboard
- Admin can view trial vs paid user breakdown

### 🎯 Goal Management *(Core Feature)*
- Create short-term and long-term personal/professional goals
- Goal categories: Career, Health, Finance, Relationships, Learning, Custom
- Goal status pipeline: `NOT_STARTED → IN_PROGRESS → COMPLETED → PAUSED`
- Target date and milestone markers per goal
- Progress percentage tracking
- Daily check-ins linked to active goals
- Goal completion streaks and history

### 🌟 Vision & Mission Board
- Users define their **personal vision statement** — the long-term life picture
- Users define their **mission statement** — the day-to-day purpose driving them
- Vision and mission displayed as a personal dashboard header
- Editable and revisable at any time
- Linked to goals as alignment reference
- Inspirational quote generation tied to user vision

### 👥 Client Detail Management *(Core Feature)*
- Add and manage a personal client list
- Per-client details: full name, contact info, company, notes, status
- Client status tracking: `ACTIVE / INACTIVE / PROSPECT / CONVERTED`
- Client profile with history of all logged interactions
- Search and filter clients by name, status, and date added
- Notes and tags per client for context

### 📅 Daily Meeting Log
- Log meetings per client with: date, time, duration, agenda, outcome
- Meeting types: In-person, Video Call, Phone Call, Email
- Meeting status: `SCHEDULED → COMPLETED → CANCELLED → RESCHEDULED`
- Per-meeting action items and follow-up notes
- Meeting history view per client
- Calendar-style meeting timeline view
- Upcoming meeting reminders via push notification

### 📊 Daily Progress Tracker
- Log daily task completions and activity check-ins
- Per-day progress snapshot: goals worked on, meetings held, tasks done
- Streak tracking for consistent daily usage
- Weekly and monthly progress summaries
- Progress charts and analytics (completion rate, meeting frequency, goal velocity)
- Habit consistency heatmap (GitHub-style activity graph)

### 👤 Follow & Following System
- Bi-directional follow system between users
- Follow/unfollow any user on the platform
- Followers and following count visible on profiles
- Activity feed of followed users' public goal completions and milestones
- Suggested users to follow based on similar goals or industry
- Notification triggered on new follower

### 💬 Real-Time Direct Messaging
- Room-based direct messaging between any two users
- Image and file sharing in chat
- Read/unread message tracking
- Real-time delivery via Socket.IO
- Message history persisted per room
- Online/offline presence indicators

### 👥 Group Messaging
- Create and manage group chats
- Group admin can add/remove members
- Group name, description, and cover image
- Real-time group message delivery via Socket.IO
- Member list management
- Group notifications for new messages
- Leave group option for members

### 💳 Subscription & Billing *(Stripe)*
- Admin-defined subscription tiers (Basic, Pro, Elite)
- 3-month free trial auto-applied on registration
- Stripe-powered payment processing for plan upgrades
- Subscription expiry tracking and renewal reminders
- Payment history visible per user
- Plan feature gating (advanced analytics, unlimited clients, etc.)

### 🔔 Notifications
- Per-user in-app notifications (title, body, data payload)
- Read/unread tracking
- FCM push notification delivery via Firebase Admin SDK
- Triggered by: new follower, meeting reminder, goal deadline, new message, group activity, trial expiry warning

---

## 🔄 Core User Flow

```
User Registers → 3-Month Free Trial Activated
          ↓
Onboarding: Set Vision + Mission Statement
          ↓
Create Goals (Short-term & Long-term)
          ↓
Add Clients → Log Daily Meetings per Client
          ↓
Daily Progress Check-in → Streak Maintained
          ↓
Follow Other Users → View Community Activity Feed
          ↓
Chat via DM or Group Messages
          ↓
Trial Expires → Upgrade via Stripe to Continue
          ↓
Analytics Dashboard → Weekly & Monthly Insights
```

---

## 📈 Progress Tracking System

```
Daily Tracker
 └── Date: 2025-03-08
      ├── Goals worked on      → 3 of 5 active goals
      ├── Meetings logged      → 2 client meetings
      ├── Tasks completed      → 7 of 10
      ├── Daily streak         → 🔥 14 days
      └── Overall score        → 78% productive day

Weekly Summary
 ├── Total meetings held       → 12
 ├── Goal completion rate      → 64%
 ├── Most active day           → Wednesday
 └── Streak maintained         → ✅ Yes

Monthly Overview
 ├── New clients added         → 5
 ├── Goals completed           → 3
 ├── Total meetings            → 48
 └── Longest streak            → 22 days
```

---

## 🌟 Vision & Mission Board

GoalSync's Vision & Mission feature serves as the **north star** for every user's daily activity:

```
┌─────────────────────────────────────────────────────────┐
│  👁️  MY VISION                                          │
│  "To build a sustainable consulting business that       │
│   impacts 1,000 professionals by 2028."                 │
├─────────────────────────────────────────────────────────┤
│  🎯  MY MISSION                                         │
│  "Every day, I will serve my clients with clarity,      │
│   consistency, and measurable outcomes."                │
├─────────────────────────────────────────────────────────┤
│  Active Goals aligned to Vision  →  4                  │
│  Meetings this week              →  7                  │
│  Current streak                  →  🔥 14 days         │
└─────────────────────────────────────────────────────────┘
```

---

## 💬 Messaging System

GoalSync supports two modes of real-time communication:

```
Direct Messaging (1-to-1)
 ├── Any two users can open a direct room
 ├── Text messages + image/file sharing
 ├── Read receipts and online status
 └── Full message history persisted

Group Messaging
 ├── Create groups with name, image, description
 ├── Add/remove members (admin-controlled)
 ├── Real-time delivery to all group members
 ├── Leave group option
 └── Group notifications for unread messages
```

---

## 📐 Design

> View the complete UI/UX design on Figma:

<div align="center">

<a href="https://www.figma.com/design/5xgA9P0mMraGmt9eXpOGkv/GoalSync?t=UehkwTNhap0toJNj-0" target="_blank">
  <img src="https://img.shields.io/badge/%F0%9F%8E%A8%20Open%20Full%20Figma%20Design%20%E2%86%92-F24E1E?style=for-the-badge&logo=figma&logoColor=white" height="55" alt="Open Figma Design"/>
</a>

</div>

