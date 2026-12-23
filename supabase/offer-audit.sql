-- PriceLens.AI — trilha de auditoria/correção de oferta (só admin).
-- Auditoria no Estúdio (23/12/2026): correção aprovada pelo admin
-- vendo o folheto atualiza oferta, product_key, comparativo e
-- price_history juntos; esta tabela guarda quem corrigiu, quando e
-- o antes/depois. A trilha NÃO vai no campo alert da oferta: alert
-- é observação pública e tiraria a oferta da comparação de avulso.
--
-- DIAGNÓSTICO 23/12/2026: as 3 primeiras correções (Avivar e os 2
-- queijos) salvaram na oferta, mas a trilha ficou só no aparelho
-- porque este SQL NUNCA foi aplicado: a tabela não existe no
-- schema cache do PostgREST (PGRST205). Não foi política recusando
-- o admin — sem tabela, não há onde gravar.
--
-- COMO APLICAR: Supabase Dashboard > SQL Editor > colar este
-- arquivo inteiro > Run. Idempotente: rodar de novo não duplica
-- tabela, política nem os registros retroativos abaixo.
-- Menor privilégio: authenticated só SELECT+INSERT e a política
-- exige public.is_admin() (só pricelens.ai@gmail.com é admin);
-- anon não tem grant nenhum; ninguém atualiza/apaga trilha pela
-- API (trilha é registro, não se reescreve).

create table if not exists public.offer_audit_log (
  id uuid primary key default gen_random_uuid(),
  offer_id text not null,
  admin_id uuid,
  admin_email text not null default '',
  before jsonb not null default '{}'::jsonb,
  after jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists offer_audit_log_offer_idx
  on public.offer_audit_log (offer_id, created_at desc);

alter table public.offer_audit_log enable row level security;
drop policy if exists offer_audit_log_admin on public.offer_audit_log;
create policy offer_audit_log_admin on public.offer_audit_log
  for select to authenticated
  using (public.is_admin());
drop policy if exists offer_audit_log_admin_insert on public.offer_audit_log;
create policy offer_audit_log_admin_insert on public.offer_audit_log
  for insert to authenticated
  with check (public.is_admin());

revoke all on public.offer_audit_log from anon;
revoke update, delete on public.offer_audit_log from authenticated;
grant select, insert on public.offer_audit_log to authenticated;
grant all on public.offer_audit_log to service_role;

-- Registros retroativos das 3 correções de 23/12/2026, feitas e
-- verificadas pela sessão admin antes de a tabela existir.
-- Marcados como retroativos no before/after; data é o dia da
-- correção (sem inventar hora exata: meio-dia de Brasília só
-- para caber no timestamptz). Idempotente pelo marcador.
insert into public.offer_audit_log (offer_id, admin_email, before, after, created_at)
select v.offer_id, 'pricelens.ai@gmail.com', v.before, v.after,
       '2026-12-23T12:00:00-03:00'::timestamptz
from (values
  ('br2if2dtnf18',
   '{"product":"Filé de peito de frango","brand":"Avivar","qty":1,"unit":"kg","price":11.98,"oldPrice":14.98,"marketId":"lrezivl5c2qv","validUntil":"2026-12-24","condition":"","alert":"","key":"file peito frango|1000|g","retroativo":true,"nota":"registro retroativo da correcao verificada em 23/12/2026; trilha original ficou so no aparelho porque a tabela ainda nao existia"}'::jsonb,
   '{"product":"Filé de peito de frango desfiado","brand":"Avivar","qty":400,"unit":"g","price":11.98,"oldPrice":14.98,"marketId":"lrezivl5c2qv","validUntil":"2026-12-24","condition":"","alert":"","key":"file peito frango desfiado|400|g","retroativo":true}'::jsonb),
  ('9pbapu6wdh2h',
   '{"product":"Queijo Coalho Espeto","brand":"Canto de Minas","qty":1000,"unit":"g","price":8.99,"oldPrice":10.29,"marketId":"ft3p8pj3xlh7","validUntil":"2026-12-28","condition":"","alert":"","key":"queijo coalho espeto|1000|g","retroativo":true,"nota":"registro retroativo da correcao verificada em 23/12/2026; recorte diz A CADA 100G"}'::jsonb,
   '{"product":"Queijo Coalho Espeto","brand":"Canto de Minas","qty":100,"unit":"g","price":8.99,"oldPrice":10.29,"marketId":"ft3p8pj3xlh7","validUntil":"2026-12-28","condition":"","alert":"","key":"queijo coalho espeto|100|g","retroativo":true}'::jsonb),
  ('nym98i41dh2h',
   '{"product":"Queijo Nozinho","brand":"Sg Lac","qty":1000,"unit":"g","price":5.99,"oldPrice":6.79,"marketId":"ft3p8pj3xlh7","validUntil":"2026-12-28","condition":"","alert":"","key":"queijo nozinho|1000|g","retroativo":true,"nota":"registro retroativo da correcao verificada em 23/12/2026; recorte diz A CADA 100G"}'::jsonb,
   '{"product":"Queijo Nozinho","brand":"Sg Lac","qty":100,"unit":"g","price":5.99,"oldPrice":6.79,"marketId":"ft3p8pj3xlh7","validUntil":"2026-12-28","condition":"","alert":"","key":"queijo nozinho|100|g","retroativo":true}'::jsonb)
) as v(offer_id, before, after)
where not exists (
  select 1 from public.offer_audit_log t
  where t.offer_id = v.offer_id
    and t.before ->> 'retroativo' = 'true'
);

notify pgrst, 'reload schema';

-- Conferência (rodar depois, deve devolver as 3 linhas):
-- select offer_id, admin_email, created_at,
--        before ->> 'product' as antes, before ->> 'qty' as qty_antes,
--        after  ->> 'product' as depois, after ->> 'qty' as qty_depois
--   from public.offer_audit_log
--  where offer_id in ('br2if2dtnf18','9pbapu6wdh2h','nym98i41dh2h')
--  order by created_at;
