import { requireOptionalNativeModule } from 'expo';
import { PermissionsAndroid, Platform } from 'react-native';
import type { Coordinate, UploadGrant } from '@hive/shared';
import { createClient } from '@hive/shared/client';

const key = process.env.EXPO_PUBLIC_FIREBASE_API_KEY;
export const client = createClient(
  process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:3000',
  key,
  __DEV__ && !key ? 'http://10.0.2.2:9099' : undefined,
);

export const tracker = requireOptionalNativeModule<{
  current(): string | null;
  start(id: string, url: string, token: string, started: number, ends: number): Promise<void>;
  locate(): Promise<Coordinate>;
  stop(id: string): void;
}>('HiveTracker');

export async function locationPermission(sharing: boolean) {
  if (!tracker) throw new Error('Install the updated Hive Android build to use location.');
  const p = PermissionsAndroid.PERMISSIONS;
  const result = await PermissionsAndroid.requestMultiple([p.ACCESS_COARSE_LOCATION, p.ACCESS_FINE_LOCATION]);
  if (result[p.ACCESS_FINE_LOCATION] !== 'granted')
    throw new Error('Allow precise location in Android settings to share GPS.');
  if (sharing && Number(Platform.Version) >= 33) await PermissionsAndroid.request(p.POST_NOTIFICATIONS);
}

export async function startGPS(grant: UploadGrant) {
  await tracker!.start(
    grant.id,
    client.apiUrl + '/api/circle/upload',
    grant.uploadToken,
    Date.parse(grant.startedAt),
    Date.parse(grant.endsAt),
  );
}
