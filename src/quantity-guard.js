// Trava de quantidade (23/12): quantidade incerta NUNCA vira 1kg
// silencioso, produto embalado com marca gravado como 1kg sem alerta
// ganha conferência na revisão, e variante (desfiado/cozido e afins)
// presente no texto lido não some do nome sem alerta.
//
// Caso que motivou: embalagem de 400g de frango desfiado/cozido com
// marca entrou como "Frango 1kg" sem alerta e foi comparada com frango
// de 1kg de verdade. A trava não corrige sozinha (quem decide é o
// admin na revisão/auditoria): ela sinaliza com o campo `alert` que já
// existe — oferta com alerta fica fora da comparação de avulso e da
// arte até o admin conferir no folheto, corrigir ou limpar o alerta.
//
// Onde roda: extração (api/extract-flyer.js, OCR em flyer-parse.js),
// entrada na revisão/lote da vigia (main.js) e auditoria do Estúdio
// (divergência detectável em oferta já gravada). NÃO roda na edição
// manual do admin nem reimpõe a conferência de 1kg depois que ele
// limpou o alerta na revisão (collectReview usa brandedCheck:false:
// só divergência dura — quantidade do texto x gravada, variante
// sumida, incerteza — volta como alerta).
import { norm, canonicalQty, groupedBrandsOf } from './normalize.js'

// Variantes que mudam o produto/comparação. Radical sem acento/gênero
// para casar desfiado/desfiada/desfiados etc.
export const VARIANT_TERMS = [
  ['desfiad', 'desfiado'], ['pre-cozid', 'pré-cozido'], ['pre cozid', 'pré-cozido'],
  ['cozid', 'cozido'], ['defumad', 'defumado'], ['temperad', 'temperado'],
  ['marinad', 'marinado'], ['empanad', 'empanado'], ['rechead', 'recheado'],
  ['fatiad', 'fatiado'], ['ralad', 'ralado'], ['desossad', 'desossado'],
  ['moid', 'moído'], ['congelad', 'congelado'], ['resfriad', 'resfriado'],
  ['sem osso', 'sem osso'], ['com osso', 'com osso'],
  ['em cubos', 'em cubos'], ['em tiras', 'em tiras'],
]

const UNITS = ['kg', 'g', 'gr', 'ml', 'l', 'lt', 'un', 'unid']
const canonicalOf = (qty, unit) => {
  const c = canonicalQty(qty, unit === 'gr' ? 'g' : unit)
  return { qty: c.qty, unit: c.unit }
}
const sameQty = (a, b) => a && b && a.unit === b.unit &&
  Math.abs(a.qty - b.qty) <= Math.max(1, a.qty * 0.01)
export const qtyLabel = (qty, unit) => {
  const q = Number(qty)
  const shown = Number.isFinite(q) ? String(q).replace('.', ',') : '?'
  return `${shown}${unit || 'un'}`
}

// Quantidades citadas num texto ("400g", "1,5L", "6x350ml", "12 un").
// Multipack vira o total (6x350ml = 2100ml) para não acusar divergência
// falsa contra a quantidade total gravada. Preço por kg ("/kg", sem
// número colado na unidade) não é quantidade da embalagem.
export function quantityMentions(text) {
  const t = ` ${norm(text)} `
  const out = []
  const packRe = /(\d+)\s*x\s*(\d+(?:[.,]\d+)?)\s*(kg|g|gr|ml|l|lt|un|unid)\b/g
  let m
  const packSpans = []
  while ((m = packRe.exec(t))) {
    const total = Number(m[1]) * Number(m[2].replace(',', '.'))
    out.push({ ...canonicalOf(total, m[3]), raw: m[0].trim(), pack: true })
    packSpans.push([m.index, m.index + m[0].length])
  }
  const re = /(\d+(?:[.,]\d+)?)\s*(kg|g|gr|ml|l|lt|un|unid)\b/g
  while ((m = re.exec(t))) {
    if (packSpans.some(([a, b]) => m.index >= a && m.index < b)) continue
    // "R$ 29,90/kg" já não casa (sem número colado); "por 1kg" de preço
    // por quilo também não é peso da embalagem.
    const before = t.slice(Math.max(0, m.index - 12), m.index)
    if (/\b(por|\/)\s*$/.test(before) && Number(m[1].replace(',', '.')) === 1 &&
        (m[2] === 'kg' || m[2] === 'l' || m[2] === 'lt')) continue
    out.push({ ...canonicalOf(Number(m[1].replace(',', '.')), m[2]), raw: m[0].trim() })
  }
  return out
}

const UNCERTAIN_RE = /nao especificad|sem peso|peso nao|quantidade nao|nao informad|varia por|varia conforme|ambigu|drenado|nao legivel|ilegivel/
export const isQtyUncertainAlert = (alert) => UNCERTAIN_RE.test(norm(alert))
export const QTY_CHECK_MARK = 'conferir quantidade'
export const QTY_UNCERTAIN_ALERT =
  'peso/quantidade não especificado no folheto — conferir no recorte antes de comparar'
export const brandedKgCheckAlert = (brand) =>
  `${QTY_CHECK_MARK}: produto embalado${brand ? ` (${brand})` : ''} gravado como 1kg — ` +
  'confirmar no folheto se é 1kg mesmo ou embalagem menor (ex.: 400g); ' +
  'se o 1kg estiver impresso, limpe este alerta na revisão'

const variantsIn = (text) => {
  const t = norm(text)
  const found = []
  for (const [stem, label] of VARIANT_TERMS) {
    if (t.includes(stem) && !found.includes(label)) found.push(label)
  }
  // "pré-cozido" já contém "cozido": não duplicar a acusação.
  return found.filter((v) => v !== 'cozido' || !found.includes('pré-cozido'))
}

// Divergências detectáveis sem olhar a imagem: quantidade citada no
// texto lido/nome x quantidade gravada, variante do texto fora do
// nome, incerteza declarada com 1kg, embalado com marca em 1kg.
// sourceText = transcrição do folheto (campo texto da IA / linha do
// OCR); sem ele, o próprio nome gravado é a fonte (auditoria).
export function auditOfferIssues(offer, { sourceText = '', brandedCheck = true } = {}) {
  const o = offer || {}
  const issues = []
  const alert = String(o.alert ?? o.alerta ?? '').trim()
  const qty = Number(o.qty)
  const unit = String(o.unit || '').trim()
  const hasQty = Number.isFinite(qty) && qty > 0 && UNITS.includes(norm(unit))
  const recorded = hasQty ? canonicalOf(qty, norm(unit)) : null
  const source = String(sourceText || o.sourceText || o.texto || '').trim()

  if (!hasQty) {
    issues.push({ kind: 'qty-missing',
      message: 'quantidade ausente ou inválida — não assumir 1kg; conferir no folheto',
      alertText: QTY_UNCERTAIN_ALERT })
  } else if (isQtyUncertainAlert(alert) && recorded.unit === 'g' && recorded.qty === 1000) {
    issues.push({ kind: 'qty-uncertain-1kg',
      message: 'quantidade incerta gravada como 1kg — volta para 1un com alerta até conferir',
      alertText: alert })
  }

  // Quantidade do texto/nome divergente da gravada (o caso 400g x 1kg).
  const mentionSource = [source, o.product].filter(Boolean).join(' ')
  if (recorded && mentionSource) {
    const mentions = quantityMentions(mentionSource)
      .filter((x) => x.unit === recorded.unit || (x.unit !== 'un' && recorded.unit !== 'un'))
    const divergent = mentions.find((x) => !sameQty(x, recorded))
    if (divergent && !mentions.some((x) => sameQty(x, recorded))) {
      issues.push({ kind: 'qty-mismatch',
        message: `quantidade no texto/nome (${divergent.raw}) difere da gravada ` +
          `(${qtyLabel(qty, unit)}) — conferir no folheto`,
        alertText: `${QTY_CHECK_MARK}: texto do folheto indica ${divergent.raw}, ` +
          `mas está gravado ${qtyLabel(qty, unit)} — corrigir a quantidade ou confirmar no recorte`,
        suggestedQty: divergent.qty, suggestedUnit: divergent.unit })
    }
  }

  // Variante presente no texto lido e ausente do nome gravado.
  if (source) {
    const inName = new Set(variantsIn(`${o.product || ''} ${o.brand || ''}`))
    const missing = variantsIn(source).filter((v) => !inName.has(v))
    if (missing.length) {
      issues.push({ kind: 'variant-missing',
        message: `variante "${missing.join('/')}" está no texto do folheto e sumiu do nome`,
        alertText: `conferir variante: "${missing.join('/')}" aparece no folheto e não está ` +
          'no nome do produto — incluir no nome ou confirmar no recorte',
        variants: missing })
    }
  }

  // Marcas distintas agrupadas (Peru Sadia e Perdigão): desagrupar
  // em ofertas separadas por marca; temperado só se impresso.
  const groupedBrands = groupedBrandsOf(o)
  if (groupedBrands.length >= 2) {
    issues.push({ kind: 'grouped-brands',
      message: `marcas distintas agrupadas (${groupedBrands.join(' e ')}) — desagrupar em ofertas separadas por marca, sem inventar variante (temperado só se impresso)`,
      alertText: `produtos agrupados na mesma oferta — marcas ${groupedBrands.join(' e ')}: conferir e desagrupar por marca`,
      brands: groupedBrands })
  }

  // Embalado com marca em 1kg: o erro clássico é embalagem menor
  // (400g/500g) lida como preço por kg. Sem alerta, ganha conferência;
  // com o alerta de conferência, continua listado para auditoria.
  if (brandedCheck && recorded && recorded.unit === 'g' && recorded.qty === 1000 &&
      String(o.brand || '').trim() &&
      !issues.some((i) => i.kind === 'qty-mismatch' || i.kind === 'qty-uncertain-1kg')) {
    issues.push({ kind: 'branded-1kg-check',
      message: 'produto embalado com marca gravado como 1kg — confirmar se é 1kg mesmo ou embalagem menor',
      alertText: brandedKgCheckAlert(String(o.brand).trim()) })
  }
  return issues
}

// Aplica a trava numa oferta recém-extraída (ou entrando na revisão):
// funde os alertas no campo `alert` existente, sem duplicar, e nunca
// deixa incerteza virar 1kg (volta para 1un sinalizado). Não corrige
// quantidade divergente sozinha: quem corrige é o admin, vendo o
// recorte. brandedCheck:false na coleta da revisão (admin já conferiu
// e limpou) — divergência dura continua voltando como alerta.
export function applyQuantityGuard(offer, { sourceText = '', brandedCheck = true } = {}) {
  const o = { ...(offer || {}) }
  const source = String(sourceText || o.sourceText || o.texto || '').trim()
  if (source) o.sourceText = source
  const issues = auditOfferIssues(o, { sourceText: source, brandedCheck })
  let alert = String(o.alert ?? o.alerta ?? '').trim()
  for (const issue of issues) {
    if (issue.kind === 'qty-uncertain-1kg' || issue.kind === 'qty-missing') {
      o.qty = 1; o.unit = 'un' // incerto nunca é 1kg silencioso
    }
    const text = issue.alertText
    const already = norm(alert).includes(norm(text).slice(0, 40)) ||
      (issue.kind === 'branded-1kg-check' && norm(alert).includes(QTY_CHECK_MARK))
    if (text && !already) {
      alert = alert ? `${alert} · ${text}` : text
    }
  }
  o.alert = alert
  if ('alerta' in o) o.alerta = alert
  o.qtyIssues = issues.map((i) => i.kind)
  return o
}
