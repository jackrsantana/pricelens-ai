-- ---------- apoio ao projeto via Mercado Pago (Pix integrado) ----------
-- O site cria uma cobrança Pix única por apoiador (API do Mercado Pago),
-- o webhook confirma o pagamento e esta tabela alimenta o contador público.
-- Dados pessoais (nome/e-mail) NÃO são públicos: o contador usa a RPC
-- support_summary(), que só devolve agregados e, para quem autorizou,
-- primeiro nome + valor dos apoios aprovados recentes.

create table if not exists public.support_contributions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  supporter_name text not null check (char_length(trim(supporter_name)) between 2 and 80),
  supporter_email text not null check (char_length(supporter_email) <= 120
    and supporter_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  message text not null default '' check (char_length(message) <= 280),
  public_display boolean not null default false,
  amount numeric(12,2) not null check (amount >= 1 and amount <= 500),
  fee_amount numeric(12,2) check (fee_amount is null or fee_amount >= 0),
  net_amount numeric(12,2) check (net_amount is null or net_amount >= 0),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'cancelled',
      'refunded', 'charged_back', 'expired')),
  provider text not null default 'mercadopago' check (provider = 'mercadopago'),
  provider_payment_id text unique,
  external_reference text not null unique,
  provider_status text not null default '',
  provider_status_detail text not null default '',
  approved_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_contributions_status_idx
  on public.support_contributions (status, approved_at desc);
create index if not exists support_contributions_created_idx
  on public.support_contributions (created_at desc);

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists support_contributions_touch on public.support_contributions;
create trigger support_contributions_touch
  before update on public.support_contributions
  for each row execute function public.touch_updated_at();

alter table public.support_contributions enable row level security;

-- Sem SELECT/INSERT/UPDATE para anon/authenticated: quem escreve é a função
-- serverless com service_role (chave só no servidor da Vercel).
-- O admin pode ler e corrigir registros pelo painel/SQL.
drop policy if exists support_contributions_select_admin on public.support_contributions;
create policy support_contributions_select_admin on public.support_contributions
  for select to authenticated using (public.is_admin());
drop policy if exists support_contributions_update_admin on public.support_contributions;
create policy support_contributions_update_admin on public.support_contributions
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists support_contributions_delete_admin on public.support_contributions;
create policy support_contributions_delete_admin on public.support_contributions
  for delete to authenticated using (public.is_admin());

revoke all on public.support_contributions from anon, authenticated;
grant select, update, delete on public.support_contributions to authenticated;
grant all on public.support_contributions to service_role;

-- Checklist público de custos que o apoio ajuda a cobrir.
-- target_amount fica nulo até Jackson definir valores reais — nada inventado.
create table if not exists public.support_cost_items (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null check (char_length(trim(title)) between 2 and 80),
  description text not null default '' check (char_length(description) <= 240),
  target_amount numeric(12,2) check (target_amount is null or target_amount > 0),
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists support_cost_items_touch on public.support_cost_items;
create trigger support_cost_items_touch
  before update on public.support_cost_items
  for each row execute function public.touch_updated_at();

insert into public.support_cost_items (slug, title, description, sort_order) values
  ('ia-folhetos', 'IA que lê os folhetos',
   'Leitura automática de preços, validade e recortes dos folhetos dos mercados.', 1),
  ('servidor', 'Servidor e banco de dados',
   'Hospedagem do site, banco de dados e armazenamento das imagens.', 2),
  ('evolucao', 'Evolução do sistema',
   'Novas funcionalidades, correções e mais mercados comparados.', 3)
on conflict (slug) do nothing;

alter table public.support_cost_items enable row level security;
drop policy if exists support_cost_items_select_public on public.support_cost_items;
create policy support_cost_items_select_public on public.support_cost_items
  for select to anon, authenticated using (active = true or public.is_admin());
drop policy if exists support_cost_items_write_admin on public.support_cost_items;
create policy support_cost_items_write_admin on public.support_cost_items
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

grant select on public.support_cost_items to anon, authenticated;
grant insert, update, delete on public.support_cost_items to authenticated;
grant all on public.support_cost_items to service_role;

-- Resumo público do contador (agregados; sem e-mail, sem nome completo).
create or replace function public.support_summary()
returns jsonb language sql stable security definer set search_path = public as $$
  with approved as (
    select * from public.support_contributions where status = 'approved'
  ), month_approved as (
    select * from approved
    where approved_at >= date_trunc('month', now() at time zone 'America/Sao_Paulo')
      at time zone 'America/Sao_Paulo'
  )
  select jsonb_build_object(
    'total_gross', coalesce((select sum(amount) from approved), 0),
    'total_net', coalesce((select sum(coalesce(net_amount, amount)) from approved), 0),
    'supporters', (select count(*) from approved),
    'month_net', coalesce((select sum(coalesce(net_amount, amount)) from month_approved), 0),
    'month_supporters', (select count(*) from month_approved),
    'last_approved_at', (select max(approved_at) from approved),
    'recent_public', coalesce((
      select jsonb_agg(row_to_json(r)::jsonb order by r.approved_at desc)
      from (
        select split_part(trim(supporter_name), ' ', 1) as name,
               amount, approved_at
        from approved
        where public_display = true
        order by approved_at desc
        limit 8
      ) r
    ), '[]'::jsonb),
    'top_supporters', coalesce((
      select jsonb_agg(row_to_json(t)::jsonb order by t.total desc, t.last_at desc)
      from (
        select case when bool_or(public_display)
                    then split_part(trim(max(supporter_name)), ' ', 1)
                    else null end as name,
               bool_or(public_display) as public_display,
               hashtext(lower(supporter_email)) as anon_seed,
               sum(coalesce(net_amount, amount)) as total,
               count(*) as contributions,
               max(approved_at) as last_at
        from approved
        group by lower(supporter_email)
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

notify pgrst, 'reload schema';
