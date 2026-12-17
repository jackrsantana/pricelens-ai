<script setup>
import { computed, ref } from 'vue'
import { groups, money, marketName, unitPrice, addToList, normalize } from '../store.js'

const search = ref('')
const gs = computed(() =>
  groups().filter((g) => normalize(g.product).includes(normalize(search.value))),
)
</script>

<template>
  <h2>Melhores ofertas</h2>
  <p class="muted">Comparação por produto + quantidade/unidade, independentemente da marca.</p>
  <input v-model="search" placeholder="Buscar produto..." style="margin-bottom: 1rem" />
  <div class="grid cols">
    <article v-for="g in gs" :key="g.key" class="card">
      <div class="row spread">
        <strong>{{ g.product }}</strong>
        <span v-if="g.saving > 0" class="badge">-{{ g.savingPct.toFixed(0) }}%</span>
      </div>
      <div class="muted">{{ g.qty }}{{ g.unit }}<span v-if="g.best.brand"> · {{ g.best.brand }}</span></div>
      <div class="price" style="font-size: 1.6rem">{{ money(g.best.price) }}</div>
      <div>{{ marketName(g.best.marketId) }}</div>
      <small class="muted">{{ money(unitPrice(g.best)) }} por {{ g.unit }}</small>
      <details v-if="g.offers.length > 1" style="margin-top: .6rem">
        <summary>Comparar {{ g.offers.length }} ofertas</summary>
        <table>
          <tbody>
            <tr v-for="o in g.offers" :key="o.id">
              <td>{{ marketName(o.marketId) }}<br /><small class="muted">{{ o.brand }}</small></td>
              <td class="price">{{ money(o.price) }}</td>
            </tr>
          </tbody>
        </table>
      </details>
      <button class="btn small" style="margin-top: .7rem" @click="addToList(g.best)">Adicionar à lista</button>
    </article>
  </div>
  <p v-if="!gs.length" class="muted">Nenhum produto encontrado.</p>
</template>
