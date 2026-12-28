import { useState } from 'react';
import { Text, View } from 'react-native';

import { Button, ErrorNote, Field, Screen, styles as s } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useAction } from '@/lib/useLoad';
import { colors, font, spacing } from '@/theme/tokens';

type Mode = 'in' | 'up' | 'forgot';

const INTRO: Record<Mode, string> = {
  in: 'Sign in to flip through your records.',
  up: 'Create your own account. Everyone in the family gets one.',
  forgot: 'Enter the email you signed up with and Crate sends you a link to set a new password.',
};

export default function SignIn() {
  const { signIn, signUp, requestPasswordReset } = useAuth();
  const [mode, setMode] = useState<Mode>('in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const { busy, error, run, clearError } = useAction();

  const emailOk = email.includes('@');
  const ready =
    mode === 'forgot' ? emailOk : emailOk && password.length >= 6 && (mode === 'in' || name.trim().length > 0);

  const go = (next: Mode) => {
    clearError();
    setNotice(null);
    setMode(next);
  };

  const submit = () =>
    run(async () => {
      setNotice(null);
      if (mode === 'forgot') {
        await requestPasswordReset(email);
        setMode('in');
        setNotice('If that email has a Crate account, a reset link is on its way. Open it on this device.');
      } else if (mode === 'up') {
        const signedIn = await signUp(email, password, name);
        if (!signedIn) {
          setMode('in');
          setNotice('Almost there. Check your email for a confirmation link, then sign in.');
        }
      } else {
        await signIn(email, password);
      }
    });

  return (
    <Screen>
      <View style={{ maxWidth: 420, width: '100%', alignSelf: 'center', paddingTop: spacing.xl }}>
        <Text style={{ fontFamily: font.display, fontSize: 72, lineHeight: 72, color: colors.text }}>Crate</Text>
        <Text style={[s.body, { color: colors.textMuted, marginBottom: spacing.lg }]}>{INTRO[mode]}</Text>

        {mode === 'up' ? (
          <Field label="Your name" value={name} onChangeText={setName} placeholder="What the family calls you" autoCapitalize="words" maxLength={40} />
        ) : null}
        <Field label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoComplete="email" />
        {mode !== 'forgot' ? (
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder="At least 6 characters"
            secureTextEntry
            autoComplete={mode === 'up' ? 'new-password' : 'current-password'}
            onSubmitEditing={() => ready && submit()}
          />
        ) : null}

        {notice ? <Text style={[s.body, { color: colors.success, marginBottom: spacing.sm }]}>{notice}</Text> : null}
        <ErrorNote message={error} />
        <Button
          label={mode === 'up' ? 'Create account' : mode === 'forgot' ? 'Send reset link' : 'Sign in'}
          kind="primary"
          onPress={submit}
          disabled={!ready}
          busy={busy}
        />
        <View style={{ marginTop: spacing.sm }}>
          {mode === 'in' ? (
            <>
              <Button label="Create an account" kind="ghost" onPress={() => go('up')} />
              <Button label="Forgot your password?" kind="ghost" onPress={() => go('forgot')} />
            </>
          ) : (
            <Button label={mode === 'up' ? 'I already have an account' : 'Back to sign in'} kind="ghost" onPress={() => go('in')} />
          )}
        </View>
      </View>
    </Screen>
  );
}
