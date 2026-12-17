<script setup>
import { ref } from 'vue'
import { state, addFlyer, removeFlyer, marketName } from '../store.js'

const title = ref('')
const marketId = ref('')
const validUntil = ref('')
const image = ref('')

function onFile(e) {
  const file = e.target.files?.[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => { image.value = String(reader.result) }
  reader.readAsDataURL(file)
}
function save() {
  if (!title.value.trim() || !marketId.value) return
  addFlyer({ title: title.value.trim(), marketId: marketId.value, validUntil: validUntil.value, image: image.value })
  title.value = ''; validUntil.value = ''; image.value = ''
}
</script>

<template>
  <h2>Folhetos</h2>
  <p class="muted">
    Anexe a imagem do folheto como referência visual e cadastre as ofertas manualmente na aba Cadastro.
    A leitura automática por IA é um próximo passo (ver README).
  </p>
  <form class="card grid" style="grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); margin-bottom: 1rem" @submit.prevent="save">
    <label>Título<input v-model="title" required placeholder="Ex.: Ofertas da semana" /></label>
    <label>Mercado
      <select v-model="marketId" required>
        <option value="" disabled>Selecione</option>
        <option v-for="m in state.markets" :key="m.id" :value="m.id">{{ m.name }}</option>
      </select>
    </label>
    <label>Válido até<input v-model="validUntil" type="date" /></label>
    <label>Imagem do folheto<input type="file" accept="image/*" @change="onFile" /></label>
    <div class="row"><button class="btn" type="submit">Salvar folheto</button></div>
    <img v-if="image" :src="image" alt="Prévia do folheto" style="max-width: 220px; border-radius: 10px" />
  </form>

  <div class="grid cols">
    <article v-for="f in state.flyers" :key="f.id" class="card">
      <img v-if="f.image" :src="f.image" :alt="f.title" style="width: 100%; border-radius: 10px" />
      <h3>{{ f.title }}</h3>
      <div class="muted">{{ marketName(f.marketId) }}<span v-if="f.validUntil"> · até {{ f.validUntil }}</span></div>
      <button class="btn small danger" style="margin-top: .6rem" @click="removeFlyer(f.id)">Excluir</button>
    </article>
  </div>
  <p v-if="!state.flyers.length" class="muted">Nenhum folheto anexado ainda.</p>
</template>
