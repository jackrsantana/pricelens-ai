# Status do PriceLens.AI

Quadro de passagem de bastão entre as duas contas do Muse.
Quem subir código atualiza este arquivo no mesmo push.

- **Última conta que trabalhou:** pricelens (pricelens.ai@gmail.com, a principal)
- **Quando:** 2026-12-21 de madrugada (quarta entrega)
- **O que mudou:** contato dos mercados. Jackson perguntou se dava para
  obter endereço/telefone/WhatsApp dos 6 mercados sem endereço pelas
  páginas oficiais e incluir na seção Mercados + link da postagem nos
  folhetos. Pesquisado nos perfis oficiais do Instagram (bio/business
  info) e Google Places: os 11 mercados agora têm endereço (Brothers,
  Dalila 3 lojas, Gramari 3 lojas, Mirante, Camargos Guarda dos
  Ferreiros, Serve Mais; ABC corrigido para Av. 30 de Setembro, 10 -
  Taquaril, estava Frutal/Uberlândia), telefone e WhatsApp oficial
  (link wa.me/message ou número publicado; Dalila/ABC via link de
  pedidos oficial; Super SSV só telefone do Google Places, WhatsApp
  de loja não confirmado — o número que circula é do RH, não entrou).
  Colunas markets.phone/whatsapp/instagram e flyers.source_url
  (supabase/market-contacts.sql, aplicada em 21/12, RLS preservada).
  Tela Mercados: botões tel:/WhatsApp (mensagem educada pré-preenchida
  quando é número)/Instagram, cards da linha com mesma altura e ações
  presas embaixo; formulário do mercado edita os campos novos.
  Folhetos: botão "Ver postagem original" quando há URL real (11
  folhetos preenchidos do registro da vigia; fila aprovada passa a
  guardar source_url no folheto). Coordenadas preenchidas onde a fonte
  oficial/Google deu (Brothers, Dalila, Serve Mais, Super SSV, Juliano).
  Novidade audiência todos.
- **Arquivos tocados:** `src/main.js`, `src/style.css`,
  `src/changelog.js`, `supabase/market-contacts.sql`,
  `supabase/schema.sql`, `STATUS.md`
- **Teste pendente de Jackson:** abrir Mercados no desktop/celular e
  conferir endereço/telefone/WhatsApp de cada um; tocar num WhatsApp e
  num telefone; em Folhetos, "Ver postagem original". Validação aqui:
  build + base conferida; sem aparelho real.
- **Vercel conectada ao GitHub** desde 2026-12-20: push na `main`
  publica sozinho. Deploy manual não é o caminho.
- **Espaço PriceLens.AI no Muse excluído** na conta principal em
  2026-12-20 por decisão de Jackson: foco total no site.
- **Pendências conhecidas:** validade das 38 ofertas do Mirante no
  sistema (folheto até 20/12, sem validade registrada); webhooks do
  Mercado Pago (Planos e assinaturas + Pagamentos) e teste de
  assinatura de R$ 1/mês; SMTP do Gmail no Supabase para templates em
  português (ponte até domínio próprio + Resend); seguir manualmente
  Paranaíba e Serve Mais no Instagram; vigia agora com 12 mercados
  (entraram Paranaíba, Serve Mais, Mercadão do Sheik e Camargos em
  2026-12-20).
