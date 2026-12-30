# GoalShare API Documentation & Postman Collection

Import [`GoalShare-API.postman_collection.json`](./GoalShare-API.postman_collection.json) into Postman.

## Quick Setup in Postman

1. Open Postman → **Import** → select `docs/GoalShare-API.postman_collection.json`.
2. Open the collection's **Variables** tab and verify:
   - `baseUrl`: `http://localhost:3000`
   - `apiKey`: matches `API_KEY` in `.env`
   - `apiAccessToken`: matches `API_ACCESS_TOKEN` in `.env`
   - `userEmail`: your temp email address
   - `userPassword`: password (minimum 8 characters)
3. Start the NestJS server (`npm run start:dev`).

## Manual End-to-End Flow

1. **Register with OTP** (`POST /api/v1/auth/register`)
   - Creates the user (`isApproved: false`, `approvalStatus: PENDING`, `trialStartsAt: null`).
   - Queues the 5-digit OTP email in `pg-boss` and returns immediately with `otpJobId`.
   - `targetUserId` is saved automatically to collection variables.
2. **Verify Email with OTP** (`POST /api/v1/auth/verify-email`)
   - Enter the 5-digit OTP from your email (or terminal `[MAIL:CONSOLE]` log when `RESEND_API_KEY` is not set).
   - Saves `accessToken` and `refreshToken` automatically.
3. **Login** (`POST /api/v1/auth/login`)
   - Before admin approval: returns `isApproved: false`, `approvalStatus: "PENDING"`, `requiresApproval: true`.
4. **Admin Approve** (`PATCH /api/v1/user/{{targetUserId}}/approval`)
   - Log in as an `ADMIN` user (automatically saves `adminAccessToken`), then call approval with `{ "approvalStatus": "APPROVED" }`.
   - Activates `isApproved: true` and starts the 90-day free trial (`trialStartsAt`, `trialEndsAt`).
5. **Login again as User** (`POST /api/v1/auth/login`)
   - Now returns `isApproved: true`, `approvalStatus: "APPROVED"`, `requiresApproval: false`.

## Modules Tracked in Collection

- `01. System & Health` — 2 endpoints
- `02. Auth` — 10 endpoints (`register`, `verify-email`, `resend-verification`, `login`, `refresh-token`, `change-password`, `forget-password`, `verify-forgot-otp`, `reset-password`, `logout`)
- `03. User (Profile)` — 4 endpoints (`me`, `update me`, `me/avatar`, `user/:id`)
- `04. User (Admin)` — 7 endpoints (`list`, `unapproved`, `approval`, `status`, `update`, `soft delete`, `hard delete`)
- `05. Vision Board & Mission` — 8 endpoints (Vision Board Cloudinary upload CRUD + Vision & Mission Statement CRUD; supports `searchTerm`, `sortBy`, `sortOrder`, `createdAt`, `targetYear`)
- `06. Test` — 5 endpoints (Test CRUD with `searchTerm`/`sortBy`/`sortOrder`/pagination; `@Protected()` reads, `@Protected(Role.ADMIN)` writes)
- `07. Global My Why` — 6 endpoints (Owner-scoped CRUD + `/my` with `searchTerm`/`sortBy`/`sortOrder`/`createdAt`/pagination; `@Protected()`)
- `08. Global Affirmation` — 6 endpoints (Owner-scoped CRUD + `/my` with `searchTerm`/`sortBy`/`sortOrder`/`createdAt`/pagination; `@Protected()`)
- `09. Goal & Milestones` — 18 endpoints (Goal CRUD, Mission summary, status, break timer, start/end day, nested milestones CRUD/toggle, and nested goal clients; `@Protected()`)
- `10. Client` — 9 endpoints (Client CRUD, `/my`, `/goal/:goalId`, session `time-spent` timer, `status` with Goal progress sync; `@Protected()`)
- `11. Meeting` — 8 endpoints (Client meeting logs, `/my`, `/client/:clientId`, `status` + outcome/action items; `@Protected()`)
- `12. Daily Progress & Analytics` — 13 endpoints (DailyProgress upsert/CRUD, GoalCheckIn upsert/list/delete, user streak sync, weekly/monthly summary, consistency heatmap, recent activity, and Reports & Analytics dashboard; `@Protected()`)
- `13. Subscription & Billing (Stripe)` — 11 endpoints (Admin plan create/update/soft-delete synced with Stripe Products & Prices, public catalog browsing, frontend `paymentMethodId` subscription checkout & upgrades, trial/subscription summary, period-end/immediate cancellation, payment history, publishable config, and `@Public()` signed Stripe webhook handler)

> Every time a new NestJS module is added under `src/modules/`, update `docs/GoalShare-API.postman_collection.json` and this file.
