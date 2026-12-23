-- PriceLens.AI — rascunhos salvos do Estúdio de Prompts (só admin).
-- Aplicada em 2026-12-23 a pedido de Jackson: acessar os conjuntos
-- (tema, mascote, textos, prompt, legenda e itens) direto pelo site,
-- de qualquer aparelho logado como admin, sem depender do Muse.

create table if not exists public.studio_drafts (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  subtitle text not null default '',
  footer text not null default '',
  theme text not null default '',
  criteria jsonb not null default '[]'::jsonb,
  mascot text not null default 'lupi'
    check (mascot in ('lupi', 'faro', 'olivia')),
  layout text not null default 'grade',
  format text not null default 'unico',
  art_date date,
  art_time text not null default '',
  prompt text not null default '',
  caption text not null default '',
  items jsonb not null default '[]'::jsonb,
  status text not null default 'rascunho'
    check (status in ('rascunho', 'postado')),
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists studio_drafts_status_idx
  on public.studio_drafts (status, created_at desc);

alter table public.studio_drafts enable row level security;
drop policy if exists studio_drafts_admin on public.studio_drafts;
create policy studio_drafts_admin on public.studio_drafts
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.studio_drafts to authenticated;
grant all on public.studio_drafts to service_role;

notify pgrst, 'reload schema';
