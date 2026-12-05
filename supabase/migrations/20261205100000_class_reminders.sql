begin;
create table public.reminder_preferences (
  user_id uuid primary key references public.users(id) on delete cascade,
  in_app boolean not null default false,
  lead_minutes integer not null default 15 check (lead_minutes in (5, 10, 15, 30, 60))
);
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  endpoint text not null unique check (length(endpoint) between 1 and 2048),
  p256dh text not null,
  auth text not null
);
create index push_subscriptions_owner on public.push_subscriptions(user_id);
create table public.reminder_deliveries (
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  class_key text not null,
  attempted_at timestamptz not null default now(),
  primary key (subscription_id, class_key)
);
alter table public.reminder_preferences enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.reminder_deliveries enable row level security;
revoke all on public.reminder_preferences, public.push_subscriptions, public.reminder_deliveries from public, anon, authenticated;
grant select, insert, update on public.reminder_preferences to service_role;
grant select, insert, update, delete on public.push_subscriptions to service_role;
grant select, insert, delete on public.reminder_deliveries to service_role;
commit;
