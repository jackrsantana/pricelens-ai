<script setup>
import { computed, ref } from 'vue'
import Dashboard from './views/Dashboard.vue'
import BestOffers from './views/BestOffers.vue'
import Offers from './views/Offers.vue'
import Flyers from './views/Flyers.vue'
import Markets from './views/Markets.vue'
import ShoppingList from './views/ShoppingList.vue'
import Register from './views/Register.vue'
import Recipes from './views/Recipes.vue'
import Wishes from './views/Wishes.vue'
import { state, resetExample, wishMatches } from './store.js'

const tabs = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'melhores', label: 'Melhores ofertas' },
  { id: 'ofertas', label: 'Ofertas' },
  { id: 'folhetos', label: 'Folhetos' },
  { id: 'mercados', label: 'Mercados' },
  { id: 'lista', label: 'Lista de compras' },
  { id: 'cadastro', label: 'Cadastro' },
  { id: 'receitas', label: 'Ceia e receitas' },
  { id: 'desejos', label: 'Desejos' },
]
const tab = ref('dashboard')
const alerts = computed(() => state.wishes.filter((w) => wishMatches(w).length).length)
</script>

<template>
  <div class="shell">
    <aside class="sidebar">
      <h1>Comparativo<br />de Ofertas</h1>
      <nav>
        <button
          v-for="t in tabs" :key="t.id"
          :class="{ active: tab === t.id }"
          @click="tab = t.id"
        >
          {{ t.label }}
          <span v-if="t.id === 'lista' && state.list.length" class="badge yellow">{{ state.list.length }}</span>
          <span v-if="t.id === 'desejos' && alerts" class="badge">{{ alerts }}</span>
        </button>
      </nav>
      <button class="btn ghost small" @click="resetExample">Restaurar dados de exemplo</button>
      <small class="muted">Os dados ficam salvos neste navegador (localStorage).</small>
    </aside>
    <main class="main">
      <Dashboard v-if="tab === 'dashboard'" @go="tab = $event" />
      <BestOffers v-else-if="tab === 'melhores'" />
      <Offers v-else-if="tab === 'ofertas'" />
      <Flyers v-else-if="tab === 'folhetos'" />
      <Markets v-else-if="tab === 'mercados'" />
      <ShoppingList v-else-if="tab === 'lista'" />
      <Register v-else-if="tab === 'cadastro'" />
      <Recipes v-else-if="tab === 'receitas'" />
      <Wishes v-else-if="tab === 'desejos'" />
    </main>
  </div>
</template>

<style scoped>
.shell { display: grid; grid-template-columns: 240px 1fr; min-height: 100vh; }
.sidebar {
  background: #000; border-right: 1px solid var(--border);
  padding: 1.2rem; display: flex; flex-direction: column; gap: 1rem;
  position: sticky; top: 0; height: 100vh;
}
.sidebar h1 { color: var(--yellow); font-size: 1.5rem; margin: 0; line-height: 1.15; }
nav { display: grid; gap: .35rem; }
nav button {
  background: transparent; color: var(--text); border: 0; text-align: left;
  padding: .6rem .8rem; border-radius: 10px; cursor: pointer;
  display: flex; justify-content: space-between; align-items: center;
}
nav button:hover { background: var(--panel-2); }
nav button.active { background: var(--yellow); color: #111; font-weight: 700; }
.main { padding: 1.4rem; max-width: 1200px; width: 100%; margin: 0 auto; }
@media (max-width: 760px) {
  .shell { grid-template-columns: 1fr; }
  .sidebar { position: static; height: auto; }
  nav { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); }
  .main { padding: 1rem; }
}
</style>
