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
