# Status do PriceLens.AI

Quadro de passagem de bastão entre as duas contas do Muse.
Quem subir código atualiza este arquivo no mesmo push.
- **Comparativo layout largura total (26/12, conta [pricelens],
  foto de Jackson desktop inadmissível):** sobre main 5ac6eaf.
  Causa: cardlist em colunas ~420px espremia KPIs/tabela/badges,
  preview branca largura total com recorte minúsculo. Correção:
  best-list 1 coluna largura útil (wrap 1320px), best-card/head/
  badges com wrap e overflow-wrap, best-stats 5 colunas desktop
  (2 mobile), best-body grade recorte 300x260 + tabela ao lado
  (empilha <=900px, preview 220/200px, sem faixa branca gigante),
  tabela min-width 0, células quebram, ações wrap. Arquivos:
  src/main.js, src/style.css, src/changelog.js, STATUS.md.
  Próximo: Jackson conferir Comparativo no computador/celular.
- **ZIP carrossel sem repetição (26/12, conta [pricelens],
  relato de Jackson):** sobre main a25a7ac. packageFiles
  deduplicado: layout e folha de cada mascote usado entram uma
  vez só como 00-layout-aprovado.jpg / 00-mascote-<mascote>.jpg;
  cada slide só com prompt de nome único ordenável, legenda e
  leia-me atualizados. Arquivos: src/instagram-studio.js,
  src/changelog.js, STATUS.md. Próximo: Jackson baixar ZIP e
  conferir sem JPG repetido.
- **Auditoria UX + slogan uma vez + sem busca global (26/12, conta
  [pricelens], relato de Jackson):** sobre main 695ff7e. Slogan da aba/
  barra lateral sorteado uma vez na abertura, sem setInterval nem troca
  ao mudar menu SPA. Busca global do topo removida (header + handler);
  buscas internas de cada tela intactas (offers-q/best-q). Auditoria:
  estado ⏳ Pendente/✅ Auditada visível; checkbox approve removido
  (era ele que bloqueava Salvar; confirmação antes→depois é a
  aprovação); botões Salvar correção e próximo / ✓ Conferi, está
  correto e próximo registram e avançam à próxima pendente do folheto;
  Próxima/Anterior/Folheto/Voltar/setas sem salvar abrem aviso no
  painel (ir sem salvar mantém pendente, alterações não salvas são
  avisadas). Recorte novo com margem maior (cropBox 25%/35%) e zoom do
  visualizador com margem p/ imagem+texto. Arquivos: src/main.js,
  src/changelog.js, STATUS.md. Próximo: Jackson testar auditoria e
  busca de linguiça em Ofertas.
- **Peru marcas + preço pt-BR (26/12, conta [pricelens],
  acréscimo de Jackson):** groupedBrandsOf em normalize.js
  reconhece marcas distintas agrupadas (Sadia e Perdigão) no
  produto/campo marca e splitGroupedOffer desagrupa em ofertas
  por marca (mesmo preço/qtd/recorte; temperado só se impresso);
  quantity-guard sinaliza grouped-brands na auditoria; prompt
  de extração com o exemplo. Campo de preço editável formatado
  pt-BR duas casas (42,90) com parseCurrency/currencyText na
  auditoria, revisão e cadastro manual. Harness: Peru Sadia e
  Perdigão -> 2 ofertas; temperado impresso mantém, sem imprimir
  não inventa; build ok.
- **Estúdio UX desktop refeito (26/12, conta [pricelens], relato
  de Jackson: UX horrível no computador):** sobre main 549eb04.
  Causa raiz: regra antiga @media(min-width:900px) .studio-clean
  em 2 colunas (460px+1fr) nunca resetada quando os 5 passos
  entraram — passos espremidos na coluna estreita, coluna larga
  vazia. Correção em src/style.css (bloco 26/12 no fim): grade
  12 colunas no desktop (fila+rascunhos metades, passos 1+2 e
  4+5 metades, passo 3 largura total seleção/prévia metades),
  respiro 18-22px, hierarquia de títulos/rótulos, chip-row
  distribuído largura toda, botão único tamanho do conteúdo,
  auditoria em 2 colunas, mascote 190px + controles, mobile
  empilhado sem vazamento. src/instagram-studio.js: classes
  studio-top/studio-step-N/chip-row/studio-filters-row e
  fechamento </details> da auditoria corrigido (estava </div>).
  Funções intactas. Próximo: Jackson conferir no computador e
  no celular antes da conferência humana das 19.
- **Auditoria: Conferi, está correto (26/12, conta [pricelens],
  relato de Jackson):** sobre main 1cd1f1e. Painel de auditoria
  ganha botão ✓ Conferi, está correto (admin-only): sem alterar
  campos, grava trilha em offer_audit_log + espelho local
  (auditConfirmed, quem/quando), limpa alerta de conferência e
  oferta sai da fila de pendentes do Estúdio (auditConfirmedIds
  carregado da trilha no servidor/local ao abrir o Estúdio;
  auditLocked respeita conferida). Checkbox validade não
  especificada no folheto/recorte registra validityUnspecified
  na trilha mantendo validade gravada. Salvar correção sem diff
  agora aponta para o botão. Arquivos: src/main.js,
  src/instagram-studio.js, src/changelog.js, STATUS.md.
  Próximo: Jackson conferir a Coxinha da Asa Seara 1kg e tocar
  em Conferi, está correto; fila deve cair de 19 para 18.
- **Comparativo -> Estúdio Top 10 + menu (26/12, conta
  [pricelens], pedido de Jackson):** sobre main 2b521fd. Menu
  lateral: rótulo em span flexível, ícone troféu fixo, texto
  quebra sem cortar o S (desktop/mobile). Admin-only: botão no
  Comparativo abre Estúdio preenchido e botão equivalente no
  Estúdio (openComparativeTop10): Top 10 maior economia contra
  2º preço, mesma marca/qtd, clube com selo, Há menor/honesty
  mantidos, limite 10 p/ arte. Arquivos: src/main.js,
  src/instagram-studio.js, src/style.css, src/changelog.js,
  STATUS.md. Próximo: Jackson testar botão e menu no aparelho.
- **Critério absoluto + tema da capa (26/12, conta [pricelens],
  refatoração pedida por Jackson):** sobre main f4cf8a5. Novo
  src/honesty-guard.js (puro): auditHonesty bloqueia na
  conferência do especialista afirmar menor/economia com rival
  mais barato/igual, menor fora do grupo sem nota Há menor ou
  clube como preço geral; HONESTY_CLAUSE no prompt curto e no kit
  Gemini. Capa: tema sugerido pelas categorias da fila/seleção
  nos dois blocos de checkboxes, mascote da capa só com capa
  marcada (já era), capa/contracapa opcionais. Selo ilustrativo
  com hover 🤖 gerada por IA. Categorias já sincronizadas
  (offer-categories.js único, Higiene e Beleza com shampoo/
  condicionador/hidratante). Imagem IA por API: custo alto/
  faturamento na chave gratuita — mantido kit Gemini, sem massa.
  Harness honesty verde, build ok. Arquivos: src/honesty-guard.js,
  src/instagram-studio.js, src/gemini-flyer-kit.js, src/main.js,
  src/changelog.js, STATUS.md. Próximo: Jackson testar capa com
  Carnes+Hortifruti+Higiene e Beleza e selo no hover.
  Acréscimo 26/12 10:15 (Jackson): preço de clube entra na
  comparação (site groups/isComparable, Estúdio rivalsOf/
  cheapestEquivalent, Há menor) com selo curto 🏷️ só no clube
  colado no preço, sem texto longo; pack/alerta seguem fora;
  clube nunca como avulso sem selo.
- **Sugerir carrossel do dia no Estúdio (26/12, conta
  [pricelens], pedido de Jackson):** sobre main 9f67412. Novo
  src/carousel-suggestion.js (puro): pontua categorias 0-100
  (economia total Top 10 35 + média comparável 20 + qtd limpas
  20 + comparáveis no Top 10 15 + urgência validade 5 +
  calendário 5; escala fixa do dia, sem renormalizar por
  rodada), escolhe 2-3 slides um a um repontuando sem produtos
  já usados (Natal×categoria principal não repete), slide
  extra exige 4+ limpas e score 25+, mascote natural por
  categoria sem repetir entre slides. Estúdio admin-only:
  botão ✨ Sugerir carrossel do dia na Fila de geração analisa
  vigentes limpas (pool sem alerta/quarentena/trava, fora
  condicionadas clube/grupo/pack e sem quantidade informada;
  economia só comparativo honesto mesma marca/piso), força
  critério economia, preenche fila (confirma antes de
  substituir fila existente) + formulário (carrossel por
  categoria, Top 10/slide, capa inicial 1 Lupi + contracapa
  CTA Olívia ligadas nos checkboxes já existentes, agora
  rotulados quantidade de capas 0/1 e contracapa liga/desliga;
  título/subtítulo/rodapé voltam ao automático e rascunho
  aberto fecha para não sobrescrever). Resumo na tela com
  score, Top 10 soma/média, limpas/comparáveis, ranking do
  dia e como pontuou. Nada gerado/postado; tudo editável
  antes de gerar (item da fila: remover/reordenar/regerar;
  trocar categoria/mascote de item já na fila = remover e
  adicionar). Harness puro verde (carnes×hortifruti conforme
  o dia, sobreposição sem repetir, terceiro fraco fora, sem
  comparativo não inventa), build ok. Arquivos:
  src/carousel-suggestion.js (novo), src/instagram-studio.js,
  src/changelog.js, STATUS.md. Próximo: Jackson testar no
  aparelho com a base do dia e conferir a ordem sugerida.
- **Gerar folheto no Gemini p/ oferta sem imagem (26/12, conta
  [pricelens], pacote aprovado por Jackson):** sobre main 23cd950.
  Novo src/gemini-flyer-kit.js (puro): prompt template travado
  preto/amarelo/laranja, mascote, ofertas reais preço/validade/
  condição, legenda @pricelens.ai + UTM + CTA + 5 hashtags,
  agrupamento faltantes por mercado/dia. Admin-only: botão
  individual na oferta sem imagem, botão Gerar todas faltantes na
  tela Folhetos, modal copiar prompt/legenda, baixar kit .txt e
  anexar imagem gerada (upload crops/{id}.jpg + crop_url) com selo
  imagem ilustrativa (registro local do aparelho). Sem API de
  imagem. Build ok, harness kit ok. Arquivos:
  src/gemini-flyer-kit.js, src/main.js, src/changelog.js, STATUS.md.
  Próximo: Jackson testar com Mercadão do Sheik; selo entre
  aparelhos exigiria coluna nova no Supabase.
- **Brechas azeitona/linguiça/carvão (25/12, conta [pricelens],
  sugestão pedida por Jackson):** sobre main 2c3f600. Regra:
  carvão/carvão vegetal/carvão para churrasco agrupam
  (carvao churrasco; ativado/briquete fora); azeitona com/sem
  caroço distintos (bug: STOP apagava com/sem e agrupava os
  dois — idem com/sem osso, corrigido), cor+caroço obrigatórios,
  plural/pouch/sachê ruído, fatiada mantém, sem cor/caroço =
  alerta variante; linguiça tipo mantém (toscana≠suína≠
  calabresa), para/de churrasco = uso removido (suína para
  churrasco agrupa suína), genérica/só uso = alerta tipo não
  especificado, premiada no nome = marca/linha. lowerOutsideGroup
  ganhou badge ≠ tipo e nota Há menor nomeia o produto quando
  tipo/variante difere (site+Estúdio). Extração: prompt com as
  três regras. Base reprocessada: 28 chaves ofertas + 35
  histórico, 35 alertas azeitona/linguiça; vigentes 25/12:
  carvão Dalila 24,99 x Paranaíba 17,99 agora disputam;
  azeitona genérica/com caroço sem cor alertadas; toscana
  Sadia 26,99 com nota suína 14,90 ≠ tipo. Arquivos:
  src/normalize.js, api/extract-flyer.js, src/main.js,
  src/instagram-studio.js, src/changelog.js, STATUS.md.
  Próximo: Jackson conferir no aparelho; errata segue decisão
  dele; vinho/leite/arroz vencidos sem alerta de variante
  (40) ficam fora do escopo, vigentes estão alertados.
- **Comparativo honesto / auditoria Pérgola (25/12, conta
  [pricelens], aprovado por Jackson):** reconciliado sobre main
  8da8162 [pessoal]. normalize.js: dicionário ruído/sinônimos
  (tradicional, biscoito doce champagne, creme de leite
  caixa/caixinha/UHT, bombom sortido caixa, panettone, peru
  temperado, frango a passarinho, whisky variante na marca),
  variantMissingAlert (vinho cor+seco/suave, leite, arroz) e
  lowerOutsideGroup (menor fora do grupo mesma quantidade,
  badges clube/pack/? variante/≠ marca). Extração: prompt +
  trava determinística de variante, sem inventar Pérgola Dalila
  (alerta gravado). Estúdio: rival com economia só mesma marca,
  trava pré-arte com nota ⚠️ Há menor obrigatória em
  card/prompt/legenda + aviso do especialista. Site: marca dos
  dois lados, alternativa ≠ marca e preço condicionado/variante
  visível fora do ranking. Base: 76 chaves de ofertas e 2.542
  chaves legadas do histórico reprocessadas; pares suspeitos
  vigentes 7→5 (restam azeitona com/sem caroço, linguiça
  toscana/suína, carvão/com churrasco — nota aparece, decisão de
  identidade fica para revisão). Arquivos: src/normalize.js,
  src/instagram-studio.js, src/main.js, api/extract-flyer.js,
  src/changelog.js, STATUS.md. Próximo: Jackson conferir
  comparativo/Estúdio no aparelho; errata do post é decisão dele.
- **Estúdio: ajustes abertos + especialista + tipo/organização
  (25/12, conta [pessoal], pedido de Jackson):** campo aberto de
  ajustes/detalhes no passo 4 com otimização local estruturada
  (layout/design/texto/destaque/detalhes) incluída no prompt
  detalhado e curto dentro das travas de dados/identidade; linha
  em conflito (mudar preço/validade/mercado/condição/logo/
  mascote/paleta/rodapé ou inventar desconto) sai do prompt e é
  avisada. Passo 2: tipo de arte preset (categoria, panfleto de
  um mercado/grupo, top comparativo, carrossel por categoria,
  lista rápida), atalho de 14 produtos e critério de organização
  dos cards (cascata/manual, menor preço, maior desconto,
  categoria, validade, alfabética, mercado) aplicado em prévia,
  prompt, legenda e pacote. Passo 5: conferência do especialista
  antes de gerar (quantidade, tipo, organização, densidade,
  condição, quantidade não informada, validade, ajustes, rodapé
  dinâmico). Tipo/ordem/ajustes persistem no rascunho via
  criteria jsonb, sem migração; fila não herda ajustes do editor.
  Harness local verde (otimização com conflito, ordem, revisão,
  prompt detalhado/curto). Arquivos: src/instagram-studio.js,
  src/changelog.js, STATUS.md. Próximo: Jackson usar o tipo
  Panfleto de um mercado/grupo com as 14 do Giromax.
- **Ofertas do grupo do Giromax + prompt condicionado (25/12, conta
  [pessoal], a pedido de Jackson):** classificação sem quarentena
  para pitaya/pitaia (Hortifruti), Palmolive (Higiene e Beleza),
  biscoito de polvilho (Doces e Snacks) e uva-passa (Mercearia).
  Estúdio: condição de grupo/clube/pack sai verbatim ao lado do
  preço no prompt detalhado, curto e legenda (a proibição de
  rótulo de exclusividade não apaga mais a condição obrigatória);
  quantidade não informada na origem não exibe o 1un interno nem
  motivo por unidade; oferta condicionada sem linha de motivo da
  cascata. Cadastro das 14 ofertas do Giromax (só 25/12/2026,
  preço exclusivo do grupo na condição, sem alerta para não travar
  a arte) feito na sessão admin, fora do código. Arquivos:
  src/offer-categories.js, src/instagram-studio.js,
  src/changelog.js, STATUS.md. Próximo: Jackson selecionar as 14
  no Estúdio (filtro de mercado Giromax, todas as categorias) e
  gerar o prompt do panfleto no Gemini.
- **UX do Estúdio em passos + KPI (23/12, conta [pessoal]):** editor
  reorganizado em 5 passos numerados (tema/categoria; formato,
  páginas e quantidade juntos; seleção e prévia lado a lado em
  grade ampla no desktop, empilhando no mobile; arte/mascote/textos;
  gerar pacote), com instrução curta e tooltip de cascata/quarentena.
  Contagens reconciliadas na tela e teto artificial de 24 candidatas
  removido; auditoria virou banner recolhível fora da seleção;
  chips sem quebra vertical; KPI mais vitórias sem truncar mercado.
  Arquivos: src/instagram-studio.js, src/style.css, src/changelog.js,
  STATUS.md. Próximo: Jackson conferir no desktop e no aparelho.

- **Taxonomia enxuta sem Outros + cascata + distribuição (23/12,
  sobre c9d305b, conta [pessoal]):** categoria principal única e
  obrigatória em 13 corredores (offer-categories.js reescrito:
  classifyOffer com subcategoria só como filtro — Frango e Aves
  dentro de Carnes e Aves — e Natal/Páscoa como etiqueta de
  ocasião; chester = Carnes e Aves + Natal, panetone/panettone =
  Padaria e Congelados + Natal, farofa = Mercearia). "Outros"
  acabou: sem classificação cai em quarentena, alerta na auditoria
  do Estúdio, fora de seleção/arte/comparativo. Furos corrigidos
  (panettone/chocottone, ancho, capa de contrafilé, barrigada,
  salaminho, rosquinha, chopp etc.): vigentes 345 somando o total
  por categoria e quarentena ZERO (antes Outros tinha 40).
  Extração devolve categoria validada contra o vocabulário
  controlado (api/extract-flyer.js) e a revisão do folheto mostra/
  edita a categoria da linha; correção manual gravada exige coluna
  nova: supabase/offer-category.sql PRONTO, NÃO aplicado (app não
  seleciona a coluna, nada quebra; classifyOffer já aceita override).
  Critério em cascata declarado (selection-rules.js): economia ->
  desconto -> unidade/histórico a partir do primário escolhido,
  motivo rotulado por card, composição no subtítulo/legenda, soma
  só com comparativo válido. Caso real 10/slide: Natal 1+9,
  Carnes e Aves 6+4, Hortifruti 1+9, todos enchendo sem repetir.
  Distribuição: total de ofertas + páginas definíveis + ofertas
  por página exibido (10 em 3 = 4/3/3), fila sem teto de 3 (máx.
  10), prévia por slide com pool por degrau e bloqueio de geração
  curta sem aceite explícito. Fila automática declarada; editor
  manual respeita checkboxes. Preset Lupi Natal + Faro Carnes +
  Olívia Hortifruti preservado, fila antiga mapeada. Harness com
  base real verde, build ok. Arquivos: src/offer-categories.js,
  src/selection-rules.js, src/instagram-studio.js, src/main.js,
  api/extract-flyer.js, supabase/offer-category.sql (novo),
  src/changelog.js, STATUS.md. Próximo: Jackson testar no
  aparelho e aplicar offer-category.sql quando quiser a correção
  manual gravada. Acréscimo na mesma entrega: ZIP do carrossel
  PLANO, arquivos soltos na raiz com nome ordenável por slide
  (01-capa-lupi-layout/mascote/prompt, 02-natal-lupi-...),
  legenda-carrossel.txt e leia-me.txt mandando gerar um slide por
  vez no Gemini (ele não gera várias imagens automaticamente);
  seletores de mascote da capa (padrão Lupi) e do CTA final
  (padrão Olívia) no editor e na fila, refletidos em prévia,
  prompt, nomes e legenda. Harness da estrutura plana e da troca
  de mascotes verde.
- **Trilha de auditoria: diagnóstico + SQL pronto (23/12, sobre
  c1ccfd0, conta [pessoal]):** as 3 correções auditadas salvaram e
  foram verificadas (Avivar desfiado 400g, queijo coalho 100g,
  queijo nozinho 100g; fila 49→46), mas a trilha ficou só no
  aparelho. Causa confirmada por sonda na API pública:
  `offer_audit_log` NÃO existe no schema cache (PGRST205) —
  `supabase/offer-audit.sql` nunca foi aplicado; não foi RLS
  recusando o admin. SQL revisado: menor privilégio (authenticated
  só select+insert com is_admin(), anon sem grant, sem
  update/delete pela API), idempotente e com os 3 registros
  retroativos de 23/12/2026 marcados como retroativos (autor
  pricelens.ai@gmail.com, sem hora inventada). App agora mostra o
  erro real da trilha na tela. FALTA aplicar o SQL uma vez no SQL
  Editor do Supabase (sem acesso daqui) e conferir as 3 linhas;
  depois disso a trilha vale entre aparelhos. Nenhum dado de
  oferta alterado nesta etapa. Arquivos: supabase/offer-audit.sql,
  src/main.js, src/changelog.js, STATUS.md.
- **Critério de seleção explícito + categoria única + trava de
  auditoria no Estúdio (23/12, sobre 1eb37f5, conta [pessoal]):**
  análise dos 3 slides do Jackson (Avivar 400g como 1kg em seleção,
  farofa em Hortifruti, produto repetido entre slides/categorias,
  subtítulo prometendo soma contra o 2º menor preço com 1 item só,
  comparativo de R$ 0,01, rodapé incompleto, título/legenda
  incoerentes). Confirmação da auditoria dentro da página (1eb37f5)
  intacta. Novo `src/selection-rules.js` (fonte única): piso do
  comparativo R$ 0,50 E 2% do 2º preço (abaixo disso não é
  "economize" em seleção, card, prompt, legenda, subtítulo nem soma
  do site), trava de auditoria (alerta/divergência qty-mismatch,
  variant-missing, qty-missing, qty-uncertain-1kg fora de top/
  seleção automática/arte/comparativo; branded-1kg-check sozinho só
  lista para conferir, não trava) e os 3 critérios. Categoria ÚNICA
  substitui o multi-tema: `src/offer-categories.js` reescrito
  (singleCategoryOf: regras específicas primeiro — chester/peru/
  tender/fiesta/panetone/chocotone = Natal e só Natal, farofa =
  Mercearia — sobre a categoria principal grossa, que virou base
  interna `principalCategoryOf` no main.js; `categoryOf` agora
  devolve a única em toda tela; ocasião saiu da lista e tema antigo
  gravado é normalizado). Vale igual lista/filtro/fila/prévia/
  prompt/legenda/aba Ofertas/Dashboard; contagens somam o total.
  Estúdio: seletor de critério (economia/desconto/unidade) ordena
  candidatos, seleção e cards; subtítulo efetivo sempre declara
  critério + conta dos itens exibidos (soma só com comparativo
  válido, declarando quantos; 1 item = diferença, não soma);
  legenda idem; título sempre com quantidade+categoria; produto
  (produto+quantidade via comparisonKey) não repete entre slides/
  categorias da fila (usedKeys sequencial e na regeração de um
  slide), repetição só manual explícita com aviso na tela e na
  legenda do carrossel agrupado; travada na seleção manual avisa,
  fica fora de prompt/arte e bloqueia copiar/salvar/baixar até
  auditar/limpar ou tirar da seleção; rodapé por slide conferido
  (capa/intermediárias curto @+tinyurl, último/post único completo
  beta+tinyurl+histórico+IA, inclusive prompt curto e CTA);
  rascunho guarda critério e categoria do item, legenda do
  carrossel declara critério por slide, destaques rotulados e
  validade só de destaque listado. Main: groups() com piso
  (saving zerado abaixo dele, comparisonValid), isComparable com
  trava, aba Ofertas filtro/contagem/selo pela categoria única,
  badges de economia só com comparativo válido. NENHUM dado de
  oferta alterado; correção dos 3 registros auditados continua com
  a sessão admin. Harness com casos reais (Avivar fora do top,
  farofa fora de Hortifruti, Chester só Natal, sem repetição,
  critério x ordenação/subtítulo/soma, R$ 0,01 fora, rodapé por
  slide, título/legenda) todo verde; build de produção ok.
  Arquivos: src/selection-rules.js (novo), src/offer-categories.js,
  src/instagram-studio.js, src/main.js, src/changelog.js, STATUS.md.
  Próximo: Jackson testar no Estúdio (critério, fila preset, trava
  do Avivar) e sessão admin refazer as 3 correções auditadas.
- **Auditoria: confirmação na página, sem diálogo nativo (23/12,
  sobre a06d1f3, conta [pessoal]):** o `confirm()` nativo do diff era
  cancelado sozinho pelo navegador do celular do Jackson e a correção
  não salvava em silêncio (o toast de erro/sucesso também ficava atrás
  do visualizador, z-index 90 < 100). Agora Salvar correção aprovada
  abre confirmação dentro do painel: antes→depois de cada campo
  alterado (preço em R$, mercado pelo nome, vazio rotulado), botões
  grandes Confirmar e salvar / Cancelar, foco no confirmar e rolagem
  até a caixa; mexer num campo com a confirmação aberta fecha a caixa
  (diff velho) e avisa; cancelar não salva e avisa; erro de salvamento
  (retorno ou exceção, antes exceção virava silêncio) aparece no
  painel com motivo e salvar reabilita; sucesso aparece no painel
  remontado (auditFlash) com quem/trilha. Sem confirm/alert/prompt em
  nenhum passo da auditoria/correção (Estúdio incluído; diálogos
  nativos restantes são de outros fluxos). Aprovação por checkbox,
  trilha quem/quando/antes/depois e atualização oferta/product_key/
  comparativo/histórico intactos; nenhum dado alterado nesta etapa —
  as 3 correções pendentes (Avivar 400g, coalho espeto 100g, nozinho
  100g) são refeitas pela sessão admin depois do deploy. Harness
  executando o renderAuditPanel real extraído do main.js (jsdom, em
  /tmp): zero diálogo nativo, cancelar não salva, confirmar salva
  400g uma vez, erro/exceção visíveis; build de produção ok.
  Arquivos: src/main.js, src/style.css, src/changelog.js, STATUS.md.
  Próximo: Jackson testar no celular e a sessão admin refazer as 3
  correções; segue pendente aplicar supabase/offer-audit.sql.
- **Trava de quantidade + auditoria no Estúdio (23/12, sobre 31e31be,
  conta [pessoal]):** embalagem menor com marca (caso 400g desfiado/
  cozido) não entra mais como 1kg silencioso. Novo
  `src/quantity-guard.js` (puro, compartilhado): divergência
  quantidade do texto/nome x gravada, variante (desfiado/cozido e
  afins) do texto fora do nome, embalado com marca em 1kg e
  incerteza geram alerta no campo `alert` existente (fora da
  comparação/arte até conferir); incerteza volta 1un sinalizado,
  nunca 1kg; multipack e preço /kg não acusam falso. Prompt de
  `api/extract-flyer.js` reforçado (variante nunca some, embalagem
  nunca vira 1kg por dedução, novo campo `texto` = transcrição
  literal como prova, sem ampliação por IA) e trava determinística
  pós-IA no mapAiOffers; OCR (`src/flyer-parse.js`) com fonte =
  linha lida e sem quantidade = alerta de incerteza; entrada na
  revisão/lote da vigia passa por guardedOffer e a coleta da revisão
  reimpõe só divergência dura (limpar o alerta de conferência do
  1kg legítimo não volta). Auditoria no Estúdio: botão "Ver no
  folheto / auditar" em cada oferta da lista + fila "Auditoria de
  quantidade" com as vigentes suspeitas (inclusive sinalizadas fora
  do pool da arte); callback ctx.auditOffer reusa o visualizador da
  aba Ofertas (página certa, destaque, zoom) com painel ao lado:
  recorte ampliado, campos produto/marca/quantidade/preço/validade/
  mercado/condição/alerta, divergência ao vivo com sugestão da
  quantidade do texto, prévia da chave de comparação e correção com
  checkbox de aprovação + confirmação do diff. Salvar atualiza
  oferta + product_key, comparativo (derivado, caches do Estúdio
  agora hash de produto/qtd/alerta) e price_history da oferta
  (recorded_at preservado) juntos; trilha quem/quando/antes/depois
  em `offer_audit_log` (`supabase/offer-audit.sql`, APLICAR no
  Supabase) com espelho local e aviso se a tabela ainda não existir
  — nunca no alert público. Harness: 400g desfiado gravado 1kg gera
  alerta com sugestão 400g, 1kg legítimo com conferência e limpeza
  respeitada, incerta não vira 1kg, OCR preserva variante, Estúdio
  lista suspeitas e botões; build ok. Arquivos:
  src/quantity-guard.js (novo), api/extract-flyer.js,
  src/flyer-parse.js, src/main.js, src/instagram-studio.js,
  src/style.css, supabase/offer-audit.sql (novo), src/changelog.js,
  STATUS.md. Próximo: aplicar supabase/offer-audit.sql, Jackson
  auditar as suspeitas da fila no Estúdio e conferir a trava na
  próxima revisão de folheto.
- **Filtro de categoria na aba Ofertas (23/12, sobre 282ab1f):**
  Jackson pediu o filtro de categoria também na seção Ofertas, com a
  associação correta das categorias do Estúdio, fundamental para não
  gerar folheto inconsistente. A associação temática saiu de dentro
  do Estúdio para `src/offer-categories.js` (THEME_CATEGORIES,
  termos, termMatch por palavra inteira, themeMatchOffer e
  themesOfOffer) e Estúdio e aba Ofertas importam a mesma função —
  nenhum critério paralelo. Aba Ofertas: seletor "Categoria / tema"
  primeiro na fileira de filtros, contagem por categoria sobre o
  conjunto mostrado (vigência + mercado + desconto + busca, antes do
  filtro de categoria), combinando com os filtros existentes, rolagem
  em lotes e comparativo intactos; card e linha mostram categoria
  principal + temas igual à lista do Estúdio. Contagem da aba é por
  oferta listada; a do Estúdio é sobre o pool deduplicado por
  produto+quantidade, então os números podem diferir sem a associação
  divergir. Harness com categoryOf e Estúdio reais: associação
  idêntica oferta a oferta, Chester Natal/Carnes/Frango & Aves,
  vazamentos (lasanha/coxão/espeto/sachê) fora, combinação de filtros
  e categoria vazia ok; build ok. Arquivos: src/offer-categories.js
  (novo), src/main.js, src/instagram-studio.js, src/changelog.js,
  STATUS.md. Próximo: Jackson conferir o filtro na aba Ofertas.
- **Pacote de carrossel no Estúdio (23/12, sobre d673cd7):** Jackson
  pediu quantidade livre de itens por slide, capa inicial e slide
  final de CTA opcionais e ZIP único sem baixar página por página.
  Quantidade livre de 1 a 10 (passo a passo/campo + atalhos 3/5/10)
  na fila e no editor, cada slide de ofertas com a quantidade
  escolhida. Checkboxes de capa inicial (apresentação genérica sem
  ofertas, convite a conferir no site e deslizar) e CTA final
  (curta/comenta/compartilha/salve, comparativo e folheto original
  no site, beta/IA discreto, @ + tinyurl), desligados por padrão,
  entrando na numeração X/N, prompt detalhado/curto, prévia e
  legenda, sem bolinhas desenhadas. ZIP único do pacote (capa,
  ofertas, CTA numerados, layout + folha do mascote + prompt por
  slide, legenda única e leia-me) na fila/rascunhos agrupados e no
  carrossel paginado do editor, mesma estrutura; prompt antigo sem
  capa/CTA é renumerado por invólucro no download, sem reescrever
  rascunho. Post único intacto. Harness com quantidade 4 e 7,
  capa/CTA ligados e desligados, numeração, legenda, ZIP e post
  único ok; build ok. Arquivos: src/instagram-studio.js,
  src/changelog.js, STATUS.md. Próximo: Jackson testar o pacote
  (capa/CTA e ZIP) e avaliar o texto genérico da capa e do CTA.
- **Filtro por categoria no Estúdio (23/12, sobre 1a4f460):** Jackson
  pediu categoria como filtro principal da lista de ofertas, oferta
  vinculada aos itens de "Categoria / tema" e mesma associação na
  lista, fila, prévia, prompt e legenda. Auditoria na base vigente
  (335 sem alerta): Natal reconhecia 44, mas 26 eram vinho genérico e
  faltavam tender/fiesta/cereja; substring vazava categoria (asa em
  lasanha, coxa em coxão, pet em espeto, sache em sachê de azeitona)
  e categoryOf punha maçã de peito, batata palha, suco de uva e
  farofa em Hortifruti. Correções: casamento por palavra inteira
  (plural só s/es), termos de Natal ampliados, exceções de frase em
  categoryOf e chester/peru/tender/fiesta em Carnes e frios.
  Associação única derivada: categoria principal (categoryOf) +
  temas aplicáveis (themesOf sobre themeMatch); Chester = Carnes e
  frios + Natal/Carnes/Frango & Aves, panetone = Padaria e
  congelados + Natal/Doces. Lista com filtro de categoria com
  contagem (pool deduplicado: Natal 35, Carnes 40, Hortifruti 29),
  busca, mercado, ordenação, novas 72h e limpar filtros; filtrar
  nunca desmarca seleção (selecionadas fora do filtro são avisadas e
  continuam na arte). Harness com base real e build ok. Arquivos:
  src/instagram-studio.js, src/main.js, src/changelog.js, STATUS.md.
  Próximo: Jackson testar o filtro e gerar o carrossel dos mascotes.
- **Quantidade de itens na arte + legenda coerente (23/12, sobre
  1a9f21d):** Jackson pediu escolher quantos itens aparecem na arte,
  nada fixo em 3, e apontou legenda citando primeira validade de
  item fora dos destaques listados. Seletor 3/5/10 na Fila de
  geração ("Itens por slide") e no editor ("Itens na arte/capa"):
  post único e slide da fila limitam os itens da arte; carrossel
  paginado usa a quantidade na capa e o restante desliza. Prévia
  agrupada por slide, itens marcados fora da arte explicitados,
  título/prompt curto/detalhado/legenda na mesma quantidade;
  legenda paginada declara o post inteiro e agrupa por slide;
  legenda única da fila rotula destaques (X de N), calcula a
  primeira validade só entre os destaques listados e só usa título
  salvo se o número dele bate com os itens do slide. Harness Node
  com 3/5/10 nos modos único e carrossel ok; build ok. Arquivos:
  src/instagram-studio.js, src/changelog.js, STATUS.md. Próximo:
  Jackson testar o seletor e gerar o carrossel dos três mascotes.
- **Preset da fila com mascotes certos (23/12, sobre 151a470):**
  Jackson definiu Lupi Natal (cesta da ceia) + Faro Carnes
  (farejando as melhores ofertas de carne) + Olívia Hortifruti
  (Top 10 de hortifruti); o preset de um toque estava invertido
  nos dois últimos. Corrigidos botão, itens inseridos e toast em
  src/instagram-studio.js, com entrada no changelog. Fila e
  rascunhos atuais intactos. Preset do dia/calendário e vigia das
  12:30 não usam esse preset: o do dia segue a rotação semanal
  intencional (ter/qua feira/hortifruti com Faro) e a vigia só gera
  a fila já montada; divergência de intenção registrada para
  Jackson decidir se a rotação também muda. Arquivos:
  src/instagram-studio.js, src/changelog.js, STATUS.md. Próximo:
  Jackson testar o preset e gerar o carrossel dos três mascotes.
- **Arquivo completo resiliente + falsas vigentes (23/12, sobre
  ba71eee):** Jackson relatou erro recorrente "Não consegui carregar
  o arquivo completo" com Relatório do admin e Verificação de
  consistência presos no skeleton. Causa: SW com timeout de 10s nas
  consultas (app: 15s), 5 consultas tudo-ou-nada sem retry, gravação
  em cache aguardada antes de entregar a resposta (falha de cota
  virava 503) e erro sem remontar a tela. Correção: retry por página
  (3 tentativas, espera curta) em fetchRows, timeout do app 20s e do
  SW 25s, cache.put em segundo plano com catch (nunca segura nem
  derruba resposta boa), estado archiveError com botão "Tentar de
  novo" no relatório, na consistência e na lista de folhetos.
  Falsas vigentes: normalizeValidity só sobe o ano quando a validade
  é de ano ANTERIOR ao cadastro; validade do mesmo ano meses antes é
  histórico real. Importação histórica de 23/12 tinha promovido
  jan/fev/2026 para 2027: 519 vigentes/30 folhetos na tela, reais
  345/13 (conferido na base: 3.544 ofertas, 279 folhetos; reparo
  legítimo dez/2025->dez/2026 preservado, jan/2027 real preservado).
  validFilter da abertura só traz a janela do ano anterior do reparo
  legítimo. Merge do arquivo: datas vêm do servidor, cache antigo
  com validade reparada errada não ressuscita falsa vigente. Sem
  reprocessar com IA, sem alterar dado no Supabase. Harness (reparo
  de ano, contagens reais 345/13, retry, SW) e build ok. Arquivos:
  src/main.js, public/sw.js, src/changelog.js, STATUS.md. Próximo:
  Jackson abrir Folhetos no PWA e confirmar relatório/consistência
  carregando e vigentes em 345; limpeza determinística da base só
  com lista aprovada por ele.
- **Prompts do Estúdio sem contradição (23/12, sobre d2e433a):**
  Jackson anexou layout aprovado + folha do Lupi no Gemini, gerou a
  capa do carrossel de Natal e aprovou as melhorias. Causa dos
  defeitos: prompt pedia template idêntico de 10 cards + checklist de
  10 e, no fim, carrossel com capa de 3. Agora modos separados:
  post único em grade (exatamente N cards, rodapé completo) OU
  carrossel de uma seleção em blocos coláveis um por slide (capa 3
  cards full-width empilhados com geometria própria, seguintes até
  5, numeração contínua, indicador X/N e "deslize →" fora do
  último; itens reservados listados com ordem de não desenhar).
  Comparativo na arte sem frase de motivo duplicada e sem percentual
  da economia (competia com badge do "De:"); legenda mantém %.
  Rodapé curto "@pricelens.ai • tinyurl.com/pricelens-ai" na capa/
  intermediárias, completo (beta/apoio, @+tinyurl, histórico desde
  jan/2026, divulgação IA discreta) só no último slide/post único,
  tinyurl nunca omitido. Sem pílula flutuante de IA (selo só na
  imagem), anatomia única do card (medalha sem sobrepor imagem,
  badge sempre no topo direito, "De:" riscado, sem vazio no meio),
  produto genérico sem texto legível de embalagem, logo travada sem
  redesenhar ícone (logo oficial existe em assets/logo.webp.b64 ->
  /logo.webp; prompt manda usar verbatim se anexada isolada). Fila
  de carrossel de categorias: cada rascunho nasce como slide único
  em grade (rodapé curto/completo conforme posição); wrapper do ZIP
  não duplica prompt novo e desfaz contradições de rascunho antigo.
  Prompt curto idem (carrossel = só capa). Harness Node dos modos
  (único, capa, meio, último, com/sem comparativo, condicionado)
  ok; build ok. Arquivos: src/instagram-studio.js,
  src/changelog.js, STATUS.md. Sem mexer em dados nem prompts/artes
  já gerados. Próximo: Jackson testar prompt novo de Natal no Gemini.
- **Atalho Google Analytics (23/12, sobre cf5346cd):** Jackson pediu
  botão de atalho só no painel administrador, sem duplicar
  estatísticas no PriceLens. Botão externo "Google Analytics ↗"
  (analytics.google.com, nova aba) nas ações admin da Dashboard e
  na área admin de Minha conta, ambos atrás de isAdmin()/
  currentRole admin — comum/visitante não veem. Ícone grafico novo.
  GA4 já ativo (propriedade criada, ID na Vercel, redeploy Ready em
  23/12). Arquivos: src/main.js, src/changelog.js, STATUS.md.
- **Consistência de contagens (23/12, sobre 52bbe39):** verificação
  real no celular achou contagem parcial exibida como total durante o
  carregamento (KPI Folhetos guardados 30→279; relatório admin
  30/519/345 de 519/17 → 279/3.544/1.160 de 3.544/222), KPI
  "Vencendo em 7 dias" 319 contra gráfico 344 e economia por
  categoria somando R$ 114,78 contra KPI R$ 117,28. Causas: fallback
  para regionFlyers()/regionOffers() (subconjunto só-vigentes) antes
  do contador leve/arquivo completo; KPI deduplicava produto+mercado
  e gráfico não; gráfico de economia cortava nas 6 maiores categorias
  sem agrupar a cauda. Correções em src/main.js: helpers
  flyersTotalKnown/offersTotalKnown/flyersByMarketKnown/totalDisplay
  (total só com arquivo completo ou contador leve real, senão "…"),
  skeleton no relatório admin e na verificação de consistência sem
  arquivo, placeholders em Folhetos/Ofertas/Mercados/placar, troca de
  região zera bootCounts e contador de região antiga não entra;
  expiringWindow() única (hoje..+6, vigentes sem deduplicar) para
  KPI, gráfico e texto; barra "Outras categorias" com a cauda somada
  e detalhada. Harness Node: janela 344 com duplicadas, soma das
  categorias = KPI, sem fallback parcial. Sem mexer em dados,
  validades 2027, selo de menor preço ou combos no histórico
  (decisão de Jackson à parte). Arquivos: src/main.js,
  src/changelog.js, STATUS.md.
- **REGRESSÃO splash travada corrigida (23/12, sobre 32da1ba):** causa
  raiz era corrupção no helper `$`: `el.querySelectores` sem `(s)`
  fazia `$()` retornar undefined sempre; render jogava exceção, o
  fallback também usava `$()` e não montava nada, e o catch marcava
  `__pricelensBooted=true`, desarmando o watchdog de 12s — splash
  eterna em qualquer sessão. Segunda corrupção: `unitPriceLabel`
  chamava a si mesma no ramo kg/L/un (stack overflow na Dashboard).
  Correções: `$` e unitPriceLabel restaurados; timeout duro de boot
  (sessão 8s, dados iniciais 12s, abre com cache/estado e atualiza
  atrás); watchdog dispara se a splash ainda estiver na tela;
  fallback de render sem depender de `$`; dashLazyHTML definido
  também para admin (skeleton eterno); fetchRows com abort 15s;
  history-summary com timeout no client (8/10s) e no servidor
  (página 8s, valida URL do Supabase, maxDuration 30); SW: cache de
  dados v2 (expurga entradas com content-encoding gzip sobre corpo
  decodificado), navegação/revalidação com timeout. Harness Node com
  dados reais: boot ~1s, Dashboard admin monta, rede pendurada abre
  pelo timeout. Arquivos: src/main.js, index.html, public/sw.js,
  api/history-summary.js, vercel.json, src/changelog.js, STATUS.md.

- **O que mudou (performance Fases 1+2, 23/12):** Jackson autorizou
  08:44 após diagnóstico (PWA lento no Poco X7 Pro). Abertura só com
  vigentes (ofertas/folhetos com validade a partir de hoje + faixa do
  reparo de ano; mercados todos; contadores totais por head count e
  lista leve de folhetos). Arquivo completo sob demanda
  (ensureArchiveData: Folhetos/Mercados/Novo, desmarcar "só vigentes",
  antes de qualquer sync/exclusão do admin — sync com estado
  só-vigentes apagaria vencidas do servidor). Histórico: novo
  api/history-summary.js (somente leitura, páginas em paralelo, mesmo
  reparo/dedupe do client) devolve registros só das chaves vigentes +
  meta da base inteira (total, acompanhados, meses, desconto/dia);
  inteligência/gráficos usam meta + adições locais, números iguais.
  Tela de histórico busca a série completa do produto+quantidade ao
  abrir, janela 1º/jan do ano anterior até hoje (ano civil atual +
  anterior, decisão de Jackson; nunca janela móvel de 12 meses).
  SW: caches com nome estável entre deploys, imagens do Storage e
  /anim cache-first, upload futuro com cacheControl de 1 ano.
  Paginação em paralelo (fetchRows), busca com debounce 250ms,
  rolagem infinita append-only, Folhetos em lotes de 20 com ofertas
  só ao expandir, Dashboard em blocos (KPIs/destaques primeiro,
  gráficos/inteligência ao rolar/idle com skeleton), apoiadores/
  insights/contadores/lista/pré-carga do Estúdio em idle, estado
  local v3 só vigentes+mercados, miniatura WebP do Storage com
  fallback para a original. Arquivos: src/main.js, public/sw.js,
  api/history-summary.js (novo), src/changelog.js, STATUS.md.
  Build ok; harness do resumo ok. Pendente: Jackson testar no Poco
  X7 Pro (abertura fria/quente, retorno de aba, rolagem Ofertas,
  Folhetos) e confirmar deploy no publicado.
- **O que mudou (estatísticas com critério, 1º x 2º preço):** Jackson
  chamou a reserva em 23/12 07:58 e autorizou processar o código às
  08:10 (principal parada, turno desta conta). Refatoração caçando
  estatística sem sentido em todo o sistema. Causa do exemplo dele
  (Picanha R$ 69,98 ABC contra R$ 112,90 sem dizer de quem): o detalhe
  da rosca omitia o mercado rival. Agora: (1) economia é sempre 1º
  menor preço contra o 2º menor de outro mercado (groups() ganhou
  `rival`; saving/savingPct recalculados), nomeando mercado, preço e
  validade dos dois lados — vale Dashboard, Comparativo, Ofertas,
  insights/Olívia (resumo da IA com segundoPreco/mercadoSegundo e
  critério escrito) e Estúdio (rivalsOf só o 2º colocado, linhazinha
  "Comparativo (2º menor preço)", legenda idem). (2) "Economia
  potencial/somada" sempre com a premissa escrita (1 unidade de cada
  produto comparado no mais barato). (3) Plural correto via helper
  pl() em todo o sistema, fim do "(s)". (4) categoryOf por palavra
  inteira, 11 categorias amplas (Pet, Utilidades e casa novas), sem
  falso positivo (ovo em novo, sal em salsicha); rosca top 7 + Demais
  categorias, mesma base de %; janela "próximos 7 dias" = hoje + 6.
  (5) Desconto anunciado nunca mais se mistura com queda vs mediana:
  discountSource() rotula pela fonte; "Maiores quedas comprovadas" só
  com base histórica; veredito nomeia mercados/período e mediana (não
  "média"). (6) Placar com denominador e zeros, empate do líder,
  "maior economia" ordenada em R$, preço por kg/L normalizado, desejo
  por preço por kg/L, lista copiada fecha com o total, inteligência
  econômica com denominadores e critério ±5% escrito. (7) Observação
  do histórico comparável de todos os produtos no período varrido
  neste ano: rodapé/legenda do Estúdio, legenda do carrossel e textos
  do site. Arquivos: src/main.js, src/instagram-studio.js, src/pwa.js,
  src/changelog.js, STATUS.md. Build ok. Pendente: conferência visual
  de Jackson no aparelho (Dashboard mobile, rosca, Estúdio) e deploy
  confirmado no publicado.
- **Última conta que trabalhou:** pessoal (jack.rsantana@gmail.com, a
  reserva), chamada por Jackson, reconciliada sobre a main 09e405b
  [pricelens] sem reverter nada.
- **Quando:** 2026-12-23 de manhã (refatoração de estatísticas)
- **O que mudou (GA4 + UTM):** Jackson aprovou em 23/12 instalar GA4
  gratuito + UTM antes do carrossel do dia. Reconciliado sobre a main
  52bbe394 [pessoal] (4 commits da reserva baixados: estatísticas,
  Estúdio/PWA, performance, splash). Novo src/analytics.js: tag GA4 só
  carrega com VITE_GA_MEASUREMENT_ID (G-...) na Vercel; sem ela nada
  mede. Eventos page_view/tela, sign_up, clique_cadastro_google,
  clique_oferta, clique_apoiar, retorno_usuario, sem PII. Legendas do
  Estúdio com link direto UTM (source=instagram, medium=organic,
  campaign tema-mascote-data; carrossel carrossel-temas-data); arte
  mantém tinyurl. PENDENTE passo manual de Jackson: criar propriedade
  GA4 em pricelens.ai@gmail.com e colar o ID na Vercel (Production) +
  redeploy; bio orientada no README. Arquivos: src/analytics.js,
  src/main.js, src/instagram-studio.js, src/changelog.js,
  .env.example, README.md, STATUS.md.
- **O que mudou (hashtags de volume):** Jackson corrigiu em 23/12:
  hashtags estavam específicas demais; quer as genéricas de maior
  engajamento/volume ligadas ao tema. Gerador agora: exatamente 5 =
  #SaoGotardo + categoria forte + 2 genéricas grandes do tema/economia
  (#ofertas, #promocao, #economia, #compras, #supermercado, #natal,
  #churrasco...) + #PriceLensAI, variando por categoria. Volume exato
  só na busca do Instagram; sem número inventado. Arquivos:
  src/instagram-studio.js, src/changelog.js, STATUS.md. Build ok.
- **O que mudou (fila de geração do Estúdio):** Jackson pediu
  automatização máxima em 23/12 e mandou apagar os 3 rascunhos de
  hoje (apagados do Supabase, tabela zerada). Nova tabela
  studio_generation_queue (migração supabase/studio-generation-queue.sql
  APLICADA, RLS só admin) + card Fila de geração no Estúdio: categoria
  + mascote, adicionar/remover/reordenar/limpar, presets de um toque
  (trio Natal/Hortifruti/Carnes e preset do dia), gerar post único
  (1 item) ou carrossel (2-3, prompt por imagem, legenda única curta
  só destaques), regerar conjunto e por slide sem repetir, rascunhos
  já agrupados p/ ZIP. CTA nas legendas: @pricelens.ai + link do site
  + reporte de divergência direto no site; rivalidade mesmo
  produto+quantidade, marca pode variar. Vigia das 12:30 atualizada:
  fila aguardando gera rascunhos só de ofertas vigentes aprovadas e
  avisa no relatório; reserva: Estúdio gera ao abrir depois das
  12:30. Arquivos: src/instagram-studio.js, src/changelog.js,
  supabase/studio-generation-queue.sql, supabase/schema.sql, STATUS.md.
  Build ok; teste logado/download com Jackson.
- **O que mudou (hashtags 5):** conferência de Jackson em 23/12:
  legenda única tinha 5 hashtags fixas genéricas e carrossel unia as
  dos rascunhos até 8. Agora exatamente 5 contextuais por
  tema/categoria/cidade/critério/data, variando entre posts; carrossel
  3 slides = cidade + tema de cada slide + marca. Rascunhos de hoje
  atualizados no Supabase. Arquivos: src/instagram-studio.js,
  src/changelog.js, STATUS.md. Build ok.
- **Última conta que trabalhou:** pricelens (pricelens.ai@gmail.com, a
  principal), reconciliada sobre a main 378cc901 [pessoal] da reserva
  (13 commits de 22/12 à noite preservados), sem reverter nada.
- **Quando:** 2026-12-23 de manhã
- **O que mudou (CTA nas legendas):** Jackson pediu CTA sempre nas
  artes/legendas incentivando Instagram e site. Arte já tinha
  @pricelens.ai + link no rodapé e legenda tinha link da bio/apoio;
  faltava seguir/salvar/compartilhar — adicionado à legenda do post
  único e à legenda única do carrossel. Guia de analytics/CTA para
  Jackson em ~/workspace/proactivity/analytics-cta-23-12/guia.md
  (fora do repo): nenhum rastreamento instalado no site hoje
  (sem GA4/pixel/Vercel Analytics no código), pacote mínimo
  recomendado GA4 gratuito + UTM, aguardando aprovação dele para
  criar conta/instalar. Arquivos: src/instagram-studio.js,
  src/changelog.js, STATUS.md.
- **O que mudou (carrossel de rascunhos):** Jackson quer postar os 3
  mascotes/categorias em carrossel. Rascunhos salvos ganharam seleção
  ordenada de 2-3 slides (checkbox por rascunho com posição X/N, barra
  do carrossel com ordem, baixar e copiar legenda única, limpar) e ZIP
  único pricelens-<categorias>-<data>-<HHhMM>-carrossel.zip com pastas
  slide-N-<mascote>-<categoria>/ (1-layout, 2-mascote, 3-prompt com
  instrução de mesmo molde, numeração X/N, "deslize →" exceto no
  último, sem bolinhas falsas e sem sobreposição), legenda-carrossel.txt
  CURTA (ajuste de Jackson: chamada, bloco por slide com total e só
  2-3 destaques com preço/rivalidade, validade, arrastar/site link
  da bio, apoio BETA, hashtags; lista completa nos slides/site;
  rascunho sem itens extrai destaques da legenda salva e rascunho
  novo grava rival nos itens) e leia-me.txt.
  Os 3 conjuntos de hoje (Lupi/Faro/Olívia) já vêm pré-agrupados ao
  carregar; mexer na seleção desliga o pré-agrupamento. Changelog
  admin. Arquivos: src/instagram-studio.js, src/style.css,
  src/changelog.js, STATUS.md. Build ok; teste visual/download com
  Jackson.
- **O que mudou (horário no ZIP):** Jackson pediu incluir o horário
  no nome do ZIP do rascunho (mais de uma postagem no mesmo dia):
  pricelens-<categoria>-<data>-<HHhMM>-<mascote>.zip, horário de
  atualização do rascunho em America/Sao_Paulo (fallback data/horário
  da arte); prompt/legenda .txt avulsos no mesmo padrão. Changelog
  admin. Arquivos: src/instagram-studio.js, src/changelog.js, STATUS.md.
- **O que mudou (baixar rascunho):** sugestão de Jackson testando no
  computador: lista de rascunhos com Baixar tudo (.zip) sem abrir —
  nome pricelens-<categoria>-<data>-<mascote>.zip, dentro
  1-layout-aprovado.jpg, 2-mascote-<mascote>.jpg, 3-prompt.txt e
  4-legenda.txt (ZIP store montado no cliente, sem biblioteca nova);
  botões avulsos Prompt (.txt), Legenda (.txt) e Kit de referências.
  Rascunho aberto mostra "✅ Rascunho salvo" desabilitado e só vira
  "💾 Atualizar rascunho" com alteração real (snapshot comparável;
  salvar atualiza o mesmo registro, sem duplicar). Changelog admin.
  Arquivos: src/instagram-studio.js, src/changelog.js, STATUS.md.
- **O que mudou (rascunhos do Estúdio):** pedido de Jackson por voz:
  acessar os conjuntos direto pelo site sem depender do Muse.
  Tabela studio_drafts no Supabase (migração
  supabase/studio-drafts.sql APLICADA, RLS só admin) com tema/
  critérios, mascote, título, subtítulo, rodapé, prompt, legenda,
  itens, data/horário e status rascunho/postado. Estúdio: card
  Rascunhos salvos no topo (Abrir, Copiar prompt/legenda direto da
  lista, Marcar postado/voltar, Excluir) + botão Salvar rascunho
  junto do Copiar prompt. Os 3 conjuntos de 23/12 (Lupi ceia,
  Faro hortifruti, Olívia carnes e vinho) já semeados na tabela.
  Changelog admin. Arquivos: src/instagram-studio.js, src/main.js,
  src/style.css, src/changelog.js, supabase/studio-drafts.sql,
  supabase/schema.sql, STATUS.md. Build ok; conferência visual
  logada/mobile com Jackson.
- **O que mudou (regiões/cidades):** expansão Rio Paranaíba/Matutina
  preparada sem inventar oferta: seletor de cidade quase central na
  landing e no Dashboard (e nas telas Ofertas/Comparativo/Folhetos/
  Mercados + select no cabeçalho), São Gotardo ativa e Rio
  Paranaíba/Matutina selecionáveis com selo "em breve" mostrando
  estado vazio honesto com botão de voltar. Cadastro (Google e
  e-mail/senha) pergunta a cidade/região; preferência em
  profiles.region (escolha deslogada vale ao entrar e grava no
  perfil) e localStorage do visitante. Filtro por região em
  Dashboard, Ofertas, Comparativo, Mercados, Folhetos (grupos,
  histórico/veredito, inteligência, desejos, lista/ceia e Estúdio
  herdam), mercado novo nasce na região escolhida e formulário do
  mercado tem cidade/região. Migração supabase/regions.sql APLICADA
  via custom.supabase em 2026-12-23: markets.city/region (10
  mercados atuais São Gotardo), profiles.region (7 perfis São
  Gotardo), checks, índice, trigger lê region do cadastro, RLS
  preservada (markets leitura pública/escrita admin; profiles só
  atualiza a própria region, grant só dessa coluna). Vigia/cron/fila
  intocados (fila continua São Gotardo). Changelog todos. Build ok;
  harness de filtro ok. Arquivos: src/main.js, src/style.css,
  src/changelog.js, supabase/regions.sql, supabase/schema.sql,
  STATUS.md. Conferência visual logada/mobile com Jackson/principal.
- **O que mudou (sugerir texto dinâmico):** pedido de Jackson por voz:
  título/subtítulo/rodapé do Estúdio estavam muito fixos. Gerador
  combinatório contextual em src/instagram-studio.js (tema, mascote
  com voz própria Lupi/Faro/Olívia, dia da semana, quantidade real,
  total/economia reais, urgência real, rivalidade, sazonalidade,
  easter egg ocasional), dezenas de combinações sem repetir em
  sequência, botão Sugerir conjunto (os três combinando) + botões
  individuais mantidos. Rodapé sempre fase BETA + apoie link da bio +
  @pricelens.ai + link. Molde travado/verbatim mantidos. Changelog
  admin. Arquivos: src/instagram-studio.js, src/changelog.js, STATUS.md.
- **O que mudou (badge/mascote 23:59):** arte do Jackson trazia pill em destaque repetindo rival (Dalila R$ 26,99), "Oferta ativa"/"Preço Exclusivo" inventados pelo Gemini a partir da referência e Lupi como robô genérico com placa LUPI. Prompt/prévia em src/instagram-studio.js: removido o badge laranja do card (único selo = desconto % com preço antigo), proibido pill/tag com mercado/preço rival e textos de status/exclusividade, comparativo só na linhazinha rotulada; identidade do Lupi detalhada (lupa amarela, rosto preto, etiqueta laranja, proibido robô/antena/visor/placa) e instrução de parar e pedir a folha oficial se o anexo 2 não estiver na conversa. Depende de Jackson anexar layout+folha do mascote uma vez na habilidade do Gemini. Build ok.
- **O que mudou (validade 23:58):** validade confundia com o rival (card Lombo: validade sob Camargos). Prompt/prévia: validade colada no mercado em destaque acima/junto do preço, comparativo linhazinha separada rotulada no rodapé do card só com rival, validade do rival rotulada só quando difere; rivalLine não repete mais o destaque. Arquivos src/instagram-studio.js, src/style.css, changelog, STATUS. Build/harness ok.
- **O que mudou (destaque 23:55):** bug da arte do Jackson: card Lombo suíno destacava ABC R$ 17,98 com Camargos R$ 14,99 no comparativo. Causa: candidates deduplicava por produto+quantidade+mercado e critérios (desconto/novas/tema) escolhiam oferta que não era a mais barata do equivalente; rivalsOf incluía rival mais barato. Correção em src/instagram-studio.js: candidates um por equivalente já normalizado, rivalsOf só rival mais caro que o destaque, normalizeHighlight/normalizeItems trava em candidates/selectedItems/top14Items trocando destaque pelo menor preço vigente sem condição/alerta e recalculando badge/why/rivais. Harness com dados da foto (lombo, linguiça toscana, bacon, picanha bovina): lombo vira Camargos R$ 14,99 com rival ABC R$ 17,98, demais já corretos. Build ok.
- **O que mudou (boot/F5 23:45):** causa do "página não está respondendo" no F5 era quadrática: historyFor filtrava ~2,7 mil registros recalculando comparisonKey (canonicalProduct cara) para cada oferta/veredito da Dashboard — harness sintético nos volumes reais: 47s antes, 30ms com índice por chave; comparisonKey memoizada em src/normalize.js derruba até o caminho antigo para ~3,5s. Mais: primeira tela útil do cache local quando há sessão (splash só no 1º acesso), price_history fora do caminho crítico (idle, atualiza Dashboard ao chegar), save() sem cópia JSON profunda/idle/sem persistir histórico, pré-carga do Estúdio só após 6s+idle, SW sem revalidar assets hasheados /assets. Vigia: varredura roda FORA do app (fila flyer_review_queue, dedupe por source_url), nada sobe sozinho; novo Relatório da vigia na tela Folhetos (encontrados/novos na fila/já no site/já existiam/descartados + últimos). Trava anti-duplicado no upload: todas as páginas idênticas (hash) a folheto existente = não importa nem extrai (nem IA/OCR), limpa o envio e mostra modal com link para o existente/post; parcial só avisa; trava também no readFlyer. Arquivos: src/main.js, src/normalize.js, public/sw.js, src/changelog.js, STATUS.md. Build ok; conferência visual logada com Jackson.
- **O que mudou (Estúdio 23:20):** abertura pré-carregada (idle/hover/foco do admin), esqueleto em 2 colunas, candidatos filtram tema antes do enriquecimento pesado, digitação com debounce de 250ms, prévia do mascote estática sem decodificar vídeo. Badge Beta centralizado no topo e na lateral. Prompt do Gemini com TODAS as instruções em inglês (checklist inclusive), só textos da arte em português verbatim. Kit de referências por âncora direta, sem fetch/blob/espera, sem disparar loading. Referência de layout anexável no Estúdio (upload com redução p/ 1200px, prévia, persistência local, restaurar padrão); prompt cita o anexo 1 novo adotando só diagramação/textura/composição, mantendo mascote/logo/paleta/proposta, e o kit baixa a referência personalizada como 1-layout-personalizado.jpg. Harness confirmou prompt EN sem vazamento de instrução PT e referência nova citada.
- **O que mudou (layout):** causa do texto letra por letra nas fotos era .compare-row em grade minmax(0,1fr) auto auto com preço/diferença nowrap espremendo o nome do mercado até 1 letra, somada a grades fixas de 3-6 colunas estreitando cards. Refatoração completa em src/style.css: compare-row flex com nome mínimo 130px e quebra para baixo, todas as grades (ofertas, cards, KPIs, dashboard, comparativo, folhetos, lista, ceia, estúdio, histórico) com auto-fit/auto-fill e largura mínima de card, rótulo de gráfico mínimo 92px, legenda da rosca quebra abaixo, tabelas rolam em vez de espremer, badge quebra linha, KPI sem quebra no número. Gráficos enriquecidos em src/main.js: microcard estruturado (título + lista), classificação econômica com significado e exemplos, meses com produtos/mercados, mercado com maior desconto e categorias, vencimentos com mercados e descontos fortes, tendência com mediana, categoria com maior diferença, placar com economia somada. Performance preservada, sem animação nova. Build ok; conferência visual logada fica com Jackson/agente principal (sem navegador nesta conta).
- **O que mudou (pacote 22:45):** causa da lentidão/animação a cada retorno de aba era onAuthStateChange (TOKEN_REFRESHED) recarregando tudo com overlay; agora evento do mesmo usuário é ignorado, overlay só após 450ms, caches de groups/economicIntel por versão de dados, checkbox da fila sem render completo, Estúdio usando cache da seleção no Sugerir/digitar, rolagem infinita sem mascote/espera. Gráficos da Dashboard interativos (hover/toque/foco mostram microcard de estatísticas no painel do card). Melhores virou Comparativo de ofertas; card escancara preço em todos os mercados com diferença R$/%; selo "já esteve mais barato" abre o folheto da data; histórico com busca, filtro por mercado, ordenação e botão Ver folheto por registro. Observação da oferta em frame próprio (pack/clube/peso não impresso/líquido-drenado), fora da comparação de avulso. Estúdio de Prompts: categorias temáticas ampliadas (Vinhos etc.) com sugestão pelo calendário, formato carrossel, prompt Gemini com instruções em inglês e textos da arte em português verbatim, rodapé para reportar oferta divergente, seleção com economia %. Fila: folheto com observação sobe em lote com a observação escrita (aprovação de Jackson 22/12); aprovação dos pendentes em si é clique dele na fila (admin), fila não acessível desta conta sem navegador.
- **O que mudou (splash):** causa do Lupi cortado na foto de Jackson era cache: /anim tinha Cache-Control imutável de 1 ano + SW cache-first e o vídeo reencodado manteve o mesmo nome, então o navegador servia o asset antigo com zoom para sempre. Correção: asset versionado lupi-ampliando-v2 (b64 novo), splash só com poster estático inteiro sem decodificar vídeo no boot, vídeos de mascote sem autoplay (observer toca no máximo 2 visíveis), SW rede-primeiro em /anim e header /anim max-age=86400 must-revalidate. Regra: trocar asset de mascote exige nome novo.
- **O que mudou (última correção):** 1) Título/subtítulo/rodapé com
  altura automática (auto-grow ao digitar/sugerir/trocar categoria,
  mínimo de 3 linhas, sem rolagem interna nem corte vertical).
  2) Moldura do mascote no Estúdio na proporção real do asset
  (480x480, 1:1), largura contida/centralizada (168px, 176px no
  celular), borda dourada, preto do asset como fundo da moldura;
  causa da faixa larga era `.card .row>span{flex:1 1 200px}`
  esticando a moldura. 3) Prompt detalhado do Gemini fecha com
  formato/aspect ratio 4:5 e `--ar 4:5`, igual ao curto.
- **Antes (acabamento):** 1) Barra inferior mobile cabe inteira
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
- **Teste:** `vite build` ok (Estúdio chunk lazy ~50,5 kB, inicial
  ~326 kB); harness conferindo auto-grow nos 3 campos + fit no
  bind/input, altura do título de 3 linhas (min-height 93,2px =
  conteúdo), moldura 1:1 contida sem flex esticando e os dois
  prompts fechando em --ar 4:5 no bundle. Antes: harness clicando
  4x em cada botão Sugerir texto, sempre diferente do vigente.
  Conferência visual logada no celular NÃO refeita nesta conta
  (sem navegador aqui); verificação final na tela publicada fica
  com o agente principal/Jackson: título inteiro, mascote em
  moldura quadrada centralizada sem faixa preta larga e prompt
  detalhado terminando em --ar 4:5.
- **Vercel conectada ao GitHub** desde 2026-12-20: push na `main`
  publica sozinho. Deploy manual não é o caminho.
- **Espaço PriceLens.AI no Muse excluído** na conta principal em
  2026-12-20 por decisão de Jackson: foco total no site.
- **Pendências conhecidas:** validade das 38 ofertas do Mirante;
  Camargos Especial de Aniversário aguardando validade da legenda
  (não salvo); webhooks do Mercado Pago e teste de assinatura;
  SMTP do Gmail no Supabase; vigia com 12 mercados.
