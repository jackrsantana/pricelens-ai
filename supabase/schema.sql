-- ============================================================
-- PriceLens.AI — schema completo (idempotente)
-- Rode no SQL Editor do Supabase ou via Management API.
-- Admin inicial: pricelens.ai@gmail.com (promovido automaticamente
-- no primeiro login, Google ou e-mail/senha, e pelo UPDATE no fim).
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- perfis / papéis ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  role text not null default 'viewer' check (role in ('admin', 'viewer')),
  region text not null default 'sao-gotardo'
    check (region in ('sao-gotardo', 'rio-paranaiba', 'matutina')),
  created_at timestamptz not null default now()
);

-- Salvaguarda inicial: somente pricelens.ai@gmail.com pode ser admin.
-- Para liberar outros admins no futuro:
--   drop trigger profiles_admin_guard on public.profiles;
create or replace function public.enforce_admin_email()
returns trigger language plpgsql as $$
begin
  if new.role = 'admin' and lower(new.email) <> 'pricelens.ai@gmail.com' then
    raise exception 'Somente pricelens.ai@gmail.com pode ter role admin (salvaguarda inicial)';
  end if;
  return new;
end $$;

drop trigger if exists profiles_admin_guard on public.profiles;
create trigger profiles_admin_guard
  before insert or update on public.profiles
  for each row execute function public.enforce_admin_email();

-- Novo usuário (Google ou e-mail/senha) entra como viewer;
-- pricelens.ai@gmail.com entra direto como admin.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, role, region)
  values (new.id, new.email,
          case when lower(new.email) = 'pricelens.ai@gmail.com' then 'admin' else 'viewer' end,
          case when new.raw_user_meta_data->>'region' in ('sao-gotardo', 'rio-paranaiba', 'matutina')
               then new.raw_user_meta_data->>'region' else 'sao-gotardo' end)
  on conflict (id) do update set email = excluded.email;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- ---------- dados públicos (leitura p/ todos, escrita só admin) ----------
create table if not exists public.markets (
  id text primary key,
  name text not null,
  address text default '',
  phone text default '',
  whatsapp text default '',
  instagram text default '',
  city text not null default 'São Gotardo',
  region text not null default 'sao-gotardo'
    check (region in ('sao-gotardo', 'rio-paranaiba', 'matutina')),
  lat double precision,
  lng double precision,
  created_at timestamptz not null default now()
);

create table if not exists public.flyers (
  id text primary key,
  market_id text references public.markets (id) on delete cascade,
  title text default '',
  valid_from date,
  valid_until date,
  address_read text default '',
  source_url text default '',
  pages jsonb not null default '[]'::jsonb,  -- [{id,image(url),name}]
  created_at timestamptz not null default now()
);

create table if not exists public.offers (
  id text primary key,
  product text not null,
  brand text default '',
  qty numeric not null default 1,
  unit text not null default 'un',
  price numeric not null,
  market_id text references public.markets (id) on delete cascade,
  valid_until date,
  flyer_id text references public.flyers (id) on delete set null,
  page_id text,
  crop_url text,
  created_at timestamptz not null default now()
);
create index if not exists offers_market_idx on public.offers (market_id);
create index if not exists offers_valid_idx on public.offers (valid_until);

-- Preço antigo/desconto + histórico permanente de preços
alter table public.offers add column if not exists old_price numeric
  check (old_price is null or old_price > 0);
alter table public.offers add column if not exists product_key text;

create table if not exists public.price_history (
  id uuid primary key default gen_random_uuid(),
  offer_id text,
  product_key text not null,
  product text not null,
  brand text default '',
  qty numeric not null default 1,
  unit text not null default 'un',
  market_id text,
  market_name text default '',
  price numeric not null check (price > 0),
  old_price numeric check (old_price is null or old_price > 0),
  valid_from date,
  valid_until date,
  flyer_id text,
  recorded_at timestamptz not null default now()
);
create index if not exists price_history_key_idx on public.price_history (product_key, recorded_at);
create index if not exists price_history_market_idx on public.price_history (market_id, recorded_at);
create index if not exists price_history_offer_idx on public.price_history (offer_id);

create or replace function public.record_price_history()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_market_name text;
  v_valid_from date;
  v_key text;
begin
  if tg_op = 'UPDATE'
     and new.product is not distinct from old.product
     and new.brand is not distinct from old.brand
     and new.qty is not distinct from old.qty
     and new.unit is not distinct from old.unit
     and new.price is not distinct from old.price
     and new.old_price is not distinct from old.old_price
     and new.market_id is not distinct from old.market_id
     and new.valid_until is not distinct from old.valid_until
     and new.flyer_id is not distinct from old.flyer_id then
    return new;
  end if;
  select name into v_market_name from public.markets where id = new.market_id;
  select valid_from into v_valid_from from public.flyers where id = new.flyer_id;
  v_key := coalesce(nullif(new.product_key, ''),
    lower(trim(new.product)) || '|' ||
    (case lower(new.unit)
       when 'kg' then trim(to_char(new.qty * 1000, 'FM999999990.###')) || '|g'
       when 'l' then trim(to_char(new.qty * 1000, 'FM999999990.###')) || '|ml'
       when 'lt' then trim(to_char(new.qty * 1000, 'FM999999990.###')) || '|ml'
       else trim(to_char(new.qty, 'FM999999990.###')) || '|' || lower(new.unit)
     end));
  insert into public.price_history
    (offer_id, product_key, product, brand, qty, unit, market_id, market_name,
     price, old_price, valid_from, valid_until, flyer_id, recorded_at)
  values
    (new.id, v_key, new.product, coalesce(new.brand, ''), new.qty, new.unit,
     new.market_id, coalesce(v_market_name, ''), new.price, new.old_price,
     v_valid_from, new.valid_until, new.flyer_id,
     case when tg_op = 'INSERT' then coalesce(new.created_at, now()) else now() end);
  return new;
end $$;

drop trigger if exists offers_price_history on public.offers;
create trigger offers_price_history
  after insert or update on public.offers
  for each row execute function public.record_price_history();

-- Backfill idempotente das ofertas já cadastradas
insert into public.price_history
  (offer_id, product_key, product, brand, qty, unit, market_id, market_name,
   price, old_price, valid_from, valid_until, flyer_id, recorded_at)
select o.id,
  coalesce(nullif(o.product_key, ''),
    lower(trim(o.product)) || '|' ||
    (case lower(o.unit)
       when 'kg' then trim(to_char(o.qty * 1000, 'FM999999990.###')) || '|g'
       when 'l' then trim(to_char(o.qty * 1000, 'FM999999990.###')) || '|ml'
       when 'lt' then trim(to_char(o.qty * 1000, 'FM999999990.###')) || '|ml'
       else trim(to_char(o.qty, 'FM999999990.###')) || '|' || lower(o.unit)
     end)),
  o.product, coalesce(o.brand, ''), o.qty, o.unit, o.market_id,
  coalesce(m.name, ''), o.price, o.old_price, f.valid_from, o.valid_until,
  o.flyer_id, coalesce(o.created_at, now())
from public.offers o
left join public.markets m on m.id = o.market_id
left join public.flyers f on f.id = o.flyer_id
where not exists (select 1 from public.price_history h where h.offer_id = o.id);

alter table public.price_history enable row level security;
drop policy if exists price_history_select_public on public.price_history;
create policy price_history_select_public on public.price_history
  for select to anon, authenticated using (true);
drop policy if exists price_history_insert_admin on public.price_history;
create policy price_history_insert_admin on public.price_history
  for insert to authenticated with check (public.is_admin());
drop policy if exists price_history_update_admin on public.price_history;
create policy price_history_update_admin on public.price_history
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

grant usage on schema public to anon, authenticated;
grant select on public.price_history to anon, authenticated;
grant insert, update on public.price_history to authenticated;
grant all on public.price_history to service_role;
-- Migração (2026-12-17): nome e e-mail obrigatórios em sugestões novas.
-- Linhas antigas sem contato são preservadas: só recebem marcador quando
-- nulas/inválidas, sem apagar nenhum registro.
update public.feature_suggestions
  set name = 'Não informado (registro antigo)'
  where name is null or char_length(trim(name)) < 2;
update public.feature_suggestions
  set email = 'nao-informado@registro-antigo.invalid'
  where email is null or email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$';
alter table public.feature_suggestions alter column name set not null;
alter table public.feature_suggestions alter column email set not null;
do $$
begin
  if not exists (select 1 from pg_constraint
      where conname = 'feature_suggestions_name_required'
        and conrelid = 'public.feature_suggestions'::regclass) then
    alter table public.feature_suggestions
      add constraint feature_suggestions_name_required
      check (char_length(trim(name)) between 2 and 80);
  end if;
  if not exists (select 1 from pg_constraint
      where conname = 'feature_suggestions_email_required'
        and conrelid = 'public.feature_suggestions'::regclass) then
    alter table public.feature_suggestions
      add constraint feature_suggestions_email_required
      check (char_length(email) <= 120
        and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$');
  end if;
end $$;
notify pgrst, 'reload schema';

-- ---------- dados por usuário (lista e desejos) ----------
create table if not exists public.list_items (
  id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  offer_id text not null,
  amount int not null default 1,
  created_at timestamptz not null default now()
);

create table if not exists public.wishes (
  id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  term text not null,
  qty numeric,
  unit text,
  max_price numeric,
  note text default '',
  created_at timestamptz not null default now()
);

-- ---------- RLS ----------
alter table public.profiles   enable row level security;
alter table public.markets    enable row level security;
alter table public.flyers     enable row level security;
alter table public.offers     enable row level security;
alter table public.list_items enable row level security;
alter table public.wishes     enable row level security;

-- profiles: cada um lê o próprio; admin lê todos; ninguém muda o próprio papel
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_admin());

-- Usuário só atualiza a própria região (grant só da coluna region).
drop policy if exists profiles_update_own_region on public.profiles;
create policy profiles_update_own_region on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid()
    and region in ('sao-gotardo', 'rio-paranaiba', 'matutina'));

-- tabelas públicas: SELECT para anon + authenticated; escrita só admin
do $$
declare t text;
begin
  foreach t in array array['markets', 'flyers', 'offers'] loop
    execute format('drop policy if exists %I_select_public on public.%I', t, t);
    execute format('create policy %I_select_public on public.%I
                    for select to anon, authenticated using (true)', t, t);
    execute format('drop policy if exists %I_write_admin on public.%I', t, t);
    execute format('create policy %I_write_admin on public.%I
                    for all to authenticated
                    using (public.is_admin()) with check (public.is_admin())', t, t);
  end loop;
end $$;

-- lista/desejos: dono lê e escreve os próprios
drop policy if exists list_items_own on public.list_items;
create policy list_items_own on public.list_items
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists wishes_own on public.wishes;
create policy wishes_own on public.wishes
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- Storage: imagens de folhetos e recortes ----------
insert into storage.buckets (id, name, public)
values ('flyers', 'flyers', true)
on conflict (id) do update set public = true;

drop policy if exists flyers_read_public on storage.objects;
create policy flyers_read_public on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'flyers');

drop policy if exists flyers_write_admin on storage.objects;
create policy flyers_write_admin on storage.objects
  for all to authenticated
  using (bucket_id = 'flyers' and public.is_admin())
  with check (bucket_id = 'flyers' and public.is_admin());

-- ---------- promoção do admin (idempotente) ----------
-- Se Jackson já tiver feito o primeiro login, isto o promove.
-- Se ainda não, o trigger handle_new_user já o cria como admin.
update public.profiles
   set role = 'admin'
 where lower(email) = 'pricelens.ai@gmail.com';

-- Conferência rápida:
-- select email, role from public.profiles order by created_at;

-- ---------- GRANTs da Data API (PostgREST) ----------
-- Sem estes grants o anon/authenticated recebe "permission denied"
-- mesmo com as policies de RLS corretas.
grant usage on schema public to anon, authenticated;
grant select on public.markets, public.flyers, public.offers, public.price_history to anon, authenticated;
grant insert, update, delete on public.markets, public.flyers, public.offers to authenticated;
grant select on public.profiles to authenticated;
grant update (region) on public.profiles to authenticated;
grant select, insert, update, delete on public.list_items, public.wishes to authenticated;
grant all on public.profiles, public.markets, public.flyers, public.offers,
  public.price_history, public.list_items, public.wishes to service_role;
notify pgrst, 'reload schema';

-- ---------- sugestões da comunidade (beta) ----------
-- Qualquer visitante (anon ou logado) pode ENVIAR uma sugestão;
-- só o admin lê, muda status e exclui. O INSERT força status 'nova'
-- e user_id nulo ou do próprio usuário, para ninguém se passar por outro.
create table if not exists public.feature_suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  name text not null check (char_length(trim(name)) between 2 and 80),
  email text not null check (char_length(email) <= 120
    and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  category text not null default 'Nova funcionalidade'
    check (category in ('Nova funcionalidade', 'Melhoria', 'Correção ou problema',
      'Novo mercado ou folheto', 'Apoio ao projeto', 'Outro')),
  title text not null check (char_length(trim(title)) between 3 and 120),
  description text not null check (char_length(trim(description)) between 10 and 2000),
  status text not null default 'nova'
    check (status in ('nova', 'em_analise', 'planejada', 'aprovada', 'concluida', 'recusada')),
  created_at timestamptz not null default now()
);
create index if not exists feature_suggestions_created_idx
  on public.feature_suggestions (created_at desc);
create index if not exists feature_suggestions_status_idx
  on public.feature_suggestions (status, created_at desc);

alter table public.feature_suggestions enable row level security;

drop policy if exists feature_suggestions_insert_public on public.feature_suggestions;
create policy feature_suggestions_insert_public on public.feature_suggestions
  for insert to anon, authenticated
  with check (status = 'nova' and (user_id is null or user_id = auth.uid())
    and char_length(trim(name)) between 2 and 80
    and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$');

drop policy if exists feature_suggestions_select_admin on public.feature_suggestions;
create policy feature_suggestions_select_admin on public.feature_suggestions
  for select to authenticated using (public.is_admin());

drop policy if exists feature_suggestions_update_admin on public.feature_suggestions;
create policy feature_suggestions_update_admin on public.feature_suggestions
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists feature_suggestions_delete_admin on public.feature_suggestions;
create policy feature_suggestions_delete_admin on public.feature_suggestions
  for delete to authenticated using (public.is_admin());

grant insert on public.feature_suggestions to anon, authenticated;
grant select, update, delete on public.feature_suggestions to authenticated;
grant all on public.feature_suggestions to service_role;
notify pgrst, 'reload schema';


-- ---------- ofertas reportadas como divergentes ----------
-- Usuário AUTENTICADO alerta que uma oferta parece errada (a extração dos
-- folhetos é feita por IA e pode divergir). O reporte NÃO corrige nada:
-- entra numa fila que só o admin lê e marca status no painel (sem e-mail).
-- Os valores da oferta são congelados no reporte para conferência.
create table if not exists public.offer_reports (
  id uuid primary key default gen_random_uuid(),
  offer_id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  user_name text not null default '' check (char_length(user_name) <= 80),
  user_email text not null default '' check (char_length(user_email) <= 120),
  reason text not null check (reason in (
    'Preço diferente do folheto/mercado', 'Preço antigo ou desconto errado',
    'Produto, marca ou quantidade errada', 'Mercado ou validade errada',
    'Oferta não existe ou já acabou', 'Outro')),
  details text not null default '' check (char_length(details) <= 1000),
  correct_price numeric check (correct_price is null or correct_price > 0),
  product text not null check (char_length(product) between 1 and 160),
  brand text not null default '' check (char_length(brand) <= 80),
  qty numeric not null default 1,
  unit text not null default 'un' check (char_length(unit) <= 8),
  market_name text not null default '' check (char_length(market_name) <= 120),
  price numeric not null check (price > 0),
  old_price numeric check (old_price is null or old_price > 0),
  valid_until date,
  status text not null default 'nova'
    check (status in ('nova', 'em_analise', 'corrigida', 'recusada')),
  created_at timestamptz not null default now()
);
create index if not exists offer_reports_created_idx
  on public.offer_reports (created_at desc);
create index if not exists offer_reports_status_idx
  on public.offer_reports (status, created_at desc);
-- um alerta aberto por usuário/oferta: evita duplicar o mesmo reporte
create unique index if not exists offer_reports_open_unique
  on public.offer_reports (user_id, offer_id) where status = 'nova';

alter table public.offer_reports enable row level security;

drop policy if exists offer_reports_insert_own on public.offer_reports;
create policy offer_reports_insert_own on public.offer_reports
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'nova');

drop policy if exists offer_reports_select_admin on public.offer_reports;
create policy offer_reports_select_admin on public.offer_reports
  for select to authenticated using (public.is_admin());

drop policy if exists offer_reports_update_admin on public.offer_reports;
create policy offer_reports_update_admin on public.offer_reports
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists offer_reports_delete_admin on public.offer_reports;
create policy offer_reports_delete_admin on public.offer_reports
  for delete to authenticated using (public.is_admin());

grant insert, select, update, delete on public.offer_reports to authenticated;
grant all on public.offer_reports to service_role;
notify pgrst, 'reload schema';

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
-- Modo de exibição do apoiador no ranking (2026-12-19, pedido de Jackson):
-- 'anon'  = apelido carinhoso (padrão seguro, sem nome)
-- 'first' = só o primeiro nome
-- 'full'  = nome completo (só com opt-in explícito do apoiador)
-- public_display continua existindo por compatibilidade (true quando != 'anon').
alter table public.support_contributions
  add column if not exists display_mode text not null default 'anon'
  check (display_mode in ('anon', 'first', 'full'));

update public.support_contributions
   set display_mode = case when public_display then 'first' else 'anon' end
 where display_mode = 'anon' and public_display = true;

-- Resumo público: nome conforme o modo escolhido no apoio aprovado mais
-- recente daquela pessoa (a escolha mais nova manda). Sem e-mail exposto.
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
    'supporters', (select count(*) from approved),
    'month_net', coalesce((select sum(coalesce(net_amount, amount)) from month_approved), 0),
    'month_supporters', (select count(*) from month_approved),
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

-- Selo do próprio apoiador (perfil): só agregados do usuário logado,
-- casando por user_id ou pelo e-mail da conta. Sem expor terceiros.
create or replace function public.my_supporter_status()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'is_supporter', count(*) > 0,
    'contributions', count(*),
    'total', coalesce(sum(coalesce(net_amount, amount)), 0),
    'last_at', max(approved_at)
  )
  from public.support_contributions
  where status = 'approved'
    and auth.uid() is not null
    and (user_id = auth.uid()
         or lower(supporter_email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

revoke all on function public.my_supporter_status() from public;
grant execute on function public.my_supporter_status() to authenticated, service_role;

notify pgrst, 'reload schema';

-- Fila de revisão de folhetos (vigia automática, decisão de Jackson em
-- 2026-12-19): a vigia baixa o folheto novo do Instagram, extrai as
-- ofertas com IA e deixa TUDO aqui aguardando revisão. Nada vira oferta
-- publicada sem o admin revisar e salvar na tela "Cadastrar ofertas".
-- Acesso: só admin (RLS). Visitante/usuário comum não vê nem escreve.
create table if not exists public.flyer_review_queue (
  id uuid primary key default gen_random_uuid(),
  market_name text not null default '',
  market_id text references public.markets (id) on delete set null,
  source text not null default 'instagram',
  source_url text not null,
  valid_from date,
  valid_until date,
  pages jsonb not null default '[]'::jsonb,   -- [{id,image(url),name,hash}]
  offers jsonb not null default '[]'::jsonb,  -- linhas extraídas p/ revisão
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'discarded')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
-- mesmo post nunca entra duas vezes na fila (dedupe da vigia)
create unique index if not exists flyer_review_queue_source_url_idx
  on public.flyer_review_queue (source_url);
create index if not exists flyer_review_queue_status_idx
  on public.flyer_review_queue (status, created_at desc);

alter table public.flyer_review_queue enable row level security;
drop policy if exists flyer_review_queue_admin on public.flyer_review_queue;
create policy flyer_review_queue_admin on public.flyer_review_queue
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.flyer_review_queue to authenticated;
grant all on public.flyer_review_queue to service_role;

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

-- Condição/alerta da oferta (21/12/2026): ver offer-condition-alert.sql
alter table public.offers add column if not exists condition text not null default '';
alter table public.offers add column if not exists alert text not null default '';

-- Rascunhos do Estúdio (23/12/2026): ver studio-drafts.sql
create table if not exists public.studio_drafts (
  id uuid primary key default gen_random_uuid(),
  title text not null default '', subtitle text not null default '',
  footer text not null default '', theme text not null default '',
  criteria jsonb not null default '[]'::jsonb,
  mascot text not null default 'lupi' check (mascot in ('lupi','faro','olivia')),
  layout text not null default 'grade', format text not null default 'unico',
  art_date date, art_time text not null default '',
  prompt text not null default '', caption text not null default '',
  items jsonb not null default '[]'::jsonb,
  status text not null default 'rascunho' check (status in ('rascunho','postado')),
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.studio_drafts enable row level security;
drop policy if exists studio_drafts_admin on public.studio_drafts;
create policy studio_drafts_admin on public.studio_drafts
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.studio_drafts to authenticated;
grant all on public.studio_drafts to service_role;

-- PriceLens.AI — fila de geração do Estúdio (só admin).
-- Jackson em 23/12: montar fileira categoria+mascote (1 = post único,
-- 2-3 = carrossel), gerar rascunhos com um toque e deixar a fila salva
-- aguardando a vigia das 12:30 gerar a partir de ofertas vigentes
-- aprovadas (nunca de folheto ainda em revisão).

create table if not exists public.studio_generation_queue (
  id uuid primary key default gen_random_uuid(),
  position int not null default 0,
  theme text not null default '',
  mascot text not null default 'lupi'
    check (mascot in ('lupi', 'faro', 'olivia')),
  status text not null default 'aguardando'
    check (status in ('aguardando', 'gerado')),
  draft_id uuid references public.studio_drafts(id) on delete set null,
  generated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists studio_generation_queue_pos_idx
  on public.studio_generation_queue (position, created_at);

alter table public.studio_generation_queue enable row level security;
drop policy if exists studio_generation_queue_admin
  on public.studio_generation_queue;
create policy studio_generation_queue_admin
  on public.studio_generation_queue
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete
  on public.studio_generation_queue to authenticated;
grant all on public.studio_generation_queue to service_role;

notify pgrst, 'reload schema';
