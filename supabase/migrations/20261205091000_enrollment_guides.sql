begin;
create table public.enrollment_guides (
  id uuid primary key default gen_random_uuid(),
  academic_term text not null check (char_length(trim(academic_term)) between 1 and 80),
  title text not null check (char_length(trim(title)) between 1 and 150),
  instructions text not null check (char_length(trim(instructions)) between 1 and 8000),
  requirements text not null default '' check (char_length(requirements) <= 4000),
  official_url text,
  status text not null default 'draft' check (status in ('draft', 'published')),
  updated_at timestamptz not null default now(),
  updated_by uuid not null references public.users(id)
);
create index enrollment_guides_publication on public.enrollment_guides (updated_at desc) where status = 'published';
alter table public.enrollment_guides enable row level security;
revoke all on public.enrollment_guides from public, anon, authenticated;
grant select, insert, update on public.enrollment_guides to service_role;
commit;
