// Resumo público do contador de apoios (agregados via RPC do Supabase).
// Não expõe e-mail nem nome completo de ninguém.
import { supportConfig } from './_support.js'

let cache = { at: 0, payload: null }

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido.' })
  if (cache.payload && Date.now() - cache.at < 15000) return res.status(200).json(cache.payload)

  const c = supportConfig()
  if (!c.supaUrl || !c.supaAnonKey) {
    return res.status(501).json({ error: 'Contador indisponível.', code: 'support_not_configured' })
  }
  try {
    const r = await fetch(`${c.supaUrl}/rest/v1/rpc/support_summary`, {
      method: 'POST',
      headers: {
        apikey: c.supaAnonKey,
        Authorization: `Bearer ${c.supaAnonKey}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
      signal: AbortSignal.timeout(10000),
    })
    if (!r.ok) throw new Error(`rpc ${r.status}`)
    const payload = await r.json()
    cache = { at: Date.now(), payload }
    return res.status(200).json(payload)
  } catch (e) {
    console.error('support summary error', e?.message || e)
    return res.status(502).json({ error: 'Não consegui carregar o contador agora.' })
  }
}
