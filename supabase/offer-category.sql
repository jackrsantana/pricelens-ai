-- PriceLens.AI — categoria principal gravada + correção manual do admin
-- (23/12/2026, taxonomia enxuta sem "Outros" na arte).
--
-- ESTADO: SQL PRONTO, AINDA NÃO APLICADO. Hoje a categoria é derivada
-- do nome do produto por src/offer-categories.js (mesma função em
-- todas as telas) e a extração já devolve categoria validada contra
-- o vocabulário controlado. Esta coluna guarda a associação da
-- extração e, principalmente, a CORREÇÃO MANUAL do admin, que vence
-- a regra automática. Aplicar uma vez no SQL Editor do Supabase
-- (projeto oficial PriceLens.AI) e depois ligar a leitura/escrita
-- no app; até lá nada quebra, porque o app não seleciona a coluna.
--
-- Vocabulário controlado: só as 13 categorias principais. Natal e
-- Páscoa são etiqueta de ocasião derivada, nunca categoria gravada.
-- Vazio = derivar pela regra; sem classificação = quarentena.

alter table public.offers
  add column if not exists category_override text not null default '';

alter table public.offers
  drop constraint if exists offers_category_override_check;
alter table public.offers
  add constraint offers_category_override_check check (
    category_override in ('', 'Hortifruti', 'Carnes e Aves',
      'Frios e Laticínios', 'Mercearia', 'Arroz Feijão e Básicos',
      'Massas e Molhos', 'Padaria e Congelados', 'Bebidas',
      'Doces e Snacks', 'Limpeza e Lavanderia', 'Higiene e Beleza',
      'Bebê e Pet', 'Casa e Utilidades'));

comment on column public.offers.category_override is
  'Categoria principal corrigida manualmente pelo admin (vocabulário controlado); vazio = derivar pela regra de offer-categories.js. Vence a regra automática.';

notify pgrst, 'reload schema';

-- Conferência depois de aplicar (deve devolver a coluna):
-- select column_name, data_type, column_default
--   from information_schema.columns
--  where table_schema = 'public' and table_name = 'offers'
--    and column_name = 'category_override';
