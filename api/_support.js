// Apoio ao PriceLens.AI via Mercado Pago (Pix integrado, API de Orders).
// Aplicação "PriceLens AI" (Checkout Transparente / Orders): POST /v1/orders
// cria a order Pix e GET /v1/orders/{id} é a fonte da verdade do status.
// O ID da order (ORD...) fica em support_contributions.provider_payment_id.
// Segredos SOMENTE no servidor (variáveis da Vercel, Production):
//   MERCADOPAGO_ACCESS_TOKEN    — access token de produção da aplicação
//   MERCADOPAGO_WEBHOOK_SECRET  — assinatura secreta dos webhooks (recomendado)
//   SUPABASE_SERVICE_ROLE_KEY   — escreve em support_contributions (RLS fechado)
// Sem MERCADOPAGO_ACCESS_TOKEN/SUPABASE_SERVICE_ROLE_KEY as rotas respondem
// 501 support_not_configured e a tela mostra "canal em configuração".
import { createHmac, timingSafeEqual } from 'node:crypto'

export const supportConfig = () => ({
  mpToken: (process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim(),
  mpWebhookSecret: (process.env.MERCADOPAGO_WEBHOOK_SECRET || '').trim(),
  supaUrl: (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, ''),
  supaAnonKey: process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '',
  supaServiceKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
})

export const supportConfigured = () => {
  const c = supportConfig()
  return Boolean(c.mpToken && c.supaUrl && c.supaServiceKey)
}

async function supaFetch(path, { method = 'GET', body, prefer } = {}) {
  const c = supportConfig()
  const headers = {
    apikey: c.supaServiceKey,
    Authorization: `Bearer ${c.supaServiceKey}`,
    'Content-Type': 'application/json',
  }
  if (prefer) headers.Prefer = prefer
  const r = await fetch(`${c.supaUrl}/rest/v1/${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  })
  const text = await r.text().catch(() => '')
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = null }
  if (!r.ok) {
    console.error('support supabase error', method, path.split('?')[0], r.status)
    throw new Error('supabase_error')
  }
  return data
}

export async function insertContribution(row) {
  const rows = await supaFetch('support_contributions', {
    method: 'POST', body: row, prefer: 'return=representation',
  })
  return Array.isArray(rows) ? rows[0] : rows
}

export async function updateContribution(reference, patch) {
  const rows = await supaFetch(
    `support_contributions?external_reference=eq.${encodeURIComponent(reference)}`,
    { method: 'PATCH', body: patch, prefer: 'return=representation' })
  return Array.isArray(rows) ? rows[0] : rows
}

export async function getContribution(reference) {
  const rows = await supaFetch(
    `support_contributions?external_reference=eq.${encodeURIComponent(reference)}&select=*&limit=1`)
  return Array.isArray(rows) ? rows[0] || null : null
}

export async function mpFetch(path, { method = 'GET', body, idempotencyKey } = {}) {
  const c = supportConfig()
  const headers = {
    Authorization: `Bearer ${c.mpToken}`,
    'Content-Type': 'application/json',
  }
  if (idempotencyKey) headers['X-Idempotency-Key'] = idempotencyKey
  const r = await fetch(`https://api.mercadopago.com${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  })
  const data = await r.json().catch(() => null)
  return { ok: r.ok, status: r.status, data }
}

const LEGACY_STATUS_MAP = {
  approved: 'approved',
  pending: 'pending',
  in_process: 'pending',
  authorized: 'pending',
  rejected: 'rejected',
  cancelled: 'cancelled',
  canceled: 'cancelled',
  refunded: 'refunded',
  charged_back: 'charged_back',
}

const money = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
}

// A Orders API documentada não expõe líquido/taxa do recebedor na order
// (paid_amount/total_paid_amount são o que o pagador pagou, não o líquido).
// Se a resposta real trouxer algum campo de taxa/líquido, aproveitamos;
// sem campo real, net/fee ficam nulos — nunca inventamos taxa.
function extractNetFee(container, gross) {
  if (!container || typeof container !== 'object') return {}
  const net = money(container.transaction_details?.net_received_amount
    ?? container.net_received_amount ?? container.net_amount)
  if (net !== null && net >= 0) {
    return { net, fee: gross ? Math.max(0, money(gross - net)) : null }
  }
  const feeLists = [container.fee_details, container.fees, container.charges_details]
    .filter(Array.isArray)
  for (const list of feeLists) {
    const fee = money(list.reduce((a, f) => a + (Number(f?.amount) || 0), 0))
    if (fee !== null && gross) return { net: Math.max(0, money(gross - fee)), fee }
  }
  const fee = money(container.fee_amount ?? container.fees_amount)
  if (fee !== null && fee >= 0 && gross) return { net: Math.max(0, money(gross - fee)), fee }
  return {}
}

async function applySync(reference, patch) {
  const existing = await getContribution(reference).catch(() => null)
  if (!existing) return null
  // Não apaga líquido/taxa nem a data de aprovação já conhecidos numa
  // sincronização posterior que não traga esses dados.
  if (patch.net_amount === undefined && existing.net_amount != null) delete patch.net_amount
  if (patch.fee_amount === undefined && existing.fee_amount != null) delete patch.fee_amount
  if (patch.status === 'approved' && existing.approved_at) patch.approved_at = existing.approved_at
  return updateContribution(reference, patch)
}

// Status da order/transação (Orders API) -> status de support_contributions.
// created/processing/action_required/in_review = aguardando (Pix:
// action_required/waiting_transfer); processed/accredited = aprovado;
// failed = rejeitado; canceled = cancelado; expired = expirado;
// refunded = estornado; charged_back = chargeback.
export function mapOrderStatus(order) {
  const payment = order?.transactions?.payments?.[0] || {}
  const chargebacks = order?.transactions?.chargebacks
  const statuses = [order?.status, payment.status].filter(Boolean)
  const details = [order?.status_detail, payment.status_detail].filter(Boolean)
  if ((Array.isArray(chargebacks) && chargebacks.length) || statuses.includes('charged_back')) return 'charged_back'
  if (statuses.includes('refunded') || details.includes('refunded')) return 'refunded'
  if (statuses.includes('expired') || details.includes('expired')) return 'expired'
  if (statuses.some((x) => ['canceled', 'cancelled'].includes(x))) return 'cancelled'
  if (statuses.some((x) => ['failed', 'rejected'].includes(x))) return 'rejected'
  if (statuses.includes('processed') || details.includes('accredited')) return 'approved'
  return 'pending'
}

// Atualiza a contribuição a partir da order consultada NA API do
// Mercado Pago (fonte da verdade — nunca confiamos só no corpo do webhook).
export async function syncOrder(order) {
  const reference = String(order?.external_reference || '')
  if (!reference || !order?.id) return null
  const payment = order.transactions?.payments?.find((x) => x?.payment_method?.id === 'pix')
    || order.transactions?.payments?.[0] || {}
  const gross = money(order.total_amount ?? payment.amount)
  const { net, fee } = { ...extractNetFee(order, gross), ...extractNetFee(payment, gross) }
  const patch = {
    provider_payment_id: String(order.id),
    provider_status: String(order.status || payment.status || ''),
    provider_status_detail: String(order.status_detail || payment.status_detail || ''),
    status: mapOrderStatus(order),
  }
  if (gross) patch.amount = gross
  if (net !== undefined && net !== null) patch.net_amount = net
  if (fee !== undefined && fee !== null) patch.fee_amount = fee
  if (patch.status === 'approved') {
    patch.approved_at = payment.date_approved || order.last_updated_date || new Date().toISOString()
  }
  return applySync(reference, patch)
}

export async function fetchAndSyncOrder(orderId) {
  const { ok, status, data } = await mpFetch(`/v1/orders/${encodeURIComponent(orderId)}`)
  if (!ok || !data) {
    console.error('support mp get order error', status)
    return null
  }
  return syncOrder(data)
}

// Compatibilidade: evento "payment" antigo (API de Payments) ainda pode
// chegar na mesma conta e traz net_received_amount/fee_details. Ele nunca
// sobrescreve o ID da order (ORD...) já guardado.
export async function syncPayment(payment) {
  const reference = String(payment?.external_reference || '')
  if (!reference) return null
  const gross = money(payment.transaction_amount)
  const { net, fee } = extractNetFee(payment, gross)
  const existing = await getContribution(reference).catch(() => null)
  if (!existing) return null
  const patch = {
    provider_status: String(payment.status || ''),
    provider_status_detail: String(payment.status_detail || ''),
    status: LEGACY_STATUS_MAP[payment.status] || 'pending',
  }
  if (!String(existing.provider_payment_id || '').startsWith('ORD')) {
    patch.provider_payment_id = String(payment.id)
  }
  if (gross) patch.amount = gross
  if (net !== undefined && net !== null) patch.net_amount = net
  if (fee !== undefined && fee !== null) patch.fee_amount = fee
  if (patch.status === 'approved') {
    patch.approved_at = payment.date_approved || new Date().toISOString()
  }
  return applySync(reference, patch)
}

export async function fetchAndSyncPayment(paymentId) {
  const { ok, status, data } = await mpFetch(`/v1/payments/${encodeURIComponent(paymentId)}`)
  if (!ok || !data) {
    console.error('support mp get payment error', status)
    return null
  }
  return syncPayment(data)
}

// Valida x-signature do webhook quando o segredo está configurado.
// Manifest oficial: id:<data.id>;request-id:<x-request-id>;ts:<ts>;
export function validWebhookSignature(req, dataId) {
  const { mpWebhookSecret } = supportConfig()
  if (!mpWebhookSecret) return true // sem segredo: a consulta à API decide
  const signature = String(req.headers['x-signature'] || '')
  const requestId = String(req.headers['x-request-id'] || '')
  const parts = Object.fromEntries(signature.split(',').map((p) => {
    const i = p.indexOf('=')
    return i > 0 ? [p.slice(0, i).trim(), p.slice(i + 1).trim()] : [p.trim(), '']
  }))
  if (!parts.ts || !parts.v1) return false
  const rawId = String(dataId || '')
  const id = /^[a-zA-Z0-9]+$/.test(rawId) ? rawId.toLowerCase() : rawId
  const manifest = [
    id ? `id:${id};` : '',
    requestId ? `request-id:${requestId};` : '',
    `ts:${parts.ts};`,
  ].join('')
  const expected = createHmac('sha256', mpWebhookSecret).update(manifest).digest('hex')
  const a = Buffer.from(expected), b = Buffer.from(parts.v1)
  return a.length === b.length && timingSafeEqual(a, b)
}

// Se a pessoa está logada no PriceLens.AI, vincula o apoio à conta dela.
// Token inválido/expirado não bloqueia: o apoio segue anônimo.
export async function optionalUserId(req) {
  const c = supportConfig()
  const auth = req.headers.authorization || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!token || !c.supaUrl || !c.supaAnonKey) return null
  try {
    const r = await fetch(`${c.supaUrl}/auth/v1/user`, {
      headers: { apikey: c.supaAnonKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    })
    if (!r.ok) return null
    const user = await r.json()
    return user?.id || null
  } catch { return null }
}

export const publicContribution = (row) => row && ({
  reference: row.external_reference,
  status: row.status,
  amount: Number(row.amount),
  netAmount: row.net_amount === null || row.net_amount === undefined ? null : Number(row.net_amount),
  approvedAt: row.approved_at || null,
  expiresAt: row.expires_at || null,
})
