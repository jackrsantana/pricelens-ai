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
