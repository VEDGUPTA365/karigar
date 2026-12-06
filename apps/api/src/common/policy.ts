import type { Request } from 'express';
import { z } from 'zod';
import { type DB, one, json, pool } from './db';
import { ApiError, parse, requestId } from './http';
import { demoOverride, isProduction, sha256 } from './security';

export const uuid = z.uuid();
export type ConfigStatus = 'UNSET' | 'TEST_VALUE' | 'APPROVED';
export async function requireConfig(db: DB, keys: string[], req?: Request) {
  const { rows } = await db.query<{ key: string; value: unknown; status: ConfigStatus }>(
    'SELECT key,value,status FROM config_parameters WHERE key=ANY($1::text[])', [keys]);
  const byKey = new Map(rows.map(row => [row.key, row]));
  const configStatus = Object.fromEntries(keys.map(key => [key, byKey.get(key)?.status ?? 'UNSET']));
  if (req?.res) req.res.locals.meta = { ...req.res.locals.meta, configStatus: { ...req.res.locals.meta?.configStatus, ...configStatus } };
  const missingKeys = keys.filter(key => configStatus[key] === 'UNSET' || (configStatus[key] === 'TEST_VALUE' && isProduction() && !demoOverride()));
  if (missingKeys.length) throw new ApiError('FEATURE_DISABLED_UNSET_CONFIG', 503, 'This action is unavailable under the current policy configuration.', { missingKeys });
  return Object.fromEntries(rows.map(row => [row.key, row.value]));
}

export async function audit(db: DB, input: {
  actor: 'user' | 'maker_token' | 'trusted_contact' | 'staff' | 'system' | 'simulator';
  actorId?: string; action: string; entity: string; id?: string; after?: unknown; reason?: string; req?: Request; simulated?: boolean;
}) {
  await db.query(`INSERT INTO audit_log(actor_type,actor_id,action,entity_type,entity_id,after,reason,request_id,is_simulated)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [
    input.actor,input.actorId ?? null,input.action,input.entity,input.id ?? null,json(input.after ?? null),input.reason ?? null,
    input.req ? requestId(input.req) : null,input.simulated ?? false,
  ]);
}
export async function emit(db: DB, type: string, entity: string, id: string, payload: unknown = {}) {
  await db.query('INSERT INTO domain_event_outbox(event_type,aggregate_type,aggregate_id,payload) VALUES ($1,$2,$3,$4)', [type,entity,id,json(payload)]);
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([a],[b]) => a.localeCompare(b)).map(([key, item]) => [key,stable(item)]));
  }
  return value;
}
export async function idempotent<T>(db: DB, req: Request, scope: string, work: (key: string) => Promise<T>): Promise<T> {
  const key = parse(uuid, req.get('Idempotency-Key'));
  const route = req.method + ' ' + (req.route?.path ?? req.path);
  const digest = sha256(json(stable({ params: req.params, body: req.body ?? null }))).toString('hex');
  await db.query(`DELETE FROM idempotency_keys WHERE scope=$1 AND route=$2 AND key=$3 AND expires_at<=now()`, [scope,route,key]);
  await db.query(`INSERT INTO idempotency_keys(scope,route,key,request_hash,locked_at,expires_at)
    VALUES ($1,$2,$3,$4,now(),now()+interval '7 days') ON CONFLICT DO NOTHING`, [scope,route,key,digest]);
  const saved = await one<{ request_hash: string; response_status: number | null; response_body: T }>(db,
    'SELECT request_hash,response_status,response_body FROM idempotency_keys WHERE scope=$1 AND route=$2 AND key=$3 FOR UPDATE', [scope,route,key]);
  if (saved?.request_hash !== digest) throw new ApiError('IDEMPOTENCY_CONFLICT', 409, 'This key was already used for a different request.');
  if (saved.response_status !== null) return saved.response_body;
  const result = await work(key);
  await db.query('UPDATE idempotency_keys SET response_status=$4,response_body=$5 WHERE scope=$1 AND route=$2 AND key=$3',
    [scope,route,key,req.res?.statusCode ?? 200,json(result)]);
  return result;
}
export async function rateLimit(req: Request, label: string, identity: string, limit: number, seconds: number) {
  const key = label + ':' + sha256(identity).toString('hex');
  const row = await one<{ hits: number; retry: number }>(pool, `INSERT INTO rate_limits(key,hits,expires_at)
    VALUES ($1,1,now()+$2*interval '1 second')
    ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN rate_limits.expires_at<=now() THEN 1 ELSE rate_limits.hits+1 END,
    expires_at=CASE WHEN rate_limits.expires_at<=now() THEN excluded.expires_at ELSE rate_limits.expires_at END
    RETURNING hits,ceil(extract(epoch from expires_at-now()))::int AS retry`, [key,seconds]);
  if (row && row.hits > limit) {
    req.res?.setHeader('Retry-After', String(row.retry));
    throw new ApiError('RATE_LIMITED', 429, 'Too many requests. Please try again later.');
  }
}
