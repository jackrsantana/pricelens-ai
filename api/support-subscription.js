// Assinatura mensal de apoio via Mercado Pago (preapproval sem plano,
// status pending + checkout init_point: o cartão é cadastrado na página
// do Mercado Pago, nunca passa por aqui). Valor mensal escolhido pelo
// apoiador (R$ 1 a R$ 500), cancelável a qualquer hora pelo próprio
// apoiador logado (PUT /preapproval/{id} status cancelled).
// Assinar exige conta no PriceLens.AI: é a conta que prova a posse na
// hora de gerenciar/cancelar. Cobranças pagas entram no contador pelo
// webhook/reconciliação (api/_support.js), sem duplicar.
import { randomUUID } from 'node:crypto'
import {
  supportConfigured, supportConfig, authenticatedUser, mpFetch, mpErrorSummary,
  insertSubscription, updateSubscription, listUserSubscriptions,
  getSubscriptionById, fetchAndSyncPreapproval, publicSubscription,
} from './_support.js'

const attempts = new Map() // ip/email -> [timestamps]
function rateLimited(key) {
  const now = Date.now()
  const list = (attempts.get(key) || []).filter((t) => now - t < 10 * 60e3)
  list.push(now)
  attempts.set(key, list)
  if (attempts.size > 500) attempts.delete(attempts.keys().next().value)
  return list.length > 6
}

const siteBase = () => (process.env.PUBLIC_SITE_URL || 'https://pricelens-ai-blue.vercel.app')
  .replace(/\/$/, '')

async function requireUser(req, res) {
  const user = await authenticatedUser(req)
  if (!user) {
    res.status(401).json({
      error: 'Entre na sua conta do PriceLens.AI para assinar o apoio mensal — é a conta que permite cancelar quando quiser.',
      code: 'login_required',
    })
    return null
  }
  return user
}

async function createSubscription(req, res, user) {
  const body = req.body || {}
  if (body.website) return res.status(400).json({ error: 'Não foi possível criar a assinatura.' })
  const amount = Math.round(Number(String(body.amount ?? '').replace(',', '.')) * 100) / 100
  const name = String(body.name || '').trim().slice(0, 80)
  const email = String(body.email || user.email || '').trim().toLowerCase().slice(0, 120)
  const message = String(body.message || '').trim().slice(0, 280)
  const displayMode = ['anon', 'first', 'full'].includes(body.displayMode)
    ? body.displayMode : 'anon'
  if (!Number.isFinite(amount) || amount < 1 || amount > 500) {
    return res.status(400).json({ error: 'Escolha um valor mensal entre R$ 1,00 e R$ 500,00.' })
  }
  if (name.length < 2) return res.status(400).json({ error: 'Informe seu nome para apoiar.' })
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Informe um e-mail válido — use o mesmo e-mail da conta do Mercado Pago no checkout, senão a cobrança é recusada.' })
  }
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'sem-ip'
  if (rateLimited(`${ip}|${email}`)) {
    return res.status(429).json({ error: 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.' })
  }

  // Uma assinatura viva por conta: evita cobrança mensal duplicada por
  // clique repetido. Quem já assina gerencia/cancela a existente.
  const mine = await listUserSubscriptions(user.id).catch(() => [])
  const alive = mine.find((s) => ['pending', 'authorized', 'paused'].includes(s.status))
  if (alive) {
    return res.status(409).json({
      error: alive.status === 'pending'
        ? 'Você já tem uma assinatura aguardando a conclusão no Mercado Pago. Continue por ela ou cancele para criar outra.'
        : 'Você já tem um apoio mensal ativo. Para mudar o valor, cancele a assinatura atual e assine de novo com o novo valor.',
      code: 'subscription_exists',
      subscription: publicSubscription(alive),
    })
  }

  const reference = randomUUID()
  let subscription
  try {
    subscription = await insertSubscription({
      user_id: user.id,
      supporter_name: name,
      supporter_email: email,
      message,
      public_display: displayMode !== 'anon',
      display_mode: displayMode,
      amount,
      status: 'pending',
      external_reference: reference,
    })
  } catch {
    return res.status(502).json({ error: 'Não consegui registrar a assinatura agora. Tente de novo em instantes.' })
  }

  const { ok, status, data } = await mpFetch('/preapproval', {
    method: 'POST',
    idempotencyKey: reference,
    body: {
      reason: 'Apoio mensal ao PriceLens.AI',
      external_reference: reference,
      payer_email: email,
      auto_recurring: {
        frequency: 1,
        frequency_type: 'months',
        transaction_amount: amount,
        currency_id: 'BRL',
      },
      back_url: `${siteBase()}/?apoio=assinatura`,
      status: 'pending',
    },
  }).catch(() => ({ ok: false, status: 0, data: null }))

  if (!ok || !data?.id || !data?.init_point) {
    const summary = mpErrorSummary(data)
    console.error('support mp create preapproval error', status, summary || '(sem detalhe do MP)')
    await updateSubscription(subscription.id, {
      status: 'cancelled',
      provider_status: String(data?.status || ''),
      provider_status_detail: `create_failed${summary ? `: ${summary}` : ''}`.slice(0, 240),
      cancelled_at: new Date().toISOString(),
    }).catch(() => {})
    return res.status(502).json({
      error: 'O Mercado Pago não criou a assinatura agora. Confira os dados e tente de novo em instantes.',
    })
  }

  const updated = await updateSubscription(subscription.id, {
    provider_subscription_id: String(data.id),
    provider_status: String(data.status || 'pending'),
    status: data.status === 'authorized' ? 'authorized' : 'pending',
    checkout_url: String(data.init_point),
    next_payment_date: data.next_payment_date || null,
    last_synced_at: new Date().toISOString(),
  }).catch(() => subscription)

  return res.status(200).json({
    subscription: publicSubscription(updated || subscription),
    initPoint: String(data.init_point),
  })
}

async function mySubscriptions(req, res, user) {
  let rows = await listUserSubscriptions(user.id).catch(() => null)
  if (!rows) return res.status(502).json({ error: 'Não consegui consultar sua assinatura agora.' })
  // Reconcilia com o Mercado Pago se o webhook atrasar (no máximo a cada
  // minuto por assinatura, ou na hora com ?refresh=1 na volta do checkout).
  const refresh = String(req.query?.refresh || '') === '1'
  for (const row of rows) {
    if (!row.provider_subscription_id || row.status === 'cancelled') continue
    const stale = !row.last_synced_at
      || Date.now() - Date.parse(row.last_synced_at) > 60e3
    if (refresh || stale) {
      await fetchAndSyncPreapproval(row.provider_subscription_id).catch(() => null)
    }
  }
  rows = await listUserSubscriptions(user.id).catch(() => rows)
  return res.status(200).json({ subscriptions: rows.map(publicSubscription) })
}

async function cancelSubscription(req, res, user) {
  const id = String(req.body?.id || '')
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return res.status(400).json({ error: 'Assinatura inválida.' })
  }
  const subscription = await getSubscriptionById(id).catch(() => null)
  if (!subscription || subscription.user_id !== user.id) {
    return res.status(404).json({ error: 'Assinatura não encontrada na sua conta.' })
  }
  if (subscription.status === 'cancelled') {
    return res.status(200).json({ subscription: publicSubscription(subscription), alreadyCancelled: true })
  }
  if (!subscription.provider_subscription_id) {
    const updated = await updateSubscription(subscription.id, {
      status: 'cancelled', cancelled_at: new Date().toISOString(),
    }).catch(() => subscription)
    return res.status(200).json({ subscription: publicSubscription(updated || subscription) })
  }
  // Valor oficial atual é 'cancelled'; contas/fluxos antigos aceitavam
  // 'canceled' — tenta o oficial e só cai para o antigo se ele recusar.
  let attempt = await mpFetch(`/preapproval/${encodeURIComponent(subscription.provider_subscription_id)}`, {
    method: 'PUT', body: { status: 'cancelled' },
  }).catch(() => ({ ok: false, status: 0, data: null }))
  if (!attempt.ok) {
    attempt = await mpFetch(`/preapproval/${encodeURIComponent(subscription.provider_subscription_id)}`, {
      method: 'PUT', body: { status: 'canceled' },
    }).catch(() => attempt)
  }
  if (!attempt.ok) {
    const summary = mpErrorSummary(attempt.data)
    console.error('support mp cancel preapproval error', attempt.status, summary || '(sem detalhe do MP)')
    // Confere o estado real antes de dizer que falhou: pode já estar
    // cancelada no Mercado Pago (ex.: cancelou direto por lá).
    const synced = await fetchAndSyncPreapproval(subscription.provider_subscription_id).catch(() => null)
    if (synced?.status === 'cancelled') {
      return res.status(200).json({ subscription: publicSubscription(synced) })
    }
    return res.status(502).json({
      error: 'O Mercado Pago não confirmou o cancelamento agora. Tente de novo em instantes — sua assinatura continua como estava.',
    })
  }
  const synced = await fetchAndSyncPreapproval(subscription.provider_subscription_id).catch(() => null)
  const updated = synced || await updateSubscription(subscription.id, {
    status: 'cancelled',
    provider_status: 'cancelled',
    cancelled_at: new Date().toISOString(),
    last_synced_at: new Date().toISOString(),
  }).catch(() => subscription)
  return res.status(200).json({ subscription: publicSubscription(updated) })
}

export default async function handler(req, res) {
  if (!supportConfigured() || !supportConfig().supaAnonKey) {
    return res.status(501).json({
      error: 'O canal de apoio ainda está em configuração.',
      code: 'support_not_configured',
    })
  }
  const user = await requireUser(req, res)
  if (!user) return
  if (req.method === 'GET') return mySubscriptions(req, res, user)
  if (req.method === 'POST' && req.body?.action === 'cancel') {
    return cancelSubscription(req, res, user)
  }
  if (req.method === 'POST') return createSubscription(req, res, user)
  return res.status(405).json({ error: 'Método não permitido.' })
}
