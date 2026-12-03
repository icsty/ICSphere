
-- ICSphere Academic Resources
-- Resources are managed through the authenticated server-side API.
-- Students can only access published resources through that API.

create table public.academic_resources (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 150),
  description text not null default '' check (length(description) <= 2000),
  category text not null check (length(trim(category)) between 1 and 80),
  subject text,
  resource_type text not null check (resource_type in ('file', 'link')),
  file_path text,
  external_url text,
  status text not null default 'draft'
    check (status in ('draft', 'published')),
  created_by uuid not null references public.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint academic_resources_valid_content check (
    (resource_type = 'file' and file_path is not null and external_url is null)
    or
    (resource_type = 'link' and external_url is not null and file_path is null)
  )
);

create index academic_resources_status_created
  on public.academic_resources(status, created_at desc);

create index academic_resources_subject
  on public.academic_resources(subject);

alter table public.academic_resources enable row level security;

-- No direct client reads or writes.
revoke all on public.academic_resources from anon, authenticated;

-- Server-side API only.
grant all on public.academic_resources to service_role;

-- Private bucket for academic resource files.
insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'academic-resources',
  'academic-resources',
  false,
  10485760,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- No client Storage policies.
-- File uploads and signed URLs are handled by the authenticated API.
