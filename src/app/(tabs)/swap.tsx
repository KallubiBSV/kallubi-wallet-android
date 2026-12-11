/**
 * r3: Tausch-Seite (Route). In der Store-Version ist sie AUS (config/features.ts, EXPO_PUBLIC_KALLUBI_SWAP):
 *  - kein Tab, kein Schnellzugriff,
 *  - ein direkter Aufruf (Link /swap) führt zurück zur Übersicht,
 *  - der Tausch-Code (src/features/swap) wird bei ausgeschaltetem Schalter gar nicht erst ins App-Paket gepackt.
 */
import { Redirect } from 'expo-router';
import { swapEnabled } from '@/config/features';

// Der Schalter wird beim Bauen fest eingesetzt; bei '0' entfernt der Bundler den require() samt Tausch-Code.
const SwapScreen: React.ComponentType | null =
  process.env.EXPO_PUBLIC_KALLUBI_SWAP === '1' ? require('@/features/swap/SwapScreen').default : null;

export default function SwapRoute() {
  if (!swapEnabled() || !SwapScreen) return <Redirect href="/(tabs)/overview" />;
  return <SwapScreen />;
}
