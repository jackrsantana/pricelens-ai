// Service worker do PriceLens.AI (PWA + push).
// Versione o nome do cache a cada mudança de comportamento: o activate
// apaga caches antigos, então ninguém fica preso numa versão velha.
const VERSION = 'pricelens-v1'
const SHELL = `${VERSION}-shell`
const DATA = `${VERSION}-data`
const PRECACHE = [
  '/', '/index.html', '/manifest.webmanifest',
  '/icon-192.png', '/icon-512.png', '/logo.webp', '/favicon.png',
  '/lupi-loading.png', '/faro-loading.png',
]
// Só dados PÚBLICOS do Supabase entram em cache (ofertas/mercados/folhetos/
// histórico). Lista, desejos, perfil e notificações são privados: rede sempre.
const PUBLIC_TABLES = ['markets', 'offers', 'flyers', 'price_history']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()))
})

self.addEventListener('fetch', (e) => {
  const { request } = e
  if (request.method !== 'GET') return
  const url = new URL(request.url)

  // Navegação: rede primeiro (site sempre atual), cache se estiver offline.
  if (request.mode === 'navigate') {
    e.respondWith(
      fetch(request)
        .then((r) => {
          const copy = r.clone()
          caches.open(SHELL).then((c) => c.put('/index.html', copy))
          return r
        })
        .catch(() => caches.match('/index.html')))
    return
  }

  // Dados públicos do Supabase: rede primeiro, últimas ofertas se offline
  // (útil dentro do mercado, onde o sinal é ruim).
  if (url.hostname.endsWith('.supabase.co') && url.pathname.startsWith('/rest/v1/')) {
    const table = url.pathname.split('/').pop()
    if (!PUBLIC_TABLES.includes(table)) return // privado: sem cache
    e.respondWith(
      fetch(request)
        .then((r) => {
          if (r.ok) {
            const copy = r.clone()
            caches.open(DATA).then((c) => c.put(request.url, copy))
          }
          return r
        })
        .catch(() => caches.match(request.url)))
    return
  }

  // Assets do próprio site: cache primeiro, atualiza em segundo plano.
  if (url.origin === self.location.origin && !url.pathname.startsWith('/api/')) {
    e.respondWith(
      caches.match(request).then((hit) => {
        const network = fetch(request).then((r) => {
          if (r.ok) {
            const copy = r.clone()
            caches.open(SHELL).then((c) => c.put(request, copy))
          }
          return r
        }).catch(() => hit)
        return hit || network
      }))
  }
})

// ---------- push ----------
self.addEventListener('push', (e) => {
  let data = {}
  try { data = e.data ? e.data.json() : {} } catch { data = { body: e.data?.text() || '' } }
  const title = data.title || 'PriceLens.AI'
  e.waitUntil(self.registration.showNotification(title, {
    body: data.body || 'Tem novidade nos preços pra você.',
    icon: '/icon-192.png',
    badge: '/favicon.png',
    tag: data.tag || 'pricelens',
    data: { url: data.url || '/' },
  }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const target = e.notification.data?.url || '/'
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const c of clients) {
        if ('focus' in c) { c.navigate(target).catch(() => {}); return c.focus() }
      }
      return self.clients.openWindow(target)
    }))
})
