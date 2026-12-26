/** The crate: a responsive grid of covers. Album art carries the design. */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { colors, font, spacing } from '@/theme/tokens';

import { Cover } from './Cover';

export interface GridItem {
  key: string;
  albumId: string;
  title: string;
  artist: string;
  coverUrl: string | null;
  /** Second line under the artist, e.g. "Sam's" or "With Alex". */
  caption?: string;
  /** Greyed out, for records that are lent out. */
  dimmed?: boolean;
  /** Small tag over the cover corner, e.g. "x2" or "Borrowed". */
  badge?: string;
}

/** A lettered bin divider that sits in the grid between records, like in a shop crate. */
export interface GridDivider {
  key: string;
  letter: string;
  count: number;
}

function DividerCard({ divider, size }: { divider: GridDivider; size: number }) {
  const name = divider.letter === '#' ? 'Numbers and symbols' : divider.letter;
  return (
    <View
      accessibilityRole="header"
      accessibilityLabel={`${name}, ${divider.count} ${divider.count === 1 ? 'album' : 'albums'}`}
      style={{ width: size, height: size }}>
      {/* The tab stands above the card edge, the way a divider pokes out of a bin. */}
      <View style={{ alignSelf: 'flex-start', minWidth: 56, height: 40, paddingHorizontal: 14, backgroundColor: colors.paper, borderTopLeftRadius: 6, borderTopRightRadius: 6, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontFamily: font.display, fontSize: 28, lineHeight: 32, color: colors.paperText }}>{divider.letter}</Text>
      </View>
      <View style={{ flex: 1, backgroundColor: colors.surface, borderTopWidth: 3, borderTopColor: colors.paper, borderBottomLeftRadius: 6, borderBottomRightRadius: 6, padding: 12, justifyContent: 'flex-end' }}>
        <Text style={{ fontFamily: font.regular, fontSize: 13, color: colors.textFaint }}>
          {divider.count} {divider.count === 1 ? 'album' : 'albums'}
        </Text>
      </View>
    </View>
  );
}

const GAP = spacing.md;

export function AlbumGrid({ items, hrefFor }: { items: (GridItem | GridDivider)[]; hrefFor?: (item: GridItem) => string }) {
  const router = useRouter();
  const [width, setWidth] = useState(0);
  // Aim for covers about 170 wide: 2 across on a phone, up to 6 on desktop.
  const columns = Math.max(2, Math.min(6, Math.floor((width + GAP) / (170 + GAP))));
  const tile = width > 0 ? Math.floor((width - GAP * (columns - 1)) / columns) : 0;

  return (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
      {tile > 0 &&
        items.map((item) =>
          'letter' in item ? (
            <DividerCard key={item.key} divider={item} size={tile} />
          ) : (
          <Pressable
            key={item.key}
            accessibilityRole="link"
            accessibilityLabel={`${item.title} by ${item.artist}${item.caption ? `, ${item.caption}` : ''}`}
            onPress={() => router.push(hrefFor ? hrefFor(item) : `/album/${item.albumId}`)}
            style={({ pressed }) => ({ width: tile, opacity: pressed ? 0.7 : 1 })}>
            <View>
              <Cover uri={item.coverUrl} title={item.title} artist={item.artist} size={tile} dimmed={item.dimmed} />
              {item.badge ? (
                <View style={{ position: 'absolute', top: 6, right: 6, backgroundColor: colors.accent, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
                  <Text style={{ color: colors.accentText, fontSize: 11, fontFamily: font.display }}>{item.badge}</Text>
                </View>
              ) : null}
            </View>
            <Text numberOfLines={1} style={{ color: item.dimmed ? colors.textMuted : colors.text, fontSize: 14, fontFamily: font.bold, marginTop: 6 }}>{item.title}</Text>
            <Text numberOfLines={1} style={{ color: colors.textMuted, fontFamily: font.regular, fontSize: 12 }}>{item.artist}</Text>
            {item.caption ? <Text numberOfLines={1} style={{ color: item.dimmed ? colors.accent : colors.textFaint, fontFamily: font.regular, fontSize: 12 }}>{item.caption}</Text> : null}
          </Pressable>
          ),
        )}
    </View>
  );
}
