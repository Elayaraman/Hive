import { randomInt } from 'node:crypto';
import { Router } from 'express';
import { id, RequestError, type Database, type Identity } from './access.js';
import type { Notify } from './safety.js';

export async function codeInfo(db: Database, who: string) {
  const now = new Date();
  const [hive, requests, memberships] = await Promise.all([
    db.hive.findFirst({
      where: { ownerId: who, codeUntil: { gt: now } },
      select: { joinCode: true, codeUntil: true },
    }),
    db.joinRequest.findMany({
      where: { endsAt: { gt: now }, OR: [{ userId: who }, { hive: { ownerId: who } }] },
      include: { hive: { select: { name: true } }, user: { select: { name: true } } },
    }),
    db.invitation.findMany({
      where: { memberId: who, viaCode: true, journeyId: null },
      select: {
        id: true,
        hive: {
          select: {
            invitations: {
              where: { viaCode: true, journeyId: null, memberId: { not: who } },
              select: { id: true, email: true, member: { select: { name: true } } },
            },
          },
        },
      },
    }),
  ]);
  return {
    code: hive?.joinCode,
    until: hive?.codeUntil,
    requests: requests.map((r) => ({
      id: r.id,
      mine: r.userId === who,
      hive: r.hive.name,
      name: r.user.name,
      email: r.email,
    })),
    peers: memberships.flatMap((i) =>
      i.hive.invitations
        .filter((p) => p.member)
        .map((p) => ({ id: i.id + '/' + p.id, email: p.email, name: p.member!.name })),
    ),
  };
}

export function codes(db: Database, notify: Notify): Router {
  const router = Router();
  const attempts = new Map<string, { expires: number; count: number }>();
  router.post('/', async (_req, res) => {
    const { user }: Identity = res.locals.session;
    const profile = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!profile.name) throw new RequestError('Set your profile first.');
    const now = new Date();
    await db.hive.updateMany({
      where: { codeUntil: { lte: now } },
      data: { joinCode: null, codeUntil: null },
    });
    for (let i = 0; i < 10; i++) {
      const data = {
        joinCode: String(randomInt(10000)).padStart(4, '0'),
        codeUntil: new Date(+now + 900000),
      };
      try {
        await db.hive.upsert({
          where: { ownerId: user.id },
          create: { ownerId: user.id, name: profile.name + "'s Hive", ...data },
          update: data,
        });
        res.sendStatus(204);
        return;
      } catch (e) {
        if ((e as { code?: string }).code !== 'P2002') throw e;
      }
    }
    throw new RequestError('No code available. Retry shortly.');
  });
  router.post('/join', async (req, res) => {
    const { user, email }: Identity = res.locals.session;
    const now = new Date();
    for (const [id, record] of attempts) if (record.expires <= +now) attempts.delete(id);
    const record = attempts.get(user.id) ?? { expires: +now + 60000, count: 0 };
    attempts.set(user.id, record);
    if (++record.count > 5) throw new RequestError('Wait a minute before trying again.', 429);
    const code = req.body?.code;
    if (typeof code !== 'string' || !/^\d{4}$/.test(code))
      throw new RequestError('Enter a four-digit Hive code.');
    const hive = await db.hive.findFirst({
      where: { joinCode: code, codeUntil: { gt: now }, ownerId: { not: user.id } },
    });
    if (!hive) throw new RequestError('Check the code or ask for a new one.');
    const profile = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!profile.name) throw new RequestError('Set your profile first.');
    const relation = await db.invitation.findUnique({
      where: { hiveId_email: { hiveId: hive.id, email } },
      include: { journey: true },
    });
    if (
      relation &&
      (!relation.journey || relation.journey.endsAt > now) &&
      (relation.memberId || relation.acceptBy > now)
    )
      throw new RequestError('Already connected or invited. Check Receive.');
    const pair = { hiveId: hive.id, userId: user.id },
      data = { email, endsAt: new Date(+now + 900000) };
    await db.joinRequest.upsert({
      where: { hiveId_userId: pair },
      create: { ...pair, ...data },
      update: data,
    });
    notify([hive.ownerId]);
    res.sendStatus(204);
  });
  router.post('/:id/accept', async (req, res) => {
    const { user, email }: Identity = res.locals.session;
    const now = new Date();
    const member = await db.$transaction(async (tx) => {
      const r = await tx.joinRequest.delete({
        where: { id: id(req.params.id), hive: { ownerId: user.id }, endsAt: { gt: now } },
      });
      await tx.invitation.deleteMany({
        where: {
          hiveId: r.hiveId,
          email: r.email,
          OR: [{ memberId: null, acceptBy: { lte: now } }, { journey: { endsAt: { lte: now } } }],
        },
      });
      await tx.invitation.create({
        data: {
          hiveId: r.hiveId,
          email: r.email,
          ownerEmail: email,
          memberId: r.userId,
          emergency: false,
          viaCode: true,
          acceptBy: now,
        },
      });
      return r.userId;
    });
    notify([member]);
    res.sendStatus(204);
  });
  router.delete('/:id', async (req, res) => {
    const who = res.locals.session.user.id;
    await db.joinRequest.delete({
      where: { id: id(req.params.id), OR: [{ userId: who }, { hive: { ownerId: who } }] },
    });
    res.sendStatus(204);
  });
  return router;
}
