// Webhook do Mercado Pago (API de Orders): evento "Order (Mercado Pago)",
// tópico order/orders, action order.* e data.id = ID da order (ORD...).
// Valida a assinatura x-signature (quando o segredo está configurado) e
// confirma o estado consultando a order na API — é isto que faz o
// contador de apoios atualizar sozinho. Evento "payment" antigo segue
// aceito por compatibilidade (mesma conta, outras origens).
import {
  supportConfigured, validWebhookSignature,
  fetchAndSyncOrder, fetchAndSyncPayment,
} from './_support.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' })
  if (!supportConfigured()) return res.status(501).json({ error: 'Apoio não configurado.' })

  const body = req.body || {}
  const type = String(body.type || body.topic || req.query?.type || req.query?.topic || '')
  const action = String(body.action || '')
  // O manifest da assinatura usa o data.id da query string.
  const dataId = req.query?.['data.id'] || body.data?.id || req.query?.id || ''

  const isOrder = ['order', 'orders'].includes(type) || action.startsWith('order.')
    || String(dataId).startsWith('ORD')
  const isPayment = type === 'payment' || action.startsWith('payment.')
  const isChargeback = type === 'topic_chargebacks_wh'
  if (!isOrder && !isPayment && !isChargeback) {
    return res.status(200).json({ ok: true, ignored: type || action || 'sem tipo' })
  }
  if (!dataId) return res.status(200).json({ ok: true, ignored: 'sem data.id' })

  if (!validWebhookSignature(req, dataId)) {
    console.error('support webhook assinatura inválida')
    return res.status(401).json({ error: 'Assinatura inválida.' })
  }

  const row = await (isOrder || String(dataId).startsWith('ORD')
    ? fetchAndSyncOrder(dataId)
    : fetchAndSyncPayment(dataId)).catch(() => null)
  // 200 mesmo sem linha correspondente: evita retentativas infinitas por
  // orders/pagamentos de outra origem na mesma conta.
  return res.status(200).json({ ok: true, synced: Boolean(row), status: row?.status || null })
}
