-- Forward migration for private COR submission and manual review.
alter table public.registration_applications alter column screening_id drop not null;
alter table public.registration_applications add column manual_submission_id uuid;
alter table public.registration_applications add constraint registration_application_source
  check ((screening_id is null) <> (manual_submission_id is null));

create function public.registration_submit_manual(
  p_auth uuid, p_email text, p_submission uuid, p_personal jsonb, p_path text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare u public.users; a public.registration_applications;
begin
  if p_submission is null or p_email is null or p_email !~ '^202[0-9]-[0-9]{6}@rtu[.]edu[.]ph$'
     or p_personal->>'studentNumber' is distinct from split_part(p_email,'@',1)
     or p_path is null or p_path !~ ('^' || p_auth::text || '/manual/[0-9a-f-]{36}[.](pdf|jpg|png)$')
  then raise exception 'Invalid registration identity'; end if;
  insert into public.users(auth_user_id,email) values(p_auth,p_email) on conflict(auth_user_id) do nothing;
  select * into u from public.users where auth_user_id=p_auth for update;
  if u.role <> 'STUDENT' or u.status <> 'RESTRICTED' or lower(u.email) is distinct from p_email
  then raise exception 'Account cannot submit'; end if;
  select * into a from public.registration_applications where auth_user_id=p_auth for update;
  if a.status='pending' and a.manual_submission_id=p_submission then return false; end if;
  if a.manual_submission_id=p_submission then raise exception 'Submission already reviewed'; end if;
  if a.id is not null and a.status <> 'rejected' then raise exception 'Application cannot be changed'; end if;
  insert into public.registration_applications(auth_user_id,status,manual_submission_id,personal,academic,original,document_path)
  values(p_auth,'pending',p_submission,p_personal,
    '{"schoolYearSemester":"","courseNumber":"","section":"","totalUnits":"","subjects":[]}', '{}', p_path)
  on conflict(auth_user_id) do update set status='pending',version=registration_applications.version+1,
    screening_id=null,manual_submission_id=excluded.manual_submission_id,personal=excluded.personal,
    academic=excluded.academic,original=excluded.original,document_path=excluded.document_path,
    submitted_at=now(),reviewed_at=null,reviewed_by=null,review_reason=null;
  return true;
end $$;

-- Keep the existing transactional audit/profile updates behind the new review checks.
alter function public.registration_review(uuid,uuid,integer,text,text) rename to registration_record_decision;
revoke all on function public.registration_record_decision(uuid,uuid,integer,text,text) from service_role;

create function public.registration_review(
  p_admin uuid, p_id uuid, p_version integer, p_decision text, p_reason text,
  p_evidence jsonb default null, p_academic jsonb default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare administrator public.users; u public.users; a public.registration_applications;
begin
  select * into administrator from public.users where auth_user_id=p_admin for share;
  if administrator.id is null or administrator.role <> 'ADMIN' or administrator.status <> 'ACTIVE'
  then raise exception 'Administrator required'; end if;
  select u2.* into u from public.users u2 join public.registration_applications a2 on a2.auth_user_id=u2.auth_user_id
    where a2.id=p_id for update of u2;
  select * into a from public.registration_applications where id=p_id for update;
  if a.id is null or a.version is distinct from p_version then raise exception 'Stale application'; end if;
  if a.manual_submission_id is not null and p_decision='approved' then
    if a.status <> 'pending' or u.id is null
       or p_evidence->>'studentNumber' is distinct from a.personal->>'studentNumber'
       or p_evidence->>'studentNumber' is distinct from split_part(lower(u.email),'@',1)
       or p_evidence->>'programCode' is distinct from 'BSINFOTECH'
       or nullif(btrim(p_academic->>'schoolYearSemester'),'') is null
       or jsonb_typeof(p_academic->'subjects') is distinct from 'array'
    then raise exception 'Verified COR and academic data required'; end if;
    if jsonb_array_length(p_academic->'subjects') < 1 then raise exception 'Enrolled subjects required'; end if;
    update public.registration_applications set academic=p_academic,original=p_evidence where id=p_id;
  end if;
  return public.registration_record_decision(p_admin,p_id,p_version,p_decision,p_reason);
end $$;

revoke all on function public.registration_submit_manual(uuid,text,uuid,jsonb,text),
  public.registration_review(uuid,uuid,integer,text,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.registration_submit_manual(uuid,text,uuid,jsonb,text),
  public.registration_review(uuid,uuid,integer,text,text,jsonb,jsonb) to service_role;
