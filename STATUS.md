# Status do PriceLens.AI

Quadro de passagem de bastão entre as duas contas do Muse.
Quem subir código atualiza este arquivo no mesmo push.

- **Última conta que trabalhou:** pricelens (pricelens.ai@gmail.com, a principal)
- **Quando:** 2026-12-21 de manhã (segunda entrega)
- **O que mudou:** a partir das 4 fotos + observações de Jackson (21/12
  05:19): (1) preços das barrinhas reconferidos nas páginas oficiais —
  Claude Pro R$ 110/mês no Brasil (anual R$ 1.100 de uma vez, ≈R$ 92/mês;
  era o 92 vs 110 que ele viu) e ChatGPT Plus R$ 99,90/mês, sem conversão
  do dólar; meta total R$ 718,46/mês, fonte/data/câmbio explícitos na tela.
  Gemini R$ 96,99, Supabase US$ 25, Resend US$ 40, domínio R$ 40/ano e
  Hostinger VM2 R$ 38,99/24 meses confirmados. (2) Abertura: mascote
  estático era preload="none" sem play() — agora preload="auto" + play()
  explícito na abertura e no loading, skeleton removido da abertura
  (barra animada discreta), gate de dados mantido. (3) Gráficos/quadros
  do Dashboard com mesma altura na linha (stretch + card flex, espaço
  dentro do quadro), rótulos de mercado curtos e rotacionados.
  (4) Melhores ofertas: 5º KPI "Vencendo em 48h" (produtos comparados
  cuja melhor oferta vence hoje/amanhã), grade 5 no web / 2 no mobile.
  (5) Lote com loading central + progresso, botão desabilitado e trava
  anti clique-duplo; Estúdio com cache do cálculo pesado (Top+insights)
  por ofertas/controles, contra o travamento ao entrar. Novidades:
  preços/layout todos, lote/Estúdio admin.
- **Arquivos tocados:** `index.html`, `src/main.js`, `src/style.css`,
  `src/instagram-studio.js`, `src/changelog.js`, `STATUS.md`
- **Teste pendente de Jackson:** recarregar no desktop/celular e confirmar:
  Lupi animado tocando na abertura (sem skeleton), gráficos do mesmo
  tamanho sem filete vazio e rótulos legíveis, KPI novo em Melhores,
  barrinhas com Claude R$ 110 / ChatGPT R$ 99,90, lote com loading e
  Estúdio sem travar. Sem navegador headless aqui: validação foi build +
  bundle/deploy; visual no aparelho dele é o que fecha.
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
