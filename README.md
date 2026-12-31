# CampusMart

A student marketplace for the IIT Roorkee pilot. This first milestone implements the responsive welcome screen, passwordless Firebase email authentication, student self-registration, community agreement, student profiles and session management. Listings, chat, payment and admin screens are not implemented.

## Start locally

Use Node 24, npm, Java 21 and the Firebase CLI. No live Firebase account is needed. Run these commands from the repository root.

```sh
npm ci
cp .env.example .env
cp apps/web/.env.example apps/web/.env.local
npm run emulators
```

In two additional terminals at the repository root run `npm run api` and `npm run dev`. Open http://localhost:3000 using the hostname localhost. Request a link for **aditi@campus.test**, open the link printed in the emulator terminal, then enter the same email. No email is sent externally. Use fresh emulator data for repeat tests.

## Layout

- apps/web contains Next.js, Tailwind tokens, Manrope and Inter, the CampusMart SVGs and the campus illustration.
- services/api handles Firebase Admin verification, profile consent and opaque sessions. services/worker reserves the boundary for scheduled work.
- packages/contracts defines strict input types. packages/domain contains eligibility and session checks.
- infra contains default-deny rules, proposed indexes and local ports. All Firestore access is server-side.
- docs contains the architecture proposal, screen inventory, target schema and pending acceptance scenarios. These describe the roadmap, not the current implementation.

## Verify

Run `npm run check`, `npm test` and `npm run build`. For the local browser test, install Python Playwright with Chromium. Start fresh emulators, the API and the built site with `npm start`, then run `python tests/flow.py`. CHROME_BIN may select an installed Chromium binary.

## Before live access

Use separate CampusMart staging and production Firebase projects. Never reuse another app's credentials. Configure Firebase email-link sign-in and approved web domains, enable Firestore, review the rules and use restricted workload identity for the API. Configure App Check with reCAPTCHA Enterprise for the web app. Validate email delivery and abuse protections on real staging accounts. Set CM_MODE=live only on the API with a real project ID, web API key, approved exact IIT Roorkee student email domain and semester cutoff. Keep API settings private. Use same-site HTTPS hosts for WEB_ORIGIN and NEXT_PUBLIC_API. Set the web Firebase and App Check variables from that project's web app and rebuild.

Students register themselves without an invitation list. Configure STUDENT_DOMAIN only after confirming the exact eligible domain. Do not open enrollment to a shared staff or alumni domain. The server cooldown covers this app's link endpoint only. Configure provider quotas and abuse protection separately. Firebase mailbox verification alone is not evidence of enrollment. Review privacy, eligibility for minors, support contacts and agreement copy before inviting real students. No production project, mail delivery, IAM, scheduled cleanup or institutional approval is included.

## Firebase project

The Firebase CLI alias `campusmart` in `infra/.firebaserc` points to `campusmart-e130f`. From the repository root, check the registered web apps with `firebase apps:list WEB --project campusmart --config infra/firebase.json` after signing in. This alias does not grant access or deploy rules. Local tests still explicitly target `demo-campusmart`.

Register the web app in the CampusMart project and use its SDK configuration for the production web environment. Keep credentials and server settings out of Git. Activate email-link authentication, Firestore and App Check and deploy the session API before enabling registration.
