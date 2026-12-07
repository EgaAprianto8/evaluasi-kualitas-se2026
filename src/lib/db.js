/** Neon / Lakebase Postgres client pool (node-postgres + Vercel Fluid compute). */

import pg from "pg";
import { attachDatabasePool } from "@vercel/functions";

const { Pool, Client } = pg;

const POOL_KEY = "__se2026PgPool";

export function isDbConfigured() {
  return Boolean(process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED);
}

function normalizePgConnectionString(raw) {
  const urlStr = String(raw || "").trim();
  if (!urlStr) return "";
  try {
    const parsed = new URL(urlStr);
    const mode = parsed.searchParams.get("sslmode");
    if ((mode === "require" || mode === "prefer" || mode === "verify-ca") && !parsed.searchParams.has("uselibpqcompat")) {
      parsed.searchParams.set("sslmode", "verify-full");
    }
    return parsed.toString();
  } catch {
    return urlStr;
  }
}

export function getPooledDatabaseUrl() {
  return normalizePgConnectionString(process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED || "");
}

export function getDirectDatabaseUrl() {
  return normalizePgConnectionString(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || "");
}

/** Shared global Pool bound to pooled DATABASE_URL for Next.js / Vercel Fluid compute. */
export function getPool() {
  const connectionString = getPooledDatabaseUrl();
  if (!connectionString) {
    throw new Error("DATABASE_URL belum dikonfigurasi pada environment server.");
  }
  if (!globalThis[POOL_KEY]) {
    const pool = new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 10000,
    });
    pool.on("error", (err) => {
      console.error("Postgres idle pool error:", err?.message || err);
    });
    try {
      attachDatabasePool(pool);
    } catch {
      // Safe no-op outside Vercel Fluid compute runtime
    }
    globalThis[POOL_KEY] = pool;
  }
  return globalThis[POOL_KEY];
}

/** Direct single client for DDL / migrations using unpooled connection string. */
export function createDirectClient() {
  const connectionString = getDirectDatabaseUrl();
  if (!connectionString) {
    throw new Error("DATABASE_URL_UNPOOLED / DATABASE_URL belum dikonfigurasi.");
  }
  return new Client({
    connectionString,
    connectionTimeoutMillis: 10000,
  });
}

export async function query(text, params = []) {
  return getPool().query(text, params);
}

export async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
