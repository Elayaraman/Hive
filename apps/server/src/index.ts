import { createServer } from 'node:http';
import cors from 'cors';
import express from 'express';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { Server } from 'socket.io';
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

const invalidTokenCodes = new Set([
  'auth/argument-error',
  'auth/invalid-argument',
  'auth/id-token-expired',
  'auth/invalid-id-token',
]);

async function authenticate(token: unknown): Promise<AuthenticatedUser | null> {
  if (typeof token !== 'string' || token.length === 0) return null;

  let uid: string;
  try {
    ({ uid } = await auth.verifyIdToken(token));
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code && invalidTokenCodes.has(code)) return null;
    throw error;
  }

  return database.user.upsert({
    where: { firebaseUid: uid },
    create: { firebaseUid: uid },
    update: { firebaseUid: uid },
    select: { id: true },
  });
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
    const user = await authenticate(token);
    if (!user) {
      response.status(401).set('WWW-Authenticate', 'Bearer')
        .json({ error: 'authentication_required' } satisfies ApiError);
      return;
    }
    response.json(user);
  } catch {
    response.status(503).json({ error: 'authentication_unavailable' } satisfies ApiError);
  }
});

app.use((_request, response) => {
  response.status(404).json({ error: 'not_found' } satisfies ApiError);
});

io.use(async (socket, next) => {
  try {
    const user = await authenticate(socket.handshake.auth.token);
    if (!user) {
      next(new Error('authentication_required'));
      return;
    }
    socket.data.user = user;
    next();
  } catch {
    next(new Error('authentication_unavailable'));
  }
});

io.on('connection', (socket) => {
  socket.emit('session:ready', socket.data.user);
  socket.on('session:identify', (acknowledge) => {
    if (typeof acknowledge === 'function') acknowledge(socket.data.user);
  });
});

server.listen(port, host, () => console.log(`HIVE API listening on ${host}:${port}`));

async function shutdown() {
  await io.close();
  await Promise.all([database.$disconnect(), deleteApp(firebase)]);
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
