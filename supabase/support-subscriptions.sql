-- Assinatura mensal de apoio via Mercado Pago (preapproval sem plano,
-- decisão de Jackson em 2026-12-19). A assinatura em si vive aqui; cada
-- cobrança mensal paga vira uma linha em support_contributions
-- (kind='subscription'), então contador, barrinhas, ranking e selos
-- somam a recorrência sem duplicar: provider_authorized_payment_id e
-- provider_payment_id são únicos e a external_reference da cobrança é
-- determinística (subscription:<id da assinatura>:<id da cobrança>).

create table if not exists public.support_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  supporter_name text not null check (char_length(trim(supporter_name)) between 2 and 80),
  supporter_email text not null check (char_length(supporter_email) <= 120
    and supporter_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  message text not null default '' check (char_length(message) <= 280),
  public_display boolean not null default false,
  display_mode text not null default 'anon'
    check (display_mode in ('anon', 'first', 'full')),
  amount numeric(12,2) not null check (amount >= 1 and amount <= 500),
  status text not null default 'pending'
    check (status in ('pending', 'authorized', 'paused', 'cancelled')),
  provider text not null default 'mercadopago' check (provider = 'mercadopago'),
  provider_subscription_id text unique,
  external_reference text not null unique,
  provider_status text not null default '',
  provider_status_detail text not null default '',
  checkout_url text not null default '',
  next_payment_date timestamptz,
  last_payment_status text not null default '',
  last_payment_status_detail text not null default '',
  last_payment_at timestamptz,
  cancelled_at timestamptz,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_subscriptions_user_idx
  on public.support_subscriptions (user_id, created_at desc);
create index if not exists support_subscriptions_status_idx
  on public.support_subscriptions (status, created_at desc);

drop trigger if exists support_subscriptions_touch on public.support_subscriptions;
create trigger support_subscriptions_touch
  before update on public.support_subscriptions
  for each row execute function public.touch_updated_at();

alter table public.support_subscriptions enable row level security;

-- Escrita só pela função serverless (service_role). O dono pode ler a
-- própria assinatura; o admin lê/corrige tudo. Cancelar é pela API
-- (/api/support-subscription), que confere a posse antes de chamar o
-- Mercado Pago — nunca direto pelo cliente.
drop policy if exists support_subscriptions_select_own on public.support_subscriptions;
create policy support_subscriptions_select_own on public.support_subscriptions
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists support_subscriptions_update_admin on public.support_subscriptions;
create policy support_subscriptions_update_admin on public.support_subscriptions
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists support_subscriptions_delete_admin on public.support_subscriptions;
create policy support_subscriptions_delete_admin on public.support_subscriptions
  for delete to authenticated using (public.is_admin());

revoke all on public.support_subscriptions from anon, authenticated;
grant select, update, delete on public.support_subscriptions to authenticated;
grant all on public.support_subscriptions to service_role;

-- Cobranças recorrentes entram no mesmo contador dos apoios Pix.
alter table public.support_contributions
  add column if not exists kind text not null default 'pix'
    check (kind in ('pix', 'subscription')),
  add column if not exists subscription_id uuid
    references public.support_subscriptions (id) on delete set null,
  add column if not exists provider_authorized_payment_id text unique;
create index if not exists support_contributions_subscription_idx
  on public.support_contributions (subscription_id, approved_at desc);

-- Resumo público: "apoiadores" conta pessoas (e-mail distinto), não
-- cobranças — senão cada mês da assinatura inflaria o número.
create or replace function public.support_summary()
returns jsonb language sql stable security definer set search_path = public as $$
  with approved as (
    select * from public.support_contributions where status = 'approved'
  ), month_approved as (
    select * from approved
    where approved_at >= date_trunc('month', now() at time zone 'America/Sao_Paulo')
      at time zone 'America/Sao_Paulo'
  ), latest as (
    select distinct on (lower(supporter_email))
           lower(supporter_email) as email_key, supporter_name, display_mode
      from approved
     order by lower(supporter_email), approved_at desc nulls last, created_at desc
  )
  select jsonb_build_object(
    'total_gross', coalesce((select sum(amount) from approved), 0),
    'total_net', coalesce((select sum(coalesce(net_amount, amount)) from approved), 0),
    'supporters', (select count(distinct lower(supporter_email)) from approved),
    'month_net', coalesce((select sum(coalesce(net_amount, amount)) from month_approved), 0),
    'month_supporters', (select count(distinct lower(supporter_email)) from month_approved),
    'active_subscribers', (select count(*) from public.support_subscriptions
                            where status = 'authorized'),
    'last_approved_at', (select max(approved_at) from approved),
    'recent_public', coalesce((
      select jsonb_agg(row_to_json(r)::jsonb order by r.approved_at desc)
      from (
        select case when a.display_mode = 'full' then trim(a.supporter_name)
                    else split_part(trim(a.supporter_name), ' ', 1) end as name,
               a.amount, a.approved_at
        from approved a
        where a.display_mode in ('first', 'full')
        order by a.approved_at desc
        limit 8
      ) r
    ), '[]'::jsonb),
    'top_supporters', coalesce((
      select jsonb_agg(row_to_json(t)::jsonb order by t.total desc, t.last_at desc)
      from (
        select case when l.display_mode = 'full' then trim(l.supporter_name)
                    when l.display_mode = 'first'
                      then split_part(trim(l.supporter_name), ' ', 1)
                    else null end as name,
               (l.display_mode <> 'anon') as public_display,
               l.display_mode as display_mode,
               hashtext(lower(a.supporter_email)) as anon_seed,
               sum(coalesce(a.net_amount, a.amount)) as total,
               count(*) as contributions,
               max(a.approved_at) as last_at
        from approved a
        join latest l on l.email_key = lower(a.supporter_email)
        group by lower(a.supporter_email), l.supporter_name, l.display_mode
        order by total desc, last_at desc
        limit 10
      ) t
    ), '[]'::jsonb),
    'costs', coalesce((
      select jsonb_agg(row_to_json(c)::jsonb order by c.sort_order)
      from (
        select slug, title, description, target_amount, sort_order
        from public.support_cost_items
        where active = true
        order by sort_order
      ) c
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.support_summary() from public;
grant execute on function public.support_summary() to anon, authenticated, service_role;

-- Selo do próprio apoiador: inclui a assinatura mensal ativa (se houver).
create or replace function public.my_supporter_status()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'is_supporter', (select count(*) from public.support_contributions c
                      where c.status = 'approved'
                        and auth.uid() is not null
                        and (c.user_id = auth.uid()
                             or lower(c.supporter_email)
                                 = lower(coalesce(auth.jwt() ->> 'email', '')))) > 0
                    or exists (select 1 from public.support_subscriptions s
                                where s.status = 'authorized'
                                  and auth.uid() is not null
                                  and s.user_id = auth.uid()),
    'contributions', (select count(*) from public.support_contributions c
                       where c.status = 'approved'
                         and auth.uid() is not null
                         and (c.user_id = auth.uid()
                              or lower(c.supporter_email)
                                  = lower(coalesce(auth.jwt() ->> 'email', '')))),
    'total', coalesce((select sum(coalesce(c.net_amount, c.amount))
                        from public.support_contributions c
                        where c.status = 'approved'
                          and auth.uid() is not null
                          and (c.user_id = auth.uid()
                               or lower(c.supporter_email)
                                   = lower(coalesce(auth.jwt() ->> 'email', '')))), 0),
    'last_at', (select max(c.approved_at) from public.support_contributions c
                 where c.status = 'approved'
                   and auth.uid() is not null
                   and (c.user_id = auth.uid()
                        or lower(c.supporter_email)
                            = lower(coalesce(auth.jwt() ->> 'email', '')))),
    'active_subscription', exists (select 1 from public.support_subscriptions s
                                    where s.status = 'authorized'
                                      and auth.uid() is not null
                                      and s.user_id = auth.uid()),
    'monthly_amount', coalesce((select sum(s.amount)
                                 from public.support_subscriptions s
                                 where s.status = 'authorized'
                                   and auth.uid() is not null
                                   and s.user_id = auth.uid()), 0)
  );
$$;

revoke all on function public.my_supporter_status() from public;
grant execute on function public.my_supporter_status() to authenticated, service_role;

notify pgrst, 'reload schema';
