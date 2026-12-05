import { createCipheriv, createDecipheriv, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import webpush from 'web-push';
import type { Prisma } from '@hive/database';
import { RequestError } from './access.js';

function keys() {
  if (process.env.HIVE_KEYS) return JSON.parse(process.env.HIVE_KEYS);
  const file = new URL('../.env.keys.json', import.meta.url);
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT' || process.env.NODE_ENV === 'production') throw err;
    const generated = { encryption: randomBytes(32).toString('hex'), ...webpush.generateVAPIDKeys() };
    writeFileSync(file, JSON.stringify(generated), { mode: 0o600, flag: 'wx' });
    return generated;
  }
}
export const secrets = keys() as { encryption: string; publicKey: string; privateKey: string };
const key = Buffer.from(secrets.encryption, 'hex');
if (key.length !== 32) throw new Error('Invalid Hive encryption key');

export function seal(value: unknown, context: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(context));
  const data = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), data]).toString('base64');
}

export function open<T>(encoded: string, context: string): T {
  const raw = Buffer.from(encoded, 'base64');
  const cipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
  cipher.setAAD(Buffer.from(context));
  cipher.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()]).toString());
}

async function derive(pin: string, salt: string) {
  return (await promisify(scrypt)(pin + secrets.encryption, salt, 32)) as Buffer;
}
export async function pinHash(pin: unknown) {
  if (typeof pin !== 'string' || !/^\d{4}$/.test(pin))
    throw new RequestError('Use four digits for each PIN.');
  const salt = randomBytes(16).toString('hex');
  return salt + (await derive(pin, salt)).toString('hex');
}

export async function checkPin(tx: Prisma.TransactionClient, userId: string, pin: unknown) {
  const config = await tx.securityConfig.findUniqueOrThrow({ where: { userId } });
  if (config.lockedTo && config.lockedTo > new Date())
    throw new RequestError('Wait one minute before trying again.', 429);
  if (typeof pin !== 'string' || !/^(?:\d{4}|\d{6})$/.test(pin))
    throw new RequestError('Enter your four-digit PIN or your existing six-digit PIN.');
  async function matches(hash: string) {
    return timingSafeEqual(await derive(String(pin), hash.slice(0, 32)), Buffer.from(hash.slice(32), 'hex'));
  }
  const [safe, duress] = await Promise.all([matches(config.safeHash), matches(config.duressHash)]);
  const failures = safe || duress ? 0 : config.failures + 1;
  await tx.securityConfig.update({
    where: { userId },
    data: {
      failures: failures % 5,
      lockedTo: failures === 5 ? new Date(Date.now() + 60000) : null,
    },
  });
  // Return a failed attempt so the transaction commits the counter.
  return safe ? 'safe' : duress ? 'duress' : null;
}
