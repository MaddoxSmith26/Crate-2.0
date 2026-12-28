import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import { AlbumGrid, type GridItem } from '@/components/AlbumGrid';
import { Button, Empty, ErrorNote, Loading, Screen, Segmented, styles as s } from '@/components/ui';
import { listCollection, listShelf, type CollectionItem } from '@/lib/api';
import { useUserId } from '@/lib/auth';
import { useLoad } from '@/lib/useLoad';
import { colors, spacing } from '@/theme/tokens';

type Tile = GridItem & { year: number | null; addedAt: string };

/** Groups copies into one tile per album per owner ("x2" for two pressings). */
function toTiles(items: CollectionItem[], showOwner: boolean, me: string): Tile[] {
  const tiles = new Map<string, Tile & { copies: number; lentTo: string[] }>();
  for (const item of items) {
    const key = `${item.owner_id}:${item.album_id}`;
    const tile = tiles.get(key) ?? {
      key, albumId: item.album_id, title: item.title, artist: item.artist, coverUrl: item.cover_url, copies: 0, lentTo: [],
      year: item.year, addedAt: item.added_at,
    };
    tile.copies += 1;
    if (item.added_at > tile.addedAt) tile.addedAt = item.added_at;
    if (item.lent_to_name) tile.lentTo.push(item.lent_to === me ? 'you' : item.lent_to_name);
    tiles.set(key, tile);
    const owner = item.owner_id === me ? 'Yours' : `${item.owner_name}'s`;
    // Greyed out only when every copy of it is out on loan.
    tile.dimmed = tile.lentTo.length >= tile.copies;
    tile.caption = tile.lentTo.length > 0 ? `${showOwner ? `${owner}, with ` : 'With '}${tile.lentTo.join(', ')}` : showOwner ? owner : undefined;
    tile.badge = tile.copies > 1 ? `x${tile.copies}` : undefined;
  }
  return [...tiles.values()];
}

/** From this many albums up, a search box and sort order appear. */
const TOOLS_FROM = 8;

const sortName = (artist: string) => artist.replace(/^(the|a|an)\s+/i, '').toLowerCase();

export default function Collection() {
  const userId = useUserId();
  const router = useRouter();
  const [view, setView] = useState<'mine' | 'family'>('mine');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'artist' | 'recent'>('artist');

  const { data, error, loading } = useLoad(
    async () => ({
      items: await listCollection(view === 'mine' ? userId : undefined),
      borrowed: view === 'mine' ? (await listShelf(userId)).filter((item) => item.borrowed) : [],
    }),
    [userId, view],
  );

  const tiles = useMemo(() => toTiles(data?.items ?? [], view === 'family', userId), [data, view, userId]);
  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const matching = tiles.filter((t) => words.every((w) => `${t.title} ${t.artist} ${t.caption ?? ''}`.toLowerCase().includes(w)));
    return sort === 'recent'
      ? matching.sort((x, y) => y.addedAt.localeCompare(x.addedAt))
      : matching.sort((x, y) => sortName(x.artist).localeCompare(sortName(y.artist)) || (x.year ?? 9999) - (y.year ?? 9999));
  }, [tiles, query, sort]);
  const borrowed: GridItem[] = (data?.borrowed ?? []).map((item) => ({
    key: `borrowed:${item.copy_id}`, albumId: item.album_id, title: item.title, artist: item.artist, coverUrl: item.cover_url,
    caption: `From ${item.owner_name}`, badge: 'Borrowed',
  }));

  const empty = tiles.length === 0 && borrowed.length === 0;
  const tools = tiles.length >= TOOLS_FROM;

  return (
    <Screen>
      <View style={[s.rowBetween, { flexWrap: 'wrap', rowGap: spacing.md, marginBottom: spacing.lg }]}>
        <Segmented
          value={view}
          onChange={setView}
          options={[{ value: 'mine', label: 'My records' }, { value: 'family', label: 'Whole family' }]}
        />
        {empty && !loading ? null : <Button label="Add a record" kind="primary" onPress={() => router.push('/add')} />}
      </View>

      <ErrorNote message={error} />
      {loading ? (
        <Loading />
      ) : empty ? (
        <Empty
          title={view === 'mine' ? 'Your crate is empty' : 'No records in the family yet'}
          body="Search for an album you own and Crate fills in the cover, year and tracklist."
          action={<Button label="Add your first record" kind="primary" onPress={() => router.push('/add')} />}
        />
      ) : (
        <>
          {borrowed.length > 0 ? (
            <View style={{ marginBottom: spacing.xl }}>
              <Text style={[s.sectionText, { marginBottom: spacing.md }]}>Borrowing right now</Text>
              <AlbumGrid items={borrowed} />
            </View>
          ) : null}
          <View style={[s.rowBetween, { flexWrap: 'wrap', rowGap: 12, marginBottom: spacing.md }]}>
            <Text style={s.sectionText}>
              {tiles.length} {tiles.length === 1 ? 'album' : 'albums'}
            </Text>
            {tools ? (
              <View style={[s.row, { flexWrap: 'wrap', flexShrink: 1 }]}>
                <TextInput
                  accessibilityLabel="Find in this collection"
                  placeholder="Find an album or artist"
                  placeholderTextColor={colors.textFaint}
                  value={query}
                  onChangeText={setQuery}
                  autoCorrect={false}
                  style={[s.input, { flexGrow: 1, flexBasis: 220, minWidth: 0, minHeight: 44, fontSize: 15 }]}
                />
                <Segmented value={sort} onChange={setSort} options={[{ value: 'artist', label: 'By artist' }, { value: 'recent', label: 'Newest first' }]} />
              </View>
            ) : null}
          </View>
          {shown.length === 0 && query ? <Text style={s.muted}>No album or artist here matches "{query}".</Text> : <AlbumGrid items={shown} />}
        </>
      )}
    </Screen>
  );
}
