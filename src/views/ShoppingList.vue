<script setup>
import { computed } from 'vue'
import { state, money, marketName, groupKey } from '../store.js'

const rows = computed(() =>
  state.list.map((item) => {
    const offer = state.offers.find((o) => o.id === item.offerId)
    if (!offer) return null
    const alternatives = state.offers
      .filter((o) => groupKey(o) === groupKey(offer))
      .sort((a, b) => a.price - b.price)
    const cheapest = alternatives[0]
    return { item, offer, cheapest, saving: (offer.price - cheapest.price) * item.amount }
  }).filter(Boolean),
)
const splitTotal = computed(() => rows.value.reduce((s, r) => s + r.cheapest.price * r.item.amount, 0))
const currentTotal = computed(() => rows.value.reduce((s, r) => s + r.offer.price * r.item.amount, 0))

// Estratégia mercado único: menor total comprando tudo num mercado só
// (itens sem oferta naquele mercado entram pelo preço atual).
const singleMarket = computed(() => {
  let best = null
  for (const m of state.markets) {
    let total = 0
    let covered = 0
    for (const r of rows.value) {
      const alt = state.offers.find(
        (o) => groupKey(o) === groupKey(r.offer) && o.marketId === m.id,
      )
      if (alt) { total += alt.price * r.item.amount; covered++ }
      else total += r.offer.price * r.item.amount
    }
    if (!best || total < best.total) best = { market: m, total, covered }
  }
  return best
})

function swap(row) {
  row.item.offerId = row.cheapest.id
}
function remove(id) {
  state.list = state.list.filter((i) => i.id !== id)
}
function copyList() {
  const text = rows.value
    .map((r) => `${r.item.amount}x ${r.offer.product} ${r.offer.qty}${r.offer.unit} - ${money(r.offer.price)} (${marketName(r.offer.marketId)})`)
    .join('\n')
  navigator.clipboard?.writeText(text)
}
</script>

<template>
  <h2>Lista de compras</h2>
  <p v-if="!rows.length" class="muted">Lista vazia. Adicione itens em Melhores ofertas ou Ofertas.</p>
  <template v-else>
    <div class="grid cols" style="margin-bottom: 1rem">
      <div class="card"><div class="muted">Total atual</div><h3>{{ money(currentTotal) }}</h3></div>
      <div class="card">
        <div class="muted">Dividindo entre mercados (mais barato de cada)</div>
        <h3 style="color: var(--yellow)">{{ money(splitTotal) }}</h3>
        <small class="muted">economia de {{ money(currentTotal - splitTotal) }}</small>
      </div>
      <div class="card" v-if="singleMarket">
        <div class="muted">Mercado único mais barato</div>
        <h3>{{ money(singleMarket.total) }}</h3>
        <small class="muted">{{ singleMarket.market.name }} · cobre {{ singleMarket.covered }}/{{ rows.length }} itens</small>
      </div>
    </div>

    <div class="grid">
      <article v-for="r in rows" :key="r.item.id" class="card">
        <div class="row spread">
          <strong>{{ r.offer.product }}</strong>
          <span class="price">{{ money(r.offer.price * r.item.amount) }}</span>
        </div>
        <div class="muted">
          {{ r.offer.qty }}{{ r.offer.unit }} · {{ marketName(r.offer.marketId) }} · {{ money(r.offer.price) }} cada
        </div>
        <div class="row" style="margin-top: .6rem">
          <button class="btn small ghost" @click="r.item.amount = Math.max(1, r.item.amount - 1)">-</button>
          <span>{{ r.item.amount }}</span>
          <button class="btn small ghost" @click="r.item.amount++">+</button>
          <button class="btn small danger" @click="remove(r.item.id)">Remover</button>
        </div>
        <div v-if="r.saving > 0" class="row" style="margin-top: .6rem">
          <span class="badge">Mais barato no {{ marketName(r.cheapest.marketId) }}: {{ money(r.cheapest.price) }}</span>
          <span class="muted">economia {{ money(r.saving) }}</span>
          <button class="btn small" @click="swap(r)">Trocar para a mais barata</button>
        </div>
      </article>
    </div>
    <button class="btn ghost" style="margin-top: 1rem" @click="copyList">Copiar lista em texto</button>
  </template>
</template>
