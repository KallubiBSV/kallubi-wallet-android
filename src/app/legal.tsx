import { useRouter } from 'expo-router';
import { Btn, Card, Header, Screen } from '@/components/ui';
import { LegalText } from '@/components/Legal';
import { useR4 } from '@/components/useR4';

export default function LegalScreen() {
  const R = useR4();
  const router = useRouter();
  return (
    <Screen testID="legal">
      <Header title={R('legalOpen')} sub={R('legalSource')} />
      <Card><LegalText /></Card>
      <Btn kind="ghost" title={R('back')} onPress={() => router.back()} />
    </Screen>
  );
}
