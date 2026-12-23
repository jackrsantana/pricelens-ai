-- PriceLens.AI — regiões/cidades (expansão: São Gotardo ativa;
-- Rio Paranaíba e Matutina em breve). Aplicada em 2026-12-23.
--
-- markets.city/region: mercados atuais são de São Gotardo (padrão).
-- profiles.region: preferência do usuário, informada no cadastro e
-- trocável no seletor; o usuário só atualiza a própria região
-- (policy + grant só da coluna region — role/e-mail continuam
-- intocáveis pelo cliente).

alter table public.markets
  add column if not exists city text not null default 'São Gotardo',
  add column if not exists region text not null default 'sao-gotardo';

alter table public.profiles
  add column if not exists region text not null default 'sao-gotardo';

-- Normaliza qualquer valor fora do conjunto conhecido (defensivo:
-- coluna nova já nasce com o padrão, isto só cobre reaplicação).
update public.markets set region = 'sao-gotardo'
 where region not in ('sao-gotardo', 'rio-paranaiba', 'matutina');
update public.markets set city = 'São Gotardo'
 where city is null or btrim(city) = '';
update public.profiles set region = 'sao-gotardo'
 where region not in ('sao-gotardo', 'rio-paranaiba', 'matutina');

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'markets_region_check') then
    alter table public.markets add constraint markets_region_check
      check (region in ('sao-gotardo', 'rio-paranaiba', 'matutina'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_region_check') then
    alter table public.profiles add constraint profiles_region_check
      check (region in ('sao-gotardo', 'rio-paranaiba', 'matutina'));
  end if;
end $$;

create index if not exists markets_region_idx on public.markets (region);

-- Cadastro informa a região: o trigger lê raw_user_meta_data.region
-- (e-mail/senha) validando contra o conjunto; Google sem metadado
-- cai no padrão e o cliente grava a escolha do seletor depois.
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

-- RLS preservada: leitura de markets segue pública e escrita só
-- admin (policies existentes). Em profiles, além do select próprio,
-- o usuário pode atualizar SOMENTE a própria linha e, pelo grant de
-- coluna, somente a coluna region.
alter table public.profiles enable row level security;
drop policy if exists profiles_update_own_region on public.profiles;
create policy profiles_update_own_region on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid()
    and region in ('sao-gotardo', 'rio-paranaiba', 'matutina'));

grant update (region) on public.profiles to authenticated;

notify pgrst, 'reload schema';
