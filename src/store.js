import { reactive, watch } from 'vue'

const KEY = 'comparativo-ofertas-v1'
const uid = () => Math.random().toString(36).slice(2, 10)

// Dados de EXEMPLO, totalmente fictícios, só para demonstrar o app.
function seed() {
  return {
    markets: [
      { id: 'm-a', name: 'Mercado A (exemplo)', address: 'Endereço fictício' },
      { id: 'm-b', name: 'Mercado B (exemplo)', address: 'Endereço fictício' },
      { id: 'm-c', name: 'Mercado C (exemplo)', address: 'Endereço fictício' },
    ],
    offers: [
      { id: uid(), product: 'Arroz tipo 1', brand: 'Marca X', qty: 5, unit: 'kg', price: 24.9, marketId: 'm-a', validUntil: '' },
      { id: uid(), product: 'Arroz tipo 1', brand: 'Marca Y', qty: 5, unit: 'kg', price: 21.5, marketId: 'm-b', validUntil: '' },
      { id: uid(), product: 'Arroz tipo 1', brand: 'Marca Z', qty: 5, unit: 'kg', price: 27.9, marketId: 'm-c', validUntil: '' },
      { id: uid(), product: 'Feijão carioca', brand: 'Marca X', qty: 1, unit: 'kg', price: 7.49, marketId: 'm-a', validUntil: '' },
      { id: uid(), product: 'Feijão carioca', brand: 'Marca Y', qty: 1, unit: 'kg', price: 8.99, marketId: 'm-b', validUntil: '' },
      { id: uid(), product: 'Leite integral', brand: 'Marca X', qty: 1, unit: 'L', price: 4.79, marketId: 'm-a', validUntil: '' },
      { id: uid(), product: 'Leite integral', brand: 'Marca Y', qty: 1, unit: 'L', price: 4.29, marketId: 'm-c', validUntil: '' },
      { id: uid(), product: 'Café torrado e moído', brand: 'Marca X', qty: 500, unit: 'g', price: 16.9, marketId: 'm-b', validUntil: '' },
      { id: uid(), product: 'Café torrado e moído', brand: 'Marca Y', qty: 500, unit: 'g', price: 19.9, marketId: 'm-a', validUntil: '' },
      { id: uid(), product: 'Banana nanica', brand: '', qty: 1, unit: 'kg', price: 3.99, marketId: 'm-c', validUntil: '' },
      { id: uid(), product: 'Banana nanica', brand: '', qty: 1, unit: 'kg', price: 4.99, marketId: 'm-a', validUntil: '' },
    ],
    flyers: [],
    list: [],
    wishes: [{ id: uid(), term: 'café' }],
  }
}

function load() {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw)
  } catch { /* ignora e usa o exemplo */ }
  return seed()
}

export const state = reactive(load())

watch(state, () => {
  try { localStorage.setItem(KEY, JSON.stringify(state)) } catch { /* armazenamento cheio/indisponível */ }
}, { deep: true })

export function resetExample() {
  Object.assign(state, seed())
}

export const money = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export const normalize = (s) =>
  String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()

// Critério de comparação: produto + quantidade/unidade, independentemente da marca.
export const groupKey = (o) => `${normalize(o.product)}|${o.qty}|${normalize(o.unit)}`
export const unitPrice = (o) => (o.qty ? o.price / o.qty : o.price)
export const marketName = (id) => state.markets.find((m) => m.id === id)?.name || 'Mercado removido'

export function groups() {
  const map = new Map()
  for (const o of state.offers) {
    const k = groupKey(o)
    if (!map.has(k)) map.set(k, [])
    map.get(k).push(o)
  }
  return [...map.entries()].map(([key, offers]) => {
    const sorted = [...offers].sort((a, b) => a.price - b.price)
    const best = sorted[0]
    const worst = sorted[sorted.length - 1]
    return {
      key,
      product: best.product,
      qty: best.qty,
      unit: best.unit,
      offers: sorted,
      best,
      worst,
      saving: worst.price - best.price,
      savingPct: worst.price ? ((worst.price - best.price) / worst.price) * 100 : 0,
    }
  }).sort((a, b) => b.savingPct - a.savingPct)
}

export function addMarket(data) {
  state.markets.push({ id: uid(), ...data })
}
export function removeMarket(id) {
  state.markets = state.markets.filter((m) => m.id !== id)
  state.offers = state.offers.filter((o) => o.marketId !== id)
  state.flyers = state.flyers.filter((f) => f.marketId !== id)
}
export function addOffer(data) {
  state.offers.push({ id: uid(), ...data })
}
export function removeOffer(id) {
  state.offers = state.offers.filter((o) => o.id !== id)
  state.list = state.list.filter((i) => i.offerId !== id)
}
export function addFlyer(data) {
  state.flyers.unshift({ id: uid(), ...data })
}
export function removeFlyer(id) {
  state.flyers = state.flyers.filter((f) => f.id !== id)
}
export function addToList(offer, amount = 1) {
  const found = state.list.find((i) => i.offerId === offer.id)
  if (found) found.amount += amount
  else state.list.push({ id: uid(), offerId: offer.id, amount })
}
export function wishMatches(wish) {
  const term = normalize(wish.term)
  return state.offers.filter((o) => normalize(o.product).includes(term))
}
