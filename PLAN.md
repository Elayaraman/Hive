# **HIVE — Development Plan**

**Approach:** Android-first application + web-based trusted contact dashboard + centralized backend.

Build a modular monolith. No microservices, no unnecessary infrastructure.

## **1. Tech stack**

| Layer                   | Technology                            |
| ----------------------- | ------------------------------------- |
| Mobile application      | React Native + Expo Development Build |
| Contact dashboard       | React + Vite + Tailwind               |
| Backend                 | Node.js + Express + TypeScript        |
| Database                | PostgreSQL + Prisma                   |
| Real-time communication | Socket.IO                             |
| Maps & routing          | Google Maps Platform                  |
| Push notifications      | Firebase Cloud Messaging              |
| Background tracking     | Android foreground service            |
| Authentication          | Firebase Auth                         |
| Safety scheduler        | Persistent database-backed jobs       |
| AI                      | Gemini API — journey assistance       |

Use an Expo development build rather than Expo Go because several mandatory features require native Android capabilities.

## **2. System architecture**

**Traveller App**

React NativeGPS · SOS · PIN · Check-ins

**Contact Dashboard**

ReactLive map · Alerts · Timeline

**API + WebSocket Server**

Express · TypeScript · Socket.IO

**Journey Engine**

Routes · ETA · Geofencing

**Safety Engine**

Timers · Escalation · PIN

**Tracking Engine**

GPS · Heartbeat · Deviation

**HIVE Engine**

Contacts · Invitations · Consent

**Notification Engine**

Push · SMS · Alerts

**Incident Engine**

Timeline · Emergency report

**PostgreSQL**

Persistent state · Location history · Safety deadlines

## **3. Repository structure**

```
hive/
├── apps/
│   ├── mobile/
│   ├── dashboard/
│   └── server/
├── packages/
│   ├── shared/
│   ├── database/
│   └── safety-engine/
├── infra/
│   └── docker/
├── pnpm-workspace.yaml
└── package.json
```

## **4. Development phases**

**Development tracker**

Phases 1–7 implemented for the local Android and browser demo. Phase 8 local scenario tests completed. Deployment awaits owner sign-off. See README for tested integrations and limitations.

**Phase 1 — Foundation**

30 min

Initialize monorepo

Configure database and authentication

Configure REST API and Socket.IO

Define shared types

**Phase 2 — Trusted HIVE**

45 min

User profile and emergency contacts

Create private HIVE

Temporary journey invitation

Contact authorization and revocation

**Phase 3 — Live tracking**

60 min

GPS permission and location collection

Android foreground tracking

Real-time location broadcast

Location history and heartbeat

Contact dashboard map

**Phase 4 — Journey engine**

45 min

Destination and route selection

Transport options and ETA

Route deviation detection

Unexpected stop detection

Destination geofencing and replanning

**Phase 5 — Safety engine**

60 min

Configurable check-in timer

Persistent server-side deadlines

Missed check-in escalation

Instant SOS

Connectivity-loss detection

**Phase 6 — Dual PIN & anti-tamper**

45 min

Safe PIN and duress PIN

PIN-protected in-app reset

Silent duress escalation

Session recovery after app restart

Preserve active deadlines after disconnection

**Phase 7 — Emergency response**

45 min

Push notification integration

Contact alert acknowledgement

Incident timeline

Emergency information packet

Traveller and 112 calling actions

**Phase 8 — Testing & deployment**

60 min

Normal journey test

Route deviation test

Missed check-in test

Duress PIN test

Device disconnection test

Deploy and prepare demo

Total estimated schedule: 6 hours 30 minutes with parallel development and experienced developers. Full native reliability testing is outside this estimate.

## **5. Database entities**

| Entity         | Purpose                           |
| -------------- | --------------------------------- |
| User           | Profile and authentication        |
| Hive           | Trusted circle                    |
| HiveMember     | Membership and permissions        |
| Invitation     | Temporary sharing access          |
| Journey        | Route, destination and ETA        |
| LocationPing   | GPS, accuracy, battery, timestamp |
| SafetySession  | Active safety configuration       |
| CheckIn        | Safety confirmation history       |
| Alert          | SOS and missed check-in events    |
| IncidentEvent  | Chronological event history       |
| SecurityConfig | Hashed safe and duress PINs       |

## **6. Safety engine state machine**

Arrival ends the session. Connectivity loss is recorded separately as unknown status, not proof of danger. An alert requires a resolution or authorized termination.

## **7. Route deviation logic**

Use deterministic algorithms, not an LLM.

| Event               | Proposed initial threshold   | Action                       |
| ------------------- | ---------------------------- | ---------------------------- |
| Route deviation     | 200 m for 30 sec             | Request check-in             |
| Unexpected stop     | 3 min outside expected stops | Request check-in             |
| Missing heartbeat   | 30 sec                       | Mark connection stale        |
| Destination reached | Within 100 m                 | Request arrival confirmation |
| Duress PIN          | Immediate                    | Silent emergency alert       |
| Manual SOS          | Immediate                    | Emergency alert              |

Thresholds are configurable starting assumptions, not validated safety thresholds. Account for GPS accuracy and legitimate route changes.

## **8. Team allocation**

Assuming four developers:

**Developer 1**

Mobile application

GPS, journey UI, PIN, SOS, check-ins.

**Developer 2**

Backend

Database, authentication, HIVE, APIs, WebSockets.

**Developer 3**

Safety engine

Timers, deviation detection, heartbeat, notifications.

**Developer 4**

Dashboard & integration

Live map, alerts, incident history, deployment.

## **9. Demo sequence**

| Step | Demonstration                                            |
| ---- | -------------------------------------------------------- |
| 1    | Create journey and invite trusted contact                |
| 2    | Compare transport options and activate tracking          |
| 3    | Show live movement on contact dashboard                  |
| 4    | Simulate route deviation and request check-in            |
| 5    | Confirm safety using Safe PIN                            |
| 6    | Enter Duress PIN and demonstrate silent escalation       |
| 7    | Disconnect traveller's device                            |
| 8    | Server detects stale location and missed deadline        |
| 9    | Contact receives emergency timeline and response actions |
| 10   | Resolve incident and demonstrate normal arrival          |

## **10. Implementation boundaries**

**Build for real:** Live tracking, route deviation, dual PIN, safety timers, contact sharing, alert generation, incident history and in-app reset protection.

**Simulate if necessary:** Hardware triggers, offline SMS, automated calls and transport disruptions.

**Do not claim:** Guaranteed background tracking, blocking Android factory resets or shutdowns, or automatic police dispatch.

**Start with the database schema and shared event contracts.** That allows all four developers to work independently without blocking each other.
