# Status do PriceLens.AI

Quadro de passagem de bastão entre as duas contas do Muse.
Quem subir código atualiza este arquivo no mesmo push.

- **Última conta que trabalhou:** pessoal (jack.rsantana@gmail.com, a
  reserva), chamada por Jackson para assumir — acabamento mobile do
  Estúdio após verificação visual real no celular, reconciliado
  arquivo a arquivo sobre a main 20f961c [pessoal] (correção da
  animação do Lupi), sem reverter essa correção.
- **Quando:** 2026-12-22 à noite
- **O que mudou (acabamento):** 1) Barra inferior mobile cabe inteira
  (rótulos curtos Início/Top/…, flex igual, sem rolagem/corte/fade) e
  conteúdo com respiro inferior + safe-area. 2) Data/hora legíveis:
  color-scheme dark global + meta, texto claro, ícone nativo dourado e
  grade data/hora com Sugerir abaixo (campo com largura real).
  3) Título/subtítulo em textarea rows=2 com quebra. 4) Moldura do
  mascote no mesmo preto do fundo embutido do asset (quadrado some;
  limitação: mp4/poster têm preto embutido, blend apagaria partes
  pretas do personagem). 5) Sugerir texto sempre diferente do vigente
  (inclui placeholder) já no 1º clique, nos 5 campos. 6) Abertura sem
  espera artificial: perfil+dados em paralelo, pwa.refresh em segundo
  plano sem segurar Novidades, news sem delay de 700ms/900ms; splash
  continua só durante sessão/dados reais, na moldura maior da
  correção da animação.
- **Antes, no mesmo dia (animação, 20f961c):** vídeo lupi-ampliando
  reencodado sem a fase de zoom que cortava etiqueta/pés/cabo dentro
  do asset (trim 1,7–4,3s do trecho inteiro + pad preto + loop
  ping-pong, poster novo, b64 em partes); splash em moldura 210px com
  borda/respiro; Dashboard maior (head 84px, veredito 116px, news
  124px, loading 160px), contain em tudo, fallback sem caixa preta
  mantido. E, antes disso, Estúdio limpo: logo/paleta travadas;
  editável só mascote, título, subtítulo, data, horário, rodapé/CTA,
  layout Grade/Pilha, categoria temática (Hortifruti, Carnes,
  Limpeza, Cuidados Pessoais, Fitness, Bebidas, Padaria & Café da
  Manhã, Mercearia, Bombonière, Cesta Econômica) e seleção por
  checkbox com filtro Novas ofertas (72h). Botão Sugerir texto
  isolado por campo (sugestões locais determinísticas, sem backend
  novo). Critérios/filtros/tema/relatório saíram da tela; motor de
  score/rivalidade continua interno. Card com preço + comparativo
  equivalente (mesmo produto+quantidade, outro mercado vigente sem
  condição/alerta; oculto sem match) e selo discreto de IA. Prompt do
  Gemini atualizado (layout/categoria/data/hora) + prompt curto
  estruturado --ar 4:5. Mascotes em moldura (borda da paleta,
  aspect-ratio, overflow hidden, safe-padding, contain), sem
  zoom/scale que corte, sem PNG balançando, fallback que remove a
  moldura em falha. Performance: Estúdio lazy (bundle inicial
  382→323 kB, gzip 124→105 kB), fim das esperas artificiais
  (loading/boot 1,8s, lote infinito 2,2s→0,3s), loadRemote com
  colunas enxutas e price_history em paralelo, contadores fora do
  boot, cache de estado versionado, SW com stale-while-revalidate
  TTL 5 min só p/ tabelas públicas, headers imutáveis p/ /anim e
  imagens, boot com preload do poster e vídeo em metadata.
- **Arquivos tocados (acabamento):** `src/instagram-studio.js`,
  `src/main.js`, `src/style.css`, `src/changelog.js`, `src/news.js`,
  `index.html`, `STATUS.md` (animação tocou `index.html`,
  `src/style.css`, `src/changelog.js`, `assets/anim__lupi-ampliando.*`
  e `STATUS.md`; conflitos de merge resolvidos mantendo os dois
  lados)
- **Teste:** `vite build` ok (Estúdio continua chunk lazy separado,
  inicial ~324 kB); harness Node clicando 4x em cada um dos 5 botões
  Sugerir texto — toda vez mudou para texto diferente do vigente,
  incluindo 1º clique do título — e conferindo textarea de título/
  subtítulo, date/time e prompt curto --ar 4:5. Conferência visual
  logada no celular NÃO refeita nesta conta (sem navegador aqui);
  teste de Jackson: recarregar no celular e conferir barra inferior
  inteira, data/hora legíveis, título sem corte, mascote sem quadrado
  marcado, Sugerir texto trocando no 1º clique e splash com o Lupi
  inteiro na moldura maior.
- **Vercel conectada ao GitHub** desde 2026-12-20: push na `main`
  publica sozinho. Deploy manual não é o caminho.
- **Espaço PriceLens.AI no Muse excluído** na conta principal em
  2026-12-20 por decisão de Jackson: foco total no site.
- **Pendências conhecidas:** validade das 38 ofertas do Mirante;
  Camargos Especial de Aniversário aguardando validade da legenda
  (não salvo); webhooks do Mercado Pago e teste de assinatura;
  SMTP do Gmail no Supabase; vigia com 12 mercados.
