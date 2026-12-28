/**
 * The five main sections: in the header on a computer, along the bottom on
 * a phone. The header also carries the notifications bell.
 */
import { Slot, usePathname, useRouter } from 'expo-router';
import { Bell, CirclePlay, Disc3, Heart, ListOrdered, Users } from 'lucide-react-native';
import { useEffect } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Cover } from '@/components/Cover';
import type { PressState } from '@/components/ui';
import { getOpenSession, listNotifications, refreshLoanReminders } from '@/lib/api';
import { useUserId } from '@/lib/auth';
import { useLoad } from '@/lib/useLoad';
import { colors, font, maxContentWidth, radius, spacing, wideFrom } from '@/theme/tokens';

const TABS = [
  { path: '/collection', label: 'Collection', Icon: Disc3 },
  { path: '/ranking', label: 'Ranking', Icon: ListOrdered },
  { path: '/play', label: 'Play', Icon: CirclePlay },
  { path: '/wishlist', label: 'Wishlist', Icon: Heart },
  { path: '/family', label: 'Family', Icon: Users },
] as const;

export default function TabsLayout() {
  const pathname = usePathname();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const userId = useUserId();

  // Borrowing reminders are created when the app opens (no background jobs in version one).
  useEffect(() => {
    refreshLoanReminders().catch(() => undefined);
  }, []);

  const notifications = useLoad(() => listNotifications(userId), [userId, pathname]);
  const unread = (notifications.data ?? []).filter((n) => !n.read_at).length;

  // A slim "now playing" strip on every tab except Play, which shows the full card.
  const session = useLoad(() => getOpenSession(userId), [userId, pathname]);
  const playing =
    session.data && pathname !== '/play' && Date.now() - new Date(session.data.listened_at).getTime() < 3 * 60 * 60_000
      ? session.data
      : null;

  const wide = useWindowDimensions().width >= wideFrom;
  const inner = { width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', paddingHorizontal: 20 } as const;

  const tabs = TABS.map(({ path, label, Icon }) => {
    const active = pathname === path;
    const color = active ? colors.text : colors.textMuted;
    return (
      <Pressable
        key={path}
        accessibilityRole="tab"
        accessibilityLabel={label}
        accessibilityState={{ selected: active }}
        onPress={() => router.replace(path)}
        style={({ hovered }: PressState) =>
          wide
            ? { height: 36, paddingHorizontal: 12, borderRadius: radius.md, justifyContent: 'center', backgroundColor: active ? colors.surfaceRaised : hovered ? colors.surface : 'transparent' }
            : { flex: 1, height: 60, alignItems: 'center', justifyContent: 'center', gap: 4 }
        }>
        {wide ? null : <Icon size={22} strokeWidth={active ? 2.2 : 1.7} color={color} />}
        <Text numberOfLines={1} style={{ color, fontSize: wide ? 14 : 11, fontFamily: font.semibold }}>{label}</Text>
      </Pressable>
    );
  });

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ paddingTop: insets.top }}>
        <View style={{ ...inner, height: 64, flexDirection: 'row', alignItems: 'center', gap: spacing.lg }}>
          <Text style={{ color: colors.text, fontSize: 28, fontFamily: font.display }}>Crate</Text>
          <View accessibilityRole={wide ? 'tablist' : undefined} style={{ flex: 1, flexDirection: 'row', gap: 4 }}>{wide ? tabs : null}</View>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
            onPress={() => router.push('/notifications')}
            style={({ hovered }: PressState) => ({ width: 44, height: 44, marginRight: -10, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: hovered ? colors.surface : 'transparent' })}>
            <Bell size={22} strokeWidth={1.8} color={unread > 0 ? colors.text : colors.textMuted} />
            {unread > 0 ? (
              <View style={{ position: 'absolute', top: 4, right: 2, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
                <Text style={{ color: colors.accentText, fontSize: 11, fontFamily: font.bold }}>{unread}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      </View>

      <View style={{ flex: 1 }}>
        <Slot />
      </View>

      {playing ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`Now playing ${playing.title} by ${playing.artist}. Open the Play tab.`}
          onPress={() => router.replace('/play')}
          style={{ backgroundColor: colors.surfaceRaised }}>
          <View style={{ ...inner, height: 56, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Cover uri={playing.cover_url} title={playing.title} size={36} />
            <Text numberOfLines={1} style={{ flex: 1, color: colors.text, fontSize: 14, fontFamily: font.semibold }}>
              Now playing: {playing.title}
              <Text style={{ color: colors.textMuted, fontFamily: font.regular }}>  {playing.artist}</Text>
            </Text>
          </View>
        </Pressable>
      ) : null}

      {wide ? null : (
        <View style={{ borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.background, paddingBottom: insets.bottom }}>
          <View accessibilityRole="tablist" style={{ flexDirection: 'row' }}>{tabs}</View>
        </View>
      )}
    </View>
  );
}
