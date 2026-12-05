import type { Coordinate, LocationPing, Route } from '@hive/shared';
import { movement, distance, type Motion } from '../../server/src/motion';
export const people = ['Asha Rao', 'Mira Shah'] as const;
export type Start = { at: Coordinate; label: string };
export const defaults: Start[] = [
  { label: 'India Gate', at: [28.6129, 77.2295] },
  { label: 'Connaught Place', at: [28.6315, 77.2167] },
];
function makeTrip(start: Start | undefined, person: number, end?: Start): Route {
  const [lat, lng] = start?.at ?? defaults[person].at;
  const east = lng > 179 ? -1 : lng < -179 ? 1 : person ? -1 : 1;
  const path: Coordinate[] = [
    [0, 0],
    [535, 0],
    [690, 155],
    [690, 450],
    [1030, 450],
    [1180, 600],
  ].map(([x, y]) => [lat + y / 111195, lng + (east * x) / (111195 * Math.cos((lat * Math.PI) / 180))]);
  if (end)
    return {
      name: end.label,
      mode: 'Walk',
      seconds: 1280,
      metres: distance(path[0], end.at),
      path: [path[0], end.at],
    };
  return { name: 'Sample finish', mode: 'Walk', seconds: 1280, metres: 1601, path };
}
export const scenarios = [
  'On route',
  'Off route',
  'Long stop',
  'Signal loss',
  'Missed check-in',
  'Arrival',
] as const;
export type Scenario = (typeof scenarios)[number];
type State = {
  playing: boolean;
  scenario: Scenario;
  person: number;
  start?: Start;
  end?: Start;
  streets?: Route;
  trip: Route;
  detour?: Coordinate;
  travel: 'walk' | 'detour' | 'hold' | 'offline';
  elapsed: number;
  walked: number;
  due: number;
  points: LocationPing[];
  motion: Motion | null;
  reason?: string;
  receipt?: string;
  alert?: 'Warning' | 'Escalated' | 'Duress' | 'SOS';
  ack?: boolean;
  selfAck?: boolean;
  alertId?: string;
  cause?: string;
  ended?: string;
  log: { time: number; label: string }[];
};
function position(s: State): Coordinate {
  if (s.travel === 'detour' && s.detour) return s.detour;
  const trip = s.trip;
  const lengths = trip.path.map((p, i) => (i ? distance(p, trip.path[i - 1]) : 0));
  const total = lengths.reduce((sum, len) => sum + len, 0);

  let left = total * Math.min(1, s.walked / trip.seconds);
  for (let i = 1; i < lengths.length; i++) {
    if (lengths[i] && left <= lengths[i]) {
      const a = trip.path[i - 1],
        b = trip.path[i];
      return [
        a[0] + ((b[0] - a[0]) * left) / lengths[i] - (s.travel === 'detour' ? 0.004 : 0),
        a[1] + ((b[1] - a[1]) * left) / lengths[i],
      ];
    }
    left -= lengths[i];
  }
  return trip.path.at(-1)!;
}
function record(s: State, label: string) {
  s.log = [{ time: s.elapsed, label }, ...s.log].slice(0, 30);
}
function fix(s: State) {
  const [latitude, longitude] = position(s);
  const point = {
    latitude,
    longitude,
    accuracy: 8,
    speed: s.travel === 'walk' && s.walked < s.trip.seconds ? 1.25 : 0,
    capturedAt: new Date(Date.UTC(2026, 0, 1) + s.elapsed * 1000).toISOString(),
  };
  s.points = [point, ...s.points].slice(0, 150);
  const update = movement(s.trip, point, s.motion);
  if (update) s.motion = update.state;
  if (update?.reason && !s.alert) {
    s.reason = update.reason;
    s.due = Math.min(s.due, s.elapsed);
    record(s, s.reason);
    if (!s.alert && (s.reason === 'Off route' || s.reason === 'Unexpected stop')) {
      s.cause = s.reason;
      s.alertId = crypto.randomUUID();
      s.alert = 'Warning';
      s.ack = s.selfAck = false;
      record(s, s.cause + ' · warning');
    }
  }
}

export function advance(before: State, seconds: number) {
  const s = { ...before };
  for (let i = 0; i < seconds && !s.ended; i += 10) {
    s.elapsed += 10;
    if (s.elapsed >= 3600) {
      s.ended = 'Sharing expired';
      record(s, s.ended);
      break;
    }
    if (s.travel === 'walk') s.walked += 10;
    if (s.travel !== 'offline') fix(s);
    if (!s.reason && s.elapsed >= s.due) {
      s.reason = 'Check-in due';
      record(s, s.reason);
    }
    if (!s.alert && s.elapsed >= s.due + 60) {
      s.alert = 'Warning';
      s.alertId = crypto.randomUUID();
      s.cause = 'Missed check-in';
      s.ack = s.selfAck = false;
      record(s, 'Missed check-in · warning');
    }
    if (s.alert === 'Warning' && s.elapsed >= s.due + 180) {
      s.alert = 'Escalated';
      record(s, s.cause + ' · urgent');
    }
  }
  if (s.ended || s.alert !== before.alert || s.reason !== before.reason) s.playing = false;
  return s;
}
export function setup(scenario: Scenario, person = 0, start?: Start, end?: Start, streets?: Route): State {
  let s: State = {
    playing: scenario === 'On route',
    scenario,
    person,
    start,
    end,
    streets,
    trip: streets ?? makeTrip(start, person, end),
    travel: 'walk',
    elapsed: 0,
    walked: 0,
    due: scenario === 'Arrival' || scenario === 'On route' ? 1800 : 900,
    points: [],
    motion: null,
    log: [],
  };
  record(s, 'Sharing started with ' + people[1 - person]);
  fix(s);
  s = advance(s, scenario === 'On route' && (start || end) ? 0 : 300);
  switch (scenario) {
    case 'Off route': {
      const [lat, lon] = position(s);
      // Pick a point clear of all route segments, including winding custom walks.
      for (let shift = 0.004; shift < 0.15 && !s.detour; shift *= 2) {
        for (const [y, x] of [
          [-1, 0],
          [1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const p: Coordinate = [lat + y * shift, lon + (x * shift) / Math.cos((lat * Math.PI) / 180)];
          if (s.trip.path.every((v, i) => !i || distance(p, v, s.trip.path[i - 1]) > 230)) {
            s.detour = p;
            break;
          }
        }
      }
      s.travel = 'detour';
      return advance(s, 40);
    }
    case 'Long stop':
      s.travel = 'hold';
      return advance(s, 180);
    case 'Signal loss':
      s.travel = 'offline';
      s = advance(s, 40);
      record(s, 'Device connection stale');
      return s;
    case 'Missed check-in':
      return advance(s, 660);
    case 'Arrival':
      while (!s.reason && s.elapsed < 1300) s = advance(s, 10);
      return s;
    default:
      return s;
  }
}
export type Action = 'safe' | 'duress' | 'sos' | 'ack' | 'selfAck' | 'resume' | 'arrival' | 'stop';
export function act(before: State, action: Action) {
  const s = { ...before, playing: action === 'safe' && before.travel === 'walk' && !before.ended };
  if (action === 'selfAck' && s.alert && !s.selfAck) {
    s.selfAck = true;
    record(s, people[s.person] + ' acknowledged');
  } else if (action === 'ack' && s.alert && !s.ack) {
    s.ack = true;
    record(s, people[1 - s.person] + ' acknowledged');
  } else if (action === 'resume') {
    record(s, s.travel === 'offline' ? 'Connection restored' : 'Walking on route');
    s.travel = 'walk';
    s.playing = !s.alert;
    return advance(s, 10);
  } else if (action === 'sos') {
    s.alert = 'SOS';
    s.cause = 'SOS';
    s.alertId = crypto.randomUUID();
    s.ack = s.selfAck = false;
    record(s, 'Manual SOS · urgent');
  } else if (action === 'safe' || action === 'duress' || action === 'arrival' || action === 'stop') {
    if (s.alert && action !== 'duress') record(s, 'Traveller confirmed safety');
    s.alert = s.alertId = s.cause = undefined;
    s.ack = s.selfAck = false;
    s.reason = undefined;
    s.due = s.elapsed + (s.scenario === 'Arrival' ? 1800 : 900);
    if (action === 'arrival' || action === 'stop') {
      s.ended = action === 'arrival' ? 'Arrival confirmed' : 'Sharing ended';
      record(s, s.ended);
    } else {
      s.receipt = 'Check-in recorded';
      record(s, s.receipt);
      if (action === 'duress') {
        s.alert = 'Duress';
        s.cause = 'Duress';
        s.alertId = crypto.randomUUID();
        record(s, 'Duress · urgent');
      }
    }
  }
  return s;
}
