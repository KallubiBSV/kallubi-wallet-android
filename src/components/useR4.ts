import { useWallet } from '@/context/WalletContext';
import { r4, R4Key } from '@/i18n/r4';
/** Kurzform: const R = useR4(); R('rsTitle') */
export function useR4() {
  const { lang } = useWallet();
  return (k: R4Key, v?: Record<string, string | number>) => r4(lang, k, v);
}
