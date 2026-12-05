-- ICSphere only: crzgazzspwarsbjvtfsl.
-- Verify the project reference in Supabase before running this in its SQL Editor.
-- Metadata only. Run the entire query and export the single result grid as CSV.
-- Review definition fields for sensitive literals before sharing the export.

with
public_tables as (
  select table_schema, table_name, table_type
  from information_schema.tables
  where table_schema = 'public'
  order by table_name
),
public_columns as (
  select table_name, ordinal_position, column_name, data_type, udt_name,
         is_nullable, column_default
  from information_schema.columns
  where table_schema = 'public'
  order by table_name, ordinal_position
),
row_security as (
  select n.nspname as table_schema, c.relname as table_name, c.relrowsecurity as rls_enabled,
         c.relforcerowsecurity as rls_forced
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where (n.nspname = 'public' or (n.nspname = 'storage' and c.relname in ('buckets', 'objects')))
    and c.relkind in ('r', 'p')
  order by n.nspname, c.relname
),
policies as (
  select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
  from pg_policies
  where schemaname in ('public', 'storage')
  order by schemaname, tablename, policyname
),
constraints as (
  select conrelid::regclass::text as table_name, conname as constraint_name,
         contype as constraint_type, pg_get_constraintdef(oid) as definition
  from pg_constraint
  where connamespace = 'public'::regnamespace
  order by table_name, constraint_name
),
indexes as (
  select tablename, indexname, indexdef
  from pg_indexes
  where schemaname = 'public'
  order by tablename, indexname
),
triggers as (
  select event_object_schema, event_object_table, trigger_name,
         event_manipulation, action_timing, action_statement
  from information_schema.triggers
  where event_object_schema = 'public'
     or (event_object_schema = 'auth' and event_object_table = 'users')
  order by event_object_schema, event_object_table, trigger_name
),
functions as (
  select p.proname as function_name,
         pg_get_function_identity_arguments(p.oid) as arguments,
         p.prosecdef as security_definer,
         pg_get_functiondef(p.oid) as definition,
         has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute,
         has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_can_execute
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f'
    and (p.proname ~ '^registration_' or p.proname in ('is_approved_student', 'set_announcement_updated_at'))
  order by function_name, arguments
),
table_grants as (
  select table_schema, table_name, grantee, privilege_type
  from information_schema.table_privileges
  where (table_schema = 'public' or (table_schema = 'storage' and table_name in ('buckets', 'objects')))
    and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')
  order by table_schema, table_name, grantee, privilege_type
),
column_grants as (
  select table_schema, table_name, column_name, grantee, privilege_type
  from information_schema.column_privileges
  where (table_schema = 'public' or (table_schema = 'storage' and table_name in ('buckets', 'objects')))
    and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')
  order by table_schema, table_name, column_name, grantee, privilege_type
),
storage_buckets as (
  select id, name, public, file_size_limit, allowed_mime_types
  from storage.buckets
  order by name
)
select section, metadata
from (values
  ('public_tables', (select coalesce(jsonb_agg(r), '[]'::jsonb) from public_tables r)),
  ('public_columns', (select coalesce(jsonb_agg(r), '[]'::jsonb) from public_columns r)),
  ('row_security', (select coalesce(jsonb_agg(r), '[]'::jsonb) from row_security r)),
  ('policies', (select coalesce(jsonb_agg(r), '[]'::jsonb) from policies r)),
  ('constraints', (select coalesce(jsonb_agg(r), '[]'::jsonb) from constraints r)),
  ('indexes', (select coalesce(jsonb_agg(r), '[]'::jsonb) from indexes r)),
  ('triggers', (select coalesce(jsonb_agg(r), '[]'::jsonb) from triggers r)),
  ('functions', (select coalesce(jsonb_agg(r), '[]'::jsonb) from functions r)),
  ('table_grants', (select coalesce(jsonb_agg(r), '[]'::jsonb) from table_grants r)),
  ('column_grants', (select coalesce(jsonb_agg(r), '[]'::jsonb) from column_grants r)),
  ('storage_buckets', (select coalesce(jsonb_agg(r), '[]'::jsonb) from storage_buckets r)),
  ('migration_history', jsonb_build_object('available', to_regclass('supabase_migrations.schema_migrations') is not null))
) as catalog(section, metadata);

-- If migration_history.available is true, export these versions separately:
-- select version from supabase_migrations.schema_migrations order by version;
