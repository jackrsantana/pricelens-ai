<script setup>
import { computed } from 'vue'
import { state, groups, money, marketName, addToList } from '../store.js'

const emit = defineEmits(['go'])
const gs = computed(() => groups())
const potential = computed(() => gs.value.reduce((s, g) => s + g.saving, 0))
const top = computed(() => gs.value.slice(0, 5))
const maxSaving = computed(() => Math.max(1, ...gs.value.map((g) => g.saving)))
const perMarket = computed(() =>
  state.markets.map((m) => ({
    name: m.name,
    count: state.offers.filter((o) => o.marketId === m.id).length,
    wins: gs.value.filter((g) => g.best.marketId === m.id).length,
  })),
)
</script>

<template>
  <h2>Dashboard</h2>
  <p class="muted">Dados de exemplo fictícios. Cadastre mercados e ofertas reais na aba Cadastro.</p>
  <div class="grid cols">
    <div class="card"><div class="muted">Ofertas cadastradas</div><h3>{{ state.offers.length }}</h3></div>
    <div class="card"><div class="muted">Mercados</div><h3>{{ state.markets.length }}</h3></div>
    <div class="card"><div class="muted">Produtos comparados</div><h3>{{ gs.length }}</h3></div>
    <div class="card">
      <div class="muted">Economia potencial (melhor x pior preço)</div>
      <h3 style="color: var(--yellow)">{{ money(potential) }}</h3>
    </div>
  </div>

  <div class="grid" style="grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); margin-top: 1rem">
    <section class="card">
      <h3>Maiores economias por produto</h3>
      <div v-for="g in top" :key="g.key" style="margin-bottom: .8rem">
        <div class="row spread">
          <span>{{ g.product }} {{ g.qty }}{{ g.unit }}</span>
          <span class="badge yellow">economia {{ money(g.saving) }}</span>
        </div>
        <div class="bar-track"><div class="bar-fill" :style="{ width: (g.saving / maxSaving) * 100 + '%' }" /></div>
        <small class="muted">melhor: {{ marketName(g.best.marketId) }} · <span class="price">{{ money(g.best.price) }}</span></small>
      </div>
      <p v-if="!top.length" class="muted">Nenhuma oferta ainda.</p>
    </section>

    <section class="card">
      <h3>Mercados: ofertas e vitórias</h3>
      <table>
        <thead><tr><th>Mercado</th><th>Ofertas</th><th>Mais barato em</th></tr></thead>
        <tbody>
          <tr v-for="m in perMarket" :key="m.name">
            <td>{{ m.name }}</td><td>{{ m.count }}</td><td>{{ m.wins }} produto(s)</td>
          </tr>
        </tbody>
      </table>
      <div class="row" style="margin-top: 1rem">
        <button class="btn" @click="emit('go', 'melhores')">Ver melhores ofertas</button>
        <button class="btn ghost" @click="emit('go', 'cadastro')">Cadastrar oferta</button>
      </div>
    </section>
  </div>

  <section class="card" style="margin-top: 1rem">
    <h3>Top ofertas para a lista</h3>
    <div class="grid cols">
      <div v-for="g in top" :key="g.key" class="card" style="background: var(--panel-2)">
        <strong>{{ g.product }}</strong> <span class="muted">{{ g.qty }}{{ g.unit }}</span>
        <div class="price" style="font-size: 1.3rem">{{ money(g.best.price) }}</div>
        <div class="muted">{{ marketName(g.best.marketId) }}</div>
        <button class="btn small" style="margin-top: .5rem" @click="addToList(g.best)">Adicionar à lista</button>
      </div>
    </div>
  </section>
</template>
