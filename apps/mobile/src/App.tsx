import { io } from 'socket.io-client';
import { useEffect, useState, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Keyboard,
  Pressable,
  ScrollView,
  StatusBar,
  AppState,
  Linking,
  Switch,
  Text,
  View,
} from 'react-native';
import type { Circle, Contact, Profile } from '@hive/shared';
import { accessLabel, dateLabel, useCircle, type Session } from '@hive/shared/client';

import { client } from './device';
import { DemoOverride, Button, Field, Icon, Tile, gold, ink, s } from './ui';
import { sendSOS, ConfirmAction, Overview, Pins, type Page } from './Safety';
import { useQuick, useDemo, useDemoWarnings } from '@hive/shared/client';
import { Demo, QuickSend, quickFix, QuickStatus } from './Quick';
import { Receive } from './Receive';
import { Planner, Sharing } from './Journey';

type Hive = NonNullable<Circle['hive']>;

function Login({ session }: { session: Session }) {
  const [create, setCreate] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  return (
    <>
      <View style={[s.tileIcon, { width: 64, height: 64, backgroundColor: gold, marginTop: 32 }]}>
        <Icon name="navigation" size={30} />
      </View>
      <Text style={s.title}>{create ? 'Create account' : 'Sign in'}</Text>
      <Text style={s.text}>Plan your journey and choose who can follow along.</Text>
      <Field
        label="Email address"
        autoCapitalize="none"
        keyboardType="email-address"
        autoComplete="email"
        value={email}
        onChangeText={setEmail}
      />
      <Field
        label="Password"
        secureTextEntry
        autoComplete={create ? 'new-password' : 'current-password'}
        value={password}
        onChangeText={setPassword}
      />
      <Button
        primary
        title={create ? 'Create account' : 'Sign in'}
        onPress={() => {
          Keyboard.dismiss();
          void session.signIn(email, password, create);
        }}
      />
      <Button
        title={create ? 'Sign in instead' : 'Create account'}
        onPress={() => {
          session.clearError();
          setCreate(!create);
        }}
      />
    </>
  );
}

function ProfileForm({ session, profile, close }: { session: Session; profile: Profile; close: () => void }) {
  const [name, setName] = useState(profile.name || '');
  const [phone, setPhone] = useState(profile.phone || '');
  return (
    <>
      <Text style={s.title}>Your profile</Text>
      <Text style={s.text}>
        Invitations show your name and email. Accepted contacts can also see your phone number.
      </Text>
      <Field label="Name" maxLength={60} value={name} onChangeText={setName} />
      <Field
        label="Phone with country code (optional)"
        placeholder="+91"
        keyboardType="phone-pad"
        value={phone}
        onChangeText={setPhone}
      />
      <Button
        primary
        title="Save profile"
        onPress={async () => {
          if (await session.saveProfile({ name, phone })) close();
        }}
      />
    </>
  );
}

function HiveForm({ session, close }: { session: Session; close: () => void }) {
  const hive = session.circle?.hive;
  const [name, setName] = useState(hive?.name || '');
  return (
    <>
      <Text style={s.title}>{hive ? 'Rename Hive' : 'Create a private Hive'}</Text>
      <Text style={s.text}>
        Only people you invite can join. Each contact sees your details and their own access.
      </Text>
      <Field
        label="Hive name"
        placeholder="Family & friends"
        maxLength={60}
        value={name}
        onChangeText={setName}
      />
      <Button
        primary
        title={hive ? 'Save name' : 'Create Hive'}
        onPress={async () => {
          if (await session.saveHive(name)) close();
        }}
      />
    </>
  );
}

function InviteForm({
  session,
  hive,
  close,
  recipient,
}: {
  session: Session;
  hive: Hive;
  close: () => void;
  recipient: string;
}) {
  const [email, setEmail] = useState(recipient);
  const [emergency, setEmergency] = useState(false);
  const [scope, setScope] = useState('ongoing');
  const [name, setName] = useState('');
  const [hours, setHours] = useState('6');
  const choices = [
    { id: 'ongoing', label: 'Ongoing access' },
    { id: 'new', label: 'New journey' },
    ...hive.journeys.map((j) => ({ id: j.id, label: `${j.name} · Until ${dateLabel(j.endsAt)}` })),
  ];
  return (
    <>
      <Text style={s.title}>Invite a contact</Text>
      <Field
        label="Contact email"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
      />
      <View style={s.row}>
        <Text style={s.label}>Emergency contact</Text>
        <Switch accessibilityLabel="Emergency contact" value={emergency} onValueChange={setEmergency} />
      </View>
      <Text style={s.label}>Access</Text>
      <View style={s.field}>
        {choices.map((choice) => (
          <Pressable
            key={choice.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: choice.id === scope }}
            style={[s.choice, choice.id === scope && s.selected]}
            onPress={() => setScope(choice.id)}
          >
            <Text style={s.action}>
              {choice.id === scope ? '●' : '○'} {choice.label}
            </Text>
          </Pressable>
        ))}
      </View>
      {scope === 'new' && (
        <>
          <Field
            label="Journey name"
            maxLength={60}
            value={name}
            onChangeText={setName}
            placeholder="Train home"
          />
          <Field
            label="Hours from now (1–72)"
            keyboardType="number-pad"
            maxLength={2}
            value={hours}
            onChangeText={setHours}
          />
        </>
      )}
      <Text style={s.text}>
        Ask them to accept in the contact dashboard within 48 hours or before the journey ends, whichever
        comes first.
      </Text>
      <Button
        primary
        title="Invite in Hive"
        onPress={async () => {
          const journey =
            scope === 'ongoing' ? null : scope === 'new' ? { name, hours: Number(hours) } : { id: scope };
          if (await session.invite({ email, emergency, journey })) close();
        }}
      />
    </>
  );
}

function confirmRemoval(title: string, description: string, remove: () => void) {
  Alert.alert(title, description, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Confirm', style: 'destructive', onPress: remove },
  ]);
}

function ContactCard({ item, session }: { item: Contact; session: Session }) {
  const action = item.member ? 'Revoke access' : 'Cancel invitation';
  return (
    <View style={s.card}>
      <Text style={s.name}>{item.member?.name || item.email}</Text>
      {item.member && <Text style={s.text}>{item.email}</Text>}
      {item.member?.phone && (
        <Text selectable style={s.text}>
          {item.member.phone}
        </Text>
      )}
      <Text style={s.label}>{item.emergency ? 'Emergency contact' : 'Trusted contact'}</Text>
      <Text style={s.text}>{accessLabel(item)}</Text>
      {!item.member && <Text style={s.text}>Accept by {dateLabel(item.acceptBy)}</Text>}
      <Button
        danger
        title={action}
        onPress={() => confirmRemoval(action, item.email, () => session.remove(item.id))}
      />
    </View>
  );
}

function Contacts({ session, hive, go }: { session: Session; hive: Hive; go: (page: Page) => void }) {
  const members = hive.invitations.filter((item) => item.member);
  const pending = hive.invitations.filter((item) => !item.member);
  return (
    <>
      <Text style={s.title}>{hive.name}</Text>
      <Button primary title="Invite a contact" onPress={() => go('invite')} />
      <Text style={s.heading}>Contacts</Text>
      {members.length === 0 && (
        <Text style={s.text}>Contacts appear here once they accept your invitation.</Text>
      )}
      {members.map((item) => (
        <ContactCard key={item.id} item={item} session={session} />
      ))}
      {pending.length > 0 && <Text style={s.heading}>Pending invitations</Text>}
      {pending.map((item) => (
        <ContactCard key={item.id} item={item} session={session} />
      ))}
      {hive.journeys.length > 0 && <Text style={s.heading}>Journey access</Text>}
      {hive.journeys.map((j) => (
        <View key={j.id} style={s.card}>
          <Text style={s.name}>{j.name}</Text>
          <Text style={s.text}>Until {dateLabel(j.endsAt)}</Text>
          <Button
            title="End journey access"
            danger
            onPress={() =>
              confirmRemoval(j.name, 'End all invitations and contact access for this journey?', () =>
                session.endJourney(j.id),
              )
            }
          />
        </View>
      ))}
      <Button title="Rename Hive" onPress={() => go('hive')} />
    </>
  );
}

export default function App() {
  const session = useCircle(client);
  const quick = useQuick(session, client, quickFix);
  const demo = useDemo(client);
  const warnings = useDemoWarnings(demo, session.circle?.profile.name ?? undefined, client.apiUrl);

  const scroll = useRef<ScrollView>(null);
  const alertKey = warnings.notices
    .map((v) => v.id + v.urgent)
    .sort()
    .join(',');
  useEffect(() => {
    if (alertKey) scroll.current?.scrollTo({ y: 0, animated: true });
  }, [alertKey]);
  const [advanced, setAdvanced] = useState(false);
  const { user, verified, circle, busy } = session;
  useEffect(() => {
    if (!user || !verified) return;
    const socket = io(client.apiUrl, {
      auth: (send) => {
        void user
          .getIdToken()
          .then((token) => send({ token }))
          .catch(() => send({}));
      },
    });
    socket.on('tracking:changed', session.reloadData);
    socket.on('connect', session.reloadData);
    return () => {
      socket.disconnect();
    };
  }, [user, verified, session.reloadData]);
  const [page, setPage] = useState<Page>('home');
  const [recipient, setRecipient] = useState('');
  async function signOut() {
    if (quick.out && quick.updating && !(await session.change('/quick/' + quick.out.id, 'DELETE')))
      return false;
    return session.signOut();
  }
  function go(next: Page) {
    setRecipient('');
    Keyboard.dismiss();
    session.clearError();
    setPage(next);
  }
  const close = () => go(page === 'invite' || (page === 'hive' && circle?.hive) ? 'circle' : 'home');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') session.reloadData();
    });
    return () => sub.remove();
  }, [session.reloadData]);
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (busy) return true;
      if (page === 'home') return false;
      close();
      return true;
    });
    return () => listener.remove();
  }, [page, busy]);

  function content() {
    if (!client.configured)
      return <Text style={s.text}>Set EXPO_PUBLIC_FIREBASE_API_KEY to enable sign-in.</Text>;
    if (!user) return <Login session={session} />;
    if (!verified)
      return (
        <>
          <Text style={s.title}>Verify your email</Text>
          <Text style={s.text}>{session.verificationHelp}</Text>
          <Button primary title="Check again" onPress={session.verify} />
          <Button title="Resend link" onPress={session.resend} />
        </>
      );
    if (!circle)
      return session.error ? <Button title="Retry" onPress={session.refresh} /> : <ActivityIndicator />;
    if (page === 'profile' || !circle.profile.name)
      return <ProfileForm session={session} profile={circle.profile} close={close} />;
    if (page === 'receive')
      return (
        <Receive
          quick={quick}
          session={session}
          inviteBack={(email) => {
            go(circle.hive ? 'invite' : 'hive');
            setRecipient(email);
          }}
        />
      );
    if (page === 'home') {
      const active = circle.sharing || circle.incidents.length > 0;
      return (
        <>
          {active && <Overview session={session} go={go} />}
          <QuickSend quick={quick} session={session} />
          {!active && (
            <>
              <Button
                title="Safety trips & contact settings"
                icon={advanced ? 'chevron-up' : 'chevron-down'}
                onPress={() => setAdvanced(!advanced)}
              />
              {advanced &&
                (circle.hive ? (
                  <Overview session={session} go={go} />
                ) : (
                  <HiveForm session={session} close={close} />
                ))}
            </>
          )}
        </>
      );
    }
    if (page === 'hive' || !circle.hive)
      return <HiveForm session={session} close={recipient ? () => setPage('invite') : close} />;
    if (page === 'invite')
      return <InviteForm recipient={recipient} session={session} hive={circle.hive} close={close} />;
    if (page === 'circle') return <Contacts session={session} hive={circle.hive} go={go} />;
    if (page === 'pins') return <Pins session={session} go={go} />;
    if (page === 'plan') return <Planner session={session} close={close} />;
    if (page === 'share' && !circle.sharing) return <Sharing session={session} close={close} />;
    if (page === 'check' || page === 'stop' || page === 'arrival' || page === 'reset')
      return <ConfirmAction action={page} session={session} go={go} />;
    if (page === 'settings')
      return (
        <>
          <Text style={s.title}>Safety & profile</Text>
          <Tile
            icon="user"
            title={circle.profile.name}
            description={user.email || 'Edit profile'}
            onPress={() => go('profile')}
          />
          <Tile
            icon="lock"
            title="Safety PINs"
            description={circle.pinsSet ? 'Change your PINs' : 'Set up your two PINs'}
            onPress={() => go('pins')}
          />
          {circle.pinsSet && (
            <>
              <Tile
                title="Confirm safety"
                description="Record a check-in and resolve alerts"
                icon="shield"
                onPress={() => go('check')}
              />
              <Tile
                title="Reset session"
                description="End sharing and sign out using your PIN"
                icon="rotate-ccw"
                onPress={() => go('reset')}
              />
            </>
          )}
          <Text style={s.small}>
            A missed check-in warns contacts after 60 seconds and escalates at 3 minutes. Use the emergency
            dialler for immediate help.
          </Text>
          {!circle.sharing && (
            <Button
              title="Sign out"
              icon="log-out"
              onPress={async () => {
                if (await signOut()) go('home');
              }}
            />
          )}
        </>
      );
    return <Overview session={session} go={go} />;
  }

  const tabs = [
    ['home', 'navigation', 'Send'],
    ['receive', 'inbox', 'Receive'],
    ['circle', 'users', 'My Hive'],
    ['settings', 'shield', 'Safety'],
  ] as const;
  const main = tabs.some(([id]) => id === page);
  return (
    <View style={s.screen}>
      <StatusBar barStyle="dark-content" />
      <View
        style={[
          s.row,
          { paddingHorizontal: 20, paddingTop: (StatusBar.currentHeight ?? 24) + 8, paddingBottom: 8 },
        ]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
          {!main && (
            <Pressable
              accessibilityLabel="Back"
              disabled={busy}
              onPress={close}
              style={{ paddingVertical: 10, paddingRight: 8 }}
            >
              <Icon name="arrow-left" />
            </Pressable>
          )}
          <View style={[s.tileIcon, { width: 35, height: 35, borderRadius: 12, backgroundColor: gold }]}>
            <Icon name="hexagon" />
          </View>
          <Text style={{ color: ink, fontWeight: '900', fontSize: 24, letterSpacing: -1 }}>Hive</Text>
        </View>
        {busy ? (
          <ActivityIndicator color={ink} />
        ) : circle?.pinsSet &&
          ((circle.sharing?.invitationIds.length ?? 0) > 0 ||
            circle.hive?.invitations.some((c) => c.emergency && !c.journey && c.member)) ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send SOS"
            onPress={() => sendSOS(session)}
            style={[s.row, { gap: 5, backgroundColor: '#b82b3d', padding: 12, borderRadius: 15 }]}
          >
            <Icon name="alert-triangle" size={16} color="white" />
            <Text style={{ fontWeight: '800', color: 'white' }}>SOS</Text>
          </Pressable>
        ) : (
          client.emulator && <Text style={s.small}>Local demo</Text>
        )}
      </View>
      {main &&
        page !== 'receive' &&
        circle?.connections.some((c) => c.incidents.some((a) => !a.resolvedAt)) && (
          <Button danger title="Incoming safety alert · Review" onPress={() => go('receive')} />
        )}
      {session.error && (
        <Text accessibilityLiveRegion="polite" style={s.error}>
          {session.error}
        </Text>
      )}
      <ScrollView
        ref={scroll}
        key={page}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={s.body}
        pointerEvents={busy ? 'none' : 'auto'}
      >
        {user && !circle?.hive && <Text style={s.text}>{user.email}</Text>}
        {warnings.notices.map((w) => (
          <View key={w.id} style={[s.card, { backgroundColor: w.urgent ? '#ffe1e4' : '#fff0cd' }]}>
            <Text accessibilityLiveRegion="assertive" style={s.name}>
              Sandbox · {w.title}
            </Text>
            <Text style={s.small}>{w.status}</Text>
            {w.actions.map((v) => (
              <Button key={v.action} title={v.label} onPress={() => warnings.respond(w.id, v.action)} />
            ))}
            {!!warnings.error && <Text style={s.error}>{warnings.error}</Text>}
          </View>
        ))}
        {demo && (page === 'home' || page === 'receive') && (
          <Demo
            key={page}
            frame={demo}
            profile={circle?.profile.name ?? undefined}
            receiving={page === 'receive'}
          />
        )}
        {main && <QuickStatus quick={quick} />}
        <DemoOverride.Provider value={!!demo && main}>{content()}</DemoOverride.Provider>
        {user && !circle?.hive && <Button title="Sign out" onPress={signOut} />}
        {session.error && !circle && (
          <Button danger title="Dial 112" onPress={() => Linking.openURL('tel:112')} />
        )}
      </ScrollView>
      {main && circle?.profile.name && (
        <View
          style={[
            s.row,
            { backgroundColor: 'white', paddingBottom: 27, paddingTop: 12, paddingHorizontal: 12 },
          ]}
        >
          {tabs
            .filter(([id]) => circle.hive || id === 'home' || id === 'receive')
            .map(([id, icon, label]) => (
              <Pressable
                key={id}
                accessibilityRole="tab"
                accessibilityState={{ selected: page === id }}
                disabled={busy}
                onPress={() => {
                  go(id);
                  session.refresh();
                }}
                style={{ flex: 1, alignItems: 'center', gap: 4 }}
              >
                <View
                  style={{
                    backgroundColor: page === id ? gold : 'transparent',
                    borderRadius: 18,
                    paddingVertical: 6,
                    paddingHorizontal: 20,
                  }}
                >
                  <Icon name={icon} />
                  {id === 'receive' &&
                    (quick.incoming.length > 0 ||
                      circle.connections.some(
                        (c) => !c.accepted || c.live || c.incidents.some((a) => !a.resolvedAt),
                      )) && (
                      <View
                        style={{
                          position: 'absolute',
                          right: 8,
                          top: 4,
                          width: 9,
                          height: 9,
                          borderRadius: 6,
                          backgroundColor: '#bb3247',
                        }}
                      />
                    )}
                </View>
                <Text style={[s.label, { fontSize: 13 }]}>{label}</Text>
              </Pressable>
            ))}
        </View>
      )}
    </View>
  );
}
