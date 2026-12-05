import { useState } from 'react';
import { Text, View } from 'react-native';
import { countdown, type Session } from '@hive/shared/client';
import { s, Button, Field } from './ui';
export function Codes({ session, now }: { session: Session; now: number }) {
  const [join, set] = useState(false),
    [code, change] = useState('');
  const links = session.circle?.links;
  const active = links?.until && Date.parse(links.until) > now;
  return (
    <View style={s.card}>
      <Text style={s.name}>Connect with a Hive code</Text>
      {active ? (
        <Text style={s.name}>
          {links.code} · {countdown(links.until!, now)} left · reusable
        </Text>
      ) : null}
      <Button title={active ? 'New code' : 'Create code'} onPress={() => session.change('/codes', 'POST')} />
      <Button title="Join with code" onPress={() => set(!join)} />
      {join && (
        <>
          <Field
            label="Hive code"
            keyboardType="number-pad"
            maxLength={4}
            value={code}
            onChangeText={change}
          />
          <Text style={s.small}>
            After approval, the owner sees your profile and other code members see your name and email. GPS
            stays off.
          </Text>
          <Button
            primary
            title="Request to join"
            onPress={async () => {
              if (await session.change('/codes/join', 'POST', { code })) {
                set(false);
                change('');
              }
            }}
          />
        </>
      )}
      {links?.requests.map((r) => (
        <View key={r.id} style={{ gap: 8 }}>
          <Text style={s.label}>{r.mine ? 'Waiting for ' + r.hive : r.name + ' · ' + r.email}</Text>
          {!r.mine && (
            <>
              <Text style={s.small}>
                Approve only someone you recognise. This connects them with your Hive’s code members and
                shares your profile.
              </Text>
              <Button
                primary
                title="Approve"
                onPress={() => session.change('/codes/' + r.id + '/accept', 'POST')}
              />
            </>
          )}
          <Button
            title={r.mine ? 'Cancel request' : 'Decline'}
            onPress={() => session.change('/codes/' + r.id, 'DELETE')}
          />
        </View>
      ))}
    </View>
  );
}
