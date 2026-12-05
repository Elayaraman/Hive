import { useEffect, useRef, useState } from 'react';
import {
  BatteryMedium,
  Bike,
  Car,
  Check,
  ChevronDown,
  Clock3,
  Download,
  Footprints,
  Gauge,
  LocateFixed,
  LockKeyhole,
  MapPin,
  Navigation,
  Phone,
  Route,
  ShieldAlert,
  ShieldCheck,
  Siren,
} from 'lucide-react';
import { directions } from '@hive/shared/directions';
import sample from '@hive/shared/sample.json';
import type {
  Coordinate,
  Connection,
  Incident,
  LiveSession,
  LocationPing,
  TimelineEvent,
} from '@hive/shared';
import { accessLabel, countdown, dateLabel, signal, time, type Session } from '@hive/shared/client';
import { saveReport } from './packet';

export const api = import.meta.env.VITE_API_URL || 'http://127.0.0.1:3000';

function Map({
  live,
  snapshot,
  mine,
}: {
  mine?: LocationPing[];
  live?: LiveSession;
  snapshot?: Incident['snapshot'];
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  function send() {
    frame.current?.contentWindow?.postMessage(
      {
        path: live?.plan?.path,
        mine,
        points: live?.points ?? (snapshot ? [snapshot.point, ...(snapshot.trail ?? [])] : []),
      },
      new URL(api).origin,
    );
  }
  useEffect(send, [live, snapshot, mine]);
  return (
    <iframe
      ref={frame}
      title="Journey map"
      referrerPolicy="no-referrer"
      src={api + '/map/?live'}
      onLoad={send}
    />
  );
}

function Timeline({ items }: { items: TimelineEvent[] }) {
  return (
    <ol className="timeline">
      {items
        .slice()
        .reverse()
        .map((entry, i) => (
          <li key={i}>
            <span>{entry.text}</span>
            <time title={dateLabel(entry.at)}>{time(entry.at)}</time>
          </li>
        ))}
    </ol>
  );
}
function Position({ fix }: { fix: LocationPing }) {
  return (
    <p>
      <MapPin size={15} /> {fix.latitude.toFixed(5)}, {fix.longitude.toFixed(5)} · {dateLabel(fix.capturedAt)}
    </p>
  );
}

function Active({ live, now, mine }: { mine?: LocationPing[]; live: LiveSession; now: number }) {
  const point = live.points[0];
  const due = live.dueAt && live.dueAt < live.endsAt ? live.dueAt : null;
  const plan = live.plan;
  const Travel = plan?.mode === 'Drive' ? Car : plan?.mode === 'Cycle' ? Bike : Footprints;
  return (
    <>
      <div className="trip-grid">
        <div className="mapcard card">
          {point || plan ? (
            <Map live={live} mine={mine} />
          ) : (
            <div className="empty">
              <LocateFixed />
              Waiting for the first GPS fix
            </div>
          )}
          <div className="metrics">
            <div>
              <Gauge size={18} />
              <span>Speed</span>
              <strong>{point?.speed == null ? '—' : Math.round(point.speed * 3.6) + ' km/h'}</strong>
            </div>
            <div>
              <BatteryMedium size={20} />
              <span>Battery</span>
              <strong>{live.battery == null ? '—' : live.battery + '%'}</strong>
            </div>
            <div>
              <LocateFixed size={18} />
              <span>Accuracy</span>
              <strong>{point?.accuracy == null ? '—' : '± ' + Math.ceil(point.accuracy) + ' m'}</strong>
            </div>
          </div>
        </div>
        <div className="stack">
          <section className="card destination">
            <div className="eyebrow">
              <Navigation size={15} />
              {plan ? 'Destination' : 'Location sharing'}
            </div>
            <h2>{plan?.name.split(',')[0] || live.journeyName || 'Sharing without a route'}</h2>
            {plan && (
              <>
                <p>
                  <Travel size={17} /> {plan.mode} · {(plan.metres / 1000).toFixed(1)} km
                </p>
                <div className="progress">
                  <span style={{ width: (live.progress ?? 0) + '%' }} />
                </div>
                <div className="between">
                  <strong>ETA {time(plan.eta)}</strong>
                  <span>{live.progress == null ? '—' : live.progress + '%'}</span>
                </div>
              </>
            )}
            <p>Sharing until {time(live.endsAt)}</p>
            {plan && live.id !== 'preview' && (
              <a
                target="_blank"
                rel="noreferrer"
                href={directions(plan.path.at(-1)!, plan.mode, plan.path[0])}
              >
                Open trip in Google Maps ↗
              </a>
            )}
          </section>
          <section className={'card ' + (due && Date.parse(due) <= now ? 'warning' : '')}>
            <div className="eyebrow">
              <ShieldCheck size={17} /> Safety check
            </div>
            <h2>
              {!due ? 'Timer off' : Date.parse(due) > now ? countdown(due, now) : live.reason || 'Due now'}
            </h2>
            <p>
              {due && Date.parse(due) > now
                ? 'Until next check-in'
                : live.confirmedAt
                  ? 'Last confirmed ' + time(live.confirmedAt)
                  : 'Awaiting first confirmation'}
            </p>
          </section>
          <section className="card">
            <div className="eyebrow">
              <Clock3 size={15} /> Latest signals
            </div>
            <dl>
              <dt>Device</dt>
              <dd>{time(live.heartbeatAt)}</dd>
              <dt>GPS fix</dt>
              <dd>{time(point?.capturedAt)}</dd>
              <dt>Last check-in</dt>
              <dd>{time(live.confirmedAt)}</dd>
            </dl>
          </section>
        </div>
      </div>
      <div className="legend">
        <span>Recent movement</span>
        {plan && <span>Planned route</span>}
      </div>
      {point && <Position fix={point} />}
      <details className="card">
        <summary>
          <Route size={19} /> Journey timeline <ChevronDown />
        </summary>
        <Timeline items={live.events} />
      </details>
    </>
  );
}

export function AlertCard({
  item,
  person,
  session,
}: {
  item: Incident;
  person: Connection;
  session: Session;
}) {
  const [key, setKey] = useState('');
  const [copied, setCopied] = useState(false);
  const ack = item.events.some((e) => e.acknowledgedBy === person.id);
  const fix = item.snapshot?.point;
  const closed = !!item.resolvedAt;
  const tone = closed ? '' : item.warningUntil ? 'warning' : 'urgent';
  return (
    <section className={'card alertcard ' + tone} aria-label={item.cause}>
      <div className="between">
        <h3>
          {closed ? <Check /> : <ShieldAlert />} {item.cause} · {person.owner.name}
        </h3>
        <strong>{closed ? 'Closed' : item.warningUntil ? 'Warning' : 'Urgent'}</strong>
      </div>
      {item.cause === 'Duress' && !closed && (
        <b>Silent alert. Contacting the traveller could put them at risk.</b>
      )}
      <p>
        {dateLabel(item.createdAt)}
        {item.confirmedAt ? ' · Last check-in ' + time(item.confirmedAt) : ''}
      </p>
      {item.events.some((e) => e.acknowledgedBy === 'traveller') && <p>Traveller acknowledged warning</p>}
      {!closed && (
        <div className="toolbar">
          {ack ? (
            <strong>
              <Check /> Acknowledged by you
            </strong>
          ) : (
            <button
              className="solid"
              onClick={() => session.change('/safety/incidents/' + item.id + '/ack', 'POST')}
            >
              Acknowledge
            </button>
          )}
          <a href="tel:112">
            <Siren size={17} /> Dial 112
          </a>
          {person.owner.phone && (
            <a href={'tel:' + person.owner.phone}>
              <Phone size={16} /> Call traveller
            </a>
          )}
        </div>
      )}
      <details>
        <summary>
          Timeline & report <ChevronDown />
        </summary>
        <Timeline items={item.events} />
        {fix ? (
          <>
            <Position fix={fix} />
            <Map snapshot={item.snapshot} />
            <a
              target="_blank"
              rel="noreferrer"
              href={`https://www.google.com/maps/search/police+station/@${fix.latitude},${fix.longitude},15z`}
            >
              Find nearby police on Google Maps ↗
            </a>
          </>
        ) : (
          <p>No GPS fix recorded.</p>
        )}
        <button
          className="outline"
          onClick={() =>
            session.run(async () => {
              setKey(await saveReport(person, item));
              setCopied(false);
            })
          }
        >
          <Download size={17} /> Save encrypted report
        </button>
        {key && (
          <div className="card">
            <p>Save this key and share it separately. Anyone with both the file and key can open it.</p>
            <code>{key}</code>
            <button
              onClick={async () => {
                await navigator.clipboard.writeText(key);
                setCopied(true);
              }}
            >
              {copied ? 'Copied' : 'Copy key'}
            </button>
          </div>
        )}
      </details>
    </section>
  );
}

export function Traveller({
  item,
  session,
  now,
  mine,
  receiving,
}: {
  receiving?: boolean;
  mine?: LocationPing[];
  item: Connection;
  session: Session;
  now: number;
}) {
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    if (item.live || item.incidents.some((i) => !i.resolvedAt)) setPreview(false);
  }, [item]);
  const live = item.live && Date.parse(item.live.endsAt) > now ? item.live : null;
  const status = live ? signal(live, now) : receiving ? 'Live location' : 'Private';
  const alerts = item.incidents.filter((i) => !i.resolvedAt);
  const recent = item.incidents.find((i) => !!i.resolvedAt);
  return (
    <div className="stack">
      <div className="traveller-head">
        <div className="avatar big" aria-hidden>
          {item.owner.name?.slice(0, 1)}
        </div>
        <div>
          <h1>{item.owner.name}</h1>
          <p>
            {item.hiveName} · {item.emergency ? 'Emergency contact' : 'Trusted contact'}
          </p>
        </div>
        <span className={'chip ' + (status === 'Live' ? 'online' : live ? 'warning' : '')} aria-live="polite">
          {live ? '●' : <LockKeyhole size={14} />} {status}
        </span>
        {item.owner.phone && (
          <a className="outline" href={'tel:' + item.owner.phone}>
            <Phone size={17} /> Call
          </a>
        )}
      </div>
      {alerts.map((i) => (
        <AlertCard key={i.id} item={i} person={item} session={session} />
      ))}
      {live ? (
        <>
          <p>
            🔵 {item.owner.name}
            {mine?.length ? ' · 🟢 You' : ''} · OpenStreetMap streets
          </p>
          <Active live={live} now={now} mine={mine} />
        </>
      ) : receiving ? null : preview && !alerts.length ? (
        <Replay close={() => setPreview(false)} />
      ) : (
        <section className="empty card">
          <div className="empty-icon">
            <LockKeyhole size={29} />
          </div>
          <h2>Location is private</h2>
          <p>A live map appears when {item.owner.name?.split(' ')[0]} shares a journey with you.</p>
          {import.meta.env.DEV && !import.meta.env.VITE_FIREBASE_API_KEY && !alerts.length && (
            <button className="primary" onClick={() => setPreview(true)}>
              Preview a sample journey
            </button>
          )}
        </section>
      )}
      {!live && !preview && recent && (
        <section className="card">
          <div className="eyebrow">
            <Clock3 size={15} />
            Latest activity
          </div>
          <h2>{recent.events.at(-1)?.text}</h2>
          <p>{dateLabel(recent.resolvedAt!)}</p>
        </section>
      )}
      <details className="card">
        <summary>
          <ShieldCheck size={19} /> Your access <ChevronDown />
        </summary>
        <p>
          {item.ownerEmail} · {accessLabel(item)}
        </p>
        <button
          className="danger"
          onClick={() => {
            if (confirm('Leave ' + item.hiveName + ' and lose access?')) void session.remove(item.id);
          }}
        >
          Leave Hive
        </button>
      </details>
    </div>
  );
}

// Development-only playback of a public walking route. No requests or incident actions.
function Replay({ close }: { close: () => void }) {
  const [start] = useState(Date.now);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(true);
  const last = sample.path.length - 1;
  useEffect(() => {
    if (!playing) return;
    const tick = setInterval(() => setPosition((n) => (n + 1) % (last + 1)), 1200);
    return () => clearInterval(tick);
  }, [playing, last]);
  const stamp = (seconds: number) => new Date(start + seconds * 1000).toISOString();
  const path = sample.path as Coordinate[];
  const elapsed = (sample.seconds * position) / last;
  const progress = Math.round((100 * position) / last);
  const points = path
    .slice(0, position + 1)
    .map(([latitude, longitude], i) => ({
      latitude,
      longitude,
      capturedAt: stamp((sample.seconds * i) / last),
      accuracy: 6,
      speed: sample.metres / sample.seconds,
    }))
    .reverse();
  const demo: LiveSession = {
    id: 'preview',
    journeyName: null,
    plan: { ...sample, path, mode: 'Walk', eta: stamp(sample.seconds) },
    points,
    progress,
    battery: 83,
    endsAt: stamp(1800),
    startedAt: stamp(0),
    heartbeatAt: stamp(elapsed),
    confirmedAt: stamp(0),
    interval: 30,
    dueAt: null,
    reason: null,
    events: [{ at: stamp(0), text: 'Sample trip started' }],
  };
  return (
    <>
      <div className="replay between">
        <div>
          <strong>Sample journey · Bengaluru</strong>
          <p>Simulated movement and readings</p>
        </div>
        <div className="toolbar">
          <button className="outline" onClick={() => setPlaying(!playing)}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <button onClick={close}>Exit preview</button>
        </div>
      </div>
      <Active live={demo} now={start + elapsed * 1000} />
    </>
  );
}
