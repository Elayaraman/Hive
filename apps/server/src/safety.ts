import { Router } from 'express';
import type { Prisma } from '@hive/database';
import type { LocationPing, TimelineEvent } from '@hive/shared';
import { id, liveScope, RequestError, type Database } from './access.js';
import { checkPin, open, pinHash, seal } from './security.js';
import { pushAlert } from './push.js';

type Tx = Prisma.TransactionClient;
export type Notify = (users: string[]) => void;
export const context = {
  viewers: true,
  points: { orderBy: { capturedAt: 'desc' }, take: 1 },
} as const;
export type Session = Prisma.LiveSessionGetPayload<{ include: typeof context }>;

export function event(events: Prisma.JsonValue, text: string, acknowledgedBy?: string) {
  return [
    ...(events as TimelineEvent[]).slice(-199),
    {
      at: new Date().toISOString(),
      text,
      ...(acknowledgedBy ? { acknowledgedBy } : {}),
    },
  ];
}

// Every change to a traveller's safety state serializes with the deadline worker.
export function locked<T>(db: Database, ownerId: string, task: (tx: Tx) => Promise<T>) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ownerId}))`;
    return task(tx);
  });
}

export async function publish(db: Database, notify: Notify, invitations: string[], push = false) {
  const contacts = await db.invitation.findMany({
    where: { id: { in: invitations }, ...liveScope(new Date()) },
    select: { memberId: true },
  });
  const users = contacts.flatMap((c) => (c.memberId ? [c.memberId] : []));
  notify(users);
  if (push) void pushAlert(db, users).catch(() => console.error('Push service unavailable.'));
}

export async function raise(
  tx: Tx,
  hiveId: string,
  session: Session | null,
  cause: string,
  warningUntil?: Date,
) {
  const selected = session?.viewers.map((v) => v.invitationId) ?? [];
  const contacts = await tx.invitation.findMany({
    where: {
      hiveId,
      memberId: { not: null },
      ...liveScope(new Date()),
      AND: [{ OR: [{ id: { in: selected } }, { emergency: true, journeyId: null }] }],
    },
    select: { id: true },
  });
  const viewers = contacts.map((c) => c.id);
  const last = session?.points[0];
  const snapshot =
    last && session
      ? seal(
          {
            point: open<LocationPing>(last.payload, session.id),
            battery: session.battery,
          },
          hiveId,
        )
      : null;
  const previous = await tx.incident.findFirst({
    where: { hiveId, sessionId: session?.id ?? null, cause, resolvedAt: null },
  });
  if (previous) return previous.viewers;
  await tx.incident.create({
    data: {
      cause,
      viewers,
      hiveId,
      sessionId: session?.id,
      confirmedAt: session?.confirmedAt,
      snapshot,
      warningUntil,
      events: event(session?.events ?? [], cause),
    },
  });
  return viewers;
}

export function safetyRoutes(db: Database, notify: Notify): Router {
  const router = Router();
  router.put('/pins', async (req, res) => {
    const ownerId = res.locals.session.user.id;
    const { pin, safe, duress } = req.body ?? {};
    if (safe === duress) throw new RequestError('Choose two different PINs.');
    const [safeHash, duressHash] = await Promise.all([pinHash(safe), pinHash(duress)]);
    const result = await locked(db, ownerId, async (tx) => {
      const hive = await tx.hive.findUniqueOrThrow({ where: { ownerId } });
      if (await tx.securityConfig.findUnique({ where: { userId: ownerId } })) {
        const mode = await checkPin(tx, ownerId, pin);
        if (!mode) return null;
        if (mode === 'duress') {
          const live = await tx.liveSession.findUnique({ where: { hiveId: hive.id }, include: context });
          return raise(tx, hive.id, live, 'Duress');
        }
      }
      await tx.securityConfig.upsert({
        where: { userId: ownerId },
        create: { userId: ownerId, safeHash, duressHash },
        update: { safeHash, duressHash },
      });
      return [];
    });
    if (!result) throw new RequestError('Incorrect PIN.', 403);
    if (result.length) await publish(db, notify, result, true);
    res.sendStatus(204);
  });

  router.post('/confirm', async (req, res) => {
    const { pin, action, sessionId } = req.body ?? {};
    if (!['check', 'stop', 'arrival', 'reset'].includes(action)) throw new RequestError('Choose an action.');
    const ownerId = res.locals.session.user.id;
    const result = await locked(db, ownerId, async (tx) => {
      const hive = await tx.hive.findUniqueOrThrow({ where: { ownerId } });
      const live = await tx.liveSession.findUnique({ where: { hiveId: hive.id }, include: context });
      if ((live?.id ?? null) !== sessionId)
        throw new RequestError('The session changed. Refresh and retry.', 409);
      const mode = await checkPin(tx, ownerId, pin);
      if (!mode) return null;
      const now = new Date();
      const viewers = live?.viewers.map((v) => v.invitationId) ?? [];
      const alerts = await tx.incident.findMany({ where: { hiveId: hive.id, resolvedAt: null } });
      if (mode === 'duress') viewers.push(...(await raise(tx, hive.id, live, 'Duress')));
      for (const alert of alerts) {
        if (mode === 'duress' && alert.cause === 'Duress') continue;
        viewers.push(...alert.viewers);
        await tx.incident.update({
          where: { id: alert.id },
          data: {
            resolvedAt: now,
            warningUntil: null,
            events: event(
              alert.events,
              mode === 'safe' ? 'Traveller confirmed safety' : 'Replaced by urgent alert',
            ),
          },
        });
      }
      if (live && action === 'check') {
        await tx.liveSession.update({
          where: { id: live.id },
          data: {
            confirmedAt: now,
            reason: null,
            warned: false,
            dueAt: live.interval ? new Date(now.getTime() + live.interval * 60000) : null,
            events: event(live.events, 'Check-in recorded'),
          },
        });
      } else if (live) {
        // Keep a brief receipt without GPS history when access is closed early.
        const label = action === 'arrival' ? 'Arrival confirmed' : 'Sharing ended';
        await tx.incident.create({
          data: {
            hiveId: hive.id,
            viewers: live.viewers.map((v) => v.invitationId),
            cause: label,
            resolvedAt: now,
            events: event(live.events, label),
            confirmedAt: now,
          },
        });
        await tx.liveSession.delete({ where: { id: live.id } });
      }
      if (action === 'reset') await tx.quickShare.deleteMany({ where: { senderId: ownerId } });
      // Reset ends the current session and clears local sign-in. PINs remain protected.
      return { viewers, urgent: mode === 'duress' };
    });
    if (!result) throw new RequestError('Incorrect PIN.', 403);
    await publish(db, notify, result.viewers, result.urgent);
    res.sendStatus(204);
  });

  router.post('/incidents/:id/ack', async (req, res) => {
    const memberId = res.locals.session.user.id;
    const incidentId = id(req.params.id);
    const owner = await db.incident.findUniqueOrThrow({
      where: { id: incidentId },
      select: { hive: { select: { ownerId: true } } },
    });
    const viewers = await locked(db, owner.hive.ownerId, async (tx) => {
      const alert = await tx.incident.findUniqueOrThrow({ where: { id: incidentId, resolvedAt: null } });
      if (memberId === owner.hive.ownerId && ['Off route', 'Unexpected stop'].includes(alert.cause)) {
        if (!(alert.events as TimelineEvent[]).some((e) => e.acknowledgedBy === 'traveller'))
          await tx.incident.update({
            where: { id: incidentId },
            data: { events: event(alert.events, 'Traveller acknowledged warning', 'traveller') },
          });
        return alert.viewers;
      }
      const viewer = await tx.invitation.findFirstOrThrow({
        where: { memberId, id: { in: alert.viewers }, ...liveScope(new Date()) },
        include: { member: true },
      });
      if (!(alert.events as TimelineEvent[]).some((e) => e.acknowledgedBy === viewer.id)) {
        await tx.incident.update({
          where: { id: incidentId },
          data: {
            events: event(alert.events, `${viewer.member?.name} acknowledged`, viewer.id),
          },
        });
      }
      return alert.viewers;
    });
    notify([owner.hive.ownerId]);
    await publish(db, notify, viewers);
    res.sendStatus(204);
  });
  return router;
}

export async function deadlines(db: Database, notify: Notify) {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - 30000);
  const due = await db.hive.findMany({
    where: {
      OR: [
        { incidents: { some: { warningUntil: { lte: now }, resolvedAt: null } } },
        {
          live: {
            OR: [
              { endsAt: { lte: now } },
              { journey: { endsAt: { lte: now } } },
              { dueAt: { lte: now }, reason: null },
              { dueAt: { lte: new Date(now.getTime() - 60000) }, warned: false },
              {
                stale: false,
                startedAt: { lt: staleBefore },
                OR: [{ heartbeatAt: null }, { heartbeatAt: { lt: staleBefore } }],
              },
            ],
          },
        },
      ],
    },
    select: { id: true, ownerId: true },
  });
  for (const hive of due) {
    const changes = await locked(db, hive.ownerId, async (tx) => {
      const urgent: string[] = [];
      const live = await tx.liveSession.findUnique({
        where: { hiveId: hive.id },
        include: { ...context, journey: true },
      });
      if (live) {
        const expired = live.endsAt <= now || (live.journey && live.journey.endsAt <= now);
        if (!live.stale && (live.heartbeatAt ?? live.startedAt) < staleBefore) {
          live.stale = true;
          live.events = event(live.events, 'Device connection stale');
        }
        const cutoff = live.journey && live.journey.endsAt < live.endsAt ? live.journey.endsAt : live.endsAt;
        if (live.dueAt && live.dueAt < cutoff && live.dueAt <= now) {
          if (!live.reason) {
            live.reason = 'Check-in due';
            live.events = event(live.events, live.reason);
          }
          if (!live.warned && now.getTime() >= live.dueAt.getTime() + 60000) {
            live.warned = true;
            urgent.push(
              ...(await raise(tx, hive.id, live, 'Missed check-in', new Date(live.dueAt.getTime() + 180000))),
            );
          }
        }
        // Expiry stops collection immediately. Keep an already-due deadline until its warning is recorded.
        const pending = live.dueAt && live.dueAt < cutoff && !live.warned;
        if (expired && !pending) await tx.liveSession.delete({ where: { id: live.id } });
        else
          await tx.liveSession.update({
            where: { id: live.id },
            data: {
              reason: live.reason,
              events: live.events as TimelineEvent[],
              stale: live.stale,
              warned: live.warned,
            },
          });
      }
      const alerts = await tx.incident.findMany({
        where: { hiveId: hive.id, warningUntil: { lte: now }, resolvedAt: null },
      });
      for (const alert of alerts) {
        await tx.incident.update({
          where: { id: alert.id },
          data: {
            warningUntil: null,
            events: event(alert.events, 'Escalated after 3 minutes without confirmation'),
          },
        });
        urgent.push(...alert.viewers);
      }
      return { urgent, viewers: live?.viewers.map((v) => v.invitationId) ?? [] };
    });
    await publish(db, notify, changes.urgent, true);
    await publish(db, notify, changes.viewers);
  }
  await db.joinRequest.deleteMany({ where: { endsAt: { lte: now } } });
  await db.quickShare.deleteMany({ where: { endsAt: { lte: now } } });
  await db.incident.deleteMany({ where: { resolvedAt: { lt: new Date(now.getTime() - 86400000) } } });
}
