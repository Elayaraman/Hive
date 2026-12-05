import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { id, liveScope, RequestError, type Database } from './access.js';
import { seal, open } from './security.js';
import type { Notify } from './safety.js';
import type { LocationPing } from '@hive/shared';

function active(now: Date) {
  return { OR: [{ endsAt: null }, { endsAt: { gt: now } }] };
}
function permitted(who: string, now: Date) {
  return {
    memberId: { not: null },
    AND: [liveScope(now), { OR: [{ memberId: who }, { hive: { ownerId: who } }] }],
  };
}
function point(input: LocationPing, key: string) {
  const { latitude, longitude, accuracy, capturedAt } = input ?? {};
  const age = Date.now() - Date.parse(capturedAt);
  if (
    !Number.isFinite(latitude) ||
    Math.abs(latitude) > 90 ||
    !Number.isFinite(longitude) ||
    Math.abs(longitude) > 180 ||
    !Number.isFinite(age) ||
    age < -2000 ||
    age > 30000 ||
    (accuracy !== null && (!Number.isFinite(accuracy) || accuracy < 0))
  )
    throw new RequestError('Wait for a recent location fix and retry.');
  return {
    capturedAt: new Date(capturedAt),
    payload: seal({ latitude, longitude, accuracy, capturedAt, speed: null }, key),
  };
}
function trail(payload: string, key: string) {
  const data = open<LocationPing | LocationPing[]>(payload, key);
  return Array.isArray(data) ? data : [data];
}
export async function quickList(db: Database, who: string) {
  const now = new Date();
  const shares = await db.quickShare.findMany({
    where: {
      AND: [active(now)],
      OR: [
        { peerId: null, invitation: permitted(who, now) },
        { peerId: { not: null }, OR: [{ invitation: { memberId: who } }, { peer: { memberId: who } }] },
      ],
    },
    include: {
      peer: { include: { member: { select: { name: true } } } },
      invitation: {
        include: {
          member: { select: { name: true } },
          hive: { include: { owner: { select: { name: true } } } },
        },
      },
    },
  });
  return shares.map(({ invitation: i, peer, id, senderId, endsAt, payload }) => {
    const points = trail(payload, id);
    return {
      id,
      endsAt,
      outgoing: senderId === who,
      invitationId: peer ? (senderId === who ? i.id + '/' + peer.id : peer.id + '/' + i.id) : i.id,
      name: peer
        ? senderId === who
          ? peer.member?.name
          : i.member?.name
        : i.memberId === who
          ? i.hive.owner.name
          : i.member?.name,
      email: peer ? (senderId === who ? peer.email : i.email) : i.memberId === who ? i.ownerEmail : i.email,
      point: points[0],
      points,
    };
  });
}
export function quickRoutes(db: Database, notify: Notify): Router {
  const router = Router();
  router.post('/', async (req, res) => {
    const who = res.locals.session.user.id,
      now = new Date();
    const [primary, secondary] = String(req.body?.invitationId).split('/');
    const i = await db.invitation.findFirst({
      where: { id: id(primary), ...permitted(who, now) },
      include: { journey: true, hive: true },
    });
    if (!i) throw new RequestError('Choose an accepted contact.', 403);
    const other =
      secondary && i.memberId === who && i.viaCode && !i.journeyId
        ? await db.invitation.findFirst({
            where: {
              id: id(secondary),
              viaCode: true,
              hiveId: i.hiveId,
              journeyId: null,
              memberId: { not: who },
            },
          })
        : null;
    if (secondary && !other?.memberId) throw new RequestError('Choose a connected Hive member.', 403);
    const peer = other?.memberId ?? (i.memberId === who ? i.hive.ownerId : i.memberId!);
    if (
      await db.liveSession.findFirst({
        where: {
          hive: { ownerId: who },
          endsAt: { gt: now },
          viewers: { some: { invitation: { memberId: peer, ...liveScope(now) } } },
        },
      })
    )
      throw new RequestError('This person is already following your trip.', 409);
    const key = randomUUID(),
      endsAt =
        req.body.lifetime === 'access'
          ? (i.journey?.endsAt ?? null)
          : new Date(Math.min(+now + 900000, i.journey?.endsAt.getTime() ?? Infinity));
    const data = point(req.body.point, key);
    await db.quickShare.deleteMany({ where: { senderId: who, endsAt: { lte: now } } });
    if (await db.quickShare.findUnique({ where: { senderId: who } }))
      throw new RequestError('Stop your current live share first.', 409);
    await db.quickShare.create({
      data: {
        id: key,
        senderId: who,
        invitationId: i.id,
        peerId: other?.id,
        endsAt,
        ...data,
        payload: seal(trail(data.payload, key), key),
      },
    });
    notify([who, peer]);
    res.status(201).json({ id: key, endsAt });
  });
  router
    .route('/:key')
    .all(async (req, res, next) => {
      const who = res.locals.session.user.id,
        now = new Date();
      const share = await db.quickShare.findFirst({
        where: { id: id(req.params.key), senderId: who, ...active(now), invitation: permitted(who, now) },
        include: { peer: true, invitation: { include: { hive: true } } },
      });
      if (!share) throw new RequestError('Live sharing ended.', 410);
      res.locals.share = share;
      res.locals.parties = [share.invitation.memberId, share.peer?.memberId ?? share.invitation.hive.ownerId];
      next();
    })
    .post(async (req, res) => {
      // Rotate the share ID when the sender explicitly changes devices.
      const key = randomUUID(),
        old = res.locals.share;
      const data = point(req.body?.point, key);
      const points = trail(old.payload, old.id);
      const payload = Array.isArray(open(old.payload, old.id))
        ? seal([...trail(data.payload, key), ...points].slice(0, 100), key)
        : data.payload;
      await db.quickShare.update({
        where: { id: old.id, ...active(new Date()) },
        data: { id: key, ...data, payload },
      });
      notify(res.locals.parties);
      res.json({ id: key });
    })
    .put(async (req, res) => {
      const key = id(req.params.key);
      const data = point(req.body?.point, key);
      const old = open<LocationPing | LocationPing[]>(res.locals.share.payload, key);
      // Existing location-only shares keep their original consent scope until expiry.
      if (Array.isArray(old)) data.payload = seal([...trail(data.payload, key), ...old].slice(0, 100), key);
      await db.quickShare.updateMany({
        where: { id: key, capturedAt: { lt: data.capturedAt }, ...active(new Date()) },
        data,
      });
      notify(res.locals.parties);
      res.sendStatus(204);
    })
    .delete(async (req, res) => {
      await db.quickShare.deleteMany({ where: { id: id(req.params.key) } });
      notify(res.locals.parties);
      res.sendStatus(204);
    });
  return router;
}
