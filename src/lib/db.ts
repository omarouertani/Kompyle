import fs from "fs";
import path from "path";
import { Pool } from "pg";
import type { PGlite } from "@electric-sql/pglite";

/**
 * Database access, with two interchangeable backends:
 *
 * - `DATABASE_URL` is set (Docker Compose, a server, `npm run dev` with
 *   `.env.local`) → a regular PostgreSQL server through `pg`.
 * - `DATABASE_URL` is not set (desktop app, `npm run dev` without a database)
 *   → PGlite, the real PostgreSQL compiled to WebAssembly, running in this
 *   process and storing its files in `KOMPYLE_DATA_DIR` (default
 *   `./.kompyle-data`). The schema (`scripts/init.sql`) is applied at startup.
 *
 * Both expose the same `query(text, params)` → `{ rows, rowCount }` API, so the
 * API routes do not know which one they use.
 */

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface Db {
  close?(): Promise<void>;
  transaction?<T>(run: (connection: Db) => Promise<T>): Promise<T>;
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
}

function createPgDb(connectionString: string): Db {
  const pool = new Pool({ connectionString });
  return {
    close: () => pool.end(),
    async transaction<T>(run: (connection: Db) => Promise<T>) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await run({
          async query<R>(text: string, params?: unknown[]) {
            const res = await client.query(text, params);
            return { rows: res.rows as R[], rowCount: res.rowCount ?? res.rows.length };
          },
        });
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
    async query<T>(text: string, params?: unknown[]) {
      const res = await pool.query(text, params);
      return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
    },
  };
}

function readSchema(): string {
  // `scripts/init.sql` is the single schema source for both backends. It is
  // copied next to the standalone server by `outputFileTracingIncludes`.
  // `turbopackIgnore` keeps the bundler from tracing the whole project folder.
  const file = path.join(/* turbopackIgnore: true */ process.cwd(), "scripts", "init.sql");
  if (!fs.existsSync(file)) {
    throw new Error(`Database schema not found: ${file}`);
  }
  return fs.readFileSync(file, "utf-8");
}

function createEmbeddedDb(dataDir: string): Db {
  let ready: Promise<PGlite> | null = null;

  const open = () => {
    ready ??= (async () => {
      fs.mkdirSync(dataDir, { recursive: true });
      const { PGlite } = await import("@electric-sql/pglite");
      const db = await PGlite.create(dataDir);
      await db.exec(readSchema());
      return db;
    })().catch((err) => {
      ready = null; // retry on the next request
      throw err;
    });
    return ready;
  };

  return {
    async close() { await (await ready)?.close(); },
    async transaction<T>(run: (connection: Db) => Promise<T>) {
      const db = await open();
      return db.transaction((tx) => run({
        async query<R>(text: string, params?: unknown[]) {
          const res = await tx.query<R>(text, params);
          return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
        },
      }));
    },
    async query<T>(text: string, params?: unknown[]) {
      const db = await open();
      const res = await db.query<T>(text, params);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
  };
}

function createDb(): Db {
  if (process.env.DATABASE_URL) return createPgDb(process.env.DATABASE_URL);
  const dataDir = path.resolve(
    /* turbopackIgnore: true */ process.env.KOMPYLE_DATA_DIR || ".kompyle-data",
  );
  return createEmbeddedDb(dataDir);
}

// One instance per process (survives hot reloads in development).
const globalForDb = globalThis as unknown as { kompyleDb?: Db };
const db = (globalForDb.kompyleDb ??= createDb());

export default db;
