# CampusMart engineering plan
IIT Roorkee controlled pilot  /  31 December 2026  /  Revision 1
> Build one complete bicycle handover before extending the catalogue. Prove that a second buyer cannot read the conversation, reserve the same bicycle or see the first buyer’s pickup plan.
## Product boundaries
Students across all years can buy, sell, donate and request items. Pilot access requires current eligibility. Trading happens through private chat and a public meetup. Payment, inspection and transfer happen in person. CampusMart never holds money.
The input is PRD v2.0, marked draft, and the 72-screen design inventory at 390 and 1440 px. Treat the requirements as the engineering baseline. Campus authorization, minor eligibility, staffing and costs still require decisions. No live infrastructure was provisioned.
## How to use this package
Area | Start here | Output
Architecture | Pages 2–3 | Service boundaries, sessions, live chat and image path
Data | Pages 4–5 and appendix | Firestore paths, field types, indexes and search
API | Pages 6–8 | Route contracts, reservation and matching algorithms
Safety | Pages 9–10 | Role permissions, staff actions, retention and recovery
Delivery | Pages 11–13 | Eight engineering stages, test gates and operational targets
Reference | Page 14 and files | Official sources, local tests and implementation notes
## Decisions to approve first
Use a separate Firebase project per environment. Keep SeatOccupancy completely separate. Select an approved India-region configuration after checking service availability, data handling and latency from campus. Test with synthetic data before admitting users.
Assign a product owner, primary moderator, backup, independent appeal reviewer and technical on-call owner. Close enrollment when coverage, privacy review or access controls are missing.
# System architecture
> Keep one TypeScript application domain with separate web, API and worker deployments. One service owns the business rules. The browser has no direct Firestore or Storage privileges.
## Request path
Component | Proposed responsibility | Trust boundary
Next.js on Vercel | App Router for responsive UI. Public help and generic share landing pages. | Only public assets may be cached. Never embed private data in HTML, metadata or analytics.
Firebase Auth | Approved institute sign-in or verified email link. Staff use separate accounts with MFA. | Mailbox control alone does not prove enrollment.
Cloud Run API | Node.js TypeScript routes, session checks, authorized reads, uploads, event streams and transactions. | Validate all inputs. Use a dedicated attached identity and Firebase Admin SDK.
Firestore | Campus-scoped records, message logs, inbox projections and transactional jobs. | A listing document serializes reservations. Reads and writes go through the API.
Private Storage | Separate quarantine, clean derivatives and evidence locations. | Separate service identities. No public bucket access or permanent image links.
Worker and scheduler | Authenticated scheduled calls run expiry, scanning, matching, alerts and deletion. | No browser invocation. Check job scope and resource revision each time.
## Why a dedicated API
The PRD allows 5 MB images. Vercel documents a 4.5 MB default function request limit [8]. Send each upload directly to the authenticated API host, avoiding reliance on larger payload settings. The same service can stream chat updates without a Vercel proxy. This adds a second origin and operational cost.
## Repository layout
apps/web contains student and staff routes. services/api owns controllers and event streams. services/worker consumes jobs. packages/domain defines pure transitions, quotas and policies. packages/contracts exports request schemas and safe response types. infra stores rules, indexes, IAM and scheduler configuration. tests holds emulator, accessibility and browser suites.
# Identity, sessions and media
## Signing in on two devices
1. Use same-site HTTPS hosts under an approved domain, for example app and api subdomains. Allow only exact environment origins with credentialed CORS. Keep preview sites isolated. Start with Firebase Auth in memory. Send generic sign-in responses and enforce a 60-second resend cooldown.
2. Exchange a recent ID token with POST /v1/session. Verify signature, issuer, audience, expiry, revocation, email_verified and exact normalized domain. Require approved enrollment evidence or a reviewed invitation. Never accept a client campus, year, role or badge as proof.
3. Create a random 256-bit session secret. Store its hash and trusted UID, scope, sessionVersion, authentication time and expiry. Set a host-only __Host-cm cookie with Secure, HttpOnly, SameSite=Lax and Path=/. Suggested absolute limits are 12 hours for students and 1 hour for staff. Clear temporary client login state.
4. Recheck the session, account and membership on every request. Require an exact Origin and session-bound CSRF token on mutations. Verify App Check on protected app requests as an additional signal [7]. Staff changes and deletion require fresh authentication within five minutes. Rotate on privilege changes.
5. Warn seven days before semester expiry. On revocation, bump sessionVersion, revoke refresh tokens, close streams and hide inventory. Allow restricted recovery, privacy and appeal routes after separate identity checks. Keep anonymous support available.
## Image pipeline
Stage | Required behavior
Receive | Check owner, draft, quota and remaining slots. Reserve a media ID atomically. Stream one JPEG, PNG or WebP with a 5,000,000-byte limit. Reject early and stop at the cap even without Content-Length.
Inspect | Validate signature and full decode in a bounded worker. Proposed 20 MP ceiling. Reject animation, mismatched type and malformed files. Re-encode, strip metadata, produce thumbnails and remove originals after processing.
Deliver | Read only approved derivatives through /media/{id}. Recheck listing visibility, ownership or assigned evidence scope. Return a fixed image MIME type, private no-store and nosniff. Never reuse a download token.
# Database design
> Every path in schema.json is relative to campuses/{campusId}. Campus comes from trusted session resolution. Nested documents do not inherit parent authorization or deletion.
## Relationship map
Parent | Linked records | Invariant
Member | Profile, preferences, inbox, alerts, listings, requests | Auth UID is private. A profile response omits email, raw UID and enrollment evidence.
Listing | Media, threads, waiters, proposals, deals | currentDealId points to at most one unresolved deal. Sold or gifted is terminal.
Request | Matches to many listings | One deterministic match per request and listing version pair. Suppress stale matches on read.
Thread | Messages, two inbox records and proposals | One thread per listing and buyer. Seller derived from listing. Never return competing offers.
Deal | Original proposal, changes and confirmation times | Deal ID derives from the original accepted proposal. Store agreed amount separately from asking price.
Case | Selected evidence, decisions, appeals | No unrestricted transcript lookup. A decision references a policy version and an actor.
## Keys, money and clocks
Use opaque random document IDs for primary objects. For uniqueness, hash a canonical, length-delimited tuple with a purpose tag and campus. Thread key = listing + buyer. Message key = thread + sender + clientMessageId. Block key = sorted UIDs. Waiter key = buyer UID under listing. Receipt key = actor + operation + idempotency key.
Store positive integer INR for sales and zero for gifts. Never use floating-point money. Rank condition 1 needs repair, 2 fair, 3 good, 4 like new, 5 new. Store UTC Firestore timestamps and ISO local date strings for date-only filters. Convert the day after the last pickup day at midnight Asia/Kolkata to an exclusive deadline. No global midnight reset.
## Integrity
Use strict per-route schemas with unknown keys rejected. Apply safe integer bounds, text limits and reference checks in the service. Server assigns timestamps and ownership. Use version for material changes, epoch for availability changes and revision for changes to an existing deal. Treat referenced documents as untrusted until scope and status agree.
# Search, indexes and read costs
## Primary queries
Path | Filter and order | Response
listings | state = available, categoryId optional, publishedAt descending | Public listing cards only. Enforce deadline, blocks and seller eligibility before inclusion.
listings | state = available, tokens array-contains one normalized term, publishedAt descending | Apply remaining criteria server-side. No raw search analytics.
requests | state = open, categoryId equal, createdAt descending | Show item, budget and date range. Omit requester identity and exact location.
members/{uid}/inbox | archived equal, optional side, lastAt descending | Authorize each entry and return the caller’s unread count.
threads/{id}/messages | seq descending, before cursor | Fetch 30, reverse for display. Sequence follows server commit order. Keep sentAt and ID for reconciliation.
waiters | status = waiting, joinedAt ascending, document ID tie break | Internal scan only. Compute the caller’s position without disclosing the queue.
cases | status equal, priority equal, dueAt ascending | Query urgent independently of dashboard dates. Merge priority buckets explicitly.
jobs | state = queued by runAt, or leased by leaseUntil | Batch worker reads. Skip stale jobs and recover expired leases.
## Pilot limits
Normalize case and punctuation, map curated aliases such as cycle and bicycle, and cap listing tokens at 24. Start with 20 visible results. Fetch up to three batches of 40 candidates per call and return a signed cursor after the last scanned record. Include campus, viewer and filter digest. If more candidates remain, offer continuation before showing a definitive empty state.
Batch repeated membership and block reads per request. Measure reads per visible card, listener minutes, message writes and image bytes. If relevance or p95 misses the target, test an external search index containing minimized IDs and tokens only. Reauthorize hits before returning results.
> firestore.indexes.json is a starting manifest. Exercise every real query in staging. Emulator passes alone cannot establish production index coverage.
# API contract and screen coverage
All examples use /v1. GET reads, POST issues a command, PATCH edits an owned draft. Require Idempotency-Key for commands and If-Match for revision-sensitive changes. No arbitrary document paths, server timestamps or direct status setters.
Screens | Route family | Server behavior
01–06 | POST /session, /enroll, /agreement and PATCH /me | Verify eligibility, record consent version, create private profile and allow review.
07–12 | GET /listings, /listings/{id}, /profiles/{ref}, /media/{id} | Filter, disclose approved fields only and resolve protected shares after login.
13–20 | POST /listings, /listings/{id}/media, /publish, /renew, /withdraw, /shares | Draft owner only. Validate media, caps, policy and dates before publishing.
21–26 | POST /requests, GET /matches, POST /matches/{id}/suggest or /dismiss | Allow a seller to suggest their qualifying item. Buyer chooses whether to open chat.
27–30 | POST /listings/{id}/messages, GET /inbox and /threads/{id}/messages, POST /read, /mute | First message creates the thread. Separate buyer and seller views.
31–40 | POST /threads/{id}/proposals, /proposals/{id}/accept or /decline, /deals/{id}/change, /cancel, /confirm and /listings/{id}/waiters | Authorize by participant and action. A change requires the other party’s consent. DELETE own waiter only.
41–48 | GET /alerts, POST /blocks, /reports, /appeals, /privacy, /sessions/revoke | Selected evidence, restricted appeal path and recent authentication for deletion.
49–56 | Disabled P1 and P2 routes | Keep off in pilot. Gate later offers, resale, reputation, bundles, rentals and payments independently.
## Errors and retries
Use 401 for absent sessions, 403 for known role restrictions, generic 404 for inaccessible objects, 409 for stale state, 422 for invalid fields and 429 with retry delay for quotas. Return requestId, stable code and safe field errors. Retry transient errors with backoff and jitter using the same key. Bind receipts to payload hash. Reject changed payloads and reauthorize before replaying a result.
# Listings, matches and private chat
## Publish and match
Check title length 5–80, description 20–1,000, defects declaration, category, condition, one to five clean photos, pickup window, public zones and ownership declaration. Reject prohibited goods. Lock gifts to zero and disable negotiation. Cap at five new listings per IST day and ten active or reserved per student. Use transactional counters. Reconcile with a daily job.
Expire at the earlier of 30 days or pickup deadline. Remind 48 hours before expiry when possible. Require a new availability confirmation to renew. Keep at most three open requests per buyer. Expire requests at the earlier of 14 days or their deadline.
Gate by active participants, same campus, different users, no blocks, available state, compatible category, minimum condition, budget, free-only preference and inclusive IST date overlap. Reject first, then score. Use 35% term relevance, 30% budget fit, 15% condition, 15% date overlap and 5% zone. Normalize available factors by their weight sum.
Suggested factors are token Jaccard similarity, remaining budget fraction, condition divided by five, overlap days divided by requested days and exact zone match. For a free-only request use perfect budget fit on a gift. Break ties by recent confirmation then ID. Recompute after edits, release or expiry. Recheck on open. Send at most one opted-in digest per day.
## Message path
1. Receive clientMessageId and plain text. Verify buyer or existing seller participant. Derive seller from listing. Reject links for payment, attachments, location sharing and over 1,000 characters. Warn on phone numbers. Limit to 10 new threads per hour and 30 sends per minute per account.
2. Transactionally check the deterministic message key, both memberships, blocks, listing and thread state. On first contact require an available listing. Increment lastSeq, write the message, update both inboxes and create one generic alert job. Retrying the same ID with different text is a conflict.
3. Stream only invalidation events over a credentialed fetch stream. Check session and participant permissions before each emission. Heartbeat every 20 seconds, reconnect with a cursor and use short polling on failure. Fetch actual messages through authorized pages. Keep unsent drafts in memory. Merge by ID, reconcile sentAt and sequence, and never cache private messages offline.
4. Advance only the caller’s read cursor to the maximum acknowledged sequence. Count unread inbound messages after that cursor. Recheck mutes and blocks before delivery. Close threads on terminal listings. Deny both sides after blocking and preserve separately submitted evidence.
# Reservation transaction
> Example: Hero Sprint is listed at ₹3,500. The seller proposes ₹3,200 at the library entrance. A chat message alone never creates a reservation.
## Accept a proposal
1. Seller submits amount, approved zone and future pickup within the advertised dates and operating hours. Proposal expires at the earliest of two hours, pickup or listing deadline. Only the designated buyer may accept. Use the original agreed amount on the server.
2. In one Firestore transaction, read the receipt, proposal, listing, thread, both memberships, pair block and zone policy before writing. Check participants, current availability, proposal version and epoch. Recompute the hold end as the earlier of now plus 24 hours and the listing deadline. Require pickup before that end.
3. Write reserved state and currentDealId, increment epoch to invalidate all competing proposals, mark the winning proposal accepted and create the deal, receipt, reminder and expiry jobs. On a losing retry return 409 and waitlist eligibility. No network effects inside a retryable transaction [2].
4. A reschedule references the current revision. The old booking stays valid until the opposite party accepts. Reject stale changes and dates outside the existing hold. A new booking reminder replaces the old one by revision. Material edits to reserved items are forbidden.
## Deal state transitions
Current | Event | Atomic outcome
Reserved | Cancel, block, no-show or timeout with zero confirmations | Close hold, clear pointer and reopen only if eligible. Otherwise keep hidden or expired.
Reopened | Waiting members exist | Invite earliest eligible waiter for 30 minutes. Advance on timeout. No automatic hold. Joining never reveals others.
Reserved | Either party confirms | Set their timestamp once. Move to awaiting, stop expiry and promotion, hide from discovery.
Awaiting | Second distinct party confirms | Close sold or gifted, mark completedAt once and create one completion event keyed by deal. Close waitlist and suppress reminders.
Awaiting | Silence or disagreement | Remind at 24 hours. At 48 hours mark unconfirmed and keep off-market. Route disputes and partial blocks to support.
Every transition checks the current deal pointer and revision. Confirmation retries by the same person never count as two. Workers re-read all guards. No job can revive a terminal listing.
# Staff access and moderation
## Role checks apply to each API method
Screens | Module | Permitted action
A01–A02 | Staff login and overview | Separate staff MFA session. Return only authorized campus widgets. Last seven days by default, urgent cases across all dates. Failed data shows unavailable and last update.
A03–A05 | Queue, case and decision | Moderator sees masked queue, claims by conditional write, then reads submitted evidence only. Record reason, impact and policy version before intervention.
A06–A07 | Inventory and demand | Assigned moderator may hide or restore a listing. Safety lead sees aggregated matching failures. Neither can rewrite the seller’s description.
A08–A10 | Members, holds, disputes | Safety lead can freeze a contested deal or apply a time-limited suspension. Show impact first. No public directory or automatic refunds.
A11 | Appeal | Affected member can submit within 14 days even while restricted. Assign an independent lead and target five working days. Exclude original actors and conflicts.
A12–A13 | Analytics and health | Lead or system admin receives aggregates. System admin retries safe jobs. Deny free-text exports, raw chats and individual activity downloads.
A14–A16 | Privacy, policy and audit | System admin processes deletion and proposes configuration changes. Require two distinct reviewers for roles and permanent removal. No self-approval. Scope logs by duty.
## Case CM-014
The reporter selects the deposit message. Read the source using the reporter’s participation at the time of submission. Copy only the selected excerpt and provenance to the case. Never attach an entire thread. Allow reporting and blocking as one command so evidence is captured before access closes.
Claim by transaction. Separate urgent threats from high-risk fraud and ordinary issues. Target 30 minutes during staffed coverage, four staffed hours and two working days respectively. Show approved emergency contacts for immediate danger. Notify students of outcomes without identifying the reporter.
For grants and removals bind both approvals to the same payload hash and deadline. Invalidate approvals on edits. Apply once. Write a redacted audit event with the mutation, then export to independently controlled append-only storage. System admins never gain chat access from their role.
# Privacy, security and recovery
## Defense in depth
Firestore and Storage rules deny every direct client operation. The Admin SDK bypasses Firestore rules [1]. IAM protects service credentials, but application code must still enforce ownership, membership, field visibility and role scope. No client-side SDK listener, direct upload or public media URL is compatible with this design.
Use attached identities for API, worker and scheduler. Restrict scheduler to invocation. Keep quarantine, delivery and audit permissions separate. Disable public access and token URLs. Avoid long-lived service keys in Vercel. No secrets in NEXT_PUBLIC variables. Use per-environment secrets, dependency scans, a restrictive CSP, HTTPS, safe text rendering and redacted logs.
Validate exact return destinations. Share random opaque tokens with no listing title or image in public previews. Never log tokens, private text, precise pickup data or raw requests. Require identity before resolving. Enforce sender quotas plus cautious network limits on shared Wi-Fi.
## Proposed retention, pending approval
Record | Deletion trigger
Unfinished uploads and drafts | Remove abandoned uploads after 24 hours and inactive drafts after 30 days.
Requests, matches and waiters | Purge within 30 days of closure. Delete nested documents explicitly.
Listing photos and ordinary chat | Purge 90 days after closure. Isolate only justified case evidence.
Evidence and staff audit | Evidence 180 days after final resolution unless a documented hold applies. Privileged audit one year.
Account deletion | Reauthenticate, preview obligations and confirm. Immediately revoke and unpublish. Delete or anonymize within 30 days, isolating documented holds.
## Recovery runbook
Check deadlines in reads and transactions. Firestore TTL is asynchronous [5]. Run a one-minute due-job sweep with transactional leases, revision guards and exponential retries. After five failures send to a restricted dead-letter queue. Alert on stuck leases, duplicate completions and overdue incidents.
Proposed daily backups and quarterly isolated restore drills target a 24-hour recovery point and four-hour recovery time. Stop writes and schedulers, restore into isolation, replay deletion records, invalidate sessions, reconcile jobs and counters, verify media and deal integrity, then reopen gradually. Do not claim these targets before a timed drill.
# Development sequence
> Suggested eight-week build for two engineers with fractional design and QA support. Re-estimate after the identity and chat experiments. Campus approvals and a four-week closed pilot are separate.
Week | Owner and deliverable | Exit gate
1 | Product and security. Interview eight students across years. Confirm identity, minor eligibility, staffing, prohibited categories, public zones, domains and data region. | Six of eight complete the core flow unaided. All eight find reporting. Missing authorization keeps access synthetic.
2 | Platform. Create separate development, staging and production projects, monorepo, contracts, CI, emulators, rules, role boundaries and sessions. Build 01–06 and A01. | Guest isolation, revocation, CSRF, role checks and a minimal staff escalation route pass.
3 | Marketplace. Build 07–20 with search, listing management, donation, upload processing and sharing. Add hide, block and report controls before any outside access. | Clean photo required. ₹3,000 filter excludes ₹3,001. Guest share reveals nothing.
4 | Messaging. Build 27–30 and selected evidence submission. Test two browsers, reconnect, private inboxes and block races. | One buyer thread per listing. No cross-buyer leak, duplicate send or visible notification text.
5 | Deals. Build 31–40 with proposal, acceptance, cancellation, revisions, waitlist and confirmation jobs. | Two buyers compete, one wins. Duplicate confirmation creates one metric. Disputes stop promotion.
6 | Demand and account. Build 21–26 and 41–48. Add match explanations, alerts, sessions, appeals intake and privacy request status. | Date, budget, block, stale-match and opt-out boundaries pass.
7 | Operations. Complete A02–A16, independent review, worker recovery, audit export, deletion and dashboards. | Rehearse deposit fraud, suspension, reversal, no-show, account erasure and restore.
8 | QA and release. Run T01–T19, accessibility, mobile performance, cost rehearsal, rollback and coverage checks. | Written sign-off by engineering and safety. Invite only after critical failures are closed.
Use the screen IDs in screen-map.csv for issue tracking. Build mobile and desktop from shared domain components. Match Manrope headings, Inter body text, #096459 primary actions and 44 px touch targets. Keep chat input clear of mobile keyboards and retain staff tables as labeled cards on phones.
# Verification and launch gates
## What was tested locally
Test | Result | What remains
Firebase emulators | 63 denied direct operations. Guest, student and staff fixtures each attempted 17 Firestore and four Storage operations. | Test production IAM, bucket configuration, session enforcement and actual API routes separately.
Reference policy | 21 Node tests passed for membership, chat, campus, proposal terms, blocking and appeal independence. | These functions accept trusted snapshots. They do not validate an HTTP request or execute a full transaction.
Concurrent commit | Two emulator commits referenced the same listing snapshot. One deal and one notification job survived. No losing writes. | Repeat with real sessions, retries, revocation, two devices and production indexes.
## Required integration suites
PRD IDs | Scenario | Ship criterion
T01–T05 | Guest links, revoked sessions, racing buyers, ownership and adversarial media | No protected metadata. One hold. Reject invalid bytes and strip geolocation.
T06–T11 | Block, repeat confirmation, late expiry, moderator scope, deletion and restore | One event, no revived item, restricted evidence and verified rollback.
T12–T15 | Two-tab first chat, unauthorized reader, reconnect and report then block | One thread, stable order, selected evidence only and no queued contact.
T16–T19 | Exact budget and date, queue skip, changing terms, shared links | Suppress stale matches, advance correctly and deny expired or cross-campus access.
Use three students, an excluded campus, a moderator, independent lead and system admin. Test at 320, 390, 768 and 1440 px, keyboard-only navigation, screen readers, 200% zoom and network loss. Target mobile LCP under 2.5 seconds at p75 and search under one second at p95 with 50 concurrent pilot users.
## Stop conditions
Stop enrollment for any private-data leak, double reservation, duplicate completion or unstaffed escalation path. Disable affected actions, preserve minimal incident evidence, revoke relevant sessions and assign an incident owner. Require retest and safety sign-off before reopening.
# Release and measurement
## Deployment sequence
1. Pin dependencies and runtime versions. Protect main with review, type checking, lint, build, secret scanning, dependency review and emulator tests. Use mock data in pull request previews. Reject any preview with production credentials.
2. Provision nonproduction projects and dedicated identities. Configure exact origins, App Check, Auth redirects, buckets and budget alerts. For the single-campus pilot resolve campus from deployment configuration. Never choose it from a client-supplied path. Scope all lookups, including sessions, to that root.
3. Apply deny rules and indexes to an empty staging project. Confirm index readiness. Deploy compatible API and worker revisions with jobs paused. Seed versioned policies, categories and approved zones. Smoke-test using authorized fixtures. Enable jobs once receipts and duplicate delivery are verified.
4. Deploy the Vercel UI against staging. Exercise policy denial, streamed invalidation, photo delivery and expiration. Verify log redaction and image cost. Rehearse rollback before repeating under production approval. Use additive schema changes, resumable backfills and feature flags. Keep old readers compatible through the rollback window.
5. Start invite-only with 20 sellers and 30 genuine listings posted with consent. Review incidents and cost daily. Track service latency, worker lag, Firestore reads, storage egress, active streams and rejection rates. Cap concurrency, per-user work and upload volume. Budget alerts do not stop spend by themselves.
## First 30 days
Measure | Definition and target
Membership and supply | 100 active verified students. 50 distinct first publications across at least four categories. Exclude staff tests, renewals and policy removals.
Inquiry and response | At least 50% of seven-day-old listings receive a non-owner inquiry within seven days. At least 70% of first inquiries aged 24 hours get a timely seller reply.
Handovers | 15 distinct dual confirmations including five in week four. Deduplicate by deal ID. Track disputes separately.
Reliability and safety | At least 98% successful valid publishes, excluding retries and policy rejections. Review every urgent case. Zero overdue at weekly review.
Demand | Measure qualifying matches within 48 hours for at least 20 eligible requests. Investigate misses before widening access.
Derive events on the server. Use purpose-specific pseudonyms and aggregate results. Do not send chat text, names, email, raw search terms or precise meetups to analytics. Suppress small groups and restrict exports.
# Handoff and sources
## Engineering files
File | How to use it
schema.json | Field dictionary for 32 document paths. Required unless optional, a draft or a conditional state. Implement runtime validation before any write.
firestore.indexes.json | Proposed composite indexes and field exclusions. Validate in a separate staging project.
firestore.rules and storage.rules | Deny direct access to all documents and objects. These would break a client that expects direct Firebase access.
policy.mjs and policy.test.mjs | Pure server policy examples and tests. Map server-loaded IDs and timestamps explicitly. Derive startAt from the start of the first IST day.
direct.mjs and race.mjs | Emulator-only tests with local fixture credentials. No production traffic. See README.md for commands.
screen-map.csv and acceptance.csv | Screen inventory with release and implementation stage, plus the 19 original PRD test scenarios.
## Official technical references
[1] Firestore rules and trusted server access | https://firebase.google.com/docs/firestore/security/get-started
[2] Atomic writes and transaction retries | https://firebase.google.com/docs/firestore/manage-data/transactions
[3] Firebase session management guidance | https://firebase.google.com/docs/auth/admin/manage-cookies
[4] Cloud Storage Security Rules | https://firebase.google.com/docs/storage/security
[5] Firestore TTL behavior | https://firebase.google.com/docs/firestore/ttl
[6] Scheduled function execution | https://firebase.google.com/docs/functions/schedule-functions
[7] App Check for custom backends | https://firebase.google.com/docs/app-check/custom-resource-backend
[8] Vercel Functions payload limits | https://vercel.com/docs/functions/limitations
The proposed opaque application session is a design choice distinct from Firebase session cookies [3]. Cloud Scheduler invoking the worker is also a proposed deployment choice. No source establishes institute approval, legal compliance or a guaranteed delivery date.
