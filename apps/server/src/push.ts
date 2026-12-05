import { createHash } from 'node:crypto';
import { Router } from 'express';
import webpush from 'web-push';
import { RequestError, type Database } from './access.js';
import { open, seal, secrets } from './security.js';

webpush.setVapidDetails(
  process.env.VAPID_SUBJECT || 'mailto:demo@example.org',
  secrets.publicKey,
  secrets.privateKey,
);

export function pushRoutes(db: Database): Router {
  const router = Router();
  router.get('/', (_req, res) => {
    res.json({ publicKey: secrets.publicKey });
  });
  router.put('/', async (req, res) => {
    const { endpoint, keys } = req.body ?? {};
    if (
      typeof endpoint !== 'string' ||
      !/^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com)\//.test(
        endpoint,
      ) ||
      !keys?.auth ||
      !keys?.p256dh
    )
      throw new RequestError('Unsupported browser push service.');
    const key = createHash('sha256').update(endpoint).digest('hex');
    const data = { userId: res.locals.session.user.id, payload: seal({ endpoint, keys }, key) };
    await db.pushDevice.upsert({ where: { key }, create: { key, ...data }, update: data });
    res.sendStatus(204);
  });
  router.delete('/', async (req, res) => {
    const key = createHash('sha256').update(String(req.body?.endpoint)).digest('hex');
    await db.pushDevice.deleteMany({ where: { userId: res.locals.session.user.id, key } });
    res.sendStatus(204);
  });
  return router;
}

export async function pushAlert(db: Database, users: string[]) {
  const devices = await db.pushDevice.findMany({ where: { userId: { in: users } } });
  await Promise.all(
    devices.map(async (device) => {
      try {
        await webpush.sendNotification(open(device.payload, device.key), 'Open Hive to review an alert.', {
          TTL: 180,
          urgency: 'high',
          timeout: 8000,
        });
      } catch (error) {
        if ([404, 410].includes((error as { statusCode: number }).statusCode)) {
          await db.pushDevice.deleteMany({ where: { key: device.key, payload: device.payload } });
        } else console.error('Browser push delivery failed.');
      }
    }),
  );
}
