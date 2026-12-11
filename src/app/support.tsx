import { Linking, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { colors, themed } from '@/theme/kallubi';
import { Btn, Card, Header, Notice, Screen } from '@/components/ui';
import { useR4 } from '@/components/useR4';
import { SUPPORT_REPLY_HOURS, SUPPORT_X_URL } from '@/config/legal';

export default function SupportScreen() {
  const R = useR4();
  const router = useRouter();
  const faq = [['spFaq1T', 'spFaq1'], ['spFaq2T', 'spFaq2'], ['spFaq3T', 'spFaq3']] as const;
  return (
    <Screen testID="support">
      <Header title={R('spTitle')} sub={R('spSub')} />
      <Card>
        <Text style={s.big}>{SUPPORT_REPLY_HOURS} h</Text>
        <Btn testID="support-x" title={R('spX') + ' ↗'} onPress={() => Linking.openURL(SUPPORT_X_URL)} />
        <Text style={s.url} selectable>{SUPPORT_X_URL}</Text>
      </Card>
      <Notice kind="danger" title="⚠">
        <Text style={s.body}>{R('spNote')}</Text>
      </Notice>
      {faq.map(([t, b]) => (
        <Card key={t}>
          <Text style={s.q}>{R(t)}</Text>
          <Text style={s.body}>{R(b)}</Text>
        </Card>
      ))}
      <View><Btn kind="ghost" title={R('back')} onPress={() => router.back()} /></View>
    </Screen>
  );
}
const s = themed(() => StyleSheet.create({
  big: { color: colors.goldText, fontSize: 28, fontWeight: '800' },
  url: { color: colors.muted, fontSize: 12 },
  q: { color: colors.goldText, fontWeight: '800', fontSize: 15 },
  body: { color: colors.text, fontSize: 13.5, lineHeight: 20 },
}));
