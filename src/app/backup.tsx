/** r4 – Sicherung nachholen (Erinnerung): Passwort → Seed-Wörter anzeigen → 3-Wörter-Quiz → bestätigt. */
import { useState } from 'react';
import { Redirect, useRouter } from 'expo-router';
import { Keyboard, Text } from 'react-native';
import { useWallet } from '@/context/WalletContext';
import { Btn, Card, Field, Header, Notice, Screen, ui } from '@/components/ui';
import { useObscuredTouchGuard } from '@/components/touchGuard';
import SeedBackup from '@/components/SeedBackup';
import { useR4 } from '@/components/useR4';
import { errText } from '@/i18n/errors';
import { backupHeaderKeys } from '@/services/seedQuiz';

export default function BackupScreen() {
  useObscuredTouchGuard();
  const { session, lang, revealSeed, markBackupConfirmed } = useWallet();
  const R = useR4();
  const router = useRouter();
  const [pw, setPw] = useState('');
  const [words, setWords] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!session) return <Redirect href="/" />;
  if (session.wallet.path === 'wif') return <Redirect href="/(tabs)/overview" />;
  if (words && !done) {
    return (
      <SeedBackup lang={lang} mnemonic={words} passphrase={session.passphrase} onBack={() => { setWords(null); setPw(''); }}
        onConfirmed={async () => { await markBackupConfirmed(session.wallet.id); setWords(null); setPw(''); setDone(true); }} />
    );
  }
  return (
    <Screen testID="backup">
      {/* R3 (Punkt 6): nach bestandenem Quiz nicht mehr „Sicherung fehlt noch“ */}
      <Header title={R(backupHeaderKeys(done).title)} sub={done ? undefined : R('bkBannerSub')} />
      {done ? (
        <>
          <Notice kind="ok">{R('bkQuizDone')}</Notice>
          <Btn title={R('done')} onPress={() => router.replace('/(tabs)/overview')} />
        </>
      ) : (
        <Card>
          <Field testID="backup-pw" label={R('lkSendPw')} secureTextEntry value={pw} onChangeText={setPw} autoCapitalize="none" autoCorrect={false} />
          {err ? <Text style={ui.err}>{err}</Text> : null}
          <Btn testID="backup-go" title={R('bkDo')} disabled={!pw} busy={busy}
            onPress={async () => { Keyboard.dismiss(); if (busy) return; setBusy(true); try { setErr(null); setWords(await revealSeed(pw)); } catch (e) { setErr(errText(lang, e)); } finally { setBusy(false); } }} />
          {/* UI-Fix 2.12. (Geräte-Fund 7): „Zurück“ ging ins Leere, wenn es keinen vorherigen Bildschirm gab → immer sicher zur Übersicht */}
          <Btn testID="backup-back" kind="link" title={R('back')} onPress={() => { Keyboard.dismiss(); (router.canGoBack() ? router.back() : router.replace('/(tabs)/overview')); }} />
        </Card>
      )}
    </Screen>
  );
}
