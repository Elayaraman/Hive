import type { Connection, Incident } from '@hive/shared';

function encode(bytes: Uint8Array) {
  return btoa(Array.from(bytes, (n) => String.fromCharCode(n)).join(''));
}

// The HTML contains only ciphertext, a nonce and a reader. Send the key separately.
export async function saveReport(person: Connection, incident: Incident) {
  const point = incident.snapshot?.point;
  const report = [
    'HIVE INCIDENT REPORT',
    incident.id,
    person.owner.name,
    person.ownerEmail,
    person.owner.phone ?? 'Phone unavailable',
    incident.cause,
    incident.resolvedAt ? 'Resolved at ' + incident.resolvedAt : 'Open at export',
    'Exported ' + new Date().toISOString(),
    'Last safety confirmation ' + (incident.confirmedAt ?? 'unknown'),
    point
      ? `Last GPS fix ${point.latitude}, ${point.longitude} · ±${point.accuracy ?? '?'} m · ${point.capturedAt}`
      : 'No GPS fix recorded',
    '',
    'PREVIOUS ALERT FIXES (UTC)',
    ...(incident.snapshot?.trail ?? []).map((p) => p.capturedAt + '   ' + p.latitude + ', ' + p.longitude),
    '',
    'TIMELINE (UTC)',
    ...incident.events.map((e) => e.at + '   ' + e.text),
  ].join('\n');
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce },
    key,
    new TextEncoder().encode(report),
  );
  const secret = encode(new Uint8Array(await crypto.subtle.exportKey('raw', key)));
  const html = `<!doctype html><html lang="en"><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'">
    <meta name="viewport" content="width=device-width"><title>Hive incident</title>
    <style>body{max-width:700px;margin:8vh auto;padding:16px;font:16px system-ui;color:#143138}input,button{padding:10px}pre{white-space:pre-wrap;line-height:1.7}</style>
    <h1>Hive incident</h1><label>Report key <input type="password" id="code"></label>
    <button id="unlock">Open report</button><pre id="text"></pre>
    <script>
      const bytes = s => Uint8Array.from(atob(s),c=>c.charCodeAt(0));
      unlock.onclick = async () => {
        try {
          const key = await crypto.subtle.importKey('raw',bytes(code.value.trim()),'AES-GCM',false,['decrypt']);
          const data = await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes('${encode(nonce)}')},key,bytes('${encode(new Uint8Array(encrypted))}'));
          text.textContent = new TextDecoder().decode(data);
          code.value = '';
        } catch { text.textContent = 'Unable to unlock. Check the key and open this file in a browser.'; }
      };
    </script></html>`;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  link.download = 'Hive-incident.html';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  return secret;
}
