import { handleApi } from '@/server/api';

export async function call<T = never>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await handleApi(
    new Request(`http://localhost:3000/api/${path}`, {
      method,
      headers: { host: 'localhost:3000', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
  const text = await response.text();
  const json = response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null;
  return { status: response.status, data: json?.data as T, error: json?.error as { code: string; message: string }, text };
}
