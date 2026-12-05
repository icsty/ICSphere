# ICSphere MVP release handoff

The deployed MVP baseline is `309517f` from `release/mvp-integration`. It reconciles checkpoint `4ff4429` on `mvp-completion` with production commit `561dba3`. Vercel promoted deployment `dpl_AwxrW97K3T8XnVTDM1aFAe2JXExj` without rebuilding. The authorized Supabase project is `crzgazzspwarsbjvtfsl`. The seven forward migrations below were applied and verified during that release. The SQL and catalog exports record the completed release. The reminder fix requires only an application release.

## Before migration 1

1. Open the [ICSphere SQL Editor](https://supabase.com/dashboard/project/crzgazzspwarsbjvtfsl/sql/new) and verify the project reference in the dashboard URL. Compare current metadata using [inspect-existing-schema.sql](inspect-existing-schema.sql) against the [catalog reconciliation](live-schema-reconciliation.md). The reconciliation includes the recorded export fingerprints. Recheck the role grants, policies, RPC signatures, private bucket settings, and existing announcement update trigger.
2. Confirm GitHub `main` and Vercel Current Production still match the reviewed production commit. With staging approval, link a clean checkout of the reconciled commit to `icsty/ics-phere` and verify the four production Supabase variables listed below. Run `vercel deploy --prod --skip-domain` and confirm the staged build is Ready, the commit matches, the landing page loads, and `/api/registration` returns 401 without credentials. Leave the current production deployment on `ics-phere.vercel.app`. The previous handler's registration-document download can fail from migration 1 until promotion. Apply the seven changes in the agreed short release window. [Vercel staged production build](https://vercel.com/docs/cli/deploying-from-cli#deploying-a-staged-production-build)
3. Run these read-only statements separately so each result is visible. Expect the two recorded versions `20261108011115` and `20261108011301`, an empty collision result, and a counts row. An unexpected result needs reconciliation before approval. The historical manual-registration and announcement objects already exist despite the ledger gaps. Apply the forward files only. Record successful manual runs separately from that ledger.

```sql
select version from supabase_migrations.schema_migrations order by version;

select candidate
from (values
  ('public.enrollment_guides'), ('public.student_schedule_corrections'),
  ('public.announcement_revisions'), ('public.assistant_usage'),
  ('public.reminder_preferences'), ('public.push_subscriptions'),
  ('public.reminder_deliveries')
) as pending(candidate)
where to_regclass(candidate) is not null
union all
select 'public.announcements.' || column_name
from information_schema.columns
where table_schema = 'public' and table_name = 'announcements'
  and column_name in ('external_url', 'attachment_resource_id', 'priority_rank')
union all
select 'storage.buckets/' || id
from storage.buckets where id = 'profile-photos' or name = 'profile-photos'
union all
select 'storage.objects/' || policyname
from pg_policies
where schemaname = 'storage' and tablename = 'objects'
  and policyname in ('icsphere_private_files_via_server', 'icsphere_profile_photos_via_server')
union all
select 'public.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname in ('record_announcement_revision', 'consume_assistant_request')
union all
select 'public.announcements/announcement_revision'
from pg_trigger
where tgrelid = 'public.announcements'::regclass and tgname = 'announcement_revision';

select
  (select count(*) from public.users where role = 'STUDENT') as students,
  (select count(*) from public.registration_applications) as applications,
  (select count(*) from public.registration_applications where status = 'approved') as approved_applications,
  (select count(*) from public.student_profiles) as profiles,
  (select count(*) from public.student_schedule_entries) as schedule_entries,
  (select count(*) from public.announcements) as announcements,
  (select count(*) from public.academic_resources) as resources,
  (select count(*) from storage.objects where bucket_id = 'registration-documents') as registration_files,
  (select count(*) from storage.objects where bucket_id = 'academic-resources') as resource_files;
```

## SQL Editor execution order

For each row, obtain separate explicit approval, open a new SQL Editor tab in the verified project, and paste the entire linked migration including its transaction. Run it once, then use the corresponding read-only verification block in a separate tab. Run the verification statements separately when there is more than one result. Record the version and result. Stop at an error or unexpected result and inspect the catalog before retrying. Rerun the aggregate counts after migration 7 and before serving checkpoint traffic. Expect the same counts during a quiet window. Reconcile any concurrent legitimate activity before continuing.

| Step | Forward file | API compatibility and main risk |
|---|---|---|
| 1 | [20261205090000](../../supabase/migrations/20261205090000_harden_student_data_access.sql) | The invoker approval predicate needs application `auth_user_id` and `status` and the existing owner policies. The updated registration API checks approval with the student's token and loads their document path with its service client. Direct legacy access loses application data and unapproved profile/schedule access. Resource and announcement handlers use service-role requests. Both existing buckets are private and each signed file operation is authorized server-side. [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control) |
| 2 | [20261205091000](../../supabase/migrations/20261205091000_enrollment_guides.sql) | `/api/enrollment` needs a new, initially empty table. `updated_by` uses the portal account ID from `public.users`. The handler filters drafts for students. |
| 3 | [20261205092000](../../supabase/migrations/20261205092000_schedule_corrections.sql) | `/api/schedule` and the reminder job use this separate table, keyed to the existing application UUID and version. Previously submitted academic JSON remains the schedule baseline. The table starts empty. |
| 4 | [20261205093000](../../supabase/migrations/20261205093000_announcement_publication.sql) | The revised feed selects the new columns and sorts by generated priority. The FK uses existing resource IDs. The generated stored column can rewrite and lock the announcements table. The existing timestamp trigger stays active; the new trigger records an already-public row before its update or deletion. Existing announcements acquire a computed rank and empty link/attachment fields. |
| 5 | [20261205094000](../../supabase/migrations/20261205094000_private_profile_photos.sql) | `/api/avatar` uses the new private bucket. The bucket accepts JPEGs up to 512 KiB. Direct client operations are restricted while server operations use the service client. |
| 6 | [20261205095000](../../supabase/migrations/20261205095000_assistant_quota.sql) | `/api/assistant` calls an invoker RPC with the service role. The function permits 12 requests per account in a one-hour window and the handler uses the built-in guide when the quota or provider is unavailable. |
| 7 | [20261205100000](../../supabase/migrations/20261205100000_class_reminders.sql) | The reminder APIs need the three tables and the job also needs step 3. Foreign keys expose the portal-account relationship to PostgREST. The primary key reserves each occurrence per subscription. Preferences start off and push starts without subscribers. |

### 1. Student access

Expect true for the positive permission checks, false for the two direct denial checks, exactly two authenticated-readable application columns, and three policy rows reflecting the two approval checks and the restrictive Storage policy.

```sql
select
  has_column_privilege('authenticated', 'public.registration_applications', 'auth_user_id', 'SELECT')
    and has_column_privilege('authenticated', 'public.registration_applications', 'status', 'SELECT') as approval_columns_readable,
  has_function_privilege('authenticated', 'public.is_approved_student()', 'EXECUTE') as approval_rpc_callable,
  has_table_privilege('authenticated', 'public.registration_applications', 'SELECT') as client_table_select,
  has_any_column_privilege('anon', 'public.registration_applications', 'SELECT') as anon_application_read,
  has_column_privilege('service_role', 'public.registration_applications', 'document_path', 'SELECT')
    and has_table_privilege('service_role', 'public.academic_resources', 'SELECT')
    and has_table_privilege('service_role', 'public.announcements', 'SELECT') as server_reads_preserved;

select column_name
from information_schema.columns
where table_schema = 'public' and table_name = 'registration_applications'
  and has_column_privilege('authenticated', 'public.registration_applications', column_name, 'SELECT')
order by column_name;

select policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where (schemaname = 'public' and policyname in ('profiles_read_own', 'student_schedule_read_own'))
   or (schemaname = 'storage' and policyname = 'icsphere_private_files_via_server')
order by policyname;
```

### 2. Enrollment guides

Expect all booleans true.

```sql
select relrowsecurity as rls,
  not has_any_column_privilege('anon', oid, 'SELECT')
    and not has_any_column_privilege('authenticated', oid, 'SELECT') as client_reads_denied,
  has_table_privilege('service_role', oid, 'SELECT')
    and has_table_privilege('service_role', oid, 'INSERT')
    and has_table_privilege('service_role', oid, 'UPDATE') as server_access,
  to_regclass('public.enrollment_guides_publication') is not null as publication_index
from pg_class where oid = 'public.enrollment_guides'::regclass;
```

### 3. Schedule corrections

Expect all booleans true and a foreign key from `application_id` to `registration_applications(id)`.

```sql
select relrowsecurity as rls,
  not has_any_column_privilege('anon', oid, 'SELECT')
    and not has_any_column_privilege('authenticated', oid, 'SELECT') as client_reads_denied,
  has_table_privilege('service_role', oid, 'SELECT')
    and has_table_privilege('service_role', oid, 'INSERT')
    and has_table_privilege('service_role', oid, 'UPDATE') as server_access
from pg_class where oid = 'public.student_schedule_corrections'::regclass;

select pg_get_constraintdef(oid)
from pg_constraint
where conrelid = 'public.student_schedule_corrections'::regclass and contype = 'f';
```

### 4. Announcement publication

Expect true for RLS and service access, false for both client checks, both triggers enabled, and ranks of 3 for urgent, 2 for important, and 1 for regular. The rank query can be empty if there are no existing announcements.

```sql
select relrowsecurity as revision_rls,
  has_table_privilege('service_role', oid, 'SELECT') as server_can_read_history,
  has_any_column_privilege('authenticated', oid, 'SELECT') as client_can_read_history,
  has_function_privilege('authenticated', 'public.record_announcement_revision()', 'EXECUTE') as client_can_execute_trigger_function
from pg_class where oid = 'public.announcement_revisions'::regclass;

select column_name, is_generated
from information_schema.columns
where table_schema = 'public' and table_name = 'announcements'
  and column_name in ('external_url', 'attachment_resource_id', 'priority_rank')
order by column_name;

select tgname, tgenabled, pg_get_triggerdef(oid) as definition
from pg_trigger where tgrelid = 'public.announcements'::regclass and not tgisinternal
order by tgname;

select priority, priority_rank, count(*) from public.announcements
group by priority, priority_rank order by priority_rank;
```

### 5. Profile photos

Expect one private bucket with limit `524288`, MIME list `image/jpeg`, and one restrictive policy with both client roles.

```sql
select id, public, file_size_limit, allowed_mime_types
from storage.buckets where id = 'profile-photos';

select permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'storage' and tablename = 'objects'
  and policyname = 'icsphere_profile_photos_via_server';
```

### 6. Assistant quota

Expect `service_can_execute`, `usage_rls`, and `service_can_update_usage` true. The three client checks and `security_definer` should be false.

```sql
select
  has_function_privilege('service_role', p.oid, 'EXECUTE') as service_can_execute,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute,
  p.prosecdef as security_definer,
  c.relrowsecurity as usage_rls,
  has_any_column_privilege('authenticated', c.oid, 'SELECT') as client_can_read_usage,
  has_table_privilege('service_role', c.oid, 'UPDATE') as service_can_update_usage
from pg_proc p cross join pg_class c
where p.oid = 'public.consume_assistant_request(uuid)'::regprocedure
  and c.oid = 'public.assistant_usage'::regclass;
```

### 7. Reminders

Expect three rows with RLS enabled, direct client reads denied, and all required server access. Supabase project defaults can grant the service role additional privileges. Expect the deliveries primary key on `(subscription_id, class_key)` and a foreign key from subscriptions to `public.users(id)`. [Supabase default privileges](https://supabase.com/docs/guides/api/securing-your-api#default-privileges)

```sql
select c.relname, c.relrowsecurity as rls,
  has_any_column_privilege('anon', c.oid, 'SELECT') as anon_read,
  has_any_column_privilege('authenticated', c.oid, 'SELECT') as authenticated_read,
  has_table_privilege('service_role', c.oid, 'SELECT')
    and has_table_privilege('service_role', c.oid, 'INSERT')
    and (c.relname = 'reminder_deliveries' or has_table_privilege('service_role', c.oid, 'UPDATE'))
    and (c.relname = 'reminder_preferences' or has_table_privilege('service_role', c.oid, 'DELETE'))
    as required_server_access
from pg_class c where c.oid in (
  'public.reminder_preferences'::regclass, 'public.push_subscriptions'::regclass,
  'public.reminder_deliveries'::regclass
)
order by c.relname;

select conrelid::regclass as relation, pg_get_constraintdef(oid) as definition
from pg_constraint
where (conrelid = 'public.reminder_deliveries'::regclass and contype in ('p', 'f'))
   or (conrelid = 'public.push_subscriptions'::regclass and contype in ('f', 'u'))
order by relation, contype;
```

## Rollback

A failed transactional migration should leave its pre-run state. Confirm in the catalog. If the checkpoint deployment fails after successful SQL, prefer a compatible deployment that uses the new registration handler. Rolling back to an older deployment reintroduces its dependency on direct access to `document_path` and serves the configuration from that deployment. [Vercel instant rollback](https://vercel.com/docs/instant-rollback)

**Migration 1 emergency rollback, for separate explicit approval only.** This uses the exported baseline and reopens legacy authenticated access to each user's own full application, including their document path. Use it only after comparing the preflight catalog with the baseline and deciding that the old handler needs access. The export already gave only the service role access to resources and announcements, so this rollback requires no additional grants on those tables.

```sql
begin;
revoke select (auth_user_id, status) on public.registration_applications from authenticated;
grant select on public.registration_applications to authenticated;

alter policy profiles_read_own on public.student_profiles
  using (user_id in (
    select users.id from public.users where users.auth_user_id = (select auth.uid())
  ));

alter policy student_schedule_read_own on public.student_schedule_entries
  using (user_id in (
    select u.id from public.users u
    where u.auth_user_id = (select auth.uid()) and u.status = 'ACTIVE' and u.role = 'STUDENT'
  ));

drop policy icsphere_private_files_via_server on storage.objects;
commit;
```

**Migration 4 trigger mitigation, for separate explicit approval only.** If the revision trigger blocks announcement edits, pause announcement changes and diagnose the error. If necessary, temporarily disable revision recording. Announcement updates and deletes during that period will have a gap in their revision history.

```sql
alter table public.announcements disable trigger announcement_revision;
```

After repair and approval, resume revision recording and rerun verification 4.

```sql
alter table public.announcements enable trigger announcement_revision;
```

For steps 2–7, retain additive tables, columns, and files on an application rollback so any new guides, edits, revisions, photos, preferences, and delivery history survive. Pause cron-job.org before rolling back the reminder handler. The built-in help guide is available on the checkpoint with OpenRouter unconfigured. Preserve the recorded catalog and pause writes if recovery requires changes beyond these SQL blocks.

## Deployment and live checks

1. Before staging, confirm `SUPABASE_URL` and `VITE_SUPABASE_URL` are set to `https://crzgazzspwarsbjvtfsl.supabase.co` for Production. Use that project's service-role key for server-only `SUPABASE_SERVICE_ROLE_KEY` and its publishable key for `VITE_SUPABASE_PUBLISHABLE_KEY`. Confirm Supabase Auth Site URL and the exact app redirect, `https://ics-phere.vercel.app/`, plus the exact staged origin root if testing OAuth there. The existing Google provider uses the ICSphere Supabase callback. [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
2. Set server-only `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` to a model with eligible providers under the app's `data_collection: deny` policy. Confirm an approved student's preset help topic returns `source: "ai"`; `source: "guide"` confirms the fallback only. The handler sends the catalog help text to OpenRouter. [OpenRouter quickstart](https://openrouter.ai/docs/quickstart)
3. Configure Web Push and the scheduler using the [class reminder procedure below](#class-reminder-setup-and-delivery-test).
4. The reconciled release `309517f` from `release/mvp-integration` was promoted after all seven SQL verifications and the aggregate count checks. Record the reviewed commit and the Vercel deployment ID for any approved follow-up release. Verify a deep link and the signed-out boundary after promotion. A deployment must pick up any environment changes before enabling the scheduler. [Vercel promotion](https://vercel.com/docs/deployments/promoting-a-deployment)
5. Preserve the completed seven-migration state and obtain explicit approval before promoting a follow-up production build.
6. Use approved accounts on production for read-oriented checks. Verify Google sign-in and return to the exact origin, approved student dashboard and schedule, profile and own COR download, admin registration list and document access, published announcements, enrollment guides, and signed published resource downloads. Check the applicant boundary and student denial of admin routes. Exercise registration submission and approval, schedule correction, publication transitions in Philippine time, avatar writes, reminder opt-in, and delivery against synthetic records in an authorized isolated environment. Verify startup, keyboard access, Light/Dark/System, and a mobile viewport on the live domain.

Local checks use `npm run lint`, `npm run build`, `npm test`, `node tests/check-client-secrets.mjs`, and `node tests/catalog-migrations.mjs`. The last command replays the seven forward files in memory from the redacted export and can use an existing PGlite install via `ICSPHERE_PGLITE_PATH`. With Vite and isolated Chrome on port 9228, run `tests/browser-registration.mjs` and `tests/browser-mvp.mjs` sequentially. These checks use synthetic fixtures.

## Class reminder setup and delivery test

### Vercel configuration

1. Open the `icsty/ics-phere` project in Vercel and go to **Settings → Environment Variables**. Use separate test values for a test deployment with authorized isolated data. For Production, generate one stable P-256 VAPID pair in a private terminal with `npx --no-install web-push generate-vapid-keys --json`. Generate a 64-character scheduler secret with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. Keep the values in your password manager and enter them directly in the services that need them.
2. Add the four variables to the intended environment. Leave all four without a `VITE_` prefix. [Vercel environment variables](https://vercel.com/docs/environment-variables) · [Vercel secret settings](https://vercel.com/docs/environment-variables/sensitive-environment-variables)

   | Name | Value | Vercel setting |
   |---|---|---|
   | `VAPID_PUBLIC_KEY` | Generated public key | Config |
   | `VAPID_PRIVATE_KEY` | Matching private key | Secret |
   | `VAPID_SUBJECT` | `mailto:` followed by a monitored project contact address | Config |
   | `ICS_CRON_SECRET` | Generated 64-character hex string | Secret |

3. Have the project owner approve and release a build containing the reminder fix after the variables are saved. Existing deployments retain their original environment. On the configured deployment, an unauthenticated request to `/api/reminder-job` should return JSON HTTP `401`. JSON HTTP `503` with `Scheduled reminders are unavailable.` means the handler loaded and its configuration check failed. A Vercel `FUNCTION_INVOCATION_FAILED` requires the deployment's runtime logs. [Vercel function logs](https://vercel.com/docs/functions/logs)

### cron-job.org configuration

1. In the console, create a job for the approved HTTPS origin ending in `/api/reminder-job`. The production URL is `https://ics-phere.vercel.app/api/reminder-job`. Set it to every minute in `Asia/Manila`. Keep automatic execution disabled during setup.
2. In the advanced request settings choose `POST`, leave the body empty, and add an `Authorization` header whose value is `Bearer ` followed by the exact `ICS_CRON_SECRET`. Run a manual test on the authorized test origin first. HTTP `200` with `scannedAll: true` and `attempted: 0` confirms the scheduler can reach the handler and the handler scanned the queue. A delivery needs an eligible class and a subscribed device. Check that the run fits the scheduler's timeout before enabling automatic execution. [Creating cron jobs](https://docs.cron-job.org/creating-cron-jobs.html) · [Scheduler timeout](https://cron-job.org/en/faq/)

### Controlled end-to-end test

1. Use an authorized, isolated test setup with one synthetic approved student, one subscribed device, and a class on the test student's effective schedule. Keep live registration records outside the test. Use a supported browser on the test HTTPS origin. Choose a class starting a few minutes ahead in `Asia/Manila` with a five-minute lead time.
2. In **My Schedule → Class reminders**, turn on dashboard reminders, choose five minutes, and save. Reload and check both settings. Open the dashboard and confirm **Class soon** appears for the intended class. Enable browser reminders, grant permission, and confirm `/sw.js` is active. Keep the browser running with the tab in the background.
3. Within the lead window and before class starts, run the test job once. Record the time in Philippine time, the HTTP result, and aggregate counters. Expect `attempted: 1`, `delivered: 1`, and `scannedAll: true`. Verify one device notification with the generic reminder text. Click it and confirm it opens **My Schedule**. The delivery counter records provider acceptance. The visible device notification confirms receipt.
4. Run the job again before class starts. Expect zero new attempts or deliveries for that occurrence and no duplicate notification. Disable browser reminders through **My Schedule**, then confirm the subscription is gone and the test device receives no alert for a later eligible occurrence. Pause the test job and restore the test account's reminder preferences.
