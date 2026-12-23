// Parser de ofertas de folheto brasileiro a partir do texto/linhas do OCR local.
// Lida com: "R$ 9,99", "9,99", "por 12,90", "de 15,99 por 12,90", preço em
// linha separada do produto (produto nas linhas acima), quantidade/unidade
// (kg, g, L, ml, un, pct), validade e nome do mercado quando legíveis.
// Linha com produto+quantidade mas sem preço legível volta sinalizada
// (price: 0) para a revisão — preço nunca é inventado.
import { normalizeOffer, norm } from './normalize.js'
import { applyQuantityGuard, QTY_UNCERTAIN_ALERT } from './quantity-guard.js'

// Corrige confusões típicas do OCR só no contexto de números/preço.
export function fixOcrLine(text) {
  let t = String(text || '')
  t = t.replace(/\bR[S5]\s*(?=\d)/gi, 'R$ ')
  t = t.replace(/(\d)\s*,\s*(\d{2})\b/g, '$1,$2')          // "9 , 99" -> "9,99"
  t = t.replace(/(\d)\s+\.\s*(\d{2})\b/g, '$1,$2')
  t = t.replace(/(?<=[\d.,])O(?=[\d.,])/g, '0')            // 1O,99 -> 10,99
  t = t.replace(/(?<=[\d.,])[lI|](?=[\d.,])/g, '1')
  t = t.replace(/\b(\d+)\s*,\s*(\d)\b(?!\d)/g, '$1,$20')   // "9,9" -> "9,90" (centavo cortado)
  t = t.replace(/\b(\d+)\s*(Kkg|kG|KG)\b/g, '$1kg')
  return t.replace(/\s+/g, ' ').trim()
}

const UNIT_AFTER = /^\s*(kg|g|gr|mg|ml|l|lt|litros?|un|unid|unidades?|pct|pacotes?)\b/i
// Preço: 1.234,56 | 12,90 | 12.90 (só com R$/por antes) — nunca seguido de unidade
// (isso é quantidade: "1,5L", "2,5kg") nem parte de data.
function findPrices(text) {
  const out = []
  const re = /(r\$\s*|por\s+|apenas\s+|s[oó]\s+)?(\d{1,3}(?:\.\d{3})*,\d{2}|\d{1,4},\d{2}|\d{1,4}\.\d{2}|\d{1,4})(?!\d)/gi
  let m
  while ((m = re.exec(text))) {
    const [, prefix, raw] = m
    const after = text.slice(re.lastIndex)
    const hasCents = /[.,]\d{2}$/.test(raw)
    if (!hasCents && !prefix) continue                       // número solto não é preço
    if (!hasCents && !/r\$/i.test(prefix || '')) continue    // "por 2" ambíguo demais
    if (UNIT_AFTER.test(after)) continue                     // é quantidade
    if (/^\s*\/\s*(kg|g|l|ml|un)\b/i.test(after) && !hasCents) continue
    if (/^\s*%/.test(after)) continue                        // desconto %
    if (/^\s*(x|vezes|parcelas?)\b/i.test(after)) continue  // parcelamento
    const before = text.slice(Math.max(0, m.index - 14), m.index)
    if (/\d\s*\/\s*$/.test(before)) continue                 // parte de data/fração
    const value = Number(raw.replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'))
    if (!value || value <= 0 || value > 10000) continue
    out.push({ value, index: m.index, end: re.lastIndex, raw, prefix: (prefix || '').trim() })
  }
  return out
}

const QTY_RE = /(\d+(?:[.,]\d+)?)\s*(kg|g|gr|mg|ml|l|lt|litros?|un|unid|unidades?|pct|pacotes?|dz|d[uú]zia)\b/i
function extractQty(text) {
  const m = text.match(QTY_RE)
  if (m) {
    let unit = m[2].toLowerCase()
    if (unit === 'l' || unit === 'lt' || unit.startsWith('litro')) unit = 'L'
    else if (unit === 'gr') unit = 'g'
    else if (['unid', 'unidade', 'unidades', 'pct', 'pacote', 'pacotes'].includes(unit)) unit = 'un'
    else if (unit === 'dz' || unit.startsWith('d')) unit = 'un'
    return { qty: Number(m[1].replace(',', '.')) || 1, unit, found: true, rest: text.replace(m[0], ' ') }
  }
  // "/kg" ou "o kg" sem número = preço por 1kg; idem unidade
  if (/(^|\s)\/\s*kg\b/i.test(text) || /\bo\s+kg\b/i.test(text))
    return { qty: 1, unit: 'kg', found: true, rest: text.replace(/\/?\s*kg\b/i, ' ') }
  if (/(^|\s)\/\s*un(id)?\b/i.test(text))
    return { qty: 1, unit: 'un', found: true, rest: text.replace(/\/?\s*un(id)?\b/i, ' ') }
  const bare = /\b(kg|un|pct|pacote)\s*$/i.exec(text.trim())
  if (bare) return { qty: 1, unit: bare[1].toLowerCase() === 'kg' ? 'kg' : 'un', found: true,
    rest: text.trim().replace(/\b(kg|un|pct|pacote)\s*$/i, ' ') }
  // Sem quantidade no texto: incerto. Volta 1un SINALIZADO (alerta na
  // revisão), nunca 1kg nem 1un silencioso comparável.
  return { qty: 1, unit: 'un', found: false, rest: text }
}

const NOISE = /^(ofertas?|promo[cç][aã]o|aproveite|imperd[ií]vel|validade|v[aá]lido|de\s+\d|at[eé]\s+\d|enquanto durarem|imagens meramente|pre[cç]os? v[aá]lidos?|siga|whatsapp|instagram|facebook|delivery|entrega|hor[aá]rio|segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo|total|subtotal|troco|desconto de|economize|leve|pague|gr[aá]tis|brinde)\b/i
const ADDRESS = /\b(rua|av\.?|avenida|pra[cç]a|rodovia|estrada|travessa|alameda)\b/i

function cleanProduct(text) {
  let t = String(text || '')
    .replace(/r\$\s*/gi, ' ')
    .replace(/[|\\]/g, ' ')
    .replace(/\b(de|por|apenas|s[oó])\s*$/i, ' ')
    .replace(/^[^A-Za-zÀ-ÿ0-9]+/, '')
    .replace(/[^A-Za-zÀ-ÿ0-9 )]+$/, '')
    .replace(/\s+/g, ' ').trim()
  // corta cauda de ruído comum
  t = t.replace(/\b(cada|a unidade|o pacote|unidade|pacote)\s*$/i, '').trim()
  return t
}
const hasProductLetters = (t) => /[A-Za-zÀ-ÿ]{3}/.test(t) && cleanProduct(t).length >= 3
const isNoise = (t) => NOISE.test(norm(t)) || ADDRESS.test(t) ||
  /\b\d{2}\/\d{2}(\/\d{2,4})?\b/.test(t) && !findPrices(t).length

function unionBbox(a, b) {
  if (!a) return b || null
  if (!b) return a
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0),
           x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }
}

// Agrupa palavras do Tesseract em linhas, quebrando em colunas quando há um
// vão horizontal grande (folheto em grade: ofertas lado a lado na mesma altura).
export function wordsToLines(words, pageWidth = 0) {
  const ws = (words || []).filter((w) => (w.text || '').trim() && w.bbox)
    .map((w) => ({ text: w.text.trim(), bbox: w.bbox,
      cy: (w.bbox.y0 + w.bbox.y1) / 2, h: Math.max(1, w.bbox.y1 - w.bbox.y0) }))
    .sort((a, b) => a.cy - b.cy || a.bbox.x0 - b.bbox.x0)
  const rows = []
  for (const w of ws) {
    const row = rows.find((r) => Math.abs(r.cy - w.cy) <= Math.max(r.h, w.h) * 0.6)
    if (row) { row.words.push(w); row.cy = (row.cy * (row.words.length - 1) + w.cy) / row.words.length; row.h = Math.max(row.h, w.h) }
    else rows.push({ cy: w.cy, h: w.h, words: [w] })
  }
  const gapLimit = pageWidth ? pageWidth * 0.07 : 90
  const lines = []
  for (const row of rows.sort((a, b) => a.cy - b.cy)) {
    const sorted = row.words.sort((a, b) => a.bbox.x0 - b.bbox.x0)
    let cur = [sorted[0]]
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].bbox.x0 - sorted[i - 1].bbox.x1 > gapLimit) {
        lines.push(cur); cur = []
      }
      cur.push(sorted[i])
    }
    if (cur.length) lines.push(cur)
  }
  return lines.map((ws2) => ({
    text: ws2.map((w) => w.text).join(' '),
    bbox: ws2.reduce((acc, w) => unionBbox(acc, w.bbox), null),
  })).filter((l) => l.text)
}

// lines: [{text, bbox?}] na ordem de leitura. Retorna ofertas normalizadas
// (+ bbox da região produto+preço) e linhas sinalizadas sem preço.
export function parseFlyerLines(inputLines) {
  const lines = (inputLines || [])
    .map((l) => ({ text: fixOcrLine(typeof l === 'string' ? l : l.text), bbox: l.bbox || null }))
    .filter((l) => l.text)
  const offers = []
  const seen = new Set()
  let pending = []   // linhas candidatas a produto aguardando preço (máx. 2)
  const push = (productText, price, bbox, oldPrice = null) => {
    const { qty, unit, rest, found } = extractQty(productText)
    const product = cleanProduct(rest)
    if (!hasProductLetters(product) || isNoise(product)) return false
    // Trava de quantidade: fonte é a linha lida (variante/quantidade
    // que sumirem do nome geram alerta); sem quantidade no texto,
    // alerta de incerteza em vez de 1un silencioso.
    const offer = applyQuantityGuard(normalizeOffer({ product, brand: '', qty, unit, price, oldPrice,
      alert: found ? '' : QTY_UNCERTAIN_ALERT }), { sourceText: productText })
    const key = `${norm(offer.product)}|${offer.qty}|${offer.unit}|${offer.price}`
    if (seen.has(key)) return false
    seen.add(key)
    offers.push({ ...offer, bbox: bbox || null, flagged: !price })
    return true
  }
  const flushFlagged = () => {
    for (const p of pending) {
      if (QTY_RE.test(p.text) && p.text.split(' ').length >= 2) push(p.text, 0, p.bbox)
    }
    pending = []
  }
  for (const line of lines) {
    const prices = findPrices(line.text)
    if (!prices.length) {
      if (hasProductLetters(line.text) && !isNoise(line.text)) {
        pending.push(line)
        if (pending.length > 2) { const drop = pending.shift()
          if (QTY_RE.test(drop.text) && drop.text.split(' ').length >= 2) push(drop.text, 0, drop.bbox) }
      } else if (isNoise(line.text)) flushFlagged()
      continue
    }
    // "de 15,99 por 12,90": preço atual é o depois do "por"; o anterior
    // vira oldPrice (desconto), nunca uma segunda oferta do mesmo produto.
    const porPrice = prices.find((p) => /^por$/i.test(p.prefix))
    const dePrice = prices.find((p) => p !== porPrice && /\bde\s*(r\$\s*)?$/i.test(line.text.slice(0, p.index)))
    let chosen = prices, oldPrice = null
    if (porPrice) {
      chosen = [porPrice]
      const before = prices.filter((p) => p.index < porPrice.index && p.value > porPrice.value)
      oldPrice = (dePrice && dePrice.value > porPrice.value ? dePrice : before[before.length - 1])?.value || null
    } else if (prices.length > 1) {
      const first = prices[0], last = prices[prices.length - 1]
      const between = line.text.slice(first.end, last.index)
      if (last.value < first.value && (/\bde\b/i.test(line.text.slice(0, first.index + 3)) || !hasProductLetters(between))) {
        chosen = [last]; oldPrice = first.value
      }
    }
    let segmentStart = 0
    for (const price of chosen) {
      const before = line.text.slice(segmentStart, price.index)
        .replace(/\bde\s*(r\$\s*)?[\d.,]+\s*(por\s*)?$/i, ' ')
        .replace(/\b(por|apenas|s[oó])\s*$/i, ' ')
      const after = line.text.slice(price.end, price.end + 16)
      let productText = hasProductLetters(cleanProduct(before)) && !isNoise(before) ? before : ''
      let bbox = line.bbox
      if (!productText && pending.length) {
        productText = pending.map((p) => p.text).join(' ')
        bbox = pending.reduce((acc, p) => unionBbox(acc, p.bbox), line.bbox)
        pending = []
      } else if (productText && pending.length) flushFlagged()
      if (productText) {
        // quantidade pode vir depois do preço: "9,99 /kg", "12,90 pct 500g"
        const tail = /^\s*\/?\s*(kg|un|unid)\b/i.exec(after)
        push(tail && !QTY_RE.test(productText) ? `${productText} 1${tail[1]}` : productText, price.value, bbox, oldPrice)
      }
      segmentStart = price.end
    }
    flushFlagged()
  }
  flushFlagged()
  return offers
}

export function parseFlyerText(text) {
  return parseFlyerLines(String(text || '').split('\n'))
}

export function guessMarketAndValidity(fullText) {
  const t = String(fullText || '')
  let marketGuess = '', addressGuess = '', validGuess = ''
  const known = ['supermercado', 'atacado', 'mercado', 'hipermercado', 'dalila', 'super ssv', 'abc']
  for (const raw of t.split('\n').map((l) => fixOcrLine(l)).filter(Boolean).slice(0, 14)) {
    const n = norm(raw)
    if (known.some((k) => n.includes(k)) && raw.length >= 4 && raw.length <= 60
        && !findPrices(raw).length && !/validade|oferta/.test(n)) {
      marketGuess = raw.replace(/[^A-Za-zÀ-ÿ0-9 &.'-]/g, '').replace(/\s+/g, ' ').trim()
      break
    }
  }
  const addrM = t.match(/(Rua|Av\.?|Avenida|Praça|Rodovia|Estrada)[^\n]{5,80}/i)
  if (addrM) addressGuess = fixOcrLine(addrM[0])
  const dates = [...t.matchAll(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/g)]
    .map((m) => {
      const y = m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : String(new Date().getFullYear())
      const iso = `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
      return Number.isNaN(Date.parse(iso)) ? '' : iso
    }).filter(Boolean).sort()
  if (dates.length) validGuess = dates[dates.length - 1]
  return { marketGuess, addressGuess, validGuess }
}

// Parser espacial para folheto em grade: cada preço é uma âncora; o produto
// são as palavras acima dele, dentro da mesma coluna (fronteiras no meio do
// caminho entre preços vizinhos da mesma fileira). É o que resolve o folheto
// colorido em que o OCR junta as colunas numa linha só.
export function parseFlyerWords(words, pageWidth = 0) {
  const ws = (words || []).filter((w) => (w.text || '').trim() && w.bbox)
    .map((w) => ({ text: fixOcrLine(w.text), bbox: w.bbox,
      cx: (w.bbox.x0 + w.bbox.x1) / 2, cy: (w.bbox.y0 + w.bbox.y1) / 2,
      h: Math.max(1, w.bbox.y1 - w.bbox.y0) }))
    .filter((w) => w.text)
  const priceWord = (t) => {
    const m = /^(?:r\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2}|\d{1,4}\.\d{2})$/.exec(t)
    return m ? Number(m[1].replace(/\.(?=\d{3}\b)/g, '').replace(',', '.')) : 0
  }
  const anchors = ws.filter((w) => priceWord(w.text) > 0 && priceWord(w.text) <= 10000)
    .map((w) => ({ ...w, price: priceWord(w.text) }))
  if (!anchors.length) return []
  // Preço antigo riscado/menor logo acima do promocional, na mesma coluna:
  // pareia os dois (de/por ou fonte menor) em vez de criar oferta duplicada.
  for (const a of anchors) {
    const below = anchors.filter((b) => b !== a && b.cy > a.cy
      && b.cy - a.cy <= Math.max(a.h, b.h) * 4.5 && b.price < a.price
      && Math.abs(b.cx - a.cx) <= Math.max(a.bbox.x1 - a.bbox.x0, b.bbox.x1 - b.bbox.x0) * 1.35)
      .sort((x, y) => x.cy - y.cy)[0]
    if (!below) continue
    const nearWord = (anchor, re) => ws.some((w) => re.test(w.text)
      && Math.abs(w.cy - anchor.cy) <= Math.max(w.h, anchor.h)
      && w.bbox.x1 <= anchor.bbox.x0 + anchor.h && anchor.bbox.x0 - w.bbox.x1 <= anchor.h * 4)
    if (nearWord(a, /^de$/i) || nearWord(below, /^por$/i) || a.h < below.h * 0.92) {
      a.isOldPrice = true
      below.oldPrice = Math.max(below.oldPrice || 0, a.price)
    }
  }
  const liveAnchors = anchors.filter((a) => !a.isOldPrice)
  // fileiras de preços (mesma altura aproximada)
  const rows = []
  for (const a of [...liveAnchors].sort((x, y) => x.cy - y.cy)) {
    const row = rows.find((r) => Math.abs(r.cy - a.cy) <= Math.max(r.h, a.h) * 0.8)
    if (row) row.items.push(a); else rows.push({ cy: a.cy, h: a.h, items: [a] })
  }
  rows.sort((a, b) => a.cy - b.cy)
  const offers = []
  const seen = new Set()
  let prevRowBottom = 0
  for (const row of rows) {
    const items = row.items.sort((a, b) => a.cx - b.cx)
    for (let i = 0; i < items.length; i++) {
      const a = items[i]
      const left = i === 0 ? 0 : (items[i - 1].cx + a.cx) / 2
      const right = i === items.length - 1 ? (pageWidth || a.bbox.x1 * 2) : (a.cx + items[i + 1].cx) / 2
      const bandTop = Math.max(prevRowBottom, a.bbox.y0 - a.h * 7)
      const above = ws.filter((w) => w !== a && !priceWord(w.text)
        && w.cx >= left && w.cx < right
        && w.bbox.y1 <= a.bbox.y0 + a.h * 0.35 && w.cy >= bandTop
        && !/^r\$$/i.test(w.text))
        .sort((x, y) => x.cy - y.cy || x.bbox.x0 - y.bbox.x0)
      // agrupa em linhas e descarta ruído (validade, endereço, chamadas)
      const lineTexts = []
      for (const w of above) {
        const line = lineTexts.find((l) => Math.abs(l.cy - w.cy) <= Math.max(l.h, w.h) * 0.6)
        if (line) line.words.push(w); else lineTexts.push({ cy: w.cy, h: w.h, words: [w] })
      }
      const productText = lineTexts.sort((x, y) => x.cy - y.cy)
        .map((l) => l.words.sort((x, y) => x.bbox.x0 - y.bbox.x0).map((w) => w.text).join(' '))
        .filter((t) => hasProductLetters(t) || QTY_RE.test(t) || /^(kg|un|pct|unidade)$/i.test(t.trim()))
        .filter((t) => !isNoise(t) && !ADDRESS.test(t))
        .slice(-3).join(' ')
      if (!hasProductLetters(productText)) continue
      const { qty, unit, rest, found } = extractQty(productText)
      const product = cleanProduct(rest)
      if (!hasProductLetters(product) || isNoise(product)) continue
      const offer = applyQuantityGuard(normalizeOffer({ product, brand: '', qty, unit,
        price: a.price, oldPrice: a.oldPrice || null,
        alert: found ? '' : QTY_UNCERTAIN_ALERT }), { sourceText: productText })
      const key = `${norm(offer.product)}|${offer.qty}|${offer.unit}|${offer.price}`
      if (seen.has(key)) continue
      seen.add(key)
      const bbox = above.reduce((acc, w) => unionBbox(acc, w.bbox), a.bbox)
      offers.push({ ...offer, bbox, flagged: false })
    }
    prevRowBottom = Math.max(...row.items.map((a) => a.bbox.y1))
  }
  return offers
}
