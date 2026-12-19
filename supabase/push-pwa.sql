-- PWA + push + avisos da lista de desejos (2026-12-18).
-- push_subscriptions: aparelhos inscritos em Web Push, um por endpoint.
-- user_notifications: avisos dentro do sistema (e registro anti-spam:
-- dedupe_key único por usuário impede repetir o mesmo aviso a cada sync).

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text default '',
  notify_wishes boolean not null default true,
  notify_flyers boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('wish', 'flyer')),
  title text not null,
  body text not null,
  url text not null default '/',
  dedupe_key text not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index if not exists user_notifications_user_idx
  on public.user_notifications (user_id, created_at desc);

alter table public.push_subscriptions enable row level security;
alter table public.user_notifications enable row level security;

drop policy if exists push_subscriptions_own on public.push_subscriptions;
create policy push_subscriptions_own on public.push_subscriptions
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Avisos: dono lê e marca como lido; quem cria é o servidor (service_role).
drop policy if exists user_notifications_own_select on public.user_notifications;
create policy user_notifications_own_select on public.user_notifications
  for select to authenticated using (user_id = auth.uid());
drop policy if exists user_notifications_own_update on public.user_notifications;
create policy user_notifications_own_update on public.user_notifications
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant select, update on public.user_notifications to authenticated;
grant all on public.push_subscriptions, public.user_notifications to service_role;
notify pgrst, 'reload schema';
