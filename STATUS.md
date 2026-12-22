# Status do PriceLens.AI

Quadro de passagem de bastão entre as duas contas do Muse.
Quem subir código atualiza este arquivo no mesmo push.

- **Última conta que trabalhou:** pessoal (jack.rsantana@gmail.com, a
  reserva) — correção de datas reconciliada sobre o commit [pricelens]
  da regra do refrigerante da mesma noite (preservada abaixo).
- **Quando:** 2026-12-21 à noite
- **O que mudou:** importação histórica de folheto. `normalizeValidity`
  só sobe o ano (ano lido errado pela IA) se o resultado ficar até 45
  dias depois da referência; validade antiga de verdade é preservada
  (ex.: 27/07/2026 não vira 27/07/2027). Na revisão, validade passada
  mostra aviso de folheto histórico; ao salvar, ofertas e folheto
  ganham `createdAt` no início da vigência, para o histórico de
  preços ficar na época certa. Correção na mesma noite: a IA devolveu
  o lote 1 do Dalila (7 folhetos, 107 ofertas) com vigência em 2027;
  validade foi corrigida na revisão, mas createdAt/validFrom ficaram
  em 2027 e as ofertas pareciam vigentes. Agora normalizeValidity
  também desce ano futuro implausível (>45 dias), o salvamento alinha
  validFrom ao ano da validade e sanitizeStateDates repara
  createdAt/validFrom futuros ao carregar (sincronia do admin grava o
  reparo). Novidade admin no changelog.
- **Arquivos tocados:** `src/main.js`, `src/changelog.js`, `STATUS.md`
- **Fase 1 inteligência econômica (mesma noite):** seção nova na
  Dashboard (logado) com `economicIntel()` determinístico em
  `src/main.js`: classificação de cada oferta vigente contra o
  histórico do próprio mercado (nova mínima, abaixo do habitual,
  habitual, promoção recorrente = desconto anunciado >=10% com >=50%
  dos registros anteriores na faixa do preço atual e preço >=95% da
  mediana, acima do habitual, histórico insuficiente <3 registros),
  KPIs, donut de classificação, registros por mês, recorrentes por
  mercado, listas de quedas reais e promoções recorrentes com
  evidência e toque para o gráfico do produto. Insights locais e
  `insightsSummary()` (IA) incluem esses números. Sem tabela nova:
  usa `price_history` + ofertas. Próximas fases combinadas: cesta
  comparativa, calendário editorial, Estúdio consumindo a inteligência.
- **Correção 22h (pessoal):** unFutureDate descia qualquer data futura
  e jogou a Terça Verde Dalila de 22/12/2026 para 2025; agora só desce
  >45 dias. price_history do lote 1 ficou com valid_from/recorded em
  2027 e duplicatas: historyRecords repara e deduplica na leitura.
  Lote 2 do Dalila importado: 7 folhetos, 141 ofertas/recortes, aviso
  histórico em todos. Lote 3: 7 folhetos, 126 ofertas/recortes.
  Interface não edita vigência de folheto/oferta, então o reparo dos
  4 folhetos de 22/12/2026 jogados para dez/2025 (Dalila, São João,
  Super SSV, ABC Hortifruti; 78 ofertas) entrou em sanitizeStateDates
  pela assinatura exata createdAt 2025-12-22 meio-dia + validade
  dez/2025, subindo tudo de volta para 2026 na leitura; sincronia do
  admin grava na base.
- **Teto de 1000 (pessoal, 22h35):** loadRemote lia tabelas sem
  paginar; Supabase corta em 1000 linhas e syncPublic apagava o que
  não carregou. Perda real: 37 ofertas do Dalila (Terça 01/12: 16→8;
  Celebre 03-14/12: 30→1), a reimportar após o conserto. Agora
  fetchAllRows pagina tudo, upsert em lotes de 500 e exclusão por
  sincronia suspensa se >50 registros.
- **Teste pendente de Jackson:** abrir a Dashboard logado e conferir a
  seção Inteligência econômica com os dados reais (a série do Dalila
  ainda está sendo importada em lotes; lote 1 = 107 ofertas).
- **Regra do refrigerante (pricelens, mesma noite):** fruta/hortifruti
  com nome de sabor (uva, cereja, manga, abacaxi, laranja, limão,
  morango, maracujá, guaraná fruta) só vira "Refrigerante" com
  contexto de bebida (ref./refrigerante, marca de refrigerante ou
  volume em L/ml/lata/garrafa PET); com peso/unidade mantém a fruta.
  Suco é suco. `canonicalProduct` recebe qty/unit; chamadores passam
  a quantidade; prompt de extração com a mesma regra. Base auditada:
  4 ofertas históricas do Dalila corrigidas pelos recortes (abacaxi
  graúdo 1un x2, maracujá 1kg, morango bandeja 250g), incluindo
  price_history. Arquivos: `src/normalize.js`, `src/main.js`,
  `api/extract-flyer.js`, `api/notify.js`, `src/changelog.js`.
- **Teste pendente (regra do refrigerante):** próximo folheto de
  hortifruti, conferir que as frutas entram com o nome da fruta.
- **Observação:** a revisão individual da fila (`openQueueReview`)
  não carrega o `source_url` para o folheto publicado — só o lote
  carrega. Não mexido; avaliar se vale igualar.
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
