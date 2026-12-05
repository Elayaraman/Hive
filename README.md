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

