import { readFile, readdir } from 'node:fs/promises';
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';

export const databaseURL = () => process.env.DATABASE_URL ?? 'postgres://karigar:karigar-local@127.0.0.1:5432/karigar';
export const pool = new Pool({ connectionString: databaseURL() });
export const orm = drizzle(pool);
export type DB = Pick<PoolClient, 'query'>;

export async function transaction<T>(work: (db: DB) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function one<T extends QueryResultRow>(db: DB, sql: string, params: readonly unknown[] = []): Promise<T | undefined> {
  const result: QueryResult<T> = await db.query(sql, [...params]);
  return result.rows[0];
}
export const json = (data: unknown) => JSON.stringify(data);

export async function migrate() {
  const directory = new URL('../../migrations/', import.meta.url);
  const files = (await readdir(directory)).filter(file => /^\d{4}_.*\.sql$/.test(file)).sort();
  await transaction(async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(13001991)');
    await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    for (const name of files) {
      if (await one(db, 'SELECT name FROM schema_migrations WHERE name=$1', [name])) continue;
      await db.query(await readFile(new URL(name, directory), 'utf-8'));
      await db.query('INSERT INTO schema_migrations(name) VALUES ($1)', [name]);
      console.log('Applied', name);
    }
  });
}
