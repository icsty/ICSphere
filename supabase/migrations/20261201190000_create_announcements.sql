create table public.announcements (
  id uuid primary key default gen_random_uuid(),

  title text not null
    check (char_length(trim(title)) between 1 and 150),

  message text not null
    check (char_length(trim(message)) between 1 and 5000),

  priority text not null default 'regular'
    check (priority in ('regular', 'important', 'urgent')),

  status text not null default 'draft'
    check (status in ('draft', 'published')),

  created_by uuid not null
    references auth.users (id) on delete restrict,

  published_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index announcements_published_idx
  on public.announcements (published_at desc)
  where status = 'published';

create function public.set_announcement_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger announcements_updated_at
  before update on public.announcements
  for each row
  execute function public.set_announcement_updated_at();

alter table public.announcements enable row level security;

-- Announcements will be accessed through the secure server API.
-- Direct access from browser users is not allowed.
revoke all on public.announcements from public, anon, authenticated;
grant all on public.announcements to service_role;
