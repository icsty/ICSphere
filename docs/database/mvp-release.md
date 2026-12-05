# ICSphere MVP release handoff

## Approval sequence

1. Confirm project `crzgazzspwarsbjvtfsl` and review the [catalog reconciliation](live-schema-reconciliation.md). Preserve the production exports and student records.
2. Obtain explicit approval before applying the seven `20261205*` forward files in `supabase/migrations`, in filename order. Each file is transactional. The first file changes direct application and Storage access. Coordinate it with the Phase 1 registration API that loads document paths server-side. The revised announcement API needs the publication migration before it receives traffic.
3. Apply the approved files explicitly in the ICSphere SQL Editor. The live ledger omits versions whose objects already exist. Avoid automatic migration replay until the project owner reviews that drift.
4. Verify the catalog after each approved change. Deploy the matching app and functions in the same release window.

## Deployment configuration

Set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_PUBLISHABLE_KEY` for the authorized project. Configure exact Google OAuth redirect URLs for the deployment origin.

Set server-only `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` to enable supported catalog explanations. The built-in help guide remains available without external configuration.

Set server-only `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, and `ICS_CRON_SECRET` for browser push. Use a random cron secret of at least 32 characters and schedule an HTTPS POST to `/api/reminder-job` once per minute with the secret in the Bearer header. In-app reminders use the stored account preferences. Inspect counts from the authenticated job response and the `scannedAll` flag. Delivery is best effort. The sender reserves each occurrence per device before transmission to prevent duplicate alerts.

Admin file uploads use a signed upload URL for the existing 10 MiB resource bucket. For announcement attachments, publish the file in Manage Academic Resources and select it in Manage Announcements.

## Checks before demonstration

- Run `npm run lint`, `npm run build`, `npm test`, and `node tests/check-client-secrets.mjs`.
- Run `node tests/catalog-migrations.mjs` with the redacted local catalog and PGlite. Set `ICSPHERE_PGLITE_PATH` if the module is installed outside the existing ignored test directory. This test uses only an in-memory database and synthetic rows.
- Exercise `tests/browser-registration.mjs` and `tests/browser-mvp.mjs` with Vite and isolated headless Chrome on port 9228. The browser checks use synthetic API fixtures.
- On the approved deployment, verify sign-in, the student and administrator routes, and authorized reads using approved accounts. Exercise registration writes, publication, reminders, and negative authorization cases with synthetic records in an authorized isolated environment.
- Verify scheduled notices before and after their publication time in Philippine time. Confirm files open through the signed download link and draft resources stay private. Confirm optional AI and push using their configured providers.
