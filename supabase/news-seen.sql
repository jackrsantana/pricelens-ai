-- Tela de novidades (2026-12-19): guarda até quando cada usuário já viu
-- as novidades do sistema, para mostrar só o que entrou desde o último
-- acesso (em qualquer aparelho). O registro das novidades em si vive no
-- código (src/changelog.js); aqui fica só o marcador de "já vi até aqui".
-- O usuário só pode atualizar a própria coluna news_seen_at (grant por
-- coluna): papel, e-mail etc. continuam intocáveis pela API comum.

alter table public.profiles
  add column if not exists news_seen_at timestamptz;

drop policy if exists profiles_update_own_news on public.profiles;
create policy profiles_update_own_news on public.profiles
  for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

grant update (news_seen_at) on public.profiles to authenticated;
notify pgrst, 'reload schema';
