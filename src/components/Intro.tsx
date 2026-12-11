/**
 * UI-Fix 2.12.2026 – ruhiges Intro beim Kaltstart (Rückmeldung: „zu schnell und kaputt vom Logo“).
 * Ursache vorher: Der Android-Startbildschirm (ab Android 12) schneidet das Bild auf einen Kreis zu – das breite
 * Wort-Logo wurde links/rechts abgeschnitten, und er verschwand sofort.
 * Jetzt: System-Startbild = nur das goldene K (passt in den Kreis), danach dieses Intro: volles Kallubi-Logo,
 * sanft eingeblendet, kurz gehalten, sanft ausgeblendet (ca. 1,8 s). Bei „Animationen reduzieren“ ohne Bewegung.
 */
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { colors, themed } from '@/theme/kallubi';
import { Logo } from './Logo';

export const INTRO_IN_MS = 550;
export const INTRO_HOLD_MS = 850;
export const INTRO_OUT_MS = 400;

// System-Startbild stehen lassen, bis das Intro bereit ist (sonst kurzes Aufblitzen des Haftungshinweises)
SplashScreen.preventAutoHideAsync().catch(() => {});

export function IntroOverlay() {
  const [done, setDone] = useState(false);
  // useState statt useRef: React Compiler verlangt, dass im Render keine Refs gelesen werden
  const [fade] = useState(() => new Animated.Value(0));
  const [lift] = useState(() => new Animated.Value(8));
  const [cover] = useState(() => new Animated.Value(1));
  useEffect(() => {
    let alive = true;
    (async () => {
      let reduce = false;
      try { reduce = await AccessibilityInfo.isReduceMotionEnabled(); } catch { reduce = false; }
      await SplashScreen.hideAsync().catch(() => {});
      if (!alive) return;
      const inMs = reduce ? 0 : INTRO_IN_MS;
      Animated.sequence([
        Animated.parallel([
          Animated.timing(fade, { toValue: 1, duration: inMs, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.timing(lift, { toValue: 0, duration: inMs, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        ]),
        Animated.delay(INTRO_HOLD_MS),
        Animated.timing(cover, { toValue: 0, duration: reduce ? 0 : INTRO_OUT_MS, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ]).start(() => { if (alive) setDone(true); });
    })();
    return () => { alive = false; };
  }, [fade, lift, cover]);
  if (done) return null;
  return (
    <Animated.View style={[st.cover, { opacity: cover }]} pointerEvents="none" testID="intro" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={{ opacity: fade, transform: [{ translateY: lift }] }}>
        <Logo height={64} />
      </Animated.View>
      <View style={st.line} />
    </Animated.View>
  );
}

const st = themed(() => StyleSheet.create({
  cover: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', zIndex: 1000, elevation: 1000 },
  line: { width: 56, height: 2, borderRadius: 1, backgroundColor: colors.goldSoft, opacity: 0.5, marginTop: 18 },
}));
