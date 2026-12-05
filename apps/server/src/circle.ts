import { Router, json, type ErrorRequestHandler } from 'express';
import type { InvitationInput } from '@hive/shared';
import { id, liveScope, RequestError, type Database, type Identity } from './access.js';
import { activeShares, sharingRoutes, uploadRoutes } from './tracking.js';

import { locked, safetyRoutes, type Notify } from './safety.js';
import { pushRoutes } from './push.js';
import { routePlanner, type Motion } from './routes.js';
import { codeInfo, codes } from './codes.js';
import { quickList, quickRoutes } from './quick.js';
import { open } from './security.js';

function field(value: unknown, label: string, max = 60) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.trim().length > max ||
    /[\p{Cc}\p{Cs}]/u.test(value)
  ) {
    throw new RequestError(`Enter a valid ${label} (up to ${max} characters).`);
  }
  return value.trim();
}

const profileFields = { name: true, phone: true } as const;
const journeyFields = { id: true, name: true, endsAt: true } as const;
const invitationFields = {
  id: true,
  email: true,
  emergency: true,
  acceptBy: true,
  journey: { select: journeyFields },
} as const;

function pending(email: string, now: Date) {
  return { email, memberId: null, acceptBy: { gt: now }, ...liveScope(now) };
}

async function readCircle(db: Database, { user, email }: Identity) {
  const now = new Date();
  const [owner, connections, sessions, alerts] = await db.$transaction(
    [
      db.user.findUniqueOrThrow({
        where: { id: user.id },
        select: {
          ...profileFields,
          security: { select: { userId: true } },
          hive: {
            select: {
              name: true,
              journeys: { where: { endsAt: { gt: now } }, select: journeyFields },
              invitations: {
                where: {
                  AND: [liveScope(now), { OR: [{ memberId: { not: null } }, { acceptBy: { gt: now } }] }],
                },
                orderBy: { createdAt: 'desc' },
                select: { ...invitationFields, member: { select: profileFields } },
              },
            },
          },
        },
      }),
      db.invitation.findMany({
        where: {
          hive: { ownerId: { not: user.id } },
          OR: [pending(email, now), { memberId: user.id, ...liveScope(now) }],
        },
        orderBy: { createdAt: 'desc' },
        select: {
          ...invitationFields,
          memberId: true,
          ownerEmail: true,
          hive: { select: { name: true, owner: { select: profileFields } } },
        },
      }),
      activeShares(db, user.id, now),
      db.incident.findMany({
        where: {
          hive: {
            OR: [{ ownerId: user.id }, { invitations: { some: { memberId: user.id, ...liveScope(now) } } }],
          },
          OR: [{ resolvedAt: null }, { resolvedAt: { gt: new Date(+now - 86400000) } }],
        },
        include: { hive: { select: { ownerId: true } } },
        orderBy: { createdAt: 'desc' },
      }),
    ],
    { isolationLevel: 'RepeatableRead' },
  );

  const { hive, security, ...profile } = owner;
  const sharing = sessions.find((session) => session.hive.ownerId === user.id);
  function summary(session: (typeof sessions)[number]) {
    const { hive, hiveId, viewers, points, journey, plan, motion, ...details } = session;
    return {
      ...details,
      journeyName: journey?.name ?? null,
      plan: plan && open(plan, hiveId),
      points: points.map((p) => open(p.payload, session.id)),
      progress: motion ? open<Motion>(motion, session.id).progress : undefined,
    };
  }
  function incident(alert: (typeof alerts)[number]) {
    const { hive, hiveId, viewers, sessionId, snapshot, ...details } = alert;
    return { ...details, snapshot: snapshot && open(snapshot, hiveId) };
  }
  const visible = new Map(
    sessions
      .filter((live) => live !== sharing)
      .flatMap((session) => {
        const data = summary(session);
        return session.viewers.map((v) => [v.invitationId, data] as const);
      }),
  );
  return {
    serverTime: now,
    links: await codeInfo(db, user.id),
    quick: await quickList(db, user.id),
    pinsSet: !!security,
    incidents: alerts
      .filter((a) => a.hive.ownerId === user.id && !a.resolvedAt && a.cause !== 'Duress')
      .map(incident),
    sharing: sharing
      ? { ...summary(sharing), invitationIds: sharing.viewers.map((v) => v.invitationId) }
      : null,
    profile,
    hive,
    connections: connections.map(({ hive, memberId, ...invitation }) => ({
      ...invitation,
      incidents: memberId ? alerts.filter((a) => a.viewers.includes(invitation.id)).map(incident) : [],
      live: memberId ? (visible.get(invitation.id) ?? null) : null,
      accepted: memberId !== null,
      hiveName: hive.name,
      owner: { name: hive.owner.name, phone: memberId ? hive.owner.phone : null },
    })),
  };
}

async function invite(db: Database, identity: Identity, input: InvitationInput) {
  const email = field(input.email, 'contact email', 254).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email === identity.email) {
    throw new RequestError('Enter another person’s email address.');
  }
  if (typeof input.emergency !== 'boolean' || (input.journey !== null && typeof input.journey !== 'object')) {
    throw new RequestError('Choose a contact role and access period.');
  }

  await db.$transaction(async (tx) => {
    const hive = await tx.hive.findUnique({ where: { ownerId: identity.user.id } });
    if (!hive) throw new RequestError('Create a private Hive first.');
    const now = new Date();
    const hour = 3_600_000;
    const deadline = new Date(now.getTime() + 48 * hour);
    let journey = null;
    if (input.journey) {
      if ('id' in input.journey) {
        journey = await tx.journey.findFirst({
          where: { id: id(input.journey.id), hiveId: hive.id, endsAt: { gt: now } },
        });
        if (!journey) throw new RequestError('Journey unavailable.', 404);
      } else {
        const { hours, name } = input.journey;
        if (!Number.isInteger(hours) || hours < 1 || hours > 72) {
          throw new RequestError('Choose a duration from 1 to 72 hours.');
        }
        journey = await tx.journey.create({
          data: {
            hiveId: hive.id,
            name: field(name, 'journey name'),
            endsAt: new Date(now.getTime() + hours * hour),
          },
        });
      }
    }

    await tx.invitation.deleteMany({
      where: {
        hiveId: hive.id,
        email,
        OR: [{ memberId: null, acceptBy: { lte: now } }, { journey: { endsAt: { lte: now } } }],
      },
    });
    await tx.invitation.create({
      data: {
        hiveId: hive.id,
        email,
        ownerEmail: identity.email,
        emergency: input.emergency,
        journeyId: journey?.id,
        acceptBy: journey && journey.endsAt < deadline ? journey.endsAt : deadline,
      },
    });
  });
}

export function circleRouter(
  db: Database,
  authenticate: (token?: string) => Promise<Identity | null>,
  notify: Notify,
): Router {
  const router = Router();
  router.use('/upload', uploadRoutes(db, notify));
  router.use(async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const token = /^Bearer ([^\s]+)$/i.exec(req.get('authorization') ?? '')?.[1];
    const session = await authenticate(token);
    if (!session) throw new RequestError('Sign in with a verified email address.', 401);
    res.locals.session = session;
    next();
  });
  router.use(json({ limit: '256kb' }));
  router.use('/safety', safetyRoutes(db, notify));
  router.use('/push', pushRoutes(db));
  router.use('/planner', routePlanner());

  router.use('/codes', codes(db, notify));
  router.use('/quick', quickRoutes(db, notify));
  router.use('/sharing', sharingRoutes(db, notify));

  router.get('/', async (_req, res) => {
    const circle = await readCircle(db, res.locals.session);
    res.json(circle);
  });

  router.put('/profile', async (req, res) => {
    const name = field(req.body?.name, 'name');
    const number = req.body?.phone;
    const phone =
      number == null || number === '' ? null : field(number, 'phone number', 32).replace(/[ ()-]/g, '');
    if (phone !== null && !/^\+[1-9]\d{6,14}$/.test(phone)) {
      throw new RequestError('Include the country code, for example +91 followed by your number.');
    }
    await db.user.update({ where: { id: res.locals.session.user.id }, data: { name, phone } });
    res.sendStatus(204);
  });

  router.put('/hive', async (req, res) => {
    const ownerId = res.locals.session.user.id;
    const name = field(req.body?.name, 'Hive name');
    const owner = await db.user.findUniqueOrThrow({ where: { id: ownerId } });
    if (!owner.name) throw new RequestError('Save your profile first.');
    await db.hive.upsert({ where: { ownerId }, create: { name, ownerId }, update: { name } });
    res.sendStatus(204);
  });

  router.post('/invitations', async (req, res) => {
    await invite(db, res.locals.session, req.body ?? {});
    res.sendStatus(204);
  });

  router.post('/invitations/:id/accept', async (req, res) => {
    const { user, email }: Identity = res.locals.session;
    const profile = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!profile.name) throw new RequestError('Save your profile before accepting.');
    const result = await db.invitation.updateMany({
      where: { id: id(req.params.id), hive: { ownerId: { not: user.id } }, ...pending(email, new Date()) },
      data: { memberId: user.id },
    });
    if (!result.count) throw new RequestError('This invitation is no longer available.', 404);
    res.sendStatus(204);
  });

  router.delete('/invitations/:id', async (req, res) => {
    const { user, email }: Identity = res.locals.session;
    const invitationId = id(req.params.id);
    const result = await locked(db, user.id, async (tx) => {
      const live = await tx.liveSession.findFirst({
        where: {
          hive: { ownerId: user.id },
          viewers: { some: { invitationId } },
        },
      });
      if (live) throw new RequestError('End sharing with your PIN before removing a selected contact.');
      return tx.invitation.delete({
        select: { memberId: true, hiveId: true },
        where: {
          id: id(req.params.id),
          OR: [{ hive: { ownerId: user.id } }, { memberId: user.id }, pending(email, new Date())],
        },
      });
    });
    if (result.memberId) notify([result.memberId]);
    res.sendStatus(204);
  });

  router.delete('/journeys/:id', async (req, res) => {
    const result = await locked(db, res.locals.session.user.id, async (tx) => {
      if (
        await tx.liveSession.findFirst({
          where: {
            hive: { ownerId: res.locals.session.user.id },
            journeyId: id(req.params.id),
          },
        })
      )
        throw new RequestError('End sharing with your PIN before ending journey access.');
      await tx.quickShare.deleteMany({
        where: {
          invitation: { journeyId: id(req.params.id), hive: { ownerId: res.locals.session.user.id } },
        },
      });
      return tx.journey.updateMany({
        where: {
          id: id(req.params.id),
          hive: { ownerId: res.locals.session.user.id },
          endsAt: { gt: new Date() },
        },
        data: { endsAt: new Date() },
      });
    });
    if (!result.count) throw new RequestError('Journey unavailable.', 404);
    res.sendStatus(204);
  });

  const handleError: ErrorRequestHandler = (error, req, res, _next) => {
    if (error instanceof RequestError) res.status(error.status).json({ error: error.message });
    else if (error.code === 'P2025')
      res.status(404).json({ error: 'This connection is no longer available.' });
    else if (error.code === 'P2002' && req.path.startsWith('/sharing'))
      res.status(409).json({ error: 'Already sharing. Stop the current session first.' });
    else if (error.code === 'P2002')
      res.status(409).json({
        error: 'This contact already has an invitation or access. Revoke it before inviting again.',
      });
    else if (error.status === 400 || error.status === 413)
      res.status(error.status).json({ error: 'Invalid request.' });
    else res.status(503).json({ error: 'Hive is unavailable. Try again.' });
  };
  router.use(handleError);
  return router;
}
