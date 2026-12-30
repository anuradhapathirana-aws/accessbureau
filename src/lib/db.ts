import pg from "pg";

// Dates and local timestamps stay as strings; all "today" logic runs in UK time.
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(1114, (v) => v);

const g = globalThis as unknown as { pool?: pg.Pool };
export function pool(): pg.Pool {
  if (!g.pool) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
    g.pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, options: "-c timezone=Europe/London" });
  }
  return g.pool;
}
export type Db = pg.Pool | pg.PoolClient;

export async function rows<T = any>(sql: string, params: unknown[] = [], db: Db = pool()): Promise<T[]> {
  return (await db.query(sql, params)).rows as T[];
}
export async function one<T = any>(sql: string, params: unknown[] = [], db: Db = pool()): Promise<T | undefined> {
  return (await rows<T>(sql, params, db))[0];
}
export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query("begin");
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}
