-- Contato dos mercados (telefone/WhatsApp/Instagram oficiais) e link da
-- postagem original do folheto. Aplicada em 2026-12-21.
-- phone/whatsapp: texto livre, uma linha por loja no formato
-- "Rótulo: valor" quando houver mais de uma; whatsapp aceita número
-- ou URL oficial (wa.me/message/..., link de pedidos).
alter table public.markets add column if not exists phone text default '';
alter table public.markets add column if not exists whatsapp text default '';
alter table public.markets add column if not exists instagram text default '';
alter table public.flyers add column if not exists source_url text default '';
-- RLS já existente nas duas tabelas (leitura pública, escrita só admin)
-- cobre as colunas novas; nenhuma policy nova é necessária.
