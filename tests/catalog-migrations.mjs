// Rebuild the redacted public catalog in memory using a local PGlite installation.
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

function readCsv(content) {
  return [...content.trim().matchAll(/(?:^|\r?\n)(?:"([^"]+)"|([a-z_]+)),("(?:""|[^"])*")(?=\r?\n|$)/g)]
    .map(([, quoted, plain, payload]) => [quoted || plain, JSON.parse(payload.slice(1, -1).replaceAll('""', '"'))])
}

const modulePath = process.env.ICSPHERE_PGLITE_PATH || 'output/registration/db-check/node_modules/@electric-sql/pglite/dist/index.js'
const { PGlite } = await import(pathToFileURL(resolve(modulePath)).href)
const csv = await readFile('docs/database/live-schema-catalog.csv', 'utf8')
const catalog = Object.fromEntries(readCsv(csv))
assert.equal(Object.keys(catalog).length, 12)
const ident = value => `"${value.replaceAll('"', '""')}"`
const table = (schema, name) => `${ident(schema)}.${ident(name)}`
const db = new PGlite()
const student = '00000000-0000-4000-8000-000000000001'
const outsider = '00000000-0000-4000-8000-000000000002'
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text);
    grant usage on schema auth, storage to anon, authenticated, service_role;
    create function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end; $$;
  `)
  for (const entry of catalog.public_tables) {
    assert.equal(entry.table_schema, 'public')
    const columns = catalog.public_columns.filter(column => column.table_name === entry.table_name).map(column => [
      ident(column.column_name), column.data_type,
      column.is_nullable === 'NO' ? 'not null' : '',
      column.column_default ? `default ${column.column_default}` : '',
    ].join(' '))
    await db.exec(`create table ${table('public', entry.table_name)} (${columns.join(',')})`)
  }
  for (const constraint of [...catalog.constraints].sort((a, b) => Number(a.constraint_type === 'f') - Number(b.constraint_type === 'f'))) {
    await db.exec(`alter table ${table('public', constraint.table_name)} add constraint ${ident(constraint.constraint_name)} ${constraint.definition}`)
  }
  for (const { id, name, public: visibility, file_size_limit, allowed_mime_types } of catalog.storage_buckets) {
    await db.query('insert into storage.buckets values($1,$2,$3,$4,$5)', [id, name, visibility, file_size_limit, allowed_mime_types])
  }
  for (const entry of catalog.row_security) {
    if (entry.rls_enabled) await db.exec(`alter table ${table(entry.table_schema, entry.table_name)} enable row level security`)
  }
  for (const policy of catalog.policies) {
    assert.equal(policy.cmd, 'SELECT')
    await db.exec(`create policy ${ident(policy.policyname)} on ${table(policy.schemaname, policy.tablename)}
      for select to ${policy.roles.map(ident).join(',')} using (${policy.qual})`)
  }
  for (const grant of catalog.table_grants) {
    assert.ok(['anon', 'authenticated', 'service_role'].includes(grant.grantee))
    assert.ok(['SELECT', 'INSERT', 'UPDATE', 'REFERENCES', 'DELETE', 'TRIGGER', 'TRUNCATE'].includes(grant.privilege_type))
    await db.exec(`grant ${grant.privilege_type} on ${table(grant.table_schema, grant.table_name)} to ${ident(grant.grantee)}`)
  }
  await db.exec(catalog.functions.find(entry => entry.function_name === 'is_approved_student').definition)
  await db.exec(`
    revoke all on function public.is_approved_student() from public;
    grant execute on function public.is_approved_student() to authenticated, service_role;
    create trigger announcements_updated_at before update on announcements for each row execute function set_updated_at();
  `)
  const files = (await readdir('supabase/migrations')).filter(file => /^20261205\d{6}_/.test(file)).sort()
  assert.equal(files.length, 7)
  for (const file of files) await db.exec(await readFile(`supabase/migrations/${file}`, 'utf8'))

  await db.query('insert into auth.users values ($1),($2)', [student, outsider])
  await db.query("insert into users(id,auth_user_id,email,status) values($1,$1,'a@synthetic.invalid','ACTIVE'),($2,$2,'b@synthetic.invalid','RESTRICTED')", [student, outsider])
  await db.query("insert into registration_applications(id,auth_user_id,status,manual_submission_id,personal,academic,original,document_path) values($1,$1,'approved',$1,'{}','{}','{}','synthetic/a.jpg'),($2,$2,'pending',$2,'{}','{}','{}','synthetic/b.jpg')", [student, outsider])
  await db.query('insert into student_profiles(user_id) values($1),($2)', [student, outsider])
  await db.query("insert into student_schedule_entries(user_id,application_id,subject_code,subject_description,day_of_week,start_time,end_time) values ($1,$1,'TEST1','Synthetic','Monday','09:00','10:00')", [student])
  await db.exec(`
    insert into storage.buckets(id,name,public) values ('synthetic-public','synthetic-public',true);
    insert into storage.objects(bucket_id,name) values
      ('academic-resources','x.pdf'),('registration-documents','x.jpg'),('profile-photos','avatar.jpg'),('synthetic-public','allowed');
    create policy synthetic_permissive on storage.objects for select to authenticated using (true);
  `)
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [student])
  await db.exec('set role authenticated')
  assert.equal((await db.query('select is_approved_student() as approved')).rows[0].approved, true)
  await assert.rejects(db.query('select academic from registration_applications'), /permission denied/)
  assert.equal((await db.query('select status from registration_applications')).rows.length, 1)
  assert.equal((await db.query('select user_id from student_profiles')).rows.length, 1)
  assert.equal((await db.query('select user_id from student_schedule_entries')).rows.length, 1)
  assert.deepEqual((await db.query('select bucket_id from storage.objects')).rows, [{ bucket_id: 'synthetic-public' }])
  for (const name of ['academic_resources', 'enrollment_guides', 'student_schedule_corrections', 'announcement_revisions', 'push_subscriptions']) {
    await assert.rejects(db.query(`select * from ${ident(name)}`), /permission denied/)
  }
  await db.exec('reset role')
  await db.query("update users set status='DEACTIVATED' where id=$1", [student])
  await db.exec('set role authenticated')
  assert.equal((await db.query('select is_approved_student() as approved')).rows[0].approved, false)
  assert.equal((await db.query('select user_id from student_profiles')).rows.length, 0)
  assert.equal((await db.query('select user_id from student_schedule_entries')).rows.length, 0)

  await db.exec('set role service_role')
  await db.query("insert into academic_resources(id,title,category,resource_type,external_url,created_by) values($1,'Link','Guide','link','https://example.invalid',$1)", [student])
  await db.query("insert into enrollment_guides(academic_term,title,instructions,updated_by) values('Synthetic term','Guide','Procedure',$1)", [student])
  await db.query("insert into student_schedule_corrections(application_id,application_version,revision,corrections) values($1,1,1,'{}')", [student])
  await db.query("insert into announcements(id,title,message,priority,status,published_at,created_by) values($1,'Original','Body','urgent','published',now(),$1)", [student])
  await db.query("update announcements set title='Updated' where id=$1", [student])
  const revision = (await db.query('select snapshot from announcement_revisions')).rows[0]
  assert.equal(revision.snapshot.title, 'Original')
  assert.equal((await db.query('select priority_rank from announcements')).rows[0].priority_rank, 3)
  for (let i = 0; i < 13; i++) {
    const used = await db.query('select consume_assistant_request($1) as accepted', [student])
    assert.equal(used.rows[0].accepted, i < 12)
  }
  await db.query("insert into reminder_preferences(user_id,in_app,lead_minutes) values($1,true,10)", [student])
  await db.query("insert into push_subscriptions(id,user_id,endpoint,p256dh,auth) values($1,$1,'https://fcm.googleapis.com/synthetic','synthetic','synthetic')", [student])
  await db.query("insert into reminder_deliveries(subscription_id,class_key) values($1,'synthetic')", [student])
  await assert.rejects(db.query("insert into reminder_deliveries(subscription_id,class_key) values($1,'synthetic')", [student]), /duplicate key/)
  console.log(`Applied ${files.length} forward migrations to the in-memory catalog. RLS, private Storage, revisions, quotas, and delivery deduplication passed with synthetic data.`)
} finally {
  await db.close()
}
