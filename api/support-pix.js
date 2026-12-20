// Cria uma order Pix de apoio no Mercado Pago (API de Orders,
// POST /v1/orders) e devolve QR + copia e cola. O access token fica só
// no servidor; o navegador recebe apenas o Pix. A notificação vem pelo
// webhook configurado na aplicação (evento Order), não por notification_url.
import { randomUUID } from 'node:crypto'
import {
  supportConfigured, insertContribution, updateContribution,
  mpFetch, optionalUserId, publicContribution,
} from './_support.js'

// Resumo sanitizado do erro do Mercado Pago para log/diagnóstico:
// só códigos e mensagens do provedor, sem segredos nem dados pessoais.
function mpErrorSummary(data) {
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

const attempts = new Map() // ip/email -> [timestamps] (limite simples por instância)
function rateLimited(key) {
  const now = Date.now()
  const list = (attempts.get(key) || []).filter((t) => now - t < 10 * 60e3)
  list.push(now)
  attempts.set(key, list)
  if (attempts.size > 500) attempts.delete(attempts.keys().next().value)
  return list.length > 6
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' })
  if (!supportConfigured()) {
    return res.status(501).json({
      error: 'O canal de apoio ainda está em configuração.',
      code: 'support_not_configured',
    })
  }
  const body = req.body || {}
  if (body.website) return res.status(400).json({ error: 'Não foi possível gerar o Pix.' }) // honeypot

  const amount = Math.round(Number(String(body.amount ?? '').replace(',', '.')) * 100) / 100
  const name = String(body.name || '').trim().slice(0, 80)
  const email = String(body.email || '').trim().toLowerCase().slice(0, 120)
  const message = String(body.message || '').trim().slice(0, 280)
  // Como o apoiador quer aparecer no ranking: 'anon' (padrão seguro),
  // 'first' (só primeiro nome) ou 'full' (nome completo, opt-in explícito).
  const displayMode = ['anon', 'first', 'full'].includes(body.displayMode)
    ? body.displayMode : (body.publicDisplay === true ? 'first' : 'anon')

  if (!Number.isFinite(amount) || amount < 1 || amount > 500) {
    return res.status(400).json({ error: 'Escolha um valor entre R$ 1,00 e R$ 500,00.' })
  }
  if (name.length < 2) return res.status(400).json({ error: 'Informe seu nome para apoiar.' })
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Informe um e-mail válido — o Mercado Pago pede para gerar o Pix.' })
  }
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'sem-ip'
  if (rateLimited(`${ip}|${email}`)) {
    return res.status(429).json({ error: 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.' })
  }

  const reference = randomUUID()
  // O MP exige validade do Pix entre 30 min e 30 dias a partir da emissão;
  // com exatamente 30 min, a requisição chega lá já abaixo do mínimo e
  // volta 400. Usamos 35 min de margem (tela promete "cerca de 30").
  const expiresAt = new Date(Date.now() + 35 * 60e3)
  let contribution
  try {
    contribution = await insertContribution({
      user_id: await optionalUserId(req),
      supporter_name: name,
      supporter_email: email,
      message,
      public_display: displayMode !== 'anon',
      display_mode: displayMode,
      amount,
      status: 'pending',
      external_reference: reference,
      expires_at: expiresAt.toISOString(),
    })
  } catch {
    return res.status(502).json({ error: 'Não consegui registrar o apoio agora. Tente de novo em instantes.' })
  }

  const [firstName, ...rest] = name.split(/\s+/)
  const amountText = amount.toFixed(2) // Orders API: valores como string "50.00"
  const { ok, status, data } = await mpFetch('/v1/orders', {
    method: 'POST',
    idempotencyKey: reference,
    body: {
      type: 'online',
      external_reference: reference,
      total_amount: amountText,
      description: 'Apoio ao PriceLens.AI',
      processing_mode: 'automatic',
      // Sem expiration_time no nível da order: a referência oficial diz
      // que ele é só para processing_mode=manual e não deve ser enviado
      // em automatic (era a causa do 400 unsupported_properties).
      // A validade do Pix vai na transação (expiration_time PT35M).
      payer: {
        email,
        first_name: firstName,
        last_name: rest.join(' ') || firstName,
      },
      transactions: {
        payments: [{
          amount: amountText,
          // Só a duração: enviar também date_of_expiration junto gerou
          // 400 unsupported_properties. A data volta na resposta.
          expiration_time: 'PT35M',
          payment_method: { id: 'pix', type: 'bank_transfer' },
        }],
      },
    },
  }).catch(() => ({ ok: false, status: 0, data: null }))

  const payment = data?.transactions?.payments?.find((x) => x?.payment_method?.id === 'pix')
    || data?.transactions?.payments?.[0]
  const method = payment?.payment_method
  if (!ok || !data?.id || !method?.qr_code) {
    const summary = mpErrorSummary(data)
    console.error('support mp create order error', status, summary || '(sem detalhe do MP)')
    await updateContribution(reference, {
      status: 'rejected',
      provider_status: String(data?.status || ''),
      provider_status_detail: `create_failed${summary ? `: ${summary}` : ''}`.slice(0, 240),
    }).catch(() => {})
    return res.status(502).json({
      error: 'O Mercado Pago não gerou o Pix agora. Confira os dados e tente de novo em instantes.',
    })
  }

  const providerExpiresAt = payment.date_of_expiration
    && Number.isFinite(Date.parse(payment.date_of_expiration))
    ? new Date(payment.date_of_expiration).toISOString() : expiresAt.toISOString()
  const updated = await updateContribution(reference, {
    provider_payment_id: String(data.id),
    provider_status: String(data.status || payment.status || 'action_required'),
    provider_status_detail: String(data.status_detail || payment.status_detail || ''),
    expires_at: providerExpiresAt,
  }).catch(() => contribution)

  return res.status(200).json({
    ...publicContribution(updated || contribution),
    expiresAt: providerExpiresAt,
    qrCode: method.qr_code,
    qrCodeBase64: method.qr_code_base64 || '',
    ticketUrl: method.ticket_url || '',
  })
}
