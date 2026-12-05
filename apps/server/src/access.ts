import type { createDatabase } from '@hive/database';
import type { AuthenticatedUser } from '@hive/shared';

export type Database = ReturnType<typeof createDatabase>;
export type Identity = { user: AuthenticatedUser; email: string };

export class RequestError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export function id(value: unknown) {
  if (typeof value !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)) {
    throw new RequestError('Invalid identifier.');
  }
  return value;
}

export function liveScope(now: Date) {
  return { OR: [{ journeyId: null }, { journey: { endsAt: { gt: now } } }] };
}
