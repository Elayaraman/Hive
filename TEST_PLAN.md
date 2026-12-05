# Hive local test plan

Use the [sandbox](http://localhost:5173/sandbox.html) for a presentation. Use the [dashboard](http://localhost:5173/) and Android development build for the end-to-end checks. Record pass, fail or untested against each row, with the device, time and any unexpected behaviour. Use fictional accounts, public map points and test recipients. Never place an emergency call during a test.

## Two-minute demo

1. Open the sandbox. It shows automatically in local Hive clients while the presenting tab stays connected. Only one tab presents at a time. If another is presenting, stop it there and select **Show in Hive** here.
2. Select **Asha Rao → Change start**. Search for a landmark or tap the streets, adjust the pin and confirm. Set **Choose destination** the same way. No external app should open. Current location is optional. Confirmed points are visible to local demo clients, including signed-out ones. Use public places on a shared screen.
3. Watch both people move automatically, then pause Asha. Switch to **Mira Shah**, set a different pair of places and advance 30 seconds. Return to Asha. Her route, trail, time and check-in state should be unchanged. Resetting one person leaves the other alone. The street route uses an accelerated demo clock. If routing fails, the simulator labels the direct line as a demo.
4. Open Android and the dashboard. Select Asha on one and Mira on the other. Both screens should show streets and their selected person’s start, destination, marker and progress. Switching a viewer does not switch the other viewer. The demo replaces ordinary maps. Real safety controls and incidents stay separate.
5. Choose **Mira Shah → Off route**. Both apps must show the warning even with Asha’s map selected. Acknowledge as each person, then select **Jump to escalation → Safe PIN**. Acknowledgement keeps the alert open. Safety confirmation clears it. Try **Long stop**, **Signal loss → Reconnect**, **Missed check-in**, **Duress PIN**, **SOS**, then **Arrival → Confirm arrival**. Use the default sample if a very short custom route triggers arrival first.
6. Select **Stop showing** or close the presenting tab. Both demo maps disappear. No real trip, invitation, GPS record, notification or safety deadline should have changed. Sandbox buttons simulate PIN outcomes without reading the account’s PIN.

## Local setup

Follow the local setup in [README](README.md). Check that the API, local PostgreSQL, Firebase Auth emulator, dashboard and Metro are running. Use the Android development build with the native tracker. Expo Go cannot run it. The browser needs location permission on localhost. For tests outside the sandbox, use a browser geolocation override with public coordinates. Stop presenting before testing actual GPS.

Use two verified local accounts, A and B, and a third unrelated account C for access checks. Separate browser tabs support distinct sign-ins. New protected trips need two different four-digit personal PINs. A generated Hive code connects people and does not confirm safety.

## Full flow

| Check | Action | Expected result |
|---|---|---|
| 1. Services | Open the dashboard and check the API health indicator. Create A on Android and B in Chrome. Open each local verification link and choose Check again. Save a name and optionally a fictional phone number. | Unverified users cannot enter the circle. Repeated sign-in returns the same profile. |
| 2. Reload | Sign A and B into separate Chrome tabs. Refresh both. Sign out in one and refresh again. | Both initially retain their own account. Explicit sign-out clears only that tab. Restarting Android may require sign-in. |
| 3. Connect | In Send, A selects Create code. B selects Join with code and enters the four digits. Try a wrong code, decline a request, then retry and approve the recognised email. Repeat with another consenting test member. | One code works for several people for 15 minutes. Requests need owner approval. Members connected by code can find one another. GPS is off until shared. A new code replaces the old one. |
| 4. Email access | Invite B by email instead on a fresh pair. Try the wrong account, decline, invite again and accept. Try an expired journey and duplicate invitation. | Only the verified recipient can accept. Access is scoped to the invitation. No GPS appears on acceptance. |
| 5. Instant share | A taps Share location. Deny location first, then allow and retry. B opens Receive and taps Share location. | No PIN or second invitation. Each explicitly shares with the named person. While sharing with that person, both screens show Already sharing. An existing protected trip counts too. |
| 6. Paths | Move A and B to different public points. Compare Receive on desktop and Android. Try Latest, Fit trip and Offline. Keep both clients open. | The other person is blue and your path is green. Fresh fixes extend separate trails about every 10 seconds. A point outside Bengaluru has street detail online. Missing updates become Last known after 30 seconds. |
| 7. Stop and revoke | Stop A’s live share, leave B’s running, then disconnect or let the access window expire. Check C. | A’s path disappears. B’s continues until stopped, expired or disconnected. A code owner cannot see a private share between two other members. Ongoing shares outlast the connection code. Reopen and choose Use GPS from this device to resume updates. |
| 8. Safety setup | Expand Safety trips & contact settings. On Android open Safety → Safety PINs. Try equal codes, invalid lengths and a mismatched confirmation. Save distinct four-digit PINs. | Invalid codes fail. Changing existing PINs requires the current PIN. Previously saved six-digit PINs remain valid until changed. Five incorrect attempts trigger a one-minute cooldown. |
| 9. Plan | In Android choose Plan a journey. Search nearby, then try a distant destination, a dropped pin and a failed lookup. Select each available mode. Open Directions in Google Maps only if desired. | One option per available mode. Long durations use hours. On route failure retain the destination and offer retry, Google directions or sharing without a route. A failed replan preserves the trip. Google directions may differ from Hive’s route. |
| 10. Consent | Choose a contact, duration and interval. Review emergency recipients. Start sharing. Compare selected, unselected and unrelated accounts. Background Android and return. | Only selected contacts see live GPS, battery, progress, ETA and check-in time. The Android foreground notification appears if allowed. Replanning retains any outstanding deadline. |
| 11. Movement | Run the emulator scenes below with the saved walk and periodic timer off. Check in after each prompt. | More than 200 m off route for 30 seconds or stationary for 3 minutes warns both sides immediately. Both can acknowledge, and the safe PIN resolves the warning. Inaccurate fixes and gaps do not build a false sustained deviation. Arrival within 100 m prompts for a PIN. |
| 12. Missed check | Start a fresh trip with a one-minute interval. Ignore the prompt, acknowledge the warning as B, then use A’s safe PIN. | Due at one minute, warning 60 seconds past due, urgent 180 seconds past due. Acknowledgement is recorded once. Safe confirmation resolves the incident and restarts the interval. |
| 13. Connection loss | Force-stop only the test Android build. Wait 30 seconds. Reopen, sign in and select Resume GPS on this device. | Stale device and stale GPS are distinguishable. The server keeps deadlines. The old upload token stops working. Recovery produces new fixes. |
| 14. Duress and SOS | With fictional emergency contacts only, try duress check-in and resolve with the safe PIN. Test SOS during a trip and with no active trip. | Duress presents a normal confirmation to the traveller and an urgent incident to eligible contacts. SOS without a trip starts one hour of sharing with ongoing emergency contacts. No automatic emergency call. |
| 15. Response | B opens the alert, acknowledges it and reviews Timeline & report. Save an encrypted report and try a wrong key, then the displayed key. Test browser alerts only on the test device. | Report opens only with the right key. Alert recipients see incident fixes. Push or tab notifications are separate from the in-app alert. No location in push text. |
| 16. Finish | Confirm arrival, stop early, expire a short journey and test Reset session on separate runs. Revoke access. | Live fixes stop. Wrong PIN cannot end a protected trip. Reset clears sign-in and keeps profile and PINs. Revoked contacts cannot retrieve history. Resolved incident records expire after 24 hours. |

## Android GPS without travelling

Use a dedicated emulator and its actual serial from `adb devices`. These commands change GPS for every app on that emulator. Append `--dry-run` to print a scene without moving it. Ctrl+C stops updates and leaves the last position in place.

```sh
node scripts/demo-gps.mjs start emulator-5554
```

Choose **Send → Safety trips & contact settings → Plan a journey → Use saved demo walk**. This optional fixture starts at MG Road Metro near Cubbon Park. It works without online search. Set the periodic timer to Off for movement tests. Run the following individually and check in between scenes.

```sh
node scripts/demo-gps.mjs walk emulator-5554
node scripts/demo-gps.mjs detour emulator-5554
node scripts/demo-gps.mjs stop emulator-5554
node scripts/demo-gps.mjs arrival emulator-5554
```

## Automated checks and cleanup

Run against the example loopback services only, with pending local migrations applied.

```sh
pnpm typecheck
pnpm build
node --env-file=.env.example --test apps/server/test/*.test.mjs
git diff --check
```

The tests create and remove their own accounts. Stop manual shares, resolve fictional incidents, turn off test notifications, sign out and delete exported reports and keys. Exported files have no automatic expiry. Check physical-device background behaviour, delivery of push notifications and unreliable networks separately before release. Deployment is on hold pending owner sign-off.
