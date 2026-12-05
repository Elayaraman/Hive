import { initializeApp } from 'firebase/app';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  initializeAuth,
  inMemoryPersistence,
  type Persistence,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import { useEffect, useRef, useState, useCallback } from 'react';
import type { Circle, Invitation, InvitationInput, Profile, LiveSession } from './index.js';

export function createClient(
  apiUrl: string,
  apiKey: string | undefined,
  emulator?: string,
  persistence: Persistence = inMemoryPersistence,
) {
  const auth = initializeAuth(initializeApp({ apiKey: apiKey || 'demo-key' }), {
    persistence,
  });
  if (emulator && !auth.emulatorConfig) connectAuthEmulator(auth, emulator, { disableWarnings: true });

  async function request(user: User, path = '', method = 'GET', data?: unknown) {
    const token = await user.getIdToken();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    const response = await fetch(`${apiUrl}/api/circle${path}`, {
      method,
      signal: controller.signal,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: data === undefined ? undefined : JSON.stringify(data),
    }).finally(() => clearTimeout(timeout));
    if (!response.ok) throw new Error((await response.json()).error);
    return response;
  }
  return { auth, request, apiUrl, emulator, configured: Boolean(apiKey || emulator) };
}

function message(error: unknown) {
  if (!(error instanceof Error)) return 'Try again.';
  if ('code' in error) {
    switch (error.code) {
      case 'auth/email-already-in-use':
        return 'This account exists. Sign in to continue.';
      case 'auth/weak-password':
        return 'Use at least 6 characters for your password.';
      case 'auth/invalid-email':
        return 'Check your email address.';
      case 'auth/too-many-requests':
        return 'Too many attempts. Try again later.';
      case 'auth/network-request-failed':
        return 'Cannot reach the sign-in service.';
      default:
        return 'Sign-in failed. Check your email and password.';
    }
  }
  return error.message;
}

export function dateLabel(time: string) {
  return new Date(time).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function accessLabel(invite: Invitation) {
  return invite.journey
    ? `${invite.journey.name} · Until ${dateLabel(invite.journey.endsAt)}`
    : 'Ongoing access';
}

export function useCircle({ auth, request, emulator }: ReturnType<typeof createClient>) {
  const [user, setUser] = useState(auth.currentUser);
  const [verified, setVerified] = useState(user?.emailVerified ?? false);
  const [circle, setCircle] = useState<Circle>();
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const working = useRef(false);
  const [restoring, setRestoring] = useState(true);
  useEffect(
    () =>
      onAuthStateChanged(auth, (current) => {
        setUser(current);
        setVerified(current?.emailVerified ?? false);
        setCircle(undefined);
        setRestoring(false);
      }),
    [auth],
  );
  const reloadData = useCallback(() => setRevision((n) => n + 1), []);

  useEffect(() => {
    if (!user || !verified) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh(current: User) {
      let delay = 15000;
      try {
        const data: Circle = await (await request(current)).json();
        if (active && auth.currentUser === current) {
          if (data.quick?.length || data.sharing || data.connections.some((c) => c.live)) delay = 5000;
          setCircle(data);
          setLoadError('');
        }
      } catch (error) {
        if (active) {
          setCircle(undefined);
          setLoadError(message(error));
        }
      }
      if (active) timer = setTimeout(() => refresh(current), delay);
    }
    void refresh(user);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [auth, request, user, verified, revision]);

  async function run(action: () => Promise<unknown>) {
    if (working.current) return false;
    working.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
      return true;
    } catch (error) {
      setError(message(error));
      return false;
    } finally {
      working.current = false;
      setBusy(false);
      setRevision((n) => n + 1);
    }
  }

  function change(path: string, method: string, data?: unknown) {
    return run(() => request(user!, path, method, data));
  }

  return {
    run,
    change,
    reloadData,
    user,
    verified,
    restoring,
    circle,
    busy,
    error: error || loadError,
    clearError: () => setError(''),
    refresh: () => {
      setError('');
      setRevision((n) => n + 1);
    },
    verificationHelp: emulator
      ? 'Open the verification link from the Firebase emulator terminal or firebase-debug.log on your computer, then check again.'
      : 'Open the verification link in your email, then check again.',
    signIn: (email: string, password: string, create: boolean) =>
      run(async () => {
        const login = create ? createUserWithEmailAndPassword : signInWithEmailAndPassword;
        const { user } = await login(auth, email.trim(), password);
        setUser(user);
        setVerified(user.emailVerified);
        if (create) await sendEmailVerification(user);
      }),
    signOut: () =>
      run(async () => {
        await signOut(auth);
        setUser(null);
        setVerified(false);
        setCircle(undefined);
        setLoadError('');
      }),
    resend: () => run(() => sendEmailVerification(user!)),
    verify: () =>
      run(async () => {
        await reload(user!);
        if (!user!.emailVerified) throw new Error('Verification is still pending.');
        await user!.getIdToken(true);
        setVerified(true);
      }),
    saveProfile: (profile: Profile) => change('/profile', 'PUT', profile),
    saveHive: (name: string) => change('/hive', 'PUT', { name }),
    invite: (input: InvitationInput) => change('/invitations', 'POST', input),
    accept: (id: string) => change(`/invitations/${id}/accept`, 'POST'),
    remove: (id: string) => change(`/invitations/${id}`, 'DELETE'),
    endJourney: (id: string) => change(`/journeys/${id}`, 'DELETE'),
  };
}

export type Session = ReturnType<typeof useCircle>;

export function useClock(serverTime?: string) {
  const [, tick] = useState(0);
  const anchor = useRef({ stamp: '', at: 0 });
  if (serverTime && serverTime !== anchor.current.stamp) {
    anchor.current = { stamp: serverTime, at: Date.now() };
  }
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return serverTime ? Date.parse(serverTime) + Date.now() - anchor.current.at : Date.now();
}

export function countdown(stamp: string, now: number) {
  const seconds = Math.max(0, Math.ceil((Date.parse(stamp) - now) / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

export function signal(live: LiveSession, now: number) {
  if (Date.parse(live.endsAt) <= now) return 'Sharing ended';
  if (now - Date.parse(live.heartbeatAt ?? live.startedAt) > 30000) return 'Connection stale';
  const latest = live.points[0];
  if (!latest) return 'Waiting for GPS';
  return now - Date.parse(latest.capturedAt) > 30000 ? 'GPS stale' : 'Live';
}

export function time(stamp?: string | null) {
  return stamp ? new Date(stamp).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '—';
}

export function useQuick(
  session: Session,
  client: ReturnType<typeof createClient>,
  locate: () => Promise<unknown>,
) {
  const { user, circle } = session;
  const now = useClock(circle?.serverTime);
  const live = (circle?.quick ?? []).filter((q) => !q.endsAt || Date.parse(q.endsAt) > now);
  const out = live.find((q) => q.outgoing);
  const [source, setSource] = useState('');
  const [fault, setFault] = useState('');
  useEffect(() => {
    if (!user || !source || out?.id !== source) return;
    let active = true,
      busy = false;
    const tick = async () => {
      if (busy || !active) return;
      busy = true;
      try {
        const point = await locate();
        if (point && active) await client.request(user, '/quick/' + source, 'PUT', { point });
        if (active) setFault('');
      } catch (e) {
        if (active) setFault(message(e));
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(() => void tick(), 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [user, source, out?.id, client, locate]);
  useEffect(() => {
    setSource('');
    setFault('');
  }, [user?.uid]);
  const peers = [
    ...(circle?.links?.peers ?? []),
    ...(circle?.hive?.invitations ?? [])
      .filter((c) => c.member)
      .map((c) => ({ id: c.id, email: c.email, name: c.member!.name, until: c.journey?.endsAt })),
    ...(circle?.connections ?? [])
      .filter((c) => c.accepted)
      .map((c) => ({ id: c.id, email: c.ownerEmail, name: c.owner.name, until: c.journey?.endsAt })),
  ].filter((c) => !c.until || Date.parse(c.until) > now);
  function sent(email: string) {
    const trip = circle?.sharing;
    if (
      trip &&
      Date.parse(trip.endsAt) > now &&
      circle?.hive?.invitations.some((v) => v.email === email && trip.invitationIds.includes(v.id))
    )
      return trip;
    if (out?.email === email) return out;
  }
  return {
    out,
    now,
    sent,
    incoming: live.filter((q) => !q.outgoing),
    fault,
    updating: source === out?.id,
    peers: peers.filter((c, i) => peers.findIndex((v) => c.email === v.email) === i),
    start: (invitationId: string) =>
      session.run(async () => {
        const point = await locate();
        const result = await client.request(user!, '/quick', 'POST', {
          invitationId,
          point,
          lifetime: 'access',
        });
        setSource((await result.json()).id);
        setFault('');
      }),
    resume: () =>
      session.run(async () => {
        if (!out) return;
        const point = await locate();
        const result = await client.request(user!, '/quick/' + out.id, 'POST', { point });
        setSource((await result.json()).id);
        setFault('');
      }),
    stop: async () => {
      if (out && (await session.change('/quick/' + out.id, 'DELETE'))) setSource('');
    },
  };
}
export type Quick = ReturnType<typeof useQuick>;

export function useDemo(client: ReturnType<typeof createClient>) {
  const [frame, set] = useState<import('./index.js').DemoFrame>();
  useEffect(() => {
    if (!client.emulator) return;
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const abort = new AbortController();
      const timeout = setTimeout(() => abort.abort(), 3500);
      let data;
      try {
        const res = await fetch(client.apiUrl + '/api/demo', { signal: abort.signal });
        if (res.ok) data = await res.json();
      } catch {
      } finally {
        clearTimeout(timeout);
      }
      if (active) {
        set(data ?? undefined);
        timer = setTimeout(poll, data ? 750 : 2500);
      }
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [client]);
  return frame;
}

export function useDemoPerson(
  frame: import('./index.js').DemoFrame,
  profile: string | undefined,
  receiving: boolean,
) {
  const [chosen, choose] = useState('');
  const people = [frame, ...(frame.other ? [frame.other] : [])].sort((a, b) =>
    a.person.localeCompare(b.person),
  );
  const own = people.find((v) => v.person === profile);
  const preferred = chosen || (receiving ? own?.peer : own?.person);
  const selected = people.find((v) => v.person === preferred) ?? frame;
  return { people, selected, choose };
}

export function useDemoWarnings(
  frame: import('./index.js').DemoFrame | undefined,
  profile: string | undefined,
  url: string,
) {
  const [error, setError] = useState('');
  const notices = [frame, frame?.other].flatMap((f) => {
    if (!f?.warning) return [];
    const w = f.warning;
    const identity = profile === f.person ? 'self' : profile === f.peer ? 'contact' : null;
    if (w.cause === 'Duress' && identity === 'self') return [];
    const actions: { label: string; action: string }[] = [];
    if (identity !== 'contact' && !w.self && w.cause !== 'Duress')
      actions.push({ label: 'Acknowledge as ' + f.person, action: 'selfAck' });
    if (identity !== 'self' && !w.contact) actions.push({ label: 'Acknowledge as ' + f.peer, action: 'ack' });
    if (identity !== 'contact' && (w.self || w.cause === 'Duress'))
      actions.push({ label: 'Confirm safe · demo', action: 'safe' });
    const state = (done: boolean) => (done ? 'acknowledged' : 'pending');
    return [
      {
        id: w.id,
        urgent: w.urgent,
        title: (w.urgent ? 'Urgent' : 'Warning') + ' · ' + f.person + ' · ' + w.cause,
        status:
          (w.cause === 'Duress' ? '' : f.person + ' ' + state(w.self) + ' · ') +
          f.peer +
          ' ' +
          state(w.contact),
        actions,
      },
    ];
  });
  async function respond(id: string, action: string) {
    setError('');
    try {
      const response = await fetch(url + '/api/demo/respond', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action }),
      });
      if (!response.ok) throw new Error();
    } catch {
      setError('Scene changed or disconnected. Try again.');
    }
  }
  return { notices, respond, error };
}
