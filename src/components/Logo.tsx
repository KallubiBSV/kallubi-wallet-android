/** r4 – Kallubi-Logo (Variante A: goldenes K + warmweiße Wortmarke) aus dem Logo-Kit; helle/dunkle Fassung nach Erscheinungsbild. */
import { Image, ImageStyle, StyleProp } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';

const MARK = require('../../assets/images/kallubi-logo.png');
const H_DARK = require('../../assets/images/kallubi-horizontal.png');
const H_LIGHT = require('../../assets/images/kallubi-horizontal-light.png');

export function Logo({ variant = 'horizontal', height = 36, style, testID }: { variant?: 'horizontal' | 'mark'; height?: number; style?: StyleProp<ImageStyle>; testID?: string }) {
  const { mode } = useTheme();
  if (variant === 'mark') return <Image testID={testID} accessibilityLabel="Kallubi" source={MARK} style={[{ height, width: (height * 256) / 349 }, style]} resizeMode="contain" />;
  return <Image testID={testID} accessibilityLabel="Kallubi" source={mode === 'light' ? H_LIGHT : H_DARK} style={[{ height, width: height * 3 }, style]} resizeMode="contain" />;
}
