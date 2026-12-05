import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import sample from '../packages/shared/src/sample.json' with { type: 'json' };

const [scene, serial, dry] = process.argv.slice(2);
const path = sample.path;
const scenes = {
  start: [path[0]],
  walk: path.slice(0, 10),
  detour: Array(7).fill([path[6][0] - 0.004, path[6][1]]),
  stop: Array(22).fill(path[6]),
  arrival: [path.at(-1)],
};
if (!Object.hasOwn(scenes, scene) || !/^emulator-\d+$/.test(serial) || (dry && dry !== '--dry-run')) {
  console.error('Usage: node scripts/demo-gps.mjs start|walk|detour|stop|arrival emulator-5554 [--dry-run]');
  process.exit(1);
}
const bin = (process.env.ANDROID_HOME || homedir() + '/Library/Android/sdk') + '/platform-tools/adb';
function adb(...args) {
  return execFileSync(existsSync(bin) ? bin : 'adb', ['-s', serial, ...args], {
    encoding: 'utf8',
    timeout: 8000,
  }).trim();
}
if (
  !dry &&
  adb('shell', 'getprop', 'ro.boot.qemu') !== '1' &&
  adb('shell', 'getprop', 'ro.kernel.qemu') !== '1'
)
  throw Error('Select an Android emulator.');
console.log(dry ? 'Preview only.' : 'All apps on this emulator will see these fixes. Ctrl+C stops updates.');
for (const [i, [lat, lon]] of scenes[scene].entries()) {
  if (i && !dry) await sleep(10000);
  console.log(i * 10 + 's', lat, lon);
  if (!dry && !adb('emu', 'geo', 'fix', String(lon), String(lat), '0', '8', '0').includes('OK'))
    throw Error('Fix rejected.');
}
