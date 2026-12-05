# ICSphere implementation progress

Implementation references are [the completion audit](ICSphere_COMPLETION_AUDIT.md) and [the finalized MVP documentation](ICSphere_Full_Project_Documentation.md). The [release handoff](docs/database/mvp-release.md) contains the migration order and deployment checks.

Statuses are Pending, In Progress, Implemented, Verified, and Blocked. Verification below uses local fixtures unless a live environment is specified.

| Phase | Requirement | Status | Evidence or blocker |
|---|---|---|---|
| 1 | Applicant data access and BSIT registration | Verified | Handler tests exercised application status and denied protected reads. Headless Chrome ran real PaddleOCR against synthetic forms including non-BSIT and mismatched student-number cases. The browser used a mocked API. |
| 1 | Live catalog reconciliation and SQL/Storage hardening | Verified | Reviewed both ignored exports. Confirmed direct application/profile exposure, private buckets, and the migration-ledger drift. The hardening SQL passed on an in-memory rebuild of the exported catalog. Live application awaits approval. |
| 1 | Real Google OAuth and persisted registration lifecycle | Blocked | Requires an authorized isolated environment with synthetic applicant and administrator identities. |
| 2 | Student resources and administrator resource management | Implemented | Reuses the existing table and private bucket. Browser and API fixtures passed course filtering, administrator save, draft protection, and signed links. A real signed file upload remains a deployment check. |
| 3 | Term-specific enrollment guides and management | Verified | Guide migration passed in synthetic PostgreSQL. API fixtures passed admin publishing and draft exclusion. Browser rendered published requirements. |
| 4 | Schedule corrections, overlaps, acknowledgment, and dashboard | Verified | Browser and API fixtures passed overlap acknowledgment and correction save. The SQL preserves the reviewed registration as the baseline. The dashboard uses the effective Philippine-time schedule. |
| 5 | Announcement priority, scheduling, attachments, and revisions | Implemented | API fixtures passed priority order and published visibility. Synthetic PostgreSQL verified revision snapshots and generated rank. Published resource files are selectable attachments. Live publication and file retrieval remain deployment checks. |
| 6 | Private profile photo | Implemented | Owner-scoped API, JPEG preparation, and private bucket migration are present. Profile rendering and Storage policy checks passed. Live photo upload remains a deployment check. |
| 7 | Guided, approved-student OpenRouter assistant | Verified | Browser and API fixtures exercised curated topics, approved-student authorization, static fallback, and a mocked provider explanation. PostgreSQL quota passed. Real calls require `OPENROUTER_API_KEY` and `OPENROUTER_MODEL`. |
| 8 | Reminders, Web Push, and cron-job.org delivery | Verified | Local tests passed preferences, endpoint restrictions, authenticated job handling, and deduplication with a mocked push transport. Real delivery requires VAPID configuration, scheduler authorization, and browser opt-in. |
| 9 | Error handling, accessibility, and UI consistency | Verified | Restored the approved Montserrat and Hanken Grotesk pairing, original palette, and wordmark animation. The application error boundary, keyboard focus, and reduced-motion support are available. |
| 10 | Comprehensive local testing | Verified | Lint, build, client secret scan, automated tests, all seven catalog migration replays, and the MVP and real-OCR browser suites passed. Database and application API tests used synthetic data. |
| 10 | Live deployment and external integration verification | Blocked | The seven forward migrations require explicit approval. Live OAuth, signed upload/download, OpenRouter, and browser push still require the deployment configuration and an authorized verification environment. |

The browser prescreen controls normal intake. Direct API submissions can still enter pending review, and access requires administrator verification of the persisted COR. A trusted automated prequeue check would require an approved server-side OCR runtime.
