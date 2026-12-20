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
