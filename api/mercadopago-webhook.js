// Webhook do Mercado Pago: evento "Order (Mercado Pago)" (Pix avulso,
// tópico orders), "Planos e assinaturas" (tópicos subscription_preapproval
// = assinatura criada/autorizada/cancelada e subscription_authorized_payment
// = cobrança recorrente) e "Pagamentos" (payment, inclusive o pagamento de
// cada cobrança da assinatura). Valida a assinatura x-signature (quando o
// segredo está configurado) e confirma o estado consultando a API — é isto
// que faz o contador de apoios atualizar sozinho, sem duplicar cobrança.
import {
  supportConfigured, validWebhookSignature,
  fetchAndSyncOrder, fetchAndSyncPayment,
  fetchAndSyncPreapproval, fetchAndSyncAuthorizedPayment,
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
  const isPayment = ['payment', 'payments'].includes(type) || action.startsWith('payment.')
  const isPreapproval = type === 'subscription_preapproval'
    || action.startsWith('subscription_preapproval')
  const isAuthorizedPayment = type === 'subscription_authorized_payment'
    || action.startsWith('subscription_authorized_payment')
  const isChargeback = type === 'topic_chargebacks_wh'
  if (!isOrder && !isPayment && !isPreapproval && !isAuthorizedPayment && !isChargeback) {
    return res.status(200).json({ ok: true, ignored: type || action || 'sem tipo' })
  }
  if (!dataId) return res.status(200).json({ ok: true, ignored: 'sem data.id' })

  if (!validWebhookSignature(req, dataId)) {
    console.error('support webhook assinatura inválida')
    return res.status(401).json({ error: 'Assinatura inválida.' })
  }

  const row = await (isPreapproval
    ? fetchAndSyncPreapproval(dataId)
    : isAuthorizedPayment
      ? fetchAndSyncAuthorizedPayment(dataId)
      : isOrder || String(dataId).startsWith('ORD')
        ? fetchAndSyncOrder(dataId)
        : fetchAndSyncPayment(dataId)).catch(() => null)
  // 200 mesmo sem linha correspondente: evita retentativas infinitas por
  // orders/pagamentos de outra origem na mesma conta.
  return res.status(200).json({ ok: true, synced: Boolean(row), status: row?.status || null })
}
