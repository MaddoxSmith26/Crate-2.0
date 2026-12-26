import { describe, expect, it } from 'vitest';
import {
  buildMasterSearchUrl, buildReleaseUrl, buildVersionsUrl, describePressing, discogsReleasePage, filterPressings, isVinyl,
  parseDiscogsInput, parseDiscogsLinks, parseMasterSearch, parseRelease, parseVersions, sortPressings, withToken,
} from './discogs';

// Fixtures follow the Discogs API v2 response shapes.
const versions = {
  pagination: { page: 1, pages: 3, per_page: 100, items: 240 },
  versions: [
    { id: 3, label: 'Warner Bros. Records', country: 'Europe', title: 'Rumours', major_formats: ['CD'], format: 'Album, RE', catno: '7599-27313-2', released: '1990', status: 'Accepted' },
    { id: 2, label: 'Warner Bros. Records (2)', country: 'UK', title: 'Rumours', major_formats: ['Vinyl'], format: 'LP, Album', catno: 'K 56344', released: '1977-02-11' },
    { id: 1, label: 'Warner Bros. Records', country: 'US', title: 'Rumours', major_formats: ['Vinyl'], format: 'LP, Album, Los', catno: 'BSK 3010', released: '1977' },
    { id: 4, label: 'Rhino Records', country: 'US', title: 'Rumours', major_formats: ['Vinyl'], format: 'LP, Album, Reissue, Clear', catno: 'none', released: '' },
    { label: 'No ID', released: '1980' },
  ],
};

describe('URL builders', () => {
  it('builds keyless version and release URLs', () => {
    expect(buildVersionsUrl(24047)).toBe('https://api.discogs.com/masters/24047/versions?per_page=100&page=1&sort=released&sort_order=asc');
    expect(buildVersionsUrl(24047, 2)).toContain('page=2');
    expect(buildReleaseUrl(1234)).toBe('https://api.discogs.com/releases/1234');
    expect(discogsReleasePage(1234)).toBe('https://www.discogs.com/release/1234');
  });

  it('adds a token only when there is one', () => {
    const search = buildMasterSearchUrl('Fleetwood Mac', "Rumours & More");
    expect(search).toContain('artist=Fleetwood%20Mac');
    expect(search).toContain('release_title=Rumours%20%26%20More');
    expect(withToken(search, 'abc')).toBe(`${search}&token=abc`);
    expect(withToken(buildReleaseUrl(1), 'abc')).toBe('https://api.discogs.com/releases/1?token=abc');
    expect(withToken(search, '')).toBe(search);
    expect(withToken(search, null)).toBe(search);
  });
});

describe('parseDiscogsLinks', () => {
  it('finds the master and release linked from a MusicBrainz album', () => {
    const json = {
      relations: [
        { type: 'wikidata', url: { resource: 'https://www.wikidata.org/wiki/Q201940' } },
        { type: 'discogs', url: { resource: 'https://www.discogs.com/master/24047' } },
        { type: 'discogs', url: { resource: 'https://www.discogs.com/release/456-Fleetwood-Mac-Rumours' } },
        { type: 'discogs', url: { resource: 'https://www.discogs.com/master/99999' } },
      ],
    };
    expect(parseDiscogsLinks(json)).toEqual({ masterId: 24047, releaseId: 456 });
  });

  it('returns nulls when there are no Discogs links', () => {
    expect(parseDiscogsLinks({ relations: [] })).toEqual({ masterId: null, releaseId: null });
    expect(parseDiscogsLinks(null)).toEqual({ masterId: null, releaseId: null });
    expect(parseDiscogsLinks({ relations: [{ url: { resource: 'https://www.discogs.com/artist/1' } }] })).toEqual({ masterId: null, releaseId: null });
  });
});

describe('parseVersions', () => {
  const { pressings, pages } = parseVersions(versions);

  it('reads each pressing and the page count, skipping entries without an ID', () => {
    expect(pages).toBe(3);
    expect(pressings).toHaveLength(4);
    expect(pressings.find((p) => p.releaseId === 1)).toEqual({
      releaseId: 1, label: 'Warner Bros. Records', catalogNumber: 'BSK 3010', year: 1977, country: 'US', format: 'Vinyl, LP, Album, Los',
    });
  });

  it('cleans label numbering, missing catalogue numbers and missing dates', () => {
    expect(pressings.find((p) => p.releaseId === 2)).toMatchObject({ label: 'Warner Bros. Records', year: 1977 });
    expect(pressings.find((p) => p.releaseId === 4)).toMatchObject({ catalogNumber: null, year: null });
  });

  it('survives junk', () => {
    expect(parseVersions(null)).toEqual({ pressings: [], pages: 1 });
    expect(parseVersions({ versions: 'nope' })).toEqual({ pressings: [], pages: 1 });
  });
});

describe('parseRelease', () => {
  it('reads label, catalogue number, year, country, format and master', () => {
    const release = parseRelease({
      id: 1234, title: 'Rumours', year: 2011, country: 'US', released: '2011-04-16', master_id: 24047,
      labels: [{ name: 'Reprise Records (3)', catno: '517787-1' }, { name: 'Second', catno: 'X' }],
      formats: [{ name: 'Vinyl', qty: '2', descriptions: ['LP', 'Album', 'Reissue', '45 RPM'], text: '180 Gram' }],
    });
    expect(release).toEqual({
      releaseId: 1234, label: 'Reprise Records', catalogNumber: '517787-1', year: 2011, country: 'US',
      format: 'Vinyl, LP, Album, Reissue, 45 RPM, 180 Gram', masterId: 24047,
    });
  });

  it('treats year 0 as unknown and falls back to the released date', () => {
    expect(parseRelease({ id: 5, year: 0, released: '1969-09-26' })).toMatchObject({ year: 1969, label: null, format: null, masterId: null });
    expect(parseRelease({ id: 5, year: 0 })?.year).toBeNull();
  });

  it('returns null without an ID', () => {
    expect(parseRelease({ title: 'x' })).toBeNull();
    expect(parseRelease(null)).toBeNull();
  });
});

describe('parseMasterSearch', () => {
  it('takes the first master', () => {
    expect(parseMasterSearch({ results: [{ id: 9, type: 'release' }, { id: 24047, type: 'master' }, { id: 3, type: 'master' }] })).toBe(24047);
    expect(parseMasterSearch({ results: [] })).toBeNull();
    expect(parseMasterSearch({})).toBeNull();
  });
});

describe('parseDiscogsInput', () => {
  it('reads release links in the forms Discogs uses', () => {
    expect(parseDiscogsInput('https://www.discogs.com/release/1234-Fleetwood-Mac-Rumours')).toEqual({ kind: 'release', id: 1234 });
    expect(parseDiscogsInput('https://www.discogs.com/Fleetwood-Mac-Rumours/release/1234')).toEqual({ kind: 'release', id: 1234 });
    expect(parseDiscogsInput('  discogs.com/de/release/1234  ')).toEqual({ kind: 'release', id: 1234 });
    expect(parseDiscogsInput('[r1234]')).toEqual({ kind: 'release', id: 1234 });
    expect(parseDiscogsInput('1234')).toEqual({ kind: 'release', id: 1234 });
  });

  it('reads master links', () => {
    expect(parseDiscogsInput('https://www.discogs.com/master/24047-Fleetwood-Mac-Rumours')).toEqual({ kind: 'master', id: 24047 });
    expect(parseDiscogsInput('m24047')).toEqual({ kind: 'master', id: 24047 });
  });

  it('refuses anything else', () => {
    for (const bad of ['', 'rumours', 'https://www.discogs.com/artist/12', '0', '12 34', 'https://example.com/release/5']) {
      expect(parseDiscogsInput(bad), bad).toBeNull();
    }
  });
});

describe('sorting, describing and filtering', () => {
  const { pressings } = parseVersions(versions);

  it('puts vinyl first, oldest first, undated last', () => {
    expect(sortPressings(pressings).map((p) => p.releaseId)).toEqual([2, 1, 4, 3]);
    expect(isVinyl(pressings.find((p) => p.releaseId === 3)!)).toBe(false);
  });

  it('describes a pressing in one line', () => {
    expect(describePressing(pressings.find((p) => p.releaseId === 1)!)).toBe('Warner Bros. Records, BSK 3010, 1977, US');
    expect(describePressing({ label: null, catalogNumber: null, year: null, country: null })).toBe('Pressing details unknown');
  });

  it('filters on every typed word across details and format', () => {
    expect(filterPressings(pressings, '1977 us').map((p) => p.releaseId)).toEqual([1]);
    expect(filterPressings(pressings, 'clear').map((p) => p.releaseId)).toEqual([4]);
    expect(filterPressings(pressings, '  ')).toHaveLength(4);
    expect(filterPressings(pressings, 'cassette')).toEqual([]);
  });
});
