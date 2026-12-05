import { createServer } from 'node:http';
import cors from 'cors';
import express from 'express';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { Server } from 'socket.io';
import { fileURLToPath } from 'node:url';
import { deadlines, type Notify } from './safety.js';
import { circleRouter } from './circle.js';
import { createDatabase } from '@hive/database';
import type {
  ApiError,
  AuthenticatedUser,
  ClientToServerEvents,
  HealthResponse,
  ServerToClientEvents,
} from '@hive/shared';

const { DATABASE_URL, FIREBASE_PROJECT_ID, FIREBASE_AUTH_EMULATOR_HOST } = process.env;
if (!DATABASE_URL || !FIREBASE_PROJECT_ID) {
  throw new Error('DATABASE_URL and FIREBASE_PROJECT_ID are required');
}
if (FIREBASE_AUTH_EMULATOR_HOST && process.env.NODE_ENV === 'production') {
  throw new Error('The Firebase Auth emulator cannot be used in production');
}

const origins = (process.env.DASHBOARD_ORIGINS ?? 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim());
const port = Number(process.env.PORT ?? '3000');
const host = process.env.HOST ?? '127.0.0.1';
const firebase = initializeApp({ projectId: FIREBASE_PROJECT_ID });
const auth = getAuth(firebase);
const database = createDatabase(DATABASE_URL);
const app = express();
app.disable('x-powered-by');
app.use(cors({ origin: origins }));

const server = createServer(app);
const io = new Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<never, never>,
  { user: AuthenticatedUser }
>(server, {
  cors: { origin: origins },
  allowRequest: (request, callback) => {
    const origin = request.headers.origin;
    callback(null, origin === undefined || origins.includes(origin));
  },
});

// Isolated demo relay. No account rooms, storage or alert delivery.
if (FIREBASE_AUTH_EMULATOR_HOST && FIREBASE_PROJECT_ID === 'demo-hive' && host === '127.0.0.1') {
  let frame: unknown = null,
    presenter = '';
  app.get('/api/demo', (req, res) => {
    if (req.headers.origin && !origins.includes(req.headers.origin)) {
      res.sendStatus(403);
      return;
    }
    res.set('Cache-Control', 'no-store').json(frame);
  });
  const demo = io.of('/sandbox') as import('socket.io').Namespace;
  app.post('/api/demo/respond', express.json({ limit: '1kb' }), (req, res) => {
    if (req.headers.origin && !origins.includes(req.headers.origin)) {
      res.sendStatus(403);
      return;
    }
    const current = frame as import('@hive/shared').DemoFrame | null;
    const { id, action } = req.body ?? {};
    if (
      !presenter ||
      !id ||
      ![current, current?.other].some((v) => v?.warning?.id === id) ||
      !['ack', 'selfAck', 'safe'].includes(action)
    ) {
      res.sendStatus(409);
      return;
    }
    demo.to(presenter).emit('response', { id, action });
    res.sendStatus(202);
  });
  demo.on('connection', (socket) => {
    if (!origins.includes(socket.handshake.headers.origin ?? '')) {
      socket.disconnect();
      return;
    }
    if (presenter) {
      socket.emit('occupied');
      return;
    }
    presenter = socket.id;
    socket.on('frame', (data: unknown) => {
      function valid(input: unknown) {
        const v = input as import('@hive/shared').DemoFrame;
        return (
          v &&
          [v.person, v.peer, v.origin, v.destination, v.status, v.elapsed].every(
            (s) => typeof s === 'string' && s.length <= 400,
          ) &&
          Number.isFinite(v.progress) &&
          Array.isArray(v.points) &&
          v.points.length <= 150 &&
          v.points.every((p) => p && Number.isFinite(p.latitude) && Number.isFinite(p.longitude)) &&
          Array.isArray(v.path) &&
          v.path.length <= 3002 &&
          v.path.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
        );
      }
      if (
        valid(data) &&
        valid((data as import('@hive/shared').DemoFrame).other) &&
        JSON.stringify(data).length < 400000
      )
        frame = data;
    });
    socket.on('disconnect', () => {
      frame = null;
      presenter = '';
    });
  });
}

const invalidTokenCodes = new Set([
  'auth/argument-error',
  'auth/invalid-argument',
  'auth/id-token-expired',
  'auth/id-token-revoked',
  'auth/user-disabled',
  'auth/user-not-found',
  'auth/invalid-id-token',
]);

async function authenticate(token: unknown, requireVerifiedEmail = false) {
  if (typeof token !== 'string' || token.length === 0) return null;

  let uid: string;
  let email = '';
  try {
    const claims = await auth.verifyIdToken(token, requireVerifiedEmail);
    uid = claims.uid;
    if (requireVerifiedEmail) {
      if (!claims.email_verified || !claims.email) return null;
      email = claims.email.trim().toLowerCase();
    }
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code && invalidTokenCodes.has(code)) return null;
    throw error;
  }

  const user = await database.user.upsert({
    where: { firebaseUid: uid },
    create: { firebaseUid: uid },
    update: { firebaseUid: uid },
    select: { id: true },
  });
  return { user, email };
}

app.get('/api/health', async (_request, response) => {
  try {
    await database.$queryRaw`SELECT 1`;
    response.json({ status: 'ok', database: 'connected' } satisfies HealthResponse);
  } catch {
    response.status(503).json({
      status: 'unavailable',
      database: 'unreachable',
    } satisfies HealthResponse);
  }
});

app.get('/api/me', async (request, response) => {
  response.set('Cache-Control', 'no-store');
  const token = /^Bearer ([^\s]+)$/i.exec(request.get('authorization') ?? '')?.[1];
  try {
    const session = await authenticate(token);
    if (!session) {
      response
        .status(401)
        .set('WWW-Authenticate', 'Bearer')
        .json({ error: 'authentication_required' } satisfies ApiError);
      return;
    }
    response.json(session.user);
  } catch {
    response.status(503).json({ error: 'authentication_unavailable' } satisfies ApiError);
  }
});

const notify: Notify = (users) => {
  // Never put coordinates in a room or replay buffer. Clients recheck access on every read.
  if (users.length) io.to(users.map((id) => 'user:' + id)).emit('tracking:changed');
};
app.use(
  '/api/circle',
  circleRouter(database, (token) => authenticate(token, true), notify),
);
app.use('/map', express.static(fileURLToPath(new URL('../map/', import.meta.url))));
app.use(
  '/map/leaflet',
  express.static(fileURLToPath(new URL('../node_modules/leaflet/dist/', import.meta.url))),
);
let ticking = false;
const cleanup = setInterval(async () => {
  if (ticking) return;
  ticking = true;
  try {
    await deadlines(database, notify);
  } catch {
    console.error('Safety deadline check failed. Retrying.');
  } finally {
    ticking = false;
  }
}, 1500);
cleanup.unref();

app.use((_request, response) => {
  response.status(404).json({ error: 'not_found' } satisfies ApiError);
});

io.use(async (socket, next) => {
  try {
    const session = await authenticate(socket.handshake.auth.token);
    if (!session) {
      next(new Error('authentication_required'));
      return;
    }
    socket.data.user = session.user;
    next();
  } catch {
    next(new Error('authentication_unavailable'));
  }
});

io.on('connection', (socket) => {
  socket.join('user:' + socket.data.user.id);
  socket.emit('session:ready', socket.data.user);
  socket.on('session:identify', (acknowledge) => {
    if (typeof acknowledge === 'function') acknowledge(socket.data.user);
  });
});

server.listen(port, host, () => console.log(`HIVE API listening on ${host}:${port}`));

async function shutdown() {
  clearInterval(cleanup);
  await io.close();
  await Promise.all([database.$disconnect(), deleteApp(firebase)]);
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
