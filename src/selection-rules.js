// Regras de seleção/comparativo/auditoria (23/12/2026, decisão de Jackson
// após analisar os 3 slides gerados): fonte única para Estúdio, aba
// Ofertas, Comparativo e Dashboard — nenhum critério paralelo por tela.
//
// Piso do comparativo: "economize" só existe quando a diferença do 1º
// para o 2º menor preço (outro mercado, mesmo produto+quantidade) é de
// pelo menos R$ 0,50 E pelo menos 2% do 2º preço. Abaixo disso é ruído
// de centavos (o caso "economize R$ 0,01" que entrou na arte): não vira
// comparativo em seleção, card, prompt, legenda, subtítulo nem soma.
// Os dois lados do piso importam: R$ 0,50 num item de R$ 100 é 0,5%
// (irrelevante); 5% num item de R$ 2,00 são R$ 0,10 (também não muda a
// compra). Meio real e 2% é o mínimo que o bolso percebe.
export const COMPARISON_MIN_SAVING_BRL = 0.5
export const COMPARISON_MIN_SAVING_PCT = 2

// Economia comparativa entre o destaque (1º menor preço) e o rival
// (2º menor preço de outro mercado). valid=false abaixo do piso: quem
// chama NÃO mostra comparativo nem soma essa diferença em lugar nenhum.
export function comparisonSaving(bestPrice, rivalPrice) {
  const best = Number(bestPrice), rival = Number(rivalPrice)
  const raw = Number.isFinite(best) && Number.isFinite(rival) ? rival - best : 0
  const pct = rival > 0 && raw > 0 ? (raw / rival) * 100 : 0
  const valid = raw >= COMPARISON_MIN_SAVING_BRL - 1e-9 &&
    pct >= COMPARISON_MIN_SAVING_PCT - 1e-9
  return { rawSaving: Math.max(0, raw), rawPct: pct,
    saving: valid ? raw : 0, savingPct: valid ? pct : 0, valid }
}
export const isValidComparison = (bestPrice, rivalPrice) =>
  comparisonSaving(bestPrice, rivalPrice).valid

// Trava de auditoria: oferta com alerta gravado ou divergência
// detectável (quantidade do texto/nome x gravada, variante sumida,
// quantidade ausente/incerta virada 1kg) NÃO entra em top, seleção
// automática nem arte até o admin auditar no folheto e limpar.
// "branded-1kg-check" sozinho é só suspeita de conferência (embalado
// com marca em 1kg pode ser 1kg legítimo): ele lista na fila de
// auditoria, mas não trava — quem trava é alerta/divergência de verdade
// (caso Avivar desfiado 400g gravado como 1kg).
export const AUDIT_LOCK_KINDS = ['qty-mismatch', 'variant-missing',
  'qty-missing', 'qty-uncertain-1kg']
export function auditLockIssues(offer, auditOfferIssues) {
  const o = offer || {}
  const alert = String(o.alert ?? o.alerta ?? '').trim()
  const issues = typeof auditOfferIssues === 'function'
    ? auditOfferIssues(o, { sourceText: o.sourceText || o.texto || '' })
        .filter((i) => AUDIT_LOCK_KINDS.includes(i.kind))
    : []
  return { locked: Boolean(alert) || issues.length > 0, alert, issues }
}
export const isAuditLocked = (offer, auditOfferIssues) =>
  auditLockIssues(offer, auditOfferIssues).locked

// Critérios de seleção explícitos do Estúdio (escolhíveis na tela).
// O critério escolhido ordena os cards e fica escrito no subtítulo da
// arte e na legenda; a conta declarada é só sobre os itens exibidos.
export const SELECTION_CRITERIA = {
  economia: {
    label: 'Maior economia contra o 2º menor preço',
    short: 'maior economia contra o 2º menor preço',
    title: 'MAIOR ECONOMIA',
  },
  desconto: {
    label: 'Maior desconto anunciado no folheto',
    short: 'maior desconto anunciado no folheto',
    title: 'MAIOR DESCONTO',
  },
  unidade: {
    label: 'Menor preço por unidade/kg',
    short: 'menor preço por unidade/kg',
    title: 'MENOR PREÇO POR UNIDADE/KG',
  },
}
export const SELECTION_CRITERION_KEYS = Object.keys(SELECTION_CRITERIA)
export const normalizeSelectionCriterion = (v) =>
  SELECTION_CRITERION_KEYS.includes(v) ? v : 'economia'
