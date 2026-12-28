/** Small shared building blocks so every screen looks like the same app. */
import { useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import type { ReactNode } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, font, maxContentWidth, radius, spacing, type } from '@/theme/tokens';

/** `narrow` keeps lists and forms at a readable width, still lined up with the header. */
export function Screen({ children, scroll = true, narrow }: { children: ReactNode; scroll?: boolean; narrow?: boolean }) {
  const insets = useSafeAreaInsets();
  const inner = <View style={styles.content}>{narrow ? <View style={{ width: '100%', maxWidth: 760 }}>{children}</View> : children}</View>;
  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      {scroll ? (
        <ScrollView contentContainerStyle={{ paddingBottom: spacing.xl * 2 }} keyboardShouldPersistTaps="handled">
          {inner}
        </ScrollView>
      ) : (
        inner
      )}
    </View>
  );
}

/** Returns to the previous screen, or the collection when there is none. */
export function BackLink() {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Go back"
      onPress={() => (router.canGoBack() ? router.back() : router.replace('/collection'))}
      style={styles.back}>
      <ChevronLeft size={18} color={colors.textMuted} />
      <Text style={styles.backText}>Back</Text>
    </Pressable>
  );
}

/** Title row for pushed screens, with a back link. */
export function PageHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <View style={styles.pageHeader}>
      <BackLink />
      <View style={styles.rowBetween}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{title}</Text>
          {subtitle ? <Text style={styles.muted}>{subtitle}</Text> : null}
        </View>
        {right}
      </View>
    </View>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <View style={[styles.rowBetween, styles.sectionTitle]}>
      <Text accessibilityRole="header" style={styles.sectionText}>{children}</Text>
      {right}
    </View>
  );
}

/** React Native Web adds `hovered` to what Pressable reports. */
export type PressState = { pressed: boolean; hovered?: boolean };

type ButtonKind = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  label, onPress, kind = 'secondary', disabled, busy, small, style,
}: {
  label: string; onPress: () => void; kind?: ButtonKind; disabled?: boolean; busy?: boolean; small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off }}
      disabled={off}
      onPress={onPress}
      style={({ pressed, hovered }: PressState) => [
        styles.button,
        small && styles.buttonSmall,
        kind === 'primary' && styles.buttonPrimary,
        kind === 'ghost' && styles.buttonGhost,
        kind === 'danger' && styles.buttonDanger,
        hovered && !off && (kind === 'primary' ? { backgroundColor: '#FFD34F', borderColor: '#FFD34F' } : { backgroundColor: colors.surfaceHover }),
        off && { opacity: 0.45 },
        pressed && { opacity: 0.7 },
        style,
      ]}>
      {busy ? (
        <ActivityIndicator size="small" color={kind === 'primary' ? colors.accentText : colors.text} />
      ) : (
        <Text
          style={[
            styles.buttonText,
            small && { fontSize: 13 },
            kind === 'primary' && { color: colors.accentText },
            kind === 'danger' && { color: colors.danger },
            kind === 'ghost' && { color: colors.textMuted },
          ]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, disabled }: { label: string; selected?: boolean; onPress?: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      disabled={disabled || !onPress}
      onPress={onPress}
      style={({ hovered }: PressState) => [styles.chip, hovered && !selected && { backgroundColor: colors.surfaceHover }, selected && styles.chipSelected, disabled && { opacity: 0.35 }]}>
      <Text style={[styles.chipText, selected && { color: colors.paperText }]}>{label}</Text>
    </Pressable>
  );
}

/** Two or more views of the same thing, joined in one control. */
export function Segmented<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (value: T) => void }) {
  return (
    <View style={styles.segmented}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={[styles.segment, selected && { backgroundColor: colors.surfaceHover }]}>
            <Text style={[styles.chipText, { color: selected ? colors.text : colors.textMuted }]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A small non-interactive tag, e.g. "Complete" or "Live". */
export function Pill({ label, tone = 'muted' }: { label: string; tone?: 'muted' | 'accent' | 'success' | 'danger' }) {
  const color = tone === 'accent' ? colors.accent : tone === 'success' ? colors.success : tone === 'danger' ? colors.danger : colors.textMuted;
  return (
    <View style={styles.pill}>
      <Text style={[styles.pillText, { color }]}>{label}</Text>
    </View>
  );
}

export function Field({ label, hint, ...input }: { label: string; hint?: string } & TextInputProps) {
  return (
    <View style={{ marginBottom: spacing.md }}>
      <Text style={[styles.label, { marginBottom: spacing.xs }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.textFaint}
        autoCapitalize="none"
        autoCorrect={false}
        {...input}
        style={[styles.input, input.multiline && { minHeight: 160, textAlignVertical: 'top' }, input.style]}
      />
      {hint ? <Text style={[styles.faint, { marginTop: spacing.xs }]}>{hint}</Text> : null}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.accent} />
      <Text style={[styles.muted, { marginTop: spacing.sm }]}>{label}</Text>
    </View>
  );
}

export function ErrorNote({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <View style={styles.errorNote} accessibilityRole="alert">
      <Text style={{ color: colors.danger, fontSize: 14, fontFamily: font.regular }}>{message}</Text>
    </View>
  );
}

export function Empty({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.heading}>{title}</Text>
      {body ? <Text style={[styles.muted, { textAlign: 'center', marginTop: spacing.xs }]}>{body}</Text> : null}
      {action ? <View style={{ marginTop: spacing.md }}>{action}</View> : null}
    </View>
  );
}

/** Shared text and layout styles. Import as `s`. */
export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', paddingHorizontal: 20, paddingTop: spacing.lg },
  pageHeader: { marginTop: -spacing.sm, marginBottom: spacing.lg },
  back: { height: 40, marginLeft: -4, paddingRight: 8, flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start' },
  backText: { color: colors.textMuted, fontSize: 15, fontFamily: font.semibold },
  title: { ...type.title, color: colors.text },
  heading: { ...type.heading, color: colors.text },
  body: { ...type.body, color: colors.text },
  muted: { ...type.small, color: colors.textMuted },
  faint: { ...type.small, color: colors.textFaint },
  label: { ...type.label, color: colors.textMuted },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  sectionTitle: { marginTop: spacing.xl, marginBottom: spacing.sm },
  sectionText: { ...type.heading, color: colors.text },
  segmented: { flexDirection: 'row', padding: 4, borderRadius: radius.md, backgroundColor: colors.surface },
  segment: { height: 36, paddingHorizontal: 14, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  button: {
    minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: 'transparent',
    backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center',
  },
  buttonSmall: { minHeight: 36, paddingHorizontal: 12 },
  buttonPrimary: { backgroundColor: colors.accent, borderColor: colors.accent },
  buttonGhost: { backgroundColor: 'transparent', borderColor: 'transparent' },
  buttonDanger: { backgroundColor: 'transparent', borderColor: colors.danger },
  buttonText: { color: colors.text, fontSize: 15, fontFamily: font.semibold },
  chip: {
    minHeight: 36, paddingHorizontal: 14, borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center',
  },
  chipSelected: { backgroundColor: colors.paper },
  chipText: { color: colors.text, fontSize: 13, fontFamily: font.semibold },
  pill: { alignSelf: 'flex-start' },
  pillText: { fontSize: 13, lineHeight: 18, fontFamily: font.semibold },
  input: {
    minHeight: 46, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md, backgroundColor: colors.surface,
    color: colors.text, paddingHorizontal: spacing.md, paddingVertical: 10, fontSize: 16, fontFamily: font.regular,
  },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 20 },
  center: { padding: spacing.xl, alignItems: 'center', justifyContent: 'center' },
  errorNote: { borderWidth: 1, borderColor: colors.danger, borderRadius: radius.md, padding: spacing.sm, marginVertical: spacing.sm },
  empty: { alignItems: 'center', paddingVertical: spacing.xxl, paddingHorizontal: spacing.md },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
});
