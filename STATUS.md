# Status do PriceLens.AI

Quadro de passagem de bastão entre as duas contas do Muse.
Quem subir código atualiza este arquivo no mesmo push.

- **Última conta que trabalhou:** pessoal (jack.rsantana@gmail.com, a
  reserva), chamada por Jackson para assumir — Estúdio minimalista +
  performance, reconciliada sobre a main aa5dc49 [pricelens] (tema do
  dia/rivalidade preservados no motor; a tela foi simplificada).
- **Quando:** 2026-12-22 à noite
- **O que mudou:** 1) Estúdio limpo: logo/paleta travadas; editável só
  mascote, título, subtítulo, data, horário, rodapé/CTA, layout
  Grade/Pilha, categoria temática (Hortifruti, Carnes, Limpeza,
  Cuidados Pessoais, Fitness, Bebidas, Padaria & Café da Manhã,
  Mercearia, Bombonière, Cesta Econômica) e seleção por checkbox com
  filtro Novas ofertas (72h). Botão Sugerir texto isolado por campo
  (sugestões locais determinísticas, sem backend novo). Critérios/
  filtros/tema/relatório saíram da tela; motor de score/rivalidade
  continua interno. 2) Card com preço + comparativo equivalente (mesmo
  produto+quantidade, outro mercado vigente sem condição/alerta;
  oculto sem match) e selo discreto de IA. Prompt do Gemini atualizado
  (layout/categoria/data/hora) + prompt curto estruturado --ar 4:5.
  3) Mascotes em moldura (borda da paleta, aspect-ratio, overflow
  hidden, safe-padding, contain), sem zoom/scale que corte, sem PNG
  balançando, fallback que remove a moldura em falha. 4) Performance:
  Estúdio lazy (bundle inicial 382→323 kB, gzip 124→105 kB), fim das
  esperas artificiais (loading/boot 1,8s, lote infinito 2,2s→0,3s),
  loadRemote com colunas enxutas e price_history em paralelo,
  contadores fora do boot, cache de estado versionado, SW com
  stale-while-revalidate TTL 5 min só p/ tabelas públicas, headers
  imutáveis p/ /anim e imagens, boot com preload do poster e vídeo
  em metadata.
- **Arquivos tocados:** `src/instagram-studio.js`, `src/main.js`,
  `src/style.css`, `src/changelog.js`, `public/sw.js`, `index.html`,
  `vercel.json`, `STATUS.md`
- **Teste:** `vite build` ok; harness Node do Estúdio com dados de
  exemplo (categoria, rival equivalente, vencido fora, 5 botões
  Sugerir texto, categorias, Grade/Pilha, selo IA, prompt curto,
  sem critérios/filtros na tela) passou. Screenshot logado desktop/
  mobile NÃO feito nesta conta (sem navegador aqui); teste de Jackson:
  abrir o Estúdio, trocar categoria/layout/mascote, marcar/desmarcar
  ofertas, usar Sugerir texto em cada campo e copiar os dois prompts.
- **Vercel conectada ao GitHub** desde 2026-12-20: push na `main`
  publica sozinho. Deploy manual não é o caminho.
- **Espaço PriceLens.AI no Muse excluído** na conta principal em
  2026-12-20 por decisão de Jackson: foco total no site.
- **Pendências conhecidas:** validade das 38 ofertas do Mirante;
  Camargos Especial de Aniversário aguardando validade da legenda
  (não salvo); webhooks do Mercado Pago e teste de assinatura;
  SMTP do Gmail no Supabase; vigia com 12 mercados.
