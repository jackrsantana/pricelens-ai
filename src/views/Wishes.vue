<script setup>
import { ref } from 'vue'
import { state, money, marketName, wishMatches, addToList } from '../store.js'

const term = ref('')
function add() {
  if (!term.value.trim()) return
  state.wishes.push({ id: Math.random().toString(36).slice(2, 10), term: term.value.trim() })
  term.value = ''
}
function remove(id) {
  state.wishes = state.wishes.filter((w) => w.id !== id)
}
const bestMatch = (w) => wishMatches(w).sort((a, b) => a.price - b.price)[0]
</script>

<template>
  <h2>Lista de desejos</h2>
  <p class="muted">Quando uma oferta cadastrada combina com um desejo, o alerta aparece aqui.</p>
  <form class="row" style="margin-bottom: 1rem" @submit.prevent="add">
    <input v-model="term" placeholder="Ex.: café, azeite, frango..." style="flex: 1" />
    <button class="btn" type="submit">Adicionar desejo</button>
  </form>
  <div class="grid cols">
    <article v-for="w in state.wishes" :key="w.id" class="card">
      <div class="row spread"><strong>{{ w.term }}</strong>
        <button class="btn small danger" @click="remove(w.id)">Remover</button>
      </div>
      <template v-if="bestMatch(w)">
        <div style="margin-top: .6rem"><span class="badge yellow">Alerta: está em oferta</span></div>
        <div style="margin-top: .4rem">
          {{ bestMatch(w).product }} {{ bestMatch(w).qty }}{{ bestMatch(w).unit }} ·
          <span class="price">{{ money(bestMatch(w).price) }}</span> ·
          {{ marketName(bestMatch(w).marketId) }}
        </div>
        <button class="btn small" style="margin-top: .6rem" @click="addToList(bestMatch(w))">Adicionar à lista</button>
      </template>
      <p v-else class="muted">Nenhuma oferta correspondente ainda.</p>
    </article>
  </div>
</template>
