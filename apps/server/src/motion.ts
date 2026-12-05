import type { Coordinate, LocationPing, Route } from '@hive/shared';

// Local tangent-plane distance to a route segment, in metres.
export function distance(p: Coordinate, a: Coordinate, b = a) {
  const scale = Math.cos((p[0] * Math.PI) / 180);
  const x = (a[1] - p[1]) * scale,
    y = a[0] - p[0];
  const dx = (b[1] - a[1]) * scale,
    dy = b[0] - a[0];
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, -(x * dx + y * dy) / length)) : 0;
  return Math.hypot(x + t * dx, y + t * dy) * 111195;
}

export type Motion = {
  last: number;
  anchor: Coordinate;
  since: number;
  off?: number;
  arrival?: boolean;
  stationary?: boolean;
  deviated?: boolean;
  progress?: number;
};

export function movement(route: Route, fix: LocationPing, previous: Motion | null) {
  const time = Date.parse(fix.capturedAt);
  const position: Coordinate = [fix.latitude, fix.longitude];
  if (fix.accuracy == null || fix.accuracy > 50 || time <= (previous?.last ?? 0)) return null;
  const state: Motion =
    previous && time - previous.last <= 30000
      ? { ...previous, last: time }
      : { last: time, anchor: position, since: time };
  let closest = Infinity;
  let along = 0,
    total = 0;
  for (let i = 1; i < route.path.length; i++) {
    const a = route.path[i - 1],
      b = route.path[i];
    const gap = distance(position, a, b);
    const length = distance(a, b);
    if (gap < closest) {
      closest = gap;
      along = total + Math.min(length, distance(a, position));
    }
    total += length;
  }
  state.progress = Math.round((100 * along) / (total || 1));
  let reason: string | undefined;
  const destination = distance(position, route.path.at(-1)!);
  if (destination + fix.accuracy <= 100 && !state.arrival) {
    reason = 'Confirm arrival';
    state.arrival = true;
  }
  if (destination > 150) state.arrival = false;

  if (closest - fix.accuracy > 200) {
    state.off ??= time;
    if (!state.deviated && time - state.off >= 30000) {
      state.deviated = true;
      reason ??= 'Off route';
    }
  } else {
    state.off = undefined;
    state.deviated = false;
  }
  if (distance(position, state.anchor) > Math.max(30, fix.accuracy) || (fix.speed ?? 0) > 1) {
    state.since = time;
    state.anchor = position;
    state.stationary = false;
  } else if (!state.stationary && destination > 100 && time - state.since >= 180000) {
    state.stationary = true;
    reason ??= 'Unexpected stop';
  }
  return { state, reason };
}
