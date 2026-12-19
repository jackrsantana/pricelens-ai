<script setup>
import { computed, ref } from 'vue'
import { state, money, marketName, unitPrice, removeOffer, addToList, normalize } from '../store.js'

const search = ref('')
const marketId = ref('')
const offers = computed(() =>
  state.offers
    .filter((o) => normalize(o.product).includes(normalize(search.value)))
    .filter((o) => !marketId.value || o.marketId === marketId.value)
    .sort((a, b) => a.price - b.price),
)
</script>

<template>
  <h2>Ofertas</h2>
  <div class="row" style="margin-bottom: 1rem">
    <input v-model="search" placeholder="Buscar produto..." style="flex: 2" />
    <select v-model="marketId" style="flex: 1">
      <option value="">Todos os mercados</option>
      <option v-for="m in state.markets" :key="m.id" :value="m.id">{{ m.name }}</option>
    </select>
  </div>
  <div class="card" style="overflow-x: auto">
    <table>
      <thead>
        <tr><th>Produto</th><th>Marca</th><th>Qtd.</th><th>Preço</th><th class="hide-mobile">Por unidade</th><th>Mercado</th><th></th></tr>
      </thead>
      <tbody>
        <tr v-for="o in offers" :key="o.id">
          <td>{{ o.product }}</td>
          <td class="muted">{{ o.brand || '-' }}</td>
          <td>{{ o.qty }}{{ o.unit }}</td>
          <td class="price">{{ money(o.price) }}</td>
          <td class="hide-mobile muted">{{ money(unitPrice(o)) }}/{{ o.unit }}</td>
          <td>{{ marketName(o.marketId) }}</td>
          <td>
            <div class="row">
              <button class="btn small ghost" @click="addToList(o)">+ Lista</button>
              <button class="btn small danger" @click="removeOffer(o.id)">Excluir</button>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
    <p v-if="!offers.length" class="muted">Nenhuma oferta encontrada.</p>
  </div>
</template>
