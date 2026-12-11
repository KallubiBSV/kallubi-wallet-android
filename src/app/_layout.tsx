import 'react-native-get-random-values';
import { Buffer } from 'buffer';

import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { WalletProvider } from '@/context/WalletContext';
import { colors } from '@/theme/kallubi';
import { ThemeProvider, useTheme } from '@/theme/ThemeProvider';
import { DisclaimerGate } from '@/components/Legal';
import { IntroOverlay } from '@/components/Intro';
import { View } from 'react-native';
import { noteActivity } from '@/services/activity';
import { installNativeKdf } from '@/services/nativeKdf';
if (!(globalThis as any).Buffer) {
  (globalThis as any).Buffer = Buffer;
}
installNativeKdf(); // R3: scrypt/PBKDF2 nativ (mit Selbsttest, sonst noble)

function ThemedStack() {
  const { mode } = useTheme();
  // key = Modus: beim Wechsel wird die Oberfläche neu aufgebaut (Wallet-Sitzung liegt im WalletProvider darüber und bleibt)
  return (
    <>
      <StatusBar style={mode === 'light' ? 'dark' : 'light'} />
      <Stack
        key={mode}
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
          animation: 'fade',
        }}
      />
    </>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider>
      <WalletProvider>
        {/* UI-Fix 2.12.: jede Berührung auf JEDEM Bildschirm setzt die Auto-Sperre zurück (auch /backup, Wiederherstellen) */}
        <View style={{ flex: 1, backgroundColor: colors.bg }} onTouchStart={noteActivity}>
          <DisclaimerGate>
            <ThemedStack />
          </DisclaimerGate>
          {/* UI-Fix 2.12.: ruhiges Intro über allem (nimmt keine Berührungen an) */}
          <IntroOverlay />
        </View>
      </WalletProvider>
    </ThemeProvider>
  );
}
