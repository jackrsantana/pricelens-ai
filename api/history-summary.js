// Resumo do historico de precos (Fase 2 de performance, 23/12/2026).
// O celular nao baixa mais os ~3,8 mil registros de price_history na
// abertura: este endpoint le a tabela no servidor (paginas em paralelo),
// aplica a MESMA deduplicacao/reparo de datas do client e devolve so
// (a) os registros dos produtos vigentes pedidos (chaves de comparacao)
// e (b) agregados da base inteira da regiao (total, produtos
// acompanhados, registros por mes e desconto anunciado por dia).
// Somente leitura de dados publicos; nenhuma escrita, nenhum dado pessoal.
import { comparisonKey } from '../src/normalize.js'

const COLUMNS = 'id,offer_id,product,brand,qty,unit,market_id,price,old_price,valid_from,valid_until,flyer_id,recorded_at'
let cache = { at: 0, key: '', payload: null }
const CACHE_MS = 5 * 60 * 1000

const dateOnly = (v) => {
  const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : ''
}
const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
function unFutureDate(iso) {
  let d = dateOnly(iso); if (!d) return iso || ''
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
const bumpYear = (iso) => {
  const d = dateOnly(iso); if (!d) return iso || ''
  const [y, m, dd] = d.split('-'); return `${Number(y) + 1}-${m}-${dd}`
}
const isShiftedDec2025 = (createdAt, validUntil) =>
  dateOnly(createdAt) === '2025-12-22' && String(validUntil || '').startsWith('2025-12-')
const medianOf = (vals) => {
  if (!vals.length) return 0
  const v = [...vals].sort((a, b) => a - b), mid = v.length >> 1
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2
}

async function fetchPage(base, headers, marketFilter, from) {
  const url = `${base}/rest/v1/price_history?select=${COLUMNS}${marketFilter}` +
    `&order=recorded_at.asc&offset=${from}&limit=1000`
  const r = await fetch(url, {
    headers: { ...headers, Prefer: 'count=exact' },
    signal: AbortSignal.timeout(8000),
  })
  if (!r.ok) throw new Error(`price_history ${r.status}`)
  const total = Number((r.headers.get('content-range') || '').split('/')[1]) || 0
  return { rows: await r.json(), total }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' })
  const candidates = [process.env.SUPABASE_URL, process.env.VITE_SUPABASE_URL]
    .map((v) => String(v || '').trim().replace(/\/$/, ''))
  const supaUrl = candidates.find((v) => /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(v)) || ''
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''
  if (!supaUrl || !key) return res.status(501).json({ error: 'Resumo indisponível.', code: 'not_configured' })

  const marketIds = Array.isArray(req.body?.marketIds)
    ? req.body.marketIds.filter((v) => typeof v === 'string' && v.length <= 80).slice(0, 200) : []
  const keys = new Set(Array.isArray(req.body?.keys)
    ? req.body.keys.filter((v) => typeof v === 'string' && v.length <= 160).slice(0, 2000) : [])
  const since = /^\d{4}-01-01$/.test(req.body?.since || '') ? req.body.since : ''
  const cacheKey = `${marketIds.slice().sort().join(',')}|${[...keys].sort().join(',')}|${since}`
  if (cache.payload && cache.key === cacheKey && Date.now() - cache.at < CACHE_MS) {
    return res.status(200).json(cache.payload)
  }

  const headers = { apikey: key, Authorization: `Bearer ${key}` }
  const marketFilter = marketIds.length
    ? `&market_id=in.(${marketIds.map((id) => `"${id.replace(/"/g, '')}"`).join(',')})` : ''
  try {
    const first = await fetchPage(supaUrl, headers, marketFilter, 0)
    const offsets = []
    for (let from = 1000; from < first.total; from += 1000) offsets.push(from)
    const rest = await Promise.all(offsets.map((from) => fetchPage(supaUrl, headers, marketFilter, from)))
    const raw = [first, ...rest].flatMap((p) => p.rows)

    // Mesma deduplicacao/reparo do client (historyRecords em src/main.js).
    const seen = new Set()
    const rows = []
    for (const r of raw) {
      const shifted = isShiftedDec2025(r.recorded_at, r.valid_until)
      const h = {
        id: r.id, offerId: r.offer_id || '', product: r.product, brand: r.brand || '',
        qty: Number(r.qty), unit: r.unit, marketId: r.market_id || '',
        price: Number(r.price), oldPrice: r.old_price ? Number(r.old_price) : null,
        validFrom: shifted ? bumpYear(r.valid_from) : unFutureDate(r.valid_from),
        validUntil: shifted ? bumpYear(r.valid_until) : (r.valid_until || ''),
        flyerId: r.flyer_id || '',
        recordedAt: shifted ? '2026-12-22T12:00:00.000Z' : unFutureDateTime(r.recorded_at),
      }
      const dk = `${h.offerId || ''}|${h.price}|${dateOnly(h.recordedAt)}|${h.marketId || ''}`
      if (seen.has(dk)) continue
      seen.add(dk)
      h.key = comparisonKey(h)
      rows.push(h)
    }
    rows.sort((a, b) => String(a.recordedAt).localeCompare(String(b.recordedAt)))

    const months = {}
    const tracked = new Set()
    const byDay = {}
    for (const h of rows) {
      tracked.add(h.key)
      const d = dateOnly(h.recordedAt); if (!d) continue
      const mk = d.slice(0, 7)
      const e = months[mk] || (months[mk] = { n: 0, markets: new Set(), products: new Set() })
      e.n++; e.markets.add(h.marketId); e.products.add(h.key)
      if (h.oldPrice > h.price) (byDay[d] = byDay[d] || []).push(h)
    }
    const monthData = Object.entries(months).sort().slice(-8).map(([m, e]) => ({
      month: m, n: e.n, markets: e.markets.size, products: e.products.size,
    }))
    const discountTrend = Object.entries(byDay).sort().slice(-14).map(([d, recs]) => {
      const vals = recs.map((h) => ((h.oldPrice - h.price) / h.oldPrice) * 100)
      const top = recs.reduce((a, h) =>
        ((h.oldPrice - h.price) / h.oldPrice) > ((a.oldPrice - a.price) / a.oldPrice) ? h : a)
      return {
        date: d, avg: vals.reduce((a, b) => a + b, 0) / vals.length,
        median: medianOf(vals), n: recs.length,
        markets: new Set(recs.map((h) => h.marketId)).size,
        top: { product: top.product, marketId: top.marketId, price: top.price, oldPrice: top.oldPrice },
      }
    })

    const payload = {
      // Com since (tela de historico do produto): serie completa da chave
      // na janela ano anterior + atual; meta continua da base inteira.
      records: rows.filter((h) => keys.has(h.key) && (!since || dateOnly(h.recordedAt) >= since)),
      meta: { total: rows.length, tracked: tracked.size, monthData, discountTrend },
    }
    cache = { at: Date.now(), key: cacheKey, payload }
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300')
    return res.status(200).json(payload)
  } catch (e) {
    console.error('history summary error', e?.message || e)
    return res.status(502).json({ error: 'Não consegui resumir o histórico agora.' })
  }
}
