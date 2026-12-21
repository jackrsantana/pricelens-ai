# Status do PriceLens.AI

Quadro de passagem de bastão entre as duas contas do Muse.
Quem subir código atualiza este arquivo no mesmo push.

- **Última conta que trabalhou:** pessoal (jack.rsantana@gmail.com, a
  reserva) — Jackson chamou para assumir e corrigir o link quebrado.
- **Quando:** 2026-12-21 à tarde
- **O que mudou:** link "Ver post original" da fila/folhetos caía no
  404 da Vercel quando a origem gravada não era URL (ABC Hortifruti
  21-24/12 na fila tinha source_url =
  "jackson-imagem-abc-hortifruti-natal-2026-12-21-a-24", sem https://,
  e o navegador tratava como caminho do próprio site). Novo helper
  `validSourceUrl` em `src/main.js`: link só renderiza se a origem
  começar com http(s):// — vale para o destaque da fila em Folhetos, a
  fila em Cadastrar ofertas e o botão "Ver postagem original" do
  folheto publicado; publicação em lote e leitura da base também
  saneiam a origem (slug vira vazio e some na próxima sincronia).
  Novidade admin no changelog. Nada publicado nem alterado na fila:
  o ABC Hortifruti segue aguardando revisão (19 ofertas).
- **Arquivos tocados:** `src/main.js`, `src/changelog.js`, `STATUS.md`
- **Teste pendente de Jackson:** abrir Folhetos/Cadastrar ofertas e
  conferir que o ABC Hortifruti na fila não mostra mais "Ver post
  original" (e revisar as 19 ofertas, pendência anterior); folheto
  vindo de postagem (ex.: ABC 17-24/12) mantém o botão funcionando.
- **Observação:** a revisão individual da fila (`openQueueReview`)
  não carrega o `source_url` para o folheto publicado — só o lote
  carrega. Não mexido nesta correção; avaliar se vale igualar.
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
