# ICSphere implementation progress

Implementation references are [the completion audit](ICSphere_COMPLETION_AUDIT.md) and [the finalized MVP documentation](ICSphere_Full_Project_Documentation.md). The [release handoff](docs/database/mvp-release.md) contains the migration order and deployment checks.

Statuses are Pending, In Progress, Implemented, Verified, Blocked, and Deferred. Verification below uses local fixtures unless a live environment is specified.

| Phase | Requirement | Status | Evidence or blocker |
|---|---|---|---|
| 1 | Applicant data access and BSIT registration | Verified | Handler tests exercised application status and denied protected reads. Headless Chrome ran real PaddleOCR against synthetic forms including non-BSIT and mismatched student-number cases. The browser used a mocked API. |
| 1 | Live catalog reconciliation and SQL/Storage hardening | Verified | Migration `20261205090000` was applied manually to project `crzgazzspwarsbjvtfsl`. Live privileges, readable columns, policy roles, and commands matched. The full predicate comparison returned true for the restrictive Storage policy and both owner policies at 4:13 PM. |
| 1 | Production Google OAuth and approved student access | Verified | An approved student signed in with Google on production, saw the approved application status, and opened their original submitted registration document after the security migrations. |
| 1 | Persisted registration and administrator decision lifecycle | Pending | Production verification covered an existing approved account. A full submission, review, rejection and resubmission, and approval test requires authorized synthetic accounts and documents. |
| 2 | Student resources and administrator resource management | Implemented | The student Academic Resources page loaded on production. Browser and API fixtures passed course filtering, administrator save, draft protection, and signed links. Admin management and real signed resource file transfer remain pending. |
| 3 | Term-specific enrollment guides and management | Verified | Migration `20261205091000` was applied manually to project `crzgazzspwarsbjvtfsl`. Live verification confirmed RLS, client read denial, service-role read and write access, and the publication index. The student Enrollment Information page loaded on production. Admin publishing and draft exclusion passed with fixtures. |
| 4 | Schedule corrections, overlaps, acknowledgment, and dashboard | Verified | Migration `20261205092000` was applied manually to project `crzgazzspwarsbjvtfsl`. Live verification confirmed RLS, client read denial, service-role read and write access, and the application foreign key with `ON DELETE CASCADE`. The student dashboard and class schedule loaded on production. Saving corrections and acknowledging overlaps passed with fixtures. The reviewed registration remains the schedule baseline. |
| 5 | Announcement priority, scheduling, attachments, and revisions | Implemented | Migration `20261205093000` was applied manually and verified on project `crzgazzspwarsbjvtfsl`. Revision permissions, the three new columns, and both enabled triggers matched. The five existing announcements kept their expected ranks (two regular at 1, two important at 2, one urgent at 3). The student Announcements page loaded on production. Admin publication and attachment retrieval remain pending. |
| 6 | Student profile and private profile photo | Implemented | The student profile and original registration document both opened on production. Migration `20261205094000` was applied manually and verified on project `crzgazzspwarsbjvtfsl`. The private `profile-photos` bucket accepts only `image/jpeg` up to 524,288 bytes. The restrictive Storage policy excludes the bucket for both client roles in its `USING` and `WITH CHECK` conditions. Photo and preferred-name writes remain pending. |
| 7 | Guided student help | Verified | Production testing confirmed the existing guided help with clickable navigation options. Browser and API fixtures verified guided replies and fallback. The current help remains available during the AI deferral. |
| 7 | OpenRouter configuration and AI assistant improvements | Deferred | Migration `20261205095000` was applied manually and verified on project `crzgazzspwarsbjvtfsl`. RLS is enabled, the service role can execute the invoker quota function and update usage, and client access checks passed. Provider configuration and conversational improvements are deferred to a separate phase. |
| 8 | Reminders, Web Push, and cron-job.org delivery | Implemented | Migration `20261205100000` was applied manually and verified on project `crzgazzspwarsbjvtfsl`. All three tables have RLS and required service-role access, and both client roles lack direct read access. The subscriptions endpoint is unique, delivery deduplication uses `(subscription_id, class_key)`, and both checked foreign keys have `ON DELETE CASCADE`. Preference and scheduler flows passed with fixtures. Production setup and delivery remain pending. |
| 9 | Error handling, accessibility, and UI consistency | Verified | Restored the approved Montserrat and Hanken Grotesk pairing, original palette, and wordmark animation. The application error boundary, keyboard focus, and reduced-motion support are available. |
| 10 | Comprehensive local testing | Verified | Lint, build, client secret scan, automated tests, all seven catalog migration replays, and the MVP and real-OCR browser suites passed. Database and application API tests used synthetic data. |
| 10 | Live deployment and external integration verification | In Progress | All seven forward migrations were manually applied and verified, and the final database counts were reconciled. Vercel promoted release `309517f` without a rebuild. The production domain `ics-phere.vercel.app` resolves to Ready deployment `dpl_AwxrW97K3T8XnVTDM1aFAe2JXExj`. Initial HTTP checks and authenticated student read checks passed. Administrator testing, write verification, and live reminder delivery remain pending. |

## Remaining production verification and setup

- **Administrator and access checks.** With an existing administrator account, verify Google sign-in, the dashboard and registration queue, access to an existing original registration document, and the announcement, resource, and enrollment management pages. With existing approved and restricted student accounts, verify the approved student cannot open admin routes and the restricted student stays within registration and verification.
- **Registration and content writes.** Use synthetic records in an authorized isolated environment to verify submission and private document upload, rejection and resubmission, and approval unlocking persisted schedule and profile access. Check announcement draft and scheduled visibility in Philippine time, published revision history, links and attachments, resource create/edit/delete and signed file transfer, and enrollment guide draft and publish behavior.
- **Student writes and display checks.** Verify corrections preserve original schedule values, overlap acknowledgment persists, and preferred-name and private profile photo changes save. Check the live enrollment video, keyboard navigation, mobile layout, Light/Dark/System preferences, and startup with reduced motion if those checks have not been run.
- **In-app class reminders.** Confirm opt-in and lead-time preferences survive reload and a reminder appears for an eligible upcoming class using its effective Philippine-time schedule.
- **Web Push and scheduler.** Configure a stable `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` pair, `VAPID_SUBJECT`, and a random `ICS_CRON_SECRET` of at least 32 characters in Vercel's server environment. Configure cron-job.org to send an HTTPS POST to `/api/reminder-job` once per minute with the secret in the Bearer header. In a supported HTTPS browser, verify notification permission, service worker registration, subscription and opt-out, and receipt of one notification for an eligible occurrence. Check the authenticated job response and `scannedAll`. A successful request with zero attempts confirms reachability only.

## Live database preservation check

The final aggregate check for `crzgazzspwarsbjvtfsl` found no decreases. The read-only reconciliation returned `1` for each of its six counts. It found one approval, one profile created at the matching approval timestamp, and one new registration file linked to that same application. The three increases are consistent with the registration and approval workflow.

| Metric | Preflight | After Migration 7 |
|---|---:|---:|
| Students | 3 | 3 |
| Applications | 3 | 3 |
| Approved applications | 2 | 3 |
| Profiles | 2 | 3 |
| Normalized schedule entries | 0 | 0 |
| Announcements | 5 | 5 |
| Academic resources | 0 | 0 |
| Registration files | 4 | 5 |
| Academic resource files | 1 | 1 |

The browser prescreen controls normal intake. Direct API submissions can still enter pending review, and access requires administrator verification of the persisted COR. A trusted automated prequeue check would require an approved server-side OCR runtime.
