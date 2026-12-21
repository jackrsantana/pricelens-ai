# Status do PriceLens.AI

Quadro de passagem de bastão entre as duas contas do Muse.
Quem subir código atualiza este arquivo no mesmo push.

- **Última conta que trabalhou:** pricelens (pricelens.ai@gmail.com, a principal)
- **Quando:** 2026-12-21 de madrugada
- **O que mudou:** tela Folhetos com layout corrigido (print de Jackson:
  card "Ofertas sem recorte" espremia o texto em coluna vertical no
  celular; mesmo padrão existia no card da fila em Cadastrar ofertas).
  Itens de alerta/fila agora empilham no mobile e ficam em colunas no
  web; cards de folheto com altura igualada na linha e ações embaixo,
  sem filete vazio. Destaque dos folhetos identificados pela vigia na
  tela Folhetos (admin), com atalho para revisar em Cadastrar ofertas.
  Relatório do admin (só admin) em Folhetos: feito/falta/atenção/
  cobertura derivados dos dados reais, com copiar em texto. Novidade
  registrada para audiência admin. Antes disso, na mesma madrugada:
  corrigido o bug dos recortes da vigia (CORS no bucket Supabase) e
  reprocessar ficou visível em Folhetos/Ofertas.
- **Arquivos tocados:** `src/main.js`, `src/style.css`,
  `src/changelog.js`, `STATUS.md`
- **Teste pendente de Jackson:** abrir Folhetos no celular e conferir
  o card laranja legível, o destaque da vigia e o relatório; tocar em
  "Reprocessar recortes das imagens" do Serve Mais (23 recortes devem
  voltar) e revisar os folhetos da fila (Segunda do Super SSV,
  Gramari, Paranaíba, Brothers e Camargos) conferindo os recortes.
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
