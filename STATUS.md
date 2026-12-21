# Status do PriceLens.AI

Quadro de passagem de bastão entre as duas contas do Muse.
Quem subir código atualiza este arquivo no mesmo push.

- **Última conta que trabalhou:** pricelens (pricelens.ai@gmail.com, a principal)
- **Quando:** 2026-12-21 de madrugada
- **O que mudou:** refatoração de layout/performance a partir das fotos
  do desktop de Jackson (21/12 04:51): Ofertas com caixa "sem recorte" e
  aviso de IA lado a lado no web (empilhado no mobile) e KPI novo
  "Vencendo em 48h" (5 KPIs; mobile em 2 colunas); Folhetos com destaque
  da vigia e card sem recorte lado a lado e título deixando claro que a
  lista mostra todos os folhetos guardados; Cadastrar ofertas com fila e
  upload lado a lado em tela larga (>=1280px, volta a empilhar sem
  espremer), abas distribuídas na largura toda e botão único menor e
  centralizado como padrão compartilhado (nada de botão ocupando a linha
  toda; grupos de ações distribuídos são a exceção). Revisão em lote da
  fila da vigia: seleção + confirmação listando o que entra, oferta sem
  preço fora, folheto duplicado pulado inteiro. Estúdio: prompt manda
  escrever "validade não especificada no folheto" quando o folheto não
  informa vigência. Performance: vídeos de mascote pausam fora da tela e
  preload="none"; groups() uma vez só em Ofertas. Novidades: layout/
  performance para todos, lote/Estúdio para admin.
- **Arquivos tocados:** `src/main.js`, `src/style.css`,
  `src/instagram-studio.js`, `src/changelog.js`, `STATUS.md`
- **Teste pendente de Jackson:** conferir Ofertas/Folhetos/Cadastrar
  ofertas no desktop e no celular (pares lado a lado, botão "Ler ofertas
  do folheto" menor), testar o lote da fila com folheto descartável ou
  revisar os 5 um a um, reprocessar recortes do Serve Mais, e dizer se a
  troca de página parou de travar e se as animações ficaram no ritmo.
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
