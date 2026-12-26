// ---------- Estúdio de Prompts (somente admin) ----------
// Decisão de Jackson em 2026-12-19: o Estúdio NÃO gera imagem. Ele monta o
// prompt pronto para o Gemini (critério de economia/oferta fantasma, mascote,
// itens reais do Top) e Jackson cola no Gemini junto da imagem de referência
// aprovada, que gera a arte. Nada é publicado automaticamente.

import { THEME_CATEGORIES, CATEGORIES, OCCASION_TAGS, QUARANTINE,
  CESTA_TERMS, normalizeCategoryTheme } from './offer-categories.js'
import { auditOfferIssues } from './quantity-guard.js'
import { comparisonKey, lowerOutsideGroup, brandKey, isClubCondition } from './normalize.js'
import { comparisonSaving, auditLockIssues, SELECTION_CRITERIA,
  SELECTION_CRITERION_KEYS, normalizeSelectionCriterion,
  CASCADE_TIERS, cascadeOrder, distributeOffers,
  cascadeComposition } from './selection-rules.js'
import { rankCarouselCategories, pickCarouselSlides } from './carousel-suggestion.js'
import { auditHonesty, HONESTY_CLAUSE } from './honesty-guard.js'

export function createInstagramStudio(ctx) {
  const { esc, money, marketName, todayISO, fmtDate, isValid, normalizeValidity, addDays,
    groups, categoryOf, classificationOf, discountPct, priceVerdict, ghostOfferScore, toast, pl } = ctx

  const st = {
    baseOffset: 0, // 0 = hoje, 1 = amanhã (postar cedinho)
    mascot: 'lupi', // lupi | faro | olivia
    mascotPose: '', // texto livre: pose/cena pedida no prompt
    topCount: 10, // 5 | 10 | 15 | 20
    topCriterion: 'automatico', // compat: primeiro critério marcado / automático
    criteria: [], // checkboxes de editorias/critérios combináveis (vazio = automático)
    sortBy: 'criterio', // ordenação separada da seleção
    focusTheme: '', // tema/foco superficial (ex.: frutas e verduras) -> título automático
    titleVariant: 0, // variação do título/cabeçalho gerado (botão regerar)
    customTitle: '', // título customizável da arte (fonte artística 3D no prompt)
    customSubtitle: '',
    mascotDesc: '', // descrição editável do mascote (vazio = oficial)
    referenceFormat: '', // referência/formato do panfleto (vazio = padrão aprovado)
    footerText: '', // rodapé editável (vazio = padrão beta/apoio/links)
    // filtros transversais combináveis
    fMinDiscount: 0, fMinSaving: 0, fCategory: '', fMarket: '', fMaxPrice: 0,
    fValidityDays: 0, fHistory: '', fBrand: '',
    avoidRepeat: true, // não repetir produtos dos prompts recentes
    geminiPrompt: '', promptDirty: false,
    promptNewBanner: true, // selo de novos mercados/ofertas quando houver inclusão recente
    caption: '', captionDirty: false,
    resolvedCriterion: null,
    // Tela minimalista (22/12): só o que varia é personalizável.
    layout: 'grade', // grade | pilha
    format: 'unico', // unico | carrossel (várias lâminas)
    artCount: 10, // itens por slide da fila: livre de 1 a 10 (atalhos 3/5/10)
    totalOffers: 10, // total de ofertas do editor (distribuído entre páginas)
    offerPages: 3, // páginas de ofertas do carrossel do editor (definível)
    acceptShortSlides: false, // aceitar slide menor que o pedido, sabendo
    coverSlide: false, // capa inicial genérica do carrossel (opcional)
    ctaSlide: false, // slide final de CTA do carrossel (opcional)
    coverMascot: 'lupi', // mascote da capa (padrão: Lupi apresenta)
    ctaMascot: 'olivia', // mascote do CTA final (padrão: Olívia fecha)
    themeSel: 'Mercearia', // categoria ÚNICA da arte (uma por oferta)
    selectionCriterion: 'economia', // economia | desconto | unidade (explícito, na tela)
    artType: 'categoria', // categoria | panfleto-mercado | top-ofertas | carrossel-categoria | lista-rapida
    orderBy: 'cascata', // organização dos cards: cascata | menor-preco | maior-desconto | categoria | validade | alfabetica | mercado
    customAdjustments: '', // campo aberto: ajustes/detalhes do prompt final (texto do Jackson)
    optimizedAdjustments: '', // versão otimizada pelo especialista local
    adjustmentsOptimizedFor: '', // texto bruto que gerou a versão otimizada
    adjustmentsExcluded: [], // linhas em conflito com dados/identidade, fora do prompt
    customDate: '', // AAAA-MM-DD (vazio = data-base)
    customTime: '', // HH:MM (vazio = agora, America/Sao_Paulo)
    onlyNew: false, // filtro "Novas ofertas" (incluídas há até 72h)
    // Filtros da lista de ofertas (23/12): categoria é o principal.
    // listCat null = segue a categoria temática da arte; '' = todas.
    // Filtrar a lista NUNCA desmarca seleção manual.
    listCat: null, listText: '', listMarket: '', listSort: 'criterio',
    selectedIds: null, // null = padrão (primeiros candidatos); depois, checkboxes
    customRef: (() => { try { return JSON.parse(localStorage.getItem('pricelens-studio-custom-ref') || 'null') } catch { return null } })(), // {name,dataUrl} layout anexado por Jack
    suggestIdx: {}, // contador isolado por campo do "Sugerir texto"
    drafts: null, // null = ainda não carregou do Supabase
    draftsError: '',
    savingDraft: false,
    openDraftId: null, // rascunho aberto no editor (null = conjunto novo)
    openDraftSnapshot: '', // foto do rascunho aberto p/ detectar alteração
    carouselIds: [], // rascunhos agrupados p/ carrossel, na ordem dos slides
    carouselTouched: false, // Jackson mexeu na seleção (não pré-agrupar de novo)
    queue: null, // fila de geração persistida (null = carregando)
    queueError: '',
    queueTheme: 'Natal', queueMascot: 'lupi',
    generatingQueue: false, queueGenCount: 0,
    suggestion: null, // última sugestão automática de carrossel (resumo na tela)
    suggestingCarousel: false,
  }
  const mascotName = () => ({ faro: 'Faro', olivia: 'Olívia' }[st.mascot] || 'Lupi')
  const baseDate = () => st.customDate || addDays(st.baseOffset)
  const artTime = () => st.customTime || new Intl.DateTimeFormat('pt-BR',
    { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date())

  // Categoria ÚNICA (23/12): r.category já é a categoria única da
  // oferta (categoryOf do main.js via offer-categories.js), a mesma da
  // aba Ofertas. Um produto não aparece em duas categorias: Chester é
  // Natal e só Natal, farofa é Mercearia e nunca Hortifruti.
  const themeMatch = (r, theme = st.themeSel) => {
    const t = normalizeCategoryTheme(theme)
    if (r.quarantine) return false
    return OCCASION_TAGS.includes(t)
      ? (r.occasions || []).includes(t) : r.category === t
  }
  const themesOf = (r) => [r.category, ...(r.occasions || [])]
  // Produto para repetição/dedupe: mesmo produto+quantidade,
  // independentemente de marca/mercado (chave de comparação do site).
  const productKeyOf = (o) => comparisonKey(o)
  // Trava de auditoria: alerta/divergência não entra em seleção
  // automática nem arte até o admin auditar e limpar.
  const lockOf = (o) => auditLockIssues(o, auditOfferIssues)
  const isLocked = (o) => lockOf(o).locked

  // Inteligência de calendário: sugere a categoria temática do dia/data.
  function seasonalTheme(iso) {
    const d = new Date((iso || baseDate()) + 'T12:00:00Z')
    const m = d.getUTCMonth() + 1, day = d.getUTCDate(), dow = d.getUTCDay()
    const nthSunday = (month, n) => { const x = new Date(Date.UTC(d.getUTCFullYear(), month - 1, 1)); return 1 + ((7 - x.getUTCDay()) % 7) + (n - 1) * 7 }
    // Só categoria única de produto: ocasião não é categoria.
    if (m === 12 && day <= 25) return 'Natal'
    if ((m === 12 && day >= 26) || (m === 1 && day <= 2)) return 'Bebidas'
    if (m === 6 && day >= 10 && day <= 13) return 'Doces e Snacks'
    if (m === 5 && Math.abs(day - nthSunday(5, 2)) <= 7) return 'Doces e Snacks'
    if (m === 8 && Math.abs(day - nthSunday(8, 2)) <= 7) return 'Carnes e Aves'
    if (dow === 2 || dow === 3) return 'Hortifruti'
    if (dow === 5 || dow === 6) return 'Carnes e Aves'
    if (dow === 0) return 'Mercearia'
    return 'Mercearia'
  }

  // ---------- relatório do dia (só números reais) ----------
  function dayInsights() {
    const valid = ctx.getOffers().filter(isValid)
    const comp = groups(true).filter((g) => g.comparisonValid)
    const out = []
    const today = todayISO()
    const expiringToday = valid.filter((o) => normalizeValidity(o.validUntil, o.createdAt) === today)
    const wins = {}
    for (const g of comp) wins[g.best.marketId] = (wins[g.best.marketId] || 0) + 1
    const leader = Object.entries(wins).sort((a, b) => b[1] - a[1])[0]
    if (comp.length) {
      const t = [...comp].sort((a, b) => b.saving - a.saving)[0]
      out.push(`Maior economia vs 2º preço: ${t.product} ${t.qty}${t.unit} — ${money(t.best.price)} no ${marketName(t.best.marketId)} contra o 2º menor preço, ${money(t.rival.price)} no ${marketName(t.rival.marketId)}: ${money(t.saving)} a menos (${t.savingPct.toFixed(0)}%).`)
      out.push(`Economia somada nos ${pl(comp.length,'produto comparado','produtos comparados')}: ${money(comp.reduce((a, g) => a + g.saving, 0))} (soma da diferença do 1º para o 2º menor preço, 1 unidade de cada produto no mercado mais barato).`)
    }
    const bestDisc = [...valid].sort((a, b) => discountPct(b) - discountPct(a))[0]
    if (bestDisc && discountPct(bestDisc) >= 1) {
      out.push(`Maior desconto de folheto: ${bestDisc.product} ${bestDisc.qty}${bestDisc.unit} de ${money(bestDisc.oldPrice)} por ${money(bestDisc.price)} (−${discountPct(bestDisc).toFixed(0)}%) no ${marketName(bestDisc.marketId)}.`)
    }
    if (leader && leader[1] > 0) out.push(`${marketName(leader[0])} é o mais barato em ${leader[1]} de ${pl(comp.length,'produto comparado','produtos comparados')} entre mercados.`)
    if (expiringToday.length) out.push(`${pl(expiringToday.length,'oferta vence','ofertas vencem')} hoje (${fmtDate(today)}) — urgência real para o post.`)
    const verdictWin = valid.find((o) => { const v = priceVerdict(o); return v.count >= 3 && v.label === 'Menor preço já visto' })
    if (verdictWin) out.push(`${verdictWin.product} ${verdictWin.qty}${verdictWin.unit} está no menor preço já visto no histórico.`)
    out.push(`${pl(valid.length,'oferta vigente','ofertas vigentes')} em ${pl(new Set(valid.map((o) => o.marketId)).size,'mercado','mercados')} com oferta vigente, de ${pl(ctx.getMarkets().length,'mercado cadastrado','mercados cadastrados')}.`)
    return out
  }

  // ---------- Top ofertas: modalidades variadas (anti-repetição) ----------
  // Cada modalidade responde uma pergunta de economia diferente, com o
  // porquê de cada item calculado dos dados reais (nunca inventado).
  const TOP_CRITERIA = {
    automatico: { label: '✨ Automático (melhor do dia)', title: 'TOP OFERTAS', sub: 'As melhores oportunidades de economia' },
    desconto: { label: 'Maior desconto % anunciado', title: 'TOP DESCONTOS', sub: 'Maiores descontos anunciados nos folhetos' },
    diferenca: { label: 'Maior diferença em R$', title: 'MAIOR ECONOMIA', sub: 'Onde o bolso sente a diferença em reais' },
    preco: { label: 'Menor preço', title: 'MENOR PREÇO', sub: 'Os preços mais baixos das prateleiras' },
    vencendo: { label: 'Vencendo primeiro', title: 'VENCENDO PRIMEIRO', sub: 'Aproveite antes que acabe a validade' },
    queda: { label: 'Queda comprovada vs histórico', title: 'QUEDA COMPROVADA', sub: 'Ficou mais barato de verdade, pelo histórico' },
    unidade: { label: 'Menor preço por quantidade', title: 'PREÇO POR QUANTIDADE', sub: 'Mais produto pagando menos (R$/kg, R$/L, R$/un)' },
    batalha: { label: 'Batalha dos mercados', title: 'BATALHA DOS MERCADOS', sub: 'Mesmo produto, mercados diferentes: onde ganha' },
    minima: { label: 'Novas mínimas históricas', title: 'MENOR PREÇO JÁ VISTO', sub: 'Recordes de preço no nosso histórico' },
    radar: { label: 'Achados fora do radar', title: 'FORA DO RADAR', sub: 'Boas oportunidades que quase ninguém viu' },
    ultima: { label: 'Última oportunidade (24–48h)', title: 'ÚLTIMA OPORTUNIDADE', sub: 'Vence em até 2 dias: corre que acaba' },
    cesta: { label: 'Cesta econômica', title: 'CESTA ECONÔMICA', sub: 'Os básicos pelo menor preço de cada um' },
    investigacao: { label: 'Descontos sob investigação', title: 'SOB INVESTIGAÇÃO', sub: 'Desconto anunciado que o histórico não confirma' },
    score: { label: '⭐ Score de oportunidade (0–100)', title: 'MELHORES OPORTUNIDADES', sub: 'Nota do PriceLens: desconto, economia, histórico e concorrência' },
    relampago: { label: 'Ofertas relâmpago', title: 'OFERTAS RELÂMPAGO', sub: 'Prazo curto: piscou, perdeu' },
    acima50: { label: 'Descontos acima de 50%', title: 'MAIS DE 50% OFF', sub: 'Descontos anunciados acima da metade do preço' },
    foracurva: { label: 'Descontos fora da curva', title: 'FORA DA CURVA', sub: 'Desconto muito acima do comum da categoria' },
    recentes: { label: 'Ofertas recém-chegadas', title: 'ACABOU DE CHEGAR', sub: 'Ofertas novas que entraram nos folhetos' },
    abaixo: { label: 'Preços abaixo da concorrência', title: 'ABAIXO DA CONCORRÊNCIA', sub: 'Mais barato que nos outros mercados' },
    agressivo: { label: 'Preço mais agressivo da região', title: 'MAIS AGRESSIVO', sub: 'O menor preço encontrado entre os mercados' },
    emqueda: { label: 'Preços em queda', title: 'PREÇOS EM QUEDA', sub: 'Caindo nas últimas semanas pelo histórico' },
    recuperacao: { label: 'Preços em recuperação', title: 'VOLTOU A SUBIR', sub: 'Estava em promoção e o preço se recuperou' },
    comprovados: { label: 'Descontos comprovados', title: 'DESCONTO COMPROVADO', sub: 'Abaixo da média histórica, com prova' },
    estaveis: { label: 'Preços estáveis e baixos', title: 'PREÇO ESTÁVEL', sub: 'Baixo há tempos, sem sobe e desce' },
    recorrentes: { label: 'Oportunidades recorrentes', title: 'SEMPRE EM OFERTA', sub: 'Produtos que vivem aparecendo em promoção' },
    melhor30: { label: 'Melhor preço dos últimos 30 dias', title: 'MELHOR EM 30 DIAS', sub: 'Menor valor registrado no último mês' },
    melhor90: { label: 'Melhor preço dos últimos 90 dias', title: 'MELHOR EM 90 DIAS', sub: 'Menor valor registrado no trimestre' },
    campeoes: { label: 'Campeões de preço por mercado', title: 'CAMPEÕES DE PREÇO', sub: 'Onde cada mercado ganha dos outros' },
    emcomum: { label: 'Produtos em comum entre mercados', title: 'DISPUTA DIRETA', sub: 'Mesmo produto em vários folhetos' },
    disputa: { label: 'Disputa acirrada', title: 'DISPUTA ACIRRADA', sub: 'Diferença mínima entre mercados: olho no detalhe' },
    exclusividade: { label: 'Exclusividade de ofertas', title: 'SÓ NUM MERCADO', sub: 'Promoção que só existe num estabelecimento' },
    ondevale: { label: 'Onde vale mais a pena comprar?', title: 'ONDE VALE MAIS', sub: 'Maior vantagem sobre os concorrentes' },
    ecocategoria: { label: 'Economia por categoria', title: 'ECONOMIA POR CATEGORIA', sub: 'O melhor de cada seção do mercado' },
    precokg: { label: 'Preço por quilo', title: 'MENOR PREÇO POR KG', sub: 'Quem entrega mais por quilo pagando menos' },
    precolitro: { label: 'Preço por litro', title: 'MENOR PREÇO POR LITRO', sub: 'Quem entrega mais por litro pagando menos' },
    embalagem: { label: 'Embalagem econômica', title: 'EMBALAGEM ECONÔMICA', sub: 'Quantidade que realmente compensa' },
    comprasemana: { label: 'Compras da semana', title: 'COMPRAS DA SEMANA', sub: 'Para abastecer a casa pagando menos' },
    essenciais: { label: 'Essenciais em promoção', title: 'ESSENCIAIS EM PROMOÇÃO', sub: 'Básicos abaixo do histórico' },
    surpresas: { label: 'Surpresas do dia', title: 'SURPRESAS DO DIA', sub: 'Achados inesperados dos folhetos' },
    inesperados: { label: 'Produtos inesperadamente baratos', title: 'INACREDITÁVEL', sub: 'Muito abaixo do preço de referência' },
    escondidas: { label: 'Oportunidades escondidas', title: 'OPORTUNIDADES ESCONDIDAS', sub: 'Fora do ranking tradicional, dentro do bolso' },
    gigantes: { label: 'Gigantes da economia', title: 'GIGANTES DA ECONOMIA', sub: 'Economia grande em reais' },
    curiosos: { label: 'Preços curiosos', title: 'PREÇOS CURIOSOS', sub: 'Competitivos a ponto de chamar atenção' },
    premium: { label: 'Achados premium', title: 'ACHADOS PREMIUM', sub: 'Marca reconhecida com preço atrativo' },
    garimpo: { label: 'Garimpo de ofertas', title: 'GARIMPO DE OFERTAS', sub: 'Oportunidades pouco óbvias, garimpadas' },
    fimsemana: { label: 'Ofertas do fim de semana', title: 'FIM DE SEMANA', sub: 'Para aproveitar sábado e domingo' },
    especialsemana: { label: 'Especial da semana', title: 'ESPECIAL DA SEMANA', sub: 'As melhores oportunidades da semana' },
    esquenta: { label: 'Esquenta de ofertas (sazonal)', title: 'ESQUENTA DE OFERTAS', sub: 'Promoções da época, conferidas no histórico' },
    hoje: { label: 'Ofertas de hoje', title: 'SÓ HOJE', sub: 'Validade restrita ao dia de hoje' },
  }
  // Editorias (grupos do ChatGPT aprovados por Jackson): cada folheto
  // responde uma pergunta diferente do consumidor.
  const EDITORIAL_GROUPS = [
    ['✨ Editorias principais', ['automatico', 'score', 'especialsemana']],
    ['A · Descontos e oportunidades', ['desconto', 'diferenca', 'preco', 'relampago', 'acima50', 'foracurva', 'recentes', 'abaixo', 'agressivo']],
    ['B · Inteligência de preços e histórico', ['minima', 'queda', 'emqueda', 'recuperacao', 'comprovados', 'investigacao', 'estaveis', 'recorrentes', 'melhor30', 'melhor90']],
    ['C · Comparação entre mercados', ['batalha', 'campeoes', 'emcomum', 'disputa', 'exclusividade', 'ondevale']],
    ['D · Economia inteligente', ['cesta', 'ecocategoria', 'unidade', 'precokg', 'precolitro', 'embalagem', 'comprasemana', 'essenciais']],
    ['E · Descobertas e curiosidades', ['radar', 'surpresas', 'inesperados', 'escondidas', 'gigantes', 'curiosos', 'premium', 'garimpo']],
    ['F · Urgência e sazonalidade', ['ultima', 'vencendo', 'fimsemana', 'esquenta', 'hoje']],
  ]
  const publishedKey = 'pricelens-studio-published'
  const readPublished = () => { try { return JSON.parse(localStorage.getItem(publishedKey) || '[]') } catch { return [] } }
  const offerPubKey = (o) => `${String(o.product).toLowerCase()}|${o.qty}${o.unit}|${o.marketId}`
  function recordPublished(items, criterion) {
    try {
      const now = Date.now()
      const keep = readPublished().filter((r) => now - r.at < 30 * 864e5)
      for (const r of items) keep.push({ key: offerPubKey(r.o), price: r.o.price, at: now, criterion })
      localStorage.setItem(publishedKey, JSON.stringify(keep.slice(-300)))
      localStorage.setItem('pricelens-studio-last-criterion', JSON.stringify({ criterion, at: now }))
    } catch { /* sem localStorage: só não registra */ }
  }
  const unitBaseOf = (o) => {
    const q = Number(o.qty) || 1
    if (o.unit === 'g') return { value: o.price / (q / 1000), label: '/kg' }
    if (o.unit === 'ml') return { value: o.price / (q / 1000), label: '/L' }
    return { value: o.price / q, label: o.unit === 'un' ? '/un' : `/${o.unit}` }
  }
  const normTxt = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

  // Hashtags da legenda (correção de Jackson em 23/12): EXATAMENTE 5,
  // priorizando volume/engajamento. Estrutura fixa:
  // #SaoGotardo + categoria forte + 2 genéricas grandes do tema/economia
  // + #PriceLensAI. As genéricas são as reconhecidamente grandes no
  // Instagram (#ofertas, #promocao, #economia, #compras, #supermercado,
  // #natal, #churrasco...), ligadas ao tema e variando por categoria/data.
  // Volumes exatos só a busca do app mostra; não inventamos número aqui.
  const hashtagSeed = (txt) => [...String(txt)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)
  // [categoria forte, ...genéricas grandes do tema em ordem de volume]
  function themeHashtags(theme) {
    const t = normTxt(theme)
    if (/natal|ceia/.test(t)) return ['#CeiaDeNatal', '#natal', '#ofertas', '#promocao', '#compras']
    if (/hortifruti|quarta verde|feira|fruta|verdura/.test(t)) return ['#hortifruti', '#ofertas', '#promocao', '#feira', '#compras']
    if (/churrasco/.test(t)) return ['#churrasco', '#ofertas', '#promocao', '#cerveja', '#fimdesemana']
    if (/carne|frango|aves|peixe|frios|embutidos/.test(t)) return ['#carnes', '#ofertas', '#promocao', '#churrasco', '#supermercado']
    if (/cesta|basico|mercearia|massas|congelados/.test(t)) return ['#supermercado', '#ofertas', '#economia', '#compras', '#promocao']
    if (/limpeza|lavanderia|casa|utilidades/.test(t)) return ['#limpeza', '#ofertas', '#promocao', '#casa', '#economia']
    if (/fitness/.test(t)) return ['#fitness', '#saude', '#ofertas', '#promocao', '#treino']
    if (/vinho/.test(t)) return ['#vinho', '#ofertas', '#promocao', '#natal', '#compras']
    if (/cerveja/.test(t)) return ['#cerveja', '#ofertas', '#promocao', '#churrasco', '#fimdesemana']
    if (/bebida|refrigerante|suco/.test(t)) return ['#bebidas', '#ofertas', '#promocao', '#supermercado', '#compras']
    if (/padaria|cafe|cha|laticinios|ovos/.test(t)) return ['#padaria', '#cafe', '#ofertas', '#promocao', '#supermercado']
    if (/doce|bomboniere|biscoito|snack/.test(t)) return ['#doces', '#ofertas', '#promocao', '#chocolate', '#compras']
    if (/beleza|cuidados pessoais|higiene/.test(t)) return ['#beleza', '#ofertas', '#promocao', '#autocuidado', '#compras']
    if (/bebe|crianca/.test(t)) return ['#bebe', '#maternidade', '#ofertas', '#promocao', '#compras']
    if (/pet/.test(t)) return ['#pet', '#cachorro', '#gato', '#ofertas', '#promocao']
    if (/ano novo/.test(t)) return ['#anonovo', '#reveillon', '#ofertas', '#promocao', '#festa']
    if (/pascoa/.test(t)) return ['#pascoa', '#chocolate', '#ofertas', '#promocao', '#compras']
    if (/junina/.test(t)) return ['#festajunina', '#saojoao', '#ofertas', '#promocao', '#festa']
    if (/black friday/.test(t)) return ['#blackfriday', '#ofertas', '#promocao', '#desconto', '#compras']
    if (/volta as aulas/.test(t)) return ['#voltaasaulas', '#ofertas', '#promocao', '#escola', '#compras']
    if (/fim de semana/.test(t)) return ['#fimdesemana', '#ofertas', '#promocao', '#churrasco', '#compras']
    return ['#supermercado', '#ofertas', '#promocao', '#economia', '#compras']
  }
  function captionHashtags({ themes = [], criterion = '', mascot = '', date = '' } = {}) {
    const seed = hashtagSeed(`${date}|${themes.join('|')}|${criterion}|${mascot}|${st.titleVariant}`)
    const lists = (themes.length ? themes : ['']).map((t) => themeHashtags(t))
    // Categoria forte: tema sazonal manda (Natal/ceia); senão a primeira.
    const seasonalFirst = lists.find((l) => l[0] === '#CeiaDeNatal')
    const category = (seasonalFirst || lists[0])[0]
    // Genéricas grandes: as do tema primeiro, depois o núcleo de economia.
    // Gira o par por data/tema para variar sem cair em hashtag pequena.
    const genericPool = [...new Set([
      ...lists.flatMap((l) => l.slice(1)),
      '#ofertas', '#promocao', '#economia', '#compras', '#supermercado',
    ])].filter((h) => h !== category)
    // Âncora na maior genérica do tema; a segunda gira entre a 2ª e a 3ª.
    const generics = [genericPool[0], genericPool[1 + (seed % 2)]]
    return [...new Set(['#SaoGotardo', category, ...generics, '#PriceLensAI',
      ...genericPool])].slice(0, 5).join(' ')
  }

  // ---------- tema/foco, calendário da semana e título automático ----------
  // Calendário achado no kit de critérios (rotação seg–dom) e trazido para
  // o código, com o acréscimo de Jackson: terça/quarta é dia de feira
  // (hortifruti muda o critério). É só sugestão de um toque, nunca trava.
  const THEME_CATEGORY = [
    [/hortifruti|fruta|verdura|legume|feira/, 'Hortifruti'],
    [/natal|ceia/, 'Natal'],
    [/frango|aves|carne|churrasco|frios/, 'Carnes e Aves'],
    [/bebida|refrigerante|cerveja|suco/, 'Bebidas'],
    [/limpeza|lavanderia/, 'Limpeza e Lavanderia'], [/higiene|beleza/, 'Higiene e Beleza'],
    [/padaria|congelado/, 'Padaria e Congelados'],
    [/laticinio|leite|queijo|ovo|frios/, 'Frios e Laticínios'],
    [/mercearia|basico|cesta/, 'Mercearia'],
  ]
  const themeCategory = () => {
    const t = normTxt(st.focusTheme)
    return (THEME_CATEGORY.find(([re]) => re.test(t)) || [])[1] || ''
  }
  const THEME_PRESETS = [
    { key: 'hortifruti', label: '🥬 Dia de feira · hortifruti', theme: 'frutas, verduras e legumes',
      criteria: ['preco', 'batalha'], mascot: 'faro', category: 'Hortifruti' },
    { key: 'batalha', label: '⚔️ Batalha dos mercados', theme: 'batalha dos mercados',
      criteria: ['batalha'], mascot: 'faro', category: '' },
    { key: 'cesta', label: '🧺 Cesta da semana', theme: 'cesta da semana',
      criteria: ['cesta'], mascot: 'lupi', category: '' },
    { key: 'queda', label: '📉 Queda comprovada', theme: 'queda comprovada no histórico',
      criteria: ['queda'], mascot: 'olivia', category: '' },
    { key: 'ultima', label: '⏰ Última oportunidade', theme: 'última oportunidade',
      criteria: ['ultima'], mascot: 'lupi', category: '' },
    { key: 'minima', label: '🏆 Menor preço já visto', theme: 'menor preço já visto',
      criteria: ['minima'], mascot: 'olivia', category: '' },
    { key: 'investigacao', label: '👀 Sob investigação', theme: 'descontos sob investigação',
      criteria: ['investigacao'], mascot: 'olivia', category: '' },
    { key: 'geral', label: '✨ Melhores do dia', theme: '',
      criteria: [], mascot: 'lupi', category: '' },
  ]
  // 0=domingo … 6=sábado (rotação do kit + feira ter/qua)
  const WEEK_PLAN = [
    { preset: 'minima', note: 'domingo de autoridade: recorde ou investigação' },
    { preset: 'queda', note: 'segunda provando economia de verdade' },
    { preset: 'hortifruti', note: 'terça é dia de feira: hortifruti em batalha de preços' },
    { preset: 'hortifruti', criteria: ['unidade', 'preco'], note: 'quarta de feira: hortifruti pelo preço por quantidade' },
    { preset: 'geral', criteria: ['diferenca', 'radar'], theme: 'maior economia do dia', note: 'quinta da maior economia / fora do radar' },
    { preset: 'ultima', note: 'sexta: última oportunidade antes do fim de semana' },
    { preset: 'cesta', note: 'sábado é compra da semana: cesta econômica' },
  ]
  const WEEKDAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
  const dayPlan = () => {
    const dow = new Date(baseDate() + 'T12:00:00Z').getUTCDay()
    const plan = WEEK_PLAN[dow]
    const preset = THEME_PRESETS.find((x) => x.key === plan.preset) || THEME_PRESETS[0]
    return { dow, weekday: WEEKDAY_NAMES[dow], note: plan.note,
      preset: { ...preset, criteria: plan.criteria || preset.criteria,
        theme: plan.theme !== undefined ? plan.theme : preset.theme } }
  }
  // Título/cabeçalho automático a partir do tema superficial + quantidade
  // REAL de ofertas do Top (nunca sempre "Top 10"). Regerar gira as opções.
  function generatedHeadline(items) {
    const n = items.length
    const meta = criterionMeta()
    const cat = themeCategory()
    const theme = st.focusTheme.trim()
    const pick = (arr) => arr[((st.titleVariant % arr.length) + arr.length) % arr.length]
    if (cat === 'Hortifruti' || /feira/.test(normTxt(theme))) {
      return { title: pick([
          `DIA DE FEIRA: ${n} ACHADOS DO HORTIFRUTI`,
          `${n} FRUTAS E VERDURAS PRA ECONOMIZAR HOJE`,
          `HORTIFRUTI SEM SUSTO: ${n} PREÇOS QUE VALEM`,
          `FEIRA BOA É FEIRA BARATA: ${n} OFERTAS`,
          `OLHO VIVO NA FEIRA: ${n} PREÇOS CONFERIDOS`]),
        subtitle: pick([
          'Frutas, verduras e legumes dos folhetos vigentes de São Gotardo',
          'Hortifruti conferido mercado a mercado, sem oferta falsa',
          'Preço de feira com comparativo entre mercados']) }
    }
    if (theme) {
      const T = theme.toUpperCase().slice(0, 38)
      return { title: pick([
          `${T}: ${n} OFERTAS PRA ECONOMIZAR`,
          `${n} ACHADOS DE ${T} HOJE`,
          `${T} SEM PAGAR CARO: ${n} PREÇOS`,
          `OLHO VIVO: ${n} OFERTAS DE ${T}`]),
        subtitle: pick([
          `${meta.sub} de São Gotardo`,
          'Conferido nos folhetos vigentes, mercado a mercado',
          'Comparativo real entre mercados, sem oferta falsa']) }
    }
    const criterion = st.resolvedCriterion || 'desconto'
    return { title: pick(criterion === 'investigacao'
        ? [`TOP ${n} OFERTAS FANTASMAS?`, `${n} DESCONTOS SOB INVESTIGAÇÃO`, `OLHO VIVO: ${n} PREÇOS PRA CONFERIR`]
        : [`TOP ${n} · ${meta.title}`, `${n} OFERTAS QUE VALEM A PENA HOJE`,
           `${meta.title}: ${n} ACHADOS CONFERIDOS`, `ECONOMIA DE VERDADE: ${n} OFERTAS`]),
      subtitle: pick([`${meta.sub} de São Gotardo`,
        'Conferido nos folhetos vigentes, mercado a mercado',
        'Comparativo real entre mercados, sem oferta falsa']) }
  }
  // Rivalidade (comparativo no card): mesmo tipo+quantidade em OUTROS
  // mercados vigentes, sem condição/alerta (groups já exclui sinalizados;
  // aqui reconfere). Sem rival confiável, retorna [] e nada é inventado.
  function rivalsOf(r) {
    if (!r.g || (r.condition && !isClubCondition(r.o)) || r.alert || isLocked(r.o) || !(r.o.price > 0)) return []
    const base = baseDate()
    const byMarket = new Map()
    for (const o of r.g.offers) {
      // Comparativo NUNCA mostra rival mais barato (nem igual) que o
      // destaque: se existe equivalente mais barato, o destaque está
      // errado e normalizeHighlight troca antes de chegar aqui.
      if (o.marketId === r.o.marketId || !(o.price > r.o.price)) continue
      if (String(o.condition ?? o.condicao ?? '').trim() && !isClubCondition(o)) continue
      if (String(o.alert ?? o.alerta ?? '').trim() || isLocked(o)) continue
      // Marca no título do card = produto específico: comparativo com
      // economia só da MESMA marca (auditoria Pérgola 25/12). Outra
      // marca vira nota ≠ marca, nunca "economize" do mesmo produto.
      if (brandKey(r.o.brand) && brandKey(o.brand) !== brandKey(r.o.brand)) continue
      const valid = normalizeValidity(o.validUntil, o.createdAt)
      if (valid && valid < base) continue
      const cur = byMarket.get(o.marketId)
      if (!cur || o.price < cur.price) byMarket.set(o.marketId, o)
    }
    // Comparativo é 1º contra 2º colocado (pedido de 23/12): só o segundo
    // menor preço, de outro mercado, nunca o mais caro nem uma lista.
    // Piso (23/12): abaixo de R$ 0,50 e 2% não é comparativo — o rival
    // some do card/prompt/legenda em vez de virar "economize R$ 0,01".
    return [...byMarket.values()].sort((a, b) => a.price - b.price).slice(0, 1)
      .filter((o) => comparisonSaving(r.o.price, o.price).valid)
      .map((o) => ({ marketId: o.marketId, price: o.price, brand: o.brand || '', club: isClubCondition(o), o, valid: normalizeValidity(o.validUntil, o.createdAt) }))
  }
  // Comparativo rotulado e SÓ do rival (repetir o destaque na linhazinha
  // confundia a validade, que parecia do rival): validade do rival só
  // entra, rotulada, quando difere da validade do destaque.
  // Na ARTE, a linhazinha não leva o percentual da economia contra o
  // rival: ele competia com o badge de desconto do "De:" (bases
  // diferentes, ex.: -30% x 42% no mesmo card, 23/12). Fica o valor em
  // R$, que é o que importa; o percentual segue só na legenda.
  // Trava pré-arte (25/12): menor fora do grupo (clube, variante não
  // especificada, grafia) não some — vira nota obrigatória no card.
  const outsideNote = (r) => (r.outside && r.outside.length)
    ? '⚠️ Há menor: ' + r.outside.slice(0, 2).map((x) =>
        `${x.badges.some((b) => b.includes('tipo') || b.includes('variante')) ? x.offer.product + ' ' : ''}${marketName(x.offer.marketId)} ${money(x.offer.price)}${x.offer.brand ? ' ' + x.offer.brand : ''}${x.badges.length ? ' ' + x.badges.join(' ') : ''}`).join(' · ')
    : ''
  const rivalLine = (r, forArt = false) => ((r.rivals && r.rivals.length) || outsideNote(r))
    ? ((r.rivals && r.rivals.length) ? 'Comparativo (2º menor preço): ' + r.rivals.map((x) => `${marketName(x.marketId)} ${money(x.price)}${x.club ? ' 🏷️ só no clube' : ''}` +
        (x.valid && x.valid !== r.valid ? ` (válido até ${fmtDate(x.valid)})` : '')).join(' · ') +
      (() => { const d = r.rivals[0].price - r.o.price
        return d > 0 ? ` — economize ${money(d)}${forArt ? '' : ` (${(d / r.rivals[0].price * 100).toFixed(0)}%)`}` : '' })() +
      // Marca diferente entre 1º e 2º: destacar, para ninguém achar que
      // é o mesmo produto de marca igual (Jackson, 23/12).
      ((r.o.brand && r.rivals[0].brand &&
        String(r.o.brand).trim().toLowerCase() !== String(r.rivals[0].brand).trim().toLowerCase())
        ? ` · marcas diferentes: ${r.o.brand} x ${r.rivals[0].brand}` : '') : '') +
      (outsideNote(r) ? `${r.rivals && r.rivals.length ? ' · ' : ''}${outsideNote(r)}` : '')
    : ''

  // ---------- critério de seleção explícito (23/12) ----------
  // Escolhível na tela: maior economia contra o 2º menor preço, maior
  // desconto anunciado ou menor preço por unidade/kg. Ordena os cards,
  // fica escrito no subtítulo e na legenda, e a soma declarada é só
  // sobre os itens exibidos com comparativo válido (piso aplicado),
  // declarando quantos são. Nada de prometer soma contra o 2º preço
  // quando só um item tem comparativo.
  const selectionCriterion = () => normalizeSelectionCriterion(st.selectionCriterion)
  const criterionInfo = () => SELECTION_CRITERIA[selectionCriterion()]
  const rivalSavingOf = (r) => (r.rivals && r.rivals.length)
    ? comparisonSaving(r.o.price, r.rivals[0].price).saving : 0
  // Critério em cascata declarado (23/12): preenche na ordem
  // economia -> desconto -> unidade/histórico a partir do critério
  // primário escolhido. Cada card rotula o degrau que o trouxe e o
  // subtítulo declara a composição; soma só com comparativo válido.
  const tierEligible = (r, tier) => {
    if (isLocked(r.o) || r.quarantine) return false
    if (tier === 'economia') return rivalSavingOf(r) > 0
    if (tier === 'desconto') return r.disc >= 1 && r.o.oldPrice > r.o.price
    return r.o.price > 0 && r.unitBase && r.unitBase.value > 0
  }
  const tierValue = (r, tier) => tier === 'economia' ? rivalSavingOf(r)
    : tier === 'desconto' ? r.disc
    : (r.verdict && r.verdict.count >= 3 &&
        r.verdict.label === 'Menor preço já visto' ? 1e9 : 0) -
      (r.unitBase ? r.unitBase.value : Infinity)
  const bestTierOf = (r) => cascadeOrder(selectionCriterion())
    .find((tier) => tierEligible(r, tier)) || null
  const eligibleForCriterion = (r) => Boolean(bestTierOf(r))
  const criterionValue = (r) => tierValue(r, selectionCriterion())
  const sortByTier = (rows, tier) => [...rows].sort((a, b) =>
    tierValue(b, tier) - tierValue(a, tier) || a.o.price - b.o.price ||
    String(a.o.product).localeCompare(String(b.o.product)))
  const sortByCriterion = (rows) => sortByTier(rows, selectionCriterion())
  function tierBadgeWhy(r, tier) {
    if (tier === 'economia') {
      const saving = rivalSavingOf(r)
      return saving > 0 && r.rivals.length
        ? { badge: `-${money(saving)} vs 2º preço`,
            why: `entrou pelo comparativo: ${money(saving)} mais barato que o 2º menor preço, no ${marketName(r.rivals[0].marketId)} (${money(r.rivals[0].price)})` }
        : { badge: '', why: 'sem comparativo válido acima do piso (R$ 0,50 e 2%)' }
    }
    if (tier === 'desconto') {
      return r.disc >= 1 && r.o.oldPrice > r.o.price
        ? { badge: `-${Math.round(r.disc)}%`,
            why: `entrou pelo desconto do folheto: de ${money(r.o.oldPrice)} por ${money(r.o.price)} (-${Math.round(r.disc)}%)` }
        : { badge: '', why: 'sem desconto anunciado no folheto' }
    }
    if (tier === 'unidade') {
      const hist = r.verdict && r.verdict.count >= 3 &&
        r.verdict.label === 'Menor preço já visto'
      return { badge: `${money(r.unitBase.value)}${r.unitBase.label}`,
        why: hist
          ? `entrou pelo histórico: menor preço já visto (${money(r.unitBase.value)}${r.unitBase.label})`
          : `entrou pelo preço por unidade/kg: ${money(r.unitBase.value)}${r.unitBase.label}` }
    }
    return { badge: '', why: 'fora da cascata (quarentena ou trava de auditoria)' }
  }
  const criterionBadgeWhy = (r) => tierBadgeWhy(r, r.cascadeTier || bestTierOf(r))
  // Preenche count vagas pela cascata, sem repetir produto e sem
  // reusar chave excluída (outro slide). Devolve também o pool por
  // degrau para a prévia avisar antes de gerar.
  function cascadeSelect(rows, count, excludeKeys = null) {
    const used = new Set(excludeKeys || [])
    const out = []
    const poolByTier = {}
    for (const tier of cascadeOrder(selectionCriterion())) {
      const eligible = sortByTier(rows.filter((r) =>
        tierEligible(r, tier) && !used.has(productKeyOf(r.o))), tier)
      poolByTier[tier] = eligible.length
      for (const r of eligible) {
        if (out.length >= count) break
        const k = productKeyOf(r.o)
        if (used.has(k)) continue
        used.add(k)
        const scored = tierBadgeWhy(r, tier)
        out.push({ ...r, cascadeTier: tier,
          badge: scored.badge || '', why: scored.why || '' })
      }
    }
    return { items: out, poolByTier,
      requested: count, short: Math.max(0, count - out.length) }
  }
  // Resumo honesto do comparativo dos itens EXIBIDOS.
  function comparisonSummary(items) {
    const withRivals = items.filter((r) => rivalSavingOf(r) > 0)
    return { total: items.length, count: withRivals.length,
      sum: withRivals.reduce((a, r) => a + rivalSavingOf(r), 0) }
  }
  function criterionDeclaration(items) {
    const c = comparisonSummary(items)
    const composition = cascadeComposition(items)
    const sumText = !c.count
      ? 'nenhum item exibido tem comparativo válido acima do piso (R$ 0,50 e 2%)'
      : c.count === 1
        ? `a diferença contra o 2º menor preço é de ${money(c.sum)} (1 un., só no item com comparativo)`
        : `a diferença soma ${money(c.sum)} contra o 2º menor preço de cada um (1 un. de cada, só nos ${c.count} com comparativo)`
    return `Critério em cascata: maior economia contra o 2º menor preço, depois maior desconto do folheto, depois menor preço por unidade/kg — composição: ${composition || 'sem itens'}; ${sumText}`
  }
  // Subtítulo efetivo da arte: sempre declara a cascata e a
  // composição, mesmo quando o Jackson edita o texto.
  function effectiveSubtitle(items, baseText = '') {
    const base = String(baseText || '').trim()
    const declaration = criterionDeclaration(items)
    if (!base) return declaration
    if (/crit[ée]rio/i.test(base)) return base
    return `${base} • ${declaration}`
  }

  const basicRow = (o) => {
    const c = classificationOf(o.product, o.categoryOverride)
    return { o, disc: discountPct(o),
      valid: normalizeValidity(o.validUntil, o.createdAt),
      condition: String(o.condition ?? o.condicao ?? '').trim(),
      alert: String(o.alert ?? o.alerta ?? '').trim(),
      category: c.category || QUARANTINE, subcategory: c.subcategory,
      occasions: c.occasions, quarantine: c.quarantine }
  }
  // Quantidade não informada na origem (25/12, ofertas do grupo do
  // Giromax): o cadastro guarda 1un só como marcador interno e a
  // condição declara a ausência. Prompt, legenda e prévia nunca
  // exibem esse 1un nem preço por unidade como se fosse dado real.
  const qtyUnknown = (r) =>
    /(quantidade|peso)[^·]*não informad|sem peso informado/i
      .test(`${r?.condition || ''} ${r?.alert || ''}`)
  const qtyText = (r) => qtyUnknown(r)
    ? 'quantidade não informada' : `${r.o.qty}${r.o.unit}`
  const brandQtyText = (r) =>
    [r.o.brand, qtyText(r)].filter(Boolean).join(' · ')

  // Tipo de arte (25/12, pedido de Jackson): preset que ajusta formato,
  // layout e organização de uma vez; os controles individuais continuam
  // mandando depois. Quantidade de produtos segue no total de ofertas.
  const ART_TYPES = {
    'categoria': 'Categoria temática',
    'panfleto-mercado': 'Panfleto de um mercado/grupo',
    'top-ofertas': 'Top ofertas comparativo',
    'carrossel-categoria': 'Carrossel por categoria',
    'lista-rapida': 'Lista rápida (pilha)',
  }
  const ORDER_OPTIONS = {
    cascata: 'Ordem da seleção (cascata/manual)',
    'menor-preco': 'Menor preço primeiro',
    'maior-desconto': 'Maior desconto anunciado',
    categoria: 'Agrupar por categoria',
    validade: 'Validade mais próxima',
    alfabetica: 'Ordem alfabética do produto',
    mercado: 'Agrupar por mercado',
  }
  const artTypeLabel = () => ART_TYPES[st.artType] || ART_TYPES.categoria
  const orderLabel = () => ORDER_OPTIONS[st.orderBy] || ORDER_OPTIONS.cascata
  // Critério de ORGANIZAÇÃO dos cards na arte (não muda quem entra na
  // seleção automática; na seleção manual maior que o total, decide
  // quem fica na frente). Empate mantém a ordem anterior.
  const orderedItems = (items) => {
    const rows = (items || []).map((r, i) => ({ r, i }))
    const by = {
      'menor-preco': (a, b) => a.r.o.price - b.r.o.price,
      'maior-desconto': (a, b) => (b.r.disc || 0) - (a.r.disc || 0) || a.r.o.price - b.r.o.price,
      categoria: (a, b) => String(a.r.category).localeCompare(String(b.r.category), 'pt-BR') ||
        String(a.r.subcategory || '').localeCompare(String(b.r.subcategory || ''), 'pt-BR') ||
        String(a.r.o.product).localeCompare(String(b.r.o.product), 'pt-BR'),
      validade: (a, b) => String(a.r.valid || '9999-12-31').localeCompare(String(b.r.valid || '9999-12-31')) ||
        a.r.o.price - b.r.o.price,
      alfabetica: (a, b) => String(a.r.o.product).localeCompare(String(b.r.o.product), 'pt-BR'),
      mercado: (a, b) => marketName(a.r.o.marketId).localeCompare(marketName(b.r.o.marketId), 'pt-BR') ||
        String(a.r.category).localeCompare(String(b.r.category), 'pt-BR') ||
        String(a.r.o.product).localeCompare(String(b.r.o.product), 'pt-BR'),
    }[st.orderBy]
    if (!by) return items || []
    return rows.sort((a, b) => by(a, b) || a.i - b.i).map((x) => x.r)
  }
  // Campo aberto de ajustes (25/12): o Jackson escreve livre; o
  // especialista local estrutura em instruções claras por área, com
  // travas de identidade/dados. Linha que pede mudar preço, validade,
  // mercado, condição, logo, mascote, paleta ou rodapé, ou inventar
  // desconto, sai do prompt e fica listada como excluída, nunca entra
  // em silêncio brigando com as regras travadas do panfleto.
  const ADJUSTMENT_CONFLICT = /(mudar|trocar|alterar|remover|tirar|esconder|apagar|sem)\b[^.]*\b(preço|preco|validade|mercado|condição|condicao|logo|mascote|paleta|rodapé|rodape)|inventar|criar desconto|preço antigo|preco antigo/i
  const adjustmentArea = (line) => {
    const t = line.toLowerCase()
    if (/destaque|destacar|enfatiz|atenção|atencao|badge|selo|etiqueta/.test(t)) return 'Destaque'
    if (/texto|título|titulo|subtítulo|subtitulo|fonte|letra|negrito|caixa alta|legível|legivel/.test(t)) return 'Texto'
    if (/cor|fundo|brilho|confete|ícone|icone|imagem|foto|ilustra|visual/.test(t)) return 'Design'
    if (/layout|grade|coluna|linha|espaço|espaco|margem|centraliz|alinh|tamanho|maior|menor|respiro/.test(t)) return 'Layout'
    return 'Detalhes'
  }
  function optimizeAdjustments(raw) {
    const lines = String(raw || '').split(/\n|;/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean)
    const excluded = lines.filter((l) => ADJUSTMENT_CONFLICT.test(l))
    const kept = lines.filter((l) => !ADJUSTMENT_CONFLICT.test(l))
    const groups = {}
    for (const line of kept) {
      const area = adjustmentArea(line)
      const clean = line.charAt(0).toUpperCase() + line.slice(1)
      ;(groups[area] = groups[area] || []).push(clean.endsWith('.') ? clean : clean + '.')
    }
    const order = ['Layout', 'Design', 'Texto', 'Destaque', 'Detalhes']
    const text = order.filter((a) => groups[a]?.length)
      .map((a) => `- ${a}: ${groups[a].join(' ')}`).join('\n')
    return { text, excluded, count: kept.length }
  }
  const effectiveAdjustments = () => {
    const raw = st.customAdjustments.trim()
    if (!raw) return { text: '', excluded: [], count: 0, optimized: true }
    if (st.adjustmentsOptimizedFor === raw && st.optimizedAdjustments) {
      return { text: st.optimizedAdjustments, excluded: st.adjustmentsExcluded || [],
        count: st.optimizedAdjustments.split('\n').filter(Boolean).length, optimized: true }
    }
    return { ...optimizeAdjustments(raw), optimized: false }
  }
  // Conferência do especialista antes de gerar (25/12): quantidade,
  // tipo, organização, densidade, condição, quantidade não informada,
  // validade, ajustes e rodapé dinâmico, com aviso acionável. Não
  // bloqueia além das travas que já existem (auditoria/quarentena).
  function specialistReview(items) {
    const out = []
    const n = items.length
    const markets = [...new Set(items.map((r) => r.o.marketId))]
    const conditioned = items.filter((r) => r.condition).length
    const unknownQty = items.filter((r) => qtyUnknown(r)).length
    const expiringToday = items.filter((r) => r.valid && r.valid === baseDate()).length
    const noValidity = items.filter((r) => !r.valid).length
    const repeated = repeatedProducts(items).length
    const adj = effectiveAdjustments()
    out.push({ level: n ? 'ok' : 'block',
      text: n ? `${n} produto${n === 1 ? '' : 's'} na arte · tipo: ${artTypeLabel()} · organização: ${orderLabel()}.`
        : 'Nenhum produto selecionado: marque ofertas ou troque categoria/critério antes de gerar.' })
    if (st.format === 'unico' && n > 10) out.push({ level: 'warn',
      text: `Post único com ${n} cards fica denso em 4:5; para legibilidade de panfleto, considere carrossel em ${Math.ceil(n / 7)} páginas ou reduza o total. Se for panfleto impresso/grupo, mantenha e peça texto grande nos ajustes.` })
    if (st.format === 'carrossel' && n) {
      const perSlide = Math.max(...carouselPlan(n).map((p) => p.end - p.start))
      out.push({ level: perSlide > 7 ? 'warn' : 'ok',
        text: `Carrossel com até ${perSlide} cards por slide${perSlide > 7 ? ': acima de 7 a leitura cai, aumente as páginas' : ', dentro do padrão legível'}.` })
    }
    if (st.artType === 'panfleto-mercado') out.push({ level: markets.length === 1 ? 'ok' : 'warn',
      text: markets.length === 1
        ? `Panfleto coerente: todas as ofertas são de ${marketName(markets[0])}.`
        : `Tipo panfleto de um mercado, mas a seleção tem ${markets.length} mercados: filtre por mercado ou troque o tipo.` })
    if (conditioned) out.push({ level: 'ok',
      text: `${conditioned} oferta${conditioned === 1 ? '' : 's'} com condição (grupo/clube/pack): a condição exata vai ao lado do preço no prompt, na legenda e no card, sem virar preço geral.` })
    if (unknownQty) out.push({ level: 'warn',
      text: `${unknownQty} item${unknownQty === 1 ? '' : 'ns'} sem quantidade informada na origem: o prompt declara a ausência e não exibe 1un nem preço por unidade.` })
    if (expiringToday) out.push({ level: 'warn',
      text: `${expiringToday} oferta${expiringToday === 1 ? '' : 's'} vence${expiringToday === 1 ? '' : 'm'} hoje (${fmtDate(baseDate())}): gere e poste hoje, com a validade colada no mercado em cada card.` })
    if (noValidity) out.push({ level: 'warn',
      text: `${noValidity} item${noValidity === 1 ? '' : 'ns'} sem validade no folheto: o card escreve isso exatamente, sem inventar data.` })
    const honesty = auditHonesty(items)
    if (!honesty.ok) out.push({ level: 'block',
      text: '⛔ Critério absoluto anti-propaganda-enganosa: ' + honesty.violations.join(' · ') })
    else if (n) out.push({ level: 'ok',
      text: 'Critério absoluto conferido: nenhum card afirma menor preço/economia sem comparativo válido da mesma marca e quantidade; menor fora do grupo só com nota ⚠️ Há menor e condição de clube/grupo junto do preço.' })
    const outsideItems = items.filter((r) => r.outside && r.outside.length)
    if (outsideItems.length) out.push({ level: 'warn',
      text: `Trava pré-arte: ${outsideItems.length} card(s) com preço menor fora do comparativo (${outsideItems.map((r) => r.o.product + ': ' + outsideNote(r)).join(' | ')}). A nota ⚠️ Há menor vai obrigatória no card, prompt e legenda — sem ela a arte não afirma menor/2º menor.` })
    if (repeated) out.push({ level: 'warn',
      text: 'Produto repetido na seleção manual: confira se é de propósito antes de gerar.' })
    if ((st.customTitle.trim() || '').length > 60) out.push({ level: 'warn',
      text: 'Título longo para a fonte 3D do cabeçalho: encurte para não espremer os cards.' })
    if (st.customAdjustments.trim()) {
      out.push({ level: adj.optimized ? 'ok' : 'warn',
        text: adj.optimized
          ? 'Ajustes do campo aberto otimizados e incluídos no prompt final, dentro das travas de dados e identidade.'
          : 'Ajustes escritos no campo aberto: o prompt já sai otimizado; toque em Otimizar ajustes para ver a versão estruturada aqui.' })
      if (adj.excluded.length) out.push({ level: 'warn',
        text: `${adj.excluded.length} linha${adj.excluded.length === 1 ? '' : 's'} de ajuste em conflito com dados/identidade ficou fora do prompt: ${adj.excluded.join(' · ')}` })
    } else {
      out.push({ level: 'ok', text: 'Campo aberto de ajustes vazio: vale o padrão de panfleto do PriceLens.AI.' })
    }
    out.push({ level: 'ok',
      text: `Rodapé dinâmico no padrão: ${st.format === 'carrossel' ? 'curto nas páginas intermediárias e completo no último slide' : 'completo no post único'} (beta, @pricelens.ai, tinyurl, histórico desde jan/2026 e divulgação de IA quando completo).` })
    return out
  }
  function enrichRows(rows) {
    const base = baseDate()
    const groupByOffer = new Map()
    for (const g of groups(true)) for (const o of g.offers) groupByOffer.set(o.id, g)
    const lastPub = new Map()
    for (const r of readPublished()) if (!lastPub.has(r.key) || r.at > lastPub.get(r.key).at) lastPub.set(r.key, r)
    return rows.map((r) => {
      const g = groupByOffer.get(r.o.id)
      const pub = lastPub.get(offerPubKey(r.o))
      return { ...r, g, verdict: priceVerdict(r.o),
        daysLeft: r.valid ? Math.round((Date.parse(r.valid + 'T12:00:00Z') - Date.parse(base + 'T12:00:00Z')) / 864e5) : 99,
        isBest: Boolean(g && g.best.id === r.o.id && g.markets >= 2),
        // saving só com comparativo válido (piso R$ 0,50 e 2%).
        saving: g && g.best.id === r.o.id && g.comparisonValid ? g.saving : 0,
        savingPct: g && g.best.id === r.o.id && g.comparisonValid ? g.savingPct : 0,
        unitBase: unitBaseOf(r.o),
        ghost: ghostOfferScore ? ghostOfferScore(r.o) : null,
        pubDaysAgo: pub ? Math.floor((Date.now() - pub.at) / 864e5) : null,
        pubPrice: pub ? pub.price : null,
        rivals: (() => { const rv = rivalsOf({ o: r.o, g, condition: r.condition, alert: r.alert })
          r._rv = rv; return rv })(),
        outside: lowerOutsideGroup(r.o,
          ctx.getOffers().filter((o) => { const v = normalizeValidity(o.validUntil, o.createdAt); return !v || v >= base }),
          r._rv && r._rv[0] ? r._rv[0].price : null),
        ageDays: r.o.createdAt ? Math.max(0, Math.floor((Date.now() - Date.parse(r.o.createdAt)) / 864e5)) : 99 }
    })
  }
  // Trava do destaque (bug 22/12: Lombo ABC R$ 17,98 em destaque com
  // Camargos R$ 14,99 no comparativo): o card SEMPRE destaca o menor
  // preço vigente do equivalente (produto+quantidade), sem condição/
  // alerta, mesmo que o critério/filtro (desconto, só novas, tema) tenha
  // escolhido outra oferta do grupo. Se houver equivalente mais barato,
  // troca o destaque por ele e recalcula badge/why/rivais.
  function cheapestEquivalent(r) {
    if (!r.g) return null
    const base = baseDate()
    let best = null
    for (const o of r.g.offers) {
      if (!(o.price > 0)) continue
      if (String(o.condition ?? o.condicao ?? '').trim() && !isClubCondition(o)) continue
      if (String(o.alert ?? o.alerta ?? '').trim() || isLocked(o)) continue
      // Marca no título do card = produto específico: comparativo com
      // economia só da MESMA marca (auditoria Pérgola 25/12). Outra
      // marca vira nota ≠ marca, nunca "economize" do mesmo produto.
      if (brandKey(r.o.brand) && brandKey(o.brand) !== brandKey(r.o.brand)) continue
      const valid = normalizeValidity(o.validUntil, o.createdAt)
      if (valid && valid < base) continue
      if (!best || o.price < best.price) best = o
    }
    return best
  }
  function normalizeHighlight(r) {
    const best = cheapestEquivalent(r)
    if (!best || best.id === r.o.id || !(best.price < r.o.price)) {
      return { ...r, rivals: (r.rivals || []).filter((x) => x.price > r.o.price) }
    }
    const [swapped] = enrichRows([basicRow(best)])
    const scored = scoreCriterion(swapped, 'batalha') || scoreCriterion(swapped, 'desconto') ||
      scoreCriterion(swapped, 'preco') || {}
    return { ...swapped, badge: scored.badge || r.badge || '', why: scored.why || r.why || '',
      opp: r.opp, score: r.score, matched: r.matched, swappedFrom: r.o.id }
  }
  // Sem repetir o mesmo produto (produto+quantidade, marca/mercado não
  // importam) entre slides/categorias. Exceção única: seleção MANUAL
  // explícita do Jackson, com aviso na tela (allowRepeat) — seleção
  // automática nunca repete.
  const normalizeItems = (items, { allowRepeat = false } = {}) => {
    const seen = new Set(), out = []
    const keyCount = {}
    for (const r of items) keyCount[productKeyOf(r.o)] = (keyCount[productKeyOf(r.o)] || 0) + 1
    for (const r of items) {
      // Repetição manual explícita mantém as ofertas escolhidas como
      // estão (sem trocar o destaque por baixo dos panos); a tela avisa.
      const n = allowRepeat && keyCount[productKeyOf(r.o)] > 1 ? r : normalizeHighlight(r)
      const k = productKeyOf(n.o)
      if (!allowRepeat && seen.has(k)) continue
      seen.add(k); out.push(n)
    }
    return out
  }
  const repeatedProducts = (items) => {
    const seen = new Set(), repeated = []
    for (const r of items) {
      const k = productKeyOf(r.o)
      if (seen.has(k) && !repeated.some((x) => productKeyOf(x.o) === k)) repeated.push(r)
      seen.add(k)
    }
    return repeated
  }
  function topPool() {
    const base = baseDate()
    // Trava de auditoria: alerta/divergência fora do pool (top, seleção
    // automática e arte) até o admin auditar e limpar.
    return enrichRows(ctx.getOffers().map(basicRow)
      .filter((r) => !r.alert && !r.quarantine && !isLocked(r.o) && (!r.valid || r.valid >= base)))
  }
  // Score de oportunidade 0–100 (pesos do ChatGPT aprovados por Jackson):
  // desconto 20 · economia R$ 15 · histórico 25 · concorrência 20 ·
  // custo por quantidade 15 · confiabilidade 5. Sem dado, o fator vale 0
  // (nunca inventa) — por isso histórico curto pontua menos.
  function opportunityScore(r) {
    const o = r.o, diff = o.oldPrice > o.price ? o.oldPrice - o.price : 0
    const realPct = r.verdict.count >= 3 && r.verdict.median > o.price
      ? ((r.verdict.median - o.price) / r.verdict.median) * 100 : 0
    const clamp = (v, max) => Math.max(0, Math.min(max, v))
    const parts = {
      desconto: clamp(r.disc / 50, 1) * 20,
      economia: clamp(Math.max(diff, r.saving) / 30, 1) * 15,
      historico: clamp(realPct / 35, 1) * 25,
      concorrencia: r.isBest ? clamp(r.savingPct / 35, 1) * 20 : 0,
      quantidade: clamp(1 - Math.min(1, r.unitBase.value / 80), 1) * 15,
      confiabilidade: (r.valid ? 2.5 : 0) + (r.verdict.count >= 3 ? 2.5 : r.verdict.count ? 1 : 0),
    }
    return { total: Math.round(Object.values(parts).reduce((a, b) => a + b, 0)), parts }
  }
  // Pontua um item numa modalidade; null = não elegível. why/badge são o
  // insight exibido na arte e na legenda, sempre com número real.
  function scoreCriterion(r, criterion) {
    const o = r.o, diff = o.oldPrice > o.price ? o.oldPrice - o.price : 0
    const realPct = r.verdict.count >= 3 && r.verdict.median > o.price
      ? ((r.verdict.median - o.price) / r.verdict.median) * 100 : 0
    switch (criterion) {
      case 'desconto':
        return diff > 0 ? { score: r.disc + diff * 0.15, badge: `-${Math.round(r.disc)}%`,
          why: `de ${money(o.oldPrice)} por ${money(o.price)}` } : null
      case 'diferenca':
        return diff > 0 ? { score: diff * 2 + r.disc * 0.3, badge: `-${money(diff)}`,
          why: `economia de ${money(diff)} no folheto` } : null
      case 'preco':
        return { score: 60 - o.price, badge: money(o.price), why: '' }
      case 'vencendo':
        return r.valid ? { score: 60 - r.daysLeft * 8 + r.disc * 0.4,
          badge: r.daysLeft <= 0 ? 'vence hoje' : `vence em ${r.daysLeft}d`,
          why: r.daysLeft <= 0 ? 'válido só até hoje' : `válido até ${fmtDate(r.valid)}` } : null
      case 'queda':
        return realPct >= 3 ? { score: realPct + (r.verdict.median - o.price),
          badge: `-${Math.round(realPct)}% real`,
          why: `${Math.round(realPct)}% abaixo da mediana histórica (${money(r.verdict.median)})` } : null
      case 'unidade':
        return { score: 80 - Math.min(70, r.unitBase.value), badge: `${money(r.unitBase.value)}${r.unitBase.label}`,
          why: `${money(r.unitBase.value)}${r.unitBase.label} — custo-benefício por quantidade` }
      case 'batalha':
        return r.isBest && r.saving > 0 ? { score: r.savingPct + r.saving * 1.5,
          badge: `-${money(r.saving)}`,
          why: `${money(r.saving)} mais barato que o 2º menor preço, no ${marketName(r.g.rival.marketId)} (${money(r.g.rival.price)})` } : null
      case 'minima':
        return r.verdict.count >= 3 && r.verdict.label === 'Menor preço já visto'
          ? { score: 40 + Math.max(r.disc, realPct), badge: 'recorde!',
              why: `menor preço já visto em ${r.verdict.count + 1} registros` } : null
      case 'radar': {
        const fresh = r.pubDaysAgo === null || r.pubDaysAgo >= 7
        const economy = Math.max(r.disc, r.savingPct, realPct)
        return fresh && economy >= 5 ? { score: economy + (r.pubDaysAgo === null ? 16 : 8),
          badge: r.disc >= 1 ? `-${Math.round(r.disc)}%` : money(o.price),
          why: r.pubDaysAgo === null ? 'nunca apareceu nas nossas artes' : `fora das artes há ${r.pubDaysAgo} dias` } : null
      }
      case 'ultima':
        return r.daysLeft >= 0 && r.daysLeft <= 2 && Math.max(r.disc, r.savingPct) >= 5
          ? { score: 50 - r.daysLeft * 10 + Math.max(r.disc, r.savingPct),
              badge: r.daysLeft <= 0 ? 'só hoje!' : 'acaba já',
              why: r.daysLeft <= 0 ? 'último dia de validade' : `vence ${r.daysLeft === 1 ? 'amanhã' : 'em 2 dias'} (${fmtDate(r.valid)})` } : null
      case 'cesta': {
        const term = CESTA_TERMS.find((t) => normTxt(o.product).includes(t))
        return term ? { score: 30 + Math.max(r.disc, r.savingPct) - o.price * 0.2, term,
          badge: money(o.price), why: `básico da cesta pelo menor preço que achamos` } : null
      }
      case 'investigacao': {
        const inflado = r.verdict.count >= 3 && r.verdict.label === 'Preço antigo possivelmente inflado'
        if (!r.ghost && !inflado) return null
        const bits = []
        if (r.ghost) bits.push(`mesmo preço em ${r.ghost.samePromo} de ${r.ghost.records} registros`)
        if (r.ghost && !r.ghost.oldPracticed) bits.push(`o “de ${money(o.oldPrice)}” nunca foi praticado no histórico`)
        if (inflado) bits.push(`“de” bem acima da mediana (${money(r.verdict.median)})`)
        if (r.ghost?.season) bits.push(`anunciado em período de ${r.ghost.season}, quando desconto de fachada é comum`)
        return { score: 30 + (r.ghost ? r.ghost.score * 20 : 0) + r.disc * 0.3,
          badge: 'de olho 👀', why: bits.join('; ') + ' — desconto não confirmado no histórico' }
      }
      default: return scoreExtra(r, criterion)
    }
  }
  // Critérios das editorias além dos originais. Elegibilidade honesta:
  // sem histórico/concorrência/validade suficiente, retorna null e o
  // Top sai menor em vez de completar com oferta mediana.
  function scoreExtra(r, criterion) {
    const o = r.o, diff = o.oldPrice > o.price ? o.oldPrice - o.price : 0
    const v = r.verdict, prior = (v.prior || []).map((h) => ({ price: Number(h.price), at: h.recordedAt }))
      .filter((h) => h.price > 0).sort((a, b) => String(a.at).localeCompare(String(b.at)))
    const realPct = v.count >= 3 && v.median > o.price ? ((v.median - o.price) / v.median) * 100 : 0
    const opp = opportunityScore(r)
    const within = (days) => prior.filter((h) => Date.now() - Date.parse(h.at) <= days * 864e5)
    switch (criterion) {
      case 'score': return opp.total >= 25 ? { score: opp.total, badge: `score ${opp.total}`,
        why: `score de oportunidade ${opp.total}/100 (desconto, economia, histórico e concorrência)` } : null
      case 'especialsemana': return opp.total >= 30 ? { score: opp.total + r.disc * 0.2, badge: `score ${opp.total}`,
        why: 'entre as melhores oportunidades da semana pelo score' } : null
      case 'relampago': return r.valid && r.daysLeft <= 3 ? { score: 60 - r.daysLeft * 10 + r.disc * 0.4,
        badge: r.daysLeft <= 0 ? 'só hoje' : `${r.daysLeft}d`, why: `validade curta: até ${fmtDate(r.valid)}` } : null
      case 'hoje': return r.daysLeft === 0 ? { score: 50 + r.disc, badge: 'só hoje', why: 'válido só até hoje' } : null
      case 'acima50': return r.disc >= 50 ? { score: r.disc, badge: `-${Math.round(r.disc)}%`,
        why: `desconto anunciado de ${Math.round(r.disc)}%` } : null
      case 'foracurva': return r.disc >= 35 && diff > 0 ? { score: r.disc + diff * 0.2, badge: `-${Math.round(r.disc)}%`,
        why: 'desconto muito acima do comum dos folhetos' } : null
      case 'recentes': return r.ageDays <= 3 ? { score: 50 - r.ageDays * 8 + r.disc * 0.3, badge: 'novo!',
        why: r.ageDays === 0 ? 'entrou hoje no sistema' : `entrou há ${pl(r.ageDays,'dia','dias')}` } : null
      case 'abaixo': case 'agressivo': case 'campeoes': case 'ondevale':
        return r.isBest && r.saving > 0 ? { score: r.savingPct + r.saving * 1.5, badge: `-${money(r.saving)}`,
          why: `menor preço entre ${r.g.markets} mercados; ${money(r.saving)} abaixo do 2º menor preço (${money(r.g.rival.price)} no ${marketName(r.g.rival.marketId)})` } : null
      case 'emcomum': return r.g && r.g.markets >= 3 ? { score: r.g.markets * 10 + r.savingPct, badge: `${r.g.markets} mercados`,
        why: `comparado em ${r.g.markets} mercados, menor aqui` } : (r.isBest && r.g?.markets === 2
        ? { score: 20 + r.savingPct, badge: '2 mercados', why: 'comparado em 2 mercados, menor aqui' } : null)
      case 'disputa': return r.g && r.g.comparisonValid && r.savingPct > 0 && r.savingPct <= 5
        ? { score: 40 - r.savingPct * 4, badge: `dif. ${r.savingPct.toFixed(1)}%`,
            why: `mercados quase empatados: diferença de só ${money(r.saving)}` } : null
      case 'exclusividade': return (!r.g || r.g.markets === 1) && r.disc >= 10
        ? { score: r.disc + 10, badge: 'exclusivo', why: `só no ${marketName(o.marketId)} entre os folhetos vigentes` } : null
      case 'emqueda': {
        if (prior.length < 3) return null
        const first = prior[0].price, last = prior[prior.length - 1].price
        return o.price < last && last <= first ? { score: ((first - o.price) / first) * 100 + 20,
          badge: 'em queda', why: `de ${money(first)} no histórico para ${money(o.price)} agora` } : null }
      case 'recuperacao': {
        if (prior.length < 3 || !v.minRec) return null
        const up = ((o.price - v.minRec.price) / v.minRec.price) * 100
        return up >= 8 ? { score: up, badge: `+${Math.round(up)}%`,
          why: `já esteve ${money(v.minRec.price)} e voltou a subir para ${money(o.price)}` } : null }
      case 'comprovados': return realPct >= 5 ? { score: realPct + 20, badge: `-${Math.round(realPct)}% real`,
        why: `${Math.round(realPct)}% abaixo da mediana histórica (${money(v.median)}), comprovado` } : null
      case 'estaveis': {
        if (prior.length < 4) return null
        const prices = prior.map((h) => h.price)
        const spread = (Math.max(...prices) - Math.min(...prices)) / Math.min(...prices)
        return spread <= 0.08 && o.price <= v.median ? { score: 40 - spread * 100, badge: 'estável',
          why: `preço baixo e estável em ${prior.length} registros` } : null }
      case 'recorrentes': {
        const promos = prior.filter((h) => h.price <= o.price * 1.05).length
        return prior.length >= 4 && promos >= 3 ? { score: promos * 8, badge: `${promos}x em oferta`,
          why: `apareceu em promoção ${promos} vezes no histórico` } : null }
      case 'melhor30': case 'melhor90': {
        const days = criterion === 'melhor30' ? 30 : 90
        const win = within(days)
        return win.length >= 2 && o.price <= Math.min(...win.map((h) => h.price))
          ? { score: 45 + realPct, badge: `melhor em ${days}d`,
              why: `menor preço dos últimos ${days} dias (${win.length + 1} registros)` } : null }
      case 'ecocategoria': return Math.max(r.disc, r.savingPct, realPct) >= 8
        ? { score: Math.max(r.disc, r.savingPct, realPct), badge: r.category,
            why: `destaque de economia em ${r.category}` } : null
      case 'precokg': return (o.unit === 'kg' || o.unit === 'g')
        ? { score: 80 - Math.min(70, r.unitBase.value), badge: `${money(r.unitBase.value)}/kg`,
            why: `${money(r.unitBase.value)} por quilo` } : null
      case 'precolitro': return (o.unit === 'L' || o.unit === 'ml')
        ? { score: 80 - Math.min(70, r.unitBase.value), badge: `${money(r.unitBase.value)}/L`,
            why: `${money(r.unitBase.value)} por litro` } : null
      case 'embalagem': {
        const big = (o.unit === 'kg' && o.qty >= 2) || (o.unit === 'g' && o.qty >= 1000) ||
          (o.unit === 'L' && o.qty >= 2) || (o.unit === 'ml' && o.qty >= 1000) || (o.unit === 'un' && o.qty >= 6)
        return big ? { score: 60 - Math.min(50, r.unitBase.value), badge: `${money(r.unitBase.value)}${r.unitBase.label}`,
          why: `embalagem maior a ${money(r.unitBase.value)}${r.unitBase.label}` } : null }
      case 'comprasemana': {
        const term = CESTA_TERMS.find((t) => normTxt(o.product).includes(t))
        return term && Math.max(r.disc, r.savingPct) >= 3 ? { score: 30 + Math.max(r.disc, r.savingPct), term,
          badge: money(o.price), why: 'item útil para abastecer a casa nesta semana' } : null }
      case 'essenciais': {
        const term = CESTA_TERMS.find((t) => normTxt(o.product).includes(t))
        return term && (realPct >= 3 || r.disc >= 10) ? { score: 30 + Math.max(realPct, r.disc), term,
          badge: money(o.price), why: 'básico essencial em promoção' } : null }
      case 'surpresas': case 'garimpo': case 'escondidas': {
        const fresh = r.pubDaysAgo === null || r.pubDaysAgo >= 7
        const eco = Math.max(r.disc, r.savingPct, realPct)
        return fresh && eco >= 8 && opp.total >= 25 ? { score: eco + opp.total * 0.4,
          badge: `score ${opp.total}`, why: 'achado pouco óbvio, garimpado dos folhetos' } : null }
      case 'inesperados': return realPct >= 20 ? { score: realPct + 20, badge: `-${Math.round(realPct)}% real`,
        why: `${Math.round(realPct)}% abaixo da mediana histórica — inesperadamente barato` } : null
      case 'gigantes': return diff >= 20 ? { score: diff, badge: `-${money(diff)}`,
        why: `economia gigante de ${money(diff)} numa embalagem` } : null
      case 'curiosos': return o.price <= 5 && r.disc >= 15 ? { score: r.disc + (5 - o.price) * 4,
        badge: money(o.price), why: 'preço curioso de tão competitivo' } : null
      case 'premium': return o.brand && r.disc >= 20 ? { score: r.disc + 10, badge: `-${Math.round(r.disc)}%`,
        why: `${o.brand} com desconto forte para a marca` } : null
      case 'fimsemana': {
        if (!r.valid) return null
        const dow = new Date(r.valid + 'T12:00:00Z').getUTCDay()
        return (dow === 0 || dow === 6) && r.daysLeft <= 7 ? { score: 40 + r.disc * 0.4,
          badge: 'fim de semana', why: `válido até ${fmtDate(r.valid)}, pegando o fim de semana` } : null }
      case 'esquenta': {
        const m = Number(baseDate().slice(5, 7))
        const season = m === 12 ? 'Natal' : m === 11 ? 'Black Friday' : m === 5 ? 'Dia das Mães' : m === 8 ? 'Dia dos Pais' : m === 10 ? 'Dia das Crianças' : m === 1 ? 'liquidação de janeiro' : ''
        return season && r.disc >= 10 ? { score: r.disc + 15, badge: season,
          why: `promoção de ${season} conferida contra o histórico` } : null }
      default: return null
    }
  }
  function selectCriterion(pool, criterion, count) {
    const scored = pool.map((r) => ({ ...r, ...(scoreCriterion(r, criterion) || {}),
      eligible: Boolean(scoreCriterion(r, criterion)) })).filter((r) => r.eligible)
    // Cesta: um item por básico, o mais barato de cada termo.
    const ranked = []
    const rest = [...scored].sort((a, b) => b.score - a.score)
    const seenProduct = new Set(), seenTerm = new Set()
    while (rest.length && ranked.length < count) {
      let bestIdx = -1, bestVal = -Infinity
      rest.forEach((item, i) => {
        const pk = `${normTxt(item.o.product)}|${item.o.qty}${item.o.unit}`
        if (seenProduct.has(pk)) return
        if (criterion === 'cesta' && seenTerm.has(item.term)) return
        let v = item.score
        // diversidade flexível: penaliza, nunca força oferta ruim por cota
        v -= ranked.filter((x) => x.o.marketId === item.o.marketId).length * 6
        v -= ranked.filter((x) => x.category === item.category).length * 4
        // anti-repetição: produto publicado há <7 dias só volta com queda
        // de pelo menos 5% ou nova mínima histórica
        if (st.avoidRepeat && item.pubDaysAgo !== null && item.pubDaysAgo < 7) {
          const dropped = item.pubPrice && item.o.price <= item.pubPrice * 0.95
          const record = item.verdict.count >= 3 && item.verdict.label === 'Menor preço já visto'
          if (!dropped && !record) v -= 45
        }
        if (v > bestVal) { bestVal = v; bestIdx = i }
      })
      if (bestIdx < 0) break
      const [picked] = rest.splice(bestIdx, 1)
      seenProduct.add(`${normTxt(picked.o.product)}|${picked.o.qty}${picked.o.unit}`)
      if (picked.term) seenTerm.add(picked.term)
      ranked.push(picked)
    }
    return ranked
  }
  function applyFilters(pool) {
    return pool.filter((r) => {
      if (st.fMinDiscount && r.disc < st.fMinDiscount) return false
      const saving = Math.max(r.o.oldPrice > r.o.price ? r.o.oldPrice - r.o.price : 0, r.saving)
      if (st.fMinSaving && saving < st.fMinSaving) return false
      if (st.fCategory && r.category !== st.fCategory) return false
      if (st.fMarket && r.o.marketId !== st.fMarket) return false
      if (st.fMaxPrice && r.o.price > st.fMaxPrice) return false
      if (st.fValidityDays && !(r.valid && r.daysLeft <= st.fValidityDays)) return false
      if (st.fBrand && !normTxt(r.o.brand).includes(normTxt(st.fBrand))) return false
      if (st.fHistory === 'minima' && !(r.verdict.count >= 3 && r.verdict.label === 'Menor preço já visto')) return false
      if (st.fHistory === 'abaixo' && !(r.verdict.count >= 3 && r.o.price < r.verdict.median)) return false
      if (st.fHistory === 'queda' && !(r.verdict.count >= 3 && r.verdict.median > r.o.price * 1.03)) return false
      if (st.fHistory === 'concorrencia' && !r.isBest) return false
      return true
    })
  }
  // Seleção combinada dos checkboxes: item elegível em qualquer critério
  // marcado soma pontos pela posição em cada um (percentil), então
  // combinar editorias não distorce pela escala de cada critério.
  function selectCombined(pool, criteria, count) {
    const byId = new Map()
    for (const criterion of criteria) {
      const items = selectCriterion(pool, criterion, Math.max(count * 3, 30))
      items.forEach((item, i) => {
        const pts = items.length > 1 ? (1 - i / items.length) * 100 : 100
        const cur = byId.get(item.o.id)
        if (!cur) byId.set(item.o.id, { ...item, score: pts, matched: [criterion] })
        else { cur.score += pts; cur.matched.push(criterion)
          if (pts > 60 && criterion !== criteria[0]) { /* mantém badge do 1º critério */ } }
      })
    }
    const ranked = [...byId.values()].sort((a, b) => b.score - a.score)
    // diversidade + anti-repetição na montagem final
    const out = [], seenProduct = new Set()
    const rest = [...ranked]
    while (rest.length && out.length < count) {
      let bestIdx = -1, bestVal = -Infinity
      rest.forEach((item, i) => {
        const pk = `${normTxt(item.o.product)}|${item.o.qty}${item.o.unit}`
        if (seenProduct.has(pk)) return
        let v = item.score
        v -= out.filter((x) => x.o.marketId === item.o.marketId).length * 6
        v -= out.filter((x) => x.category === item.category).length * 4
        if (st.avoidRepeat && item.pubDaysAgo !== null && item.pubDaysAgo < 7) {
          const dropped = item.pubPrice && item.o.price <= item.pubPrice * 0.95
          const record = item.verdict.count >= 3 && item.verdict.label === 'Menor preço já visto'
          if (!dropped && !record) v -= 45
        }
        if (v > bestVal) { bestVal = v; bestIdx = i }
      })
      if (bestIdx < 0) break
      const [picked] = rest.splice(bestIdx, 1)
      seenProduct.add(`${normTxt(picked.o.product)}|${picked.o.qty}${picked.o.unit}`)
      out.push(picked)
    }
    return sortItems(out)
  }
  function sortItems(items) {
    const by = {
      desconto: (a, b) => b.disc - a.disc,
      economia: (a, b) => Math.max(b.o.oldPrice - b.o.price, b.saving) - Math.max(a.o.oldPrice - a.o.price, a.saving),
      preco: (a, b) => a.o.price - b.o.price,
      unidade: (a, b) => a.unitBase.value - b.unitBase.value,
      vantagem: (a, b) => b.savingPct - a.savingPct,
      validade: (a, b) => a.daysLeft - b.daysLeft,
      score: (a, b) => opportunityScore(b).total - opportunityScore(a).total,
    }[st.sortBy]
    return by ? [...items].sort(by) : items
  }
  const activeCriteria = () => st.criteria.filter((c) => c !== 'automatico')
  // Automático: escolhe a modalidade com mais oportunidades reais e
  // variadas hoje, evitando repetir a de ontem e o desconto puro.
  function resolveCriterion(pool) {
    const active = activeCriteria()
    if (active.length) return active[0]
    if (st.topCriterion !== 'automatico' && !st.criteria.length) return st.topCriterion
    let last = null
    try { last = JSON.parse(localStorage.getItem('pricelens-studio-last-criterion') || 'null') } catch { /* ok */ }
    let best = 'desconto', bestVal = -Infinity
    for (const criterion of Object.keys(TOP_CRITERIA)) {
      if (criterion === 'automatico') continue
      const items = selectCriterion(pool, criterion, st.topCount)
      if (items.length < Math.min(5, st.topCount)) continue
      const markets = new Set(items.flatMap((r) => [r.o.marketId, ...(r.rivals || []).map((x) => x.marketId)])).size
    const maxDiscItem = items.reduce((a, r) => ((r.disc || 0) > (a?.disc || 0) ? r : a), null)
      const cats = new Set(items.map((r) => r.category)).size
      const avgDisc = items.reduce((a, r) => a + Math.min(r.disc, 45), 0) / items.length
      let v = items.length * 10 + markets * 4 + cats * 3 + avgDisc * 0.6
      if (criterion === 'desconto') v -= 12 // variedade: desconto puro é o plano B
      if (last && last.criterion === criterion && Date.now() - last.at < 36 * 3600e3) v -= 30
      if (v > bestVal) { bestVal = v; best = criterion }
    }
    return best
  }
  function top14Items() {
    let pool = applyFilters(topPool())
    // Tema/foco: se o tema aponta uma categoria (ou termos de produto) com
    // itens reais suficientes, o Top foca nela; senão o tema só orienta o
    // título — nunca força oferta ruim nem inventa item do tema.
    const cat = themeCategory()
    if (cat && !st.fCategory) {
      const focused = pool.filter((r) => r.category === cat)
      if (focused.length >= 3) pool = focused
    } else if (st.focusTheme.trim() && !cat) {
      const terms = normTxt(st.focusTheme).split(/[^a-z0-9]+/).filter((t) => t.length > 3)
      const focused = pool.filter((r) => terms.some((t) => normTxt(r.o.product).includes(t)))
      if (focused.length >= 3) pool = focused
    }
    const criterion = resolveCriterion(pool)
    st.resolvedCriterion = criterion
    const active = activeCriteria()
    const items = active.length > 1
      ? selectCombined(pool, active, st.topCount)
      : sortItems(selectCriterion(pool, criterion, st.topCount))
    return normalizeItems(items).map((r) => ({ ...r, opp: opportunityScore(r) }))
  }
  const criterionMeta = () => TOP_CRITERIA[st.resolvedCriterion || 'desconto'] || TOP_CRITERIA.desconto
  // Observação do histórico (Jackson, 23/12): resumida, sem perda de
  // informação, integrada a TODOS os prompts/legendas gerados daqui pra
  // frente. Não altera prompts/artes já gerados.
  const HISTORY_NOTE = 'Histórico completo no site: preços de todos os produtos desde jan/2026, com varredura diária — economia de verdade pro bolso de São Gotardo.'
  // CTA padrão (Jackson, 23/12): Instagram + site + reporte de divergência.
  // UTM padronizada (GA4, 23/12/2026): link direto do site na legenda
  // com utm_source/medium/campaign por tema+data, para medir de qual
  // post veio cada visita/cadastro. A arte mantém o tinyurl curto.
  const utmLink = (campaign) =>
    `pricelens-ai-blue.vercel.app/?utm_source=instagram&utm_medium=organic&utm_campaign=${campaign}`
  const campaignSlug = (parts, date) =>
    [...parts, date].join('-').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)
  const ctaLines = (campaign) => [
    '👉 Siga @pricelens.ai pra não perder as próximas ofertas, salve este post e compartilhe com quem ama economizar!',
    `🔎 Confira a comparação completa no site: ${utmLink(campaign)} (ou pelo link na bio do @pricelens.ai)`,
    `⚠️ Achou algum preço ou oferta divergente do folheto? Reporte direto no site: ${utmLink(campaign)} — a gente confere e corrige. 💛`,
  ]
  const CTA_LINES = ctaLines(campaignSlug([st.themeSel || 'ofertas'], baseDate()))
  function top14Caption(items, opts = {}) {
    // Carrossel paginado: a legenda declara o post inteiro e agrupa a
    // lista por slide, para nunca citar como se estivesse na capa um
    // item que só aparece deslizando (correção de Jackson em 23/12).
    const paginated = !opts.queueSlide && st.format === 'carrossel' &&
      (carouselPlan(items.length).length > 1 || packageExtras() > 0)
    const meta = criterionMeta()
    const lineOf = (r, i) =>
      `${i + 1}. ${r.o.product} ${qtyText(r)} — ${money(r.o.price)} no ${marketName(r.o.marketId)}${r.valid ? ` (até ${fmtDate(r.valid)})` : ''}${r.condition ? ` · 🏷️ ${r.condition}` : r.why ? ` · ${r.why}` : ''}${rivalLine(r) ? ` · ⚔️ comparativo: ${rivalLine(r)}` : ''}`
    const plan = carouselPlan(items.length)
    const pkgTotal = plan.length + packageExtras()
    const lines = paginated
      ? [
          ...(st.coverSlide ? [`🎠 Slide 1/${pkgTotal} (capa inicial com ${MASCOT_NAME[coverMascotOf()]}) — apresentação da edição, sem ofertas; deslize para ver.`, ''] : []),
          ...plan.flatMap((p, si) => [
            `🎠 Slide ${si + 1 + packageOffset()}/${pkgTotal} — itens ${p.start + 1} a ${p.end} de ${items.length}:`,
            ...items.slice(p.start, p.end).map((r, i) => lineOf(r, p.start + i)), '']),
          ...(st.ctaSlide ? [`🎠 Slide ${pkgTotal}/${pkgTotal} (final com ${MASCOT_NAME[ctaMascotOf()]}) — curta, comenta, compartilha e salva para quando precisar; confira o comparativo e o folheto original no site.`] : []),
        ]
      : items.map(lineOf)
    const parts = [
      `🔎 ${st.customTitle.trim() || suggestPreviewTitle(items)} — São Gotardo, ${fmtDate(baseDate())} às ${artTime()}!`,
      '',
      `${effectiveSubtitle(items, st.customSubtitle.trim() || `${st.themeSel} conferido mercado a mercado em São Gotardo`)}. O ${mascotName()} conferiu os folhetos e separou o que realmente ajuda você a economizar; a validade de cada item está no card e na lista. 🛒💛`,
      ...(paginated ? ['', `🎠 São ${items.length} ofertas no post inteiro em ${pkgTotal} slides${st.coverSlide ? ', começando pela capa de apresentação' : ''}: as ofertas vêm distribuídas nas páginas (${carouselPlan(items.length).map((p) => p.end - p.start).join('/')}), na lista abaixo${st.ctaSlide ? ', e o último slide é o convite para salvar e conferir no site' : ''}.`] : []),
      '', ...lines, '',
    ]
    // Comparativo/soma só sobre itens exibidos com comparativo válido,
    // declarando quantos são (nada de soma prometida com 1 item só).
    const cmp = comparisonSummary(items)
    if (cmp.count) {
      parts.push(`⚔️ Comparativo de verdade: em ${cmp.count} de ${items.length} itens exibidos mostramos o 1º menor preço contra o 2º menor preço de outro mercado vigente, mesmo produto + quantidade, com os dois mercados nomeados na lista acima${selectionCriterion() === 'economia' ? (cmp.count === 1 ? `; nesse item a diferença é de ${money(cmp.sum)} (1 un.)` : `; nesses ${cmp.count} itens a diferença soma ${money(cmp.sum)} (1 un. de cada)`) : ''}. Quem ganha é o seu bolso.`, '')
    } else if (selectionCriterion() === 'economia' && items.length) {
      parts.push('⚔️ Nenhum item exibido tem comparativo válido acima do piso (R$ 0,50 e 2% contra o 2º menor preço), então nenhuma economia comparativa é prometida aqui.', '')
    }
    parts.push(
      `Isso é só um recorte: ${HISTORY_NOTE} 👇`,
      '',
      ...ctaLines(campaignSlug([st.themeSel || 'ofertas', st.mascot], baseDate())),
      '',
      'O PriceLens.AI ainda está em fase BETA: se ele te ajuda a economizar, apoie o projeto pelo link da bio e ajude a manter no ar. 💛',
      '',
      captionHashtags({ themes: [st.themeSel, st.focusTheme].filter(Boolean), criterion: selectionCriterion(), mascot: st.mascot, date: baseDate() }))
    return parts.join('\n')
  }


  // ---------- seleção da arte (checkbox por item) ----------
  // Candidatos = ofertas vigentes da categoria temática, ordenadas por
  // oportunidade real. Só entra na arte quem estiver marcado.
  // Pool único de vigentes deduplicado por equivalente (o mais barato),
  // ordenado por oportunidade. Lista, filtro, seleção automática da
  // fila/preset, prévia, prompt e legenda nascem daqui.
  function poolRows() {
    const seen = new Set(), out = []
    for (const r of topPool().map((x) => normalizeHighlight({ ...x, opp: opportunityScore(x) }))
      .sort((a, b) => (b.opp.total + Math.min(b.disc, 50)) - (a.opp.total + Math.min(a.disc, 50)))) {
      const k = productKeyOf(r.o)
      if (seen.has(k)) continue
      seen.add(k)
      const scored = criterionBadgeWhy(r)
      out.push({ ...r, badge: scored.badge || '', why: scored.why || '' })
    }
    return out
  }
  let _poolCache = { key: '', rows: null }
  function cachedPool() {
    const offers = ctx.getOffers()
    let h = offers.length
    // Produto/marca/quantidade/alerta entram no hash: correção pela
    // auditoria (ex.: 1kg -> 400g) precisa derrubar o pool em cache,
    // senão lista/comparativo/arte seguem com a chave antiga.
    for (const o of offers) {
      const sig = `${o.id}|${o.product}|${o.brand || ''}|${o.qty}${o.unit}|${o.alert || ''}|${o.condition || ''}`
      for (let i = 0; i < sig.length; i++) h = (h * 31 + sig.charCodeAt(i)) >>> 0
      h = (h * 31 + Math.round((o.price || 0) * 100) + String(o.validUntil || '').length) >>> 0
    }
    const key = `${h}|${baseDate()}|${selectionCriterion()}|`
    if (_poolCache.key !== key) _poolCache = { key, rows: poolRows() }
    return _poolCache.rows
  }
  const isNewOffer = (r) => Boolean(r.o.createdAt &&
    Date.now() - Date.parse(r.o.createdAt) < 72 * 3600e3)
  // Candidatos da seleção AUTOMÁTICA: categoria única da arte, elegíveis
  // no critério escolhido, sem trava de auditoria, ordenados pelo
  // critério e sem repetir produto já usado em outro slide da fila.
  // Pool do tema (categoria principal ou etiqueta de ocasião),
  // vigente, sem trava e sem quarentena.
  const themePool = (theme = st.themeSel) => cachedPool().filter((r) =>
    themeMatch(r, theme) && (!st.onlyNew || isNewOffer(r)))
  function candidates(excludeKeys = null, count = 999, theme = st.themeSel) {
    return cascadeSelect(themePool(theme), count, excludeKeys).items
  }
  // Prévia da cascata de um slide: pool por degrau, quantos entram e
  // quantos faltam para a quantidade pedida, antes de gerar.
  function cascadePreview(theme, count, excludeKeys = null) {
    return cascadeSelect(themePool(theme), count, excludeKeys)
  }
  // Contagem por categoria temática sobre o pool vigente deduplicado,
  // para o filtro principal mostrar quantas ofertas cada categoria tem.
  function categoryCounts(pool) {
    const counts = {}
    for (const c of [...THEME_CATEGORIES, QUARANTINE]) counts[c] = 0
    for (const r of pool) {
      counts[r.category] = (counts[r.category] || 0) + 1
      for (const t of r.occasions || []) counts[t]++
    }
    return counts
  }
  const activeListCat = () => st.listCat === null ? st.themeSel : st.listCat
  // Lista filtrada para exibição: categoria (principal) + texto +
  // mercado + novas 72h, ordenável. Não altera a seleção.
  function listRows(pool) {
    const cat = activeListCat()
    const text = normTxt(st.listText).trim()
    let rows = pool.filter((r) =>
      (!cat || themeMatch(r, cat)) &&
      (!st.onlyNew || isNewOffer(r)) &&
      (!st.listMarket || r.o.marketId === st.listMarket) &&
      (!text || normTxt(`${r.o.product} ${r.o.brand || ''}`).includes(text)))
    const savingOf = (r) => Math.max(r.saving || 0,
      r.o.oldPrice > r.o.price ? r.o.oldPrice - r.o.price : 0)
    if (st.listSort === 'criterio') rows = sortByCriterion(rows)
    else if (st.listSort === 'economia') rows = [...rows].sort((a, b) => savingOf(b) - savingOf(a))
    else if (st.listSort === 'desconto') rows = [...rows].sort((a, b) => b.disc - a.disc)
    else if (st.listSort === 'preco') rows = [...rows].sort((a, b) => a.o.price - b.o.price)
    else if (st.listSort === 'validade') rows = [...rows].sort((a, b) =>
      String(a.valid || '9999').localeCompare(String(b.valid || '9999')))
    return rows
  }
  const selectedItems = (cands) => {
    const manual = st.selectedIds !== null
    const ids = manual
      ? new Set(st.selectedIds) : new Set(cands.slice(0, st.totalOffers).map((r) => r.o.id))
    // Resolve pelo pool inteiro: item marcado continua na arte mesmo
    // quando o filtro da lista o esconde (filtrar não desmarca). Oferta
    // travada na auditoria não está no pool e nunca entra aqui.
    const byId = new Map(cachedPool().map((r) => [r.o.id, r]))
    const rows = [...ids].map((id) => {
      if (byId.has(id)) return byId.get(id)
      if (!manual) return null
      // Manual explícito fora do pool deduplicado (ex.: mesmo produto
      // em outro mercado): resolve da base, mas travada/vencida nunca.
      const o = ctx.getOffers().find((x) => x.id === id)
      if (!o || isLocked(o) || !isValid(o)) return null
      const [row] = enrichRows([basicRow(o)])
      const scored = criterionBadgeWhy(row)
      return { ...row, badge: scored.badge, why: scored.why }
    }).filter(Boolean)
    // Manual explícito respeita os checkboxes e rotula o degrau de
    // cada item; automático já nasce ordenado pela cascata.
    const normalized = normalizeItems(rows, { allowRepeat: manual })
      .map((r) => {
        const tier = r.cascadeTier || bestTierOf(r)
        const scored = tierBadgeWhy(r, tier)
        return { ...r, cascadeTier: tier,
          badge: scored.badge || r.badge || '', why: scored.why || r.why || '' }
      })
    return manual ? normalized : normalized.slice(0, st.totalOffers)
  }
  // Ofertas travadas que estavam na seleção manual (ex.: rascunho
  // aberto): aviso claro na tela e fora de prompt/arte até limpar.
  const lockedManualOffers = () => {
    if (st.selectedIds === null) return []
    const byId = new Map(ctx.getOffers().map((o) => [o.id, o]))
    return st.selectedIds.map((id) => byId.get(id)).filter((o) => o && isLocked(o))
  }
  const ART_COUNTS = [3, 5, 10, 14] // atalhos; a quantidade é livre
  const clampArtCount = (n) => { const v = Number(n); return Math.min(10, Math.max(1, Number.isFinite(v) ? Math.round(v) : 10)) }
  // Pacote do carrossel: capa inicial e CTA final opcionais entram na
  // numeração X/N; sem eles, o comportamento é o de antes.
  const packageExtras = () => (st.coverSlide ? 1 : 0) + (st.ctaSlide ? 1 : 0)
  const packageOffset = () => (st.coverSlide ? 1 : 0)
  const validMascot = (m, fallback = 'lupi') =>
    (['lupi', 'faro', 'olivia'].includes(m) ? m : fallback)
  const coverMascotOf = () => validMascot(st.coverMascot, 'lupi')
  const coverThemeSuggestion = () => {
    const cats = [...new Set((st.queue || []).map((q) => q.theme).filter(Boolean))]
    const list = cats.length ? cats : [st.themeSel].filter(Boolean)
    return list.length > 1 ? list.join(' + ') : (list[0] || 'Ofertas do dia')
  }
  const ctaMascotOf = () => validMascot(st.ctaMascot, 'olivia')
  // Nome base ordenável e plano do slide no ZIP (sem subpastas):
  // 01-capa-lupi, 02-natal-lupi, 05-cta-olivia...
  const slideBaseName = (index, kind, mascot, theme = '') =>
    `${String(index + 1).padStart(2, '0')}-${kind}${theme ? `-${slugify(theme)}` : ''}-${validMascot(mascot)}`
  const artItems = (items) => items.slice(0, st.totalOffers)
  const postItems = (items) => st.format === 'carrossel' ? orderedItems(items) : artItems(orderedItems(items))
  // Comparativo equivalente: mesmo produto+quantidade (grupo já validado)
  // em outro mercado vigente e sem condição/alerta. Sem match, oculta.
  const rivalBest = (r) => (r.rivals && r.rivals.length ? r.rivals[0] : null)
  const shortMarket = (id) => marketName(id).replace(/^Supermercado\s+/i, '')
    .replace(/^Super\s+/i, 'Super ').trim()

  // ---------- "Sugerir texto" combinatório e contextual ----------
  // Pedido de Jackson (23/12): título/subtítulo/rodapé muito fixos.
  // Gerador local combinatório: tema, mascote (voz própria), dia da
  // semana, quantidade REAL, total/economia reais, urgência real,
  // rivalidade e sazonalidade. Easter egg ocasional de mascote/slogan.
  // Nunca inventa número, preço, validade ou promessa: todo número
  // exibido vem da seleção vigente; sem dado, a frase não usa número.
  const MASCOT_VOICE = {
    lupi: { name: 'Lupi', tag: 'o anfitrião de lupa acesa',
      hooks: ['Nenhum preço escapa', 'O mercado inteiro numa lupa só', 'Seu bolso enxerga mais longe'],
      eggs: ['O Lupi jurou que só ia olhar… e achou desconto', 'Etiqueta laranja na cabeça, economia na sacola'] },
    faro: { name: 'Faro', tag: 'farejando oferta boa',
      hooks: ['Farejamos o menor preço', 'Faro fino pra preço baixo', 'Cheirinho de economia no ar'],
      eggs: ['O Faro farejou, a sacola agradeceu', 'Se tem desconto escondido, o Faro acha'] },
    olivia: { name: 'Olívia', tag: 'a analista de olho vivo',
      hooks: ['Olho vivo no seu bolso', 'Oferta falsa aqui não passa', 'Preço alto? Aqui não'],
      eggs: ['A Olívia conferiu duas vezes pra você conferir uma', 'Veredito da Olívia: economia de verdade'] },
  }
  function suggestContext(items) {
    const n = items.length
    const total = items.reduce((a, r) => a + (r.o.price || 0), 0)
    // Soma só de comparativo válido dos itens exibidos (piso aplicado).
    const saving = comparisonSummary(items).sum
    const maxDisc = items.reduce((a, r) => Math.max(a, r.disc || 0), 0)
    const expiring = items.filter((r) => r.valid && r.valid === baseDate()).length
    const markets = new Set(items.flatMap((r) => [r.o.marketId, ...(r.rivals || []).map((x) => x.marketId)])).size
    const maxDiscItem = items.reduce((a, r) => ((r.disc || 0) > (a?.disc || 0) ? r : a), null)
    const rivals = comparisonSummary(items).count
    const plan = dayPlan()
    const month = Number(baseDate().slice(5, 7))
    const day = Number(baseDate().slice(8, 10))
    const seasonal = /natal/i.test(st.themeSel) || (month === 12 && day <= 25) ? 'Natal'
      : /ano novo/i.test(st.themeSel) || (month === 12 && day > 25) || (month === 1 && day <= 2) ? 'Ano Novo'
      : /p[aá]scoa/i.test(st.themeSel) ? 'Páscoa'
      : /junina/i.test(st.themeSel) || month === 6 ? 'Festa Junina'
      : /black friday/i.test(st.themeSel) || month === 11 ? 'Black Friday' : ''
    return { n, total, saving, maxDisc, maxDiscItem, expiring, markets, rivals,
      weekday: plan.weekday, seasonal, voice: MASCOT_VOICE[st.mascot] || MASCOT_VOICE.lupi,
      cat: st.themeSel, CAT: st.themeSel.toUpperCase() }
  }
  const uniq = (arr) => [...new Set(arr.filter(Boolean))]
  function titleOptions(items) {
    const c = suggestContext(items)
    const info = criterionInfo()
    const OF = c.n === 1 ? 'OFERTA' : 'OFERTAS'
    const AC = c.n === 1 ? 'ACHADO' : 'ACHADOS'
    const PR = c.n === 1 ? 'PREÇO' : 'PREÇOS'
    // Título coerente com quantidade, categoria única e critério reais:
    // toda opção traz a categoria e o número de itens exibidos.
    return uniq([
      `${c.CAT}: ${c.n} ${OF} · ${info.title}`,
      `TOP ${c.n} · ${c.CAT} EM SÃO GOTARDO`,
      `${c.n} ${AC} DE ${c.CAT} HOJE`,
      `${c.CAT} SEM SUSTO: ${c.n} ${PR} QUE VALEM`,
      `${c.n} ${PR} DE ${c.CAT} QUE O ${c.voice.name.toUpperCase()} APROVOU`,
      `ECONOMIA DE VERDADE: ${c.n} ${OF} DE ${c.CAT}`,
      c.seasonal && normTxt(c.cat) === normTxt(c.seasonal)
        ? `${c.seasonal.toUpperCase()} SEM PAGAR CARO: ${c.n} ${OF} DE ${c.CAT}` : '',
      selectionCriterion() === 'desconto' && c.maxDisc >= 10
        ? `${c.CAT}: ${c.n} ${OF}, ATÉ -${Math.round(c.maxDisc)}% ANUNCIADO` : '',
      c.expiring ? `${c.CAT}: ${c.n} ${OF}, ${c.expiring} VENCEM HOJE` : '',
      selectionCriterion() === 'economia' && c.rivals
        ? `${c.CAT}: ${c.n} ${OF}, ${c.rivals} COM COMPARATIVO` : '',
      `${c.voice.name.toUpperCase()} CONFERIU: ${c.n} ${OF} DE ${c.CAT}`,
    ]).filter((t) => t.length <= 62)
  }
  function subtitleOptions(items) {
    const c = suggestContext(items)
    // Primeira opção é a declaração do critério com a conta dos itens
    // exibidos; as demais também declaram o critério ao virar arte
    // (effectiveSubtitle), então nenhuma promete soma que não existe.
    return uniq([
      criterionDeclaration(items),
      `${c.cat} conferido nos folhetos de São Gotardo, validade no card`,
      'Preço conferido mercado a mercado, com validade no card',
      `${c.voice.name}, ${c.voice.tag}, separou só o que vale a pena`,
      c.expiring ? `${c.expiring} de ${c.n} ofertas vencem hoje (${fmtDate(baseDate())}): confira a validade no card` : '',
      c.total > 0 ? `1 un. de cada um dos ${c.n} itens exibidos soma ${money(c.total)} (mercados podem diferir)` : '',
      'Oferta boa é oferta com validade, mercado e preço claros',
    ]).filter((t) => t.length <= 160)
  }
  function footerOptions() {
    const c = suggestContext([])
    const calls = [
      'Apoie o projeto no link da bio e ajude a manter no ar',
      'Curtiu? Apoie pelo link da bio e fortalece o PriceLens.AI',
      'Seu apoio mantém a lupa acesa: link na bio',
      'Ajude a manter no ar pelo link da bio, qualquer valor conta',
      `${c.voice.name} agradece: apoie pelo link da bio`,
      'Compartilha com quem ama economizar e apoie no link da bio',
    ]
    // Rodapé completo nunca perde beta, tinyurl nem a nota do histórico.
    const out = []
    calls.forEach((call) => out.push(
      `Sistema em fase BETA • ${call}\n@pricelens.ai • tinyurl.com/pricelens-ai\n${HISTORY_NOTE}\nConteúdo assistido por IA: imagens ilustrativas. Preços dos folhetos vigentes, confira a validade no site.`))
    return uniq(out)
  }
  function suggest(field, items, current = '') {
    const normCmp = (v) => String(v || '').trim().toLowerCase()
    const options = field === 'title' ? titleOptions(items)
      : field === 'subtitle' ? subtitleOptions(items)
      : field === 'footer' ? footerOptions()
      : field === 'date' ? [todayISO(), addDays(1), addDays(2)]
      : field === 'time' ? ['07:00', '12:00', '18:00',
          new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo',
            hour: '2-digit', minute: '2-digit' }).format(new Date())]
      : ['']
    // Passo coprimo com o tamanho da lista: gira sem repetir em
    // sequência e sem cair sempre nas mesmas combinações.
    const start = st.suggestIdx[field] || 0
    const stride = options.length > 7 ? 7 : 1
    for (let k = 0; k < options.length; k++) {
      const cand = options[(start + k * stride) % options.length]
      if (normCmp(cand) !== normCmp(current)) {
        st.suggestIdx[field] = (start + (k + 1) * stride) % Math.max(1, options.length * stride)
        return cand
      }
    }
    st.suggestIdx[field] = start + stride
    return options[start % options.length] || ''
  }
  // Conjunto completo de uma vez (título+subtítulo+rodapé combinando
  // pelo mesmo contexto), sem repetir o conjunto anterior.
  function suggestSet(items, current = {}) {
    return {
      title: suggest('title', items, current.title),
      subtitle: suggest('subtitle', items, current.subtitle),
      footer: suggest('footer', items, current.footer),
    }
  }

  // Plano do carrossel de UMA seleção: cada slide de ofertas leva a
  // quantidade livre escolhida por Jackson (1 a 10), numeração contínua.
  // Capa inicial e CTA final opcionais entram por fora deste plano, na
  // numeração do pacote. Separado do post único em grade para o prompt
  // nunca pedir 10 cards e capa de 3 ao mesmo tempo.
  const FOOTER_SHORT = '@pricelens.ai • tinyurl.com/pricelens-ai'
  // Distribuição declarada: total de ofertas entre páginas de
  // ofertas definíveis (10 em 3 páginas = 4/3/3). Página nunca passa
  // de 10 cards; se o total exigir, o número de páginas sobe sozinho
  // e a prévia mostra a conta antes de gerar.
  const clampPages = (n) => Math.min(10, Math.max(1,
    Math.round(Number(n) || 1)))
  function carouselPlan(n) {
    if (!n) return [{ start: 0, end: 0, role: 'cover' }]
    const pages = Math.max(clampPages(st.offerPages), Math.ceil(n / 10))
    const sizes = distributeOffers(n, pages).filter((x) => x > 0)
    const plan = []
    let start = 0
    sizes.forEach((size, i) => {
      plan.push({ start, end: start + size,
        role: i === 0 ? 'cover' : 'middle' })
      start += size
    })
    if (plan.length > 1 && !st.ctaSlide) plan[plan.length - 1].role = 'last'
    return plan
  }

  // Prompt curto estruturado (arte/Midjourney), do estado ativo da tela.
  // No modo carrossel ele descreve SÓ a capa (quantidade escolhida); os demais itens
  // ficam reservados para as páginas seguintes do prompt detalhado.
  function buildShortPrompt(items) {
    const title = st.customTitle.trim() || suggestPreviewTitle(items)
    const carousel = st.format === 'carrossel'
    const plan = carouselPlan(items.length)
    const pkgTotal = plan.length + packageExtras()
    const drawn = carousel && st.coverSlide ? [] : carousel ? items.slice(0, plan[0].end) : items
    const offers = drawn.map((r, i) => {
      const rival = rivalBest(r)
      return `${i + 1}. ${r.o.product} ${qtyText(r)} — ${money(r.o.price)} at ${shortMarket(r.o.marketId)}` +
        (r.valid ? `, validity glued to highlighted market: valid until ${fmtDate(r.valid)}` : ', validity not specified in flyer, glued to highlighted market') +
        (r.condition ? `, mandatory short badge next to price verbatim: '${isClubCondition(r.o) ? '🏷️ só no clube' : r.condition}'` : '') +
        (rival ? ` (separate labeled comparison at card bottom, SECOND lowest price only, no saving percentage: ${rivalLine(r, true)})` : '')
    }).join('; ')
    const reserved = carousel && !st.coverSlide && items.length > drawn.length
      ? ` Items ${drawn.length + 1}-${items.length} are RESERVED for the following slides, do NOT draw them on this cover; the headline count refers to the whole post, so keep the swipe hint visible.` : ''
    const subtitle = effectiveSubtitle(items, st.customSubtitle.trim() || subtitleOptions(items)[0] || '')
    const adj = effectiveAdjustments()
    // Rodapé conforme o slide: capa/intermediária curto; post único e
    // último slide completo (beta + tinyurl + histórico + IA).
    const fullFooter = !carousel || (plan.length === 1 && !st.coverSlide && !st.ctaSlide)
    return `Dark charcoal, gold and orange promotional Instagram flyer for PriceLens.AI in Sao Gotardo MG, ` +
      `locked PriceLens.AI logo copied exactly from the approved reference, never redraw its icon or letters, 3D mascot ${(MASCOT_NAME[st.mascot] || 'Lupi').toUpperCase()} identical to the attached official character sheet front view (${MASCOT_IDENTITY[st.mascot] || MASCOT_IDENTITY.lupi}), never a generic robot, whole with zero cropping, ` +
      `${carousel && st.coverSlide ? `CAROUSEL INTRO COVER slide 1/${pkgTotal} with NO offer cards and NO prices: giant golden headline, mascot whole and large, invitation in Portuguese 'Confira as ofertas no site e deslize para ver', small '1/${pkgTotal}' indicator and 'deslize →' hint, no fake pagination dots` : carousel ? `CAROUSEL slide ${1 + packageOffset()}/${pkgTotal} with EXACTLY ${drawn.length} full-width horizontal cards stacked under the header, small '${1 + packageOffset()}/${pkgTotal}' indicator${pkgTotal > 1 + packageOffset() ? ` and 'deslize →' hint` : ''} in a discreet corner, no fake pagination dots` : `${st.layout === 'pilha' ? 'STACK' : 'GRID'} layout with exactly ${items.length} cards`}, theme ${st.themeSel}, headline '${title}', ` +
      `subtitle band verbatim in Portuguese '${subtitle} • atualizado em ${fmtDate(baseDate())} às ${artTime()}', date/time '${fmtDate(baseDate())} ${artTime()}', one identical card anatomy on every card: medal/number at the top left never overlapping the image, generic product image with NO readable packaging or brand text on the left with a small 'IA' badge at its top right corner, product name, brand-quantity, highlighted market + validity glued together, struck-through 'De:' price when one exists, large current price, orange discount badge always at the card top right corner, no empty gap in the middle of any card, generous padding so no text touches borders or other text, comparison between the TWO LOWEST prices of the same product+quantity ONLY as a small labeled 'Comparativo (2º menor preço):' line at the card bottom on its own row, never duplicated by a reason line and with no saving percentage, NO pill/badge repeating a rival market or price, NO floating 'conteúdo assistido por IA' pill, NO 'Oferta ativa' or 'Oferta válida' status text anywhere, and NO exclusivity label beyond the mandatory condition verbatim on each card (when the condition states a group/club price, that exact condition text MUST appear next to the price), ` +
      (fullFooter
        ? `full footer on the dark band, verbatim Portuguese lines: 'Sistema em fase BETA • Apoie o projeto no link da bio e ajude a manter no ar', '@pricelens.ai • tinyurl.com/pricelens-ai', '${HISTORY_NOTE}', 'Conteúdo assistido por IA: imagens ilustrativas.', `
        : `short footer on the dark band with exactly this Portuguese line, always present and readable: '${FOOTER_SHORT}', `) +
      `${st.customRef?.dataUrl ? 'diagramming inspired by the attached new layout reference, keeping PriceLens.AI logo, mascot and graphite/gold/orange palette, ' : ''}art type '${artTypeLabel()}', card order criterion '${orderLabel()}' (keep the exact item order listed), high legibility, no watermark clutter. ${HONESTY_CLAUSE} All artwork text in Portuguese verbatim.${adj.text ? ` Owner custom adjustments, optimized and mandatory ONLY within the locked data/identity guardrails (never change prices, quantities, validity, condition, market, logo, mascot, palette, card count/order or footer; if an adjustment conflicts, the locked rule wins): ${adj.text.replace(/\n/g, ' ')}` : ''}${reserved} Exact offers to draw (never invent prices): ${offers || 'none selected'} --ar 4:5`
  }
  const suggestPreviewTitle = (items) => titleOptions(items)[0] || `${st.themeSel.toUpperCase()}: ${items.length} OFERTAS`

  // ---------- prompt pronto para o Gemini (fluxo principal do Top) ----------
  // Jackson gera a arte no Gemini a partir da imagem de referência aprovada;
  // aqui o sistema monta o prompt completo com os dados reais do Top
  // selecionado. O Estúdio NÃO gera imagem: só o prompt (decisão de Jackson
  // em 2026-12-19 — a arte é gerada no Gemini a partir da referência).
  const MASCOT_DESC = {
    lupi: 'Lupi, the PriceLens.AI magnifying-glass mascot (yellow rim, smiling black face, orange discount tag worn as a hat), waving and giving a thumbs up',
    faro: 'Faro, the PriceLens.AI fox mascot (round yellow magnifying-glass glasses, black shopping bag with an orange discount tag), sniffing out deals and celebrating',
    olivia: 'Olivia, the PriceLens.AI owl mascot, the analyst (orange bows, navy-blue lace dress, small crossbody bag, yellow magnifying glass on one wing and orange discount tag), sharp-eyed',
  }
  // Identidade travada (21/12): o Gemini alterou a Olívia com capelo de
  // formatura que não é dela. O prompt agora trava os traços oficiais e
  // proíbe acessório/roupa novos, e manda usar a folha turnaround oficial
  // anexada como segunda referência, na vista de frente.
  const MASCOT_NAME = { lupi: 'Lupi', faro: 'Faro', olivia: 'Olívia' }
  const MASCOT_IDENTITY = {
    lupi: 'Lupi IS a magnifying glass character, NOT a robot: one big round yellow magnifying-glass rim as the head/body, round smiling black face inside the lens, tilted orange discount tag worn as a hat, tiny black arms, small yellow feet and the magnifying-glass handle as a short tail/leg. FORBIDDEN: robot or android body, metallic/plastic armor, antenna, visor screen face, holding a scanner or any tool, name plate/plaque with the word LUPI, glasses, any hat other than the tag, clothes, hair or any new accessory',
    faro: 'orange fox with cream belly and muzzle, round yellow magnifying-glass glasses, black shopping bag with orange discount tag. FORBIDDEN: hat, clothes, glasses of another color/shape or any new accessory',
    olivia: 'owl with navy-blue and cream feathers, orange bows on head and chest, navy-blue dress with white lace, brown crossbody bag, yellow magnifying glass on one wing and orange discount tag on the other. FORBIDDEN: graduation cap or any hat, crown, glasses, different clothes or any new accessory — she wears NOTHING on her head besides the orange bows',
  }

  // Capa inicial e slide final de CTA do pacote de carrossel (23/12):
  // slides genéricos, sem oferta nem preço inventado. A capa apresenta a
  // edição e convida a conferir no site e deslizar; o final pede
  // curta/comenta/compartilha/salve e manda conferir comparativo e
  // folheto original no site, com beta/IA discreto e @ + tinyurl.
  function specialSlidePrompt(kind, meta) {
    const mascot = ['lupi', 'faro', 'olivia'].includes(meta.mascot) ? meta.mascot : 'lupi'
    const mascotName = MASCOT_NAME[mascot] || 'Lupi'
    const isCover = kind === 'intro'
    const title = meta.title || `${String(meta.theme || 'OFERTAS').toUpperCase()}: OFERTAS PRA ECONOMIZAR`
    const stamp = meta.stamp || `${fmtDate(baseDate())} às ${artTime()}`
    const body = isCover ? [
      `- Giant golden 3D headline, verbatim in Portuguese: "${title}"`,
      `- Subtitle band, verbatim in Portuguese: "${meta.subtitle || `${meta.theme || 'Ofertas'} conferido nos folhetos vigentes de São Gotardo`} • atualizado em ${stamp}"`,
      '- One big inviting line in Portuguese, verbatim: "Confira as ofertas no site e deslize para ver 👉"',
      `- Small line in Portuguese, verbatim: "${meta.offerCount ? `${meta.offerCount} ofertas conferidas mercado a mercado em São Gotardo` : 'Ofertas conferidas mercado a mercado em São Gotardo'}"`,
      '- NO offer cards, NO product, NO price, NO market name and NO validity on this cover: it only presents the edition; the offers start on the next slide.',
    ] : [
      '- Giant golden 3D headline, verbatim in Portuguese: "GOSTOU? SALVA PRA NÃO PERDER!"',
      '- Four short action lines in Portuguese, verbatim, each with a simple gold icon: "❤️ Curta se te ajudou a economizar", "💬 Comenta qual oferta você vai aproveitar", "↗️ Compartilha com quem ama economizar", "🔖 Salve este conteúdo para quando você precisar"',
      '- One inviting line in Portuguese, verbatim: "Confira o comparativo completo e o folheto original no site, clicando na oferta."',
      '- NO offer cards, NO product, NO price, NO market name and NO validity on this final slide.',
    ]
    return [
      `CAROUSEL ${isCover ? 'INTRO COVER' : 'FINAL CTA'} SLIDE ${meta.index + 1} OF ${meta.total} — generate ONLY this slide now, as one image of an Instagram carousel.`,
      `- Page indicator: small "${meta.index + 1}/${meta.total}" in a discreet corner with clear margin, never overlapping title, mascot or footer.`,
      isCover
        ? '- Swipe hint: small "deslize →" in Portuguese near the page indicator, with clear margin and no overlap with any element.'
        : '- This is the LAST slide: no swipe arrow.',
      '- Do NOT draw fake pagination dots: Instagram shows its own dots below the post.',
      '- Same identity, palette, typography and footer band as the other slides of this carousel: the set must look like one single post when swiping.',
      '',
      'TASK: generate this slide of the PriceLens.AI carousel from the TWO attached images. All instructions are in English, but every text that appears IN THE ARTWORK must be in Portuguese, copied verbatim from the quoted strings.',
      '- ATTACHMENT 1 (identity and style reference): the approved previous artwork. Copy its identity exactly (logo, palette, typography, footer band), but do NOT copy its offer cards, prices, products or markets on this slide.',
      `- ATTACHMENT 2 (mascot identity): the official ${mascotName} character sheet (front, sides and back). Use the FRONT VIEW as the exact character identity, whole and large, with no cropping.`,
      '- If attachment 2 (official mascot sheet) is NOT attached to this conversation, STOP and ask for it instead of generating: never invent a generic mascot, robot or look-alike from the name alone.',
      '',
      'LOCKED IDENTITY:',
      '- "PriceLens.AI" logo at the top left copied exactly from attachment 1, icon and letters together (Price in white, Lens in yellow-orange gradient, .AI in orange), never redrawn. Black background with golden glow, locked graphite/black, gold and orange/amber palette, confetti only on the edges, dark footer band.',
      `- Mascot: ${MASCOT_DESC[mascot] || MASCOT_DESC.lupi}. Mandatory official traits: ${MASCOT_IDENTITY[mascot] || MASCOT_IDENTITY.lupi}. Whole, front view, no new accessory or clothes.`,
      `- Thematic category of this edition: ${meta.theme || st.themeSel}.`,
      '',
      `CONTENT OF THIS ${isCover ? 'COVER' : 'FINAL CTA'} SLIDE (verbatim Portuguese text, nothing else):`,
      ...body,
      '',
      isCover
        ? `SHORT FOOTER (verbatim Portuguese, on the dark band, always present and readable; nothing else in the footer):\n- "${FOOTER_SHORT}"`
        : ['FULL FOOTER (verbatim Portuguese, on the dark band; @ and link in yellow and larger):',
          '- "Sistema em fase BETA • Apoie o projeto no link da bio e ajude a manter no ar"',
          `- "${FOOTER_SHORT}"`,
          `- "${HISTORY_NOTE}"`,
          '- "Conteúdo assistido por IA: imagens ilustrativas. Preços dos folhetos vigentes, confira a validade no site."'].join('\n'),
      '',
      'FINAL CHECKLIST — before delivering, verify item by item and FIX any divergence:',
      '[ ] Identity identical to attachment 1 (logo, palette, typography, footer band), logo not redrawn.',
      `[ ] Mascot ${mascotName} identical to attachment 2 (front view), whole and large, with no new accessory or clothes.`,
      `[ ] Page indicator "${meta.index + 1}/${meta.total}" discreet with clear margin${isCover ? ' and small "deslize →" hint beside it' : ', no swipe arrow on this last slide'}, no fake pagination dots, nothing overlapping.`,
      '[ ] No offer card, product, price, market name or validity invented on this slide.',
      '[ ] Every artwork text is in Portuguese verbatim; no English instruction text leaked into the artwork.',
      isCover
        ? `[ ] Short footer present and verbatim, exactly "${FOOTER_SHORT}".`
        : '[ ] Full footer complete and verbatim, with beta line, @pricelens.ai, tinyurl.com/pricelens-ai, the history note and the discreet AI disclosure readable.',
      '',
      'Context: PriceLens.AI is a system in development (BETA) that compares market prices in Sao Gotardo/MG with a focus on real savings for the consumer; the site keeps the full price history of every product from flyers collected since January 2026, with daily scans continuing. Do not add any other text, price, product or market beyond those listed above.',
      '',
      'FINAL ARTWORK FORMAT:',
      '- Aspect ratio 4:5 (portrait, Instagram feed): generate the image exactly in this proportion, without cropping mascot, logo or footer. --ar 4:5',
    ].join('\n')
  }
  function buildGeminiPrompt(items, opts = {}) {
    // Modo carrossel de uma seleção: um bloco de prompt por slide, para
    // colar um de cada vez no Gemini. Cada bloco é autossuficiente e só
    // pede os cards daquele slide (capa 3, seguintes até 5), sem a
    // contradição antiga de "10 cards" + "capa com 3" no mesmo texto.
    if (!opts.slide && st.format === 'carrossel') {
      const plan = carouselPlan(items.length)
      const total = plan.length + packageExtras()
      if (total > 1) {
        const meta = { title: st.customTitle.trim() || suggestPreviewTitle(items),
          subtitle: st.customSubtitle.trim(), theme: st.themeSel,
          mascot: st.mascot, offerCount: items.length }
        const blocks = [
          ...(st.coverSlide ? [[
            `===== BLOCK 1 OF ${total} — INTRO COVER (no offers) =====`,
            specialSlidePrompt('intro', { ...meta, mascot: coverMascotOf(), index: 0, total }),
          ].join('\n')] : []),
          ...plan.map((p, i) => [
            `===== BLOCK ${i + 1 + packageOffset()} OF ${total} — ${p.role === 'cover' && !st.coverSlide ? 'COVER' : p.role === 'last' ? 'LAST OFFER SLIDE' : 'OFFER SLIDE'} (items ${p.start + 1}-${p.end} of ${items.length}) =====`,
            buildGeminiPrompt(items, { slide: { ...p, index: i + packageOffset(), total } }),
          ].join('\n')),
          ...(st.ctaSlide ? [[
            `===== BLOCK ${total} OF ${total} — FINAL CTA (no offers) =====`,
            specialSlidePrompt('cta', { ...meta, mascot: ctaMascotOf(), index: total - 1, total }),
          ].join('\n')] : []),
        ]
        return [
          `CAROUSEL PROMPT SET — ${total} slides (${plan.length} offer slide${plan.length === 1 ? '' : 's'}${st.coverSlide ? ' + intro cover' : ''}${st.ctaSlide ? ' + final CTA' : ''}), ${items.length} offers in continuous order.`,
          'Paste ONE block at a time in Gemini, always with attachment 1 (approved layout) and attachment 2 (mascot sheet) in this order, and generate one slide per block. Do NOT paste all blocks at once and do NOT merge slides into a single image.',
          'Approve the first slide first; for the following slides, keep the same identity, palette, typography and card anatomy as the approved first slide.',
          '',
          blocks.join('\n\n'),
        ].join('\n')
      }
      return buildGeminiPrompt(items, { slide: { ...plan[0], index: 0, total: 1 } })
    }
    const criterion = selectionCriterion()
    const n = items.length
    const slide = opts.slide || { role: 'single', index: 0, total: 1, start: 0, end: n }
    const role = slide.role
    const isCarousel = role !== 'single'
    const isCover = role === 'cover'
    const isLast = isCarousel && slide.index === slide.total - 1
    const drawn = items.slice(slide.start, slide.end)
    const reserved = isCarousel && role !== 'draft' ? items.slice(slide.end) : []
    const title = st.customTitle.trim() || suggestPreviewTitle(items)
    const subtitle = effectiveSubtitle(items,
      st.customSubtitle.trim() || subtitleOptions(items)[0] || `${st.themeSel} conferido nos folhetos vigentes de São Gotardo`)
    const reference = st.referenceFormat.trim() ||
      'attached approved reference artwork: black background with golden glow, logo at the top left, giant golden 3D headline, subtitle band, dark cards with golden frames in 2 columns, gold/silver/bronze medals on the first 3, confetti only on the edges and footer on a dark band'
    // Rodapé por slide (23/12): capa e páginas intermediárias levam só
    // "@pricelens.ai • tinyurl.com/pricelens-ai", sempre presente; o
    // rodapé completo (beta/apoio, @ + tinyurl, nota do histórico e
    // divulgação de IA discreta) vai no post único e no último slide.
    const fullFooter = role === 'single' || isLast
    let footerLines
    if (!fullFooter) {
      footerLines = [FOOTER_SHORT]
    } else {
      footerLines = (st.footerText.trim() || [
        'Sistema em fase BETA • Apoie o projeto no link da bio e ajude a manter no ar',
        FOOTER_SHORT,
        HISTORY_NOTE,
        'Preços dos folhetos vigentes, confira a validade no site. Achou alguma oferta divergente? Reporte direto no site.',
        'Conteúdo assistido por IA: imagens ilustrativas.',
      ].join('\n')).split('\n').map((l) => l.trim()).filter(Boolean)
      if (!footerLines.some((l) => /fase BETA/i.test(l))) footerLines.unshift('Sistema em fase BETA • Apoie o projeto no link da bio e ajude a manter no ar')
      if (!footerLines.some((l) => l.includes('tinyurl.com/pricelens-ai'))) footerLines.push(FOOTER_SHORT)
      if (!footerLines.some((l) => l.includes('desde jan/2026'))) footerLines.push(HISTORY_NOTE)
      if (!footerLines.some((l) => /assistido por IA/i.test(l))) footerLines.push('Conteúdo assistido por IA: imagens ilustrativas.')
    }
    const stamp = `${fmtDate(baseDate())} às ${artTime()}`
    // Novos mercados/ofertas: só anuncia se houve inclusão recente de verdade.
    const recent = ctx.getOffers().filter((o) => isValid(o) && o.createdAt &&
      Date.now() - Date.parse(o.createdAt) < 72 * 3600e3)
    const recentMarkets = [...new Set(recent.map((o) => marketName(o.marketId)))]
    const showBanner = st.promptNewBanner && recent.length > 0 &&
      (role === 'single' || isCover || role === 'draft')
    // Frase do critério repetida em todos os cards (ex.: cesta) ocupava
    // espaço e quebrava o padrão: o porquê só entra no card quando é
    // diferente de item para item; repetido, fica fora da arte.
    const whyCount = {}
    for (const r of items) if (r.why) whyCount[r.why] = (whyCount[r.why] || 0) + 1
    const itemLines = drawn.map((r, i) => {
      const gi = slide.start + i
      const medal = gi === 0 ? ' (gold medal)' : gi === 1 ? ' (silver medal)' : gi === 2 ? ' (bronze medal)' : ''
      const rival = rivalLine(r, true)
      const bits = [
        `${gi + 1}${medal}. "${r.o.product}"`,
        `brand-quantity text: "${brandQtyText(r)}"`,
        `highlighted market + validity GLUED together in one line directly under the product name, right above/next to the large price (never below the comparison line): "${marketName(r.o.marketId)} · ${r.valid ? `válido até ${fmtDate(r.valid)}` : 'validade não especificada no folheto'}"${r.valid ? '' : ' (the flyer states no validity date — write exactly that, never invent a date and never omit it)'} — this validity belongs ONLY to the highlighted market`,
      ]
      if (r.o.oldPrice > r.o.price) bits.push(`small struck-through "De: ${money(r.o.oldPrice)}" (with a visible strikethrough line) and large current price "${money(r.o.price)}", orange discount badge "-${Math.round(r.disc)}%" always at the card top right corner`)
      else bits.push(`no previous price in the flyer: do NOT invent a "De:" price and do NOT create a discount badge; large current price "${money(r.o.price)}" in the same place and size as the other cards`)
      if (r.condition) bits.push(`MANDATORY CONDITION ON THE CARD, highlighted next to the price, verbatim in Portuguese: "${r.condition}" — this price is NOT a single-unit price; never show it without the condition`)
      if (r.alert) bits.push(`OBSERVATION FRAME ON THE CARD (small readable frame, never overlapping the price), verbatim in Portuguese: "📌 ${r.alert}" — do not invent weight/quantity the flyer does not state`)
      // Comparativo sem duplicação (23/12): quando a linhazinha
      // "Comparativo (2º menor preço):" já está no card, nenhuma frase
      // de motivo repetindo a mesma comparação entra junto.
      const whyDuplicatesRival = rival && /2º menor|mais barato|abaixo do 2º|menor preço entre/i.test(r.why || '')
      if (!r.condition && r.why && whyCount[r.why] === 1 && !r.why.startsWith('de R$') && !whyDuplicatesRival) bits.push(`small reason line (this card only), verbatim in Portuguese: "${r.why}"`)
      if (rival) bits.push(`SEPARATE COMPARISON line at the very BOTTOM of the card, on its own row with clear breathing room above and below, visually separated from the highlighted market/validity/price block above it, much smaller but fully legible, overlapping nothing, verbatim in Portuguese: "${rival}" — it compares the TWO LOWEST prices of the same product+quantity (highlighted = 1st, this line = 2nd lowest from another market), is labeled "Comparativo (2º menor preço):", names ONLY the rival market and, when the brands differ, states the different brands exactly as written, and carries NO saving percentage; any validity inside it belongs to that rival, never to the highlighted market`)
      bits.push('generic illustrative product image with NO readable packaging, label or brand text (the brand is already written on the card), with a small "IA" badge at the TOP RIGHT corner of the image, identical on every card')
      return '- ' + bits.join(' · ')
    })
    // Itens reservados: a seleção completa fica registrada no bloco da
    // capa/página para continuidade, com ordem explícita de NÃO desenhar.
    const reservedLines = reserved.map((r, i) =>
      `- ${slide.end + i + 1}. "${r.o.product}" ${brandQtyText(r)} — ${money(r.o.price)} no ${marketName(r.o.marketId)} · ${r.valid ? `válido até ${fmtDate(r.valid)}` : 'validade não especificada no folheto'}${r.condition ? ` · condição: "${r.condition}"` : ''}`)
    const extras = []
    // Soma declarada só sobre itens exibidos com comparativo válido,
    // dizendo quantos são — nunca soma prometida com um item só.
    if (selectionCriterion() === 'economia' && items.length) {
      const cmp = comparisonSummary(items)
      extras.push(cmp.count
        ? `- Selection criterion declared in the subtitle: ${criterionDeclaration(items)} Do not state any other savings total in the artwork.`
        : '- Selection criterion declared in the subtitle: maior economia contra o 2º menor preço, but NO displayed item has a valid comparison above the floor (R$ 0,50 and 2%); do not state any savings total in the artwork.')
    }
    const mascotName = MASCOT_NAME[st.mascot] || 'Lupi'
    const mascotIdentity = MASCOT_IDENTITY[st.mascot] || MASCOT_IDENTITY.lupi
    const customRef = Boolean(st.customRef?.dataUrl)
    const geometry = role === 'single' || role === 'draft'
      ? `SINGLE POST geometry: header with logo, headline, subtitle band and mascot, then exactly ${drawn.length} cards in ${st.layout === 'pilha' ? 'STACK (1 column, stacked horizontal cards)' : 'GRID (2 columns)'}, then the footer band. Attachment 1 is the locked grid template for this mode.`
      : isCover
        ? `CAROUSEL COVER geometry (this slide only): header taking roughly the top quarter (logo top left, news badge when indicated, mascot whole at the top right, giant golden headline, subtitle band with date/time), then exactly ${drawn.length} full-width horizontal cards stacked one below the other filling the middle of the slide with even gaps, then the short footer band. Do NOT use the 2-column grid of attachment 1 on the cover and do NOT leave empty space between header, cards and footer.`
        : `CAROUSEL ${role === 'last' ? 'LAST' : 'MIDDLE'} SLIDE geometry (this slide only): compact header (logo, smaller headline, subtitle with date/time, mascot whole), then exactly ${drawn.length} cards numbered continuously from ${slide.start + 1} to ${slide.end} in ${drawn.length > 3 ? 'GRID (2 columns, last card full width when the count is odd)' : 'full-width horizontal cards stacked'}, filling the middle with even gaps and no empty hole, then the ${fullFooter ? 'full footer/CTA band inviting to check the full comparison on the site' : 'short footer band'}.`
    return [
      ...(isCarousel ? [
        `CAROUSEL SLIDE ${slide.index + 1} OF ${slide.total} — generate ONLY this slide now, as one image of an Instagram carousel.`,
        `- This slide draws EXACTLY ${drawn.length} offer card${drawn.length === 1 ? '' : 's'} (items ${slide.start + 1}-${slide.end} of ${items.length}), numbered continuously. Never draw offers from other slides on this image.`,
        `- Page indicator: small "${slide.index + 1}/${slide.total}" in a discreet corner with clear margin, never overlapping title, mascot, cards, prices or footer.`,
        isLast || slide.total === 1
          ? '- This is the LAST slide: no swipe arrow; keep the full footer/CTA inviting to check the full comparison on the site.'
          : '- Swipe hint: small "deslize →" in Portuguese near the page indicator, with clear margin and no overlap with any element.',
        '- Do NOT draw fake pagination dots: Instagram shows its own dots below the post.',
        '- Same identity, palette, typography and card anatomy as the other slides of this carousel: the set must look like one single post when swiping.',
        '',
      ] : []),
      `TASK: generate ${isCarousel ? `slide ${slide.index + 1} of ${slide.total} of` : 'the new edition of'} the PriceLens.AI flyer from the TWO attached images. All instructions are in English, but every text that appears IN THE ARTWORK must be in Portuguese, copied verbatim from the quoted strings.`,
      customRef
        ? `- ATTACHMENT 1 (NEW layout reference chosen by the owner${st.customRef.name ? `, file "${st.customRef.name}"` : ''}): adopt ONLY its diagramming/grid arrangement, spacing, texture feel and composition, within the slide geometry below. Do NOT copy any text, price, product, brand or logo from it. Keep the current PriceLens.AI proposal: fixed logo, locked mascot identity, graphite/black + gold + orange/amber palette, dark cards with golden frames, medals and dark footer band. This is a layout evolution, not a redesign away from what PriceLens.AI already posts.`
        : isCarousel && role !== 'draft'
          ? `- ATTACHMENT 1 (identity and style reference): the approved previous artwork. Copy its identity exactly (logo, palette, typography, card style, medals, footer band), but follow the slide geometry below for arranging this slide instead of copying its 2-column grid. Format reference: ${reference}.`
          : `- ATTACHMENT 1 (layout template): the approved previous artwork. It is the LOCKED TEMPLATE: same grid, proportions, positions, fonts, colors, medals and footer. Format reference: ${reference}.`,
      `- ATTACHMENT 2 (mascot identity): the official ${mascotName} character sheet (front, sides and back). Use the FRONT VIEW as the exact character identity at the top.`,
      '',
      'SLIDE GEOMETRY (mandatory, this mode only):',
      `- ${geometry}`,
      '',
      customRef ? 'LAYOUT RULES — NEW DIAGRAMMING, SAME IDENTITY:' : 'LOCKED IDENTITY — ONLY SWAP THE SLOTS:',
      customRef
        ? 'Follow attachment 1 diagramming for arranging headline, mascot and cards, while keeping every PriceLens.AI identity element below unchanged. Change ONLY these content slots:'
        : 'Do not redesign, move, remove, add or decorate any identity element from attachment 1 beyond the slide geometry above. Change ONLY these slots:',
      '1) the headline; 2) the subtitle band (criterion + date + TIME); 3) the news badge, when indicated below; 4) the mascot at the top right; 5) the offer cards content.',
      'Everything else stays exactly as in the current PriceLens.AI artwork: "PriceLens.AI" logo at the top left, black background with golden glow, giant golden 3D headline, subtitle band, dark cards with golden frames, gold/silver/bronze medals on the first 3 and a golden numbered circle on the rest, confetti only on the edges and footer on a dark band.',
      '- LOCKED LOGO: copy the PriceLens.AI logo exactly as it appears in attachment 1, icon and letters together (Price in white, Lens in yellow-orange gradient, .AI in orange). Never redraw, simplify or replace its magnifying-glass icon. If the isolated official logo file is attached as an extra reference, use that artwork verbatim, without recoloring or reshaping.',
      '',
      `LOCKED MASCOT IDENTITY (${mascotName}):`,
      `- ${st.mascotDesc.trim() || MASCOT_DESC[st.mascot] || MASCOT_DESC.lupi}.`,
      `- Mandatory official traits: ${mascotIdentity}.`,
      '- The mascot is the character from attachment 2, front view, whole, with no cropping and with margin from the edges, in the same place and size as in the current artwork. Do not change clothes, add accessories, or change the character colors or proportions.',
      '- If attachment 2 (official mascot sheet) is NOT attached to this conversation, STOP and ask for it instead of generating: never invent a generic mascot, robot or look-alike from the name alone.',
      ...(st.mascotPose.trim() ? [`- Requested pose/scene: ${st.mascotPose.trim()} — only the pose changes; clothes, accessories and traits stay official as above.`] : []),
      '',
      'VERBATIM TEXT (Portuguese in the artwork):',
      '- Every quoted text in this prompt must be copied EXACTLY as written, letter by letter, in Portuguese, including accents, prices, dates and time. Do not summarize, translate, fix or abbreviate.',
      `- The subtitle band must carry the generation time prominently, exactly like this: "atualizado em ${stamp}". Missing or changed time = wrong artwork.`,
      '- No invented text and no sentence repeated from card to card beyond what each item specifies.',
      '',
      'SINGLE CARD STANDARD (one identical anatomy on every card of every slide, with or without discount):',
      '- Fixed anatomy, same positions on all cards: medal/number circle at the card top left corner, never overlapping the product image; generic product image in the left column of the card; product name highlighted; smaller standardized brand-quantity below the name; then ONE glued line with highlighted market + its validity; then the price row. The validity is part of the highlighted market block and must NEVER appear below or next to the comparison line.',
      '- With a previous price: small "De: R$ X" with a visible strikethrough line, large current price in yellow right beside it, and the orange discount badge ALWAYS at the card top right corner, in the same place on every card.',
      '- Without a previous price: same anatomy, same place and same size for the current price, never inventing a "De:" price, a discount badge or an orange tag repeating the price.',
      '- The product image is generic and illustrative, with NO readable packaging, label or brand text and no invented brand lettering; the brand appears only as written text on the card. Small "IA" badge always at the TOP RIGHT corner of the product image, identical on every card. That badge is the only AI disclosure on the cards: NO floating "conteúdo assistido por IA" pill over card borders or anywhere else on the artwork' + (fullFooter ? '; the discreet AI disclosure line belongs only in the full footer below.' : '.'),
      '- NO pill, badge, tag or highlighted box anywhere on the card repeating a rival market name or rival price (no "Dalila R$ 26,99"-style pill): the rival appears ONLY in the small labeled "Comparativo (2º menor preço):" line at the card bottom, never duplicated by a reason line saying the same comparison. The only badge allowed on a card is the orange discount percentage when a previous price exists.',
      '- NO EMPTY SPACE inside cards: each card height fits its content, text lines are evenly distributed from top to bottom, the price row sits right below the market+validity line and the comparison line closes the card. Never anchor the price to the card bottom leaving a blank gap in the middle.',
      '- SPACING AND LEGIBILITY (optimized, mandatory): generous inner padding in every card, comfortable line spacing between product name, brand-quantity, market+validity line, price and comparison line; no text touching card borders, medals, images or other text; the comparison line gets its own row with breathing room; footer lines on the dark band with clear separation between them' + (fullFooter ? ', the history note in smaller type but never cramped or truncated' : '') + '. If space is tight, shrink decoration first, never squeeze text.',
      '- NEVER write "Oferta ativa", "Oferta válida" or any status label on any card: every offer in this artwork is current by definition. Exclusivity text appears ONLY as the mandatory condition verbatim on the card when an item below states one (group/club price): in that case the exact condition text next to the price is required and must never be dropped or shortened; never add any other exclusivity label and do not copy such labels from the reference artwork.',
      ...(drawn.some((r) => rivalLine(r, true)) ? ['- Card with a COMPARISON indicated in the item: the comparison is between the TWO LOWEST prices of the same product+quantity and appears as a SEPARATE, labeled ("Comparativo (2º menor preço):") much smaller line at the very BOTTOM of the card, on its own row with breathing room, visually separated from the highlighted market + validity + price block, naming only the rival market exactly as written and stating the different brands when they differ, with NO saving percentage. The highlighted validity stays glued to the highlighted market above the price, never under the comparison. A card with no comparison indicated gets NO such line and no other-market price may be invented.'] : []),
      '- NO text overlapping text, borders or any element; no text leaking out of the card; strong contrast; decoration never behind logo, price, validity or link; numbers centered inside badges and medals.',
      '- Prices, discounts, markets, quantities and validities EXACTLY as listed below: never invent, round or change any number.',
      ...(drawn.some((r) => !r.valid) ? ['- Some items have NO validity date stated in the flyer: on those cards write "validade não especificada no folheto" instead of a date — never invent validity.'] : []),
      ...(drawn.some((r) => r.condition) ? ['- Some items have a CONDITIONED PRICE (pack/club): the condition stated in each item must appear on the card, next to the price, without exception — a conditioned price must never look like a single-unit price.'] : []),
      '',
      'CONTENT OF THIS EDITION (slots only):',
      `- Headline (same golden 3D artistic font${isCover || role === 'single' || role === 'draft' ? ' and size as the current artwork' : ', smaller compact header'}), verbatim in Portuguese: "${title}"`,
      `- Subtitle band, verbatim in Portuguese: "${subtitle} • atualizado em ${stamp}"`,
      ...(isCover && slide.total > 1 ? [`- Headline count rule: the headline refers to the ${n} offers of the WHOLE post; this cover draws only items ${slide.start + 1}-${slide.end}. Keep the "deslize →" hint clearly visible so nobody reads the cover as if all ${n} were on it.`] : []),
      `- Thematic category of this edition: ${st.themeSel}. Art type: ${artTypeLabel()}. Card organization criterion: ${orderLabel()}. Mode: ${role === 'single' ? `SINGLE POST, ${st.layout === 'pilha' ? 'STACK (1 column)' : 'GRID (2 columns)'}` : `CAROUSEL slide ${slide.index + 1}/${slide.total} (${role})`}. Locked PriceLens.AI logo and locked graphite/black, gold and orange/amber palette — do not change. The item order below is final, do not reorder.`,
      ...(effectiveAdjustments().text ? [
        '',
        'OWNER CUSTOM ADJUSTMENTS (optimized by the prompt specialist, mandatory within guardrails):',
        effectiveAdjustments().text,
        '- Guardrails: these adjustments refine layout, design, text emphasis and details ONLY. They never override prices, quantities, validity, mandatory condition, market names, card count, item order, logo, mascot identity, graphite/gold/orange palette or the dynamic footer standard. If any adjustment conflicts with a locked rule above, the locked rule wins and the conflicting part is ignored.',
        '- Keep the standard PriceLens.AI flyer anatomy: header with logo/headline/subtitle/mascot, identical dark cards with golden frames, generic product image with IA badge, market+validity glued above the large price, condition next to the price when stated, comparison line only when indicated, footer band. Adjustments must improve legibility and hierarchy, never squeeze text or overlap elements.',
      ] : []),
      showBanner
        ? `- Orange badge/band at the top, in the same place as the current artwork, verbatim in Portuguese: "Novas ofertas incluídas nas últimas 72h!" (recent offers came in from: ${recentMarkets.join(', ')}; do NOT claim new markets, only new offers).`
        : '- No new-markets badge on this slide: draw no badge at the top.',
      '',
      isCarousel && role !== 'draft'
        ? `ITEMS TO DRAW ON THIS SLIDE (${slide.start + 1}-${slide.end} of ${n}, in order, verbatim Portuguese text):`
        : `TOP ${n} ITEMS (in order, verbatim Portuguese text):`,
      ...(itemLines.length ? itemLines : ['- (no eligible item in this mode today — do not invent offers)']),
      ...extras,
      ...(reservedLines.length ? [
        '',
        `RESERVED FOR THE FOLLOWING SLIDES — DO NOT DRAW THESE ${reservedLines.length} ITEMS ON THIS SLIDE (listed only to preserve the full selection and order):`,
        ...reservedLines,
      ] : []),
      '',
      fullFooter
        ? 'FULL FOOTER (verbatim Portuguese, on the dark band; @ and link in yellow and larger, site invitation smaller):'
        : 'SHORT FOOTER (verbatim Portuguese, on the dark band, always present and readable; nothing else in the footer of this slide):',
      ...footerLines.map((line) => `- "${line}"`),
      '',
      'FINAL CHECKLIST — before delivering, verify item by item and FIX any divergence:',
      customRef
        ? '[ ] Diagramming follows attachment 1 within the slide geometry, while logo, mascot, palette, cards, medals and footer keep the current PriceLens.AI identity; no text/price/brand copied from attachment 1.'
        : isCarousel && role !== 'draft'
          ? '[ ] Identity identical to attachment 1 (logo, palette, typography, card style, medals, footer band) arranged in the slide geometry above, only the slots swapped.'
          : '[ ] Layout identical to attachment 1 (grid, positions, fonts, colors, medals, footer), only the slots swapped.',
      '[ ] Logo copied exactly from attachment 1, icon and letters not redrawn.',
      `[ ] Time present in the subtitle: "atualizado em ${stamp}".`,
      `[ ] Mascot ${mascotName} identical to attachment 2 (front view), whole, with no new accessory or clothes.`,
      `[ ] Exactly ${drawn.length} cards on this image, numbered ${slide.start + 1}-${slide.end} in order, no item more or less${reservedLines.length ? `; none of the ${reservedLines.length} reserved items drawn` : ''}.`,
      ...(isCarousel ? [`[ ] Page indicator "${slide.index + 1}/${slide.total}" discreet with clear margin${isLast || slide.total === 1 ? ', no swipe arrow on this last slide' : ' and small "deslize →" hint beside it'}, no fake pagination dots, nothing overlapping.`] : []),
      '[ ] All prices, discounts, markets, quantities and validities verbatim, with no invented or rounded number.',
      '[ ] Validity on every card glued to the highlighted market right above/next to the large price (or "validade não especificada no folheto" where indicated), never below the comparison line, and the condition written wherever the price is conditioned.',
      '[ ] One identical card anatomy on every card: medal/number not overlapping the image, discount badge always at the card top right, "De:" visibly struck through, no empty gap in the middle of any card.',
      ...(drawn.some((r) => rivalLine(r, true)) ? ['[ ] Comparison line only on the indicated cards, labeled "Comparativo (2º menor preço):", separate at the card bottom on its own row with breathing room, much smaller than the highlighted price but legible, naming only the rival market and the different brands when they differ, with no saving percentage, no duplicated reason line, no overlap and verbatim values; no validity ambiguity between highlight and rival.'] : []),
      '[ ] Spacing and legibility: generous padding and line spacing in every card and in the footer; no text touching borders or other text' + (fullFooter ? '; history note in the footer complete and readable, never truncated.' : '.'),
      '[ ] Generic product images with no readable packaging or brand text; "IA" badge at the top right of every product image; no floating "conteúdo assistido por IA" pill anywhere; no overlap; nothing cropped.',
      '[ ] No pill/badge/tag repeating a rival market or price on any card, no "Oferta ativa"/"Oferta válida" status text anywhere, and exclusivity wording only as the mandatory condition verbatim where an item states it.',
      fullFooter
        ? '[ ] Full footer complete and verbatim, with @pricelens.ai and tinyurl.com/pricelens-ai readable and the history note present.'
        : `[ ] Short footer present and verbatim, exactly "${FOOTER_SHORT}", readable on the dark band.`,
      '[ ] Every artwork text is in Portuguese verbatim; no English instruction text leaked into the artwork.',
      ...(effectiveAdjustments().text ? ['[ ] Owner custom adjustments applied exactly as optimized, without changing any price, quantity, validity, condition, market, logo, mascot, palette, card count/order or footer.'] : []),
      '',
      'Context: PriceLens.AI is a system in development (BETA) that compares market prices in Sao Gotardo/MG with a focus on real savings for the consumer; the site keeps the full price history of every product from flyers collected since January 2026, with daily scans continuing. We thank everyone who uses and shares it. Do not add any other text, price, product or market beyond those listed above.',
      '',
      'FINAL ARTWORK FORMAT:',
      '- Aspect ratio 4:5 (portrait, Instagram feed): generate the image exactly in this proportion, without cropping cards, mascot, logo or footer. --ar 4:5',
    ].join('\n')
  }

  // ---------- tela ----------
  // Cache do cálculo pesado do Estúdio: top14Items pontua todas as ofertas
  // em todos os critérios + veredito de histórico de cada uma, e a tela
  // remontava isso a cada render (travamento/"aguarde" relatado em 21/12).
  // A chave cobre ofertas (id+preço+validade) e os controles que mudam o
  // resultado; mudou qualquer um, recalcula.
  let studioCache = { key: '', items: null, insights: null }
  function studioKey() {
    const offers = ctx.getOffers()
    let h = offers.length
    // Produto/marca/quantidade/alerta entram no hash: correção pela
    // auditoria (ex.: 1kg -> 400g) precisa derrubar o pool em cache,
    // senão lista/comparativo/arte seguem com a chave antiga.
    for (const o of offers) {
      const sig = `${o.id}|${o.product}|${o.brand || ''}|${o.qty}${o.unit}|${o.alert || ''}|${o.condition || ''}`
      for (let i = 0; i < sig.length; i++) h = (h * 31 + sig.charCodeAt(i)) >>> 0
      h = (h * 31 + Math.round((o.price || 0) * 100) + String(o.validUntil || '').length) >>> 0
    }
    return [h, st.baseOffset, st.topCount, st.sortBy, st.criteria.join(','), st.fMinDiscount,
      st.fMinSaving, st.fCategory, st.fMarket, st.fMaxPrice, st.fValidityDays, st.fHistory,
      st.fBrand, st.avoidRepeat, st.focusTheme, st.themeSel, st.onlyNew, st.customDate,
      st.selectionCriterion].join('|')
  }
  function viewHTML() {
    const key = studioKey()
    if (studioCache.key !== key) {
      studioCache = { key, items: candidates(), insights: [] }
    }
    const cands = studioCache.items
    const pool = cachedPool()
    const catCounts = categoryCounts(pool)
    const list = listRows(pool)
    const listShown = list.slice(0, 60)
    const selected = selectedItems(cands)
    const selectedOutsideList = selected.filter((r) =>
      !list.some((x) => x.o.id === r.o.id)).length
    const marketOptions = [...new Set(pool.map((r) => r.o.marketId))]
      .map((id) => ({ id, name: shortMarket(id),
        n: pool.filter((r) => r.o.marketId === id).length }))
      .sort((a, b) => a.name.localeCompare(b.name))
    const items = postItems(selected)
    const leftOut = st.format === 'carrossel' ? 0 : selected.length - items.length
    const lockedManual = lockedManualOffers()
    const repeated = repeatedProducts(items)
    const ineligibleManual = st.selectedIds === null ? []
      : items.filter((r) => !eligibleForCriterion(r))
    if (!st.captionDirty) st.caption = top14Caption(items)
    if (!st.promptDirty) st.geminiPrompt = buildGeminiPrompt(items)
    const shortPrompt = buildShortPrompt(items)
    const mascotAnimFile = { lupi: 'lupi-acenando', faro: 'faro-achou-oferta',
      olivia: 'olivia-olho-vivo' }[st.mascot] || 'lupi-acenando'
    const suggestBtn = (field) =>
      `<button type="button" class="suggest-btn" data-studio-suggest="${field}">Sugerir texto</button>`
    const draftDirty = Boolean(st.openDraftId) &&
      draftComparable(items) !== st.openDraftSnapshot
    const saveDraftLabel = st.savingDraft ? 'Salvando…'
      : st.openDraftId ? (draftDirty ? '💾 Atualizar rascunho' : '✅ Rascunho salvo')
      : '💾 Salvar rascunho'
    const rivalHtml = (r) => {
      const rival = rivalBest(r)
      if (!rival) return ''
      const diff = rival.price - r.o.price
      return `<span class="rival">⚔️ Comparativo (2º menor preço): ${esc(shortMarket(rival.marketId))}: ${money(rival.price)}` +
        (diff > 0 ? ` — economize ${money(diff)}` : '') +
        (rival.valid && rival.valid !== r.valid ? ` · válido até ${fmtDate(rival.valid)}` : '') +
        `</span>`
    }
    // Auditoria de quantidade: divergência detectável em oferta vigente
    // (quantidade do nome x gravada, embalado com marca em 1kg, alerta
    // de conferência). Oferta com alerta não entra no pool da arte,
    // então a fila de conferência lê a base vigente direto — corrigir
    // é no visualizador do folheto (ctx.auditOffer, mesmo da aba
    // Ofertas), com aprovação do admin.
    const auditBtn = (o) =>
      `<button type="button" class="chip studio-audit-btn" data-studio-audit="${o.id}">🔎 Ver no folheto / auditar</button>`
    const issueRank = (issues) => issues.some((i) => i.kind === 'qty-mismatch' || i.kind === 'variant-missing') ? 0
      : issues.some((i) => i.kind !== 'branded-1kg-check') ? 1 : 2
    const auditSuspects = ctx.getOffers().filter(isValid)
      .filter((o) => !(ctx.isAuditConfirmed && ctx.isAuditConfirmed(o.id)) && !o.auditConfirmedAt)
      .map((o) => ({ o, issues: [
        ...(classificationOf(o.product, o.categoryOverride).quarantine
          ? [{ kind: 'category-quarantine',
              message: 'quarentena de classificação: sem categoria principal, fora de seleção e arte até classificar' }]
          : []),
        ...auditOfferIssues(o, { sourceText: o.sourceText || '' })] }))
      .filter((x) => x.issues.length)
      .sort((a, b) => issueRank(a.issues) - issueRank(b.issues) || a.o.price - b.o.price)
    const auditStripHTML = auditSuspects.length ? `
          <details class="card studio-audit-banner">
            <summary>🔎 Auditoria de quantidade e classificação: ${pl(auditSuspects.length,'oferta vigente para conferir','ofertas vigentes para conferir')} <span class="small muted">(fora da arte até conferir; se estiver certo, ✓ Conferi, está correto tira da fila)</span></summary>
            <span class="small" style="display:block;margin-top:6px">Fila de conferência separada da seleção: quantidade divergente, variante sumida, embalado com marca em 1kg ou quarentena de classificação. Oferta travada fica fora de seleção automática, comparativo e arte até você auditar no folheto e aprovar a correção.</span>
            <div class="studio-audit-list">
            ${auditSuspects.slice(0, 15).map(({ o, issues }) => `
              <div class="studio-audit-item">
                <span class="grow"><b>${esc(o.product)} ${o.qty}${esc(o.unit)}</b>${o.brand ? ' ' + esc(o.brand) : ''}
                  <span class="badge warn">⚠️ ${esc(issues[0].message)}</span>
                  ${o.alert ? `<span class="badge warn">📌 ${esc(o.alert)}</span>` : ''}
                  <span class="rival">${esc(shortMarket(o.marketId))} · ${money(o.price)}${o.validUntil ? ` · até ${fmtDate(normalizeValidity(o.validUntil, o.createdAt))}` : ''}</span></span>
                ${auditBtn(o)}
              </div>`).join('')}
            </div>
            ${auditSuspects.length > 15 ? `<span class="small">Mostrando as 15 mais urgentes (divergência de quantidade/variante primeiro) de ${auditSuspects.length}.</span>` : ''}
          </details>` : ''
    const previewCard = (r, i) => `<div class="studio-card">
              <b>${i + 1}. ${esc(r.o.product)} ${esc(qtyText(r))}</b>
              <span class="badge info" title="Categoria principal única">${esc(r.category)}${r.subcategory ? ` · ${esc(r.subcategory)}` : ''}</span>${(r.occasions || []).map((t) => `<span class="badge ok" title="Etiqueta de ocasião">🎄 ${esc(t)}</span>`).join('')}${r.cascadeTier ? `<span class="badge ok">${esc(CASCADE_TIERS.find((t) => t.key === r.cascadeTier)?.label || r.cascadeTier)}</span>` : '' }
              <span class="small muted">${esc(shortMarket(r.o.marketId))}${r.valid ? ` · válido até ${fmtDate(r.valid)}` : ' · validade não especificada no folheto'}</span><br>
              <span class="price">${money(r.o.price)}</span>${r.condition ? ` <span class="badge warn">🏷️ ${isClubCondition(r.o) ? 'só no clube' : esc(r.condition)}</span>` : ''}${r.disc >= 1 ? ` <span class="badge ok">−${r.disc.toFixed(0)}% anunciado</span>` : ''}${rivalSavingOf(r) > 0 ? ` <span class="badge ok">economize ${money(rivalSavingOf(r))} vs 2º preço</span>` : ''}
              ${r.condition ? '' : `<span class="small muted" style="display:block">${esc(criterionBadgeWhy(r).why)}</span>`}
              ${rivalHtml(r)}
            </div>`
    const artCountChips = (label) => `
              <label>${label} (1 a 10)</label>
              <div class="row" style="align-items:center;gap:6px;flex-wrap:wrap">
                <button type="button" class="chip" data-studio-art-count-step="-1" ${st.artCount <= 1 ? 'disabled' : ''} aria-label="Diminuir itens">−</button>
                <input type="number" min="1" max="10" step="1" value="${st.artCount}" data-studio-art-count-input style="width:64px" aria-label="${label}">
                <button type="button" class="chip" data-studio-art-count-step="1" ${st.artCount >= 10 ? 'disabled' : ''} aria-label="Aumentar itens">+</button>
                ${ART_COUNTS.map((n) => `<button type="button" class="chip ${st.artCount === n ? 'on' : ''}" data-studio-art-count="${n}">${n} itens</button>`).join('')}
              </div>`
    const packageOptions = () => `
              <label>Pacote do carrossel</label>
              <div>
                <label class="check studio-check"><input type="checkbox" data-studio-cover-slide ${st.coverSlide ? 'checked' : ''}>
                  Capa inicial (quantidade de capas: 0 ou 1; apresentação, sem ofertas)</label><span class="small muted" style="display:block;margin:2px 0 6px">Tema sugerido da capa, pelas categorias selecionadas: <b>${esc(coverThemeSuggestion())}</b> — mascote da capa só habilita com a capa marcada.</span>
                <label class="check studio-check"><input type="checkbox" data-studio-cta-slide ${st.ctaSlide ? 'checked' : ''}>
                  Contracapa final de CTA, liga/desliga (curta, comenta, compartilha, salva)</label>
              </div>
              <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:6px">
                <label class="small">Mascote da capa
                  <select data-studio-cover-mascot ${st.coverSlide ? '' : 'disabled'}>
                    ${[['lupi','🔎 Lupi'],['faro','🦊 Faro'],['olivia','🦉 Olívia']].map(([v,l]) => `<option value="${v}" ${coverMascotOf() === v ? 'selected' : ''}>${l}</option>`).join('')}
                  </select></label>
                <label class="small">Mascote do CTA final
                  <select data-studio-cta-mascot ${st.ctaSlide ? '' : 'disabled'}>
                    ${[['lupi','🔎 Lupi'],['faro','🦊 Faro'],['olivia','🦉 Olívia']].map(([v,l]) => `<option value="${v}" ${ctaMascotOf() === v ? 'selected' : ''}>${l}</option>`).join('')}
                  </select></label>
              </div>
              <p class="small muted" style="margin:4px 0 0">Capa e CTA entram na numeração dos slides e no ZIP único (arquivos soltos na raiz, nomes ordenáveis); sem bolinhas desenhadas, o Instagram mostra as dele.</p>`
    const footerPreview = (full) => `<p class="small muted" style="margin:4px 0 8px">Rodapé ${full ? 'completo' : 'curto'} deste slide: ${full
      ? `Sistema em fase BETA • Apoie o projeto no link da bio · @pricelens.ai • tinyurl.com/pricelens-ai · ${esc(HISTORY_NOTE)} · Conteúdo assistido por IA: imagens ilustrativas.`
      : '@pricelens.ai • tinyurl.com/pricelens-ai'}</p>`
    return `
    <div class="studio-head">
      <img class="logo-fixed" src="/logo.webp" alt="PriceLens.AI" width="52" height="52">
      <div><h1>Estúdio de Prompts</h1>
      <span class="small muted">@pricelens.ai · São Gotardo/MG · só admin · o prompt sai daqui, quem gera a arte é o Gemini</span></div>
      <span class="ai-badge">conteúdo assistido por IA</span>
    </div>
    <div class="studio-top">
    <div class="card studio-queue-card">
      <h3 style="margin-top:0">🎠 Fila de geração</h3>
      <p class="small muted" style="margin-top:0">Monte a fileira: escolha categoria + mascote e adicione.
        1 item = post único; 2 ou mais = carrossel com um prompt para cada imagem e legenda única curta, só com destaques fortes. Páginas de ofertas são definíveis, sem teto fixo de três.
        A fila fica salva: se estiver aguardando às 12:30, a vigia gera os rascunhos a partir das ofertas vigentes aprovadas.
        Cada oferta tem uma categoria principal única (Natal/Páscoa são etiqueta de ocasião), produto não repete entre slides, oferta travada na auditoria e em quarentena de classificação não entra.
        Critério em cascata declarado, começando por <b>${esc(criterionInfo().label)}</b> e completando com os outros degraus quando faltar (troque o primário no editor abaixo; vale para a fila e para a arte).</p>
      ${queueHTML()}
    </div>
    <div class="card studio-drafts-card">
      <h3 style="margin-top:0">📝 Rascunhos salvos</h3>
      <p class="small muted" style="margin-top:0">Conjuntos guardados na sua conta de admin: abra de qualquer aparelho,
        copie ou baixe prompt, legenda e kit de referências direto da lista, sem abrir, e marque como postado depois de publicar no Instagram.</p>
      ${draftsHTML()}
    </div>
    </div>
    ${auditStripHTML}
    <div class="studio-clean">
      <section class="card studio-step studio-step-1"><div class="step-head"><span class="step-num">1</span><div><h3>Tema e categoria</h3><p class="small muted">Escolha o assunto do post. Cada oferta tem uma categoria principal; Natal e Páscoa são etiqueta de ocasião. <span class="tip" title="Quarentena: oferta sem classificação fica fora da arte até ser classificada. Cascata: comparativo entre mercados, depois desconto do folheto, depois preço por unidade/kg.">ⓘ</span></p></div></div>
                  <div class="studio-field"><label>Categoria principal da arte ou etiqueta de ocasião</label>
            <p class="small muted" style="margin:2px 0 6px">Pelo calendário, hoje combina com
              <button type="button" class="chip" data-studio-seasonal="${esc(seasonalTheme())}">${esc(seasonalTheme())}</button></p>
            <select id="studio-theme">${THEME_CATEGORIES.map((c) =>
              `<option ${normalizeCategoryTheme(st.themeSel) === c ? 'selected' : ''}>${esc(c)} (${catCounts[c] || 0})</option>`).join('')}</select>
            <p class="small muted" style="margin:4px 0 0">Um produto, uma categoria principal: a que mais se adequa a ele. Chester é Carnes e Aves com etiqueta Natal; panetone é Padaria e Congelados com etiqueta Natal; farofa é Mercearia, nunca Hortifruti. A mesma associação vale na lista, na fila, na prévia, no prompt, na legenda e na aba Ofertas. Sem classificação, cai em quarentena e fica fora da arte.</p></div>
          <div class="studio-field"><label>Critério primário da cascata (explícito)</label>
            <div class="chip-row">${SELECTION_CRITERION_KEYS.map((k) =>
              `<button type="button" class="chip ${selectionCriterion() === k ? 'on' : ''}" data-studio-criterion="${k}">${esc(SELECTION_CRITERIA[k].label)}</button>`).join('')}</div>
            <p class="small muted" style="margin:4px 0 0">${esc(criterionDeclaration(items))}. A cascata preenche na ordem a partir do primário escolhido e cada card rotula o motivo de estar ali; comparativo só acima do piso de R$ 0,50 e 2% contra o 2º menor preço e a soma é só dos itens com comparativo.</p></div>
</section>
      <section class="card studio-step studio-step-2"><div class="step-head"><span class="step-num">2</span><div><h3>Tipo, formato, quantidade e organização</h3><p class="small muted">Escolha o tipo de arte, quantos produtos entram e como os cards se organizam. Post único é uma imagem; carrossel distribui o total entre as páginas, com capa e CTA contados à parte.</p></div></div>
                      <label>Tipo de arte</label>
              <div class="chip-row">
                ${Object.entries(ART_TYPES).map(([k, label]) => `<button type="button" class="chip ${st.artType === k ? 'on' : ''}" data-studio-art-type="${k}">${esc(label)}</button>`).join('')}
              </div>
              <p class="small muted" style="margin:4px 0 0">O tipo ajusta formato, layout e organização de uma vez; depois você pode mudar cada controle. Panfleto de um mercado/grupo combina com filtrar a lista por mercado no passo 3 e marcar as ofertas dele.</p>
                      <label>Formato</label>
              <div class="chip-row chip-row-2">
                <button class="chip ${st.format === 'unico' ? 'on' : ''}" data-studio-format="unico">Post único</button>
                <button class="chip ${st.format === 'carrossel' ? 'on' : ''}" data-studio-format="carrossel">Carrossel</button>
              </div>
              <label>Total de ofertas</label>
              <div class="row" style="align-items:center;gap:6px;flex-wrap:wrap">
                <button type="button" class="chip" data-studio-total-step="-1" ${st.totalOffers <= 1 ? 'disabled' : ''} aria-label="Diminuir total">−</button>
                <input type="number" min="1" max="50" step="1" value="${st.totalOffers}" data-studio-total-input style="width:64px" aria-label="Total de ofertas">
                <button type="button" class="chip" data-studio-total-step="1" ${st.totalOffers >= 50 ? 'disabled' : ''} aria-label="Aumentar total">+</button>
                ${ART_COUNTS.map((n) => `<button type="button" class="chip ${st.totalOffers === n ? 'on' : ''}" data-studio-total="${n}">${n} ofertas</button>`).join('')}
              </div>
              ${st.format === 'carrossel' ? `<label>Páginas de ofertas</label>
              <div class="row" style="align-items:center;gap:6px;flex-wrap:wrap">
                <button type="button" class="chip" data-studio-pages-step="-1" ${st.offerPages <= 1 ? 'disabled' : ''} aria-label="Diminuir páginas">−</button>
                <input type="number" min="1" max="10" step="1" value="${st.offerPages}" data-studio-pages-input style="width:64px" aria-label="Páginas de ofertas">
                <button type="button" class="chip" data-studio-pages-step="1" ${st.offerPages >= 10 ? 'disabled' : ''} aria-label="Aumentar páginas">+</button>
              </div>
              ${packageOptions()}` : ''}
              <div class="studio-field"><label>Critério de organização dos cards</label>
                <select id="studio-order-by">
                  ${Object.entries(ORDER_OPTIONS).map(([k, label]) => `<option value="${k}" ${st.orderBy === k ? 'selected' : ''}>${esc(label)}</option>`).join('')}
                </select>
                <p class="small muted" style="margin:4px 0 0">Vale para prévia, prompt, legenda e pacote, na ordem final dos cards. O critério de seleção da cascata continua no passo 1.</p></div>
              <p class="small muted" style="margin:4px 0 0">${st.format === 'carrossel'
                ? `Distribuição: <b>${items.length} ofertas em ${carouselPlan(items.length).length} páginas de ofertas (${carouselPlan(items.length).map((p) => p.end - p.start).join('/')})</b>${packageExtras() ? `, mais ${packageExtras()} slide${packageExtras() > 1 ? 's' : ''} de capa/CTA, total ${carouselPlan(items.length).length + packageExtras()} slides na numeração` : ''}.`
                : `A arte mostra ${items.length} de ${st.totalOffers} ofertas pedidas${leftOut ? `; ${leftOut} marcada${leftOut > 1 ? 's ficam' : ' fica'} de fora` : ''}.`}</p>
              ${st.selectedIds === null && items.length < st.totalOffers ? `<div class="notice err" style="margin:8px 0"><b>⚠️ Quantidade pedida não alcançada:</b> a cascata inteira achou ${items.length} de ${st.totalOffers} ofertas em ${esc(st.themeSel)} sem repetir produto. Reduza o total, junte categorias ou troque o tema — nada é inventado para preencher.</div>` : ''}
            </section>
      <section class="card studio-step studio-step-3"><div class="step-head"><span class="step-num">3</span><div><h3>Seleção e prévia</h3><p class="small muted">À esquerda, as ofertas disponíveis e as marcadas. À direita, exatamente os cards que vão para a arte, na ordem da cascata.</p></div></div>
        <div class="studio-step3">        <div class="card">
          <h3 style="margin-top:0">Ofertas selecionadas para a arte: ${items.length}</h3>
          <p class="small muted" style="margin-top:0"><b>${items.length} selecionadas</b> de <b>${cands.length} candidatas automáticas</b> no tema (elegíveis na cascata, sem trava de auditoria, sem quarentena e sem repetir produto). A categoria tem <b>${catCounts[normalizeCategoryTheme(st.themeSel)] || 0} ofertas disponíveis</b> no pool vigente deduplicado; a diferença são ofertas fora da cascata automática ou repetidas do mesmo produto+quantidade.${leftOut ? ` ${leftOut} marcada${leftOut > 1 ? 's ficam' : ' fica'} fora da arte pela quantidade escolhida.` : ''}</p>
          <div class="studio-field"><label>Filtrar a lista por categoria (não muda o tema do passo 1)</label>
            <select id="studio-list-cat">
              <option value="" ${activeListCat() === '' ? 'selected' : ''}>Todas as categorias (${pool.length})</option>
              ${THEME_CATEGORIES.map((c) =>
                `<option value="${esc(c)}" ${activeListCat() === c ? 'selected' : ''}>${esc(c)} (${catCounts[c] || 0})</option>`).join('')}
            </select></div>
          <div class="studio-filters-row">
            <div class="studio-field"><label>Buscar produto ou marca</label>
              <input id="studio-list-text" type="search" value="${esc(st.listText)}" placeholder="ex.: panetone"></div>
            <div class="studio-field" style="flex:1 1 140px"><label>Mercado</label>
              <select id="studio-list-market">
                <option value="" ${!st.listMarket ? 'selected' : ''}>Todos os mercados</option>
                ${marketOptions.map((m) =>
                  `<option value="${esc(m.id)}" ${st.listMarket === m.id ? 'selected' : ''}>${esc(m.name)} (${m.n})</option>`).join('')}
              </select></div>
            <div class="studio-field" style="flex:1 1 140px"><label>Ordenar por</label>
              <select id="studio-list-sort">
                ${[['criterio', 'Critério escolhido'], ['economia', 'Maior economia vs 2º preço'],
                  ['desconto', 'Maior desconto'], ['preco', 'Menor preço'],
                  ['validade', 'Vence primeiro']].map(([v, l]) =>
                  `<option value="${v}" ${st.listSort === v ? 'selected' : ''}>${l}</option>`).join('')}
              </select></div>
          </div>
          <div class="row" style="align-items:center;gap:8px;flex-wrap:wrap">
            <label class="check studio-check"><input type="checkbox" id="studio-only-new" ${st.onlyNew ? 'checked' : ''}>
              Novas ofertas (incluídas há até 72h)</label>
            <button type="button" class="btn ghost narrow" id="studio-list-clear">Limpar filtros</button>
          </div>
                    ${lockedManual.length ? `<div class="notice err" style="margin:10px 0"><b>🔒 Oferta travada na auditoria na seleção manual:</b>
            ${lockedManual.map((o) => `<span style="display:block;margin-top:4px"><b>${esc(o.product)} ${o.qty}${esc(o.unit)}</b>${o.brand ? ' ' + esc(o.brand) : ''} — ${esc(lockOf(o).alert || lockOf(o).issues[0]?.message || 'divergência para auditar')} ${auditBtn(o)} <button type="button" class="chip" data-studio-remove-locked="${o.id}">Tirar da seleção</button></span>`).join('')}
            <span class="small" style="display:block;margin-top:4px">Ela NÃO entra no prompt nem na arte até você auditar no folheto e limpar a trava. Copiar prompt, salvar rascunho e baixar pacote ficam bloqueados enquanto ela estiver selecionada, para nada sair faltando em silêncio.</span></div>` : ''}
          ${repeated.length ? `<div class="notice err" style="margin:10px 0"><b>⚠️ Produto repetido na seleção manual:</b> ${repeated.map((r) => `${esc(r.o.product)} ${r.o.qty}${esc(r.o.unit)}`).join(', ')} aparece mais de uma vez (mesmo produto+quantidade, marca/mercado não importam). Seleção automática nunca repete; se foi de propósito, confira os slides antes de gerar — nas repetições o destaque fica como você escolheu e pode não ser o menor preço do equivalente.</div>` : ''}
          ${ineligibleManual.length ? `<div class="notice" style="margin:10px 0"><b>⚠️ Fora da cascata:</b> ${ineligibleManual.length} de ${items.length} itens marcados manualmente não entram em nenhum degrau da cascata (${ineligibleManual.map((r) => esc(r.o.product)).join(', ')}). Eles ficam na arte porque você marcou, mas o subtítulo e a legenda declaram a conta só dos elegíveis/comparativo válido.</div>` : ''}
          <p class="small muted" style="margin:4px 0 8px">${list.length} oferta${list.length === 1 ? '' : 's'} no filtro${list.length > listShown.length ? ` · mostrando as ${listShown.length} primeiras` : ''} · ${selected.length} marcada${selected.length === 1 ? '' : 's'}${selectedOutsideList ? ` · ${selectedOutsideList} marcada${selectedOutsideList > 1 ? 's' : ''} fora do filtro (continua${selectedOutsideList > 1 ? 'm' : ''} na arte)` : ''}. Filtrar não desmarca nada.</p>
          ${listShown.length ? listShown.map((r) => `
            <label class="studio-pick">
              <input type="checkbox" data-studio-pick="${r.o.id}" ${selected.some((x) => x.o.id === r.o.id) ? 'checked' : ''}>
              <span class="grow"><b>${esc(r.o.product)} ${r.o.qty}${esc(r.o.unit)}</b>
                <span class="badge info" title="Categoria principal única">${esc(r.category)}${r.subcategory ? ` · ${esc(r.subcategory)}` : ''}</span>${(r.occasions || []).map((t) => `<span class="badge ok" title="Etiqueta de ocasião">🎄 ${esc(t)}</span>`).join('')}${r.cascadeTier ? `<span class="badge ok">${esc(CASCADE_TIERS.find((t) => t.key === r.cascadeTier)?.label || r.cascadeTier)}</span>` : '' }
                ${r.condition ? `<span class="badge warn">🏷️ ${isClubCondition(r.o) ? 'só no clube' : esc(r.condition)}</span>` : ''}
                ${r.alert ? `<span class="badge warn">📌 ${esc(r.alert)}</span>` : ''}
                ${r.disc >= 1 ? `<span class="badge ok">−${r.disc.toFixed(0)}% anunciado no folheto</span>` : ''}${rivalSavingOf(r) > 0 ? `<span class="badge ok">economize ${money(rivalSavingOf(r))} vs 2º menor preço</span>` : ''}${eligibleForCriterion(r) ? '' : `<span class="badge warn">fora da cascata</span>`}
                <span class="rival">${esc(shortMarket(r.o.marketId))}${r.valid ? ` · até ${fmtDate(r.valid)}` : ' · validade não especificada'}${selected.some((x) => x.o.id === r.o.id) && !items.some((x) => x.o.id === r.o.id) ? ' · marcada, mas fora da arte pela quantidade escolhida' : ''}</span>
                ${rivalHtml(r)}
                ${auditOfferIssues(r.o, { sourceText: r.o.sourceText || '' }).length
                  ? `<span class="badge warn">⚠️ ${esc(auditOfferIssues(r.o, { sourceText: r.o.sourceText || '' })[0].message)}</span>` : ''}
                <br>${auditBtn(r.o)}</span>
              <span class="price">${money(r.o.price)}</span>
            </label>`).join('')
          : `<p class="small muted">Nenhuma oferta vigente com esses filtros${activeListCat() ? ` em ${esc(activeListCat())}` : ''}${st.onlyNew ? ' nas últimas 72h' : ''} — nada é inventado para preencher. Limpe os filtros para ver tudo.</p>`}
        </div>
      <section class="studio-out">
        <div class="card">
          <h3 style="margin-top:0">Prévia: cards que vão para a arte <span class="ai-badge">IA</span></h3>
          ${items.length ? (st.format === 'carrossel' && carouselPlan(items.length).length + packageExtras() > 1
            ? [
                ...(st.coverSlide ? [`<p class="small muted" style="margin:8px 0 4px"><b>Slide 1/${carouselPlan(items.length).length + packageExtras()} (capa inicial com ${esc(MASCOT_NAME[coverMascotOf()])})</b> — apresentação da edição, sem ofertas; deslize para ver</p>${footerPreview(false)}`] : []),
                ...carouselPlan(items.length).map((p, si) => `
              <p class="small muted" style="margin:8px 0 4px"><b>Slide ${si + 1 + packageOffset()}/${carouselPlan(items.length).length + packageExtras()}</b> — itens ${p.start + 1} a ${p.end} de ${items.length}</p>
              <div class="studio-cards ${st.layout}">${items.slice(p.start, p.end).map((r, i) => previewCard(r, p.start + i)).join('')}</div>
              ${footerPreview(!st.ctaSlide && si === carouselPlan(items.length).length - 1)}`),
                ...(st.ctaSlide ? [`<p class="small muted" style="margin:8px 0 4px"><b>Slide ${carouselPlan(items.length).length + packageExtras()}/${carouselPlan(items.length).length + packageExtras()} (CTA final com ${esc(MASCOT_NAME[ctaMascotOf()])})</b> — curta, comenta, compartilha e salva; confira comparativo e folheto original no site</p>${footerPreview(true)}`] : []),
              ].join('')
            : `<div class="studio-cards ${st.layout}">${items.map((r, i) => previewCard(r, i)).join('')}</div>${footerPreview(true)}`)
            : '<p class="small muted">Nenhuma oferta elegível na categoria/etiqueta escolhida pela cascata, sem trava de auditoria e sem quarentena — nada é inventado para preencher. Troque o critério/categoria ou marque manualmente na lista.</p>'}
        </div>
      </section>
</div></section>
      <section class="card studio-step studio-step-4"><div class="step-head"><span class="step-num">4</span><div><h3>Arte, mascote e textos</h3><p class="small muted">Mascote, diagramação e textos do post. Logo e paleta são fixas.</p></div></div>
          <div class="row studio-mascot-row">
            <span class="mascot-frame studio-mascot-preview">
              <img src="/anim/${mascotAnimFile}.jpg" alt="${esc(mascotName())}" decoding="async">
            </span>
            <div>
              <label style="margin-top:0">Mascote</label>
              <div class="chip-row chip-row-3">
                <button class="chip ${st.mascot === 'lupi' ? 'on' : ''}" data-studio-mascot="lupi">🔎 Lupi</button>
                <button class="chip ${st.mascot === 'faro' ? 'on' : ''}" data-studio-mascot="faro">🦊 Faro</button>
                <button class="chip ${st.mascot === 'olivia' ? 'on' : ''}" data-studio-mascot="olivia">🦉 Olívia</button>
              </div>
              <label>Layout</label>
              <div class="chip-row chip-row-2">
                <button class="chip ${st.layout === 'grade' ? 'on' : ''}" data-studio-layout="grade">Grade</button>
                <button class="chip ${st.layout === 'pilha' ? 'on' : ''}" data-studio-layout="pilha">Pilha</button>
              </div></div></div>

          <div class="studio-field"><label>Referência de layout (anexo 1 do Gemini)</label>
            <img class="studio-ref-preview" src="${st.customRef?.dataUrl || '/studio-ref-layout.jpg'}"
              alt="Referência de layout ${st.customRef ? 'personalizada' : 'padrão aprovada'}" decoding="async">
            <p class="small muted" style="margin:2px 0 6px">${st.customRef
              ? `Usando a referência anexada${st.customRef.name ? ` (${esc(st.customRef.name)})` : ''}: só a diagramação muda no prompt; mascote, logo, paleta grafite/dourado/laranja e a proposta atual ficam.`
              : 'Layout padrão aprovado. Anexe outra diagramação (ex.: uma referência do Pinterest) para o prompt incorporá-la mantendo mascote, logo, paleta e a proposta atual.'}</p>
            <div class="studio-ref-actions">
              <input type="file" id="studio-ref-file" accept="image/*" aria-label="Anexar nova referência de layout">
              ${st.customRef ? '<button type="button" class="btn ghost narrow" id="studio-ref-reset">Restaurar padrão</button>' : ''}
            </div></div>
          <div class="row" style="align-items:center;gap:8px;margin:4px 0 2px">
            <button type="button" class="btn ghost narrow" data-studio-suggest-all>🎲 Sugerir conjunto</button>
            <span class="small muted">título + subtítulo + rodapé combinando com tema, mascote e ofertas reais; cada campo também gira sozinho</span></div>
          <div class="studio-field"><label>Título da oferta</label>
            <div class="row"><textarea id="studio-custom-title" class="auto-grow" rows="1" maxlength="60"
              placeholder="${esc(suggestPreviewTitle(items))}">${esc(st.customTitle)}</textarea>${suggestBtn('title')}</div></div>
          <div class="studio-field"><label>Subtítulo / chamada</label>
            <div class="row"><textarea id="studio-custom-subtitle" class="auto-grow" rows="1" maxlength="90"
              placeholder="${esc(effectiveSubtitle(items, subtitleOptions(items)[0] || ''))}">${esc(st.customSubtitle)}</textarea>${suggestBtn('subtitle')}</div>
            <p class="small muted" style="margin:4px 0 0">Subtítulo que vai para a arte: ${esc(effectiveSubtitle(items, st.customSubtitle.trim() || subtitleOptions(items)[0] || ''))}</p></div>
          <div class="studio-datetime">
            <div class="studio-field"><label>Data</label>
              <div class="row"><input id="studio-date" type="date" value="${esc(baseDate())}">${suggestBtn('date')}</div></div>
            <div class="studio-field"><label>Horário</label>
              <div class="row"><input id="studio-time" type="time" value="${esc(artTime())}">${suggestBtn('time')}</div></div>
          </div>
          <div class="studio-field"><label>Rodapé / CTA</label>
            <div class="row"><textarea id="studio-footer" class="auto-grow" rows="1"
              placeholder="@pricelens.ai • tinyurl.com/pricelens-ai">${esc(st.footerText)}</textarea>${suggestBtn('footer')}</div></div>
          <div class="studio-field"><label>Ajustes e detalhes do prompt final (campo aberto)</label>
            <textarea id="studio-custom-adjustments" rows="4" maxlength="2000"
              placeholder="Ex.: destacar o preço do grupo com selo maior; mais respiro entre os cards; mascote um pouco maior; fundo com brilho dourado mais forte nas bordas; título em caixa alta">${esc(st.customAdjustments)}</textarea>
            <div class="row" style="align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px">
              <button type="button" class="btn ghost narrow" id="studio-optimize-adjustments">✨ Otimizar ajustes</button>
              ${st.customAdjustments.trim() ? '<button type="button" class="btn ghost narrow" id="studio-clear-adjustments">Limpar ajustes</button>' : ''}
              <span class="small muted">Escreva livre, um ajuste por linha. O especialista estrutura por layout/design/texto/destaque e inclui no prompt final, sem mudar preço, validade, condição, mercado, logo, mascote, paleta ou rodapé.</span>
            </div>
            ${effectiveAdjustments().text ? `<label style="margin-top:10px">Versão otimizada que entra no prompt</label>
              <textarea id="studio-optimized-adjustments" rows="${Math.min(8, effectiveAdjustments().text.split('\n').length + 1)}" readonly>${esc(effectiveAdjustments().text)}</textarea>
              ${effectiveAdjustments().optimized ? '' : '<p class="small muted" style="margin:4px 0 0">Prévia otimizada automática; toque em Otimizar ajustes para fixar esta versão.</p>'}` : ''}
            ${effectiveAdjustments().excluded.length ? `<p class="small" style="color:var(--yellow);margin:6px 0 0">⚠️ Fora do prompt por conflito com dados/identidade: ${esc(effectiveAdjustments().excluded.join(' · '))}</p>` : ''}
          </div>
          <p class="small muted">Logo e paleta grafite/dourado/laranja são fixas. Preços, mercados e
            validades vêm das ofertas vigentes; comparativo só com mesmo produto + quantidade em outro mercado. O rodapé segue o padrão dinâmico por formato/slide.</p>
      </section>
      <section class="card studio-step studio-step-5"><div class="step-head"><span class="step-num">5</span><div><h3>Conferência e gerar pacote</h3><p class="small muted">Antes de gerar, o especialista confere quantidade, tipo, organização, densidade, condição, validade, ajustes e rodapé. Depois copie o prompt para o Gemini ou baixe o pacote; no carrossel, gere um slide por vez, na ordem dos arquivos.</p></div></div>
                  <div class="notice" style="margin:0 0 12px"><b>🔎 Conferência do especialista antes de gerar</b>
                    ${specialistReview(items).map((r) => `<span style="display:block;margin-top:4px">${r.level === 'block' ? '⛔' : r.level === 'warn' ? '⚠️' : '✅'} ${esc(r.text)}</span>`).join('')}
                  </div>
                  <label>Prompt para o Gemini (instruções em inglês, textos da arte em português; anexos: ${st.customRef ? 'layout personalizado' : 'layout aprovado'} + folha do mascote${st.format === 'carrossel' ? '; carrossel vem em blocos, cole um bloco por slide' : ''})</label>
          <textarea id="studio-gemini-prompt" rows="14">${esc(st.geminiPrompt)}</textarea>
          <div class="community-actions" style="margin-top:10px">
            <button class="btn narrow" id="studio-copy-prompt" ${lockedManual.length ? 'disabled title="Oferta travada na auditoria na seleção"' : ''}>Copiar prompt</button>
            <button class="btn narrow" id="studio-save-draft" ${lockedManual.length || st.savingDraft || (st.openDraftId && !draftDirty) ? 'disabled' : ''}>${saveDraftLabel}</button>
            <button class="btn ghost narrow" id="studio-download-kit">⬇️ Kit de referências</button>
            ${st.format === 'carrossel' ? `<button class="btn narrow" id="studio-download-package" ${lockedManual.length ? 'disabled title="Oferta travada na auditoria na seleção"' : ''}>⬇️ Baixar pacote do carrossel (.zip)</button>` : ''}
            <button class="btn ghost narrow" id="studio-regen-prompt">Regerar</button>
          </div>
          <details><summary>Prompt curto (arte / Midjourney)</summary>
            <textarea id="studio-short-prompt" rows="5" readonly>${esc(shortPrompt)}</textarea>
            <button class="btn ghost narrow" id="studio-copy-short" ${lockedManual.length ? 'disabled title="Oferta travada na auditoria na seleção"' : ''}>Copiar prompt curto</button>
          </details>
          <details><summary>Legenda + hashtags</summary>
            <textarea id="studio-caption" rows="10">${esc(st.caption)}</textarea>
            <div class="community-actions" style="margin-top:10px">
              <button class="btn narrow" id="studio-copy-caption">Copiar legenda</button>
              <button class="btn ghost narrow" id="studio-regen-caption">Regerar legenda</button>
            </div>
          </details>
</section>
    </div>`
  }

  // ---------- rascunhos salvos (Supabase, só admin) ----------
  // Jackson pediu em 23/12: acessar os conjuntos direto pelo site, de
  // qualquer aparelho logado como admin, sem depender do Muse.
  const MASCOT_LABEL = { lupi: '🔎 Lupi', faro: '🦊 Faro', olivia: '🦉 Olívia' }
  async function loadDrafts() {
    const sb = ctx.getSb?.()
    if (!sb || !ctx.isAdmin?.()) { st.drafts = []; return }
    const { data, error } = await sb.from('studio_drafts')
      .select('*').order('created_at', { ascending: false }).limit(100)
    if (error) { st.drafts = []; st.draftsError = error.message; return }
    st.drafts = data || []
    st.draftsError = ''
    // Carrossel pronto: os conjuntos de hoje com os 3 mascotes já vêm
    // agrupados na ordem Lupi -> Faro -> Olívia (pedido de Jackson em
    // 23/12); se ele mexer na seleção, a escolha dele manda.
    if (!st.carouselTouched) {
      const today = todayISO()
      const picked = []
      for (const m of ['lupi', 'faro', 'olivia']) {
        const d = st.drafts.find((x) => x.mascot === m &&
          (x.art_date === today || String(x.created_at || '').slice(0, 10) === today))
        if (d) picked.push(d.id)
      }
      if (picked.length >= 2) st.carouselIds = picked
    }
  }

  // ---------- fila de geração (Jackson, 23/12) ----------
  async function loadQueue() {
    const sb = ctx.getSb?.()
    if (!sb || !ctx.isAdmin?.()) { st.queue = []; return }
    const { data, error } = await sb.from('studio_generation_queue')
      .select('*').order('position', { ascending: true })
      .order('created_at', { ascending: true }).limit(20)
    if (error) { st.queue = []; st.queueError = error.message; return }
    st.queue = data || []; st.queueError = ''
  }
  // Sugestão automática de carrossel do dia (26/12, pedido de Jackson):
  // pontua as categorias pelas ofertas vigentes LIMPAS do dia — o pool
  // já exclui vencida, alerta, quarentena e trava de auditoria e já
  // deduplica por produto+quantidade; aqui saem também as condicionadas
  // (clube/grupo/pack) e sem quantidade informada. Economia comparável
  // é a do comparativo honesto (mesmo tipo+quantidade+mesma marca,
  // piso R$ 0,50 e 2%): menor fora do grupo não pontua, segue só como
  // nota ⚠️ Há menor. A sugestão preenche fila + formulário e para aí:
  // nada é gerado nem postado, e Jackson edita tudo antes de gerar.
  function carouselSuggestionData() {
    const clean = cachedPool().filter((r) => !r.condition && !qtyUnknown(r))
    const seasonal = seasonalTheme()
    const dayCategory = dayPlan().preset.category
    const categories = []
    for (const theme of THEME_CATEGORIES) {
      const rows = clean.filter((r) => themeMatch(r, theme))
      if (!rows.length) continue
      const comparable = rows.filter((r) => rivalSavingOf(r) > 0)
      const totalSaving = comparable.reduce((a, r) => a + rivalSavingOf(r), 0)
      // Cascata com folga (40) para o Top 10 se recompor quando um
      // slide anterior já usou parte dos produtos da categoria.
      const cascade = cascadeSelect(rows, 40)
      categories.push({ theme, cleanCount: rows.length,
        comparableCount: comparable.length, totalSaving,
        avgSaving: comparable.length ? totalSaving / comparable.length : 0,
        seasonal: theme === seasonal || theme === dayCategory,
        items: cascade.items.map((r) => ({ key: productKeyOf(r.o),
          saving: rivalSavingOf(r),
          expiringSoon: Boolean(r.valid && r.daysLeft <= 2) })) })
    }
    return { categories, ranking: rankCarouselCategories(categories, 10),
      slides: pickCarouselSlides(categories, { maxSlides: 3, perSlide: 10 }) }
  }
  async function applyCarouselSuggestion() {
    if (st.suggestingCarousel) return
    // Top 10 por maior economia comparável: o critério primário da
    // cascata vira economia (editável depois, no passo 1 do editor).
    st.selectionCriterion = 'economia'
    const { ranking, slides } = carouselSuggestionData()
    if (!slides.length) {
      toast('Sem ofertas limpas suficientes hoje para sugerir um carrossel.')
      rerender(); return
    }
    const queueNow = st.queue || []
    if (queueNow.length && !confirm(
      `Substituir a fila atual (${queueNow.length} ${queueNow.length === 1 ? 'item' : 'itens'}) pela sugestão do dia (${slides.length} slides de ofertas + capa + contracapa)? Os rascunhos já gerados ficam.`)) {
      toast('Sugestão não aplicada: fila atual mantida.')
      return
    }
    st.suggestingCarousel = true
    // Formulário do editor acompanha o primeiro slide; título,
    // subtítulo e rodapé voltam ao automático para não herdar texto
    // de outra categoria, e rascunho aberto é fechado para a
    // sugestão nunca sobrescrever um rascunho salvo sem querer.
    st.format = 'carrossel'; st.artType = 'carrossel-categoria'
    st.artCount = 10; st.totalOffers = 10; st.offerPages = slides.length
    st.themeSel = slides[0].theme; st.mascot = slides[0].mascot
    st.queueTheme = slides[0].theme; st.queueMascot = slides[0].mascot
    st.coverSlide = true; st.ctaSlide = true
    st.coverMascot = 'lupi'; st.ctaMascot = 'olivia'
    st.selectedIds = null; st.onlyNew = false; st.focusTheme = ''
    st.customTitle = ''; st.customSubtitle = ''; st.footerText = ''
    st.promptDirty = false; st.captionDirty = false
    st.openDraftId = null; st.openDraftSnapshot = ''
    st.suggestion = { at: new Date().toISOString(), slides, ranking,
      coverSlide: true, ctaSlide: true }
    let queueOk = false
    const sb = ctx.getSb?.()
    if (sb && ctx.isAdmin?.()) {
      if (queueNow.length) {
        const { error } = await sb.from('studio_generation_queue')
          .delete().neq('id', '00000000-0000-0000-0000-000000000000')
        if (!error) st.queue = []
      }
      if (!st.queue?.length) {
        queueOk = await queueInsert(slides.map((s) =>
          ({ theme: s.theme, mascot: s.mascot })))
      }
    }
    st.suggestingCarousel = false
    rerender()
    toast(queueOk
      ? `Carrossel do dia sugerido: ${slides.map((s) => s.theme).join(' + ')} + capa e contracapa 🎠 Edite o que quiser antes de gerar.`
      : 'Sugestão montada no formulário, mas não consegui salvar na fila. Confira a conexão e adicione os slides manualmente.')
  }
  function suggestionHTML() {
    const sug = st.suggestion
    if (!sug) return ''
    const totalSlides = sug.slides.length +
      (sug.coverSlide ? 1 : 0) + (sug.ctaSlide ? 1 : 0)
    const slideLine = (s, i) => `<div class="studio-draft">
        <div class="grow"><b>Slide ${i + 1 + (sug.coverSlide ? 1 : 0)}/${totalSlides} · ${esc(MASCOT_LABEL[s.mascot] || s.mascot)} · ${esc(s.theme)}</b>
          <span class="badge ok">score ${s.score.toFixed(0)}/100</span>
          <span class="rival" style="display:block">Top ${s.topCount} por maior economia comparável: ${s.comparableTop} com comparativo válido somando ${money(s.topSaving)} contra o 2º menor preço${s.comparableTop ? ` (média de ${money(s.topAvgSaving)} por item)` : ''} · ${pl(s.cleanCount,'oferta limpa vigente','ofertas limpas vigentes')} na categoria, ${s.comparableCount} comparáveis no total (${money(s.totalSaving)})${s.expiringSoonTop ? ` · ${s.expiringSoonTop} do Top vencendo em até 2 dias` : ''}${s.seasonal ? ' · combina com o calendário do dia' : ''}</span></div>
      </div>`
    const rankingLines = sug.ranking.slice(0, 6).map((r) =>
      `${esc(r.theme)} ${r.score.toFixed(0)} (${r.cleanCount} limpas · Top 10 soma ${money(r.topSaving)})`).join(' · ')
    return `<div class="notice" style="margin:8px 0">
      <b>✨ Sugestão do dia aplicada à fila e ao formulário — nada gerado nem postado.</b>
      <span class="small" style="display:block;margin-top:4px">Capa inicial: <b>1</b> (${esc(MASCOT_LABEL[coverMascotOf()] || 'Lupi')}, apresentação sem ofertas) · ${sug.slides.length} slides de ofertas (Top 10 por maior economia comparável, sem repetir produto) · contracapa final de CTA: <b>ligada</b> (${esc(MASCOT_LABEL[ctaMascotOf()] || 'Olívia')}) = <b>${totalSlides} slides</b> no total. Quantidade de capas (0 ou 1) e contracapa liga/desliga continuam nos checkboxes do pacote abaixo; categoria, mascote, ordem e itens por slide também são editáveis antes de gerar.</span>
      ${sug.slides.map(slideLine).join('')}
      <span class="small muted" style="display:block;margin-top:6px">Como pontuou (0-100): economia total do Top 10 (35) + economia média comparável (20) + quantidade de ofertas limpas (20) + itens com comparativo válido (15) + urgência de validade (5) + calendário do dia (5). Só oferta vigente limpa conta: sem alerta, sem quarentena, sem trava de auditoria, sem preço de clube/grupo/pack; economia só do mesmo tipo + quantidade + mesma marca, acima do piso. Ranking do dia: ${rankingLines}.</span>
    </div>`
  }
  function queueHTML() {
    if (st.queue === null) return '<p class="small muted">Carregando fila…</p>'
    if (st.queueError) return `<p class="small muted">Não consegui carregar a fila (${esc(st.queueError)}).</p>`
    const q = st.queue
    // Prévia da cascata por slide, na ordem da fila e sem repetir
    // produto entre slides: pool por degrau, quantos entram e
    // quantos faltam para o pedido, antes de gerar qualquer rascunho.
    const previewUsed = new Set()
    const previews = q.map((item) => {
      const pv = cascadePreview(item.theme, st.artCount, previewUsed)
      for (const r of pv.items) previewUsed.add(productKeyOf(r.o))
      return pv
    })
    const shortSlides = previews.filter((pv) => pv.short > 0)
    const queueTotal = previews.reduce((a, pv) => a + pv.items.length, 0)
    const items = q.length ? q.map((item, i) => `
      <div class="studio-draft">
        <div class="grow"><b>${i + 1}. ${esc(MASCOT_LABEL[item.mascot] || item.mascot)} · ${esc(item.theme)}</b>
          <span class="badge ${item.status === 'gerado' ? 'ok' : 'warn'}">${item.status === 'gerado' ? '✅ rascunho gerado' : '⏳ aguardando geração'}</span>
          <span class="rival">${q.length + packageExtras() === 1 ? 'post único' : `slide ${i + 1 + packageOffset()}/${q.length + packageExtras()} do carrossel`}</span>
          <span class="rival" style="display:block">prévia da cascata: ${previews[i].items.length} de ${st.artCount} ofertas (${esc(cascadeComposition(previews[i].items) || 'nenhuma')}) · pool por degrau: ${CASCADE_TIERS.map((t) => `${esc(t.label)} ${previews[i].poolByTier[t.key] || 0}`).join(' · ')}${previews[i].short ? ` · ⚠️ faltam ${previews[i].short}` : ''}</span></div>
        <div class="community-actions">
          <button type="button" class="btn ghost narrow" data-queue-up="${item.id}" ${i === 0 ? 'disabled' : ''}>⬆️</button>
          <button type="button" class="btn ghost narrow" data-queue-down="${item.id}" ${i === q.length - 1 ? 'disabled' : ''}>⬇️</button>
          <button type="button" class="btn ghost narrow" data-queue-regen="${item.id}">🎲 Regerar este</button>
          <button type="button" class="btn ghost narrow" data-queue-remove="${item.id}">Remover</button>
        </div>
      </div>`).join('')
      : '<p class="small muted">Fila vazia. Adicione categoria + mascote abaixo ou use o preset de um toque.</p>'
    return `
      <div class="community-actions" style="margin:0 0 8px">
        <button type="button" class="btn narrow" id="studio-comparative-top10">🏆 Top 10 maior economia (comparativo)</button>
        <button type="button" class="btn narrow" id="studio-suggest-carousel" ${st.suggestingCarousel ? 'disabled' : ''}>${st.suggestingCarousel ? 'Analisando ofertas do dia…' : '✨ Sugerir carrossel do dia'}</button>
      </div>
      <p class="small muted" style="margin:0 0 8px">Analisa as ofertas vigentes limpas por categoria (quantidade + economia comparável média/total) e propõe 2-3 slides ordenados pela força do dia, com mascote por slide, capa inicial e contracapa de CTA, preenchendo a fila e o formulário. Nada é gerado nem postado: você edita categoria, mascote, capas e itens antes de gerar.</p>
      ${suggestionHTML()}
      <div class="row" style="align-items:end;gap:8px;flex-wrap:wrap">
        <div class="studio-field" style="flex:2 1 200px"><label>Categoria principal ou etiqueta</label>
          <select id="studio-queue-theme">${THEME_CATEGORIES.map((c) =>
            `<option ${normalizeCategoryTheme(st.queueTheme) === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
        <div class="studio-field" style="flex:1 1 140px"><label>Mascote</label>
          <select id="studio-queue-mascot">${[['lupi','🔎 Lupi'],['faro','🦊 Faro'],['olivia','🦉 Olívia']]
            .map(([v, l]) => `<option value="${v}" ${st.queueMascot === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <button type="button" class="btn narrow" id="studio-queue-add" ${q.length >= 10 ? 'disabled' : ''}>➕ Adicionar à fila</button>
      </div>
      <div style="margin:8px 0">
        <label>Itens por slide (1 a 10)</label>
        <div class="row" style="align-items:center;gap:6px;flex-wrap:wrap">
          <button type="button" class="chip" data-studio-art-count-step="-1" ${st.artCount <= 1 ? 'disabled' : ''} aria-label="Diminuir itens">−</button>
          <input type="number" min="1" max="10" step="1" value="${st.artCount}" data-studio-art-count-input style="width:64px" aria-label="Itens por slide">
          <button type="button" class="chip" data-studio-art-count-step="1" ${st.artCount >= 10 ? 'disabled' : ''} aria-label="Aumentar itens">+</button>
          ${ART_COUNTS.map((n) => `<button type="button" class="chip ${st.artCount === n ? 'on' : ''}" data-studio-art-count="${n}">${n} itens</button>`).join('')}
        </div>
        <p class="small muted" style="margin:4px 0 0">Total previsto: <b>${queueTotal} ofertas em ${q.length} página${q.length === 1 ? '' : 's'} de ofertas</b> (${st.artCount} por página${packageExtras() ? `, mais ${packageExtras()} slide${packageExtras() > 1 ? 's' : ''} de capa/CTA na numeração` : ''}). A fila é seleção AUTOMÁTICA pela cascata declarada e ignora os checkboxes do editor; no editor, a marcação manual é respeitada.</p>
        ${shortSlides.length ? `<div class="notice err" style="margin:8px 0"><b>⚠️ Quantidade pedida não alcançada em ${shortSlides.length} slide${shortSlides.length > 1 ? 's' : ''}:</b> nem a cascata inteira (comparativo, desconto do folheto e preço por unidade/kg) enche ${st.artCount} ofertas sem repetir produto. Reduza os itens por slide, junte categorias ou troque o tema do slide — ou aceite o slide menor sabendo:
          <label class="check studio-check"><input type="checkbox" data-studio-accept-short ${st.acceptShortSlides ? 'checked' : ''}> Aceito gerar com menos ofertas que o pedido nestes slides</label></div>` : ''}
        <label>Pacote do carrossel</label>
        <div>
          <label class="check studio-check"><input type="checkbox" data-studio-cover-slide ${st.coverSlide ? 'checked' : ''}>
            Capa inicial (quantidade de capas: 0 ou 1; apresentação, sem ofertas)</label><span class="small muted" style="display:block;margin:2px 0 6px">Tema sugerido da capa, pelas categorias selecionadas: <b>${esc(coverThemeSuggestion())}</b> — mascote da capa só habilita com a capa marcada.</span>
          <label class="check studio-check"><input type="checkbox" data-studio-cta-slide ${st.ctaSlide ? 'checked' : ''}>
            Contracapa final de CTA, liga/desliga (curta, comenta, compartilha, salva)</label>
        </div>
        <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:6px">
          <label class="small">Mascote da capa
            <select data-studio-cover-mascot ${st.coverSlide ? '' : 'disabled'}>
              ${[['lupi','🔎 Lupi'],['faro','🦊 Faro'],['olivia','🦉 Olívia']].map(([v,l]) => `<option value="${v}" ${coverMascotOf() === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select></label>
          <label class="small">Mascote do CTA final
            <select data-studio-cta-mascot ${st.ctaSlide ? '' : 'disabled'}>
              ${[['lupi','🔎 Lupi'],['faro','🦊 Faro'],['olivia','🦉 Olívia']].map(([v,l]) => `<option value="${v}" ${ctaMascotOf() === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select></label>
        </div>
        <p class="small muted" style="margin:4px 0 0">Capa e CTA entram na numeração e no ZIP único do carrossel (arquivos soltos na raiz, nomes ordenáveis); sem bolinhas desenhadas.</p>
      </div>
      <div class="community-actions" style="margin:8px 0">
        <button type="button" class="btn ghost narrow" id="studio-queue-preset">🎠 Preset: Lupi Natal + Faro Carnes + Olívia Hortifruti</button>
        <button type="button" class="btn ghost narrow" id="studio-queue-preset-day">📅 Preset do dia (calendário)</button>
        ${q.length ? '<button type="button" class="btn ghost narrow" id="studio-queue-clear">Limpar fila</button>' : ''}
      </div>
      ${items}
      <div class="community-actions" style="margin-top:10px">
        <button type="button" class="btn narrow" id="studio-queue-generate" ${!q.length || st.generatingQueue ? 'disabled' : ''}>
          ${st.generatingQueue ? 'Gerando…' : q.length + packageExtras() > 1 ? `✨ Gerar carrossel (${q.length + packageExtras()} slides)` : '✨ Gerar post único'}</button>
        <button type="button" class="btn ghost narrow" id="studio-queue-regenerate" ${!q.length || st.generatingQueue ? 'disabled' : ''}>🎲 Regerar conjunto</button>
      </div>
      <p class="small muted">Gerar cria/atualiza os rascunhos salvos abaixo já agrupados na ordem da fila, prontos para baixar o ZIP.
        Regerar gira título, subtítulo, rodapé e seleção sem repetir o conjunto anterior. Nada é postado automaticamente.</p>`
  }
  async function queueInsert(rows) {
    const sb = ctx.getSb?.(); if (!sb) return false
    const base = (st.queue || []).length
    const payload = rows.map((r, i) => ({ theme: r.theme, mascot: r.mascot,
      position: base + i, status: 'aguardando' }))
    const { data, error } = await sb.from('studio_generation_queue')
      .insert(payload).select()
    if (error) { toast('Não consegui salvar na fila.'); return false }
    st.queue = [...(st.queue || []), ...(data || [])]
      .sort((a, b) => a.position - b.position)
    return true
  }
  async function queuePersistOrder() {
    const sb = ctx.getSb?.(); if (!sb) return
    await Promise.all(st.queue.map((item, i) => {
      item.position = i
      return sb.from('studio_generation_queue')
        .update({ position: i, updated_at: new Date().toISOString() }).eq('id', item.id)
    }))
  }
  // Gera um rascunho a partir de um item da fila, com variedade real:
  // gira sugestões e título a cada geração, itens vigentes aprovados da
  // base (candidatos já excluem sinalizados e vencidos), rivalidade
  // mesmo produto+quantidade (marca pode variar), CTA e 5 hashtags.
  async function generateQueueItem(item, slideIdx, slideTotal, usedKeys = new Set()) {
    const sb = ctx.getSb?.(); if (!sb) throw new Error('sem Supabase')
    const keep = { themeSel: st.themeSel, mascot: st.mascot,
      selectedIds: st.selectedIds, customTitle: st.customTitle,
      customSubtitle: st.customSubtitle, footerText: st.footerText,
      format: st.format, artType: st.artType, orderBy: st.orderBy,
      customAdjustments: st.customAdjustments,
      optimizedAdjustments: st.optimizedAdjustments,
      adjustmentsOptimizedFor: st.adjustmentsOptimizedFor,
      adjustmentsExcluded: st.adjustmentsExcluded }
    try {
      st.themeSel = normalizeCategoryTheme(item.theme); st.mascot = item.mascot
      st.selectedIds = null; st.onlyNew = false
      st.artType = 'categoria'; st.orderBy = 'cascata'; st.customAdjustments = ''
      st.optimizedAdjustments = ''; st.adjustmentsOptimizedFor = ''; st.adjustmentsExcluded = []
      st.format = slideTotal + packageExtras() > 1 ? 'carrossel' : 'unico'
      st.titleVariant = (st.titleVariant || 0) + 1 + st.queueGenCount
      studioCache = { key: '', items: [], insights: [] }
      // Sem repetir produto entre slides/categorias da fila e sem
      // oferta travada na auditoria: candidatos já excluem os dois.
      const items = artItems(selectedItems(candidates(usedKeys)))
      if (!items.length) throw new Error(`sem ofertas elegíveis em ${st.themeSel} pela cascata (categoria principal/etiqueta, sem trava de auditoria, sem quarentena e sem repetir produto dos outros slides)`)
      for (const r of items) usedKeys.add(productKeyOf(r.o))
      const set = suggestSet(items, {
        title: st.customTitle, subtitle: st.customSubtitle, footer: st.footerText })
      st.customTitle = set.title
      st.customSubtitle = effectiveSubtitle(items, set.subtitle)
      st.footerText = set.footer
      // Cada item da fila é UM slide do carrossel de categorias (grade
      // completa daquela categoria), não a capa de 3 de uma seleção:
      // o prompt nasce já como slide, com rodapé curto nas páginas
      // intermediárias e completo só no último.
      const prompt = buildGeminiPrompt(items, slideTotal + packageExtras() > 1
        ? { slide: { role: 'draft', index: slideIdx + packageOffset(),
            total: slideTotal + packageExtras(), start: 0, end: items.length } }
        : {})
      const caption = top14Caption(items, { queueSlide: true })
      const payload = draftPayload(items, { prompt, caption })
      let draft
      if (item.draft_id) {
        const { data, error } = await sb.from('studio_drafts')
          .update(payload).eq('id', item.draft_id).select().single()
        if (error) throw error
        draft = data
      } else {
        const { data, error } = await sb.from('studio_drafts')
          .insert(payload).select().single()
        if (error) throw error
        draft = data
      }
      const { error: qErr } = await sb.from('studio_generation_queue')
        .update({ status: 'gerado', draft_id: draft.id,
          generated_at: new Date().toISOString(),
          updated_at: new Date().toISOString() }).eq('id', item.id)
      if (qErr) throw qErr
      item.status = 'gerado'; item.draft_id = draft.id
      st.drafts = [draft, ...(st.drafts || []).filter((d) => d.id !== draft.id)]
      return draft
    } finally {
      Object.assign(st, keep)
      studioCache = { key: '', items: [], insights: [] }
    }
  }
  async function generateQueue(onlyId = null) {
    if (st.generatingQueue || !(st.queue || []).length) return
    // Nunca gerar slide curto em silêncio: sem aceite explícito, para
    // antes e a prévia da fila mostra onde falta e o que fazer.
    if (!st.acceptShortSlides) {
      const used = new Set()
      const short = []
      for (const item of st.queue) {
        const pv = cascadePreview(item.theme, st.artCount, used)
        for (const r of pv.items) used.add(productKeyOf(r.o))
        if (pv.short > 0 && (!onlyId || item.id === onlyId)) {
          short.push(`${item.theme}: ${pv.items.length} de ${st.artCount}`)
        }
      }
      if (short.length) {
        toast(`Quantidade não alcançada (${short.join('; ')}). Reduza os itens por slide, junte categorias, troque o tema ou aceite o slide menor na prévia da fila.`)
        return
      }
    }
    st.generatingQueue = true; st.queueGenCount += 1; rerender()
    try {
      const targets = onlyId ? st.queue.filter((x) => x.id === onlyId) : st.queue
      const drafts = []
      // Produtos já usados nos outros slides não voltam neste carrossel.
      const usedKeys = new Set()
      if (onlyId) {
        for (const other of st.queue.filter((x) => x.id !== onlyId)) {
          const d = (st.drafts || []).find((x) => x.id === other.draft_id)
          for (const i of (d?.items || [])) usedKeys.add(productKeyOf(i))
        }
      }
      for (const item of targets) {
        drafts.push(await generateQueueItem(item,
          st.queue.indexOf(item), st.queue.length, usedKeys))
      }
      // Agrupa na ordem da fila para baixar o ZIP do carrossel direto.
      st.carouselTouched = true
      st.carouselIds = st.queue.map((x) => x.draft_id).filter(Boolean)
      toast(st.queue.length + packageExtras() > 1
        ? `Carrossel gerado: ${drafts.length} rascunhos de ofertas${st.coverSlide ? ' + capa' : ''}${st.ctaSlide ? ' + CTA final' : ''} prontos para baixar o ZIP único 🎠`
        : 'Post único gerado: rascunho pronto para baixar o ZIP ✨')
    } catch (e) {
      toast(`Não consegui gerar: ${e.message || e}`)
    } finally {
      st.generatingQueue = false; rerender()
    }
  }

  function draftsHTML() {
    if (st.drafts === null) return '<p class="small muted">Carregando rascunhos salvos…</p>'
    if (st.draftsError) return `<p class="small muted">Não consegui carregar os rascunhos (${esc(st.draftsError)}).
      <button type="button" class="btn ghost narrow" id="studio-drafts-retry">Tentar de novo</button></p>`
    if (!st.drafts.length) return '<p class="small muted">Nenhum rascunho salvo ainda. Monte o conjunto e toque em “💾 Salvar rascunho”.</p>'
    const sel = st.carouselIds.filter((id) => st.drafts.some((d) => d.id === id))
    const selDrafts = sel.map((id) => st.drafts.find((d) => d.id === id))
    const pkgSlides = sel.length + packageExtras()
    const canPackage = sel.length >= 1 && pkgSlides > 1
    const carouselBar = `
      <div class="studio-carousel-bar">
        <span class="small"><b>🎠 Carrossel (${pkgSlides} slides):</b> ${sel.length
          ? [st.coverSlide ? 'capa inicial' : '',
              ...selDrafts.map((d, i) => `${i + 1 + packageOffset()}. ${esc(MASCOT_LABEL[d.mascot] || d.mascot)} ${esc(d.theme || '')}`),
              st.ctaSlide ? 'CTA final' : ''].filter(Boolean).join(' → ')
          : 'marque os rascunhos abaixo, na ordem dos slides'}</span>
        <button type="button" class="btn narrow" id="studio-carousel-download" ${canPackage ? '' : 'disabled'}>⬇️ Baixar pacote do carrossel (.zip)</button>
        <button type="button" class="btn ghost narrow" id="studio-carousel-caption" ${canPackage ? '' : 'disabled'}>Copiar legenda do carrossel</button>
        ${sel.length ? '<button type="button" class="btn ghost narrow" id="studio-carousel-clear">Limpar seleção</button>' : ''}
      </div>
      <p class="small muted" style="margin:4px 0 10px">Um ZIP só, arquivos soltos na raiz com nomes ordenáveis, todos os slides numerados na ordem${st.coverSlide ? ', capa inicial' : ''}${st.ctaSlide ? ' e CTA final' : ''}, prompt de cada slide, referências, legenda única e leia-me. No Instagram, suba as artes geradas na mesma ordem: as bolinhas de paginação aparecem sozinhas.</p>`
    return carouselBar + st.drafts.map((d) => `
      <label class="check studio-check" style="margin:8px 0 0">
        <input type="checkbox" data-draft-carousel="${d.id}" ${sel.includes(d.id) ? 'checked' : ''}>
        🎠 Slide do carrossel${sel.includes(d.id) ? ` <b>(${sel.indexOf(d.id) + 1 + packageOffset()}/${sel.length + packageExtras()})</b>` : ''}
      </label>` + `
      <div class="studio-draft ${d.status === 'postado' ? 'posted' : ''}">
        <div class="grow">
          <b>${esc(d.title || d.theme || 'Sem título')}</b>
          <span class="badge ${d.status === 'postado' ? 'ok' : 'warn'}">${d.status === 'postado' ? '✅ postado' : '📝 rascunho'}</span>
          <span class="rival">${esc(MASCOT_LABEL[d.mascot] || d.mascot)} · ${esc(d.theme || 'sem tema')}${d.art_date ? ` · ${fmtDate(d.art_date)}${d.art_time ? ` às ${esc(d.art_time)}` : ''}` : ''}${Array.isArray(d.items) && d.items.length ? ` · ${d.items.length} itens` : ''}</span>
        </div>
        <div class="community-actions">
          <button type="button" class="btn narrow" data-draft-open="${d.id}">Abrir</button>
          <button type="button" class="btn narrow" data-draft-download-all="${d.id}">⬇️ Baixar tudo (.zip)</button>
          <button type="button" class="btn ghost narrow" data-draft-copy-prompt="${d.id}">Copiar prompt</button>
          <button type="button" class="btn ghost narrow" data-draft-copy-caption="${d.id}">Copiar legenda</button>
          <button type="button" class="btn ghost narrow" data-draft-download-prompt="${d.id}">⬇️ Prompt (.txt)</button>
          <button type="button" class="btn ghost narrow" data-draft-download-caption="${d.id}">⬇️ Legenda (.txt)</button>
          <button type="button" class="btn ghost narrow" data-draft-download-kit="${d.id}">⬇️ Kit de referências</button>
          <button type="button" class="btn ghost narrow" data-draft-posted="${d.id}">${d.status === 'postado' ? 'Voltar a rascunho' : 'Marcar postado'}</button>
          <button type="button" class="btn ghost narrow" data-draft-delete="${d.id}">Excluir</button>
        </div>
      </div>`).join('')
  }
  // Baixar do rascunho sem abrir (pedido de Jackson em 23/12): ZIP único
  // com nome sugestivo (categoria + data + horário + mascote, porque ele
  // faz mais de uma postagem no mesmo dia) contendo as duas referências
  // numeradas na ordem de anexar no Gemini, prompt e legenda em .txt.
  // ZIP montado aqui mesmo (método store, sem biblioteca nova).
  const slugify = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'rascunho'
  // Carimbo do nome: horário de atualização do rascunho convertido para
  // America/Sao_Paulo (ex.: 2026-12-23-06h30); sem updated_at, cai para
  // data/horário da arte e, por último, agora em São Paulo.
  const draftStamp = (d) => {
    const iso = d.updated_at || d.created_at
    const dt = iso ? new Date(iso) : null
    if (dt && !Number.isNaN(dt.getTime())) {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit',
        day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(dt).map((x) => [x.type, x.value]))
      return `${p.year}-${p.month}-${p.day}-${p.hour}h${p.minute}`
    }
    const time = String(d.art_time || artTime()).replace(':', 'h')
    return `${d.art_date || baseDate()}-${time}`
  }
  const draftBaseName = (d) =>
    `pricelens-${slugify(d.theme)}-${draftStamp(d)}-${slugify(d.mascot)}`
  const draftZipName = (d) => `${draftBaseName(d)}.zip`
  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.rel = 'noopener'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 4000)
  }
  const downloadText = (name, text) =>
    downloadBlob(new Blob([text || ''], { type: 'text/plain;charset=utf-8' }), name)
  const CRC_TABLE = (() => {
    const table = new Int32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      table[n] = c
    }
    return table
  })()
  const crc32 = (bytes) => {
    let crc = -1
    for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 0xff]
    return (crc ^ -1) >>> 0
  }
  function makeZip(files) { // files: [{name, bytes:Uint8Array}]
    const enc = new TextEncoder()
    const chunks = []
    const central = []
    let offset = 0
    for (const f of files) {
      const nameBytes = enc.encode(f.name)
      const crc = crc32(f.bytes)
      const local = new DataView(new ArrayBuffer(30))
      local.setUint32(0, 0x04034b50, true)
      local.setUint16(4, 20, true)
      local.setUint16(6, 0x0800, true) // nomes em UTF-8
      local.setUint32(14, crc, true)
      local.setUint32(18, f.bytes.length, true)
      local.setUint32(22, f.bytes.length, true)
      local.setUint16(26, nameBytes.length, true)
      chunks.push(new Uint8Array(local.buffer), nameBytes, f.bytes)
      const cen = new DataView(new ArrayBuffer(46))
      cen.setUint32(0, 0x02014b50, true)
      cen.setUint16(4, 20, true)
      cen.setUint16(6, 20, true)
      cen.setUint16(8, 0x0800, true)
      cen.setUint32(16, crc, true)
      cen.setUint32(20, f.bytes.length, true)
      cen.setUint32(24, f.bytes.length, true)
      cen.setUint16(28, nameBytes.length, true)
      cen.setUint32(42, offset, true)
      central.push(new Uint8Array(cen.buffer), nameBytes)
      offset += 30 + nameBytes.length + f.bytes.length
    }
    const centralSize = central.reduce((a, c) => a + c.length, 0)
    const end = new DataView(new ArrayBuffer(22))
    end.setUint32(0, 0x06054b50, true)
    end.setUint16(8, files.length, true)
    end.setUint16(10, files.length, true)
    end.setUint32(12, centralSize, true)
    end.setUint32(16, offset, true)
    return new Blob([...chunks, ...central, new Uint8Array(end.buffer)],
      { type: 'application/zip' })
  }
  async function downloadDraftZip(d) {
    try {
      const mascot = ['lupi', 'faro', 'olivia'].includes(d.mascot) ? d.mascot : 'lupi'
      const [layoutRes, mascotRes] = await Promise.all([
        fetch('/studio-ref-layout.jpg'), fetch(`/studio-mascote-${mascot}.jpg`),
      ])
      if (!layoutRes.ok || !mascotRes.ok) throw new Error('referência não encontrada')
      const enc = new TextEncoder()
      const zip = makeZip([
        { name: '1-layout-aprovado.jpg', bytes: new Uint8Array(await layoutRes.arrayBuffer()) },
        { name: `2-mascote-${mascot}.jpg`, bytes: new Uint8Array(await mascotRes.arrayBuffer()) },
        { name: '3-prompt.txt', bytes: enc.encode(d.prompt || '') },
        { name: '4-legenda.txt', bytes: enc.encode(d.caption || '') },
      ])
      downloadBlob(zip, draftZipName(d))
      toast('ZIP baixado: anexe 1-layout e 2-mascote no Gemini, cole o 3-prompt e guarde a 4-legenda ✨')
    } catch {
      toast('Não consegui montar o ZIP — baixe prompt, legenda e kit pelos botões ao lado.')
    }
  }
  // ---------- carrossel de rascunhos (pedido de Jackson em 23/12) ----------
  // Agrupa 2-3 rascunhos salvos num ZIP único: slides numerados na ordem
  // escolhida, cada um com layout + folha do mascote + prompt instruindo
  // mesmo molde, numeração X/N e indicador de arrastar sem sobreposição,
  // para as bolinhas nativas do Instagram fazerem sentido. Legenda única
  // combinando os slides. Nome: categorias-data-horário-carrossel.
  const carouselDrafts = () => st.carouselIds
    .map((id) => (st.drafts || []).find((d) => d.id === id)).filter(Boolean)
  function carouselPrompt(d, i, n) {
    // i/n já são a posição/total do PACOTE (capa e CTA contam).
    const last = i === n - 1
    const saved = d.prompt || ''
    // Prompt já gerado como slide nesta numeração: vai como está, sem
    // invólucro duplicando indicador, deslize e rodapé.
    if (saved.startsWith(`CAROUSEL SLIDE ${i + 1} OF ${n}`)) return saved
    // Prompt gerado sem capa/CTA (numeração antiga): invólucro curto
    // renumera indicador, deslize e rodapé sem reescrever o rascunho.
    if (/^CAROUSEL SLIDE \d+ OF \d+/.test(saved)) {
      return [
        `CAROUSEL SLIDE ${i + 1} OF ${n} — generate ONLY this slide now, as one image of an Instagram carousel.`,
        `- RENUMBERING OVERRIDE: ignore the page indicator, swipe hint and footer choice inside the prompt below; this slide is ${i + 1}/${n} in the final package. Page indicator: small "${i + 1}/${n}" in a discreet corner with clear margin, never overlapping title, mascot, cards, prices or footer.`,
        last
          ? '- This is the LAST slide: no swipe arrow; keep the full footer/CTA, always including "@pricelens.ai • tinyurl.com/pricelens-ai" and the history note, inviting to check the full comparison on the site.'
          : `- Swipe hint: small "deslize →" in Portuguese near the page indicator. Footer of this slide is SHORT, exactly "@pricelens.ai • tinyurl.com/pricelens-ai" on the dark band, always present; ignore full footer lines inside the prompt below on this slide.`,
        '- Do NOT draw fake pagination dots: Instagram shows its own dots below the post.',
        '',
        saved,
      ].join('\n')
    }
    // Rascunho antigo: o invólucro desfaz as contradições do prompt
    // salvo (seção "CAROUSEL FORMAT" pedindo capa de 3, rodapé completo
    // em todo slide, comparativo duplicado) sem reescrever o rascunho.
    return [
      `CAROUSEL SLIDE ${i + 1} OF ${n} — generate ONLY this slide now, as one image of an Instagram carousel.`,
      '- Same approved template, logo, palette, typography and card layout as the other slides of this carousel: the set must look like one single post when swiping.',
      '- This draft is ONE complete slide with all of its listed cards in the approved grid. Ignore any "CAROUSEL FORMAT" section inside the prompt below that asks to split it into a cover with 3 offers plus following pages.',
      `- Page indicator: small "${i + 1}/${n}" in a discreet corner with clear margin, never overlapping title, mascot, cards, prices or footer.`,
      last
        ? '- This is the LAST slide: no swipe arrow; keep the full footer/CTA from the prompt below, always including "@pricelens.ai • tinyurl.com/pricelens-ai" and the history note, inviting to check the full comparison on the site.'
        : `- Swipe hint: small "deslize →" in Portuguese near the page indicator, with clear margin and no overlap with any element. Footer of this slide is SHORT, exactly "@pricelens.ai • tinyurl.com/pricelens-ai" on the dark band, always present; ignore the full footer lines inside the prompt below on this slide.`,
      '- Do NOT draw fake pagination dots: Instagram shows its own dots below the post.',
      '- Card rules that override the prompt below: one identical card anatomy on every card, medal/number never overlapping the product image, discount badge always at the card top right corner, "De:" visibly struck through, no empty gap in the middle of any card, generic product image with NO readable packaging or brand text, small "IA" badge only at the top right corner of the product image and NO floating "conteúdo assistido por IA" pill, locked logo copied exactly from attachment 1 without redrawing its icon.',
      '- Comparison rule that overrides the prompt below: the rival appears ONLY in the small labeled "Comparativo (2º menor preço):" line at the card bottom, with NO saving percentage and NO duplicated reason line repeating the same comparison.',
      '',
      saved,
    ].join('\n')
  }
  // Legenda única CURTA (ajuste de Jackson em 23/12): nada de listar
  // todos os produtos das categorias. Chamada curta, um bloco por slide
  // com total (no título) e só 2-3 destaques fortes com preço e
  // rivalidade, validade, convite para arrastar e conferir no site pelo
  // link da bio, apoio fase BETA e hashtags. Lista completa: slides/site.
  function carouselHighlights(d) {
    const items = Array.isArray(d.items) ? d.items.filter((i) => i && i.price) : []
    if (items.length) {
      const validRival = (i) => i.rivalPrice > i.price &&
        comparisonSaving(i.price, i.rivalPrice).valid
      const score = (i) => (i.oldPrice > i.price ? (i.oldPrice - i.price) / i.oldPrice : 0)
        + (validRival(i) ? 0.5 + (i.rivalPrice - i.price) / i.rivalPrice : 0)
      const picked = [...items].sort((a, b) => score(b) - score(a)).slice(0, 3)
      return { total: items.length, picked, lines: picked.map((i) =>
        `• ${i.product} ${i.qty}${i.unit} — ${money(i.price)} no ${i.market}` +
        (validRival(i)
          ? ` (no ${i.rivalMarket}: ${money(i.rivalPrice)} · economiza ${money(i.rivalPrice - i.price)} contra o 2º menor preço)` : '')) }
    }
    // Rascunho sem itens gravados: extrai da legenda salva só os trechos
    // com preço, preferindo os com rivalidade ("contra R$ ...").
    const clauses = String(d.caption || '').replace(/\s+/g, ' ')
      .split(/(?<=[.;])\s+|\s+—\s+/).map((c) => c.trim()).filter((c) => c.includes('R$'))
    const scored = clauses.map((c, idx) => ({
      c: c.replace(/^[\p{Emoji_Presentation}\s]+/u, '').replace(/[.;]$/, ''),
      score: (/contra|perde no|empatad/i.test(c) ? 2 : 0) + (idx === 0 ? -1 : 0),
    })).sort((a, b) => b.score - a.score)
    return { total: 0, picked: [], lines: scored.slice(0, 3).map(({ c }) =>
      `• ${c.length > 130 ? `${c.slice(0, 127)}…` : c}`) }
  }
  function carouselCaption(drafts) {
    // Exatamente 5 hashtags: cidade + categoria forte + 2 genéricas grandes + marca
    // (antes unia as dos rascunhos e saíam até 8).
    const hashtags = captionHashtags({ themes: drafts.map((d) => d.theme || d.title || ''),
      mascot: drafts.map((d) => d.mascot).join('-'), date: drafts[0]?.art_date || '' })
    const pkgTotal = drafts.length + packageExtras()
    const blocks = drafts.map((d, i) => {
      const hl = carouselHighlights(d)
      // Validade citada é sempre de item LISTADO neste bloco: nada de
      // citar o primeiro a vencer da seleção inteira quando ele não
      // está entre os destaques da legenda (correção de Jackson).
      const validItems = hl.picked.filter((x) => x.validUntil)
        .sort((a, b) => String(a.validUntil).localeCompare(String(b.validUntil)))
      const validity = validItems.length
        ? `⏳ primeira validade a vencer entre os destaques acima: ${fmtDate(validItems[0].validUntil)} (${validItems[0].product} no ${validItems[0].market})`
        : ''
      const total = hl.total || (Array.isArray(d.items) ? d.items.length : 0)
      // Título salvo só entra se o número dele bate com os itens do
      // slide; título de outra quantidade não contradiz a arte.
      const titleNum = String(d.title || '').match(/(\d+)\s*(ofertas|itens|achados|preços)/i)
      const titleOk = d.title && (!titleNum || Number(titleNum[1]) === total)
      const crit = SELECTION_CRITERIA[normalizeSelectionCriterion(
        Array.isArray(d.criteria) ? d.criteria[0] : '')]
      return [
        `${i + 1 + packageOffset()}/${pkgTotal} ${MASCOT_LABEL[d.mascot] || d.mascot} · ${normalizeCategoryTheme(d.theme)}${total ? ` — ${total} ofertas neste slide` : ''} · critério: ${crit.short}${titleOk ? ` · ${d.title}` : ''}`,
        ...(hl.lines.length
          ? [`⭐ Destaques deste slide (${hl.lines.length} de ${total || hl.lines.length}):`, ...hl.lines]
          : []),
        validity,
      ].filter(Boolean).join('\n')
    })
    const seenKeys = new Set(), dupNames = []
    for (const d of drafts) for (const i of (d.items || [])) {
      const k = productKeyOf(i)
      if (seenKeys.has(k) && !dupNames.includes(i.product)) dupNames.push(i.product)
      seenKeys.add(k)
    }
    return [
      `🎠 ${drafts.length} conjunto${drafts.length === 1 ? '' : 's'} de ofertas num post só, em ${pkgTotal} slides — deslize e compare! 🔎`,
      ...(dupNames.length ? [`⚠️ Atenção: produto repetido entre slides neste agrupamento manual: ${dupNames.join(', ')}.`] : []),
      '',
      ...(st.coverSlide ? [`1/${pkgTotal} 🎠 Capa com ${MASCOT_NAME[coverMascotOf()]} — apresentação da edição; deslize para ver as ofertas.`, ''] : []),
      blocks.join('\n\n'),
      ...(st.ctaSlide ? ['', `${pkgTotal}/${pkgTotal} 💛 Curta, comenta, compartilha e salva para quando precisar; confira o comparativo e o folheto original no site.`] : []),
      '',
      `👉 Arraste para ver todos os slides. ${HISTORY_NOTE}`,
      ...ctaLines(campaignSlug(['carrossel', ...drafts.map((d) => d.theme || '')], drafts[0]?.art_date || baseDate())),
      '💛 Estamos em fase BETA: apoie pelo link da bio e ajude o PriceLens.AI a crescer.',
      '',
      hashtags,
    ].join('\n') + '\n'
  }
  const carouselZipName = (drafts) =>
    `pricelens-${drafts.map((d) => slugify(d.theme)).join('-')}-${draftStamp(drafts[0])}-carrossel.zip`
  // Pacote único do carrossel: capa opcional, slides de ofertas e CTA
  // final opcional, todos numerados na ordem de postar, cada um com
  // layout + folha do mascote + prompt, mais legenda única e leia-me.
  // Serve para a fila de categorias e para rascunhos agrupados; o
  // carrossel paginado do editor usa downloadEditorPackageZip, com a
  // mesma estrutura plana, sem subpastas.
  const draftMeta = (d, offerCount) => ({
    title: d.title || '', subtitle: d.subtitle || '', theme: d.theme || '',
    mascot: ['lupi', 'faro', 'olivia'].includes(d.mascot) ? d.mascot : 'lupi',
    offerCount,
    stamp: d.art_date ? `${fmtDate(d.art_date)} às ${d.art_time || artTime()}` : undefined,
  })
  async function fetchBytes(url) {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`referência não encontrada: ${url}`)
    return new Uint8Array(await res.arrayBuffer())
  }
  async function packageFiles(slides, caption, readmeLines) {
    // slides: [{base, mascot, prompt}] — arquivos SOLTOS na raiz do
    // ZIP, sem subpastas, nome ordenável por slide (pedido de 23/12).
    const enc = new TextEncoder()
    const layoutBytes = st.customRef?.dataUrl
      ? Uint8Array.from(atob(st.customRef.dataUrl.split(',')[1] || ''), (c) => c.charCodeAt(0))
      : await fetchBytes('/studio-ref-layout.jpg')
    // Referências compartilhadas UMA vez só (relato de Jackson 26/12:
    // layout e folha do mascote repetidos por slide eram redundância).
    // Cada slide entra só com seu prompt, nome único e ordenável.
    const mascots = [...new Set(slides.map((s) =>
      ['lupi', 'faro', 'olivia'].includes(s.mascot) ? s.mascot : 'lupi'))]
    const files = [
      { name: st.customRef?.dataUrl ? '00-layout-personalizado.jpg' : '00-layout-aprovado.jpg', bytes: layoutBytes },
    ]
    for (const mascot of mascots) {
      files.push({ name: `00-mascote-${mascot}.jpg`,
        bytes: await fetchBytes(`/studio-mascote-${mascot}.jpg`) })
    }
    for (const slide of slides) {
      files.push({ name: `${slide.base}-prompt.txt`, bytes: enc.encode(slide.prompt || '') })
    }
    files.push(
      { name: 'legenda-carrossel.txt', bytes: enc.encode(caption || '') },
      { name: 'leia-me.txt', bytes: enc.encode(readmeLines.join('\n')) },
    )
    return files
  }
  const packageReadme = (labels) => [
    'Carrossel PriceLens.AI — como usar',
    '',
    ...labels,
    '',
    'Os arquivos vêm soltos na raiz deste ZIP, sem subpastas e sem repetição: as referências compartilhadas vêm uma vez só (00-layout-aprovado.jpg e 00-mascote-<mascote>.jpg, uma por mascote usado) e cada slide entra só com seu prompt de nome único e ordenável (01-capa-lupi-prompt.txt, 02-...), mais legenda-carrossel.txt e este leia-me.txt.',
    '',
    'IMPORTANTE: gere UM slide por vez no Gemini. Ele não gera várias imagens automaticamente de uma vez: cada slide é uma geração separada, na ordem dos números.',
    '',
    '1) Para cada slide, na ordem dos números (01, 02, 03...), anexe no Gemini o 00-layout e o 00-mascote do mascote daquele slide (o nome do prompt diz qual é), nessa ordem, e cole o conteúdo do -prompt.txt do mesmo número. Gere uma imagem por slide, sem juntar slides e sem colar todos os prompts de uma vez.',
    '2) Aprove o primeiro slide antes de seguir; nos próximos, mantenha a mesma identidade do slide aprovado. Confira cada arte: mesmo molde, numeração do slide, deslize fora do último e nenhum texto sobreposto. Não desenhe bolinhas de paginação: o Instagram mostra as dele.',
    '3) No Instagram, crie um post em carrossel e selecione as artes geradas na ordem dos números (01, 02, 03...).',
    '4) Cole a legenda-carrossel.txt como legenda única do post.',
  ]
  async function downloadCarouselZip() {
    const drafts = carouselDrafts()
    const total = drafts.length + packageExtras()
    if (!drafts.length || total < 2) { toast('Marque os rascunhos do carrossel ou ligue capa/CTA para o pacote.'); return }
    try {
      const offerCount = drafts.reduce((a, d) =>
        a + (Array.isArray(d.items) ? d.items.length : 0), 0)
      const slides = [
        ...(st.coverSlide ? [{
          base: slideBaseName(0, 'capa', coverMascotOf()),
          mascot: coverMascotOf(),
          prompt: specialSlidePrompt('intro',
            { ...draftMeta(drafts[0], offerCount), mascot: coverMascotOf(), index: 0, total }),
        }] : []),
        ...drafts.map((d, i) => {
          const mascot = draftMeta(d).mascot
          const idx = i + packageOffset()
          return {
            base: slideBaseName(idx, slugify(d.theme), mascot),
            mascot,
            prompt: carouselPrompt(d, idx, total),
          }
        }),
        ...(st.ctaSlide ? [{
          base: slideBaseName(total - 1, 'cta', ctaMascotOf()),
          mascot: ctaMascotOf(),
          prompt: specialSlidePrompt('cta',
            { ...draftMeta(drafts[drafts.length - 1], offerCount), mascot: ctaMascotOf(), index: total - 1, total }),
        }] : []),
      ]
      const labels = slides.map((slide, i) =>
        `Slide ${i + 1}/${total}: prompt ${slide.base}-prompt.txt (anexos compartilhados 00-layout + 00-mascote-${slide.mascot}.jpg)`)
      const files = await packageFiles(slides, carouselCaption(drafts), packageReadme(labels))
      downloadBlob(makeZip(files), carouselZipName(drafts))
      toast('ZIP único do carrossel baixado: gere cada slide no Gemini e poste na ordem 🎠')
    } catch {
      toast('Não consegui montar o ZIP do carrossel — tente de novo.')
    }
  }
  // Pacote do carrossel paginado do editor: mesma estrutura do ZIP da
  // fila, um prompt por slide (capa, ofertas, CTA), legenda e leia-me.
  async function downloadEditorPackageZip() {
    const items = currentItems()
    if (st.format !== 'carrossel' || !items.length) return
    try {
      const plan = carouselPlan(items.length)
      const total = plan.length + packageExtras()
      const meta = { title: st.customTitle.trim() || suggestPreviewTitle(items),
        subtitle: st.customSubtitle.trim(), theme: st.themeSel,
        mascot: st.mascot, offerCount: items.length }
      const slides = [
        ...(st.coverSlide ? [{
          base: slideBaseName(0, 'capa', coverMascotOf()),
          mascot: coverMascotOf(),
          prompt: specialSlidePrompt('intro', { ...meta, mascot: coverMascotOf(), index: 0, total }),
        }] : []),
        ...plan.map((pl, i) => {
          const idx = i + packageOffset()
          return {
            base: slideBaseName(idx, slugify(st.themeSel), st.mascot),
            mascot: st.mascot,
            prompt: buildGeminiPrompt(items, { slide: { ...pl, index: idx, total } }),
          }
        }),
        ...(st.ctaSlide ? [{
          base: slideBaseName(total - 1, 'cta', ctaMascotOf()),
          mascot: ctaMascotOf(),
          prompt: specialSlidePrompt('cta', { ...meta, mascot: ctaMascotOf(), index: total - 1, total }),
        }] : []),
      ]
      const labels = slides.map((slide, i) => `Slide ${i + 1}/${total}: prompt ${slide.base}-prompt.txt (anexos compartilhados 00-layout + 00-mascote-${slide.mascot}.jpg)`)
      const caption = st.captionDirty ? st.caption : top14Caption(items)
      const files = await packageFiles(slides, caption, packageReadme(labels))
      downloadBlob(makeZip(files),
        `pricelens-${slugify(st.themeSel)}-${baseDate()}-${artTime().replace(':', 'h')}-${st.mascot}-carrossel.zip`)
      toast('ZIP único do carrossel baixado: gere cada slide no Gemini e poste na ordem 🎠')
    } catch {
      toast('Não consegui montar o ZIP do carrossel — tente de novo.')
    }
  }
  function downloadDraftKit(d) {
    const mascot = ['lupi', 'faro', 'olivia'].includes(d.mascot) ? d.mascot : 'lupi'
    for (const [href, name] of [
      ['/studio-ref-layout.jpg', '1-layout-aprovado.jpg'],
      [`/studio-mascote-${mascot}.jpg`, `2-mascote-${mascot}.jpg`],
    ]) {
      const a = document.createElement('a')
      a.href = href
      a.download = name
      a.rel = 'noopener'
      document.body.appendChild(a)
      a.click()
      a.remove()
    }
    toast('Kit baixado: anexe 1-layout e 2-mascote no Gemini, nessa ordem ✨')
  }
  // Foto comparável do conjunto aberto: o botão Salvar só vira Atualizar
  // quando algo muda de verdade; sem mudança, mostra "Rascunho salvo".
  function draftComparable(items) {
    return JSON.stringify({
      title: st.customTitle.trim() || suggestPreviewTitle(items),
      subtitle: effectiveSubtitle(items, st.customSubtitle.trim() || subtitleOptions(items)[0] || ''),
      footer: st.footerText.trim(),
      theme: st.themeSel, criteria: [selectionCriterion(), `tipo=${st.artType}`,
        `ordem=${st.orderBy}`,
        ...(st.customAdjustments.trim() ? [`ajustes=${encodeURIComponent(st.customAdjustments.trim())}`] : [])],
      mascot: st.mascot,
      layout: st.layout, format: st.format,
      art_date: baseDate(), art_time: artTime(),
      prompt: st.geminiPrompt, caption: st.caption,
      itemIds: st.selectedIds || items.map((r) => r.o.id),
    })
  }
  const draftSnapshotOf = (d) => JSON.stringify({
    title: d.title || '', subtitle: d.subtitle || '', footer: d.footer || '',
    theme: d.theme || '', criteria: Array.isArray(d.criteria) ? d.criteria : [],
    mascot: d.mascot || 'lupi', layout: d.layout || 'grade',
    format: d.format || 'unico', art_date: d.art_date || '',
    art_time: d.art_time || '', prompt: d.prompt || '', caption: d.caption || '',
    itemIds: Array.isArray(d.items) ? d.items.map((i) => i.id).filter(Boolean) : [],
  })
  function draftPayload(items, overrides = {}) {
    return {
      title: st.customTitle.trim() || suggestPreviewTitle(items),
      subtitle: effectiveSubtitle(items, st.customSubtitle.trim() || subtitleOptions(items)[0] || ''),
      footer: st.footerText.trim(),
      theme: st.themeSel,
      criteria: [selectionCriterion(), `tipo=${st.artType}`, `ordem=${st.orderBy}`,
        ...(st.customAdjustments.trim() ? [`ajustes=${encodeURIComponent(st.customAdjustments.trim())}`] : [])],
      mascot: st.mascot,
      layout: st.layout,
      format: st.format,
      art_date: baseDate(),
      art_time: artTime(),
      prompt: overrides.prompt ?? document.querySelector('#studio-gemini-prompt')?.value ?? st.geminiPrompt,
      caption: overrides.caption ?? document.querySelector('#studio-caption')?.value ?? st.caption,
      items: items.map((r) => ({
        id: r.o.id, product: r.o.product, brand: r.o.brand || '', qty: r.o.qty,
        unit: r.o.unit, price: r.o.price, oldPrice: r.o.oldPrice || null,
        market: marketName(r.o.marketId), validUntil: r.valid || '',
        condition: r.condition || '', alert: r.alert || '', category: r.category,
        rivalMarket: rivalBest(r) ? marketName(rivalBest(r).marketId) : '',
        rivalPrice: rivalBest(r) ? rivalBest(r).price : null,
      })),
      status: 'rascunho',
      updated_at: new Date().toISOString(),
    }
  }
  function openDraft(d) {
    st.themeSel = normalizeCategoryTheme(d.theme)
    st.listCat = st.themeSel; st.listText = ''; st.listMarket = ''
    st.criteria = Array.isArray(d.criteria) ? d.criteria : []
    if (SELECTION_CRITERION_KEYS.includes(st.criteria[0])) {
      st.selectionCriterion = st.criteria[0]
    }
    const metaOf = (prefix) => {
      const hit = st.criteria.find((c) => String(c).startsWith(prefix))
      return hit ? String(hit).slice(prefix.length) : ''
    }
    if (ART_TYPES[metaOf('tipo=')]) st.artType = metaOf('tipo=')
    if (ORDER_OPTIONS[metaOf('ordem=')]) st.orderBy = metaOf('ordem=')
    try { st.customAdjustments = decodeURIComponent(metaOf('ajustes=')) } catch { st.customAdjustments = '' }
    st.optimizedAdjustments = ''; st.adjustmentsOptimizedFor = ''; st.adjustmentsExcluded = []
    st.mascot = ['lupi', 'faro', 'olivia'].includes(d.mascot) ? d.mascot : 'lupi'
    st.layout = d.layout || 'grade'
    st.format = d.format || 'unico'
    st.customTitle = d.title || ''
    st.customSubtitle = d.subtitle || ''
    st.footerText = d.footer || ''
    st.customDate = d.art_date || ''
    st.customTime = d.art_time || ''
    st.selectedIds = Array.isArray(d.items) && d.items.length
      ? d.items.map((i) => i.id).filter(Boolean) : null
    if (Array.isArray(d.items) && d.items.length) st.artCount = clampArtCount(d.items.length)
    st.geminiPrompt = d.prompt || ''
    st.promptDirty = Boolean(d.prompt)
    st.caption = d.caption || ''
    st.captionDirty = Boolean(d.caption)
    st.openDraftId = d.id
    st.openDraftSnapshot = draftSnapshotOf(d)
    rerender()
    toast('Rascunho aberto no Estúdio 📝')
  }

  const rerender = () => {
    const y = window.scrollY
    ctx.render()
    requestAnimationFrame(() => window.scrollTo(0, y))
  }
  const refresh = () => { st.captionDirty = false; st.promptDirty = false; rerender() }
  const currentItems = () => {
    const key = studioKey()
    if (studioCache.key !== key) studioCache = { key, items: candidates(), insights: [] }
    return postItems(selectedItems(studioCache.items))
  }

  // Título/subtítulo/rodapé crescem com o conteúdo: altura automática
  // conforme o texto (digitar, sugerir, trocar categoria), sem rolagem
  // interna escondendo linha e sem corte vertical.
  const fitAutoGrow = (el) => {
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }
  const fitAllAutoGrow = () =>
    document.querySelectorAll('.studio-field textarea.auto-grow').forEach(fitAutoGrow)

  function bind() {
    if (st.drafts === null) loadDrafts().then(() => rerender())
    if (st.queue === null) loadQueue().then(async () => {
      rerender()
      // Reserva da automação das 12:30: fila aguardando criada antes do
      // meio-dia e meia e ainda não gerada pela vigia gera ao abrir o
      // Estúdio, com aviso — nunca de folheto ainda em revisão, só de
      // ofertas vigentes aprovadas já na base.
      const nowSP = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date())
      const waiting = (st.queue || []).some((x) => x.status === 'aguardando')
      if (waiting && nowSP >= '12:30' && !st.queueAutoTried) {
        st.queueAutoTried = true
        toast('Fila aguardando da vigia: gerando os rascunhos agora ✨')
        generateQueue()
      }
    })
    const qTheme = document.querySelector('#studio-queue-theme')
    if (qTheme) qTheme.onchange = () => { st.queueTheme = qTheme.value }
    const qMascot = document.querySelector('#studio-queue-mascot')
    if (qMascot) qMascot.onchange = () => { st.queueMascot = qMascot.value }
    const qAdd = document.querySelector('#studio-queue-add')
    if (qAdd) qAdd.onclick = async () => {
      if ((st.queue || []).length >= 10) { toast('Fila com no máximo 10 slides de ofertas.'); return }
      if (await queueInsert([{ theme: st.queueTheme, mascot: st.queueMascot }])) {
        rerender(); toast('Adicionado à fila 🎠')
      }
    }
    const qPreset = document.querySelector('#studio-queue-preset')
    if (qPreset) qPreset.onclick = async () => {
      const sb = ctx.getSb?.(); if (!sb) return
      await sb.from('studio_generation_queue').delete().neq('id', '00000000-0000-0000-0000-000000000000')
      st.queue = []
      if (await queueInsert([
        { theme: 'Natal', mascot: 'lupi' },
        { theme: 'Carnes', mascot: 'faro' },
        { theme: 'Hortifruti', mascot: 'olivia' },
      ])) { rerender(); toast('Preset montado: Lupi Natal, Faro Carnes, Olívia Hortifruti 🎠') }
    }
    const qComp = document.querySelector('#studio-comparative-top10')
    if (qComp) qComp.onclick = () => { openComparativeTop10(); rerender() }
    const qSuggest = document.querySelector('#studio-suggest-carousel')
    if (qSuggest) qSuggest.onclick = () => applyCarouselSuggestion()
    const qPresetDay = document.querySelector('#studio-queue-preset-day')
    if (qPresetDay) qPresetDay.onclick = async () => {
      const plan = dayPlan()
      const theme = plan.preset.category || seasonalTheme()
      if (await queueInsert([{ theme, mascot: plan.preset.mascot || 'lupi' }])) {
        rerender(); toast(`Preset do dia adicionado: ${theme} 📅`)
      }
    }
    const qClear = document.querySelector('#studio-queue-clear')
    if (qClear) qClear.onclick = async () => {
      const sb = ctx.getSb?.(); if (!sb) return
      if (!confirm('Limpar a fila de geração? Os rascunhos já gerados ficam.')) return
      const { error } = await sb.from('studio_generation_queue')
        .delete().neq('id', '00000000-0000-0000-0000-000000000000')
      if (error) { toast('Não consegui limpar a fila.'); return }
      st.queue = []; st.carouselIds = []; rerender(); toast('Fila limpa')
    }
    document.querySelectorAll('[data-queue-remove]').forEach((b) => {
      b.onclick = async () => {
        const sb = ctx.getSb?.(); if (!sb) return
        const { error } = await sb.from('studio_generation_queue')
          .delete().eq('id', b.dataset.queueRemove)
        if (error) { toast('Não consegui remover da fila.'); return }
        st.queue = st.queue.filter((x) => x.id !== b.dataset.queueRemove)
        await queuePersistOrder(); rerender()
      }
    })
    const moveQueue = async (id, dir) => {
      const i = st.queue.findIndex((x) => x.id === id)
      const j = i + dir
      if (i < 0 || j < 0 || j >= st.queue.length) return
      ;[st.queue[i], st.queue[j]] = [st.queue[j], st.queue[i]]
      await queuePersistOrder(); rerender()
    }
    document.querySelectorAll('[data-queue-up]').forEach((b) => {
      b.onclick = () => moveQueue(b.dataset.queueUp, -1)
    })
    document.querySelectorAll('[data-queue-down]').forEach((b) => {
      b.onclick = () => moveQueue(b.dataset.queueDown, 1)
    })
    document.querySelectorAll('[data-queue-regen]').forEach((b) => {
      b.onclick = () => generateQueue(b.dataset.queueRegen)
    })
    const qGen = document.querySelector('#studio-queue-generate')
    if (qGen) qGen.onclick = () => generateQueue()
    const qRegen = document.querySelector('#studio-queue-regenerate')
    if (qRegen) qRegen.onclick = () => generateQueue()
    const copyDraftText = async (text, okMsg) => {
      try { await navigator.clipboard.writeText(text || ''); toast(okMsg) }
      catch { prompt('Copie o texto:', text || '') }
    }
    const findDraft = (id) => (st.drafts || []).find((d) => d.id === id)
    // Sem remontar a tela: digitar já acende "Atualizar rascunho".
    const refreshSaveDraftBtn = () => {
      const btn = document.querySelector('#studio-save-draft')
      if (!btn || st.savingDraft) return
      if (!st.openDraftId) { btn.disabled = false; btn.textContent = '💾 Salvar rascunho'; return }
      const dirty = draftComparable(currentItems()) !== st.openDraftSnapshot
      btn.disabled = !dirty
      btn.textContent = dirty ? '💾 Atualizar rascunho' : '✅ Rascunho salvo'
    }
    document.querySelectorAll('[data-draft-open]').forEach((b) => {
      b.onclick = () => { const d = findDraft(b.dataset.draftOpen); if (d) openDraft(d) }
    })
    document.querySelectorAll('[data-draft-copy-prompt]').forEach((b) => {
      b.onclick = () => { const d = findDraft(b.dataset.draftCopyPrompt); if (d) copyDraftText(d.prompt, 'Prompt do rascunho copiado ✨') }
    })
    document.querySelectorAll('[data-draft-copy-caption]').forEach((b) => {
      b.onclick = () => { const d = findDraft(b.dataset.draftCopyCaption); if (d) copyDraftText(d.caption, 'Legenda do rascunho copiada') }
    })
    document.querySelectorAll('[data-draft-download-all]').forEach((b) => {
      b.onclick = () => { const d = findDraft(b.dataset.draftDownloadAll); if (d) downloadDraftZip(d) }
    })
    document.querySelectorAll('[data-draft-download-prompt]').forEach((b) => {
      b.onclick = () => {
        const d = findDraft(b.dataset.draftDownloadPrompt)
        if (d) { downloadText(`prompt-${draftBaseName(d)}.txt`, d.prompt); toast('Prompt baixado em arquivo de texto ⬇️') }
      }
    })
    document.querySelectorAll('[data-draft-download-caption]').forEach((b) => {
      b.onclick = () => {
        const d = findDraft(b.dataset.draftDownloadCaption)
        if (d) { downloadText(`legenda-${draftBaseName(d)}.txt`, d.caption); toast('Legenda baixada em arquivo de texto ⬇️') }
      }
    })
    document.querySelectorAll('[data-draft-download-kit]').forEach((b) => {
      b.onclick = () => { const d = findDraft(b.dataset.draftDownloadKit); if (d) downloadDraftKit(d) }
    })
    document.querySelectorAll('[data-draft-posted]').forEach((b) => {
      b.onclick = async () => {
        const d = findDraft(b.dataset.draftPosted)
        const sb = ctx.getSb?.()
        if (!d || !sb) return
        const next = d.status === 'postado' ? 'rascunho' : 'postado'
        const { error } = await sb.from('studio_drafts')
          .update({ status: next, posted_at: next === 'postado' ? new Date().toISOString() : null,
            updated_at: new Date().toISOString() }).eq('id', d.id)
        if (error) { toast('Não consegui atualizar o rascunho.'); return }
        d.status = next
        rerender()
        toast(next === 'postado' ? 'Marcado como postado ✅' : 'Voltou para rascunho 📝')
      }
    })
    document.querySelectorAll('[data-draft-delete]').forEach((b) => {
      b.onclick = async () => {
        const d = findDraft(b.dataset.draftDelete)
        const sb = ctx.getSb?.()
        if (!d || !sb) return
        if (!confirm(`Excluir o rascunho “${d.title || d.theme}”?`)) return
        const { error } = await sb.from('studio_drafts').delete().eq('id', d.id)
        if (error) { toast('Não consegui excluir o rascunho.'); return }
        st.drafts = st.drafts.filter((x) => x.id !== d.id)
        st.carouselIds = st.carouselIds.filter((x) => x !== d.id)
        if (st.openDraftId === d.id) { st.openDraftId = null; st.openDraftSnapshot = '' }
        rerender()
        toast('Rascunho excluído')
      }
    })
    document.querySelectorAll('[data-draft-carousel]').forEach((box) => {
      box.onchange = () => {
        st.carouselTouched = true
        const id = box.dataset.draftCarousel
        if (box.checked) {
          if (st.carouselIds.length >= 3) { toast('Carrossel com no máximo 3 slides por aqui.'); rerender(); return }
          st.carouselIds = [...st.carouselIds, id]
        } else {
          st.carouselIds = st.carouselIds.filter((x) => x !== id)
        }
        rerender()
      }
    })
    const carouselDownload = document.querySelector('#studio-carousel-download')
    if (carouselDownload) carouselDownload.onclick = () => downloadCarouselZip()
    const carouselCaptionBtn = document.querySelector('#studio-carousel-caption')
    if (carouselCaptionBtn) carouselCaptionBtn.onclick = () =>
      copyDraftText(carouselCaption(carouselDrafts()), 'Legenda única do carrossel copiada 🎠')
    const carouselClear = document.querySelector('#studio-carousel-clear')
    if (carouselClear) carouselClear.onclick = () => {
      st.carouselTouched = true; st.carouselIds = []; rerender()
    }
    const retryDrafts = document.querySelector('#studio-drafts-retry')
    if (retryDrafts) retryDrafts.onclick = () => { st.drafts = null; rerender() }
    const saveDraft = document.querySelector('#studio-save-draft')
    if (saveDraft) saveDraft.onclick = async () => {
      if (lockedManualOffers().length) { toast('Oferta travada na auditoria na seleção: audite e limpe, ou tire da seleção, antes de salvar.'); return }
      const sb = ctx.getSb?.()
      if (!sb || !ctx.isAdmin?.()) { toast('Entre como admin para salvar rascunho.'); return }
      st.savingDraft = true
      saveDraft.disabled = true
      saveDraft.textContent = 'Salvando…'
      const payload = draftPayload(currentItems())
      const updating = Boolean(st.openDraftId)
      if (updating) {
        const current = findDraft(st.openDraftId)
        if (current?.status) payload.status = current.status
      }
      const query = updating
        ? sb.from('studio_drafts').update(payload).eq('id', st.openDraftId)
        : sb.from('studio_drafts').insert(payload)
      const { data, error } = await query.select().single()
      st.savingDraft = false
      if (error) { toast('Não consegui salvar o rascunho.'); rerender(); return }
      st.drafts = updating
        ? (st.drafts || []).map((x) => (x.id === data.id ? data : x))
        : [data, ...(st.drafts || [])]
      st.openDraftId = data.id
      st.openDraftSnapshot = draftSnapshotOf(data)
      rerender()
      toast(updating ? 'Rascunho atualizado 📝' : 'Rascunho salvo 📝 Acesse de qualquer aparelho logado como admin.')
    }
    fitAllAutoGrow()
    requestAnimationFrame(fitAllAutoGrow)
    document.querySelectorAll('[data-studio-criterion]').forEach((b) => {
      b.onclick = () => {
        st.selectionCriterion = normalizeSelectionCriterion(b.dataset.studioCriterion)
        studioCache = { key: '', items: [], insights: [] }
        refresh()
      }
    })
    document.querySelectorAll('[data-studio-remove-locked]').forEach((b) => {
      b.onclick = () => {
        st.selectedIds = (st.selectedIds || []).filter((id) => id !== b.dataset.studioRemoveLocked)
        refresh()
        toast('Oferta travada tirada da seleção — ela continua na fila de auditoria 🔎')
      }
    })
    document.querySelectorAll('[data-studio-mascot]').forEach((b) => {
      b.onclick = () => { st.mascot = b.dataset.studioMascot; refresh() }
    })
    document.querySelectorAll('[data-studio-layout]').forEach((b) => {
      b.onclick = () => { st.layout = b.dataset.studioLayout; refresh() }
    })
    document.querySelectorAll('[data-studio-format]').forEach((b) => {
      b.onclick = () => { st.format = b.dataset.studioFormat; refresh() }
    })
    document.querySelectorAll('[data-studio-art-type]').forEach((b) => {
      b.onclick = () => {
        st.artType = b.dataset.studioArtType
        if (st.artType === 'panfleto-mercado') {
          st.format = 'unico'; st.layout = 'grade'; st.orderBy = 'categoria'
          st.listCat = ''; st.coverSlide = false; st.ctaSlide = false
          if (st.totalOffers < 14) st.totalOffers = 14
        } else if (st.artType === 'top-ofertas') {
          st.format = 'unico'; st.layout = 'grade'; st.orderBy = 'cascata'
        } else if (st.artType === 'carrossel-categoria') {
          st.format = 'carrossel'; st.layout = 'grade'; st.orderBy = 'cascata'
          st.coverSlide = true; st.ctaSlide = true
          if (st.offerPages < 2) st.offerPages = 3
        } else if (st.artType === 'lista-rapida') {
          st.format = 'unico'; st.layout = 'pilha'; st.orderBy = 'menor-preco'
        } else {
          st.format = 'unico'; st.layout = 'grade'; st.orderBy = 'cascata'; st.listCat = st.themeSel
        }
        refresh()
      }
    })
    const orderByEl = document.querySelector('#studio-order-by')
    if (orderByEl) orderByEl.onchange = () => { st.orderBy = orderByEl.value; refresh() }
    const optimizeBtn = document.querySelector('#studio-optimize-adjustments')
    if (optimizeBtn) optimizeBtn.onclick = () => {
      const raw = st.customAdjustments.trim()
      if (!raw) { toast('Escreva um ajuste no campo aberto primeiro ✍️'); return }
      const opt = optimizeAdjustments(raw)
      st.optimizedAdjustments = opt.text
      st.adjustmentsOptimizedFor = raw
      st.adjustmentsExcluded = opt.excluded
      refresh()
      toast(opt.excluded.length
        ? 'Ajustes otimizados; linha em conflito ficou fora do prompt ⚠️'
        : 'Ajustes otimizados e incluídos no prompt final ✨')
    }
    const clearAdjBtn = document.querySelector('#studio-clear-adjustments')
    if (clearAdjBtn) clearAdjBtn.onclick = () => {
      st.customAdjustments = ''; st.optimizedAdjustments = ''
      st.adjustmentsOptimizedFor = ''; st.adjustmentsExcluded = []
      refresh()
    }
    document.querySelectorAll('[data-studio-art-count]').forEach((b) => {
      b.onclick = () => { st.artCount = clampArtCount(b.dataset.studioArtCount); refresh() }
    })
    document.querySelectorAll('[data-studio-art-count-step]').forEach((b) => {
      b.onclick = () => {
        st.artCount = clampArtCount(st.artCount + Number(b.dataset.studioArtCountStep || 0))
        refresh()
      }
    })
    document.querySelectorAll('[data-studio-art-count-input]').forEach((input) => {
      input.onchange = () => { st.artCount = clampArtCount(input.value); refresh() }
    })
    const clampTotal = (n) => Math.min(50, Math.max(1, Math.round(Number(n) || 10)))
    document.querySelectorAll('[data-studio-total]').forEach((b) => {
      b.onclick = () => { st.totalOffers = clampTotal(b.dataset.studioTotal); refresh() }
    })
    document.querySelectorAll('[data-studio-total-step]').forEach((b) => {
      b.onclick = () => { st.totalOffers = clampTotal(st.totalOffers + Number(b.dataset.studioTotalStep || 0)); refresh() }
    })
    document.querySelectorAll('[data-studio-total-input]').forEach((input) => {
      input.onchange = () => { st.totalOffers = clampTotal(input.value); refresh() }
    })
    document.querySelectorAll('[data-studio-pages-step]').forEach((b) => {
      b.onclick = () => { st.offerPages = clampPages(st.offerPages + Number(b.dataset.studioPagesStep || 0)); refresh() }
    })
    document.querySelectorAll('[data-studio-pages-input]').forEach((input) => {
      input.onchange = () => { st.offerPages = clampPages(input.value); refresh() }
    })
    document.querySelectorAll('[data-studio-accept-short]').forEach((box) => {
      box.onchange = () => { st.acceptShortSlides = box.checked; refresh() }
    })
    document.querySelectorAll('[data-studio-cover-slide]').forEach((box) => {
      box.onchange = () => { st.coverSlide = box.checked; refresh() }
    })
    document.querySelectorAll('[data-studio-cta-slide]').forEach((box) => {
      box.onchange = () => { st.ctaSlide = box.checked; refresh() }
    })
    document.querySelectorAll('[data-studio-cover-mascot]').forEach((sel) => {
      sel.onchange = () => { st.coverMascot = validMascot(sel.value, 'lupi'); refresh() }
    })
    document.querySelectorAll('[data-studio-cta-mascot]').forEach((sel) => {
      sel.onchange = () => { st.ctaMascot = validMascot(sel.value, 'olivia'); refresh() }
    })
    const packageBtn = document.querySelector('#studio-download-package')
    if (packageBtn) packageBtn.onclick = () => {
      if (lockedManualOffers().length) { toast('Oferta travada na auditoria na seleção: audite e limpe, ou tire da seleção, antes de baixar.'); return }
      downloadEditorPackageZip()
    }
    document.querySelectorAll('[data-studio-seasonal]').forEach((b) => {
      b.onclick = () => { st.themeSel = b.dataset.studioSeasonal; st.listCat = st.themeSel; refresh() }
    })
    const theme = document.querySelector('#studio-theme')
    if (theme) theme.onchange = () => {
      // Trocar a categoria temática sincroniza o filtro principal e
      // preserva a seleção manual (filtrar nunca desmarca).
      st.themeSel = normalizeCategoryTheme(theme.value); st.listCat = st.themeSel; refresh()
    }
    const onlyNew = document.querySelector('#studio-only-new')
    if (onlyNew) onlyNew.onchange = () => {
      st.onlyNew = onlyNew.checked; refresh()
    }
    const listCat = document.querySelector('#studio-list-cat')
    if (listCat) listCat.onchange = () => { st.listCat = listCat.value; refresh() }
    const listMarket = document.querySelector('#studio-list-market')
    if (listMarket) listMarket.onchange = () => { st.listMarket = listMarket.value; refresh() }
    const listSort = document.querySelector('#studio-list-sort')
    if (listSort) listSort.onchange = () => { st.listSort = listSort.value; refresh() }
    const listClear = document.querySelector('#studio-list-clear')
    if (listClear) listClear.onclick = () => {
      st.listCat = ''; st.listText = ''; st.listMarket = ''
      st.listSort = 'criterio'; st.onlyNew = false; refresh()
    }
    const listText = document.querySelector('#studio-list-text')
    if (listText) {
      let listTextTimer = null
      listText.oninput = () => {
        st.listText = listText.value
        clearTimeout(listTextTimer)
        listTextTimer = setTimeout(() => {
          refresh()
          const el = document.querySelector('#studio-list-text')
          if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length) }
        }, 300)
      }
    }
    document.querySelectorAll('[data-studio-audit]').forEach((b) => {
      b.onclick = (e) => {
        // Botão dentro do label da seleção: auditar não marca/desmarca.
        e.preventDefault(); e.stopPropagation()
        if (ctx.auditOffer) ctx.auditOffer(b.dataset.studioAudit)
        else toast('Auditoria indisponível nesta tela agora.')
      }
    })
    document.querySelectorAll('[data-studio-pick]').forEach((box) => {
      box.onchange = () => {
        const ids = new Set(selectedItems(candidates()).map((r) => r.o.id)) // seleção atual inteira, mesmo fora do filtro
        if (box.checked) ids.add(box.dataset.studioPick)
        else ids.delete(box.dataset.studioPick)
        st.selectedIds = [...ids]
        refresh()
      }
    })
    // Texto: atualiza prompt/legenda sem remontar a tela (sem perder foco).
    let textTimer = null
    const bindText = (sel, key) => {
      const el = document.querySelector(sel)
      if (el) el.oninput = () => {
        fitAutoGrow(el)
        st[key] = el.value
        clearTimeout(textTimer)
        textTimer = setTimeout(() => {
        const items = currentItems()
        const ta = document.querySelector('#studio-gemini-prompt')
        if (ta && !st.promptDirty) { st.geminiPrompt = buildGeminiPrompt(items); ta.value = st.geminiPrompt }
        const sp = document.querySelector('#studio-short-prompt')
        if (sp) sp.value = buildShortPrompt(items)
        if (!st.captionDirty) {
          const cap = document.querySelector('#studio-caption')
          if (cap) { st.caption = top14Caption(items); cap.value = st.caption }
        }
        refreshSaveDraftBtn()
        }, 250)
      }
    }
    bindText('#studio-custom-adjustments', 'customAdjustments')
    bindText('#studio-custom-title', 'customTitle')
    bindText('#studio-custom-subtitle', 'customSubtitle')
    bindText('#studio-footer', 'footerText')
    const dateEl = document.querySelector('#studio-date')
    if (dateEl) dateEl.onchange = () => { st.customDate = dateEl.value; refresh() }
    const timeEl = document.querySelector('#studio-time')
    if (timeEl) timeEl.onchange = () => { st.customTime = timeEl.value; refresh() }
    document.querySelectorAll('[data-studio-suggest-all]').forEach((b) => {
      b.onclick = () => {
        const items = currentItems()
        const set = suggestSet(items, {
          title: st.customTitle.trim() || suggestPreviewTitle(items),
          subtitle: st.customSubtitle.trim() || subtitleOptions(items)[0],
          footer: st.footerText.trim(),
        })
        st.customTitle = set.title
        st.customSubtitle = set.subtitle
        st.footerText = set.footer
        refresh()
      }
    })
    // "Sugerir texto": gira só o campo dele, sem contaminar os demais.
    document.querySelectorAll('[data-studio-suggest]').forEach((b) => {
      b.onclick = () => {
        const field = b.dataset.studioSuggest
        const items = currentItems()
        // Valor vigente visível (campo vazio = placeholder/valor efetivo).
        const current = {
          title: st.customTitle.trim() || suggestPreviewTitle(items),
          subtitle: st.customSubtitle.trim() || subtitleOptions(items)[0],
          footer: st.footerText.trim(),
          date: baseDate(), time: artTime(),
        }[field] || ''
        const value = suggest(field, items, current)
        if (field === 'title') st.customTitle = value
        else if (field === 'subtitle') st.customSubtitle = value
        else if (field === 'footer') st.footerText = value
        else if (field === 'date') st.customDate = value
        else if (field === 'time') st.customTime = value
        refresh()
      }
    })
    const promptTa = document.querySelector('#studio-gemini-prompt')
    if (promptTa) promptTa.oninput = () => { st.geminiPrompt = promptTa.value; st.promptDirty = true; refreshSaveDraftBtn() }
    const kitBtn = document.querySelector('#studio-download-kit')
    if (kitBtn) kitBtn.onclick = () => {
      // Download direto por âncora same-origin, sem fetch/blob/espera:
      // nada aqui pode disparar loading, recarga ou troca de tela.
      const files = [
        [st.customRef?.dataUrl || '/studio-ref-layout.jpg',
          st.customRef ? '1-layout-personalizado.jpg' : '1-layout-aprovado.jpg'],
        [`/studio-mascote-${st.mascot}.jpg`, `2-mascote-${(MASCOT_NAME[st.mascot] || 'Lupi').toLowerCase()}.jpg`],
      ]
      for (const [href, name] of files) {
        const a = document.createElement('a')
        a.href = href
        a.download = name
        a.rel = 'noopener'
        document.body.appendChild(a)
        a.click()
        a.remove()
      }
      toast('Kit baixado: anexe 1-layout e 2-mascote no Gemini, nessa ordem ✨')
    }
    const refFile = document.querySelector('#studio-ref-file')
    if (refFile) refFile.onchange = () => {
      const file = refFile.files?.[0]
      if (!file) return
      const img = new Image()
      const url = URL.createObjectURL(file)
      img.onload = () => {
        URL.revokeObjectURL(url)
        const scale = Math.min(1, 1200 / Math.max(img.width, img.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(img.width * scale))
        canvas.height = Math.max(1, Math.round(img.height * scale))
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
        st.customRef = { name: file.name, dataUrl: canvas.toDataURL('image/jpeg', 0.85) }
        try { localStorage.setItem('pricelens-studio-custom-ref', JSON.stringify(st.customRef)) }
        catch { toast('Referência aplicada nesta sessão, mas grande demais para guardar no navegador') }
        refresh()
        toast('Referência de layout anexada: o prompt já cita a nova diagramação ✨')
      }
      img.onerror = () => { URL.revokeObjectURL(url); toast('Não consegui ler essa imagem — tente outra') }
      img.src = url
    }
    const refReset = document.querySelector('#studio-ref-reset')
    if (refReset) refReset.onclick = () => {
      st.customRef = null
      try { localStorage.removeItem('pricelens-studio-custom-ref') } catch { /* ok */ }
      refresh()
      toast('Layout padrão aprovado restaurado')
    }
    const regenPrompt = document.querySelector('#studio-regen-prompt')
    if (regenPrompt) regenPrompt.onclick = () => { st.promptDirty = false; rerender(); toast('Prompt regerado com a seleção atual') }
    const copyText = async (text, okMsg) => {
      try { await navigator.clipboard.writeText(text); toast(okMsg) }
      catch { prompt('Copie o texto:', text) }
    }
    const copyPrompt = document.querySelector('#studio-copy-prompt')
    if (copyPrompt) copyPrompt.onclick = async () => {
      if (lockedManualOffers().length) { toast('Oferta travada na auditoria na seleção: audite e limpe, ou tire da seleção, antes de copiar o prompt.'); return }
      const text = document.querySelector('#studio-gemini-prompt')?.value || st.geminiPrompt
      await copyText(text, 'Prompt copiado — cole no Gemini com as 2 referências ✨')
      recordPublished(currentItems(), selectionCriterion())
    }
    const copyShort = document.querySelector('#studio-copy-short')
    if (copyShort) copyShort.onclick = () => {
      if (lockedManualOffers().length) { toast('Oferta travada na auditoria na seleção: audite e limpe, ou tire da seleção, antes de copiar o prompt.'); return }
      copyText(document.querySelector('#studio-short-prompt')?.value || '', 'Prompt curto copiado')
    }
    const caption = document.querySelector('#studio-caption')
    if (caption) caption.oninput = () => { st.caption = caption.value; st.captionDirty = true; refreshSaveDraftBtn() }
    const regen = document.querySelector('#studio-regen-caption')
    if (regen) regen.onclick = () => { st.captionDirty = false; rerender() }
    const copyCaption = document.querySelector('#studio-copy-caption')
    if (copyCaption) copyCaption.onclick = () =>
      copyText(document.querySelector('#studio-caption')?.value || st.caption, 'Legenda copiada')
  }


  // Comparativo -> Estudio (26/12): Top 10 maior economia potencial,
  // mesmo produto/quantidade/marca, rival 2o preco, clube com selo.
  function openComparativeTop10() {
    const rows = cachedPool().filter((r) => rivalSavingOf(r) > 0)
      .sort((a,b) => rivalSavingOf(b)-rivalSavingOf(a) || a.o.price-b.o.price).slice(0,10)
    st.artType='top-ofertas'; st.format='unico'; st.totalOffers=10; st.artCount=10; st.topCount=10
    st.selectionCriterion='economia'; st.listCat=''; st.selectedIds=rows.map((r)=>r.o.id)
    st.focusTheme='maior economia do comparativo'; st.customTitle=`TOP ${rows.length} · MAIOR ECONOMIA`
    st.promptDirty=false; st.captionDirty=false; st.openDraftId=null
    toast(rows.length ? `Top ${rows.length} do comparativo pronto no Estúdio` : 'Sem comparativo válido hoje')
    return rows
  }
  return { viewHTML, bind, openComparativeTop10, suggestSet, titleOptions, subtitleOptions, footerOptions, themesOf, themeMatch,
    _test: { st, auditOfferIssues, carouselPlan, buildGeminiPrompt, buildShortPrompt, top14Caption,
      carouselCaption, carouselPrompt, specialSlidePrompt, clampArtCount, makeZip, slideBaseName, coverMascotOf, ctaMascotOf, packageReadme,
      candidates, selectedItems, lockedManualOffers, repeatedProducts,
      criterionDeclaration, effectiveSubtitle, comparisonSummary,
      eligibleForCriterion, sortByCriterion, poolRows, categoryCounts,
      listRows, titleOptions, subtitleOptions, footerOptions, viewHTML,
      optimizeAdjustments, effectiveAdjustments, specialistReview, orderedItems,
      carouselSuggestionData, suggestionHTML,
      ART_TYPES, ORDER_OPTIONS } }
}
