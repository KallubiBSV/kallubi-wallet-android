/** r2: Adressbuch (neu) */
import { useCallback, useState } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useWallet } from '@/context/WalletContext';
import { colors, mono, themed } from '@/theme/kallubi';
import { Btn, Card, Field, Header, Notice, Screen, ui, Tap } from '@/components/ui';
import { bookError, useT } from '@/i18n';
import { Contact, sortContacts } from '@/services/addressbook';
import { addContact, deleteContact, loadContacts } from '@/services/addressbookStore';
import { setDraftRecipient } from '@/services/draft';
import { copyWithAutoClear } from '@/services/clipboard';

export default function ContactsScreen() {
  const { lang, session } = useWallet();
  const t = useT();
  const router = useRouter();
  const [list, setList] = useState<Contact[]>([]);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [askDel, setAskDel] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      loadContacts().then(setList).catch(() => setList([]));
    }, [])
  );

  if (!session) return null;

  return (
    <Screen testID="contacts">
      <Header title={t('bookTitle')} sub={t('bookSub')} />
      {!adding ? (
        <Btn testID="book-add" title={'+ ' + t('bookAdd')} onPress={() => { setAdding(true); setErr(null); }} />
      ) : (
        <Card testID="book-form">
          <Field testID="book-name" label={t('contactName')} value={name} onChangeText={setName} maxLength={40} autoCapitalize="words" />
          <Field testID="book-address" label={t('bookAddr')} value={address} onChangeText={setAddress} mono placeholder="1…" />
          {err ? <Text style={ui.err}>{err}</Text> : null}
          <View style={ui.row}>
            <Btn kind="ghost" style={{ flex: 1 }} title={t('cancel')} onPress={() => { Keyboard.dismiss(); setAdding(false); setName(''); setAddress(''); setErr(null); }} />
            <Btn testID="book-save" style={{ flex: 1 }} title={t('bookSave')} onPress={async () => {
              Keyboard.dismiss();
              setErr(null);
              try {
                setList(await addContact(name, address));
                setAdding(false);
                setName('');
                setAddress('');
              } catch (e) {
                setErr(bookError(lang, e));
              }
            }} />
          </View>
        </Card>
      )}

      {list.length === 0 ? <Notice kind="info">{t('bookEmpty')}</Notice> : null}
      {sortContacts(list).map((c) => (
        <Card key={c.id} style={{ gap: 10 }}>
          <View style={ui.row}>
            <View style={styles.avatar}><Text style={styles.avatarT}>{c.name.slice(0, 1).toUpperCase()}</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{c.name}</Text>
              <Text style={styles.addr} numberOfLines={1} ellipsizeMode="middle">{c.address}</Text>
            </View>
          </View>
          {askDel === c.id ? (
            <View style={[ui.row, { justifyContent: 'flex-end' }]}>
              <Text style={[ui.hint, { flex: 1 }]}>{t('bookDeleteQ')}</Text>
              <Btn small kind="ghost" title={t('no')} onPress={() => setAskDel(null)} />
              <Btn small kind="danger" title={t('yes')} onPress={async () => { setList(await deleteContact(c.id)); setAskDel(null); }} />
            </View>
          ) : (
            <View style={ui.row}>
              <Btn small style={{ flex: 1 }} title={t('bookSendTo')} onPress={() => { Keyboard.dismiss(); setDraftRecipient(c.address); router.push('/(tabs)/send'); }} />
              <Btn small kind="ghost" style={{ flex: 1 }} title={copied === c.id ? '✓' : t('copy')} onPress={async () => { await copyWithAutoClear(c.address); setCopied(c.id); }} />
              <Tap onPress={() => { Keyboard.dismiss(); setAskDel(c.id); }} hitSlop={8} style={{ paddingHorizontal: 6 }}>
                <Text style={{ color: colors.danger, fontWeight: '700' }}>{t('bookDelete')}</Text>
              </Tap>
            </View>
          )}
        </Card>
      ))}
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.goldTint, borderWidth: 1, borderColor: colors.goldSoft, alignItems: 'center', justifyContent: 'center' },
  avatarT: { color: colors.goldText, fontWeight: '800', fontSize: 16 },
  name: { color: colors.text, fontWeight: '800', fontSize: 15 },
  addr: { color: colors.muted, fontSize: 12, fontFamily: mono },
}));
