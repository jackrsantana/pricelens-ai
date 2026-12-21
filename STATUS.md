# Status do PriceLens.AI

Quadro de passagem de bastão entre as duas contas do Muse.
Quem subir código atualiza este arquivo no mesmo push.

- **Última conta que trabalhou:** pricelens (pricelens.ai@gmail.com, a principal)
- **Quando:** 2026-12-21 de madrugada (terceira entrega)
- **O que mudou:** Jackson aprovou "corrige o Paranaíba agora e implementa
  a salvaguarda completa" depois de aprovar em lote, sem ler o aviso, o
  folheto do Paranaíba com itens condicionados. (1) Dados corrigidos na
  base: Skol 350ml R$ 2,99 condition="preço por lata só no multipack" e
  Brahma 350ml R$ 3,39 condition="preço por lata só no pack com 18"
  (fora da comparação de lata avulsa); arroz Codil R$ 21,99 e pão
  Pullman R$ 8,99 alert="peso não especificado no folheto"; fralda
  Personal Hiper R$ 49,90 alert com pacote M70/G60/XG50/XXG50; bala
  Fini alert 80/90g conforme sabor; Bombril 45g confirmado sem alerta;
  mercado Supermercados Paranaíba com endereço das 3 lojas. Histórico
  não foi apagado nem ganhou registro novo (update só de
  condition/alert não dispara o trigger). (2) Salvaguarda em 3 camadas:
  extração IA devolve condicao/alerta (prompt + normalizeOffer aceita
  condicao/alerta da vigia); colunas offers.condition/alert
  (supabase/offer-condition-alert.sql, aplicada em 21/12, RLS
  preservada); fila com selo laranja "⚠️ N item(ns) para conferir" com
  motivo (Cadastrar ofertas e destaque em Folhetos); lote barra
  folheto sinalizado (caixinha desabilitada, selecionar todos só
  limpos, confirmação lista barrados e por quê, trava anti
  clique-duplo/loading mantidos); revisão individual destaca
  sinalizados no topo com campos Condição/Alerta editáveis; manual/
  editar oferta também tem os campos. (3) Exibição: condição/alerta
  visíveis no card e nas tabelas; oferta sinalizada fora de groups()
  (comparação, Melhores, economia, desejos, receitas, destaque) e sem
  preço por unidade; Estúdio exclui alerta de peso do Top e preço
  condicionado só entra com condição obrigatória no card/prompt.
  Novidades: condição visível (todos) + salvaguarda (admin).
- **Arquivos tocados:** `api/extract-flyer.js`, `src/normalize.js`,
  `src/main.js`, `src/instagram-studio.js`, `src/changelog.js`,
  `supabase/offer-condition-alert.sql`, `supabase/schema.sql`,
  `STATUS.md` (e, fora do repo, doc do payload em
  vigia-enqueue.py com condicao/alerta)
- **Teste pendente de Jackson:** abrir Ofertas/Melhores e conferir
  cerveja 350ml sem Skol/Brahma do Paranaíba na comparação (condição
  visível no card em Ofertas), endereço das 3 lojas em Mercados, e na
  próxima vigia com item sinalizado conferir selo na fila + caixinha
  do lote desabilitada. Validação aqui: build + base conferida por
  consulta; sem aparelho real logado como admin.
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
