/** Runs the real Edge Function file with a stand-in Deno and network. */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

let handler: (req: Request) => Promise<Response>;
let env: Record<string, string | undefined>;
const calls: { url: string; headers: Record<string, string> }[] = [];
let discogsStatus = 200;

beforeAll(async () => {
  vi.stubGlobal('Deno', { env: { get: (name: string) => env[name] }, serve: (h: typeof handler) => { handler = h; } });
  vi.stubGlobal('fetch', async (url: string, init: { headers: Record<string, string> }) => {
    calls.push({ url, headers: init.headers });
    if (url.includes('/auth/v1/user')) return new Response('{}', { status: init.headers.authorization === 'Bearer good' ? 200 : 401 });
    return new Response(JSON.stringify({ ok: true }), { status: discogsStatus });
  });
  const path = '../supabase/functions/discogs/index.ts';
  await import(/* @vite-ignore */ path);
});
beforeEach(() => {
  calls.length = 0;
  discogsStatus = 200;
  env = { SUPABASE_URL: 'https://p.supabase.co', DISCOGS_TOKEN: 'secret-token' };
});

const post = (body: unknown, auth: string | null = 'Bearer good') =>
  handler(new Request('https://p.supabase.co/functions/v1/discogs', {
    method: 'POST', body: JSON.stringify(body), headers: { apikey: 'public', ...(auth ? { authorization: auth } : {}) },
  }));
const discogsCalls = () => calls.filter((c) => c.url.startsWith('https://api.discogs.com'));

describe('discogs Edge Function', () => {
  it('refuses callers who are not signed in, before touching Discogs', async () => {
    for (const auth of [null, 'Bearer bad', 'Bearer public']) expect((await post({ kind: 'release', releaseId: 1 }, auth)).status).toBe(401);
    expect(discogsCalls()).toEqual([]);
  });

  it('builds the three allowed requests and sends the token in a header, never the address', async () => {
    await post({ kind: 'versions', masterId: 10362, page: 2 });
    await post({ kind: 'release', releaseId: 5 });
    await post({ kind: 'search', artist: 'AC/DC & co', title: 'x?type=user' });
    expect(discogsCalls().map((c) => c.url)).toEqual([
      'https://api.discogs.com/masters/10362/versions?per_page=100&page=2&sort=released&sort_order=asc',
      'https://api.discogs.com/releases/5',
      'https://api.discogs.com/database/search?type=master&per_page=5&artist=AC%2FDC%20%26%20co&release_title=x%3Ftype%3Duser',
    ]);
    for (const call of discogsCalls()) expect(call.headers.Authorization).toBe('Discogs token=secret-token');
  });

  it('refuses anything else', async () => {
    for (const bad of [null, {}, { kind: 'release', releaseId: '5/../../users/me' }, { kind: 'release', releaseId: -1 }, { kind: 'versions' }, { kind: 'delete', releaseId: 1 }]) {
      expect((await post(bad)).status).toBe(400);
    }
    expect(discogsCalls()).toEqual([]);
  });

  it('explains a missing or refused token without revealing it', async () => {
    env.DISCOGS_TOKEN = undefined;
    expect(await (await post({ kind: 'release', releaseId: 1 })).json()).toEqual({ error: 'token_missing' });
    env.DISCOGS_TOKEN = 'secret-token';
    discogsStatus = 401;
    const text = await (await post({ kind: 'release', releaseId: 1 })).text();
    expect(text).toBe('{"error":"token_refused"}');
  });

  it('answers the browser preflight', async () => {
    const response = await handler(new Request('https://p.supabase.co/functions/v1/discogs', { method: 'OPTIONS' }));
    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Headers')).toContain('authorization');
  });
});
