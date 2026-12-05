import { useState, useEffect } from 'react';
import type { UploadGrant } from '@hive/shared';
import { accessLabel, dateLabel, signal, type Session, type createClient } from '@hive/shared/client';

export function locate() {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Location unavailable. Use HTTPS or localhost.'));
    navigator.geolocation.getCurrentPosition(
      resolve,
      () => reject(new Error('No location fix. Enable location for this site and retry.')),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 },
    );
  });
}
export function useSender(session: Session, client: ReturnType<typeof createClient>) {
  const [grant, setGrant] = useState<UploadGrant>();
  const [error, fail] = useState('');
  useEffect(() => {
    if (!grant || !session.user) return;
    let cancelled = false,
      pending = false;
    const controller = new AbortController();
    const end = () => {
      cancelled = true;
      setGrant(undefined);
      session.reloadData();
    };
    async function update() {
      if (pending || cancelled) return;
      if (Date.now() >= Date.parse(grant!.endsAt)) return end();
      pending = true;
      try {
        const fix = await locate();
        if (cancelled) return;
        if (Date.now() >= Date.parse(grant!.endsAt)) return end();
        const { latitude, longitude, accuracy, speed } = fix.coords;
        const reply = await fetch(client.apiUrl + '/api/circle/upload', {
          method: 'POST',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
          headers: { Authorization: 'Bearer ' + grant!.uploadToken, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            battery: null,
            fix: { latitude, longitude, accuracy, speed, time: fix.timestamp },
          }),
        });
        if (cancelled) return;
        if (reply.status === 410 || reply.status === 401) return end();
        if (!reply.ok) throw new Error('GPS upload failed.');
        fail('');
      } catch (e) {
        if (!cancelled) fail((e instanceof Error ? e.message : 'Location unavailable.') + ' Retrying.');
      } finally {
        pending = false;
      }
    }
    void update();
    const timer = setInterval(() => void update(), 10000);
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => {
      cancelled = true;
      controller.abort();
      clearInterval(timer);
      window.removeEventListener('beforeunload', warn);
    };
  }, [grant, session.user, client, session.reloadData]);
  return {
    grant,
    error,
    stop: () => {
      setGrant(undefined);
      fail('');
    },
    start: (path: string, body?: unknown) =>
      session.run(async () => {
        await locate();
        const response = await client.request(session.user!, path, 'POST', body);
        fail('');
        setGrant(await response.json());
      }),
  };
}
type Sender = ReturnType<typeof useSender>;
export function Send({
  session,
  now,
  sender,
  recipient,
}: {
  session: Session;
  now: number;
  sender: Sender;
  recipient: string;
}) {
  const { hive, pinsSet, sharing } = session.circle!;
  const [email, setEmail] = useState(recipient);
  const [id, setId] = useState('');
  const [minutes, setMinutes] = useState(30);
  const [receipt, setReceipt] = useState('');
  const accepted = hive?.invitations.filter((v) => v.member) ?? [];
  const selected = accepted.find((v) => v.id === id);
  function pin(label: string, name: string) {
    return (
      <label>
        {label}
        <input
          type="password"
          inputMode="numeric"
          autoComplete="off"
          name={name}
          required
          pattern={name === 'pin' ? '[0-9]{4}([0-9]{2})?' : '[0-9]{4}'}
          maxLength={name === 'pin' ? 6 : 4}
        />
      </label>
    );
  }
  const emergency = accepted
    .filter((v) => v.emergency && !v.journey)
    .map((v) => v.member!.name)
    .join(', ');
  const confirmForm = (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const action = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)?.value || 'check';
        const pin = new FormData(form).get('pin');
        form.reset();
        if (
          await session.change('/safety/confirm', 'POST', { action, pin, sessionId: sharing?.id ?? null })
        ) {
          if (action === 'stop') sender.stop();
          setReceipt(action === 'check' ? 'Check-in recorded' : 'Sharing ended');
        }
      }}
    >
      {pin('Your PIN', 'pin')}
      <div className="actions">
        <button className="primary" value="check">
          I’m safe
        </button>
        {sharing && (
          <button className="outline" value="stop">
            End sharing
          </button>
        )}
      </div>
    </form>
  );
  return (
    <div className="stack send-page">
      <h1>Send my location</h1>
      <p>Protected trips use your own contacts and require a PIN to end early.</p>
      {receipt && <strong role="status">{receipt}</strong>}
      {!hive ? (
        <section className="card">
          <h2>Create your private Hive</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void session.saveHive(String(new FormData(e.currentTarget).get('name')));
            }}
          >
            <label>
              Hive name
              <input required maxLength={60} name="name" />
            </label>
            <button className="primary">Create Hive</button>
          </form>
        </section>
      ) : (
        <>
          <details key={String(pinsSet)} className="card" open={!pinsSet || undefined}>
            <summary>{pinsSet ? 'Change safety PINs' : 'Set up safety PINs'}</summary>
            <p>
              Use two different four-digit PINs. Your safe PIN confirms safety. The duress PIN silently alerts
              eligible contacts.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                if (data.get('safe') !== data.get('repeat')) {
                  void session.run(async () => {
                    throw new Error('Safe PINs must match.');
                  });
                  return;
                }
                const form = e.currentTarget;
                void session.change('/safety/pins', 'PUT', Object.fromEntries(data)).then((ok) => {
                  if (ok) {
                    form.reset();
                    setReceipt('PINs saved');
                  }
                });
              }}
            >
              {pinsSet && pin('Current PIN', 'pin')}
              {pin('Safe PIN', 'safe')}
              {pin('Repeat safe PIN', 'repeat')}
              {pin('Duress PIN', 'duress')}
              <button className="primary">Save PINs</button>
            </form>
          </details>
          {sharing ? (
            <section className="card">
              <h2>
                {signal(sharing, now)} · until {dateLabel(sharing.endsAt)}
              </h2>
              <p>
                Sharing with{' '}
                {accepted
                  .filter((c) => sharing.invitationIds.includes(c.id))
                  .map((c) => c.member!.name)
                  .join(', ') || 'no remaining viewers'}
                .
              </p>
              <p>
                {sharing.reason ||
                  (sharing.dueAt ? 'Next check-in ' + dateLabel(sharing.dueAt) : 'Timer off')}
              </p>
              {sender.grant?.id === sharing.id ? (
                <p>Keep this tab open for GPS.</p>
              ) : (
                <button
                  className="outline"
                  onClick={() => {
                    if (
                      confirm(
                        'Replace the current GPS source with this browser? Existing check-in deadlines still apply. Keep this tab open.',
                      )
                    )
                      void sender.start('/sharing/' + sharing.id + '/resume');
                  }}
                >
                  Use GPS from this tab
                </button>
              )}
              {confirmForm}
              <button className="outline" onClick={() => session.change('/sharing/sos', 'POST')}>
                Send SOS
              </button>
            </section>
          ) : pinsSet && accepted.length > 0 ? (
            <section className="card">
              <h2>Start sharing</h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!selected) return;
                  setReceipt('');
                  void sender.start('/sharing', {
                    minutes,
                    invitationIds: [selected.id],
                    journeyId: selected.journey?.id ?? null,
                    plan: null,
                    interval: null,
                  });
                }}
              >
                <label>
                  Who can follow you?
                  <select required value={selected?.id ?? ''} onChange={(e) => setId(e.target.value)}>
                    <option value="">Choose a contact</option>
                    {accepted.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.member!.name} · {v.email}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Share for up to
                  <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                    {[15, 30, 60, 120].map((n) => (
                      <option key={n} value={n}>
                        {n} min
                      </option>
                    ))}
                  </select>
                </label>
                {selected?.journey && <p>Access ends by {dateLabel(selected.journey.endsAt)}.</p>}
                <p>
                  Sends browser GPS without a route or timer. Keep this tab visible. Closing it stops updates
                  but the last fix stays visible until sharing ends. Use Android for background tracking.
                </p>
                <p>
                  Alerts share incident locations with your chosen contact
                  {emergency ? ' and ongoing emergency contacts (' + emergency + ')' : ''}. Resolved incidents
                  remain for 24 hours.
                </p>
                <button disabled={!selected} className="primary">
                  Start sharing
                </button>
              </form>
            </section>
          ) : null}
          <section className="card">
            <h2>{hive.name} · contacts</h2>
            {hive.invitations.map((c) => (
              <div key={c.id} className="send-member">
                <strong>{c.email}</strong>
                <p>
                  {c.member?.name ?? 'Pending'} · {accessLabel(c)}
                </p>
                {!sharing?.invitationIds.includes(c.id) && (
                  <button
                    onClick={() =>
                      confirm('Remove this outgoing invitation or access? Incoming access stays separate.') &&
                      session.remove(c.id)
                    }
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                if (
                  await session.invite({
                    email,
                    emergency: data.get('role') === 'emergency',
                    journey: data.get('access') === 'trip' ? { hours: 6, name: 'Shared trip' } : null,
                  })
                )
                  setEmail('');
              }}
            >
              <label>
                Contact email
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <label>
                Access
                <select name="access">
                  <option value="trip">6-hour trip</option>
                  <option value="ongoing">Ongoing</option>
                </select>
              </label>
              <label>
                Role
                <select name="role">
                  <option>Contact</option>
                  <option value="emergency">Emergency contact</option>
                </select>
              </label>
              <p>
                Ongoing emergency contacts can receive alerts even when they are outside your selected trip.
              </p>
              <button className="solid">Invite in Hive</button>
            </form>
          </section>
          {pinsSet && !sharing && (
            <details className="card">
              <summary>Confirm safety</summary>
              {confirmForm}
            </details>
          )}
        </>
      )}
    </div>
  );
}
