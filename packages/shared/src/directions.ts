import type { Coordinate, Route } from './index.js';

export function directions(to: Coordinate | string, mode?: Route['mode'], from?: Coordinate) {
  const encode = (value: Coordinate | string) => encodeURIComponent(String(value));
  const travel = { Walk: 'walking', Cycle: 'bicycling', Drive: 'driving' };
  return (
    'https://www.google.com/maps/dir/?api=1&destination=' +
    encode(to) +
    (from ? '&origin=' + encode(from) : '') +
    (mode ? '&travelmode=' + travel[mode] : '')
  );
}

export function duration(seconds: number) {
  const minutes = Math.ceil(seconds / 60);
  return [minutes >= 60 && Math.floor(minutes / 60) + ' hr', minutes % 60 && (minutes % 60) + ' min']
    .filter(Boolean)
    .join(' ');
}

// Great-circle distance helps disambiguate landmarks with the same name.
export function kilometres(from: Coordinate, to: Coordinate) {
  const r = Math.PI / 180;
  const h =
    Math.sin(((to[0] - from[0]) * r) / 2) ** 2 +
    Math.cos(from[0] * r) * Math.cos(to[0] * r) * Math.sin(((to[1] - from[1]) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}
