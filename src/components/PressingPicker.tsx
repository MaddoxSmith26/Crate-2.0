/**
 * "Which pressing is this?" Lists an album's pressings from Discogs so a
 * copy can carry its label, catalogue number, year, country and format.
 * Nothing loads until the person asks, and pasting a Discogs link always
 * works as a fallback.
 */
import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';

import {
  describePressing, discogsReleasePage, discogsSearchPage, filterPressings, parseDiscogsInput, type Pressing,
} from '@/domain/discogs';
import { discogsSearchEnabled, findMasterId, loadPressings, loadRelease } from '@/lib/discogs';
import { colors, font, spacing } from '@/theme/tokens';

import { Button, Card, ErrorNote, Field, Loading, styles as s } from './ui';

const SHOWN = 40;

export interface PressingPickerProps {
  album: { mbid: string | null; artist: string; title: string; knownMasterId: number | null };
  value: Pressing | null;
  onChange: (pressing: Pressing | null) => void;
  /** Called when the album's Discogs master was worked out, so it can be remembered. */
  onMasterFound?: (masterId: number) => void;
}

export function PressingPicker({ album, value, onChange, onMasterFound }: PressingPickerProps) {
  const [state, setState] = useState<'closed' | 'loading' | 'open'>('closed');
  const [pressings, setPressings] = useState<Pressing[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [query, setQuery] = useState('');
  const [pasted, setPasted] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busyPaste, setBusyPaste] = useState(false);

  const loadMaster = async (masterId: number) => {
    const result = await loadPressings(masterId);
    setPressings(result.pressings);
    setTruncated(result.truncated);
    onMasterFound?.(masterId);
  };

  const open = async () => {
    setState('loading');
    setError(null);
    try {
      const masterId = await findMasterId(album);
      if (masterId) await loadMaster(masterId);
      else setPressings(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not reach Discogs.');
    }
    setState('open');
  };

  const usePasted = async () => {
    const parsed = parseDiscogsInput(pasted);
    if (!parsed) return setError('That does not look like a Discogs link. Open the pressing on discogs.com and copy the address.');
    setBusyPaste(true);
    setError(null);
    try {
      if (parsed.kind === 'master') {
        await loadMaster(parsed.id);
      } else {
        const release = await loadRelease(parsed.id);
        if (release.masterId) onMasterFound?.(release.masterId);
        onChange(release);
        setState('closed');
      }
      setPasted('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not reach Discogs.');
    }
    setBusyPaste(false);
  };

  if (value && state === 'closed') {
    return (
      <Card style={{ marginBottom: spacing.md }}>
        <Text style={s.label}>Pressing</Text>
        <Text style={[s.body, { fontFamily: font.semibold }]}>{describePressing(value)}</Text>
        {value.format ? <Text style={s.muted}>{value.format}</Text> : null}
        <View style={[s.wrap, { marginTop: spacing.sm }]}>
          <Button label="Change pressing" small onPress={open} />
          <Button label="Clear" small kind="ghost" onPress={() => onChange(null)} />
          <Button label="View on Discogs" small kind="ghost" onPress={() => void Linking.openURL(discogsReleasePage(value.releaseId))} />
        </View>
      </Card>
    );
  }

  if (state === 'closed') {
    return <Button label="Find my pressing on Discogs" onPress={open} style={{ alignSelf: 'flex-start', marginBottom: spacing.md }} />;
  }
  if (state === 'loading') return <Loading label="Asking Discogs for pressings" />;

  const matches = pressings ? filterPressings(pressings, query) : [];
  return (
    <Card style={{ marginBottom: spacing.md }}>
      <View style={s.rowBetween}>
        <Text style={s.heading}>Which pressing is it?</Text>
        <Button label="Close" small kind="ghost" onPress={() => setState('closed')} />
      </View>
      <ErrorNote message={error} />

      {pressings && pressings.length > 0 ? (
        <>
          <Text style={[s.muted, { marginBottom: spacing.sm }]}>
            {pressings.length} pressings on Discogs{truncated ? ' (the first 300)' : ''}, vinyl first. Check the label, catalogue number and year against your sleeve or the record's label.
          </Text>
          <Field label="Narrow it down" value={query} onChangeText={setQuery} placeholder="e.g. 1977 US, or a catalogue number" />
          {matches.slice(0, SHOWN).map((pressing) => (
            <Pressable
              key={pressing.releaseId}
              accessibilityRole="button"
              accessibilityLabel={`${describePressing(pressing)}. ${pressing.format ?? ''}`}
              onPress={() => {
                onChange(pressing);
                setState('closed');
              }}
              style={({ pressed }) => [s.listRow, { opacity: pressed ? 0.7 : 1 }]}>
              <View style={{ flex: 1 }}>
                <Text style={[s.body, { fontFamily: font.semibold }]}>{describePressing(pressing)}</Text>
                {pressing.format ? <Text style={s.muted}>{pressing.format}</Text> : null}
              </View>
              <Text style={{ color: colors.accent, fontFamily: font.bold, fontSize: 13 }}>Pick</Text>
            </Pressable>
          ))}
          {matches.length === 0 ? <Text style={[s.muted, { paddingVertical: spacing.sm }]}>No pressing matches that. Try fewer words.</Text> : null}
          {matches.length > SHOWN ? <Text style={[s.faint, { marginTop: spacing.xs }]}>Showing {SHOWN} of {matches.length}. Type a year, country or catalogue number to narrow it down.</Text> : null}
        </>
      ) : !error ? (
        <Text style={[s.muted, { marginBottom: spacing.sm }]}>
          {album.mbid
            ? 'MusicBrainz has no Discogs link for this album'
            : 'This album was entered by hand, so there is no link to follow'}
          {discogsSearchEnabled ? ', and a search by name found nothing.' : '.'} Find your pressing on Discogs and paste its link below.
        </Text>
      ) : null}

      <View style={{ marginTop: spacing.md }}>
        <Field
          label="Or paste a Discogs link"
          value={pasted}
          onChangeText={setPasted}
          placeholder="https://www.discogs.com/release/..."
          onSubmitEditing={usePasted}
        />
        <View style={s.wrap}>
          <Button label="Use this link" small disabled={pasted.trim().length === 0} busy={busyPaste} onPress={usePasted} />
          <Button label="Search on discogs.com" small kind="ghost" onPress={() => void Linking.openURL(discogsSearchPage(album.artist, album.title))} />
        </View>
      </View>
      <Text style={[s.faint, { marginTop: spacing.sm }]}>Pressing data from Discogs.</Text>
    </Card>
  );
}
