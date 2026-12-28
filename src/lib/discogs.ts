/**
 * Discogs client. Parsing lives in src/domain/discogs.ts.
 *
 * Discogs needs a token for every request, so the app never calls it
 * directly. It calls the "discogs" Supabase Edge Function, which holds the
 * token as a secret (see supabase/functions/discogs/index.ts).
 */
import { parseMasterSearch, parseRelease, parseVersions, sortPressings, type Pressing } from '@/domain/discogs';

import { loadDiscogsLinks } from './musicbrainz';
import { supabase } from './supabase';

type DiscogsRequest =
  | { kind: 'versions'; masterId: number; page: number }
  | { kind: 'release'; releaseId: number }
  | { kind: 'search'; artist: string; title: string };

const MESSAGES: Record<string, string> = {
  not_signed_in: 'Please sign in again to look up pressings.',
  token_missing: 'Discogs is not connected yet. Add the DISCOGS_TOKEN secret in Supabase.',
  token_refused: 'Discogs refused the token. Check the DISCOGS_TOKEN secret in Supabase.',
  not_found: 'Discogs does not have that record.',
  busy: 'Discogs is busy. Wait a minute and try again.',
};

async function ask(request: DiscogsRequest): Promise<unknown> {
  if (!supabase) throw new Error('Supabase is not set up yet.');
  const { data, error } = await supabase.functions.invoke('discogs', { body: request });
  if (!error) return data;
  const response = (error as { context?: unknown }).context;
  let code = '';
  if (response instanceof Response) {
    code = ((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? '';
    if (!code && response.status === 404) throw new Error('Discogs is not connected yet. The discogs function has not been deployed in Supabase.');
  }
  throw new Error(MESSAGES[code] ?? 'Discogs is not answering right now. Try again, or type a pressing note instead.');
}

/**
 * Finds the Discogs master for an album: the one Crate already knows, then
 * the link MusicBrainz holds, then a search by name. Null when none works.
 */
export async function findMasterId(album: { knownMasterId: number | null; mbid: string | null; artist: string; title: string }): Promise<number | null> {
  if (album.knownMasterId) return album.knownMasterId;
  if (album.mbid) {
    const links = await loadDiscogsLinks(album.mbid).catch(() => null);
    if (links?.masterId) return links.masterId;
    if (links?.releaseId) {
      const release = parseRelease(await ask({ kind: 'release', releaseId: links.releaseId }).catch(() => null));
      if (release?.masterId) return release.masterId;
    }
  }
  return parseMasterSearch(await ask({ kind: 'search', artist: album.artist, title: album.title }));
}

/** Pressings of an album, vinyl first. Reads at most the first 300. */
export async function loadPressings(masterId: number): Promise<{ pressings: Pressing[]; truncated: boolean }> {
  const all: Pressing[] = [];
  let pages = 1;
  for (let page = 1; page <= Math.min(pages, 3); page += 1) {
    const result = parseVersions(await ask({ kind: 'versions', masterId, page }));
    all.push(...result.pressings);
    pages = result.pages;
  }
  return { pressings: sortPressings(all), truncated: pages > 3 };
}

/** One pressing by its Discogs release ID. */
export async function loadRelease(releaseId: number) {
  const release = parseRelease(await ask({ kind: 'release', releaseId }));
  if (!release) throw new Error('Discogs does not have that record.');
  return release;
}
