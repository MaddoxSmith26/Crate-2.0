/**
 * Discogs network client. Parsing lives in src/domain/discogs.ts.
 *
 * Reading the pressings of an album and reading one release need no Discogs
 * account. Only searching by name needs a token, and it is optional:
 * without one, Crate crosses over through the Discogs link that MusicBrainz
 * holds for most albums, or the person pastes a Discogs link.
 *
 * About the token: EXPO_PUBLIC_ values are built into the app and can be
 * read by anyone who can open it. A Discogs personal token acts as its
 * owner's Discogs account. Use one on your own machine only. Do not set it
 * for a hosted build; move the search behind a server function first.
 */
import {
  buildMasterSearchUrl, buildMusicBrainzLinksUrl, buildReleaseUrl, buildVersionsUrl, parseDiscogsLinks, parseMasterSearch,
  parseRelease, parseVersions, sortPressings, withToken, type Pressing,
} from '@/domain/discogs';

const token = process.env.EXPO_PUBLIC_DISCOGS_TOKEN || null;

/** True when a token is set, which turns on search by name. */
export const discogsSearchEnabled = token !== null;

// Discogs allows 25 requests a minute without an account, 60 with a token.
const GAP_MS = token ? 1100 : 2500;
let queue: Promise<unknown> = Promise.resolve();
let lastRequestAt = 0;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJson(url: string, useToken = false): Promise<unknown> {
  const run = async () => {
    const wait = lastRequestAt + GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    const response = await fetch(useToken || token ? withToken(url, token) : url, { headers: { Accept: 'application/json' } });
    if (response.ok) return response.json();
    if (response.status === 404) throw new Error('Discogs does not have that record.');
    if (response.status === 429) throw new Error('Discogs is busy. Wait a minute and try again.');
    if (response.status === 401) throw new Error('Discogs refused the token in .env. Check it or remove it.');
    throw new Error(`Discogs is not answering right now (${response.status}).`);
  };
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
}

/**
 * Finds the Discogs master for an album:
 * 1. the one Crate already knows, 2. the link MusicBrainz holds,
 * 3. a search by name, when a token is set. Null when none works.
 */
export async function findMasterId(album: { knownMasterId: number | null; mbid: string | null; artist: string; title: string }): Promise<number | null> {
  if (album.knownMasterId) return album.knownMasterId;
  if (album.mbid) {
    // MusicBrainz asks for about one request a second; this is a single call.
    const response = await fetch(buildMusicBrainzLinksUrl(album.mbid), { headers: { Accept: 'application/json' } }).catch(() => null);
    if (response?.ok) {
      const links = parseDiscogsLinks(await response.json());
      if (links.masterId) return links.masterId;
      if (links.releaseId) {
        const release = parseRelease(await fetchJson(buildReleaseUrl(links.releaseId)).catch(() => null));
        if (release?.masterId) return release.masterId;
      }
    }
  }
  if (token) return parseMasterSearch(await fetchJson(buildMasterSearchUrl(album.artist, album.title), true));
  return null;
}

/** Pressings of an album, vinyl first. Reads at most the first 300. */
export async function loadPressings(masterId: number): Promise<{ pressings: Pressing[]; truncated: boolean }> {
  const all: Pressing[] = [];
  let pages = 1;
  for (let page = 1; page <= Math.min(pages, 3); page += 1) {
    const result = parseVersions(await fetchJson(buildVersionsUrl(masterId, page)));
    all.push(...result.pressings);
    pages = result.pages;
  }
  return { pressings: sortPressings(all), truncated: pages > 3 };
}

/** One pressing by its Discogs release ID. */
export async function loadRelease(releaseId: number) {
  const release = parseRelease(await fetchJson(buildReleaseUrl(releaseId)));
  if (!release) throw new Error('Discogs does not have that record.');
  return release;
}
