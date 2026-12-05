import { useDemoPerson } from '@hive/shared/client';
import { Codes } from './Codes';
import { useState } from 'react';
import { AppState, Text, View } from 'react-native';
import { countdown, time, type Quick, type Session } from '@hive/shared/client';
import type { DemoFrame } from '@hive/shared';
import { Button, Field, MapView, s } from './ui';
import { locationPermission, tracker } from './device';

export async function quickFix() {
  if (AppState.currentState !== 'active') return null;
  await locationPermission(false);
  const [latitude, longitude] = await tracker!.locate();
  return { latitude, longitude, accuracy: null, capturedAt: new Date().toISOString() };
}
export function Demo({
  frame,
  profile,
  receiving = false,
}: {
  frame: DemoFrame;
  profile?: string;
  receiving?: boolean;
}) {
  const { people, selected: d, choose } = useDemoPerson(frame, profile, receiving);
  return (
    <View style={s.card}>
      <View style={s.row}>
        {people.map((v) => (
          <View key={v.person} style={{ flex: 1 }}>
            <Button primary={v === d} title={v.person} onPress={() => choose(v.person)} />
          </View>
        ))}
      </View>
      <Text style={s.name}>
        {d.origin} → {d.destination}
      </Text>
      <Text style={s.label}>
        Sandbox · {d.status} · {d.progress}% · {d.elapsed}
      </Text>
      {!!d.path.length && <MapView key={d.person} height={300} demo path={d.path} points={d.points} />}
    </View>
  );
}
export function QuickStatus({ quick: q }: { quick: Quick }) {
  return q.out ? (
    <View style={[s.card, { backgroundColor: '#def2ed' }]}>
      <Text style={s.label}>
        Sharing with {q.out.name} · {q.out.endsAt ? 'until ' + time(q.out.endsAt) : 'ongoing'}
      </Text>
      <Text style={s.small}>
        {q.fault || (q.updating ? 'Keep Hive open for updates.' : 'This device is not sending updates.')} Last
        fix {time(q.out.point.capturedAt)}.
      </Text>
      {!q.updating && <Button primary title="Use GPS from this device" onPress={q.resume} />}
      <Button title="Stop sharing" onPress={q.stop} />
    </View>
  ) : null;
}
export function ShareAction({
  quick: q,
  id,
  email,
  back = false,
}: {
  quick: Quick;
  id: string;
  email: string;
  back?: boolean;
}) {
  const sent = q.sent(email);
  if (q.out || sent)
    return sent ? (
      <Text style={s.label}>Already sharing{sent.endsAt ? ' · until ' + time(sent.endsAt) : ''}</Text>
    ) : null;
  return (
    <>
      {back && (
        <Text style={s.small}>Shares this device’s recent path until you stop or Hive access ends.</Text>
      )}
      <Button primary title="Share location" onPress={() => q.start(id)} />
    </>
  );
}
export function Incoming({ quick: q }: { quick: Quick }) {
  return (
    <>
      {q.incoming.map((v) => (
        <View style={s.card} key={v.id}>
          <Text style={s.name}>{v.name}</Text>
          <Text style={s.small}>
            {v.email} · {v.endsAt ? 'Until ' + time(v.endsAt) : 'Live location'}
          </Text>
          <Text style={s.small}>
            🔵 {v.name}
            {q.sent(v.email) ? ' · 🟢 You' : ''} · OpenStreetMap streets
          </Text>
          <MapView points={v.points ?? [v.point]} mine={q.sent(v.email)?.points} />
          <Text style={s.label}>
            {q.now - Date.parse(v.point.capturedAt) > 30000 ? 'Last known' : 'Live'} ·{' '}
            {time(v.point.capturedAt)} · {v.point.latitude.toFixed(5)}, {v.point.longitude.toFixed(5)}
          </Text>
          <ShareAction quick={q} id={v.invitationId} email={v.email} back />
        </View>
      ))}
    </>
  );
}
export function QuickSend({ quick: q, session }: { quick: Quick; session: Session }) {
  const [invite, open] = useState(false);
  const [email, set] = useState('');
  const hive = session.circle!.hive;
  return (
    <>
      <Text style={s.title}>Live location</Text>
      <Text style={s.text}>
        Share this device’s location until you stop or Hive access ends. Closing Hive pauses updates and
        leaves your recent path visible.
      </Text>
      {q.peers.map((v) => (
        <View style={s.card} key={v.id}>
          <Text style={s.name}>{v.name}</Text>
          <Text style={s.small}>{v.email}</Text>
          <ShareAction quick={q} id={v.id} email={v.email} />
        </View>
      ))}
      {hive?.invitations
        .filter((v) => !v.member)
        .map((v) => (
          <Text style={s.small} key={v.id}>
            {v.email} · Invitation pending
          </Text>
        ))}
      <Codes session={session} now={q.now} />
      {invite ? (
        <View style={s.card}>
          <Field
            label="Contact email"
            keyboardType="email-address"
            autoCapitalize="none"
            value={email}
            onChangeText={set}
          />
          <Text style={s.small}>
            Connect once to share either way. Location stays private until you tap Share.
          </Text>
          <Button
            title="Invite in Hive"
            onPress={async () => {
              if (!hive && !(await session.saveHive('My Hive'))) return;
              if (await session.invite({ email, emergency: false, journey: null })) {
                set('');
                open(false);
              }
            }}
          />
        </View>
      ) : (
        <Button title="Invite someone" onPress={() => open(true)} />
      )}
    </>
  );
}
