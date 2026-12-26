/**
 * Discogs: URL builders and response parsing for pressing details.
 *
 * MusicBrainz stays the source for the album itself (title, tracks, lengths,
 * credits). Discogs describes the physical record: which pressing a copy is,
 * its label, catalogue number, year, country and format (colour, weight).
 *
 * Vocabulary:
 * - Discogs "master"  = a Crate album (all pressings of one work).
 * - Discogs "release" = one pressing. A Crate copy can point at one.
 *
 * This module does no network calls. Master versions and single releases can
 * be read without a Discogs account; searching needs a token.
 */

const API = 'https://api.discogs.com';

export interface Pressing {
  /** Discogs release ID. */
  releaseId: number;
  label: string | null;
  catalogNumber: string | null;
  year: number | null;
  country: string | null;
  /** e.g. "Vinyl, LP, Album, Reissue, Blue". */
  format: string | null;
}

// ------------------------------------------------------------ URL builders
/** Every pressing of one album, oldest first. No token needed. */
export function buildVersionsUrl(masterId: number, page = 1): string {
  return `${API}/masters/${masterId}/versions?per_page=100&page=${page}&sort=released&sort_order=asc`;
}

/** One pressing. No token needed. */
export function buildReleaseUrl(releaseId: number): string {
  return `${API}/releases/${releaseId}`;
}

/** Finds the Discogs master for an album by name. Needs a token. */
export function buildMasterSearchUrl(artist: string, title: string): string {
  return `${API}/database/search?type=master&per_page=5&artist=${encodeURIComponent(artist)}&release_title=${encodeURIComponent(title)}`;
}

/** MusicBrainz album lookup that includes its links to other sites. */
export function buildMusicBrainzLinksUrl(releaseGroupMbid: string): string {
  return `https://musicbrainz.org/ws/2/release-group/${encodeURIComponent(releaseGroupMbid)}?inc=url-rels&fmt=json`;
}

/** Adds a personal token to a Discogs API URL. */
export function withToken(url: string, token: string | null | undefined): string {
  return token ? `${url}${url.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}` : url;
}

/** The public Discogs page for a pressing. */
export function discogsReleasePage(releaseId: number): string {
  return `https://www.discogs.com/release/${releaseId}`;
}

/** A Discogs search page, for finding a pressing by hand. */
export function discogsSearchPage(artist: string, title: string): string {
  return `https://www.discogs.com/search/?type=release&format_exact=Vinyl&q=${encodeURIComponent(`${artist} ${title}`)}`;
}

// ----------------------------------------------------------------- parsing
const clean = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

/** Discogs numbers same-named labels, e.g. "Reprise Records (2)". Drop the number. */
const cleanLabel = (value: unknown): string | null => clean(value)?.replace(/\s\(\d+\)$/, '') ?? null;

/** "none" is how Discogs writes a missing catalogue number. */
const cleanCatno = (value: unknown): string | null => {
  const text = clean(value);
  return text && text.toLowerCase() !== 'none' ? text : null;
};

function yearFrom(value: unknown): number | null {
  if (typeof value === 'number') return value >= 1860 && value <= 2200 ? value : null;
  const match = typeof value === 'string' ? /^(\d{4})/.exec(value) : null;
  const year = match ? Number(match[1]) : 0;
  return year >= 1860 && year <= 2200 ? year : null;
}

const positiveId = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;

/**
 * Reads Discogs links off a MusicBrainz album. MusicBrainz editors link many
 * albums to their Discogs master, which lets Crate cross over with no search.
 */
export function parseDiscogsLinks(json: unknown): { masterId: number | null; releaseId: number | null } {
  const relations = (json as { relations?: { url?: { resource?: string } }[] } | null)?.relations;
  let masterId: number | null = null;
  let releaseId: number | null = null;
  if (Array.isArray(relations)) {
    for (const relation of relations) {
      const match = /discogs\.com\/(?:[a-z]{2}\/)?(master|release)\/(\d+)/.exec(relation.url?.resource ?? '');
      if (!match) continue;
      if (match[1] === 'master') masterId ??= Number(match[2]);
      else releaseId ??= Number(match[2]);
    }
  }
  return { masterId, releaseId };
}

/** Parses one page of a master's versions. */
export function parseVersions(json: unknown): { pressings: Pressing[]; pages: number } {
  const body = json as { versions?: Record<string, unknown>[]; pagination?: { pages?: number } } | null;
  const pressings: Pressing[] = [];
  for (const version of Array.isArray(body?.versions) ? body.versions : []) {
    const releaseId = positiveId(version.id);
    if (!releaseId) continue;
    const major = Array.isArray(version.major_formats) ? version.major_formats.filter((f): f is string => typeof f === 'string') : [];
    const detail = clean(version.format);
    pressings.push({
      releaseId,
      label: cleanLabel(version.label),
      catalogNumber: cleanCatno(version.catno),
      year: yearFrom(version.released),
      country: clean(version.country),
      format: [...major, ...(detail ? [detail] : [])].join(', ') || null,
    });
  }
  return { pressings, pages: body?.pagination?.pages ?? 1 };
}

/** Parses a single release, plus the master it belongs to. */
export function parseRelease(json: unknown): (Pressing & { masterId: number | null }) | null {
  const body = json as Record<string, unknown> | null;
  const releaseId = positiveId(body?.id);
  if (!body || !releaseId) return null;
  const label = (Array.isArray(body.labels) ? body.labels[0] : null) as { name?: unknown; catno?: unknown } | null;
  const parts: string[] = [];
  for (const raw of Array.isArray(body.formats) ? body.formats : []) {
    const item = raw as { name?: unknown; descriptions?: unknown; text?: unknown };
    for (const part of [item.name, ...(Array.isArray(item.descriptions) ? item.descriptions : []), item.text]) {
      const text = clean(part);
      if (text && !parts.includes(text)) parts.push(text);
    }
  }
  return {
    releaseId,
    label: cleanLabel(label?.name),
    catalogNumber: cleanCatno(label?.catno),
    year: yearFrom(body.year) ?? yearFrom(body.released),
    country: clean(body.country),
    format: parts.join(', ') || null,
    masterId: positiveId(body.master_id),
  };
}

/** The first master in a search response, or null. */
export function parseMasterSearch(json: unknown): number | null {
  const results = (json as { results?: { id?: unknown; type?: unknown }[] } | null)?.results;
  if (!Array.isArray(results)) return null;
  for (const result of results) {
    if (result.type === 'master' && positiveId(result.id)) return result.id as number;
  }
  return null;
}

/**
 * Reads what a person pasted: a Discogs release or master link, "[r123]",
 * or a bare release number.
 */
export function parseDiscogsInput(text: string): { kind: 'release' | 'master'; id: number } | null {
  const trimmed = text.trim();
  const link = /discogs\.com\/(?:[a-z]{2}\/)?(?:[^/\s]+\/)?(release|master)\/(\d+)/i.exec(trimmed);
  if (link) return { kind: link[1]!.toLowerCase() as 'release' | 'master', id: Number(link[2]) };
  const code = /^\[?([rm])(\d+)\]?$/i.exec(trimmed);
  if (code) return { kind: code[1]!.toLowerCase() === 'm' ? 'master' : 'release', id: Number(code[2]) };
  if (/^\d{1,10}$/.test(trimmed) && Number(trimmed) > 0) return { kind: 'release', id: Number(trimmed) };
  return null;
}

// ------------------------------------------------------------ presentation
export const isVinyl = (pressing: Pressing): boolean => /vinyl|\blp\b|shellac|acetate|lathe/i.test(pressing.format ?? '');

/** Vinyl first (this is a record collection), then oldest first, undated last. */
export function sortPressings(pressings: readonly Pressing[]): Pressing[] {
  return [...pressings].sort(
    (a, b) =>
      Number(isVinyl(b)) - Number(isVinyl(a)) ||
      (a.year ?? 9999) - (b.year ?? 9999) ||
      (a.country ?? '').localeCompare(b.country ?? '') ||
      a.releaseId - b.releaseId,
  );
}

/** One line for a pressing, e.g. "Warner Bros. Records, BSK 3010, 1977, US". */
export function describePressing(pressing: Pick<Pressing, 'label' | 'catalogNumber' | 'year' | 'country'>): string {
  const parts = [pressing.label, pressing.catalogNumber, pressing.year ? String(pressing.year) : null, pressing.country].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'Pressing details unknown';
}

/** Keeps pressings whose details contain every typed word, e.g. "1977 us". */
export function filterPressings(pressings: readonly Pressing[], query: string): Pressing[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...pressings];
  return pressings.filter((p) => {
    const haystack = `${describePressing(p)} ${p.format ?? ''}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}
