begin;
create table public.assistant_usage (
  user_id uuid primary key references public.users(id) on delete cascade,
  window_start timestamptz not null,
  requests integer not null check (requests between 1 and 12)
);
alter table public.assistant_usage enable row level security;
revoke all on public.assistant_usage from public, anon, authenticated;
grant select, insert, update on public.assistant_usage to service_role;

create function public.consume_assistant_request(p_user uuid) returns boolean
language sql set search_path = '' as $$
  with consumed as (
    insert into public.assistant_usage(user_id,window_start,requests) values(p_user,now(),1)
    on conflict(user_id) do update set
      window_start = case when assistant_usage.window_start <= now() - interval '1 hour' then now() else assistant_usage.window_start end,
      requests = case when assistant_usage.window_start <= now() - interval '1 hour' then 1 else assistant_usage.requests + 1 end
    where assistant_usage.window_start <= now() - interval '1 hour' or assistant_usage.requests < 12
    returning 1
  )
  select exists(select 1 from consumed);
$$;
revoke all on function public.consume_assistant_request(uuid) from public, anon, authenticated;
grant execute on function public.consume_assistant_request(uuid) to service_role;
commit;
