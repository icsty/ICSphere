# ICSphere live schema reconciliation

The catalog and migration history were exported from project `crzgazzspwarsbjvtfsl` and parsed locally. Both were valid UTF-8. Screening found no recognizable credential patterns, email addresses, or student-number literals. The raw CSVs are ignored.

Verified export fingerprints (SHA-256)

- Catalog `65e5eef6139024b66083973af0309d754566d5d3e30fd7f478baee037d8a4b68`
- Migration history `97f29e7bf1f2749555c2ecebbffd94d3edf95ae7c9208e13001bfdf9ad8407ad`

- The ledger records `20261108011115` and `20261108011301`. Manual registration is already present, including `manual_submission_id`, `registration_submit_manual`, and the seven-argument registration review function. Announcements already exist with the verified columns and constraints. Their live update trigger calls `set_updated_at()`. Review both unrecorded versions with the database owner before using a migration runner. Apply approved forward files explicitly through the SQL Editor.
- All eight application tables have RLS enabled. Authenticated users have owner SELECT policies on users, applications, profiles, and normalized schedules. Application and profile policies currently lack approval checks. The forward migration preserves the two columns the invoker approval predicate needs, closes direct access to other application columns, and requires approval for profile and normalized-schedule reads.
- The exported catalog has no Storage policies. Both existing buckets are private and both Storage tables have RLS enabled. Anonymous and authenticated roles have base Storage grants, so the approved forward file adds a restrictive policy specifically for the two ICSphere buckets. Server-mediated uploads and downloads use signed authorizations.
- Existing `academic_resources` already models links and files. Its `created_by` references `public.users.id`. Announcements use `auth.users.id` instead. The resource endpoint uses the existing table and 10 MiB bucket.
- The normalized schedule table and `registration_review_with_schedule` RPC are live and absent from the ledger. The RPC calls the review wrapper without the verified evidence required by manual approval. The current registration pipeline persists the reviewed schedule as application JSON. Use that as the schedule baseline and persist student corrections separately.
