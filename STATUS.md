# Status do PriceLens.AI

Quadro de passagem de bastão entre as duas contas do Muse.
Quem subir código atualiza este arquivo no mesmo push.

- **Última conta que trabalhou:** pricelens (pricelens.ai@gmail.com, a
  principal) — Estúdio/terminologia, reconciliada sobre a main
  32a41ab8 [pessoal] (paginação + trava, preservados).
- **Quando:** 2026-12-22 de manhã
- **O que mudou:** 1) Terminologia: "publicar" virou "subir para o
  site" nos rótulos principais da fila da vigia, lote (botão,
  confirmação, loading, toasts), revisão, destaque da vigia e
  relatório do admin em `src/main.js`; publicar/postar só para rede
  social (Estúdio: "nada é postado no Instagram automaticamente").
  2) Estúdio (`src/instagram-studio.js`): bloco "0 · Tema do dia" com
  calendário semanal no código (rotação do kit seg–dom + feira
  hortifruti ter/qua, sugestão de um toque sem travar), blocos prontos
  tema/critério/mascote, campo de tema superficial que foca o Top na
  categoria quando há itens reais (>=3) e gera título/cabeçalho com a
  quantidade real de ofertas (não sempre Top 10), botão regerar
  título variando sugestões. 3) Rivalidade: item do Top com mesmo
  tipo+quantidade vigente em outro mercado sem condição/alerta ganha
  no prompt linhazinha de comparativo bem menor sob o preço em
  destaque (ex.: Dalila R$ 2,99 · Serve Mais R$ 3,09), sem
  sobreposição; sem rival confiável nada é inventado; legenda
  evidencia o comparativo. Rodapé "Sistema em fase BETA" (não havia
  "bete"), apoio link da bio, @pricelens.ai, validade nos cards,
  medalhas 1–3, selo de novos 72h só se verdade, molde travado
  2 anexos — mantidos/conferidos. Changelog audiência admin.
- **Arquivos tocados:** `src/main.js`, `src/instagram-studio.js`,
  `src/changelog.js`, `STATUS.md`
- **Teste:** prompt gerado com dados de exemplo internos (harness):
  título de feira com nº real, linha de rivalidade, rival
  condicionado fora, BETA, validade/não especificada, medalha, selo
  72h, comparativo na legenda, horário verbatim — tudo passou.
  Screenshot logado do Estúdio NÃO feito (sem sessão admin aqui);
  teste de Jackson: abrir Estúdio, tocar na sugestão de terça,
  conferir título/itens e copiar o prompt.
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
