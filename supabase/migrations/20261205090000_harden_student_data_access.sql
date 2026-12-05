-- Target confirmed from the ICSphere catalog export: crzgazzspwarsbjvtfsl.
-- Review and obtain approval before applying this forward-only migration.
begin;

-- The SECURITY INVOKER approval predicate needs these two application columns
-- through the existing owner policy. The registration API serves other fields.
revoke select on public.registration_applications from authenticated;
revoke select (id, version, screening_id, manual_submission_id, personal, academic, original,
  document_path, submitted_at, reviewed_at, reviewed_by, review_reason)
  on public.registration_applications from authenticated;
grant select (auth_user_id, status) on public.registration_applications to authenticated;

alter policy profiles_read_own on public.student_profiles
  using ((select public.is_approved_student()) and user_id in (
    select id from public.users where auth_user_id = (select auth.uid())
  ));

alter policy student_schedule_read_own on public.student_schedule_entries
  using ((select public.is_approved_student()) and user_id in (
    select id from public.users where auth_user_id = (select auth.uid())
  ));

-- These tables are accessed through authenticated server handlers.
revoke all on public.academic_resources, public.announcements from public, anon, authenticated;

-- The catalog shows RLS enabled on storage.objects with no client policies.
-- Preserve those protections even if a permissive policy is added in future.
create policy icsphere_private_files_via_server on storage.objects
  as restrictive for all to anon, authenticated
  using (bucket_id not in ('registration-documents', 'academic-resources'))
  with check (bucket_id not in ('registration-documents', 'academic-resources'));

commit;
