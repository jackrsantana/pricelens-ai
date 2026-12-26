// Sugestão automática de carrossel do dia (26/12, pedido de Jackson):
// analisa as ofertas vigentes LIMPAS por categoria (o Estúdio já entrega
// só vigente sem alerta, sem quarentena, sem trava de auditoria, sem
// condição de clube/grupo/pack e deduplicada por produto+quantidade) e
// propõe 2-3 slides de categoria ordenados pela força real do dia —
// carnes num dia, hortifruti no outro, conforme a base, não o calendário
// fixo. A sugestão só PREENCHE a fila de geração e o formulário do
// Estúdio: nada é gerado nem postado, e tudo continua editável antes de
// gerar (categoria/mascote da fila, capa/contracapa, itens por slide,
// critério, título).
//
// Economia comparável = diferença contra o 2º menor preço do MESMO tipo
// normalizado + quantidade + mesma marca quando a marca está no card,
// acima do piso (R$ 0,50 e 2%), já calculada pelo Estúdio (rivalsOf /
// comparisonSaving, regras Pérgola de 25/12). Menor fora do grupo nunca
// entra nessa conta: ele segue só como nota ⚠️ Há menor no card.
//
// Pontuação de cada categoria (0-100, transparente na tela):
//   35 · economia total do Top 10 do slide (soma comparável dos 10)
//   20 · economia média comparável desses itens
//   20 · quantidade de ofertas limpas (enche o Top 10 + profundidade)
//   15 · quantos dos 10 têm comparativo válido
//    5 · urgência real (itens do Top 10 vencendo em até 2 dias)
//    5 · sazonalidade/calendário do dia (empate, nunca manda sozinho)
// Economia total/média são normalizadas pela melhor categoria do dia,
// então o score compara categorias entre si no mesmo dia.

const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0))

// Mascote natural de cada categoria (preset de Jackson: Lupi apresenta
// Natal, Faro fareja carnes, Olívia analisa hortifruti). Na montagem do
// carrossel, mascote já usado num slide anterior cede para o próximo
// livre, para os 2-3 slides não repetirem o mesmo mascote.
const MASCOT_BY_THEME = {
  Natal: 'lupi', Páscoa: 'lupi', Bebidas: 'lupi', Mercearia: 'lupi',
  'Arroz Feijão e Básicos': 'lupi', 'Casa e Utilidades': 'lupi',
  'Carnes e Aves': 'faro', 'Padaria e Congelados': 'faro',
  'Doces e Snacks': 'faro', 'Bebê e Pet': 'faro',
  Hortifruti: 'olivia', 'Frios e Laticínios': 'olivia',
  'Massas e Molhos': 'olivia', 'Limpeza e Lavanderia': 'olivia',
  'Higiene e Beleza': 'olivia',
}
export const mascotForTheme = (theme, usedMascots = []) => {
  const preferred = MASCOT_BY_THEME[theme] || 'lupi'
  if (!usedMascots.includes(preferred)) return preferred
  return ['lupi', 'faro', 'olivia'].find((m) => !usedMascots.includes(m)) || preferred
}

// Métricas de uma categoria já descontados os produtos usados nos
// slides anteriores (produto não repete entre slides, nem quando a
// etiqueta de ocasião — Natal — se sobrepõe à categoria principal).
// `items` vem na ordem da cascata (economia > desconto > unidade),
// com folga além de 10 para o Top 10 se recompor após a dedupe.
function categoryMetrics(cat, usedKeys, perSlide) {
  const items = (cat.items || []).filter((it) => !usedKeys.has(it.key))
  const top = items.slice(0, perSlide)
  const comparableTop = top.filter((it) => it.saving > 0)
  const topSaving = comparableTop.reduce((a, it) => a + it.saving, 0)
  const overlap = (cat.items || []).length - items.length
  return {
    theme: cat.theme,
    cleanCount: Math.max(0, (cat.cleanCount || 0) - overlap),
    comparableCount: cat.comparableCount || 0,
    totalSaving: cat.totalSaving || 0,
    avgSaving: cat.avgSaving || 0,
    seasonal: Boolean(cat.seasonal),
    topCount: top.length,
    topKeys: top.map((it) => it.key),
    topSaving,
    topAvgSaving: comparableTop.length ? topSaving / comparableTop.length : 0,
    comparableTop: comparableTop.length,
    expiringSoonTop: top.filter((it) => it.expiringSoon).length,
  }
}

// maxima fixa a escala do dia: sem ela, a última categoria restante
// viraria "a melhor" por renormalização e slide fraco entraria com
// score alto. Calculada uma vez, sobre todas as categorias do dia.
function scoreMetrics(metrics, maxima = null) {
  const maxTopSaving = maxima?.topSaving ??
    Math.max(0, ...metrics.map((m) => m.topSaving))
  const maxAvgSaving = maxima?.avgSaving ??
    Math.max(0, ...metrics.map((m) => m.topAvgSaving))
  return metrics.map((m) => {
    const parts = {
      economiaTotal: maxTopSaving > 0 ? 35 * (m.topSaving / maxTopSaving) : 0,
      economiaMedia: maxAvgSaving > 0 ? 20 * (m.topAvgSaving / maxAvgSaving) : 0,
      quantidade: 20 * (0.7 * clamp01(m.cleanCount / 10) +
        0.3 * clamp01(m.cleanCount / 30)),
      comparaveis: 15 * clamp01(m.comparableTop / 10),
      urgencia: m.topCount ? 5 * (m.expiringSoonTop / m.topCount) : 0,
      sazonal: m.seasonal ? 5 : 0,
    }
    const score = Object.values(parts).reduce((a, v) => a + v, 0)
    return { ...m, parts, score: Math.round(score * 10) / 10 }
  }).sort((a, b) => b.score - a.score || b.topSaving - a.topSaving ||
    b.cleanCount - a.cleanCount || String(a.theme).localeCompare(String(b.theme)))
}

// Ranking completo do dia (para a tela mostrar o porquê), sem dedupe.
export const rankCarouselCategories = (categories, perSlide = 10) =>
  scoreMetrics((categories || []).map((c) => categoryMetrics(c, new Set(), perSlide)))

// Escolhe os slides um a um: a cada rodada as categorias restantes são
// repontuadas sem os produtos já usados, então Natal e Carnes e Aves
// disputam pelos itens que realmente sobrariam para o slide seguinte.
// Slide extra só entra se tiver base mínima (4 ofertas limpas) e força
// mínima (score 25): carrossel de 2 slides fortes vale mais que um
// terceiro slide de enchimento. Com base fraca, devolve o que é real
// (1 slide, ou nenhum) e a tela avisa — nunca inventa categoria.
export function pickCarouselSlides(categories, { maxSlides = 3, perSlide = 10 } = {}) {
  const usedKeys = new Set()
  const usedMascots = []
  const slides = []
  const remaining = [...(categories || [])]
  const initial = remaining.map((c) => categoryMetrics(c, new Set(), perSlide))
  const maxima = { topSaving: Math.max(0, ...initial.map((m) => m.topSaving)),
    avgSaving: Math.max(0, ...initial.map((m) => m.topAvgSaving)) }
  while (slides.length < maxSlides && remaining.length) {
    const ranked = scoreMetrics(remaining.map((c) =>
      categoryMetrics(c, usedKeys, perSlide)), maxima)
    const best = ranked.find((m) => m.topCount >= 3 &&
      (slides.length === 0 || (m.cleanCount >= 4 && m.score >= 25)))
    if (!best) break
    const mascot = mascotForTheme(best.theme, usedMascots)
    usedMascots.push(mascot)
    for (const k of best.topKeys) usedKeys.add(k)
    slides.push({ ...best, mascot })
    const idx = remaining.findIndex((c) => c.theme === best.theme)
    if (idx >= 0) remaining.splice(idx, 1)
  }
  return slides
}
