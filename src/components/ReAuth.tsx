/**
 * r4 – Erneute Bestätigung vor JEDEM Senden: Biometrie (falls aktiv) → PIN (falls gesetzt) → Passwort.
 * Verwendung: const { ask, node } = useReAuth(); if (!(await ask())) return; … {node}
 */
import { useCallback, useRef, useState } from 'react';
import { Keyboard, Modal, StyleSheet, Text, View } from 'react-native';
import { useWallet } from '@/context/WalletContext';
import { colors, radius, themed } from '@/theme/kallubi';
import { Btn, Field, ui } from '@/components/ui';
import { PinPad } from '@/components/PinPad';
import { useObscuredTouchGuard } from '@/components/touchGuard';
import { useR4 } from '@/components/useR4';
import { pin as pinStore } from '@/services/pin';
import { isBioEnabled, unlockWithBio } from '@/services/bio';
import { errText } from '@/i18n/errors';
import { modalCardBox, useModalPad } from '@/components/safe';

export function useReAuth() {
  const modalPad = useModalPad(); // UI-Fix 2.12.
  const { session, revealSeed, lang } = useWallet();
  const R = useR4();
  const [open, setOpen] = useState(false);
  const [hasPin, setHasPin] = useState(false);
  const [usePw, setUsePw] = useState(false);
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const id = session?.wallet.id ?? '';
  useObscuredTouchGuard(open);

  const finish = useCallback((ok: boolean) => {
    Keyboard.dismiss(); // 10511: Passwort-Feld im Dialog – Tastatur nie hinter dem Ergebnis stehen lassen
    setOpen(false); setPw(''); setMsg(null); setBusy(false);
    const r = resolver.current; resolver.current = null; r?.(ok);
  }, []);

  const ask = useCallback(async (): Promise<boolean> => {
    if (!id) return false;
    setMsg(null); setPw(''); setUsePw(false);
    // 1) Biometrie
    try {
      if (await isBioEnabled(id)) {
        const r = await unlockWithBio(id, R('lkSendBioPrompt'));
        if (r.status === 'ok') return true;
      }
    } catch { /* weiter mit PIN/Passwort */ }
    // 2) PIN oder Passwort
    const hp = await pinStore.has(id).catch(() => false);
    setHasPin(hp);
    setResetKey((k) => k + 1);
    setOpen(true);
    return new Promise<boolean>((res) => { resolver.current = res; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, lang]);

  const onPin = async (p: string) => {
    setBusy(true); setMsg(null);
    try {
      await pinStore.unlock(id, p);
      finish(true);
    } catch (e: any) {
      const m = String(e?.message || '');
      if (m === 'PIN_LOCKED') { setHasPin(false); setMsg(R('lkPinLocked')); }
      else if (m.startsWith('PIN_WRONG:')) setMsg(R('lkPinWrong', { n: m.split(':')[1] }));
      else setMsg(R('lkSendFail'));
      setResetKey((k) => k + 1); setBusy(false);
    }
  };
  const onPw = async () => {
    Keyboard.dismiss();
    setBusy(true); setMsg(null);
    try { await revealSeed(pw); finish(true); } catch (e) { setMsg(errText(lang, e)); setBusy(false); }
  };

  const node = (
    <Modal visible={open} transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={() => finish(false)}>
      <View style={[s.bg, modalPad]}>
        <View style={[s.card, modalCardBox]} testID="reauth">
          <Text style={s.title}>{R('lkSendT')}</Text>
          <Text style={ui.hint}>{R('lkSendSub')}</Text>
          {hasPin && !usePw ? (
            <PinPad resetKey={resetKey} onComplete={onPin} disabled={busy} />
          ) : (
            <>
              <Field testID="reauth-pw" label={R('lkSendPw')} secureTextEntry value={pw} onChangeText={setPw} autoCapitalize="none" autoCorrect={false} />
              <Btn testID="reauth-ok" title={R('continue')} busy={busy} disabled={!pw} onPress={onPw} />
            </>
          )}
          {msg ? <Text style={ui.err} testID="reauth-error">{msg}</Text> : null}
          {hasPin ? <Btn kind="link" title={usePw ? R('lkUsePin') : R('lkUsePw')} onPress={() => { Keyboard.dismiss(); setUsePw((v) => !v); setMsg(null); }} /> : null}
          <Btn kind="ghost" title={R('cancel')} onPress={() => finish(false)} />
        </View>
      </View>
    </Modal>
  );
  return { ask, node };
}

const s = themed(() => StyleSheet.create({
  bg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'center' },
  card: { backgroundColor: colors.panel, borderRadius: radius, borderWidth: 1, borderColor: colors.cardBorder, padding: 18, gap: 14, alignItems: 'stretch' },
  title: { color: colors.text, fontSize: 20, fontWeight: '800' },
}));
