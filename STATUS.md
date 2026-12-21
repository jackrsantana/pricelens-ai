# Status do PriceLens.AI

Quadro de passagem de bastão entre as duas contas do Muse.
Quem subir código atualiza este arquivo no mesmo push.

- **Última conta que trabalhou:** pricelens (pricelens.ai@gmail.com, a principal)
- **Quando:** 2026-12-21 à tarde
- **O que mudou:** desagrupamento de ofertas (pedido de Jackson): mercado
  que junta 2-4 produtos diferentes na mesma oferta/preço (ex.: "Ameixa
  BJ 500g ou Cereja BJ 250g") agora gera uma oferta separada por produto,
  mesmo preço/antigo e MESMO box/recorte da imagem, sem gerar imagem.
  Prompt de extração instrui a IA a devolver já desagrupado; se escapar,
  `expandGroupedOffers` (src/normalize.js) desagrupa ao carregar a fila,
  abrir revisão, publicar em lote e ler com IA — conservador: só separa
  sozinho quando cada parte traz quantidade própria; variante do mesmo
  produto ("batata branca ou roxa") não separa; agrupamento sinalizado
  sem detalhe mantém alerta e fica fora do lote. Novidade admin.
  Fila: ABC Hortifruti 21-24/12 desagrupado na fila (16 -> 19 ofertas,
  0 sinalizadas), nada publicado.
- **Arquivos tocados:** `api/extract-flyer.js`, `src/normalize.js`,
  `src/main.js`, `src/changelog.js`, `STATUS.md`
- **Teste pendente de Jackson:** revisar o ABC Hortifruti na fila (19
  ofertas, irmãs com mesmo recorte) e conferir no próximo folheto
  agrupado se a leitura já vem separada.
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
