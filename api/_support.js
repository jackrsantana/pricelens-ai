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

export async function getContributionByProviderPaymentId(providerPaymentId) {
  const rows = await supaFetch(
    `support_contributions?provider_payment_id=eq.${encodeURIComponent(providerPaymentId)}&select=*&limit=1`)
  return Array.isArray(rows) ? rows[0] || null : null
}

// ---------- assinaturas mensais (preapproval sem plano) ----------
export async function insertSubscription(row) {
  const rows = await supaFetch('support_subscriptions', {
    method: 'POST', body: row, prefer: 'return=representation',
  })
  return Array.isArray(rows) ? rows[0] : rows
}

export async function updateSubscription(id, patch) {
  const rows = await supaFetch(
    `support_subscriptions?id=eq.${encodeURIComponent(id)}`,
    { method: 'PATCH', body: patch, prefer: 'return=representation' })
  return Array.isArray(rows) ? rows[0] : rows
}

async function getSubscriptionBy(column, value) {
  if (!value) return null
  const rows = await supaFetch(
    `support_subscriptions?${column}=eq.${encodeURIComponent(value)}&select=*&limit=1`)
  return Array.isArray(rows) ? rows[0] || null : null
}
export const getSubscriptionById = (id) => getSubscriptionBy('id', id)
export const getSubscriptionByReference = (ref) => getSubscriptionBy('external_reference', ref)
export const getSubscriptionByProviderId = (id) => getSubscriptionBy('provider_subscription_id', id)

export async function listUserSubscriptions(userId) {
  const rows = await supaFetch(
    `support_subscriptions?user_id=eq.${encodeURIComponent(userId)}&select=*&order=created_at.desc&limit=10`)
  return Array.isArray(rows) ? rows : []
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
  // Pagamento de assinatura: a external_reference é a da assinatura e se
  // repete todo mês — nunca pode cair no fluxo Pix (sobrescreveria a
  // mesma linha). Cada cobrança vira uma contribuição própria.
  const byProvider = payment?.id
    ? await getContributionByProviderPaymentId(String(payment.id)).catch(() => null) : null
  if (byProvider?.kind === 'subscription') {
    return applyPaymentToContribution(byProvider, payment)
  }
  const subscription = reference
    ? await getSubscriptionByReference(reference).catch(() => null) : null
  if (subscription) return syncSubscriptionPayment(subscription, payment)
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
export async function authenticatedUser(req) {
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
    return user?.id ? { id: user.id, email: user.email || '' } : null
  } catch { return null }
}

export async function optionalUserId(req) {
  return (await authenticatedUser(req))?.id || null
}

// Resumo sanitizado de erro do Mercado Pago (só códigos/mensagens do
// provedor, sem segredos nem dados pessoais) para log/diagnóstico.
export function mpErrorSummary(data) {
  const clean = (v) => String(v ?? '')
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[email]')
    .replace(/\b\d{6,}\b/g, '[num]')
    .slice(0, 160)
  const parts = []
  const push = (code, message) => {
    const text = [clean(code), clean(message)].filter(Boolean).join(': ')
    if (text && !parts.includes(text)) parts.push(text)
  }
  if (Array.isArray(data?.errors)) {
    for (const e of data.errors.slice(0, 5)) {
      if (typeof e === 'string') push('', e)
      else {
        push(e?.code || e?.error || e?.type, e?.message || e?.description)
        const details = Array.isArray(e?.details) ? e.details : [e?.details, e?.property, e?.path]
        for (const d of details) if (d) push('', typeof d === 'string' ? d : JSON.stringify(d))
      }
    }
  }
  if (Array.isArray(data?.cause)) {
    for (const c of data.cause.slice(0, 5)) {
      if (typeof c === 'string') push('', c)
      else push(c?.code, c?.description || c?.message)
    }
  }
  push(data?.error, data?.message)
  push('', data?.status_detail)
  return parts.join(' | ').slice(0, 400)
}

export const publicContribution = (row) => row && ({
  reference: row.external_reference,
  status: row.status,
  amount: Number(row.amount),
  netAmount: row.net_amount === null || row.net_amount === undefined ? null : Number(row.net_amount),
  approvedAt: row.approved_at || null,
  expiresAt: row.expires_at || null,
})

// ---------- sincronização de assinatura/cobrança recorrente ----------
// Fonte da verdade é sempre a API do Mercado Pago (GET /preapproval/{id},
// GET /authorized_payments/{id}, GET /v1/payments/{id}); o webhook só
// avisa que algo mudou. Cada cobrança mensal vira UMA contribuição
// (kind='subscription') com external_reference determinística, então
// webhook repetido, reconciliação e evento payment nunca duplicam no
// contador/barrinhas/ranking/selos.

const SUBSCRIPTION_STATUS_MAP = {
  pending: 'pending', authorized: 'authorized', paused: 'paused',
  cancelled: 'cancelled', canceled: 'cancelled',
}

export async function syncPreapproval(preapproval, { reconcileCharges = true } = {}) {
  if (!preapproval?.id) return null
  let subscription = await getSubscriptionByProviderId(String(preapproval.id)).catch(() => null)
  if (!subscription && preapproval.external_reference) {
    subscription = await getSubscriptionByReference(String(preapproval.external_reference)).catch(() => null)
  }
  if (!subscription) return null
  const status = SUBSCRIPTION_STATUS_MAP[preapproval.status] || subscription.status
  const amount = money(preapproval.auto_recurring?.transaction_amount)
  const patch = {
    provider_subscription_id: String(preapproval.id),
    provider_status: String(preapproval.status || ''),
    status,
    last_synced_at: new Date().toISOString(),
  }
  if (amount && amount >= 1 && amount <= 500) patch.amount = amount
  if (preapproval.next_payment_date) patch.next_payment_date = preapproval.next_payment_date
  if (preapproval.init_point) patch.checkout_url = String(preapproval.init_point)
  if (status === 'cancelled' && !subscription.cancelled_at) {
    patch.cancelled_at = preapproval.last_modified || new Date().toISOString()
  }
  subscription = await updateSubscription(subscription.id, patch).catch(() => subscription) || subscription
  if (reconcileCharges && status !== 'pending') {
    const { ok, data } = await mpFetch(
      `/authorized_payments/search?preapproval_id=${encodeURIComponent(preapproval.id)}&limit=50`)
      .catch(() => ({ ok: false, data: null }))
    const charges = ok && Array.isArray(data?.results) ? data.results : []
    for (const charge of charges) {
      await syncAuthorizedPayment(charge).catch(() => null)
    }
    subscription = await getSubscriptionById(subscription.id).catch(() => subscription) || subscription
  }
  return subscription
}

export async function fetchAndSyncPreapproval(preapprovalId) {
  const { ok, status, data } = await mpFetch(`/preapproval/${encodeURIComponent(preapprovalId)}`)
  if (!ok || !data) {
    console.error('support mp get preapproval error', status)
    return null
  }
  return syncPreapproval(data)
}

async function applyPaymentToContribution(row, payment) {
  const gross = money(payment.transaction_amount)
  const { net, fee } = extractNetFee(payment, gross)
  const patch = {
    provider_status: String(payment.status || ''),
    provider_status_detail: String(payment.status_detail || ''),
    status: LEGACY_STATUS_MAP[payment.status] || 'pending',
  }
  if (payment.id) patch.provider_payment_id = String(payment.id)
  if (gross) patch.amount = gross
  if (net !== undefined && net !== null) patch.net_amount = net
  if (fee !== undefined && fee !== null) patch.fee_amount = fee
  if (patch.status === 'approved') {
    patch.approved_at = payment.date_approved || row.approved_at || new Date().toISOString()
  }
  return applySync(row.external_reference, patch)
}

async function upsertSubscriptionContribution(subscription, reference, fields) {
  const existing = await getContribution(reference).catch(() => null)
  if (existing) {
    const patch = { ...fields }
    if (patch.net_amount === undefined && existing.net_amount != null) delete patch.net_amount
    if (patch.fee_amount === undefined && existing.fee_amount != null) delete patch.fee_amount
    if (patch.status === 'approved' && existing.approved_at) patch.approved_at = existing.approved_at
    return updateContribution(reference, patch)
  }
  try {
    return await insertContribution({
      user_id: subscription.user_id,
      supporter_name: subscription.supporter_name,
      supporter_email: subscription.supporter_email,
      message: subscription.message || '',
      public_display: subscription.display_mode !== 'anon',
      display_mode: subscription.display_mode || 'anon',
      kind: 'subscription',
      subscription_id: subscription.id,
      external_reference: reference,
      ...fields,
    })
  } catch {
    // Corrida entre webhook e reconciliação: a linha já nasceu, atualiza.
    const raced = await getContribution(reference).catch(() => null)
    if (raced) return updateContribution(reference, fields)
    throw new Error('subscription_contribution_failed')
  }
}

// Cobrança recorrente (authorized_payment/fatura da assinatura).
export async function syncAuthorizedPayment(charge, knownPayment = null) {
  if (!charge?.id || !charge?.preapproval_id) return null
  let subscription = await getSubscriptionByProviderId(String(charge.preapproval_id)).catch(() => null)
  if (!subscription) {
    const { ok, data } = await mpFetch(`/preapproval/${encodeURIComponent(charge.preapproval_id)}`)
      .catch(() => ({ ok: false, data: null }))
    if (ok && data) subscription = await syncPreapproval(data, { reconcileCharges: false }).catch(() => null)
  }
  if (!subscription) return null

  const summary = charge.payment || {}
  let payment = knownPayment
  if (!payment && summary.id) {
    const got = await mpFetch(`/v1/payments/${encodeURIComponent(summary.id)}`)
      .catch(() => ({ ok: false, data: null }))
    if (got.ok && got.data) payment = got.data
  }
  const paymentStatus = String(payment?.status || summary.status || '')
  const gross = money(payment?.transaction_amount ?? charge.transaction_amount) || Number(subscription.amount)
  const { net, fee } = payment ? extractNetFee(payment, gross) : {}
  const status = paymentStatus
    ? (LEGACY_STATUS_MAP[paymentStatus] || 'pending')
    : 'pending' // scheduled/recycling: ainda vai cobrar/repetir
  const fields = {
    amount: gross,
    status,
    provider_authorized_payment_id: String(charge.id),
    provider_status: paymentStatus || String(charge.status || ''),
    provider_status_detail: String(payment?.status_detail || summary.status_detail
      || charge.rejection_code || ''),
  }
  const paymentId = payment?.id || summary.id
  if (paymentId) fields.provider_payment_id = String(paymentId)
  if (net !== undefined && net !== null) fields.net_amount = net
  if (fee !== undefined && fee !== null) fields.fee_amount = fee
  if (status === 'approved') {
    fields.approved_at = payment?.date_approved || charge.debit_date || new Date().toISOString()
  }
  const row = await upsertSubscriptionContribution(
    subscription, `subscription:${subscription.id}:${charge.id}`, fields)

  await updateSubscription(subscription.id, {
    last_payment_status: fields.provider_status,
    last_payment_status_detail: fields.provider_status_detail,
    last_payment_at: fields.approved_at || charge.debit_date || charge.last_modified || null,
    last_synced_at: new Date().toISOString(),
  }).catch(() => null)
  return row
}

export async function fetchAndSyncAuthorizedPayment(chargeId) {
  const { ok, status, data } = await mpFetch(`/authorized_payments/${encodeURIComponent(chargeId)}`)
  if (!ok || !data) {
    console.error('support mp get authorized payment error', status)
    return null
  }
  return syncAuthorizedPayment(data)
}

// Evento payment de uma cobrança recorrente (sem passar pela fatura):
// tenta achar a fatura pelo payment_id; sem fatura, registra a cobrança
// direto, também com referência determinística.
export async function syncSubscriptionPayment(subscription, payment) {
  if (!subscription || !payment?.id) return null
  const { ok, data } = await mpFetch(
    `/authorized_payments/search?payment_id=${encodeURIComponent(payment.id)}&limit=5`)
    .catch(() => ({ ok: false, data: null }))
  const charge = ok && Array.isArray(data?.results) ? data.results[0] : null
  if (charge) return syncAuthorizedPayment(charge, payment)
  const gross = money(payment.transaction_amount) || Number(subscription.amount)
  const { net, fee } = extractNetFee(payment, gross)
  const status = LEGACY_STATUS_MAP[payment.status] || 'pending'
  const fields = {
    amount: gross,
    status,
    provider_payment_id: String(payment.id),
    provider_status: String(payment.status || ''),
    provider_status_detail: String(payment.status_detail || ''),
  }
  if (net !== undefined && net !== null) fields.net_amount = net
  if (fee !== undefined && fee !== null) fields.fee_amount = fee
  if (status === 'approved') fields.approved_at = payment.date_approved || new Date().toISOString()
  const row = await upsertSubscriptionContribution(
    subscription, `subscription:${subscription.id}:payment:${payment.id}`, fields)
  await updateSubscription(subscription.id, {
    last_payment_status: fields.provider_status,
    last_payment_status_detail: fields.provider_status_detail,
    last_payment_at: fields.approved_at || payment.date_created || null,
    last_synced_at: new Date().toISOString(),
  }).catch(() => null)
  return row
}

export const publicSubscription = (row) => row && ({
  id: row.id,
  reference: row.external_reference,
  status: row.status,
  amount: Number(row.amount),
  displayMode: row.display_mode || 'anon',
  checkoutUrl: row.status === 'pending' ? (row.checkout_url || '') : '',
  nextPaymentDate: row.next_payment_date || null,
  lastPaymentStatus: row.last_payment_status || '',
  lastPaymentStatusDetail: row.last_payment_status_detail || '',
  lastPaymentAt: row.last_payment_at || null,
  cancelledAt: row.cancelled_at || null,
  createdAt: row.created_at || null,
})
