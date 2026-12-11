/** r4 – Beträge mit Fiat-Anzeige (EUR/USD) und Privat-Modus (Antippen blendet überall aus/ein). */
import { StyleProp, Text, TextStyle } from 'react-native';
import { useWallet } from '@/context/WalletContext';
import { approxFiat } from '@/services/fiat';
import { formatBsvDisplay } from '@/services/bsvAmount';
import { Tap } from '@/components/Tap';

export const MASK = '••••';

export function useMoney() {
  const { prices, currency, lang, hideAmounts, setHideAmounts } = useWallet();
  return {
    hide: hideAmounts,
    toggle: () => setHideAmounts(!hideAmounts),
    /** BSV-Text (8 Stellen) oder Maske */
    bsv: (sats: number | null | undefined) => (hideAmounts ? MASK : sats == null ? '—' : formatBsvDisplay(sats, lang)),
    /** „≈ 12,34 €“ oder Maske oder null (kein Kurs) */
    fiat: (sats: number | null | undefined): string | null =>
      sats == null ? null : hideAmounts ? '≈ ' + MASK : approxFiat(sats, prices, currency, lang),
    currency,
    prices,
  };
}

/** Kleine Fiat-Zeile unter/neben einem Betrag. Tippen = Privat-Modus umschalten. */
export function FiatText({ sats, style, testID }: { sats: number | null | undefined; style?: StyleProp<TextStyle>; testID?: string }) {
  const m = useMoney();
  const t = m.fiat(sats);
  if (!t) return null;
  return (
    <Tap onPress={m.toggle} accessibilityRole="button" hitSlop={8}>
      <Text testID={testID} style={style}>{t}</Text>
    </Tap>
  );
}
