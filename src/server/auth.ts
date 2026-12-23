import { createHash, createHmac, scryptSync, timingSafeEqual } from 'node:crypto';
import { AppError } from './errors';

/** Optional single password. Without APP_PASSWORD the app is open to this computer. */
const COOKIE = 'mpa_session';
const LIFETIME_MS = 7 * 86_400_000;
const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60_000;

export const passwordRequired = () => Boolean(process.env.APP_PASSWORD);

let cached: { password: string; key: Buffer } | undefined;
/** Sessions are signed with a key derived from the password, so changing it signs everyone out. */
function key(): Buffer {
  const password = process.env.APP_PASSWORD!;
  if (cached?.password !== password) cached = { password, key: scryptSync(password, 'meeting-prep-session', 32) };
  return cached.key;
}

const sign = (expires: number) => createHmac('sha256', key()).update(String(expires)).digest('base64url');
const digest = (value: string) => createHash('sha256').update(value).digest();
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

export function signedIn(request: Request): boolean {
  if (!passwordRequired()) return true;
  const value = request.headers.get('cookie')?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`))?.[1] ?? '';
  const [expires, signature = ''] = value.split('.');
  return Number(expires) > Date.now() && same(signature, sign(Number(expires)));
}

let failures: number[] = [];
export const resetLoginLimit = () => {
  failures = [];
};

const cookie = (request: Request, value: string, maxAge: number) => {
  const https = new URL(request.url).protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https';
  return `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${https ? '; Secure' : ''}`;
};

export function login(request: Request, password: string): Response {
  const now = Date.now();
  failures = failures.filter((at) => at > now - WINDOW_MS);
  if (failures.length >= MAX_FAILURES) {
    throw new AppError(429, 'TOO_MANY_ATTEMPTS', 'Too many wrong passwords. Wait 15 minutes and try again.');
  }
  if (!passwordRequired() || !same(password, process.env.APP_PASSWORD!)) {
    failures.push(now);
    throw new AppError(401, 'WRONG_PASSWORD', 'That password is not right.');
  }
  const expires = now + LIFETIME_MS;
  return Response.json({ data: null }, {
    status: 201,
    headers: { 'Set-Cookie': cookie(request, `${expires}.${sign(expires)}`, LIFETIME_MS / 1000) },
  });
}

export const logout = (request: Request) =>
  Response.json({ data: null }, { status: 201, headers: { 'Set-Cookie': cookie(request, '', 0) } });
