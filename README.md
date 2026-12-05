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
