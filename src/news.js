// Tela de novidades: ao logar, mostra num framezinho atraente o que
// entrou no sistema desde o último acesso da pessoa — automático, sem
// cadastro nem processo manual. O registro vive em src/changelog.js;
// aqui fica só a exibição e o marcador de "já vi até aqui"
// (profiles.news_seen_at no Supabase + localStorage por usuário, para
// funcionar em qualquer aparelho e também offline/sem a coluna).
//
// Audiência (regra de Jackson, 2026-12-19): item 'admin' é do painel do
// administrador e NÃO aparece para usuário comum nem visitante; o admin
// vê os dele identificados com o selo "Painel admin".
import { CHANGELOG, LATEST_NEWS_AT } from './changelog.js'

const MAX_AUTO_ITEMS = 25 // usuário novo vê as últimas 25; rolagem infinita revela o resto
const NEWS_BATCH = 8

export function createNews({ getSb, getUser, isAdmin, esc, userName, onSeen }) {
  let checkedForUser = null // id do usuário já conferido nesta sessão
  let seenAtCache = null

  const visibleItems = () =>
    CHANGELOG.filter((item) => item.audience !== 'admin' || isAdmin())

  const localKey = (user) => `pricelens-news-seen:${user.id}`

  function readLocal(user) {
    try { return localStorage.getItem(localKey(user)) || '' } catch { return '' }
  }
  function writeLocal(user, at) {
    try { localStorage.setItem(localKey(user), at) } catch { /* sem localStorage */ }
  }

  // Marcador de visto: o mais recente entre aparelho e perfil no banco.
  async function readSeenAt(user) {
    if (seenAtCache !== null) return seenAtCache
    let seen = readLocal(user)
    const sb = getSb()
    if (sb) {
      try {
        const { data, error } = await sb.from('profiles')
          .select('news_seen_at').eq('id', user.id).maybeSingle()
        if (!error && data?.news_seen_at && data.news_seen_at > seen) seen = data.news_seen_at
      } catch { /* coluna ainda não existe: fica o local */ }
    }
    seenAtCache = seen
    return seen
  }

  async function markSeen(user, at) {
    if (!at) return
    seenAtCache = at > (seenAtCache || '') ? at : seenAtCache
    writeLocal(user, at)
    const sb = getSb()
    if (sb) {
      try {
        await sb.from('profiles').update({ news_seen_at: at }).eq('id', user.id)
      } catch { /* local já guardou; banco sincroniza no próximo Entendi */ }
    }
  }

  function itemsHTML(items) {
    return items.map((item, i) => `
      <article class="news-item" style="animation-delay:${(i * 0.09).toFixed(2)}s">
        <div class="news-icon" aria-hidden="true">${item.icon}</div>
        <div class="news-body">
          <div class="news-meta"><span class="news-when">${esc(item.when)}</span>${
            item.audience === 'admin'
              ? '<span class="news-admin-badge">Painel admin</span>' : ''}</div>
          <b>${esc(item.title)}</b>
          <p>${esc(item.desc)}</p>
        </div>
      </article>`).join('')
  }

  // Cada mascote com sua animação própria em loop (poster se reduced-motion).
  const newsAnim = (name) => window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? `<img class="news-mascot" src="/anim/${name}.jpg" alt="">`
    : `<video class="news-mascot mascot-video" src="/anim/${name}.mp4" poster="/anim/${name}.jpg" autoplay muted loop playsinline preload="metadata" aria-hidden="true"></video>`

  // Abre o frame. manual=true: rever tudo (Minha conta → Novidades).
  // Automático: só o não visto; "Entendi" marca como visto, fechar no
  // X/fora/Esc é "lembrar depois" (mostra de novo no próximo login).
  function open(items, { manual = false } = {}) {
    const user = getUser()
    let shown = Math.min(NEWS_BATCH, items.length)
    document.querySelector('.news-overlay')?.remove()
    const firstName = (userName() || '').split(' ')[0]
    const el = document.createElement('div')
    el.className = 'news-overlay'
    el.innerHTML = `
      <div class="news-card" role="dialog" aria-modal="true" aria-label="Novidades do PriceLens.AI">
        <button type="button" class="news-close" data-news-later aria-label="Fechar e lembrar depois">×</button>
        <div class="news-head">
          <div class="news-mascots" aria-hidden="true">
            ${newsAnim('lupi-etiqueta-brilhando')}
            ${newsAnim('faro-cupom-danca')}
            ${newsAnim('olivia-veredito-real')}
          </div>
          <h2>Novidades no PriceLens.AI ✨</h2>
          <p>${manual
            ? 'Tudo que entrou de novo no sistema, do mais recente para o mais antigo.'
            : `${firstName ? `Oi, ${esc(firstName)}! ` : ''}Olha o que melhorou desde o seu último acesso:`}</p>
        </div>
        <div class="news-list">${itemsHTML(items.slice(0, shown))}${items.length > shown ? '<div class="news-more" data-news-more role="status"></div>' : ''}</div>
        <div class="news-foot">
          <button type="button" class="btn news-ok" data-news-ok>Entendi, bora economizar! 🛒</button>
          ${manual ? '' : '<button type="button" class="linkbtn news-later" data-news-later>Lembrar depois</button>'}
        </div>
      </div>`
    document.body.appendChild(el)
    document.body.classList.add('news-open')

    const close = () => {
      el.remove()
      document.body.classList.remove('news-open')
      document.removeEventListener('keydown', onKey)
    }
    const onKey = (e) => { if (e.key === 'Escape') close() }
    document.addEventListener('keydown', onKey)
    el.addEventListener('click', (e) => { if (e.target === el) close() })
    el.querySelectorAll('[data-news-later]').forEach((b) =>
      b.addEventListener('click', (e) => { e.stopPropagation(); close() }))
    el.querySelector('[data-news-ok]').addEventListener('click', async (e) => {
      e.stopPropagation(); close()
      if (user) { await markSeen(user, LATEST_NEWS_AT); onSeen?.() }
    })
    // Rolagem infinita: ao chegar perto do fim, mascote (inteiro, com
    // margem) anuncia e o próximo lote entra.
    const list = el.querySelector('.news-list')
    const mascots = ['lupi-aviso-preco', 'faro-rastro-moedas', 'olivia-calendario-historico', 'lupi-mapa-mercados', 'faro-prateleira-achado', 'olivia-balanca-precos']
    let loadingMore = false
    const loadMore = () => {
      const sentinel = list.querySelector('[data-news-more]')
      if (!sentinel || loadingMore || shown >= items.length) return
      loadingMore = true
      sentinel.innerHTML = `${newsAnim(mascots[shown % mascots.length])}<span>Buscando novidades mais antigas… ${shown} de ${items.length}</span>`
      shown = Math.min(items.length, shown + NEWS_BATCH)
      list.innerHTML = itemsHTML(items.slice(0, shown)) +
        (shown < items.length ? '<div class="news-more" data-news-more role="status"></div>' : '')
      loadingMore = false
      observe()
    }
    let observer = null
    const observe = () => {
      observer?.disconnect()
      const sentinel = list.querySelector('[data-news-more]')
      if (!sentinel) return
      observer = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMore()
      }, { root: list, rootMargin: '240px' })
      observer.observe(sentinel)
    }
    observe()
    el.querySelector('[data-news-ok]')?.focus()
  }

  // Conferência automática ao logar (uma vez por usuário/sessão).
  async function checkOnLogin() {
    const user = getUser()
    if (!user || checkedForUser === user.id) return
    checkedForUser = user.id
    const seenAt = await readSeenAt(user)
    const unseen = visibleItems().filter((item) => item.at > seenAt)
    if (!unseen.length) return
    // Não atropela o carregamento central nem outro modal aberto, mas sem
    // espera artificial: abre assim que a tela estiver livre.
    const wait = () => {
      if (document.querySelector('.loading-overlay, .history-modal, .celebrate-overlay')) {
        setTimeout(wait, 300); return
      }
      if (getUser()?.id === user.id) open(unseen.slice(0, Math.max(MAX_AUTO_ITEMS, unseen.length)))
    }
    wait()
  }

  // Acesso manual para rever (Minha conta → Novidades): tudo que a
  // pessoa pode ver, sem mexer no marcador além do "Entendi".
  function openAll() {
    open(visibleItems(), { manual: true })
  }

  // Quantas novidades não vistas (para selo/dot em Minha conta).
  async function unseenCount() {
    const user = getUser()
    if (!user) return 0
    const seenAt = await readSeenAt(user)
    return visibleItems().filter((item) => item.at > seenAt).length
  }

  function resetSession() {
    checkedForUser = null
    seenAtCache = null
  }

  return { checkOnLogin, openAll, unseenCount, resetSession }
}
