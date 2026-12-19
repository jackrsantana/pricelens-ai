// Consulta o estado de um apoio. Se ainda estiver pendente, reconcilia
// direto na API do Mercado Pago (cobre atraso/falha do webhook).
import {
  supportConfigured, getContribution, updateContribution,
  fetchAndSyncOrder, fetchAndSyncPayment, publicContribution,
} from './_support.js'

const cache = new Map() // reference -> { at, payload }

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido.' })
  if (!supportConfigured()) {
    return res.status(501).json({ error: 'O canal de apoio ainda está em configuração.', code: 'support_not_configured' })
  }
  const reference = String(req.query?.reference || '')
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reference)) {
    return res.status(400).json({ error: 'Referência inválida.' })
  }
  const hit = cache.get(reference)
  if (hit && Date.now() - hit.at < 3000) return res.status(200).json(hit.payload)

  let row
  try { row = await getContribution(reference) } catch {
    return res.status(502).json({ error: 'Não consegui consultar o apoio agora.' })
  }
  if (!row) return res.status(404).json({ error: 'Apoio não encontrado.' })

  const needsSync = row.provider_payment_id
    && (row.status === 'pending' || (row.status === 'approved' && row.net_amount == null))
  if (needsSync) {
    const providerId = String(row.provider_payment_id)
    const synced = await (providerId.startsWith('ORD')
      ? fetchAndSyncOrder(providerId)
      : fetchAndSyncPayment(providerId)).catch(() => null)
    if (synced) row = synced
  }
  if (row.status === 'pending' && row.expires_at && Date.parse(row.expires_at) < Date.now()) {
    row = await updateContribution(reference, { status: 'expired' }).catch(() => row) || row
  }

  const payload = publicContribution(row)
  cache.set(reference, { at: Date.now(), payload })
  if (cache.size > 200) cache.delete(cache.keys().next().value)
  return res.status(200).json(payload)
}
