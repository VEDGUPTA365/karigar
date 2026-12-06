import { argon2, randomBytes, timingSafeEqual, createHash, createHmac } from 'node:crypto';
import { promisify } from 'node:util';
import { ApiError } from './http';

const derive = promisify(argon2);
const argon = { parallelism: 1, memory: 19456, passes: 2, tagLength: 32 };
export const randomToken = () => randomBytes(32).toString('base64url');
export const sha256 = (token: string) => createHash('sha256').update(token).digest();
export function equal(first: string | Buffer, second: string | Buffer) {
  const a = Buffer.from(first);
  const b = Buffer.from(second);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function hashPassword(password: string) {
  const nonce = randomBytes(16);
  const hash = await derive('argon2id', { ...argon, nonce, message: password });
  return ['argon2id', nonce.toString('base64url'), hash.toString('base64url')].join('$');
}
export async function verifyPassword(password: string, stored?: string) {
  const [, salt, hash] = (stored ?? '').split('$');
  const actual = await derive('argon2id', { ...argon, nonce: salt ? Buffer.from(salt, 'base64url') : Buffer.alloc(16), message: password });
  return Boolean(hash && equal(actual, Buffer.from(hash, 'base64url')));
}

export const isProduction = () => process.env.APP_ENV === 'production';
export const demoOverride = () => process.env.DEMO_OVERRIDE === 'true';
export const simulationEnabled = () => process.env.SIMULATION_ALLOWED !== 'false' && (!isProduction() || demoOverride());

export function enforceStartup() {
  if (!simulationEnabled()) throw new Error('The prototype ships simulation adapters and requires a local or explicitly overridden demo environment.');
  if (isProduction() && ['WEBHOOK_SIGNING_SECRET', 'ANON_ACTOR_SALT'].some(key => (process.env[key]?.length ?? 0) < 32)) {
    throw new Error('Set unique signing and anonymous actor secrets with at least 32 characters for a production demo.');
  }
}

const secret = () => process.env.WEBHOOK_SIGNING_SECRET ?? 'karigar-local-development-webhook-secret';
export function signWebhook(body: Buffer, timestamp = Math.floor(Date.now() / 1000)) {
  const signature = createHmac('sha256', secret()).update(String(timestamp)).update('.').update(body).digest('hex');
  return `t=${timestamp},v1=${signature}`;
}
export function verifyWebhook(body: Buffer | undefined, header: string | undefined) {
  const match = /^t=(\d{1,12}),v1=([a-f0-9]{64})$/.exec(header ?? '');
  const ts = Number(match?.[1]);
  if (!body || !match || Math.abs(Date.now() / 1000 - ts) > 300 || !equal(signWebhook(body, ts), header!)) {
    throw new ApiError('SIGNATURE_INVALID', 401, 'The webhook signature is invalid or expired.');
  }
}
