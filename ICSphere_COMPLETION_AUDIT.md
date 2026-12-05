# ICSphere MVP completion audit

Audited December 5, 2026, at `cd3e70d` on `main`. Both configured Supabase origins matched the authorized project `crzgazzspwarsbjvtfsl`. The live checks were read-only.

**Release verdict at audit:** The finalized MVP was blocked. Registration, administrator review, profiles, schedules, and announcements had Supabase-backed paths. Live OAuth, authenticated RLS and Storage policies, and Vercel deployment still required verification.

## Module status at audit

| Module | Classification | Evidence |
|---|---|---|
| Google authentication and registration | Implemented but unverified | `src/hooks/useAuth.ts`, `src/lib/supabase.ts`, `src/pages/ApplicantScreens.tsx`, `RegistrationSubmission.tsx`, and `api/registration.ts` implement Google PKCE, RTU identity validation, and private submission. Auth reported Google enabled. The live manual submission RPC and column exist. |
| PaddleOCR and BSIT screening | Partially implemented | `src/lib/scanner/` and `src/pages/RegistrationScanResults.tsx` recognize document, program, and identity locally. Browser OCR passed on a synthetic form. Failed program and form checks were warnings. |
| Application status and approval | Implemented but unverified | `useRegistrationAccount.ts`, `ApplicantScreens.tsx`, `RegistrationReview.tsx`, and `api/registration.ts` support status and versioned decisions. Reviewed SQL records snapshots transactionally. Live lifecycle remains unverified. |
| Dashboard | Partially implemented | `ApprovedDashboard.tsx` and `StudentScreens.tsx` use saved registration data and an announcements API. Upcoming classes and priority ordering are missing. |
| Schedules and corrections | Partially implemented | `ApprovedSchedule.tsx` and `RecordedMeetings.tsx` display application academic JSON. The live schedule table and review RPC have no application caller. Corrections and overlap handling are missing. |
| Announcements | Partially implemented | `api/announcements.ts`, `AdminAnnouncements.tsx`, and `StudentScreens.tsx` support draft and published content. Student reads sort by recency. Editing resets publication time. Scheduling, links, attachments, and revisions are missing. |
| Enrollment information | UI only | `StudentScreens.tsx` contains static text and disabled video controls. There is no relevant handler, migration, or live exposed table. |
| Academic resources | UI only | `StudentScreens.tsx` contains empty views and search controls. The live resource table and private bucket have no student or administrator application path. |
| Student profile | Partially implemented | `ApprovedProfile.tsx` and `api/registration.ts` use saved records, an owner COR endpoint, and a preferred name stored in Auth app metadata. Optional profile uploads are missing. |
| Guided OpenRouter assistant | UI only | `HelpChat.tsx` serves five fixed FAQ topics. The repository contains no OpenRouter integration. |
| Reminders and Web Push | Not implemented | No reminder settings, subscription persistence, service worker, delivery handler, or scheduled integration is present. |
| Administration | Partially implemented | `navigation.ts`, `AdminDashboard.tsx`, `RegistrationReview.tsx`, and `AdminAnnouncements.tsx` cover registrations and announcements. Guide and resource management are missing. |
| Authorization, RLS, and Storage | Partially implemented | APIs verify persisted roles. Anonymous denials and private buckets were confirmed live. Authenticated policies remain unverified. Checked-in owner policies allow access to academic application fields after deactivation. |
| Build and deployment | Broken or blocked | Local lint, tests, and production build passed. The browser harness fails, and Vercel environment, routing, and hosted OAuth remain unverified. |

## P0 — Release blockers

- **Live catalog and schema drift.** Service-role PostgREST exposed `users`, `student_profiles`, `registration_applications`, `registration_screenings`, `registration_reviews`, `student_schedule_entries`, `announcements`, and `academic_resources`. Anonymous reads returned `42501` for all eight and for `is_approved_student`. Anonymous bucket listing was empty. Service-role inspection confirmed both private buckets. `registration-documents` accepts JPEG, PNG, and PDF up to 3 MiB. `academic-resources` accepts PDF and Office documents up to 10 MiB. The schedule table, schedule review RPC, resource table, and resource bucket are absent from checked-in migrations. The original registration migration assumes the existing users and profiles tables. Obtain the definitions, grants, RLS and Storage policies, migration history, indexes, constraints, and triggers through the read-only catalog queries in `docs/database/inspect-existing-schema.sql`. Reconcile the baseline before preparing schema changes.
- **Deactivation boundary.** `api/registration.ts` changes the returned status to deactivated while still returning `academic` and `original`. The checked-in application and profile SELECT policies check ownership without checking approval. In-memory testing reproduced owner reads of application rows after deactivation. Keep applicant status available and restrict academic fields and documents to active approved students.
- **BSIT prescreening.** The scanner detects a student-number mismatch, but program and form failures do not prevent the normal submission path. The submission API accepts the photo and confirmed identity for manual review. Preserve independent administrator verification for activation. Gate the normal browser submission on critical OCR eligibility checks and handle unreadable evidence through retakes.
- **Release verification.** Check the Vercel target, Google redirect configuration, and hosted API availability. Verify application submission, administrator decisions, and security boundaries with synthetic records in an authorized isolated environment.

## P1 — Missing MVP functionality

- **Resources and enrollment.** Connect the existing resource table and private files, implement My Subjects and All Resources, and add administrator management. Add term-specific published enrollment guides with admin authoring and approved-student reads.
- **Schedules and dashboard.** Reconcile normalized schedule entries with application JSON. Preserve original values, persist student corrections, detect and acknowledge real overlaps, and use the effective schedule for upcoming classes. Maintain legacy and pending meeting support.
- **Announcements.** Add priority ordering, vetted links and attachments, scheduled publishing, and transactional revision history. Protect drafts and future publications and preserve original publish time.
- **Profile.** Add an optional private profile photo with owner authorization, content validation, and the existing fallback. Verify optional preferred names and access to the owner's COR.
- **OpenRouter.** Use the existing guided topics and a protected server integration. Limit requests to minimal authorized portal context, keep the key server-side, and provide a predefined fallback.
- **Reminders and Web Push.** Add opt-in preferences and per-device subscriptions, a service worker, and authenticated cron-job.org delivery with duplicate suppression and expired subscription handling.

## P2 — Integration and usability

- Update the browser harness to expect a retained blurry photo and Retry scan focus. Its administrator fixture also needs to supply route-driven application selection.
- Add targeted client retry, timeout and route error recovery. Separate stale decisions from upstream failures and redact operational diagnostics. Verify the near-limit COR upload and binary response on Vercel.
- Reconcile the implemented typography, palette, and startup timing with the finalized design tokens. Verify keyboard behavior, responsive widths, both themes, and all preferences.
- Correct stale registration, historical endpoint, and deployment documentation. The four local Supabase variables were configured, but Vercel variables and OAuth redirect settings were not inspected.

## P3 — Deferrable

- Measure deployed cold OCR use before optimizing large assets and model startup.
- Defer richer resource filters and administrator search until core publishing and access are verified.

## Checks run

| Check | Result |
|---|---|
| Lint and production build | Passed. Vite emitted OpenCV externalization and large chunk warnings. |
| Automated tests | 153 passed. Auth and registration handler fixtures use test doubles. |
| Client secret scan | Passed across 15 assets for the configured service-role secret. |
| In-memory PostgreSQL | Registration owner and approval policy checks passed, including the deactivated owner exposure. Announcements granted service-role reads and denied anonymous and authenticated reads. |
| Local HTTP | Both supported APIs rejected anonymous requests and disallowed methods. SPA routes served HTML. |
| Browser | Actual PaddleOCR recognized a synthetic document's identity, program, and 11 subjects. The checked-in end-to-end harness failed on the retained-photo expectation. |
| Python prototype | Launcher was inaccessible. The application uses the browser SDK. |
| Live Supabase | Provider, schema surface, private buckets, and anonymous boundaries verified. Authenticated RLS, full SQL catalog, and real workflow remain unverified. |
