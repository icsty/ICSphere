begin;
alter table public.announcements
  add column external_url text,
  add column attachment_resource_id uuid references public.academic_resources(id) on delete set null,
  add column priority_rank integer generated always as (
    case priority when 'urgent' then 3 when 'important' then 2 else 1 end
  ) stored;

create table public.announcement_revisions (
  id bigint generated always as identity primary key,
  announcement_id uuid not null,
  snapshot jsonb not null,
  recorded_at timestamptz not null default now()
);
create index announcement_revisions_announcement on public.announcement_revisions(announcement_id, id desc);
alter table public.announcement_revisions enable row level security;
revoke all on public.announcement_revisions from public, anon, authenticated;
grant select on public.announcement_revisions to service_role;

create function public.record_announcement_revision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.status = 'published' and (old.published_at is null or old.published_at <= now()) then
    insert into public.announcement_revisions(announcement_id,snapshot) values(old.id,to_jsonb(old));
  end if;
  return null;
end;
$$;
revoke all on function public.record_announcement_revision() from public, anon, authenticated;
create trigger announcement_revision after update or delete on public.announcements
  for each row execute function public.record_announcement_revision();
commit;
