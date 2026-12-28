/**
 * An album score on a round price sticker, slapped on at a slight angle the
 * way a shop prices a sleeve. Yellow once the album is Complete; an empty
 * dashed ring while it is still being rated.
 */
import { Text, View } from 'react-native';

import { formatAlbumRating } from '@/domain/ratings';
import { colors, font } from '@/theme/tokens';

export function ScoreSticker({ rating, complete, size = 56 }: { rating: number | null; complete: boolean; size?: number }) {
  const label = formatAlbumRating(rating);
  return (
    <View
      accessibilityLabel={complete ? `Album rating ${label}` : rating === null ? 'Not rated yet' : `${label} so far, still in progress`}
      style={{
        width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
        transform: [{ rotate: '-7deg' }],
        backgroundColor: complete ? colors.accent : 'transparent',
        borderWidth: complete ? 0 : 1.5, borderStyle: 'dashed', borderColor: colors.textFaint,
      }}>
      <Text style={{ fontFamily: font.display, fontSize: size * 0.4, color: complete ? colors.accentText : colors.textMuted }}>{label}</Text>
    </View>
  );
}
