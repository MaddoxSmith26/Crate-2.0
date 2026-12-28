/** The crate: a responsive grid of covers. Album art carries the design. */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { colors, font } from '@/theme/tokens';

import { Cover } from './Cover';
import type { PressState } from './ui';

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

const GAP = 20;

export function AlbumGrid({ items, hrefFor }: { items: GridItem[]; hrefFor?: (item: GridItem) => string }) {
  const router = useRouter();
  const [width, setWidth] = useState(0);
  // Aim for covers about 200 wide: 2 across on a phone, up to 5 on desktop.
  const columns = Math.max(2, Math.min(5, Math.floor((width + GAP) / (190 + GAP))));
  const tile = width > 0 ? Math.floor((width - GAP * (columns - 1)) / columns) : 0;

  return (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: GAP, rowGap: 28 }}>
      {tile > 0 &&
        items.map((item) => (
          <Pressable
            key={item.key}
            accessibilityRole="link"
            accessibilityLabel={`${item.title} by ${item.artist}${item.caption ? `, ${item.caption}` : ''}`}
            onPress={() => router.push(hrefFor ? hrefFor(item) : `/album/${item.albumId}`)}
            style={({ pressed, hovered }: PressState) => ({ width: tile, opacity: pressed ? 0.7 : hovered ? 0.88 : 1 })}>
            <View>
              <Cover uri={item.coverUrl} title={item.title} artist={item.artist} size={tile} dimmed={item.dimmed} />
              {item.badge ? (
                <View style={{ position: 'absolute', top: 8, right: 8, backgroundColor: colors.paper, borderRadius: 4, paddingHorizontal: 8, paddingVertical: 2 }}>
                  <Text style={{ color: colors.paperText, fontSize: 12, fontFamily: font.semibold }}>{item.badge}</Text>
                </View>
              ) : null}
            </View>
            <Text numberOfLines={1} style={{ color: item.dimmed ? colors.textMuted : colors.text, fontSize: 15, lineHeight: 20, fontFamily: font.semibold, marginTop: 12 }}>{item.title}</Text>
            <Text numberOfLines={1} style={{ color: colors.textMuted, fontFamily: font.regular, fontSize: 13, lineHeight: 18 }}>{item.artist}</Text>
            {item.caption ? <Text numberOfLines={1} style={{ color: item.dimmed ? colors.text : colors.textFaint, fontFamily: font.regular, fontSize: 13, lineHeight: 18 }}>{item.caption}</Text> : null}
          </Pressable>
        ))}
    </View>
  );
}
