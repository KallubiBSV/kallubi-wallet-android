/** r4 – PIN-Eingabe (6 Punkte + Zahlenfeld). */
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, themed } from '@/theme/kallubi';
import { PIN_LEN } from '@/services/pinCore';

export function PinPad({ onComplete, resetKey, disabled, testID }: { onComplete: (pin: string) => void; resetKey?: number | string; disabled?: boolean; testID?: string }) {
  // UI-Fix 2.12. (Geräte-Fund 3): Ziffern gingen bei schnellem Tippen verloren (alter Wert im Closure) und
  // onComplete konnte doppelt feuern. Jetzt: Wert in einer Ref (jeder Tipp zählt), onComplete genau einmal je Eingabe.
  const [v, setV] = useState('');
  const cur = useRef('');
  const fired = useRef(false);
  const cbRef = useRef(onComplete);
  useEffect(() => { cbRef.current = onComplete; }, [onComplete]);
  useEffect(() => { cur.current = ''; fired.current = false; setV(''); }, [resetKey]);
  const press = (d: string) => {
    if (disabled || fired.current) return;
    const n = (cur.current + d).slice(0, PIN_LEN);
    cur.current = n;
    setV(n);
    if (n.length === PIN_LEN) {
      fired.current = true;
      setTimeout(() => cbRef.current(n), 30); // Punkte zuerst zeichnen
    }
  };
  const del = () => {
    if (disabled || fired.current) return;
    cur.current = cur.current.slice(0, -1);
    setV(cur.current);
  };
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];
  return (
    <View style={s.wrap} testID={testID}>
      <View style={s.dots}>
        {Array.from({ length: PIN_LEN }, (_, i) => <View key={i} style={[s.dot, i < v.length && s.dotOn]} />)}
      </View>
      <View style={s.grid}>
        {keys.map((k, i) => (
          <Pressable key={i} testID={k && k !== '⌫' ? 'pin-' + k : k ? 'pin-del' : undefined} disabled={!k || disabled} accessibilityRole="button" accessibilityLabel={k === '⌫' ? 'Delete' : k}
            onPress={() => (k === '⌫' ? del() : press(k))}
            style={({ pressed }) => [s.key, !k && { opacity: 0 }, pressed && { backgroundColor: colors.goldTint }]}>
            <View pointerEvents="none"><Text style={s.keyT}>{k}</Text></View>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
const s = themed(() => StyleSheet.create({
  wrap: { alignItems: 'center', gap: 20 },
  dots: { flexDirection: 'row', gap: 14 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.5, borderColor: colors.goldSoft },
  dotOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  grid: { flexDirection: 'row', flexWrap: 'wrap', width: 252, justifyContent: 'space-between', rowGap: 10 },
  key: { width: 76, height: 56, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.cardBorder },
  keyT: { color: colors.text, fontSize: 22, fontWeight: '700' },
}));
