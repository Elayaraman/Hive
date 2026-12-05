import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  Clock,
  Flag,
  Footprints,
  Hexagon,
  Pause,
  Play,
  RotateCcw,
  Route,
  ShieldAlert,
  ShieldCheck,
  SignalZero,
  Timer,
  WifiOff,
} from 'lucide-react';
import { io, type Socket } from 'socket.io-client';
import type { Coordinate, DemoFrame } from '@hive/shared';
import { StartPicker } from './StartPicker';
import {
  act,
  advance,
  scenarios,
  setup,
  people,
  defaults,
  type Start,
  type Action,
  type Scenario,
} from './simulation';
import '@fontsource-variable/dm-sans';
import './styles.css';
import './sandbox.css';
import template from '../../server/map/index.html?raw';

import script from '../../server/map/map.js?raw';
import leaflet from '../../server/node_modules/leaflet/dist/leaflet.js?url';
import css from '../../server/node_modules/leaflet/dist/leaflet.css?url';

// The simulator has no Hive client. Only the optional picker uses location or online tiles.
const mapPage = template
  .replace('leaflet/leaflet.css', css)
  .replace('leaflet/leaflet.js', leaflet)
  .replace('<script src="map.js"></script>', () => '<script>' + script + '</script>');
const icons = [Footprints, Route, Timer, WifiOff, ShieldAlert, Flag];
const clock = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
function openingJourney(person: number) {
  if (new URLSearchParams(location.search).get('ready') === '1') {
    return { ...setup('On route', person, defaults[person]), playing: false };
  }
  return setup('On route', person);
}
function Sandbox() {
  const [person, choose] = useState(0);
  const [a, setA] = useState(() => openingJourney(0));
  const [b, setB] = useState(() => openingJourney(1));
  const atStart = [a, b].every((t) => t.elapsed === 0 && !t.playing && !t.ended && !t.alert);
  const [picking, pick] = useState<'start' | 'destination'>();
  const [routing, loading] = useState(false);
  const s = person ? b : a,
    set = person ? setB : setA;
  const peer = people[1 - person],
    other = person ? a : b;
  const trip = s.trip;
  const play = s.playing;
  const playing = (next: boolean) => set((v) => ({ ...v, playing: next }));
  const map = useRef<HTMLIFrameElement>(null);
  function send() {
    map.current?.contentWindow?.postMessage(
      { points: s.points, path: trip.path, streets: true },
      location.origin,
    );
  }
  useEffect(send, [s, other]);
  useEffect(() => {
    const timers = [setA, setB].map((update, i) =>
      window.setInterval(
        () => {
          update((prev) => (prev.playing && !prev.ended ? advance(prev, 10) : prev));
        },
        i ? 1600 : 1200,
      ),
    );
    return () => timers.forEach((id) => window.clearInterval(id));
  }, []);
  function select(v: Scenario) {
    playing(false);
    set(setup(v, person, s.start, s.end, s.streets));
  }
  async function apply(place?: Start) {
    const start = picking === 'start' ? place : s.start;
    const end = picking === 'destination' ? place : s.end;
    const next = setup('On route', person, start, end);
    if (end) next.playing = false;
    pick(undefined);
    set(next);
    if (!end) return;
    loading(true);
    try {
      const ends = [next.trip.path[0], end.at];
      const pair = ends.map(([y, x]) => x.toFixed(5) + ',' + y.toFixed(5)).join(';');
      const r = await fetch(
        'https://routing.openstreetmap.de/routed-foot/route/v1/driving/' +
          pair +
          '?overview=simplified&geometries=geojson&alternatives=false',
        { signal: AbortSignal.timeout(8500) },
      );
      const route = (await r.json()).routes?.[0];
      if (
        route?.geometry.coordinates.length > 1 &&
        route.distance > 0 &&
        route.geometry.coordinates.length < 3000
      ) {
        const path: Coordinate[] = [
          ends[0],
          ...route.geometry.coordinates.map(([x, y]: Coordinate): Coordinate => [y, x]),
          ends[1],
        ];
        set((prev) =>
          prev === next
            ? setup('On route', person, start, end, { ...next.trip, path, metres: route.distance })
            : prev,
        );
      }
    } catch {
    } finally {
      set((prev) => (prev === next ? { ...prev, playing: true } : prev));
      loading(false);
    }
  }
  function action(v: Action) {
    playing(false);
    set((prev) => act(prev, v));
  }
  function step(n: number) {
    playing(false);
    set((prev) => {
      let next = prev;
      for (let i = 0; i < n; i += 10) {
        next = advance(next, 10);
        if (next.alert !== prev.alert || (!prev.alert && next.reason !== prev.reason) || next.ended) break;
      }
      return next;
    });
  }
  const stale = s.travel === 'offline';
  const urgent = s.alert && s.alert !== 'Warning';
  const status =
    s.alert === 'Warning'
      ? 'Warning · ' + s.cause
      : s.alert === 'Escalated'
        ? 'Urgent · ' + s.cause
        : s.alert
          ? 'Urgent · ' + s.alert
          : (s.ended ?? (stale ? 'Device connection stale' : (s.reason ?? 'Following ' + people[person])));
  const cue = s.ended
    ? 'Replay this scene or pick another above.'
    : s.alert
      ? s.alert === 'Warning'
        ? 'Acknowledge as ' + peer + ', then jump to escalation.'
        : 'Acknowledge as ' + peer + '. Use Safe PIN to resolve.'
      : s.reason === 'Confirm arrival'
        ? 'Confirm arrival to end sharing, or check in to continue.'
        : s.reason
          ? 'Use Safe PIN or skip ahead to the warning.'
          : stale
            ? 'The check-in clock is still running. Reconnect or jump to the deadline.'
            : 'Try a PIN or switch scenes.';
  const [show, setShow] = useState(true);
  const [relay, message] = useState('');
  const socket = useRef<Socket | null>(null);
  const frame = useRef<DemoFrame | null>(null);
  useEffect(() => {
    if (!show) return;
    function view(t: typeof s): DemoFrame {
      const state =
        t.alert === 'Warning'
          ? 'Warning · ' + t.cause
          : t.alert === 'Escalated'
            ? 'Urgent · ' + t.cause
            : t.alert
              ? 'Urgent · ' + t.alert
              : (t.ended ?? (t.travel === 'offline' ? 'Signal lost' : (t.reason ?? t.receipt ?? 'On route')));
      return {
        person: people[t.person],
        peer: people[1 - t.person],
        scene: t.scenario,
        elapsed: clock(t.elapsed),
        warning:
          t.alertId && t.alert
            ? {
                id: t.alertId,
                cause: t.cause ?? t.alert,
                urgent: t.alert !== 'Warning',
                self: !!t.selfAck,
                contact: !!t.ack,
              }
            : undefined,
        progress: t.motion?.progress ?? 0,
        status: state + (t.ack ? ' · acknowledged' : ''),
        traveller: t.reason ?? '',
        incoming: '',
        origin: (t.start ?? defaults[t.person]).label.split(',')[0],
        destination: t.trip.name.split(',')[0],
        mine: [],
        path: t.ended ? [] : t.trip.path,
        points: t.ended ? [] : t.points,
      };
    }
    frame.current = { ...view(s), other: view(other) };
    if (socket.current?.connected) socket.current.emit('frame', frame.current);
  }, [show, s, other]);
  useEffect(() => {
    if (!show) return;
    message('Connecting…');
    const conn = io('http://127.0.0.1:3000/sandbox', { transports: ['websocket'] });
    socket.current = conn;
    conn.on('connect', () => {
      conn.emit('frame', frame.current);
      message('Showing in Hive');
    });
    conn.on('response', ({ id, action }: { id: string; action: Action }) => {
      for (const update of [setA, setB]) update((t) => (t.alertId === id ? act(t, action) : t));
    });
    conn.on('disconnect', () => message('Demo disconnected'));
    conn.on('connect_error', () => message('Local demo API unavailable'));
    conn.on('occupied', () => {
      message('Stop the demo in the other tab first.');
      setShow(false);
    });
    return () => {
      conn.removeAllListeners();
      conn.disconnect();
      socket.current = null;
    };
  }, [show]);
  return (
    <main className="sandbox">
      <div className="sb-top">
        <div className="brand">
          <span>
            <Hexagon size={21} />
          </span>
          Hive
        </div>
        <b>Demo sandbox</b>
        <button
          className={show ? 'outline' : 'primary'}
          onClick={() => {
            message('');
            setShow(!show);
          }}
        >
          {show ? 'Stop showing' : 'Show in Hive'}
        </button>
        <span role="status">{relay}</span>
        <a href="/">
          Dashboard <ArrowUpRight size={16} />
        </a>
      </div>
      <div className="sb-intro">
        <div>
          <h1>Journey simulator</h1>
          <p>Separate journeys. Selected places appear in local Hive. No alerts are sent.</p>
        </div>
        {atStart ? (
          <button className="primary" onClick={() => {
            setA((t) => ({ ...t, playing: true }));
            setB((t) => ({ ...t, playing: true }));
          }}>
            <Play size={16} /> Start demo
          </button>
        ) : (
          <button className="outline" onClick={() => select(s.scenario)}>
            <RotateCcw size={16} /> Reset scene
          </button>
        )}
      </div>
      <div className="sb-person">
        <b>Simulate as</b>
        {people.map((name, i) => (
          <button
            key={name}
            aria-pressed={person === i}
            className={person === i ? 'solid' : 'outline'}
            onClick={() => {
              choose(i);
            }}
          >
            {name}
          </button>
        ))}
        <button
          className="outline"
          onClick={() => {
            playing(false);
            pick('start');
          }}
        >
          Change start
        </button>
        <button
          className="outline"
          onClick={() => {
            playing(false);
            pick('destination');
          }}
        >
          Choose destination
        </button>
        <span>
          {other.ended
            ? 'Not receiving'
            : 'Receiving from ' + peer + (other.alert ? ' · ' + other.alert + ' · ' + other.cause : '')}
        </span>
        {other.alert && !other.ack && (
          <button onClick={() => (person ? setA : setB)(act(other, 'ack'))}>Acknowledge incoming</button>
        )}
      </div>
      {picking && (
        <StartPicker
          mapPage={mapPage}
          kind={picking}
          initial={
            picking === 'start'
              ? (s.start ?? defaults[person])
              : (s.end ?? { at: trip.path.at(-1)!, label: trip.name })
          }
          close={() => pick(undefined)}
          apply={apply}
        />
      )}
      <div className="sb-scenes" aria-label="Demo scenes" role="group">
        {scenarios.map((v, i) => {
          const Icon = icons[i];
          return (
            <button key={v} aria-pressed={v === s.scenario} onClick={() => select(v)}>
              <Icon size={18} />
              {v}
            </button>
          );
        })}
      </div>
      <div className="sb-grid">
        <section className="sb-map">
          <div className="sb-line">
            <div>
              <small>
                {routing
                  ? 'Finding walk…'
                  : s.streets
                    ? 'Walking route'
                    : s.end
                      ? 'Straight-line demo'
                      : 'Illustrative walk'}{' '}
                · {(trip.metres / 1000).toFixed(1)} km
              </small>
              <h2>
                {(s.start ?? defaults[person]).label.split(',')[0]} <ChevronRight size={19} />{' '}
                {trip.name.split(',')[0]}
              </h2>
            </div>
            <b>{s.ended ? 'Closed' : s.motion?.progress + '%'}</b>
          </div>
          {!s.ended ? (
            <iframe
              key={person + s.scenario + String(s.start?.at)}
              ref={map}
              title="Fictional journey"
              srcDoc={mapPage}
              onLoad={send}
            />
          ) : (
            <div className="sb-finish">
              <ShieldCheck size={38} />
              <h2>{s.ended}</h2>
              <button className="primary" onClick={() => select('On route')}>
                {other.ended ? 'Start sharing' : 'Start sharing back'}
              </button>
            </div>
          )}
          <div className="sb-legend">
            <span>● {stale ? 'Last known fix' : 'Travelled'}</span>
            <span>┄ Planned route</span>
            <span>⚑ Destination</span>
          </div>
          <div className="sb-play">
            <span>
              <Clock size={17} /> {clock(s.elapsed)} <small>elapsed</small>
            </span>
            {!s.ended && (
              <>
                <button className="primary" onClick={() => playing(!play)}>
                  {play ? <Pause size={16} /> : <Play size={16} />}
                  {play ? 'Pause' : 'Play'}
                </button>
                <button onClick={() => step(30)}>+30 sec</button>
              </>
            )}
          </div>
        </section>
        <div className="sb-panels">
          <section>
            <small>Traveller · {people[person]}</small>
            <h2 aria-live="polite">{s.ended ?? s.reason ?? s.receipt ?? 'Sharing location'}</h2>
            {!s.ended && (
              <>
                <p>
                  {s.elapsed >= s.due
                    ? 'Check-in overdue by ' + clock(s.elapsed - s.due)
                    : 'Next check-in in ' + clock(s.due - s.elapsed)}
                </p>
                <div className="sb-actions">
                  {s.reason === 'Confirm arrival' && (
                    <button className="primary" onClick={() => action('arrival')}>
                      Confirm arrival
                    </button>
                  )}
                  {s.alert &&
                    s.alert !== 'Duress' &&
                    (s.selfAck ? (
                      <b>Warning acknowledged</b>
                    ) : (
                      <button className="outline" onClick={() => action('selfAck')}>
                        Acknowledge warning
                      </button>
                    ))}
                  <button className="solid" onClick={() => action('safe')}>
                    Safe PIN
                  </button>
                  <button className="outline" onClick={() => action('duress')}>
                    Duress PIN
                  </button>
                  <button className="outline sb-sos" onClick={() => action('sos')}>
                    SOS
                  </button>
                </div>
                <div className="sb-actions sb-links">
                  {s.travel !== 'walk' && (
                    <button onClick={() => action('resume')}>{stale ? 'Reconnect' : 'Resume walk'}</button>
                  )}
                  <button onClick={() => action('stop')}>End sharing</button>
                </div>
              </>
            )}
          </section>
          <section className={urgent ? 'sb-red' : s.alert || stale ? 'sb-amber' : 'sb-mint'}>
            <small>Contact · {peer}</small>
            <h2 aria-live="polite">
              {s.alert ? (
                <ShieldAlert size={22} />
              ) : stale ? (
                <SignalZero size={22} />
              ) : (
                <ShieldCheck size={22} />
              )}{' '}
              {status}
            </h2>
            {!s.ended && (
              <p>
                {stale ? 'Last signal ' + clock(s.elapsed - 300) + ' ago' : 'Device connected'} · 82% battery
                · ±8 m
              </p>
            )}
            {s.alert && (
              <div className="sb-actions">
                {s.ack ? (
                  <b>
                    <Check size={16} /> Acknowledged · still open
                  </b>
                ) : (
                  <button className="outline" onClick={() => action('ack')}>
                    Acknowledge
                  </button>
                )}
              </div>
            )}
          </section>
          <div className="sb-cue">
            <p>{cue}</p>
            {!s.ended && !urgent && (
              <button onClick={() => step(s.due - s.elapsed + (s.alert ? 180 : s.reason ? 60 : 0))}>
                {s.alert ? 'Jump to escalation' : s.reason ? 'Jump to warning' : 'Jump to check-in'}{' '}
                <ChevronRight size={16} />
              </button>
            )}
          </div>
        </div>
      </div>
      <section className="sb-log">
        <h3>Event log</h3>
        <ol>
          {s.log.map((v, i) => (
            <li key={i}>
              <time>{clock(v.time)}</time>
              {v.label}
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
if (import.meta.env.DEV) createRoot(document.getElementById('root')!).render(<Sandbox />);
