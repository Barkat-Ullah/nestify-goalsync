import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

// Neon best practice: use the direct (unpooled) URL for schema migrations
// so Prisma Migrate avoids PgBouncer transaction-mode limitations.
const migrationDatabaseUrl =
  process.env.DATABASE_URL_UNPOOLED ?? env('DATABASE_URL');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: migrationDatabaseUrl,
  },
});
