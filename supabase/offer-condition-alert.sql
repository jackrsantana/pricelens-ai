-- Condição e alerta da oferta (salvaguarda aprovada por Jackson em
-- 2026-12-21, depois do lote do Paranaíba): preço que só vale numa
-- condição (pack/multipack/clube/leve X pague Y) e item com peso ou
-- quantidade não especificada/variável no folheto precisam viajar com
-- a oferta. Com condition ou alert preenchidos, a oferta sai da
-- comparação de avulso e do preço por unidade comparável, a condição
-- aparece no card e o folheto sinalizado não entra em publicação em
-- lote (só revisão individual). RLS existente preservada: leitura
-- pública, escrita só admin.
alter table public.offers add column if not exists condition text not null default '';
alter table public.offers add column if not exists alert text not null default '';
