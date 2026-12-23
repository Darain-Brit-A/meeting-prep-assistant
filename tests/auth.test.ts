import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleApi } from '@/server/api';
import { resetLoginLimit } from '@/server/auth';
import { openDatabase, setDb } from '@/server/db';
import { call } from './helpers';

beforeEach(() => {
  setDb(openDatabase(':memory:'));
  resetLoginLimit();
  process.env.APP_PASSWORD = 'correct horse battery';
});
afterEach(() => delete process.env.APP_PASSWORD);

async function signIn(password: string) {
  const response = await handleApi(new Request('http://localhost:3000/api/login', {
    method: 'POST', headers: { host: 'localhost:3000', 'content-type': 'application/json' }, body: JSON.stringify({ password }),
  }));
  return { status: response.status, cookie: response.headers.get('set-cookie') ?? '' };
}

describe('password protection', () => {
  it('is off without APP_PASSWORD', async () => {
    delete process.env.APP_PASSWORD;
    expect((await call('GET', 'meetings')).status).toBe(200);
  });

  it('refuses every data route without a session', async () => {
    for (const path of ['meetings', 'participants', 'export', 'status']) {
      expect((await call('GET', path)).error.code, path).toBe('SIGN_IN');
    }
    expect((await call('POST', 'meetings', {})).status).toBe(401);
  });

  it('sets an HttpOnly cookie for the right password, which opens the app', async () => {
    const { status, cookie } = await signIn('correct horse battery');
    expect(status).toBe(201);
    expect(cookie).toMatch(/HttpOnly; SameSite=Lax/);
    const pair = cookie.split(';')[0];
    expect((await call('GET', 'meetings', undefined, { cookie: pair })).status).toBe(200);
    expect((await call('GET', 'meetings', undefined, { cookie: `${pair}0` })).status).toBe(401);
    process.env.APP_PASSWORD = 'changed';
    expect((await call('GET', 'meetings', undefined, { cookie: pair })).status).toBe(401);
  });

  it('limits guessing', async () => {
    for (let i = 0; i < 10; i++) expect((await signIn('nope')).status).toBe(401);
    expect((await signIn('correct horse battery')).status).toBe(429);
  });
});
