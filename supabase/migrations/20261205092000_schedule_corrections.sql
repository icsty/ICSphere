begin;
create table public.student_schedule_corrections (
  application_id uuid primary key references public.registration_applications(id) on delete cascade,
  application_version integer not null check (application_version > 0),
  revision integer not null check (revision > 0),
  corrections jsonb not null check (jsonb_typeof(corrections) = 'object'),
  updated_at timestamptz not null default now()
);
alter table public.student_schedule_corrections enable row level security;
revoke all on public.student_schedule_corrections from public, anon, authenticated;
grant select, insert, update on public.student_schedule_corrections to service_role;
commit;
