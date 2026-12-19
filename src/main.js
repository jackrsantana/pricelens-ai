import './style.css'
import { comparisonKey, canonicalProduct, normalizeOffer, norm as normText } from './normalize.js'
import { parseFlyerLines, parseFlyerText, parseFlyerWords, guessMarketAndValidity, wordsToLines } from './flyer-parse.js'
import { createInstagramStudio } from './instagram-studio.js'
import { createPwa } from './pwa.js'

// ---------- slogan dinâmico (título da aba + cabeçalho da barra lateral) ----------
const SLOGANS = [
  'Nenhum preço escapa',
  'Oferta falsa aqui não passa',
  'Farejamos o menor preço',
  'Preço alto? Aqui não.',
  'Olho vivo no seu bolso',
  'O mercado inteiro numa lupa só',
  'Seu bolso enxerga mais longe',
]
let sloganIdx = 0
const currentSlogan = () => SLOGANS[sloganIdx]
function applySlogan() {
  document.title = `PriceLens.AI · ${currentSlogan()}`
  document.querySelectorAll('[data-slogan]').forEach((el) => { el.textContent = currentSlogan() })
}
applySlogan()
if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  setInterval(() => {
    const els = document.querySelectorAll('[data-slogan]')
    els.forEach((el) => el.classList.add('slogan-out'))
    setTimeout(() => {
      sloganIdx = (sloganIdx + 1) % SLOGANS.length
      applySlogan()
      document.querySelectorAll('[data-slogan]').forEach((el) => el.classList.remove('slogan-out'))
    }, 350)
  }, 7000)
}

// ---------- estado ----------
const emptyState = () => ({ markets: [], offers: [], flyers: [], list: [], wishes: [], recipes: [], priceHistory: [] })
let S = emptyState()
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

// IndexedDB (imagens de folhetos/recortes) com fallback para localStorage
const idb = {
  db: null,
  open() {
    return new Promise((res) => {
      try {
        const r = indexedDB.open('pricelens', 1)
        r.onupgradeneeded = () => r.result.createObjectStore('kv')
        r.onsuccess = () => { idb.db = r.result; res(true) }
        r.onerror = () => res(false)
      } catch { res(false) }
    })
  },
  get(key) {
    return new Promise((res) => {
      if (!idb.db) return res(null)
      const rq = idb.db.transaction('kv').objectStore('kv').get(key)
      rq.onsuccess = () => res(rq.result || null)
      rq.onerror = () => res(null)
    })
  },
  set(key, val) {
    return new Promise((res) => {
      if (!idb.db) return res(false)
      const rq = idb.db.transaction('kv', 'readwrite').objectStore('kv').put(val, key)
      rq.onsuccess = () => res(true)
      rq.onerror = () => res(false)
    })
  },
}
let saveTimer = null
function save() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(async () => {
    const ok = await idb.set('state', JSON.parse(JSON.stringify(S)))
    if (!ok) { try { localStorage.setItem('pricelens-state', JSON.stringify(S)) } catch { /* cheio */ } }
  }, 250)
}
async function load() {
  await idb.open()
  let data = await idb.get('state')
  if (!data) { try { data = JSON.parse(localStorage.getItem('pricelens-state') || 'null') } catch { data = null } }
  if (data && Array.isArray(data.markets)) S = { ...emptyState(), ...data }
  sanitizeStateDates()
}

// ---------- helpers ----------
const $ = (s, el = document) => el.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const money = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
const dateOnly = (v) => { const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[1]}-${m[2]}-${m[3]}` : '' }
const fmtDate = (iso) => { const d = dateOnly(iso); return d ? d.split('-').reverse().join('/') : '—' }
const marketName = (id) => S.markets.find((m) => m.id === id)?.name || 'Mercado removido'
// A IA às vezes lê o ano errado no folheto (ex.: 2024 em vez de 2026) e a oferta
// nasce "vencida". Se a validade está muito antes da data de cadastro, o ano foi
// lido errado: sobe o ano até ficar plausível. Validade vazia = vigente.
function normalizeValidity(iso, refISO) {
  let d = dateOnly(iso); if (!d) return ''
  const ref = dateOnly(refISO) || todayISO()
  const refMs = Date.parse(ref + 'T12:00:00Z')
  for (let i = 0; i < 4 && Date.parse(d + 'T12:00:00Z') < refMs - 45 * 864e5; i++) {
    const [y, m, dd] = d.split('-'); d = `${Number(y) + 1}-${m}-${dd}`
  }
  return d
}
function sanitizeStateDates() {
  for (const o of S.offers) o.validUntil = normalizeValidity(o.validUntil, o.createdAt)
  for (const f of S.flyers) {
    f.validUntil = normalizeValidity(f.validUntil, f.createdAt)
    f.validFrom = normalizeValidity(f.validFrom, f.createdAt)
  }
}
const isValid = (o) => { const d = normalizeValidity(o.validUntil, o.createdAt); return !d || d >= todayISO() }
const unitPrice = (o) => (o.qty ? o.price / o.qty : o.price)
const unitLabel = (o) => (o.unit === 'un' ? '/un' : `/${o.unit}`)
const groupKey = (o) => comparisonKey(o)


// ---------- desconto + histórico de preços ("oferta de verdade?") ----------
const discountPct = (o) => (o?.oldPrice > o.price ? ((o.oldPrice - o.price) / o.oldPrice) * 100 : 0)
const discountBadge = (o) => discountPct(o) >= 1
  ? `<span class="badge discount">−${discountPct(o).toFixed(0)}% no folheto</span>` : ''
const oldPriceHTML = (o) => o?.oldPrice > o.price
  ? `<span class="old-price">de ${money(o.oldPrice)}</span> ` : ''
let _histCache = null, _histKey = '', _verdictCache = new Map()
function historyRecords() {
  const key = `${S.offers.length}|${(S.priceHistory || []).length}|${S.offers[0]?.id || ''}|${S.offers[S.offers.length - 1]?.id || ''}`
  if (_histCache && _histKey === key) return _histCache
  _histKey = key; _verdictCache = new Map()
  const rows = [...(S.priceHistory || [])]
  const seen = new Set(rows.map((h) => `${h.offerId || ''}|${h.price}|${dateOnly(h.recordedAt)}|${h.marketId || ''}`))
  // Reserva local (sem Supabase / antes da 1ª sincronização): a oferta atual
  // também é um registro de preço, sem duplicar o que já veio do banco.
  for (const o of S.offers) {
    const rec = { id: `local-${o.id}`, offerId: o.id, product: o.product, brand: o.brand || '',
      qty: o.qty, unit: o.unit, marketId: o.marketId, marketName: marketName(o.marketId),
      price: o.price, oldPrice: o.oldPrice || null, validFrom: '', validUntil: o.validUntil || '',
      flyerId: o.flyerId || '', recordedAt: o.createdAt || todayISO() }
    const k = `${rec.offerId}|${rec.price}|${dateOnly(rec.recordedAt)}|${rec.marketId}`
    if (!seen.has(k)) rows.push(rec)
  }
  _histCache = rows.sort((a, b) => String(a.recordedAt).localeCompare(String(b.recordedAt)))
  return _histCache
}
const historyFor = (o) => historyRecords().filter((h) => groupKey(h) === groupKey(o))
const medianOf = (vals) => {
  if (!vals.length) return 0
  const v = [...vals].sort((a, b) => a - b), mid = v.length >> 1
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2
}
function priceVerdict(o) {
  historyRecords() // garante cache válido
  const ck = `${o.id}|${o.price}|${o.oldPrice || ''}`
  if (_verdictCache.has(ck)) return _verdictCache.get(ck)
  const v = priceVerdictCalc(o)
  _verdictCache.set(ck, v)
  return v
}
function priceVerdictCalc(o) {
  const all = historyFor(o)
  // "Anterior" = registro de outra oferta, ou da mesma oferta com outro preço:
  // o registro idêntico da oferta atual não conta como evidência.
  const prior = all.filter((h) => !(h.offerId && h.offerId === o.id && Number(h.price) === Number(o.price)))
  const prices = prior.map((h) => Number(h.price)).filter((v) => v > 0)
  const minRec = prior.length ? [...prior].sort((a, b) => a.price - b.price)[0] : null
  const median = medianOf(prices)
  const avg = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : 0
  const base = { prior, all, count: prior.length, minRec, median, avg,
    evidence: prior.length
      ? `${prior.length} registro(s) anterior(es) · menor ${money(minRec.price)} em ${fmtDate(minRec.recordedAt)} · mediana ${money(median)}`
      : 'nenhum registro anterior deste produto + quantidade' }
  if (prior.length < 3) {
    return { ...base, label: 'Histórico ainda curto', cls: 'info',
      text: 'Ainda não há registros suficientes para confirmar se o desconto é real. Cada folheto novo alimenta o histórico.' }
  }
  if (o.oldPrice > o.price && o.oldPrice > median * 1.25 && o.oldPrice > minRec.price * 1.35) {
    return { ...base, label: 'Preço antigo possivelmente inflado', cls: 'exp',
      text: `O “de ${money(o.oldPrice)}” está bem acima da mediana histórica (${money(median)}). Compare pelo preço atual, não pelo desconto anunciado.` }
  }
  if (o.price <= minRec.price) {
    return { ...base, label: 'Menor preço já visto', cls: 'ok',
      text: `É o menor preço registrado para este produto + quantidade (${base.evidence}).` }
  }
  if (discountPct(o) >= 10 && o.price <= median) {
    return { ...base, label: 'Desconto real', cls: 'ok',
      text: `Desconto de ${discountPct(o).toFixed(0)}% e preço atual abaixo da mediana histórica (${money(median)}).` }
  }
  if (o.price < median * 0.95) {
    return { ...base, label: 'Abaixo da média histórica', cls: 'ok',
      text: `Preço atual abaixo da mediana de ${money(median)} dos registros anteriores.` }
  }
  if (minRec.price < o.price) {
    return { ...base, label: `Já esteve mais barato em ${fmtDate(minRec.recordedAt)}`, cls: 'warn',
      text: `O menor registro foi ${money(minRec.price)} em ${fmtDate(minRec.recordedAt)}${minRec.marketName ? ' no ' + minRec.marketName : ''}.` }
  }
  return { ...base, label: 'Preço dentro do histórico', cls: 'info', text: base.evidence }
}
const verdictBadge = (o) => {
  const v = priceVerdict(o)
  // No card só aparece com base suficiente; detalhe mostra a evidência completa.
  return v.count >= 3 ? `<span class="badge ${v.cls}" title="${esc(v.evidence)}">${esc(v.label)}</span>` : ''
}
// Desconto "real": contra a mediana histórica quando há base; senão o anunciado.
function realDiscountPct(o) {
  const v = priceVerdict(o)
  if (v.count >= 3 && v.median > o.price) return ((v.median - o.price) / v.median) * 100
  return discountPct(o)
}

// ---------- base "oferta fantasma" (interno, sem ranking público ainda) ----------
// Estrutura para o futuro ranking: mede, a partir do price_history, quantas
// vezes o mesmo preço promocional se repetiu e se o preço "original" anunciado
// já foi praticado de verdade. Sem histórico suficiente (>= 5 registros e
// >= 3 repetições do mesmo preço), NÃO acusa nada: retorna null.
function ghostOfferScore(o) {
  if (!o.oldPrice || o.oldPrice <= o.price) return null
  const hist = historyFor(o).filter((h) => h.marketId === o.marketId)
  if (hist.length < 5) return null
  const samePromo = hist.filter((h) => Math.abs(Number(h.price) - o.price) < 0.005).length
  const oldPracticed = hist.some((h) => Math.abs(Number(h.price) - o.oldPrice) < 0.005)
  if (samePromo < 3) return null
  return { records: hist.length, samePromo, oldPracticed,
    score: samePromo / hist.length + (oldPracticed ? 0 : 0.5) }
}

const CATEGORIES = [
  ['Hortifruti', ['banana', 'maca', 'laranja', 'tomate', 'cebola', 'batata', 'alface', 'cenoura', 'limao', 'mamao', 'abacaxi', 'uva', 'morango', 'pimentao', 'alho', 'abobora', 'mandioca', 'melancia', 'manga', 'pera', 'couve', 'brocolis']],
  ['Carnes e frios', ['carne', 'frango', 'peixe', 'linguica', 'presunto', 'queijo', 'bacon', 'salsicha', 'mortadela', 'file', 'costela', 'picanha', 'acem', 'patinho', 'tilapia', 'salmao', 'camarao', 'pernil', 'lombo']],
  ['Mercearia', ['arroz', 'feijao', 'macarrao', 'farinha', 'acucar', 'cafe', 'oleo', 'azeite', 'sal', 'molho', 'extrato', 'milho', 'ervilha', 'atum', 'sardinha', 'biscoito', 'bolacha', 'chocolate', 'leite condensado', 'creme de leite', 'fermento', 'aveia', 'granola']],
  ['Laticínios e ovos', ['leite', 'iogurte', 'manteiga', 'margarina', 'requeijao', 'ovo', 'ovos', 'nata', 'coalhada']],
  ['Bebidas', ['refrigerante', 'suco', 'cerveja', 'vinho', 'agua', 'energetico', 'cha', 'coca', 'guarana', 'vodka', 'whisky', 'espumante']],
  ['Limpeza', ['detergente', 'sabao', 'amaciante', 'desinfetante', 'agua sanitaria', 'esponja', 'papel higienico', 'alcool', 'limpador', 'veja', 'omo']],
  ['Higiene', ['shampoo', 'sabonete', 'creme dental', 'desodorante', 'fralda', 'absorvente', 'escova', 'condicionador', 'protetor solar']],
  ['Padaria e congelados', ['pao', 'bolo', 'pizza', 'lasanha congelada', 'sorvete', 'hamburguer', 'nuggets', 'batata frita', 'croissant', 'rosca']],
]
function categoryOf(product) {
  const p = canonicalProduct(product)
  for (const [cat, words] of CATEGORIES) if (words.some((w) => p.includes(w))) return cat
  return 'Outros'
}

function groups(onlyValid = true) {
  const map = new Map()
  for (const o of S.offers) {
    if (onlyValid && !isValid(o)) continue
    const k = groupKey(o)
    if (!map.has(k)) map.set(k, [])
    map.get(k).push(o)
  }
  return [...map.values()].map((offers) => {
    const sorted = [...offers].sort((a, b) => a.price - b.price)
    const best = sorted[0], worst = sorted[sorted.length - 1]
    return { product: best.product, qty: best.qty, unit: best.unit, offers: sorted, best, worst,
      saving: worst.price - best.price,
      savingPct: worst.price ? ((worst.price - best.price) / worst.price) * 100 : 0,
      markets: new Set(sorted.map((o) => o.marketId)).size }
  }).sort((a, b) => b.savingPct - a.savingPct)
}
const comparedGroups = () => groups(true).filter((g) => g.markets >= 2)
const potentialSaving = () => comparedGroups().reduce((a, g) => a + g.saving, 0)

function wishMatches(w) {
  const term = canonicalProduct(w.term)
  return S.offers.filter((o) => isValid(o) && canonicalProduct(o.product, o.brand).includes(term)
    && (!w.qty || Number(o.qty) === Number(w.qty))
    && (!w.maxPrice || o.price <= Number(w.maxPrice)))
    .sort((a, b) => a.price - b.price)
}
let loadingCount = 0
// Mascotes revelados revezam no loading: Lupi (anfitrião) e Faro (farejador).
const LOADING_MASCOTS = [
  { img: '/lupi-loading.png', phrases: ['Lupi está conferindo os preços...', 'Lupi está de lupa nos folhetos...', 'Lupi está comparando pra você...'] },
  { img: '/faro-loading.png', phrases: ['Faro está farejando os mercados...', 'Faro farejou cheiro de oferta...', 'Faro está farejando o menor preço...'] },
]
let loadingTurn = Math.floor(Math.random() * LOADING_MASCOTS.length)
function showLoading(label = 'Carregando...') {
  loadingCount++
  let el = document.querySelector('.loading-overlay')
  if (!el) {
    const mascot = LOADING_MASCOTS[loadingTurn++ % LOADING_MASCOTS.length]
    const phrase = mascot.phrases[Math.floor(Math.random() * mascot.phrases.length)]
    el = document.createElement('div')
    el.className = 'loading-overlay'
    el.innerHTML = `<div class="loading-card"><img src="${mascot.img}" alt="">
      <b class="loading-label"></b><p class="loading-phrase">${phrase}</p><div class="loading-bar"><div></div></div></div>`
    document.body.appendChild(el)
  }
  el.querySelector('.loading-label').textContent = label
}
// Easter egg: clicar 5x na logo faz um mascote espiar e acenar.
let logoClicks = 0, logoClickTimer = null, peekTurn = 0
document.addEventListener('click', (e) => {
  if (!e.target.closest('.logo-img')) return
  logoClicks++
  clearTimeout(logoClickTimer)
  logoClickTimer = setTimeout(() => { logoClicks = 0 }, 2500)
  if (logoClicks < 5) return
  logoClicks = 0
  const peek = peekTurn++ % 2
    ? { img: '/faro-loading.png', msg: '🦊 Faro farejou você clicando na logo!' }
    : { img: '/lupi-loading.png', msg: '🔎 Lupi espiou você clicando na logo!' }
  document.querySelector('.mascot-peek')?.remove()
  const el = document.createElement('div')
  el.className = 'mascot-peek'
  el.innerHTML = `<img src="${peek.img}" alt=""><span>${peek.msg}</span>`
  document.body.appendChild(el)
  setTimeout(() => el.classList.add('show'), 30)
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 400) }, 3200)
})
function hideLoading() {
  loadingCount = Math.max(0, loadingCount - 1)
  if (!loadingCount) document.querySelector('.loading-overlay')?.remove()
}
function toast(msg, opts = {}) {
  document.querySelector('.toast')?.remove()
  const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status')
  t.innerHTML = `<div class="toast-body">${opts.title ? `<b>${esc(opts.title)}</b>` : ''}<span>${esc(msg)}</span></div>
    <button class="toast-close" aria-label="Fechar notificação">×</button>`
  document.body.appendChild(t)
  const timer = setTimeout(() => t.remove(), opts.duration || 4500)
  t.querySelector('.toast-close').onclick = () => { clearTimeout(timer); t.remove() }
}


// Ícones minimalistas (traço consistente, currentColor)
const ICON_PATHS = {
  inicio: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  trofeu: '<path d="M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 5H4a3 3 0 0 0 3 4M17 5h3a3 3 0 0 1-3 4M12 14v3M8.5 20h7M12 17l-1.8 3h3.6L12 17z"/>',
  etiqueta: '<path d="M4 4h7l9 9-7 7-9-9V4z"/><circle cx="8" cy="8" r="1.6"/>',
  camera: '<path d="M4 8h3l2-2.5h6L17 8h3v11H4V8z"/><circle cx="12" cy="13" r="3.4"/>',
  loja: '<path d="M5 10l1.2-5h11.6L19 10M5 10a2.4 2.4 0 0 0 4.7 0 2.4 2.4 0 0 0 4.6 0 2.4 2.4 0 0 0 4.7 0M6 13v7h12v-7M10 20v-4h4v4"/>',
  lista: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor"/><circle cx="4.5" cy="12" r="1" fill="currentColor"/><circle cx="4.5" cy="18" r="1" fill="currentColor"/>',
  ceia: '<path d="M5 3v7M3.5 3v4a1.5 1.5 0 0 0 3 0V3M5 10v11M18 3c-1.8 1.6-2.5 4-2.5 6.5 0 1.8 1 2.5 2.5 2.5v9"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  usuario: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  sino: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 3h-15L6 16zM10 21a2.2 2.2 0 0 0 4 0"/>',
  sair: '<path d="M9 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3M16 8l4 4-4 4M20 12H9"/>',
  busca: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  lapis: '<path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1z"/>',
  foto: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M4 17l5-4 4 3 3-2 4 3"/>',
  ideia: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 1 3.5 10.9c-.7.5-1 1.2-1.1 2.1h-4.8c-.1-.9-.4-1.6-1.1-2.1A6 6 0 0 1 12 3z"/>',
  coracao: '<path d="M12 20.5S4 15.3 4 9.6A4.6 4.6 0 0 1 12 6a4.6 4.6 0 0 1 8 3.6c0 5.7-8 10.9-8 10.9z"/>',
  instagram: '<rect x="4" y="4" width="16" height="16" rx="4.5"/><circle cx="12" cy="12" r="3.6"/><circle cx="17" cy="7" r="1" fill="currentColor"/>',
  compartilhar: '<circle cx="6" cy="12" r="2.6"/><circle cx="17.5" cy="5.5" r="2.6"/><circle cx="17.5" cy="18.5" r="2.6"/><path d="M8.4 10.8l6.7-4M8.4 13.2l6.7 4"/>',
}
const icon = (name, cls = 'ic-svg') =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ''}</svg>`

// ---------- navegação ----------
let view = 'inicio'
let ui = { q: '', offersQ: '', offersMarket: '', offersSort: 'economia', onlyValid: true, offersMode: 'grade',
  bestQ: '', bestCat: '', bestMarket: '', bestSort: 'pct', bestCount: 0, onlyDiscount: false, flyerQ: '', flyerMarket: '', newTab: 'foto',
  marketFilter: '', listQ: '', people: 2, recipeMode: 'contendo', noBeefFish: true }
const NAV = [
  ['inicio', 'inicio', 'Dashboard'], ['melhores', 'trofeu', 'Melhores'], ['ofertas', 'etiqueta', 'Ofertas'],
  ['folhetos', 'camera', 'Folhetos'], ['mercados', 'loja', 'Merc.'], ['lista', 'lista', 'Lista'],
  ['ceia', 'ceia', 'Ceia'], ['estudio', 'instagram', 'Insta'], ['novo', 'mais', 'Novo'],
]
function go(v, extra = {}) {
  if (v === 'novo' && !isAdmin()) { toast('Cadastrar ofertas é só para o administrador.'); v = currentUser ? 'inicio' : 'conta' }
  if (v === 'estudio' && !isAdmin()) { toast('O Estúdio Instagram é só para o administrador.'); v = currentUser ? 'inicio' : 'conta' }
  view = v; Object.assign(ui, extra)
  document.body.classList.add('nav-loading')
  requestAnimationFrame(() => requestAnimationFrame(() => {
    render(); window.scrollTo(0, 0)
    document.body.classList.remove('nav-loading')
  }))
}
const visibleNav = () => NAV.filter(([v]) => (v !== 'novo' && v !== 'estudio') || isAdmin())

// Estúdio Instagram (admin): arte em canvas com preços exatos do cadastro.
const studio = createInstagramStudio({
  getOffers: () => S.offers, getMarkets: () => S.markets, marketName, money, esc,
  todayISO, fmtDate, isValid, normalizeValidity, addDays: (n) => addDays(n),
  groups, categoryOf, discountPct, realDiscountPct, priceVerdict, toast,
  render: () => render(),
  getAuthToken: async () => {
    if (!sb) return ''
    const { data } = await sb.auth.getSession()
    return data.session?.access_token || ''
  },
})

// ---------- comunidade: beta, sugestões, apoio e indicação ----------
// Apoio integrado via Mercado Pago: a tela gera Pix único por apoiador
// (/api/support-pix), o webhook confirma e o contador público
// (/api/support-summary) atualiza sozinho. VITE_SUPPORT_PIX_KEY /
// VITE_SUPPORT_URL seguem como canal alternativo opcional. Sem as chaves
// do Mercado Pago no servidor, a tela mostra "em configuração" —
// nunca inventamos um destino de pagamento.
const SUPPORT_PIX_KEY = (import.meta.env.VITE_SUPPORT_PIX_KEY || '').trim()
const SUPPORT_URL_RAW = (import.meta.env.VITE_SUPPORT_URL || '').trim()
const SUPPORT_URL = /^https:\/\//i.test(SUPPORT_URL_RAW) ? SUPPORT_URL_RAW : ''
const SHARE_BASE = 'https://tinyurl.com/pricelens-ai'
const SUGGESTION_CATEGORIES = ['Nova funcionalidade', 'Melhoria', 'Correção ou problema',
  'Novo mercado ou folheto', 'Apoio ao projeto', 'Outro']
const SUGGESTION_STATUS = { nova: 'Nova', em_analise: 'Em análise', planejada: 'Planejada',
  aprovada: 'Aprovada', concluida: 'Concluída', recusada: 'Recusada' }

// Quem chega por indicação (?ref=CODIGO): guarda a origem para uso futuro
// (benefícios de indicação ainda estão em desenho).
;(function captureReferral() {
  try {
    const ref = new URLSearchParams(window.location.search).get('ref') || ''
    const clean = ref.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32)
    if (clean) localStorage.setItem('pricelens-ref', clean)
  } catch { /* sem localStorage */ }
})()
// Código de indicação curto e estável por usuário logado (derivado do id).
function referralCode() {
  if (!currentUser?.id) return ''
  let h1 = 5381, h2 = 52711
  const s = String(currentUser.id)
  for (let i = 0; i < s.length; i++) {
    h1 = ((h1 << 5) + h1 + s.charCodeAt(i)) >>> 0
    h2 = ((h2 << 5) + h2 + s.charCodeAt(s.length - 1 - i)) >>> 0
  }
  return ('PL' + h1.toString(36) + h2.toString(36)).toUpperCase().slice(0, 9)
}
const shareLink = () => {
  const code = referralCode()
  return code ? `${SHARE_BASE}?ref=${code}` : SHARE_BASE
}
const shareText = () =>
  `Oi! Tô usando o PriceLens.AI pra comparar os preços dos mercados de São Gotardo e região e pagar menos nas compras. Compara antes de ir ao mercado: ${shareLink()}`

const betaBadge = (cls = '') => `<span class="beta-badge ${cls}" title="O PriceLens.AI está em construção, evoluindo com a comunidade">Beta · Em construção</span>`
const betaDismissed = () => { try { return localStorage.getItem('pricelens-beta-dismissed') === '1' } catch { return false } }

function communityActionsHTML() {
  return `<div class="community-actions">
    <button class="btn narrow" data-community="suggest">${icon('ideia')} Sugerir funcionalidade</button>
    <button class="btn narrow support-btn" data-community="support">${icon('coracao')} Apoiar o projeto</button>
    <button class="btn ghost narrow" data-community="share">${icon('compartilhar')} Indicar para um amigo</button>
  </div>`
}
function betaCardHTML() {
  if (betaDismissed()) return ''
  return `<section class="card beta-card" id="beta-card">
    <button class="beta-close" id="beta-dismiss" aria-label="Dispensar aviso">×</button>
    <div class="beta-card-head"><img class="logo-img" src="/logo.webp" alt="PriceLens.AI">
      <div><b>Estamos em construção — com você</b> ${betaBadge()}</div></div>
    <p class="small">O PriceLens.AI está nascendo aqui em São Gotardo e região: comparar preços segue acessível para todo mundo, e cada sugestão da comunidade ajuda a decidir o que construir primeiro. Se ele te ajuda a pagar menos, você também pode apoiar o projeto ou indicar para um amigo.</p>
    ${communityActionsHTML()}
  </section>`
}

function openCommunityModal(html) {
  document.querySelector('.community-modal')?.remove()
  const modal = document.createElement('div')
  modal.className = 'history-modal community-modal'
  modal.innerHTML = `<div class="history-panel community-panel">${html}</div>`
  document.body.appendChild(modal)
  const close = () => { modal.remove(); document.removeEventListener('keydown', onKey) }
  const onKey = (e) => { if (e.key === 'Escape') close() }
  document.addEventListener('keydown', onKey)
  modal.onclick = (e) => { if (e.target === modal) close() }
  modal.querySelectorAll('[data-close-community]').forEach((b) => { b.onclick = close })
  return { modal, close }
}
const communityHead = (title, sub) => `
  <div class="row"><div><h2 style="margin:0">${title}</h2>${sub ? `<p class="small muted" style="margin:.3em 0 0">${sub}</p>` : ''}</div>
  <button class="vbtn narrow" data-close-community aria-label="Fechar">Fechar</button></div>`

function openSuggestModal(preset = {}) {
  const name = currentUser ? userName() : ''
  const email = currentUser?.email || ''
  const { modal, close } = openCommunityModal(`
    ${communityHead('Sugerir funcionalidade', 'Conte o que faria o PriceLens.AI economizar mais para você. Sugestões aprovadas podem render benefícios futuros (créditos de IA ou período do futuro plano Plus) — regras em desenho, anunciadas quando fecharem.')}
    <label>Categoria</label>
    <select id="sug-category">${SUGGESTION_CATEGORIES.map((c) =>
      `<option ${c === preset.category ? 'selected' : ''}>${c}</option>`).join('')}</select>
    <label>Título da ideia</label>
    <input id="sug-title" maxlength="120" placeholder="Resuma sua ideia em uma frase" value="${esc(preset.title || '')}">
    <label>Descrição</label>
    <textarea id="sug-description" rows="5" maxlength="2000"
      placeholder="Descreva sua ideia com suas palavras: o que você gostaria que o sistema fizesse e como isso ajudaria você.">${esc(preset.description || '')}</textarea>
    <div class="row">
      <div><label>Seu nome *</label><input id="sug-name" maxlength="80" value="${esc(name)}" autocomplete="name" required placeholder="Seu nome"></div>
      <div><label>Seu e-mail *</label><input id="sug-email" type="email" maxlength="120" value="${esc(email)}" autocomplete="email" required placeholder="voce@email.com"></div>
    </div>
    <input id="sug-website" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"
      style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0">
    <div id="sug-msg"></div>
    <button class="btn" id="sug-send" style="width:100%">Enviar sugestão</button>
    <p class="small muted">Sem spam: usamos seu contato só para falar desta sugestão.</p>`)
  const msg = (text, ok = false) => {
    const el = modal.querySelector('#sug-msg')
    if (el) el.innerHTML = `<div class="notice ${ok ? 'ok' : 'err'}">${esc(text)}</div>`
  }
  modal.querySelector('#sug-send').onclick = async (e) => {
    const btn = e.currentTarget
    const category = modal.querySelector('#sug-category').value
    const title = modal.querySelector('#sug-title').value.trim()
    const description = modal.querySelector('#sug-description').value.trim()
    const sugName = modal.querySelector('#sug-name').value.trim()
    const sugEmail = modal.querySelector('#sug-email').value.trim()
    if (modal.querySelector('#sug-website').value) { msg('Sugestão recebida. Obrigado!', true); return }
    if (title.length < 3) { msg('Dê um título curto para a ideia (mínimo 3 caracteres).'); return }
    if (description.length < 10) { msg('Conte um pouquinho mais na descrição (mínimo 10 caracteres).'); return }
    if (sugName.length < 2) { msg('Informe seu nome para enviar a sugestão.'); modal.querySelector('#sug-name').focus(); return }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sugEmail)) { msg('Informe um e-mail válido para enviar a sugestão — é por ele que avisamos se a ideia entrar.'); modal.querySelector('#sug-email').focus(); return }
    try {
      const last = Number(localStorage.getItem('pricelens-sug-last') || 0)
      if (Date.now() - last < 30000) { msg('Você acabou de enviar uma sugestão. Espere alguns segundos para enviar outra.'); return }
    } catch { /* segue */ }
    if (!sb) { msg('O envio está temporariamente indisponível. Tente de novo em instantes.'); return }
    btn.disabled = true; btn.textContent = 'Enviando…'
    const { error } = await sb.from('feature_suggestions').insert({
      user_id: currentUser?.id || null,
      name: sugName, email: sugEmail,
      category, title, description })
    btn.disabled = false; btn.textContent = 'Enviar sugestão'
    if (error) {
      console.error(error)
      msg('Não consegui enviar agora. Confira a conexão e tente de novo — sua ideia não foi perdida, o texto continua aqui.')
      return
    }
    try { localStorage.setItem('pricelens-sug-last', String(Date.now())) } catch { /* ok */ }
    msg('Sugestão enviada! Obrigado por construir o PriceLens.AI com a gente. 💛', true)
    toast('Sugestão enviada. Obrigado!')
    setTimeout(close, 1600)
  }
  modal.querySelector('#sug-title').focus()
}

// Easter egg: quem apoia sem se identificar ganha um apelido carinhoso,
// nunca um "anônimo" seco. O apelido é estável para a mesma pessoa.
const ANON_LABELS = [
  'Anônimo mais incrível da região',
  'Anônimo que mais colabora com a economia local',
  'Anônimo de coração gigante',
  'Anônimo guardião dos preços baixos',
  'Anônimo que fareja economia',
  'Anônimo de olho no desconto',
  'Anônimo que confere tudo na lupa',
  'Anônimo campeão do bolso feliz',
  'Anônimo herói silencioso das compras',
  'Anônimo que paga menos e ajuda mais',
]
function supporterLabel(row, used) {
  if (row.public_display && row.name) return row.name
  let idx = Math.abs(Number(row.anon_seed) || 0) % ANON_LABELS.length
  while (used.has(ANON_LABELS[idx])) idx = (idx + 1) % ANON_LABELS.length
  used.add(ANON_LABELS[idx])
  return ANON_LABELS[idx]
}
function topSupportersHTML(summary) {
  const top = Array.isArray(summary.top_supporters) ? summary.top_supporters : []
  if (!top.length) return ''
  const medals = ['🥇', '🥈', '🥉']
  const used = new Set()
  return `<div class="support-ranking">
    <b>🏆 Maiores apoiadores</b>
    <ol>${top.map((r, i) => `<li>
      <span class="rank-pos">${medals[i] || `${i + 1}º`}</span>
      <span class="rank-name">${esc(supporterLabel(r, used))}${Number(r.contributions) > 1
        ? ` <small class="muted">(${r.contributions} apoios)</small>` : ''}</span>
      <b class="rank-total">${money(r.total)}</b>
    </li>`).join('')}</ol>
    <p class="small muted">Quem prefere não se identificar aparece com um apelido carinhoso — nome e e-mail nunca são mostrados sem autorização.</p>
  </div>`
}

// Confete espalhafatoso nas cores da marca quando um apoio é confirmado.
function celebrateConfetti() {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  const canvas = document.createElement('canvas')
  canvas.className = 'confetti-canvas'
  canvas.setAttribute('aria-hidden', 'true')
  document.body.appendChild(canvas)
  const ctx = canvas.getContext('2d')
  const resize = () => { canvas.width = innerWidth; canvas.height = innerHeight }
  resize()
  const colors = ['#ffc400', '#ff6a00', '#ffd54d', '#ff8a3d', '#ffffff', '#3ddc84']
  const pieces = []
  const burst = (x, y, n, spread) => {
    for (let i = 0; i < n; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * spread
      const speed = 9 + Math.random() * 11
      pieces.push({
        x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        w: 6 + Math.random() * 8, h: 8 + Math.random() * 10,
        rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.35,
        color: colors[(Math.random() * colors.length) | 0],
        shape: Math.random() < 0.14 ? '%' : (Math.random() < 0.5 ? 'rect' : 'circle'),
        life: 0,
      })
    }
  }
  burst(innerWidth * 0.5, innerHeight * 0.72, 220, 1.9)
  setTimeout(() => burst(innerWidth * 0.1, innerHeight * 0.92, 140, 1.2), 250)
  setTimeout(() => burst(innerWidth * 0.9, innerHeight * 0.92, 140, 1.2), 500)
  setTimeout(() => burst(innerWidth * 0.5, innerHeight * 0.85, 200, 2.2), 1100)
  setTimeout(() => burst(innerWidth * 0.25, innerHeight * 0.95, 130, 1.3), 1900)
  setTimeout(() => burst(innerWidth * 0.75, innerHeight * 0.95, 130, 1.3), 2300)
  setTimeout(() => burst(innerWidth * 0.5, innerHeight * 0.8, 220, 2.4), 3200)
  setTimeout(() => burst(innerWidth * 0.15, innerHeight * 0.92, 120, 1.2), 4300)
  setTimeout(() => burst(innerWidth * 0.85, innerHeight * 0.92, 120, 1.2), 4700)
  const start = performance.now()
  const tick = (now) => {
    const t = now - start
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    for (const p of pieces) {
      p.life++
      p.vy += 0.32; p.vx *= 0.99; p.vy *= 0.995
      p.x += p.vx; p.y += p.vy; p.rot += p.vr
      ctx.save()
      ctx.translate(p.x, p.y); ctx.rotate(p.rot)
      ctx.globalAlpha = Math.max(0, 1 - Math.max(0, t - 7500) / 1500)
      ctx.fillStyle = p.color
      if (p.shape === '%') { ctx.font = `900 ${p.h + 8}px sans-serif`; ctx.fillText('%', -p.w / 2, p.h / 2) }
      else if (p.shape === 'circle') { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, 7); ctx.fill() }
      else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.sin(p.life / 7)))
      ctx.restore()
    }
    if (t < 9200) requestAnimationFrame(tick)
    else canvas.remove()
  }
  requestAnimationFrame(tick)
}

function celebrateSupport(amountText) {
  document.querySelector('.celebrate-overlay')?.remove()
  const el = document.createElement('div')
  el.className = 'celebrate-overlay'
  el.innerHTML = `<div class="celebrate-card" role="alertdialog" aria-label="Apoio confirmado">
    <img src="/lupi-loading.png" alt="Lupi comemorando">
    <h2>🎉 Apoio confirmado!</h2>
    <p>Recebemos <b>${esc(amountText)}</b>. Obrigado por manter o PriceLens.AI no ar! 💛</p>
    <button class="btn" type="button">Fechar</button>
  </div>`
  document.body.appendChild(el)
  const close = () => el.remove()
  el.querySelector('button').onclick = close
  el.onclick = (e) => { if (e.target === el) close() }
  setTimeout(close, 14000)
  celebrateConfetti()
}

function supportSummaryHTML(summary) {
  if (!summary) return '<div class="notice">Carregando o contador de apoios…</div>'
  const costs = Array.isArray(summary.costs) ? summary.costs : []
  const recent = Array.isArray(summary.recent_public) ? summary.recent_public : []
  return `
    <div class="support-counter">
      <div><span class="lbl">Total arrecadado</span><b>${money(summary.total_net)}</b></div>
      <div><span class="lbl">Apoiadores</span><b>${Number(summary.supporters || 0)}</b></div>
      <div><span class="lbl">Arrecadado neste mês</span><b>${money(summary.month_net)}</b></div>
    </div>
    ${(() => { const meta = costs.reduce((a, c) => a + Number(c.target_amount || 0), 0)
      if (!meta) return ''
      const pct = Math.min(100, (Number(summary.month_net || 0) / meta) * 100)
      return `<div class="support-progress">
        <div class="row" style="justify-content:space-between"><b>Meta do mês</b>
        <span class="small muted">${money(summary.month_net)} de ${money(meta)} (${pct.toFixed(0)}%)</span></div>
        <div class="support-bar"><div style="width:${pct}%"></div></div>
      </div>` })()}
    ${costs.length ? `<div class="support-checklist">
      <b>Para onde o apoio vai</b>
      ${costs.map((c) => `<div class="support-cost">
        <span aria-hidden="true">✓</span>
        <div><b>${esc(c.title)}</b>${c.target_amount ? ` · meta ${money(c.target_amount)}` : ''}
        <p class="small muted">${esc(c.description || '')}</p></div>
      </div>`).join('')}
    </div>` : ''}
    ${topSupportersHTML(summary)}
    ${recent.length ? `<p class="small muted">Apoios recentes: ${recent.map((r) =>
      `${esc(r.name)} (${money(r.amount)})`).join(' · ')}</p>` : ''}
    <p class="small muted">O contador soma só apoios confirmados pelo Mercado Pago. A taxa do Pix é descontada no recebimento. Nome só aparece para quem autorizou.</p>`
}

async function loadSupportSummary(modal) {
  const box = modal.querySelector('#support-summary')
  if (!box) return
  try {
    const r = await fetch('/api/support-summary')
    const data = await r.json().catch(() => null)
    if (!r.ok || !data) throw new Error('summary')
    box.innerHTML = supportSummaryHTML(data)
  } catch {
    box.innerHTML = '<div class="notice">Não consegui carregar o contador agora — ele volta em instantes.</div>'
  }
}

function openSupportModal() {
  const fallbackChannel = (SUPPORT_PIX_KEY || SUPPORT_URL) ? `
    <details class="support-fallback"><summary>Outra forma de apoiar</summary>
    ${SUPPORT_PIX_KEY ? `<label>Chave Pix para apoiar</label>
      <div class="row"><input id="support-pix" readonly value="${esc(SUPPORT_PIX_KEY)}">
      <button class="btn narrow" id="copy-pix" style="margin-top:0">Copiar chave</button></div>` : ''}
    ${SUPPORT_URL ? `<a class="btn support-btn" style="display:block;text-align:center;text-decoration:none"
      href="${esc(SUPPORT_URL)}" target="_blank" rel="noopener noreferrer">Apoiar pelo link oficial</a>` : ''}
    </details>` : ''
  const { modal } = openCommunityModal(`
    ${communityHead('Apoiar o PriceLens.AI', 'Feito em São Gotardo, para a região pagar menos.')}
    <p>Comparar preços e ver as ofertas segue acessível para todo mundo. Mas o PriceLens.AI tem custos reais: a <b>IA que lê os folhetos (Gemini)</b>, o servidor e o tempo de evolução do sistema. É o apoio da comunidade que mantém o projeto no ar e melhorando.</p>
    <div id="support-summary">${supportSummaryHTML(null)}</div>
    <div id="support-flow">
      <label>Quanto você quer apoiar?</label>
      <div class="support-amounts" role="group" aria-label="Valor do apoio">
        ${[5, 10, 20, 50].map((v) => `<button type="button" class="chip support-amount${v === 10 ? ' active' : ''}" data-amount="${v}">${money(v)}</button>`).join('')}
      </div>
      <label>Outro valor (R$ 1 a R$ 500)</label>
      <input id="support-custom" type="number" min="1" max="500" step="0.01" inputmode="decimal" placeholder="Ex.: 15,00">
      <div class="row">
        <div><label>Seu nome *</label><input id="support-name" maxlength="80" autocomplete="name"
          value="${esc(currentUser ? userName() : '')}" placeholder="Seu nome"></div>
        <div><label>Seu e-mail *</label><input id="support-email" type="email" maxlength="120" autocomplete="email"
          value="${esc(currentUser?.email || '')}" placeholder="voce@email.com"></div>
      </div>
      <label>Mensagem (opcional)</label>
      <input id="support-message" maxlength="280" placeholder="Uma palavra de incentivo para o projeto">
      <label class="support-public"><input type="checkbox" id="support-public">
        Pode mostrar meu primeiro nome e o valor no ranking de apoiadores (sem marcar, você aparece com um apelido carinhoso de anônimo)</label>
      <input id="support-website" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"
        style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0">
      <div id="support-msg"></div>
      <button class="btn support-btn" id="support-generate" style="width:100%">Gerar Pix de apoio</button>
      <p class="small muted">Pagamento via Mercado Pago, direto nesta tela. No seu banco, o recebedor aparece com o nome do responsável pelo projeto — confira antes de confirmar. Apoiar é voluntário e não muda o preço de nada nos mercados.</p>
    </div>
    ${fallbackChannel}
    <p class="small">Outra forma de apoiar que não custa nada: <button class="linkbtn" id="support-share">indicar o PriceLens.AI para um amigo</button> ou <button class="linkbtn" id="support-suggest">sugerir uma funcionalidade</button>.</p>`)

  loadSupportSummary(modal)
  let selectedAmount = 10
  const msg = (text, ok = false) => {
    const el = modal.querySelector('#support-msg')
    if (el) el.innerHTML = text ? `<div class="notice ${ok ? 'ok' : 'err'}">${esc(text)}</div>` : ''
  }
  modal.querySelectorAll('.support-amount').forEach((b) => {
    b.onclick = () => {
      selectedAmount = Number(b.dataset.amount)
      modal.querySelector('#support-custom').value = ''
      modal.querySelectorAll('.support-amount').forEach((x) => x.classList.toggle('active', x === b))
    }
  })
  modal.querySelector('#support-custom').oninput = (e) => {
    if (e.target.value) modal.querySelectorAll('.support-amount').forEach((x) => x.classList.remove('active'))
  }

  let pollTimer = null
  const stopPolling = () => { if (pollTimer) clearInterval(pollTimer); pollTimer = null }
  const observer = new MutationObserver(() => { if (!document.body.contains(modal)) { stopPolling(); observer.disconnect() } })
  observer.observe(document.body, { childList: true })

  modal.querySelector('#support-generate').onclick = async (e) => {
    const btn = e.currentTarget
    const custom = modal.querySelector('#support-custom').value
    const amount = custom ? Number(String(custom).replace(',', '.')) : selectedAmount
    const name = modal.querySelector('#support-name').value.trim()
    const email = modal.querySelector('#support-email').value.trim()
    if (!Number.isFinite(amount) || amount < 1 || amount > 500) { msg('Escolha um valor entre R$ 1,00 e R$ 500,00.'); return }
    if (name.length < 2) { msg('Informe seu nome para apoiar.'); modal.querySelector('#support-name').focus(); return }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg('Informe um e-mail válido — o Mercado Pago pede para gerar o Pix.'); modal.querySelector('#support-email').focus(); return }
    btn.disabled = true; btn.textContent = 'Gerando Pix…'; msg('')
    try {
      const headers = { 'Content-Type': 'application/json' }
      if (sb && currentUser) {
        const { data } = await sb.auth.getSession()
        if (data.session?.access_token) headers.Authorization = `Bearer ${data.session.access_token}`
      }
      const r = await fetch('/api/support-pix', {
        method: 'POST', headers,
        body: JSON.stringify({
          amount, name, email,
          message: modal.querySelector('#support-message').value.trim(),
          publicDisplay: modal.querySelector('#support-public').checked,
          website: modal.querySelector('#support-website').value,
        }),
      })
      const out = await r.json().catch(() => ({}))
      if (!r.ok) {
        if (out.code === 'support_not_configured') {
          msg('O canal de apoio está quase pronto — estamos ligando o recebimento. Volte em breve ou demonstre interesse sugerindo uma funcionalidade.')
        } else msg(out.error || 'Não consegui gerar o Pix agora. Tente de novo em instantes.')
        btn.disabled = false; btn.textContent = 'Gerar Pix de apoio'
        return
      }
      const flow = modal.querySelector('#support-flow')
      flow.innerHTML = `
        <div class="support-qr">
          <b>Pix de ${money(out.amount)} gerado 💛</b>
          ${out.qrCodeBase64 ? `<img alt="QR Code Pix para apoiar o PriceLens.AI"
            src="data:image/png;base64,${esc(out.qrCodeBase64)}">` : ''}
          <label>Pix copia e cola</label>
          <div class="row"><input id="support-qr-code" readonly value="${esc(out.qrCode)}">
            <button class="btn narrow" id="support-copy-code" style="margin-top:0">Copiar código</button></div>
          ${out.ticketUrl ? `<a class="btn ghost narrow" href="${esc(out.ticketUrl)}" target="_blank" rel="noopener noreferrer">Abrir no Mercado Pago</a>` : ''}
          <div id="support-status" class="notice">Aguardando pagamento… assim que o Pix cair, o contador atualiza sozinho. O código vale por cerca de 30 minutos.</div>
          <button class="linkbtn" id="support-again">Gerar outro valor</button>
        </div>`
      flow.querySelector('#support-copy-code').onclick = async () => {
        try { await navigator.clipboard.writeText(out.qrCode); toast('Código Pix copiado') }
        catch { flow.querySelector('#support-qr-code')?.select(); toast('Selecione e copie o código Pix') }
      }
      flow.querySelector('#support-again').onclick = () => { stopPolling(); openSupportModal() }
      const statusBox = flow.querySelector('#support-status')
      const check = async () => {
        try {
          const sr = await fetch(`/api/support-status?reference=${encodeURIComponent(out.reference)}`)
          const s = await sr.json().catch(() => null)
          if (!sr.ok || !s) return
          if (s.status === 'approved') {
            stopPolling()
            statusBox.className = 'notice ok'
            statusBox.innerHTML = `🎉 <b>Apoio confirmado!</b> Recebemos ${money(s.netAmount ?? s.amount)}${s.netAmount != null ? ' líquidos' : ''}. Obrigado por manter o PriceLens.AI no ar!`
            celebrateSupport(money(s.netAmount ?? s.amount) + (s.netAmount != null ? ' líquidos' : ''))
            loadSupportSummary(modal)
          } else if (['rejected', 'cancelled', 'expired'].includes(s.status)) {
            stopPolling()
            statusBox.className = 'notice err'
            statusBox.textContent = 'Este Pix não foi concluído. Gere um novo código para tentar de novo.'
          }
        } catch { /* tenta no próximo ciclo */ }
      }
      pollTimer = setInterval(check, 5000)
      setTimeout(check, 4000)
    } catch {
      msg('Não consegui gerar o Pix agora. Confira a conexão e tente de novo.')
      btn.disabled = false; btn.textContent = 'Gerar Pix de apoio'
    }
  }

  const copyPix = modal.querySelector('#copy-pix')
  if (copyPix) copyPix.onclick = async () => {
    try { await navigator.clipboard.writeText(SUPPORT_PIX_KEY); toast('Chave Pix copiada') }
    catch { modal.querySelector('#support-pix')?.select(); toast('Selecione e copie a chave Pix') }
  }
  modal.querySelector('#support-share').onclick = () => { stopPolling(); openShareModal() }
  modal.querySelector('#support-suggest').onclick = () => { stopPolling(); openSuggestModal() }
}


function openShareModal() {
  const link = shareLink(), text = shareText(), code = referralCode()
  const wa = `https://wa.me/?text=${encodeURIComponent(text)}`
  const tg = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text.replace(link, '').trim())}`
  const fb = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`
  const { modal } = openCommunityModal(`
    ${communityHead('Indicar para um amigo', 'Texto pronto: é só escolher onde enviar.')}
    <div class="card" style="background:var(--panel2)"><p style="margin:0">${esc(text)}</p></div>
    ${code ? `<p class="small muted">Seu código de indicação <b>${esc(code)}</b> vai no link. Benefícios para quem indica (ex.: créditos de IA ou período do futuro plano Plus) estão em desenho e serão anunciados — sem promessa de valor ou prazo por enquanto.</p>`
      : `<p class="small muted">Entrando na sua conta, o link ganha seu código de indicação. Benefícios para quem indica estão em desenho e serão anunciados quando fecharem.</p>`}
    <div class="community-actions" style="margin-top:14px">
      <a class="btn narrow share-wa" href="${wa}" target="_blank" rel="noopener noreferrer">Enviar no WhatsApp</a>
      ${navigator.share ? '<button class="btn ghost narrow" id="share-native">Compartilhar…</button>' : ''}
      <button class="btn ghost narrow" id="share-copy">Copiar link</button>
      <a class="btn ghost narrow" href="${tg}" target="_blank" rel="noopener noreferrer">Telegram</a>
      <a class="btn ghost narrow" href="${fb}" target="_blank" rel="noopener noreferrer">Facebook</a>
    </div>`)
  modal.querySelector('#share-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(link); toast('Link copiado') }
    catch { prompt('Copie o link:', link) }
  }
  const native = modal.querySelector('#share-native')
  if (native) native.onclick = async () => {
    try { await navigator.share({ title: 'PriceLens.AI', text, url: link }) } catch { /* cancelado */ }
  }
}


// ---------- oferta divergente: usuário logado reporta, admin revisa depois ----------
// A extração dos folhetos é feita por IA e pode divergir; o reporte NÃO
// corrige na hora: entra numa fila no painel do admin (sem e-mail), com
// foto/recorte e valores congelados no momento do alerta.
const REPORT_REASONS = ['Preço diferente do folheto/mercado', 'Preço antigo ou desconto errado',
  'Produto, marca ou quantidade errada', 'Mercado ou validade errada',
  'Oferta não existe ou já acabou', 'Outro']
const REPORT_STATUS = { nova: 'Nova', em_analise: 'Em análise', corrigida: 'Corrigida', recusada: 'Recusada' }
const aiDisclaimerHTML = () => `<div class="notice ai-disclaimer">🤖 <b>Preços extraídos por inteligência artificial</b> a partir dos folhetos. A leitura é conferida, mas algum valor pode sair divergente — confira no recorte do folheto e, se algo não bater, ${currentUser ? 'use <b>Reportar erro</b> na oferta' : 'entre na sua conta e use <b>Reportar erro</b> na oferta'} para avisar a gente.</div>`
const reportButton = (o) => isAdmin() ? ''
  : currentUser
    ? `<button class="chip report-chip" data-report-offer="${o.id}" title="Avisar que esta oferta parece divergente">⚠ Reportar erro</button>`
    : `<button class="chip report-chip" data-report-login="1" title="Entre para reportar uma oferta divergente">⚠ Reportar erro</button>`

function openReportOfferModal(offerId) {
  const o = S.offers.find((x) => x.id === offerId)
  if (!o) return
  if (!currentUser) { toast('Entre na sua conta para reportar uma oferta divergente.'); go('conta'); return }
  const { modal, close } = openCommunityModal(`
    ${communityHead('Reportar oferta divergente', 'Obrigado por avisar! O alerta entra na fila de revisão do PriceLens.AI — a correção não é imediata, mas cada reporte ajuda a deixar os preços mais confiáveis.')}
    <div class="card" style="background:var(--panel2)">
      <b>${esc(o.product)}</b> ${o.qty}${esc(o.unit)}${o.brand ? ' · ' + esc(o.brand) : ''}<br>
      <span class="small muted">${esc(marketName(o.marketId))}${o.validUntil ? ' · até ' + fmtDate(o.validUntil) : ''}</span><br>
      ${oldPriceHTML(o)}<b class="price">${money(o.price)}</b> ${discountBadge(o)}
      ${o.crop ? `<img class="crop" style="margin-top:10px;height:110px" src="${o.crop}" alt="Recorte da oferta no folheto">` : '<p class="small muted">Esta oferta está sem recorte de imagem — o que vale é o valor, e é ele que vamos conferir.</p>'}
    </div>
    <p class="small muted">Os valores são extraídos dos folhetos por inteligência artificial, então uma divergência pode acontecer. Conte o que você viu:</p>
    <label>O que está divergente?</label>
    <select id="rep-reason">${REPORT_REASONS.map((r) => `<option>${r}</option>`).join('')}</select>
    <label>Preço correto que você viu (opcional)</label>
    <input id="rep-correct-price" type="number" step="0.01" min="0" placeholder="Ex.: 8,99 — pode deixar vazio">
    <label>Detalhes (opcional)</label>
    <textarea id="rep-details" rows="3" maxlength="1000" placeholder="Ex.: no folheto está R$ 8,99, aqui aparece R$ 9,99."></textarea>
    <div id="rep-msg"></div>
    <button class="btn" id="rep-send" style="width:100%">Enviar alerta para revisão</button>`)
  const msg = (text, ok = false) => {
    const el = modal.querySelector('#rep-msg')
    if (el) el.innerHTML = `<div class="notice ${ok ? 'ok' : 'err'}">${esc(text)}</div>`
  }
  modal.querySelector('#rep-send').onclick = async (e) => {
    const btn = e.currentTarget
    if (!sb) { msg('O envio está temporariamente indisponível. Tente de novo em instantes.'); return }
    const correct = Number(String(modal.querySelector('#rep-correct-price').value).replace(',', '.')) || null
    btn.disabled = true; btn.textContent = 'Enviando…'
    const { error } = await sb.from('offer_reports').insert({
      offer_id: o.id, user_id: currentUser.id,
      user_name: userName() || '', user_email: currentUser.email || '',
      reason: modal.querySelector('#rep-reason').value,
      details: modal.querySelector('#rep-details').value.trim(),
      correct_price: correct,
      product: o.product, brand: o.brand || '', qty: o.qty, unit: o.unit,
      market_name: marketName(o.marketId), price: o.price, old_price: o.oldPrice || null,
      valid_until: o.validUntil || null })
    btn.disabled = false; btn.textContent = 'Enviar alerta para revisão'
    if (error) {
      console.error(error)
      msg(error.code === '23505'
        ? 'Você já reportou esta oferta e o alerta está na fila de revisão. Obrigado!'
        : 'Não consegui enviar agora. Confira a conexão e tente de novo.')
      return
    }
    msg('Alerta enviado! Vamos conferir esta oferta na revisão. Obrigado por ajudar. 💛', true)
    toast('Oferta reportada para revisão. Obrigado!')
    setTimeout(close, 1800)
  }
}

function userName() {
  const m = currentUser?.user_metadata || {}
  return m.full_name || m.name || (currentUser?.email || '').split('@')[0] || 'Conta'
}
function userAvatar(cls = 'avatar') {
  const m = currentUser?.user_metadata || {}
  const url = m.avatar_url || m.picture || ''
  if (url) return `<img class="${cls}" src="${esc(url)}" alt="Foto de ${esc(userName())}" referrerpolicy="no-referrer">`
  return `<span class="${cls} avatar-fallback">${esc(userName().trim().charAt(0).toUpperCase() || '?')}</span>`
}
function profileMenu() {
  if (!currentUser) return `<button class="btn small narrow login-btn" data-go="conta">Entrar</button>`
  const role = currentRole === 'admin' ? 'Administrador' : 'Usuário'
  return `<div class="profile">
    <button class="profile-btn" id="profile-btn" aria-haspopup="menu" aria-expanded="${Boolean(ui.profileOpen)}">
      ${userAvatar()}<span class="profile-meta"><b>${esc(userName())}</b><small>${role}</small></span><span class="chev">▾</span>
    </button>
    ${ui.profileOpen ? `<div class="profile-menu" role="menu">
      <div class="profile-head">${userAvatar('avatar big')}<div><b>${esc(userName())}</b>
        <small>${esc(currentUser.email || '')}</small><small>${role}</small></div></div>
      <button data-go="conta" role="menuitem">Minha conta${adminAlertsBadge()}</button>
      ${isAdmin() ? '<button data-go="estudio" role="menuitem">Estúdio Instagram</button>' : ''}
      <button data-go="lista" role="menuitem">Minha lista</button>
      <button data-community="suggest" role="menuitem">Sugerir funcionalidade</button>
      <button data-community="support" role="menuitem">Apoiar o projeto</button>
      <button data-community="share" role="menuitem">Indicar para um amigo</button>
      <button class="sign-out-btn" role="menuitem">Sair</button>
    </div>` : ''}
  </div>`
}
function header() {
  const alerts = isLogged() ? S.wishes.map((w) => ({ w, m: wishMatches(w) })).filter((x) => x.m.length) : []
  return `
  <header class="top">
    <img class="logo-img" src="/logo.webp" alt="PriceLens.AI">
    <div class="brand"><b>PriceLens.AI</b><span>compare e pague menos</span></div>
    ${betaBadge('beta-head')}
    <span class="pill">São Gotardo · MG</span>
    <div class="searchbar head-search"><input id="global-q" placeholder="Buscar produto ou marca..." value="${esc(ui.q)}"></div>
    ${profileMenu()}
  </header>
  ${alerts.length ? `<div class="notice"><b>Desejo encontrado!</b> ${alerts.map(({ w, m }) =>
    `${esc(w.term)} por ${money(m[0].price)} no ${esc(marketName(m[0].marketId))}`).join(' · ')}
    <button class="linkbtn" data-go="lista">Ver lista e desejos ›</button></div>` : ''}
  <div id="geo-alert"></div>`
}
function sidebar() {
  return `<aside class="sidebar">
    <div class="side-brand"><img class="logo-img" src="/logo.webp" alt="PriceLens.AI"><div class="brand"><b>PriceLens.AI</b><span class="slogan" data-slogan>${currentSlogan()}</span></div></div>
    ${betaBadge('beta-side')}
    <nav class="side-nav">${visibleNav().map(([v, ic, label]) =>
      `<button data-go="${v}" class="${view === v ? 'on' : ''} ${v === 'novo' ? 'plus' : ''}">
        <span class="ic">${icon(ic)}</span>${label === 'Merc.' ? 'Mercados' : label === 'Melhores' ? 'Melhores ofertas' : label === 'Insta' ? 'Estúdio Instagram' : label}</button>`).join('')}
      <button data-go="conta" class="${view === 'conta' ? 'on' : ''}"><span class="ic">${icon('usuario')}</span>Minha conta${adminAlertsBadge()}</button>
    </nav>
    <div class="side-community">
      <button data-community="suggest"><span class="ic">${icon('ideia')}</span>Sugerir funcionalidade</button>
      <button data-community="support" class="side-support"><span class="ic">${icon('coracao')}</span>Apoiar o projeto</button>
      <button data-community="share"><span class="ic">${icon('compartilhar')}</span>Indicar para um amigo</button>
    </div>
    <p class="side-foot">Compare preços dos mercados da cidade e pague menos.</p>
  </aside>`
}
function nav() {
  return `<nav class="bottom" aria-label="Navegação principal">${visibleNav().map(([v, ic, label]) =>
    `<button data-go="${v}" aria-current="${view === v ? 'page' : 'false'}" class="${view === v ? 'on' : ''} ${v === 'novo' ? 'plus' : ''}">
      <span class="ic">${icon(ic)}</span>${label}</button>`).join('')}</nav>`
}
// Barra inferior mobile rolável: traz o item ativo para o centro da barrinha
// (sem rolar a página) quando ele estiver fora da área visível dela.
function centerActiveNav() {
  const bar = document.querySelector('nav.bottom')
  const active = bar?.querySelector('button.on')
  if (!bar || !active || window.innerWidth >= 900) return
  const target = active.offsetLeft - (bar.clientWidth - active.offsetWidth) / 2
  if (Math.abs(bar.scrollLeft - target) > 4) {
    bar.scrollTo({ left: Math.max(0, target), behavior: 'smooth' })
  }
}
function emptyBox(title, text, btnLabel, target, mascot) {
  const showBtn = btnLabel && (target !== 'novo' || isAdmin())
  return `<div class="card empty">${mascot ? `<img class="empty-mascot" src="${mascot}" alt="">` : ''}<h3>${title}</h3><p class="muted">${text}</p>
    ${showBtn ? `<button class="btn" style="max-width:340px;margin:14px auto 0" data-go="${target}">${btnLabel}</button>` : ''}</div>`
}

// ---------- Dashboard ----------
function insights() {
  const out = []
  const comp = comparedGroups()
  if (comp.length) {
    const top = comp[0]
    out.push(`Maior economia agora: <b>${esc(top.product)} ${top.qty}${esc(top.unit)}</b> — ${money(top.saving)} (${top.savingPct.toFixed(0)}%) comprando no ${esc(marketName(top.best.marketId))} em vez do ${esc(marketName(top.worst.marketId))}.`)
    out.push(`Somando a melhor escolha em ${comp.length} produto(s) comparado(s), a economia potencial é de <b>${money(potentialSaving())}</b> por compra.`)
  }
  const wins = marketWins()
  const leader = Object.entries(wins).sort((a, b) => b[1] - a[1])[0]
  if (leader && leader[1] > 0) out.push(`O <b>${esc(marketName(leader[0]))}</b> é o mais barato em ${leader[1]} produto(s) comparado(s) — vale começar a lista por ele.`)
  const expiring = S.offers.filter((o) => isValid(o) && o.validUntil && o.validUntil <= addDays(3))
  if (expiring.length) out.push(`${expiring.length} oferta(s) vencem em até 3 dias. Aproveite enquanto estão vigentes.`)
  const expired = S.offers.filter((o) => !isValid(o)).length
  if (expired) out.push(`${expired} oferta(s) já venceram e saíram das contas do comparativo.`)
  if (!out.length) out.push('Quando houver folhetos de pelo menos dois mercados, os insights de economia aparecem aqui, calculados só com os preços cadastrados — sem número inventado.')
  return out
}
const addDays = (n) => { const d = new Date(todayISO() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
function marketWins() {
  const wins = {}; S.markets.forEach((m) => { wins[m.id] = 0 })
  for (const g of comparedGroups()) wins[g.best.marketId] = (wins[g.best.marketId] || 0) + 1
  return wins
}


// ---------- insights de IA (cacheados; reserva = insights calculados) ----------
let aiInsightsState = { hash: '', status: 'idle', items: [] }
function insightsSummary() {
  const valid = S.offers.filter(isValid)
  const comp = comparedGroups()
  const wins = marketWins()
  const catSaving = {}
  comp.forEach((g) => { const c = categoryOf(g.product); catSaving[c] = (catSaving[c] || 0) + g.saving })
  return {
    cidade: 'São Gotardo, MG', data: todayISO(),
    ofertasVigentes: valid.length, mercados: S.markets.length,
    produtosComparados: comp.length, economiaPotencial: Number(potentialSaving().toFixed(2)),
    comparados: comp.slice(0, 30).map((g) => ({
      produto: `${g.product} ${g.qty}${g.unit}`, categoria: categoryOf(g.product),
      menorPreco: g.best.price, mercadoMenor: marketName(g.best.marketId),
      maiorPreco: g.worst.price, mercadoMaior: marketName(g.worst.marketId),
      economia: Number(g.saving.toFixed(2)), economiaPct: Number(g.savingPct.toFixed(1)),
      mercadosComparados: g.markets, validadeMenor: normalizeValidity(g.best.validUntil, g.best.createdAt) || null,
    })),
    placarMercados: S.markets.map((m) => ({ mercado: m.name, maisBaratoEm: wins[m.id] || 0,
      ofertasVigentes: valid.filter((o) => o.marketId === m.id).length })),
    economiaPorCategoria: Object.entries(catSaving).map(([categoria, economia]) =>
      ({ categoria, economia: Number(economia.toFixed(2)) })),
    vencendoEm7Dias: valid.filter((o) => { const d = normalizeValidity(o.validUntil, o.createdAt)
      return d && d <= addDays(7) }).slice(0, 20).map((o) => ({
      produto: `${o.product} ${o.qty}${o.unit}`, mercado: marketName(o.marketId),
      preco: o.price, vence: normalizeValidity(o.validUntil, o.createdAt) })),
    maisBaratas: [...valid].sort((a, b) => a.price - b.price).slice(0, 15).map((o) => ({
      produto: `${o.product} ${o.qty}${o.unit}`, mercado: marketName(o.marketId), preco: o.price })),
  }
}
const hashStr = (str) => { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0; return h.toString(36) }
function aiInsightsHTML() {
  const local = insights()
  if (aiInsightsState.status === 'ready' && aiInsightsState.items.length) {
    return `<div class="card ai-insights"><span class="badge info">IA</span>
      ${aiInsightsState.items.map((i) => `<p style="margin:.45em 0">${esc(i)}</p>`).join('')}
      <p class="small muted">Gerado por IA só com os preços cadastrados — confira a validade antes de comprar.</p></div>`
  }
  return `<div class="card ai-insights" id="ai-insights-box">
    ${aiInsightsState.status === 'loading' ? '<p class="small muted" style="margin:.2em 0">Gerando insights com IA…</p>' : ''}
    ${local.map((i) => `<p style="margin:.45em 0">${i}</p>`).join('')}</div>`
}
async function loadAiInsights() {
  if (!S.offers.filter(isValid).length) return
  const summary = insightsSummary()
  const hash = hashStr(JSON.stringify(summary))
  if (aiInsightsState.hash === hash && aiInsightsState.status !== 'idle') return
  try {
    const cached = JSON.parse(localStorage.getItem('pricelens-ai-insights') || 'null')
    if (cached?.hash === hash && Date.now() - cached.at < 6 * 3600e3 && cached.items?.length) {
      aiInsightsState = { hash, status: 'ready', items: cached.items }
      const box = $('#ai-insights-box'); if (box) box.outerHTML = aiInsightsHTML()
      return
    }
  } catch { /* sem cache */ }
  aiInsightsState = { hash, status: 'loading', items: [] }
  try {
    const r = await fetch('/api/insights', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ summary }) })
    const out = await r.json().catch(() => ({}))
    if (!r.ok || !Array.isArray(out.insights) || !out.insights.length) throw new Error('sem insights')
    aiInsightsState = { hash, status: 'ready', items: out.insights.slice(0, 6).map(String) }
    try { localStorage.setItem('pricelens-ai-insights',
      JSON.stringify({ hash, at: Date.now(), items: aiInsightsState.items })) } catch { /* cheio */ }
  } catch {
    aiInsightsState = { hash, status: 'fallback', items: [] }
  }
  const box = $('#ai-insights-box'); if (box) box.outerHTML = aiInsightsHTML()
}

function vInicio() {
  const valid = S.offers.filter(isValid)
  const comp = comparedGroups()
  const wins = marketWins()
  const maxSave = Math.max(1, ...comp.map((g) => g.saving))
  const byCat = {}
  valid.forEach((o) => { const c = categoryOf(o.product); byCat[c] = (byCat[c] || 0) + 1 })
  const expiringAll = valid.filter((o) => o.validUntil && o.validUntil <= addDays(7))
    .sort((a, b) => a.validUntil.localeCompare(b.validUntil))
  const expiring = expiringAll.slice(0, 6)
  const expiringCount = expiringAll.length
  const leader = Object.entries(wins).sort((a, b) => b[1] - a[1])[0]
  const catSaving = {}
  comp.forEach((g) => { const c = categoryOf(g.product); catSaving[c] = (catSaving[c] || 0) + g.saving })
  const gmap = new Map(groups(true).map((g) => [groupKey(g.best), g]))
  const featured = [...valid].sort((a, b) => {
    const ga = gmap.get(groupKey(a)), gb = gmap.get(groupKey(b))
    const sa = Math.max(ga && ga.markets >= 2 ? ga.savingPct : 0, realDiscountPct(a))
    const sb2 = Math.max(gb && gb.markets >= 2 ? gb.savingPct : 0, realDiscountPct(b))
    return sb2 - sa || a.price - b.price
  }).slice(0, 12)
  const avgPct = comp.length ? comp.reduce((a, g) => a + g.savingPct, 0) / comp.length : 0
  return `
  <h1>Dashboard</h1>
  <p class="muted">PriceLens.AI · mesmo produto, mesma quantidade, qualquer marca: onde está mais barato em São Gotardo hoje — ${valid.length} oferta(s) vigente(s) em ${S.markets.length} mercado(s)${comp.length ? `, economia média de ${avgPct.toFixed(0)}% nos produtos comparados` : ''}.</p>
  ${betaCardHTML()}
  ${isAdmin() && suggestionsState.newCount > 0 ? `<div class="notice">💡 <b>${suggestionsState.newCount} sugestão(ões) nova(s)</b> da comunidade aguardando leitura.
    <button class="linkbtn" data-go="conta">Ver no painel ›</button></div>` : ''}
  ${isAdmin() && reportsState.newCount > 0 ? `<div class="notice">⚠ <b>${reportsState.newCount} oferta(s) reportada(s)</b> como divergente(s) aguardando revisão.
    <button class="linkbtn" data-go="conta">Revisar no painel ›</button></div>` : ''}
  <div class="grid kpis">
    <button class="card hot kpi" data-kpi="melhores"><span class="lbl">Economia potencial somada</span>
      <span class="num">${comp.length ? money(potentialSaving()) : '—'}</span>
      <span class="lbl">${comp.length} produto(s) comparado(s) entre mercados</span>
      <span class="kpi-link">Ver melhores ofertas ›</span></button>
    <button class="card kpi" data-kpi="melhor-mercado"><span class="lbl">Melhor mercado agora</span>
      <span class="num small-num">${leader ? esc(marketName(leader[0])) : '—'}</span>
      <span class="lbl">${leader ? `mais barato em ${leader[1]} produto(s)` : 'sem comparação ainda'}</span>
      <span class="kpi-link">Ver mercados ›</span></button>
    <button class="card kpi" data-kpi="maior-economia"><span class="lbl">Maior economia</span>
      <span class="num">${comp.length ? comp[0].savingPct.toFixed(0) + '%' : '—'}</span>
      <span class="lbl">${comp.length ? `${esc(comp[0].product)} ${comp[0].qty}${esc(comp[0].unit)} no ${esc(marketName(comp[0].best.marketId))}` : 'nenhum produto comparado'}</span>
      <span class="kpi-link">Ver o ranking ›</span></button>
    <button class="card kpi" data-kpi="vencendo"><span class="lbl">Vencendo em até 7 dias</span>
      <span class="num">${expiringCount}</span>
      <span class="lbl">oferta(s) para aproveitar já</span>
      <span class="kpi-link">Ver ofertas ›</span></button>
    <button class="card kpi" data-kpi="ofertas"><span class="lbl">Ofertas vigentes</span>
      <span class="num">${valid.length}</span>
      <span class="lbl">em ${S.markets.length} mercado(s)</span>
      <span class="kpi-link">Ver ofertas ›</span></button>
    <button class="card kpi" data-kpi="folhetos"><span class="lbl">Folhetos guardados</span>
      <span class="num">${S.flyers.length}</span>
      <span class="lbl">${S.offers.filter((o) => o.flyerId).length} ofertas vindas de folheto</span>
      <span class="kpi-link">Ver folhetos ›</span></button>
  </div>
  <div class="row" style="margin-top:12px">
    ${isAdmin() ? '<button class="btn narrow" data-go="novo">Enviar folheto</button>' : ''}
    ${isAdmin() ? `<button class="btn ghost narrow" data-go="estudio">${icon('instagram')} Post do dia (Instagram)</button>` : ''}
    <button class="btn ghost narrow" data-go="melhores">Melhores ofertas</button>
    <button class="btn ghost narrow" data-go="lista">Lista de desejos</button>
    <button class="btn ghost narrow" data-community="suggest">${icon('ideia')} Sugerir ideia</button>
    <button class="btn narrow support-btn" data-community="support">${icon('coracao')} Apoiar o projeto</button>
    <button class="btn ghost narrow" data-community="share">${icon('compartilhar')} Indicar amigo</button>
  </div>

  <section class="dash-sec"><h2>Ofertas em destaque agora</h2>
  ${aiDisclaimerHTML()}
  ${featured.length ? `<div class="offergrid">${featured.map((o) => offerCard(o, gmap)).join('')}</div>
    <div class="row" style="margin-top:12px"><button class="btn ghost narrow" data-go="ofertas">Ver todas as ${valid.length} ofertas vigentes ›</button>
    <button class="btn ghost narrow" data-go="melhores">Ranking de economia ›</button></div>`
  : emptyBox('Nenhuma oferta vigente ainda', 'Assim que um folheto for cadastrado, as ofertas aparecem aqui com recorte e preço.', 'Enviar folheto', 'novo')}
  </section>


  ${(() => { const deals = valid.filter((o) => discountPct(o) >= 1 || realDiscountPct(o) >= 5)
      .sort((a, b) => realDiscountPct(b) - realDiscountPct(a)).slice(0, 8)
    return deals.length ? `<section class="dash-sec"><h2>Maiores descontos reais</h2>
    <div class="card">${deals.map((o) => { const v = priceVerdict(o); return `
      <button class="dash-row" data-history="${o.id}"><div class="row">
        <span><b>${esc(o.product)}</b> ${o.qty}${esc(o.unit)} <span class="muted small">${esc(marketName(o.marketId))}</span><br>
        <span class="small">${oldPriceHTML(o)}<b class="price" style="font-size:1rem">${money(o.price)}</b>
        ${discountBadge(o)} ${verdictBadge(o)}</span></span>
        <span class="narrow" style="color:var(--green);font-weight:800">−${realDiscountPct(o).toFixed(0)}%${v.count >= 3 ? ' vs histórico' : ' anunciado'}</span>
      </div></button>` }).join('')}
      <p class="small muted">Toque num produto para ver o gráfico do histórico e conferir se a oferta é de verdade.</p></div></section>` : '' })()}
  <div class="dash-grid">
  <section class="dash-sec"><h2>Insights de economia com IA</h2>
  ${aiInsightsHTML()}</section>

  <section class="dash-sec"><h2>Maiores economias por produto</h2>
  ${comp.length ? `<div class="card">${comp.slice(0, 8).map((g) => `
    <button class="dash-row" data-kpi="melhores"><div class="row"><span><b>${esc(g.product)}</b> ${g.qty}${esc(g.unit)}
      <span class="muted small">melhor: ${esc(marketName(g.best.marketId))} ${money(g.best.price)}</span></span>
      <span class="narrow" style="color:var(--green);font-weight:800">−${money(g.saving)} (${g.savingPct.toFixed(0)}%)</span></div>
    <div class="barwrap"><div class="bar" style="width:${Math.max(4, (g.saving / maxSave) * 100)}%"></div></div></button>`).join('')}</div>`
  : emptyBox('Nenhum produto comparado ainda', 'Quando o mesmo produto, na mesma quantidade, existir em dois mercados, a economia aparece aqui.', 'Cadastrar ofertas', 'novo')}

  </section>
  <section class="dash-sec"><h2>Placar dos mercados</h2>
  ${S.markets.length ? `<div class="card" style="overflow-x:auto"><table>
    <tr><th>Mercado</th><th>Ofertas vigentes</th><th>Mais barato em</th><th>Folhetos</th></tr>
    ${S.markets.map((m) => `<tr><td><b>${esc(m.name)}</b></td>
      <td>${valid.filter((o) => o.marketId === m.id).length}</td>
      <td>${wins[m.id] || 0} produto(s)</td>
      <td>${S.flyers.filter((f) => f.marketId === m.id).length}</td></tr>`).join('')}
    </table></div>`
  : emptyBox('Nenhum mercado cadastrado', 'Envie o folheto de um mercado que eu leio nome e endereço dele, ou cadastre na mão.', 'Enviar folheto', 'novo')}

  </section>
  ${expiring.length ? `<section class="dash-sec"><h2>Vencendo em breve</h2><div class="card"><table>
    <tr><th>Produto</th><th>Mercado</th><th>Preço</th><th>Vence</th></tr>
    ${expiring.map((o) => `<tr><td>${esc(o.product)} ${o.qty}${esc(o.unit)}</td><td>${esc(marketName(o.marketId))}</td>
      <td>${money(o.price)}</td><td><span class="badge warn">${fmtDate(o.validUntil)}</span></td></tr>`).join('')}
    </table></div></section>` : ''}

  ${Object.keys(catSaving).length ? `<section class="dash-sec"><h2>Economia por categoria</h2>
  <div class="card">${Object.entries(catSaving).sort((a, b) => b[1] - a[1]).map(([c, v]) => `
    <button class="cat-row" data-kpi-cat="${esc(c)}"><span>${esc(c)}</span><span class="narrow" style="color:var(--green);font-weight:800">−${money(v)}</span></button>
    <div class="barwrap"><div class="bar" style="width:${(v / Math.max(...Object.values(catSaving))) * 100}%"></div></div>`).join('')}
    <p class="small muted">Toque numa categoria para ver as melhores ofertas dela.</p></div></section>` : ''}

  ${Object.keys(byCat).length ? `<section class="dash-sec"><h2>Ofertas vigentes por categoria</h2>
  <div class="card">${Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([c, n]) => `
    <div class="row" style="margin:7px 0"><span>${esc(c)}</span><span class="narrow muted">${n} oferta(s)</span></div>
    <div class="barwrap"><div class="bar" style="width:${(n / valid.length) * 100}%"></div></div>`).join('')}</div></section>` : ''}
  </div>

  <footer>PriceLens.AI · preços dos mercados de São Gotardo, MG — confira sempre a validade da oferta.<br>
  ${isAdmin() ? '<button class="linkbtn" id="clear-all">Limpar todos os dados</button>' : ''}</footer>`
}

// ---------- Melhores ofertas ----------
function vMelhores() {
  const allGroups = groups(true)
  const compared = allGroups.filter((g) => g.markets >= 2)
  const base = compared.length ? compared : allGroups
  let comp = [...base]
  const cats = [...new Set(base.map((g) => categoryOf(g.product)))].sort()
  if (ui.bestQ) comp = comp.filter((g) => norm(g.product + ' ' + g.offers.map((o) => o.brand || '').join(' ')).includes(norm(ui.bestQ)))
  if (ui.bestCat) comp = comp.filter((g) => categoryOf(g.product) === ui.bestCat)
  if (ui.bestMarket) comp = comp.filter((g) => g.offers.some((o) => o.marketId === ui.bestMarket))
  if (ui.bestSort === 'pct') comp.sort((a, b) => b.savingPct - a.savingPct || b.saving - a.saving)
  if (ui.bestSort === 'valor') comp.sort((a, b) => b.saving - a.saving)
  if (ui.bestSort === 'preco') comp.sort((a, b) => a.best.price - b.best.price)
  if (ui.bestSort === 'mercados') comp.sort((a, b) => b.markets - a.markets || b.savingPct - a.savingPct)
  if (ui.bestSort === 'desconto') comp.sort((a, b) =>
    Math.max(...b.offers.map(realDiscountPct)) - Math.max(...a.offers.map(realDiscountPct)))
  if (ui.bestSort === 'vencendo') comp.sort((a, b) =>
    (normalizeValidity(a.best.validUntil, a.best.createdAt) || '9999-12-31')
      .localeCompare(normalizeValidity(b.best.validUntil, b.best.createdAt) || '9999-12-31'))
  const totalComp = comp.length
  if (ui.bestCount > 0) comp = comp.slice(0, ui.bestCount)
  const avgPct = compared.length ? compared.reduce((a, g) => a + g.savingPct, 0) / compared.length : 0
  const stat = (lbl, num, sub) => `<div class="card"><div class="lbl">${lbl}</div><div class="num">${num}</div><div class="lbl">${sub}</div></div>`
  return `
  <h1>Melhores ofertas</h1>
  <p class="muted">Ranking estratégico por produto + quantidade, independente da marca: menor e maior preço, economia em R$ e %, preço por kg/L/unidade, mercados comparados e validade — tudo visível, sem precisar clicar.</p>
  ${aiDisclaimerHTML()}
  <div class="grid cards">
    <div class="card hot"><div class="lbl">Economia potencial somada</div>
      <div class="num">${compared.length ? money(potentialSaving()) : '—'}</div>
      <div class="lbl">comprando cada produto no mercado mais barato</div></div>
    ${stat('Produtos comparados', compared.length, `de ${allGroups.length} produto(s) vigente(s)`)}
    ${stat('Economia média', compared.length ? avgPct.toFixed(0) + '%' : '—', 'diferença média entre maior e menor preço')}
    ${stat('Maior economia', compared.length ? money(compared[0].saving) : '—',
      compared.length ? `${esc(compared[0].product)} ${compared[0].qty}${esc(compared[0].unit)} (${compared[0].savingPct.toFixed(0)}%)` : 'aguardando 2 mercados')}
  </div>
  ${!compared.length && allGroups.length ? `<div class="notice">Por enquanto há ofertas de um mercado só, então ainda não dá para comparar entre mercados. Abaixo está o melhor preço atual de cada produto; cadastre o folheto de outro mercado que o ranking de economia liga sozinho.</div>` : ''}
  <label>Buscar produto ou marca</label>
  <input id="best-q" placeholder="Ex.: arroz, café..." value="${esc(ui.bestQ)}">
  <div class="row"><div><label>Categoria</label>
    <select id="best-cat"><option value="">Todas as categorias</option>
    ${cats.map((c) => `<option ${ui.bestCat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
    <div><label>Mercado</label><select id="best-market"><option value="">Todos os mercados</option>
    ${S.markets.map((m) => `<option value="${m.id}" ${ui.bestMarket === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
    <div><label>Ordenar</label><select id="best-sort">
      <option value="pct" ${ui.bestSort === 'pct' ? 'selected' : ''}>Maior economia %</option>
      <option value="valor" ${ui.bestSort === 'valor' ? 'selected' : ''}>Maior economia R$</option>
      <option value="preco" ${ui.bestSort === 'preco' ? 'selected' : ''}>Menor preço</option>
      <option value="mercados" ${ui.bestSort === 'mercados' ? 'selected' : ''}>Mais mercados comparados</option>
      <option value="desconto" ${ui.bestSort === 'desconto' ? 'selected' : ''}>Maior desconto (histórico)</option>
      <option value="vencendo" ${ui.bestSort === 'vencendo' ? 'selected' : ''}>Vencendo primeiro</option></select></div>
    <div><label>Quantidade (Top)</label><select id="best-count">
      ${[[0,'Todos'],[5,'Top 5'],[10,'Top 10'],[15,'Top 15'],[20,'Top 20']].map(([v,l]) =>
        `<option value="${v}" ${ui.bestCount === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
  ${ui.bestCount > 0 && totalComp > comp.length ? `<p class="small muted">Mostrando os ${comp.length} primeiros de ${totalComp} pelo critério escolhido.</p>` : ''}
  <div class="cardlist" style="margin-top:14px">
  ${comp.length ? comp.map((g, gi) => `
    <div class="card" style="margin-bottom:12px">
      <div class="row"><span><span class="badge info">#${gi + 1}</span> <b>${esc(g.product)}</b> ${g.qty}${esc(g.unit)}
        <span class="badge info">${esc(categoryOf(g.product))}</span>
        <span class="badge warn">${g.markets} mercado(s)</span></span>
        <span class="narrow">${discountBadge(g.best)} ${verdictBadge(g.best)}
        ${g.markets >= 2 ? `<span class="badge ok">−${g.savingPct.toFixed(0)}% · economize ${money(g.saving)}</span>` : ''}
        <button class="chip" data-history="${g.best.id}">Histórico</button></span></div>
      <div class="best-stats">
        <div><span class="lbl">Menor preço</span><span>${oldPriceHTML(g.best)}<b class="price">${money(g.best.price)}</b></span>
          <span class="small muted">${esc(marketName(g.best.marketId))}${g.best.brand ? ' · ' + esc(g.best.brand) : ''}</span></div>
        <div><span class="lbl">Maior preço</span><b>${money(g.worst.price)}</b>
          <span class="small muted">${esc(marketName(g.worst.marketId))}${g.worst.brand ? ' · ' + esc(g.worst.brand) : ''}</span></div>
        <div><span class="lbl">Economia</span><b style="color:var(--green)">${g.markets >= 2 ? money(g.saving) + ' (' + g.savingPct.toFixed(0) + '%)' : '—'}</b>
          <span class="small muted">por embalagem</span></div>
        <div><span class="lbl">Preço por ${esc(g.unit)}</span><b>${money(unitPrice(g.best))}${unitLabel(g.best)}</b>
          <span class="small muted">no menor preço</span></div>
        <div><span class="lbl">Validade</span><b>${fmtDate(normalizeValidity(g.best.validUntil, g.best.createdAt))}</b>
          <span class="small muted">da melhor oferta</span></div>
      </div>
      ${g.best.crop ? `<button class="preview" style="margin-top:10px" data-view-offer="${g.best.id}" title="Ver no folheto">
        <img class="crop" loading="lazy" decoding="async" src="${g.best.crop}" alt="Recorte do folheto"></button>` : ''}
      <table style="margin-top:8px"><tr><th>Mercado</th><th>Marca</th><th>Preço</th><th>Desconto</th><th>Por ${esc(g.unit)}</th><th>Dif. p/ menor</th><th>Validade</th><th></th></tr>
      ${g.offers.map((o, i) => `<tr>
        <td><b>${esc(marketName(o.marketId))}</b>${i === 0 ? ' <span class="badge ok">menor</span>' : ''}</td><td>${esc(o.brand || '—')}</td>
        <td class="${i === 0 ? 'price' : ''}" style="${i === 0 ? 'font-size:1.1rem' : ''}">${oldPriceHTML(o)}${money(o.price)}</td>
        <td>${discountPct(o) >= 1 ? `<span class="badge discount">−${discountPct(o).toFixed(0)}%</span>` : '—'} ${verdictBadge(o)}</td>
        <td>${money(unitPrice(o))}${unitLabel(o)}</td>
        <td>${o.price > g.best.price ? '+' + money(o.price - g.best.price) : '—'}</td>
        <td>${fmtDate(normalizeValidity(o.validUntil, o.createdAt))}</td>
        <td><button class="chip" data-add-list="${o.id}">+ Lista</button>
            <button class="chip" data-history="${o.id}">Histórico</button> ${reportButton(o)}</td></tr>`).join('')}
      </table>
    </div>`).join('')
  : emptyBox('🦊 Faro farejou tudo e não achei...',
      'Nenhum produto com esse filtro. Limpe a busca ou troque categoria/mercado. Quando o mesmo produto, na mesma quantidade, existir em dois mercados, ele entra aqui com a diferença de preço, independente da marca.',
      'Cadastrar ofertas', 'novo', '/faro-loading.png')}
  </div>`
}

// ---------- Ofertas ----------
function offerCard(o, gmap) {
  const g = gmap.get(groupKey(o))
  const isBest = g && g.best.id === o.id
  const saving = g && g.markets >= 2 && isBest ? g.worst.price - o.price : 0
  const cheaper = g && g.markets >= 2 && !isBest && g.best.price < o.price ? g.best : null
  return `<div class="card offer-card">
    ${o.crop ? `<button class="preview" data-view-offer="${o.id}" title="Ver no folheto">
      <img class="crop" loading="lazy" decoding="async" src="${o.crop}" alt="Recorte da oferta ${esc(o.product)}"></button>`
      : `<button class="preview empty-preview" data-view-offer="${o.id}"><span>Ver no folheto</span></button>`}
    <div style="margin-top:8px"><button class="linkbtn" style="padding:0;color:var(--text)" data-history="${o.id}" title="Ver histórico de preço"><b>${esc(o.product)}</b> ${o.qty}${esc(o.unit)}</button> ${o.brand ? `<span class="muted">· ${esc(o.brand)}</span>` : ''}</div>
    <div>${oldPriceHTML(o)}<span class="price ${isValid(o) ? '' : 'red'}">${money(o.price)}</span> ${discountBadge(o)}</div>
    <div class="small muted">${money(unitPrice(o))}${unitLabel(o)} · ${esc(marketName(o.marketId))}</div>
    <div class="small" style="margin:6px 0">
      ${isValid(o) ? '<span class="badge ok">vigente</span>' : '<span class="badge exp">vencida</span>'}
      ${o.validUntil ? `<span class="badge warn">até ${fmtDate(o.validUntil)}</span>` : ''}
      ${saving > 0 ? `<span class="badge ok">menor preço · economize ${money(saving)} vs. o mais caro</span>` : ''}
      ${cheaper ? `<span class="badge warn">há mais barato: ${money(cheaper.price)} no ${esc(marketName(cheaper.marketId))}</span>` : ''}
      ${verdictBadge(o)}
      <span class="badge info">${esc(categoryOf(o.product))}</span></div>
    <div class="row"><button class="chip" data-add-list="${o.id}">+ Lista</button>
    <button class="chip" data-history="${o.id}">Histórico</button>
    ${reportButton(o)}
    ${isAdmin() ? `<button class="chip" data-edit-offer="${o.id}">Editar</button><button class="chip" data-del-offer="${o.id}">Excluir</button>` : ''}</div>
  </div>`
}
function vOfertas() {
  const valid = S.offers.filter(isValid), expired = S.offers.filter((o) => !isValid(o))
  const gmap = new Map(groups(true).map((g) => [groupKey(g.best), g]))
  let list = ui.onlyValid ? [...valid] : [...S.offers]
  if (ui.offersMarket) list = list.filter((o) => o.marketId === ui.offersMarket)
  if (ui.onlyDiscount) list = list.filter((o) => discountPct(o) >= 1)
  if (ui.offersQ) list = list.filter((o) => norm(o.product + ' ' + (o.brand || '')).includes(norm(ui.offersQ)))
  const savingOf = (o) => { const g = gmap.get(groupKey(o)); return g && g.markets >= 2 && g.best.id === o.id ? g.worst.price - o.price : 0 }
  if (ui.offersSort === 'economia') list.sort((a, b) => savingOf(b) - savingOf(a))
  if (ui.offersSort === 'preco') list.sort((a, b) => a.price - b.price)
  if (ui.offersSort === 'nome') list.sort((a, b) => a.product.localeCompare(b.product))
  if (ui.offersSort === 'validade') list.sort((a, b) => (a.validUntil || '9999').localeCompare(b.validUntil || '9999'))
  if (ui.offersSort === 'desconto') list.sort((a, b) => realDiscountPct(b) - realDiscountPct(a))
  const stat = (lbl, num, sub, action) => `<div class="card"><div class="lbl">${lbl}</div>
    <div class="num">${num}</div><div class="lbl">${sub}</div>
    <button class="linkbtn" data-stat="${action}">Mostrar ›</button></div>`
  return `
  <h1>Ofertas</h1>
  <p class="muted">Todas as ofertas cadastradas, com o recorte do folheto, o preço por unidade e a economia de cada uma.</p>
  ${aiDisclaimerHTML()}
  <div class="grid cards">
    ${stat('Ofertas no total', S.offers.length, `em ${S.markets.length} mercado(s) de São Gotardo`, 'todas')}
    ${stat('Vigentes', valid.length, 'entrando no comparativo e na lista agora', 'vigentes')}
    ${stat('Vencidas', expired.length, 'fora das contas até atualizar o folheto', 'vencidas')}
    ${stat('Produtos na grade', groups(true).length, 'produto + quantidade, independente da marca', 'grade')}
  </div>
  <label>Buscar produto ou marca</label>
  <input id="offers-q" placeholder="Ex.: leite, arroz..." value="${esc(ui.offersQ)}">
  <div class="row"><div><label>Mercado</label><select id="offers-market">
    <option value="">Todos os mercados</option>
    ${S.markets.map((m) => `<option value="${m.id}" ${ui.offersMarket === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
    <div><label>Ordenar</label><select id="offers-sort">
      ${[['economia', 'Maior economia'], ['desconto', 'Maior desconto'], ['preco', 'Menor preço'], ['nome', 'Nome'], ['validade', 'Validade']].map(([v, l]) =>
        `<option value="${v}" ${ui.offersSort === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
  <div class="row" style="margin-top:12px">
    <label class="check narrow" style="margin:0"><input type="checkbox" id="only-valid" ${ui.onlyValid ? 'checked' : ''}> Só vigentes</label>
    <label class="check narrow" style="margin:0"><input type="checkbox" id="only-discount" ${ui.onlyDiscount ? 'checked' : ''}> Só com desconto</label>
    <span class="narrow"><button class="chip ${ui.offersMode === 'grade' ? 'on' : ''}" data-mode="grade">Grade</button>
    <button class="chip ${ui.offersMode === 'lista' ? 'on' : ''}" data-mode="lista">Lista</button></span>
  </div>
  <div style="margin-top:14px">
  ${!list.length ? emptyBox('🦊 Faro farejou tudo e não achei...',
      'Nenhuma oferta com esse filtro. Limpe a busca, troque o mercado ou desmarque “Só vigentes”. Se ainda não cadastrou nada, envie um folheto.',
      'Cadastrar ofertas', 'novo', '/faro-loading.png')
    : ui.offersMode === 'grade'
      ? `<div class="offergrid">${list.map((o) => offerCard(o, gmap)).join('')}</div>`
      : `<div class="card" style="overflow-x:auto"><table>
        <tr><th></th><th>Produto</th><th>Mercado</th><th>Preço</th><th>Desconto</th><th>Por unidade</th><th>Economia</th><th>Validade</th><th></th></tr>
        ${list.map((o) => `<tr><td>${o.crop ? `<button class="preview mini" data-view-offer="${o.id}"><img class="crop" loading="lazy" decoding="async" src="${o.crop}" alt="Recorte"></button>` : ''}</td>
          <td><b>${esc(o.product)}</b> ${o.qty}${esc(o.unit)} ${o.brand ? `<span class="muted">${esc(o.brand)}</span>` : ''}</td>
          <td>${esc(marketName(o.marketId))}</td><td>${oldPriceHTML(o)}${money(o.price)}</td>
          <td>${discountPct(o) >= 1 ? `<span class="badge discount">−${discountPct(o).toFixed(0)}%</span>` : '—'} ${verdictBadge(o)}</td>
          <td>${money(unitPrice(o))}${unitLabel(o)}</td>
          <td>${savingOf(o) > 0 ? money(savingOf(o)) : '—'}</td>
          <td>${isValid(o) ? fmtDate(o.validUntil) : '<span class="badge exp">vencida</span>'}</td>
          <td><button class="chip" data-add-list="${o.id}">+ Lista</button>
              <button class="chip" data-history="${o.id}">Histórico</button> ${reportButton(o)}
              ${isAdmin() ? `<button class="chip" data-del-offer="${o.id}">Excluir</button>` : ''}</td></tr>`).join('')}
        </table></div>`}
  </div>`
}

// ---------- Folhetos ----------
function flyerChecks() {
  const noPage = S.offers.filter((o) => o.flyerId && !o.pageId).length
  const seen = new Map(); let dup = 0
  for (const o of S.offers) {
    const k = `${groupKey(o)}|${o.marketId}|${o.price}`
    if (seen.has(k)) dup++; else seen.set(k, 1)
  }
  const noAddress = S.markets.filter((m) => !m.address).length
  const withCrop = S.offers.filter((o) => o.crop).length
  return { noPage, dup, noAddress, withCrop }
}
// Relatório de conferência (admin, somente leitura): nada é apagado/corrigido.
function flyerAuditReport() {
  const today = todayISO()
  const lines = []
  const byFlyer = new Map(S.flyers.map((f) => [f.id, S.offers.filter((o) => o.flyerId === f.id)]))
  const label = (f) => `${marketName(f.marketId)} · ${f.title || 'Folheto'} · ${fmtDate(f.validFrom)} a ${fmtDate(f.validUntil)}`
  const zero = S.flyers.filter((f) => !(byFlyer.get(f.id) || []).length)
  lines.push(zero.length ? `⚠️ ${zero.length} folheto(s) com ZERO ofertas (candidatos a releitura): ${zero.map(label).join(' | ')}`
    : '✅ Nenhum folheto com zero ofertas.')
  // duplicados: mesmo mercado + validade + nº de páginas
  const seenF = new Map(); const dupF = []
  for (const f of S.flyers) {
    const k = `${f.marketId}|${f.validFrom || ''}|${f.validUntil || ''}|${f.pages?.length || 0}`
    if (seenF.has(k)) dupF.push(f); else seenF.set(k, f)
  }
  lines.push(dupF.length ? `⚠️ ${dupF.length} folheto(s) possivelmente duplicado(s) (mesmo mercado, validade e páginas): ${dupF.map(label).join(' | ')}`
    : '✅ Nenhum folheto duplicado detectado.')
  const seenO = new Map(); let dupO = 0
  for (const o of S.offers) {
    const k = `${groupKey(o)}|${o.marketId}|${o.price}`
    if (seenO.has(k)) dupO++; else seenO.set(k, 1)
  }
  lines.push(dupO ? `⚠️ ${dupO} oferta(s) repetida(s) (mesmo produto, mercado e preço).`
    : '✅ Nenhuma oferta repetida.')
  const expiredActive = S.flyers.filter((f) => f.validUntil && normalizeValidity(f.validUntil, f.createdAt) < today
    && (byFlyer.get(f.id) || []).some((o) => isValid(o)))
  lines.push(expiredActive.length ? `⚠️ ${expiredActive.length} folheto(s) vencido(s) ainda com oferta(s) vigente(s): ${expiredActive.map(label).join(' | ')}`
    : '✅ Nenhum folheto vencido com ofertas vigentes.')
  const reread = S.flyers.filter((f) => {
    const offers = byFlyer.get(f.id) || []
    return offers.length && offers.filter((o) => !o.crop).length > offers.length / 2
  })
  lines.push(reread.length ? `🔎 ${reread.length} folheto(s) candidato(s) a releitura (maioria das ofertas sem recorte): ${reread.map(label).join(' | ')}`
    : '✅ Nenhum candidato óbvio a releitura.')
  const ghosts = S.offers.filter(isValid).map((o) => ({ o, g: ghostOfferScore(o) })).filter((r) => r.g)
  lines.push(`👻 Base "oferta fantasma" (interno, sem denúncia pública): ${ghosts.length} oferta(s) com histórico suficiente para análise futura.`)
  return lines
}
function vFolhetos() {
  const chk = flyerChecks()
  let flyers = [...S.flyers].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
  if (ui.flyerMarket) flyers = flyers.filter((f) => f.marketId === ui.flyerMarket)
  if (ui.flyerQ) flyers = flyers.filter((f) => norm(marketName(f.marketId) + ' ' + (f.title || '')).includes(norm(ui.flyerQ)))
  const stat = (lbl, num, sub) => `<div class="card"><div class="lbl">${lbl}</div><div class="num">${num}</div><div class="lbl">${sub}</div></div>`
  return `
  <h1>Folhetos enviados</h1>
  <p class="muted">Cada foto ou página de PDF com as suas ofertas, o mercado associado e a validade. Toque na imagem para ampliar.</p>
  ${isAdmin() ? '<button class="btn" data-go="novo" style="max-width:340px">+ Enviar folheto</button>' : ''}
  <div class="grid cards" style="margin-top:14px">
    ${stat('Folhetos guardados', S.flyers.length, 'fotos e páginas de PDF')}
    ${stat('Ofertas vindas de folheto', S.offers.filter((o) => o.flyerId).length, 'salvas a partir das leituras')}
    ${stat('Mercados com folheto', new Set(S.flyers.map((f) => f.marketId)).size, `de ${S.markets.length} mercado(s) cadastrado(s)`)}
    ${stat('Recortes gerados', chk.withCrop, `de ${S.offers.filter((o) => o.flyerId).length} oferta(s) de folheto`)}
  </div>
  ${isAdmin() ? `  <div class="card" style="margin-top:14px">
    <h3 style="margin-top:0">Verificação de consistência</h3>
    <p class="small muted">Confere recortes, contagens, duplicidades e endereços. O que não tem evidência é sinalizado aqui, sem inventar dado.</p>
    <p class="small" style="margin:.3em 0">${chk.noPage} oferta(s) sem página de origem · ${chk.dup} duplicada(s) provável(is) ·
    ${chk.noAddress} mercado(s) sem endereço · ${chk.withCrop} recorte(s) pronto(s)</p>
    <button class="btn ghost small" id="audit-flyers">Conferir folhetos</button>
    <button class="btn ghost small" id="verify-flyers">Verificar e corrigir tudo</button>
    <span id="verify-result" class="small"></span>
    <div id="audit-result" style="margin-top:10px"></div>
  </div>
` : ''}
  <label>Buscar por mercado ou arquivo</label>
  <input id="flyer-q" placeholder="Ex.: Dalila, Super SSV..." value="${esc(ui.flyerQ)}">
  <label>Mercado</label>
  <select id="flyer-market"><option value="">Todos os mercados</option>
    ${S.markets.map((m) => `<option value="${m.id}" ${ui.flyerMarket === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>
  <div class="cardlist" style="margin-top:14px">
  ${!flyers.length ? emptyBox('Nenhum folheto guardado ainda.',
      isAdmin() ? 'Envie a foto, o print do WhatsApp ou o PDF que o mercado manda: eu leio as ofertas e guardo a página aqui.' : 'Os folhetos dos mercados aparecem aqui assim que forem publicados.',
      'Enviar folheto', 'novo')
    : flyers.map((f) => {
      const offers = S.offers.filter((o) => o.flyerId === f.id)
      const valid = offers.filter(isValid).length
      return `<div class="card" style="margin-bottom:14px">
        <h3>${esc(marketName(f.marketId))}</h3>
        <p class="small muted" style="margin:.2em 0">${esc(f.title || 'Folheto')} · ${f.pages?.length || 0} página(s)<br>
        Validade: ${fmtDate(f.validFrom)} a ${fmtDate(f.validUntil)}<br>
        ${f.addressRead ? `Endereço lido: ${esc(f.addressRead)}<br>` : 'Sem endereço legível no folheto.<br>'}
        ${offers.length} oferta(s) lida(s) · ${offers.filter((o) => o.crop).length} com recorte · ${valid} vigente(s)</p>
        ${f.pages?.length ? `<div class="small muted" style="margin-top:6px">Páginas do folheto (toque para ampliar):</div>
        <div class="grid c3">${f.pages.map((p, pi) =>
          `<img class="thumb" style="height:110px" loading="lazy" decoding="async" src="${p.image}" alt="Página ${pi + 1}" data-zoom>`).join('')}</div>` : ''}
        <details><summary>Ofertas deste folheto (${offers.length})</summary>
          ${offers.length ? `<table><tr><th>Produto</th><th>Preço</th><th>Validade</th><th></th></tr>
            ${offers.map((o) => `<tr><td>${esc(o.product)} ${o.qty}${esc(o.unit)}</td><td>${money(o.price)}</td>
              <td>${isValid(o) ? fmtDate(o.validUntil) : '<span class="badge exp">vencida</span>'}</td>
              <td><button class="chip" data-add-list="${o.id}">+ Lista</button></td></tr>`).join('')}</table>`
            : '<p class="muted small">Nenhuma oferta salva desta leitura ainda.</p>'}
        </details>
        <div class="row">
          <button class="btn ghost small narrow" data-flyer-offers="${f.id}">Ver ofertas deste folheto</button>
          <button class="btn ghost small narrow" data-go="mercados">Mercado</button>
          <button class="btn ghost small narrow" data-go="lista">Minha lista aqui</button>
          ${isAdmin() ? `<button class="btn ghost small narrow" data-recrop-flyer="${f.id}">✂️ Re-recortar ofertas</button>` : ''}
          ${isAdmin() ? `<button class="btn danger small narrow" data-del-flyer="${f.id}">Excluir folheto</button>` : ''}
        </div></div>`
    }).join('')}
  </div>`
}

// ---------- Mercados ----------
let geoWatch = null
const distKm = (a, b, c, d) => {
  const R = 6371, rad = (x) => (x * Math.PI) / 180
  const h = Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}
function vMercados() {
  const valid = S.offers.filter(isValid)
  const wins = marketWins()
  const withGps = S.markets.filter((m) => m.lat && m.lng).length
  const stat = (lbl, num, sub) => `<div class="card"><div class="lbl">${lbl}</div><div class="num">${num}</div><div class="lbl">${sub}</div></div>`
  return `
  <h1>Mercados</h1>
  <p class="muted">Endereço, localização para o aviso por GPS, ofertas vigentes e a sua lista em cada mercado. O endereço impresso no folheto é lido na importação e preenche o cadastro sozinho.</p>
  ${isAdmin() ? `<div class="row">
    <button class="btn ghost narrow" id="fill-addresses">Preencher endereços dos folhetos</button>
    <button class="btn narrow" id="new-market">+ Novo mercado</button>
  </div>` : ''}
  <div id="market-form"></div>
  <div class="grid cards" style="margin-top:14px">
    ${stat('Mercados cadastrados', S.markets.length, 'comparados entre si em São Gotardo')}
    ${stat('Com localização', `${withGps} de ${S.markets.length}`, 'para o aviso ao chegar no mercado')}
    ${stat('Ofertas vigentes', valid.length, 'entrando no comparativo agora')}
    ${stat('Itens pendentes na lista', S.list.length, 'para comprar')}
  </div>
  <div class="card" style="margin-top:14px">
    <h3 style="margin-top:0">Aviso ao chegar no mercado</h3>
    <p class="small muted">Com a localização ativa, ao abrir esta página perto de um mercado cadastrado eu destaco a lista daquele mercado e, se você autorizar, mando uma notificação do navegador. Com a página fechada, a detecção depende das permissões do aparelho e do navegador e pode não funcionar em segundo plano — não conte com aviso garantido de app fechado. Sua localização precisa não é salva.</p>
    ${withGps ? '' : '<p class="small" style="color:var(--yellow)">Nenhum mercado tem localização cadastrada ainda.</p>'}
    <button class="btn ghost small" id="toggle-geo">${geoWatch ? 'Desativar localização' : 'Ativar localização'}</button>
    <span id="geo-status" class="small muted"></span>
  </div>
  <div class="cardlist" style="margin-top:14px">
  ${!S.markets.length ? emptyBox('Nenhum mercado cadastrado ainda.',
      isAdmin() ? 'Envie um folheto que eu leio nome e endereço do mercado, ou cadastre na mão.' : 'Os mercados de São Gotardo aparecem aqui assim que forem cadastrados.', 'Enviar folheto', 'novo')
    : S.markets.map((m) => {
      const mOffers = valid.filter((o) => o.marketId === m.id)
      const mFlyers = S.flyers.filter((f) => f.marketId === m.id)
      const pending = S.list.filter((i) => S.offers.find((o) => o.id === i.offerId)?.marketId === m.id).length
      return `<div class="card" style="margin-bottom:14px">
        <div class="row"><h3 style="margin:0">${esc(m.name)}</h3>
          ${isAdmin() ? `<span class="narrow"><button class="chip" data-edit-market="${m.id}">Editar</button>
          <button class="chip" data-del-market="${m.id}">Excluir</button></span>` : ''}</div>
        <p class="small muted" style="margin:.4em 0">
          Endereço: ${esc(m.address || 'não informado')}<br>
          Localização: ${m.lat ? '<span class="badge ok">configurada</span>' : '<span class="badge warn">não configurada</span>'}<br>
          Ofertas: ${mOffers.length} vigente(s) · ${mFlyers.length} folheto(s)<br>
          Placar: ${wins[m.id] ? `mais barato em ${wins[m.id]} produto(s)` : 'sem comparação ainda'}<br>
          Sua lista aqui: ${pending ? `${pending} item(ns) pendente(s)` : 'nenhum item pendente'}</p>
        ${mFlyers.length ? `<div class="grid c3">${mFlyers.flatMap((f) => (f.pages || []).slice(0, 1)).map((p) =>
          `<img class="thumb" style="height:80px" src="${p.image}" alt="Folheto" data-zoom>`).join('')}</div>` : ''}
        <div class="row" style="margin-top:8px">
          ${isAdmin() ? `<button class="btn small narrow" data-edit-market="${m.id}">Endereço e GPS</button>` : ''}
          <button class="btn ghost small narrow" data-market-offers="${m.id}">Ver ofertas</button>
          <button class="btn ghost small narrow" data-go="lista">Lista deste mercado</button>
          <button class="btn ghost small narrow" data-market-flyers="${m.id}">Folhetos daqui</button>
          <button class="btn ghost small narrow" data-go="melhores">Onde ele ganha</button>
          ${isAdmin() ? `<button class="btn ghost small narrow" data-send-flyer="${m.id}">Enviar folheto</button>
          <button class="btn ghost small narrow" data-here="${m.id}">Estou neste mercado agora</button>` : ''}
        </div>
        <div id="edit-${m.id}"></div>
      </div>`
    }).join('')}
  </div>`
}
function marketFormHTML(m = {}) {
  return `<div class="card" style="margin-top:14px">
    <h3 style="margin-top:0">${m.id ? 'Editar mercado' : 'Novo mercado'}</h3>
    <label>Nome do mercado</label><input id="mf-name" value="${esc(m.name || '')}" placeholder="Ex.: Dalila Supermercados">
    <label>Endereço</label><input id="mf-address" value="${esc(m.address || '')}" placeholder="Rua, número, bairro — São Gotardo/MG">
    <div class="row"><div><label>Latitude</label><input id="mf-lat" value="${m.lat || ''}" placeholder="-19.31..."></div>
    <div><label>Longitude</label><input id="mf-lng" value="${m.lng || ''}" placeholder="-45.96..."></div></div>
    <button class="btn ghost small" id="mf-geocode">Buscar coordenadas pelo endereço</button>
    <span id="mf-geo-status" class="small muted"></span>
    <div class="row"><button class="btn narrow" id="mf-save" data-id="${m.id || ''}">Salvar mercado</button>
    <button class="btn ghost narrow" id="mf-cancel">Cancelar</button></div>
  </div>`
}
async function geocode(address) {
  const q = encodeURIComponent(address.includes('São Gotardo') || norm(address).includes('sao gotardo')
    ? address : `${address}, São Gotardo, MG, Brasil`)
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${q}`,
    { headers: { Accept: 'application/json' } })
  const data = await r.json()
  if (!data.length) return null
  return { lat: Number(data[0].lat), lng: Number(data[0].lon) }
}

// ---------- Lista de compras + desejos ----------
function listAnalysis() {
  const items = S.list.map((i) => {
    const offer = S.offers.find((o) => o.id === i.offerId)
    if (!offer) return null
    const alts = S.offers.filter((o) => isValid(o) && groupKey(o) === groupKey(offer))
      .sort((a, b) => a.price - b.price)
    const best = alts[0] || offer
    return { item: i, offer, best, alts, saving: (offer.price - best.price) * i.amount }
  }).filter(Boolean)
  const current = items.reduce((a, x) => a + x.offer.price * x.item.amount, 0)
  const split = items.reduce((a, x) => a + x.best.price * x.item.amount, 0)
  // mercado único: soma usando a melhor oferta de cada item naquele mercado (se existir)
  let single = null
  for (const m of S.markets) {
    let total = 0, ok = true
    for (const x of items) {
      const inM = x.alts.filter((o) => o.marketId === m.id)[0]
      if (!inM) { ok = false; break }
      total += inM.price * x.item.amount
    }
    if (ok && (single === null || total < single.total)) single = { market: m, total }
  }
  return { items, current, split, single, saving: current - split }
}
function vLista() {
  if (supaConfigured && !isLogged()) return `<h1>Lista de compras e desejos</h1>
    <div class="card empty"><h3>Entre para montar sua lista</h3>
    <p class="muted">Com sua conta gratuita você monta a lista de compras, monitora desejos com preço máximo e a gente mostra onde cada item está mais barato.</p>
    <button class="btn" style="max-width:340px;margin:14px auto 0" data-go="conta">Entrar ou criar conta</button></div>`
  const A = listAnalysis()
  const valid = S.offers.filter(isValid)
  let addable = groups(true).map((g) => g.best)
  if (ui.listQ) addable = addable.filter((o) => norm(o.product).includes(norm(ui.listQ)))
  return `
  <h1>Lista de compras e desejos</h1>
  <p class="muted">O que você pretende comprar, com o preço em cada mercado e a economia de cada troca. Na lista de desejos, você cadastra o que ainda não está em oferta e eu aviso quando aparecer.</p>

  <div class="card">
    <h3 style="margin-top:0">Lista de desejos</h3>
    <p class="small muted">Cadastre o que você quer comprar, mesmo sem oferta agora: por exemplo <b>óleo</b>. Quando qualquer folheto que você enviar trouxer esse produto, de qualquer marca e qualquer tamanho (se você não especificar a quantidade), eu te aviso no topo da página e aqui, com preço, mercado e o recorte do folheto.</p>
    <label>Produto que você quer monitorar</label>
    <input id="wish-term" placeholder="Ex.: óleo, café, leite condensado...">
    <div class="row"><div><label>Quantidade (opcional)</label><input id="wish-qty" type="number" min="0" step="any" placeholder="Ex.: 900"></div>
    <div><label>Unidade</label><select id="wish-unit">
      ${['un', 'kg', 'g', 'L', 'ml'].map((u) => `<option>${u}</option>`).join('')}</select></div>
    <div><label>Preço máximo (opcional)</label><input id="wish-max" type="number" min="0" step="0.01" placeholder="Ex.: 7,50"></div></div>
    <label>Observação (opcional)</label><input id="wish-note" placeholder="Ex.: acabou em casa">
    <button class="btn" id="wish-add" style="max-width:360px">Monitorar este produto</button>
    <p class="small muted">Atalhos: ${['óleo', 'café', 'azeite', 'ovos', 'leite condensado', 'arroz'].map((t) =>
      `<button class="chip" data-wish-shortcut="${t}">${t}</button>`).join('')}</p>
    ${S.wishes.length ? S.wishes.map((w) => {
      const m = wishMatches(w)
      return `<div class="radio-card ${m.length ? 'on' : ''}">
        <div class="row"><span><b>${esc(w.term)}</b>${w.qty ? ` ${w.qty}${esc(w.unit || '')}` : ''}
          ${w.maxPrice ? `<span class="muted small">até ${money(w.maxPrice)}</span>` : ''}
          ${w.note ? `<span class="muted small">· ${esc(w.note)}</span>` : ''}</span>
          <button class="chip narrow" data-del-wish="${w.id}">Remover</button></div>
        ${m.length ? `<p class="small" style="margin:.4em 0"><b>Em oferta:</b> ${money(m[0].price)} no ${esc(marketName(m[0].marketId))}
          (${esc(m[0].product)} ${m[0].qty}${esc(m[0].unit)}) até ${fmtDate(m[0].validUntil)}
          <button class="chip" data-add-list="${m[0].id}">+ Lista</button></p>
          ${m[0].crop ? `<button class="preview" data-view-offer="${m[0].id}"><img class="crop" loading="lazy" decoding="async" src="${m[0].crop}" alt="Recorte"></button>` : ''}`
        : '<p class="small muted" style="margin:.4em 0">Nenhuma oferta vigente casando ainda. Fico de olho nos próximos folhetos.</p>'}
      </div>`
    }).join('') : '<p class="muted small">Nenhum desejo ainda. Cadastre o primeiro acima e ele fica de olho nos próximos folhetos por você.</p>'}
  </div>

  <h2>Sua lista</h2>
  ${!A.items.length ? emptyBox('Sua lista está vazia',
      'Selecione abaixo, das ofertas vigentes, o que você pretende comprar. Para cada item eu mostro o preço em cada mercado e quanto você economiza trocando.', '', '')
  : `<div class="card">
    ${A.items.map(({ item, offer, best, saving }) => `
      <div class="radio-card">
        <div class="row"><span><b>${esc(offer.product)}</b> ${offer.qty}${esc(offer.unit)}
          <span class="muted small">${esc(marketName(offer.marketId))} · ${money(offer.price)}</span></span>
          <span class="narrow row" style="gap:5px">
            <button class="chip narrow" data-list-dec="${item.id}">−</button>
            <b class="narrow">${item.amount}</b>
            <button class="chip narrow" data-list-inc="${item.id}">+</button>
            <button class="chip narrow" data-list-del="${item.id}">Excluir</button></span></div>
        ${best.id !== offer.id
          ? `<p class="small" style="margin:.4em 0;color:var(--green)">Mais barato no <b>${esc(marketName(best.marketId))}</b>:
             ${money(best.price)} — economize ${money(saving)}
             <button class="chip" data-list-swap="${item.id}:${best.id}">Trocar</button></p>`
          : '<p class="small muted" style="margin:.4em 0">Já é o menor preço entre os mercados.</p>'}
      </div>`).join('')}
    <table style="margin-top:10px">
      <tr><td>Total do jeito que está</td><td><b>${money(A.current)}</b></td></tr>
      <tr><td>Dividindo entre mercados (menor preço de cada item)</td><td><b style="color:var(--green)">${money(A.split)}</b></td></tr>
      ${A.single ? `<tr><td>Mercado único mais barato (${esc(A.single.market.name)})</td><td><b>${money(A.single.total)}</b></td></tr>` : ''}
      <tr><td><b>Economia trocando para os menores preços</b></td><td><b style="color:var(--green)">${money(A.saving)}</b></td></tr>
    </table>
    <div class="row"><button class="btn narrow" id="copy-list">Copiar lista em texto</button>
    <button class="btn ghost narrow" id="optimize-list">Aplicar menores preços</button></div>
  </div>`}

  <div class="card" style="margin-top:14px">
    <h3 style="margin-top:0">Aviso ao chegar no mercado</h3>
    <p class="small muted">Com a localização ativa, ao abrir esta página perto de um mercado cadastrado eu destaco a lista daquele mercado e, se você autorizar, mando uma notificação do navegador. Sua localização precisa não é salva.</p>
    <button class="btn ghost small" data-go="mercados">Configurar nos Mercados</button>
  </div>

  <h2>Adicionar das ofertas vigentes</h2>
  <p class="muted small">Mesmo produto, mesma quantidade, qualquer marca. O preço mostrado é o menor entre os mercados; toque em + para entrar na lista.</p>
  <input id="list-q" placeholder="Buscar produto..." value="${esc(ui.listQ)}">
  <div style="margin-top:12px">
  ${addable.length ? `<div class="offergrid">${addable.slice(0, 40).map((o) => `
    <div class="card offer-card">${o.crop ? `<button class="preview" data-view-offer="${o.id}"><img class="crop" loading="lazy" decoding="async" src="${o.crop}" alt="Recorte"></button>` : ''}
      <div style="margin-top:8px"><b>${esc(o.product)}</b> ${o.qty}${esc(o.unit)}</div>
      <div class="price">${money(o.price)}</div>
      <div class="small muted">${esc(marketName(o.marketId))} · até ${fmtDate(o.validUntil)}</div>
      <button class="chip" data-add-list="${o.id}">+ Adicionar</button></div>`).join('')}</div>`
  : '<p class="muted">Nenhum produto vigente encontrado.</p>'}
  </div>`
}

// ---------- Ceia e receitas ----------
const RECIPE_TEMPLATES = [
  { name: 'Arroz soltinho com frango dourado', tags: ['frango'], base: ['arroz', 'frango', 'cebola', 'alho', 'oleo', 'sal'], qtyPer: { arroz: 0.09, frango: 0.25, cebola: 0.05, alho: 0.01, oleo: 0.02, sal: 0.005 }, unit: 'kg' },
  { name: 'Macarrão alho e óleo com legumes', tags: [], base: ['macarrao', 'alho', 'azeite', 'cenoura', 'abobrinha', 'queijo'], qtyPer: { macarrao: 0.1, alho: 0.01, azeite: 0.02, cenoura: 0.08, abobrinha: 0.08, queijo: 0.03 }, unit: 'kg' },
  { name: 'Feijão temperado com arroz e couve', tags: [], base: ['feijao', 'arroz', 'couve', 'alho', 'cebola', 'oleo'], qtyPer: { feijao: 0.08, arroz: 0.09, couve: 0.05, alho: 0.01, cebola: 0.05, oleo: 0.02 }, unit: 'kg' },
  { name: 'Omelete de forno com legumes', tags: ['ovos'], base: ['ovos', 'tomate', 'cebola', 'queijo', 'leite'], qtyPer: { ovos: 2, tomate: 0.08, cebola: 0.04, queijo: 0.04, leite: 0.05 }, unit: 'kg' },
  { name: 'Sopa de legumes econômica', tags: [], base: ['batata', 'cenoura', 'abobora', 'cebola', 'alho', 'azeite'], qtyPer: { batata: 0.15, cenoura: 0.08, abobora: 0.12, cebola: 0.05, alho: 0.01, azeite: 0.015 }, unit: 'kg' },
  { name: 'Purê de batata com frango desfiado', tags: ['frango'], base: ['batata', 'frango', 'leite', 'manteiga', 'cebola'], qtyPer: { batata: 0.2, frango: 0.2, leite: 0.06, manteiga: 0.02, cebola: 0.04 }, unit: 'kg' },
  { name: 'Salada de grão-de-bico com tomate', tags: [], base: ['grao-de-bico', 'tomate', 'cebola', 'azeite', 'limao'], qtyPer: { 'grao-de-bico': 0.09, tomate: 0.1, cebola: 0.04, azeite: 0.02, limao: 0.03 }, unit: 'kg' },
  { name: 'Bolo de cenoura simples', tags: ['doce'], base: ['cenoura', 'farinha', 'acucar', 'ovos', 'oleo', 'fermento'], qtyPer: { cenoura: 0.08, farinha: 0.07, acucar: 0.06, ovos: 1, oleo: 0.03, fermento: 0.005 }, unit: 'kg' },
]
const CEIA = [
  ['Arroz branco', 'arroz', 0.09], ['Farofa', 'farinha', 0.05], ['Frango assado', 'frango', 0.3],
  ['Salada de maionese', 'batata', 0.15], ['Vinagrete', 'tomate', 0.1], ['Pudim de leite', 'leite condensado', 0.1],
  ['Refrigerante', 'refrigerante', 0.5], ['Frutas da estação', 'banana', 0.15],
]
function bestOfferFor(term) {
  const t = canonicalProduct(term)
  return S.offers.filter((o) => isValid(o) && canonicalProduct(o.product, o.brand).includes(t))
    .sort((a, b) => unitPrice(a) - unitPrice(b))[0] || null
}
function ingredientRow(term, qtyKg, have) {
  const offer = bestOfferFor(term)
  const cost = offer ? unitPrice(offer) * (offer.unit === 'g' || offer.unit === 'ml' ? qtyKg * 1000 : qtyKg) : null
  return { term, qtyKg, have, offer, cost }
}
function recipeCard(r, people) {
  const rows = r.rows
  const missing = rows.filter((x) => !x.have)
  const total = missing.reduce((a, x) => a + (x.cost || 0), 0)
  const noPrice = missing.filter((x) => !x.offer).length
  return `<div class="card" style="margin-bottom:12px">
    <h3 style="margin-top:0">${esc(r.name)} <span class="muted small">para ${people} pessoa(s)</span></h3>
    <table><tr><th>Ingrediente</th><th>Quantidade</th><th>Melhor oferta vigente</th><th>Custo aprox.</th><th></th></tr>
    ${rows.map((x) => `<tr><td>${esc(x.term)}${x.have ? ' <span class="badge ok">você tem</span>' : ''}</td>
      <td>${x.qtyKg >= 1 ? x.qtyKg.toFixed(2) + ' kg' : Math.round(x.qtyKg * 1000) + ' g'}</td>
      <td>${x.offer ? `${money(x.offer.price)} · ${esc(marketName(x.offer.marketId))} (${esc(x.offer.product)} ${x.offer.qty}${esc(x.offer.unit)})`
                     : '<span class="badge warn">sem oferta vigente</span>'}</td>
      <td>${x.have ? '—' : x.cost !== null ? money(x.cost) : '—'}</td>
      <td>${!x.have && x.offer ? `<button class="chip" data-add-list="${x.offer.id}">+ Lista</button>` : ''}
          ${!x.have && !x.offer ? `<button class="chip" data-wish-term="${esc(x.term)}">Desejo</button>` : ''}</td></tr>`).join('')}
    </table>
    <p class="small" style="margin:.5em 0"><b>Custo do que falta: ${money(total)}</b>
    ${noPrice ? `<span class="muted">(+ ${noPrice} ingrediente(s) sem oferta vigente, sem preço inventado)</span>` : ''}</p>
  </div>`
}
function vCeia() {
  const people = ui.people
  const validCount = S.offers.filter(isValid).length
  return `
  <h1>Ceia e receitas</h1>
  <p class="muted">A ceia clássica é um cardápio fixo cujos preços se atualizam sozinhos com as ofertas vigentes. Nas receitas dinâmicas, você pede uma receita específica, informa para quantas pessoas e o que já tem em casa, e eu proponho pratos novos cruzando cada ingrediente com as ofertas atuais${ui.noBeefFish ? '. Sem carne bovina nem peixe, como você prefere' : ''}.</p>
  <div class="row" style="align-items:center">
    <button class="chip narrow" id="people-dec">−</button>
    <b class="narrow">${people} pessoa(s)</b>
    <button class="chip narrow" id="people-inc">+</button>
  </div>
  <div class="tabs">
    <button class="${ui.recipeTab !== 'ceia' ? 'on' : ''}" data-recipe-tab="dinamicas">✨ Receitas dinâmicas</button>
    <button class="${ui.recipeTab === 'ceia' ? 'on' : ''}" data-recipe-tab="ceia">Ceia clássica para ${people}</button>
  </div>
  ${ui.recipeTab === 'ceia' ? `
    <div class="card"><h3 style="margin-top:0">Ceia clássica para ${people} pessoa(s)</h3>
    <p class="small muted">Quantidades ajustadas por pessoa e cruzadas com a melhor oferta vigente de cada item.</p>
    ${recipeCard({ name: 'Cardápio da ceia', rows: CEIA.map(([label, term, q]) =>
      ({ ...ingredientRow(term, q * people, false), term: label })) }, people)}
    </div>`
  : `
  <div class="card">
    <h3 style="margin-top:0">Pedir uma receita nova</h3>
    <p class="small muted">Propostas geradas na hora para ${people} pessoa(s), cruzando os ingredientes com ${validCount} oferta(s) vigente(s) dos mercados cadastrados. Ingrediente sem oferta aparece como “sem oferta vigente”, sem preço inventado, e pode entrar na lista de desejos para eu te avisar.</p>
    <label>Que receita você procura? (opcional)</label>
    <input id="recipe-want" placeholder="Ex.: lasanha de frango, ceia de Natal, jantar leve...">
    <label>Ingredientes que você já tem em casa</label>
    <textarea id="recipe-have" rows="2" placeholder="Ex.: frango, arroz, ovos, cenoura, azeite..."></textarea>
    <label>Como usar esses ingredientes?</label>
    ${[['so', 'Só com o que eu tenho', 'Exclusivamente os ingredientes informados (mais água e sal). Nada para comprar.'],
       ['contendo', 'Contendo o que eu tenho', 'Usa o que você tem e propõe o resto para comprar, preferindo o que está em oferta.'],
       ['ofertas', 'Priorizar ofertas vigentes', 'Monta a refeição pelo que está mais barato nos folhetos agora, para gastar o mínimo.']]
      .map(([v, t, d]) => `<div class="radio-card ${ui.recipeMode === v ? 'on' : ''}" data-recipe-mode="${v}" style="cursor:pointer">
        <b>${ui.recipeMode === v ? '◉' : '○'} ${t}</b><div class="small muted">${d}</div></div>`).join('')}
    <label class="check"><input type="checkbox" id="no-beef-fish" ${ui.noBeefFish ? 'checked' : ''}> Sem carne bovina nem peixe</label>
    <label>Outras restrições ou preferências</label>
    <input id="recipe-restrictions" placeholder="Ex.: sem lactose, bem apimentado...">
    <label>Orçamento para o que falta (opcional)</label>
    <input id="recipe-budget" type="number" min="0" step="0.01" placeholder="Ex.: 80,00">
    <button class="btn" id="gen-recipes">✨ Gerar 3 receitas para ${people}</button>
    ${isAdmin() ? '<button class="btn ghost" data-go="novo">Cadastrar folhetos para cruzar preços</button>' : ''}
  </div>
  <h2>Receitas propostas</h2>
  <div id="recipes-out">${S.recipes.length
    ? S.recipes.map((r) => recipeCard(r, r.people)).join('')
    : emptyBox('Nenhuma receita gerada ainda.',
        'Peça uma receita acima: informe o que tem em casa e escolha “só com o que eu tenho” ou “contendo o que eu tenho”. Mesmo sem oferta vigente de algum ingrediente, a receita é proposta e o que falta pode ir para a lista de compras ou de desejos.', '', '')}
  </div>
  <p class="small muted">Quer só os ingredientes mais baratos de hoje, sem receita? Veja as
    <a href="#" data-go="melhores">melhores ofertas</a> ou monte sua <a href="#" data-go="lista">lista de desejos</a>.</p>`}`
}
function generateRecipes() {
  const have = ($('#recipe-have')?.value || '').split(/[,\n]/).map(norm).filter(Boolean)
  const want = norm($('#recipe-want')?.value || '')
  const restrictions = norm($('#recipe-restrictions')?.value || '')
  const budget = Number($('#recipe-budget')?.value || 0)
  const people = ui.people
  let templates = RECIPE_TEMPLATES.filter((t) => {
    if (ui.noBeefFish && t.base.some((b) => ['carne', 'peixe', 'tilapia', 'salmao'].includes(b))) return false
    if (restrictions.includes('sem lactose') && t.base.some((b) => ['leite', 'queijo', 'manteiga'].includes(b))) return false
    if (ui.recipeMode === 'so' && have.length) {
      return t.base.every((b) => have.some((h) => norm(b).includes(h) || h.includes(norm(b))) || ['sal', 'oleo'].includes(b))
    }
    return true
  })
  const score = (t) => {
    let s = 0
    if (want && norm(t.name).includes(want)) s += 10
    s += t.base.filter((b) => have.some((h) => norm(b).includes(h))).length * 3
    if (ui.recipeMode === 'ofertas') s += t.base.filter((b) => bestOfferFor(b)).length * 2
    return s
  }
  templates.sort((a, b) => score(b) - score(a))
  let recipes = templates.slice(0, 3).map((t) => ({
    name: t.name, people,
    rows: t.base.map((b) => ingredientRow(b, (t.qtyPer[b] || 0.05) * people,
      have.some((h) => norm(b).includes(h) || h.includes(norm(b))))),
  }))
  if (budget > 0) {
    const within = recipes.filter((r) => r.rows.filter((x) => !x.have)
      .reduce((a, x) => a + (x.cost || 0), 0) <= budget)
    if (within.length) recipes = within
  }
  S.recipes = recipes
  save(); render()
  toast(recipes.length ? `${recipes.length} receita(s) gerada(s)` : 'Nenhuma receita com esses critérios')
}

// ---------- Cadastrar ofertas (Novo) ----------
let pendingPages = []      // {id, image, name}
let review = null          // {rows:[{product,brand,qty,unit,price,crop,pageId,validUntil}], marketGuess, addressGuess, validGuess}
let ocrBusy = false

function vNovo() {
  return `
  <h1>Cadastrar ofertas</h1>
  <p class="muted">Do folheto, da sua voz ou na mão... o PriceLens.AI faz o resto.</p>
  <div class="tabs">
    <button class="${ui.newTab === 'foto' ? 'on' : ''}" data-new-tab="foto">${icon('foto')} Foto / PDF</button>
    <button class="${ui.newTab === 'audio' ? 'on' : ''}" data-new-tab="audio">${icon('mic')} Áudio / texto</button>
    <button class="${ui.newTab === 'manual' ? 'on' : ''}" data-new-tab="manual">${icon('lapis')} Manual</button>
  </div>
  ${ui.newTab === 'foto' ? vNovoFoto() : ui.newTab === 'audio' ? vNovoAudio() : vNovoManual()}
  <div id="review-out">${review ? reviewHTML() : ''}</div>`
}
function marketSelect(id, selected = '') {
  return `<select id="${id}">
    <option value="">Ler do folheto (nome e endereço)</option>
    ${S.markets.map((m) => `<option value="${m.id}" ${selected === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
  </select>`
}
function vNovoFoto() {
  return `<div class="card">
    <h3 style="margin-top:0">Foto ou PDF do folheto</h3>
    <p class="muted small">Fotografe, envie o print do WhatsApp ou o PDF que o mercado manda. A leitura extrai mercado, endereço, validade e todas as ofertas com preço, página por página e com progresso — com leitura inteligente quando ativada, ou com a leitura local deste aparelho.</p>
    <div class="drop" id="drop">
      <div class="drop-ic">${icon('foto', 'ic-svg big')}</div>
      <h3>Arraste o folheto para cá</h3>
      <p class="muted">ou <a href="#" id="pick-file">clique para escolher</a> fotos ou PDF, ou
      <b style="color:var(--orange)">cole a imagem com Ctrl+V</b> em qualquer lugar desta tela.</p>
      <span class="chip">JPG / PNG</span><span class="chip">PDF</span>
      <span class="chip">até 10 páginas</span><span class="chip">folheto grande lê em partes</span>
      <input type="file" id="file-input" accept="image/*,application/pdf" multiple hidden>
    </div>
    ${pendingPages.length ? `<div class="grid c3" style="margin-top:12px">
      ${pendingPages.map((p) => `<div><img class="thumb" style="height:110px" src="${p.image}" alt="${esc(p.name)}" data-zoom>
        <div class="small muted">${esc(p.name)}</div></div>`).join('')}</div>
      <button class="btn ghost small" id="clear-pages">Remover páginas</button>` : ''}
    <label>De qual mercado é? (o padrão é ler do folheto)</label>
    ${marketSelect('flyer-market-select', ui.flyerMarketPreset || '')}
    <div id="ocr-progress"></div>
    <button class="btn" id="read-flyer" ${pendingPages.length && !ocrBusy ? '' : 'disabled'}>
      ${ocrBusy ? 'Lendo o folheto...' : 'Ler ofertas do folheto'}</button>
    <p class="small muted">Depois da leitura você revisa e corrige cada oferta antes de salvar. Item sem preço legível fica sinalizado — nada de preço inventado.</p>
  </div>`
}
function vNovoAudio() {
  const speechOk = 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window
  return `<div class="card">
    <h3 style="margin-top:0">Ditar ou colar as ofertas</h3>
    <p class="muted small">Fale ou cole uma oferta por linha, por exemplo:<br>
    <i>“arroz tipo 1 5kg de 25,99 por 21,50” · “leite integral 1L 4,29” · “banana nanica kg 3,99”</i></p>
    ${speechOk ? '<button class="btn ghost" id="dictate" style="max-width:320px">Ditar ofertas por voz</button>'
               : '<p class="small" style="color:var(--yellow)">Este navegador não oferece ditado por voz aqui — cole o texto abaixo.</p>'}
    <label>Texto das ofertas</label>
    <textarea id="audio-text" rows="6" placeholder="Uma oferta por linha: produto, quantidade e preço"></textarea>
    <label>De qual mercado são?</label>
    <select id="audio-market"><option value="">Selecione ou cadastre um mercado</option>
      ${S.markets.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select>
    <label>Validade (opcional)</label><input id="audio-valid" type="date">
    <button class="btn" id="parse-text">Interpretar e revisar</button>
  </div>`
}
function vNovoManual() {
  return `<div class="card">
    <h3 style="margin-top:0">Cadastro manual de oferta</h3>
    <label>Produto</label><input id="man-product" placeholder="Ex.: Arroz tipo 1">
    <label>Marca (opcional)</label><input id="man-brand" placeholder="Ex.: Marca X">
    <div class="row"><div><label>Quantidade</label><input id="man-qty" type="number" min="0" step="any" placeholder="5"></div>
    <div><label>Unidade</label><select id="man-unit">${['kg', 'g', 'L', 'ml', 'un'].map((u) => `<option>${u}</option>`).join('')}</select></div>
    <div><label>Preço antigo (R$, opcional)</label><input id="man-old-price" type="number" min="0" step="0.01" placeholder="25,99"></div>
    <div><label>Preço atual (R$)</label><input id="man-price" type="number" min="0" step="0.01" placeholder="21,50"></div></div>
    <label>Mercado</label>
    <select id="man-market"><option value="">Selecione ou cadastre um mercado</option>
      ${S.markets.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select>
    <label>Validade (opcional)</label><input id="man-valid" type="date">
    <button class="btn" id="man-save">Salvar oferta</button>
    ${!S.markets.length ? '<p class="small muted">Ainda não há mercado cadastrado. <button class="linkbtn" data-go="mercados">Cadastrar mercado ›</button></p>' : ''}
  </div>`
}

// ---- leitura de arquivos ----
const fileToDataURL = (file) => new Promise((res, rej) => {
  const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file)
})
async function shrinkImage(dataUrl, maxW = 2200) {
  const img = await loadImg(dataUrl)
  if (img.width <= maxW) return dataUrl
  const c = document.createElement('canvas')
  c.width = maxW; c.height = Math.round((img.height * maxW) / img.width)
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.85)
}
const loadImg = (src) => new Promise((res, rej) => {
  const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src
})
async function addFiles(files) {
  for (const file of files) {
    if (pendingPages.length >= 10) { toast('Limite de 10 páginas por envio'); break }
    if (file.type === 'application/pdf') {
      try {
        const pages = await pdfToPages(file)
        pendingPages.push(...pages.slice(0, 10 - pendingPages.length))
      } catch (e) {
        toast('Não consegui converter o PDF aqui. Envie fotos das páginas.')
        console.error(e)
      }
    } else if (file.type.startsWith('image/')) {
      const url = await shrinkImage(await fileToDataURL(file))
      pendingPages.push({ id: uid(), image: url, name: file.name || 'foto do folheto' })
    }
  }
  render()
}
async function pdfToPages(file) {
  const pdfjs = await import('pdfjs-dist')
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  const buf = await file.arrayBuffer()
  const pdf = await pdfjs.getDocument({ data: buf }).promise
  const pages = []
  for (let n = 1; n <= Math.min(pdf.numPages, 10); n++) {
    const page = await pdf.getPage(n)
    const viewport = page.getViewport({ scale: 2.4 })
    const canvas = document.createElement('canvas')
    canvas.width = viewport.width; canvas.height = viewport.height
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
    pages.push({ id: uid(), image: await shrinkImage(canvas.toDataURL('image/jpeg', 0.9), 2200),
      name: `${file.name} · página ${n}` })
  }
  return pages
}

// ---- OCR local + interpretação (parser em flyer-parse.js) ----
// Pré-processamento: amplia ~2x, escala de cinza, estica o contraste e,
// na variante "threshold", binariza com limiar adaptativo local — folheto
// colorido/denso lê muito melhor assim do que a foto crua.
async function preprocessForOcr(dataUrl, mode) {
  const img = await loadImg(dataUrl)
  const targetW = Math.min(2600, Math.max(1800, img.width * 2))
  const scale = targetW / img.width
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale)
  const ctx = c.getContext('2d')
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, c.width, c.height)
  const { data } = ctx.getImageData(0, 0, c.width, c.height)
  const n = c.width * c.height
  const gray = new Uint8ClampedArray(n)
  const hist = new Uint32Array(256)
  for (let i = 0; i < n; i++) {
    const g = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2])
    gray[i] = g; hist[g]++
  }
  // contraste: corta 1% das pontas do histograma
  let lo = 0, hi = 255, acc = 0
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n * 0.01) { lo = v; break } }
  acc = 0
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= n * 0.01) { hi = v; break } }
  const range = Math.max(1, hi - lo)
  for (let i = 0; i < n; i++) gray[i] = Math.max(0, Math.min(255, ((gray[i] - lo) * 255) / range))
  let out = gray
  if (mode === 'threshold') {
    // limiar adaptativo via imagem integral (média local - margem)
    const W = c.width, H = c.height, win = 41, half = win >> 1
    const integral = new Float64Array((W + 1) * (H + 1))
    for (let y = 0; y < H; y++) {
      let rowSum = 0
      for (let x = 0; x < W; x++) {
        rowSum += gray[y * W + x]
        integral[(y + 1) * (W + 1) + x + 1] = integral[y * (W + 1) + x + 1] + rowSum
      }
    }
    out = new Uint8ClampedArray(n)
    for (let y = 0; y < H; y++) {
      const y0 = Math.max(0, y - half), y1 = Math.min(H - 1, y + half)
      for (let x = 0; x < W; x++) {
        const x0 = Math.max(0, x - half), x1 = Math.min(W - 1, x + half)
        const sum = integral[(y1 + 1) * (W + 1) + x1 + 1] - integral[y0 * (W + 1) + x1 + 1]
          - integral[(y1 + 1) * (W + 1) + x0] + integral[y0 * (W + 1) + x0]
        const mean = sum / ((x1 - x0 + 1) * (y1 - y0 + 1))
        out[y * W + x] = gray[y * W + x] < mean - 14 ? 0 : 255
      }
    }
  }
  for (let i = 0; i < n; i++) { data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = out[i]; data[i * 4 + 3] = 255 }
  ctx.putImageData(new ImageData(data, c.width, c.height), 0, 0)
  return { image: c.toDataURL('image/jpeg', 0.95), scale, width: c.width }
}

async function cropAround(pageImage, bbox) {
  try {
    const img = await loadImg(pageImage)
    const pad = 30
    const x = Math.max(0, bbox.x0 - pad), y = Math.max(0, bbox.y0 - pad)
    const w = Math.min(img.width - x, bbox.x1 - bbox.x0 + pad * 2)
    const h = Math.min(img.height - y, bbox.y1 - bbox.y0 + pad * 2)
    if (w < 40 || h < 20) return ''
    const c = document.createElement('canvas'); c.width = w; c.height = h
    c.getContext('2d').drawImage(img, x, y, w, h, 0, 0, w, h)
    return c.toDataURL('image/jpeg', 0.82)
  } catch { return '' }
}
// Caixas antigas podem estar em escala 0-1000 (convenção do Gemini);
// normaliza para % 0-100 com clamp. Retorna null se inválida.
function normalizeBox(box) {
  if (!box || ![box.x, box.y, box.w, box.h].every((v) => Number.isFinite(Number(v)))) return null
  let { x, y, w, h } = { x: Number(box.x), y: Number(box.y), w: Number(box.w), h: Number(box.h) }
  // escala pode vir mista por campo (x/y 0-1000, w/h %): normaliza campo a campo
    if (x > 100) x /= 10; if (y > 100) y /= 10; if (w > 100) w /= 10; if (h > 100) h /= 10
  x = Math.min(99, Math.max(0, x)); y = Math.min(99, Math.max(0, y))
  w = Math.min(100 - x, w); h = Math.min(100 - y, h)
  return w >= 3 && h >= 2.5 && w * h >= 15 ? { x, y, w, h } : null // rejeita filete degenerado
}
async function cropBox(pageImage, rawBox) {
  const box = normalizeBox(rawBox)
  if (!box) return ''
  try {
    const img = await loadImg(pageImage)
    // margem pequena ao redor: caixa do modelo costuma vir apertada/cortando o produto
    const px = Math.max(0.8, box.w * 0.12), py = Math.max(0.6, box.h * 0.08)
    const bx = Math.max(0, box.x - px), by = Math.max(0, box.y - py)
    const bw = Math.min(100 - bx, box.w + px * 2), bh = Math.min(100 - by, box.h + py * 2)
    const x = (bx / 100) * img.width, y = (by / 100) * img.height
    const w = (bw / 100) * img.width, h = (bh / 100) * img.height
    if (w < 40 || h < 24) return ''
    const c = document.createElement('canvas'); c.width = w; c.height = h
    c.getContext('2d').drawImage(img, x, y, w, h, 0, 0, w, h)
    return c.toDataURL('image/jpeg', 0.85)
  } catch { return '' }
}

// Leitura com IA (função serverless /api/extract-flyer, só admin).
// Retorna true se leu; false para cair no OCR local.
async function readFlyerAI(prog, onlyPageIds = null) {
  if (!sb) return false
  const { data } = await sb.auth.getSession()
  const token = data.session?.access_token
  if (!token) return false
  const pages = onlyPageIds ? pendingPages.filter((p) => onlyPageIds.includes(p.id)) : pendingPages
  const rows = onlyPageIds && review ? [...review.rows] : []
  let marketGuess = review?.marketGuess || '', addressGuess = review?.addressGuess || ''
  let validGuess = review?.validGuess || '', validFrom = review?.validFrom || ''
  const failed = []
  let anyOk = rows.length > 0
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i]
    const pageNo = pendingPages.indexOf(page) + 1
    let out = null, lastErr = ''
    for (let attempt = 1; attempt <= 3 && !out; attempt++) {
      prog(Math.round((i / pages.length) * 100),
        `IA lendo página ${pageNo} de ${pendingPages.length}${attempt > 1 ? ` (tentativa ${attempt} de 3)` : ''}...`)
      try {
        const image = await shrinkImage(page.image, 1800)
        const r = await fetch('/api/extract-flyer', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ image, mimeType: 'image/jpeg' }),
        })
        const data2 = await r.json().catch(() => ({}))
        if (r.ok) out = data2
        else if (data2.code === 'ai_not_configured') return false
        else lastErr = data2.error || `erro ${r.status}`
      } catch (e) { lastErr = 'sem resposta da rede' }
      if (!out && attempt < 3) await new Promise((res) => setTimeout(res, attempt * 4000))
    }
    if (!out) { failed.push(page.id); continue }
    anyOk = true
    marketGuess = marketGuess || out.marketName || ''
    addressGuess = addressGuess || out.address || ''
    validFrom = validFrom || normalizeValidity(out.validFrom, todayISO())
    validGuess = validGuess || normalizeValidity(out.validUntil, todayISO())
    for (const o of out.offers || []) {
      const crop = await cropBox(page.image, o.box)
      rows.push({ ...normalizeOffer(o), crop, box: normalizeBox(o.box), boxInvalid: !!o.boxInvalid || !normalizeBox(o.box), pageId: page.id, validUntil: '' })
    }
    review = { rows: [...rows], marketGuess, addressGuess, validGuess, validFrom, source: 'folheto', failedPages: failed }
    const el = $('#review-out'); if (el) el.innerHTML = reviewHTML(); bindReview()
  }
  review = { rows, marketGuess, addressGuess, validGuess, validFrom, source: 'folheto', failedPages: failed }
  if (!anyOk) return false
  prog(100, failed.length ? `Leitura parcial: faltou ${failed.length} página(s)` : 'Leitura com IA concluída')
  if (failed.length) {
    toast(`A IA não conseguiu ler ${failed.length} página(s) agora. As ofertas lidas estão na revisão — toque em "Ler as páginas que faltam" para tentar de novo sem perder nada.`,
      { title: '⚠️ Leitura parcial', duration: 15000 })
  } else showExtractionSummary(rows, '🤖 IA leu o folheto')
  return true
}

async function readFlyer() {
  if (!pendingPages.length || ocrBusy) return
  ocrBusy = true; render(); showLoading('Lendo o folheto...')
  const prog = (pct, label) => {
    const el = $('#ocr-progress')
    if (el) el.innerHTML = `<div class="progress"><div style="width:${pct}%"></div></div>
      <p class="small muted">${esc(label)} (${pct}%)</p>`
  }
  try {
    prog(2, 'Lendo o folheto...')
    if (await readFlyerAI(prog)) return
    toast('A leitura inteligente ainda não está ativada — usando a leitura local deste aparelho.')
    await readFlyerOcr(prog)
  } catch (e) {
    console.error(e)
    toast('A leitura inteligente não respondeu agora — usando a leitura local deste aparelho.')
    try { await readFlyerOcr(prog) } catch { toast('A leitura falhou. Tente foto mais nítida ou cadastro manual.') }
  } finally {
    ocrBusy = false; hideLoading(); render()
  }
}
async function readFlyerOcr(prog) {
  let worker = null
  try {
    prog(2, 'Preparando a leitura neste aparelho...')
    const Tesseract = (await import('tesseract.js')).default
    worker = await Tesseract.createWorker('por')
    const rows = []
    const seen = new Map()
    let fullText = ''
    const addRows = async (parsed, page, scale, imgW, imgH) => {
      for (const o of parsed) {
        const key = `${norm(o.product)}|${o.qty}|${o.unit}|${o.price}`
        const prev = seen.get(key)
        if (prev) continue
        // versão com preço substitui a sinalizada sem preço do mesmo produto
        const flagKey = `${norm(o.product)}|${o.qty}|${o.unit}|0`
        if (o.price > 0 && seen.has(flagKey)) {
          const idx = rows.indexOf(seen.get(flagKey))
          if (idx >= 0) rows.splice(idx, 1)
          seen.delete(flagKey)
        }
        let crop = '', box = null
        if (o.bbox) {
          const b = { x0: o.bbox.x0 / scale, y0: o.bbox.y0 / scale,
                      x1: o.bbox.x1 / scale, y1: o.bbox.y1 / scale }
          crop = await cropAround(page.image, b)
          box = { x: Math.max(0, (b.x0 / imgW) * 100), y: Math.max(0, (b.y0 / imgH) * 100),
                  w: Math.min(100, ((b.x1 - b.x0) / imgW) * 100),
                  h: Math.min(100, ((b.y1 - b.y0) / imgH) * 100) }
        }
        const row = { ...o, crop, box, pageId: page.id, validUntil: '' }
        delete row.bbox
        seen.set(key, row); rows.push(row)
      }
    }
    // Dois modos complementares sobre a imagem pré-processada: cinza com
    // contraste (lê preço branco sobre fundo colorido) + binarizada
    // adaptativa (texto escuro sobre fundo claro/foto). O parser espacial
    // ancora cada preço ao produto acima dele na mesma coluna da grade.
    const passes = [
      { mode: 'gray', psm: '6', label: 'procurando ofertas na grade' },
      { mode: 'threshold', psm: '6', label: 'relendo os blocos de texto' },
    ]
    for (let i = 0; i < pendingPages.length; i++) {
      const page = pendingPages[i]
      const orig = await loadImg(page.image)
      for (let pi = 0; pi < passes.length; pi++) {
        const pass = passes[pi]
        const base = ((i + pi / passes.length) / pendingPages.length) * 100
        prog(Math.round(base), `Página ${i + 1} de ${pendingPages.length}: ${pass.label}...`)
        const prep = await preprocessForOcr(page.image, pass.mode)
        await worker.setParameters({ tessedit_pageseg_mode: pass.psm })
        const { data } = await worker.recognize(prep.image)
        fullText += '\n' + (data.text || '')
        const spatial = parseFlyerWords(data.words, prep.width)
        const lines = (data.words && data.words.length)
          ? wordsToLines(data.words, prep.width)
          : (data.text || '').split('\n').map((text) => ({ text, bbox: null }))
        const linear = parseFlyerLines(lines)
        // Grade bem lida pelo espacial: o linear só entraria com duplicata
        // embaralhada das colunas; usa-o quando o espacial lê pouco (lista).
        const parsed = spatial.length >= 3
          ? [...spatial, ...linear.filter((o) => !o.price)]
          : [...spatial, ...linear]
        await addRows(parsed, page, prep.scale, orig.width, orig.height)
        const guess = guessMarketAndValidity(fullText)
        review = { rows: [...rows], ...guess, source: 'folheto' }
        const out = $('#review-out'); if (out) out.innerHTML = reviewHTML(); bindReview()
      }
    }
    prog(100, 'Leitura concluída')
    showExtractionSummary(rows, 'Leitura neste aparelho concluída')
  } catch (e) {
    console.error(e)
    toast('A leitura local falhou neste aparelho. Tente foto mais nítida ou cadastro manual.')
  } finally {
    if (worker) { try { await worker.terminate() } catch { /* ok */ } }
  }
}

// Totalizador da leitura do folheto: o que importa é o VALOR (e o valor
// anterior/desconto quando o folheto mostra); recorte de imagem é bônus.
function reviewStats(rows) {
  const list = rows || []
  return {
    total: list.length,
    priced: list.filter((r) => Number(r.price) > 0).length,
    noPrice: list.filter((r) => !(Number(r.price) > 0)).length,
    withOld: list.filter((r) => Number(r.oldPrice) > Number(r.price) && Number(r.price) > 0).length,
    withCrop: list.filter((r) => r.crop).length,
    noCrop: list.filter((r) => !r.crop).length,
    invalidBox: list.filter((r) => r.boxInvalid).length,
  }
}
function reviewStatsHTML(rows) {
  const st = reviewStats(rows)
  const item = (num, lbl, warn = false) => `<div class="extract-stat ${warn && num ? 'warn' : ''}"><b>${num}</b><span>${lbl}</span></div>`
  return `<div class="extract-stats" aria-label="Totalizador da leitura">
    ${item(st.total, 'ofertas encontradas')}
    ${item(st.priced, 'com preço ✓')}
    ${item(st.withOld, 'com preço antigo + desconto')}
    ${item(st.withCrop, 'com recorte de imagem')}
    ${item(st.noCrop, 'sem imagem (ok, vale o preço)')}
    ${item(st.noPrice, 'sem preço legível', true)}
    ${st.invalidBox ? item(st.invalidBox, 'caixa de recorte inválida ⚠', true) : ''}
  </div>
  ${st.noPrice ? `<p class="small" style="color:var(--red)">⚠ ${st.noPrice} linha(s) sem preço: preencha na revisão ou ela fica fora ao salvar — preço nunca é inventado.</p>` : ''}
  ${st.invalidBox ? `<p class="small" style="color:var(--red)">⚠ ${st.invalidBox} oferta(s) com caixa de recorte inválida: a IA não localizou a imagem no folheto; o preço vale, mas confira o recorte.</p>` : ''}`
}
function showExtractionSummary(rows, label = 'Leitura do folheto concluída') {
  const st = reviewStats(rows)
  toast(st.total
    ? `${st.total} oferta(s) encontrada(s) · ${st.priced} com preço · ${st.withOld} com preço antigo/desconto · ${st.withCrop} com recorte${st.noCrop ? ` · ${st.noCrop} sem imagem (sem problema, o importante é o valor)` : ''}${st.noPrice ? ` · ${st.noPrice} sem preço legível` : ''}. Revise abaixo antes de salvar.`
    : 'Nenhuma oferta encontrada. Confira a foto ou cadastre manualmente.',
  { title: label, duration: 15000 })
}
const reviewRowMeta = (row) => {
  const pct = discountPct(row)
  return `${pct >= 1 ? `de ${money(row.oldPrice)} por ${money(row.price)} · <b style="color:var(--green)">−${pct.toFixed(0)}% de desconto</b>` : (row.price > 0 ? `preço ${money(row.price)}` : 'sem preço legível — preencha ou fica fora')}
    · ${row.crop ? 'com recorte ✓' : (row.boxInvalid ? '<b style="color:var(--red)">⚠ caixa de recorte inválida</b>' : 'sem recorte de imagem (ok — o importante é o valor)')}`
}

function reviewHTML() {
  const r = review
  return `<div class="card" style="margin-top:14px">
    <h3 style="margin-top:0">Revisar antes de salvar</h3>
    <p class="small muted">Corrija produto, quantidade, unidade e preço. Linha sem preço fica sinalizada e não é salva até preencher — nada de preço inventado. Oferta sem recorte de imagem não tem problema: o importante é o valor (e o valor anterior, quando o folheto mostra, com o desconto calculado).</p>
    <div id="rev-stats">${reviewStatsHTML(r.rows)}</div>
    ${r.failedPages?.length ? `<div class="notice err">⚠️ ${r.failedPages.length} página(s) ainda não foram lidas pela IA. As ofertas abaixo são das páginas já lidas.
      <button class="btn small" id="rev-retry-pages" type="button">Ler as páginas que faltam</button></div>` : ''}
    <label>Mercado</label>
    <select id="rev-market">
      <option value="__new__">${r.marketGuess ? `Novo mercado lido do folheto: ${esc(r.marketGuess)}` : 'Novo mercado (informe o nome abaixo)'}</option>
      ${S.markets.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}
    </select>
    <label>Nome do mercado (se novo)</label>
    <input id="rev-market-name" value="${esc(r.marketGuess || '')}" placeholder="Ex.: Dalila Supermercados">
    <label>Endereço lido do folheto</label>
    <input id="rev-address" value="${esc(r.addressGuess || '')}" placeholder="Rua, número, bairro">
    <label>Validade das ofertas</label>
    <input id="rev-valid" type="date" value="${esc(r.validGuess || '')}">
    <div class="review-row small muted" style="margin-top:14px">
      <span>Produto (tipo, sem marca)</span><span>Marca</span><span>Qtd</span><span>Un.</span><span>Preço antigo</span><span>Preço atual</span><span></span></div>
    <div id="rev-rows">
    ${r.rows.map((row, i) => `<div class="review-row" data-row="${i}">
      <input data-f="product" value="${esc(row.product)}" placeholder="Produto">
      <input data-f="brand" value="${esc(row.brand || '')}" placeholder="Marca">
      <input data-f="qty" type="number" step="any" value="${row.qty}">
      <select data-f="unit">${['kg', 'g', 'L', 'ml', 'un'].map((u) =>
        `<option ${row.unit === u ? 'selected' : ''}>${u}</option>`).join('')}</select>
      <input data-f="oldPrice" type="number" step="0.01" value="${row.oldPrice || ''}" placeholder="de (opcional)">
      <input data-f="price" type="number" step="0.01" value="${row.price || ''}"
        placeholder="sem preço" style="${row.price ? '' : 'border-color:var(--red)'}">
      <button class="chip" data-rev-del="${i}">✕</button>
      <div class="small muted" style="grid-column:1/-1" data-rev-meta>${reviewRowMeta(row)}</div>
      ${row.crop ? `<img class="crop" style="grid-column:1/-1;height:70px" src="${row.crop}" alt="Recorte" data-zoom>` : ''}
    </div>`).join('')}
    </div>
    ${!r.rows.length ? '<p class="muted">Nenhuma oferta reconhecida. Você pode adicionar linhas manualmente abaixo.</p>' : ''}
    <button class="btn ghost small" id="rev-add-row">+ Adicionar linha</button>
    <button class="btn" id="rev-save">Salvar ofertas revisadas</button>
    <button class="btn ghost" id="rev-discard">Descartar leitura</button>
  </div>`
}
function collectReview() {
  const rows = []
  document.querySelectorAll('#rev-rows .review-row').forEach((el, i) => {
    const get = (f) => el.querySelector(`[data-f="${f}"]`)?.value ?? ''
    rows.push(normalizeOffer({ product: get('product').trim(), qty: Number(get('qty')) || 1,
      unit: get('unit'), price: Number(get('price')) || 0, oldPrice: Number(get('oldPrice')) || null,
      brand: get('brand').trim() || review.rows[i]?.brand || '' }))
    rows[rows.length - 1].crop = review.rows[i]?.crop || ''
    rows[rows.length - 1].box = review.rows[i]?.box || null
    rows[rows.length - 1].boxInvalid = !!review.rows[i]?.boxInvalid
    rows[rows.length - 1].pageId = review.rows[i]?.pageId || ''
  })
  return rows
}
function bindReview() {
  const saveBtn = $('#rev-save'); if (!saveBtn) return
  const refreshStats = () => {
    const rows = collectReview()
    const box = $('#rev-stats'); if (box) box.innerHTML = reviewStatsHTML(rows)
    document.querySelectorAll('#rev-rows .review-row').forEach((el, i) => {
      const meta = el.querySelector('[data-rev-meta]')
      if (meta && rows[i]) meta.innerHTML = reviewRowMeta(rows[i])
    })
  }
  document.querySelectorAll('#rev-rows input, #rev-rows select').forEach((el) => {
    el.addEventListener('input', refreshStats); el.addEventListener('change', refreshStats)
  })
  $('#rev-discard').onclick = () => { review = null; render() }
  const retryBtn = $('#rev-retry-pages')
  if (retryBtn) retryBtn.onclick = async () => {
    if (ocrBusy) return
    review.rows = collectReview()
    ocrBusy = true; retryBtn.disabled = true; retryBtn.textContent = 'Lendo as páginas que faltam...'
    const prog = (pct, label) => {
      const el = $('#ocr-progress')
      if (el) el.innerHTML = `<div class="progress"><div style="width:${pct}%"></div></div><p class="small muted">${esc(label)} (${pct}%)</p>`
    }
    try { await readFlyerAI(prog, review.failedPages) } catch { toast('A leitura falhou de novo. Tente em instantes.') }
    ocrBusy = false; render()
  }
  $('#rev-add-row').onclick = () => {
    review.rows = collectReview()
    review.rows.push({ product: '', qty: 1, unit: 'un', price: 0, oldPrice: null, crop: '', pageId: '' })
    render()
  }
  document.querySelectorAll('[data-rev-del]').forEach((b) => {
    b.onclick = () => { review.rows = collectReview(); review.rows.splice(Number(b.dataset.revDel), 1); render() }
  })
  saveBtn.onclick = () => {
    const rows = collectReview().filter((r) => r.product && r.price > 0)
    if (!rows.length) { toast('Preencha ao menos uma oferta com preço'); return }
    let marketId = $('#rev-market').value
    const address = $('#rev-address').value.trim()
    if (marketId === '__new__') {
      const name = $('#rev-market-name').value.trim()
      if (!name) { toast('Informe o nome do mercado'); return }
      const existing = S.markets.find((m) => norm(m.name) === norm(name))
      if (existing) { marketId = existing.id; if (address && !existing.address) existing.address = address }
      else {
        const m = { id: uid(), name, address, lat: null, lng: null }
        S.markets.push(m); marketId = m.id
      }
    } else if (address) {
      const m = S.markets.find((x) => x.id === marketId)
      if (m && !m.address) m.address = address
    }
    const validUntil = $('#rev-valid').value || ''
    let flyerId = ''
    const newOffers = rows.map((r) => ({ id: uid(), ...r, marketId, validUntil,
      createdAt: new Date().toISOString() }))
    if (review.source === 'folheto' && pendingPages.length) {
      flyerId = uid()
      S.flyers.unshift({ id: flyerId, marketId, title: pendingPages[0].name,
        validFrom: review.validFrom || todayISO(), validUntil, addressRead: address,
        pages: pendingPages.map((p) => ({ id: p.id, image: p.image, name: p.name,
          boxes: Object.fromEntries(newOffers
            .filter((o) => o.pageId === p.id && o.box).map((o) => [o.id, o.box])) })),
        createdAt: new Date().toISOString() })
    }
    for (const o of newOffers) S.offers.push({ ...o, flyerId })
    const skipped = collectReview().length - rows.length
    review = null; pendingPages = []
    const savedStats = reviewStats(rows)
    save(); toast(`${rows.length} oferta(s) salva(s) · ${savedStats.withOld} com desconto · ${savedStats.withCrop} com recorte${skipped ? ` · ${skipped} sem preço ficou de fora` : ''}`,
      { title: 'Folheto cadastrado ✓', duration: 10000 })
    go('ofertas')
  }
}


// ---------- visualizador de folheto (destaque + zoom + navegação) ----------
function offerBox(o) {
  if (o.box) return normalizeBox(o.box)
  const f = S.flyers.find((x) => x.id === o.flyerId)
  const page = f?.pages?.find((pg) => pg.id === o.pageId) || f?.pages?.[0]
  return normalizeBox(page?.boxes?.[o.id])
}
function openFlyerViewer(offerId) {
  const offer = S.offers.find((o) => o.id === offerId)
  const flyer = offer && S.flyers.find((f) => f.id === offer.flyerId)
  if (!offer || !flyer || !flyer.pages?.length) {
    if (offer?.crop) { // sem folheto associado: amplia só o recorte
      const m = document.createElement('div'); m.className = 'modal'
      m.innerHTML = `<img src="${offer.crop}" alt="Recorte da oferta">`
      m.onclick = () => m.remove(); document.body.appendChild(m)
    } else toast('Esta oferta não tem folheto associado.')
    return
  }
  let curFlyer = flyer
  let siblings = S.offers.filter((o) => o.flyerId === curFlyer.id)
  let idx = Math.max(0, siblings.findIndex((o) => o.id === offerId))
  // Navegação entre folhetos sem fechar o visualizador.
  const flyerList = [...S.flyers].filter((f) => f.pages?.length && S.offers.some((o) => o.flyerId === f.id))
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
  let flyerIdx = Math.max(0, flyerList.findIndex((f) => f.id === curFlyer.id))
  let scale = 1, tx = 0, ty = 0
  const modal = document.createElement('div')
  modal.className = 'viewer'
  modal.innerHTML = `
    <div class="viewer-bar">
      <button class="vbtn" data-v="close" aria-label="Voltar para as ofertas">← Ofertas</button>
      <div class="viewer-title"></div>
      <span class="viewer-zoom">
        <button class="vbtn" data-v="out" aria-label="Diminuir zoom">−</button>
        <button class="vbtn" data-v="reset" aria-label="Zoom normal">100%</button>
        <button class="vbtn" data-v="in" aria-label="Aumentar zoom">+</button>
      </span>
    </div>
    <div class="viewer-stage">
      <div class="viewer-canvas">
        <img class="viewer-img" alt="Folheto ${esc(marketName(flyer.marketId))}" draggable="false">
        <div class="viewer-highlight"></div>
      </div>
    </div>
    <div class="viewer-foot">
      <button class="vbtn" data-v="prev-flyer" title="Folheto anterior">‹‹ Folheto</button>
      <button class="vbtn" data-v="prev">‹ Anterior</button>
      <div class="viewer-offer"></div>
      <button class="vbtn" data-v="next">Próxima ›</button>
      <button class="vbtn" data-v="next-flyer" title="Próximo folheto">Folheto ››</button>
    </div>`
  document.body.appendChild(modal)
  const stage = modal.querySelector('.viewer-stage')
  const canvas = modal.querySelector('.viewer-canvas')
  const img = modal.querySelector('.viewer-img')
  const hl = modal.querySelector('.viewer-highlight')
  // Geometria: o canvas fica centrado no palco (left/top 50% + translate -50%)
  // e o transform escala em torno do centro. Logo, o centro da caixa da oferta
  // está deslocado do centro do palco por ((c% - 50%) * tamanho * escala);
  // tx/ty são o negativo desse deslocamento, com clamp para a imagem não
  // fugir do palco. (A conta antiga tratava a origem como canto superior
  // esquerdo e o zoom caía numa região aleatória.)
  const clampPan = () => {
    const r = stage.getBoundingClientRect()
    const maxX = Math.max(0, (canvas.offsetWidth * scale - r.width) / 2)
    const maxY = Math.max(0, (canvas.offsetHeight * scale - r.height) / 2)
    tx = Math.min(maxX, Math.max(-maxX, tx))
    ty = Math.min(maxY, Math.max(-maxY, ty))
  }
  const apply = () => { clampPan(); canvas.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})` }
  const fitCanvas = () => {
    if (!img.naturalWidth) return false
    const r = stage.getBoundingClientRect()
    const aspect = img.naturalHeight / img.naturalWidth
    const w = Math.min(r.width * 0.98, (r.height * 0.98) / aspect, 920)
    canvas.style.width = Math.max(120, w) + 'px'
    return true
  }
  const focusBox = (box) => {
    if (!box || !fitCanvas()) return
    const r = stage.getBoundingClientRect()
    const W = canvas.offsetWidth, H = canvas.offsetHeight
    const boxW = Math.max(8, (box.w / 100) * W), boxH = Math.max(8, (box.h / 100) * H)
    scale = Math.min(3.4, Math.max(1.15, Math.min((r.width * 0.86) / boxW, (r.height * 0.86) / boxH)))
    tx = -(((box.x + box.w / 2) / 100) - 0.5) * W * scale
    ty = -(((box.y + box.h / 2) / 100) - 0.5) * H * scale
  }
  const renderViewer = (fit = false) => {
    const o = siblings[idx]
    const page = curFlyer.pages.find((pg) => pg.id === o.pageId) || curFlyer.pages[0]
    const pageChanged = img.dataset.pageId !== page.id
    if (pageChanged) { img.dataset.pageId = page.id; img.src = page.image }
    const box = offerBox(o)
    if (box) {
      hl.style.display = 'block'
      hl.style.left = box.x + '%'; hl.style.top = box.y + '%'
      hl.style.width = box.w + '%'; hl.style.height = box.h + '%'
    } else hl.style.display = 'none'
    modal.querySelector('.viewer-title').textContent =
      `${marketName(curFlyer.marketId)} · folheto ${flyerIdx + 1} de ${flyerList.length} · oferta ${idx + 1} de ${siblings.length}`
    modal.querySelector('.viewer-offer').innerHTML =
      `<b>${esc(o.product)}</b> ${o.qty}${esc(o.unit)}${o.brand ? ' · ' + esc(o.brand) : ''} — ${oldPriceHTML(o)}<b class="price">${money(o.price)}</b> ${discountBadge(o)}`
    if (fit) {
      if (img.complete && img.naturalWidth) { if (box) focusBox(box); else { fitCanvas(); scale = 1; tx = 0; ty = 0 } }
      else img.onload = () => renderViewer(true)
    }
    apply()
  }
  const onResize = () => { if (modal.isConnected) renderViewer(true) }
  const close = () => { modal.remove(); document.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize) }
  const step = (d) => { idx = (idx + d + siblings.length) % siblings.length; renderViewer(true) }
  const stepFlyer = (d) => {
    if (flyerList.length < 2) { toast('Só há um folheto com ofertas para navegar.'); return }
    flyerIdx = (flyerIdx + d + flyerList.length) % flyerList.length
    curFlyer = flyerList[flyerIdx]
    siblings = S.offers.filter((o) => o.flyerId === curFlyer.id)
    idx = 0
    img.dataset.pageId = ''
    renderViewer(true)
  }
  const onKey = (e) => {
    if (e.key === 'Escape') close()
    if (e.key === 'ArrowRight') step(1)
    if (e.key === 'ArrowLeft') step(-1)
  }
  document.addEventListener('keydown', onKey)
  modal.querySelectorAll('[data-v]').forEach((b) => {
    b.onclick = () => {
      const v = b.dataset.v
      if (v === 'close') close()
      else if (v === 'prev') step(-1)
      else if (v === 'next') step(1)
      else if (v === 'prev-flyer') stepFlyer(-1)
      else if (v === 'next-flyer') stepFlyer(1)
      else if (v === 'in') { scale = Math.min(5, scale * 1.3); apply() }
      else if (v === 'out') { scale = Math.max(0.6, scale / 1.3); apply() }
      else if (v === 'reset') { scale = 1; tx = 0; ty = 0; apply() }
    }
  })
  // arrastar para navegar + pinça para zoom
  const pointers = new Map()
  let lastDist = 0
  stage.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    stage.setPointerCapture(e.pointerId)
  })
  stage.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return
    const prev = pointers.get(e.pointerId)
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.size === 1) { tx += e.clientX - prev.x; ty += e.clientY - prev.y; apply() }
    else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      if (lastDist) { scale = Math.min(5, Math.max(0.6, scale * (dist / lastDist))); apply() }
      lastDist = dist
    }
  })
  const endPointer = (e) => { pointers.delete(e.pointerId); lastDist = 0 }
  stage.addEventListener('pointerup', endPointer)
  stage.addEventListener('pointercancel', endPointer)
  stage.addEventListener('wheel', (e) => {
    e.preventDefault()
    scale = Math.min(5, Math.max(0.6, scale * (e.deltaY < 0 ? 1.12 : 0.9))); apply()
  }, { passive: false })
  window.addEventListener('resize', onResize)
  renderViewer(true)
}


// ---------- detalhe: histórico de preço do produto + quantidade ----------
function historyChart(records) {
  if (!records.length) return '<p class="muted">Sem registros ainda.</p>'
  const W = 720, H = 240, pad = { l: 58, r: 16, t: 18, b: 34 }
  const times = records.map((h) => Date.parse(dateOnly(h.recordedAt) + 'T12:00:00Z'))
  const prices = records.map((h) => Number(h.price))
  let minP = Math.min(...prices), maxP = Math.max(...prices)
  if (minP === maxP) { minP *= 0.92; maxP *= 1.08 }
  const span = maxP - minP; minP -= span * 0.08; maxP += span * 0.08
  const minT = Math.min(...times), maxT = Math.max(...times)
  const x = (t) => pad.l + (maxT === minT ? 0.5 : (t - minT) / (maxT - minT)) * (W - pad.l - pad.r)
  const y = (v) => pad.t + (1 - (v - minP) / (maxP - minP)) * (H - pad.t - pad.b)
  const colors = ['#ffd21f', '#3ddc84', '#7cc7ff', '#ff7a1a', '#ff8fab', '#c39bff', '#4dd0e1']
  const byMarket = new Map()
  records.forEach((h, i) => {
    const k = h.marketName || marketName(h.marketId) || 'Mercado'
    if (!byMarket.has(k)) byMarket.set(k, [])
    byMarket.get(k).push({ h, t: times[i] })
  })
  const grid = [0, 0.5, 1].map((f) => { const v = minP + (maxP - minP) * f; return `
    <line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="#2c2c2c"/>
    <text x="${pad.l - 8}" y="${y(v) + 4}" text-anchor="end" fill="#b8b8ae" font-size="12">${money(v)}</text>` }).join('')
  const series = [...byMarket.entries()].map(([name, pts], i) => {
    const c = colors[i % colors.length]
    const sorted = pts.sort((a, b) => a.t - b.t)
    return `${sorted.length > 1 ? `<polyline fill="none" stroke="${c}" stroke-width="2.5"
      points="${sorted.map(({ h, t }) => `${x(t)},${y(h.price)}`).join(' ')}"/>` : ''}
      ${sorted.map(({ h, t }) => `<circle cx="${x(t)}" cy="${y(h.price)}" r="4.5" fill="${c}">
        <title>${esc(name)} · ${fmtDate(h.recordedAt)} · ${money(h.price)}</title></circle>`).join('')}`
  }).join('')
  const legend = [...byMarket.keys()].map((name, i) =>
    `<span class="chip"><span class="legend-dot" style="background:${colors[i % colors.length]}"></span>${esc(name)}</span>`).join('')
  return `<div class="history-chart"><svg viewBox="0 0 ${W} ${H}" role="img"
      aria-label="Gráfico do histórico de preço">${grid}${series}
      <text x="${pad.l}" y="${H - 8}" fill="#b8b8ae" font-size="12">${fmtDate(records[0].recordedAt)}</text>
      <text x="${W - pad.r}" y="${H - 8}" text-anchor="end" fill="#b8b8ae" font-size="12">${fmtDate(records[records.length - 1].recordedAt)}</text>
    </svg><div>${legend}</div></div>`
}
function openPriceHistory(offerId) {
  const o = S.offers.find((x) => x.id === offerId)
  if (!o) return
  const v = priceVerdict(o)
  const records = v.all
  const prices = records.map((h) => Number(h.price)).filter((n) => n > 0)
  const minRec = records.length ? [...records].sort((a, b) => a.price - b.price)[0] : null
  const avg = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : 0
  const modal = document.createElement('div')
  modal.className = 'history-modal'
  modal.innerHTML = `<div class="history-panel" role="dialog" aria-label="Histórico de preço">
    <div class="row"><h2 style="margin:0">${esc(o.product)} ${o.qty}${esc(o.unit)}</h2>
      <button class="vbtn narrow" data-close-history>← Voltar</button></div>
    <p class="muted">Histórico do mesmo produto + quantidade, qualquer marca. Atual: ${oldPriceHTML(o)}
      <b class="price">${money(o.price)}</b> ${discountBadge(o)} no ${esc(marketName(o.marketId))}.</p>
    <div class="notice ${v.cls === 'ok' ? 'ok' : v.cls === 'exp' ? 'err' : ''}">
      <b>${esc(v.label)}</b> — ${esc(v.text)}<br><span class="small">${esc(v.evidence)}</span></div>
    <div class="grid cards">
      <div class="card"><div class="lbl">Registros</div><div class="num">${records.length}</div>
        <div class="lbl">${new Set(records.map((h) => h.marketId || h.marketName)).size} mercado(s)</div></div>
      <div class="card"><div class="lbl">Menor preço já visto</div><div class="num" style="font-size:1.45rem">${minRec ? money(minRec.price) : '—'}</div>
        <div class="lbl">${minRec ? `${fmtDate(minRec.recordedAt)} · ${esc(minRec.marketName || marketName(minRec.marketId))}` : ''}</div></div>
      <div class="card"><div class="lbl">Preço médio</div><div class="num" style="font-size:1.45rem">${prices.length ? money(avg) : '—'}</div>
        <div class="lbl">de todos os registros</div></div>
      <div class="card"><div class="lbl">Mediana</div><div class="num" style="font-size:1.45rem">${prices.length ? money(medianOf(prices)) : '—'}</div>
        <div class="lbl">preço típico histórico</div></div>
    </div>
    <h3>Evolução do preço por mercado</h3>
    ${historyChart(records)}
    <h3>Registros</h3>
    <div style="overflow-x:auto"><table>
      <tr><th>Data</th><th>Mercado</th><th>Marca</th><th>Preço antigo</th><th>Preço</th><th>Desconto</th><th>Validade</th></tr>
      ${[...records].reverse().map((h) => `<tr>
        <td>${fmtDate(h.recordedAt)}</td><td><b>${esc(h.marketName || marketName(h.marketId))}</b></td>
        <td>${esc(h.brand || '—')}</td><td>${h.oldPrice ? money(h.oldPrice) : '—'}</td>
        <td class="price" style="font-size:1rem">${money(h.price)}</td>
        <td>${discountPct(h) >= 1 ? `<span class="badge discount">−${discountPct(h).toFixed(0)}%</span>` : '—'}</td>
        <td>${fmtDate(h.validUntil)}</td></tr>`).join('')}
    </table></div>
    <p class="small muted">O histórico fica guardado mesmo depois que a oferta vence — é ele que mostra se uma promoção futura é de verdade.</p>
  </div>`
  document.body.appendChild(modal)
  const close = () => { modal.remove(); document.removeEventListener('keydown', onKey) }
  const onKey = (e) => { if (e.key === 'Escape') close() }
  document.addEventListener('keydown', onKey)
  modal.querySelector('[data-close-history]').onclick = close
  modal.onclick = (e) => { if (e.target === modal) close() }
}

// ---------- Supabase (Auth + dados compartilhados) ----------
const SUPA_URL = import.meta.env.VITE_SUPABASE_URL || ''
const SUPA_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || ''
const supaConfigured = Boolean(SUPA_URL && SUPA_KEY)
const googleAuthEnabled = import.meta.env.VITE_GOOGLE_AUTH_ENABLED === 'true'
let sb = null, currentUser = null, currentRole = null, supaError = '', authReady = false
// PWA instalável + push + avisos (permissão só ao tocar em ativar).
const pwa = createPwa({ getSb: () => sb, getUser: () => currentUser, toast, render: () => render(), esc })
// Dispara o motor de avisos no servidor (dedupe lá evita spam).
async function triggerNotify(scope) {
  if (!sb || !currentUser) return
  try {
    const { data } = await sb.auth.getSession()
    const token = data.session?.access_token
    if (!token) return
    await fetch('/api/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ scope }),
    })
  } catch (e) { console.warn('notify falhou', e) }
}
const isAdmin = () => supaConfigured && currentRole === 'admin'
const isLogged = () => Boolean(currentUser)
function requireAdmin() {
  if (isAdmin()) return true
  toast('Esta área é só do administrador do PriceLens.AI.')
  return false
}
function requireLogin() {
  if (isLogged()) return true
  toast('Entre na sua conta para montar sua lista de compras.')
  go('conta')
  return false
}
async function initSupabase() {
  if (!supaConfigured) return
  try {
    const { createClient } = await import('@supabase/supabase-js')
    sb = createClient(SUPA_URL, SUPA_KEY)
    const { data } = await sb.auth.getSession()
    currentUser = data.session?.user || null
    sb.auth.onAuthStateChange(async (_e, session) => {
      currentUser = session?.user || null
      await loadProfile(); await loadRemote(); await pwa.refresh(); render(); loadAdminCounts()
    })
    await loadProfile()
    authReady = true
    await loadRemote()
    loadAdminCounts()
  } catch (e) {
    console.error(e); supaError = 'Não consegui atualizar os preços agora. Mostrando o que já estava carregado.'
  }
}
async function loadProfile() {
  if (!currentUser) currentRole = null
  if (!sb || !currentUser) return
  const { data } = await sb.from('profiles').select('role').eq('id', currentUser.id).maybeSingle()
  currentRole = data?.role || 'viewer'
}
const offerToRow = (o) => ({ id: o.id, product: o.product, brand: o.brand || '', qty: o.qty, unit: o.unit,
  price: o.price, old_price: o.oldPrice || null, product_key: groupKey(o),
  market_id: o.marketId, valid_until: o.validUntil || null, flyer_id: o.flyerId || null,
  page_id: o.pageId || null, crop_url: o.crop || null, created_at: o.createdAt || new Date().toISOString() })
const rowToOffer = (r) => ({ id: r.id, product: r.product, brand: r.brand || '', qty: Number(r.qty), unit: r.unit,
  price: Number(r.price), oldPrice: r.old_price ? Number(r.old_price) : null,
  marketId: r.market_id, validUntil: r.valid_until || '', flyerId: r.flyer_id || '',
  pageId: r.page_id || '', crop: r.crop_url || '', createdAt: r.created_at })
const rowToHistory = (r) => ({ id: r.id, offerId: r.offer_id || '', productKey: r.product_key,
  product: r.product, brand: r.brand || '', qty: Number(r.qty), unit: r.unit,
  marketId: r.market_id || '', marketName: r.market_name || '', price: Number(r.price),
  oldPrice: r.old_price ? Number(r.old_price) : null, validFrom: r.valid_from || '',
  validUntil: r.valid_until || '', flyerId: r.flyer_id || '', recordedAt: r.recorded_at })
async function loadPriceHistory() {
  if (!sb) return
  const { data, error } = await sb.from('price_history').select('*')
    .order('recorded_at', { ascending: true }).limit(5000)
  if (!error && data) { S.priceHistory = data.map(rowToHistory); save() }
}
async function loadRemote() {
  if (!sb) return
  try {
    const [mk, of, fl] = await Promise.all([
      sb.from('markets').select('*'), sb.from('offers').select('*'),
      sb.from('flyers').select('*').order('created_at', { ascending: false })])
    if (mk.error) throw mk.error
    if (of.error) throw of.error
    if (fl.error) throw fl.error
    S.markets = (mk.data || []).map((m) => ({ id: m.id, name: m.name, address: m.address || '',
      lat: m.lat, lng: m.lng }))
    S.offers = (of.data || []).map(rowToOffer)
    S.flyers = (fl.data || []).map((f) => ({ id: f.id, marketId: f.market_id, title: f.title || '',
      validFrom: f.valid_from || '', validUntil: f.valid_until || '', addressRead: f.address_read || '',
      pages: f.pages || [], createdAt: f.created_at }))
    if (currentUser) {
      const [li, wi] = await Promise.all([
        sb.from('list_items').select('*'), sb.from('wishes').select('*')])
      if (!li.error) S.list = (li.data || []).map((i) => ({ id: i.id, offerId: i.offer_id, amount: i.amount }))
      if (!wi.error) S.wishes = (wi.data || []).map((w) => ({ id: w.id, term: w.term, qty: w.qty,
        unit: w.unit, maxPrice: w.max_price, note: w.note || '' }))
    }
    await loadPriceHistory()
    sanitizeStateDates()
    supaError = ''
    save()
  } catch (e) {
    console.error(e); supaError = 'Não consegui atualizar os preços agora. Mostrando o que já estava carregado.'
  }
}
async function uploadImage(dataUrl, path) {
  if (!sb || !dataUrl?.startsWith('data:')) return dataUrl || ''
  try {
    const blob = await (await fetch(dataUrl)).blob()
    const { error } = await sb.storage.from('flyers').upload(path, blob,
      { contentType: blob.type || 'image/jpeg', upsert: true })
    if (error) throw error
    return sb.storage.from('flyers').getPublicUrl(path).data.publicUrl
  } catch (e) { console.warn('upload falhou, mantendo base64', e); return dataUrl }
}
async function syncPublic() {
  save()
  if (!sb || currentRole !== 'admin') return true
  try {
    const jobs = []
    for (const f of S.flyers) for (const p of f.pages || [])
      if (p.image?.startsWith('data:')) jobs.push(async () => { p.image = await uploadImage(p.image, `pages/${f.id}-${p.id}.jpg`) })
    for (const o of S.offers) if (o.crop?.startsWith('data:'))
      jobs.push(async () => { o.crop = await uploadImage(o.crop, `crops/${o.id}.jpg`) })
    for (let i = 0; i < jobs.length; i += 6) await Promise.all(jobs.slice(i, i + 6).map((j) => j()))
    const up = async (table, rows) => {
      if (rows.length) { const { error } = await sb.from(table).upsert(rows); if (error) throw error }
      const { data } = await sb.from(table).select('id')
      const keep = new Set(rows.map((r) => r.id))
      const gone = (data || []).map((r) => r.id).filter((id) => !keep.has(id))
      if (gone.length) await sb.from(table).delete().in('id', gone)
    }
    await up('markets', S.markets.map((m) => ({ id: m.id, name: m.name, address: m.address || '',
      lat: m.lat ?? null, lng: m.lng ?? null })))
    await up('flyers', S.flyers.map((f) => ({ id: f.id, market_id: f.marketId, title: f.title || '',
      valid_from: f.validFrom || null, valid_until: f.validUntil || null,
      address_read: f.addressRead || '', pages: f.pages || [],
      created_at: f.createdAt || new Date().toISOString() })))
    await up('offers', S.offers.map(offerToRow))
    await loadPriceHistory()
    save()
    triggerNotify('all') // desejo atingido / folheto novo (dedupe no servidor)
    return true
  } catch (e) {
    console.error(e); toast('Não consegui salvar agora. Tente de novo em instantes.')
    return false
  }
}
async function syncMine() {
  save()
  if (!sb || !currentUser) return
  try {
    const up = async (table, rows) => {
      if (rows.length) { const { error } = await sb.from(table).upsert(rows); if (error) throw error }
      const { data } = await sb.from(table).select('id')
      const keep = new Set(rows.map((r) => r.id))
      const gone = (data || []).map((r) => r.id).filter((id) => !keep.has(id))
      if (gone.length) await sb.from(table).delete().in('id', gone)
    }
    await up('list_items', S.list.map((i) => ({ id: i.id, user_id: currentUser.id,
      offer_id: i.offerId, amount: i.amount })))
    await up('wishes', S.wishes.map((w) => ({ id: w.id, user_id: currentUser.id, term: w.term,
      qty: w.qty ?? null, unit: w.unit || null, max_price: w.maxPrice ?? null, note: w.note || '' })))
  } catch (e) { console.error(e); toast('Não consegui sincronizar sua lista agora. Ela fica salva neste aparelho.') }
}
function authBanner() {
  if (!supaConfigured) return `<div class="notice">⚠️ O serviço está temporariamente indisponível. Tente novamente em instantes.</div>`
  if (supaError) return `<div class="notice err">${esc(supaError)}</div>`
  return ''
}
function friendlyAuthError(error) {
  const m = String(error?.message || '').toLowerCase()
  if (m.includes('invalid login credentials')) return 'E-mail ou senha incorretos. Confira e tente de novo.'
  if (m.includes('email not confirmed')) return 'Confirme seu e-mail pelo link que enviamos e depois entre.'
  if (m.includes('user already registered')) return 'Este e-mail já tem conta. Toque em Entrar ou recupere a senha.'
  if (m.includes('password')) return 'A senha precisa ter pelo menos 8 caracteres.'
  if (m.includes('rate limit') || m.includes('too many')) return 'Muitas tentativas seguidas. Espere um minutinho e tente de novo.'
  if (m.includes('provider is not enabled')) return 'O login com Google está indisponível no momento. Use e-mail e senha.'
  return 'Algo não deu certo agora. Tente novamente em instantes.'
}
// ---------- sugestões recebidas (admin) ----------
// Decisão do Jackson: sugestões ficam só no painel do sistema, sem e-mail.
// Por isso o contador de novas aparece em destaque para o admin não perder.
let suggestionsState = { status: 'idle', items: [], newCount: 0 }
const newSuggestionsBadge = () => (isAdmin() && suggestionsState.newCount > 0
  ? `<span class="sug-count" title="${suggestionsState.newCount} sugestão(ões) nova(s) aguardando leitura">${suggestionsState.newCount}</span>` : '')
async function loadSuggestionCount() {
  if (!sb || !isAdmin()) { suggestionsState.newCount = 0; return }
  const { count, error } = await sb.from('feature_suggestions')
    .select('id', { count: 'exact', head: true }).eq('status', 'nova')
  if (!error && typeof count === 'number' && count !== suggestionsState.newCount) {
    suggestionsState.newCount = count
    render()
  }
}
function adminSuggestionsHTML() {
  if (suggestionsState.status === 'loading') return '<p class="small muted">Carregando sugestões…</p>'
  if (suggestionsState.status === 'error') return '<p class="small muted">Não consegui carregar as sugestões agora.</p>'
  if (!suggestionsState.items.length) return '<p class="small muted">Nenhuma sugestão recebida ainda. Quando a comunidade enviar, aparece aqui.</p>'
  return suggestionsState.items.map((s) => `
    <div class="card" style="background:var(--panel2);margin-bottom:10px">
      <div class="row"><span><b>${esc(s.title)}</b> <span class="badge warn">${esc(s.category)}</span><br>
        <span class="small muted">${fmtDate(String(s.created_at || '').slice(0, 10))}${s.name ? ' · ' + esc(s.name) : ''}${s.email ? ' · ' + esc(s.email) : ''}</span></span>
        <span class="narrow"><select data-suggestion-status="${s.id}" aria-label="Status da sugestão">
          ${Object.entries(SUGGESTION_STATUS).map(([v, label]) =>
            `<option value="${v}" ${v === s.status ? 'selected' : ''}>${label}</option>`).join('')}
        </select></span></div>
      <p class="small" style="margin:.5em 0 0;white-space:pre-wrap">${esc(s.description)}</p>
    </div>`).join('')
}
async function loadSuggestions() {
  if (!sb || !isAdmin() || suggestionsState.status === 'loading') return
  suggestionsState = { ...suggestionsState, status: 'loading' }
  const { data, error } = await sb.from('feature_suggestions').select('*')
    .order('created_at', { ascending: false }).limit(100)
  suggestionsState = error
    ? { status: 'error', items: [], newCount: suggestionsState.newCount }
    : { status: 'ready', items: data || [],
        newCount: (data || []).filter((s) => s.status === 'nova').length }
  const box = $('#admin-suggestions')
  if (box) { box.innerHTML = adminSuggestionsHTML(); bindSuggestionAdmin() }
}
function bindSuggestionAdmin() {
  document.querySelectorAll('[data-suggestion-status]').forEach((sel) => {
    sel.onchange = async () => {
      if (!requireAdmin()) return
      const { error } = await sb.from('feature_suggestions')
        .update({ status: sel.value }).eq('id', sel.dataset.suggestionStatus)
      if (error) { console.error(error); toast('Não consegui atualizar o status'); loadSuggestions(); return }
      const item = suggestionsState.items.find((s) => s.id === sel.dataset.suggestionStatus)
      if (item) item.status = sel.value
      suggestionsState.newCount = suggestionsState.items.filter((s) => s.status === 'nova').length
      toast('Status da sugestão atualizado')
      render()
    }
  })
}

// ---------- ofertas reportadas (admin) ----------
// Fila de revisão dos alertas de divergência: só no painel, sem e-mail,
// igual às sugestões. O admin confere no folheto e marca o status.
let reportsState = { status: 'idle', items: [], newCount: 0 }
const newReportsBadge = () => (isAdmin() && reportsState.newCount > 0
  ? `<span class="sug-count" title="${reportsState.newCount} oferta(s) reportada(s) aguardando revisão">${reportsState.newCount}</span>` : '')
const adminAlertsBadge = () => {
  const total = (isAdmin() ? suggestionsState.newCount + reportsState.newCount : 0)
  return total > 0 ? `<span class="sug-count" title="${suggestionsState.newCount} sugestão(ões) e ${reportsState.newCount} oferta(s) reportada(s) aguardando">${total}</span>` : ''
}
async function loadReportCount() {
  if (!sb || !isAdmin()) { reportsState.newCount = 0; return }
  const { count, error } = await sb.from('offer_reports')
    .select('id', { count: 'exact', head: true }).eq('status', 'nova')
  if (!error && typeof count === 'number' && count !== reportsState.newCount) {
    reportsState.newCount = count
    render()
  }
}
const loadAdminCounts = () => { loadSuggestionCount(); loadReportCount() }
function adminReportsHTML() {
  if (reportsState.status === 'loading') return '<p class="small muted">Carregando reportes…</p>'
  if (reportsState.status === 'error') return '<p class="small muted">Não consegui carregar os reportes agora.</p>'
  if (!reportsState.items.length) return '<p class="small muted">Nenhuma oferta reportada. Quando um usuário logado alertar uma divergência, aparece aqui para você conferir no folheto.</p>'
  return reportsState.items.map((r) => {
    const o = S.offers.find((x) => x.id === r.offer_id)
    return `
    <div class="card" style="background:var(--panel2);margin-bottom:10px">
      <div class="row"><span><b>${esc(r.product)}</b> ${r.qty}${esc(r.unit)}${r.brand ? ' · ' + esc(r.brand) : ''}
        <span class="badge warn">${esc(r.reason)}</span><br>
        <span class="small muted">${esc(r.market_name || '')} · reportado em ${fmtDate(String(r.created_at || '').slice(0, 10))}${r.user_name ? ' por ' + esc(r.user_name) : ''}${r.user_email ? ' · ' + esc(r.user_email) : ''}</span></span>
        <span class="narrow"><select data-report-status="${r.id}" aria-label="Status do reporte">
          ${Object.entries(REPORT_STATUS).map(([v, label]) =>
            `<option value="${v}" ${v === r.status ? 'selected' : ''}>${label}</option>`).join('')}
        </select></span></div>
      <p class="small" style="margin:.5em 0 0">No sistema: ${r.old_price ? 'de ' + money(Number(r.old_price)) + ' por ' : ''}<b>${money(Number(r.price))}</b>${r.correct_price ? ` · usuário viu: <b style="color:var(--green)">${money(Number(r.correct_price))}</b>` : ''}${o ? ` · preço atual no cadastro: <b>${money(o.price)}</b>` : ' · oferta não está mais no cadastro'}</p>
      ${r.details ? `<p class="small" style="margin:.4em 0 0;white-space:pre-wrap">“${esc(r.details)}”</p>` : ''}
      ${o?.crop ? `<img class="crop" style="margin-top:8px;height:90px" src="${o.crop}" alt="Recorte da oferta" data-zoom>` : ''}
      <div class="row" style="margin-top:8px">
        ${o ? `<button class="chip" data-view-offer="${o.id}">Ver no folheto</button>
        <button class="chip" data-edit-offer="${o.id}">Corrigir oferta</button>` : ''}
      </div>
    </div>` }).join('')
}
async function loadReports() {
  if (!sb || !isAdmin() || reportsState.status === 'loading' || reportsState.status === 'ready') return
  reportsState = { ...reportsState, status: 'loading' }
  const { data, error } = await sb.from('offer_reports').select('*')
    .order('created_at', { ascending: false }).limit(100)
  reportsState = error
    ? { status: 'error', items: [], newCount: reportsState.newCount }
    : { status: 'ready', items: data || [],
        newCount: (data || []).filter((r) => r.status === 'nova').length }
  const box = $('#admin-reports')
  if (box && view === 'conta') render()
}
function bindReportAdmin() {
  document.querySelectorAll('[data-report-status]').forEach((sel) => {
    sel.onchange = async () => {
      if (!requireAdmin()) return
      const { error } = await sb.from('offer_reports')
        .update({ status: sel.value }).eq('id', sel.dataset.reportStatus)
      if (error) { console.error(error); toast('Não consegui atualizar o status'); reportsState.status = 'idle'; loadReports(); return }
      const item = reportsState.items.find((r) => r.id === sel.dataset.reportStatus)
      if (item) item.status = sel.value
      reportsState.newCount = reportsState.items.filter((r) => r.status === 'nova').length
      toast('Status do reporte atualizado')
      render()
    }
  })
}

function vConta() {
  if (!supaConfigured) return `<h1>Minha conta</h1>${authBanner()}`
  if (currentUser) {
    const provider = currentUser.app_metadata?.provider === 'google' ? 'Google' : 'E-mail e senha'
    const since = currentUser.created_at ? fmtDate(currentUser.created_at.slice(0, 10)) : ''
    return `<h1>Minha conta</h1>
    <div class="card account-card">
      <div class="profile-head">${userAvatar('avatar big')}<div>
        <b style="font-size:1.15rem">${esc(userName())}</b>
        <small>${esc(currentUser.email || '')}</small>
        <small>${currentRole === 'admin' ? 'Administrador' : 'Usuário'} · entrou com ${provider}${since ? ` · desde ${since}` : ''}</small>
      </div></div>
      <p class="small muted">${currentRole === 'admin'
        ? 'Você administra o PriceLens.AI: cadastra, edita e exclui mercados, folhetos e ofertas, e tudo aparece para todo mundo.'
        : 'Você pode ver todas as ofertas e montar sua lista de compras e desejos. Mercados, folhetos e ofertas são administrados pelo PriceLens.AI.'}</p>
      <div class="grid cards">
        <div class="card"><div class="lbl">Itens na sua lista</div><div class="num">${S.list.length}</div>
          <button class="linkbtn" data-go="lista">Abrir lista ›</button></div>
        <div class="card"><div class="lbl">Desejos monitorados</div><div class="num">${S.wishes.length}</div>
          <button class="linkbtn" data-go="lista">Ver desejos ›</button></div>
      </div>
      <h3>Comunidade ${betaBadge()}</h3>
      <p class="small muted">O PriceLens.AI está em construção com a comunidade de São Gotardo e região.${referralCode() ? ` Seu código de indicação é <b>${esc(referralCode())}</b> e já vai no link ao indicar um amigo.` : ''}</p>
      ${communityActionsHTML()}
      ${currentRole === 'admin' ? `<h3>Estúdio Instagram</h3>
      <p class="small muted">Relatório do dia, arte do post (Feed/Story) com preços exatos, legenda e hashtags prontas para o @pricelens.ai.</p>
      <button class="btn narrow" data-go="estudio">${icon('instagram')} Abrir Estúdio Instagram</button>
      <h3>Ofertas reportadas${newReportsBadge()}</h3>
      <p class="small muted">Alertas de usuários logados sobre valores divergentes (a extração é feita por IA). Confira no folheto, corrija a oferta se for o caso e marque o status — nada é corrigido automaticamente.</p>
      ${reportsState.newCount > 0 ? `<div class="notice">Você tem <b>${reportsState.newCount} reporte(s) novo(s)</b> aguardando revisão.</div>` : ''}
      <div id="admin-reports">${adminReportsHTML()}</div>
      <h3>Sugestões recebidas${newSuggestionsBadge()}</h3>
      ${suggestionsState.newCount > 0 ? `<div class="notice">Você tem <b>${suggestionsState.newCount} sugestão(ões) nova(s)</b> aguardando leitura. Mude o status abaixo para marcar como lida/analisada.</div>` : ''}
      <div id="admin-suggestions">${adminSuggestionsHTML()}</div>` : ''}
      ${pwa.settingsHTML()}
      <h3>Configurações</h3>
      <p class="small muted">Em breve mais preferências aqui, como localização.</p>
      <button class="btn ghost sign-out-btn" style="max-width:320px">Sair</button>
    </div>`
  }
  return `<h1>Entrar no PriceLens.AI</h1>
  <div class="card auth-card">
    <button class="btn" id="google-login" style="background:#fff;color:#222">Entrar com Google</button>
    <p class="small muted" style="text-align:center">ou com seu e-mail e senha</p>
    <label>E-mail</label><input id="auth-email" type="email" autocomplete="email" placeholder="voce@email.com">
    <label>Senha</label><input id="auth-password" type="password" autocomplete="current-password" placeholder="Sua senha">
    <div id="auth-msg"></div>
    <button class="btn" id="email-login">Entrar</button>
    <button class="linkbtn" id="reset-password">Esqueci minha senha</button>
  </div>
  <div class="card auth-card" style="margin-top:14px">
    <h3 style="margin-top:0">Criar conta grátis</h3>
    <p class="small muted">Só e-mail e senha. Com a conta você monta sua lista de compras e monitora desejos.</p>
    <label>E-mail</label><input id="signup-email" type="email" autocomplete="email" placeholder="voce@email.com">
    <label>Senha</label><input id="signup-password" type="password" autocomplete="new-password" placeholder="Mínimo de 8 caracteres">
    <label>Confirmar senha</label><input id="signup-password2" type="password" autocomplete="new-password" placeholder="Repita a senha">
    <div id="signup-msg"></div>
    <button class="btn" id="email-signup">Criar minha conta</button>
    <p class="small muted">Enviamos um link de confirmação para o seu e-mail antes do primeiro acesso.</p>
  </div>
  <div class="card auth-card" style="margin-top:14px">
    <h3 style="margin-top:0">Comunidade ${betaBadge()}</h3>
    <p class="small muted">Sem conta você já pode sugerir uma funcionalidade, apoiar o projeto ou indicar para um amigo.</p>
    ${communityActionsHTML()}
  </div>`
}
function authMsg(text, ok = false, target = '#auth-msg') {
  const el = $(target)
  if (el) el.innerHTML = `<div class="notice ${ok ? 'ok' : 'err'}">${esc(text)}</div>`
}

// ---------- render + eventos ----------
const VIEWS = { inicio: vInicio, melhores: vMelhores, ofertas: vOfertas, folhetos: vFolhetos,
  mercados: vMercados, lista: vLista, ceia: vCeia, estudio: () => studio.viewHTML(), novo: vNovo, conta: vConta }
function render() {
  document.body.classList.toggle('readonly', !isAdmin())
  if ((view === 'novo' || view === 'estudio') && authReady && !isAdmin()) view = 'inicio'
  $('#app').innerHTML = `<div class="layout">${sidebar()}<main class="wrap">${header()}${authBanner()}
    ${(VIEWS[view] || vInicio)()}</main></div>${nav()}`
  bind()
  requestAnimationFrame(centerActiveNav)
}
function addToList(offerId) {
  if (supaConfigured && !requireLogin()) return
  const found = S.list.find((i) => i.offerId === offerId)
  if (found) found.amount++
  else S.list.push({ id: uid(), offerId, amount: 1 })
  syncMine(); toast('Adicionado à lista de compras')
  if (view === 'lista') render()
}
function bind() {
  document.querySelectorAll('[data-go]').forEach((b) => {
    b.onclick = (e) => { e.preventDefault(); ui.profileOpen = false; go(b.dataset.go) }
  })
  document.querySelectorAll('[data-community]').forEach((b) => {
    b.onclick = (e) => {
      e.preventDefault(); ui.profileOpen = false
      if (b.dataset.community === 'suggest') openSuggestModal()
      else if (b.dataset.community === 'support') openSupportModal()
      else if (b.dataset.community === 'share') openShareModal()
    }
  })
  const betaDismiss = $('#beta-dismiss')
  if (betaDismiss) betaDismiss.onclick = () => {
    try { localStorage.setItem('pricelens-beta-dismissed', '1') } catch { /* ok */ }
    $('#beta-card')?.remove()
  }
  if (view === 'conta') pwa.bind()
  if (view === 'conta' && isAdmin()) { bindSuggestionAdmin(); loadSuggestions(); bindReportAdmin(); if (reportsState.status === 'idle') loadReports() }
  if (view === 'estudio' && isAdmin()) studio.bind()
  document.querySelectorAll('[data-kpi]').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.kpi
      if (k === 'melhores' || k === 'maior-economia') go('melhores')
      else if (k === 'melhor-mercado') go('mercados')
      else if (k === 'vencendo') go('ofertas', { onlyValid: true, offersSort: 'validade' })
      else if (k === 'ofertas') go('ofertas', { onlyValid: true })
      else if (k === 'folhetos') go('folhetos')
    }
  })
  document.querySelectorAll('[data-kpi-cat]').forEach((b) => {
    b.onclick = () => go('melhores', { bestCat: b.dataset.kpiCat })
  })
  const pb = $('#profile-btn')
  if (pb) pb.onclick = (e) => { e.stopPropagation(); ui.profileOpen = !ui.profileOpen; render() }
  document.querySelectorAll('.sign-out-btn').forEach((b) => {
    b.onclick = async () => {
      ui.profileOpen = false
      if (sb) await sb.auth.signOut()
      currentUser = null; currentRole = null; S.list = []; S.wishes = []
      go('inicio'); toast('Você saiu. Até logo!')
    }
  })
  const gq = $('#global-q')
  if (gq) gq.oninput = () => { ui.q = gq.value; ui.offersQ = gq.value; if (view !== 'ofertas') { view = 'ofertas'; render(); const n = $('#offers-q'); n?.focus(); n?.setSelectionRange(n.value.length, n.value.length) } }
  document.querySelectorAll('[data-add-list]').forEach((b) => { b.onclick = () => addToList(b.dataset.addList) })
  document.querySelectorAll('[data-view-offer]').forEach((b) => {
    b.onclick = () => openFlyerViewer(b.dataset.viewOffer)
  })
  document.querySelectorAll('[data-history]').forEach((b) => {
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); openPriceHistory(b.dataset.history) }
  })
  document.querySelectorAll('[data-report-offer]').forEach((b) => {
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); openReportOfferModal(b.dataset.reportOffer) }
  })
  document.querySelectorAll('[data-report-login]').forEach((b) => {
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation()
      toast('Entre na sua conta para reportar uma oferta divergente.'); go('conta') }
  })
  document.querySelectorAll('[data-zoom]').forEach((img) => {
    img.onclick = () => {
      const m = document.createElement('div'); m.className = 'modal'
      m.innerHTML = `<img src="${img.src}" alt="Ampliado">`
      m.onclick = () => m.remove(); document.body.appendChild(m)
    }
  })
  document.querySelectorAll('[data-del-offer]').forEach((b) => {
    b.onclick = () => { if (!requireAdmin()) return
      if (!confirm('Excluir esta oferta?')) return
      S.offers = S.offers.filter((o) => o.id !== b.dataset.delOffer)
      S.list = S.list.filter((i) => i.offerId !== b.dataset.delOffer)
      syncPublic(); syncMine(); render(); toast('Oferta excluída') }
  })
  document.querySelectorAll('[data-edit-offer]').forEach((b) => {
    b.onclick = () => { if (!requireAdmin()) return
      const o = S.offers.find((x) => x.id === b.dataset.editOffer); if (!o) return
      ui.editingOfferId = o.id; go('novo', { newTab: 'manual' })
      $('#man-product').value = o.product; $('#man-brand').value = o.brand || ''
      $('#man-qty').value = o.qty; $('#man-unit').value = o.unit
      $('#man-price').value = o.price; const mop = $('#man-old-price'); if (mop) mop.value = o.oldPrice || ''
      $('#man-market').value = o.marketId
      $('#man-valid').value = o.validUntil || ''
      $('#man-save').textContent = 'Salvar alterações da oferta' }
  })
  // dashboard
  if (view === 'inicio') loadAiInsights()
  const clear = $('#clear-all')
  if (clear) clear.onclick = () => { if (!requireAdmin()) return
    if (!confirm('Apagar TODOS os dados (mercados, ofertas, folhetos, lista e desejos)?')) return
    S = emptyState(); pendingPages = []; review = null
    syncPublic(); syncMine(); render(); toast('Base limpa') }
  // melhores
  const bq = $('#best-q'); if (bq) bq.oninput = () => { ui.bestQ = bq.value; render(); const n = $('#best-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length) }
  const bc = $('#best-cat'); if (bc) bc.onchange = () => { ui.bestCat = bc.value; render() }
  const bs = $('#best-sort'); if (bs) bs.onchange = () => { ui.bestSort = bs.value; render() }
  const bm = $('#best-market'); if (bm) bm.onchange = () => { ui.bestMarket = bm.value; render() }
  const bn = $('#best-count'); if (bn) bn.onchange = () => { ui.bestCount = Number(bn.value); render() }
  // ofertas
  const oq = $('#offers-q'); if (oq) oq.oninput = () => { ui.offersQ = oq.value; render(); const n = $('#offers-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length) }
  const om = $('#offers-market'); if (om) om.onchange = () => { ui.offersMarket = om.value; render() }
  const os = $('#offers-sort'); if (os) os.onchange = () => { ui.offersSort = os.value; render() }
  const ov = $('#only-valid'); if (ov) ov.onchange = () => { ui.onlyValid = ov.checked; render() }
  const od = $('#only-discount'); if (od) od.onchange = () => { ui.onlyDiscount = od.checked; render() }
  document.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => { ui.offersMode = b.dataset.mode; render() } })
  document.querySelectorAll('[data-stat]').forEach((b) => { b.onclick = () => {
    ui.onlyValid = b.dataset.stat !== 'todas' && b.dataset.stat !== 'vencidas'
    if (b.dataset.stat === 'grade') go('melhores'); else render() } })
  // folhetos
  const fq = $('#flyer-q'); if (fq) fq.oninput = () => { ui.flyerQ = fq.value; render(); const n = $('#flyer-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length) }
  const fm = $('#flyer-market'); if (fm) fm.onchange = () => { ui.flyerMarket = fm.value; render() }
  document.querySelectorAll('[data-del-flyer]').forEach((b) => { b.onclick = () => {
    if (!requireAdmin()) return
    if (!confirm('Excluir este folheto e as ofertas lidas dele?')) return
    S.offers = S.offers.filter((o) => o.flyerId !== b.dataset.delFlyer)
    S.flyers = S.flyers.filter((f) => f.id !== b.dataset.delFlyer)
    syncPublic(); render(); toast('Folheto excluído') } })
  document.querySelectorAll('[data-recrop-flyer]').forEach((b) => { b.onclick = async () => {
    if (!requireAdmin()) return
    const f = S.flyers.find((x) => x.id === b.dataset.recropFlyer)
    if (!f) return
    showLoading('Re-recortando ofertas...')
    let ok = 0, suspect = 0, noBox = 0
    try {
      for (const o of S.offers.filter((x) => x.flyerId === f.id)) {
        const page = f.pages?.find((pg) => pg.boxes?.[o.id]) || f.pages?.find((pg) => pg.id === o.pageId)
        const box = normalizeBox(page?.boxes?.[o.id] || o.box)
        if (!page || !box) { noBox++; continue }
        if (box.w < 5 || box.h < 4 || box.w > 60 || box.h > 45) suspect++
        const crop = await cropBox(page.image, box)
        if (crop) { o.crop = crop; o.pageId = page.id; ok++ } else suspect++
      }
      save(); await syncPublic(); render()
      toast(`${ok} recorte(s) refeito(s)${suspect ? ` · ${suspect} caixa(s) suspeita(s) — confira e, se estiver errada, releia a página` : ''}${noBox ? ` · ${noBox} sem caixa (precisa reler o folheto)` : ''}`,
        { title: '✂️ Re-recorte concluído', duration: 15000 })
    } finally { hideLoading() }
  } })
  document.querySelectorAll('[data-flyer-offers]').forEach((b) => { b.onclick = () => {
    const f = S.flyers.find((x) => x.id === b.dataset.flyerOffers)
    go('ofertas', { offersMarket: f?.marketId || '', onlyValid: false }) } })
  const af = $('#audit-flyers')
  if (af) af.onclick = () => {
    if (!requireAdmin()) return
    const box = $('#audit-result')
    if (box) box.innerHTML = `<div class="notice" style="text-align:left"><b>Relatório de conferência</b> (só leitura, nada foi alterado)<br>` +
      flyerAuditReport().map((l) => esc(l)).join('<br>') + '</div>'
  }
  const vf = $('#verify-flyers')
  if (vf) vf.onclick = async () => {
    if (!requireAdmin()) return
    let fixed = 0
    const seen = new Set()
    S.offers = S.offers.filter((o) => {
      const k = `${groupKey(o)}|${o.marketId}|${o.price}`
      if (seen.has(k)) { fixed++; return false } seen.add(k); return true
    })
    for (const f of S.flyers) {
      if (f.addressRead) {
        const m = S.markets.find((x) => x.id === f.marketId)
        if (m && !m.address) { m.address = f.addressRead; fixed++ }
      }
    }
    for (const m of S.markets) {
      if (m.address && !m.lat) {
        try { const c = await geocode(m.address); if (c) { m.lat = c.lat; m.lng = c.lng; fixed++ } } catch { /* segue */ }
      }
    }
    syncPublic(); render()
    toast(`Verificação concluída: ${fixed} correção(ões) aplicada(s)`)
  }
  // mercados
  const nm = $('#new-market')
  if (nm) nm.onclick = () => { if (!requireAdmin()) return
    $('#market-form').innerHTML = marketFormHTML(); bindMarketForm() }
  document.querySelectorAll('[data-edit-market]').forEach((b) => { b.onclick = () => {
    if (!requireAdmin()) return
    const m = S.markets.find((x) => x.id === b.dataset.editMarket)
    $(`#edit-${m.id}`).innerHTML = marketFormHTML(m); bindMarketForm() } })
  document.querySelectorAll('[data-del-market]').forEach((b) => { b.onclick = () => {
    if (!requireAdmin()) return
    if (!confirm('Excluir este mercado, suas ofertas e folhetos?')) return
    const id = b.dataset.delMarket
    S.offers = S.offers.filter((o) => o.marketId !== id)
    S.flyers = S.flyers.filter((f) => f.marketId !== id)
    S.markets = S.markets.filter((m) => m.id !== id)
    syncPublic(); render(); toast('Mercado excluído') } })
  document.querySelectorAll('[data-market-offers]').forEach((b) => {
    b.onclick = () => go('ofertas', { offersMarket: b.dataset.marketOffers, onlyValid: true }) })
  document.querySelectorAll('[data-market-flyers]').forEach((b) => {
    b.onclick = () => go('folhetos', { flyerMarket: b.dataset.marketFlyers }) })
  document.querySelectorAll('[data-send-flyer]').forEach((b) => {
    b.onclick = () => go('novo', { newTab: 'foto', flyerMarketPreset: b.dataset.sendFlyer }) })
  document.querySelectorAll('[data-here]').forEach((b) => { b.onclick = () => {
    if (!requireAdmin()) return
    if (!navigator.geolocation) { toast('Geolocalização não disponível neste aparelho'); return }
    navigator.geolocation.getCurrentPosition((pos) => {
      const m = S.markets.find((x) => x.id === b.dataset.here)
      m.lat = pos.coords.latitude; m.lng = pos.coords.longitude
      syncPublic(); render(); toast(`Coordenadas salvas para ${m.name}`)
    }, () => toast('Não consegui obter sua localização'), { enableHighAccuracy: true }) } })
  const fa = $('#fill-addresses')
  if (fa) fa.onclick = async () => {
    if (!requireAdmin()) return
    let n = 0
    for (const f of S.flyers) {
      const m = S.markets.find((x) => x.id === f.marketId)
      if (m && !m.address && f.addressRead) { m.address = f.addressRead; n++ }
    }
    for (const m of S.markets) {
      if (m.address && !m.lat) {
        try { const c = await geocode(m.address); if (c) { m.lat = c.lat; m.lng = c.lng; n++ } } catch { /* segue */ }
      }
    }
    syncPublic(); render(); toast(n ? `${n} endereço(s)/coordenada(s) preenchido(s)` : 'Nada novo para preencher')
  }
  const tg = $('#toggle-geo')
  if (tg) tg.onclick = () => {
    if (geoWatch) { navigator.geolocation.clearWatch(geoWatch); geoWatch = null; render(); return }
    if (!navigator.geolocation) { toast('Geolocalização não disponível'); return }
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission()
    const status = $('#geo-status'); if (status) status.textContent = ' Localização ativa...'
    let alerted = new Set()
    geoWatch = navigator.geolocation.watchPosition((pos) => {
      const { latitude, longitude } = pos.coords
      for (const m of S.markets.filter((x) => x.lat && x.lng)) {
        const d = distKm(latitude, longitude, m.lat, m.lng)
        if (d <= 0.3 && !alerted.has(m.id)) {
          alerted.add(m.id)
          const pending = S.list.filter((i) =>
            S.offers.find((o) => o.id === i.offerId)?.marketId === m.id).length
          const msg = `Você está perto do ${m.name}${pending ? ` — ${pending} item(ns) da sua lista aqui` : ''}.`
          toast('' + msg)
          const ga = $('#geo-alert')
          if (ga) ga.innerHTML = `<div class="notice">${esc(msg)}
            <button class="linkbtn" data-go="lista">Ver minha lista ›</button></div>`
          if ('Notification' in window && Notification.permission === 'granted') {
            new Notification('PriceLens.AI', { body: msg })
          }
        }
      }
    }, () => toast('Não consegui ativar a localização'), { enableHighAccuracy: true })
    render()
  }
  // lista e desejos
  const wa = $('#wish-add')
  if (wa) wa.onclick = async () => {
    const term = $('#wish-term').value.trim()
    if (!term) { toast('Informe o produto que quer monitorar'); return }
    S.wishes.push({ id: uid(), term, qty: Number($('#wish-qty').value) || null,
      unit: $('#wish-unit').value, maxPrice: Number($('#wish-max').value) || null,
      note: $('#wish-note').value.trim() })
    await syncMine(); triggerNotify('self')
    render(); toast(`Monitorando “${term}”`) }
  document.querySelectorAll('[data-wish-shortcut]').forEach((b) => {
    b.onclick = () => { $('#wish-term').value = b.dataset.wishShortcut; $('#wish-add').click() } })
  document.querySelectorAll('[data-del-wish]').forEach((b) => { b.onclick = () => {
    S.wishes = S.wishes.filter((w) => w.id !== b.dataset.delWish); syncMine(); render() } })
  document.querySelectorAll('[data-wish-term]').forEach((b) => { b.onclick = () => {
    S.wishes.push({ id: uid(), term: b.dataset.wishTerm, qty: null, unit: null, maxPrice: null, note: '' })
    syncMine(); toast(`Monitorando “${b.dataset.wishTerm}”`) } })
  const lq = $('#list-q'); if (lq) lq.oninput = () => { ui.listQ = lq.value; render(); const n = $('#list-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length) }
  document.querySelectorAll('[data-list-inc]').forEach((b) => { b.onclick = () => {
    S.list.find((i) => i.id === b.dataset.listInc).amount++; syncMine(); render() } })
  document.querySelectorAll('[data-list-dec]').forEach((b) => { b.onclick = () => {
    const i = S.list.find((x) => x.id === b.dataset.listDec)
    i.amount--; if (i.amount <= 0) S.list = S.list.filter((x) => x.id !== i.id)
    syncMine(); render() } })
  document.querySelectorAll('[data-list-del]').forEach((b) => { b.onclick = () => {
    S.list = S.list.filter((i) => i.id !== b.dataset.listDel); syncMine(); render() } })
  document.querySelectorAll('[data-list-swap]').forEach((b) => { b.onclick = () => {
    const [itemId, offerId] = b.dataset.listSwap.split(':')
    S.list.find((i) => i.id === itemId).offerId = offerId
    syncMine(); render(); toast('Trocado para o menor preço') } })
  const opt = $('#optimize-list')
  if (opt) opt.onclick = () => {
    for (const x of listAnalysis().items) x.item.offerId = x.best.id
    syncMine(); render(); toast('Lista otimizada para os menores preços') }
  const cp = $('#copy-list')
  if (cp) cp.onclick = async () => {
    const A = listAnalysis()
    const lines = A.items.map(({ item, offer }) =>
      `${item.amount}x ${offer.product} ${offer.qty}${offer.unit} — ${money(offer.price)} (${marketName(offer.marketId)})`)
    const text = `🛒 Lista PriceLens.AI\n${lines.join('\n')}\nTotal: ${money(A.split)} (menores preços) · economia de ${money(A.saving)}`
    try { await navigator.clipboard.writeText(text); toast('Lista copiada') }
    catch { prompt('Copie sua lista:', text) } }
  // ceia
  const pd = $('#people-dec'); if (pd) pd.onclick = () => { ui.people = Math.max(1, ui.people - 1); render() }
  const pi = $('#people-inc'); if (pi) pi.onclick = () => { ui.people = Math.min(50, ui.people + 1); render() }
  document.querySelectorAll('[data-recipe-tab]').forEach((b) => {
    b.onclick = () => { ui.recipeTab = b.dataset.recipeTab; render() } })
  document.querySelectorAll('[data-recipe-mode]').forEach((b) => {
    b.onclick = () => { ui.recipeMode = b.dataset.recipeMode; render() } })
  const nbf = $('#no-beef-fish'); if (nbf) nbf.onchange = () => { ui.noBeefFish = nbf.checked }
  const gr = $('#gen-recipes'); if (gr) gr.onclick = generateRecipes
  // novo
  document.querySelectorAll('[data-new-tab]').forEach((b) => {
    b.onclick = () => { ui.newTab = b.dataset.newTab; render() } })
  bindNovo()
  bindReview()
  // conta / auth
  const gl = $('#google-login')
  if (gl) gl.onclick = async () => {
    if (!googleAuthEnabled) {
      authMsg('O login com Google está indisponível no momento. Use e-mail e senha.')
      return
    }
    try {
      const { error } = await sb.auth.signInWithOAuth({ provider: 'google',
        options: { redirectTo: window.location.origin } })
      if (error) throw error
    } catch (e) {
      console.error(e)
      authMsg(friendlyAuthError(e))
    } }
  const el = $('#email-login')
  if (el) el.onclick = async () => {
    const { error } = await sb.auth.signInWithPassword({
      email: $('#auth-email').value.trim(), password: $('#auth-password').value })
    if (error) authMsg(friendlyAuthError(error))
    else { toast('Bem-vindo ao PriceLens.AI!'); go('inicio') } }
  const es = $('#email-signup')
  if (es) es.onclick = async () => {
    const email = $('#signup-email').value.trim()
    const pw = $('#signup-password').value
    const pw2 = $('#signup-password2').value
    const msg = (t, ok) => authMsg(t, ok, '#signup-msg')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg('Informe um e-mail válido.'); return }
    if (pw.length < 8) { msg('A senha precisa ter pelo menos 8 caracteres.'); return }
    if (pw !== pw2) { msg('As senhas não conferem. Confira a confirmação.'); return }
    const { data, error } = await sb.auth.signUp({ email, password: pw,
      options: { emailRedirectTo: window.location.origin } })
    if (error) msg(friendlyAuthError(error))
    else if (!data.session) msg('Conta criada! Confirme pelo link enviado ao seu e-mail e depois entre.', true)
    else { toast('Conta criada! Bem-vindo ao PriceLens.AI.'); go('inicio') } }
  const rp = $('#reset-password')
  if (rp) rp.onclick = async () => {
    const email = $('#auth-email').value.trim()
    if (!email) { authMsg('Informe seu e-mail acima para recuperar a senha.'); return }
    const { error } = await sb.auth.resetPasswordForEmail(email,
      { redirectTo: window.location.origin })
    authMsg(error ? friendlyAuthError(error) : 'Enviamos o link de recuperação para seu e-mail.', !error) }
}
function bindMarketForm() {
  const saveBtn = $('#mf-save'); if (!saveBtn) return
  $('#mf-cancel').onclick = () => render()
  $('#mf-geocode').onclick = async () => {
    const addr = $('#mf-address').value.trim()
    if (!addr) { toast('Informe o endereço primeiro'); return }
    $('#mf-geo-status').textContent = ' Buscando coordenadas...'
    try {
      const c = await geocode(addr)
      if (c) { $('#mf-lat').value = c.lat; $('#mf-lng').value = c.lng
        $('#mf-geo-status').textContent = ' Coordenadas encontradas ✔' }
      else $('#mf-geo-status').textContent = ' Endereço não encontrado no mapa.'
    } catch { $('#mf-geo-status').textContent = ' Busca indisponível agora.' }
  }
  saveBtn.onclick = () => {
    if (!requireAdmin()) return
    const name = $('#mf-name').value.trim()
    if (!name) { toast('Informe o nome do mercado'); return }
    const data = { name, address: $('#mf-address').value.trim(),
      lat: Number($('#mf-lat').value) || null, lng: Number($('#mf-lng').value) || null }
    if (saveBtn.dataset.id) Object.assign(S.markets.find((m) => m.id === saveBtn.dataset.id), data)
    else S.markets.push({ id: uid(), ...data })
    syncPublic(); render(); toast('Mercado salvo')
  }
}
function bindNovo() {
  const drop = $('#drop'), input = $('#file-input')
  if (drop && input) {
    $('#pick-file').onclick = (e) => { e.preventDefault(); input.click() }
    drop.onclick = (e) => { if (e.target === drop) input.click() }
    input.onchange = () => addFiles([...input.files])
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over') }
    drop.ondragleave = () => drop.classList.remove('over')
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); addFiles([...e.dataTransfer.files]) }
  }
  const cp = $('#clear-pages')
  if (cp) cp.onclick = () => { pendingPages = []; review = null; render() }
  const rf = $('#read-flyer')
  if (rf) rf.onclick = () => {
    if (!requireAdmin()) return
    const preset = $('#flyer-market-select')?.value
    readFlyer().then(() => {
      if (preset && review) {
        const sel = $('#rev-market'); if (sel) sel.value = preset
      }
    })
  }
  const pt = $('#parse-text')
  if (pt) pt.onclick = () => {
    if (!requireAdmin()) return
    const marketId = $('#audio-market').value
    const rows = parseFlyerText($('#audio-text').value)
      .map((r) => { const { bbox, flagged, ...rest } = r; return { ...rest, crop: '', pageId: '' } })
    if (!rows.length) { toast('Não interpretei nenhuma oferta. Use “produto quantidade preço” por linha.'); return }
    review = { rows, marketGuess: marketId ? marketName(marketId) : '', addressGuess: '',
      validGuess: $('#audio-valid').value || '', source: 'texto' }
    render(); showExtractionSummary(rows, 'Ofertas interpretadas')
    if (marketId) { const sel = $('#rev-market'); if (sel) sel.value = marketId }
  }
  const dic = $('#dictate')
  if (dic) dic.onclick = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition
    const rec = new SR(); rec.lang = 'pt-BR'; rec.interimResults = false
    dic.textContent = 'Ouvindo... fale as ofertas'
    rec.onresult = (e) => {
      const text = [...e.results].map((r) => r[0].transcript).join('\n')
      const ta = $('#audio-text'); ta.value = (ta.value ? ta.value + '\n' : '') + text
    }
    rec.onend = () => { dic.textContent = 'Ditar ofertas por voz' }
    rec.onerror = () => { dic.textContent = 'Ditar ofertas por voz'; toast('Ditado interrompido') }
    rec.start()
  }
  const ms = $('#man-save')
  if (ms) ms.onclick = () => {
    if (!requireAdmin()) return
    const product = $('#man-product').value.trim()
    const price = Number($('#man-price').value)
    const marketId = $('#man-market').value
    if (!product || !price || !marketId) { toast('Preencha produto, preço e mercado'); return }
    const data = { ...normalizeOffer({ product, brand: $('#man-brand').value.trim(),
      qty: Number($('#man-qty').value) || 1, unit: $('#man-unit').value, price,
      oldPrice: Number($('#man-old-price')?.value) || null }),
      marketId, validUntil: $('#man-valid').value || '' }
    if (ui.editingOfferId) {
      Object.assign(S.offers.find((o) => o.id === ui.editingOfferId), data)
      ui.editingOfferId = null; toast('Oferta atualizada')
    } else {
      S.offers.push({ id: uid(), ...data, flyerId: '', pageId: '', crop: '',
        createdAt: new Date().toISOString() })
      toast('Oferta salva')
    }
    syncPublic(); go('ofertas')
  }
}
// colar imagem com Ctrl+V na tela Novo
document.addEventListener('paste', (e) => {
  if (view !== 'novo' || ui.newTab !== 'foto') return
  const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'))
  if (files.length) { e.preventDefault(); addFiles(files) }
})
// revisão salva também sincroniza com o Supabase
const _bindReview = bindReview
bindReview = function () {
  _bindReview()
  const b = $('#rev-save')
  if (b) { const orig = b.onclick; b.onclick = async () => {
    showLoading('Salvando folheto e ofertas...')
    try { orig(); await syncPublic() } finally { hideLoading() }
  } }
}

;(async () => {
  // Deep link das notificações push (/?view=lista, /?view=folhetos).
  const wanted = new URLSearchParams(location.search).get('view')
  if (wanted && VIEWS[wanted]) view = wanted
  pwa.registerSW()
  await load()
  render()
  await initSupabase()
  await pwa.refresh()
  render()
})()
