# Status do PriceLens.AI

Quadro de passagem de bastão entre as duas contas do Muse.
Quem subir código atualiza este arquivo no mesmo push.

- **Última conta que trabalhou:** pricelens (pricelens.ai@gmail.com, a principal)
- **Quando:** 2026-12-21 de madrugada
- **O que mudou:** abertura sem pipoco + botões do Dashboard alinhados, a
  partir do vídeo de Jackson (21/12 05:10). Causa do pipoco: authReady
  liberava o Dashboard antes de perfil/dados e cada chegada redesenhava a
  página. Agora a abertura (Lupi em vídeo de verdade, lupi-ampliando, +
  skeleton de cards) fica até sessão, perfil, dados, contadores do admin e
  contador de apoiadores chegarem, com mínimo de ~1,8s, e a tela monta uma
  vez só; evento inicial de auth não recarrega tudo; login/logout usa o
  loading central. Apoiadores e insights têm skeleton/cache para não
  pipocar. Botões "Enviar folheto" e "Estúdio: prompt do dia" no mesmo
  padrão: ícone proporcional perto do texto, centrados nos dois eixos,
  mesmo tamanho na linha (mobile empilhado); .btn com ícone virou flex
  centrado no sistema todo. Novidade para todos.
- **Arquivos tocados:** `index.html`, `src/main.js`, `src/style.css`,
  `src/changelog.js`, `STATUS.md`
- **Teste pendente de Jackson:** recarregar o Dashboard no desktop e no
  celular e confirmar: Lupi animado na abertura, nada surgindo aos poucos
  depois, botões alinhados. Sem navegador headless aqui: validação foi
  build + bundle/deploy; visual no aparelho dele é o que fecha.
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
