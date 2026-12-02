
-- Store each verified class meeting separately.
create table if not exists public.student_schedule_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  application_id uuid not null references public.registration_applications(id) on delete cascade,
  subject_code text not null,
  subject_description text not null,
  units numeric(4,1),
  section text,
  day_of_week text not null check (
    day_of_week in ('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday')
  ),
  start_time time not null,
  end_time time not null check (end_time > start_time),
  classroom text,
  original_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists student_schedule_user_day_time
  on public.student_schedule_entries(user_id, day_of_week, start_time);

create index if not exists student_schedule_application
  on public.student_schedule_entries(application_id);

alter table public.student_schedule_entries enable row level security;

revoke all on public.student_schedule_entries from anon, authenticated;
grant select on public.student_schedule_entries to authenticated;
grant all on public.student_schedule_entries to service_role;

create policy student_schedule_read_own
  on public.student_schedule_entries
  for select to authenticated
  using (
    user_id in (
      select u.id
      from public.users u
      where u.auth_user_id = (select auth.uid())
        and u.status = 'ACTIVE'
        and u.role = 'STUDENT'
    )
  );

-- Review application and create verified schedule in the same transaction.
create or replace function public.registration_review_with_schedule(
  p_admin uuid,
  p_id uuid,
  p_version integer,
  p_decision text,
  p_reason text,
  p_schedule jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  reviewed jsonb;
  app public.registration_applications;
  student public.users;
  item jsonb;
  meeting jsonb;
  meeting_day text;
  meeting_start text;
  meeting_end text;
begin
  if p_decision = 'approved' then
    if jsonb_typeof(p_schedule) <> 'array'
       or jsonb_array_length(p_schedule) = 0 then
      raise exception 'Verified schedule is required for approval';
    end if;

    -- Validate the schedule before changing application status.
    for item in select value from jsonb_array_elements(p_schedule)
    loop
      if coalesce(trim(item->>'code'),'') = ''
         or coalesce(trim(item->>'description'),'') = ''
         or jsonb_typeof(item->'meetings') <> 'array'
         or jsonb_array_length(item->'meetings') = 0 then
        raise exception 'Invalid verified subject schedule';
      end if;

      for meeting in select value from jsonb_array_elements(item->'meetings')
      loop
        meeting_day := meeting->>'day';
        meeting_start := meeting->>'startTime';
        meeting_end := meeting->>'endTime';

        if (
          meeting_day not in (
            'Monday','Tuesday','Wednesday','Thursday',
            'Friday','Saturday','Sunday'
          )
          or meeting_start !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
          or meeting_end !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
          or meeting_start >= meeting_end
        ) then
          raise exception 'Invalid class meeting day or time';
        end if;
      end loop;
    end loop;
  end if;

  -- Existing RPC retains its admin checks, version lock, review history,
  -- application transition, and profile update.
  reviewed := public.registration_review(
    p_admin, p_id, p_version, p_decision, p_reason
  );

  if p_decision = 'approved' then
    select * into app
      from public.registration_applications
      where id = p_id;

    select * into student
      from public.users
      where auth_user_id = app.auth_user_id;

    delete from public.student_schedule_entries
      where application_id = app.id;

    for item in select value from jsonb_array_elements(p_schedule)
    loop
      for meeting in select value from jsonb_array_elements(item->'meetings')
      loop
        insert into public.student_schedule_entries (
          user_id, application_id, subject_code,
          subject_description, units, section,
          day_of_week, start_time, end_time,
          classroom, original_data
        )
        values (
          student.id,
          app.id,
          trim(item->>'code'),
          trim(item->>'description'),
          nullif(item->>'units','')::numeric,
          nullif(trim(item->>'section'),''),
          meeting->>'day',
          (meeting->>'startTime')::time,
          (meeting->>'endTime')::time,
          nullif(trim(meeting->>'classroom'),''),
          item
        );
      end loop;
    end loop;
  end if;

  return reviewed;
end;
$$;

revoke all on function public.registration_review_with_schedule(
  uuid,uuid,integer,text,text,jsonb
) from public, anon, authenticated;

grant execute on function public.registration_review_with_schedule(
  uuid,uuid,integer,text,text,jsonb
) to service_role;
