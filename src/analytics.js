// GA4 + UTM (aprovado por Jackson em 23/12/2026).
//
// O ID de medição NÃO fica no código: vem da variável de ambiente
// VITE_GA_MEASUREMENT_ID (Vercel > projeto pricelens-ai > Settings >
// Environment Variables > Production), no formato G-XXXXXXXXXX, criado
// na conta Google do projeto (pricelens.ai@gmail.com) em
// analytics.google.com. Sem a variável, nada é carregado e nenhum
// dado sai do navegador — só a origem UTM fica guardada localmente
// para o cadastro ser atribuído quando o GA4 estiver ativo.
//
// Eventos: page_view (por tela), sign_up (cadastro), clique_oferta,
// clique_apoiar e retorno_usuario (visita de quem já tinha vindo).
// Nenhum dado pessoal (nome/e-mail) é enviado ao GA4.

const MEASUREMENT_ID = String(import.meta.env.VITE_GA_MEASUREMENT_ID || '').trim()
const validId = /^G-[A-Z0-9]{6,}$/i.test(MEASUREMENT_ID)

let started = false
let lastView = ''

function captureUtm() {
  try {
    const q = new URLSearchParams(location.search)
    const utm = {}
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
      const v = q.get(k)
      if (v) utm[k] = v.slice(0, 120)
    }
    if (Object.keys(utm).length) {
      // Primeira origem vence (first-touch): não sobrescreve a campanha
      // que trouxe a pessoa com uma visita direta posterior.
      if (!localStorage.getItem('pricelens-utm')) {
        localStorage.setItem('pricelens-utm', JSON.stringify({ ...utm, at: new Date().toISOString() }))
      }
      sessionStorage.setItem('pricelens-utm-session', JSON.stringify(utm))
    }
  } catch { /* armazenamento indisponível: segue sem UTM */ }
}

export function storedUtm() {
  try {
    return JSON.parse(sessionStorage.getItem('pricelens-utm-session') || 'null')
      || JSON.parse(localStorage.getItem('pricelens-utm') || 'null') || {}
  } catch { return {} }
}

export function analyticsEnabled() { return validId }

export function initAnalytics() {
  if (started) return validId
  started = true
  captureUtm()
  if (!validId) return false
  window.dataLayer = window.dataLayer || []
  window.gtag = function gtag() { window.dataLayer.push(arguments) }
  window.gtag('js', new Date())
  // page_view manual por tela do app (SPA): sem disparo automático duplicado.
  window.gtag('config', MEASUREMENT_ID, { send_page_view: false, anonymize_ip: true })
  const s = document.createElement('script')
  s.async = true
  s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(MEASUREMENT_ID)}`
  document.head.appendChild(s)
  // Retorno: já tinha visitado antes e é uma nova sessão do navegador.
  try {
    const visited = localStorage.getItem('pricelens-visited')
    if (visited && !sessionStorage.getItem('pricelens-session')) {
      trackEvent('retorno_usuario', { dias_desde_primeira_visita: Math.max(0, Math.round((Date.now() - Number(visited)) / 864e5)) })
    }
    if (!visited) localStorage.setItem('pricelens-visited', String(Date.now()))
    sessionStorage.setItem('pricelens-session', '1')
  } catch { /* ok */ }
  return true
}

export function trackEvent(name, params = {}) {
  if (!validId || typeof window.gtag !== 'function') return false
  const utm = storedUtm()
  window.gtag('event', name, {
    ...params,
    ...(utm.utm_source ? { utm_source: utm.utm_source } : {}),
    ...(utm.utm_medium ? { utm_medium: utm.utm_medium } : {}),
    ...(utm.utm_campaign ? { utm_campaign: utm.utm_campaign } : {}),
  })
  return true
}

export function trackPageView(view) {
  if (!view || view === lastView) return
  lastView = view
  trackEvent('page_view', {
    page_title: `PriceLens.AI · ${view}`,
    page_location: location.href,
    page_path: `/${view}`,
    tela: view,
  })
}
