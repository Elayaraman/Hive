import { directions } from '@hive/shared/directions';
import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { countdown, signal, time, useClock, type Session } from '@hive/shared/client';
import { client, locationPermission, startGPS, tracker } from './device';
import { Button, Field, Icon, MapView, Tile, gold, ink, s } from './ui';

export type Confirm = 'stop' | 'arrival' | 'check' | 'reset';
export type Page =
  | Confirm
  | 'receive'
  | 'home'
  | 'circle'
  | 'settings'
  | 'profile'
  | 'hive'
  | 'invite'
  | 'share'
  | 'plan'
  | 'pins';
type Props = { session: Session; go: (p: Page) => void };

function Pin({ label, value, change }: { label: string; value: string; change: (s: string) => void }) {
  return (
    <Field
      label={label}
      value={value}
      onChangeText={change}
      keyboardType="number-pad"
      secureTextEntry
      maxLength={label === 'Current PIN' || label === 'Your PIN' ? 6 : 4}
      autoComplete="off"
    />
  );
}

export function Pins({ session, go }: Props) {
  const [pin, setPin] = useState(''),
    [safe, setSafe] = useState(''),
    [duress, setDuress] = useState('');
  const [repeat, setRepeat] = useState('');
  return (
    <>
      <Text style={s.title}>Safety PINs</Text>
      <Text style={s.text}>Choose two different four-digit codes. Keep both private.</Text>
      {session.circle?.pinsSet && <Pin label="Current PIN" value={pin} change={setPin} />}
      <Pin label="Safe PIN" value={safe} change={setSafe} />
      <Pin label="Repeat safe PIN" value={repeat} change={setRepeat} />
      <Pin label="Duress PIN" value={duress} change={setDuress} />
      <Text style={s.small}>
        Your safe PIN confirms safety and resolves alerts. Your duress PIN appears to confirm but raises a
        silent alert for eligible contacts.
      </Text>
      <Button
        primary
        icon="lock"
        title="Save PINs"
        onPress={async () => {
          if (safe !== repeat) {
            await session.run(async () => {
              throw new Error('Safe PINs do not match.');
            });
          } else if (await session.change('/safety/pins', 'PUT', { pin, safe, duress })) go('home');
        }}
      />
    </>
  );
}

const titles: Record<Confirm, string> = {
  check: 'Confirm safety',
  stop: 'End sharing',
  arrival: 'Confirm arrival',
  reset: 'Reset session',
};

export function ConfirmAction({ session, go, action }: Props & { action: Confirm }) {
  const [pin, setPin] = useState('');
  const [sessionId] = useState(session.circle?.sharing?.id ?? null);
  return (
    <>
      <Text style={s.title}>{titles[action]}</Text>
      <Text style={s.text}>
        {action === 'check'
          ? 'Record a check-in and close open alerts.'
          : action === 'reset'
            ? 'End sharing, close alerts and sign out. Your Hive and PINs stay saved.'
            : 'End location sharing and close open alerts.'}
      </Text>
      <Pin label="Your PIN" value={pin} change={setPin} />
      <Button
        title={titles[action]}
        primary
        onPress={async () => {
          const ok = await session.change('/safety/confirm', 'POST', { action, pin, sessionId });
          setPin('');
          if (!ok) return;
          if (sessionId && action !== 'check') tracker?.stop(sessionId);
          if (action === 'reset') await session.signOut();
          go('home');
        }}
      />
    </>
  );
}

export function Overview({ session, go }: Props) {
  const circle = session.circle!;
  const live = circle.sharing;
  const contacts = circle.hive!.invitations.filter((c) => c.member);
  const emergency = contacts.filter((c) => c.emergency && !c.journey);
  const now = useClock(circle.serverTime);
  const due = live?.dueAt && live.dueAt < live.endsAt ? live.dueAt : null;
  const late = due && Date.parse(due) <= now;
  const allowed = circle.pinsSet && contacts.length > 0;
  const canAlert = allowed && (emergency.length > 0 || !!live?.invitationIds.length);
  function start(page: Page) {
    go(!circle.pinsSet ? 'pins' : contacts.length ? page : 'circle');
  }
  const sos = () => sendSOS(session);

  return (
    <>
      {circle.incidents.map((alert) => (
        <View
          key={alert.id}
          style={[s.card, { backgroundColor: alert.warningUntil ? '#fff0cd' : '#ffe6e3' }]}
        >
          <Text style={[s.name, s.danger]}>
            {alert.cause} · {alert.warningUntil ? 'Warning' : 'Urgent'}
          </Text>
          <Text style={s.small}>{alert.events.at(-1)?.text}</Text>
          {['Off route', 'Unexpected stop'].includes(alert.cause) &&
            !alert.events.some((e) => e.acknowledgedBy === 'traveller') && (
              <Button
                title="Acknowledge warning"
                onPress={() => session.change('/safety/incidents/' + alert.id + '/ack', 'POST')}
              />
            )}
          {alert.events
            .filter((e) => e.acknowledgedBy)
            .map((e) => (
              <Text key={e.acknowledgedBy} style={s.small}>
                {e.text}
              </Text>
            ))}
          <Button title="Confirm safety" onPress={() => go('check')} />
        </View>
      ))}
      {live ? (
        <>
          <View style={s.row}>
            <Text style={[s.label, { color: signal(live, now) === 'Live' ? '#127354' : '#97500e' }]}>
              ● {signal(live, now)}
            </Text>
            <Text style={s.small}>
              Until {time(live.endsAt)} · {live.invitationIds.length}{' '}
              {live.invitationIds.length === 1 ? 'contact' : 'contacts'}
            </Text>
          </View>
          <Text style={s.title} numberOfLines={2}>
            {live.plan?.name.split(',')[0] || live.journeyName || 'Sharing location'}
          </Text>
          {!live.invitationIds.length && (
            <Text style={s.error}>No viewers left. End this session to choose new contacts.</Text>
          )}
          {tracker?.current() !== live.id &&
            Date.parse(live.endsAt) > now &&
            live.invitationIds.length > 0 && (
              <Button
                title="Resume GPS on this device"
                icon="navigation"
                primary
                onPress={() =>
                  session.run(async () => {
                    await locationPermission(true);
                    const grant = await (
                      await client.request(session.user!, '/sharing/' + live.id + '/resume', 'POST')
                    ).json();
                    await startGPS(grant);
                  })
                }
              />
            )}
          <View style={[s.row, s.card, { backgroundColor: late ? '#fff0c3' : ink }]}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ color: late ? ink : 'white', fontSize: 14, fontWeight: '600' }}>
                {late ? live.reason || 'Check-in due' : due ? 'Next check-in' : 'Check-in timer'}
              </Text>
              <Text
                style={{
                  color: late ? ink : gold,
                  fontSize: 25,
                  fontWeight: '800',
                  fontVariant: ['tabular-nums'],
                }}
              >
                {late ? 'Due now' : due ? countdown(due, now) : 'Off'}
              </Text>
            </View>
            <Button
              primary
              title={live.reason === 'Confirm arrival' ? 'I’ve arrived' : 'I’m safe'}
              onPress={() => go(live.reason === 'Confirm arrival' ? 'arrival' : 'check')}
            />
          </View>
          {live.reason === 'Confirm arrival' && (
            <Button title="Check in and continue" onPress={() => go('check')} />
          )}
          {(live.points.length > 0 || live.plan) && <MapView points={live.points} path={live.plan?.path} />}
          {live.plan && (
            <Text style={s.label}>
              {live.plan.mode} · ETA {time(live.plan.eta)}
              {live.progress != null ? ' · ' + live.progress + '% of route' : ''}
            </Text>
          )}
          {live.plan && (
            <Button
              title="Directions in Google Maps"
              icon="external-link"
              onPress={() =>
                session.run(() => Linking.openURL(directions(live.plan!.path.at(-1)!, live.plan!.mode)))
              }
            />
          )}
          <View style={s.row}>
            <Button title={live.plan ? 'Replan' : 'Add route'} icon="map" onPress={() => go('plan')} />
            <Button title="End sharing" icon="square" onPress={() => go('stop')} />
          </View>
        </>
      ) : (
        <>
          <Text style={s.title}>Hi, {circle.profile.name?.split(' ')[0]}</Text>
          <View style={[s.row, { justifyContent: 'flex-start' }]}>
            <Icon name="lock" size={16} />
            <Text style={s.small}>Safety trip is off</Text>
          </View>
          {!allowed && (
            <Tile
              title={!circle.pinsSet ? 'Set up safety PINs' : 'Invite a contact'}
              description="Finish setup to start sharing"
              icon="shield"
              accent
              onPress={() => start('share')}
            />
          )}
          <Tile
            title="Plan a journey"
            description="Choose a route, ETA and contacts"
            icon="map"
            accent={allowed}
            onPress={() => start('plan')}
          />
          <Tile
            title="Share now"
            description="GPS and check-ins without a route"
            icon="navigation"
            onPress={() => start('share')}
          />
          <Pressable accessibilityRole="button" style={s.row} onPress={() => go('circle')}>
            <Text style={s.heading}>{circle.hive!.name}</Text>
            <Icon name="chevron-right" />
          </Pressable>
          <View style={{ flexDirection: 'row', gap: 14 }}>
            {contacts.slice(0, 4).map((c) => (
              <Pressable
                key={c.id}
                onPress={() => go('circle')}
                style={{ alignItems: 'center', gap: 4, width: 60 }}
              >
                <View style={[s.tileIcon, { borderRadius: 40, backgroundColor: '#cdebe1' }]}>
                  <Text style={s.action}>{c.member!.name?.slice(0, 1)}</Text>
                </View>
                <Text numberOfLines={1} style={s.small}>
                  {c.member!.name?.split(' ')[0]}
                </Text>
              </Pressable>
            ))}
            <Pressable onPress={() => go('invite')} style={{ alignItems: 'center', gap: 4 }}>
              <View style={[s.tileIcon, { borderRadius: 40 }]}>
                <Icon name="plus" />
              </View>
              <Text style={s.small}>Invite</Text>
            </Pressable>
          </View>
        </>
      )}
      <View style={[s.card, { backgroundColor: '#fff2ef', borderColor: '#efd8d6' }]}>
        <View style={s.row}>
          <Text style={[s.name, s.danger]}>Emergency</Text>
          <Pressable accessibilityRole="button" onPress={() => Linking.openURL('tel:112')}>
            <Text style={[s.action, s.danger]}>Dial 112 ↗</Text>
          </Pressable>
        </View>
        <Text style={s.small}>
          {!canAlert
            ? 'Set up PINs and add an ongoing emergency contact for one-tap SOS.'
            : live
              ? 'SOS shares this alert and its GPS trail with selected and ongoing emergency contacts.'
              : 'One tap alerts ongoing emergency contacts and shares GPS for up to 1 hour. Reports expire 24 hours after resolution.'}
        </Text>
        {canAlert && !live && (
          <Pressable
            accessibilityRole="button"
            onPress={sos}
            style={[s.button, { backgroundColor: '#b82b3d' }]}
          >
            <Icon name="alert-triangle" color="white" />
            <Text style={[s.action, { color: 'white' }]}>Send SOS</Text>
          </Pressable>
        )}
      </View>
    </>
  );
}

export function sendSOS(session: Session) {
  void session.run(async () => {
    const grant = await (await client.request(session.user!, '/sharing/sos', 'POST')).json();
    session.reloadData();
    if (grant) {
      try {
        await locationPermission(true);
        await startGPS(grant);
      } catch {
        throw new Error('SOS recorded. Allow precise location and resume GPS to share your position.');
      }
    }
  });
}
