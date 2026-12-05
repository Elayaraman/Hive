import { useDemoPerson } from '@hive/shared/client';
import { Codes } from './Codes';
import { useEffect, useRef } from 'react';
import type { DemoFrame, LocationPing, Coordinate } from '@hive/shared';
import { time, countdown, type Quick, type Session } from '@hive/shared/client';
import { api } from './Journey';
import { locate } from './Send';

export async function quickFix() {
  const p = await locate();
  const { latitude, longitude, accuracy } = p.coords;
  return { latitude, longitude, accuracy, capturedAt: new Date(p.timestamp).toISOString() };
}
function Map({
  points,
  path,
  demo = false,
  mine,
}: {
  points: LocationPing[];
  mine?: LocationPing[];
  path?: Coordinate[];
  demo?: boolean;
}) {
  const ref = useRef<HTMLIFrameElement>(null);
  const send = () => {
    ref.current?.contentWindow?.postMessage({ points, path, mine }, new URL(api).origin);
  };
  useEffect(send, [points, path, mine]);
  return (
    <iframe
      title={demo ? 'Sandbox playback' : 'Shared position'}
      style={{ height: 230 }}
      src={api + '/map/' + (demo ? '?demo' : '?live')}
      onLoad={send}
      ref={ref}
    />
  );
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
    <section className="card quick-card demo-card">
      <div className="actions">
        {people.map((v) => (
          <button
            key={v.person}
            className={v === d ? 'solid' : 'outline'}
            aria-pressed={v === d}
            onClick={() => choose(v.person)}
          >
            {v.person}
          </button>
        ))}
      </div>
      <h2>
        {d.origin} → {d.destination}
      </h2>
      <p>
        Sandbox · {d.status} · {d.progress}% · {d.elapsed}
      </p>
      {!!d.path.length && <Map key={d.person} demo points={d.points} path={d.path} />}
    </section>
  );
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
    return sent ? <strong>Already sharing{sent.endsAt ? ' · until ' + time(sent.endsAt) : ''}</strong> : null;
  return (
    <>
      {back && <p>Shares this device’s recent path until you stop or Hive access ends.</p>}
      <button className="primary" onClick={() => q.start(id)}>
        Share location
      </button>
    </>
  );
}
export function QuickStatus({ quick: q }: { quick: Quick }) {
  return q.out ? (
    <section className="card quick-card quick-status" role="status">
      <div>
        <b>
          Sharing with {q.out.name} · {q.out.endsAt ? 'until ' + time(q.out.endsAt) : 'ongoing'}
        </b>
        <p>
          {q.fault || (q.updating ? 'Keep Hive open for updates.' : 'This tab is not sending updates.')} Last
          fix {time(q.out.point.capturedAt)}.
        </p>
      </div>
      {!q.updating && (
        <button className="primary" onClick={q.resume}>
          Use GPS from this device
        </button>
      )}
      <button className="outline" onClick={q.stop}>
        Stop sharing
      </button>
    </section>
  ) : null;
}
export function Incoming({ quick: q }: { quick: Quick }) {
  return (
    <>
      {q.incoming.map((v) => (
        <section className="card quick-card" key={v.id}>
          <h2>{v.name}</h2>
          <p>
            {v.email} · {v.endsAt ? 'Until ' + time(v.endsAt) : 'Live location'}
          </p>
          <p>
            🔵 {v.name}
            {q.sent(v.email) ? ' · 🟢 You' : ''} · OpenStreetMap streets
          </p>
          <Map points={v.points ?? [v.point]} mine={q.sent(v.email)?.points} />
          <p>
            {q.now - Date.parse(v.point.capturedAt) > 30000 ? 'Last known' : 'Live'} ·{' '}
            {time(v.point.capturedAt)} · {v.point.latitude.toFixed(5)}, {v.point.longitude.toFixed(5)}
          </p>
          <ShareAction id={v.invitationId} email={v.email} quick={q} back />
        </section>
      ))}
    </>
  );
}
export function QuickSend({ quick: q, session }: { quick: Quick; session: Session }) {
  const circle = session.circle!;
  const pending = circle.hive?.invitations.filter((v) => !v.member) ?? [];
  return (
    <section className="stack send-page">
      <h1>Live location</h1>
      <p>
        Share this device’s location until you stop or Hive access ends. Closing Hive pauses updates and
        leaves your recent path visible.
      </p>
      {q.peers.map((v) => (
        <div className="card quick-person" key={v.id}>
          <span className="avatar">{v.name?.[0]}</span>
          <div>
            <h3>{v.name}</h3>
            <p>{v.email}</p>
          </div>
          <ShareAction quick={q} id={v.id} email={v.email} />
        </div>
      ))}
      {pending.map((v) => (
        <p key={v.id}>{v.email} · Invitation pending</p>
      ))}
      <Codes session={session} now={q.now} />
      <details className="card">
        <summary>Invite someone</summary>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const email = String(new FormData(form).get('email'));
            if (!circle.hive && !(await session.saveHive('My Hive'))) return;
            if (await session.invite({ email, emergency: false, journey: null })) form.reset();
          }}
        >
          <label>
            Contact email
            <input required type="email" name="email" />
          </label>
          <p>Connect once to share either way. Location stays private until you tap Share.</p>
          <button className="solid">Invite in Hive</button>
        </form>
      </details>
    </section>
  );
}
