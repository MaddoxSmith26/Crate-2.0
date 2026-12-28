/**
 * Supabase Edge Function "discogs".
 *
 * Discogs refuses every request without a token, and a token must never be
 * inside the app, where anyone could read it. So the app asks this function,
 * and this function adds the token from the secret DISCOGS_TOKEN.
 *
 * It only answers signed-in Crate users, and only makes three fixed kinds of
 * read request. It cannot be used to reach any other Discogs address.
 *
 * Deploy: Supabase dashboard, Edge Functions, Deploy a new function, Via
 * Editor. Name it exactly "discogs", paste this whole file, deploy.
 */
declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response>): void };

const API = 'https://api.discogs.com';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const isId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** Turns a request into one of three Discogs addresses, or null. */
function discogsPath(body: Record<string, unknown>): string | null {
  if (body.kind === 'versions' && isId(body.masterId)) {
    const page = isId(body.page) && body.page <= 3 ? body.page : 1;
    return `/masters/${body.masterId}/versions?per_page=100&page=${page}&sort=released&sort_order=asc`;
  }
  if (body.kind === 'release' && isId(body.releaseId)) return `/releases/${body.releaseId}`;
  if (body.kind === 'search' && typeof body.artist === 'string' && typeof body.title === 'string') {
    const artist = encodeURIComponent(body.artist.slice(0, 200));
    const title = encodeURIComponent(body.title.slice(0, 200));
    return `/database/search?type=master&per_page=5&artist=${artist}&release_title=${title}`;
  }
  return null;
}

/** Asks Supabase Auth who is calling. The public app key alone is not enough. */
async function isSignedIn(req: Request): Promise<boolean> {
  const authorization = req.headers.get('authorization');
  const apikey = req.headers.get('apikey');
  if (!authorization || !apikey) return false;
  const response = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/user`, { headers: { authorization, apikey } });
  return response.ok;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' });
  if (!(await isSignedIn(req))) return reply(401, { error: 'not_signed_in' });

  const token = Deno.env.get('DISCOGS_TOKEN');
  if (!token) return reply(503, { error: 'token_missing' });

  const body = await req.json().catch(() => null);
  const path = body && typeof body === 'object' ? discogsPath(body as Record<string, unknown>) : null;
  if (!path) return reply(400, { error: 'bad_request' });

  const response = await fetch(`${API}${path}`, {
    headers: { Authorization: `Discogs token=${token.trim()}`, 'User-Agent': 'CrateFamilyApp/1.0 +https://github.com/MaddoxSmith26/Crate-2.0', Accept: 'application/json' },
  });
  if (response.ok) return reply(200, await response.json());
  if (response.status === 401 || response.status === 403) return reply(503, { error: 'token_refused' });
  if (response.status === 404) return reply(404, { error: 'not_found' });
  if (response.status === 429) return reply(429, { error: 'busy' });
  return reply(502, { error: 'discogs_unavailable' });
});
