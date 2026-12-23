-- PriceLens.AI — trilha de auditoria/correção de oferta (só admin).
-- Auditoria no Estúdio (23/12/2026): correção aprovada pelo admin
-- vendo o folheto atualiza oferta, product_key, comparativo e
-- price_history juntos; esta tabela guarda quem corrigiu, quando e
-- o antes/depois. Sem ela aplicada, o app guarda a trilha só no
-- aparelho (localStorage) e avisa — aplicar no Supabase para a
-- trilha valer em qualquer aparelho.
-- A trilha NÃO vai no campo alert da oferta: alert é observação
-- pública e tiraria a oferta da comparação de avulso.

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
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.offer_audit_log to authenticated;
grant all on public.offer_audit_log to service_role;

notify pgrst, 'reload schema';
