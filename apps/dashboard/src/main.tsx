import { useEffect, useState, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Connection, HealthResponse, Profile } from '@hive/shared';
import { accessLabel, createClient, dateLabel, useCircle } from '@hive/shared/client';
import { io } from 'socket.io-client';
import {
  Bell,
  BellRing,
  Hexagon,
  Inbox,
  LockKeyhole,
  Map,
  RefreshCw,
  ShieldAlert,
  UserRound,
  LogOut,
  ChevronRight,
} from 'lucide-react';
import { useClock } from '@hive/shared/client';
import { browserSessionPersistence } from '@hive/shared/browser';
import { Send, useSender } from './Send';
import { QuickSend, ShareAction, QuickStatus, Incoming, Demo, quickFix } from './Quick';
import { useQuick, useDemo, useDemoWarnings } from '@hive/shared/client';
import { Navigation } from 'lucide-react';
import { AlertCard, api, Traveller } from './Journey';
import '@fontsource-variable/dm-sans';
import './styles.css';

const key = import.meta.env.VITE_FIREBASE_API_KEY;
const client = createClient(
  api,
  key,
  import.meta.env.DEV && !key ? 'http://127.0.0.1:9099' : undefined,
  browserSessionPersistence,
);
type Session = ReturnType<typeof useCircle>;

function Login({ session }: { session: Session }) {
  const [create, setCreate] = useState(false);
  if (!client.configured) return <p>Set VITE_FIREBASE_API_KEY to enable sign-in.</p>;
  return (
    <>
      <h1>{create ? 'Create account' : 'Sign in'}</h1>
      <p>Use the email address your traveller invited.</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void session.signIn(String(data.get('email')), String(data.get('password')), create);
        }}
      >
        <label>
          Email address
          <input name="email" type="email" autoComplete="email" required />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete={create ? 'new-password' : 'current-password'}
            minLength={create ? 6 : undefined}
            required
          />
        </label>
        <button className="primary">{create ? 'Create account' : 'Sign in'}</button>
      </form>
      <div className="switch">
        {create ? 'Already registered?' : 'New to Hive?'}{' '}
        <button
          onClick={() => {
            session.clearError();
            setCreate(!create);
          }}
        >
          {create ? 'Sign in' : 'Create account'}
        </button>
      </div>
    </>
  );
}

function ProfileForm({ profile, session, close }: { profile: Profile; session: Session; close: () => void }) {
  return (
    <>
      <h1>Your profile</h1>
      <p>People connected to you in Hive can see your name and phone number.</p>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          if (await session.saveProfile({ name: String(data.get('name')), phone: String(data.get('phone')) }))
            close();
        }}
      >
        <label>
          Name
          <input name="name" autoComplete="name" defaultValue={profile.name || ''} required maxLength={60} />
        </label>
        <label>
          Phone with country code (optional)
          <input
            name="phone"
            type="tel"
            autoComplete="tel"
            placeholder="+91"
            defaultValue={profile.phone || ''}
          />
        </label>
        <button className="primary">Save profile</button>
        {profile.name && (
          <button type="button" onClick={close}>
            Cancel
          </button>
        )}
      </form>
    </>
  );
}

function Connections({ items, session }: { items: Connection[]; session: Session }) {
  return (
    <>
      {items.map((item) => (
        <article key={item.id}>
          <div className="avatar" aria-hidden="true">
            {item.owner.name?.slice(0, 1)}
          </div>
          <div>
            <h3>{item.owner.name}</h3>
            <p>{item.ownerEmail}</p>
            {item.owner.phone && <a href={`tel:${item.owner.phone}`}>{item.owner.phone}</a>}
            <p className="scope">
              {item.hiveName} · {item.emergency ? 'Emergency contact' : 'Trusted contact'}
            </p>
            <p>{accessLabel(item)}</p>
            {!item.accepted && <p>Accept by {dateLabel(item.acceptBy)}</p>}
          </div>
          <div className="actions">
            {!item.accepted && (
              <button className="primary" onClick={() => session.accept(item.id)}>
                Accept
              </button>
            )}
            <button
              onClick={() => {
                if (confirm(`${item.accepted ? 'Leave' : 'Decline the invitation to'} ${item.hiveName}?`))
                  void session.remove(item.id);
              }}
            >
              {item.accepted ? 'Leave Hive' : 'Decline'}
            </button>
          </div>
        </article>
      ))}
    </>
  );
}

function Dashboard() {
  const session = useCircle(client);
  const sender = useSender(session, client);
  const quick = useQuick(session, client, quickFix);
  const demo = useDemo(client);

  const { user, verified, circle } = session;
  const warnings = useDemoWarnings(demo, circle?.profile.name ?? undefined, api);
  const warningKey = warnings.notices
    .map((w) => w.id + w.urgent)
    .sort()
    .join(',');
  useEffect(() => {
    if (warningKey) document.querySelector('.sandbox-warning')?.scrollIntoView({ block: 'nearest' });
  }, [warningKey]);
  const demoWarnings = warnings.notices.map((w) => (
    <section
      role="alert"
      className={'sandbox-warning card quick-card ' + (w.urgent ? 'urgent' : 'warning')}
      key={w.id}
    >
      <strong>Sandbox · {w.title}</strong>
      <p>{w.status}</p>
      <div className="actions">
        {w.actions.map((v) => (
          <button key={v.action} className="outline" onClick={() => warnings.respond(w.id, v.action)}>
            {v.label}
          </button>
        ))}
      </div>
      {warnings.error && <p>{warnings.error}</p>}
    </section>
  ));
  const [page, setPage] = useState('Receive');
  const [person, setPerson] = useState('');
  const [registering, setRegistering] = useState(false);
  const [pushError, setPushError] = useState('');
  const [push, setPush] = useState(false);
  const [tabAlerts, setTabAlerts] = useState(false);
  const shown = useRef(new Set<string>());
  const now = useClock(circle?.serverTime);
  const edit = page === 'Profile';
  const [status, setStatus] = useState('Checking API connection…');
  const inbox = circle?.connections.filter((item) => !item.accepted) ?? [];
  const active =
    circle?.connections.filter(
      (item) => item.accepted && (!item.journey || Date.parse(item.journey.endsAt) > now),
    ) ?? [];
  const incidents = active
    .flatMap((person) => person.incidents.map((item) => ({ person, item })))
    .sort(
      (a, b) =>
        Number(!!a.item.resolvedAt) - Number(!!b.item.resolvedAt) ||
        Date.parse(b.item.createdAt) - Date.parse(a.item.createdAt),
    );
  const urgent = incidents.filter((i) => !i.item.resolvedAt);
  const current =
    active.find((c) => c.id === person) ?? urgent[0]?.person ?? active.find((c) => c.live) ?? active[0];
  const showContacts = !!circle?.profile.name && !edit;

  useEffect(() => {
    const controller = new AbortController();
    async function check() {
      try {
        const response = await fetch(new URL('/api/health', api), { signal: controller.signal });
        const health: HealthResponse = await response.json();
        setStatus(
          response.ok && health.status === 'ok'
            ? 'API and database connected.'
            : 'API or database unavailable.',
        );
      } catch {
        if (!controller.signal.aborted) setStatus('Could not reach the API.');
      }
    }
    void check();
    const timer = setInterval(check, 30000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!user || !verified) return;
    const socket = io(api, {
      auth: (send) => {
        user
          .getIdToken()
          .then((token) => send({ token }))
          .catch(() => send({}));
      },
    });
    socket.on('tracking:changed', session.reloadData);
    socket.on('connect', session.reloadData);
    window.addEventListener('focus', session.reloadData);
    const enabled =
      localStorage.getItem('hive.push') === user.uid &&
      'Notification' in window &&
      Notification.permission === 'granted';
    setPush(enabled);
    return () => {
      socket.disconnect();
      window.removeEventListener('focus', session.reloadData);
    };
  }, [user, verified, session.reloadData]);

  useEffect(() => {
    if (!tabAlerts || Notification.permission !== 'granted') return;
    for (const { item } of urgent) {
      const tag = item.id + (item.warningUntil ? 'warning' : 'urgent');
      if (shown.current.has(tag)) continue;
      shown.current.add(tag);
      navigator.serviceWorker.ready
        .then((service) =>
          service.showNotification('Hive safety alert', {
            tag,
            body: 'Open your contact dashboard to respond.',
          }),
        )
        .catch(() => setTabAlerts(false));
    }
  }, [circle, tabAlerts]);

  async function togglePush() {
    if (tabAlerts) {
      setTabAlerts(false);
      return;
    }
    setRegistering(true);
    setPushError('');
    try {
      if (!('PushManager' in window))
        throw new Error('Open Hive in a browser with Web Push support to receive background alerts.');
      if (!push && (await Notification.requestPermission()) !== 'granted')
        throw new Error('Allow notifications in your browser settings to receive alerts.');
      await navigator.serviceWorker.register('/hive-sw.js');
      const { pushManager } = await navigator.serviceWorker.ready;
      let sub = await pushManager.getSubscription();
      if (push) {
        if (sub) {
          await sub.unsubscribe();
          await client.request(user!, '/push', 'DELETE', { endpoint: sub.endpoint });
        }
        localStorage.removeItem('hive.push');
      } else {
        const { publicKey } = await (await client.request(user!, '/push')).json();
        if (!sub) {
          try {
            const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error()), 75000));
            sub = await Promise.race([
              pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey }),
              timeout,
            ]);
          } catch {
            setTabAlerts(true);
            return;
          }
        }
        await client.request(user!, '/push', 'PUT', sub.toJSON());
        localStorage.setItem('hive.push', user!.uid);
      }
      setPush(!push);
    } catch (e) {
      setPushError(e instanceof Error ? e.message : 'Check notification settings.');
    } finally {
      setRegistering(false);
    }
  }

  function navigate(next: string) {
    setPushError('');
    session.clearError();
    setPage(next);
  }
  async function logout() {
    if (sender.grant) {
      navigate('Send');
      window.alert('End sharing with your PIN before signing out of this tab.');
      return;
    }
    if (quick.out && quick.updating && !(await session.change('/quick/' + quick.out.id, 'DELETE'))) return;
    if (push || tabAlerts) await togglePush();
    shown.current.clear();
    if (await session.signOut()) {
      navigate('Receive');
      setPerson('');
      setPush(false);
    }
  }
  const nav = [
    { label: 'Send', icon: Navigation, count: circle?.links?.requests.filter((r) => !r.mine).length ?? 0 },
    { label: 'Receive', icon: Map, count: quick.incoming.length },
    { label: 'Alerts', icon: ShieldAlert, count: urgent.length + warnings.notices.length },
    { label: 'Invitations', icon: Inbox, count: inbox.length },
  ];
  const brand = (
    <div className="brand">
      <span>
        <Hexagon size={23} strokeWidth={2.5} />
      </span>
      Hive
    </div>
  );
  const fault = session.error && <p role="alert">{session.error}</p>;
  const health = (
    <footer role="status">
      {client.emulator && (
        <>
          <a href="/sandbox.html" target="_blank" rel="noreferrer">
            Open demo sandbox ↗
          </a>{' '}
          ·{' '}
        </>
      )}
      {status}
    </footer>
  );
  if (!showContacts)
    return (
      <div className="auth">
        <header>
          {brand}
          <span>Journey dashboard</span>
          {user && (
            <button onClick={logout} disabled={session.busy || registering}>
              Sign out
            </button>
          )}
        </header>
        {demoWarnings}
        {demo && <Demo frame={demo} />}
        <main className="panel card">
          {user && <p className="account">{user.email}</p>}
          {fault}
          <fieldset disabled={session.busy}>
            {session.restoring ? (
              <p>Restoring sign-in…</p>
            ) : !user ? (
              <Login session={session} />
            ) : !verified ? (
              <>
                <h1>Verify your email</h1>
                <p>{session.verificationHelp}</p>
                <div className="actions">
                  <button className="primary" onClick={session.verify}>
                    Check again
                  </button>
                  <button onClick={session.resend}>Resend link</button>
                </div>
              </>
            ) : !circle ? (
              session.error ? (
                <button onClick={session.refresh}>Retry</button>
              ) : (
                <p>Loading contacts…</p>
              )
            ) : (
              <ProfileForm profile={circle.profile} session={session} close={() => navigate('Receive')} />
            )}
          </fieldset>
        </main>
        {health}
      </div>
    );

  return (
    <div className="workspace">
      <aside>
        {brand}
        <nav aria-label="Main menu">
          {nav.map(({ label, icon: Icon, count }) => (
            <button
              aria-current={label === page ? 'page' : undefined}
              onClick={() => navigate(label)}
              key={label}
            >
              <Icon size={20} />
              {label}
              {count > 0 && <span>{count}</span>}
            </button>
          ))}
        </nav>
        <div className="roster">
          <div className="eyebrow">Your travellers</div>
          {active.map((c) => (
            <button
              key={c.id}
              className={page === 'Receive' && c.id === current.id ? 'selected' : ''}
              onClick={() => {
                setPerson(c.id);
                navigate('Receive');
              }}
            >
              <span className="avatar">{c.owner.name?.[0]}</span>
              <span>
                {c.owner.name}
                <small>{c.hiveName}</small>
              </span>
              {c.live && <i aria-label="Sharing" />}
            </button>
          ))}
        </div>
        <div className="profile">
          <button onClick={() => navigate('Profile')} title="Edit profile">
            <UserRound size={18} />
            {circle!.profile.name}
            <ChevronRight size={15} />
          </button>
          <button onClick={logout} disabled={session.busy || registering}>
            <LogOut size={16} />
            Sign out
          </button>
        </div>
      </aside>
      <main className="workspace-body">
        <header>
          <h2>{page}</h2>
          <button
            className="outline"
            onClick={togglePush}
            disabled={registering || session.busy}
            aria-pressed={push || tabAlerts}
          >
            {push ? <BellRing size={17} /> : <Bell size={17} />}
            {registering
              ? 'Updating alerts…'
              : push
                ? 'Push alerts on'
                : tabAlerts
                  ? 'Tab alerts on'
                  : 'Enable alerts'}
          </button>
          <button aria-label="Refresh" onClick={session.refresh}>
            <RefreshCw size={19} />
          </button>
        </header>
        <div className="wrap">
          {fault}
          {circle!.sharing && page !== 'Send' && (
            <button className="outline" onClick={() => navigate('Send')}>
              Your sharing is on · {circle!.sharing.reason ?? 'Manage'}
            </button>
          )}
          {sender.grant && sender.error && <p role="alert">{sender.error}</p>}
          {pushError && <p role="alert">{pushError}</p>}
          {tabAlerts && (
            <p role="status" className="banner warning">
              Browser push is unavailable. Keep this tab open and signed in for notifications.
            </p>
          )}
          {page !== 'Alerts' && urgent.some((i) => page !== 'Receive' || i.person !== current) && (
            <button className="banner urgent" role="alert" onClick={() => navigate('Alerts')}>
              Open safety alerts · Review now
            </button>
          )}
          <fieldset disabled={session.busy} className={demo ? 'demo-override' : ''}>
            {circle!.incidents
              .filter((v) => ['Off route', 'Unexpected stop'].includes(v.cause))
              .map((v) => (
                <section
                  role="alert"
                  className={'card quick-card ' + (v.warningUntil ? 'warning' : 'urgent')}
                  key={v.id}
                >
                  <b>
                    {v.warningUntil ? 'Warning' : 'Urgent'} · {v.cause}
                  </b>
                  {v.events
                    .filter((e) => e.acknowledgedBy)
                    .map((e) => (
                      <p key={e.acknowledgedBy}>{e.text}</p>
                    ))}
                  {!v.events.some((e) => e.acknowledgedBy === 'traveller') && (
                    <button
                      className="outline"
                      onClick={() => session.change('/safety/incidents/' + v.id + '/ack', 'POST')}
                    >
                      Acknowledge warning
                    </button>
                  )}
                  <button onClick={() => navigate('Send')}>Confirm safety in Send</button>
                </section>
              ))}
            {demoWarnings}
            {demo && (page === 'Receive' || page === 'Send') && (
              <Demo
                key={page}
                frame={demo}
                profile={circle!.profile.name ?? undefined}
                receiving={page === 'Receive'}
              />
            )}
            <QuickStatus quick={quick} />
            {page === 'Receive' && <Incoming quick={quick} />}
            {page === 'Send' ? (
              <>
                <QuickSend quick={quick} session={session} />
                <details className="card send-page advanced" open={!!circle!.sharing || undefined}>
                  <summary>Safety trips & contact settings</summary>
                  <Send session={session} sender={sender} now={now} recipient="" />
                </details>
              </>
            ) : page === 'Invitations' ? (
              <>
                <h1>Invitations</h1>
                <p>{user?.email} · Accepting shares your name and phone number.</p>
                {inbox.length ? (
                  <Connections items={inbox} session={session} />
                ) : (
                  <div className="empty card">
                    <Inbox />
                    <h2>No pending invitations</h2>
                  </div>
                )}
              </>
            ) : page === 'Alerts' ? (
              <div className="stack">
                <h1>Safety alerts</h1>
                <p>Open alerts and activity closed in the last 24 hours</p>
                {incidents.map(({ item, person }) => (
                  <AlertCard key={item.id} item={item} person={person} session={session} />
                ))}
                {!incidents.length && (
                  <div className="empty card">
                    <ShieldAlert />
                    <h2>No recent alerts</h2>
                  </div>
                )}
              </div>
            ) : current ? (
              <>
                <select
                  aria-label="Traveller"
                  className="picker"
                  value={current.id}
                  onChange={(e) => setPerson(e.target.value)}
                >
                  {active.map((c) => (
                    <option value={c.id} key={c.id}>
                      {c.owner.name} · {c.hiveName}
                    </option>
                  ))}
                </select>
                {!quick.incoming.some((v) => v.email === current.ownerEmail) && (
                  <div className="quick-person card quick-card">
                    <div>
                      <b>{current.owner.name}</b>
                      <p>{current.ownerEmail} · Live location and path while Hive is open.</p>
                    </div>
                    <ShareAction quick={quick} id={current.id} email={current.ownerEmail} back />
                  </div>
                )}
                <Traveller
                  receiving={quick.incoming.some((v) => v.email === current.ownerEmail)}
                  mine={quick.sent(current.ownerEmail)?.points}
                  key={current.id}
                  item={current}
                  session={session}
                  now={now}
                />
              </>
            ) : quick.incoming.length ? null : (
              <div className="empty card">
                <LockKeyhole />
                <h1>Your travellers</h1>
                <p>Ask a traveller to invite {user?.email} from Send.</p>
                <button className="primary" onClick={() => navigate('Invitations')}>
                  View invitations {inbox.length || ''}
                </button>
              </div>
            )}
          </fieldset>
          {health}
        </div>
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Dashboard />);
