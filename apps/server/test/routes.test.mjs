import assert from 'node:assert/strict';
import test from 'node:test';
import { movement } from '../dist/routes.js';

const plan = {
  path: [
    [13, 77],
    [13, 77.01],
  ],
};
let state = null;
function reading(seconds, lat, lng = 77.005, accuracy = 6) {
  const result = movement(
    plan,
    {
      capturedAt: new Date(1000 * (1 + seconds)).toISOString(),
      latitude: lat,
      longitude: lng,
      accuracy,
      speed: 0,
    },
    state,
  );
  if (result) state = result.state;
  return result?.reason;
}

test('deviation requires sustained, precise fixes and resets after gaps', () => {
  state = null;
  assert.equal(reading(1, 13.004), undefined);
  assert.equal(reading(31, 13.004, 77, 125), undefined);
  assert.equal(reading(61, 13.004), undefined);
  assert.equal(reading(90, 13.004), undefined);
  assert.equal(reading(91, 13.004), 'Off route');
  assert.equal(reading(92, 13.004), undefined);
});

test('stops and arrival request confirmation without declaring an emergency', () => {
  state = null;
  for (let t = 0; t < 180; t += 10) assert.equal(reading(t, 13), undefined);
  assert.equal(reading(180, 13), 'Unexpected stop');
  assert.equal(reading(190, 13, 77.0097), 'Confirm arrival');
  assert.equal(reading(200, 13, 77.0098), undefined);
});

test('keeps one usable route per mode, even with an invalid first choice', async () => {
  const { firstRoute } = await import('../dist/routes.js');
  const geometry = {
    coordinates: [
      [77, 13],
      [78, 14],
    ],
  };
  const route = { geometry, duration: 771 * 60, distance: 198400 };
  const results = firstRoute('Park', 'Cycle', [
    {},
    { ...route, duration: -1 },
    route,
    { ...route, duration: 775 * 60 },
  ]);
  assert.equal(results.length, 1);
  assert.equal(results[0].seconds, 771 * 60);
  assert.deepEqual(results[0].path, [
    [13, 77],
    [14, 78],
  ]);
  assert.deepEqual(firstRoute('Park', 'Walk', []), []);
});

test('a dense 200 km route fits the tracking limit and keeps both endpoints', async () => {
  const { firstRoute } = await import('../dist/routes.js');
  const coordinates = Array.from({ length: 18001 }, (_, i) => [77, 13 + i / 10000]);
  const [route] = firstRoute('Park', 'Drive', [
    { geometry: { coordinates }, duration: 9600, distance: 200000 },
  ]);
  assert.ok(route.path.length <= 5000);
  assert.deepEqual(route.path[0], [13, 77]);
  assert.deepEqual(route.path.at(-1), [14.8, 77]);
});

test('keyless directions preserve mode, endpoint order and typed place names', async () => {
  const { directions, duration } = await import('../../../packages/shared/dist/directions.js');
  for (const [mode, expected] of Object.entries({ Walk: 'walking', Cycle: 'bicycling', Drive: 'driving' })) {
    const url = new URL(directions([12, 77], mode, [13, 76]));
    assert.equal(url.origin, 'https://www.google.com');
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      api: '1',
      destination: '12,77',
      origin: '13,76',
      travelmode: expected,
    });
  }
  const name = 'A & B #2, ಬೆಂಗಳೂರು';
  assert.deepEqual(Object.fromEntries(new URL(directions(name)).searchParams), {
    api: '1',
    destination: name,
  });
  assert.equal(duration(771 * 60), '12 hr 51 min');
  assert.equal(duration(3600), '1 hr');
  assert.equal(duration(15), '1 min');
});
