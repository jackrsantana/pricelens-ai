// Service worker do PriceLens.AI (PWA + push).
// A versão é carimbada a cada build (scripts/stamp-sw.mjs): TODO deploy
// gera um sw.js diferente, então o navegador detecta a atualização, o
// novo SW assume (skipWaiting + clients.claim) e o app recarrega uma vez.
// Sem isso, deploy que não mexia neste arquivo era invisível para o PWA
// já instalado/aberto — causa do "não reflete no aplicativo".
const VERSION = 'pricelens-__BUILD_VERSION__'
// Caches com nome ESTAVEL entre deploys (23/12): antes o nome levava a
// versao do build e o activate apagava dados/imagens/bundle a cada
// deploy — com varios deploys por dia, o PWA quase nunca reaproveitava
// cache. Agora so o HTML/bundle trocam (navegacao rede-primeiro e
// assets hasheados); dados publicos e imagens sobrevivem ao deploy.
const SHELL = 'pricelens-shell-v1'
const DATA = 'pricelens-data-v2'
const IMAGES = 'pricelens-images-v1'
const KEEP_CACHES = [SHELL, DATA, IMAGES]
const PRECACHE = [
  '/', '/index.html', '/manifest.webmanifest',
  '/icon-192.png', '/icon-512.png', '/logo.webp', '/favicon.png',
  '/lupi-loading.png', '/faro-loading.png', '/olivia-loading.png',
]
// Só dados PÚBLICOS do Supabase entram em cache (ofertas/mercados/folhetos/
// histórico). Lista, desejos, perfil e notificações são privados: rede sempre.
const PUBLIC_TABLES = ['markets', 'offers', 'flyers', 'price_history']

self.addEventListener('install', (e) => {
  // addAll é tudo-ou-nada: um asset fora do ar derrubaria o SW inteiro.
  // Cacheia item a item, tolerando falha individual.
  e.waitUntil(caches.open(SHELL)
    .then((c) => Promise.allSettled(PRECACHE.map((u) => c.add(u))))
    .then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((k) => k.startsWith('pricelens-') && !KEEP_CACHES.includes(k))
        .map((k) => caches.delete(k))))
      .then(() => self.clients.claim()))
})

self.addEventListener('fetch', (e) => {
  const { request } = e
  if (request.method !== 'GET') return
  const url = new URL(request.url)

  // Navegação: rede primeiro (site sempre atual), cache se estiver offline.
  if (request.mode === 'navigate') {
    e.respondWith(
      // no-store: o HTML nunca vem do cache HTTP — sempre a versão nova,
      // que aponta para o bundle novo. Cache só se estiver offline.
      fetch(request.url, { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(8000) })
        .then((r) => {
          if (r.ok) {
            const copy = r.clone()
            caches.open(SHELL).then((c) => c.put('/index.html', copy))
          }
          return r
        })
        .catch(async () => (await caches.match('/index.html')) || new Response(
          '<!doctype html><html lang="pt-BR"><meta charset="utf-8">' +
          '<meta name="viewport" content="width=device-width,initial-scale=1">' +
          '<body style="margin:0;background:#0a0a0a;color:#f5f5f0;font-family:system-ui,sans-serif;' +
          'display:flex;min-height:100dvh;align-items:center;justify-content:center;text-align:center;padding:24px">' +
          '<div><h1>PriceLens.AI</h1><p>Sem conexão agora e sem cópia guardada neste aparelho.</p>' +
          '<button onclick="location.reload()" style="font:inherit;font-weight:800;border:0;border-radius:14px;' +
          'padding:12px 18px;background:linear-gradient(135deg,#ffd21f,#ffb300);color:#141000">Tentar de novo</button></div>',
          { headers: { 'Content-Type': 'text/html; charset=utf-8' } })))
    return
  }

  // Dados públicos do Supabase: stale-while-revalidate com TTL de 5 min.
  // Cache fresco responde na hora e revalida atrás; vencido vai à rede.
  // A vigência é sempre filtrada na tela pela data, então cache nunca
  // mostra oferta vencida como vigente. Privado: sem cache.
  if (url.hostname.endsWith('.supabase.co') && url.pathname.startsWith('/rest/v1/')) {
    const table = url.pathname.split('/').pop()
    if (!PUBLIC_TABLES.includes(table)) return
    const TTL = 5 * 60 * 1000
    e.respondWith((async () => {
      const cache = await caches.open(DATA)
      const hit = await cache.match(request.url)
      const cachedAt = hit ? Number(hit.headers.get('x-pricelens-cached-at') || 0) : 0
      // Timeout folgado (25s, maior que os 20s do app): o arquivo
      // completo sao paginas grandes na rede do celular e o teto
      // antigo de 10s derrubava a carga inteira (23/12).
      const revalidate = fetch(request, { signal: AbortSignal.timeout(25000) }).then((r) => {
        if (r.ok) {
          const headers = new Headers(r.headers)
          // arrayBuffer() ja vem decodificado: guardar com o header
          // content-encoding gzip fazia o navegador tentar descomprimir
          // JSON puro ao servir do cache. Remove encoding/length.
          headers.delete('content-encoding')
          headers.delete('content-length')
          headers.set('x-pricelens-cached-at', String(Date.now()))
          // Gravar no cache NUNCA segura nem derruba a resposta: se a
          // cota estourar, a consulta boa continua valendo (antes a
          // falha de gravacao virava 503 mesmo com resposta ok).
          const copy = r.clone()
          e.waitUntil(copy.arrayBuffer()
            .then((buf) => cache.put(request.url, new Response(buf, { status: r.status, headers })))
            .catch(() => {}))
        }
        return r
      })
      if (hit && Date.now() - cachedAt < TTL) {
        e.waitUntil(revalidate.catch(() => {}))
        return hit
      }
      try { return await revalidate }
      catch { return hit || new Response('[]',
        { status: 503, headers: { 'Content-Type': 'application/json' } }) }
    })())
    return
  }

  // Imagens do Supabase Storage (recortes e paginas de folheto): cache
  // primeiro, sem revalidar. Recorte/pagina nao mudam depois de gerados
  // (o caminho leva o id da oferta/folheto), mas o Storage responde
  // no-cache e cada abertura rebaixava tudo. Cache estavel entre deploys.
  if (url.hostname.endsWith('.supabase.co') && url.pathname.startsWith('/storage/v1/object/public/')) {
    e.respondWith(caches.open(IMAGES).then(async (cache) => {
      const hit = await cache.match(request.url)
      if (hit) return hit
      const r = await fetch(request)
      if (r.ok) cache.put(request.url, r.clone()).catch(() => {})
      return r
    }).catch(() => new Response('', { status: 504 })))
    return
  }
  // Animacoes: cache primeiro com revalidacao atras. Asset trocado ganha
  // nome novo (ANIM_VERSION no app); a revalidacao em segundo plano
  // corrige qualquer troca com o mesmo nome sem segurar a abertura.
  if (url.origin === self.location.origin && url.pathname.startsWith('/anim/')) {
    e.respondWith(caches.open(IMAGES).then(async (cache) => {
      const hit = await cache.match(request)
      const network = fetch(request).then((r) => {
        if (r.ok) cache.put(request, r.clone()).catch(() => {})
        return r
      }).catch(() => hit || new Response('', { status: 504 }))
      if (hit) { e.waitUntil(network.catch(() => {})); return hit }
      return network
    }))
    return
  }
  // Assets hasheados do build (/assets/*): nome muda a cada deploy e o
  // header e imutavel — cache primeiro SEM revalidar. Revalidar tudo a
  // cada F5 competia com o boot na rede e na thread principal.
  if (url.origin === self.location.origin && url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(request).then((hit) => hit || fetch(request).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(SHELL).then((c) => c.put(request, copy)) }
      return r
    })))
    return
  }
  // Demais assets do próprio site: cache primeiro, atualiza em segundo plano.
  if (url.origin === self.location.origin && !url.pathname.startsWith('/api/')) {
    e.respondWith(
      caches.match(request).then((hit) => {
        const network = fetch(request).then((r) => {
          if (r.ok) {
            const copy = r.clone()
            caches.open(SHELL).then((c) => c.put(request, copy))
          }
          return r
        }).catch(() => hit || new Response('', { status: 504 }))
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

// O app pede para o SW novo assumir na hora quando detecta atualização.
self.addEventListener('message', (e) => {
  if (e.data?.type === 'SKIP_WAITING') self.skipWaiting()
})
