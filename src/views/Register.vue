<script setup>
import { ref } from 'vue'
import { state, addOffer } from '../store.js'

const form = ref({ product: '', brand: '', qty: 1, unit: 'kg', price: '', marketId: '', validUntil: '' })
const saved = ref(false)
function save() {
  if (!form.value.product.trim() || !form.value.marketId || !(Number(form.value.price) > 0)) return
  addOffer({
    product: form.value.product.trim(),
    brand: form.value.brand.trim(),
    qty: Number(form.value.qty) || 1,
    unit: form.value.unit,
    price: Number(form.value.price),
    marketId: form.value.marketId,
    validUntil: form.value.validUntil,
  })
  form.value = { product: '', brand: '', qty: 1, unit: 'kg', price: '', marketId: form.value.marketId, validUntil: '' }
  saved.value = true
  setTimeout(() => { saved.value = false }, 2500)
}
</script>

<template>
  <h2>Cadastro de oferta</h2>
  <p class="muted">Cadastre manualmente a partir do folheto. A comparação ignora a marca: vale produto + quantidade/unidade.</p>
  <form class="card grid" style="grid-template-columns: repeat(auto-fit, minmax(200px, 1fr))" @submit.prevent="save">
    <label>Produto<input v-model="form.product" required placeholder="Ex.: Arroz tipo 1" /></label>
    <label>Marca (opcional)<input v-model="form.brand" placeholder="Ex.: Marca X" /></label>
    <label>Quantidade<input v-model="form.qty" type="number" min="0.01" step="any" required /></label>
    <label>Unidade
      <select v-model="form.unit">
        <option>kg</option><option>g</option><option>L</option><option>ml</option><option>un</option><option>pacote</option>
      </select>
    </label>
    <label>Preço (R$)<input v-model="form.price" type="number" min="0.01" step="0.01" required placeholder="0,00" /></label>
    <label>Mercado
      <select v-model="form.marketId" required>
        <option value="" disabled>Selecione</option>
        <option v-for="m in state.markets" :key="m.id" :value="m.id">{{ m.name }}</option>
      </select>
    </label>
    <label>Válido até (opcional)<input v-model="form.validUntil" type="date" /></label>
    <div class="row">
      <button class="btn" type="submit">Salvar oferta</button>
      <span v-if="saved" class="badge yellow">Oferta salva</span>
    </div>
  </form>
</template>
