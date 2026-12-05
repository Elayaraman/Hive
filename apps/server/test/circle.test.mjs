import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createDatabase } from '@hive/database';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

test('only the invited account can accept and retain access within its scope', async (t) => {
  const { DATABASE_URL, FIREBASE_AUTH_EMULATOR_HOST, FIREBASE_PROJECT_ID } = process.env;
  assert.equal(new URL(DATABASE_URL).hostname, '127.0.0.1');
  assert.equal(FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
  assert.equal(FIREBASE_PROJECT_ID, 'demo-hive');
  const db = createDatabase(DATABASE_URL);
  const app = initializeApp({ projectId: FIREBASE_PROJECT_ID });
  const auth = getAuth(app);
  const fixtures = [];
  t.after(async () => {
    try {
      await db.user.deleteMany({ where: { firebaseUid: { in: fixtures } } });
      for (const uid of fixtures) await auth.deleteUser(uid);
    } finally {
      await db.$disconnect();
      await deleteApp(app);
    }
  });

  async function account(name, emailVerified = true) {
    const email = `${randomUUID()}@hive.test`;
    const password = randomUUID();
    const { uid } = await auth.createUser({ email, password, emailVerified });
    fixtures.push(uid);
    const login = await fetch(
      'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
      },
    );
    const { idToken } = await login.json();
    assert.ok(idToken);
    const url = `http://127.0.0.1:${process.env.PORT ?? 3000}/api/circle`;
    async function request(path = '', method = 'GET', data) {
      return fetch(url + path, {
        method,
        body: JSON.stringify(data),
        headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
      });
    }
    const profile = await request('/profile', 'PUT', { name, phone: '+12025550101' });
    assert.equal(profile.status, emailVerified ? 204 : 401);
    return { email, request, read: async () => (await request()).json() };
  }

  const owner = await account('Traveller');
  const contact = await account('Contact');
  const stranger = await account('Stranger');
  await account('Unverified', false);
  assert.equal((await owner.request('/hive', 'PUT', { name: 'Family' })).status, 204);

  async function invite(journey = null) {
    const response = await owner.request('/invitations', 'POST', {
      emergency: true,
      email: contact.email.toUpperCase(),
      journey,
    });
    assert.equal(response.status, 204);
    return (await contact.read()).connections[0];
  }
  const path = (invitation) => '/invitations/' + invitation.id;
  const accept = (user, invitation) => user.request(path(invitation) + '/accept', 'POST');

  const ongoing = await invite();
  assert.equal(ongoing.owner.phone, null);
  assert.deepEqual((await stranger.read()).connections, []);
  assert.equal((await accept(stranger, ongoing)).status, 404);
  const replies = await Promise.all([accept(contact, ongoing), accept(contact, ongoing)]);
  assert.deepEqual(replies.map((reply) => reply.status).sort(), [204, 404]);
  assert.equal((await contact.read()).connections[0].owner.phone, '+12025550101');
  assert.equal((await owner.read()).hive.invitations[0].member.name, 'Contact');
  assert.equal((await stranger.request(path(ongoing), 'DELETE')).status, 404);
  assert.equal((await owner.request(path(ongoing), 'DELETE')).status, 204);
  assert.deepEqual((await contact.read()).connections, []);
  assert.equal((await accept(contact, ongoing)).status, 404);

  const temporary = await invite({ name: 'Train home', hours: 3 });
  const journeyPath = '/journeys/' + temporary.journey.id;
  assert.equal((await accept(contact, temporary)).status, 204);
  assert.equal((await contact.request(journeyPath, 'DELETE')).status, 404);
  assert.equal((await owner.request(journeyPath, 'DELETE')).status, 204);
  assert.deepEqual((await contact.read()).connections, []);

  const expired = await invite();
  await db.invitation.update({ where: { id: expired.id }, data: { acceptBy: new Date(0) } });
  assert.equal((await accept(contact, expired)).status, 404);
  assert.deepEqual((await contact.read()).connections, []);
  const trip = await invite({ name: 'Bus home', hours: 2 });
  assert.equal((await accept(contact, trip)).status, 204);
  await db.journey.update({ where: { id: trip.journey.id }, data: { endsAt: new Date(0) } });
  assert.deepEqual((await contact.read()).connections, []);
  assert.deepEqual((await owner.read()).hive.invitations, []);

  await t.test('live GPS, safety timers and incident access follow consent', async () => {
    const trusted = await invite();
    assert.equal(
      (await owner.request('/safety/pins', 'PUT', { safe: '123456', duress: '999999' })).status,
      400,
    );
    const pins = { safe: '0268', duress: '9286' };
    assert.equal((await owner.request('/safety/pins', 'PUT', pins)).status, 204);
    const options = { journeyId: null, minutes: 30, invitationIds: [trusted.id], interval: 1 };
    const start = () => owner.request('/sharing', 'POST', options);
    assert.equal((await start()).status, 400);
    assert.equal((await accept(contact, trusted)).status, 204);
    const grant = await (await start()).json();
    assert.ok(grant.uploadToken);
    const point = { latitude: 13, longitude: 77, accuracy: 10, capturedAt: new Date().toISOString() };
    assert.equal((await owner.request('/quick', 'POST', { invitationId: trusted.id, point })).status, 409);
    const reverse = await contact.request('/quick', 'POST', { invitationId: trusted.id, point });
    assert.equal(reverse.status, 201);
    const q = await reverse.json();
    assert.equal((await owner.read()).quick[0].outgoing, false);
    assert.equal((await contact.request('/quick/' + q.id, 'DELETE')).status, 204);
    assert.equal((await owner.read()).sharing.id, grant.id);
    assert.equal((await start()).status, 409);
    const route = {
      path: [
        [13, 77],
        [13, 77.009],
      ],
      name: 'Station',
      seconds: 600,
      metres: 970,
      mode: 'Walk',
    };
    const edit = '/sharing/' + grant.id + '/route';
    assert.equal((await stranger.request(edit, 'PUT', route)).status, 404);
    assert.equal((await owner.request(edit, 'PUT', route)).status, 204);
    assert.equal((await owner.request(edit, 'PUT', { ...route, name: 'Park' })).status, 204);
    assert.equal((await contact.read()).connections[0].live.plan.name, 'Park');
    async function upload(token = grant.uploadToken, latitude = 13) {
      return fetch('http://127.0.0.1:' + (process.env.PORT ?? 3000) + '/api/circle/upload', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          battery: 84,
          fix: { latitude, longitude: 77, accuracy: 5, time: Date.now() },
        }),
      });
    }
    async function confirm(pin, action = 'check', sessionId = grant.id) {
      return owner.request('/safety/confirm', 'POST', { sessionId, action, pin });
    }
    const view = async () => (await contact.read()).connections[0];
    assert.equal((await upload(grant.uploadToken, 91)).status, 400);
    assert.equal((await upload()).status, 200);
    assert.equal((await view()).live.points[0].latitude, 13);
    assert.deepEqual((await stranger.read()).connections, []);
    assert.equal((await confirm('9999', 'stop')).status, 403);
    assert.equal((await owner.request(path(trusted), 'DELETE')).status, 400);
    const changeTime = (data) => db.liveSession.update({ where: { id: grant.id }, data });
    const ago = (seconds) => new Date(Date.now() - 1000 * seconds);
    async function waitFor(predicate) {
      for (let i = 0; i < 30; i++) {
        const c = await view();
        if (predicate(c)) return c;
        await new Promise((r) => setTimeout(r, 200));
      }
      assert.fail('Timed out waiting for the persistent deadline worker');
    }
    await changeTime({ startedAt: ago(90), heartbeatAt: ago(40) });
    await waitFor((c) => c.live.events.some((e) => e.text.includes('stale')));
    assert.deepEqual((await view()).incidents, []);
    await changeTime({ dueAt: ago(65) });
    const warning = (await waitFor((c) => c.incidents[0]?.warningUntil)).incidents[0];
    await db.incident.update({ where: { id: warning.id }, data: { warningUntil: ago(2) } });
    await waitFor((c) => c.incidents[0].warningUntil === null);
    assert.equal((await confirm(pins.safe)).status, 204);
    assert.ok((await view()).incidents[0].resolvedAt);
    // Seed only this fixture's prior motion, then run real uploads through the detector.
    const { seal } = await import('../dist/security.js');
    for (const [cause, lat] of [
      ['Off route', 13.004],
      ['Unexpected stop', 13],
    ]) {
      const now = Date.now();
      const motion = {
        last: now - 10000,
        anchor: [lat, 77],
        since: now - (lat === 13 ? 190000 : 31000),
        off: lat === 13 ? undefined : now - 31000,
      };
      await changeTime({ motion: seal(motion, grant.id) });
      assert.equal((await upload(grant.uploadToken, lat)).status, 200);
      const warning = (await view()).incidents.find((v) => v.cause === cause && !v.resolvedAt);
      assert.ok(warning?.warningUntil, cause);
      const ack = '/safety/incidents/' + warning.id + '/ack';
      for (const person of [owner, contact, contact])
        assert.equal((await person.request(ack, 'POST')).status, 204);
      const seen = (await view()).incidents.find((v) => v.id === warning.id);
      assert.equal(seen.events.filter((e) => e.acknowledgedBy).length, 2);
      assert.equal(seen.resolvedAt, null);
      assert.equal((await confirm(pins.safe)).status, 204);
    }
    assert.equal((await confirm(pins.duress, 'stop')).status, 204);
    assert.equal((await owner.read()).sharing, null);
    assert.deepEqual((await owner.read()).incidents, []);
    const silent = (await view()).incidents.find((i) => i.cause === 'Duress');
    assert.ok(silent && !silent.resolvedAt);
    assert.equal(silent.snapshot.point.longitude, 77);
    const ack = '/safety/incidents/' + silent.id + '/ack';
    assert.equal((await stranger.request(ack, 'POST')).status, 404);
    assert.equal((await contact.request(ack, 'POST')).status, 204);
    assert.equal((await upload()).status, 410);
    assert.equal((await confirm(pins.safe, 'check', null)).status, 204);

    const sos = await (await owner.request('/sharing/sos', 'POST')).json();
    assert.ok(sos.uploadToken);
    assert.equal((await upload(sos.uploadToken)).status, 200);
    assert.equal((await view()).incidents.find((i) => i.cause === 'SOS').snapshot.battery, 84);
    const rotate = await (await owner.request('/sharing/' + sos.id + '/resume', 'POST')).json();
    assert.equal((await upload(sos.uploadToken)).status, 410);
    assert.equal((await upload(rotate.uploadToken, 13.02)).status, 200);
    assert.equal((await view()).incidents.find((i) => i.cause === 'SOS').snapshot.trail[0].latitude, 13);
    assert.equal((await confirm(pins.safe, 'arrival', sos.id)).status, 204);
    assert.equal((await view()).live, null);
    assert.ok((await view()).incidents.every((i) => i.resolvedAt));
    assert.equal((await owner.request(path(trusted), 'DELETE')).status, 204);
    const one = await invite({ name: 'Temp', hours: 1 });
    await accept(contact, one);
    assert.deepEqual((await view()).incidents, []);
    options.invitationIds = [one.id];
    assert.equal((await start()).status, 400);
    options.journeyId = one.journey.id;
    const last = await (await start()).json();
    assert.ok(last.id);
    await db.journey.update({ where: { id: one.journey.id }, data: { endsAt: ago(1) } });
    assert.equal((await upload(last.uploadToken)).status, 410);
    assert.deepEqual((await contact.read()).connections, []);
  });

  await t.test('one code connects verified members without exposing their GPS to the Hive', async () => {
    const host = await account('Host');
    const [a, b] = await Promise.all([account('First'), account('Second')]);
    assert.equal((await host.request('/codes', 'POST')).status, 204);
    const code = (await host.read()).links.code;
    assert.match(code, /^[0-9]{4}$/);
    for (const person of [a, b]) {
      assert.equal((await person.request('/codes/join', 'POST', { code })).status, 204);
      assert.deepEqual((await person.read()).connections, []);
      const accept = '/codes/' + (await host.read()).links.requests[0].id + '/accept';
      assert.equal((await person.request(accept, 'POST')).status, 404);
      assert.equal((await host.request(accept, 'POST')).status, 204);
      assert.deepEqual((await person.read()).quick, []);
    }
    const sa = await a.read(),
      sb = await b.read();
    assert.equal(sa.links.peers[0].email, b.email);
    const point = (latitude) => ({
      latitude,
      longitude: 77,
      accuracy: 9,
      capturedAt: new Date().toISOString(),
    });
    const start = (u, invitationId) =>
      u.request('/quick', 'POST', { invitationId, point: point(12), lifetime: 'access' });
    assert.equal((await start(stranger, sa.links.peers[0].id)).status, 403);
    assert.equal((await start(host, sa.links.peers[0].id)).status, 403);
    assert.equal((await start(a, sa.links.peers[0].id)).status, 201);
    const incoming = (await b.read()).quick[0];
    assert.equal(incoming.endsAt, null);
    assert.equal(incoming.invitationId, sb.links.peers[0].id);
    assert.equal((await start(b, incoming.invitationId)).status, 201);
    assert.deepEqual((await host.read()).quick, []);
    assert.deepEqual((await stranger.read()).quick, []);
    const url = '/quick/' + incoming.id;
    assert.equal((await b.request(url, 'DELETE')).status, 410);
    assert.equal((await a.request(url, 'PUT', { point: point(12.001) })).status, 204);
    assert.deepEqual(
      (await b.read()).quick.find((v) => !v.outgoing).points.map((p) => p.latitude),
      [12.001, 12],
    );
    const resumed = await (await a.request(url, 'POST', { point: point(12.002) })).json();
    assert.notEqual(resumed.id, incoming.id);
    assert.equal((await a.request(url, 'PUT', { point: point(12) })).status, 410);
    assert.equal((await a.request('/quick/' + resumed.id, 'DELETE')).status, 204);
    assert.equal((await b.read()).quick.length, 1);
    assert.equal((await a.request('/invitations/' + sa.connections[0].id, 'DELETE')).status, 204);
    assert.deepEqual((await b.read()).quick, []);
    assert.equal((await start(b, sb.links.peers[0].id)).status, 403);
    assert.equal((await start(b, sb.connections[0].id)).status, 201);
    const q = (await b.read()).quick[0];
    await db.quickShare.update({ where: { id: q.id }, data: { endsAt: new Date(0) } });
    assert.deepEqual((await host.read()).quick, []);
  });
});
