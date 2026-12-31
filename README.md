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

Use separate CampusMart staging and production Firebase projects. Never reuse another app's credentials. Configure Firebase email-link sign-in and approved web domains, enable Firestore, review the rules and use restricted workload identity for the API. Configure App Check with reCAPTCHA Enterprise for the web app. Validate email delivery and abuse protections on real staging accounts. Set CM_MODE=live only on the API with a real project ID, and web API key. Keep API settings private. Use same-site HTTPS hosts for WEB_ORIGIN and NEXT_PUBLIC_API. Set the web Firebase and App Check variables from that project's web app and rebuild.

Students register themselves without an invitation list. Production accepts verified @iitr.ac.in addresses only. Anyone with a mailbox on this domain can qualify, including non-students. Membership has no semester expiry. Sessions expire after 12 hours. Suspensions and revocations still apply. The server cooldown covers this app's link endpoint only. Configure provider quotas and abuse protection separately. Firebase mailbox verification alone is not evidence of enrollment. Review privacy, eligibility for minors, support contacts and agreement copy before inviting real students. No production project, mail delivery, IAM, scheduled cleanup or institutional approval is included.

## Firebase project

The Firebase CLI alias `campusmart` in `infra/.firebaserc` points to `campusmart-e130f`. From the repository root, check the registered web apps with `firebase apps:list WEB --project campusmart --config infra/firebase.json` after signing in. This alias does not grant access or deploy rules. Local tests still explicitly target `demo-campusmart`.

Register the web app in the CampusMart project and use its SDK configuration for the production web environment. Keep credentials and server settings out of Git. Activate email-link authentication, Firestore and App Check and deploy the session API before enabling registration.

## Single-site Vercel deployment

Production serves the session API at /api/v1 on campus-mart-omega-nine.vercel.app. This replaces the separate-host steps above for this deployment. Use the repository root. The production build supplies the relative API path, Firebase project ID, public Firebase web key, auth domain, web app ID and public reCAPTCHA Enterprise site key. Register the production key with Firebase App Check before launch. Set the following in the Vercel production environment before redeploying.

| Variable | Required value |
| --- | --- |
| NEXT_PUBLIC_FIREBASE_KEY | Optional override for key rotation. Use the complete Firebase web SDK API key for campusmart-e130f. |
| NEXT_PUBLIC_APPCHECK_SITE_KEY | Optional override when rotating the public reCAPTCHA Enterprise site key |
| FIREBASE_SERVICE_ACCOUNT_JSON | Sensitive server-only JSON for a dedicated CampusMart identity with Firestore data access and Firebase Auth user read access. Never paste into source, chat or a public variable. |

In Firebase Auth, enable email link and authorize the production hostname. Register that hostname for reCAPTCHA Enterprise. Keep client Firestore rules closed. Do not use a broad owner account. On the production host, same-origin OPTIONS /api/v1/me returns 204 after initialization, 503 for missing configuration or 500 for initialization failure. Check Vercel runtime logs without printing secrets. A successful preflight does not verify permissions or email delivery. Verify a real student link and repeat login after deployment. For standalone local testing use the existing npm scripts.
