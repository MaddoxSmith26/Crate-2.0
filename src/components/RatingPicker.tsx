/**
 * Picks a rating from 1.0 to 10.0 in steps of 0.1 with two rows of equal
 * cells: the whole number, then the decimal. Works the same with mouse,
 * touch and keyboard, and needs no slider precision.
 */
import { Pressable, Text, View } from 'react-native';

import { MAX_RATING, toTenths } from '@/domain/ratings';
import { colors, font, radius } from '@/theme/tokens';

import type { PressState } from './ui';

function Cell({ label, selected, disabled, onPress }: { label: string; selected: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ hovered }: PressState) => ({
        flex: 1, height: 44, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center',
        backgroundColor: selected ? colors.paper : hovered && !disabled ? colors.surfaceHover : colors.surfaceRaised,
        opacity: disabled && !selected ? 0.4 : 1,
      })}>
      <Text style={{ fontFamily: font.semibold, fontSize: 15, color: selected ? colors.paperText : colors.text }}>{label}</Text>
    </Pressable>
  );
}

export function RatingPicker({ value, onChange, disabled }: { value: number | null; onChange: (rating: number) => void; disabled?: boolean }) {
  const tenths = value === null ? null : toTenths(value);
  const whole = tenths === null ? null : Math.floor(tenths / 10);
  const decimal = tenths === null ? null : tenths % 10;

  return (
    <View style={{ gap: 4, maxWidth: 560 }}>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <Cell
            key={n}
            label={String(n)}
            selected={whole === n}
            disabled={disabled}
            // Picking a whole number keeps the decimal, except 10 which has none.
            onPress={() => onChange(n === MAX_RATING ? MAX_RATING : n + (decimal ?? 0) / 10)}
          />
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {Array.from({ length: 10 }, (_, i) => i).map((d) => (
          <Cell
            key={d}
            label={`.${d}`}
            selected={whole !== null && decimal === d}
            disabled={disabled || whole === null || (whole === MAX_RATING && d > 0)}
            onPress={() => whole !== null && onChange((whole * 10 + d) / 10)}
          />
        ))}
      </View>
    </View>
  );
}
