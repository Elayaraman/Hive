import { distance } from './motion.js';
export { movement, type Motion } from './motion.js';
import { Router } from 'express';
import type { Coordinate, Place, Route } from '@hive/shared';
import { RequestError } from './access.js';

function coordinate(input: unknown): input is Coordinate {
  return (
    Array.isArray(input) &&
    input.length === 2 &&
    input.every(Number.isFinite) &&
    Math.abs(input[0]) <= 90 &&
    Math.abs(input[1]) <= 180
  );
}

const modes = { Walk: 'foot', Cycle: 'bike', Drive: 'car' };
export function routePlan(input: Route): Route {
  if (
    !input ||
    !Array.isArray(input.path) ||
    input.path.length < 2 ||
    input.path.length > 5000 ||
    !input.path.every(coordinate) ||
    !Object.hasOwn(modes, input.mode) ||
    typeof input.name !== 'string' ||
    !input.name.trim() ||
    input.name.length > 180 ||
    !Number.isFinite(input.seconds) ||
    input.seconds <= 0 ||
    input.seconds > 259200 ||
    !Number.isFinite(input.metres) ||
    input.metres <= 0
  )
    throw new RequestError('Check the route and try again.');
  const { mode, path, seconds, metres, name } = input;
  return { mode, path, seconds, metres, name, eta: new Date(Date.now() + seconds * 1000).toISOString() };
}

// Keep both endpoints and reduce dense vertices only when the sharing payload needs it.
function compact(path: Coordinate[]) {
  if (path.length <= 5000) return path;
  for (let gap = 4; gap <= 64; gap *= 2) {
    const kept = [path[0]];
    for (let i = 1; i < path.length - 1; i++) if (distance(kept.at(-1)!, path[i]) >= gap) kept.push(path[i]);
    kept.push(path.at(-1)!);
    if (kept.length <= 5000) return kept;
  }
  throw new RequestError('Route too detailed for tracking.');
}

type Candidate = { geometry?: { coordinates?: Coordinate[] }; duration: number; distance: number };
export function firstRoute(name: string, mode: Route['mode'], candidates: Candidate[]) {
  for (const r of candidates) {
    try {
      const path = r.geometry?.coordinates?.map(([lon, lat]): Coordinate => [lat, lon]);
      if (!path?.every(coordinate)) continue;
      return [routePlan({ name, mode, seconds: r.duration, metres: r.distance, path: compact(path) })];
    } catch {
      /* A malformed alternative must not discard a usable route. */
    }
  }
  return [];
}

let nextQuery = 0;
async function query(url: string) {
  // Public routing and search are for explicit, low-volume local lookups.
  const wait = Math.max(0, nextQuery - Date.now());
  if (wait > 4000) throw new RequestError('Map service busy. Try again.', 429);
  nextQuery = Date.now() + wait + 1200;
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  const reply = await fetch(url, {
    headers: { 'User-Agent': 'HiveTraveller/0.1 (Android local development)' },
    signal: AbortSignal.timeout(9000),
  });
  if (!reply.ok) throw new RequestError('Map service unavailable. Try again.', 503);
  return reply.json();
}

export function routePlanner(): Router {
  const router = Router();
  router.post('/places', async (req, res) => {
    const { text, from } = req.body ?? {};
    if (!coordinate(from) || typeof text !== 'string' || !text.trim() || text.length > 150)
      throw new RequestError('Enter a destination.');
    const url =
      'https://photon.komoot.io/api/?' +
      new URLSearchParams({
        q: text,
        lat: from[0].toFixed(5),
        lon: from[1].toFixed(5),
        limit: '6',
      });
    const places: Place[] = [];
    for (const { properties: p, geometry } of (await query(url)).features) {
      const [lng, lat] = geometry.coordinates;
      const name = [p.name, p.street, p.district, p.city, p.state].filter(Boolean).join(', ').slice(0, 180);
      if (
        name &&
        coordinate([lat, lng]) &&
        !places.some((p) => p.name === name && distance([lat, lng], p.at) < 50)
      )
        places.push({ name, at: [lat, lng] });
    }
    res.json(places);
  });

  router.post('/options', async (req, res) => {
    const { from, to } = req.body ?? {};
    if (!coordinate(from) || !coordinate(to?.at)) throw new RequestError('Choose a destination.');
    const pair = [from, to.at].map(([lat, lon]) => lon.toFixed(5) + ',' + lat.toFixed(5)).join(';');
    const results = await Promise.allSettled(
      Object.entries(modes).map(async ([mode, profile]) => {
        const url = `https://routing.openstreetmap.de/routed-${profile}/route/v1/driving/${pair}?overview=full&geometries=geojson&alternatives=false`;
        const reply = await query(url);
        return firstRoute(to.name, mode as Route['mode'], reply.routes ?? []);
      }),
    );
    const options = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    if (!options.length)
      throw new RequestError(
        results.some((r) => r.status === 'rejected')
          ? 'Hive could not load directions. Retry or open Google Maps.'
          : 'No trackable route found. Try Google Maps or change the destination.',
      );
    if (distance(from, to.at) > 15000) options.sort((a, b) => a.seconds - b.seconds);
    res.json(options);
  });
  return router;
}
