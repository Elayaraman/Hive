HIVE — Final PRD
Product: Live location sharing with an automated safety net.
Platform: Android-first mobile application.
Target users: Women travelling alone, regular commuters and one-time travellers in unfamiliar cities.
1. Trusted HIVE
Create private circles of trusted contacts.
Invite temporary contacts for one-time journeys.
Secure, expiring invitations with recipient verification.
No public groups or stranger matching.
2. Instant SOS
One-tap emergency activation without an active journey.
Hardware shortcut and shake-based activation, where supported.
Instant location sharing with emergency contacts.
Push notifications, SMS fallback and automated alert calls.
Optional 10-second emergency audio capture.
3. Live Journey
Set destination, transport mode, route and ETA.
Share live location, speed, battery and journey progress.
Compare transport alternatives and replan during disruptions.
Route deviation detection.
Unexpected stop detection.
Destination geofencing and arrival confirmation.
4. Safety Net
Activate independently or alongside a journey.
Configurable periodic check-ins.
Server-side timers that survive device disconnection.
Adaptive check-in frequency.
Automatic escalation on missed responses.
Trigger
Action
Check-in due
Silent vibration and notification
Unanswered after 60 sec
Warn trusted contacts
Unanswered after 3 min
Escalate as unresolved safety alert
Manual SOS
Immediate escalation

5. Dual PIN
Safe PIN: Confirm safety, cancel alerts or end journeys.
Duress PIN: Display an apparent cancellation while silently escalating the alert.
Biometric authentication support.
PIN-protected safety configuration.
Notify contacts about premature journey termination, subject to the traveller's safety and privacy settings.
6. Anti-Tamper & Reset Protection
PIN-protected in-app reset and safety-session cancellation.
Background location tracking through Android foreground services.
GPS and battery heartbeat every 10 seconds, where supported.
Detect prolonged connectivity loss.
Preserve last known location and journey history server-side.
Keep server-side safety deadlines active after shutdown, uninstall or reset.
Limitation: Blocking OS-level factory resets, shutdowns and uninstallation requires privileged device-management capabilities. Normal Android apps cannot guarantee this.
Android Developers+1
7. Emergency Response
Central dashboard for trusted contacts.
Last known location, timestamp and movement history.
Last successful safety confirmation.
Emergency incident timeline.
Nearby police station discovery.
One-tap 112 calling.
Secure, shareable emergency information packet.
8. Privacy & Security
Explicit consent for tracking.
Session-based location sharing.
Encrypted communication and storage.
Contact blocking and access revocation.
Automatic sharing expiry.
Configurable data retention.
9. AI Capabilities
Route deviation and movement anomaly analysis.
Context-aware check-in recommendations.
Alternative journey suggestions.
Incident timeline summarization.
AI must not independently declare an emergency or override safety timers.
10. Core feature priorities
Feature
Priority
Trusted HIVE
P0
One-time travellers
P0
Instant SOS
P0
Live location sharing
P0
Periodic check-ins
P0
Route deviation detection
P0
Dual PIN
P0
Anti-tamper and signal-loss protection
P0
Automatic escalation
P0
Incident reconstruction
P0
Journey planning and replanning
P0
Hardware SOS triggers
P1
Offline SMS
P1
Automated calls
P1
Ambient audio recording
P1

P0: Mandatory product features.
P1: Additional capabilities requiring native Android integration and testing. For the hackathon, clearly label any simulated features.
HIVE — Connected until you're home.
Track. Detect. Verify. Alert. Respond.


## Phase 1 local development

Use Node.js 22.13 or newer and pnpm 11.25.0. The local PostgreSQL setup uses Docker Compose. The Android development build requires Android Studio, the Android SDK and an emulator or connected device.

```sh
pnpm install --frozen-lockfile
cp .env.example .env
pnpm db:up
pnpm db:generate
pnpm db:migrate
```

Start the Firebase Auth emulator, API and dashboard in separate terminals.

```sh
pnpm dlx firebase-tools emulators:start --only auth --project demo-hive
pnpm dev:server
pnpm dev:dashboard
```

The dashboard at http://localhost:5173 shows the API and database connection status. To install the Android development build, run `pnpm android`. Use `pnpm dev:mobile` to restart Metro for an installed development build.

### API and Socket.IO

- `GET /api/health` reports PostgreSQL connectivity. It returns HTTP 503 when the database is unavailable.
- `GET /api/me` takes a Firebase ID token in the `Authorization: Bearer <token>` header. The first authenticated request creates a local user keyed by Firebase UID. Subsequent requests return the same internal user ID.
- Connect Socket.IO with `auth: { token: idToken }`. The server sends `session:ready` with the same user ID. The client can also request it with the `session:identify` acknowledgement. The contracts live in `packages/shared`.

To get a token from the local emulator, create a test account and use its returned `idToken` in the API call.

```sh
curl -sS 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key' \
  -H 'Content-Type: application/json' \
  -d '{"email":"tester@example.test","password":"local-test-password","returnSecureToken":true}'

curl -i http://127.0.0.1:3000/api/me -H 'Authorization: Bearer <idToken>'
```

For a real Firebase project, set `FIREBASE_PROJECT_ID` to that project's ID, unset `FIREBASE_AUTH_EMULATOR_HOST`, and supply an ID token obtained through Firebase sign-in. Set `DASHBOARD_ORIGINS` to the comma-separated browser origins you use. The API binds to loopback by default.

Run `pnpm typecheck` and `pnpm build` to check the workspace. Run `pnpm start:server` to start the compiled API.

## Phase 2 — Trusted Hive

Use the local services above and apply pending migrations with `pnpm db:migrate`. The Android emulator reaches the host API and Firebase Auth emulator through `10.0.2.2`. The browser uses loopback. If Android cannot reach Metro over Wi-Fi, run `adb reverse tcp:8081 tcp:8081` and open `http://127.0.0.1:8081` in the development client.

1. Create separate traveller and contact accounts on Android and the dashboard. For each account, open the Firebase emulator verification link from its terminal or `firebase-debug.log` on the host. Select **Check again** and save a profile.
2. On Android, name your private Hive and invite the contact by email. Choose their role and ongoing or journey access. One invitation or membership per recipient email can be active in your Hive.
3. On the dashboard, review the invitation and accept or decline. The invitation expires after 48 hours or when the journey ends, whichever comes first. Invitations appear only inside Hive.
4. Either person can remove the connection. Ending a journey closes every invitation and membership for that journey. The API checks access on each request. Open screens refresh every 15 seconds.

A journey here is a named access window of 1–72 hours. Emergency contacts can receive alerts when safety features are active. Optional phone numbers are self-reported. Browser sign-in survives reloads in the same tab. Android sign-in is in memory and may need to be repeated after restart.

For a real project, enable Firebase email/password sign-in and configure the server's Firebase Admin credentials for revocation checks. Set `VITE_FIREBASE_API_KEY` and `VITE_API_URL` on the dashboard and `EXPO_PUBLIC_FIREBASE_API_KEY` and `EXPO_PUBLIC_API_URL` on Android. Use an HTTPS API URL. Development clients without a key default to the local Auth emulator.

With the example local database, API and emulator running, run `node --env-file=.env.example --test apps/server/test/circle.test.mjs` to check authorization and expiry.

## Phases 3–8 — local journey and safety demo

Apply migrations and rebuild the Android development client with `pnpm android` after installing dependencies. The native location service lives in `apps/mobile/modules/tracker`. Web and Android use the same API-hosted map. Run `pnpm typecheck`, `pnpm build`, and `node --env-file=.env.example --test apps/server/test/*.test.mjs` against the local example services. The integration suite deletes its own randomly generated fixtures.

### Trying a journey

1. Set two different four-digit PINs in **Safety**. Accept an emergency contact in the dashboard. Choose **Enable alerts** in a browser that supports Web Push.
2. In the emulator, set a public starting point with `adb emu geo fix 77.60679 12.97553`. On Android, expand **Send → Safety trips & contact settings → Plan a journey**, search for Cubbon Park and compare walking, cycling and driving. **Share now** offers timed check-ins without a destination. Select recipients, duration and interval before granting precise location and notification permissions.
3. Move the emulator using its location controls. The notification opens Hive to check in or stop. Returning after a force-stop requires signing in and explicitly resuming GPS. Server deadlines continue while the app is closed. Replanning keeps outstanding check-ins.
4. Test **Send SOS** with fictional accounts only. SOS without a trip opens one hour of sharing with ongoing emergency contacts. Selected trip contacts and ongoing emergency contacts can receive alerts. The contact can acknowledge, inspect the timeline, open the phone dialler, search for police on Google Maps, or save an AES-GCM encrypted HTML report. The report key is shown separately. Exported copies have no automatic expiry.
5. Confirm safety, arrival, or early termination with the safe PIN. The duress PIN presents the same confirmation while opening an urgent alert visible to contacts. A later safe confirmation resolves it. **Reset session** ends sharing and clears local sign-in while keeping the profile and PINs. A contact can leave at any time. The traveller ends an active session with a PIN before removing a selected contact.
6. With location off, **Preview a sample journey** plays a labelled, accelerated public route in the development dashboard. It creates no alerts or location records.

### Scope and defaults

- This setup is for local review. Deployment requires owner sign-off. The emulator simulates account verification and GPS. The OS can suspend or terminate the foreground service.
- Android targets a GPS and battery update every 10 seconds when available. A 30-second gap marks a stale connection. A fresh heartbeat does not refresh the GPS timestamp. Missing GPS and missing connectivity are distinct from safety alerts.
- Route checks use accurate recent fixes. Defaults are over 200 m off route for 30 seconds, approximately stationary for 3 minutes, or within 100 m of the destination. Detours and long stops warn both sides immediately. Both may acknowledge. Only safety confirmation resolves the warning. Arrival needs the traveller's PIN. The periodic timer is optional. The server polls persisted deadlines every 1.5 seconds and catches up after restart. Missed timer warnings start at 60 seconds past due and escalation at 180 seconds. Acknowledgement records a response. Resolution requires the safe PIN.
- The API checks membership, scope and session expiry at read time. Socket.IO sends refresh signals. Periodic refresh provides a fallback. Live location history is removed at session end. An outstanding missed deadline may remain until its warning is recorded. Emergency snapshots keep the last 180 alert fixes. Open incidents persist until resolution, then expire in 24 hours. An expired or revoked membership loses access to reports.
- GPS, routes, motion state, incident locations and push subscriptions are encrypted in PostgreSQL. PINs use salted scrypt with server-held key material and a five-attempt cooldown. PostgreSQL still stores profiles, membership and event metadata in plaintext. The development API generates encryption and Web Push keys in the ignored `apps/server/.env.keys.json`. Keep this file with the database across restarts. Production configuration uses `HIVE_KEYS` with the same fields, HTTPS, and a valid `VAPID_SUBJECT`.
- Browser Web Push carries a generic prompt. Delivery depends on the browser and push service. Android uses a local foreground notification and vibration. SMS, automatic calls, hardware triggers, audio, biometric unlock and AI assistance are outside this local build. The call links open a dialler.
- The bundled streets cover central Bengaluru. Street maps load OpenStreetMap tiles for the area in view. Select Offline to use only the local extract. Place search sends the location and query to Photon. Route requests send both endpoints to FOSSGIS. Travel times exclude live traffic. These public services are intended here for low-volume development. Nearby police search opens Google Maps with the last position.

Map and sample route data © OpenStreetMap contributors, licensed under the Open Database License. [OpenStreetMap copyright](https://www.openstreetmap.org/copyright) · [FOSSGIS routing service](https://routing.openstreetmap.de/about.html) · [Photon](https://github.com/komoot/photon)

## Live sharing and simulation

See the [full-flow test plan](TEST_PLAN.md). Both clients have Send and Receive. Choose Create code to generate a reusable four-digit connection code for 15 minutes. Approve only known requests. Joining by code makes your name and email visible to other approved code members. Your profile is shared with the owner. Email invitations remain separate. The code grants no access to anyone’s location or safety PINs.

Share location sends one connected person your most recent 100 fixes until you stop or access ends. Each direction is independent. Keep the sending tab or app open for updates. If it closes, the last trail stays visible until access ends or you stop. Use GPS from this device explicitly takes over updates. Signing out from an active source ends that share. Switch to a protected Android trip for background tracking, route checks and escalation.

The [local sandbox](http://localhost:5173/sandbox.html) starts two independent simulations. Confirmed points and scene states are visible to local demo clients, including signed-out ones. A loopback-only relay on the demo Firebase project mirrors the selected places while the presenting tab stays connected. The simulator never writes real trips, calls, notifications or incidents. It supports separate acknowledgements on either client. Close the tab or choose Stop showing to restore normal maps. Default paths are illustrative. A selected destination triggers a walking route lookup with a labelled direct-line fallback. Google Maps directions open through [keyless Maps URLs](https://developers.google.com/maps/documentation/urls/guide) only when requested.
