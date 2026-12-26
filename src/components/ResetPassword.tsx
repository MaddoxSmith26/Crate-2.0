/** Shown after arriving from a password reset link: choose a new password. */
import { useState } from 'react';
import { Text, View } from 'react-native';

import { useAuth } from '@/lib/auth';
import { useAction } from '@/lib/useLoad';
import { spacing } from '@/theme/tokens';

import { Button, ErrorNote, Field, Screen, styles as s } from './ui';

export function ResetPassword() {
  const { updatePassword, signOut } = useAuth();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const { busy, error, run } = useAction();
  const mismatch = again.length > 0 && password !== again;
  const ready = password.length >= 6 && password === again;

  return (
    <Screen>
      <View style={{ maxWidth: 420, width: '100%', alignSelf: 'center', paddingTop: spacing.xl }}>
        <Text style={s.title}>Choose a new password</Text>
        <Text style={[s.muted, { marginBottom: spacing.lg }]}>You opened a password reset link. Set a new password to get back to your records.</Text>
        <Field label="New password" value={password} onChangeText={setPassword} placeholder="At least 6 characters" secureTextEntry autoComplete="new-password" />
        <Field
          label="New password again"
          value={again}
          onChangeText={setAgain}
          secureTextEntry
          autoComplete="new-password"
          hint={mismatch ? 'The two passwords do not match yet.' : undefined}
          onSubmitEditing={() => ready && run(() => updatePassword(password))}
        />
        <ErrorNote message={error} />
        <Button label="Save new password" kind="primary" disabled={!ready} busy={busy} onPress={() => run(() => updatePassword(password))} />
        <Button label="Cancel and sign out" kind="ghost" onPress={() => void signOut()} style={{ marginTop: spacing.sm }} />
      </View>
    </Screen>
  );
}
