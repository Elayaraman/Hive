import { createHash, randomBytes } from 'node:crypto';
import { Router, json } from 'express';
import type { SharingOptions, Incident, Route, LocationPing, TimelineEvent, UploadGrant } from '@hive/shared';
import { id, liveScope, RequestError, type Database } from './access.js';

import { context, event, locked, publish, raise, type Notify } from './safety.js';
import { movement, routePlan, type Motion } from './routes.js';
import { open, seal } from './security.js';

const hash = (secret: string) => createHash('sha256').update(secret).digest('hex');
function active(now: Date) {
  return { endsAt: { gt: now }, ...liveScope(now), viewers: { some: {} } };
}

export function activeShares(db: Database, memberId: string, now: Date) {
  return db.liveSession.findMany({
    where: {
      OR: [
        { hive: { ownerId: memberId } },
        { AND: [active(now), { viewers: { some: { invitation: { memberId } } } }] },
      ],
    },
    select: {
      id: true,
      hiveId: true,
      endsAt: true,
      heartbeatAt: true,
      battery: true,
      startedAt: true,
      dueAt: true,
      reason: true,
      plan: true,
      motion: true,
      confirmedAt: true,
      interval: true,
      events: true,
      journey: { select: { name: true } },
      hive: { select: { ownerId: true } },
      viewers: { select: { invitationId: true } },
      points: {
        select: { payload: true },
        orderBy: { capturedAt: 'desc' },
        take: 180,
      },
    },
  });
}

export function sharingRoutes(db: Database, notify: Notify): Router {
  const router = Router();
  router.post('/', async (req, res) => {
    const ownerId = res.locals.session.user.id;
    const { minutes, invitationIds, journeyId, plan, interval }: SharingOptions = req.body ?? {};
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) {
      throw new RequestError('Choose a sharing duration of 1 to 240 minutes.');
    }
    if (!Array.isArray(invitationIds) || !invitationIds.length || invitationIds.length > 50) {
      throw new RequestError('Select 1 to 50 accepted contacts.');
    }
    if (interval != null && (!Number.isInteger(interval) || interval < 1 || interval >= minutes)) {
      throw new RequestError('Check-in interval must be shorter than the session.');
    }
    const ids = [...new Set(invitationIds.map(id))];
    if (journeyId !== null) id(journeyId);

    const uploadToken = randomBytes(32).toString('hex');
    const session = await locked(db, ownerId, async (tx) => {
      const hive = await tx.hive.findUnique({ where: { ownerId } });
      if (!hive) throw new RequestError('Create a Hive first.');
      if (!(await tx.securityConfig.findUnique({ where: { userId: ownerId } })))
        throw new RequestError('Set your PINs first.');
      const now = new Date();
      let endsAt = new Date(now.getTime() + minutes * 60_000);
      if (journeyId) {
        const journey = await tx.journey.findFirst({
          where: { id: journeyId, hiveId: hive.id, endsAt: { gt: now } },
        });
        if (!journey) throw new RequestError('Journey unavailable.', 404);
        if (journey.endsAt < endsAt) endsAt = journey.endsAt;
      }
      const eligible = await tx.invitation.count({
        where: {
          hiveId: hive.id,
          id: { in: ids },
          memberId: { not: null },
          OR: [{ journeyId: null }, { journeyId }],
        },
      });
      if (eligible !== ids.length)
        throw new RequestError('Check your contacts and journey. Someone is ineligible.');
      const dueAt = interval ? new Date(now.getTime() + interval * 60000) : null;
      if (dueAt && dueAt >= endsAt)
        throw new RequestError('Choose a shorter check-in interval for this journey.');
      return tx.liveSession.create({
        data: {
          hiveId: hive.id,
          journeyId,
          uploadHash: hash(uploadToken),
          startedAt: now,
          endsAt,
          interval,
          dueAt,
          plan: plan ? seal(routePlan(plan), hive.id) : null,
          events: event([], 'Sharing started'),
          viewers: { create: ids.map((invitationId) => ({ invitationId })) },
        },
        select: { id: true, startedAt: true, endsAt: true },
      });
    });
    await publish(db, notify, ids);
    res.status(201).json({
      id: session.id,
      startedAt: session.startedAt.toISOString(),
      endsAt: session.endsAt.toISOString(),
      uploadToken,
    } satisfies UploadGrant);
  });

  router.put('/:id/route', async (req, res) => {
    const ownerId = res.locals.session.user.id;
    const viewers = await locked(db, ownerId, async (tx) => {
      const live = await tx.liveSession.findUniqueOrThrow({
        where: { id: id(req.params.id), hive: { ownerId }, ...active(new Date()) },
        include: context,
      });
      await tx.liveSession.update({
        where: { id: live.id },
        data: {
          plan: seal(routePlan(req.body), live.hiveId),
          motion: null,
          events: event(live.events, 'Route changed'),
        },
      });
      return live.viewers.map((v) => v.invitationId);
    });
    await publish(db, notify, viewers);
    res.sendStatus(204);
  });

  router.post('/:id/resume', async (req, res) => {
    const uploadToken = randomBytes(32).toString('hex');
    const session = await db.liveSession.update({
      where: { id: id(req.params.id), hive: { ownerId: res.locals.session.user.id }, ...active(new Date()) },
      data: { uploadHash: hash(uploadToken) },
      select: { id: true, endsAt: true },
    });
    res.json({ ...session, startedAt: new Date(), uploadToken });
  });

  router.post('/sos', async (_req, res) => {
    const ownerId = res.locals.session.user.id;
    const result = await locked(db, ownerId, async (tx) => {
      const hive = await tx.hive.findUniqueOrThrow({ where: { ownerId } });
      if (!(await tx.securityConfig.findUnique({ where: { userId: ownerId } })))
        throw new RequestError('Set your PINs first.');
      let live = await tx.liveSession.findUnique({ where: { hiveId: hive.id }, include: context });
      let grant = null;
      if (!live) {
        const contacts = await tx.invitation.findMany({
          where: { hiveId: hive.id, journeyId: null, emergency: true, memberId: { not: null } },
        });
        if (!contacts.length) throw new RequestError('An ongoing emergency contact is required.');
        const uploadToken = randomBytes(32).toString('hex');
        live = await tx.liveSession.create({
          data: {
            hiveId: hive.id,
            uploadHash: hash(uploadToken),
            endsAt: new Date(Date.now() + 3600000),
            viewers: { create: contacts.map((c) => ({ invitationId: c.id })) },
            events: event([], 'SOS sharing started'),
          },
          include: context,
        });
        grant = { id: live.id, startedAt: live.startedAt, endsAt: live.endsAt, uploadToken };
      }
      const viewers = await raise(tx, hive.id, live, 'SOS');
      if (!viewers.length) throw new RequestError('No eligible contacts. Open your emergency dialler.');
      return { viewers, grant };
    });
    await publish(db, notify, result.viewers, true);
    res.json(result.grant);
  });
  return router;
}

function numberIn(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new RequestError('Invalid sensor value.');
  }
  return value;
}

export function uploadRoutes(db: Database, notify: Notify): Router {
  const router = Router();
  router.use(json({ limit: '1kb' }));
  router.use(async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const secret = /^Bearer ([a-f0-9]{64})$/i.exec(req.get('authorization') ?? '')?.[1];
    if (!secret) throw new RequestError('Upload authorization required.', 401);
    const session = await db.liveSession.findUnique({
      where: { uploadHash: hash(secret), ...active(new Date()) },
      select: { id: true, startedAt: true, uploadHash: true, hive: { select: { ownerId: true } } },
    });
    if (!session) throw new RequestError('Sharing ended.', 410);
    res.locals.upload = session;
    next();
  });

  router.post('/', async (req, res) => {
    const { id: sessionId, startedAt, uploadHash, hive } = res.locals.upload;
    const now = new Date();
    const { battery, fix } = req.body ?? {};
    if (battery !== null && !Number.isInteger(battery)) throw new RequestError('Invalid battery level.');
    const level = battery === null ? null : numberIn(battery, 0, 100);
    const point: LocationPing | null =
      fix == null
        ? null
        : {
            capturedAt: new Date(numberIn(fix.time, startedAt.getTime(), now.getTime() + 2000)).toISOString(),
            latitude: numberIn(fix.latitude, -90, 90),
            longitude: numberIn(fix.longitude, -180, 180),
            speed: fix.speed == null ? null : numberIn(fix.speed, 0, 500),
            accuracy: fix.accuracy == null ? null : numberIn(fix.accuracy, 0, 100_000),
          };
    const result = await locked(db, hive.ownerId, async (tx) => {
      const live = await tx.liveSession.findUnique({
        where: { id: sessionId, uploadHash, ...active(new Date()) },
        include: context,
      });
      if (!live) throw new RequestError('Sharing ended.', 410);
      const viewers = live.viewers.map((v) => v.invitationId);
      const warnings: string[] = [];
      const latest = live.points[0]?.capturedAt.getTime() ?? 0;
      if (live.stale) live.events = event(live.events, 'Connection restored');
      if (point && Date.parse(point.capturedAt) > latest) {
        await tx.locationPing.create({
          data: { sessionId, capturedAt: point.capturedAt, payload: seal(point, sessionId) },
        });
        if (live.plan && now.getTime() - Date.parse(point.capturedAt) < 30000) {
          const update = movement(
            open<Route>(live.plan, live.hiveId),
            point,
            live.motion ? open<Motion>(live.motion, sessionId) : null,
          );
          if (update) live.motion = seal(update.state, sessionId);
          if (update?.reason) {
            live.events = event(live.events, update.reason);
            live.reason = update.reason;
            if (!live.dueAt || live.dueAt > now) live.dueAt = now;
            if (update.reason === 'Off route' || update.reason === 'Unexpected stop') {
              const prior = await tx.incident.findFirst({
                where: { sessionId, cause: update.reason, resolvedAt: null },
              });
              if (!prior) {
                warnings.push(
                  ...(await raise(
                    tx,
                    live.hiveId,
                    { ...live, points: [] },
                    update.reason,
                    new Date(+live.dueAt + 180000),
                  )),
                );
              }
              // The movement warning replaces the generic +60 second warning.
              live.warned = true;
            }
          }
        }
        const alerts = await tx.incident.findMany({
          where: { sessionId, resolvedAt: null },
          select: { id: true, viewers: true, snapshot: true },
        });
        for (const alert of alerts) {
          // Include the opening fix and subsequent movement only. Additional
          // emergency contacts are not granted the pre-alert journey trail.
          const previous = alert.snapshot ? open<Incident['snapshot']>(alert.snapshot, live.hiveId) : null;
          const trail = previous ? [previous.point, ...(previous.trail ?? [])].slice(0, 179) : [];
          await tx.incident.update({
            where: { id: alert.id },
            data: { snapshot: seal({ point, trail, battery: level }, live.hiveId) },
          });
          viewers.push(...alert.viewers);
        }
      }
      await tx.liveSession.update({
        where: { id: sessionId, uploadHash },
        data: {
          heartbeatAt: now,
          battery: level,
          stale: false,
          warned: live.warned,
          motion: live.motion,
          events: live.events as TimelineEvent[],
          dueAt: live.dueAt,
          reason: live.reason,
        },
      });
      return { viewers, warnings, dueAt: live.dueAt && live.dueAt < live.endsAt ? +live.dueAt : null };
    });
    await publish(db, notify, result.viewers);
    if (result.warnings.length) {
      notify([hive.ownerId]);
      await publish(db, notify, result.warnings, true);
    }
    res.json({ dueAt: result.dueAt });
  });
  return router;
}
