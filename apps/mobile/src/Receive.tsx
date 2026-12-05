import { Incoming, ShareAction } from './Quick';
import type { Quick } from '@hive/shared/client';
import { Alert, Linking, Text, View } from 'react-native';
import { accessLabel, signal, time, useClock, type Session } from '@hive/shared/client';
import { directions } from '@hive/shared/directions';
import { Button, MapView, s } from './ui';

export function Receive({
  session,
  inviteBack,
  quick,
}: {
  quick: Quick;
  session: Session;
  inviteBack: (email: string) => void;
}) {
  const circle = session.circle!;
  const now = useClock(circle.serverTime);
  const incoming = circle.connections.filter(
    (c) => (!c.journey || Date.parse(c.journey.endsAt) > now) && (c.accepted || Date.parse(c.acceptBy) > now),
  );
  const rank = (c: (typeof incoming)[number]) =>
    c.incidents.some((a) => !a.resolvedAt) ? 0 : c.live ? 1 : c.accepted ? 3 : 2;
  return (
    <>
      <Text style={s.title}>Receive</Text>
      <Text style={s.text}>
        People who invite {session.user?.email} appear here. You choose separately when to send your location.
      </Text>
      <Incoming quick={quick} />
      {!quick.incoming.length && !incoming.length && (
        <Text style={s.name}>No incoming invitations or trips</Text>
      )}
      {incoming
        .sort((a, b) => rank(a) - rank(b))
        .map((c) => {
          const live = c.live && Date.parse(c.live.endsAt) > now ? c.live : null;
          const reverse = circle.hive?.invitations.find((v) => v.email === c.ownerEmail);
          const alerts = c.incidents.filter((v) => !v.resolvedAt);
          const snapshot = alerts.find((a) => a.snapshot)?.snapshot;
          const points = live?.points.length
            ? live.points
            : snapshot
              ? [snapshot.point, ...(snapshot.trail ?? [])]
              : [];
          const at = points[0];
          return (
            <View key={c.id} style={s.card}>
              <Text style={s.heading}>
                {c.owner.name} · {c.hiveName}
              </Text>
              <Text style={s.small}>
                {c.ownerEmail} · {accessLabel(c)}
              </Text>
              {!c.accepted ? (
                <>
                  <Text style={s.text}>
                    Accepting shares your name and optional phone number. Your GPS stays private.
                  </Text>
                  <Button primary title="Accept invitation" onPress={() => session.accept(c.id)} />
                </>
              ) : (
                <>
                  {alerts.map((a) => (
                    <View key={a.id} style={{ gap: 8 }}>
                      <Text style={s.error}>
                        {a.warningUntil ? 'Warning' : 'Urgent'} · {a.cause}
                      </Text>
                      {a.events.some((e) => e.acknowledgedBy === 'traveller') && (
                        <Text style={s.small}>Traveller acknowledged warning</Text>
                      )}
                      {a.events.some((e) => e.acknowledgedBy === c.id) ? (
                        <Text style={s.label}>Acknowledged · still open</Text>
                      ) : (
                        <Button
                          title="Acknowledge"
                          onPress={() => session.change('/safety/incidents/' + a.id + '/ack', 'POST')}
                        />
                      )}
                    </View>
                  ))}
                  <Text style={s.label}>
                    {live ? signal(live, now) + ' · until ' + time(live.endsAt) : 'No active safety trip'}
                  </Text>
                  {live?.reason && <Text style={s.text}>{live.reason}</Text>}
                  {live?.plan && (
                    <Text style={s.text}>
                      {live.plan.name} · ETA {time(live.plan.eta)}
                    </Text>
                  )}
                  {(at || live?.plan) && (
                    <>
                      <Text style={s.small}>
                        🔵 {c.owner.name}
                        {quick.sent(c.ownerEmail) ? ' · 🟢 You' : ''}
                      </Text>
                      <MapView
                        incident={alerts.length > 0}
                        mine={quick.sent(c.ownerEmail)?.points}
                        path={live?.plan?.path}
                        points={points}
                      />
                    </>
                  )}
                  {at && (
                    <>
                      <Text style={s.small}>
                        {live?.points.length ? 'GPS' : 'Incident fix'} · {time(at.capturedAt)} ·{' '}
                        {at.latitude.toFixed(5)}, {at.longitude.toFixed(5)}
                        {live?.battery != null ? ' · ' + live.battery + '% battery' : ''}
                      </Text>
                      <Button
                        title="Directions to last fix"
                        icon="external-link"
                        onPress={() =>
                          session.run(() => Linking.openURL(directions([at.latitude, at.longitude])))
                        }
                      />
                      <Text style={s.small}>Opens Google Maps with this location.</Text>
                    </>
                  )}
                  {!quick.incoming.some((v) => v.email === c.ownerEmail) && (
                    <>
                      <Text style={s.small}>Live location and path while Hive is open.</Text>
                      <ShareAction quick={quick} id={c.id} email={c.ownerEmail} back />
                    </>
                  )}
                  {reverse ? (
                    <Text style={s.small}>
                      {!reverse.member
                        ? 'Return invitation pending'
                        : circle.sharing?.invitationIds.includes(reverse.id)
                          ? 'You’re sharing back'
                          : 'In My Hive · choose them when sharing'}
                    </Text>
                  ) : (
                    <Button
                      title={circle.hive ? 'Invite for safety trips' : 'Set up safety trips'}
                      onPress={() => inviteBack(c.ownerEmail)}
                    />
                  )}
                </>
              )}
              <Button
                title={c.accepted ? 'Leave this Hive' : 'Decline invitation'}
                onPress={() =>
                  Alert.alert(c.hiveName, 'Remove incoming access? Any sharing you started stays separate.', [
                    { text: 'Cancel' },
                    { text: 'Remove', onPress: () => void session.remove(c.id) },
                  ])
                }
              />
            </View>
          );
        })}
      <Button title="Refresh" onPress={session.refresh} />
    </>
  );
}
