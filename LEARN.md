# 📘 GoalSync — NestJS Advanced Learning Guide (বাংলা)

এই ফাইলে **GoalSync** ব্যাকএন্ড ডেভেলপমেন্টের প্রতিটি ধাপে যে অ্যাডভান্সড আর্কিটেকচার, প্যাটার্ন এবং টুলস ইন্টিগ্রেট করা হয়েছে, সেগুলো **কেন** ব্যবহার করা হয়েছে এবং **কীভাবে** কাজ করে—তা ধাপে ধাপে বাংলায় ব্যাখ্যা করা হয়েছে।

---

## মডিউল ১: Prisma 7 + PostgreSQL + Type-Safe Configuration Setup

এই ধাপে আমরা প্রজেক্টের ডেটাবেস ফাউন্ডেশন (PostgreSQL + Prisma 7) এবং প্রোডাকশন-গ্রেড এনভায়রনমেন্ট কনফিগারেশন সেটআপ করেছি।

---

### ১. Modern NestJS v12 + ESM (`NodeNext`) আর্কিটেকচার

**ফাইল:** `package.json`, `tsconfig.json`

#### কেন এটি গুরুত্বপূর্ণ?
এই প্রজেক্টটি **NestJS v12** এবং **Native ESM** (`"type": "module"`, `"module": "nodenext"`) ব্যবহার করছে। আধুনিক Node.js ইকোসিস্টেমে CommonJS (`require`) এর বদলে ESM (`import/export`) স্ট্যান্ডার্ড হয়ে গেছে।

#### কীভাবে ব্যবহার করা হয়েছে?
- প্রতিটি রিলেটিভ ইমপোর্টের শেষে `.js` এক্সটেনশন দেওয়া হয়েছে, যেমন:
  ```ts
  import { PrismaService } from './prisma.service.js';
  ```
  ফাইলটির নাম `prisma.service.ts` হলেও TypeScript কম্পাইল করে যখন `dist/prisma/prisma.service.js` তৈরি করে, তখন Node.js ESM রানটাইম `.js` এক্সটেনশন খোঁজে। তাই `NodeNext` মোডে `.ts` ফাইলের ইমপোর্টেও `.js` লিখতে হয়।
- টেস্টিংয়ের জন্য **Vitest** ব্যবহার করা হয়েছে (তাই মকিংয়ে `jest.fn()` এর বদলে `vi.fn()` ও `vi.spyOn()` ব্যবহার হয়)।

---

### ২. Environment Validation — `@nestjs/config` + Zod (Fail-Fast Pattern)

**ফাইল:** `src/config/env.schema.ts`, `src/app.module.ts`, `src/main.ts`, `.env.example`

#### কেন সরাসরি `process.env` ব্যবহার করা উচিত নয়?
সাধারণত নতুনরা সরাসরি `process.env.DATABASE_URL` বা `process.env.PORT` ব্যবহার করেন। এতে ৩টি বড় সমস্যা হয়:
1. কোনো ভ্যারিয়েবল `.env` ফাইলে ভুলে না থাকলে অ্যাপ চালু হয়ে যায়, কিন্তু অনেক পরে কোনো ইউজার রিকোয়েস্ট করলে ক্র্যাশ করে।
2. `process.env`-এর সব ভ্যালু সবসময় `string | undefined` হয়—ফলে `PORT` নাম্বার না হয়ে স্ট্রিং থেকে যায়।
3. টাইপ-সেফটি ও অটোকমপ্লিট পাওয়া যায় না।

#### সমাধান: Fail-Fast Pattern + Standard Schema (NestJS 12 + Zod)
NestJS v12-এর `@nestjs/config` সরাসরি **Standard Schema** সাপোর্ট করে। আগে এর জন্য `Joi` লাগত, এখন সরাসরি **Zod** দিয়েই ভ্যালিডেশন করা যায়:

```ts
// src/config/env.schema.ts
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required')
    .refine(
      (url) => url.startsWith('postgres://') || url.startsWith('postgresql://'),
      { message: 'DATABASE_URL must start with postgres:// or postgresql://' },
    ),
});
```

- **`z.coerce.number()`**: `.env` থেকে `"3000"` স্ট্রিং এলে সেটাকে অটোমেটিক `3000` নাম্বারে কনভার্ট করে।
- **`.refine(...)`**: `DATABASE_URL` আসলেই PostgreSQL-এর URL কিনা তা সার্ভার চালু হওয়ার আগেই চেক করে। ভুল থাকলে অ্যাপ স্টার্ট না হয়ে সাথে সাথেই পরিষ্কার এরর দেয় (**Fail-Fast**)।
- **`cache: true`** (`AppModule`-এ): `process.env` বারবার OS থেকে পড়া তুলনামূলক ধীর। `cache: true` দিলে ভ্যালুগুলো মেমোরিতে ক্যাশ থাকে।
- **Strongly-Typed `ConfigService<EnvConfig, true>`**:
  ```ts
  const databaseUrl = configService.get('DATABASE_URL', { infer: true });
  ```
  এখানে দ্বিতীয় জেনেরিক আর্গুমেন্ট `true` মানে হলো—ভ্যারিয়েবলটি ভ্যালিডেটেড এবং কখনো `undefined` হবে না। আর `{ infer: true }` দিলে TypeScript অটোমেটিক বুঝে নেয় `PORT` হলো `number` এবং `DATABASE_URL` হলো `string`।

---

### ৩. Prisma 7 আর্কিটেকচার ও PostgreSQL Driver Adapter (`@prisma/adapter-pg` + `pg.Pool`)

**ফাইল:** `prisma.config.ts`, `prisma/schema.prisma`, `src/prisma/prisma.service.ts`

#### Prisma 7-এ কী নতুন এবং কেন আমরা Driver Adapter ব্যবহার করেছি?
আগের Prisma ভার্সনগুলোতে (v5/v6) ডেটাবেস URL থাকত `schema.prisma`-এর ভেতর এবং Prisma-এর নিজস্ব Rust Query Engine বাইনারি দিয়ে ডেটাবেসে কানেক্ট হতো। **Prisma 7**-এ আর্কিটেকচার আরও হালকা, দ্রুত ও স্ট্যান্ডার্ড করা হয়েছে:

1. **`prisma.config.ts` (CLI Configuration Separation):**
   মাইগ্রেশন ও CLI টুলের জন্য ডেটাবেস URL এখন আলাদা `prisma.config.ts` ফাইলে থাকে (`defineConfig` + `env('DATABASE_URL')`)। এতে `schema.prisma` একদম পরিষ্কার থাকে এবং পরিবেশ অনুযায়ী কনফিগারেশন নিয়ন্ত্রণ করা সহজ হয়।

2. **নতুন `prisma-client` জেনারেটর এবং কাস্টম আউটপুট পাথ:**
   ```prisma
   generator client {
     provider     = "prisma-client"
     output       = "../src/generated/prisma"
     moduleFormat = "esm"
   }
   ```
   - পুরোনো `prisma-client-js` এর বদলে এখন আধুনিক `prisma-client` প্রোভাইডার ব্যবহার করা হয়।
   - জেনারেটেড কোড `node_modules`-এর ভেতরে লুকিয়ে না রেখে `src/generated/prisma`-তে রাখা হয়েছে এবং `.gitignore` ও `.oxlintrc.json`-এ ইগনোর করা হয়েছে। ফলে TypeScript ও Vitest কোনো ঝামেলা ছাড়াই এটি কম্পাইল ও রিজলভ করতে পারে।

3. **Connection Pooling (`pg.Pool`) + `PrismaPg` Driver Adapter:**
   প্রতিটি HTTP রিকোয়েস্টের জন্য PostgreSQL-এর সাথে নতুন TCP কানেকশন খোলা ও বন্ধ করা খুব ব্যয়বহুল এবং হাই ট্রাফিকে ডেটাবেস ক্র্যাশ করে দেয়।
   তাই আমরা Node.js-এর অফিসিয়াল `pg` লাইব্রেরির `Pool` ব্যবহার করেছি:
   ```ts
   const pool = new Pool({
     connectionString: databaseUrl,
     max: 10,                      // একসাথে সর্বোচ্চ ১০টি কানেকশন ওপেন থাকবে
     idleTimeoutMillis: 30_000,    // ৩০ সেকেন্ড অব্যবহৃত থাকলে কানেকশন বন্ধ হবে
     connectionTimeoutMillis: 5_000, // ৫ সেকেন্ডে কানেক্ট না হলে এরর দেবে
   });

   const adapter = new PrismaPg(pool, {
     onPoolError: (err) => {
       logger.error('Unexpected PostgreSQL pool error', err.stack);
     },
   });
   ```
   - **`onPoolError`**: কোনো কারণে ডেটাবেস রিস্টার্ট হলে বা নেটওয়ার্ক ড্রপ করলে `pg.Pool` এরর ইভেন্ট ছোড়ে। এটি হ্যান্ডেল না করলে পুরো Node.js সার্ভার ক্র্যাশ করে যেতে পারে। তাই NestJS `Logger` দিয়ে এটি নিরাপদে লগ করা হয়েছে।
   - **Environment-aware Logging**: `development` মোডে SQL কুয়েরি লগ (`['query', 'info', 'warn', 'error']`) দেখাবে যাতে ডিবাগ ও পারফরম্যান্স টিউনিং সহজ হয়; কিন্তু `production` মোডে শুধু `['warn', 'error']` লগ হবে যাতে পারফরম্যান্স নষ্ট না হয় ও সেন্সিটিভ ডেটা লিক না হয়।

4. **Version Parity (খুবই জরুরি নিয়ম):**
   `prisma` (devDependency CLI) এবং `@prisma/client` + `@prisma/adapter-pg` সবসময় **একই ভার্সনে** (`7.10.1`) রাখতে হয়। ভার্সন আলাদা হলে জেনারেটেড ক্লায়েন্ট ও রানটাইমের মধ্যে অসামঞ্জস্যতা তৈরি হয়।

---

### ৪. Global Module Pattern (`@Global()`) ও Dependency Injection

**ফাইল:** `src/prisma/prisma.module.ts`, `src/app.module.ts`

#### কেন `PrismaModule`-এ `@Global()` ডেকোরেটর দেওয়া হয়েছে?
NestJS-এ সাধারণত কোনো মডিউলের সার্ভিস অন্য মডিউলে ব্যবহার করতে হলে সেই মডিউলটিকে `imports: [...]` অ্যারেতে যুক্ত করতে হয়। কিন্তু GoalSync-এ আমাদের অনেক ফিচার মডিউল থাকবে—যেমন `AuthModule`, `UsersModule`, `GoalsModule`, `ClientsModule`, `MeetingsModule`, `ChatModule`, `BillingModule` ইত্যাদি—এবং প্রায় **সবগুলোতেই** `PrismaService` লাগবে।

`@Global()` ডেকোরেটর ব্যবহার করে `PrismaModule`-কে একবার `AppModule`-এ ইমপোর্ট করে দিলে, পুরো অ্যাপ্লিকেশনের যেকোনো সার্ভিসে সরাসরি ইনজেক্ট করা যাবে:
```ts
@Injectable()
export class GoalsService {
  constructor(private readonly prisma: PrismaService) {}
}
```

> **সতর্কতা (Best Practice):** সব মডিউলকে `@Global()` করা উচিত নয়। কেবলমাত্র ইনফ্রাস্ট্রাকচারাল/কোর সার্ভিস (যেমন Database, Config, Cache, Logger) `@Global()` করা ভালো; বিজনেস ফিচার মডিউলগুলো সবসময় স্পষ্টভাবে `imports` করে ব্যবহার করা উচিত।

---

### ৫. NestJS Lifecycle Hooks ও Graceful Shutdown

**ফাইল:** `src/prisma/prisma.service.ts`, `src/main.ts`

#### কেন Graceful Shutdown জরুরি?
যখন আপনি সার্ভার বন্ধ করেন (`Ctrl+C`) বা ক্লাউড/Docker-এ নতুন ভার্সন ডিপ্লয় হয়, তখন OS প্রসেসটিকে `SIGINT` বা `SIGTERM` সিগন্যাল পাঠায়। যদি ডেটাবেস কানেকশনগুলো সঠিকভাবে বন্ধ না করা হয়, তাহলে:
- চলমান কুয়েরি বা ট্রানজ্যাকশন মাঝপথে কেটে গিয়ে ডেটা করাপ্ট হতে পারে।
- PostgreSQL-এ "hanging/idle connections" জমে গিয়ে `too many clients` এরর হতে পারে।

#### কীভাবে ইন্টিগ্রেট করা হয়েছে?
1. **`OnModuleInit`** (`PrismaService`): অ্যাপ স্টার্ট হওয়ার সময় NestJS অটোমেটিক `onModuleInit()` কল করে, যা `await this.$connect()` চালিয়ে ডেটাবেস কানেকশন নিশ্চিত করে।
2. **`app.enableShutdownHooks()`** (`src/main.ts`): বাই-ডিফল্ট NestJS শাটডাউন হুক বন্ধ রাখে। এটি চালু করে দেওয়ায় OS শাটডাউন সিগন্যাল এলে NestJS অটোমেটিক সব মডিউলের `onModuleDestroy()` কল করে।
3. **`OnModuleDestroy`** (`PrismaService`):
   ```ts
   async onModuleDestroy(): Promise<void> {
     await this.$disconnect();
     await this.pool.end();
   }
   ```
   এখানে প্রথমে Prisma ক্লায়েন্ট ডিসকানেক্ট হয় এবং তারপর `pg.Pool`-এর সব কানেকশন পরিষ্কারভাবে বন্ধ হয়ে যায়।
4. **`isHealthy()` মেথড**: `SELECT 1` কুয়েরি চালিয়ে ডেটাবেস জীবিত আছে কিনা চেক করে। সামনে আমরা যখন হেলথ চেক এন্ডপয়েন্ট (`/health`) বানাব, তখন এটি সরাসরি কাজে লাগবে।

---

### ৬. PostgreSQL Schema Design Best Practices (`prisma/schema.prisma`)

`GOAL.md`-এর সম্পূর্ণ ফিচার অনুযায়ী ১৮টি টেবিল ও ১৬টি PostgreSQL Enum দিয়ে একটি নরমালাইজড ও স্কেলেবল স্কিমা ডিজাইন করা হয়েছে। এখানে ব্যবহৃত অ্যাডভান্সড ডেটাবেস প্যাটার্নগুলো হলো:

1. **UUID Primary Keys (`@id @default(uuid()) @db.Uuid`):**
   - `1, 2, 3` (Auto-increment) আইডি ব্যবহার করলে যে কেউ অনুমান করতে পারে আপনার অ্যাপে কতজন ইউজার আছে বা অন্য ইউজারের আইডি কী (ID Enumeration Attack)।
   - PostgreSQL-এর নেটিভ `@db.Uuid` টাইপ স্ট্রিংয়ের চেয়ে কম মেমোরি নেয় (১৬ বাইট) এবং ইনডেক্সিংয়ে ফাস্ট।

2. **Database Naming Convention (`@map` ও `@@map`):**
   - TypeScript কোডে `camelCase` (`fullName`, `createdAt`, `UserSession`) স্ট্যান্ডার্ড।
   - কিন্তু PostgreSQL-এ `snake_case` (`full_name`, `created_at`, `user_sessions`) ইন্ডাস্ট্রি স্ট্যান্ডার্ড (কারণ PostgreSQL আনকোটেড আইডেন্টিফায়ারকে lowercase করে দেয়)।
   - `@map` এবং `@@map` ব্যবহার করে আমরা উভয় জগতেই সেরা কনভেনশন ধরে রেখেছি।

3. **Role-Based Access Control (RBAC) with PostgreSQL `ENUM`:**
   ```prisma
   enum Role {
     USER
     ADMIN
   }
   ```
   প্লেইন স্ট্রিং (`role: String`) এর বদলে `enum` ব্যবহার করায় ডেটাবেস লেভেলেই কেবল `USER` অথবা `ADMIN` ছাড়া অন্য কোনো ভুল মান সেভ হওয়া অসম্ভব।

4. **Security-First Auth Modeling:**
   - `User.passwordHash`: কখনোই আসল পাসওয়ার্ড নয়, কেবল হ্যাশ সেভ হবে।
   - `UserSession`: ডিভাইস-অ্যাওয়্যার সেশন (`deviceName`, `ipAddress`, `userAgent`, `revokedAt`) এবং **hashed refresh token** (`refreshTokenHash`) রাখার জন্য আলাদা টেবিল—ফলে ইউজার চাইলে নির্দিষ্ট ডিভাইস থেকে লগআউট করতে পারবে বা সব সেশন রিভোক করতে পারবে।
   - `OtpVerification`: ইমেইল ভেরিফিকেশন ও পাসওয়ার্ড রিসেটের OTP-ও হ্যাশ করে (`codeHash`) এবং মেয়াদসহ (`expiresAt`, `consumedAt`) রাখা হয়েছে।

5. **Referential Integrity (`onDelete: Cascade` বনাম `onDelete: SetNull`):**
   - কোনো ইউজার ডিলিট হলে তার সেশন, গোল, ক্লায়েন্ট, নোটিফিকেশন অটোমেটিক ডিলিট হবে (`onDelete: Cascade`)—ফলে ডেটাবেসে কোনো এতিম রেকর্ড (Orphan Record) জমে না।
   - কিন্তু কোনো গ্রুপ চ্যাটের ক্রিয়েটর অ্যাকাউন্ট ডিলিট করলে পুরো গ্রুপের মেসেজ যেন হারিয়ে না যায়, সেজন্য `Conversation.createdBy`-এ `onDelete: SetNull` ব্যবহার করা হয়েছে।

6. **Composite Unique Constraints (`@@unique`) ও Strategic Indexes (`@@index`):**
   - `Follow`: `@@unique([followerId, followingId])` — একজন ইউজার আরেকজনকে দুবার ফলো করতে পারবে না।
   - `DailyProgress`: `@@unique([userId, date])` — প্রতি ইউজারের জন্য প্রতিদিন একটাই ডেইলি প্রগ্রেস স্ন্যাপশট থাকবে।
   - `GoalCheckIn`: `@@unique([goalId, date])` — একটি গোলে প্রতিদিন একটিই চেক-ইন।
   - `@@index([userId, status])`, `@@index([conversationId, createdAt])` ইত্যাদি **Composite Index** দেওয়া হয়েছে যাতে লিস্ট ফিল্টারিং ও চ্যাট হিস্ট্রি লোড হওয়া মিলিসেকেন্ডে সম্পন্ন হয়।

7. **Self-Referencing Many-to-Many Relation (`Follow`):**
   একই `User` টেবিল থেকে ইউজার নিজে অন্য ইউজারকে ফলো করে। তাই Prisma-তে দুটি স্পষ্ট নাম দেওয়া হয়েছে: `@relation("UserFollowing")` এবং `@relation("UserFollowers")`।

8. **PostgreSQL Native Types (`String[]`, `Json`, `@db.Date`):**
   - `Client.tags` এবং `Meeting.actionItems`-এ PostgreSQL-এর নেটিভ অ্যারে (`String[]`) ব্যবহার করা হয়েছে।
   - `DailyProgress.date` এবং `Goal.targetDate`-এ টাইমজোন ঝামেলা এড়াতে কেবল তারিখ রাখার জন্য `@db.Date` ব্যবহার করা হয়েছে।
   - `SubscriptionPlan.features` ও `Notification.data`-এ ফ্লেক্সিবল ডেটার জন্য `Json` ব্যবহার করা হয়েছে।

#### একনজরে GoalSync ডেটাবেস মডেলসমূহ

| ফিচার ডোমেইন | Prisma মডেলসমূহ | PostgreSQL টেবিল |
|---|---|---|
| Auth & Users (USER / ADMIN + 3-Month Trial) | `User`, `UserSession`, `OtpVerification` | `users`, `user_sessions`, `otp_verifications` |
| Vision & Mission Board | `VisionMission` | `vision_missions` |
| Goal Management | `Goal`, `GoalMilestone` | `goals`, `goal_milestones` |
| Client & Daily Meeting Log | `Client`, `Meeting` | `clients`, `meetings` |
| Daily Progress & Streaks | `DailyProgress`, `GoalCheckIn` | `daily_progress`, `goal_check_ins` |
| Follow / Following System | `Follow` | `follows` |
| Real-Time Direct & Group Chat | `Conversation`, `ConversationParticipant`, `Message` | `conversations`, `conversation_participants`, `messages` |
| Stripe Subscription & Billing | `SubscriptionPlan`, `UserSubscription`, `PaymentHistory` | `subscription_plans`, `user_subscriptions`, `payment_history` |
| Notifications (In-App + FCM) | `Notification` | `notifications` |

---

### ৭. প্র্যাকটিক্যাল কমান্ড চিট-শিট (Prisma + PostgreSQL)

`.env` ফাইলে আপনার লোকাল PostgreSQL ইউজারনেম, পাসওয়ার্ড ও ডেটাবেস নাম বসিয়ে নিচের কমান্ডগুলো চালাতে পারবেন:

```bash
# ১. স্কিমা ঠিক আছে কিনা চেক করতে
npm run prisma:validate

# ২. টাইপ-সেফ Prisma Client জেনারেট করতে (স্কিমা বদলালেই চালাতে হবে)
npm run prisma:generate

# ৩. ডেটাবেসে প্রথম মাইগ্রেশন তৈরি ও অ্যাপ্লাই করতে
npx prisma migrate dev --name init

# ৪. ব্রাউজারে ডেটাবেস টেবিল দেখতে (Prisma Studio)
npm run prisma:studio
```

---

## মডিউল ২: Neon Lakebase Postgres (Pooled vs Direct) + Neon Realtime (Live SQL Queries)

এই ধাপে আমরা অ্যাপটিকে **Neon** ক্লাউড প্ল্যাটফর্মে যুক্ত করেছি—যেখানে **Lakebase Postgres** (অটো-স্কেলিং, কপি-অন-রাইট ব্রাঞ্চিং, স্কেল-টু-জিরো) এবং **Neon Realtime** (যেকোনো SQL কুয়েরিকে লাইভ স্ট্রিমে রূপান্তর) একসাথে ওয়্যার করা হয়েছে।

---

### ১. Pooled (`DATABASE_URL`) বনাম Direct (`DATABASE_URL_UNPOOLED`) কানেকশন

**ফাইল:** `prisma.config.ts`, `src/prisma/prisma.service.ts`, `src/config/env.schema.ts`, `.env.example`

#### কেন দুটো আলাদা কানেকশন স্ট্রিং ব্যবহার করা হয়েছে?
Neon প্রতিটি ব্রাঞ্চের জন্য দুটি কানেকশন স্ট্রিং দেয় (`neon deploy` / `neon env pull` দিয়ে `.env`-এ চলে আসে):
1. **Pooled URL (`DATABASE_URL` — হোস্টনেমে `-pooler` থাকে):**
   - এটি Neon-এর **PgBouncer** (Transaction-mode connection pooler) হয়ে ডেটাবেসে যায়।
   - আমাদের লং-রানিং NestJS অ্যাপ্লিকেশনের সাধারণ সব HTTP কুয়েরির জন্য `PrismaService` এটি ব্যবহার করে (`pg.Pool` + `@prisma/adapter-pg`)।
   - Neon URL-এ থাকা `sslmode=require`-কে `sslmode=verify-full` করে দেওয়া হয়েছে যাতে ফুল TLS সার্টিফিকেট ভেরিফিকেশন বজায় থাকে এবং `node-postgres`-এর deprecation warning না আসে।
2. **Direct / Unpooled URL (`DATABASE_URL_UNPOOLED` — `-pooler` নেই):**
   - **Schema Migration (`prisma migrate dev` / `deploy`)**, `pg_dump`, বা session-level স্টেটের (`SET`, `LISTEN/NOTIFY`) জন্য PgBouncer ট্রানজ্যাকশন মোড কাজ করে না—ফলে `prepared statement "s0" already exists`-এর মতো এরর হতে পারে।
   - তাই `prisma.config.ts`-এ সরাসরি `process.env.DATABASE_URL_UNPOOLED ?? env('DATABASE_URL')` দেওয়া হয়েছে, যাতে মাইগ্রেশন সবসময় ডাইরেক্ট কানেকশনে চলে এবং অ্যাপের ট্রাফিক পুলড কানেকশনে চলে।

#### কেন `@neondatabase/serverless` নয়, `pg` (`node-postgres`)?
- Edge বা স্বল্পস্থায়ী Serverless ফাংশনে HTTP/WebSocket ভিত্তিক `@neondatabase/serverless` লাগে।
- কিন্তু NestJS হলো একটি **long-running Node.js server**—তাই Neon-এর অফিশিয়াল গাইডলাইন অনুযায়ী `pg` (`node-postgres`) + `Pool` ব্যবহার করে কানেকশন রিউইজ করা সবচেয়ে দ্রুত এবং নির্ভরযোগ্য।

---

### ২. Neon Realtime — Sealed Live SQL Queries আর্কিটেকচার

**ফাইল:** `neon.ts`, `src/realtime/realtime.service.ts`, `src/realtime/realtime.controller.ts`, `src/realtime/realtime.module.ts`

#### Neon Realtime কীভাবে কাজ করে এবং কেন "Sealing" ব্যবহার করা হয়?
সাধারণ ওয়েবসকেট চ্যাট বা লাইভ ফিড বানাতে গেলে প্রতিটি টেবিল পরিবর্তনে ম্যানুয়ালি Socket.IO ইভেন্ট এমিট ও সিঙ্ক করতে হয়। **Neon Realtime** সরাসরি PostgreSQL-এর ভেতর থেকে যেকোনো read-only, deterministic SQL কুয়েরিকে লাইভ সাবস্ক্রিপশনে রূপান্তর করে—ডেটাবেসে কোনো `INSERT`, `UPDATE` বা `DELETE` কমিট হলেই সাবস্ক্রাইবাররা অটোমেটিক ডেল্টা আপডেট পেয়ে যায়।

এর সিকিউরিটি মডেল হলো **Query Sealing (Capability Token Pattern)**:
1. **সার্ভারে SQL ডিফাইন ও সিল করা (`RealtimeService`):**
   - `NEON_REALTIME_SECRET` কেবল সার্ভারেই থাকে (কখনো ফ্রন্টএন্ডে পাঠানো হয় না)।
   - `realtime.seal({ query })` লোকাল Web Crypto দিয়ে (কোনো নেটওয়ার্ক কল ছাড়াই) SQL কুয়েরি, প্যারামিটার এবং ডেটাবেস নাম এনক্রিপ্ট ও সাইন করে একটি স্বল্পমেয়াদী (`~60s`) **`SealedLiveQuery`** তৈরি করে (`capability`, `expiresAt`, `queryFingerprint`)।
2. **ফ্রন্টএন্ডে সাবস্ক্রাইব করা (`@neon/realtime/client`):**
   - ক্লায়েন্ট আমাদের NestJS এন্ডপয়েন্ট (`POST /realtime/goals/live`) থেকে `sealedQuery` এবং `realtimeUrl` নেয়।
   - ক্লায়েন্ট SQL বা প্যারামিটার পড়তে বা বদলাতে পারে না—তাই SQL Injection বা অন্য ইউজারের ডেটা দেখার কোনো সুযোগ নেই।
   - কুয়েরির মেয়াদ শেষ হওয়ার আগে ক্লায়েন্ট আবার এন্ডপয়েন্ট কল করে `renew()` করে নেয়।
3. **নিয়মাবলি (Best Practices):**
   - লাইভ কুয়েরি অবশ্যই read-only ও **deterministic** হতে হবে (`now()` বা `gen_random_uuid()` কুয়েরির ভেতরে রাখা যাবে না—প্যারামিটার হিসেবে পাঠাতে হবে)।
   - টেবিলে Primary Key থাকতে হবে এবং **Row-Level Security (RLS) বন্ধ** রাখতে হবে; এর বদলে অথরাইজেশন কুয়েরির `WHERE` / `INNER JOIN` ক্লজেই (যেমন `user_id = $1`) দিতে হয়।
   - `debugMode` কেবল `development` এনভায়রনমেন্টে চালু থাকবে, `production`-এ নয়।
   - `OnModuleDestroy` হুকের মাধ্যমে সার্ভার বন্ধ হলে `this.realtime.close()` কল করে WebSocket কানেকশন পরিষ্কারভাবে বন্ধ করা হয়।

---

### ৩. Unified Health Endpoint (`GET /health`)

**ফাইল:** `src/app.controller.ts`

- `Promise.all([prismaService.isHealthy(), realtimeService.isHealthy()])` দিয়ে একসাথে দুটি ওয়্যার্ড সার্ভিস (Neon Postgres-এ `SELECT 1` এবং Neon Realtime-এ লাইভ সাবস্ক্রিপশন প্রোব) যাচাই করা হয়।
- সব ঠিক থাকলে `{ status: "ok", services: { postgres: "up", realtime: "up" }, database: "neondb" }` রিটার্ন করে।

---

### ৪. Neon Infrastructure as Code ও Branch-First Workflow

**ফাইল:** `neon.ts`

- `neon.ts` হলো TypeScript-ভিত্তিক Infrastructure-as-Code ফাইল (Terraform-এর মতো), যেখানে প্রজেক্টের সার্ভিস (`preview.realtime: true`) এবং ব্রাঞ্চ পলিসি (নতুন ডেভ ব্রাঞ্চের `ttl: "7d"`) ডিক্লেয়ার করা থাকে।
- দরকারি কমান্ড:
  ```bash
  neon status                  # লাইভ ব্রাঞ্চ ও সার্ভিস স্ট্যাটাস দেখতে
  neon config plan             # পরিবর্তনের ড্রাই-রান দেখতে
  neon deploy                  # neon.ts অ্যাপ্লাই করে .env-এ ভ্যারিয়েবল পুল করতে
  neon checkout dev --create   # ফিচার ডেভেলপমেন্টের জন্য নতুন আইসোলেটেড ব্রাঞ্চ তৈরি করতে
  neon diff                    # প্যারেন্ট ব্রাঞ্চের সাথে স্কিমা ডিফ দেখতে
  ```

---

## মডিউল ৩: Production-Grade Security, Global Pipeline, Guards ও Standardized API Utils

এই ধাপে আমরা প্রোডাকশন-গ্রেড NestJS অ্যাপ্লিকেশনের সবচেয়ে গুরুত্বপূর্ণ **Request Lifecycle Utilities** গুলো `src/common/` ফোল্ডারে ও `src/main.ts`-এ সেটআপ করেছি।

### NestJS Request Lifecycle — কোনটা কখন চলে?

একটি HTTP রিকোয়েস্ট সার্ভারে এলে ঠিক এই ক্রমে (order) প্রতিটি লেয়ার পার হয়:

```text
Client Request
  │
  ▼
1. Middleware      → Helmet (Security Headers) → CookieParser → CORS
  │
  ▼
2. Guards          → AuthGuard (JWT যাচাই) → RolesGuard (USER / ADMIN রোল চেক)
  │
  ▼
3. Interceptors    → (রিকোয়েস্ট কন্ট্রোলারে যাওয়ার আগে)
  │
  ▼
4. Pipes           → StandardSchemaValidationPipe (Zod দিয়ে DTO ভ্যালিডেশন)
  │
  ▼
5. Controller/Svc  → আসল বিজনেস লজিক + Prisma / Realtime কুয়েরি
  │
  ▼
6. Interceptors    → TransformInterceptor (রেসপন্সকে { success, statusCode, data, meta? } ফরম্যাটে র‍্যাপ)
  │
  ▼
7. ExceptionFilter → HttpExceptionFilter (যেকোনো এরর হলে সুন্দর ও নিরাপদ JSON এরর রিটার্ন)
  │
  ▼
Client Response
```

---

### ১. Bootstrap Security, CORS, Global Prefix ও API Versioning (`src/main.ts`)

1. **`app.use(helmet())` (HTTP Security Headers):**
   - **কেন?** ডিফল্ট Express সার্ভারে `X-Powered-By: Express` হেডার লিক হয় এবং ক্লিকজ্যাকিং, XSS, MIME-sniffing অ্যাটাকের ঝুঁকি থাকে।
   - **কীভাবে?** Helmet এক লাইনেই `X-Content-Type-Options: nosniff`, `X-Frame-Options`, `Strict-Transport-Security` ইত্যাদি ইন্ডাস্ট্রি-স্ট্যান্ডার্ড সিকিউরিটি হেডার যোগ করে।

2. **`app.use(cookieParser())`:**
   - **কেন?** ফ্রন্টএন্ডে JWT টোকেন `localStorage`-এ রাখলে XSS অ্যাটাকের ঝুঁকি থাকে। অনেক নিরাপদ উপায় হলো `HttpOnly` কুকিতে `accessToken` / `refreshToken` পাঠানো।
   - **কীভাবে?** `cookieParser()` রিকোয়েস্টের `Cookie` হেডার পার্স করে `request.cookies` অবজেক্ট বানিয়ে দেয়, যা আমাদের `AuthGuard` সরাসরি পড়তে পারে।

3. **`app.enableCors({ origin: corsOrigins, credentials: true, ... })`:**
   - **কেন?** ব্রাউজার সিকিউরিটির কারণে ভিন্ন ডোমেইন/পোর্ট (যেমন `http://localhost:5173`) থেকে API কল করতে CORS অনুমোদন লাগে।
   - **কীভাবে?** `.env`-এর `CORS_ORIGINS` (কমা দিয়ে একাধিক অরিজিন দেওয়া যায়) Zod দিয়ে অ্যারে বানিয়ে এখানে পাস করা হয়েছে। `credentials: true` থাকায় ব্রাউজার কুকি ও `Authorization` হেডার পাঠাতে পারে।

4. **`app.setGlobalPrefix('api')` ও `app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' })`:**
   - **কেন?** ভবিষ্যতে যদি কোনো ব্রেকিং চেঞ্জ আনতে হয়, পুরোনো মোবাইল/ওয়েব অ্যাপ না ভেঙে `/api/v1/...`-এর পাশাপাশি `/api/v2/...` চালানো যাবে।
   - **ফলাফল:** এখন সব রুট অটোমেটিক `/api/v1/...` হয়ে গেছে (যেমন `GET /api/v1/health`, `POST /api/v1/realtime/goals/live`)।

---

### ২. Global DI Registration (`src/common/common.module.ts`)

**কেন `main.ts`-এ `app.useGlobalFilters(new HttpExceptionFilter())` না লিখে `APP_FILTER` / `APP_INTERCEPTOR` / `APP_PIPE` ব্যবহার করেছি?**
- `new HttpExceptionFilter()` করে বানালে NestJS-এর **Dependency Injection (DI)** কাজ করে না—ফলে তার ভেতর `ConfigService` বা অন্য সার্ভিস ইনজেক্ট করা যায় না।
- `CommonModule`-এ `{ provide: APP_FILTER, useClass: HttpExceptionFilter }` এবং `{ provide: APP_INTERCEPTOR, useClass: TransformInterceptor }` রেজিস্টার করায়:
  1. NestJS নিজেই `ConfigService<EnvConfig, true>` ইনজেক্ট করে দেয়।
  2. E2E টেস্টে (`AppModule` দিয়ে টেস্ট করলেও) গ্লোবাল ফিল্টার, ইন্টারসেপ্টর এবং পাইপ অটোমেটিক কাজ করে!
- এর সাথে NestJS v12-এর **`StandardSchemaValidationPipe({ transform: true })`** (`APP_PIPE`) যুক্ত করা হয়েছে, যাতে সামনে যেকোনো কন্ট্রোলারে `@Body({ schema: myZodSchema })` লিখলেই অটো ভ্যালিডেশন হয়ে যায়।

---

### ৩. Standardized Response — `TransformInterceptor` ও Pagination Helper

**ফাইল:** `src/common/interceptors/transform.interceptor.ts`, `src/common/utils/pagination.util.ts`, `src/common/interfaces/api-response.interface.ts`

#### কেন ব্যবহার করা হয়েছে?
ফ্রন্টএন্ড বা মোবাইল অ্যাপের ডেভেলপারদের জন্য সবচেয়ে স্বস্তির বিষয় হলো প্রতিটি API রেসপন্সের একই স্ট্রাকচার থাকা।

- **সাধারণ রেসপন্স** (কন্ট্রোলার শুধু `{ id: '1', title: 'Learn NestJS' }` রিটার্ন করবে):
  ```json
  {
    "success": true,
    "statusCode": 200,
    "data": { "id": "1", "title": "Learn NestJS" }
  }
  ```
- **প্যাজিনেটেড রেসপন্স** (সার্ভিস থেকে `createPaginatedResult(items, page, limit, total)` রিটার্ন করলে):
  ```json
  {
    "success": true,
    "statusCode": 200,
    "data": [ ... ],
    "meta": {
      "page": 1,
      "limit": 10,
      "total": 25,
      "totalPages": 3,
      "hasNextPage": true,
      "hasPreviousPage": false
    }
  }
  ```

---

### ৪. Production-Safe Error Handling — `HttpExceptionFilter`

**ফাইল:** `src/common/filters/http-exception.filter.ts`

#### কী কী অ্যাডভান্সড সুবিধা রয়েছে?
1. **Standard Error Format (`ApiErrorResponse`):**
   ```json
   {
     "success": false,
     "statusCode": 400,
     "message": "Validation failed",
     "errors": ["email must be valid"],
     "timestamp": "2026-12-21T13:50:00.000Z",
     "path": "/api/v1/auth/register"
   }
   ```
2. **Prisma Error Mapping:**
   - `P2002` (Duplicate unique value, যেমন একই ইমেইলে দ্বিতীয়বার রেজিস্ট্রেশন) → অটোমেটিক `409 Conflict`।
   - `P2025` (Record not found) → অটোমেটিক `404 Not Found`।
   - `P2003` / `P2014` (Foreign key / relation constraint error) → `400 Bad Request`।
3. **Production Error Masking (Security):**
   - `NODE_ENV=development`-এ ডিবাগ করার জন্য আসল এরর মেসেজ দেখায়।
   - `NODE_ENV=production`-এ অপ্রত্যাশিত এররের বিস্তারিত শুধু সার্ভার লগে (`Logger`) রাখে, আর ক্লায়েন্টকে কেবল `"Internal server error"` পাঠায় যাতে ডেটাবেস স্ট্রাকচার বা সিক্রেট লিক না হয়।

---

### ৫. Authentication ও Role-Based Access Control (RBAC)

**ফাইল:**
- `src/common/guards/auth.guard.ts`
- `src/common/guards/roles.guard.ts`
- `src/common/decorators/roles.decorator.ts`
- `src/common/decorators/public.decorator.ts`
- `src/common/decorators/current-user.decorator.ts`
- `src/common/interfaces/auth.interface.ts`

#### কীভাবে কাজ করে?
1. **`AuthGuard`:**
   - প্রথমে `Reflector` দিয়ে দেখে রুটটিতে `@Public()` ডেকোরেটর আছে কিনা—থাকলে সরাসরি ঢুকতে দেয়।
   - নাহলে `Authorization: Bearer <token>` হেডার অথবা `HttpOnly` কুকি (`accessToken` বা `token`) থেকে JWT টোকেন বের করে।
   - `ConfigService`-এর `JWT_SECRET` দিয়ে ভেরিফাই করে `request.user`-এ টাইপ-সেফ `JwtPayload` (`sub`, `email`, `role`, `sessionId`) বসিয়ে দেয়।
2. **`RolesGuard` + `@Roles(...)`:**
   - `Reflector`-এর `getAllAndOverride` দিয়ে মেথড বা ক্লাস লেভেলের `@Roles(Role.ADMIN)` পড়ে নেয়।
   - `Role` সরাসরি Prisma-এর জেনারেটেড `enum Role { USER, ADMIN }` থেকে টাইপ করা—তাই টাইপো হওয়ার কোনো সুযোগ নেই!
   - রোল না মিললে `403 ForbiddenException` দেয়।
3. **`@CurrentUser()` Parameter Decorator:**
   - প্রতিটি কন্ট্রোলারে `@Req() req: AuthenticatedRequest` না লিখে সরাসরি ইউজার বা তার আইডি নেওয়া যায়।

#### কন্ট্রোলারে ব্যবহারের উদাহরণ:
```ts
import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  AuthGuard,
  CurrentUser,
  Public,
  Roles,
  RolesGuard,
  type JwtPayload,
} from '../common/index.js';
import { Role } from '../generated/prisma/client.js';

@Controller('admin')
@UseGuards(AuthGuard, RolesGuard)
export class AdminController {
  @Get('dashboard')
  @Roles(Role.ADMIN)
  getDashboard(@CurrentUser() admin: JwtPayload) {
    return { adminId: admin.sub, role: admin.role };
  }

  @Get('public-stats')
  @Public()
  getPublicStats() {
    return { activeUsers: 120 };
  }
}
```

---

## মডিউল ৪: Express Middleware → NestJS Multi-Layer Security Guards (`x-api-key` + `x-api-access-token` + JWT)

প্রোটেক্টেড রুটে কেবল JWT নয়, পাশাপাশি `x-api-key` ও `x-api-access-token` হেডার যাচাই করার জন্য Express-এর দুটি মিডলওয়্যারকে আধুনিক, প্রোডাকশন-গ্রেড NestJS Guard এবং Composed Decorator-এ রূপান্তর করা হয়েছে।

**ফাইলসমূহ:**
- `src/common/utils/crypto.util.ts`
- `src/common/guards/api-key.guard.ts`
- `src/common/guards/api-access-token.guard.ts`
- `src/common/decorators/protected.decorator.ts`
- `src/main.ts` (CORS `allowedHeaders`-এ `x-api-key` ও `x-api-access-token` যুক্ত)

---

### ১. কেন Express Middleware-এর বদলে NestJS Guard ব্যবহার করা হয়েছে?

| বিষয় | Express Middleware | NestJS Guard (`CanActivate`) |
|---|---|---|
| **Route Metadata (`@Public`, `@Roles`)** | পাওয়া যায় না | `Reflector` ও `ExecutionContext` দিয়ে সহজেই পড়া যায় |
| **Dependency Injection** | ম্যানুয়ালি config ইমপোর্ট করতে হয় | সরাসরি `ConfigService` ও `Reflector` ইনজেক্ট হয় |
| **Error Handling** | `next(error)` লিখতে হয় | `throw new UnauthorizedException(...)` দিলেই `HttpExceptionFilter` ধরে নেয় |
| **Per-Route / Per-Controller Control** | রাউটারে আলাদা করে বসাতে হয় | এক লাইনে `@Protected()` বা `@UseGuards(...)` দেওয়া যায় |

---

### ২. Timing Attack প্রতিরোধ — `crypto.timingSafeEqual` (`src/common/utils/crypto.util.ts`)

সাধারণত `apiKey === expectedKey` দিয়ে তুলনা করলে JavaScript প্রথম যে অক্ষরটি অমিল পায় সেখানেই লুপ থামিয়ে দেয়। অ্যাডভান্সড অ্যাটাকাররা রেসপন্স টাইমের মাইক্রোসেকেন্ড পার্থক্য মেপে ধীরে ধীরে কী-টি অনুমান করে ফেলতে পারে (**Timing Side-Channel Attack**)।

তাই আমরা `safeCompareStrings(provided, expected)` লিখেছি:
```ts
const providedDigest = createHash('sha256').update(provided).digest();
const expectedDigest = createHash('sha256').update(expected).digest();
return timingSafeEqual(providedDigest, expectedDigest);
```
দুটো স্ট্রিংকে প্রথমে SHA-256 হ্যাশ করে সমান ৩২-বাইট বাফার বানানো হয় এবং তারপর `timingSafeEqual` দিয়ে **constant-time** তুলনা করা হয়—ফলে কী-এর দৈর্ঘ্য বা অক্ষর কিছুই সময় দিয়ে বোঝা সম্ভব নয়।

---

### ৩. Guard Composition (`@Protected()`) ও Fast-Fail Execution Order

প্রতিটি প্রোটেক্টেড রুটে বারবার ৪টি ডেকোরেটর না লিখে NestJS-এর `applyDecorators()` দিয়ে একটি কম্পোজড ডেকোরেটর **`@Protected(...roles)`** তৈরি করা হয়েছে:

```ts
// চেইন অর্ডার (Fast-Fail):
// ১. ApiKeyGuard         → x-api-key চেক করে
// ২. ApiAccessTokenGuard → x-api-access-token (raw বা "Bearer <token>") চেক করে
// ৩. AuthGuard           → JWT (Bearer হেডার বা HttpOnly কুকি) ভেরিফাই করে
// ৪. RolesGuard          → @Protected(Role.ADMIN) দেওয়া থাকলে রোল চেক করে
```

**কেন এই ক্রম (Order) গুরুত্বপূর্ণ?**
প্রথমে হালকা হেডার চেক (`x-api-key`, `x-api-access-token`) চালানো হয়—এগুলো ভুল হলেই সাথে সাথে `401` দিয়ে রিকোয়েস্ট আটকে দেওয়া হয়, ফলে অযথা ভারী JWT ক্রিপ্টোগ্রাফিক ভেরিফিকেশন চালাতে হয় না।

#### কন্ট্রোলারে ব্যবহারের উদাহরণ:
```ts
import { Controller, Get } from '@nestjs/common';
import { CurrentUser, Protected, type JwtPayload } from '../common/index.js';
import { Role } from '../generated/prisma/client.js';

@Controller('goals')
export class GoalsController {
  // যেকোনো লগইন ইউজার (USER বা ADMIN) — x-api-key + x-api-access-token + JWT লাগবে
  @Get()
  @Protected()
  getMyGoals(@CurrentUser('sub') userId: string) {
    return { userId };
  }

  // কেবল ADMIN — x-api-key + x-api-access-token + JWT + ADMIN রোল লাগবে
  @Get('admin/overview')
  @Protected(Role.ADMIN)
  getAdminOverview(@CurrentUser() admin: JwtPayload) {
    return { adminId: admin.sub };
  }
}
```

> **CORS টিপস:** ব্রাউজার থেকে কাস্টম হেডার (`x-api-key`, `x-api-access-token`) পাঠালে ব্রাউজার আগে `OPTIONS` Preflight রিকোয়েস্ট পাঠায়। `src/main.ts`-এর `enableCors({ allowedHeaders: [...] })`-এ এই দুটি হেডার যুক্ত না থাকলে ব্রাউজার রিকোয়েস্ট ব্লক করে দেয়—তাই আমরা `main.ts`-এও এগুলো যুক্ত করে দিয়েছি।
