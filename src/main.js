import './style.css'
import { comparisonKey, canonicalProduct, normalizeOffer, expandGroupedOffers, norm as normText, brandKey, lowerOutsideGroup, isClubCondition } from './normalize.js'
import { parseFlyerLines, parseFlyerText, parseFlyerWords, guessMarketAndValidity, wordsToLines } from './flyer-parse.js'
import { createPwa } from './pwa.js'
import { createNews } from './news.js'
import { initAnalytics, trackEvent, trackPageView } from './analytics.js'
import { THEME_CATEGORIES, CATEGORIES as MAIN_CATEGORIES, OCCASION_TAGS, QUARANTINE,
  classifyOffer, singleCategoryOf, normalizeCategoryTheme,
  themeMatchOffer } from './offer-categories.js'
import { comparisonSaving, isAuditLocked } from './selection-rules.js'
import { applyQuantityGuard, auditOfferIssues } from './quantity-guard.js'
import { buildGeminiFlyerKit, groupMissingByMarketDay } from './gemini-flyer-kit.js'

// GA4 + UTM (23/12/2026): só mede se VITE_GA_MEASUREMENT_ID estiver
// cadastrada na Vercel; sem ela, nenhum dado sai do navegador.
initAnalytics()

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
// Sorteado UMA vez ao abrir a página (26/12, pedido de Jackson): não
// alterna a cada segundos nem ao trocar de menu na SPA.
const sloganIdx = Math.floor(Math.random() * SLOGANS.length)
const currentSlogan = () => SLOGANS[sloganIdx]
function applySlogan() {
  document.title = `PriceLens.AI · ${currentSlogan()}`
  document.querySelectorAll('[data-slogan]').forEach((el) => { el.textContent = currentSlogan() })
}
applySlogan()

// ---------- estado ----------
const emptyState = () => ({ markets: [], offers: [], flyers: [], list: [], wishes: [], recipes: [], priceHistory: [] })
let S = emptyState()
let dataVersion = 0
// Performance (23/12): abertura so com vigentes. Arquivo completo
// (vencidas/folhetos antigos) e historico entram sob demanda.
let archiveLoaded = false, archiveLoading = null, archiveError = false
let historyMeta = null, historySummaryKeys = new Set()
let bootCounts = { offersTotal: null, flyersTotal: null, flyersByMarket: {} }
// Consistencia (23/12): contagem parcial NUNCA aparece como total.
// Total so com arquivo completo ou contador leve real (bootCounts);
// enquanto nao chega, placeholder. A abertura so com vigentes faz
// regionOffers()/regionFlyers() serem subconjunto ate ensureArchiveData.
const flyersTotalKnown = () => archiveLoaded ? regionFlyers().length : bootCounts.flyersTotal
const offersTotalKnown = () => archiveLoaded ? regionOffers().length : bootCounts.offersTotal
const flyersByMarketKnown = (id) => archiveLoaded
  ? S.flyers.filter((f) => f.marketId === id).length
  : (Object.prototype.hasOwnProperty.call(bootCounts.flyersByMarket, id)
    ? bootCounts.flyersByMarket[id] : null)
const totalDisplay = (v) => v == null ? '…' : v
// Erro do arquivo completo NUNCA vira skeleton eterno (23/12): estado de
// erro com botao de tentar de novo, usado no relatorio, na verificacao
// de consistencia e na lista de folhetos.
const archiveErrorHTML = (what) => `<div class="card" style="margin-top:14px">
  <p class="small" style="margin:.2em 0">⚠️ Não consegui carregar o arquivo completo agora, então ${what} ainda não saiu com os totais reais.</p>
  <button class="btn narrow" data-retry-archive style="min-height:48px">↻ Tentar de novo</button></div>`
let dashLazyHTML = null // sobe a cada troca de dados: invalida caches de cálculo
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

// IndexedDB (imagens de folhetos/recortes) com fallback para localStorage
const idb = {
  db: null,
  open() {
    // Timeout + onblocked: se o IndexedDB travar (outra aba, PWA retomando),
    // o app segue sem ele em vez de ficar em tela preta esperando para sempre.
    return new Promise((res) => {
      let done = false
      const finish = (v) => { if (!done) { done = true; res(v) } }
      setTimeout(() => finish(false), 2500)
      try {
        const r = indexedDB.open('pricelens', 1)
        r.onupgradeneeded = () => r.result.createObjectStore('kv')
        r.onsuccess = () => { idb.db = r.result; finish(true) }
        r.onerror = () => finish(false)
        r.onblocked = () => finish(false)
      } catch { finish(false) }
    })
  },
  get(key) {
    return new Promise((res) => {
      if (!idb.db) return res(null)
      let done = false
      const finish = (v) => { if (!done) { done = true; res(v) } }
      setTimeout(() => finish(null), 2500)
      try {
        const rq = idb.db.transaction('kv').objectStore('kv').get(key)
        rq.onsuccess = () => finish(rq.result || null)
        rq.onerror = () => finish(null)
      } catch { finish(null) }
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
  dataVersion++
  clearTimeout(saveTimer)
  // Persistir fora do caminho critico: idle + sem copia JSON profunda do
  // estado inteiro (era um bloco sincrono grande logo apos o boot/F5) e
  // sem gravar o historico de precos (vem do servidor a cada abertura).
  saveTimer = setTimeout(() => {
    const persist = () => {
      // Estado local enxuto: so vigentes + mercados (nunca a base
      // inteira nem o historico). Vigencia e filtrada pela data na
      // tela, entao cache antigo nao mostra vencida como vigente.
      const state = { ...S, priceHistory: [],
        offers: S.offers.filter((o) => isValid(o)),
        flyers: S.flyers.filter((f) => !f.validUntil || normalizeValidity(f.validUntil, f.createdAt) >= todayISO()) }
      idb.set('state', { v: 3, savedAt: Date.now(), state }).then((ok) => {
        if (!ok) { try { localStorage.setItem('pricelens-state', JSON.stringify(state)) } catch { /* cheio */ } }
      })
    }
    if ('requestIdleCallback' in window) requestIdleCallback(persist, { timeout: 4000 })
    else persist()
  }, 800)
}
async function load() {
  await idb.open()
  let data = await idb.get('state')
  if (!data) { try { data = JSON.parse(localStorage.getItem('pricelens-state') || 'null') } catch { data = null } }
  if (data && (data.v === 2 || data.v === 3) && data.state) data = data.state
  if (data && Array.isArray(data.markets)) S = { ...emptyState(), ...data }
  sanitizeStateDates()
}

// ---------- helpers ----------
const $ = (s, el = document) => el.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
// Origem do folheto só vira link se for URL de verdade. A vigia às vezes grava
// um identificador solto (ex.: imagem enviada pelo Jackson, sem post); sem
// https:// o navegador trata como caminho do próprio site e cai no 404.
const validSourceUrl = (v) => { const u = String(v || '').trim(); return /^https?:\/\//i.test(u) ? u : '' }
const money = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
// Campo de preço editável em pt-BR (26/12): mostra 42,90 (duas casas),
// aceita digitar 42,90 / 42.90 / 1.234,56 e grava número. Máscara ao
// sair do campo; data-currency marca os campos (auditoria, revisão,
// cadastro manual).
const currencyText = (v) => v === '' || v == null || !(Number(v) > 0) ? ''
  : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const parseCurrency = (v) => {
  const t = String(v ?? '').replace(/[^\d.,]/g, '').trim()
  if (!t) return 0
  const n = t.includes(',')
    ? Number(t.replace(/\./g, '').replace(',', '.'))
    : Number(t)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}
const bindCurrencyInputs = (rootEl = document) => {
  rootEl.querySelectorAll('input[data-currency]').forEach((el) => {
    if (el.dataset.currencyBound) return
    el.dataset.currencyBound = '1'
    el.addEventListener('blur', () => { el.value = currencyText(parseCurrency(el.value)) })
  })
}
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
// Miniatura de recorte: transformacao do Storage (WebP menor) com
// fallback para a imagem original se a transformacao nao responder.
const cropThumb = (url, w = 420) => {
  const u = String(url || '')
  if (!u.includes('/storage/v1/object/public/')) return u
  return u.replace('/storage/v1/object/public/', '/storage/v1/render/image/public/') +
    `?width=${w}&quality=72&format=webp`
}
const thumbImg = (url, cls, alt, w) =>
  `<img class="${cls}" loading="lazy" decoding="async" src="${cropThumb(url, w)}" data-full-src="${esc(url)}" onerror="if(this.dataset.fullSrc&&this.src!==this.dataset.fullSrc)this.src=this.dataset.fullSrc" alt="${esc(alt)}">`
const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
const dateOnly = (v) => { const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[1]}-${m[2]}-${m[3]}` : '' }
const fmtDate = (iso) => { const d = dateOnly(iso); return d ? d.split('-').reverse().join('/') : '—' }
const marketName = (id) => S.markets.find((m) => m.id === id)?.name || 'Mercado removido'
// Plural correto, sem "(s)": pl(1,'oferta','ofertas') = "1 oferta".
const pl = (n, sing, plur) => `${n} ${Number(n) === 1 ? sing : plur}`
const plw = (n, sing, plur) => (Number(n) === 1 ? sing : plur)
// Comparação nomeada dos dois lados: mercado, preço e validade de cada um,
// com o critério escrito. Estatística sem rival identificado não informa
// nada (correção de 23/12: "contra R$ 112,90" sem dizer de quem era).
const validityOf = (o) => normalizeValidity(o?.validUntil, o?.createdAt)
const validityLabel = (o) => { const v = validityOf(o); return v ? `válido até ${fmtDate(v)}` : 'sem validade no folheto' }
const comparedDetail = (g) => `${g.product} ${g.qty}${g.unit}: ${money(g.best.price)} no ${marketName(g.best.marketId)} (${validityLabel(g.best)}) contra o 2º menor preço, ${money(g.rival.price)} no ${marketName(g.rival.marketId)} (${validityLabel(g.rival)}) — mesmo produto, quantidade e marca (${g.best.brand || 'sem marca'} x ${g.rival.brand || 'sem marca'}); diferença de ${money(g.saving)} (${g.savingPct.toFixed(0)}% abaixo do 2º colocado)`

// ---------- regiões/cidades ----------
// São Gotardo é a cidade ativa; Rio Paranaíba e Matutina entram como
// "em breve": selecionáveis, mas mostrando estado vazio honesto (nunca
// preço de outra cidade disfarçado). Mercado sem região/cidade gravada
// é dos atuais de São Gotardo. A preferência fica no perfil
// (profiles.region) e, para visitante, no localStorage deste aparelho.
const REGIONS = [
  { id: 'sao-gotardo', label: 'São Gotardo', active: true },
  { id: 'rio-paranaiba', label: 'Rio Paranaíba', active: false },
  { id: 'matutina', label: 'Matutina', active: false },
]
const isRegionId = (v) => REGIONS.some((r) => r.id === v)
const regionById = (id) => REGIONS.find((r) => r.id === id) || REGIONS[0]
let currentRegion = (() => {
  try { const v = localStorage.getItem('pricelens-region'); return isRegionId(v) ? v : 'sao-gotardo' }
  catch { return 'sao-gotardo' }
})()
const regionLabel = (id = currentRegion) => regionById(id).label
const marketRegion = (m) => {
  if (!m) return 'sao-gotardo'
  if (isRegionId(m.region)) return m.region
  const c = norm(m.city)
  return REGIONS.find((r) => norm(r.label) === c)?.id || 'sao-gotardo'
}
const regionMarkets = () => S.markets.filter((m) => marketRegion(m) === currentRegion)
const inCurrentRegion = (marketId) =>
  marketRegion(S.markets.find((m) => m.id === marketId)) === currentRegion
const regionOffers = (list = S.offers) => list.filter((o) => inCurrentRegion(o.marketId))
const regionFlyers = (list = S.flyers) => list.filter((f) => inCurrentRegion(f.marketId))
const regionHasMarkets = () => regionMarkets().length > 0
function regionOptionsHTML() {
  return REGIONS.map((r) => `<option value="${r.id}" ${currentRegion === r.id ? 'selected' : ''}>${esc(r.label)}${r.active ? '' : ' · em breve'}</option>`).join('')
}
// Seletor central (landing/Dashboard/telas): cidade ativa + em breve
// selecionáveis com selo, sem sobreposição e com alvo de toque grande.
function regionSelectorHTML(cls = '') {
  return `<div class="region-selector ${cls}" role="group" aria-label="Escolha sua cidade/região">
    <span class="region-selector-label">📍 Sua cidade</span>
    <div class="region-options">${REGIONS.map((r) => `
      <button type="button" class="region-option ${currentRegion === r.id ? 'on' : ''}"
        data-region-option="${r.id}" aria-pressed="${currentRegion === r.id}">
        <b>${esc(r.label)}</b><small>${r.active ? 'ativa' : 'em breve'}</small></button>`).join('')}
    </div>
    ${regionById(currentRegion).active ? '' :
      `<p class="region-soon-note">${esc(regionLabel())} ainda está <b>em breve</b>: sem mercados nem ofertas cadastrados por aqui — não mostramos preço de outra cidade como se fosse daqui.</p>`}
  </div>`
}
// Estado vazio honesto de região sem mercados/ofertas, com volta fácil.
function regionEmptyHTML(what = 'ofertas') {
  const r = regionById(currentRegion)
  return `<div class="card empty region-empty">
    ${mascotAnim('lupi-mapa-mercados', 'empty-mascot')}
    <h3>${esc(r.label)} ${r.active ? 'ainda sem ' + what : 'está em breve'} 📍</h3>
    <p class="muted">Ainda não há mercados, folhetos nem ofertas cadastrados em ${esc(r.label)}.
    Assim que os primeiros folhetos da cidade subirem para o site, eles aparecem aqui —
    sem misturar com preço de outra cidade.</p>
    ${currentRegion !== 'sao-gotardo'
      ? '<button class="btn narrow" data-region-option="sao-gotardo">Voltar para São Gotardo ›</button>' : ''}
  </div>`
}
async function persistRegion() {
  try {
    localStorage.setItem('pricelens-region', currentRegion)
    if (currentUser) localStorage.removeItem('pricelens-region-pending')
    else localStorage.setItem('pricelens-region-pending', currentRegion)
  } catch { /* sem localStorage */ }
  if (sb && currentUser) {
    const { error } = await sb.from('profiles').update({ region: currentRegion }).eq('id', currentUser.id)
    if (error) { console.warn('região não salva no perfil', error); toast('Região trocada neste aparelho, mas não consegui salvar no seu perfil agora.') }
  }
}
function setRegion(id) {
  if (!isRegionId(id)) return
  currentRegion = id
  dataVersion++
  ui.bestMarket = ''; ui.offersMarket = ''; ui.offersCat = ''; ui.flyerMarket = ''
  ui.bestLimit = BEST_BATCH; ui.offersLimit = OFFERS_BATCH
  persistRegion()
  bootCounts = { offersTotal: null, flyersTotal: null, flyersByMarket: {} }
  historyMeta = null; historySummaryKeys.clear()
  render(); window.scrollTo(0, 0)
  refreshBootCounts().then(() => render())
  loadHistorySummary().then(() => { if (view === 'inicio') render() })
  toast(regionById(id).active ? `Mostrando ${regionLabel(id)} 📍`
    : `${regionLabel(id)} está em breve — ainda sem ofertas por aqui.`)
}
// A IA às vezes lê o ano errado no folheto (ex.: dez/2025 em vez de
// dez/2026) e a oferta nasce "vencida": sobe o ano até ficar plausível,
// mas SO quando a validade lida e de ano ANTERIOR ao do cadastro e o
// resultado fica perto da referencia (ate 45 dias depois dela).
// Validade do MESMO ano do cadastro, meses antes, e historico de
// verdade e nunca sobe: a importacao historica de 23/12/2026 cadastrou
// folhetos de jan/fev/2026 naquele dia e a regra antiga os promovia
// para jan/fev/2027 (174 falsas vigentes; reais eram 345, nao 519).
// Validade vazia = vigente.
function normalizeValidity(iso, refISO) {
  let d = dateOnly(iso); if (!d) return ''
  const ref = dateOnly(refISO) || todayISO()
  const refMs = Date.parse(ref + 'T12:00:00Z')
  for (let i = 0; i < 4 && Date.parse(d + 'T12:00:00Z') < refMs - 45 * 864e5; i++) {
    const [y, m, dd] = d.split('-')
    if (Number(y) >= Number(ref.slice(0, 4))) break // mesmo ano = historico real
    const cand = `${Number(y) + 1}-${m}-${dd}`
    if (Date.parse(cand + 'T12:00:00Z') > refMs + 45 * 864e5) break
    d = cand
  }
  // O contrário também acontece: folheto antigo (ex.: jul/2026 lido em
  // dez/2026) volta da IA com ano seguinte (jul/2027), como se fosse a
  // próxima ocorrência. Folheto não tem vigência a mais de 45 dias no
  // futuro: desce o ano até ficar plausível.
  for (let i = 0; i < 4 && Date.parse(d + 'T12:00:00Z') > refMs + 45 * 864e5; i++) {
    const [y, m, dd] = d.split('-')
    d = `${Number(y) - 1}-${m}-${dd}`
  }
  return d
}
// Data de cadastro/início no futuro é ano lido errado: desce até hoje.
// Repara também registros já salvos assim (série Dalila jul-ago/2026
// entrou com createdAt/validFrom em 2027 e parecia vigente).
function unFutureDate(iso) {
  let d = dateOnly(iso); if (!d) return iso || ''
  // Só desce se estiver longe no futuro (>45 dias): folheto de amanhã ou
  // da semana que vem é legítimo e não pode virar ano passado.
  const limit = new Date(Date.parse(todayISO() + 'T12:00:00Z') + 45 * 864e5)
    .toISOString().slice(0, 10)
  for (let i = 0; i < 4 && d > limit; i++) {
    const [y, m, dd] = d.split('-')
    d = `${Number(y) - 1}-${m}-${dd}`
  }
  return d
}
const unFutureDateTime = (iso) => {
  const d = dateOnly(iso); if (!d) return iso || ''
  const fixed = unFutureDate(d)
  return fixed === d ? iso : `${fixed}T12:00:00.000Z`
}
// Folheto histórico: validade já passou. Ao salvar, a data de cadastro das
// ofertas/folheto passa a ser o início da vigência, para o histórico de preços
// ficar na época certa e a validade não ser "corrigida" depois.
const isHistoricalValidity = (validUntil) => !!validUntil && validUntil < todayISO()
// Reparo pontual (21/12/2026): o unFutureDate antigo desceu de ano os
// folhetos vigentes de 22/12/2026 (Dalila, São João, Super SSV e ABC
// Hortifruti) para dez/2025, com createdAt exatamente 2025-12-22 meio-dia.
// Assinatura exata, sem tocar em histórico legítimo de 2025.
const bumpYear = (iso) => { const d = dateOnly(iso); if (!d) return iso || ''
  const [y, m, dd] = d.split('-'); return `${Number(y) + 1}-${m}-${dd}` }
const isShiftedDec2025 = (createdAt, validUntil) =>
  dateOnly(createdAt) === '2025-12-22' && String(validUntil || '').startsWith('2025-12-')
function sanitizeStateDates() {
  for (const o of S.offers) if (isShiftedDec2025(o.createdAt, o.validUntil)) {
    o.createdAt = '2026-12-22T12:00:00.000Z'; o.validUntil = bumpYear(o.validUntil)
  }
  for (const f of S.flyers) if (isShiftedDec2025(f.createdAt, f.validUntil)) {
    f.createdAt = '2026-12-22T12:00:00.000Z'
    f.validFrom = bumpYear(f.validFrom); f.validUntil = bumpYear(f.validUntil)
  }
  for (const o of S.offers) {
    o.createdAt = unFutureDateTime(o.createdAt)
    o.validUntil = normalizeValidity(o.validUntil, o.createdAt)
  }
  for (const f of S.flyers) {
    f.createdAt = unFutureDateTime(f.createdAt)
    f.validFrom = unFutureDate(f.validFrom)
    f.validUntil = normalizeValidity(f.validUntil, f.createdAt)
    f.validFrom = normalizeValidity(f.validFrom, f.createdAt)
  }
}
const isValid = (o) => { const d = normalizeValidity(o.validUntil, o.createdAt); return !d || d >= todayISO() }
const unitPrice = (o) => (o.qty ? o.price / o.qty : o.price)
const unitLabel = (o) => (o.unit === 'un' ? '/un' : `/${o.unit}`)
// Preço por kg/L normalizado: "por g/ml" arredonda a centavos e iguala
// produtos diferentes (correção de 23/12). Comparação entre embalagens
// de tamanhos/unidades diferentes usa sempre esta base.
const unitPriceNorm = (o) => unitPrice(o) * (o.unit === 'g' || o.unit === 'ml' ? 1000 : 1)
const unitPriceLabel = (o) => o.unit === 'g' ? `${money(unitPriceNorm(o))}/kg`
  : o.unit === 'ml' ? `${money(unitPriceNorm(o))}/L`
  : `${money(unitPriceNorm(o))}/${o.unit}`
const groupKey = (o) => comparisonKey(o)
// Salvaguarda (21/12): preço com condição (pack/clube) ou alerta de
// peso/quantidade nunca entra em comparação de avulso nem em preço por
// unidade comparável — aparece com a condição/alerta visíveis no card.
const offerCondition = (o) => String(o?.condition ?? o?.condicao ?? '').trim()
const offerAlert = (o) => String(o?.alert ?? o?.alerta ?? '').trim()
const isFlagged = (o) => Boolean(offerCondition(o) || offerAlert(o))
// Trava de auditoria (23/12): alerta ou divergência de quantidade/
// variante (caso Avivar 400g gravado 1kg) tira a oferta de top,
// comparativo e arte até o admin auditar e limpar. Suspeita de
// conferência de 1kg com marca, sozinha, não trava (selection-rules).
const _auditLockCache = new Map()
// Ofertas já auditadas pelo admin (correção salva ou "conferi, está
// correto"): saem da fila de conferência e não travam de novo pela
// mesma suspeita. Fonte: offer_audit_log (servidor) + espelho local.
const auditConfirmedIds = new Set()
let auditConfirmedLoaded = false
const isAuditConfirmed = (o) => Boolean(o?.auditConfirmedAt) || auditConfirmedIds.has(o?.id)
const auditLocked = (o) => {
  if (isAuditConfirmed(o)) return false
  const key = `${o?.id || ''}|${o?.product || ''}|${o?.brand || ''}|${o?.qty}${o?.unit}|${offerAlert(o)}|${o?.sourceText || o?.texto || ''}`
  if (!_auditLockCache.has(key)) {
    if (_auditLockCache.size > 20000) _auditLockCache.clear()
    _auditLockCache.set(key, isAuditLocked(o, auditOfferIssues))
  }
  return _auditLockCache.get(key)
}
// Quarentena de classificação também fica fora da comparação/top:
// sem categoria principal não entra em arte nem em economia somada.
const isComparable = (o) => (!offerCondition(o) || isClubCondition(o)) && !offerAlert(o) && !auditLocked(o) &&
  categoryOf(o.product, o.categoryOverride) !== QUARANTINE
const conditionBadge = (o) => offerCondition(o)
  ? `<span class="badge warn" title="${esc(offerCondition(o))}">🏷️ ${isClubCondition(o) ? 'só no clube' : esc(offerCondition(o))}</span>` : ''
const alertBadge = (o) => offerAlert(o)
  ? `<span class="badge warn" title="O folheto não especifica peso/quantidade com precisão">⚠️ ${esc(offerAlert(o))}</span>` : ''
const flagBadges = (o) => `${conditionBadge(o)} ${alertBadge(o)}`
// Entrada na revisão/lote: normaliza e aplica a trava de quantidade
// (quantity-guard.js) com a transcrição do folheto como fonte. Oferta
// sinalizada fica fora da comparação/arte até o admin conferir.
const guardedOffer = (o) => applyQuantityGuard(normalizeOffer(o),
  { sourceText: o?.sourceText || o?.texto || '' })
// Observação da oferta em frame próprio (22/12): pack só completo, peso
// não impresso, a partir de, exceto 100%, líquido/drenado, clube etc.
// Texto sempre legível, sem sobrepor preço; fora da comparação de avulso.
const offerObservation = (o) => [offerCondition(o), offerAlert(o)].filter(Boolean).join(' · ')
const observationHTML = (o) => offerObservation(o)
  ? `<div class="offer-obs" role="note"><b>📌 Observação:</b> ${esc(offerObservation(o))}<br><span>Fora da comparação de avulso — confira a condição no folheto.</span></div>` : ''
// Itens sinalizados de um folheto da fila (aceita condicao/alerta da vigia)
const queueFlagged = (q) => (q?.offers || []).filter((o) => isFlagged(o))
const queueFlagHTML = (q) => {
  const flagged = queueFlagged(q)
  if (!flagged.length) return ''
  return `<br><span class="badge warn">📌 ${pl(flagged.length,'item','itens')} com observação — sobem com a observação escrita na oferta, fora da comparação de avulso</span>
  <span class="small" style="display:block;margin-top:4px">${flagged.map((o) =>
    `• <b>${esc(o.product || 'item')}</b>${o.brand ? ' ' + esc(o.brand) : ''}: ${esc(offerCondition(o) || offerAlert(o))}`).join('<br>')}</span>`
}
// Deduplica produto+quantidade+mercado (mesmo item em dois folhetos vigentes
// do mesmo mercado aparece uma vez). A lista deve vir ordenada da melhor
// para a pior: a primeira ocorrência de cada chave é a que fica.
function dedupeOffers(list) {
  const seen = new Set()
  return list.filter((o) => {
    const k = `${groupKey(o)}|${o.marketId}`
    if (seen.has(k)) return false
    seen.add(k); return true
  })
}


// ---------- desconto + histórico de preços ("oferta de verdade?") ----------
const discountPct = (o) => (o?.oldPrice > o.price ? ((o.oldPrice - o.price) / o.oldPrice) * 100 : 0)
const discountBadge = (o) => discountPct(o) >= 1
  ? `<span class="badge discount">−${discountPct(o).toFixed(0)}% no folheto</span>` : ''
const oldPriceHTML = (o) => o?.oldPrice > o.price
  ? `<span class="old-price">de ${money(o.oldPrice)}</span> ` : ''
let _histCache = null, _histKey = '', _verdictCache = new Map(), _histByKey = new Map(), _localHistAdditions = []
function repairHistoryRecords(list) {
  const seen = new Set()
  const rows = []
  for (const h0 of list) {
    const shifted = isShiftedDec2025(h0.recordedAt, h0.validUntil)
    const h = shifted
      ? { ...h0, recordedAt: '2026-12-22T12:00:00.000Z',
          validFrom: bumpYear(h0.validFrom), validUntil: bumpYear(h0.validUntil) }
      : { ...h0, recordedAt: unFutureDateTime(h0.recordedAt),
          validFrom: unFutureDate(h0.validFrom) }
    const k = `${h.offerId || ''}|${h.price}|${dateOnly(h.recordedAt)}|${h.marketId || ''}`
    if (seen.has(k)) continue
    seen.add(k); rows.push(h)
  }
  return rows
}
function historyRecords() {
  const key = `${currentRegion}|${S.offers.length}|${(S.priceHistory || []).length}|${S.offers[0]?.id || ''}|${S.offers[S.offers.length - 1]?.id || ''}`
  if (_histCache && _histKey === key) return _histCache
  _histKey = key; _verdictCache = new Map()
  // Repara registros com data futura implausível (lote histórico salvo
  // com ano seguinte) e deduplica: a mesma oferta/preço/dia/mercado
  // conta uma vez só como evidência.
  const rows = repairHistoryRecords((S.priceHistory || []).filter((h) => inCurrentRegion(h.marketId)))
  const seen = new Set(rows.map((h) => `${h.offerId || ''}|${h.price}|${dateOnly(h.recordedAt)}|${h.marketId || ''}`))
  // Reserva local (sem Supabase / antes da 1ª sincronização): a oferta atual
  // também é um registro de preço, sem duplicar o que já veio do banco.
  _localHistAdditions = []
  for (const o of regionOffers()) {
    const rec = { id: `local-${o.id}`, offerId: o.id, product: o.product, brand: o.brand || '',
      qty: o.qty, unit: o.unit, marketId: o.marketId, marketName: marketName(o.marketId),
      price: o.price, oldPrice: o.oldPrice || null, validFrom: '', validUntil: o.validUntil || '',
      flyerId: o.flyerId || '', recordedAt: o.createdAt || todayISO() }
    const k = `${rec.offerId}|${rec.price}|${dateOnly(rec.recordedAt)}|${rec.marketId}`
    if (!seen.has(k)) { rows.push(rec); _localHistAdditions.push(rec) }
  }
  _histCache = rows.sort((a, b) => String(a.recordedAt).localeCompare(String(b.recordedAt)))
  // Indice por chave uma unica vez: antes, cada veredito filtrava todos
  // os registros recalculando groupKey de cada um (ofertas x historico),
  // o maior bloco sincrono da Dashboard no boot/F5.
  _histByKey = new Map()
  for (const h of _histCache) {
    const k = groupKey(h)
    if (!_histByKey.has(k)) _histByKey.set(k, [])
    _histByKey.get(k).push(h)
  }
  return _histCache
}
const historyFor = (o) => { historyRecords(); return _histByKey.get(groupKey(o)) || [] }
const medianOf = (vals) => {
  if (!vals.length) return 0
  const v = [...vals].sort((a, b) => a - b), mid = v.length >> 1
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2
}
function priceVerdict(o, since = '') {
  historyRecords() // garante cache válido
  const ck = `${o.id}|${o.price}|${o.oldPrice || ''}|${since}`
  if (_verdictCache.has(ck)) return _verdictCache.get(ck)
  const v = priceVerdictCalc(o, since)
  _verdictCache.set(ck, v)
  return v
}
function priceVerdictCalc(o, since = '') {
  const all = historyFor(o).filter((h) => !since || dateOnly(h.recordedAt) >= since)
  // "Anterior" = registro de outra oferta, ou da mesma oferta com outro preço:
  // o registro idêntico da oferta atual não conta como evidência.
  const prior = all.filter((h) => !(h.offerId && h.offerId === o.id && Number(h.price) === Number(o.price)))
  const prices = prior.map((h) => Number(h.price)).filter((v) => v > 0)
  const minRec = prior.length ? [...prior].sort((a, b) => a.price - b.price)[0] : null
  const median = medianOf(prices)
  const avg = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : 0
  const priorDates = prior.map((h) => dateOnly(h.recordedAt)).filter(Boolean).sort()
  const base = { prior, all, count: prior.length, minRec, median, avg,
    evidence: prior.length
      ? `${pl(prior.length,'registro anterior','registros anteriores')} deste produto + quantidade em ${pl(new Set(prior.map((h) => h.marketId)).size,'mercado','mercados')}${priorDates.length ? `, de ${fmtDate(priorDates[0])} a ${fmtDate(priorDates[priorDates.length - 1])}` : ''} · menor ${money(minRec.price)} no ${marketName(minRec.marketId)} em ${fmtDate(minRec.recordedAt)} · mediana de ${money(median)}`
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
  if (median > o.price && ((median - o.price) / median) * 100 >= 10) {
    return { ...base, label: 'Desconto real', cls: 'ok',
      text: `Preço atual ${(((median - o.price) / median) * 100).toFixed(0)}% abaixo da mediana histórica de ${money(median)} (${base.evidence}). O desconto anunciado no folheto é outro número: −${discountPct(o).toFixed(0)}% sobre o “de”.` }
  }
  if (o.price < median * 0.95) {
    return { ...base, label: 'Abaixo da mediana histórica', cls: 'ok',
      text: `Preço atual abaixo da mediana de ${money(median)} dos registros anteriores.` }
  }
  if (minRec.price < o.price) {
    return { ...base, label: `Já esteve mais barato em ${fmtDate(minRec.recordedAt)}`, cls: 'warn',
      text: `O menor registro foi ${money(minRec.price)} no ${marketName(minRec.marketId)} em ${fmtDate(minRec.recordedAt)} (${base.evidence}).` }
  }
  return { ...base, label: 'Preço dentro do histórico', cls: 'info', text: base.evidence }
}
const verdictBadge = (o) => {
  const v = priceVerdict(o)
  // No card só aparece com base suficiente. Clicável: abre o folheto do
  // menor registro (transparência), ou o histórico se não houver folheto.
  if (v.count < 3) return ''
  const target = v.minRec?.offerId && v.minRec.price < o.price ? v.minRec.offerId : ''
  return `<span class="badge ${v.cls} verdict-click" role="button" tabindex="0"
    ${target ? `data-history-flyer="${target}" title="Ver o folheto de ${fmtDate(v.minRec.recordedAt)} (${money(v.minRec.price)})"` : `data-history="${o.id}" title="Olívia, a analista: ${esc(v.evidence)}"`}>🦉 ${esc(v.label)} ›</span>`
}
// Desconto contra a mediana histórica quando há base (>= 3 registros),
// mesmo se o resultado for negativo (preço acima da mediana). Sem base,
// é o desconto anunciado no folheto. O rótulo segue a FONTE do número,
// nunca só a existência de histórico (correção de 23/12).
function discountSource(o) {
  const v = priceVerdict(o)
  if (v.count >= 3 && v.median > 0)
    return { pct: ((v.median - o.price) / v.median) * 100, kind: 'historico', median: v.median, count: v.count }
  return { pct: discountPct(o), kind: 'anunciado', median: 0, count: v.count }
}
const realDiscountPct = (o) => discountSource(o).pct

// ---------- base "oferta fantasma" (interno, sem ranking público ainda) ----------
// Estrutura para o futuro ranking: mede, a partir do price_history, quantas
// vezes o mesmo preço promocional se repetiu e se o preço "original" anunciado
// já foi praticado de verdade. Sem histórico suficiente (>= 5 registros e
// >= 3 repetições do mesmo preço), NÃO acusa nada: retorna null.
// Datas comerciais em que desconto de fachada é comum (Black Friday etc.):
// só contexto para a análise — nunca acusação sem histórico suficiente.
function commercialSeason(dateISO) {
  const d = dateOnly(dateISO) || todayISO()
  const [y, m, day] = d.split('-').map(Number)
  if (m === 11 && day >= 20) return 'Black Friday'
  if (m === 12 && day <= 25) return 'Natal'
  if (m === 1 && day <= 15) return 'liquidação de janeiro'
  if (m === 5 && day <= 12) return 'Dia das Mães'
  if (m === 8 && day <= 12) return 'Dia dos Pais'
  if (m === 10 && day <= 12) return 'Dia das Crianças'
  return ''
}
function ghostOfferScore(o) {
  if (!o.oldPrice || o.oldPrice <= o.price) return null
  const hist = historyFor(o).filter((h) => h.marketId === o.marketId)
  if (hist.length < 5) return null
  const samePromo = hist.filter((h) => Math.abs(Number(h.price) - o.price) < 0.005).length
  const oldPracticed = hist.some((h) => Math.abs(Number(h.price) - o.oldPrice) < 0.005)
  if (samePromo < 3) return null
  return { records: hist.length, samePromo, oldPracticed,
    season: commercialSeason(o.createdAt),
    score: samePromo / hist.length + (oldPracticed ? 0 : 0.5) }
}

// Classificação por palavra inteira (token), não por pedaço de palavra:
// "ovo" não pode casar dentro de "novo", nem "sal" dentro de "salsicha".
// Ordem importa: o específico vem antes do genérico (água sanitária é
// Limpeza, não Bebidas; leite condensado é Mercearia, não Laticínios;
// batata frita congelada não é Hortifruti). Lista ampla para "Outros"
// não virar a maior categoria (34% em 23/12 era falha de classificação).
const CATEGORIES = [
  ['Pet', ['racao', 'petisco para caes', 'petisco para gatos', 'areia sanitaria', 'areia para gatos', 'sache para gatos', 'sache para caes', 'antipulgas', 'coleira']],
  ['Limpeza', ['agua sanitaria', 'papel higienico', 'detergente', 'sabao em po', 'sabao liquido', 'sabao', 'amaciante', 'desinfetante', 'esponja', 'alcool', 'limpador', 'multiuso', 'veja', 'omo', 'cloro', 'lustra moveis', 'inseticida', 'repelente', 'saco de lixo', 'vassoura', 'rodo', 'pano de chao', 'flanela', 'lava roupas', 'tira manchas', 'alvejante', 'desengordurante', 'limpa vidros', 'cera liquida']],
  ['Higiene', ['creme dental', 'pasta de dente', 'escova de dente', 'fio dental', 'enxaguante bucal', 'shampoo', 'condicionador', 'sabonete', 'desodorante', 'fralda', 'absorvente', 'protetor solar', 'hidratante', 'perfume', 'colonia', 'barbeador', 'lamina de barbear', 'creme de barbear', 'algodao', 'cotonete', 'lenco umedecido', 'lenco de papel', 'papel toalha', 'tintura', 'esmalte', 'maquiagem', 'batom', 'mascara capilar', 'oleo corporal', 'talco', 'antisseptico']],
  ['Padaria e congelados', ['batata frita', 'lasanha congelada', 'pao de forma', 'pao frances', 'pao de queijo', 'pao', 'bolo', 'pizza', 'sorvete', 'picole', 'acai', 'hamburguer', 'nuggets', 'empanado', 'croissant', 'rosca', 'panetone', 'chocotone', 'torta', 'salgadinho congelado', 'coxinha', 'esfiha', 'pastel congelado', 'polpa de fruta', 'ervilha congelada', 'milho congelado', 'legumes congelados', 'mandioca congelada', 'queijo coalho', 'chocolate ao leite', 'chocolate meio amargo', 'barra de chocolate', 'ovo de pascoa']],
  ['Carnes e frios', ['picanha', 'contra file', 'file mignon', 'file de frango', 'peito de frango', 'coxa', 'sobrecoxa', 'asa de frango', 'frango', 'carne moida', 'carne', 'acem', 'patinho', 'coxao', 'lagarto', 'musculo', 'costela', 'cupim', 'alcatra', 'maminha', 'fraldinha', 'bife', 'linguica', 'salsicha', 'presunto', 'apresuntado', 'mortadela', 'salame', 'bacon', 'pernil', 'lombo', 'paleta', 'bisteca', 'copa lombo', 'charque', 'carne seca', 'peixe', 'tilapia', 'salmao', 'camarao', 'atum fresco', 'sardinha fresca', 'figado', 'mocoto', 'rabada', 'bucho', 'toucinho', 'panceta', 'joelho', 'orelha', 'pe de porco', 'coracao', 'moela', 'asa', 'tulipa', 'file', 'chester', 'peru', 'tender', 'fiesta']],
  ['Laticínios e ovos', ['leite condensado', 'creme de leite', 'leite em po', 'leite', 'iogurte', 'bebida lactea', 'manteiga', 'margarina', 'requeijao', 'queijo', 'mussarela', 'mucarela', 'parmesao', 'provolone', 'gorgonzola', 'ricota', 'cream cheese', 'nata', 'coalhada', 'chantilly', 'ovo', 'ovos', 'duzia de ovos', 'bandeja de ovos']],
  ['Hortifruti', ['banana', 'maca', 'laranja', 'limao', 'tangerina', 'mexerica', 'ponkan', 'abacaxi', 'mamao', 'melancia', 'melao', 'manga', 'pera', 'uva', 'morango', 'kiwi', 'pessego', 'ameixa', 'goiaba', 'maracuja', 'abacate', 'coco', 'tomate', 'cebola', 'alho', 'batata doce', 'batata', 'cenoura', 'beterraba', 'abobora', 'abobrinha', 'mandioca', 'aipim', 'inhame', 'cara', 'chuchu', 'pepino', 'pimentao', 'berinjela', 'jilo', 'quiabo', 'vagem', 'milho verde', 'alface', 'couve', 'brocolis', 'couve flor', 'repolho', 'rucula', 'agriao', 'espinafre', 'cheiro verde', 'salsinha', 'cebolinha', 'coentro', 'hortela', 'gengibre', 'cogumelo', 'champignon', 'cereja']],
  ['Bebidas', ['refrigerante', 'coca cola', 'coca', 'guarana', 'suco', 'nectar', 'cerveja', 'vinho', 'espumante', 'champagne', 'vodka', 'whisky', 'gin', 'cachaca', 'tequila', 'energetico', 'isotonico', 'agua mineral', 'agua de coco', 'agua', 'cha', 'cafe soluvel', 'achocolatado', 'toddy', 'nescau', 'leite fermentado', 'yakult', 'kombucha', 'sidra', 'licor', 'aperitivo']],
  ['Mercearia', ['arroz', 'feijao', 'macarrao', 'espaguete', 'penne', 'fusilli', 'farinha', 'fuba', 'acucar', 'adocante', 'cafe', 'oleo de soja', 'oleo', 'azeite', 'vinagre', 'sal', 'molho de tomate', 'molho', 'extrato de tomate', 'massa de tomate', 'milho', 'ervilha', 'palmito', 'azeitona', 'atum', 'sardinha', 'conserva', 'picles', 'maionese', 'ketchup', 'mostarda', 'temperos', 'tempero', 'caldo', 'fermento', 'aveia', 'granola', 'cereal', 'amendoim', 'castanha', 'nozes', 'passas', 'pipoca', 'canjica', 'quirera', 'lentilha', 'grao de bico', 'soja', 'tapioca', 'polvilho', 'amido', 'gelatina', 'pudim', 'biscoito', 'bolacha', 'wafer', 'chocolate', 'bombom', 'bala', 'chiclete', 'pirulito', 'doce de leite', 'goiabada', 'geleia', 'mel', 'creme de avela', 'pasta de amendoim', 'barra de cereal', 'salgadinho', 'chips', 'torrada', 'farofa', 'creme de milho']],
  ['Utilidades e casa', ['pilha', 'bateria', 'lampada', 'vela', 'fosforo', 'isqueiro', 'guardanapo', 'copo descartavel', 'prato descartavel', 'talher descartavel', 'papel aluminio', 'filme pvc', 'saco plastico', 'marmita', 'panela', 'frigideira', 'copo', 'prato', 'talher', 'faca', 'garfo', 'colher', 'pote', 'vasilha', 'balde', 'bacia', 'cabide', 'toalha', 'lencol', 'travesseiro', 'cobertor', 'chinelo', 'sandalia', 'meia', 'cueca', 'calcinha', 'camiseta', 'bermuda', 'calca', 'vestido', 'brinquedo', 'caderno', 'caneta', 'lapis', 'cola', 'tesoura', 'fita adesiva']],
]
const _catCache = new Map()
// Taxonomia grossa interna; a categoria que vale em toda tela é a
// ÚNICA de offer-categories.js (categoryOf abaixo). Principal não
// aparece mais para o usuário nem filtra nada sozinha.
function principalCategoryOf(product) {
  const key = String(product || '')
  if (_catCache.has(key)) return _catCache.get(key)
  const tokens = canonicalProduct(product).split(/[^a-z0-9]+/).filter(Boolean)
  // Exceções de frase inteira antes do genérico (auditoria 23/12): sem
  // isto, "maçã de peito" (carne) caía em Hortifruti por "maçã", batata
  // palha/chips e farofa idem, suco de uva e água de coco viravam fruta.
  const EXCEPTIONS = [['maca peito', 'Carnes e frios'],
    ['batata palha', 'Mercearia'], ['batata chips', 'Mercearia'],
    ['doce pessego', 'Mercearia'], ['molho tomate', 'Mercearia'],
    ['uva passa', 'Mercearia'], ['farofa', 'Mercearia'],
    ['suco uva', 'Bebidas'], ['agua coco', 'Bebidas'],
    ['cha gelado', 'Bebidas'],
    ['biscoito champagne', 'Mercearia'], ['bolacha champagne', 'Mercearia']]
  for (const [phrase, c] of EXCEPTIONS) {
    const wt = phrase.split(' ')
    for (let i = 0; i + wt.length <= tokens.length; i++)
      if (wt.every((t, j) => tokens[i + j] === t)) { _catCache.set(key, c); return c }
  }
  let cat = 'Outros'
  outer: for (const [c, words] of CATEGORIES) {
    for (const w of words) {
      const wt = w.split(' ')
      for (let i = 0; i + wt.length <= tokens.length; i++) {
        // última palavra da chave pode vir no plural ("bananas", "ovos"):
        // prefixo só com 4+ letras e resto curto, para não casar palavra
        // diferente que só começa igual.
        const hit = wt.every((t, j) => {
          const tok = tokens[i + j]
          if (tok === t) return true
          return j === wt.length - 1 && (tok === t + 's' || tok === t + 'es')
        })
        if (hit) { cat = c; break outer }
      }
    }
  }
  _catCache.set(key, cat)
  return cat
}

// Categoria ÚNICA da oferta (23/12): uma só, a que mais se adequa ao
// produto, igual na lista, filtro, fila, prévia, prompt, legenda, aba
// Ofertas e Dashboard. Chester é Natal e só Natal; farofa é Mercearia.
const _singleCatCache = new Map()
function classificationOf(product, override) {
  const key = `${String(product || '')}|${override || ''}`
  if (!_singleCatCache.has(key)) {
    if (_singleCatCache.size > 20000) _singleCatCache.clear()
    _singleCatCache.set(key,
      classifyOffer(product, principalCategoryOf(product), override))
  }
  return _singleCatCache.get(key)
}
function categoryOf(product, override) {
  return classificationOf(product, override).category || QUARANTINE
}
const offerCategoryHTML = (o) => {
  const c = classificationOf(o.product, o.categoryOverride)
  if (c.quarantine) return `<span class="badge warn" title="Sem categoria principal: fora de seleção e arte até classificar">⚠️ ${esc(QUARANTINE)}</span>`
  return `<span class="badge info" title="Categoria principal única da oferta">${esc(c.category)}${c.subcategory ? ` · ${esc(c.subcategory)}` : ''}</span>` +
    c.occasions.map((t) => ` <span class="badge ok" title="Etiqueta de ocasião (não é categoria)">🎄 ${esc(t)}</span>`).join('')
}

let _groupsCache = { key: '', value: null }
function groups(onlyValid = true) {
  const ck = `${dataVersion}|${currentRegion}|${onlyValid}|${todayISO()}`
  if (_groupsCache.key === ck) return _groupsCache.value
  const map = new Map()
  for (const o of regionOffers()) {
    if (!isComparable(o)) continue // condição/alerta: fora da comparação
    if (onlyValid && !isValid(o)) continue
    const k = groupKey(o)
    if (!map.has(k)) map.set(k, [])
    map.get(k).push(o)
  }
  const value = [...map.values()].map((offers) => {
    const sorted = [...offers].sort((a, b) => a.price - b.price)
    const best = sorted[0], worst = sorted[sorted.length - 1]
    // Rival é o 2º menor preço, de OUTRO mercado (pedido de 23/12):
    // comparação é 1º contra 2º colocado, não contra o mais caro, que
    // inflava a "economia". Sem segundo mercado, rival = o próprio best
    // e a economia é zero (nada de comparar consigo mesmo).
    // Economia anunciada só da MESMA marca quando o destaque tem marca
    // (auditoria Pérgola 25/12); outra marca é alternativa ≠ marca,
    // visível mas sem virar "economize" do mesmo produto.
    const sameBrand = (o) => !brandKey(best.brand) || brandKey(o.brand) === brandKey(best.brand)
    const rival = sorted.find((o) => o.marketId !== best.marketId && sameBrand(o)) || best
    const altBrand = sorted.find((o) => o.marketId !== best.marketId && !sameBrand(o)) || null
    // Piso do comparativo (23/12): abaixo de R$ 0,50 e 2% não é
    // "economize" em lugar nenhum — saving/savingPct zeram e nenhuma
    // soma/badge conta centavos como economia (selection-rules.js).
    const cmp = rival === best ? { saving: 0, savingPct: 0, valid: false, rawSaving: 0 }
      : comparisonSaving(best.price, rival.price)
    // Preço condicionado/variante não especificada menor que o rival:
    // visível fora do ranking avulso, nunca excluído em silêncio.
    const outside = onlyValid ? lowerOutsideGroup(best,
      regionOffers().filter((o) => isValid(o)),
      rival !== best ? rival.price : null) : []
    return { product: best.product, qty: best.qty, unit: best.unit, offers: sorted, best, worst, rival, altBrand, outside,
      saving: cmp.saving, savingPct: cmp.savingPct,
      comparisonValid: cmp.valid, rawSaving: cmp.rawSaving,
      markets: new Set(sorted.map((o) => o.marketId)).size }
  }).sort((a, b) => b.savingPct - a.savingPct)
  _groupsCache = { key: ck, value }
  return value
}
const comparedGroups = () => groups(true).filter((g) => g.markets >= 2)
const potentialSaving = (comp) => (comp || comparedGroups()).reduce((a, g) => a + g.saving, 0)

function wishMatches(w) {
  const term = canonicalProduct(w.term)
  return regionOffers().filter((o) => isValid(o) && isComparable(o) && canonicalProduct(o.product, o.brand, o.qty, o.unit).includes(term)
    && (!w.qty || Number(o.qty) === Number(w.qty))
    && (!w.maxPrice || o.price <= Number(w.maxPrice)))
    // Sem quantidade fixada, o menor preço ABSOLUTO premiava embalagem
    // pequena: ordena pelo preço por kg/L/unidade normalizado.
    .sort((a, b) => (w.qty ? a.price - b.price : unitPriceNorm(a) - unitPriceNorm(b) || a.price - b.price))
}
let loadingCount = 0
let loadingShownAt = 0
let loadingHideTimer = null
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const LOADING_MIN_MS = () => 0 // sem espera artificial: overlay só enquanto há trabalho real
// Mascotes revelados revezam no loading: Lupi (anfitrião), Faro
// (farejador) e Olívia (a analista, olho vivo — revelada em 19/12).
// Cada mascote carrega do seu jeito: Lupi (anfitrião, a lupa da logo) recebe
// e amplia os preços; Faro (farejador) fareja ofertas; Olívia (a analista,
// olho vivo) confere histórico e veredito. Animação e frase combinam com o papel.
// Biblioteca de animações dos mascotes (public/anim/): vídeo curto em loop
// fluido por contexto; com prefers-reduced-motion vira o poster estático.
const ANIM_VERSION = { 'lupi-ampliando': 'lupi-ampliando-v2' } // asset trocado = nome novo: /anim tem cache imutavel
function mascotAnim(name, cls = '', eager = false) {
  name = ANIM_VERSION[name] || name
  // Moldura fixa: borda da paleta, cantos arredondados, aspect-ratio,
  // overflow hidden e safe-padding; mídia em contain, nunca cortada.
  if (reducedMotion()) return `<span class="mascot-frame ${cls}"><img src="/anim/${name}.jpg" alt="" loading="lazy" decoding="async"></span>`
  // eager (abertura/loading): preload="auto" + play() explícito — com
  // preload="none" o autoplay não carregava e o mascote ficava estático
  // no poster (relato de Jackson em 21/12). Fora da abertura, preload="none"
  // + IntersectionObserver economiza CPU/bateria.
  return `<span class="mascot-frame ${cls}"><video class="mascot-video" src="/anim/${name}.mp4" poster="/anim/${name}.jpg" muted loop playsinline preload="none"${eager ? ' data-eager-play="1"' : ''} aria-hidden="true"></video></span>`
}
function playEagerMascots(root = document) {
  root.querySelectorAll('video[data-eager-play]').forEach((v) => {
    const tryPlay = () => v.play?.().catch(() => {})
    tryPlay(); v.addEventListener('canplay', tryPlay, { once: true })
  })
}
const LOADING_MASCOTS = [
  { anims: ['lupi-ampliando', 'lupi-comemorando', 'lupi-acenando', 'lupi-etiqueta-brilhando', 'lupi-aviso-preco', 'lupi-cofrinho-economia', 'lupi-mapa-mercados'], img: '/lupi-loading.png', cls: 'lupi-zoom', role: 'Lupi · o anfitrião 🔎',
    phrases: ['Lupi está ampliando os preços na lupa pra você...',
      'Lupi está conferindo cada preço de pertinho...',
      'Lupi está preparando a casa pra você economizar...'] },
  { anims: ['faro-farejando', 'faro-correndo-sacola', 'faro-economizou', 'faro-rastro-moedas', 'faro-compara-etiquetas', 'faro-prateleira-achado', 'faro-cupom-danca'], img: '/faro-loading.png', cls: 'faro-sniff', role: 'Faro · o farejador 🦊',
    phrases: ['Faro está farejando ofertas nos mercados...',
      'Faro farejou cheiro de preço baixo...',
      'Faro está farejando onde está mais barato...'] },
  { anims: ['olivia-olho-vivo', 'olivia-analisando', 'olivia-grafico-queda', 'olivia-veredito-real', 'olivia-calendario-historico', 'olivia-balanca-precos'], img: '/olivia-loading.png', cls: 'olivia-blink', role: 'Olívia · a analista 🦉',
    phrases: ['Olívia está de olho vivo no histórico de preços...',
      'Olívia, a analista, está conferindo se a oferta é de verdade...',
      'Olívia está analisando os números com olho vivo...'] },
]
let loadingTurn = Math.floor(Math.random() * LOADING_MASCOTS.length)
let loadingDelayTimer = null, loadingPendingLabel = ''
function showLoading(label = 'Carregando...') {
  loadingCount++
  loadingPendingLabel = label
  if (loadingHideTimer) { clearTimeout(loadingHideTimer); loadingHideTimer = null }
  // Overlay só se o trabalho passar de 450ms: retorno de aba e clique
  // rápido não ganham animação de mascote na cara do usuário.
  if (!document.querySelector('.loading-overlay') && !loadingDelayTimer) {
    loadingDelayTimer = setTimeout(() => { loadingDelayTimer = null; if (loadingCount > 0) paintLoading(loadingPendingLabel) }, 450)
    return
  }
  if (!document.querySelector('.loading-overlay')) return
  paintLoading(label)
}
function paintLoading(label = 'Carregando...') {
  let el = document.querySelector('.loading-overlay')
  if (!el) {
    const mascot = LOADING_MASCOTS[loadingTurn++ % LOADING_MASCOTS.length]
    const phrase = mascot.phrases[Math.floor(Math.random() * mascot.phrases.length)]
    el = document.createElement('div')
    el.className = 'loading-overlay'
    const anim = mascot.anims[Math.floor(loadingTurn / LOADING_MASCOTS.length) % mascot.anims.length]
    el.innerHTML = `<div class="loading-card">${mascotAnim(anim, 'loading-anim', true)}
      <span class="loading-role">${mascot.role}</span>
      <b class="loading-label"></b><p class="loading-phrase">${phrase}</p><div class="loading-bar"><div></div></div></div>`
    document.body.appendChild(el); playEagerMascots(el)
    loadingShownAt = Date.now()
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
  const peeks = [
    { anim: 'lupi-ampliando', msg: '🔎 Lupi espiou você clicando na logo!' },
    { anim: 'faro-achou-oferta', msg: '🦊 Faro farejou você clicando na logo!' },
    { anim: 'olivia-olho-vivo', msg: '🦉 Olívia piscou pra você: olho vivo!' },
  ]
  mascotPeek(peeks[peekTurn++ % peeks.length])
})
function mascotPeek({ img, anim, msg }) {
  document.querySelector('.mascot-peek')?.remove()
  const el = document.createElement('div')
  el.className = 'mascot-peek'
  el.innerHTML = `${anim ? mascotAnim(anim, 'peek-anim') : `<img src="${img}" alt="">`}<span>${esc(msg)}</span>`
  document.body.appendChild(el)
  setTimeout(() => el.classList.add('show'), 30)
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 400) }, 3600)
}
function hideLoading() {
  loadingCount = Math.max(0, loadingCount - 1)
  if (!loadingCount && loadingDelayTimer) { clearTimeout(loadingDelayTimer); loadingDelayTimer = null }
  if (loadingCount) return
  const wait = LOADING_MIN_MS() - (Date.now() - loadingShownAt)
  const remove = () => { loadingHideTimer = null; if (!loadingCount) document.querySelector('.loading-overlay')?.remove() }
  if (wait > 0) { clearTimeout(loadingHideTimer); loadingHideTimer = setTimeout(remove, wait) } else remove()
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

// ---------- Gerar folheto no Gemini (admin, 26/12/2026) ----------
// Ofertas sem imagem: kit prompt+legenda p/ Gemini Plus, sem API de imagem.
const illustrativeIds = () => { try { return new Set(JSON.parse(localStorage.getItem('pricelens-illustrative') || '[]')) } catch { return new Set() } }
const markIllustrative = (id) => { const set = illustrativeIds(); set.add(id); localStorage.setItem('pricelens-illustrative', JSON.stringify([...set])) }
const illustrativeSeal = (o) => o.crop && illustrativeIds().has(o.id) ? '<span class="badge warn" title="Imagem ilustrativa gerada por IA — não é foto do folheto original" aria-label="Imagem ilustrativa gerada por IA">🤖 imagem ilustrativa</span>' : ''
function openGeminiKit(offers, market) {
  if (!isAdmin() || !offers.length) return
  const kit = buildGeminiFlyerKit({ offers, market })
  const { modal, close } = openCommunityModal(`
    <h3 style="margin-top:0">🎨 Gerar folheto no Gemini — ${esc(market)}</h3>
    <p class="small muted">${kit.count} oferta(s) sem imagem. Anexe no Gemini o layout aprovado + a folha do mascote, cole o prompt, gere e anexe a imagem de volta aqui. Ela entra com selo <b>imagem ilustrativa</b>.</p>
    <label>Prompt (template travado)</label><textarea id="gk-prompt" rows="10" style="width:100%">${esc(kit.prompt)}</textarea>
    <div class="row"><button class="btn narrow" id="gk-copy-prompt">Copiar prompt</button>
    <button class="btn ghost narrow" id="gk-download">Baixar kit (.txt)</button></div>
    <label>Legenda pronta</label><textarea id="gk-caption" rows="7" style="width:100%">${esc(kit.caption)}</textarea>
    <div class="row"><button class="btn narrow" id="gk-copy-caption">Copiar legenda</button></div>
    ${offers.length === 1 ? `<label>Anexar imagem gerada (selo ilustrativo automático)</label>
    <input type="file" id="gk-file" accept="image/*">` : '<p class="small muted">Para anexar imagem, use o botão individual na oferta.</p>'}
    <div class="row"><button class="btn ghost narrow" data-close-community>Fechar</button></div>`)
  const copy = async (id, msg) => { await navigator.clipboard.writeText(modal.querySelector(id).value); toast(msg) }
  modal.querySelector('#gk-copy-prompt').onclick = () => copy('#gk-prompt', 'Prompt copiado. Cole no Gemini com layout + mascote.')
  modal.querySelector('#gk-copy-caption').onclick = () => copy('#gk-caption', 'Legenda copiada.')
  modal.querySelector('#gk-download').onclick = () => {
    const blob = new Blob([kit.prompt + '\n\n--- LEGENDA ---\n' + kit.caption], { type: 'text/plain' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob)
    a.download = 'pricelens-kit-gemini-' + market.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.txt'; a.click()
  }
  const file = modal.querySelector('#gk-file')
  if (file) file.onchange = () => {
    const f = file.files[0]; if (!f) return
    const reader = new FileReader()
    reader.onload = async () => {
      const o = offers[0]; o.crop = await uploadImage(reader.result, `crops/${o.id}.jpg`)
      markIllustrative(o.id)
      if (sb && !String(o.crop).startsWith('data:')) await sb.from('offers').update({ crop_url: o.crop }).eq('id', o.id)
      save(); close(); render(); toast('Imagem anexada com selo de imagem ilustrativa.')
    }
    reader.readAsDataURL(f)
  }
}
document.addEventListener('click', (e) => {
  const one = e.target.closest('[data-gemini-offer]')
  if (one && isAdmin()) { const o = S.offers.find((x) => x.id === one.dataset.geminiOffer); if (o) openGeminiKit([o], marketName(o.marketId)); return }
  const all = e.target.closest('[data-gemini-all-missing]')
  if (all && isAdmin()) {
    const groups = groupMissingByMarketDay(regionOffers().filter(isValid), marketName)
    if (!groups.length) { toast('Nenhuma oferta vigente sem imagem.'); return }
    const g = groups[0]
    if (groups.length > 1) toast(`Gerando o primeiro grupo: ${g.market} (${g.offers.length}). Repita para os próximos.`)
    openGeminiKit(g.offers, g.market)
  }
})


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
  grafico: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
}
const icon = (name, cls = 'ic-svg') =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ''}</svg>`

// ---------- navegação ----------
let view = 'landing'
let ui = { q: '', offersQ: '', offersMarket: '', offersCat: '', offersSort: 'economia', onlyValid: true, offersMode: 'grade',
  bestQ: '', bestCat: '', bestMarket: '', bestSort: 'pct', bestCount: 0, bestLimit: 24, offersLimit: 30, onlyDiscount: false, flyerQ: '', flyerMarket: '', newTab: 'foto',
  marketFilter: '', listQ: '', flyersLimit: 20, authTab: 'google', authMode: 'entrar', people: 2, recipeMode: 'contendo', noBeefFish: true }
// 4º item = rótulo curto da barra inferior mobile (9 itens do admin
// precisam caber na largura do celular sem rolar nem cortar).
const NAV = [
  ['inicio', 'inicio', 'Dashboard', 'Início'], ['melhores', 'trofeu', 'Comparativo', 'Comparar'],
  ['ofertas', 'etiqueta', 'Ofertas', 'Ofertas'], ['folhetos', 'camera', 'Folhetos', 'Folhetos'],
  ['mercados', 'loja', 'Merc.', 'Merc.'], ['lista', 'lista', 'Lista', 'Lista'],
  ['ceia', 'ceia', 'Ceia', 'Ceia'], ['estudio', 'instagram', 'Prompts', 'Prompts'],
  ['novo', 'mais', 'Novo', 'Novo'],
]
// Visitante (sem login): acesso extremamente restrito para induzir o
// cadastro — só Dashboard resumido com poucas ofertas em destaque e a
// tela de entrar. Lista, desejos, histórico completo, folhetos detalhados,
// ranking completo e receitas são de quem tem conta (grátis).
const isVisitor = () => supaConfigured && authReady && !currentUser
const VISITOR_VIEWS = ['landing', 'inicio', 'conta']
const VISITOR_FEATURED = 6
function go(v, extra = {}) {
  if (isVisitor() && !VISITOR_VIEWS.includes(v)) {
    toast('Crie sua conta grátis para ver tudo: todas as ofertas, ranking de economia, histórico e sua lista de desejos.')
    v = 'conta'
  }
  if (v === 'novo' && !isAdmin()) { toast('Cadastrar ofertas é só para o administrador.'); v = currentUser ? 'inicio' : 'conta' }
  if (v === 'estudio' && !isAdmin()) { toast('O Estúdio de Prompts é só para o administrador.'); v = currentUser ? 'inicio' : 'conta' }
  view = v; trackPageView(v); Object.assign(ui, extra); ui.bestLimit = BEST_BATCH; ui.offersLimit = OFFERS_BATCH; ui.flyersLimit = 20
  if (['folhetos', 'mercados', 'novo'].includes(v)) ensureArchiveData()
  if (infiniteTimer) { clearTimeout(infiniteTimer); infiniteTimer = null; infiniteLoading = false; hideInfinitePill(true) }
  // Troca de tela é render síncrono local: sem overlay nem espera.
  render(); window.scrollTo(0, 0)
}
const visibleNav = () => isVisitor()
  ? NAV.filter(([v]) => v === 'inicio')
  : NAV.filter(([v]) => (v !== 'novo' && v !== 'estudio') || isAdmin())

// ---------- rolagem infinita (lotes, estilo rede social) ----------
const BEST_BATCH = 24
const OFFERS_BATCH = 30
const INFINITE_MIN_MS = 0 // lote entra na hora; sem animação segurando a rolagem
let infiniteObserver = null
let infiniteAppend = {} // kind -> (from,to)=>html do lote (append, sem remontar)
const searchTimers = {}
function debounceSearch(id, apply) {
  clearTimeout(searchTimers[id])
  searchTimers[id] = setTimeout(() => {
    apply(); render()
    const n = document.getElementById(id)
    if (n) { n.focus(); try { n.setSelectionRange(n.value.length, n.value.length) } catch {} }
  }, 250)
}
let infiniteLoading = false
let infiniteTimer = null
function infiniteFooter(kind, shown, total) {
  if (!total) return ''
  if (shown < total) return `<div class="infinite-sentinel" data-infinite="${kind}" data-shown="${shown}" data-total="${total}" role="status">
    <span>Carregando mais ofertas… <b>${shown} de ${total}</b></span></div>`
  return total > (kind === 'best' ? BEST_BATCH : kind === 'flyers' ? 20 : OFFERS_BATCH)
    ? `<div class="infinite-end">Tudo carregado: ${pl(total,'item','itens')} no total.</div>` : ''
}
// Pílula flutuante do Faro: fixa acima da barra inferior (mobile) para o
// usuário realmente ver a animação enquanto o próximo lote entra.
function showInfinitePill(shown, total) {
  hideInfinitePill(true)
  const pill = document.createElement('div')
  pill.id = 'infinite-pill'
  pill.className = 'infinite-pill'
  pill.setAttribute('role', 'status')
  pill.innerHTML = `<span>Carregando mais ofertas… <b>${shown} de ${total}</b></span>`
  document.body.appendChild(pill)
  requestAnimationFrame(() => pill.classList.add('show'))
}
function hideInfinitePill(instant = false) {
  const pill = document.getElementById('infinite-pill')
  if (!pill) return
  if (instant) { pill.remove(); return }
  pill.classList.remove('show')
  setTimeout(() => pill.remove(), 320)
}
function setupInfinite() {
  if (infiniteObserver) { infiniteObserver.disconnect(); infiniteObserver = null }
  const sentinel = document.querySelector('[data-infinite]')
  if (!sentinel || !('IntersectionObserver' in window)) return
  infiniteObserver = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting) || infiniteLoading) return
    infiniteLoading = true
    const kind = sentinel.dataset.infinite
    showInfinitePill(sentinel.dataset.shown, sentinel.dataset.total)
    // Segura o lote pelo tempo mínimo da animação; a rolagem continua livre
    // e a sentinela reserva espaço no fim da lista, sem travar nem duplicar.
    infiniteTimer = setTimeout(() => {
      infiniteTimer = null
      infiniteLoading = false
      if (!sentinel.isConnected) { hideInfinitePill(); return } // trocou de tela/filtro
      const shown = Number(sentinel.dataset.shown) || 0
      const total = Number(sentinel.dataset.total) || 0
      const batch = kind === 'best' ? BEST_BATCH : kind === 'flyers' ? 20 : OFFERS_BATCH
      const to = Math.min(total, shown + batch)
      const append = infiniteAppend[kind]
      const container = document.querySelector(`[data-infinite-list="${kind}"]`)
      if (append && container && to > shown) {
        container.insertAdjacentHTML('beforeend', append(shown, to))
        if (kind === 'best') ui.bestLimit = to
        else if (kind === 'flyers') ui.flyersLimit = to
        else ui.offersLimit = to
        sentinel.outerHTML = infiniteFooter(kind, to, total)
        bind(); setupInfinite(); setupVideoVisibility()
      } else {
        if (kind === 'best') ui.bestLimit += BEST_BATCH
        else if (kind === 'flyers') ui.flyersLimit += 20
        else ui.offersLimit += OFFERS_BATCH
        const y = window.scrollY; render(); window.scrollTo(0, y)
      }
      hideInfinitePill()
    }, INFINITE_MIN_MS)
  }, { rootMargin: '320px 0px' })
  infiniteObserver.observe(sentinel)
}

// Estúdio de Prompts (admin): só gera o prompt do Top para o Gemini (sem gerar imagem).
// Estúdio (admin) fora do bundle inicial: só baixa ao abrir a tela.
let studio = null, studioLoading = null
function ensureStudio() {
  loadAuditConfirmedIds()
  if (studio) return Promise.resolve(studio)
  if (!studioLoading) studioLoading = import('./instagram-studio.js').then(({ createInstagramStudio }) => {
    studio = createInstagramStudio({
      getOffers: () => regionOffers(), getMarkets: () => regionMarkets(), marketName, money, esc,
      todayISO, fmtDate, isValid, normalizeValidity, addDays: (n) => addDays(n),
      groups, categoryOf, classificationOf, discountPct, priceVerdict, ghostOfferScore, toast, pl,
      getSb: () => sb, isAdmin,
      // Auditoria do Estúdio reusa o visualizador da aba Ofertas
      // (mesma página/zoom/destaque), com painel de correção do admin.
      auditOffer: (offerId) => openOfferAudit(offerId),
      isAuditConfirmed: (offerId) => auditConfirmedIds.has(offerId),
      render: () => render(),
    })
    if (view === 'estudio') render()
    return studio
  }).catch((e) => { studioLoading = null; console.error('estúdio falhou', e); toast('Não consegui abrir o Estúdio agora.'); return null })
  return studioLoading
}
let studioPreloadScheduled = false
function preloadStudio() {
  if (studio || studioLoading || studioPreloadScheduled || !isAdmin()) return
  studioPreloadScheduled = true
  // Pre-carga so bem depois da primeira tela util: nao competir com o
  // boot/F5 (parse do chunk do Estudio na thread principal).
  const run = () => { studioPreloadScheduled = false; ensureStudio() }
  setTimeout(() => {
    if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 10000 })
    else run()
  }, 15000)
}
const studioView = () => {
  if (!studio) { ensureStudio(); return `<h1>Estúdio de Prompts</h1>
    <div class="studio-clean" role="status" aria-label="Carregando o Estúdio">
      <div class="card"><div class="skeleton-lines"><span></span><span></span><span></span><span></span><span></span></div></div>
      <div class="card"><div class="skeleton-lines"><span></span><span></span><span></span><span></span></div>
      <p class="small muted">Abrindo o Estúdio…</p></div></div>` }
  return studio.viewHTML()
}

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
  `Oi! Tô usando o PriceLens.AI pra comparar os preços dos mercados de ${regionLabel()} e região e pagar menos nas compras. Compara antes de ir ao mercado: ${shareLink()}`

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
    <button class="btn center" id="sug-send">Enviar sugestão</button>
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
// Selo simples de apoiador (reconhecimento, sem benefício pago prometido).
function supporterBadge(row, i) {
  if (i === 0) return '<span class="supporter-badge gold">👑 Top apoiador</span>'
  if (i < 3) return '<span class="supporter-badge gold">🏅 Apoiador destaque</span>'
  if (Number(row.contributions) >= 3) return '<span class="supporter-badge">💛 Apoiador fiel</span>'
  return '<span class="supporter-badge">💛 Apoiador</span>'
}
function supporterLabel(row, used) {
  if (row.name) return row.name
  let idx = Math.abs(Number(row.anon_seed) || 0) % ANON_LABELS.length
  while (used.has(ANON_LABELS[idx])) idx = (idx + 1) % ANON_LABELS.length
  used.add(ANON_LABELS[idx])
  return ANON_LABELS[idx]
}
function topSupportersHTML(summary) {
  const top = Array.isArray(summary.top_supporters) ? summary.top_supporters : []
  // Premium sempre, mesmo antes do primeiro apoio: o trono vazio convida.
  if (!top.length) return `<div class="support-ranking gold-frame">
    <div class="gold-frame-head"><span aria-hidden="true">👑</span>
      <div><b>Maiores apoiadores</b>
      <small>O trono de ouro está esperando o primeiro apoiador ✨</small></div>
      <span aria-hidden="true">✨</span></div>
    <ol>
      <li class="podium podium-1 support-empty-slot"><span class="rank-pos">🥇</span>
        <span class="rank-name">Seu nome pode estrear aqui, em ouro</span><b class="rank-total">—</b></li>
      <li class="podium podium-2 support-empty-slot"><span class="rank-pos">🥈</span>
        <span class="rank-name">Apoiador destaque</span><b class="rank-total">—</b></li>
      <li class="podium podium-3 support-empty-slot"><span class="rank-pos">🥉</span>
        <span class="rank-name">Apoiador destaque</span><b class="rank-total">—</b></li>
    </ol>
    <p class="small muted">Quem apoia escolhe como aparece: apelido carinhoso de anônimo, só o primeiro nome ou nome completo. E-mail nunca é mostrado.</p>
  </div>`
  const medals = ['🥇', '🥈', '🥉']
  const used = new Set()
  return `<div class="support-ranking gold-frame">
    <div class="gold-frame-head"><span aria-hidden="true">👑</span>
      <div><b>Maiores apoiadores</b>
      <small>Quem mantém o PriceLens.AI no ar merece destaque em ouro</small></div>
      <span aria-hidden="true">✨</span></div>
    <ol>${top.map((r, i) => `<li class="${i < 3 ? 'podium podium-' + (i + 1) : ''}">
      <span class="rank-pos">${medals[i] || `${i + 1}º`}</span>
      <span class="rank-name">${esc(supporterLabel(r, used))} ${supporterBadge(r, i)}${Number(r.contributions) > 1
        ? ` <small class="muted">(${r.contributions} apoios)</small>` : ''}</span>
      <b class="rank-total">${money(r.total)}</b>
    </li>`).join('')}</ol>
    <p class="small muted">Cada apoiador escolhe como aparece: apelido carinhoso de anônimo, só o primeiro nome ou nome completo. E-mail nunca é mostrado.</p>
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
    ${reducedMotion()
      ? '<img class="celebrate-trio" src="/trio-festa.webp" alt="Lupi, Faro e Olívia festejando">'
      : `<video class="celebrate-trio" src="/trio-festa.mp4" poster="/trio-festa.webp"
      autoplay muted loop playsinline preload="none"
      aria-label="Lupi, Faro e Olívia festejando"></video>`}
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

// Metas mensais de investimento do apoio (valores pesquisados nas páginas
// oficiais em 19/12/2026; USD convertido pela PTAX de venda de 18/12/2026,
// US$ 1 = R$ 5,6807, sem IOF/impostos do cartão). Não são necessariamente
// gastos atuais: são as metas para manter e evoluir o projeto. As barrinhas
// preenchem em cascata com o arrecadado no mês, na ordem: IA (crítico),
// banco de dados, domínio/e-mail, hospedagem/agente. Domínio e e-mail
// entraram em 20/12/2026 (decisão de Jackson: domínio próprio e cota de
// e-mail considerável para a newsletter diária das melhores ofertas).
// Escolha: Resend — marketing cobrado por contatos com envios ilimitados
// (newsletter diária para até 5.000 contatos por US$ 40/mês) e o
// transacional gratuito (3.000/mês, 100/dia) cobre confirmação de conta
// e recuperação de senha até a base crescer; domínio .com.br no
// Registro.br, R$ 40/ano.
const SUPPORT_GOALS = [
  { group: '🤖 Ferramentas de IA — crítico', critical: true, items: [
    { name: 'Gemini — Google AI Pro', target: 96.99, note: 'R$ 96,99/mês · lê os folhetos e gera as artes', link: 'https://gemini.google/br/subscriptions/?hl=pt-BR', linkLabel: 'gemini.google/preços' },
    { name: 'Claude Pro — Anthropic', target: 110, note: 'R$ 110/mês no plano mensal (preço para o Brasil, sem impostos) · no anual: R$ 1.100 de uma vez, ≈R$ 92/mês', link: 'https://claude.com/pricing', linkLabel: 'claude.com/pricing' },
    { name: 'ChatGPT Plus — OpenAI', target: 99.90, note: 'R$ 99,90/mês (preço para o Brasil) · só mensal, sem plano anual', link: 'https://chatgpt.com/pricing', linkLabel: 'chatgpt.com/pricing' },
  ] },
  { group: '🗄️ Banco de dados', items: [
    { name: 'Supabase Pro', target: 142.02, note: 'US$ 25/mês (≈R$ 142,02) · backup diário e sem pausar (hoje no gratuito)', link: 'https://supabase.com/pricing', linkLabel: 'supabase.com/pricing' },
  ] },
  { group: '🌐 Domínio e e-mail', items: [
    { name: 'Domínio próprio .com.br — Registro.br', target: 3.33, note: 'R$ 40/ano (≈R$ 3,33/mês) · endereço próprio do site e dos e-mails, sem depender de @gmail.com', link: 'https://registro.br', linkLabel: 'registro.br' },
    { name: 'Resend — e-mail e newsletter', target: 227.23, note: 'US$ 40/mês (≈R$ 227,23) · newsletter diária das melhores ofertas para até 5.000 contatos, envios ilimitados; confirmação de conta e recuperação de senha no plano transacional gratuito (3.000/mês)', link: 'https://resend.com/pricing', linkLabel: 'resend.com/pricing' },
  ] },
  { group: '🖥️ Hospedagem / agente 24h', items: [
    { name: 'Hostinger — agente gerenciado (OpenClaw)', target: 38.99, note: 'R$ 38,99/mês no plano de 24 meses (renova a R$ 65,99/mês) · agente de IA sempre ativo', link: 'https://www.hostinger.com/br/ai-automation-apps', linkLabel: 'hostinger.com/agentes' },
  ] },
]
function supportGoalsHTML(monthNet) {
  let remaining = Math.max(0, Number(monthNet || 0))
  const total = SUPPORT_GOALS.flatMap((g) => g.items).reduce((a, i) => a + i.target, 0)
  const groups = SUPPORT_GOALS.map((g) => `
    <div class="support-goal-group${g.critical ? ' critical' : ''}">
      <b>${g.group}${g.critical ? ' <span class="badge exp">crítico</span>' : ''}</b>
      ${g.items.map((item) => {
        const filled = Math.min(item.target, remaining)
        remaining -= filled
        const pct = Math.min(100, (filled / item.target) * 100)
        return `<div class="support-goal">
          <div class="support-goal-head"><span><b>${esc(item.name)}</b>
            <a href="${item.link}" target="_blank" rel="noopener noreferrer">${esc(item.linkLabel)} ↗</a></span>
            <span class="narrow">${money(filled)} de ${money(item.target)}/mês (${pct.toFixed(0)}%)</span></div>
          <div class="support-bar" role="progressbar" aria-valuenow="${pct.toFixed(0)}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(item.name)}">
            <div style="width:${pct}%"></div></div>
          <p class="small muted">${esc(item.note)}</p>
        </div>`
      }).join('')}
    </div>`).join('')
  const overall = Math.min(100, (Number(monthNet || 0) / total) * 100)
  return `<div class="support-goals">
    <div class="support-goal-head"><b>🎯 Metas mensais para manter o projeto</b>
      <span class="narrow">${money(monthNet)} de ${money(total)}/mês (${overall.toFixed(0)}%)</span></div>
    <div class="support-bar support-bar-total"><div style="width:${overall}%"></div></div>
    <p class="small muted">As barrinhas preenchem conforme os apoios do mês entram, nesta ordem:
      primeiro as ferramentas de IA (crítico), depois banco de dados, domínio/e-mail e hospedagem/agente.
      Valores conferidos nas páginas oficiais em 21/12/2026: Gemini, Claude, ChatGPT, domínio e
      Hostinger já são preços em reais para o Brasil (Claude sem impostos; no anual ele cai para
      ≈R$ 92/mês, cobrados R$ 1.100 de uma vez). Supabase e Resend são em dólar, convertidos pela
      PTAX de venda de 18/12/2026 (US$ 1 = R$ 5,6807, sem IOF/impostos do cartão) — o valor final
      pode variar com o câmbio. Onde há plano anual, ele sai mais barato — a meta de longo prazo é assinar anual.</p>
    ${groups}
  </div>`
}
let supportSummaryCache = null
function supportSummaryHTML(summary) {
  if (!summary) return `<div class="support-ranking gold-frame support-loading" role="status" aria-label="Carregando o contador de apoios">
    <div class="gold-frame-head"><span aria-hidden="true">👑</span>
      <div><b>Maiores apoiadores</b><small>Carregando o contador de apoios… ✨</small></div>
      <span aria-hidden="true">✨</span></div>
    <div class="skeleton-lines" aria-hidden="true"><span></span><span></span><span></span></div></div>`
  const recent = Array.isArray(summary.recent_public) ? summary.recent_public : []
  return `
    <div class="support-counter">
      <div><span class="lbl">Total arrecadado</span><b>${money(summary.total_net)}</b></div>
      <div><span class="lbl">Apoiadores</span><b>${Number(summary.supporters || 0)}</b></div>
      <div><span class="lbl">Arrecadado neste mês</span><b>${money(summary.month_net)}</b></div>
    </div>
    ${supportGoalsHTML(summary.month_net)}
    ${topSupportersHTML(summary)}
    ${recent.length ? `<p class="small muted">Apoios recentes: ${recent.map((r) =>
      `${esc(r.name)} (${money(r.amount)})`).join(' · ')}</p>` : ''}
    <p class="small muted">O contador soma só apoios confirmados pelo Mercado Pago (Pix avulso e cada cobrança mensal paga da assinatura, sem duplicar). As taxas do Mercado Pago são descontadas no recebimento. Nome só aparece para quem autorizou.</p>`
}

// Seção de apoiadores praticamente no início da Dashboard: frame premium
// dourado sempre (mesmo sem nenhum apoio ainda), lista e botão Apoiar
// dentro da própria seção.
function supportersSectionHTML() {
  return `<section class="dash-sec supporters-sec"><h2 class="olivia-head">${mascotAnim('lupi-cofrinho-economia', 'olivia-head-anim')} 👑 Apoiadores em destaque</h2>
    <div class="support-home gold-frame">
      <div id="support-summary-home">${supportSummaryHTML(supportSummaryCache)}</div>
      <div class="support-home-actions">
        <button class="btn narrow support-btn" data-community="support">${icon('coracao')} Apoiar o projeto</button>
        <span class="small muted">Pix avulso ou assinatura mensal no cartão, a partir de R$ 1 — cancele quando quiser.</span>
      </div>
    </div>
  </section>`
}
async function preloadSupportSummary() {
  if (supportSummaryCache) return supportSummaryCache
  try {
    const r = await fetch('/api/support-summary')
    const data = await r.json().catch(() => null)
    if (r.ok && data) supportSummaryCache = data
  } catch { /* skeleton segura o lugar; nova tentativa ao abrir a tela */ }
  return supportSummaryCache
}
async function loadSupportInto(box) {
  if (!box || box.dataset.loaded) return
  box.dataset.loaded = '1'
  try {
    const data = supportSummaryCache || await preloadSupportSummary()
    if (!data) throw new Error('summary')
    box.innerHTML = supportSummaryHTML(data)
  } catch {
    box.innerHTML = '<div class="notice">Não consegui carregar o contador agora — ele volta em instantes.</div>'
  }
}
const loadSupportSummary = (modal) => loadSupportInto(modal.querySelector('#support-summary'))

// ---------- assinatura mensal de apoio (Mercado Pago) ----------
async function supportAuthHeaders() {
  const headers = { 'Content-Type': 'application/json' }
  if (sb && currentUser) {
    const { data } = await withTimeout(sb.auth.getSession(), 8000, 'sessao')
    if (data.session?.access_token) headers.Authorization = `Bearer ${data.session.access_token}`
  }
  return headers
}
const SUBSCRIPTION_STATUS_LABEL = {
  pending: '⏳ Aguardando concluir no Mercado Pago',
  authorized: '💛 Ativa — obrigado!',
  paused: '⏸️ Pausada no Mercado Pago',
  cancelled: 'Cancelada',
}
function mySubscriptionHTML(sub) {
  if (!sub) return `<p class="small muted">Você ainda não tem apoio mensal. Assine pelo botão
    <b>Apoiar o projeto</b>: qualquer valor a partir de R$ 1/mês, no cartão pelo Mercado Pago,
    e cancele a qualquer hora aqui mesmo, sem multa nem fidelidade.</p>`
  const failed = sub.status === 'authorized'
    && ['rejected', 'cancelled', 'charged_back'].includes(sub.lastPaymentStatus)
  return `<div class="support-subscription">
    <p><b>${money(sub.amount)}/mês</b> · ${esc(SUBSCRIPTION_STATUS_LABEL[sub.status] || sub.status)}
      ${sub.status === 'authorized' && sub.nextPaymentDate
        ? `<br><small class="muted">Próxima cobrança: ${fmtDate(sub.nextPaymentDate.slice(0, 10))}</small>` : ''}
      ${failed ? `<br><small class="muted">A última cobrança não foi aprovada pelo cartão — o Mercado Pago tenta de novo automaticamente. Confira o cartão na sua conta do Mercado Pago.</small>` : ''}
    </p>
    <div class="row" style="flex-wrap:wrap">
      ${sub.status === 'pending' && sub.checkoutUrl
        ? `<a class="btn narrow support-btn" href="${esc(sub.checkoutUrl)}">Continuar no Mercado Pago</a>` : ''}
      ${sub.status !== 'cancelled'
        ? `<button type="button" class="btn ghost narrow" data-cancel-subscription="${esc(sub.id)}">Cancelar assinatura</button>` : ''}
      <button type="button" class="linkbtn" data-refresh-subscription>Atualizar status</button>
    </div>
    ${sub.status !== 'cancelled'
      ? '<p class="small muted">Cancelar para as próximas cobranças na hora, sem multa. O que já foi cobrado não é estornado automaticamente.</p>' : ''}
  </div>`
}
async function loadMySubscriptionInto(box, { refresh = false } = {}) {
  if (!box) return
  if (!currentUser) {
    box.innerHTML = '<p class="small muted">Entre na sua conta para assinar o apoio mensal e gerenciar/cancelar quando quiser.</p>'
    return
  }
  box.innerHTML = '<p class="small muted">Consultando sua assinatura…</p>'
  try {
    const r = await fetch(`/api/support-subscription${refresh ? '?refresh=1' : ''}`,
      { headers: await supportAuthHeaders() })
    const out = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(out.error || 'subscription')
    const subs = Array.isArray(out.subscriptions) ? out.subscriptions : []
    const current = subs.find((x) => x.status !== 'cancelled') || subs[0] || null
    box.innerHTML = mySubscriptionHTML(current)
  } catch {
    box.innerHTML = '<p class="small muted">Não consegui consultar sua assinatura agora — tente de novo em instantes.</p>'
  }
  box.querySelector('[data-refresh-subscription]')?.addEventListener('click',
    () => loadMySubscriptionInto(box, { refresh: true }))
  box.querySelector('[data-cancel-subscription]')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget
    if (!confirm('Cancelar seu apoio mensal? As próximas cobranças param na hora, sem multa. Você pode assinar de novo quando quiser.')) return
    btn.disabled = true; btn.textContent = 'Cancelando…'
    try {
      const r = await fetch('/api/support-subscription', {
        method: 'POST', headers: await supportAuthHeaders(),
        body: JSON.stringify({ action: 'cancel', id: btn.dataset.cancelSubscription }),
      })
      const out = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(out.error || 'cancel')
      toast('Assinatura cancelada. Obrigado pelo tempo que apoiou! 💛')
      box.innerHTML = mySubscriptionHTML(out.subscription)
      box.querySelector('[data-refresh-subscription]')?.addEventListener('click',
        () => loadMySubscriptionInto(box, { refresh: true }))
    } catch (err) {
      toast(err.message || 'Não consegui cancelar agora. Tente de novo em instantes.')
      btn.disabled = false; btn.textContent = 'Cancelar assinatura'
    }
  })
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
    <div class="notice ok"><b>Qualquer valor é bem-vindo</b> — a partir de R$ 1, via <b>Pix avulso</b>
      ou <b>assinatura mensal no cartão</b> pelo Mercado Pago. A assinatura você
      <b>cancela a qualquer hora</b> aqui ou em Minha conta, sem multa nem fidelidade.</div>
    <p>Comparar preços e ver as ofertas segue acessível para todo mundo. Mas o PriceLens.AI tem custos reais: as <b>ferramentas de IA</b> que leem os folhetos e ajudam a evoluir o sistema, o banco de dados e a hospedagem. É o apoio da comunidade que mantém o projeto no ar e melhorando — veja abaixo para onde cada real vai, com link para a página de preços de cada serviço.</p>
    <div id="support-summary">${supportSummaryHTML(null)}</div>
    ${currentUser ? `<div class="support-my-subscription"><h3>Meu apoio mensal</h3>
      <div id="my-subscription"><p class="small muted">Consultando sua assinatura…</p></div></div>` : ''}
    <div id="support-flow">
      <label>Como você quer apoiar?</label>
      <div class="support-amounts" role="group" aria-label="Forma de apoio">
        <button type="button" class="chip support-mode active" data-mode="pix">Pix avulso</button>
        <button type="button" class="chip support-mode" data-mode="subscription">💳 Assinatura mensal</button>
      </div>
      <p class="small muted" id="support-mode-hint">Pix único, gerado nesta tela. Para assinar todo mês no cartão, toque em Assinatura mensal.</p>
      <label id="support-amount-label">Quanto você quer apoiar?</label>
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
      <fieldset class="support-display">
        <legend>Como você quer aparecer no ranking de apoiadores?</legend>
        <label><input type="radio" name="support-display" value="anon" checked>
          <span><b>Anônimo</b> — apelido carinhoso, sem meu nome (padrão)</span></label>
        <label><input type="radio" name="support-display" value="first">
          <span><b>Só meu primeiro nome</b> e o valor apoiado</span></label>
        <label><input type="radio" name="support-display" value="full">
          <span><b>Meu nome completo</b> e o valor apoiado</span></label>
        <p class="small muted">E-mail nunca aparece. A escolha mais recente é a que vale no ranking.</p>
      </fieldset>
      <input id="support-website" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"
        style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0">
      <div id="support-msg"></div>
      <button class="btn support-btn center" id="support-generate">Gerar Pix de apoio</button>
      <p class="small muted" id="support-payment-note">Pagamento via Mercado Pago, direto nesta tela. No seu banco, o recebedor aparece com o nome do responsável pelo projeto — confira antes de confirmar. Apoiar é voluntário e não muda o preço de nada nos mercados.</p>
    </div>
    ${fallbackChannel}
    <p class="small">Outra forma de apoiar que não custa nada: <button class="linkbtn" id="support-share">indicar o PriceLens.AI para um amigo</button> ou <button class="linkbtn" id="support-suggest">sugerir uma funcionalidade</button>.</p>`)

  loadSupportSummary(modal)
  loadMySubscriptionInto(modal.querySelector('#my-subscription'))
  let selectedAmount = 10
  let supportMode = 'pix'
  modal.querySelectorAll('.support-mode').forEach((b) => {
    b.onclick = () => {
      supportMode = b.dataset.mode
      modal.querySelectorAll('.support-mode').forEach((x) => x.classList.toggle('active', x === b))
      const sub = supportMode === 'subscription'
      modal.querySelector('#support-amount-label').textContent = sub
        ? 'Quanto você quer apoiar por mês?' : 'Quanto você quer apoiar?'
      modal.querySelector('#support-mode-hint').textContent = sub
        ? 'Cobrança mensal no cartão, feita pelo Mercado Pago. Você cadastra o cartão na página segura dele e cancela a qualquer hora aqui ou em Minha conta. Use o mesmo e-mail da sua conta do Mercado Pago.'
        : 'Pix único, gerado nesta tela. Para assinar todo mês no cartão, toque em Assinatura mensal.'
      modal.querySelector('#support-generate').textContent = sub
        ? 'Assinar apoio mensal' : 'Gerar Pix de apoio'
      modal.querySelector('#support-payment-note').textContent = sub
        ? 'Assinatura via Mercado Pago: o cartão é cadastrado na página dele e nunca passa pelo PriceLens.AI. Na fatura pode aparecer o nome do responsável pelo projeto. Cancelar é aqui mesmo, sem multa. Apoiar é voluntário e não muda o preço de nada nos mercados.'
        : 'Pagamento via Mercado Pago, direto nesta tela. No seu banco, o recebedor aparece com o nome do responsável pelo projeto — confira antes de confirmar. Apoiar é voluntário e não muda o preço de nada nos mercados.'
    }
  })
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
    if (supportMode === 'subscription' && !currentUser) {
      msg('Para assinar, entre ou crie sua conta grátis primeiro — é a conta que permite cancelar quando quiser.')
      return
    }
    btn.disabled = true
    btn.textContent = supportMode === 'subscription' ? 'Criando assinatura…' : 'Gerando Pix…'
    msg('')
    try {
      const headers = await supportAuthHeaders()
      if (supportMode === 'subscription') {
        const r = await fetch('/api/support-subscription', {
          method: 'POST', headers,
          body: JSON.stringify({
            amount, name, email,
            message: modal.querySelector('#support-message').value.trim(),
            displayMode: modal.querySelector('input[name="support-display"]:checked')?.value || 'anon',
            website: modal.querySelector('#support-website').value,
          }),
        })
        const out = await r.json().catch(() => ({}))
        if (!r.ok) {
          msg(out.code === 'support_not_configured'
            ? 'O canal de apoio está quase pronto — estamos ligando o recebimento. Volte em breve.'
            : (out.error || 'Não consegui criar a assinatura agora. Tente de novo em instantes.'))
          if (out.subscription) loadMySubscriptionInto(modal.querySelector('#my-subscription'))
          btn.disabled = false; btn.textContent = 'Assinar apoio mensal'
          return
        }
        const flow = modal.querySelector('#support-flow')
        flow.innerHTML = `
          <div class="support-qr">
            <b>Assinatura de ${money(amount)}/mês criada 💛</b>
            <p class="small">Falta só cadastrar o cartão na página segura do Mercado Pago.
              Use o <b>mesmo e-mail</b> informado aqui (${esc(email)}), senão a cobrança é recusada.
              Depois você volta para cá e pode cancelar a qualquer hora, sem multa.</p>
            <a class="btn support-btn" style="text-align:center;text-decoration:none"
              href="${esc(out.initPoint)}">Continuar no Mercado Pago</a>
            <button class="linkbtn" id="support-again">Voltar</button>
          </div>`
        flow.querySelector('#support-again').onclick = () => { stopPolling(); openSupportModal() }
        loadMySubscriptionInto(modal.querySelector('#my-subscription'))
        return
      }
      const r = await fetch('/api/support-pix', {
        method: 'POST', headers,
        body: JSON.stringify({
          amount, name, email,
          message: modal.querySelector('#support-message').value.trim(),
          displayMode: modal.querySelector('input[name="support-display"]:checked')?.value || 'anon',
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
      msg(supportMode === 'subscription'
        ? 'Não consegui criar a assinatura agora. Confira a conexão e tente de novo.'
        : 'Não consegui gerar o Pix agora. Confira a conexão e tente de novo.')
      btn.disabled = false
      btn.textContent = supportMode === 'subscription' ? 'Assinar apoio mensal' : 'Gerar Pix de apoio'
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
    <button class="btn center" id="rep-send">Enviar alerta para revisão</button>`)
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
      <button data-news-open role="menuitem">Novidades ✨${newsDot()}</button>
      ${isAdmin() ? '<button data-go="estudio" role="menuitem">Estúdio de Prompts</button>' : ''}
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
    <label class="region-head"><span aria-hidden="true">📍</span>
      <select data-region-select aria-label="Cidade/região">${regionOptionsHTML()}</select></label>
    ${profileMenu()}
  </header>
  ${alerts.length ? `<div class="notice"><b>Desejo encontrado!</b> ${alerts.map(({ w, m }) =>
    `${esc(m[0].product)} ${m[0].qty}${esc(m[0].unit)} por ${money(m[0].price)} no ${esc(marketName(m[0].marketId))} (${esc(validityLabel(m[0]))}; ${pl(m.length,'oferta casando','ofertas casando')} em ${pl(new Set(m.map((o) => o.marketId)).size,'mercado','mercados')})`).join(' · ')}
    <button class="linkbtn" data-go="lista">Ver lista e desejos ›</button></div>` : ''}
  <div id="geo-alert"></div>`
}
function sidebar() {
  return `<aside class="sidebar">
    <div class="side-brand"><img class="logo-img" src="/logo.webp" alt="PriceLens.AI"><div class="brand"><b>PriceLens.AI</b><span class="slogan" data-slogan>${currentSlogan()}</span></div></div>
    ${betaBadge('beta-side')}
    <nav class="side-nav">${visibleNav().map(([v, ic, label]) =>
      `<button data-go="${v}" class="${view === v ? 'on' : ''} ${v === 'novo' ? 'plus' : ''}">
        <span class="ic">${icon(ic)}</span><span class="side-label">${label === 'Merc.' ? 'Mercados' : label === 'Comparativo' ? 'Comparativo de ofertas' : label === 'Prompts' ? 'Estúdio de Prompts' : label}</span></button>`).join('')}
      <button data-go="conta" class="${view === 'conta' ? 'on' : ''}"><span class="ic">${icon('usuario')}</span>${isVisitor() ? 'Entrar / Criar conta' : 'Minha conta'}${adminAlertsBadge()}</button>
    </nav>
    <div class="side-community">
      <button data-community="suggest"><span class="ic">${icon('ideia')}</span>Sugerir funcionalidade</button>
      <button data-community="support" class="side-support"><span class="ic">${icon('coracao')}</span>Apoiar o projeto</button>
      <button data-community="share"><span class="ic">${icon('compartilhar')}</span>Indicar para um amigo</button>
    </div>
    <p class="side-foot">Compare preços dos mercados de ${esc(regionLabel())} e pague menos.</p>
  </aside>`
}
function nav() {
  const extra = isVisitor()
    ? `<button data-go="conta" aria-current="${view === 'conta' ? 'page' : 'false'}" class="${view === 'conta' ? 'on' : ''}">
      <span class="ic">${icon('usuario')}</span><span class="nav-label">Entrar</span></button>` : ''
  return `<nav class="bottom" aria-label="Navegação principal">${visibleNav().map(([v, ic, label, short]) =>
    `<button data-go="${v}" aria-label="${label}" aria-current="${view === v ? 'page' : 'false'}" class="${view === v ? 'on' : ''} ${v === 'novo' ? 'plus' : ''}">
      <span class="ic">${icon(ic)}</span><span class="nav-label">${short || label}</span></button>`).join('')}${extra}</nav>`
}
// Barra inferior mobile: todos os itens cabem na largura (flex igual,
// rótulo curto), sem rolagem lateral nem item cortado à esquerda.
function centerActiveNav() { /* nada a centralizar: a barra não rola mais */ }
function emptyBox(title, text, btnLabel, target, mascot) {
  const showBtn = btnLabel && (target !== 'novo' || isAdmin())
  return `<div class="card empty">${mascot ? (mascot.startsWith('anim:') ? mascotAnim(mascot.slice(5), 'empty-mascot') : `<img class="empty-mascot" src="${mascot}" alt="">`) : ''}<h3>${title}</h3><p class="muted">${text}</p>
    ${showBtn ? `<button class="btn" style="max-width:340px;margin:14px auto 0" data-go="${target}">${btnLabel}</button>` : ''}</div>`
}


// ---------- landing page (primeira tela de quem não está logado) ----------
function vLanding() {
  const valid = regionOffers().filter(isValid).length
  const anim = (name) => mascotAnim(name, 'landing-anim')
  return `<div class="landing">
    <div class="landing-hero">
      <img class="landing-logo" src="/logo.webp" alt="PriceLens.AI">
      <h1>Onde está <span class="grad">mais barato</span> em ${esc(regionLabel())}?</h1>
      <p>O PriceLens.AI compara os folhetos dos mercados da cidade, mostra o ranking de economia
      e a Olívia confere no histórico se a oferta é de verdade ou só de fachada.
      ${valid ? `Agora são <b>${valid} ofertas vigentes</b> em ${pl(regionMarkets().length,'mercado','mercados')} de ${esc(regionLabel())}.`
        : regionById(currentRegion).active ? ''
        : `<b>${esc(regionLabel())} está em breve</b> — ainda sem ofertas por aqui.`}</p>
      ${regionSelectorHTML('landing-region')}
      <div class="landing-ctas">
        <button class="btn" data-go="conta" data-auth-tab="google">Criar conta grátis</button>
        <button class="btn ghost" data-go="conta" data-auth-tab="email">Entrar com e-mail</button>
      </div>
    </div>
    <div class="landing-mascots" aria-hidden="true">${anim('lupi-etiqueta-brilhando')}${anim('faro-prateleira-achado')}${anim('olivia-grafico-queda')}</div>
    <div class="landing-grid">
      <div class="landing-card"><h3>🦊 Faro fareja ofertas</h3><p>Todos os folhetos num lugar só, com recorte, preço, mercado e validade — sem precisar abrir o Instagram de cada mercado.</p></div>
      <div class="landing-card"><h3>🦉 Olívia, a analista</h3><p>Histórico de preços e veredito em cada oferta: menor preço já visto, desconto real ou preço antigo possivelmente inflado.</p></div>
      <div class="landing-card"><h3>🔎 Lupi compara por você</h3><p>Ranking de economia entre mercados, lista de compras no menor preço e desejos com aviso quando o preço cair.</p></div>
    </div>
    <div class="landing-ctas">
      <button class="btn" data-go="conta" data-auth-tab="google">Começar agora — é grátis</button>
    </div>
    <p class="landing-visitor">Só quer espiar? <button class="linkbtn" data-visitor-enter>Acessar como visitante</button>
    <br><small>Visitante vê só as principais ofertas, de forma bem limitada.</small></p>
  </div>`
}

// ---------- Dashboard ----------
function visitorGateHTML() {
  return `<section class="card visitor-gate">
    <img class="visitor-mascot" src="/lupi-ofertas.png" alt="">
    <div>
      <h2>Você está vendo só uma prévia 👀</h2>
      <p>Como visitante, você vê as principais ofertas. Com a <b>conta grátis</b> você libera tudo:
      todas as ofertas de todos os mercados, ranking de economia, histórico com o veredito da Olívia,
      folhetos completos, lista de compras e desejos com aviso de preço.</p>
      <div class="row">
        <button class="btn narrow" data-go="conta">Criar conta grátis</button>
        <button class="btn ghost narrow" data-go="conta">Já tenho conta</button>
      </div>
    </div>
  </section>`
}

// ---------- gráficos da Dashboard (SVG próprio, dados reais) ----------
// Barras, rosca, linha/área e barras horizontais calculados só do que está
// cadastrado. Sem dado suficiente, o card diz isso em vez de inventar número.
const CHART_COLORS = ['#ffd21f', '#ff7a1a', '#3ddc84', '#7cc7ff', '#ff6b9d', '#c792ff', '#ffd54d', '#4dd0e1']
const shortLabel = (t, n = 14) => { const x = String(t || ''); return x.length > n ? x.slice(0, n - 1) + '…' : x }
// Nome curto p/ rótulo de gráfico: "ABC Atacado e Varejo" -> "ABC",
// "Supermercado Serve Mais" -> "Serve Mais" (rótulo completo no title).
const marketShort = (t) => shortLabel(String(t || '')
  .replace(/^(supermercados?|mercado)\s+/i, '')
  .replace(/\s+(atacado e varejo|supermercados?|atacado|varejo)$/i, '').trim() || t, 14)
function chartCard(title, sub, body, foot = '') {
  return `<section class="dash-sec chart-sec"><h2>${title}</h2>
    <div class="card chart-card"><p class="small muted chart-sub">${sub}</p>${body}
    <div class="chart-detail" role="status">Toque ou passe o mouse num item do gráfico para ver as estatísticas dele aqui.</div>
    ${foot ? `<p class="small muted chart-foot">${foot}</p>` : ''}</div></section>`
}
const chartTip = (d, fmt) => esc(d.detail || `${d.label}: ${fmt(d.value)}`)
const chartEmpty = (msg) => `<p class="muted chart-empty">${msg}</p>`
// Barras verticais com valor em cima e rótulo embaixo (sem sobrepor).
function chartBars(data, fmt = (v) => v) {
  const max = Math.max(1, ...data.map((d) => d.value))
  const W = 360, H = 216, base = 150, top = 26
  const slot = W / data.length, bw = Math.min(44, slot * 0.58)
  const bars = data.map((d, i) => {
    const h = Math.max(3, (d.value / max) * (base - top))
    const x = slot * i + (slot - bw) / 2, y = base - h
    return `<rect class="chart-hit" tabindex="0" data-chart-tip="${chartTip(d, fmt)}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="6" fill="${CHART_COLORS[i % CHART_COLORS.length]}">
      <title>${esc(d.label)}: ${esc(fmt(d.value))}</title></rect>
      <text x="${(x + bw / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" class="chart-val">${esc(fmt(d.value))}</text>
      <text x="${(x + bw / 2).toFixed(1)}" y="${base + 14}" class="chart-lbl chart-lbl-rot" transform="rotate(-32 ${(x + bw / 2).toFixed(1)} ${base + 14})">${esc(marketShort(d.label))}</text>`
  }).join('')
  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico de barras">
    <line x1="6" y1="${base}" x2="${W - 6}" y2="${base}" class="chart-axis"/>${bars}</svg>`
}
// Barras horizontais (economia por categoria / placar).
function chartHBars(data, fmt = (v) => v) {
  const max = Math.max(1, ...data.map((d) => d.value))
  return `<div class="chart-hbars">${data.map((d, i) => `
    <div class="chart-hrow chart-hit" tabindex="0" data-chart-tip="${chartTip(d, fmt)}"><span class="chart-hlabel">${esc(d.label)}</span>
      <span class="chart-htrack"><span class="chart-hfill" style="width:${Math.max(3, (d.value / max) * 100)}%;background:${CHART_COLORS[i % CHART_COLORS.length]}"></span></span>
      <b class="chart-hval">${esc(fmt(d.value))}</b></div>`).join('')}</div>`
}
// Rosca de participação (ofertas por categoria) + legenda com %.
function chartDonut(data) {
  const total = data.reduce((a, d) => a + d.value, 0)
  if (!total) return chartEmpty('Sem ofertas vigentes para montar a rosca ainda.')
  const R = 62, C = 2 * Math.PI * R
  let acc = 0
  const segs = data.map((d, i) => {
    const frac = d.value / total
    const seg = `<circle class="chart-hit" tabindex="0" data-chart-tip="${chartTip(d, (v) => pl(v, 'oferta', 'ofertas'))}" cx="90" cy="90" r="${R}" fill="none" stroke="${CHART_COLORS[i % CHART_COLORS.length]}"
      stroke-width="30" stroke-dasharray="${(frac * C).toFixed(1)} ${C.toFixed(1)}"
      stroke-dashoffset="${(-acc * C).toFixed(1)}" transform="rotate(-90 90 90)">
      <title>${esc(d.label)}: ${d.value} (${(frac * 100).toFixed(0)}%)</title></circle>`
    acc += frac; return seg
  }).join('')
  return `<div class="chart-donut-wrap">
    <svg class="chart-donut" viewBox="0 0 180 180" role="img" aria-label="Gráfico de rosca">${segs}
      <text x="90" y="86" class="chart-donut-num">${total}</text>
      <text x="90" y="106" class="chart-donut-lbl">ofertas</text></svg>
    <ul class="chart-legend">${data.map((d, i) => `<li class="chart-hit" tabindex="0" data-chart-tip="${chartTip(d, (v) => pl(v, 'oferta', 'ofertas'))}">
      <span class="legend-dot" style="background:${CHART_COLORS[i % CHART_COLORS.length]}"></span>
      ${esc(d.label)} <b>${d.value}</b> <span class="muted">(${(d.value / total * 100).toFixed(0)}%)</span></li>`).join('')}
    </ul></div>`
}
// Linha + área (evolução no tempo). Precisa de pelo menos 2 pontos.
function chartLine(points, fmt = (v) => v) {
  if (points.length < 2) return chartEmpty('Histórico ainda curto para desenhar a evolução — cada folheto novo alimenta este gráfico.')
  const W = 360, H = 190, base = 152, top = 30, left = 34, right = W - 14
  const vals = points.map((d) => d.value)
  const min = Math.min(...vals), max = Math.max(...vals)
  const span = Math.max(1, max - min)
  const x = (i) => left + (i / (points.length - 1)) * (right - left)
  const y = (v) => base - ((v - min) / span) * (base - top)
  const line = points.map((d, i) => `${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(' ')
  const area = `${left},${base} ${line} ${right},${base}`
  const dots = points.map((d, i) => `<circle class="chart-hit" tabindex="0" data-chart-tip="${chartTip(d, fmt)}" cx="${x(i).toFixed(1)}" cy="${y(d.value).toFixed(1)}" r="7" fill="#ffd21f">
      <title>${esc(d.label)}: ${esc(fmt(d.value))}</title></circle>
    ${(i === 0 || i === points.length - 1 || d.value === max)
      ? `<text x="${x(i).toFixed(1)}" y="${(y(d.value) - 10).toFixed(1)}" class="chart-val">${esc(fmt(d.value))}</text>` : ''}`).join('')
  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico de linha">
    <polygon points="${area}" fill="rgba(255,210,31,.16)"/>
    <polyline points="${line}" fill="none" stroke="#ffd21f" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
    <line x1="${left}" y1="${base}" x2="${right}" y2="${base}" class="chart-axis"/>${dots}
    <text x="${left}" y="${base + 20}" class="chart-lbl chart-lbl-start">${esc(points[0].label)}</text>
    <text x="${right}" y="${base + 20}" class="chart-lbl chart-lbl-end">${esc(points[points.length - 1].label)}</text></svg>`
}
// Janela unica de vencimento (23/12): hoje + proximos 6 dias, ofertas
// vigentes SEM deduplicar. KPI, grafico e texto usam esta mesma conta;
// a lista "Vencendo em breve" deduplica so para exibir, rotulada assim.
function expiringWindow(valid) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(i)
    return { date, list: valid.filter((o) => validityOf(o) === date) }
  })
  return { days, total: days.reduce((a, d) => a + d.list.length, 0) }
}
function dashboardChartsHTML(valid, comp, wins, catSaving, byCat) {
  // Regra (23/12): estatística nomeia os dois lados e o critério, ou sai.
  // Economia é sempre 1º menor preço contra o 2º menor, de outro mercado,
  // mesmo produto + quantidade entre ofertas vigentes.
  const byMarket = regionMarkets().map((m) => {
    const list = valid.filter((o) => o.marketId === m.id)
    const disc = list.filter((o) => discountPct(o) >= 1)
    const exp = list.filter((o) => { const v = validityOf(o); return v && v <= addDays(2) }).length
    const topDisc = disc.length ? disc.reduce((a, o) => discountPct(o) > discountPct(a) ? o : a) : null
    return { label: m.name, value: list.length,
      detail: `${m.name}: ${pl(list.length, 'oferta vigente', 'ofertas vigentes')} (${valid.length ? (list.length / valid.length * 100).toFixed(0) : 0}% das ${pl(valid.length, 'oferta vigente', 'ofertas vigentes')} de ${regionLabel()}) · ${pl(disc.length, 'oferta', 'ofertas')} com desconto anunciado no folheto${disc.length ? ` (média de −${(disc.reduce((a, o) => a + discountPct(o), 0) / disc.length).toFixed(0)}% sobre o “de” anunciado; maior: −${discountPct(topDisc).toFixed(0)}% em ${topDisc.product} ${topDisc.qty}${topDisc.unit}, de ${money(topDisc.oldPrice)} por ${money(topDisc.price)})` : ''} · ${pl(exp, 'oferta vencendo', 'ofertas vencendo')} hoje ou em até 2 dias · é o mais barato em ${wins[m.id] || 0} de ${pl(comp.length, 'produto comparado', 'produtos comparados')} entre mercados · cobre ${pl(new Set(list.map((o) => categoryOf(o.product))).size, 'categoria', 'categorias')}.` }
  }).filter((d) => d.value > 0).sort((a, b) => b.value - a.value)
  // Vencendo hoje + próximos 6 dias = janela de 7 dias, título e conta
  // batendo com o KPI (mesma funcao expiringWindow, sem deduplicar).
  const expDays = expiringWindow(valid).days.map(({ date: d, list }, i) => {
    const top = [...list].sort((a, b) => discountPct(b) - discountPct(a)).slice(0, 3)
      .map((o) => `${o.product} ${o.qty}${o.unit} ${money(o.price)} no ${marketShort(marketName(o.marketId))}`).join(' · ')
    return { label: i === 0 ? 'hoje' : fmtDate(d).slice(0, 5), value: list.length,
      detail: `${i === 0 ? 'Hoje' : fmtDate(d)}: ${pl(list.length, 'oferta vence', 'ofertas vencem')} em ${pl(new Set(list.map((o) => o.marketId)).size, 'mercado', 'mercados')} · ${pl(list.filter((o) => discountPct(o) >= 10).length, 'oferta', 'ofertas')} com desconto anunciado de 10% ou mais sobre o “de” do folheto${top ? ` · destaques: ${top}` : ''} · depois desta data o preço só volta se o mercado republicar.` }
  })
  const expTotal = expDays.reduce((a, d) => a + d.value, 0)
  // Desconto médio ANUNCIADO por dia, do histórico: base é o "de → por"
  // impresso no folheto, com n de ofertas e de mercados nomeados.
  const discountTrend = historyMeta?.discountTrend?.length
    ? historyMeta.discountTrend.map((e) => ({ label: fmtDate(e.date).slice(0, 5), value: e.avg,
        detail: `${fmtDate(e.date)}: desconto médio anunciado de ${e.avg.toFixed(0)}%, média do “de → por” impresso em ${pl(e.n, 'oferta registrada', 'ofertas registradas')} de ${pl(e.markets, 'mercado', 'mercados')} neste dia · mediana de −${e.median.toFixed(0)}% · maior anunciado: −${(((e.top.oldPrice - e.top.price) / e.top.oldPrice) * 100).toFixed(0)}% em ${e.top.product} no ${marketName(e.top.marketId)} (de ${money(e.top.oldPrice)} por ${money(e.top.price)}) · desconto anunciado não é desconto comprovado: confira o histórico do produto no site antes de decidir.` }))
    : (() => {
      const byDay = {}
      for (const h of historyRecords()) {
        if (!(h.oldPrice > h.price)) continue
        const d = dateOnly(h.recordedAt); if (!d) continue
        ;(byDay[d] = byDay[d] || []).push(h)
      }
      return Object.entries(byDay).sort().slice(-14)
        .map(([d, recs]) => {
          const vals = recs.map((h) => ((h.oldPrice - h.price) / h.oldPrice) * 100)
          const top = recs.reduce((a, h) => ((h.oldPrice - h.price) / h.oldPrice) > ((a.oldPrice - a.price) / a.oldPrice) ? h : a)
          return { label: fmtDate(d).slice(0, 5), value: vals.reduce((a, b) => a + b, 0) / vals.length,
            detail: `${fmtDate(d)}: desconto médio anunciado de ${(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(0)}%, média do “de → por” impresso em ${pl(recs.length, 'oferta registrada', 'ofertas registradas')} de ${pl(new Set(recs.map((h) => h.marketId)).size, 'mercado', 'mercados')} neste dia · mediana de −${medianOf(vals).toFixed(0)}% · maior anunciado: −${(((top.oldPrice - top.price) / top.oldPrice) * 100).toFixed(0)}% em ${top.product} no ${marketName(top.marketId)} (de ${money(top.oldPrice)} por ${money(top.price)}) · desconto anunciado não é desconto comprovado: confira o histórico do produto no site antes de decidir.` }
        })
    })()
  // Rosca: top 7 + "Demais categorias" agrupadas, para o total do centro e
  // todos os % usarem a MESMA base (todas as ofertas vigentes).
  const catSorted = Object.entries(byCat).sort((a, b) => b[1] - a[1])
  const catTop = catSorted.slice(0, 7), catRest = catSorted.slice(7)
  const catDetail = (label, value) => {
    const gs = comp.filter((g) => categoryOf(g.product) === label)
    const g = gs[0]
    return `${label}: ${pl(value, 'oferta vigente', 'ofertas vigentes')}, ${(value / Math.max(1, valid.length) * 100).toFixed(0)}% das ${pl(valid.length, 'oferta vigente', 'ofertas vigentes')} · em ${pl(new Set(valid.filter((o) => categoryOf(o.product) === label).map((o) => o.marketId)).size, 'mercado', 'mercados')}${catSaving[label] ? ` · economia somada de ${money(catSaving[label])} nos ${pl(gs.length, 'produto comparado', 'produtos comparados')} da categoria, somando a diferença do 1º para o 2º menor preço de cada um (premissa: comprar 1 unidade de cada produto comparado, sempre no mercado mais barato)` : ' · nenhum produto desta categoria está em 2 mercados ao mesmo tempo, então não há economia comparada aqui'}${g ? ` · maior diferença percentual: ${comparedDetail(g)}` : ''}.`
  }
  const catData = catTop.map(([label, value]) => ({ label, value, detail: catDetail(label, value) }))
  if (catRest.length) {
    const restValue = catRest.reduce((a, [, v]) => a + v, 0)
    catData.push({ label: 'Demais categorias', value: restValue,
      detail: `Demais categorias somadas (${catRest.map(([l, v]) => `${l}: ${v}`).join(' · ')}): ${pl(restValue, 'oferta vigente', 'ofertas vigentes')}, ${(restValue / Math.max(1, valid.length) * 100).toFixed(0)}% das ${pl(valid.length, 'oferta vigente', 'ofertas vigentes')}. Agrupadas só para a rosca caber na tela; cada categoria continua separada nos filtros de ofertas.` })
  }
  const savingTotal = Object.values(catSaving).reduce((a, v) => a + v, 0)
  const savingSorted = Object.entries(catSaving).sort((a, b) => b[1] - a[1])
  const savingData = savingSorted.slice(0, 6)
    .map(([label, value]) => {
      const gs = comp.filter((g) => categoryOf(g.product) === label)
      const top = [...gs].filter((g) => g.comparisonValid).sort((a, b) => b.saving - a.saving)[0]
      return { label, value, detail: `${label}: ${money(value)} de economia somada (${savingTotal ? (value / savingTotal * 100).toFixed(0) : 0}% da economia somada de todas as categorias) nos ${pl(gs.length, 'produto comparado', 'produtos comparados')} da categoria — soma da diferença do 1º para o 2º menor preço de cada produto, na premissa de comprar 1 unidade de cada um no mercado mais barato${top ? ` · maior economia individual: ${comparedDetail(top)}` : ''}.` }
    })
  // Categorias alem das 6 maiores entram agrupadas: a soma das barras
  // exibidas bate com o KPI de economia potencial (antes faltava a
  // cauda, ex.: R$ 114,78 exibidos contra R$ 117,28 do KPI).
  const savingRest = savingSorted.slice(6)
  if (savingRest.length) {
    const restValue = savingRest.reduce((a, [, v]) => a + v, 0)
    savingData.push({ label: 'Outras categorias', value: restValue,
      detail: `Outras categorias somadas (${savingRest.map(([l, v]) => `${l}: ${money(v)}`).join(' · ')}): ${money(restValue)} de economia somada (${savingTotal ? (restValue / savingTotal * 100).toFixed(0) : 0}% da economia somada de todas as categorias) — soma da diferença do 1º para o 2º menor preço de cada produto comparado dessas categorias, na premissa de comprar 1 unidade de cada um no mercado mais barato. Agrupadas só para o gráfico caber; com elas, a soma das barras bate com o KPI de economia potencial.` })
  }
  const winsData = regionMarkets().map((m) => ({ label: m.name, value: wins[m.id] || 0,
      detail: `${m.name}: é o mais barato em ${wins[m.id] || 0} de ${pl(comp.length, 'produto comparado', 'produtos comparados')} entre mercados (${comp.length ? ((wins[m.id] || 0) / comp.length * 100).toFixed(0) : 0}% dos comparados) · economia somada onde vence: ${money(comp.filter((g) => g.best.marketId === m.id).reduce((a, g) => a + g.saving, 0))}, somando a diferença para o 2º menor preço de cada produto que ele vence · ${pl(valid.filter((o) => o.marketId === m.id).length, 'oferta vigente', 'ofertas vigentes')} no total · vencer em muitos itens não garante a cesta mais barata: confira a Lista.` }))
    .sort((a, b) => b.value - a.value)
  return `<div class="dash-charts">
    ${chartCard('📊 Ofertas vigentes por mercado', 'Onde há mais folheto ativo agora — mercado com pouca oferta pode estar sem folheto novo cadastrado.',
      byMarket.length ? chartBars(byMarket) : chartEmpty('Nenhuma oferta vigente ainda.'))}
    ${chartCard('🍩 Ofertas por categoria', 'Participação de cada categoria nas ofertas vigentes. Toque numa fatia para ver a maior diferença da categoria, com os dois mercados nomeados.',
      catData.length ? chartDonut(catData) : chartEmpty('Sem ofertas vigentes para montar a rosca ainda.'))}
    ${chartCard('📈 Desconto médio anunciado por dia', 'Média do “de → por” impresso nos folhetos registrados em cada dia. Desconto anunciado alto não é garantia: no site está o histórico completo de preços de todos os produtos, dos folhetos coletados desde janeiro de 2026, com varredura diária.',
      chartLine(discountTrend, (v) => v.toFixed(0) + '%'),
      discountTrend.length >= 2 ? `Último dia registrado (${discountTrend[discountTrend.length - 1].label}): ${discountTrend[discountTrend.length - 1].value.toFixed(0)}% de desconto médio anunciado.` : '')}
    ${chartCard('⏰ Vencendo nos próximos 7 dias', 'Quantas ofertas vencem em cada dia, de hoje até daqui a 6 dias — planeje a compra antes de perder o preço.',
      expTotal ? chartBars(expDays) : chartEmpty('Nenhuma oferta vencendo nos próximos 7 dias. 🎉'),
      expTotal ? `${pl(expTotal, 'oferta vence', 'ofertas vencem')} nesta janela de 7 dias.` : '')}
    ${chartCard('💰 Economia por categoria', 'Soma, por categoria, da diferença do 1º para o 2º menor preço de cada produto comparado — premissa: 1 unidade de cada produto, sempre no mercado mais barato.',
      savingData.length ? chartHBars(savingData, (v) => money(v))
        : chartEmpty('Quando o mesmo produto existir em dois mercados, a economia por categoria aparece aqui.'))}
    ${chartCard('🏆 Placar: mais barato em quantos produtos', `Em quantos dos ${pl(comp.length, 'produto comparado', 'produtos comparados')} (mesmo produto + quantidade em 2 ou mais mercados) cada mercado tem o menor preço.`,
      winsData.length ? chartHBars(winsData, (v) => pl(v, 'produto', 'produtos'))
        : chartEmpty('Ainda não há produto comparado entre dois mercados para montar o placar.'))}
  </div>`
}


// ---------- inteligência econômica (Fase 1) ----------
// Análise determinística do histórico: cada produto é comparado com ele
// mesmo no mesmo mercado (mediana, mínima, recorrência do preço
// promocional) antes de qualquer conclusão. Sem base (>= 3 registros
// anteriores no mesmo mercado), classifica como histórico insuficiente e
// não acusa nada. A IA só interpreta estes números, nunca os inventa.
let _intelCache = { key: '', value: null }
function economicIntel() {
  const ck = `${dataVersion}|${currentRegion}|${todayISO()}`
  if (_intelCache.key === ck) return _intelCache.value
  const valid = regionOffers().filter(isValid)
  const hist = historyRecords()
  const byKeyMarket = new Map()
  for (const h of hist) {
    const k = `${groupKey(h)}|${h.marketId || ''}`
    if (!byKeyMarket.has(k)) byKeyMarket.set(k, [])
    byKeyMarket.get(k).push(h)
  }
  const rows = valid.map((o) => {
    const prior = (byKeyMarket.get(`${groupKey(o)}|${o.marketId}`) || [])
      .filter((h) => !(h.offerId && h.offerId === o.id && Number(h.price) === Number(o.price)))
    const prices = prior.map((h) => Number(h.price)).filter((v) => v > 0)
    const median = medianOf(prices)
    const minPrior = prices.length ? Math.min(...prices) : 0
    const recurrence = prices.length
      ? prices.filter((v) => Math.abs(v - o.price) <= o.price * 0.05).length / prices.length : 0
    const vsMedianPct = median ? ((median - o.price) / median) * 100 : 0
    const announced = discountPct(o)
    let cls = 'Histórico insuficiente'
    if (prices.length >= 3) {
      if (o.price < minPrior * 0.999) cls = 'Nova mínima histórica'
      else if (announced >= 10 && recurrence >= 0.5 && o.price >= median * 0.95) cls = 'Promoção recorrente'
      else if (o.price <= median * 0.9) cls = 'Abaixo do habitual'
      else if (o.price <= median * 1.05) cls = 'Preço habitual'
      else cls = 'Acima do habitual'
    }
    return { o, prior: prices.length, median, minPrior, recurrence, vsMedianPct, announced, cls }
  })
  const counts = {}
  rows.forEach((r) => { counts[r.cls] = (counts[r.cls] || 0) + 1 })
  const drops = rows.filter((r) => r.cls === 'Nova mínima histórica' || r.cls === 'Abaixo do habitual')
    .sort((a, b) => b.vsMedianPct - a.vsMedianPct).slice(0, 8)
  const recurring = rows.filter((r) => r.cls === 'Promoção recorrente')
    .sort((a, b) => b.recurrence - a.recurrence || b.announced - a.announced).slice(0, 8)
  const recurringByMarket = {}
  rows.filter((r) => r.cls === 'Promoção recorrente')
    .forEach((r) => { const m = marketName(r.o.marketId); recurringByMarket[m] = (recurringByMarket[m] || 0) + 1 })
  let monthData, tracked, recordsTotal
  if (historyMeta) {
    const months = new Map(historyMeta.monthData.map((e) => [e.month,
      { n: e.n, marketsN: e.markets, productsN: e.products }]))
    for (const h of _localHistAdditions) {
      const d = dateOnly(h.recordedAt); if (!d) continue
      const k = d.slice(0, 7)
      const e = months.get(k) || { n: 0, marketsN: 0, productsN: 0 }
      e.n++; months.set(k, e)
    }
    monthData = [...months.entries()].sort().slice(-8)
      .map(([m, e]) => ({ label: `${m.slice(5)}/${m.slice(2, 4)}`, value: e.n,
        detail: `${m.slice(5)}/${m.slice(0, 4)}: ${pl(e.n,'registro','registros')} de preço · ${pl(e.productsN,'produto distinto','produtos distintos')} · ${pl(e.marketsN,'mercado','mercados')} · é esta base que permite dizer se um desconto é de verdade.` }))
    tracked = historyMeta.tracked
    recordsTotal = historyMeta.total + _localHistAdditions.length
  } else {
    const months = {}
    hist.forEach((h) => { const d = dateOnly(h.recordedAt); if (!d) return
      const k = d.slice(0, 7); const e = months[k] || (months[k] = { n: 0, markets: new Set(), products: new Set() })
      e.n++; e.markets.add(h.marketId); e.products.add(groupKey(h)) })
    monthData = Object.entries(months).sort().slice(-8)
      .map(([m, e]) => ({ label: `${m.slice(5)}/${m.slice(2, 4)}`, value: e.n,
        detail: `${m.slice(5)}/${m.slice(0, 4)}: ${pl(e.n,'registro','registros')} de preço · ${pl(e.products.size,'produto distinto','produtos distintos')} · ${pl(e.markets.size,'mercado','mercados')} · é esta base que permite dizer se um desconto é de verdade.` }))
    tracked = new Set(hist.map((h) => groupKey(h))).size
    recordsTotal = hist.length
  }
  const value = { rows, counts, drops, recurring, recurringByMarket, monthData,
    records: recordsTotal, tracked,
    opportunities: (counts['Nova mínima histórica'] || 0) + (counts['Abaixo do habitual'] || 0) }
  _intelCache = { key: ck, value }
  return value
}
function economicIntelHTML() {
  const e = economicIntel()
  const order = ['Nova mínima histórica', 'Abaixo do habitual', 'Preço habitual',
    'Promoção recorrente', 'Acima do habitual', 'Histórico insuficiente']
  const MEANING = {
    'Nova mínima histórica': 'preço abaixo de tudo que o próprio mercado já cobrou: oportunidade forte, vale antecipar a compra',
    'Abaixo do habitual': 'pelo menos 10% abaixo da mediana do próprio mercado: desconto real, boa hora de comprar',
    'Preço habitual': 'perto da mediana histórica do mercado: nem pechincha nem abuso, compre se precisar',
    'Promoção recorrente': 'desconto anunciado de 10% ou mais, mas o preço atual está dentro de ±5% do preço cobrado em pelo menos metade dos registros anteriores no mesmo mercado: compare pelo preço final, não pelo percentual',
    'Acima do habitual': 'acima da mediana do próprio mercado: se der, espere ou compare em outro mercado',
    'Histórico insuficiente': 'menos de 3 registros anteriores no mesmo mercado: o sistema ainda não sabe dizer se é desconto de verdade, e prefere admitir a chutar',
  }
  const totalClass = e.rows.length || 1
  const classData = order.filter((c) => e.counts[c]).map((c) => {
    const ex = e.rows.filter((r) => r.cls === c).slice(0, 3)
      .map((r) => `${r.o.product} ${r.o.qty}${r.o.unit} ${money(r.o.price)} (${marketShort(marketName(r.o.marketId))})`).join(' · ')
    return { label: c, value: e.counts[c],
      detail: `${c}: ${pl(e.counts[c],'oferta vigente','ofertas vigentes')} de ${pl(totalClass,'oferta vigente classificada','ofertas vigentes classificadas')} (${(e.counts[c] / totalClass * 100).toFixed(0)}%) · o que significa: ${MEANING[c]}${ex ? ` · exemplos: ${ex}` : ''}.` }
  })
  const recMarketData = Object.entries(e.recurringByMarket).sort((a, b) => b[1] - a[1])
    .map(([label, value]) => {
      const base = e.rows.filter((r) => marketName(r.o.marketId) === label && r.prior >= 3).length
      return { label, value,
        detail: `${label}: ${pl(value,'promoção recorrente','promoções recorrentes')} de ${pl(base,'oferta vigente','ofertas vigentes')} com histórico suficiente neste mercado (${base ? (value / base * 100).toFixed(0) : 0}%) — desconto anunciado de 10% ou mais, mas preço dentro de ±5% do cobrado em pelo menos metade dos registros anteriores.` }
    })
  const rowHTML = (r, right) => `
    <button class="dash-row" data-history="${r.o.id}"><div class="row">
      <span><b>${esc(r.o.product)}</b> ${r.o.qty}${esc(r.o.unit)}
      <span class="muted small">${esc(marketName(r.o.marketId))}</span><br>
      <span class="small"><b class="price" style="font-size:1rem">${money(r.o.price)}</b>
      <span class="muted">mediana de ${money(r.median)} em ${pl(r.prior,'registro anterior','registros anteriores')} no mesmo mercado · ${esc(validityLabel(r.o))}</span></span></span>
      <span class="narrow" style="font-weight:800">${right}</span>
    </div></button>`
  return `<section class="dash-sec"><h2>🧠 Inteligência econômica</h2>
  <p class="muted small">Cada oferta vigente comparada com o histórico dela mesma no mesmo mercado — é assim que a gente separa desconto de verdade de promoção que vive se repetindo. Sem histórico suficiente, o sistema diz que não sabe, em vez de chutar.</p>
  <div class="grid kpis">
    <div class="card kpi"><span class="lbl">Registros de preço</span><span class="num">${e.records}</span>
      <span class="lbl">${pl(e.tracked,'produto acompanhado','produtos acompanhados')} no histórico</span></div>
    <div class="card kpi"><span class="lbl">Oportunidades reais</span><span class="num">${e.opportunities}</span>
      <span class="lbl">de ${pl(totalClass,'oferta vigente','ofertas vigentes')}: nova mínima ou pelo menos 10% abaixo da mediana do próprio mercado</span></div>
    <div class="card kpi"><span class="lbl">Promoções recorrentes</span><span class="num">${e.counts['Promoção recorrente'] || 0}</span>
      <span class="lbl">de ${pl(totalClass,'oferta vigente','ofertas vigentes')}: desconto anunciado, preço dentro de ±5% do habitual</span></div>
    <div class="card kpi"><span class="lbl">Sem base ainda</span><span class="num">${e.counts['Histórico insuficiente'] || 0}</span>
      <span class="lbl">de ${pl(totalClass,'oferta vigente','ofertas vigentes')} com menos de 3 registros anteriores no mesmo mercado</span></div>
  </div>
  <div class="dash-charts">
    ${chartCard('🎯 Classificação das ofertas vigentes', 'Contra o histórico do próprio mercado: oportunidade, habitual ou promoção recorrente.',
      classData.length ? chartDonut(classData) : chartEmpty('Sem ofertas vigentes para classificar ainda.'))}
    ${chartCard('🗂️ Registros de preço por mês', 'A base que alimenta a análise, pelo mês de registro do preço. O mês atual ainda está parcial, então não compare a barra dele com meses fechados.',
      e.monthData.length ? chartBars(e.monthData) : chartEmpty('Nenhum registro de preço ainda.'))}
    ${chartCard('🔁 Promoções recorrentes por mercado', 'Onde o “desconto” mais se repete no preço habitual. Toque para ver a taxa sobre as ofertas com histórico suficiente de cada mercado, porque contagem bruta pune quem tem mais folheto cadastrado.',
      recMarketData.length ? chartHBars(recMarketData, (v) => `${pl(v,'oferta','ofertas')}`)
        : chartEmpty('Nenhuma promoção recorrente detectada com base suficiente — ou ainda falta histórico para afirmar.'))}
  </div>
  <div class="dash-grid">
    ${e.drops.length ? `<section class="dash-sec"><h2>📉 Quedas reais contra o habitual</h2><p class="small muted">Só nova mínima histórica ou pelo menos 10% abaixo da mediana do próprio mercado, com 3 ou mais registros anteriores.</p>
    <div class="card">${e.drops.map((r) => rowHTML(r,
      `<span style="color:var(--green)">−${r.vsMedianPct.toFixed(0)}% vs mediana</span>`)).join('')}
      <p class="small muted">Toque num produto para ver a evolução completa do preço.</p></div></section>` : ''}
    ${e.recurring.length ? `<section class="dash-sec"><h2>🔁 Promoção que vive se repetindo</h2>
    <div class="card">${e.recurring.map((r) => rowHTML(r,
      `<span style="color:var(--orange,#ff7a1a)">−${r.announced.toFixed(0)}% anunciado · preço dentro de ±5% do atual em ${Math.round(r.recurrence * r.prior)} de ${pl(r.prior,'registro anterior','registros anteriores')}</span>`)).join('')}
      <p class="small muted">Não é acusação: é o histórico mostrando que o preço atual é o habitual daquele mercado, mesmo com desconto no folheto. Compare pelo preço, não pelo percentual.</p></div></section>` : ''}
  </div></section>`
}

function vInicioVisitante() {
  const valid = regionOffers().filter(isValid)
  const comp = comparedGroups()
  const gradeGroups = groups(true)
  const gmap = new Map(gradeGroups.map((g) => [groupKey(g.best), g]))
  const featured = dedupeOffers(valid.filter(isComparable).sort((a, b) => {
    const ga = gmap.get(groupKey(a)), gb = gmap.get(groupKey(b))
    const sa = Math.max(ga && ga.markets >= 2 ? ga.savingPct : 0, realDiscountPct(a))
    const sb2 = Math.max(gb && gb.markets >= 2 ? gb.savingPct : 0, realDiscountPct(b))
    return sb2 - sa || a.price - b.price
  })).slice(0, VISITOR_FEATURED)
  const avgPct = comp.length ? comp.reduce((a, g) => a + g.savingPct, 0) / comp.length : 0
  // Blocos pesados (graficos, inteligencia, grade) montam ao rolar/idle.
  dashLazyHTML = () => `  ${dashboardChartsHTML(valid, comp, wins, catSaving, byCat)}

  ${economicIntelHTML()}

  <div class="dash-grid">
  ${(() => { const deals = dedupeOffers(valid.filter((o) => { const d = discountSource(o); return d.kind === 'historico' && d.pct >= 5 })
      .sort((a, b) => realDiscountPct(b) - realDiscountPct(a) || a.price - b.price)).slice(0, 8)
    return deals.length ? `<section class="dash-sec"><h2>Maiores quedas comprovadas vs histórico</h2><p class="small muted">Só entra quem está pelo menos 5% abaixo da mediana histórica do produto + quantidade (mínimo de 3 registros anteriores). Desconto apenas anunciado no folheto não entra aqui.</p>
    <div class="card">${deals.map((o) => { const v = priceVerdict(o); return `
      <button class="dash-row" data-history="${o.id}"><div class="row">
        <span><b>${esc(o.product)}</b> ${o.qty}${esc(o.unit)} <span class="muted small">${esc(marketName(o.marketId))}</span><br>
        <span class="small">${oldPriceHTML(o)}<b class="price" style="font-size:1rem">${money(o.price)}</b>
        ${discountBadge(o)} ${verdictBadge(o)} ${flagBadges(o)}</span></span>
        <span class="narrow" style="color:var(--green);font-weight:800">−${realDiscountPct(o).toFixed(0)}% vs mediana de ${money(v.median)} (${pl(v.count,'registro','registros')})</span>
      </div></button>` }).join('')}
      <p class="small muted">Toque num produto para ver o gráfico do histórico e conferir se a oferta é de verdade.</p></div></section>` : '' })()}

  <section class="dash-sec"><h2>Maiores economias por produto</h2><p class="small muted">Diferença do 1º para o 2º menor preço, mesmo produto + quantidade entre ofertas vigentes.</p>
  ${comp.some((g) => g.comparisonValid) ? `<div class="card">${[...comp].filter((g) => g.comparisonValid).sort((a, b) => b.saving - a.saving).slice(0, 8).map((g) => `
    <button class="dash-row" data-kpi="melhores"><div class="row"><span><b>${esc(g.product)}</b> ${g.qty}${esc(g.unit)}
      <span class="muted small">1º: ${esc(marketName(g.best.marketId))} ${money(g.best.price)} · 2º: ${esc(marketName(g.rival.marketId))} ${money(g.rival.price)}</span></span>
      <span class="narrow" style="color:var(--green);font-weight:800">−${money(g.saving)} (${g.savingPct.toFixed(0)}%)</span></div>
    <div class="barwrap"><div class="bar" style="width:${Math.max(4, (g.saving / maxSave) * 100)}%"></div></div></button>`).join('')}</div>`
  : emptyBox('Nenhum produto comparado ainda', 'Quando o mesmo produto, na mesma quantidade, existir em dois mercados, a economia aparece aqui.', 'Cadastrar ofertas', 'novo', 'anim:olivia-balanca-precos')}

  </section>
  <section class="dash-sec"><h2>Placar dos mercados</h2>
  ${regionMarkets().length ? `<div class="card"><table class="resp-table">
    <tr><th>Mercado</th><th>Ofertas vigentes</th><th>Mais barato em (de ${comp.length} comparados)</th><th>Folhetos</th></tr>
    ${regionMarkets().map((m) => `<tr><td class="wide" data-label="Mercado"><b>${esc(m.name)}</b></td>
      <td data-label="Ofertas vigentes">${valid.filter((o) => o.marketId === m.id).length}</td>
      <td data-label="Mais barato em">${pl(wins[m.id] || 0,'produto','produtos')}</td>
      <td data-label="Folhetos">${totalDisplay(flyersByMarketKnown(m.id))}</td></tr>`).join('')}
    </table></div>`
  : emptyBox('Nenhum mercado cadastrado', 'Envie o folheto de um mercado que eu leio nome e endereço dele, ou cadastre na mão.', 'Enviar folheto', 'novo')}

  </section>
  ${expiring.length ? `<section class="dash-sec"><h2>Vencendo em breve</h2><p class="small muted">Mostrando ${expiring.length} de ${pl(expiringCount,'oferta','ofertas')} que vencem hoje ou nos próximos 6 dias, deduplicadas por produto + mercado, da validade mais próxima para a mais distante.</p><div class="card"><table class="resp-table">
    <tr><th>Produto</th><th>Mercado</th><th>Preço</th><th>Vence</th></tr>
    ${expiring.map((o) => `<tr><td class="wide" data-label="Produto">${esc(o.product)} ${o.qty}${esc(o.unit)} ${flagBadges(o)}</td><td data-label="Mercado">${esc(marketName(o.marketId))}</td>
      <td data-label="Preço">${money(o.price)}</td><td data-label="Vence"><span class="badge warn">${fmtDate(o.validUntil)}</span></td></tr>`).join('')}
    </table></div></section>` : ''}

  ${Object.keys(catSaving).length ? `<section class="dash-sec"><h2>Economia por categoria</h2>
  <div class="card">${Object.entries(catSaving).sort((a, b) => b[1] - a[1]).map(([c, v]) => `
    <button class="cat-row" data-kpi-cat="${esc(c)}"><span>${esc(c)}</span><span class="narrow" style="color:var(--green);font-weight:800">−${money(v)}</span></button>
    <div class="barwrap"><div class="bar" style="width:${(v / Math.max(...Object.values(catSaving))) * 100}%"></div></div>`).join('')}
    <p class="small muted">Soma da diferença do 1º para o 2º menor preço dos produtos comparados de cada categoria, 1 unidade de cada um no mercado mais barato. Toque numa categoria para ver as melhores ofertas dela.</p></div></section>` : ''}

  ${Object.keys(byCat).length ? `<section class="dash-sec"><h2>Ofertas vigentes por categoria</h2>
  <div class="card">${Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([c, n]) => `
    <div class="row" style="margin:7px 0"><span>${esc(c)}</span><span class="narrow muted">${pl(n,'oferta','ofertas')} (${valid.length ? (n / valid.length * 100).toFixed(0) : 0}% das vigentes)</span></div>
    <div class="barwrap"><div class="bar" style="width:${(n / valid.length) * 100}%"></div></div>`).join('')}</div></section>` : ''}
  </div>
`
  return `
  <h1>Dashboard</h1>
  <p class="muted">PriceLens.AI · onde está mais barato em ${esc(regionLabel())} hoje — ${pl(valid.length,'oferta vigente','ofertas vigentes')} em ${pl(regionMarkets().length,'mercado','mercados')}${comp.length ? `, diferença média de ${avgPct.toFixed(0)}% do 1º para o 2º menor preço nos ${pl(comp.length,'produto comparado','produtos comparados')}` : ''}.</p>
  ${regionSelectorHTML('dash-region')}
  ${!regionHasMarkets() ? regionEmptyHTML() : `
  ${visitorGateHTML()}
  ${supportersSectionHTML()}
  <div class="grid kpis">
    <div class="card hot kpi"><span class="lbl">Ofertas vigentes agora</span>
      <span class="num">${valid.length}</span>
      <span class="lbl">em ${pl(regionMarkets().length,'mercado','mercados')} da cidade</span></div>
    <div class="card kpi"><span class="lbl">Maior diferença vs 2º preço</span>
      <span class="num">${comp[0]?.comparisonValid ? comp[0].savingPct.toFixed(0) + '%' : '—'}</span>
      <span class="lbl">${comp[0]?.comparisonValid ? `${esc(comp[0].product)} ${comp[0].qty}${esc(comp[0].unit)}: ${money(comp[0].best.price)} no ${esc(marketName(comp[0].best.marketId))} contra ${money(comp[0].rival.price)} no ${esc(marketName(comp[0].rival.marketId))}` : 'sem comparação ainda'}</span></div>
    <div class="card kpi"><span class="lbl">Economia potencial</span>
      <span class="num">${comp.length ? money(potentialSaving()) : '—'}</span>
      <span class="lbl">soma da diferença para o 2º menor preço, 1 unidade de cada produto comparado no mercado mais barato</span></div>
  </div>
  <section class="dash-sec"><h2>Principais ofertas de hoje</h2><p class="small muted">Ordenadas pela maior vantagem percentual de cada oferta: diferença para o 2º menor preço entre mercados ou queda contra a mediana histórica, o que for maior. O critério de cada uma está no card.</p>
  ${aiDisclaimerHTML()}
  ${featured.length ? `<div class="offergrid">${featured.map((o) => offerCard(o, gmap)).join('')}</div>`
    : emptyBox('Nenhuma oferta vigente ainda', 'Assim que um folheto for cadastrado, as ofertas aparecem aqui com recorte e preço.', 'Criar conta grátis', 'conta')}
  </section>
  <section class="dash-sec"><h2>🔒 Com conta grátis você também vê</h2>
    <div class="card visitor-locked">
      <ul>
        <li>🏆 Ranking completo de economia entre os mercados</li>
        <li>🦉 Histórico completo de preços de todos os produtos desde jan/2026, com varredura diária, e o veredito da Olívia (oferta de verdade ou de fachada?)</li>
        <li>🗞️ Folhetos completos, página por página, com zoom no recorte</li>
        <li>🛒 Lista de compras e desejos com aviso quando o preço cair</li>
        <li>📲 Aplicativo instalável e notificações no celular</li>
      </ul>
      <button class="btn narrow" data-go="conta">Liberar tudo — é grátis</button>
    </div>
  </section>
  `}
  <footer>PriceLens.AI · preços dos mercados de ${esc(regionLabel())}, MG — confira sempre a validade da oferta. Histórico completo no site: preços de todos os produtos desde jan/2026, com varredura diária, economia de verdade pro bolso de São Gotardo.</footer>`
}
function insights() {
  const out = []
  const comp = comparedGroups()
  if (comp.some((g) => g.comparisonValid)) {
    const top = [...comp].filter((g) => g.comparisonValid).sort((a, b) => b.saving - a.saving)[0]
    out.push(`Maior economia em reais por embalagem agora: <b>${esc(top.product)} ${top.qty}${esc(top.unit)}</b> — ${money(top.best.price)} no ${esc(marketName(top.best.marketId))} (${esc(validityLabel(top.best))}) contra o 2º menor preço, ${money(top.rival.price)} no ${esc(marketName(top.rival.marketId))} (${esc(validityLabel(top.rival))}): ${money(top.saving)} a menos (${top.savingPct.toFixed(0)}% abaixo do 2º colocado), mesmo produto e quantidade.`)
    out.push(`Somando a diferença do 1º para o 2º menor preço nos ${pl(comp.length,'produto comparado','produtos comparados')}, a economia somada é de <b>${money(potentialSaving())}</b> — premissa: comprar 1 unidade de cada produto comparado, sempre no mercado mais barato. Não é a economia de uma cesta específica; para a sua cesta, use a Lista.`)
  }
  const wins = marketWins()
  const leader = Object.entries(wins).sort((a, b) => b[1] - a[1])[0]
  if (leader && leader[1] > 0) out.push(`O <b>${esc(marketName(leader[0]))}</b> é o mais barato em ${leader[1]} de ${pl(comp.length,'produto comparado','produtos comparados')} entre mercados — vale começar a lista por ele, conferindo item a item.`)
  const expiring = regionOffers().filter((o) => isValid(o) && o.validUntil && o.validUntil <= addDays(3))
  if (expiring.length) out.push(`${pl(expiring.length,'oferta vence','ofertas vencem')} em até 3 dias. Aproveite enquanto estão vigentes.`)
  const intel = economicIntel()
  if (intel.opportunities) out.push(`<b>${pl(intel.opportunities,'oportunidade real','oportunidades reais')}</b> contra o histórico do próprio mercado: nova mínima ou preço abaixo do habitual, com base de registros anteriores.`)
  if (intel.counts['Promoção recorrente']) out.push(`<b>${pl(intel.counts['Promoção recorrente'],'promoção recorrente','promoções recorrentes')}</b>: desconto anunciado, mas o preço é o habitual daquele mercado na maioria dos registros. Compare pelo preço, não pelo percentual.`)
  const expiredKnown = offersTotalKnown()
  const expired = expiredKnown == null ? 0
    : Math.max(0, expiredKnown - regionOffers().filter(isValid).length)
  if (expired) out.push(`${pl(expired,'oferta já venceu','ofertas já venceram')} e ${expired === 1 ? 'saiu' : 'saíram'} das contas do comparativo (só oferta vigente entra na comparação).`)
  if (!out.length) out.push('Quando houver folhetos de pelo menos dois mercados, os insights de economia aparecem aqui, calculados só com os preços cadastrados — sem número inventado.')
  return out
}
const addDays = (n) => { const d = new Date(todayISO() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
function marketWins() {
  const wins = {}; regionMarkets().forEach((m) => { wins[m.id] = 0 })
  for (const g of comparedGroups()) wins[g.best.marketId] = (wins[g.best.marketId] || 0) + 1
  return wins
}


// ---------- insights de IA (cacheados; reserva = insights calculados) ----------
let aiInsightsState = { hash: '', status: 'idle', items: [] }
function insightsSummary() {
  const valid = regionOffers().filter(isValid)
  const comp = comparedGroups()
  const wins = marketWins()
  const catSaving = {}
  comp.forEach((g) => { const c = categoryOf(g.product); catSaving[c] = (catSaving[c] || 0) + g.saving })
  return {
    cidade: `${regionLabel()}, MG`, data: todayISO(),
    ofertasVigentes: valid.length, mercados: regionMarkets().length,
    produtosComparados: comp.length, economiaPotencial: Number(potentialSaving().toFixed(2)),
    criterioEconomia: 'diferença do 1º menor preço para o 2º menor preço de outro mercado, mesmo produto + quantidade entre ofertas vigentes; economiaPotencial soma essa diferença em todos os produtos comparados, premissa de 1 unidade de cada um no mercado mais barato',
    comparados: comp.slice(0, 30).map((g) => ({
      produto: `${g.product} ${g.qty}${g.unit}`, categoria: categoryOf(g.product),
      menorPreco: g.best.price, mercadoMenor: marketName(g.best.marketId),
      segundoPreco: g.rival.price, mercadoSegundo: marketName(g.rival.marketId),
      validadeSegundo: normalizeValidity(g.rival.validUntil, g.rival.createdAt) || null,
      economia: Number(g.saving.toFixed(2)), economiaPct: Number(g.savingPct.toFixed(1)),
      mercadosComparados: g.markets, validadeMenor: normalizeValidity(g.best.validUntil, g.best.createdAt) || null,
    })),
    placarMercados: regionMarkets().map((m) => ({ mercado: m.name, maisBaratoEm: wins[m.id] || 0,
      ofertasVigentes: valid.filter((o) => o.marketId === m.id).length })),
    economiaPorCategoria: Object.entries(catSaving).map(([categoria, economia]) =>
      ({ categoria, economia: Number(economia.toFixed(2)) })),
    vencendoEm7Dias: dedupeOffers(valid.filter((o) => { const d = normalizeValidity(o.validUntil, o.createdAt)
      return d && d <= addDays(7) }).sort((a, b) => a.price - b.price)).slice(0, 20).map((o) => ({
      produto: `${o.product} ${o.qty}${o.unit}`, mercado: marketName(o.marketId),
      preco: o.price, vence: normalizeValidity(o.validUntil, o.createdAt) })),
    maioresEconomias: [...comp].filter((g) => g.comparisonValid).sort((a, b) => b.saving - a.saving).slice(0, 15).map((g) => ({
      produto: `${g.product} ${g.qty}${g.unit}`, menorPreco: g.best.price, mercadoMenor: marketName(g.best.marketId),
      segundoPreco: g.rival.price, mercadoSegundo: marketName(g.rival.marketId),
      economia: Number(g.saving.toFixed(2)), economiaPct: Number(g.savingPct.toFixed(1)) })),
    inteligenciaEconomica: (() => { const e = economicIntel(); return {
      registrosHistoricos: e.records, produtosAcompanhados: e.tracked,
      classificacao: e.counts,
      quedasReais: e.drops.map((r) => ({ produto: `${r.o.product} ${r.o.qty}${r.o.unit}`,
        mercado: marketName(r.o.marketId), preco: r.o.price, medianaNoMercado: Number(r.median.toFixed(2)),
        quedaVsMedianaPct: Number(r.vsMedianPct.toFixed(1)), registrosAnteriores: r.prior, classe: r.cls })),
      promocoesRecorrentes: e.recurring.map((r) => ({ produto: `${r.o.product} ${r.o.qty}${r.o.unit}`,
        mercado: marketName(r.o.marketId), preco: r.o.price, descontoAnunciadoPct: Number(r.announced.toFixed(1)),
        medianaNoMercado: Number(r.median.toFixed(2)), recorrenciaPct: Number((r.recurrence * 100).toFixed(0)),
        registrosAnteriores: r.prior })),
    } })(),
  }
}
const hashStr = (str) => { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0; return h.toString(36) }
function aiInsightsHTML() {
  if (aiInsightsState.status === 'idle') {
    try {
      const cached = JSON.parse(localStorage.getItem('pricelens-ai-insights') || 'null')
      if (cached?.items?.length && Date.now() - cached.at < 6 * 3600e3)
        aiInsightsState = { hash: cached.hash || '', status: 'ready', items: cached.items }
    } catch { /* sem cache: insights locais seguram o lugar */ }
  }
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
  if (!regionOffers().filter(isValid).length) return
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
  if (isVisitor()) return vInicioVisitante()
  const valid = regionOffers().filter(isValid)
  const comp = comparedGroups()
  const wins = marketWins()
  const maxSave = Math.max(1, ...comp.map((g) => g.saving))
  const byCat = {}
  valid.forEach((o) => { const c = categoryOf(o.product); byCat[c] = (byCat[c] || 0) + 1 })
  const expiringAll = dedupeOffers(valid.filter((o) => { const v = validityOf(o); return v && v <= addDays(6) })
    .sort((a, b) => validityOf(a).localeCompare(validityOf(b)) || a.price - b.price))
  const expiring = expiringAll.slice(0, 6)
  // KPI = total da janela sem deduplicar, igual ao grafico e ao texto.
  const expiringCount = expiringWindow(valid).total
  const leader = Object.entries(wins).sort((a, b) => b[1] - a[1])[0]
  const leaderTies = leader && leader[1] > 0
    ? Object.entries(wins).filter(([id, n]) => n === leader[1] && id !== leader[0]) : []
  const catSaving = {}
  comp.forEach((g) => { const c = categoryOf(g.product); catSaving[c] = (catSaving[c] || 0) + g.saving })
  const gmap = new Map(groups(true).map((g) => [groupKey(g.best), g]))
  const featured = dedupeOffers(valid.filter(isComparable).sort((a, b) => {
    const ga = gmap.get(groupKey(a)), gb = gmap.get(groupKey(b))
    const sa = Math.max(ga && ga.markets >= 2 ? ga.savingPct : 0, realDiscountPct(a))
    const sb2 = Math.max(gb && gb.markets >= 2 ? gb.savingPct : 0, realDiscountPct(b))
    return sb2 - sa || a.price - b.price
  })).slice(0, 12)
  const avgPct = comp.length ? comp.reduce((a, g) => a + g.savingPct, 0) / comp.length : 0
  // Blocos pesados montam ao rolar/idle tambem para admin/logado
  // (antes so o visitante definia dashLazyHTML e o skeleton ficava eterno).
  dashLazyHTML = () => `${dashboardChartsHTML(valid, comp, wins, catSaving, byCat)}
  ${economicIntelHTML()}`
  return `
  <h1>Dashboard</h1>
  <p class="muted">PriceLens.AI · mesmo produto, mesma quantidade, qualquer marca: onde está mais barato em ${esc(regionLabel())} hoje — ${pl(valid.length,'oferta vigente','ofertas vigentes')} em ${pl(regionMarkets().length,'mercado','mercados')}${comp.length ? `, diferença média de ${avgPct.toFixed(0)}% do 1º para o 2º menor preço nos ${pl(comp.length,'produto comparado','produtos comparados')}` : ''}.</p>
  ${regionSelectorHTML('dash-region')}
  ${!regionHasMarkets() ? regionEmptyHTML() : `
  ${betaCardHTML()}
  ${isAdmin() && suggestionsState.newCount > 0 ? `<div class="notice">💡 <b>${pl(suggestionsState.newCount,'sugestão nova','sugestões novas')}</b> da comunidade aguardando leitura.
    <button class="linkbtn" data-go="conta">Ver no painel ›</button></div>` : ''}
  ${isAdmin() && reportsState.newCount > 0 ? `<div class="notice">⚠ <b>${pl(reportsState.newCount,'oferta reportada','ofertas reportadas')}</b> como divergentes aguardando revisão.
    <button class="linkbtn" data-go="conta">Revisar no painel ›</button></div>` : ''}
  ${isAdmin() && queueState.newCount > 0 ? `<div class="notice">🗞️ <b>${pl(queueState.newCount,'folheto novo','folhetos novos')}</b> da vigia automática aguardando sua revisão — nada subiu para o site ainda.
    <button class="linkbtn" data-go="novo">Revisar folhetos ›</button></div>` : ''}
  <div class="grid kpis">
    <button class="card hot kpi" data-kpi="melhores"><span class="lbl">Economia potencial</span>
      <span class="num">${comp.length ? money(potentialSaving()) : '—'}</span>
      <span class="lbl">soma vs 2º menor preço nos ${pl(comp.length,'produto comparado','produtos comparados')}, 1 unidade de cada no mais barato</span>
      <span class="kpi-link">Ver o comparativo ›</span></button>
    <button class="card kpi" data-kpi="melhor-mercado"><span class="lbl">Mais vitórias no comparativo</span>
      <span class="num small-num">${leader ? esc(marketName(leader[0])) : '—'}</span>
      <span class="lbl">${leader && leader[1] > 0 ? `mais barato em ${leader[1]} de ${pl(comp.length,'produto comparado','produtos comparados')}${leaderTies.length ? ` (empate com ${leaderTies.map(([id]) => esc(marketName(id))).join(', ')})` : ''} — não é a cesta mais barata, confira a Lista` : 'sem comparação ainda'}</span>
      <span class="kpi-link">Ver mercados ›</span></button>
    <button class="card kpi" data-kpi="maior-economia"><span class="lbl">Maior diferença vs 2º preço</span>
      <span class="num">${comp[0]?.comparisonValid ? comp[0].savingPct.toFixed(0) + '%' : '—'}</span>
      <span class="lbl">${comp[0]?.comparisonValid ? `${esc(comp[0].product)} ${comp[0].qty}${esc(comp[0].unit)}: ${money(comp[0].best.price)} no ${esc(marketName(comp[0].best.marketId))} contra ${money(comp[0].rival.price)} no ${esc(marketName(comp[0].rival.marketId))}` : 'nenhum produto comparado'}</span>
      <span class="kpi-link">Ver o ranking ›</span></button>
    <button class="card kpi" data-kpi="vencendo"><span class="lbl">Vencendo em 7 dias</span>
      <span class="num">${expiringCount}</span>
      <span class="lbl">ofertas vigentes vencendo hoje ou nos próximos 6 dias</span>
      <span class="kpi-link">Ver ofertas ›</span></button>
    <button class="card kpi" data-kpi="ofertas"><span class="lbl">Ofertas vigentes</span>
      <span class="num">${valid.length}</span>
      <span class="lbl">em ${pl(regionMarkets().length,'mercado','mercados')}</span>
      <span class="kpi-link">Ver ofertas ›</span></button>
    <button class="card kpi" data-kpi="folhetos"><span class="lbl">Folhetos guardados</span>
      <span class="num">${totalDisplay(flyersTotalKnown())}</span>
      <span class="lbl">${archiveLoaded ? regionOffers().filter((o) => o.flyerId).length + ' ofertas vindas de folheto' : valid.filter((o) => o.flyerId).length + ' ofertas vigentes vindas de folheto'}</span>
      <span class="kpi-link">Ver folhetos ›</span></button>
  </div>
  ${isAdmin() ? `<div class="dash-actions">
    <button class="btn narrow dash-action" data-go="novo">${icon('camera')}<span>Enviar folheto</span></button>
    <button class="btn ghost narrow dash-action" data-go="estudio">${icon('instagram')}<span>Estúdio de Prompts</span></button>
    <a class="btn ghost narrow dash-action" href="https://analytics.google.com" target="_blank" rel="noopener noreferrer" style="text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:8px">${icon('grafico')}<span>Google Analytics ↗</span></a>
  </div>` : ''}

  <div class="dash-top">
    ${supportersSectionHTML()}
    <section class="dash-sec"><h2 class="olivia-head">${mascotAnim('olivia-grafico-queda', 'olivia-head-anim')} Insights da Olívia, a analista</h2>
    ${aiInsightsHTML()}</section>
  </div>

  <section class="dash-sec"><h2>Ofertas em destaque agora</h2><p class="small muted">Ordenadas pela maior vantagem percentual de cada oferta: diferença para o 2º menor preço entre mercados ou queda contra a mediana histórica, o que for maior.</p>
  ${aiDisclaimerHTML()}
  ${featured.length ? `<div class="offergrid">${featured.map((o) => offerCard(o, gmap)).join('')}</div>
    <div class="row" style="margin-top:12px"><button class="btn ghost narrow" data-go="ofertas">Ver todas as ${valid.length} ofertas vigentes ›</button>
    <button class="btn ghost narrow" data-go="melhores">Comparativo de ofertas ›</button></div>`
  : emptyBox('Nenhuma oferta vigente ainda', 'Assim que um folheto for cadastrado, as ofertas aparecem aqui com recorte e preço.', 'Enviar folheto', 'novo')}
  </section>


  <div data-dash-lazy><div class="card" role="status" aria-label="Carregando gráficos e inteligência econômica">
    <div class="skeleton-lines"><span></span><span></span><span></span><span></span></div>
    <p class="small muted">Carregando gráficos e inteligência econômica…</p></div></div>
  `}
  <footer>PriceLens.AI · preços dos mercados de ${esc(regionLabel())}, MG — confira sempre a validade da oferta. Histórico completo no site: preços de todos os produtos desde jan/2026, com varredura diária, economia de verdade pro bolso de São Gotardo.<br>
  ${isAdmin() ? '<button class="linkbtn" id="clear-all">Limpar todos os dados</button>' : ''}</footer>`
}

function bestCardHTML(g, gi) {
  return `
    <div class="card best-card" style="margin-bottom:12px">
      <div class="row best-head"><span class="best-title"><span class="badge info">#${gi + 1}</span> <b>${esc(g.product)}</b> ${g.qty}${esc(g.unit)}
        <span class="badge info">${esc(categoryOf(g.product))}</span>
        <span class="badge warn">${pl(g.markets,'mercado','mercados')}</span></span>
        <span class="best-head-badges">${discountBadge(g.best)} ${verdictBadge(g.best)}
        ${g.comparisonValid ? `<span class="badge ok">−${g.savingPct.toFixed(0)}% vs 2º preço · economize ${money(g.saving)}</span>` : ''}
        <button class="chip" data-history="${g.best.id}">Histórico</button></span></div>
      <div class="best-stats">
        <div><span class="lbl">Menor preço</span><span>${oldPriceHTML(g.best)}<b class="price">${money(g.best.price)}</b></span>
          <span class="small muted">${esc(marketName(g.best.marketId))}${g.best.brand ? ' · ' + esc(g.best.brand) : ''}</span></div>
        <div><span class="lbl">2º menor preço</span><b>${g.markets >= 2 ? money(g.rival.price) : '—'}</b>
          <span class="small muted">${g.markets >= 2 ? `${esc(marketName(g.rival.marketId))}${g.rival.brand ? ' · ' + esc(g.rival.brand) : ''} · ${esc(validityLabel(g.rival))}` : 'sem segundo mercado'}</span></div>
        <div><span class="lbl">Economia vs 2º preço</span><b style="color:var(--green)">${g.comparisonValid ? money(g.saving) + ' (' + g.savingPct.toFixed(0) + '%)' : '—'}</b>
          <span class="small muted">${g.markets >= 2 && !g.comparisonValid ? 'diferença abaixo do piso do comparativo (R$ 0,50 e 2%): não conta como economia' : 'por embalagem, 1º contra 2º colocado'}</span></div>
        <div><span class="lbl">Preço por ${g.unit === 'g' ? 'kg' : g.unit === 'ml' ? 'L' : esc(g.unit)}</span><b>${unitPriceLabel(g.best)}</b>
          <span class="small muted">no menor preço</span></div>
        <div><span class="lbl">Validade</span><b>${fmtDate(normalizeValidity(g.best.validUntil, g.best.createdAt))}</b>
          <span class="small muted">da melhor oferta</span></div>
      </div>
      <div class="best-body">
      ${g.best.crop ? `<button class="preview best-preview" data-view-offer="${g.best.id}" title="Ver no folheto">
        ${thumbImg(g.best.crop, 'crop', 'Recorte do folheto')}</button>` : '<div class="best-preview-empty">Sem recorte</div>'}
      <div class="best-table-wrap"><table class="resp-table best-table"><tr><th>Mercado</th><th>Marca</th><th>Preço</th><th>Desconto</th><th>Por ${esc(g.unit)}</th><th>Dif. p/ menor</th><th>Validade</th><th></th></tr>
      ${g.offers.map((o, i) => `<tr>
        <td class="wide" data-label="Mercado"><b>${esc(marketName(o.marketId))}</b>${o.id === g.best.id ? ' <span class="badge ok">1º · menor</span>' : o.id === g.rival.id && g.markets >= 2 ? ' <span class="badge warn">2º menor</span>' : ''}</td><td data-label="Marca">${esc(o.brand || '—')}</td>
        <td data-label="Preço" class="${i === 0 ? 'price' : ''}" style="${i === 0 ? 'font-size:1.1rem' : ''}">${oldPriceHTML(o)}${money(o.price)}</td>
        <td data-label="Desconto">${discountPct(o) >= 1 ? `<span class="badge discount">−${discountPct(o).toFixed(0)}% anunciado</span>` : '—'} ${verdictBadge(o)}</td>
        <td data-label="Por ${esc(g.unit)}">${unitPriceLabel(o)}</td>
        <td data-label="Dif. p/ menor">${o.price > g.best.price ? '+' + money(o.price - g.best.price) : '—'}</td>
        <td data-label="Validade">${fmtDate(normalizeValidity(o.validUntil, o.createdAt))}</td>
        <td class="wide"><div class="table-actions"><button class="chip" data-add-list="${o.id}">+ Lista</button>
            <button class="chip" data-history="${o.id}">Histórico</button> ${reportButton(o)}</div></td></tr>`).join('')}
      </table></div></div>
      ${g.altBrand ? `<p class="small" style="margin:8px 0 0"><span class="badge warn">≠ marca</span> Alternativa de outra marca: ${esc(g.altBrand.brand || 'sem marca')} ${money(g.altBrand.price)} no ${esc(marketName(g.altBrand.marketId))} — fora da economia anunciada.</p>` : ''}
      ${g.outside && g.outside.length ? `<div class="offer-obs" role="note" style="margin-top:8px"><b>⚠️ Há menor com condição/variante/tipo diferente:</b> ${g.outside.slice(0,3).map((x) => `${x.badges.some((b) => b.includes('tipo') || b.includes('variante')) ? esc(x.offer.product) + ' ' : ''}${esc(marketName(x.offer.marketId))} ${money(x.offer.price)}${x.offer.brand ? ' ' + esc(x.offer.brand) : ''} ${x.badges.map(esc).join(' ')}${offerCondition(x.offer) ? ' · ' + esc(offerCondition(x.offer)) : ''}${offerAlert(x.offer) ? ' · ' + esc(offerAlert(x.offer)) : ''}`).join(' · ')}<br><span>Fora do ranking de avulso — confira a condição no folheto.</span></div>` : ''}
    </div>`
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
  infiniteAppend.best = (from, to) => comp.slice(from, to).map((g, i) => bestCardHTML(g, from + i)).join('')
  const totalComp = comp.length
  if (ui.bestCount > 0) comp = comp.slice(0, ui.bestCount)
  const avgPct = compared.length ? compared.reduce((a, g) => a + g.savingPct, 0) / compared.length : 0
  // KPI de decisão: produtos comparados cuja melhor oferta vence em até
  // 48h — comprar agora ou perder o menor preço.
  const exp48 = compared.filter((g) => { const v = normalizeValidity(g.best.validUntil, g.best.createdAt)
    return v && v >= todayISO() && v <= addDays(2) }).length
  const stat = (lbl, num, sub) => `<div class="card"><div class="lbl">${lbl}</div><div class="num">${num}</div><div class="lbl">${sub}</div></div>`
  return `
  <h1>Comparativo de ofertas</h1>
  ${regionSelectorHTML('dash-region')}
  ${!regionHasMarkets() ? regionEmptyHTML('produtos comparados') : `
  <p class="muted">O comparativo escancarado: mesmo produto + quantidade em todos os mercados, independente da marca — quem está mais barato, quanto custa nos outros e a diferença em R$ e %, com validade e preço por kg/L/unidade.</p>
  ${aiDisclaimerHTML()}
  ${isAdmin() ? `<div class="row" style="margin:10px 0"><button class="btn narrow" data-comparative-top10>🏆 Gerar prompt Top 10 maior economia no Estúdio</button></div>` : ''}
  <div class="grid cards best-kpis">
    <div class="card hot"><div class="lbl">Economia potencial somada</div>
      <div class="num">${compared.length ? money(potentialSaving()) : '—'}</div>
      <div class="lbl">soma da diferença do 1º para o 2º menor preço, 1 unidade de cada produto comparado no mercado mais barato</div></div>
    ${stat('Produtos comparados', compared.length, `de ${pl(allGroups.length,'produto + quantidade vigente','produtos + quantidades vigentes')} sem condição/alerta`)}
    ${stat('Diferença média vs 2º preço', compared.length ? avgPct.toFixed(0) + '%' : '—', `média da diferença do 1º para o 2º menor preço nos ${pl(compared.length,'produto comparado','produtos comparados')}`)}
    ${(() => { const t = [...compared].filter((g) => g.comparisonValid).sort((a, b) => b.saving - a.saving)[0]
      return stat('Maior economia vs 2º preço', t ? money(t.saving) : '—',
        t ? `${esc(t.product)} ${t.qty}${esc(t.unit)}: ${money(t.best.price)} no ${esc(marketName(t.best.marketId))} contra ${money(t.rival.price)} no ${esc(marketName(t.rival.marketId))} (${t.savingPct.toFixed(0)}%)` : 'aguardando 2 mercados') })()}
    ${stat('⏰ Melhor preço vencendo já', compared.length ? exp48 : '—',
      `produtos comparados cuja melhor oferta vence até ${fmtDate(addDays(2))} — decidir já`)}
  </div>
  ${!compared.length && allGroups.length ? `<div class="notice">Por enquanto há ofertas de um mercado só, então ainda não dá para comparar entre mercados. Abaixo está o melhor preço atual de cada produto; cadastre o folheto de outro mercado que o ranking de economia liga sozinho.</div>` : ''}
  <label>Buscar produto ou marca</label>
  <input id="best-q" placeholder="Ex.: arroz, café..." value="${esc(ui.bestQ)}">
  <div class="row"><div><label>Categoria</label>
    <select id="best-cat"><option value="">Todas as categorias</option>
    ${cats.map((c) => `<option ${ui.bestCat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
    <div><label>Mercado</label><select id="best-market"><option value="">Todos os mercados</option>
    ${regionMarkets().map((m) => `<option value="${m.id}" ${ui.bestMarket === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
    <div><label>Ordenar</label><select id="best-sort">
      <option value="pct" ${ui.bestSort === 'pct' ? 'selected' : ''}>Maior economia %</option>
      <option value="valor" ${ui.bestSort === 'valor' ? 'selected' : ''}>Maior economia R$</option>
      <option value="preco" ${ui.bestSort === 'preco' ? 'selected' : ''}>Menor preço</option>
      <option value="mercados" ${ui.bestSort === 'mercados' ? 'selected' : ''}>Mais mercados comparados</option>
      <option value="desconto" ${ui.bestSort === 'desconto' ? 'selected' : ''}>Maior queda vs mediana histórica</option>
      <option value="vencendo" ${ui.bestSort === 'vencendo' ? 'selected' : ''}>Vencendo primeiro</option></select></div>
    <div><label>Quantidade (Top)</label><select id="best-count">
      ${[[0,'Todos'],[5,'Top 5'],[10,'Top 10'],[15,'Top 15'],[20,'Top 20']].map(([v,l]) =>
        `<option value="${v}" ${ui.bestCount === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
  ${ui.bestCount > 0 && totalComp > comp.length ? `<p class="small muted">Mostrando os ${comp.length} primeiros de ${totalComp} pelo critério escolhido.</p>` : ''}
  <div class="cardlist best-list" data-infinite-list="best" style="margin-top:14px">
  ${comp.length ? comp.slice(0, ui.bestLimit).map((g, gi) => bestCardHTML(g, gi)).join('')
  : emptyBox('🦊 Faro farejou tudo e não achei...',
      'Nenhum produto com esse filtro. Limpe a busca ou troque categoria/mercado. Quando o mesmo produto, na mesma quantidade, existir em dois mercados, ele entra aqui com a diferença de preço, independente da marca.',
      'Cadastrar ofertas', 'novo', 'anim:faro-compara-etiquetas')}
  </div>
  ${infiniteFooter('best', Math.min(ui.bestLimit, comp.length), comp.length)}`}`
}

// ---------- Ofertas ----------
function offerCard(o, gmap) {
  const g = gmap.get(groupKey(o))
  const isBest = g && g.best.id === o.id
  const saving = g && g.comparisonValid && isBest ? g.saving : 0
  const cheaper = g && g.markets >= 2 && !isBest && g.best.price < o.price ? g.best : null
  return `<div class="card offer-card">
    ${o.crop ? `<button class="preview" data-view-offer="${o.id}" title="Ver no folheto">
      ${thumbImg(o.crop, 'crop', 'Recorte da oferta ' + o.product)}</button>`
      : `<button class="preview empty-preview" data-view-offer="${o.id}"><span>Ver no folheto</span></button>`}
    <div style="margin-top:8px"><button class="linkbtn" style="padding:0;color:var(--text)" data-history="${o.id}" title="Ver histórico de preço"><b>${esc(o.product)}</b> ${o.qty}${esc(o.unit)}</button> ${o.brand ? `<span class="muted">· ${esc(o.brand)}</span>` : ''}</div>
    <div>${oldPriceHTML(o)}<span class="price ${isValid(o) ? '' : 'red'}">${money(o.price)}</span> ${discountBadge(o)}</div>
    <div class="small muted">${isComparable(o) ? `${unitPriceLabel(o)} · ` : ''}${esc(marketName(o.marketId))}</div>
    ${observationHTML(o)}
    ${g && g.markets >= 2 ? `<div class="compare-frame"><b>⚔️ Comparativo</b>${g.offers.map((x) => `
      <div class="compare-row ${x.id === g.best.id ? 'best' : ''}"><span>${x.id === g.best.id ? '🏆 ' : ''}${esc(marketName(x.marketId))}${x.brand ? ' · ' + esc(x.brand) : ''}</span>
      <b>${money(x.price)}</b><span>${x.price > g.best.price ? `+${money(x.price - g.best.price)} (+${((x.price - g.best.price) / g.best.price * 100).toFixed(0)}%)` : 'mais barato'}</span></div>`).join('')}</div>` : ''}
    <div class="small" style="margin:6px 0">
      ${isValid(o) ? '<span class="badge ok">vigente</span>' : '<span class="badge exp">vencida</span>'}
      ${o.validUntil ? `<span class="badge warn">até ${fmtDate(o.validUntil)}</span>` : ''}
      ${saving > 0 ? `<span class="badge ok">menor preço · ${money(saving)} abaixo do 2º menor, ${money(g.rival.price)} no ${esc(marketName(g.rival.marketId))}</span>` : ''}
      ${cheaper ? `<span class="badge warn">há mais barato: ${money(cheaper.price)} no ${esc(marketName(cheaper.marketId))}</span>` : ''}
      ${g && g.outside && g.outside.length && isBest ? `<span class="badge warn">⚠️ há menor: ${g.outside.slice(0,2).map((x) => `${esc(marketName(x.offer.marketId))} ${money(x.offer.price)} ${x.badges.map(esc).join(' ')}`).join(' · ')}</span>` : ''}
      ${g && g.altBrand && isBest ? `<span class="badge warn">≠ marca: ${esc(g.altBrand.brand || '')} ${money(g.altBrand.price)} no ${esc(marketName(g.altBrand.marketId))}</span>` : ''}
      ${verdictBadge(o)}
      ${offerCategoryHTML(o)} ${illustrativeSeal(o)}</div>
    <div class="offer-actions"><button class="chip" data-add-list="${o.id}">+ Lista</button>
    <button class="chip" data-history="${o.id}">Histórico</button>
    ${reportButton(o)}
    ${isAdmin() ? `<button class="chip" data-edit-offer="${o.id}">Editar</button><button class="chip" data-del-offer="${o.id}">Excluir</button>` : ''}</div>
  </div>`
}
function offerRowHTML(o, gmap, savingOf) {
  return `<tr><td class="wide">${o.crop ? `<button class="preview mini" data-view-offer="${o.id}">${thumbImg(o.crop, 'crop', 'Recorte', 240)}</button>` : ''}</td>
          <td class="wide" data-label="Produto"><b>${esc(o.product)}</b> ${o.qty}${esc(o.unit)} ${o.brand ? `<span class="muted">${esc(o.brand)}</span>` : ''} ${flagBadges(o)}<div>${offerCategoryHTML(o)}</div></td>
          <td data-label="Mercado">${esc(marketName(o.marketId))}</td><td data-label="Preço">${oldPriceHTML(o)}${money(o.price)}</td>
          <td data-label="Desconto">${discountPct(o) >= 1 ? `<span class="badge discount">−${discountPct(o).toFixed(0)}% anunciado</span>` : '—'} ${verdictBadge(o)}</td>
          <td data-label="Por unidade">${isComparable(o) ? unitPriceLabel(o) : '—'}</td>
          <td data-label="Economia">${savingOf(o) > 0 ? money(savingOf(o)) : '—'}</td>
          <td data-label="Validade">${isValid(o) ? fmtDate(o.validUntil) : '<span class="badge exp">vencida</span>'}</td>
          <td class="wide"><div class="table-actions"><button class="chip" data-add-list="${o.id}">+ Lista</button>
              <button class="chip" data-history="${o.id}">Histórico</button> ${reportButton(o)}
              ${isAdmin() ? `<button class="chip" data-del-offer="${o.id}">Excluir</button>` : ''}</div></td></tr>`
}
function vOfertas() {
  const allOffers = regionOffers()
  const valid = allOffers.filter(isValid)
  const totalOffers = offersTotalKnown()
  const expiredCount = totalOffers == null ? null
    : Math.max(0, totalOffers - valid.length)
  const gmap = new Map(groups(true).map((g) => [groupKey(g.best), g]))
  let list = ui.onlyValid ? [...valid] : [...allOffers]
  if (ui.offersMarket) list = list.filter((o) => o.marketId === ui.offersMarket)
  if (ui.onlyDiscount) list = list.filter((o) => discountPct(o) >= 1)
  if (ui.offersQ) list = list.filter((o) => norm(o.product + ' ' + (o.brand || '')).includes(norm(ui.offersQ)))
  // Contagem por categoria sobre o conjunto que a aba está mostrando
  // (vigência + mercado + desconto + busca), antes do filtro de
  // categoria: o número de cada categoria é quantas ofertas dela
  // aparecem ao escolhê-la, pela mesma associação do Estúdio.
  // Categoria única: cada oferta conta em UMA categoria só, então a
  // soma das contagens bate com o total mostrado (sem sobreposição).
  const catCounts = {}
  for (const c of [...THEME_CATEGORIES, QUARANTINE]) catCounts[c] = 0
  for (const o of list) {
    const c = classificationOf(o.product, o.categoryOverride)
    catCounts[c.category || QUARANTINE]++
    for (const t of c.occasions) catCounts[t]++
  }
  const poolCount = list.length
  if (ui.offersCat) {
    ui.offersCat = normalizeCategoryTheme(ui.offersCat)
    list = list.filter((o) => ui.offersCat === QUARANTINE
      ? categoryOf(o.product, o.categoryOverride) === QUARANTINE
      : themeMatchOffer(o.product, principalCategoryOf(o.product),
          ui.offersCat, o.categoryOverride))
  }
  const savingOf = (o) => { const g = gmap.get(groupKey(o)); return g && g.comparisonValid && g.best.id === o.id ? g.saving : 0 }
  if (ui.offersSort === 'economia') list.sort((a, b) => savingOf(b) - savingOf(a))
  if (ui.offersSort === 'preco') list.sort((a, b) => a.price - b.price)
  if (ui.offersSort === 'nome') list.sort((a, b) => a.product.localeCompare(b.product))
  if (ui.offersSort === 'validade') list.sort((a, b) => (a.validUntil || '9999').localeCompare(b.validUntil || '9999'))
  if (ui.offersSort === 'desconto') list.sort((a, b) => realDiscountPct(b) - realDiscountPct(a))
  infiniteAppend.offers = (from, to) => ui.offersMode === 'grade'
    ? list.slice(from, to).map((o) => offerCard(o, gmap)).join('')
    : list.slice(from, to).map((o) => offerRowHTML(o, gmap, savingOf)).join('')
  const stat = (lbl, num, sub, action) => `<div class="card"><div class="lbl">${lbl}</div>
    <div class="num">${num}</div><div class="lbl">${sub}</div>
    <button class="linkbtn" data-stat="${action}">Mostrar ›</button></div>`
  return `
  <h1>Ofertas</h1>
  ${regionSelectorHTML('dash-region')}
  ${!regionHasMarkets() ? regionEmptyHTML() : `
  <p class="muted">Todas as ofertas cadastradas em ${esc(regionLabel())}, com o recorte do folheto, o preço por unidade e a economia de cada uma.</p>
  ${isAdmin() && archiveLoaded && allOffers.some((o) => o.flyerId && !o.crop) ? `<div class="pair-grid">
    <div class="card" style="border-color:var(--orange)">
      <h3 style="margin-top:0">✂️ ${pl(allOffers.filter((o) => o.flyerId && !o.crop).length,'oferta','ofertas')} sem recorte de imagem</h3>
      <p class="small muted">São ofertas já no site cuja foto recortada do produto não foi gerada (ex.: folheto que veio da vigia). Dá para reprocessar a partir das páginas guardadas, sem reler o folheto.</p>
      <button class="btn" data-go="folhetos" style="min-height:48px">Ir para Folhetos e reprocessar recortes ›</button>
    </div>
    ${aiDisclaimerHTML()}
  </div>` : aiDisclaimerHTML()}
  <div class="grid cards offers-kpis">
    ${stat('Ofertas no total', totalDisplay(totalOffers), totalOffers == null ? 'contando o arquivo completo…' : `em ${pl(regionMarkets().length,'mercado','mercados')} de ${regionLabel()}, contando vigentes e vencidas`, 'todas')}
    ${stat('Vigentes', valid.length, 'dentro da validade hoje; com condição/alerta ficam fora do comparativo', 'vigentes')}
    ${stat('Vencidas', totalDisplay(expiredCount), expiredCount == null ? 'contando o arquivo completo…' : 'fora das contas até atualizar o folheto', 'vencidas')}
    ${stat('Produtos na grade', gmap.size, 'produto + quantidade vigente sem condição/alerta, independente da marca', 'grade')}
    ${(() => { const in48 = valid.filter((o) => { const v = normalizeValidity(o.validUntil, o.createdAt); return v && v <= new Date(Date.parse(todayISO() + 'T12:00:00Z') + 2 * 864e5).toISOString().slice(0, 10) }).length
      return stat('Vencendo já', in48, in48 ? `ofertas vigentes vencendo até ${fmtDate(addDays(2))}` : 'nenhuma oferta vigente vencendo até ' + fmtDate(addDays(2)), 'validade') })()}
  </div>
  <label>Buscar produto ou marca</label>
  <input id="offers-q" placeholder="Ex.: leite, arroz..." value="${esc(ui.offersQ)}">
  <div class="row"><div><label>Categoria principal (única por oferta) ou etiqueta de ocasião</label><select id="offers-cat">
    <option value="">Todas as categorias (${poolCount})</option>
    ${MAIN_CATEGORIES.map((c) => `<option value="${esc(c)}" ${ui.offersCat === c ? 'selected' : ''}>${esc(c)} (${catCounts[c]})</option>`).join('')}
    ${OCCASION_TAGS.map((c) => `<option value="${esc(c)}" ${ui.offersCat === c ? 'selected' : ''}>🎄 ${esc(c)} — etiqueta de ocasião (${catCounts[c]})</option>`).join('')}
    ${catCounts[QUARANTINE] ? `<option value="${esc(QUARANTINE)}" ${ui.offersCat === QUARANTINE ? 'selected' : ''}>⚠️ ${esc(QUARANTINE)} (${catCounts[QUARANTINE]})</option>` : ''}</select></div>
    <div><label>Mercado</label><select id="offers-market">
    <option value="">Todos os mercados</option>
    ${regionMarkets().map((m) => `<option value="${m.id}" ${ui.offersMarket === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
    <div><label>Ordenar</label><select id="offers-sort">
      ${[['economia', 'Maior economia vs 2º preço'], ['desconto', 'Maior queda vs mediana histórica'], ['preco', 'Menor preço'], ['nome', 'Nome'], ['validade', 'Validade']].map(([v, l]) =>
        `<option value="${v}" ${ui.offersSort === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
  <div class="row" style="margin-top:12px">
    <label class="check narrow" style="margin:0"><input type="checkbox" id="only-valid" ${ui.onlyValid ? 'checked' : ''}> Só vigentes</label>
    <label class="check narrow" style="margin:0"><input type="checkbox" id="only-discount" ${ui.onlyDiscount ? 'checked' : ''}> Só com desconto anunciado no folheto</label>
    <span class="narrow"><button class="chip ${ui.offersMode === 'grade' ? 'on' : ''}" data-mode="grade">Grade</button>
    <button class="chip ${ui.offersMode === 'lista' ? 'on' : ''}" data-mode="lista">Lista</button></span>
  </div>
  <div style="margin-top:14px">
  ${!list.length ? emptyBox('🦊 Faro farejou tudo e não achei...',
      'Nenhuma oferta com esse filtro. Limpe a busca, troque a categoria ou o mercado, ou desmarque “Só vigentes”. Se ainda não cadastrou nada, envie um folheto.',
      'Cadastrar ofertas', 'novo', 'anim:faro-rastro-moedas')
    : ui.offersMode === 'grade'
      ? `<div class="offergrid" data-infinite-list="offers">${list.slice(0, ui.offersLimit).map((o) => offerCard(o, gmap)).join('')}</div>`
      : `<div class="card"><table class="resp-table">
        <tr><th></th><th>Produto</th><th>Mercado</th><th>Preço</th><th>Desconto</th><th>Por unidade</th><th>Economia</th><th>Validade</th><th></th></tr>
        <tbody data-infinite-list="offers">${list.slice(0, ui.offersLimit).map((o) => offerRowHTML(o, gmap, savingOf)).join('')}</tbody>
        </table></div>`}
  ${infiniteFooter('offers', Math.min(ui.offersLimit, list.length), list.length)}
  </div>`}`
}

// ---------- Folhetos ----------
function flyerChecks() {
  const noPage = regionOffers().filter((o) => o.flyerId && !o.pageId).length
  const seen = new Map(); let dup = 0
  for (const o of regionOffers()) {
    const k = `${groupKey(o)}|${o.marketId}|${o.price}`
    if (seen.has(k)) dup++; else seen.set(k, 1)
  }
  const noAddress = regionMarkets().filter((m) => !m.address).length
  const withCrop = regionOffers().filter((o) => o.crop).length
  return { noPage, dup, noAddress, withCrop }
}
// Relatório de conferência (admin, somente leitura): nada é apagado/corrigido.
function flyerAuditReport() {
  const today = todayISO()
  const lines = []
  const byFlyer = new Map(regionFlyers().map((f) => [f.id, regionOffers().filter((o) => o.flyerId === f.id)]))
  const label = (f) => `${marketName(f.marketId)} · ${f.title || 'Folheto'} · ${fmtDate(f.validFrom)} a ${fmtDate(f.validUntil)}`
  const zero = regionFlyers().filter((f) => !(byFlyer.get(f.id) || []).length)
  lines.push(zero.length ? `⚠️ ${pl(zero.length,'folheto','folhetos')} com ZERO ofertas (candidatos a releitura): ${zero.map(label).join(' | ')}`
    : '✅ Nenhum folheto com zero ofertas.')
  // duplicados: mesmo mercado + validade + nº de páginas
  const seenF = new Map(); const dupF = []
  for (const f of regionFlyers()) {
    const k = `${f.marketId}|${f.validFrom || ''}|${f.validUntil || ''}|${f.pages?.length || 0}`
    if (seenF.has(k)) dupF.push(f); else seenF.set(k, f)
  }
  lines.push(dupF.length ? `⚠️ ${pl(dupF.length,'folheto','folhetos')} possivelmente duplicados (mesmo mercado, validade e páginas): ${dupF.map(label).join(' | ')}`
    : '✅ Nenhum folheto duplicado detectado.')
  const seenO = new Map(); let dupO = 0
  for (const o of regionOffers()) {
    const k = `${groupKey(o)}|${o.marketId}|${o.price}`
    if (seenO.has(k)) dupO++; else seenO.set(k, 1)
  }
  lines.push(dupO ? `⚠️ ${pl(dupO,'oferta repetida','ofertas repetidas')} (mesmo produto, mercado e preço).`
    : '✅ Nenhuma oferta repetida.')
  const expiredActive = regionFlyers().filter((f) => f.validUntil && normalizeValidity(f.validUntil, f.createdAt) < today
    && (byFlyer.get(f.id) || []).some((o) => isValid(o)))
  lines.push(expiredActive.length ? `⚠️ ${pl(expiredActive.length,'folheto vencido','folhetos vencidos')} ainda com ofertas vigentes: ${expiredActive.map(label).join(' | ')}`
    : '✅ Nenhum folheto vencido com ofertas vigentes.')
  const reread = regionFlyers().filter((f) => {
    const offers = byFlyer.get(f.id) || []
    return offers.length && offers.filter((o) => !o.crop).length > offers.length / 2
  })
  lines.push(reread.length ? `🔎 ${pl(reread.length,'folheto candidato','folhetos candidatos')} a releitura (maioria das ofertas sem recorte): ${reread.map(label).join(' | ')}`
    : '✅ Nenhum candidato óbvio a releitura.')
  const ghosts = regionOffers().filter(isValid).map((o) => ({ o, g: ghostOfferScore(o) })).filter((r) => r.g)
  lines.push(`👻 Base "oferta fantasma" (interno, sem denúncia pública): ${pl(ghosts.length,'oferta','ofertas')} com histórico suficiente para análise futura.`)
  return lines
}

// ---------- detecção de folheto/ofertas duplicadas ----------
// Comparação local com o que já está carregado (banco já sincronizado):
// não consome IA nem rede extra. IA só entra se o admin mandar reler.
const cents = (v) => Math.round(Number(v || 0) * 100)
const offerDupKey = (o, marketId, validUntil) =>
  `${groupKey(o)}|${marketId}|${cents(o.price)}|${o.oldPrice ? cents(o.oldPrice) : ''}|${normalizeValidity(validUntil, todayISO())}`
function analyzeDuplicates(rows, marketId, validUntil) {
  const empty = { exact: [], exactIdx: new Set(), near: 0, bestFlyer: null, bestOverlap: 0, internal: 0 }
  if (!marketId || !rows?.length) return empty
  const existing = S.offers.filter((o) => o.marketId === marketId)
  const byKey = new Map(existing.map((o) => [offerDupKey(o, o.marketId, o.validUntil), o]))
  const byProductPrice = new Set(existing.map((o) => `${groupKey(o)}|${cents(o.price)}`))
  const exact = [], exactIdx = new Set(); let near = 0
  const seenInternal = new Set(); let internal = 0
  rows.forEach((r, i) => {
    const k = offerDupKey(r, marketId, validUntil)
    if (seenInternal.has(k)) internal++; else seenInternal.add(k)
    const hit = byKey.get(k)
    if (hit) { exact.push(hit); exactIdx.add(i) }
    else if (byProductPrice.has(`${groupKey(r)}|${cents(r.price)}`)) near++
  })
  // folheto existente com maior sobreposição de ofertas exatas
  const perFlyer = new Map()
  for (const o of exact) if (o.flyerId) perFlyer.set(o.flyerId, (perFlyer.get(o.flyerId) || 0) + 1)
  let bestFlyer = null, bestOverlap = 0
  for (const [fid, n] of perFlyer) if (n > bestOverlap) { bestOverlap = n; bestFlyer = S.flyers.find((f) => f.id === fid) || null }
  return { exact, exactIdx, near, bestFlyer, bestOverlap, internal }
}
// Hash da página (SHA-256 do arquivo já reduzido): reconhece o MESMO
// arquivo enviado de novo, antes mesmo de gastar leitura com IA.
const _pageHashCache = new Map()
async function hashString(str) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str))
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
  } catch { // contexto sem crypto.subtle: FNV-1a (suficiente p/ duplicado)
    let h = 0x811c9dc5
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) }
    return 'fnv' + (h >>> 0).toString(16) + '-' + str.length
  }
}
let pendingHashDup = null // {flyer, matched, total}
async function findHashDuplicate() {
  if (!pendingPages.length) { pendingHashDup = null; return null }
  for (const pg of pendingPages) if (!pg.hash && pg.image) pg.hash = await hashString(pg.image)
  const pending = new Set(pendingPages.map((pg) => pg.hash).filter(Boolean))
  let best = null
  for (const f of S.flyers) {
    let matched = 0
    for (const pg of f.pages || []) {
      let h = pg.hash || ''
      if (!h && pg.image?.startsWith('data:')) {
        const ck = pg.id + ':' + pg.image.length
        if (!_pageHashCache.has(ck)) _pageHashCache.set(ck, await hashString(pg.image))
        h = _pageHashCache.get(ck)
      }
      if (h && pending.has(h)) matched++
    }
    if (matched && (!best || matched > best.matched)) best = { flyer: f, matched, total: pendingPages.length }
  }
  pendingHashDup = best
  return best
}
// Trava anti-duplicado (pedido de Jack 22/12): folheto identico ao ja
// existente nao e importado nem extraido (sem gastar IA/OCR) — so avisa
// e aponta para o folheto que ja esta no site.
function showExistingFlyerModal(flyer) {
  const offers = S.offers.filter((o) => o.flyerId === flyer.id).length
  const { modal, close } = openCommunityModal(`
    ${communityHead('📄 Este folheto já existe no PriceLens.AI', 'Não importei nem extraí nada — é o mesmo arquivo de um folheto já cadastrado.')}
    <p class="small"><b>${esc(marketName(flyer.marketId))}</b> · ${esc(flyer.title || 'Folheto')}<br>
    Validade ${fmtDate(flyer.validFrom)} a ${fmtDate(flyer.validUntil)} · ${pl((flyer.pages || []).length,'página','páginas')} · ${pl(offers,'oferta','ofertas')} já no site.</p>
    <div style="display:grid;gap:8px;margin-top:14px">
      <button class="btn" data-existing-flyer>Ver o folheto existente ›</button>
      ${validSourceUrl(flyer.sourceUrl) ? `<a class="btn ghost" href="${esc(validSourceUrl(flyer.sourceUrl))}" target="_blank" rel="noopener">Ver post original no Instagram ›</a>` : ''}
      <button class="btn ghost" data-close-community>Entendi, fechar</button>
    </div>`)
  modal.querySelector('[data-existing-flyer]').onclick = () => {
    close(); ui.flyerMarket = flyer.marketId; ui.flyerQ = ''; go('folhetos')
  }
}
const isFullHashDuplicate = (dup) => Boolean(dup && pendingPages.length && dup.matched >= pendingPages.length)
function dupBannerHTML(rows) {
  const selVal = $('#rev-market')?.value
  const guessName = $('#rev-market-name')?.value?.trim() || review?.marketGuess || ''
  const marketId = selVal && selVal !== '__new__' ? selVal
    : (regionMarkets().find((m) => norm(m.name) === norm(guessName))?.id || '')
  const validUntil = $('#rev-valid')?.value || review?.validGuess || ''
  const a = analyzeDuplicates(rows, marketId, validUntil)
  const parts = []
  if (pendingHashDup) parts.push(`📄 Este arquivo é idêntico a páginas do folheto já enviado de <b>${esc(marketName(pendingHashDup.flyer.marketId))}</b> (${esc(pendingHashDup.flyer.title || 'Folheto')}, validade ${fmtDate(pendingHashDup.flyer.validFrom)} a ${fmtDate(pendingHashDup.flyer.validUntil)}).`)
  if (a.exact.length) parts.push(`⚠️ <b>${a.exact.length} de ${pl(rows.length,'oferta já existe','ofertas já existem')}</b> neste mercado com mesmo produto, quantidade, preço, preço anterior e validade${a.bestFlyer ? ` (principalmente no folheto de ${fmtDate(a.bestFlyer.validFrom)} a ${fmtDate(a.bestFlyer.validUntil)})` : ''}. Ao salvar, você escolhe: só as novas, substituir o folheto anterior ou salvar mesmo assim. Nada é apagado sozinho.`)
  if (a.internal) parts.push(`⚠️ ${pl(a.internal,'linha repetida','linhas repetidas')} dentro desta própria leitura.`)
  return parts.length ? `<div class="notice err" style="text-align:left">${parts.join('<br>')}</div>` : ''
}
function openDuplicateModal(analysis, hashDup, totalRows) {
  return new Promise((resolve) => {
    const target = hashDup?.flyer || analysis.bestFlyer
    const { modal, close } = openCommunityModal(`
      ${communityHead('⚠️ Folheto/ofertas já incluídos?', 'A conferência automática encontrou duplicidade. Nada foi salvo nem apagado ainda — você decide.')}
      ${hashDup ? `<p class="small">📄 O arquivo enviado é <b>idêntico</b> a ${pl(hashDup.matched,'página','páginas')} do folheto de <b>${esc(marketName(hashDup.flyer.marketId))}</b> (${esc(hashDup.flyer.title || 'Folheto')}, ${fmtDate(hashDup.flyer.validFrom)} a ${fmtDate(hashDup.flyer.validUntil)}).</p>` : ''}
      ${analysis.exact.length ? `<p class="small">⚠️ <b>${analysis.exact.length} de ${pl(totalRows,'oferta','ofertas')}</b> já existem neste mercado com mesmo produto + quantidade, preço atual, preço anterior e validade.</p>
      <p class="small muted">${analysis.exact.slice(0, 6).map((o) => `${esc(o.product)} ${o.qty}${esc(o.unit)} · ${money(o.price)}`).join('<br>')}${analysis.exact.length > 6 ? `<br>… e mais ${analysis.exact.length - 6}` : ''}</p>` : ''}
      <div style="display:grid;gap:8px;margin-top:14px">
        ${analysis.exact.length && analysis.exact.length < totalRows ? '<button class="btn" data-dup-choice="new">Salvar só as ofertas novas</button>' : ''}
        ${target ? `<button class="btn ghost" data-dup-choice="replace">Substituir o folheto anterior (${esc(marketName(target.marketId))} · ${fmtDate(target.validFrom)} a ${fmtDate(target.validUntil)})</button>` : ''}
        <button class="btn ghost" data-dup-choice="all">Salvar mesmo assim (tudo)</button>
        <button class="btn ghost" data-dup-choice="cancel">Cancelar e voltar à revisão</button>
      </div>`)
    modal.style.zIndex = '10001' // acima do loading central que aguarda a decisão
    modal.querySelectorAll('[data-dup-choice]').forEach((b) => {
      b.onclick = () => { const v = b.dataset.dupChoice; close(); resolve(v) }
    })
    const obs = new MutationObserver(() => {
      if (!document.body.contains(modal)) { obs.disconnect(); resolve('cancel') }
    })
    obs.observe(document.body, { childList: true })
  })
}
// Reconferência de um folheto já salvo (somente leitura, sem IA):
// cruza ofertas salvas com páginas/caixas/recortes e aponta divergências.
async function recheckFlyerReport(f) {
  const offers = S.offers.filter((o) => o.flyerId === f.id)
  const lines = []
  const issues = []
  const pageIds = new Set((f.pages || []).map((pg) => pg.id))
  const boxOf = (o) => normalizeBox((f.pages || []).find((pg) => pg.boxes?.[o.id])?.boxes?.[o.id] || o.box)
  const exactSeen = new Map()
  for (const o of S.offers.filter((x) => x.marketId === f.marketId)) {
    const k = offerDupKey(o, o.marketId, o.validUntil)
    if (!exactSeen.has(k)) exactSeen.set(k, [])
    exactSeen.get(k).push(o)
  }
  for (const o of offers) {
    const tag = `${o.product} ${o.qty}${o.unit} · ${money(o.price)}`
    if (!(o.price > 0)) issues.push(`${tag}: preço inválido`)
    if (o.oldPrice && o.oldPrice <= o.price) issues.push(`${tag}: preço anterior (${money(o.oldPrice)}) não é maior que o atual`)
    if (!o.crop) issues.push(`${tag}: sem recorte de imagem`)
    const box = boxOf(o)
    if (!box) issues.push(`${tag}: sem caixa de recorte válida (reler a página resolve)`)
    else if (box.w < 5 || box.h < 4 || box.w > 60 || box.h > 45) issues.push(`${tag}: caixa de recorte suspeita (${Math.round(box.w)}%×${Math.round(box.h)}% da página)`)
    if (!o.pageId || !pageIds.has(o.pageId)) issues.push(`${tag}: sem página de origem vinculada`)
    if (f.validUntil && normalizeValidity(o.validUntil, o.createdAt) !== normalizeValidity(f.validUntil, f.createdAt))
      issues.push(`${tag}: validade da oferta (${fmtDate(o.validUntil)}) difere da do folheto (${fmtDate(f.validUntil)})`)
    const dups = (exactSeen.get(offerDupKey(o, o.marketId, o.validUntil)) || []).filter((x) => x.id !== o.id)
    if (dups.length) issues.push(`${tag}: duplicada exata (${pl(dups.length,'outra igual','outras iguais')} neste mercado)`)
  }
  // mesmo arquivo em outro folheto (hash gravado ou página em base64)
  const myHashes = new Set()
  for (const pg of f.pages || []) {
    if (pg.hash) myHashes.add(pg.hash)
    else if (pg.image?.startsWith('data:')) myHashes.add(await hashString(pg.image))
  }
  for (const other of S.flyers) {
    if (other.id === f.id) continue
    for (const pg of other.pages || []) {
      let h = pg.hash || ''
      if (!h && pg.image?.startsWith('data:')) h = await hashString(pg.image)
      if (h && myHashes.has(h)) { lines.push(`⚠️ Página idêntica à do folheto de ${marketName(other.marketId)} (${other.title || 'Folheto'}, ${fmtDate(other.validFrom)} a ${fmtDate(other.validUntil)}).`); break }
    }
  }
  lines.unshift(`${pl(offers.length,'oferta','ofertas')} · ${offers.filter((o) => o.crop).length} com recorte · ${offers.filter((o) => boxOf(o)).length} com caixa válida · ${pl((f.pages || []).length,'página','páginas')} · validade ${fmtDate(f.validFrom)} a ${fmtDate(f.validUntil)}`)
  if (!offers.length) lines.push('⚠️ Folheto com ZERO ofertas: candidato a releitura.')
  if (issues.length) {
    lines.push(`⚠️ ${pl(issues.length,'divergência','divergências')} para conferir (nada foi corrigido automaticamente):`)
    lines.push(...issues.slice(0, 12).map((i) => '• ' + i))
    if (issues.length > 12) lines.push(`… e mais ${issues.length - 12} (veja a lista de ofertas do folheto)`)
  } else if (offers.length) lines.push('✅ Nenhuma divergência estrutural: preços, validades, páginas, caixas e recortes consistentes.')
  lines.push('Conferência local, sem IA e sem custo: ela valida a estrutura salva. Para conferir o preço impresso de novo, releia o folheto (aí sim consome leitura com IA).')
  return lines
}


// Destaque da fila da vigia também na tela Folhetos (admin): os folhetos
// identificados aguardando revisão, com atalho para o fluxo de revisão
// existente em Cadastrar ofertas (sem duplicar a lógica de revisão).
function queueHighlightHTML() {
  if (!isAdmin()) return ''
  if (queueState.status === 'idle') { loadQueue(); return '' }
  if (queueState.status === 'loading')
    return '<div class="card" style="margin-top:14px"><p class="small muted">Carregando folhetos identificados pela vigia…</p></div>'
  if (queueState.status === 'error')
    return '<div class="card" style="margin-top:14px;border-color:var(--orange)"><h3 style="margin-top:0">🗞️ Folhetos identificados pela vigia</h3><p class="small muted">Não consegui carregar a fila agora — sem dado. Tente recarregar a tela.</p></div>'
  if (!queueState.items.length) return queueReportHTML()
  const items = [...queueState.items].sort((a, b) =>
    String(a.valid_until || '9999').localeCompare(String(b.valid_until || '9999')))
  return `<div class="card hot" style="margin-top:14px;border-color:var(--orange)">
    <h3 style="margin-top:0">🗞️ ${pl(items.length,'folheto identificado','folhetos identificados')} pela vigia — aguardando sua revisão</h3>
    <p class="small muted">A vigia baixou as páginas e extraiu as ofertas. <b>Nada subiu para o site.</b> Revisar é rápido: conferir produto, preço e recorte, e salvar.</p>
    ${items.map((q) => `<div class="alert-item">
      <span><b>${esc(q.market_name || 'Mercado não identificado')}</b><br>
      <span class="small muted">${pl((q.offers || []).length,'oferta extraída','ofertas extraídas')} · ${q.valid_until ? 'válido até ' + fmtDate(q.valid_until) : 'sem validade lida'} · ${pl((q.pages || []).length,'página','páginas')}</span>${queueFlagHTML(q)}</span>
      ${validSourceUrl(q.source_url) ? `<a class="small" href="${esc(validSourceUrl(q.source_url))}" target="_blank" rel="noopener">Ver post original ›</a>` : ''}
    </div>`).join('')}
    <button class="btn" data-go="novo" style="min-height:52px">Revisar e subir para o site ›</button>
  </div>${queueReportHTML()}`
}

// Relatório conclusivo do admin (só admin): derivado apenas dos dados já
// carregados (base + fila). Onde não há dado, diz "sem dado" — nada é
// inventado. Serve para ele saber o que foi feito, o que falta, o que
// falhou/precisa de atenção e o que deu certo, e copiar em texto.
function adminReportSections() {
  const today = todayISO()
  const tomorrow = new Date(Date.parse(today + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10)
  const valid = regionOffers().filter(isValid)
  const byMarket = new Map()
  for (const o of valid) byMarket.set(o.marketId, (byMarket.get(o.marketId) || 0) + 1)
  const marketsValid = [...byMarket.entries()]
    .map(([id, n]) => ({ name: marketName(id), n })).sort((a, b) => b.n - a.n)
  const marketsNoValid = regionMarkets().filter((m) => !byMarket.has(m.id)).map((m) => m.name)
  const flyerOffers = regionOffers().filter((o) => o.flyerId)
  const withCrop = flyerOffers.filter((o) => o.crop).length
  const missingByFlyer = regionFlyers()
    .map((f) => ({ f, n: regionOffers().filter((o) => o.flyerId === f.id && !o.crop).length }))
    .filter((x) => x.n > 0)
  const noValidity = regionOffers().filter((o) => !dateOnly(o.validUntil))
  const noValidityByMarket = [...new Set(noValidity.map((o) => marketName(o.marketId)))]
  const expiring = (d) => regionFlyers().filter((f) => normalizeValidity(f.validUntil, f.createdAt) === d)
  const expToday = expiring(today), expTomorrow = expiring(tomorrow)
  const queueReady = queueState.status === 'ready'
  const queue = queueReady ? [...queueState.items].sort((a, b) =>
    String(a.valid_until || '9999').localeCompare(String(b.valid_until || '9999'))) : []

  const feito = [
    `${pl(regionFlyers().length,'folheto','folhetos')} de ${regionLabel()} no site (na base), com ${pl(flyerOffers.length,'oferta','ofertas')} vindas de folheto.`,
    `${pl(valid.length,'oferta vigente','ofertas vigentes')} agora, em ${pl(marketsValid.length,'mercado','mercados')}: ` +
      (marketsValid.length ? marketsValid.map((m) => `${m.name} (${m.n})`).join(', ') : 'nenhum') + '.',
    flyerOffers.length
      ? `${withCrop} de ${pl(flyerOffers.length,'oferta','ofertas')} de folheto com recorte de imagem (${Math.round(withCrop / flyerOffers.length * 100)}%).`
      : 'Sem dado de recortes: nenhuma oferta de folheto na base.',
  ]
  const falta = []
  if (!queueReady) falta.push('Fila da vigia: sem dado neste momento (ainda carregando ou falhou ao carregar).')
  else if (queue.length) falta.push(...queue.map((q) =>
    `Revisar e subir para o site: ${q.market_name || 'mercado não identificado'} — ${pl((q.offers || []).length,'oferta extraída','ofertas extraídas')}, ${q.valid_until ? 'válido até ' + fmtDate(q.valid_until) : 'sem validade lida'}.`))
  else falta.push('Nenhum folheto aguardando revisão na fila da vigia.')
  if (missingByFlyer.length) falta.push(...missingByFlyer.map(({ f, n }) =>
    `Reprocessar recortes: ${marketName(f.marketId)} — ${pl(n,'oferta','ofertas')} sem imagem (botão no card laranja desta tela).`))
  if (marketsNoValid.length) falta.push(
    `Mercados cadastrados sem oferta vigente: ${marketsNoValid.join(', ')} — pode estar sem folheto novo no site.`)
  const atencao = []
  if (expToday.length) atencao.push(`Vence HOJE (${fmtDate(today)}): ${expToday.map((f) => marketName(f.marketId)).join(', ')}.`)
  if (expTomorrow.length) atencao.push(`Vence amanhã (${fmtDate(tomorrow)}): ${expTomorrow.map((f) => marketName(f.marketId)).join(', ')}.`)
  if (noValidity.length) atencao.push(
    `${pl(noValidity.length,'oferta','ofertas')} sem validade registrada (${noValidityByMarket.join(', ')}) — elas não vencem sozinhas até corrigir a validade.`)
  const zeroFlyers = regionFlyers().filter((f) => !regionOffers().some((o) => o.flyerId === f.id))
  if (zeroFlyers.length) atencao.push(
    `${pl(zeroFlyers.length,'folheto','folhetos')} no site com ZERO ofertas: ${zeroFlyers.map((f) => marketName(f.marketId)).join(', ')} — candidatos a releitura.`)
  if (!atencao.length) atencao.push('Nada vencendo hoje/amanhã, nenhuma oferta sem validade e nenhum folheto zerado.')
  const cobertura = [
    regionMarkets().length
      ? `${marketsValid.length} de ${pl(regionMarkets().length,'mercado','mercados')} de ${regionLabel()} com oferta vigente (${Math.round(marketsValid.length / regionMarkets().length * 100)}%).`
      : 'Sem dado: nenhum mercado cadastrado.',
    queueReady
      ? `Fila da vigia: ${pl(queue.length,'folheto','folhetos')} aguardando revisão, ${pl(queue.reduce((a, q) => a + (q.offers || []).length, 0),'oferta extraída','ofertas extraídas')} no total.`
      : 'Fila da vigia: sem dado neste momento.',
    'Mercados monitorados pela vigia sem folheto vigente: sem dado no sistema (a vigia roda fora do app; o que ela encontra aparece na fila acima).',
  ]
  return [
    { icon: '✅', title: 'O que foi feito / deu certo', items: feito },
    { icon: '🕐', title: 'O que falta fazer', items: falta },
    { icon: '⚠️', title: 'Atenção / o que falhou', items: atencao },
    { icon: '📊', title: 'Cobertura', items: cobertura },
  ]
}
function adminReportText() {
  const lines = [`PriceLens.AI — Relatório do admin · ${fmtDate(todayISO())}`, '']
  for (const sec of adminReportSections()) {
    lines.push(`${sec.icon} ${sec.title}`)
    for (const it of sec.items) lines.push(`- ${it}`)
    lines.push('')
  }
  return lines.join('\n').trim()
}
function adminReportHTML() {
  if (!isAdmin()) return ''
  if (queueState.status === 'idle') loadQueue()
  // Sem arquivo completo, o relatorio sairia com contagem parcial como
  // total (30 folhetos/519 ofertas virando 279/3.544): skeleton ate la.
  if (!archiveLoaded && archiveError) return `<div class="card" style="margin-top:14px">
    <h3 style="margin-top:0">📋 Relatório do admin</h3>
    <p class="small">⚠️ Não consegui carregar o arquivo completo agora, então o relatório ainda não saiu com os totais reais.</p>
    <button class="btn narrow" data-retry-archive style="min-height:48px">↻ Tentar de novo</button></div>`
  if (!archiveLoaded) return `<div class="card" style="margin-top:14px">
    <h3 style="margin-top:0">📋 Relatório do admin</h3>
    <div class="skeleton-lines"><span></span><span></span><span></span><span></span></div>
    <p class="small muted">Carregando o arquivo completo para o relatório sair com os totais reais…</p></div>`
  return `<div class="card" style="margin-top:14px">
    <h3 style="margin-top:0">📋 Relatório do admin</h3>
    <p class="small muted">Resumo conclusivo gerado dos dados reais da base e da fila da vigia, neste momento. Onde não há dado, ele diz “sem dado” — nada é inventado.</p>
    <div class="admin-report-grid">
      ${adminReportSections().map((sec) => `<div class="report-box">
        <h4>${sec.icon} ${esc(sec.title)}</h4>
        <ul>${sec.items.map((it) => `<li>${esc(it)}</li>`).join('')}</ul>
      </div>`).join('')}
    </div>
    <button class="btn ghost" id="copy-admin-report" style="min-height:48px">📋 Copiar relatório em texto</button>
  </div>`
}

function flyerOffersTableHTML(offers) {
  return offers.length ? `<table class="resp-table"><tr><th>Produto</th><th>Preço</th><th>Validade</th><th></th></tr>
    ${offers.map((o) => `<tr><td class="wide" data-label="Produto">${esc(o.product)} ${o.qty}${esc(o.unit)}</td><td data-label="Preço">${money(o.price)}</td>
      <td data-label="Validade">${isValid(o) ? fmtDate(o.validUntil) : '<span class="badge exp">vencida</span>'}</td>
      <td><button class="chip" data-add-list="${o.id}">+ Lista</button></td></tr>`).join('')}</table>`
    : '<p class="muted small">Nenhuma oferta salva desta leitura ainda.</p>'
}
function flyerCardHTML(f, offersByFlyer) {
  const offers = offersByFlyer.get(f.id) || []
  const valid = offers.filter(isValid).length
  return `<div class="card" style="margin-bottom:14px">
        <h3>${esc(marketName(f.marketId))}</h3>
        <p class="small muted" style="margin:.2em 0">${esc(f.title || 'Folheto')} · ${pl(f.pages?.length || 0,'página','páginas')}<br>
        Validade: ${fmtDate(f.validFrom)} a ${fmtDate(f.validUntil)}<br>
        ${f.addressRead ? `Endereço lido: ${esc(f.addressRead)}<br>` : 'Sem endereço legível no folheto.<br>'}
        ${pl(offers.length,'oferta lida','ofertas lidas')} · ${offers.filter((o) => o.crop).length} com recorte · ${pl(valid,'vigente','vigentes')}</p>
        ${f.pages?.length ? `<div class="small muted" style="margin-top:6px">Páginas do folheto (toque para ampliar):</div>
        <div class="grid c3">${f.pages.map((p, pi) =>
          `<img class="thumb" style="height:110px" loading="lazy" decoding="async" src="${p.image}" alt="Página ${pi + 1}" data-zoom>`).join('')}</div>` : ''}
        <details data-flyer-details="${f.id}"><summary>Ofertas deste folheto (${offers.length})</summary>
          <div data-flyer-offers-slot><p class="muted small">Toque para ver as ofertas deste folheto.</p></div>
        </details>
        <div class="flyer-actions">
          <button class="btn ghost small narrow" data-flyer-offers="${f.id}">Ver ofertas deste folheto</button>
          ${validSourceUrl(f.sourceUrl) ? `<a class="btn ghost small narrow" href="${esc(validSourceUrl(f.sourceUrl))}" target="_blank" rel="noopener">${icon('instagram')}<span>Ver postagem original</span></a>` : ''}
          <button class="btn ghost small narrow" data-go="mercados">Mercado</button>
          <button class="btn ghost small narrow" data-go="lista">Minha lista aqui</button>
          ${isAdmin() ? `<button class="btn ${offers.some((o) => !o.crop) ? '' : 'ghost'} small narrow" data-recrop-flyer="${f.id}">✂️ Reprocessar recortes das imagens${offers.some((o) => !o.crop) ? ` (${offers.filter((o) => !o.crop).length} sem recorte)` : ''}</button>` : ''}
          ${isAdmin() ? `<button class="btn ghost small narrow" data-recheck-flyer="${f.id}">🔎 Reconferir leitura</button>` : ''}
          ${isAdmin() ? `<button class="btn danger small narrow" data-del-flyer="${f.id}">Excluir folheto</button>` : ''}
        </div>
        <div id="recheck-${f.id}"></div></div>`
}
function vFolhetos() {
  const chk = flyerChecks()
  const offersByFlyer = new Map()
  for (const o of regionOffers()) { if (!offersByFlyer.has(o.flyerId)) offersByFlyer.set(o.flyerId, []); offersByFlyer.get(o.flyerId).push(o) }
  let flyers = [...regionFlyers()].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
  if (ui.flyerMarket) flyers = flyers.filter((f) => f.marketId === ui.flyerMarket)
  if (ui.flyerQ) flyers = flyers.filter((f) => norm(marketName(f.marketId) + ' ' + (f.title || '')).includes(norm(ui.flyerQ)))
  infiniteAppend.flyers = (from, to) => flyers.slice(from, to).map((f) => flyerCardHTML(f, offersByFlyer)).join('')
  const stat = (lbl, num, sub) => `<div class="card"><div class="lbl">${lbl}</div><div class="num">${num}</div><div class="lbl">${sub}</div></div>`
  return `
  <h1>Folhetos enviados</h1>
  ${regionSelectorHTML('dash-region')}
  ${!regionHasMarkets() ? regionEmptyHTML('folhetos') + (isAdmin() ? '<div class="row" style="justify-content:center;margin-top:12px"><button class="btn narrow" data-go="novo">+ Enviar folheto de ' + esc(regionLabel()) + '</button></div>' : '') : `
  <p class="muted">${flyersTotalKnown() == null
    ? `Os folhetos guardados de <b>${esc(regionLabel())}</b> no PriceLens.AI estão listados abaixo (contando o arquivo completo…; use a busca/filtro para estreitar).`
    : `Todos os <b>${pl(flyersTotalKnown(),'folheto','folhetos')} de ${pl(esc(regionLabel()),'guardado','guardados')}</b> no PriceLens.AI estão listados abaixo (use a busca/filtro para estreitar).`} Cada foto ou página de PDF com as suas ofertas, o mercado associado e a validade. Toque na imagem para ampliar.</p>
  ${isAdmin() ? '<button class="btn" data-go="novo" style="max-width:340px">+ Enviar folheto</button>' : ''}
  <div class="pair-grid">
  ${queueHighlightHTML()}
  ${isAdmin() && archiveLoaded ? (() => {
    const missing = regionFlyers().map((f) => ({ f, n: (offersByFlyer.get(f.id) || []).filter((o) => !o.crop).length })).filter((x) => x.n > 0)
    if (!missing.length) return ''
    return `<div class="card" style="margin-top:14px;border-color:var(--orange)">
      <h3 style="margin-top:0">✂️ Ofertas sem recorte de imagem</h3>
      <button class="btn narrow" data-gemini-all-missing style="min-height:48px">🎨 Gerar todas faltantes no Gemini (por mercado/dia)</button>
      <p class="small muted">Estes folhetos têm oferta no site sem a foto recortada do produto. Toque no botão para <b>reprocessar os recortes</b> a partir das páginas já guardadas — não precisa reler nem reenviar o folheto.</p>
      ${missing.map(({ f, n }) => `<div class="alert-item">
        <span><b>${esc(marketName(f.marketId))}</b><br><span class="small muted">${pl(n,'oferta','ofertas')} sem recorte · validade ${fmtDate(f.validFrom)} a ${fmtDate(f.validUntil)}</span></span>
        <button class="btn narrow" data-recrop-flyer="${f.id}" style="min-height:48px">✂️ Reprocessar recortes das imagens</button>
      </div>`).join('')}
    </div>`
  })() : ''}
  </div>
  <div class="grid cards" style="margin-top:14px">
    ${stat('Folhetos guardados', totalDisplay(flyersTotalKnown()), flyersTotalKnown() == null ? 'contando o arquivo completo…' : 'de todo o período, vigentes e vencidos')}
    ${stat('Ofertas vindas de folheto', archiveLoaded ? regionOffers().filter((o) => o.flyerId).length : '…', archiveLoaded ? 'salvas a partir das leituras, de todo o período' : 'contando o arquivo completo…')}
    ${stat('Mercados com folheto guardado', archiveLoaded ? new Set(regionFlyers().map((f) => f.marketId)).size
      : totalDisplay(bootCounts.flyersTotal == null ? null
        : regionMarkets().filter((m) => (bootCounts.flyersByMarket[m.id] || 0) > 0).length),
      `de ${pl(regionMarkets().length,'mercado cadastrado','mercados cadastrados')}, contando folheto de qualquer época`)}
    ${stat('Recortes gerados', archiveLoaded ? chk.withCrop : '…', archiveLoaded ? `de ${pl(regionOffers().filter((o) => o.flyerId).length,'oferta','ofertas')} de folheto` : 'contando o arquivo completo…')}
  </div>
  ${adminReportHTML()}
  ${isAdmin() ? `  <div class="card" style="margin-top:14px">
    <h3 style="margin-top:0">Verificação de consistência</h3>
    <p class="small muted">Confere recortes, contagens, duplicidades e endereços. O que não tem evidência é sinalizado aqui, sem inventar dado.</p>
    ${archiveLoaded ? `<p class="small" style="margin:.3em 0">${pl(chk.noPage,'oferta','ofertas')} sem página de origem · ${pl(chk.dup,'duplicada provável','duplicadas prováveis')} ·
    ${pl(chk.noAddress,'mercado','mercados')} sem endereço · ${pl(chk.withCrop,'recorte pronto','recortes prontos')}</p>`
    : archiveError ? '<p class="small">⚠️ Não consegui carregar o arquivo completo agora para conferir com os totais reais.</p><button class="btn narrow" data-retry-archive style="min-height:48px">↻ Tentar de novo</button>'
    : '<div class="skeleton-lines"><span></span><span></span></div><p class="small muted">Carregando o arquivo completo para conferir com os totais reais…</p>'}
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
    ${regionMarkets().map((m) => `<option value="${m.id}" ${ui.flyerMarket === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>
  <div class="cardlist flyer-grid" data-infinite-list="flyers" style="margin-top:14px">
  ${!archiveLoaded && archiveError ? archiveErrorHTML('a lista completa de folhetos')
  : !archiveLoaded ? `<div class="card"><div class="skeleton-lines"><span></span><span></span><span></span><span></span></div><p class="small muted">Carregando o arquivo completo de folhetos…</p></div>`
  : !flyers.length ? emptyBox('Nenhum folheto guardado ainda.',
      isAdmin() ? 'Envie a foto, o print do WhatsApp ou o PDF que o mercado manda: eu leio as ofertas e guardo a página aqui.' : 'Os folhetos dos mercados aparecem aqui assim que subirem para o site.',
      'Enviar folheto', 'novo')
    : flyers.slice(0, ui.flyersLimit).map((f) => flyerCardHTML(f, offersByFlyer)).join('')}
  </div>
  ${archiveLoaded ? infiniteFooter('flyers', Math.min(ui.flyersLimit, flyers.length), flyers.length) : ''}`}`
}

// ---------- Mercados ----------
let geoWatch = null
const distKm = (a, b, c, d) => {
  const R = 6371, rad = (x) => (x * Math.PI) / 180
  const h = Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}
// Contato oficial do mercado: phone/whatsapp em texto, uma linha por loja
// ("Rótulo: valor"); whatsapp aceita número ou URL oficial publicada.
const contactLines = (txt) => String(txt || '').split('\n').map((l) => l.trim()).filter(Boolean)
  .map((l) => { const i = l.indexOf(': '); return i > 0 && !l.startsWith('http')
    ? { label: l.slice(0, i), value: l.slice(i + 2).trim() } : { label: '', value: l } })
const waHref = (m, value) => {
  if (/^https?:\/\//.test(value)) return value
  const d = value.replace(/\D/g, '')
  if (!d) return ''
  const full = d.startsWith('55') ? d : '55' + d
  return `https://wa.me/${full}?text=${encodeURIComponent(`Olá, ${m.name}! Vi suas ofertas no PriceLens.AI e queria mais informações.`)}`
}
function marketContactHTML(m) {
  const phones = contactLines(m.phone), whats = contactLines(m.whatsapp)
  if (!phones.length && !whats.length && !m.instagram) return ''
  const btn = (href, ic, label, ext) => `<a class="btn ghost small narrow" href="${esc(href)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${icon(ic)}<span>${esc(label)}</span></a>`
  return `<div class="row" style="margin-top:8px">
    ${phones.map((x) => btn(`tel:+55${x.value.replace(/\D/g, '')}`, 'phone', x.label ? `${x.label} ${x.value}` : x.value)).join('')}
    ${whats.map((x) => btn(waHref(m, x.value), 'whatsapp', x.label ? `WhatsApp ${x.label}` : 'WhatsApp', true)).join('')}
    ${m.instagram ? btn(`https://www.instagram.com/${m.instagram}/`, 'instagram', '@' + m.instagram, true) : ''}
  </div>`
}
function vMercados() {
  const valid = regionOffers().filter(isValid)
  const wins = marketWins()
  const markets = regionMarkets()
  const withGps = markets.filter((m) => m.lat && m.lng).length
  const stat = (lbl, num, sub) => `<div class="card"><div class="lbl">${lbl}</div><div class="num">${num}</div><div class="lbl">${sub}</div></div>`
  return `
  <h1>Mercados</h1>
  ${regionSelectorHTML('dash-region')}
  <p class="muted">Mercados de ${esc(regionLabel())}: endereço, localização para o aviso por GPS, ofertas vigentes e a sua lista em cada mercado. O endereço impresso no folheto é lido na importação e preenche o cadastro sozinho.</p>
  ${isAdmin() ? `<div class="row">
    <button class="btn ghost narrow" id="fill-addresses">Preencher endereços dos folhetos</button>
    <button class="btn narrow" id="new-market">+ Novo mercado</button>
  </div>` : ''}
  <div id="market-form"></div>
  <div class="grid cards" style="margin-top:14px">
    ${stat('Mercados cadastrados', markets.length, `em ${regionLabel()}; ${pl(new Set(valid.map((o) => o.marketId)).size,'mercado','mercados')} com oferta vigente agora`)}
    ${stat('Com localização', `${withGps} de ${markets.length}`, 'para o aviso ao chegar no mercado')}
    ${stat('Ofertas vigentes', valid.length, 'dentro da validade hoje; com condição/alerta ficam fora do comparativo')}
    ${stat('Itens na sua lista', S.list.length, 'somando todos os mercados')}
  </div>
  <div class="card" style="margin-top:14px">
    <h3 style="margin-top:0">Aviso ao chegar no mercado</h3>
    <p class="small muted">Com a localização ativa, ao abrir esta página perto de um mercado cadastrado eu destaco a lista daquele mercado e, se você autorizar, mando uma notificação do navegador. Com a página fechada, a detecção depende das permissões do aparelho e do navegador e pode não funcionar em segundo plano — não conte com aviso garantido de app fechado. Sua localização precisa não é salva.</p>
    ${withGps ? '' : '<p class="small" style="color:var(--yellow)">Nenhum mercado tem localização cadastrada ainda.</p>'}
    <button class="btn ghost small" id="toggle-geo">${geoWatch ? 'Desativar localização' : 'Ativar localização'}</button>
    <span id="geo-status" class="small muted"></span>
  </div>
  <div class="cardlist" style="margin-top:14px">
  ${!markets.length ? regionEmptyHTML('mercados')
    : markets.map((m) => {
      const mOffers = valid.filter((o) => o.marketId === m.id)
      const mFlyers = S.flyers.filter((f) => f.marketId === m.id)
      const pending = S.list.filter((i) => S.offers.find((o) => o.id === i.offerId)?.marketId === m.id).length
      return `<div class="card" style="margin-bottom:14px">
        <div class="row"><h3 style="margin:0">${esc(m.name)}</h3>
          ${isAdmin() ? `<span class="narrow"><button class="chip" data-edit-market="${m.id}">Editar</button>
          <button class="chip" data-del-market="${m.id}">Excluir</button></span>` : ''}</div>
        <p class="small muted" style="margin:.4em 0">
          Cidade: ${esc(m.city || regionLabel(marketRegion(m)))} · MG<br>
          Endereço: ${esc(m.address || 'não informado')}<br>
          Localização: ${m.lat ? '<span class="badge ok">configurada</span>' : '<span class="badge warn">não configurada</span>'}<br>
          Ofertas: ${pl(mOffers.length,'vigente','vigentes')} agora · ${flyersByMarketKnown(m.id) == null ? 'folhetos guardados: contando…' : pl(flyersByMarketKnown(m.id),'folheto guardado','folhetos guardados') + ' de todo o período'}<br>
          Placar: ${comparedGroups().length ? `mais barato em ${wins[m.id] || 0} de ${pl(comparedGroups().length,'produto comparado','produtos comparados')} entre mercados` : 'ainda sem produto comparado entre mercados'}<br>
          Sua lista aqui: ${pending ? `${pl(pending,'item','itens')} da lista neste mercado` : 'nenhum item da lista neste mercado'}</p>
        ${marketContactHTML(m)}
        ${mFlyers.length ? `<div class="grid c3">${mFlyers.flatMap((f) => (f.pages || []).slice(0, 1)).map((p) =>
          `<img class="thumb" style="height:80px" src="${p.image}" alt="Folheto" data-zoom>`).join('')}</div>` : ''}
        <div class="row" style="margin-top:auto;padding-top:8px">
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
    <div class="row"><div><label>Cidade/região</label><select id="mf-region">
      ${REGIONS.map((r) => `<option value="${r.id}" ${(m.id ? marketRegion(m) : currentRegion) === r.id ? 'selected' : ''}>${esc(r.label)}${r.active ? '' : ' · em breve'}</option>`).join('')}</select></div>
    <div><label>Cidade (nome)</label><input id="mf-city" value="${esc(m.city || regionLabel(m.id ? marketRegion(m) : currentRegion))}"></div></div>
    <label>Endereço</label><input id="mf-address" value="${esc(m.address || '')}" placeholder="Rua, número, bairro">
    <label>Telefone (uma linha por loja, ex.: Loja 1: (34) 3671-0000)</label><textarea id="mf-phone" rows="2">${esc(m.phone || '')}</textarea>
    <label>WhatsApp (número ou link oficial, uma linha por loja)</label><textarea id="mf-whatsapp" rows="2">${esc(m.whatsapp || '')}</textarea>
    <label>Instagram (só o @, sem link)</label><input id="mf-instagram" value="${esc(m.instagram || '')}" placeholder="ex.: dalilasupermercados">
    <div class="row"><div><label>Latitude</label><input id="mf-lat" value="${m.lat || ''}" placeholder="-19.31..."></div>
    <div><label>Longitude</label><input id="mf-lng" value="${m.lng || ''}" placeholder="-45.96..."></div></div>
    <button class="btn ghost small" id="mf-geocode">Buscar coordenadas pelo endereço</button>
    <span id="mf-geo-status" class="small muted"></span>
    <div class="row"><button class="btn narrow" id="mf-save" data-id="${m.id || ''}">Salvar mercado</button>
    <button class="btn ghost narrow" id="mf-cancel">Cancelar</button></div>
  </div>`
}
async function geocode(address, city = regionLabel()) {
  const q = encodeURIComponent(norm(address).includes(norm(city))
    ? address : `${address}, ${city}, MG, Brasil`)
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
    const alts = regionOffers().filter((o) => isValid(o) && groupKey(o) === groupKey(offer))
      .sort((a, b) => a.price - b.price)
    const best = alts[0] || offer
    return { item: i, offer, best, alts, saving: (offer.price - best.price) * i.amount }
  }).filter(Boolean)
  const current = items.reduce((a, x) => a + x.offer.price * x.item.amount, 0)
  const split = items.reduce((a, x) => a + x.best.price * x.item.amount, 0)
  // mercado único: soma usando a melhor oferta de cada item naquele mercado (se existir)
  let single = null
  for (const m of regionMarkets()) {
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
  const valid = regionOffers().filter(isValid)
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
          (${esc(m[0].product)} ${m[0].qty}${esc(m[0].unit)}, ${unitPriceLabel(m[0])}) ${esc(validityLabel(m[0]))} · ${pl(m.length,'oferta casando','ofertas casando')} em ${pl(new Set(m.map((o) => o.marketId)).size,'mercado','mercados')}${w.qty ? '' : ', ordenadas pelo menor preço por kg/L'}
          <button class="chip" data-add-list="${m[0].id}">+ Lista</button></p>
          ${m[0].crop ? `<button class="preview" data-view-offer="${m[0].id}"><img class="crop" loading="lazy" decoding="async" src="${m[0].crop}" alt="Recorte"></button>` : ''}`
        : '<p class="small muted" style="margin:.4em 0">Nenhuma oferta vigente casando ainda. Fico de olho nos próximos folhetos.</p>'}
      </div>`
    }).join('') : '<p class="muted small">Nenhum desejo ainda. Cadastre o primeiro acima e ele fica de olho nos próximos folhetos por você.</p>'}
  </div>

  <h2>Sua lista</h2>
  ${!A.items.length ? emptyBox('Sua lista está vazia',
      'Selecione abaixo, das ofertas vigentes, o que você pretende comprar. Para cada item eu mostro o preço em cada mercado e quanto você economiza trocando.', '', '', 'anim:lupi-aviso-preco')
  : `<div class="card">
    ${A.items.map(({ item, offer, best, saving }) => `
      <div class="radio-card">
        <div class="row"><span><b>${esc(offer.product)}</b> ${offer.qty}${esc(offer.unit)}
          <span class="muted small">${esc(marketName(offer.marketId))} · ${money(offer.price)} · ${esc(validityLabel(offer))}</span></span>
          <span class="narrow row" style="gap:5px">
            <button class="chip narrow" data-list-dec="${item.id}">−</button>
            <b class="narrow">${item.amount}</b>
            <button class="chip narrow" data-list-inc="${item.id}">+</button>
            <button class="chip narrow" data-list-del="${item.id}">Excluir</button></span></div>
        ${best.id !== offer.id
          ? `<p class="small" style="margin:.4em 0;color:var(--green)">Mais barato no <b>${esc(marketName(best.marketId))}</b>:
             ${money(best.price)} (${esc(validityLabel(best))}) — economize ${money(saving)} por unidade contra o preço atual da lista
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
  <p class="muted small">Mesmo produto, mesma quantidade, qualquer marca. O preço mostrado é o menor entre os mercados, ordenado pela maior diferença para o 2º menor preço. Mostrando ${Math.min(40, addable.length)} de ${pl(addable.length,'produto vigente','produtos vigentes')}; use a busca para estreitar. Toque em + para entrar na lista.</p>
  <input id="list-q" placeholder="Buscar produto..." value="${esc(ui.listQ)}">
  <div style="margin-top:12px">
  ${addable.length ? `<div class="offergrid">${addable.slice(0, 40).map((o) => `
    <div class="card offer-card">${o.crop ? `<button class="preview" data-view-offer="${o.id}">${thumbImg(o.crop, 'crop', 'Recorte', 240)}</button>` : ''}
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
  return regionOffers().filter((o) => isValid(o) && canonicalProduct(o.product, o.brand, o.qty, o.unit).includes(t))
    .filter(isComparable).sort((a, b) => unitPriceNorm(a) - unitPriceNorm(b))[0] || null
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
    <h3 style="margin-top:0">${esc(r.name)} <span class="muted small">para ${pl(people,'pessoa','pessoas')}</span></h3>
    <table class="resp-table"><tr><th>Ingrediente</th><th>Quantidade</th><th>Melhor oferta vigente</th><th>Custo aprox.</th><th></th></tr>
    ${rows.map((x) => `<tr><td class="wide" data-label="Ingrediente">${esc(x.term)}${x.have ? ' <span class="badge ok">você tem</span>' : ''}</td>
      <td data-label="Quantidade">${x.term === 'ovos' ? pl(Math.round(x.qtyKg),'ovo','ovos') : x.qtyKg >= 1 ? x.qtyKg.toFixed(2) + ' kg' : Math.round(x.qtyKg * 1000) + ' g'}</td>
      <td data-label="Melhor oferta vigente">${x.offer ? `${money(x.offer.price)} · ${esc(marketName(x.offer.marketId))} (${esc(x.offer.product)} ${x.offer.qty}${esc(x.offer.unit)}, ${unitPriceLabel(x.offer)}, ${esc(validityLabel(x.offer))})`
                     : '<span class="badge warn">sem oferta vigente</span>'}</td>
      <td data-label="Custo aprox.">${x.have ? '—' : x.cost !== null ? money(x.cost) : '—'}</td>
      <td>${!x.have && x.offer ? `<button class="chip" data-add-list="${x.offer.id}">+ Lista</button>` : ''}
          ${!x.have && !x.offer ? `<button class="chip" data-wish-term="${esc(x.term)}">Desejo</button>` : ''}</td></tr>`).join('')}
    </table>
    <p class="small" style="margin:.5em 0"><b>Custo proporcional do que falta: ${money(total)}</b>
    <span class="muted">pela melhor oferta vigente por kg/L de cada ingrediente, só a fração usada na receita; comprar a embalagem inteira pode custar mais</span>
    ${noPrice ? `<span class="muted">(+ ${pl(noPrice,'ingrediente','ingredientes')} sem oferta vigente, fora da conta, sem preço inventado)</span>` : ''}</p>
  </div>`
}
function vCeia() {
  const people = ui.people
  const validCount = regionOffers().filter(isValid).length
  return `
  <h1>Ceia e receitas</h1>
  <p class="muted">A ceia clássica é um cardápio fixo cujos preços se atualizam sozinhos com as ofertas vigentes. Nas receitas dinâmicas, você pede uma receita específica, informa para quantas pessoas e o que já tem em casa, e eu proponho pratos novos cruzando cada ingrediente com as ofertas atuais${ui.noBeefFish ? '. Sem carne bovina nem peixe, como você prefere' : ''}.</p>
  <div class="row" style="align-items:center">
    <button class="chip narrow" id="people-dec">−</button>
    <b class="narrow">${pl(people,'pessoa','pessoas')}</b>
    <button class="chip narrow" id="people-inc">+</button>
  </div>
  <div class="tabs">
    <button class="${ui.recipeTab !== 'ceia' ? 'on' : ''}" data-recipe-tab="dinamicas">✨ Receitas dinâmicas</button>
    <button class="${ui.recipeTab === 'ceia' ? 'on' : ''}" data-recipe-tab="ceia">Ceia clássica para ${people}</button>
  </div>
  ${ui.recipeTab === 'ceia' ? `
    <div class="card"><h3 style="margin-top:0">Ceia clássica para ${pl(people,'pessoa','pessoas')}</h3>
    <p class="small muted">Quantidades ajustadas por pessoa e cruzadas com a melhor oferta vigente de cada item.</p>
    ${recipeCard({ name: 'Cardápio da ceia', rows: CEIA.map(([label, term, q]) =>
      ({ ...ingredientRow(term, q * people, false), term: label })) }, people)}
    </div>`
  : `
  <div class="card">
    <h3 style="margin-top:0">Pedir uma receita nova</h3>
    <p class="small muted">Propostas geradas na hora para ${pl(people,'pessoa','pessoas')}, cruzando os ingredientes com ${pl(validCount,'oferta vigente','ofertas vigentes')} dos mercados cadastrados. Ingrediente sem oferta aparece como “sem oferta vigente”, sem preço inventado, e pode entrar na lista de desejos para eu te avisar.</p>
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
  toast(recipes.length ? `${pl(recipes.length,'receita gerada','receitas geradas')}` : 'Nenhuma receita com esses critérios')
}

// ---------- Cadastrar ofertas (Novo) ----------
let pendingPages = []      // {id, image, name}
let review = null          // {rows:[{product,brand,qty,unit,price,crop,pageId,validUntil}], marketGuess, addressGuess, validGuess}
let ocrBusy = false

let queueSelected = new Set()
let batchBusy = false // trava anti clique-duplo do lote
async function publishQueueBatch(ids) {
  if (batchBusy) { toast('O lote já está subindo para o site — aguarda terminar.'); return }
  if (!requireAdmin() || !sb) return
  const items = queueState.items.filter((q) => ids.includes(q.id))
  if (!items.length) {
    toast('Selecione ao menos um folheto da fila', { title: 'Nada selecionado', duration: 8000 })
    return
  }
  const summary = items.map((q) => `• ${q.market_name || 'Mercado não identificado'} — ${pl((q.offers || []).filter((o) => Number(o.price) > 0).length,'oferta','ofertas')} com preço, ${q.valid_until ? 'válido até ' + fmtDate(q.valid_until) : 'SEM validade lida'}`).join('\n')
  const obsItems = items.flatMap((q) => queueFlagged(q).map((o) => ({ q, o })))
  const blockedTxt = obsItems.length
    ? `\n\n📌 Sobem COM observação escrita na oferta (fora da comparação de avulso):\n${obsItems.map(({ q, o }) =>
        `• ${q.market_name || 'Mercado'} · ${o.product || 'item'}: ${offerObservation(o)}`).join('\n')}`
    : ''
  if (!confirm(`Subir ${pl(items.length,'folheto','folhetos')} para o site em lote, do jeito que a vigia extraiu (sem revisão item a item)?\n\n${summary}${blockedTxt}\n\nOferta sem preço fica de fora. Folheto com ofertas já existentes na base é pulado inteiro para não duplicar. Nada entra sem este seu OK.`)) return
  batchBusy = true
  const batchBtn = document.getElementById('queue-publish-batch')
  if (batchBtn) { batchBtn.disabled = true; batchBtn.textContent = 'Subindo lote para o site…' }
  showLoading(`Subindo ${pl(items.length,'folheto','folhetos')} para o site em lote…`)
  let published = 0, offersSaved = 0; const skipped = []
  try {
  let batchIdx = 0
  for (const q of items) {
    batchIdx++
    showLoading(`Subindo lote para o site… folheto ${batchIdx} de ${items.length} (${q.market_name || 'mercado'})`)
    const pages = (q.pages || []).map((pg, i) => ({ id: pg.id || ('qp' + i), image: pg.image, name: pg.name || ('Página ' + (i + 1)), hash: pg.hash || '' }))
    const rows = []
    for (const o of expandGroupedOffers(q.offers || [])) {
      const row = guardedOffer(o)
      if (!row.product || !(row.price > 0)) continue
      const page = pages[o.pageIndex ?? 0] || pages[0]
      const crop = page && o.box ? await cropBox(page.image, o.box) : ''
      rows.push({ ...row, crop, box: normalizeBox(o.box), pageId: page?.id || '', validUntil: '' })
      if (rows.length % 8 === 0) await new Promise((r) => setTimeout(r, 0)) // respiro p/ não travar a tela
    }
    if (!rows.length) { skipped.push(`${q.market_name || 'mercado'} (nenhuma oferta com preço)`); continue }
    let market = S.markets.find((m) => m.id === q.market_id) ||
      S.markets.find((m) => marketRegion(m) === 'sao-gotardo' && norm(m.name) === norm(q.market_name || ''))
    if (market && analyzeDuplicates(rows, market.id, q.valid_until || '').exact.length) {
      skipped.push(`${q.market_name} (já tem oferta igual na base — revise individualmente)`); continue
    }
    if (!market) { market = { id: uid(), name: q.market_name || 'Mercado', address: q.address || '', city: 'São Gotardo', region: 'sao-gotardo', lat: null, lng: null }; S.markets.push(market) }
    const flyerId = uid()
    const newOffers = rows.map((r) => ({ id: uid(), ...r, marketId: market.id, flyerId,
      validUntil: q.valid_until || '', createdAt: new Date().toISOString() }))
    S.flyers.unshift({ id: flyerId, marketId: market.id, sourceUrl: validSourceUrl(q.source_url), title: pages[0]?.name || 'Folheto da vigia',
      validFrom: q.valid_from || todayISO(), validUntil: q.valid_until || '', addressRead: q.address || '',
      pages: pages.map((pg) => ({ id: pg.id, image: pg.image, name: pg.name, hash: pg.hash || '',
        boxes: Object.fromEntries(newOffers.filter((o) => o.pageId === pg.id && o.box).map((o) => [o.id, o.box])) })),
      createdAt: new Date().toISOString() })
    S.offers.push(...newOffers)
    await sb.from('flyer_review_queue').update({ status: 'approved', reviewed_at: new Date().toISOString() }).eq('id', q.id)
    queueState.items = queueState.items.filter((x) => x.id !== q.id)
    queueSelected.delete(q.id)
    published++; offersSaved += newOffers.length
  }
  queueState.newCount = queueState.items.length
  if (published) await syncPublic()
  } catch (e) {
    console.error('lote falhou', e)
    toast('O lote travou no meio — confere a fila antes de tentar de novo (o que já subiu para o site saiu da fila).', { title: 'Lote interrompido', duration: 15000 })
  } finally {
    batchBusy = false
    hideLoading()
  }
  render()
  toast(published ? `${pl(published,'folheto subiu','folhetos subiram')} para o site em lote · ${pl(offersSaved,'oferta','ofertas')}${skipped.length ? ` · pulados: ${skipped.join('; ')}` : ''}`
    : `Nada subiu para o site. Pulados: ${skipped.join('; ')}`,
    { title: published ? 'Lote no site ✓' : 'Lote não subiu', duration: 15000 })
}
function queueHTML() {
  if (!isAdmin()) return ''
  if (queueState.status === 'idle') { loadQueue(); return '' }
  if (queueState.status === 'loading') return '<div class="card"><p class="small muted">Carregando folhetos da vigia…</p></div>'
  if (queueState.status === 'error' || !queueState.items.length) return ''
  return `<div class="card" style="border-color:var(--orange)">
    <h3 style="margin-top:0">🗞️ ${pl(queueState.items.length,'folheto novo','folhetos novos')} da vigia — aguardando sua revisão</h3>
    <p class="small muted">A vigia identificou folheto novo nos mercados monitorados, baixou as páginas e já extraiu as ofertas com recorte de imagem. <b>Nada subiu para o site.</b><br>
    <b>Seu passo:</b> 1) toque em <b>Revisar e subir para o site</b> · 2) confira produto, preço e recorte de cada oferta · 3) toque em <b>Salvar ofertas revisadas</b>. Só aí entra no PriceLens.AI.</p>
    ${queueState.items.map((q) => `<div class="queue-item">
      <label class="queue-check"><input type="checkbox" data-queue-check="${q.id}" ${queueSelected.has(q.id) ? 'checked' : ''}>
      <span><b>${esc(q.market_name || 'Mercado não identificado')}</b><br>
      <span class="small muted">${pl((q.offers || []).length,'oferta extraída','ofertas extraídas')}${q.valid_until ? ' · válido até ' + fmtDate(q.valid_until) : ' · sem validade lida'} · ${pl((q.pages || []).length,'página','páginas')}</span>${queueFlagHTML(q)}<br>
      ${validSourceUrl(q.source_url) ? `<a class="small" href="${esc(validSourceUrl(q.source_url))}" target="_blank" rel="noopener">Ver post original ›</a>` : ''}</span></label>
      <span class="queue-actions">
        <button class="btn" data-queue-review="${q.id}" style="min-height:48px">Revisar e subir para o site ›</button>
        <button class="btn ghost small" data-queue-discard="${q.id}">Descartar</button>
      </span></div>`).join('')}
    ${queueState.items.length > 1 ? `<div class="queue-batch">
      <label class="check narrow" style="margin:0"><input type="checkbox" id="queue-check-all"
        ${queueState.items.length && queueState.items.every((q) => queueSelected.has(q.id)) ? 'checked' : ''}> Selecionar todos (observações sobem escritas na oferta)</label>
      <button class="btn" id="queue-publish-batch" ${queueState.items.some((q) => queueSelected.has(q.id)) ? '' : 'disabled'} style="min-height:48px">
        Subir selecionados para o site em lote (${queueState.items.filter((q) => queueSelected.has(q.id)).length})</button>
      <span class="small muted">Lote sobe para o site do jeito que a vigia extraiu, com confirmação antes. Na dúvida, revise um a um.</span>
    </div>` : ''}
  </div>`
}
async function openQueueReview(id) {
  const q = queueState.items.find((x) => x.id === id)
  if (!q) return
  pendingPages = (q.pages || []).map((pg, i) => ({ id: pg.id || ('qp' + i), image: pg.image, name: pg.name || ('Página ' + (i + 1)), hash: pg.hash || '' }))
  const rows = []
  for (const o of expandGroupedOffers(q.offers || [])) {
    const page = pendingPages[o.pageIndex ?? 0] || pendingPages[0]
    const crop = page && o.box ? await cropBox(page.image, o.box) : ''
    rows.push({ ...guardedOffer(o), crop, box: normalizeBox(o.box),
      boxInvalid: !!o.box && !normalizeBox(o.box), pageId: page?.id || '', validUntil: '' })
  }
  review = { rows, marketGuess: q.market_name || '', addressGuess: q.address || '',
    validGuess: q.valid_until || '', validFrom: q.valid_from || '', source: 'folheto', queueId: q.id }
  ui.newTab = 'foto'
  render()
  if (q.market_id) { const sel = $('#rev-market'); if (sel) sel.value = q.market_id }
  $('#review-out')?.scrollIntoView({ behavior: 'smooth' })
  const semRecorte = rows.filter((r) => r.box && !r.crop).length
  toast(`${pl(rows.length,'oferta','ofertas')} do folheto de ${q.market_name || 'mercado'} prontas para revisão. Nada salvo ainda.${semRecorte ? ` Atenção: ${pl(semRecorte,'recorte','recortes')} de imagem não foram gerados — confira antes de salvar.` : ''}`,
    semRecorte ? { title: '⚠️ Recorte faltando', duration: 15000 } : undefined)
}
function vNovo() {
  const queue = queueHTML()
  return `
  <h1>Cadastrar ofertas</h1>
  <div class="novo-grid ${queue ? 'has-queue' : ''}">
    ${queue}
    <div>
      <p class="muted">Do folheto, da sua voz ou na mão... o PriceLens.AI faz o resto.</p>
      <div class="tabs">
        <button class="${ui.newTab === 'foto' ? 'on' : ''}" data-new-tab="foto">${icon('foto')} Foto / PDF</button>
        <button class="${ui.newTab === 'audio' ? 'on' : ''}" data-new-tab="audio">${icon('mic')} Áudio / texto</button>
        <button class="${ui.newTab === 'manual' ? 'on' : ''}" data-new-tab="manual">${icon('lapis')} Manual</button>
      </div>
      ${ui.newTab === 'foto' ? vNovoFoto() : ui.newTab === 'audio' ? vNovoAudio() : vNovoManual()}
    </div>
  </div>
  <div id="review-out">${review ? reviewHTML() : ''}</div>`
}
function marketSelect(id, selected = '') {
  return `<select id="${id}">
    <option value="">Ler do folheto (nome e endereço)</option>
    ${regionMarkets().map((m) => `<option value="${m.id}" ${selected === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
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
      ${regionMarkets().map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select>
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
    <div><label>Preço antigo (R$, opcional)</label><input id="man-old-price" data-currency inputmode="decimal" placeholder="25,99"></div>
    <div><label>Preço atual (R$)</label><input id="man-price" data-currency inputmode="decimal" placeholder="42,90"></div></div>
    <label>Mercado</label>
    <select id="man-market"><option value="">Selecione ou cadastre um mercado</option>
      ${regionMarkets().map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select>
    <label>Condição do preço (opcional — pack/clube/leve X pague Y)</label><input id="man-condition" placeholder="Ex.: preço por lata só no pack com 18">
    <label>Alerta de peso/quantidade (opcional)</label><input id="man-alert" placeholder="Ex.: peso não especificado no folheto">
    <label>Validade (opcional)</label><input id="man-valid" type="date">
    <button class="btn" id="man-save">Salvar oferta</button>
    ${!regionMarkets().length ? '<p class="small muted">Ainda não há mercado cadastrado em ' + esc(regionLabel()) + '. <button class="linkbtn" data-go="mercados">Cadastrar mercado ›</button></p>' : ''}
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
  const i = new Image()
  // Páginas da vigia vêm do bucket do Supabase (outro domínio): sem CORS o
  // canvas fica contaminado e o recorte falha em silêncio. Data URLs não mudam.
  if (/^https?:\/\//i.test(src || '')) i.crossOrigin = 'anonymous'
  i.onload = () => res(i); i.onerror = rej; i.src = src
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
      pendingPages.push({ id: uid(), image: url, name: file.name || 'foto do folheto', hash: await hashString(url) })
    }
  }
  render()
  const dup = await findHashDuplicate()
  if (isFullHashDuplicate(dup)) {
    // Todas as paginas identicas as de um folheto existente: trava aqui,
    // antes de qualquer extracao, e limpa o envio para nao duplicar.
    pendingPages = []; review = null; pendingHashDup = null
    render(); showExistingFlyerModal(dup.flyer)
    return
  }
  if (dup) toast(`Parte deste envio já foi enviada: ${pl(dup.matched,'página idêntica','páginas idênticas')} ao folheto de ${marketName(dup.flyer.marketId)} (${dup.flyer.title || 'Folheto'}, validade ${fmtDate(dup.flyer.validFrom)} a ${fmtDate(dup.flyer.validUntil)}). As páginas novas seguem para leitura; ao salvar, o sistema pergunta antes de duplicar.`,
    { title: '📄 Página já incluída?', duration: 15000 })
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
    const image = await shrinkImage(canvas.toDataURL('image/jpeg', 0.9), 2200)
    pages.push({ id: uid(), image, name: `${file.name} · página ${n}`, hash: await hashString(image) })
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
  } catch (e) { console.error('cropAround falhou', e); return '' }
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
    const px = Math.max(1.5, box.w * 0.25), py = Math.max(1.2, box.h * 0.35) // margem generosa: imagem + texto completo (nome/preço)
    const bx = Math.max(0, box.x - px), by = Math.max(0, box.y - py)
    const bw = Math.min(100 - bx, box.w + px * 2), bh = Math.min(100 - by, box.h + py * 2)
    const x = (bx / 100) * img.width, y = (by / 100) * img.height
    const w = (bw / 100) * img.width, h = (bh / 100) * img.height
    if (w < 40 || h < 24) return ''
    const c = document.createElement('canvas'); c.width = w; c.height = h
    c.getContext('2d').drawImage(img, x, y, w, h, 0, 0, w, h)
    return c.toDataURL('image/jpeg', 0.85)
  } catch (e) { console.error('cropBox falhou (recorte não gerado)', e); return '' }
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
    for (const o of expandGroupedOffers(out.offers || [])) {
      const crop = await cropBox(page.image, o.box)
      rows.push({ ...guardedOffer(o), crop, box: normalizeBox(o.box), boxInvalid: !!o.boxInvalid || !normalizeBox(o.box), pageId: page.id, validUntil: '' })
    }
    review = { rows: [...rows], marketGuess, addressGuess, validGuess, validFrom, source: 'folheto', failedPages: failed }
    const el = $('#review-out'); if (el) el.innerHTML = reviewHTML(); bindReview()
  }
  review = { rows, marketGuess, addressGuess, validGuess, validFrom, source: 'folheto', failedPages: failed }
  if (!anyOk) return false
  prog(100, failed.length ? `Leitura parcial: faltou ${pl(failed.length,'página','páginas')}` : 'Leitura com IA concluída')
  if (failed.length) {
    toast(`A IA não conseguiu ler ${pl(failed.length,'página','páginas')} agora. As ofertas lidas estão na revisão — toque em "Ler as páginas que faltam" para tentar de novo sem perder nada.`,
      { title: '⚠️ Leitura parcial', duration: 15000 })
  } else showExtractionSummary(rows, '🤖 IA leu o folheto')
  return true
}

async function readFlyer() {
  if (!pendingPages.length || ocrBusy) return
  // Trava tambem na leitura: duplicado integral nunca gasta IA/OCR.
  const dup = await findHashDuplicate()
  if (isFullHashDuplicate(dup)) {
    pendingPages = []; review = null; pendingHashDup = null
    render(); showExistingFlyerModal(dup.flyer)
    return
  }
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
  ${st.noPrice ? `<p class="small" style="color:var(--red)">⚠ ${pl(st.noPrice,'linha','linhas')} sem preço: preencha na revisão ou ela fica fora ao salvar — preço nunca é inventado.</p>` : ''}
  ${st.invalidBox ? `<p class="small" style="color:var(--red)">⚠ ${pl(st.invalidBox,'oferta','ofertas')} com caixa de recorte inválida: a IA não localizou a imagem no folheto; o preço vale, mas confira o recorte.</p>` : ''}`
}
function showExtractionSummary(rows, label = 'Leitura do folheto concluída') {
  const st = reviewStats(rows)
  toast(st.total
    ? `${pl(st.total,'oferta encontrada','ofertas encontradas')} · ${st.priced} com preço · ${st.withOld} com preço antigo/desconto · ${st.withCrop} com recorte${st.noCrop ? ` · ${st.noCrop} sem imagem (sem problema, o importante é o valor)` : ''}${st.noPrice ? ` · ${st.noPrice} sem preço legível` : ''}. Revise abaixo antes de salvar.`
    : 'Nenhuma oferta encontrada. Confira a foto ou cadastre manualmente.',
  { title: label, duration: 15000 })
}
const reviewRowMeta = (row) => {
  const pct = discountPct(row)
  const issues = auditOfferIssues(row, { sourceText: row.sourceText || '' })
  const issueTxt = issues.length
    ? `<br><b style="color:var(--orange)">⚠️ Conferência de quantidade: ${issues.map((i) => esc(i.message)).join(' · ')}</b>` : ''
  const sourceTxt = row.sourceText
    ? `<br><span>Texto lido no folheto: “${esc(row.sourceText)}”</span>` : ''
  const flagTxt = isFlagged(row) ? ` · <b style="color:var(--orange)">⚠️ ${esc(offerCondition(row) || offerAlert(row))} — fora da comparação de avulso</b>` : ''
  return `${pct >= 1 ? `de ${money(row.oldPrice)} por ${money(row.price)} · <b style="color:var(--green)">−${pct.toFixed(0)}% de desconto</b>` : (row.price > 0 ? `preço ${money(row.price)}` : 'sem preço legível — preencha ou fica fora')}
    · ${row.crop ? 'com recorte ✓' : (row.boxInvalid ? '<b style="color:var(--red)">⚠ caixa de recorte inválida</b>' : 'sem recorte de imagem (ok — o importante é o valor)')}${flagTxt}${issueTxt}${sourceTxt}`
}

function reviewHTML() {
  const r = review
  return `<div class="card" style="margin-top:14px">
    <h3 style="margin-top:0">Revisar e subir para o site — confira e salve</h3>
    ${r.rows.some(isFlagged) ? `<div class="notice err">⚠️ <b>${pl(r.rows.filter(isFlagged).length,'item','itens')} para conferir</b> (condição de preço ou peso/quantidade não especificado): ${r.rows.filter(isFlagged).map((row) => `<b>${esc(row.product)}</b>${row.brand ? ' ' + esc(row.brand) : ''} — ${esc(offerCondition(row) || offerAlert(row))}`).join(' · ')}. Confira no folheto, ajuste ou limpe os campos Condição/Alerta de cada linha antes de salvar. Com condição/alerta, a oferta fica fora da comparação de avulso.</div>` : ''}
    ${r.rows.some((row) => row.box && !row.crop) ? `<div class="notice err">⚠️ ${pl(r.rows.filter((row) => row.box && !row.crop).length,'oferta está','ofertas estão')} sem o recorte da imagem. O preço continua valendo, mas confira no folheto antes de salvar.</div>` : ''}
    <p class="small muted">Corrija produto, quantidade, unidade e preço. Linha sem preço fica sinalizada e não é salva até preencher — nada de preço inventado. Oferta sem recorte de imagem não tem problema: o importante é o valor (e o valor anterior, quando o folheto mostra, com o desconto calculado).</p>
    <div id="rev-stats">${reviewStatsHTML(r.rows)}</div>
    <div id="rev-dup">${dupBannerHTML(r.rows)}</div>
    ${r.failedPages?.length ? `<div class="notice err">⚠️ ${pl(r.failedPages.length,'página','páginas')} ainda não foram lidas pela IA. As ofertas abaixo são das páginas já lidas.
      <button class="btn small" id="rev-retry-pages" type="button">Ler as páginas que faltam</button></div>` : ''}
    <label>Mercado</label>
    <select id="rev-market">
      <option value="__new__">${r.marketGuess ? `Novo mercado lido do folheto: ${esc(r.marketGuess)}` : 'Novo mercado (informe o nome abaixo)'}</option>
      ${regionMarkets().map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}
    </select>
    <label>Nome do mercado (se novo, em ${esc(regionLabel())})</label>
    <input id="rev-market-name" value="${esc(r.marketGuess || '')}" placeholder="Ex.: Dalila Supermercados">
    <label>Endereço lido do folheto</label>
    <input id="rev-address" value="${esc(r.addressGuess || '')}" placeholder="Rua, número, bairro">
    <label>Validade das ofertas</label>
    <input id="rev-valid" type="date" value="${esc(r.validGuess || '')}">
    ${isHistoricalValidity(r.validGuess) ? `<div class="notice">🗂️ <b>Folheto histórico</b>: a validade (${fmtDate(r.validFrom)} a ${fmtDate(r.validGuess)}) já passou. Ao salvar, as ofertas entram só no histórico de preços, com a data da época, e não aparecem como vigentes.</div>` : ''}
    <div class="review-row review-head small muted" style="margin-top:14px">
      <span>Produto (tipo, sem marca)</span><span>Marca</span><span>Qtd</span><span>Un.</span><span>Preço antigo</span><span>Preço atual</span><span></span></div>
    <div id="rev-rows">
    ${r.rows.map((row, i) => `<div class="review-row" data-row="${i}">
      <label class="review-field rf-product"><span>Produto (tipo, sem marca)</span><input data-f="product" value="${esc(row.product)}" placeholder="Produto"></label>
      <label class="review-field"><span>Marca</span><input data-f="brand" value="${esc(row.brand || '')}" placeholder="Marca"></label>
      <label class="review-field"><span>Quantidade</span><input data-f="qty" type="number" step="any" value="${row.qty}"></label>
      <label class="review-field"><span>Unidade</span><select data-f="unit">${['kg', 'g', 'L', 'ml', 'un'].map((u) =>
        `<option ${row.unit === u ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
      <label class="review-field"><span>Preço antigo</span><input data-f="oldPrice" data-currency inputmode="decimal" value="${currencyText(row.oldPrice)}" placeholder="de (opcional)"></label>
      <label class="review-field"><span>Preço atual</span><input data-f="price" data-currency inputmode="decimal" value="${currencyText(row.price)}"
        placeholder="sem preço" style="${row.price ? '' : 'border-color:var(--red)'}"></label>
      <button class="chip review-del" data-rev-del="${i}" aria-label="Excluir linha">✕</button>
      <label class="review-field" style="grid-column:1/-1"><span>Categoria principal (única; quarentena fica fora de seleção e arte)</span><select data-f="category">
        <option value="" ${!row.category ? 'selected' : ''}>Derivar pelo nome (${esc(categoryOf(row.product))})</option>
        ${MAIN_CATEGORIES.map((c) => `<option value="${esc(c)}" ${row.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
      </select></label>
      <label class="review-field" style="grid-column:1/-1"><span>Condição do preço (pack/clube/leve X pague Y — vazio = preço avulso)</span><input data-f="condition" value="${esc(offerCondition(row))}" placeholder="Ex.: preço por lata só no pack com 18"></label>
      <label class="review-field" style="grid-column:1/-1"><span>Alerta de peso/quantidade (vazio = peso/quantidade conferidos)</span><input data-f="alert" value="${esc(offerAlert(row))}" placeholder="Ex.: peso não especificado no folheto"></label>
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
    // Trava na coleta: divergência dura (quantidade do texto x campo,
    // variante sumida, incerteza virando 1kg) volta como alerta mesmo
    // se o campo Alerta foi limpo; a conferência de embalado 1kg NÃO
    // volta — limpar esse alerta é o admin dizendo "conferi, é 1kg".
    rows.push(applyQuantityGuard(normalizeOffer({ product: get('product').trim(),
      qty: Number(get('qty')) || 1,
      unit: get('unit'), price: parseCurrency(get('price')), oldPrice: parseCurrency(get('oldPrice')) || null,
      condition: get('condition').trim(), alert: get('alert').trim(),
      brand: get('brand').trim() || review.rows[i]?.brand || '' }),
      { sourceText: review.rows[i]?.sourceText || '', brandedCheck: false }))
    rows[rows.length - 1].category = get('category') || ''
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
    const dupBox = $('#rev-dup'); if (dupBox) dupBox.innerHTML = dupBannerHTML(rows)
    document.querySelectorAll('#rev-rows .review-row').forEach((el, i) => {
      const meta = el.querySelector('[data-rev-meta]')
      if (meta && rows[i]) meta.innerHTML = reviewRowMeta(rows[i])
    })
  }
  document.querySelectorAll('#rev-rows input, #rev-rows select').forEach((el) => {
    el.addEventListener('input', refreshStats); el.addEventListener('change', refreshStats)
  })
  ;['#rev-market', '#rev-valid', '#rev-market-name'].forEach((sel) => {
    const el = $(sel); if (el) { el.addEventListener('input', refreshStats); el.addEventListener('change', refreshStats) }
  })
  $('#rev-discard').onclick = () => { review = null; pendingHashDup = null; render() }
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
  saveBtn.onclick = async () => {
    const allRows = collectReview()
    let rows = allRows.filter((r) => r.product && r.price > 0)
    if (!rows.length) { toast('Preencha ao menos uma oferta com preço'); return }
    const address = $('#rev-address').value.trim()
    const validUntil = $('#rev-valid').value || ''
    // Resolve o mercado sem criar nada ainda: duplicidade se confere antes.
    const selVal = $('#rev-market').value
    const newName = selVal === '__new__' ? $('#rev-market-name').value.trim() : ''
    if (selVal === '__new__' && !newName) { toast('Informe o nome do mercado'); return }
    const existingMarket = selVal !== '__new__'
      ? S.markets.find((m) => m.id === selVal)
      : regionMarkets().find((m) => norm(m.name) === norm(newName))
    const analysis = existingMarket
      ? analyzeDuplicates(rows, existingMarket.id, validUntil)
      : { exact: [], exactIdx: new Set(), bestFlyer: null }
    const hashDup = review.source === 'folheto' ? await findHashDuplicate() : null
    let mode = 'all'
    if (analysis.exact.length || hashDup) {
      mode = await openDuplicateModal(analysis, hashDup, rows.length)
      if (mode === 'cancel') { toast('Nada foi salvo. A revisão continua aberta para você ajustar.'); return }
      if (mode === 'new') {
        rows = rows.filter((r, i) => !analysis.exactIdx.has(i))
        if (!rows.length) { toast('Todas as ofertas já estavam incluídas — nada novo para salvar.'); return }
      }
    }
    let marketId = existingMarket?.id || ''
    if (!marketId) {
      const m = { id: uid(), name: newName, address, city: regionLabel(), region: currentRegion, lat: null, lng: null }
      S.markets.push(m); marketId = m.id
    } else if (address && !existingMarket.address) existingMarket.address = address
    if (mode === 'replace') {
      const target = hashDup?.flyer || analysis.bestFlyer
      if (target) {
        const goneOffers = new Set(S.offers.filter((o) => o.flyerId === target.id).map((o) => o.id))
        S.offers = S.offers.filter((o) => o.flyerId !== target.id)
        S.list = S.list.filter((i) => !goneOffers.has(i.offerId))
        S.flyers = S.flyers.filter((f) => f.id !== target.id)
      }
    }
    let flyerId = ''
    const historical = isHistoricalValidity(validUntil)
    let validFrom = review.validFrom || ''
    while (validFrom && validUntil && validFrom > validUntil) {
      const [y, m, dd] = validFrom.split('-')
      validFrom = `${Number(y) - 1}-${m}-${dd}`
    }
    const createdAt = historical
      ? `${validFrom || validUntil}T12:00:00.000Z`
      : new Date().toISOString()
    const newOffers = rows.map((r) => ({ id: uid(), ...r, marketId, validUntil, createdAt }))
    if (review.source === 'folheto' && pendingPages.length) {
      flyerId = uid()
      S.flyers.unshift({ id: flyerId, marketId, title: pendingPages[0].name,
        validFrom: validFrom || (historical ? validUntil : todayISO()), validUntil, addressRead: address,
        pages: pendingPages.map((p) => ({ id: p.id, image: p.image, name: p.name, hash: p.hash || '',
          boxes: Object.fromEntries(newOffers
            .filter((o) => o.pageId === p.id && o.box).map((o) => [o.id, o.box])) })),
        createdAt })
    }
    for (const o of newOffers) S.offers.push({ ...o, flyerId })
    const skipped = allRows.length - allRows.filter((r) => r.product && r.price > 0).length
    const dupSkipped = mode === 'new' ? analysis.exact.length : 0
    const queueId = review.queueId || null
    review = null; pendingPages = []; pendingHashDup = null
    if (queueId && sb) {
      sb.from('flyer_review_queue')
        .update({ status: 'approved', reviewed_at: new Date().toISOString() })
        .eq('id', queueId).then(() => loadQueueCount())
      queueState.items = queueState.items.filter((x) => x.id !== queueId)
      queueState.newCount = queueState.items.length
    }
    const savedStats = reviewStats(rows)
    save(); toast(`${pl(rows.length,'oferta salva','ofertas salvas')} · ${savedStats.withOld} com desconto · ${savedStats.withCrop} com recorte${dupSkipped ? ` · ${pl(dupSkipped,'duplicada','duplicadas')} ficou de fora` : ''}${mode === 'replace' ? ' · folheto anterior substituído' : ''}${skipped ? ` · ${skipped} sem preço ficou de fora` : ''}`,
      { title: 'Folheto cadastrado ✓', duration: 10000 })
    go('ofertas')
  }
}



// ---------- auditoria de oferta (Estúdio -> visualizador) ----------
// Correção aprovada pelo admin vendo o folheto: oferta, chave de
// comparação (product_key), comparativo (derivado dos campos) e
// histórico (price_history da oferta, preservando recorded_at) são
// atualizados juntos. Trilha de quem corrigiu e quando: tabela
// offer_audit_log (supabase/offer-audit.sql) quando aplicada, com
// espelho local neste aparelho — nunca no campo alert, que é
// observação pública e tiraria a oferta da comparação.
const AUDIT_TRAIL_KEY = 'pricelens-offer-audit'
const readAuditTrailLocal = () => {
  try { return JSON.parse(localStorage.getItem(AUDIT_TRAIL_KEY) || '[]') } catch { return [] }
}
async function loadAuditConfirmedIds() {
  if (auditConfirmedLoaded || !isAdmin()) return
  auditConfirmedLoaded = true
  for (const t of readAuditTrailLocal()) if (t.offerId) auditConfirmedIds.add(t.offerId)
  if (sb) {
    try {
      const { data, error } = await sb.from('offer_audit_log')
        .select('offer_id').order('created_at', { ascending: false }).limit(1000)
      if (!error) for (const r of data || []) auditConfirmedIds.add(r.offer_id)
    } catch { /* sem trilha no servidor: vale o espelho local */ }
  }
  if (view === 'estudio') render()
}
const auditSnapshot = (o) => ({ product: o.product, brand: o.brand || '', qty: o.qty,
  unit: o.unit, price: o.price, oldPrice: o.oldPrice || null, marketId: o.marketId,
  validUntil: o.validUntil || '', condition: offerCondition(o), alert: offerAlert(o),
  key: groupKey(o) })
async function saveAuditCorrection(offer, fields, opts = {}) {
  const before = auditSnapshot(offer)
  const after = { ...offer, ...normalizeOffer(fields),
    marketId: fields.marketId, validUntil: fields.validUntil || '' }
  const afterSnap = { ...auditSnapshot(after),
    ...(opts.confirmed ? { auditConfirmed: true } : {}),
    ...(opts.validityUnspecified ? { validityUnspecified: true,
      nota: 'validade não especificada no folheto/recorte, confirmado pelo admin; validade gravada mantida' } : {}) }
  const at = new Date().toISOString()
  const by = currentUser?.email || userName() || 'admin'
  const problems = []
  let trailWhere = 'neste aparelho'
  if (sb && isAdmin()) {
    const row = offerToRow(after)
    delete row.id; delete row.created_at
    if (String(row.crop_url || '').startsWith('data:')) delete row.crop_url
    const { error } = await sb.from('offers').update(row).eq('id', offer.id)
    if (error) return { ok: false, problems: [`oferta não salvou no servidor: ${error.message}`] }
    // Histórico junto: os registros desta oferta passam a ser do
    // produto/quantidade corrigidos (mesma chave nova), sem mudar a
    // data de cada registro. O trigger de offers já inseriu o ponto
    // da correção com os valores novos.
    const { error: histErr } = await sb.from('price_history').update({
      product: after.product, brand: after.brand || '', qty: after.qty, unit: after.unit,
      product_key: groupKey(after), price: after.price, old_price: after.oldPrice || null,
      market_id: after.marketId, market_name: marketName(after.marketId),
      valid_until: after.validUntil || null,
    }).eq('offer_id', offer.id)
    if (histErr) problems.push(`histórico não atualizou: ${histErr.message}`)
    const { error: trailErr } = await sb.from('offer_audit_log').insert({
      offer_id: offer.id, admin_id: currentUser?.id || null, admin_email: by,
      before, after: afterSnap, created_at: at })
    if (!trailErr) trailWhere = 'no servidor e neste aparelho'
    else problems.push(`trilha ficou só neste aparelho: ${trailErr.message || trailErr.code || 'erro ao gravar offer_audit_log'} (aplicar supabase/offer-audit.sql no Supabase)`)
  }
  if (opts.confirmed) { after.auditConfirmedAt = at; auditConfirmedIds.add(offer.id); _auditLockCache.clear() }
  const i = S.offers.findIndex((o) => o.id === offer.id)
  if (i >= 0) S.offers[i] = after
  for (const h of S.priceHistory || []) {
    if (h.offerId !== offer.id) continue
    Object.assign(h, { product: after.product, brand: after.brand || '', qty: after.qty,
      unit: after.unit, productKey: groupKey(after), price: after.price,
      oldPrice: after.oldPrice || null, marketId: after.marketId,
      marketName: marketName(after.marketId), validUntil: after.validUntil || '' })
  }
  historySummaryKeys.delete(before.key); historySummaryKeys.delete(afterSnap.key)
  try {
    const trail = readAuditTrailLocal()
    trail.unshift({ offerId: offer.id, at, by, before, after: afterSnap, confirmed: Boolean(opts.confirmed) })
    localStorage.setItem(AUDIT_TRAIL_KEY, JSON.stringify(trail.slice(0, 200)))
  } catch { /* sem localStorage: trilha do servidor, se houver */ }
  save() // dataVersion++: comparativo/grupos recalculam da chave nova
  loadHistorySummary([before.key, afterSnap.key])
  return { ok: true, after, before, afterSnap, at, by, trailWhere, problems }
}
async function latestAuditTrail(offerId) {
  if (sb && isAdmin()) {
    try {
      const { data, error } = await sb.from('offer_audit_log')
        .select('admin_email,created_at,before,after')
        .eq('offer_id', offerId).order('created_at', { ascending: false }).limit(1)
      if (!error && data?.length) return { by: data[0].admin_email, at: data[0].created_at }
    } catch { /* tabela ainda não aplicada: usa o espelho local */ }
  }
  const local = readAuditTrailLocal().find((t) => t.offerId === offerId)
  return local ? { by: local.by, at: local.at } : null
}
async function openOfferAudit(offerId) {
  if (!requireAdmin()) return
  let offer = S.offers.find((o) => o.id === offerId)
  if (!offer) { toast('Oferta não encontrada na base carregada.'); return }
  // Página certa do folheto: se o folheto não veio na abertura (só
  // vigentes), carrega o arquivo antes de abrir — auditoria sem a
  // página original não confere nada.
  if (offer.flyerId && !S.flyers.some((f) => f.id === offer.flyerId)) {
    await ensureArchiveData()
    offer = S.offers.find((o) => o.id === offerId) || offer
  }
  openFlyerViewer(offerId, { audit: true })
}

// ---------- visualizador de folheto (destaque + zoom + navegação) ----------
function offerBox(o) {
  if (o.box) return normalizeBox(o.box)
  const f = S.flyers.find((x) => x.id === o.flyerId)
  const page = f?.pages?.find((pg) => pg.id === o.pageId) || f?.pages?.[0]
  return normalizeBox(page?.boxes?.[o.id])
}
function openFlyerViewer(offerId, { audit = false } = {}) {
  const offer = S.offers.find((o) => o.id === offerId)
  const flyer = offer && S.flyers.find((f) => f.id === offer.flyerId)
  const hasPages = Boolean(flyer?.pages?.length)
  if (!offer || (!hasPages && !audit)) {
    if (offer?.crop) { // sem folheto associado: amplia só o recorte
      const m = document.createElement('div'); m.className = 'modal'
      m.innerHTML = `<img src="${offer.crop}" alt="Recorte da oferta">`
      m.onclick = () => m.remove(); document.body.appendChild(m)
    } else toast('Esta oferta não tem folheto associado.')
    return
  }
  // Auditoria sem página do folheto: o palco mostra o recorte ampliado
  // (ou fica vazio, avisado no painel) e a correção continua possível.
  let curFlyer = hasPages ? flyer : null
  let siblings = curFlyer ? S.offers.filter((o) => o.flyerId === curFlyer.id) : [offer]
  let idx = Math.max(0, siblings.findIndex((o) => o.id === offerId))
  // Navegação entre folhetos sem fechar o visualizador.
  const flyerList = [...regionFlyers()].filter((f) => f.pages?.length && regionOffers().some((o) => o.flyerId === f.id))
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
  let flyerIdx = Math.max(0, flyerList.findIndex((f) => f.id === curFlyer?.id))
  let scale = 1, tx = 0, ty = 0
  const modal = document.createElement('div')
  modal.className = audit ? 'viewer viewer-audit' : 'viewer'
  modal.innerHTML = `
    <div class="viewer-bar">
      <button class="vbtn" data-v="close" aria-label="Voltar">${audit ? '← Voltar' : '← Ofertas'}</button>
      <div class="viewer-title"></div>
      <span class="viewer-zoom">
        <button class="vbtn" data-v="out" aria-label="Diminuir zoom">−</button>
        <button class="vbtn" data-v="reset" aria-label="Zoom normal">100%</button>
        <button class="vbtn" data-v="in" aria-label="Aumentar zoom">+</button>
      </span>
    </div>
    <div class="viewer-main">
      <div class="viewer-stage">
        <div class="viewer-canvas">
          <img class="viewer-img" alt="Folheto ${esc(marketName(offer.marketId))}" draggable="false">
          <div class="viewer-highlight"></div>
        </div>
      </div>
      ${audit ? '<aside class="audit-panel" aria-label="Auditoria da oferta"></aside>' : ''}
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

  // Painel de auditoria (só admin, vindo do Estúdio): recorte ampliado
  // ao lado dos campos extraídos, divergência detectável destacada e
  // correção ali mesmo, com aprovação explícita. Só remonta quando a
  // oferta muda — resize/zoom não apaga o que está sendo digitado.
  let auditRenderedFor = ''
  const auditSavedIds = new Set() // salvas nesta sessão do visualizador
  let auditBypassGuard = false
  // Estado do painel para a trava de saída sem salvar (26/12).
  const auditState = { dirty: () => false, pending: () => false, guard: null }
  const advanceToNextPending = () => {
    for (let k = 1; k <= siblings.length; k++) {
      const j = (idx + k) % siblings.length
      if (!auditSavedIds.has(siblings[j].id) && !isAuditConfirmed(siblings[j])) { idx = j; break }
    }
    auditBypassGuard = true; renderViewer(true); auditBypassGuard = false
  }
  // Recado de sucesso/erro que sobrevive à remontagem do painel após
  // salvar (o toast fica atrás do visualizador, z-index menor, e no
  // celular o diálogo nativo de confirmação era cancelado sozinho:
  // nada de confirm/alert/prompt nem de toast neste fluxo — tudo
  // aparece dentro do próprio painel).
  let auditFlash = null
  const renderAuditPanel = (o) => {
    const panel = modal.querySelector('.audit-panel')
    if (!panel || auditRenderedFor === o.id) return
    auditRenderedFor = o.id
    const sourceText = o.sourceText || o.product || ''
    panel.innerHTML = `
      <h3 style="margin:0">🔎 Auditar oferta</h3>
      <p class="small muted" style="margin:4px 0">Folheto original à esquerda, na página certa e com zoom no destaque. Confira o recorte ampliado contra os campos e corrija aqui — oferta, chave de comparação, comparativo e histórico atualizam juntos.</p>
      ${o.crop ? `<img class="audit-crop" src="${esc(o.crop)}" alt="Recorte ampliado da oferta no folheto">`
        : '<p class="small" style="color:var(--orange)">⚠️ Oferta sem recorte de imagem — confira direto na página do folheto.</p>'}
      ${o.sourceText ? `<p class="small muted">Texto lido na extração: “${esc(o.sourceText)}”</p>` : ''}
      <div class="audit-issues" role="alert"></div>
      <label>Produto (tipo + variante, sem marca)<input data-a="product" value="${esc(o.product)}"></label>
      <label>Marca<input data-a="brand" value="${esc(o.brand || '')}" placeholder="sem marca"></label>
      <div class="audit-grid">
        <label>Quantidade<input data-a="qty" type="number" step="any" min="0" value="${o.qty}"></label>
        <label>Unidade<select data-a="unit">${['kg', 'g', 'L', 'ml', 'un'].map((u) =>
          `<option ${o.unit === u ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
        <label>Preço atual (R$)<input data-a="price" data-currency inputmode="decimal" value="${currencyText(o.price)}" placeholder="42,90"></label>
        <label>Preço antigo (R$)<input data-a="oldPrice" data-currency inputmode="decimal" value="${currencyText(o.oldPrice)}" placeholder="de (opcional)"></label>
      </div>
      <label>Mercado<select data-a="marketId">${regionMarkets().map((m) =>
        `<option value="${m.id}" ${o.marketId === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
      <label>Validade<input data-a="validUntil" type="date" value="${esc(dateOnly(o.validUntil))}"></label>
      <label class="check" style="margin:4px 0"><input type="checkbox" data-a="validityUnspecified">
        Validade não especificada no folheto/recorte (confirmo; mantém a validade gravada do folheto)</label>
      ${isAuditConfirmed(o) || auditSavedIds.has(o.id)
        ? '<p class="small" style="color:var(--green,#2e7d32)">✅ <b>Auditada</b> — fora da fila de pendentes.</p>'
        : '<p class="small" style="color:var(--orange)"><b>⏳ Pendente de conferência</b> — só sai da fila ao tocar em um dos dois botões abaixo. Ir para a próxima sem salvar mantém pendente.</p>'}
      <label>Condição do preço (vazio = avulso)<input data-a="condition" value="${esc(offerCondition(o))}"></label>
      <label>Alerta de peso/quantidade (vazio = conferido)<input data-a="alert" value="${esc(offerAlert(o))}"></label>
      <p class="small muted audit-key"></p>
      <p class="small muted audit-trail">Trilha de correção: consultando…</p>
      <button class="btn" data-a="save" style="width:100%;min-height:50px">Salvar correção e próximo</button>
      <button type="button" class="btn ghost" data-a="confirm-ok" style="width:100%;min-height:50px;margin-top:8px">✓ Conferi, está correto e próximo</button>
      <p class="small muted" style="margin:4px 0">Corrigiu algum campo? <b>Salvar correção e próximo</b> (mostra o antes → depois para confirmar). Está tudo certo sem mudar nada? <b>✓ Conferi, está correto e próximo</b> registra quem conferiu e quando. Os dois tiram da fila e já abrem a próxima pendente.</p>
      <div class="audit-confirm" hidden></div>
      <div class="audit-status" role="status" aria-live="polite"></div>`
    const get = (f) => panel.querySelector(`[data-a="${f}"]`)
    const statusBox = panel.querySelector('.audit-status')
    const confirmBox = panel.querySelector('.audit-confirm')
    const showStatus = (kind, msg) => {
      statusBox.innerHTML = `<div class="notice ${kind}" style="margin:10px 0">${esc(msg)}</div>`
      statusBox.scrollIntoView({ block: 'nearest' })
    }
    if (auditFlash) { showStatus(auditFlash.kind, auditFlash.msg); auditFlash = null }
    const fields = () => ({ product: get('product').value.trim(),
      brand: get('brand').value.trim(), qty: Number(get('qty').value) || 0,
      unit: get('unit').value, price: parseCurrency(get('price').value),
      oldPrice: parseCurrency(get('oldPrice').value) || null,
      marketId: get('marketId').value, validUntil: get('validUntil').value || '',
      condition: get('condition').value.trim(), alert: get('alert').value.trim() })
    const refreshIssues = () => {
      const f = fields()
      const issues = auditOfferIssues(f, { sourceText })
      const box = panel.querySelector('.audit-issues')
      box.innerHTML = issues.length
        ? `<div class="notice err" style="margin:8px 0">⚠️ <b>Divergência detectável:</b><br>${
            issues.map((i) => `• ${esc(i.message)}`).join('<br>')}${
            issues.some((i) => i.suggestedQty)
              ? `<br><button type="button" class="chip" data-a="suggest" style="margin-top:6px">Usar a quantidade do texto (${issues.find((i) => i.suggestedQty).suggestedQty}${issues.find((i) => i.suggestedQty).suggestedUnit})</button>` : ''}</div>`
        : '<div class="notice ok" style="margin:8px 0">✅ Nenhuma divergência detectável nos campos — a conferência final é no recorte/folheto.</div>'
      const sug = box.querySelector('[data-a="suggest"]')
      if (sug) sug.onclick = () => {
        const issue = issues.find((i) => i.suggestedQty)
        get('qty').value = issue.suggestedQty; get('unit').value = issue.suggestedUnit
        refreshIssues()
      }
      const keyNow = groupKey(o), keyNext = groupKey(f)
      panel.querySelector('.audit-key').textContent = keyNow === keyNext
        ? `Chave de comparação: ${keyNext} (sem mudança)`
        : `Chave de comparação: ${keyNow} → ${keyNext} (comparativo e histórico acompanham)`
      get('save').disabled = saving
    }
    let saving = false
    panel.querySelectorAll('[data-a]').forEach((el) =>
      el.addEventListener('input', () => {
        // Mexeu num campo com a confirmação aberta: o antes→depois
        // mostrado ficou velho, fecha e pede salvar de novo.
        if (!confirmBox.hidden) {
          confirmBox.hidden = true; confirmBox.innerHTML = ''
          showStatus('', 'Campos alterados — a confirmação anterior foi fechada. Confira e toque em Salvar correção e próximo de novo.')
        }
        refreshIssues()
      }))
    const auditDiffs = () => {
      const f = fields(); const before = auditSnapshot(o)
      return ['product','brand','qty','unit','price','oldPrice','marketId','validUntil','condition','alert'].filter((k) => String(before[k] ?? '') !== String(f[k] ?? ''))
    }
    auditState.dirty = () => auditDiffs().length > 0 || get('validityUnspecified').checked
    auditState.pending = () => !isAuditConfirmed(o) && !auditSavedIds.has(o.id)
    auditState.guard = (proceed) => {
      const dirty = auditState.dirty()
      confirmBox.hidden = false
      confirmBox.innerHTML = `
        <div role="alertdialog" aria-label="Sair sem salvar a auditoria">
          <b>⚠️ Você ainda não salvou esta conferência</b>
          <p class="small" style="margin:4px 0">${dirty
            ? 'Há alterações nos campos que <b>não foram salvas</b> — sair agora perde essas alterações.'
            : 'Esta oferta continua <b>pendente</b> na fila de auditoria.'}
            Para registrar, use <b>Salvar correção e próximo</b> ou <b>✓ Conferi, está correto e próximo</b> acima.</p>
          <div class="audit-confirm-actions">
            <button type="button" class="btn ghost" data-a="guard-stay">Ficar nesta oferta</button>
            <button type="button" class="btn" data-a="guard-go">Ir sem salvar (continua pendente)</button>
          </div>
        </div>`
      confirmBox.scrollIntoView({ block: 'nearest' })
      confirmBox.querySelector('[data-a="guard-stay"]').onclick = () => { confirmBox.hidden = true; confirmBox.innerHTML = '' }
      confirmBox.querySelector('[data-a="guard-go"]').onclick = () => { confirmBox.hidden = true; confirmBox.innerHTML = ''; auditBypassGuard = true; proceed(); auditBypassGuard = false }
    }
    bindCurrencyInputs(panel)
    refreshIssues()
    latestAuditTrail(o.id).then((t) => {
      const el = panel.querySelector('.audit-trail')
      if (!el || auditRenderedFor !== o.id) return
      el.textContent = t
        ? `Última correção: ${t.by} em ${new Date(t.at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`
        : 'Sem correção registrada nesta oferta ainda.'
    })
    get('confirm-ok').onclick = async () => {
      if (saving) return
      if (!isAdmin()) { showStatus('err', '⚠️ Esta área é só do administrador — nada foi salvo.'); return }
      const f = { ...fields(), alert: '' }
      if (!f.product || !(f.qty > 0) || !(f.price > 0) || !f.marketId) {
        showStatus('err', '⚠️ Produto, quantidade, preço e mercado precisam estar preenchidos para confirmar.'); return
      }
      saving = true; get('confirm-ok').disabled = true
      get('confirm-ok').textContent = 'Registrando conferência…'
      let out
      try { out = await saveAuditCorrection(o, f, { confirmed: true,
        validityUnspecified: get('validityUnspecified').checked }) }
      catch (e) { out = { ok: false, problems: [`erro inesperado: ${e?.message || e}`] } }
      saving = false
      if (!out.ok) { get('confirm-ok').disabled = false; get('confirm-ok').textContent = '✓ Conferi, está correto e próximo'; refreshIssues(); showStatus('err', `⚠️ Conferência NÃO salvou: ${out.problems.join(' · ')}`); return }
      siblings[idx] = out.after; auditSavedIds.add(o.id)
      auditFlash = { kind: 'ok', msg: `✅ Conferido e correto, registrado por ${out.by} · trilha ${out.trailWhere} · saiu da fila de pendentes${out.problems.length ? ' · ⚠️ ' + out.problems.join(' · ') : ''}` }
      auditRenderedFor = ''
      render(); advanceToNextPending()
    }
    get('save').onclick = () => {
      if (saving) return
      if (!isAdmin()) {
        showStatus('err', '⚠️ Esta área é só do administrador do PriceLens.AI — nada foi salvo.')
        return
      }
      const f = fields()
      if (!f.product || !(f.qty > 0) || !(f.price > 0) || !f.marketId) {
        showStatus('err', '⚠️ Preencha produto, quantidade, preço e mercado para corrigir — nada foi salvo.')
        return
      }
      const labels = { product: 'Produto', brand: 'Marca', qty: 'Quantidade', unit: 'Unidade',
        price: 'Preço', oldPrice: 'Preço antigo', marketId: 'Mercado',
        validUntil: 'Validade', condition: 'Condição', alert: 'Alerta' }
      const show = (k, v) => {
        if (v === '' || v == null) return '(vazio)'
        if (k === 'marketId') return marketName(v)
        if (k === 'price' || k === 'oldPrice') return money(Number(v))
        return String(v)
      }
      const before = auditSnapshot(o)
      const diffs = Object.keys(labels)
        .filter((k) => String(before[k] ?? '') !== String(f[k] ?? ''))
        .map((k) => ({ label: labels[k], from: show(k, before[k]), to: show(k, f[k]) }))
      if (!diffs.length) {
        showStatus('', 'Nada mudou nos campos — se está tudo certo, toque em ✓ Conferi, está correto e próximo para registrar a conferência e sair da fila.')
        return
      }
      // Confirmação dentro da própria página (nunca diálogo nativo,
      // que o navegador do celular cancela sozinho): antes→depois de
      // cada campo alterado e botões grandes de confirmar/cancelar.
      statusBox.innerHTML = ''
      confirmBox.hidden = false
      confirmBox.innerHTML = `
        <div role="alertdialog" aria-label="Confirmar correção da oferta">
          <b>Salvar esta correção?</b>
          <p class="small" style="margin:4px 0">Confira o antes → depois. Oferta, chave de comparação, comparativo e histórico atualizam juntos, com trilha de quem corrigiu e quando.</p>
          <div class="audit-diff">${diffs.map((d) => `
            <div class="audit-diff-row"><span class="audit-diff-label">${esc(d.label)}</span>
              <span class="audit-diff-from">${esc(d.from)}</span>
              <span aria-hidden="true">→</span>
              <span class="audit-diff-to">${esc(d.to)}</span></div>`).join('')}
          </div>
          <div class="audit-confirm-actions">
            <button type="button" class="btn" data-a="confirm-save">✅ Confirmar e salvar</button>
            <button type="button" class="btn ghost" data-a="cancel-save">Cancelar</button>
          </div>
        </div>`
      get('save').disabled = true
      const confirmBtn = confirmBox.querySelector('[data-a="confirm-save"]')
      const cancelBtn = confirmBox.querySelector('[data-a="cancel-save"]')
      confirmBox.scrollIntoView({ block: 'nearest' })
      confirmBtn.focus({ preventScroll: true })
      cancelBtn.onclick = () => {
        confirmBox.hidden = true; confirmBox.innerHTML = ''
        refreshIssues()
        showStatus('', 'Cancelado — nada foi salvo. Os campos continuam como você deixou.')
      }
      confirmBtn.onclick = async () => {
        if (saving) return
        saving = true
        confirmBtn.disabled = true; cancelBtn.disabled = true
        confirmBtn.textContent = 'Salvando correção…'
        let out
        try {
          out = await saveAuditCorrection(o, f)
        } catch (e) {
          out = { ok: false, problems: [`erro inesperado: ${e?.message || e}`] }
        }
        saving = false
        if (!out.ok) {
          confirmBox.hidden = true; confirmBox.innerHTML = ''
          refreshIssues()
          showStatus('err', `⚠️ Correção NÃO salvou: ${out.problems.join(' · ')} Confira a conexão e toque em Salvar correção e próximo para tentar de novo.`)
          return
        }
        siblings[idx] = out.after; auditSavedIds.add(o.id)
        auditFlash = { kind: 'ok',
          msg: `✅ Correção salva por ${out.by} · trilha ${out.trailWhere} · saiu da fila de pendentes${out.problems.length ? ' · ⚠️ ' + out.problems.join(' · ') : ''}` }
        auditRenderedFor = ''
        render() // Estúdio atrás recalcula lista/comparativo/arte
        advanceToNextPending()
      }
    }
  }
  const renderViewer = (fit = false) => {
    const o = siblings[idx]
    const page = curFlyer
      ? (curFlyer.pages.find((pg) => pg.id === o.pageId) || curFlyer.pages[0])
      : { id: 'crop-' + o.id, image: o.crop || '' }
    const pageChanged = img.dataset.pageId !== page.id
    if (pageChanged) { img.dataset.pageId = page.id; img.src = page.image }
    img.style.display = page.image ? '' : 'none'
    const box = offerBox(o)
    if (box) {
      hl.style.display = 'block'
      hl.style.left = box.x + '%'; hl.style.top = box.y + '%'
      hl.style.width = box.w + '%'; hl.style.height = box.h + '%'
    } else hl.style.display = 'none'
    modal.querySelector('.viewer-title').textContent = curFlyer
      ? `${marketName(curFlyer.marketId)} · folheto ${flyerIdx + 1} de ${flyerList.length} · oferta ${idx + 1} de ${siblings.length}${audit ? ' · auditoria' : ''}`
      : `${marketName(o.marketId)} · auditoria (sem página do folheto, só o recorte)`
    modal.querySelector('.viewer-offer').innerHTML =
      `<b>${esc(o.product)}</b> ${o.qty}${esc(o.unit)}${o.brand ? ' · ' + esc(o.brand) : ''} — ${oldPriceHTML(o)}<b class="price">${money(o.price)}</b> ${discountBadge(o)}`
    if (audit) renderAuditPanel(o)
    if (fit) {
      if (img.complete && img.naturalWidth) { if (box) focusBox({ x: Math.max(0, box.x - box.w * 0.25), y: Math.max(0, box.y - box.h * 0.4), w: Math.min(100, box.w * 1.5), h: Math.min(100, box.h * 1.8) }); else { fitCanvas(); scale = 1; tx = 0; ty = 0 } }
      else img.onload = () => renderViewer(true)
    }
    apply()
  }
  const onResize = () => { if (modal.isConnected) renderViewer(true) }
  const guarded = (proceed) => {
    if (audit && !auditBypassGuard && auditState.guard && (auditState.pending() || auditState.dirty())) auditState.guard(proceed)
    else proceed()
  }
  const close = () => guarded(() => { modal.remove(); document.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize) })
  const step = (d) => guarded(() => { idx = (idx + d + siblings.length) % siblings.length; renderViewer(true) })
  const stepFlyer = (d) => guarded(() => {
    if (!curFlyer || flyerList.length < 2) { toast('Só há um folheto com ofertas para navegar.'); return }
    flyerIdx = (flyerIdx + d + flyerList.length) % flyerList.length
    curFlyer = flyerList[flyerIdx]
    siblings = S.offers.filter((o) => o.flyerId === curFlyer.id)
    idx = 0
    img.dataset.pageId = ''
    renderViewer(true)
  })
  const onKey = (e) => {
    if (e.key === 'Escape') close()
    if (/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || '')) return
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
async function openPriceHistory(offerId) {
  const o = S.offers.find((x) => x.id === offerId)
  if (!o) return
  // Serie completa deste produto+quantidade (todas as marcas/mercados),
  // janela ano anterior + atual, buscada so ao abrir — nunca na abertura.
  if (sb && !historySummaryKeys.has(groupKey(o))) {
    const wait = document.createElement('div')
    wait.className = 'history-modal'
    wait.innerHTML = `<div class="history-panel" role="dialog" aria-label="Histórico de preço">
      <div class="row"><h2 style="margin:0">${esc(o.product)} ${o.qty}${esc(o.unit)}</h2>
        <button class="vbtn narrow" data-close-history>← Voltar</button></div>
      <div class="skeleton-lines" style="margin-top:16px"><span></span><span></span><span></span><span></span></div>
      <p class="small muted">Buscando todo o histórico deste produto desde ${fmtDate(historyWindowStart())}…</p></div>`
    document.body.appendChild(wait)
    wait.querySelector('[data-close-history]').onclick = () => wait.remove()
    try { await fetchProductHistory(o) } catch { /* mostra o que ja tem */ }
    if (!wait.isConnected) return
    wait.remove()
  }
  const v = priceVerdict(o, historyWindowStart())
  const records = v.all
  const prices = records.map((h) => Number(h.price)).filter((n) => n > 0)
  const minRec = records.length ? [...records].sort((a, b) => a.price - b.price)[0] : null
  const avg = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : 0
  const markets = [...new Set(records.map((h) => h.marketName || marketName(h.marketId)))].sort()
  const recDates = records.map((h) => dateOnly(h.recordedAt)).filter(Boolean).sort()
  const recPeriod = recDates.length ? `de ${fmtDate(recDates[0])} a ${fmtDate(recDates[recDates.length - 1])}` : ''
  const modal = document.createElement('div')
  modal.className = 'history-modal'
  modal.innerHTML = `<div class="history-panel" role="dialog" aria-label="Histórico de preço">
    <div class="row"><h2 style="margin:0">${esc(o.product)} ${o.qty}${esc(o.unit)}</h2>
      <button class="vbtn narrow" data-close-history>← Voltar</button></div>
    <p class="muted">Histórico do mesmo produto + quantidade, qualquer marca, em ${pl(markets.length,'mercado','mercados')} ${recPeriod} — esse histórico completo, desde jan/2026 com varredura diária, existe para todos os produtos no site. Atual: ${oldPriceHTML(o)}
      <b class="price">${money(o.price)}</b> ${discountBadge(o)} no ${esc(marketName(o.marketId))}.</p>
    ${observationHTML(o)}
    <div class="notice verdict-olivia ${v.cls === 'ok' ? 'ok' : v.cls === 'exp' ? 'err' : ''}">
      ${mascotAnim('olivia-veredito-real', 'verdict-anim')}
      <div><b>🦉 Olívia, a analista — ${esc(v.label)}</b><br>${esc(v.text)}<br>
      <span class="small">Olho vivo no histórico: ${esc(v.evidence)}</span>
      ${minRec?.offerId ? `<br><button class="chip" data-hist-flyer="${minRec.offerId}" style="margin-top:6px">Ver o folheto do menor preço (${fmtDate(minRec.recordedAt)}) ›</button>` : ''}</div></div>
    <div class="grid cards">
      <div class="card"><div class="lbl">Registros</div><div class="num">${records.length}</div>
        <div class="lbl">em ${pl(markets.length,'mercado','mercados')}, ${recPeriod}, incluindo a oferta atual</div></div>
      <div class="card"><div class="lbl">Menor preço já visto</div><div class="num" style="font-size:1.45rem">${minRec ? money(minRec.price) : '—'}</div>
        <div class="lbl">${minRec ? `${fmtDate(minRec.recordedAt)} · ${esc(minRec.marketName || marketName(minRec.marketId))}` : ''}</div></div>
      <div class="card"><div class="lbl">Preço médio</div><div class="num" style="font-size:1.45rem">${prices.length ? money(avg) : '—'}</div>
        <div class="lbl">média dos ${pl(records.length,'registro','registros')} em ${pl(markets.length,'mercado','mercados')}, ${recPeriod}</div></div>
      <div class="card"><div class="lbl">Mediana</div><div class="num" style="font-size:1.45rem">${prices.length ? money(medianOf(prices)) : '—'}</div>
        <div class="lbl">preço típico dos mesmos registros e período</div></div>
    </div>
    <h3 class="olivia-head">${mascotAnim('olivia-calendario-historico', 'olivia-head-anim')} Evolução do preço por mercado</h3>
    <div class="history-filters">
      <div><label>Buscar mercado ou marca</label><input id="hist-q" placeholder="Ex.: Dalila, Brahma..."></div>
      <div><label>Mercado</label><select id="hist-market"><option value="">Todos</option>
        ${markets.map((m) => `<option>${esc(m)}</option>`).join('')}</select></div>
      <div><label>Ordenar por</label><select id="hist-sort">
        <option value="data-desc">Data (mais recente)</option><option value="data-asc">Data (mais antiga)</option>
        <option value="preco-asc">Preço (menor)</option><option value="preco-desc">Preço (maior)</option>
        <option value="desconto">Maior desconto anunciado no folheto</option></select></div>
      <label class="check" style="margin:0;align-self:end"><input type="checkbox" id="hist-cheaper"> Só mais baratos que o atual</label>
    </div>
    <p class="small muted" id="hist-count"></p>
    <div id="hist-chart"></div>
    <h3>Registros</h3>
    <div id="hist-table"></div>
    <p class="small muted">O histórico fica guardado mesmo depois que a oferta vence — é ele que mostra se uma promoção futura é de verdade.</p>
  </div>`
  document.body.appendChild(modal)
  const paint = () => {
    const q = norm(modal.querySelector('#hist-q').value)
    const mk = modal.querySelector('#hist-market').value
    const sort = modal.querySelector('#hist-sort').value
    const cheaper = modal.querySelector('#hist-cheaper').checked
    let rows = records.filter((h) =>
      (!q || norm((h.marketName || marketName(h.marketId)) + ' ' + (h.brand || '')).includes(q)) &&
      (!mk || (h.marketName || marketName(h.marketId)) === mk) &&
      (!cheaper || Number(h.price) < o.price))
    rows = [...rows].sort((a, b) =>
      sort === 'data-asc' ? String(a.recordedAt).localeCompare(String(b.recordedAt))
      : sort === 'preco-asc' ? a.price - b.price
      : sort === 'preco-desc' ? b.price - a.price
      : sort === 'desconto' ? discountPct(b) - discountPct(a)
      : String(b.recordedAt).localeCompare(String(a.recordedAt)))
    modal.querySelector('#hist-count').textContent =
      `${rows.length} de ${pl(records.length,'registro','registros')} com os filtros atuais.`
    modal.querySelector('#hist-chart').innerHTML =
      historyChart([...rows].sort((a, b) => String(a.recordedAt).localeCompare(String(b.recordedAt))))
    modal.querySelector('#hist-table').innerHTML = rows.length ? `<table class="resp-table">
      <tr><th>Data</th><th>Mercado</th><th>Marca</th><th>Preço antigo</th><th>Preço</th><th>Desconto</th><th>Validade</th><th></th></tr>
      ${rows.map((h) => `<tr>
        <td data-label="Data">${fmtDate(h.recordedAt)}</td><td data-label="Mercado"><b>${esc(h.marketName || marketName(h.marketId))}</b></td>
        <td data-label="Marca">${esc(h.brand || '—')}</td><td data-label="Preço antigo">${h.oldPrice ? money(h.oldPrice) : '—'}</td>
        <td data-label="Preço" class="price" style="font-size:1rem">${money(h.price)}</td>
        <td data-label="Desconto">${discountPct(h) >= 1 ? `<span class="badge discount">−${discountPct(h).toFixed(0)}%</span>` : '—'}</td>
        <td data-label="Validade">${fmtDate(h.validUntil)}</td>
        <td>${h.offerId ? `<button class="chip" data-hist-flyer="${h.offerId}">Ver folheto</button>` : ''}</td></tr>`).join('')}
    </table>` : '<p class="muted">Nenhum registro com esses filtros.</p>'
    modal.querySelectorAll('[data-hist-flyer]').forEach((b) => {
      b.onclick = () => openFlyerViewer(b.dataset.histFlyer)
    })
  }
  ;['#hist-q', '#hist-market', '#hist-sort', '#hist-cheaper'].forEach((sel) => {
    const el = modal.querySelector(sel)
    el.addEventListener('input', paint); el.addEventListener('change', paint)
  })
  paint()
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
// Boot sem pipoco: a tela de abertura (mascote animado + skeleton) fica até
// sessão, perfil e dados essenciais chegarem; só então a tela monta uma vez.
// Antes, authReady liberava o Dashboard com dados locais e cada chegada
// (perfil, ofertas, contadores, apoiadores) redesenhava a página na frente
// do usuário. Mínimo de exibição igual ao loading de troca de telas.
let dataReady = false // splash só enquanto sessão/perfil/dados reais carregam
// Timeout duro de boot: nenhuma espera de rede/sessão pode prender a
// splash para sempre (regressão 23/12). Estourou, abre com cache/estado
// atual e os dados frescos entram atrás quando chegarem.
const withTimeout = (promise, ms, label) => Promise.race([
  Promise.resolve(promise),
  new Promise((_, reject) => setTimeout(() => reject(new Error('timeout ' + label)), ms)),
])
let bootTimedOut = false
let bootFromCache = false // primeira tela util a partir do cache local, sem segurar na splash
// PWA instalável + push + avisos (permissão só ao tocar em ativar).
const pwa = createPwa({ getSb: () => sb, getUser: () => currentUser, getView: () => view, toast, render: () => render(), esc })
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
// Tela de novidades ao logar (registro em src/changelog.js; item de admin
// não aparece para usuário comum — ver src/news.js).
let newsUnseen = 0
const news = createNews({ getSb: () => sb, getUser: () => currentUser, isAdmin, esc, userName,
  onSeen: () => { newsUnseen = 0; render() } })
async function refreshNewsDot() {
  const n = await news.unseenCount()
  if (n !== newsUnseen) { newsUnseen = n; render() }
}
const newsDot = () => (newsUnseen > 0 ? '<span class="news-dot" aria-label="novidades não vistas"></span>' : '')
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
  if (!supaConfigured) { authReady = true; dataReady = true; return }
  try {
    const { createClient } = await import('@supabase/supabase-js')
    sb = createClient(SUPA_URL, SUPA_KEY)
    const { data } = await withTimeout(sb.auth.getSession(), 8000, 'sessao')
    currentUser = data.session?.user || null
    authReady = true
    // Sem render intermediário: perfil e dados em paralelo com a abertura
    // na tela (splash = carregamento real, sem espera artificial).
    try {
      await withTimeout(Promise.all([loadProfile(), loadRemote()]), 12000, 'dados iniciais')
    } catch (e) {
      bootTimedOut = true
      console.warn('boot demorou demais, abrindo com o que ha', e)
      supaError = 'A conexão demorou para responder. Mostrando o que já estava carregado; os preços atualizam sozinhos quando a rede voltar.'
    }
    dataReady = true
    render()
    // Depois da primeira tela utilizavel, em idle: resumo de historico
    // (so produtos vigentes + meta), apoiadores, contadores e lista.
    const afterFirstPaint = () => {
      loadHistorySummary().then(() => {
        if (view === 'inicio' && !document.querySelector('.news-overlay, .history-modal')) render()
      })
      preloadSupportSummary(); loadAdminCounts(); loadMine()
    }
    if ('requestIdleCallback' in window) requestIdleCallback(afterFirstPaint, { timeout: 5000 })
    else setTimeout(afterFirstPaint, 1200)
    sb.auth.onAuthStateChange(async (event, session) => {
      // Mesmo usuário (INITIAL_SESSION, TOKEN_REFRESHED ao voltar para a
      // aba, SIGNED_IN repetido): NÃO recarregar nem mostrar loading.
      // Era isso que fazia a página "recarregar tudo" com animação de
      // mascote a cada retorno do Instagram/outra aba (22/12).
      if ((session?.user?.id || null) === (currentUser?.id || null)) return
      currentUser = session?.user || null
      authReady = true
      showLoading(currentUser ? 'Entrando...' : 'Saindo...')
      try {
        await loadProfile(); await loadRemote(); await pwa.refresh(); await loadAdminCounts()
      } finally {
        render(); hideLoading()
      }
      news.checkOnLogin(); refreshNewsDot()
    })
  } catch (e) {
    console.error(e); supaError = 'Não consegui atualizar os preços agora. Mostrando o que já estava carregado.'
    authReady = true; dataReady = true
    render()
  }
}
async function loadProfile() {
  if (!currentUser) currentRole = null
  if (!sb || !currentUser) return
  const { data } = await sb.from('profiles').select('role,region').eq('id', currentUser.id).maybeSingle()
  currentRole = data?.role || 'viewer'
  // Região: escolha feita na landing/cadastro antes de entrar
  // (pending) vence e é gravada no perfil; senão vale a do perfil;
  // sem nenhuma, fica a do aparelho (visitante) ou São Gotardo.
  let pending = null
  try { pending = localStorage.getItem('pricelens-region-pending') } catch { /* ok */ }
  if (isRegionId(pending)) {
    currentRegion = pending; dataVersion++
    persistRegion()
  } else if (isRegionId(data?.region)) {
    currentRegion = data.region; dataVersion++
    try { localStorage.setItem('pricelens-region', currentRegion) } catch { /* ok */ }
  }
}
const offerToRow = (o) => ({ id: o.id, product: o.product, brand: o.brand || '', qty: o.qty, unit: o.unit,
  price: o.price, old_price: o.oldPrice || null, product_key: groupKey(o),
  condition: offerCondition(o), alert: offerAlert(o),
  market_id: o.marketId, valid_until: o.validUntil || null, flyer_id: o.flyerId || null,
  page_id: o.pageId || null, crop_url: o.crop || null, created_at: o.createdAt || new Date().toISOString() })
const rowToOffer = (r) => ({ id: r.id, product: r.product, brand: r.brand || '', qty: Number(r.qty), unit: r.unit,
  price: Number(r.price), oldPrice: r.old_price ? Number(r.old_price) : null,
  condition: r.condition || '', alert: r.alert || '',
  marketId: r.market_id, validUntil: r.valid_until || '', flyerId: r.flyer_id || '',
  pageId: r.page_id || '', crop: r.crop_url || '', createdAt: r.created_at })
const rowToHistory = (r) => ({ id: r.id, offerId: r.offer_id || '', productKey: r.product_key,
  product: r.product, brand: r.brand || '', qty: Number(r.qty), unit: r.unit,
  marketId: r.market_id || '', marketName: r.market_name || '', price: Number(r.price),
  oldPrice: r.old_price ? Number(r.old_price) : null, validFrom: r.valid_from || '',
  validUntil: r.valid_until || '', flyerId: r.flyer_id || '', recordedAt: r.recorded_at })
// Supabase devolve no máximo 1000 linhas por consulta: sem paginar, a
// base "some" depois da milésima oferta e a sincronia ainda apagava o
// que não tinha carregado. Toda leitura de tabela inteira pagina —
// primeira pagina com contagem, restantes em paralelo.
async function fetchRows(table, { orderCol = 'id', ascending = true, columns = '*', filter = null } = {}) {
  const build = (count) => {
    let q = sb.from(table).select(columns, count ? { count: 'exact' } : undefined)
    if (filter) q = filter(q)
    q = q.order(orderCol, { ascending })
    if (q.abortSignal) q = q.abortSignal(AbortSignal.timeout(20000))
    return q
  }
  // Retry por pagina (23/12): uma pagina que estoura o tempo na rede do
  // celular nao derruba mais o arquivo inteiro; tenta de novo com
  // espera curta antes de desistir.
  const page = async (count, from) => {
    let lastErr = null
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, attempt * 700))
      try {
        const { data, error, count: total } = await build(count).range(from, from + 999)
        if (!error) return { data: data || [], total }
        lastErr = error
      } catch (e) { lastErr = e }
    }
    throw lastErr
  }
  const first = await page(true, 0)
  const rows = [...first.data]
  const total = first.total ?? rows.length
  if (total > 1000) {
    const pages = []
    for (let from = 1000; from < total; from += 1000) pages.push(from)
    const rest = await Promise.all(pages.map((from) => page(false, from).then((r) => r.data)))
    for (const p of rest) rows.push(...p)
  }
  return rows
}
const fetchAllRows = (table, orderCol = 'id', ascending = true, columns = '*') =>
  fetchRows(table, { orderCol, ascending, columns })
// Filtro de vigencia no servidor incluindo a faixa que o reparo de ano
// (normalizeValidity) pode trazer para vigente: validade do ano passado
// na mesma janela de ~45 dias e dezembro "deslocado".
const validFilter = (col = 'valid_until') => {
  const today = todayISO()
  // So a janela do ano anterior que o reparo legitimo pode trazer
  // (dez/2025 lido num folheto de dez/2026): validade do ano atual ja
  // vencida e historico e nao entra na abertura (jan/fev/2026 nao sao
  // vigentes em dez/2026).
  const lo = new Date(Date.parse(today + 'T12:00:00Z') - 410 * 864e5).toISOString().slice(0, 10)
  const hi = new Date(Date.parse(today + 'T12:00:00Z') - 320 * 864e5).toISOString().slice(0, 10)
  return (q) => q.or(`${col}.is.null,${col}.gte.${today},and(${col}.gte.${lo},${col}.lte.${hi})`)
}
const rowToFlyer = (f) => ({ id: f.id, marketId: f.market_id, title: f.title || '',
  validFrom: f.valid_from || '', validUntil: f.valid_until || '', addressRead: f.address_read || '',
  sourceUrl: validSourceUrl(f.source_url), pages: f.pages || [], createdAt: f.created_at })
async function refreshBootCounts() {
  if (!sb) return
  const regionAtStart = currentRegion
  try {
    const regionIds = regionMarkets().map((m) => m.id)
    const [offersCount, flyerIds] = await Promise.all([
      regionIds.length
        ? sb.from('offers').select('id', { count: 'exact', head: true }).in('market_id', regionIds)
        : Promise.resolve({ count: 0 }),
      fetchRows('flyers', { orderCol: 'id', columns: 'id,market_id' }),
    ])
    if (currentRegion !== regionAtStart) return // regiao trocou: contador velho nao entra
    bootCounts.offersTotal = offersCount.count ?? bootCounts.offersTotal
    const byMarket = {}
    for (const f of flyerIds) byMarket[f.market_id] = (byMarket[f.market_id] || 0) + 1
    bootCounts.flyersByMarket = byMarket
    bootCounts.flyersTotal = regionMarkets().reduce((a, m) => a + (byMarket[m.id] || 0), 0)
  } catch { /* contadores voltam na proxima carga */ }
}
async function loadRemote() {
  if (!sb) return
  try {
    const t0 = performance.now()
    const fetchMarkets = () => fetchAllRows('markets', 'id', true,
      'id,name,address,phone,whatsapp,instagram,lat,lng,city,region')
      .catch(() => fetchAllRows('markets', 'id', true,
        'id,name,address,phone,whatsapp,instagram,lat,lng'))
    // Abertura so com vigentes: vencidas/folhetos antigos ficam no
    // servidor ate a aba correspondente pedir (ensureArchiveData).
    const [mk, of, fl] = await Promise.all([
      fetchMarkets(),
      fetchRows('offers', { columns: 'id,product,brand,qty,unit,price,old_price,condition,alert,market_id,valid_until,flyer_id,page_id,crop_url,created_at', filter: validFilter() }),
      fetchRows('flyers', { orderCol: 'created_at', ascending: false, columns: 'id,market_id,title,valid_from,valid_until,address_read,source_url,pages,created_at', filter: validFilter() })])
    console.debug(`[perf] loadRemote ${Math.round(performance.now() - t0)}ms · ${of.length} ofertas vigentes`)
    S.markets = mk.map((m) => ({ id: m.id, name: m.name, address: m.address || '',
      phone: m.phone || '', whatsapp: m.whatsapp || '', instagram: m.instagram || '',
      city: m.city || regionLabel(marketRegion(m)), region: marketRegion(m),
      lat: m.lat, lng: m.lng }))
    const localOffers = new Map(S.offers.map((o) => [o.id, o]))
    const localFlyers = new Map(S.flyers.map((f) => [f.id, f]))
    S.offers = of.map(rowToOffer)
    S.flyers = fl.map(rowToFlyer)
    if (archiveLoaded) {
      // Ja tinha arquivo completo: mantem vencidas locais e atualiza vigentes.
      const freshIds = new Set(S.offers.map((o) => o.id))
      S.offers = [...S.offers, ...[...localOffers.values()].filter((o) => !freshIds.has(o.id) && !isValid(o))]
      const freshFlyerIds = new Set(S.flyers.map((f) => f.id))
      S.flyers = [...S.flyers, ...[...localFlyers.values()].filter((f) => !freshFlyerIds.has(f.id))]
    }
    sanitizeStateDates()
    supaError = ''
    save()
    refreshBootCounts().then(() => { if (['inicio', 'folhetos', 'ofertas', 'mercados'].includes(view)) render() })
    if (bootTimedOut && dataReady) { bootTimedOut = false; supaError = ''; render() }
  } catch (e) {
    console.error(e); supaError = 'Não consegui atualizar os preços agora. Mostrando o que já estava carregado.'
  }
}
// Arquivo completo sob demanda (Folhetos/Mercados/Novo, desmarcar
// "so vigentes", sincronizacao do admin). Mescla com o estado local:
// edicao local ainda nao sincronizada vence; nada some.
function ensureArchiveData() {
  if (!sb) { archiveLoaded = true; return Promise.resolve() } // sem servidor, o estado local e o arquivo
  if (archiveLoaded) return Promise.resolve()
  if (archiveLoading) return archiveLoading
  archiveError = false
  archiveLoading = (async () => {
    try {
      const [of, fl] = await Promise.all([
        fetchAllRows('offers', 'id', true, 'id,product,brand,qty,unit,price,old_price,condition,alert,market_id,valid_until,flyer_id,page_id,crop_url,created_at'),
        fetchAllRows('flyers', 'created_at', false, 'id,market_id,title,valid_from,valid_until,address_read,source_url,pages,created_at')])
      const localOffers = new Map(S.offers.map((o) => [o.id, o]))
      // Edicao local vence, mas as DATAS vem do servidor: cache antigo
      // pode ter validade ja "reparada" errada (jan/2026 virando
      // jan/2027) e nao pode ressuscitar falsa vigente no merge.
      S.offers = of.map((r) => { const local = localOffers.get(r.id)
        return local ? { ...local, validUntil: r.valid_until || '', createdAt: r.created_at } : rowToOffer(r) })
      for (const o of localOffers.values()) if (!S.offers.some((x) => x.id === o.id)) S.offers.push(o)
      const localFlyers = new Map(S.flyers.map((f) => [f.id, f]))
      S.flyers = fl.map((r) => { const local = localFlyers.get(r.id)
        return local ? { ...local, validFrom: r.valid_from || '', validUntil: r.valid_until || '', createdAt: r.created_at } : rowToFlyer(r) })
      for (const f of localFlyers.values()) if (!S.flyers.some((x) => x.id === f.id)) S.flyers.push(f)
      archiveLoaded = true
      sanitizeStateDates(); dataVersion++; save()
      refreshBootCounts()
      loadHistorySummary(S.offers.map((o) => groupKey(o)))
      if (['folhetos', 'mercados', 'ofertas', 'novo'].includes(view)
        && !document.querySelector('.news-overlay, .history-modal')) render()
    } catch (e) {
      console.error('arquivo completo falhou', e)
      archiveError = true
      toast('Não consegui carregar o arquivo completo agora — tente de novo em instantes.')
      // Remonta a tela: relatorio/consistencia/lista saem do skeleton
      // e mostram o estado de erro com botao de tentar de novo.
      if (['folhetos', 'mercados', 'ofertas', 'novo'].includes(view)
        && !document.querySelector('.news-overlay, .history-modal')) render()
    } finally { archiveLoading = null }
  })()
  return archiveLoading
}
async function loadMine() {
  if (!sb || !currentUser) return
  try {
    const [li, wi] = await Promise.all([fetchAllRows('list_items'), fetchAllRows('wishes')])
    S.list = li.map((i) => ({ id: i.id, offerId: i.offer_id, amount: i.amount }))
    S.wishes = wi.map((w) => ({ id: w.id, term: w.term, qty: w.qty,
      unit: w.unit, maxPrice: w.max_price, note: w.note || '' }))
    // Itens da lista podem apontar para oferta vencida fora da abertura:
    // buscar so essas, por id.
    const missing = [...new Set(S.list.map((i) => i.offerId))]
      .filter((id) => id && !S.offers.some((o) => o.id === id))
    if (missing.length) {
      const rows = await fetchRows('offers', {
        columns: 'id,product,brand,qty,unit,price,old_price,condition,alert,market_id,valid_until,flyer_id,page_id,crop_url,created_at',
        filter: (q) => q.in('id', missing) })
      S.offers = [...S.offers, ...rows.map(rowToOffer)]
      dataVersion++
    }
    save()
    if (view === 'lista') render()
  } catch { /* lista/desejos ficam como estavam */ }
}
// Resumo de historico: registros so dos produtos pedidos (vigentes na
// abertura) + meta da base inteira, calculado no servidor. Fallback:
// leitura leve no client so das chaves pedidas, sem baixar tudo.
async function loadHistorySummary(keys) {
  if (!sb) return
  const wanted = [...new Set(keys || regionOffers().filter(isValid).map((o) => groupKey(o)))]
  const fresh = wanted.filter((k) => !historySummaryKeys.has(k))
  if (!fresh.length && historyMeta) return
  const marketIds = regionMarkets().map((m) => m.id)
  try {
    const r = await fetch('/api/history-summary', { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ marketIds, keys: fresh }), signal: AbortSignal.timeout(8000) })
    if (!r.ok) throw new Error('resumo ' + r.status)
    const out = await r.json()
    mergeHistoryRecords(out.records || [])
    if (out.meta) historyMeta = out.meta
    fresh.forEach((k) => historySummaryKeys.add(k))
  } catch {
    try {
      const rows = await fetchRows('price_history', { orderCol: 'recorded_at',
        columns: 'id,offer_id,product_key,product,brand,qty,unit,market_id,market_name,price,old_price,valid_from,valid_until,flyer_id,recorded_at',
        filter: (q) => q.in('market_id', marketIds) })
      const all = rows.map(rowToHistory)
      mergeHistoryRecords(all.filter((h) => fresh.includes(groupKey(h))))
      fresh.forEach((k) => historySummaryKeys.add(k))
    } catch { /* historico entra ao abrir o produto */ }
  }
  dataVersion++; save()
}
function mergeHistoryRecords(records) {
  const seen = new Set(S.priceHistory.map((h) =>
    `${h.offerId}|${h.price}|${dateOnly(h.recordedAt)}|${h.marketId}`))
  for (const h of records) {
    const k = `${h.offerId}|${h.price}|${dateOnly(h.recordedAt)}|${h.marketId}`
    if (!seen.has(k)) { S.priceHistory.push(h); seen.add(k) }
  }
}
// Historico completo de UM produto+quantidade (todas as marcas e
// mercados da regiao), janela: 1o de janeiro do ano anterior ate hoje
// (ano civil atual + anterior; nunca janela movel de 12 meses).
const historyWindowStart = () => `${Number(todayISO().slice(0, 4)) - 1}-01-01`
async function fetchProductHistory(offer) {
  const key = groupKey(offer)
  const since = historyWindowStart()
  const marketIds = regionMarkets().map((m) => m.id)
  let records = null
  try {
    const r = await fetch('/api/history-summary', { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ marketIds, keys: [key], since }), signal: AbortSignal.timeout(10000) })
    if (!r.ok) throw new Error('historico ' + r.status)
    records = (await r.json()).records || []
  } catch {
    const rows = await fetchRows('price_history', { orderCol: 'recorded_at',
      columns: 'id,offer_id,product_key,product,brand,qty,unit,market_id,market_name,price,old_price,valid_from,valid_until,flyer_id,recorded_at',
      filter: (q) => q.in('market_id', marketIds) })
    records = rows.map(rowToHistory).filter((h) => groupKey(h) === key)
  }
  const repaired = repairHistoryRecords(records)
    .filter((h) => dateOnly(h.recordedAt) >= since)
  mergeHistoryRecords(repaired)
  historySummaryKeys.add(key)
  dataVersion++; save()
  return repaired
}
async function uploadImage(dataUrl, path) {
  if (!sb || !dataUrl?.startsWith('data:')) return dataUrl || ''
  try {
    const blob = await (await fetch(dataUrl)).blob()
    const { error } = await sb.storage.from('flyers').upload(path, blob,
      { contentType: blob.type || 'image/jpeg', upsert: true, cacheControl: '31536000' })
    if (error) throw error
    return sb.storage.from('flyers').getPublicUrl(path).data.publicUrl
  } catch (e) { console.warn('upload falhou, mantendo base64', e); return dataUrl }
}
async function syncPublic() {
  save()
  if (!sb || currentRole !== 'admin') return true
  // Com estado so-vigentes, sincronizar apagaria vencidas/folhetos
  // antigos do servidor: arquivo completo entra antes, sempre.
  if (!archiveLoaded) await ensureArchiveData()
  if (!archiveLoaded) { toast('Sincronização pausada: arquivo completo não carregou.'); return false }
  try {
    const jobs = []
    for (const f of S.flyers) for (const p of f.pages || [])
      if (p.image?.startsWith('data:')) jobs.push(async () => { p.image = await uploadImage(p.image, `pages/${f.id}-${p.id}.jpg`) })
    for (const o of S.offers) if (o.crop?.startsWith('data:'))
      jobs.push(async () => { o.crop = await uploadImage(o.crop, `crops/${o.id}.jpg`) })
    for (let i = 0; i < jobs.length; i += 6) await Promise.all(jobs.slice(i, i + 6).map((j) => j()))
    const up = async (table, rows) => {
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await sb.from(table).upsert(rows.slice(i, i + 500))
        if (error) throw error
      }
      const data = await fetchAllRows(table)
      const keep = new Set(rows.map((r) => r.id))
      const gone = data.map((r) => r.id).filter((id) => !keep.has(id))
      // Trava de segurança: exclusão em massa por sincronia quase sempre
      // é leitura incompleta, não intenção. Acima do limite, não apaga.
      if (gone.length > 50) {
        console.warn(`sync ${table}: ${gone.length} registros fora do estado local; exclusão suspensa por segurança`)
        return
      }
      if (gone.length) await sb.from(table).delete().in('id', gone)
    }
    await up('markets', S.markets.map((m) => ({ id: m.id, name: m.name, address: m.address || '',
      phone: m.phone || '', whatsapp: m.whatsapp || '', instagram: m.instagram || '',
      city: m.city || regionLabel(marketRegion(m)), region: marketRegion(m),
      lat: m.lat ?? null, lng: m.lng ?? null })))
    await up('flyers', S.flyers.map((f) => ({ id: f.id, market_id: f.marketId, title: f.title || '',
      valid_from: f.validFrom || null, valid_until: f.validUntil || null,
      address_read: f.addressRead || '', source_url: f.sourceUrl || '', pages: f.pages || [],
      created_at: f.createdAt || new Date().toISOString() })))
    await up('offers', S.offers.map(offerToRow))
    historySummaryKeys.clear(); historyMeta = null
    await loadHistorySummary(S.offers.map((o) => groupKey(o)))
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
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await sb.from(table).upsert(rows.slice(i, i + 500))
        if (error) throw error
      }
      const data = await fetchAllRows(table)
      const keep = new Set(rows.map((r) => r.id))
      const gone = data.map((r) => r.id).filter((id) => !keep.has(id))
      // Trava de segurança: exclusão em massa por sincronia quase sempre
      // é leitura incompleta, não intenção. Acima do limite, não apaga.
      if (gone.length > 50) {
        console.warn(`sync ${table}: ${gone.length} registros fora do estado local; exclusão suspensa por segurança`)
        return
      }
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
  ? `<span class="sug-count" title="${pl(suggestionsState.newCount,'sugestão nova','sugestões novas')} aguardando leitura">${suggestionsState.newCount}</span>` : '')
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
  ? `<span class="sug-count" title="${pl(reportsState.newCount,'oferta reportada','ofertas reportadas')} aguardando revisão">${reportsState.newCount}</span>` : '')
const adminAlertsBadge = () => {
  const total = (isAdmin() ? suggestionsState.newCount + reportsState.newCount : 0)
  return total > 0 ? `<span class="sug-count" title="${pl(suggestionsState.newCount,'sugestão','sugestões')} e ${pl(reportsState.newCount,'oferta reportada','ofertas reportadas')} aguardando">${total}</span>` : ''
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
// Fila de revisão de folhetos da vigia automática (só admin): a vigia
// baixa o folheto novo, extrai com IA e deixa aqui. Nada é publicado
// sem o admin revisar e salvar na tela Novo.
let queueState = { status: 'idle', items: [], newCount: 0 }
let queueReportState = { status: 'idle', rows: [] }
async function loadQueueReport() {
  if (!sb || !isAdmin() || queueReportState.status === 'loading' || queueReportState.status === 'ready') return
  queueReportState = { status: 'loading', rows: [] }
  const { data, error } = await sb.from('flyer_review_queue')
    .select('id,status,market_name,valid_from,valid_until,source_url,created_at,reviewed_at')
    .order('created_at', { ascending: false }).limit(300)
  queueReportState = error ? { status: 'error', rows: [] } : { status: 'ready', rows: data || [] }
  if (view === 'folhetos') render()
}
// Item da fila que ja existe no site (mesmo post, ou mesmo mercado+validade)
function queueAlreadyExists(q) {
  const url = validSourceUrl(q.source_url)
  if (url && S.flyers.some((f) => validSourceUrl(f.sourceUrl) === url)) return true
  const market = S.markets.find((m) => marketRegion(m) === 'sao-gotardo' && norm(m.name) === norm(q.market_name || ''))
  if (!market || !q.valid_until) return false
  return S.flyers.some((f) => f.marketId === market.id
    && normalizeValidity(f.validUntil, f.createdAt) === normalizeValidity(q.valid_until, q.created_at))
}
function queueReportHTML() {
  if (!isAdmin()) return ''
  if (queueReportState.status === 'idle') { loadQueueReport(); return '' }
  if (queueReportState.status === 'loading')
    return '<div class="card" style="margin-top:14px"><p class="small muted">Carregando relatório da vigia…</p></div>'
  if (queueReportState.status === 'error')
    return '<div class="card" style="margin-top:14px;border-color:var(--orange)"><h3 style="margin-top:0">🗞️ Relatório da vigia do Instagram</h3><p class="small muted">Não consegui carregar o histórico da vigia agora — sem dado.</p></div>'
  const rows = queueReportState.rows
  const pending = rows.filter((q) => q.status === 'pending')
  const approved = rows.filter((q) => q.status === 'approved')
  const discarded = rows.filter((q) => q.status === 'discarded')
  const already = archiveLoaded ? pending.filter(queueAlreadyExists) : null
  const stat = (lbl, num, sub) => `<div class="card"><div class="lbl">${lbl}</div><div class="num">${num}</div><div class="lbl">${sub}</div></div>`
  return `<div class="card" style="margin-top:14px">
    <h3 style="margin-top:0">🗞️ Relatório da vigia do Instagram</h3>
    <p class="small muted">A varredura roda <b>fora do app</b>: ela encontra post novo de folheto nos mercados monitorados, baixa as páginas, extrai as ofertas e deixa na fila. <b>Nada sobe sozinho para o site</b> — subir é sempre sua revisão/aprovação. O mesmo post nunca entra duas vezes na fila.</p>
    <div class="grid kpis">
      ${stat('Posts encontrados', rows.length, 'registrados pela vigia (histórico da fila)')}
      ${stat('Novos na fila', pending.length, 'aguardando sua revisão')}
      ${stat('Já no site', approved.length, 'aprovados e publicados por você')}
      ${stat('Já existiam', totalDisplay(already?.length ?? null), already == null ? 'conferindo com o arquivo completo…' : 'na fila, mas já estão no site')}
      ${stat('Descartados', discarded.length, 'que você descartou da fila')}
    </div>
    ${already?.length ? `<p class="small">⚠️ Já existem no site e estão na fila: ${already.map((q) => `<b>${esc(q.market_name || 'mercado')}</b> (até ${fmtDate(q.valid_until)})`).join(' · ')} — pode descartar sem revisar.</p>` : ''}
    ${rows.length ? `<p class="small muted">Últimos encontrados: ${rows.slice(0, 6).map((q) =>
      `${esc(q.market_name || 'mercado')} · ${fmtDate(String(q.created_at || '').slice(0, 10))} · ${q.status === 'pending' ? 'na fila' : q.status === 'approved' ? 'no site' : 'descartado'}`).join(' | ')}</p>` : '<p class="small muted">Nenhum post registrado pela vigia ainda.</p>'}
  </div>`
}
async function loadQueueCount() {
  if (!sb || !isAdmin()) { queueState.newCount = 0; return }
  const { count, error } = await sb.from('flyer_review_queue')
    .select('id', { count: 'exact', head: true }).eq('status', 'pending')
  if (!error && typeof count === 'number' && count !== queueState.newCount) {
    queueState.newCount = count
    render()
  }
}
async function loadQueue() {
  if (!sb || !isAdmin() || queueState.status === 'loading') return
  queueState = { ...queueState, status: 'loading' }
  const { data, error } = await sb.from('flyer_review_queue').select('*')
    .eq('status', 'pending').order('created_at', { ascending: false })
  queueState = error
    ? { status: 'error', items: [], newCount: queueState.newCount }
    : { status: 'ready', items: (data || []).map((q) => ({ ...q, offers: expandGroupedOffers(q.offers || []) })), newCount: (data || []).length }
  render()
}
const loadAdminCounts = () => Promise.all([loadSuggestionCount(), loadReportCount(), loadQueueCount()])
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
        <span id="my-supporter-badge"></span>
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
      <h3>Meu apoio mensal 💳</h3>
      <div id="my-subscription-account"><p class="small muted">Consultando sua assinatura…</p></div>
      ${currentRole === 'admin' ? `<h3>Estúdio de Prompts</h3>
      <p class="small muted">Relatório do dia, arte do post (Feed/Story) com preços exatos, legenda e hashtags prontas para o @pricelens.ai.</p>
      <button class="btn narrow" data-go="estudio">${icon('instagram')} Abrir Estúdio de Prompts</button>
      <h3>Google Analytics 📊</h3>
      <p class="small muted">Atalho para as estatísticas do site (visitas, origem, cadastro e retorno) direto no Google Analytics, na conta pricelens.ai@gmail.com. Nada é duplicado aqui dentro: os números ficam só lá.</p>
      <a class="btn ghost narrow" href="https://analytics.google.com" target="_blank" rel="noopener noreferrer" style="text-decoration:none;display:inline-flex;align-items:center;gap:8px">${icon('grafico')} Abrir Google Analytics ↗</a>
      <h3>Ofertas reportadas${newReportsBadge()}</h3>
      <p class="small muted">Alertas de usuários logados sobre valores divergentes (a extração é feita por IA). Confira no folheto, corrija a oferta se for o caso e marque o status — nada é corrigido automaticamente.</p>
      ${reportsState.newCount > 0 ? `<div class="notice">Você tem <b>${pl(reportsState.newCount,'reporte novo','reportes novos')}</b> aguardando revisão.</div>` : ''}
      <div id="admin-reports">${adminReportsHTML()}</div>
      <h3>Sugestões recebidas${newSuggestionsBadge()}</h3>
      ${suggestionsState.newCount > 0 ? `<div class="notice">Você tem <b>${pl(suggestionsState.newCount,'sugestão nova','sugestões novas')}</b> aguardando leitura. Mude o status abaixo para marcar como lida/analisada.</div>` : ''}
      <div id="admin-suggestions">${adminSuggestionsHTML()}</div>` : ''}
      <h3>Novidades ✨${newsDot()}</h3>
      <p class="small muted">O que entrou de novo no PriceLens.AI, com data e explicação de como funciona. Quando houver novidade desde o seu último acesso, ela aparece sozinha ao logar.</p>
      <button class="btn narrow" data-news-open>Ver novidades</button>
      ${pwa.settingsHTML()}
      <h3>Minha cidade/região 📍</h3>
      <p class="small muted">Ofertas, mercados, folhetos e o comparativo mostram só a cidade escolhida.
      São Gotardo está ativa; Rio Paranaíba e Matutina estão em breve (ainda sem ofertas — nada de preço de outra cidade disfarçado).
      A escolha fica salva no seu perfil.</p>
      <label for="account-region">Cidade/região</label>
      <select id="account-region" data-region-select>${regionOptionsHTML()}</select>
      <h3>Configurações</h3>
      <p class="small muted">Em breve mais preferências aqui, como localização.</p>
      <button class="btn ghost sign-out-btn" style="max-width:320px">Sair</button>
    </div>`
  }
  const tab = ui.authTab === 'email' ? 'email' : 'google'
  const mode = ui.authMode === 'criar' ? 'criar' : 'entrar'
  const googleSVG = '<svg class="google-g" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>'
  return `<h1>Entrar no PriceLens.AI</h1>
  <p class="muted">Conta grátis, sem cartão: todas as ofertas, ranking de economia, histórico da Olívia, lista de compras e desejos com aviso de preço.</p>
  <div class="auth-layout">
    <section class="card auth-card">
      <div class="auth-tabs" role="tablist" aria-label="Forma de entrar">
        <button type="button" role="tab" aria-selected="${tab === 'google'}" class="auth-tab ${tab === 'google' ? 'on' : ''}" data-auth-tab-btn="google">Conta Google</button>
        <button type="button" role="tab" aria-selected="${tab === 'email'}" class="auth-tab ${tab === 'email' ? 'on' : ''}" data-auth-tab-btn="email">E-mail e senha</button>
      </div>
      ${tab === 'google' ? `
      <p class="small muted">Um toque e pronto: usamos só seu nome, foto e e-mail do Google para criar sua conta.</p>
      <label for="google-region">Sua cidade/região</label>
      <select id="google-region" data-region-field>${regionOptionsHTML()}</select>
      <p class="small muted">É a cidade cujas ofertas você vai ver. Dá para trocar depois em Minha conta.</p>
      <button type="button" class="btn google-btn" id="google-login">${googleSVG} Entrar com Google</button>
      <div id="auth-msg"></div>
      <p class="small muted">Prefere sem Google? Toque na aba <b>E-mail e senha</b> aqui em cima.</p>` : `
      <div class="auth-mode">
        <button type="button" class="btn ${mode === 'entrar' ? '' : 'ghost'} narrow" data-auth-mode-btn="entrar">Já tenho conta</button>
        <button type="button" class="btn ${mode === 'criar' ? '' : 'ghost'} narrow" data-auth-mode-btn="criar">Criar conta grátis ✨</button>
      </div>
      ${mode === 'entrar' ? `
      <form id="login-form" autocomplete="on" method="post" action="#">
        <label for="auth-email">E-mail</label>
        <input id="auth-email" name="username" type="email" autocomplete="username email" inputmode="email" placeholder="voce@email.com" required>
        <label for="auth-password">Senha</label>
        <input id="auth-password" name="password" type="password" autocomplete="current-password" placeholder="Sua senha" required>
        <div id="auth-msg"></div>
        <button type="submit" class="btn" id="email-login">Entrar</button>
        <button type="button" class="linkbtn" id="reset-password">Esqueci minha senha</button>
      </form>` : `
      <p class="small muted">Leva menos de um minuto. Com a conta você monta sua lista de compras, monitora desejos e recebe aviso quando o preço cair.</p>
      <form id="signup-form" autocomplete="on" method="post" action="#">
        <label for="signup-region">Sua cidade/região</label>
        <select id="signup-region" data-region-field>${regionOptionsHTML()}</select>
        <p class="small muted">É a cidade cujas ofertas você vai ver. São Gotardo está ativa; Rio Paranaíba e Matutina, em breve. Dá para trocar depois em Minha conta.</p>
        <label for="signup-name">Seu nome</label>
        <input id="signup-name" name="name" autocomplete="name" maxlength="80" placeholder="Como podemos te chamar?">
        <label for="signup-email">E-mail</label>
        <input id="signup-email" name="username" type="email" autocomplete="username email" inputmode="email" placeholder="voce@email.com" required>
        <label for="signup-password">Senha</label>
        <input id="signup-password" name="new-password" type="password" autocomplete="new-password" placeholder="Mínimo de 8 caracteres" required>
        <label for="signup-password2">Confirmar senha</label>
        <input id="signup-password2" name="new-password-confirm" type="password" autocomplete="new-password" placeholder="Repita a senha" required>
        <div id="signup-msg"></div>
        <button type="submit" class="btn" id="email-signup">Criar minha conta</button>
        <p class="small muted">Enviamos um e-mail de confirmação: é só tocar no link dele para confirmar e já entrar logado. Sem spam.</p>
      </form>`}`}
    </section>
    <aside class="card auth-card auth-benefits">
      <img class="auth-mascot" src="/lupi-ofertas.png" alt="">
      <h3>Por que criar conta?</h3>
      <ul>
        <li>🏆 Todas as ofertas e o ranking de economia entre mercados</li>
        <li>🦉 Histórico e veredito da Olívia em cada oferta</li>
        <li>🛒 Lista de compras com os menores preços</li>
        <li>🔔 Desejos monitorados com aviso push de queda de preço</li>
        <li>📲 Aplicativo instalável na tela inicial do celular</li>
      </ul>
      <h3>Comunidade ${betaBadge()}</h3>
      <p class="small muted">Mesmo sem conta você já pode sugerir uma funcionalidade, apoiar o projeto ou indicar para um amigo.</p>
      ${communityActionsHTML()}
    </aside>
  </div>`
}
// Selo de apoiador no perfil (só agregados do próprio usuário, via RPC).
async function loadMySupporterBadge() {
  const box = $('#my-supporter-badge')
  if (!box || !sb || !currentUser || box.dataset.loaded) return
  box.dataset.loaded = '1'
  try {
    const { data, error } = await sb.rpc('my_supporter_status')
    if (error || !data?.is_supporter) return
    const n = Number(data.contributions || 0)
    const monthly = Number(data.monthly_amount || 0)
    box.innerHTML = `<span class="supporter-badge gold">${n >= 3 || data.active_subscription ? '💛 Apoiador fiel' : '💛 Apoiador'} do PriceLens.AI</span>
      <small class="muted">${pl(n,'apoio confirmado','apoios confirmados')}${data.active_subscription
        ? ` · assinatura mensal ativa de ${money(monthly)}/mês` : ''} · obrigado!</small>`
  } catch { /* selo é enfeite: silêncio se falhar */ }
}
function authMsg(text, ok = false, target = '#auth-msg') {
  const el = $(target)
  if (el) el.innerHTML = `<div class="notice ${ok ? 'ok' : 'err'}">${esc(text)}</div>`
}

// ---------- render + eventos ----------
const VIEWS = { landing: vLanding, inicio: vInicio, melhores: vMelhores, ofertas: vOfertas, folhetos: vFolhetos,
  mercados: vMercados, lista: vLista, ceia: vCeia, estudio: studioView, novo: vNovo, conta: vConta }
let dashLazyObserver = null
function setupDashLazy() {
  const slot = document.querySelector('[data-dash-lazy]')
  if (!slot || !dashLazyHTML) return
  const fill = () => {
    if (!slot.isConnected || slot.dataset.filled) return
    slot.dataset.filled = '1'
    slot.innerHTML = dashLazyHTML()
    bind(); setupVideoVisibility()
  }
  if (!('IntersectionObserver' in window)) { fill(); return }
  if (dashLazyObserver) dashLazyObserver.disconnect()
  dashLazyObserver = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) { dashLazyObserver.disconnect(); fill() }
  }, { rootMargin: '700px 0px' })
  dashLazyObserver.observe(slot)
  // Quem nao rola tambem recebe os blocos, em idle, sem travar a abertura.
  const idleFill = () => setTimeout(fill, 600)
  if ('requestIdleCallback' in window) requestIdleCallback(idleFill, { timeout: 4000 })
  else setTimeout(fill, 2500)
}
function render() {
  try {
    // Enquanto a sessão está sendo conferida, nunca mostrar a landing (nem
    // outra tela): só a abertura com o mascote. A landing aparece apenas
    // depois de confirmar que não há sessão; logado vai direto ao painel.
    if (supaConfigured && (!authReady || !dataReady) && !bootFromCache) {
      // Não remontar se a abertura já está na tela: remontar reinicia o
      // vídeo do mascote a cada render do boot.
      if (!$('#app .boot-splash')) {
        $('#app').innerHTML = `<div class="boot-splash" role="status" aria-label="Carregando o PriceLens.AI">
          <span class="mascot-frame boot-anim"><img src="/anim/lupi-ampliando-v2.jpg" alt="" decoding="async"></span>
          <b>PriceLens.AI</b>
          <p>Lupi está ampliando os preços na lupa pra você…</p>
          <div class="loading-bar boot-bar" aria-hidden="true"><div></div></div>
        </div>`
        playEagerMascots($('#app'))
      }
      return
    }
    document.body.classList.toggle('readonly', !isAdmin())
    if ((view === 'novo' || view === 'estudio') && authReady && !isAdmin()) view = 'inicio'
    if (isVisitor() && !VISITOR_VIEWS.includes(view)) view = 'inicio'
    if (currentUser && view === 'landing') view = 'inicio'
    trackPageView(view)
    if (view === 'landing' && !currentUser) {
      $('#app').innerHTML = vLanding()
    } else {
      $('#app').innerHTML = `<div class="layout">${sidebar()}<main class="wrap">${header()}${authBanner()}${pwa.inviteHTML({ view, visitor: isVisitor() })}
      ${(VIEWS[view] || vInicio)()}</main></div>${nav()}`
    }
    window.__pricelensBooted = true
    bind()
    setupInfinite()
    setupDashLazy()
    setupVideoVisibility()
    requestAnimationFrame(centerActiveNav)
  } catch (e) {
    // Nunca tela preta: se algo quebrar ao montar a tela, mostra recuperação.
    console.error('render falhou', e)
    const app = document.getElementById('app')
    if (app && !app.querySelector('.boot-fallback')) {
      app.innerHTML = `<main class="wrap"><div class="card empty boot-fallback">
        <img class="empty-mascot" src="/lupi-loading.png" alt="">
        <h2>Ops, algo travou por aqui</h2>
        <p class="muted">Não é você: foi uma falha ao montar a tela. Recarregar costuma resolver; se voltar, limpe o cache do aplicativo.</p>
        <div class="row" style="justify-content:center">
          <button class="btn narrow" onclick="location.reload()">Recarregar</button>
          <button class="btn ghost narrow" id="boot-clear-cache">Limpar cache e recarregar</button>
        </div></div></main>`
      const btn = document.getElementById('boot-clear-cache')
      if (btn) btn.onclick = () => window.__pricelensClearCache?.()
    }
  }
}
// Performance: animação fora da tela pausa (não gasta CPU/bateria nem trava
// a troca de página); volta a tocar ao entrar na tela. Reduced-motion já
// troca vídeo por poster nas funções de mascote.
let videoObserver = null
function setupVideoVisibility() {
  // Fallback limpo: mídia que falha some com a moldura (nunca caixa preta).
  document.querySelectorAll('.mascot-frame video, .mascot-frame img').forEach((m) => {
    if (m.dataset.fallbackBound) return
    m.dataset.fallbackBound = '1'
    m.addEventListener('error', () => m.closest('.mascot-frame')?.remove(), { once: true })
    if (m.tagName === 'VIDEO') setTimeout(() => {
      if (m.readyState === 0 && !m.poster) m.closest('.mascot-frame')?.remove()
    }, 6000)
  })
  if (videoObserver) videoObserver.disconnect()
  const videos = document.querySelectorAll('video.mascot-video')
  if (!videos.length || !('IntersectionObserver' in window)) return
  videoObserver = new IntersectionObserver((entries) => {
    let playing = [...document.querySelectorAll('video.mascot-video')].filter((v) => !v.paused).length
    for (const e of entries) {
      if (e.isIntersecting && playing < 2) { e.target.play?.().catch(() => {}); playing++ }
      else e.target.pause?.()
    }
  }, { threshold: 0.15 })
  videos.forEach((v) => videoObserver.observe(v))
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
  bindCurrencyInputs(document)
  document.querySelectorAll('[data-region-option]').forEach((b) => {
    b.onclick = () => setRegion(b.dataset.regionOption) })
  document.querySelectorAll('[data-region-select]').forEach((sel) => {
    sel.onchange = () => setRegion(sel.value) })
  // Campo de região do cadastro: só registra a escolha (sem remontar a
  // tela e apagar o que a pessoa já digitou); vale ao criar a conta.
  document.querySelectorAll('[data-region-field]').forEach((sel) => {
    sel.onchange = () => {
      if (!isRegionId(sel.value)) return
      currentRegion = sel.value; dataVersion++
      try {
        localStorage.setItem('pricelens-region', currentRegion)
        localStorage.setItem('pricelens-region-pending', currentRegion)
      } catch { /* ok */ }
      document.querySelectorAll('[data-region-select]').forEach((x) => { x.value = currentRegion })
    } })
  document.querySelectorAll('[data-chart-tip]').forEach((el) => {
    const show = () => {
      const panel = el.closest('.chart-card')?.querySelector('.chart-detail')
      if (panel) {
        const parts = String(el.dataset.chartTip || '').split(' · ')
        const head = parts.shift() || ''
        const ci = head.indexOf(': ')
        panel.innerHTML = `<b>${esc(ci > 0 ? head.slice(0, ci) : head)}</b>${ci > 0 ? esc(head.slice(ci + 2)) : ''}` +
          (parts.length ? `<ul>${parts.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '')
      }
      el.closest('.chart-card')?.querySelectorAll('.chart-hit.on').forEach((x) => x.classList.remove('on'))
      el.classList.add('on')
    }
    el.addEventListener('mouseenter', show)
    el.addEventListener('focus', show)
    el.addEventListener('click', show)
  })
  document.querySelectorAll('[data-go]').forEach((b) => {
    b.onclick = (e) => { e.preventDefault(); ui.profileOpen = false; if (b.dataset.authTab) ui.authTab = b.dataset.authTab; go(b.dataset.go) }
    if (b.dataset.go === 'estudio') ['mouseenter', 'focus', 'touchstart'].forEach((ev) =>
      b.addEventListener(ev, () => ensureStudio(), { passive: true }))
  })
  document.querySelectorAll('[data-comparative-top10]').forEach((b) => {
    b.onclick = async () => { const st2 = await ensureStudio(); if (!st2) return; st2.openComparativeTop10(); go('estudio') }
  })
  preloadStudio()
  document.querySelectorAll('[data-visitor-enter]').forEach((b) => {
    b.onclick = () => { try { sessionStorage.setItem('pricelens-visitor', '1') } catch {} go('inicio') } })
  document.querySelectorAll('[data-community]').forEach((b) => {
    b.onclick = (e) => {
      e.preventDefault(); ui.profileOpen = false
      if (b.dataset.community === 'suggest') openSuggestModal()
      else if (b.dataset.community === 'support') { trackEvent('clique_apoiar', { origem: 'botao_apoiar' }); openSupportModal() }
      else if (b.dataset.community === 'share') openShareModal()
    }
  })
  document.querySelectorAll('[data-news-open]').forEach((b) => {
    b.onclick = (e) => { e.preventDefault(); ui.profileOpen = false; news.openAll() }
  })
  const betaDismiss = $('#beta-dismiss')
  if (betaDismiss) betaDismiss.onclick = () => {
    try { localStorage.setItem('pricelens-beta-dismissed', '1') } catch { /* ok */ }
    $('#beta-card')?.remove()
  }
  pwa.bind() // convite de instalação (Dashboard) + aplicativo/avisos (conta)
  if (view === 'conta') { loadMySupporterBadge(); loadMySubscriptionInto($('#my-subscription-account')) }
  if (view === 'conta' && isAdmin()) { bindSuggestionAdmin(); loadSuggestions(); bindReportAdmin(); if (reportsState.status === 'idle') loadReports() }
  if (view === 'estudio' && isAdmin() && studio) studio.bind()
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
      currentUser = null; currentRole = null; S.list = []; S.wishes = []; news.resetSession(); newsUnseen = 0
      go('inicio'); toast('Você saiu. Até logo!')
    }
  })
  // Busca global do topo removida (26/12, Jackson): redirecionava para
  // Ofertas e confundia o foco. Cada tela mantém sua busca interna.
  document.querySelectorAll('[data-add-list]').forEach((b) => { b.onclick = () => { const o = S.offers.find((x) => x.id === b.dataset.addList); trackEvent('clique_oferta', { acao: 'adicionar_lista', produto: o?.product || '', mercado: o ? marketName(o.marketId) : '', preco: o?.price || 0 }); addToList(b.dataset.addList) } })
  document.querySelectorAll('[data-view-offer]').forEach((b) => {
    b.onclick = () => {
      const o = S.offers.find((x) => x.id === b.dataset.viewOffer)
      trackEvent('clique_oferta', { acao: 'ver_folheto', produto: o?.product || '', mercado: o ? marketName(o.marketId) : '', preco: o?.price || 0 })
      if (isVisitor()) { toast('Crie sua conta grátis para ver o folheto inteiro e conferir cada oferta.'); go('conta'); return }
      openFlyerViewer(b.dataset.viewOffer)
    }
  })
  document.querySelectorAll('[data-history-flyer]').forEach((b) => {
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation()
      if (isVisitor()) { toast('Crie sua conta grátis para ver o folheto inteiro.'); go('conta'); return }
      openFlyerViewer(b.dataset.historyFlyer) }
  })
  document.querySelectorAll('[data-history]').forEach((b) => {
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation()
      if (isVisitor()) { toast('Crie sua conta grátis para ver o histórico e o veredito da Olívia.'); go('conta'); return }
      openPriceHistory(b.dataset.history) }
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
    b.onclick = async () => { if (!requireAdmin()) return
      if (!confirm('Excluir esta oferta?')) return
      await ensureArchiveData()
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
      $('#man-price').value = currencyText(o.price); const mop = $('#man-old-price'); if (mop) mop.value = currencyText(o.oldPrice)
      $('#man-market').value = o.marketId
      const mc = $('#man-condition'); if (mc) mc.value = offerCondition(o)
      const ma = $('#man-alert'); if (ma) ma.value = offerAlert(o)
      $('#man-valid').value = o.validUntil || ''
      $('#man-save').textContent = 'Salvar alterações da oferta' }
  })
  // dashboard
  if (view === 'inicio') {
    const later = () => { loadAiInsights(); loadSupportInto($('#support-summary-home')) }
    if ('requestIdleCallback' in window) requestIdleCallback(later, { timeout: 4000 })
    else setTimeout(later, 1500)
  }
  const clear = $('#clear-all')
  if (clear) clear.onclick = () => { if (!requireAdmin()) return
    if (!confirm('Apagar TODOS os dados (mercados, ofertas, folhetos, lista e desejos)?')) return
    S = emptyState(); pendingPages = []; review = null; archiveLoaded = true; historyMeta = null; historySummaryKeys.clear()
    syncPublic(); syncMine(); render(); toast('Base limpa') }
  // melhores
  const bq = $('#best-q'); if (bq) bq.oninput = () => debounceSearch('best-q', () => { ui.bestQ = bq.value; ui.bestLimit = BEST_BATCH })
  const bc = $('#best-cat'); if (bc) bc.onchange = () => { ui.bestCat = bc.value; ui.bestLimit = BEST_BATCH; render() }
  const bs = $('#best-sort'); if (bs) bs.onchange = () => { ui.bestSort = bs.value; ui.bestLimit = BEST_BATCH; render() }
  const bm = $('#best-market'); if (bm) bm.onchange = () => { ui.bestMarket = bm.value; ui.bestLimit = BEST_BATCH; render() }
  const bn = $('#best-count'); if (bn) bn.onchange = () => { ui.bestCount = Number(bn.value); ui.bestLimit = BEST_BATCH; render() }
  // ofertas
  const oq = $('#offers-q'); if (oq) oq.oninput = () => debounceSearch('offers-q', () => { ui.offersQ = oq.value; ui.offersLimit = OFFERS_BATCH })
  const oc = $('#offers-cat'); if (oc) oc.onchange = () => { ui.offersCat = oc.value; ui.offersLimit = OFFERS_BATCH; render() }
  const om = $('#offers-market'); if (om) om.onchange = () => { ui.offersMarket = om.value; ui.offersLimit = OFFERS_BATCH; render() }
  const os = $('#offers-sort'); if (os) os.onchange = () => { ui.offersSort = os.value; ui.offersLimit = OFFERS_BATCH; render() }
  const ov = $('#only-valid'); if (ov) ov.onchange = () => { ui.onlyValid = ov.checked; ui.offersLimit = OFFERS_BATCH; if (!ui.onlyValid) ensureArchiveData(); render() }
  const od = $('#only-discount'); if (od) od.onchange = () => { ui.onlyDiscount = od.checked; ui.offersLimit = OFFERS_BATCH; render() }
  document.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => { ui.offersMode = b.dataset.mode; ui.offersLimit = OFFERS_BATCH; render() } })
  document.querySelectorAll('[data-stat]').forEach((b) => { b.onclick = () => {
    ui.onlyValid = b.dataset.stat !== 'todas' && b.dataset.stat !== 'vencidas'
    if (b.dataset.stat === 'validade') ui.offersSort = 'validade'
    if (!ui.onlyValid) ensureArchiveData()
    if (b.dataset.stat === 'grade') go('melhores'); else render() } })
  // folhetos
  document.querySelectorAll('[data-retry-archive]').forEach((b) => {
    b.onclick = () => { b.disabled = true; b.textContent = 'Carregando…'; ensureArchiveData().then(() => render()) }
  })
  const fq = $('#flyer-q'); if (fq) fq.oninput = () => { ui.flyersLimit = 20; debounceSearch('flyer-q', () => { ui.flyerQ = fq.value }) }
  const fm = $('#flyer-market'); if (fm) fm.onchange = () => { ui.flyerMarket = fm.value; ui.flyersLimit = 20; render() }
  document.querySelectorAll('[data-flyer-details]').forEach((d) => {
    if (d.dataset.bound) return; d.dataset.bound = '1'
    d.addEventListener('toggle', () => {
      if (!d.open) return
      const slot = d.querySelector('[data-flyer-offers-slot]')
      if (!slot || slot.dataset.filled) return
      slot.dataset.filled = '1'
      slot.innerHTML = flyerOffersTableHTML(regionOffers().filter((o) => o.flyerId === d.dataset.flyerDetails))
      bind()
    })
  })
  document.querySelectorAll('[data-del-flyer]').forEach((b) => { b.onclick = async () => {
    if (!requireAdmin()) return
    if (!confirm('Excluir este folheto e as ofertas lidas dele?')) return
    await ensureArchiveData()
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
      toast(`${pl(ok,'recorte refeito','recortes refeitos')}${suspect ? ` · ${pl(suspect,'caixa suspeita','caixas suspeitas')} — confira e, se estiver errada, releia a página` : ''}${noBox ? ` · ${noBox} sem caixa (precisa reler o folheto)` : ''}`,
        { title: '✂️ Re-recorte concluído', duration: 15000 })
    } finally { hideLoading() }
  } })
  document.querySelectorAll('[data-recheck-flyer]').forEach((b) => { b.onclick = async () => {
    if (!requireAdmin()) return
    const f = S.flyers.find((x) => x.id === b.dataset.recheckFlyer)
    if (!f) return
    b.disabled = true; b.textContent = 'Reconferindo...'
    try {
      const lines = await recheckFlyerReport(f)
      const box = document.getElementById('recheck-' + f.id)
      if (box) box.innerHTML = `<div class="notice" style="text-align:left"><b>🔎 Reconferência — ${esc(marketName(f.marketId))}</b> (só leitura, nada foi alterado)<br>` +
        lines.map((l) => esc(l)).join('<br>') + '</div>'
    } finally { b.disabled = false; b.textContent = '🔎 Reconferir leitura' }
  } })
  document.querySelectorAll('[data-flyer-offers]').forEach((b) => { b.onclick = () => {
    const f = S.flyers.find((x) => x.id === b.dataset.flyerOffers)
    go('ofertas', { offersMarket: f?.marketId || '', onlyValid: false }) } })
  const cr = $('#copy-admin-report')
  if (cr) cr.onclick = async () => {
    if (!requireAdmin()) return
    const text = adminReportText()
    try { await navigator.clipboard.writeText(text); toast('Relatório copiado — é só colar onde quiser 📋') }
    catch {
      const ta = document.createElement('textarea')
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'
      document.body.appendChild(ta); ta.select()
      try { document.execCommand('copy'); toast('Relatório copiado — é só colar onde quiser 📋') }
      catch { toast('Não consegui copiar automaticamente neste navegador') }
      ta.remove()
    }
  }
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
    toast(`Verificação concluída: ${pl(fixed,'correção aplicada','correções aplicadas')}`)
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
    syncPublic(); render(); toast(n ? `${pl(n,'endereço','endereços')}/coordenadas preenchidos` : 'Nada novo para preencher')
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
      for (const m of regionMarkets().filter((x) => x.lat && x.lng)) {
        const d = distKm(latitude, longitude, m.lat, m.lng)
        if (d <= 0.3 && !alerted.has(m.id)) {
          alerted.add(m.id)
          const pending = S.list.filter((i) =>
            S.offers.find((o) => o.id === i.offerId)?.marketId === m.id).length
          const msg = `Você está perto do ${m.name}${pending ? ` — ${pl(pending,'item','itens')} da sua lista aqui` : ''}.`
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
  const lq = $('#list-q'); if (lq) lq.oninput = () => debounceSearch('list-q', () => { ui.listQ = lq.value })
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
    const before = listAnalysis()
    for (const x of before.items) x.item.offerId = x.best.id
    syncMine(); render(); toast('Lista otimizada para os menores preços')
    if (before.saving > 0) mascotPeek({ anim: 'lupi-comemorando',
      msg: `🔎 Lupi comemorou: sua lista ficou ${money(before.saving)} mais barata!` }) }
  const cp = $('#copy-list')
  if (cp) cp.onclick = async () => {
    const A = listAnalysis()
    const lines = A.items.map(({ item, best }) =>
      `${item.amount}x ${best.product} ${best.qty}${best.unit} — ${money(best.price * item.amount)} (${marketName(best.marketId)}, ${validityLabel(best)})`)
    const text = `🛒 Lista PriceLens.AI (menor preço de cada item)\n${lines.join('\n')}\nTotal: ${money(A.split)} · economia de ${money(A.saving)} contra os preços atuais da lista, trocando cada item para o mercado mais barato`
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
  document.querySelectorAll('[data-auth-tab-btn]').forEach((b) => {
    b.onclick = () => { ui.authTab = b.dataset.authTabBtn; render() } })
  document.querySelectorAll('[data-auth-mode-btn]').forEach((b) => {
    b.onclick = () => { ui.authMode = b.dataset.authModeBtn; render() } })
  const offerSavePassword = async (id, password, name) => {
    try {
      if (window.PasswordCredential && navigator.credentials?.store) {
        await navigator.credentials.store(new window.PasswordCredential({ id, password, name: name || id }))
      }
    } catch { /* navegador decide; formulario ja sinaliza pro Android */ }
  }
  const gl = $('#google-login')
  if (gl) gl.onclick = async () => {
    if (!googleAuthEnabled) {
      authMsg('O login com Google está indisponível no momento. Use e-mail e senha.')
      return
    }
    try {
      const chosen = $('#google-region')?.value
      if (isRegionId(chosen)) currentRegion = chosen
      try {
        localStorage.setItem('pricelens-region', currentRegion)
        localStorage.setItem('pricelens-region-pending', currentRegion)
      } catch { /* ok */ }
      trackEvent('clique_cadastro_google', { method: 'google' })
      const { error } = await sb.auth.signInWithOAuth({ provider: 'google',
        options: { redirectTo: window.location.origin } })
      if (error) throw error
    } catch (e) {
      console.error(e)
      authMsg(friendlyAuthError(e))
    } }
  const el = $('#email-login')
  const doLogin = async () => {
    const email = $('#auth-email').value.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { authMsg('Informe um e-mail válido.'); $('#auth-email').focus(); return }
    if (!$('#auth-password').value) { authMsg('Informe sua senha.'); $('#auth-password').focus(); return }
    el.disabled = true; el.textContent = 'Entrando…'
    const { error } = await sb.auth.signInWithPassword({
      email, password: $('#auth-password').value })
    el.disabled = false; el.textContent = 'Entrar'
    if (error) authMsg(friendlyAuthError(error))
    else { offerSavePassword(email, $('#auth-password').value); toast('Bem-vindo ao PriceLens.AI!'); go('inicio') } }
  const loginForm = $('#login-form')
  if (loginForm) loginForm.onsubmit = (e) => { e.preventDefault(); doLogin() }
  const es = $('#email-signup')
  const doSignup = async () => {
    const email = $('#signup-email').value.trim()
    const pw = $('#signup-password').value
    const pw2 = $('#signup-password2').value
    const msg = (t, ok) => authMsg(t, ok, '#signup-msg')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg('Informe um e-mail válido.'); return }
    if (pw.length < 8) { msg('A senha precisa ter pelo menos 8 caracteres.'); return }
    if (pw !== pw2) { msg('As senhas não conferem. Confira a confirmação.'); return }
    const fullName = $('#signup-name')?.value.trim() || ''
    const chosenRegion = isRegionId($('#signup-region')?.value) ? $('#signup-region').value : currentRegion
    currentRegion = chosenRegion
    try {
      localStorage.setItem('pricelens-region', chosenRegion)
      localStorage.setItem('pricelens-region-pending', chosenRegion)
    } catch { /* ok */ }
    const { data, error } = await sb.auth.signUp({ email, password: pw,
      options: { emailRedirectTo: window.location.origin,
        data: { ...(fullName ? { full_name: fullName } : {}), region: chosenRegion } } })
    if (error) msg(friendlyAuthError(error))
    else if (!data.session) { trackEvent('sign_up', { method: 'email' }); offerSavePassword(email, pw, fullName); msg('Conta criada! Toque no link do e-mail de confirmação que enviamos para confirmar e já entrar logado.', true) }
    else { trackEvent('sign_up', { method: 'email' }); offerSavePassword(email, pw, fullName); toast('Conta criada! Bem-vindo ao PriceLens.AI.'); go('inicio') } }
  const signupForm = $('#signup-form')
  if (signupForm) signupForm.onsubmit = (e) => { e.preventDefault(); doSignup() }
  const rp = $('#reset-password')
  if (rp) rp.onclick = async () => {
    const email = $('#auth-email').value.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      authMsg('Informe seu e-mail válido acima para recuperar a senha.'); $('#auth-email').focus(); return }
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
      const c = await geocode(addr, $('#mf-city')?.value.trim() || regionLabel($('#mf-region')?.value))
      if (c) { $('#mf-lat').value = c.lat; $('#mf-lng').value = c.lng
        $('#mf-geo-status').textContent = ' Coordenadas encontradas ✔' }
      else $('#mf-geo-status').textContent = ' Endereço não encontrado no mapa.'
    } catch { $('#mf-geo-status').textContent = ' Busca indisponível agora.' }
  }
  saveBtn.onclick = () => {
    if (!requireAdmin()) return
    const name = $('#mf-name').value.trim()
    if (!name) { toast('Informe o nome do mercado'); return }
    const region = isRegionId($('#mf-region')?.value) ? $('#mf-region').value : currentRegion
    const data = { name, address: $('#mf-address').value.trim(),
      phone: $('#mf-phone').value.trim(), whatsapp: $('#mf-whatsapp').value.trim(),
      instagram: $('#mf-instagram').value.trim().replace(/^@/, ''),
      city: $('#mf-city')?.value.trim() || regionLabel(region), region,
      lat: Number($('#mf-lat').value) || null, lng: Number($('#mf-lng').value) || null }
    if (saveBtn.dataset.id) Object.assign(S.markets.find((m) => m.id === saveBtn.dataset.id), data)
    else S.markets.push({ id: uid(), ...data })
    syncPublic(); render(); toast('Mercado salvo')
  }
}
function bindNovo() {
  document.querySelectorAll('[data-queue-review]').forEach((b) => {
    b.onclick = () => { if (requireAdmin()) openQueueReview(b.dataset.queueReview) }
  })
  // Checkbox da fila atualiza só o botão do lote no DOM: render completo
  // da tela de folhetos a cada clique era o travamento relatado (22/12).
  const paintQueueBatch = () => {
    const n = queueState.items.filter((q) => queueSelected.has(q.id)).length
    const btn = document.getElementById('queue-publish-batch')
    if (btn) { btn.disabled = !n; btn.textContent = `Subir selecionados para o site em lote (${n})` }
    const all = document.getElementById('queue-check-all')
    if (all) all.checked = queueState.items.length > 0 && queueState.items.every((q) => queueSelected.has(q.id))
  }
  document.querySelectorAll('[data-queue-check]').forEach((c) => {
    c.onchange = () => { c.checked ? queueSelected.add(c.dataset.queueCheck) : queueSelected.delete(c.dataset.queueCheck); paintQueueBatch() }
  })
  const qAll = $('#queue-check-all')
  if (qAll) qAll.onchange = () => {
    queueSelected = qAll.checked ? new Set(queueState.items.map((q) => q.id)) : new Set()
    document.querySelectorAll('[data-queue-check]').forEach((c) => { c.checked = qAll.checked })
    paintQueueBatch()
  }
  const qBatch = $('#queue-publish-batch')
  if (qBatch) qBatch.onclick = () => publishQueueBatch([...queueSelected])
  document.querySelectorAll('[data-queue-discard]').forEach((b) => {
    b.onclick = async () => {
      if (!requireAdmin() || !sb) return
      const { error } = await sb.from('flyer_review_queue')
        .update({ status: 'discarded', reviewed_at: new Date().toISOString() })
        .eq('id', b.dataset.queueDiscard)
      if (error) { toast('Não consegui descartar agora'); return }
      queueState.items = queueState.items.filter((x) => x.id !== b.dataset.queueDiscard)
      queueState.newCount = queueState.items.length
      toast('Folheto descartado da fila. Nada subiu para o site.')
      render()
    }
  })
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
  if (cp) cp.onclick = () => { pendingPages = []; review = null; pendingHashDup = null; render() }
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
    const price = parseCurrency($('#man-price').value)
    const marketId = $('#man-market').value
    if (!product || !price || !marketId) { toast('Preencha produto, preço e mercado'); return }
    const data = { ...normalizeOffer({ product, brand: $('#man-brand').value.trim(),
      qty: Number($('#man-qty').value) || 1, unit: $('#man-unit').value, price,
      condition: $('#man-condition')?.value.trim() || '', alert: $('#man-alert')?.value.trim() || '',
      oldPrice: parseCurrency($('#man-old-price')?.value) || null }),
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
    showLoading('Conferindo duplicidades...')
    try { await orig(); await syncPublic() } finally { hideLoading() }
  } }
}

;(async () => {
  try {
    // Deep link das notificações push (/?view=lista, /?view=folhetos).
    const wanted = new URLSearchParams(location.search).get('view')
    if (wanted && VIEWS[wanted]) view = wanted
    else { try { if (sessionStorage.getItem('pricelens-visitor')) view = 'inicio' } catch {} }
    pwa.registerSW()
    await load()
    // F5 com cache local: primeira tela util imediata (dados publicos do
    // ultimo acesso); sessao/perfil/dados frescos entram atras e a tela
    // se atualiza. Splash so sem cache (primeiro acesso).
    const hadSession = (() => { try { return Object.keys(localStorage).some((k) => k.includes('-auth-token')) } catch { return false } })()
    if (S.offers.length && hadSession) { bootFromCache = true; if (view === 'landing') view = 'inicio' }
    render()
    await initSupabase()
    // Push/notificações não seguram a abertura nem o diálogo de Novidades:
    // atualiza em segundo plano e só redesenha se ninguém estiver digitando.
    pwa.refresh().then(() => {
      const tag = document.activeElement?.tagName
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT'
        && !document.querySelector('.news-overlay, .history-modal')) render()
    }).catch(() => {})
    // Volta do checkout da assinatura no Mercado Pago (?apoio=assinatura):
    // abre o apoio já reconciliando o status com o Mercado Pago.
    if (new URLSearchParams(location.search).get('apoio') === 'assinatura') {
      history.replaceState(null, '', location.pathname)
      openSupportModal()
      setTimeout(() => loadMySubscriptionInto(
        document.querySelector('#my-subscription'), { refresh: true }), 600)
      toast('Voltou do Mercado Pago: conferindo sua assinatura…')
    }
    news.checkOnLogin(); refreshNewsDot()
  } catch (e) {
    console.error('boot falhou', e)
    if (!window.__pricelensBooted) render()
  }
})()
