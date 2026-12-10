import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

type YouifyDb = NodePgDatabase<typeof schema>;

const globalForDb = globalThis as unknown as {
  pgPool: Pool | undefined;
  drizzleDb: YouifyDb | undefined;
};

function createPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is not set. Connect Neon via the Vercel Integration or set DATABASE_URL in .env.local."
    );
  }

  return new Pool({
    connectionString,
    // Keep serverless pools lean (Neon's built-in PgBouncer pooler handles high concurrency)
    max: Number(process.env.PG_POOL_MAX ?? 5),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    // Allows Vercel serverless functions & Neon scale-to-zero to release idle sockets cleanly
    allowExitOnIdle: true,
  });
}

export function getPool(): Pool {
  if (!globalForDb.pgPool) {
    globalForDb.pgPool = createPool();
  }
  return globalForDb.pgPool;
}

export function getDb(): YouifyDb {
  if (!globalForDb.drizzleDb) {
    globalForDb.drizzleDb = drizzle(getPool(), { schema });
  }
  return globalForDb.drizzleDb;
}

// Lazy proxy so importing `@/db` during Next.js build never throws before DATABASE_URL is available
export const db: YouifyDb = new Proxy({} as YouifyDb, {
  get(_target, prop, receiver) {
    const instance = getDb();
    const value = Reflect.get(instance, prop, receiver);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});

export * from "./schema";
