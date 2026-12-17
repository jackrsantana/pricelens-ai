<script setup>
import { computed, ref } from 'vue'
import { state, normalize, money, marketName } from '../store.js'

// Receitas de exemplo, genéricas, para demonstrar o cruzamento com as ofertas.
const recipes = [
  {
    name: 'Ceia simples para dois (exemplo)',
    basePeople: 2,
    ingredients: [
      { name: 'Arroz tipo 1', amount: '1 xícara' },
      { name: 'Feijão carioca', amount: '1 xícara' },
      { name: 'Banana nanica', amount: '4 unidades (farofa)' },
      { name: 'Café torrado e moído', amount: 'para acompanhar' },
    ],
  },
  {
    name: 'Café da manhã econômico (exemplo)',
    basePeople: 2,
    ingredients: [
      { name: 'Leite integral', amount: '500 ml' },
      { name: 'Café torrado e moído', amount: '4 colheres' },
      { name: 'Banana nanica', amount: '2 unidades' },
    ],
  },
]
const people = ref(2)
const factor = computed(() => people.value / 2)

function bestOffer(ingredient) {
  return state.offers
    .filter((o) => normalize(o.product).includes(normalize(ingredient)))
    .sort((a, b) => a.price - b.price)[0]
}
</script>

<template>
  <h2>Ceia e receitas</h2>
  <p class="muted">Receitas de exemplo cruzadas com as ofertas cadastradas.</p>
  <label style="max-width: 220px; margin-bottom: 1rem">
    Para quantas pessoas?
    <input v-model.number="people" type="number" min="1" max="20" />
  </label>
  <div class="grid cols">
    <article v-for="r in recipes" :key="r.name" class="card">
      <h3>{{ r.name }}</h3>
      <div class="muted">Quantidades para {{ people }} pessoa(s) (base: {{ r.basePeople }}, fator {{ factor }}x)</div>
      <table style="margin-top: .6rem">
        <tbody>
          <tr v-for="ing in r.ingredients" :key="ing.name">
            <td>{{ ing.name }}<br /><small class="muted">{{ ing.amount }}</small></td>
            <td v-if="bestOffer(ing.name)">
              <span class="price">{{ money(bestOffer(ing.name).price) }}</span><br />
              <small class="muted">{{ marketName(bestOffer(ing.name).marketId) }}</small>
            </td>
            <td v-else class="muted">sem oferta vigente</td>
          </tr>
        </tbody>
      </table>
    </article>
  </div>
</template>
