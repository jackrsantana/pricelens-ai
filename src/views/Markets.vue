<script setup>
import { ref } from 'vue'
import { state, addMarket, removeMarket } from '../store.js'

const name = ref('')
const address = ref('')
function save() {
  if (!name.value.trim()) return
  addMarket({ name: name.value.trim(), address: address.value.trim() })
  name.value = ''; address.value = ''
}
const offerCount = (id) => state.offers.filter((o) => o.marketId === id).length
</script>

<template>
  <h2>Mercados</h2>
  <form class="card grid" style="grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); margin-bottom: 1rem" @submit.prevent="save">
    <label>Nome<input v-model="name" required placeholder="Nome do mercado" /></label>
    <label>Endereço (opcional)<input v-model="address" placeholder="Rua, número, bairro" /></label>
    <div class="row"><button class="btn" type="submit">Adicionar mercado</button></div>
  </form>
  <div class="grid cols">
    <article v-for="m in state.markets" :key="m.id" class="card">
      <h3>{{ m.name }}</h3>
      <div class="muted">{{ m.address || 'Sem endereço' }}</div>
      <div style="margin: .5rem 0"><span class="badge yellow">{{ offerCount(m.id) }} oferta(s)</span></div>
      <button class="btn small danger" @click="removeMarket(m.id)">Excluir mercado e suas ofertas</button>
    </article>
  </div>
</template>
