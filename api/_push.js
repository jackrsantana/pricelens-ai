// Helpers de push/avisos (servidor). Chaves VAPID só em env da Vercel:
// VAPID_PUBLIC_KEY (pública), VAPID_PRIVATE_KEY (secreta), VAPID_SUBJECT.
import * as webpush from 'web-push'

export const supaUrl = () => process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
export const anonKey = () => process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
export const serviceKey = () => process.env.SUPABASE_SERVICE_ROLE_KEY

export async function requireUser(req) {
  const auth = req.headers.authorization || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!supaUrl() || !anonKey()) return { error: 'Servidor sem configuração do Supabase.', status: 501 }
  if (!token) return { error: 'Entre na sua conta.', status: 401 }
  const r = await fetch(`${supaUrl()}/auth/v1/user`, {
    headers: { apikey: anonKey(), Authorization: `Bearer ${token}` },
  })
  if (!r.ok) return { error: 'Sessão inválida. Entre novamente.', status: 401 }
  const user = await r.json()
  const pr = await fetch(`${supaUrl()}/rest/v1/profiles?id=eq.${user.id}&select=role`,
    { headers: { apikey: anonKey(), Authorization: `Bearer ${token}` } })
  const profiles = pr.ok ? await pr.json() : []
  return { user, role: profiles[0]?.role || 'viewer' }
}

// REST com service_role (ignora RLS): só neste servidor, nunca no cliente.
export async function svc(path, opts = {}) {
  const r = await fetch(`${supaUrl()}/rest/v1/${path}`, {
    ...opts,
    headers: {
      apikey: serviceKey(), Authorization: `Bearer ${serviceKey()}`,
      'Content-Type': 'application/json', ...(opts.headers || {}),
    },
  })
  const text = await r.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = null }
  return { ok: r.ok, status: r.status, data }
}

let vapidReady = false
export function pushConfigured() {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY)
}
function ensureVapid() {
  if (vapidReady || !pushConfigured()) return pushConfigured()
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:pricelens.ai@gmail.com',
    process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY)
  vapidReady = true
  return true
}

// Envia push para as subscriptions do usuário; remove endpoint morto (404/410).
export async function sendPush(subs, payload) {
  if (!ensureVapid() || !subs?.length) return 0
  let sent = 0
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload), { TTL: 60 * 60 * 24 })
      sent++
    } catch (e) {
      if (e?.statusCode === 404 || e?.statusCode === 410) {
        await svc(`push_subscriptions?id=eq.${s.id}`, { method: 'DELETE' }).catch(() => {})
      } else console.error('push falhou', e?.statusCode || e?.message)
    }
  }))
  return sent
}
