# Status do PriceLens.AI

Quadro de passagem de bastão entre as duas contas do Muse.
Quem subir código atualiza este arquivo no mesmo push.

- **Última conta que trabalhou:** pricelens (pricelens.ai@gmail.com, a principal)
- **Quando:** 2026-12-21 de madrugada
- **O que mudou:** corrigido o bug dos recortes dos folhetos da vigia
  (páginas do bucket Supabase carregavam sem CORS, canvas contaminado,
  recorte vazio em silêncio; Serve Mais publicou 23 ofertas sem imagem).
  `loadImg` agora usa `crossOrigin='anonymous'` em origem http(s) e
  `cropBox` registra o erro. Reprocessar ficou visível: card laranja no
  topo de Folhetos com botão grande "Reprocessar recortes das imagens"
  por folheto com oferta sem recorte, aviso com atalho na tela Ofertas
  (só admin) e botão do folheto renomeado com a contagem. Card da fila
  da vigia em Cadastrar ofertas mostra quantos folhetos aguardam, passo
  a passo e botão grande "Revisar e publicar"; revisão avisa se algum
  recorte falhar. Novidade registrada para audiência admin.
- **Arquivos tocados:** `src/main.js`, `src/changelog.js`, `STATUS.md`
- **Teste pendente de Jackson:** tocar em "Reprocessar recortes das
  imagens" do Serve Mais em Folhetos (23 recortes devem voltar) e
  revisar os folhetos da fila (Paranaíba, Gramari, Segunda do Super
  SSV, Brothers e Camargos) conferindo os recortes na revisão.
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
