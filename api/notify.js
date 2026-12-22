// Motor de avisos: desejo atingido + folheto novo (para quem optou).
// Chamado pelo site após o admin salvar folheto/ofertas (scope=all, só admin)
// e após o usuário cadastrar desejo (scope=self, só os próprios desejos).
// Anti-spam: user_notifications tem dedupe_key único por usuário — o mesmo
// desejo+oferta (ou folheto) nunca gera segundo aviso, mesmo com syncs repetidos.
import { requireUser, svc, sendPush, serviceKey } from './_push.js'
import { canonicalProduct, canonicalQty } from '../src/normalize.js'

const todaySP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
const money = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const isValidOffer = (o) => !o.valid_until || String(o.valid_until).slice(0, 10) >= todaySP()

function wishMatchesOffer(w, o) {
  if (!isValidOffer(o)) return false
  const term = canonicalProduct(w.term)
  if (!term || !canonicalProduct(o.product, o.brand, o.qty, o.unit).includes(term)) return false
  if (w.qty) {
    const a = canonicalQty(w.qty, w.unit || 'un')
    const b = canonicalQty(o.qty, o.unit)
    if (a.unit !== b.unit || a.qty !== b.qty) return false
  }
  if (w.max_price && Number(o.price) > Number(w.max_price)) return false
  return true
}

// Cria o aviso dentro do sistema; só manda push se o aviso é novo.
async function notifyOnce(subsByUser, { userId, kind, title, body, url, dedupeKey, pref }) {
  const ins = await svc('user_notifications?on_conflict=user_id,dedupe_key', {
    method: 'POST',
    headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
    body: JSON.stringify({ user_id: userId, kind, title, body, url, dedupe_key: dedupeKey }),
  })
  if (!ins.ok || !Array.isArray(ins.data) || !ins.data.length) return false
  const subs = (subsByUser.get(userId) || []).filter((s) => s[pref])
  await sendPush(subs, { title, body, url, tag: dedupeKey })
  return true
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' })
  const gate = await requireUser(req).catch(() => ({ error: 'Falha ao validar a sessão.', status: 401 }))
  if (gate.error) return res.status(gate.status).json({ error: gate.error })
  if (!serviceKey()) return res.status(501).json({ error: 'Avisos ainda não configurados no servidor.' })

  const scope = req.body?.scope === 'self' ? 'self' : 'all'
  if (scope === 'all' && gate.role !== 'admin') {
    return res.status(403).json({ error: 'Somente o administrador dispara avisos para todos.' })
  }

  try {
    const since = new Date(Date.now() - 7 * 864e5).toISOString()
    const [wishesR, offersR, marketsR, subsR, flyersR] = await Promise.all([
      svc(`wishes?select=*${scope === 'self' ? `&user_id=eq.${gate.user.id}` : ''}`),
      svc(`offers?select=*&created_at=gte.${since}&order=price.asc&limit=2000`),
      svc('markets?select=id,name'),
      svc('push_subscriptions?select=*'),
      scope === 'all'
        ? svc(`flyers?select=id,market_id,title,valid_until,created_at&created_at=gte.${since}`)
        : Promise.resolve({ data: [] }),
    ])
    const wishes = wishesR.data || []
    const offers = offersR.data || []
    const marketName = new Map((marketsR.data || []).map((m) => [m.id, m.name]))
    const subsByUser = new Map()
    for (const s of subsR.data || []) {
      if (!subsByUser.has(s.user_id)) subsByUser.set(s.user_id, [])
      subsByUser.get(s.user_id).push(s)
    }

    let created = 0
    // Desejos: melhor oferta que casa, um aviso por desejo+oferta.
    for (const w of wishes) {
      const matches = offers.filter((o) => wishMatchesOffer(w, o))
        .sort((a, b) => Number(a.price) - Number(b.price))
      if (!matches.length) continue
      const o = matches[0]
      const ok = await notifyOnce(subsByUser, {
        userId: w.user_id, kind: 'wish', pref: 'notify_wishes',
        title: '🔎 Desejo encontrado!',
        body: `${w.term} por ${money(o.price)} no ${marketName.get(o.market_id) || 'mercado'}${o.valid_until ? `, válido até ${String(o.valid_until).slice(0, 10).split('-').reverse().join('/')}` : ''}.`,
        url: '/?view=lista',
        dedupeKey: `wish:${w.id}:${o.id}`,
      })
      if (ok) created++
    }
    // Folheto novo: só para quem ativou essa preferência no aparelho.
    if (scope === 'all') {
      const optedIn = new Set((subsR.data || []).filter((s) => s.notify_flyers).map((s) => s.user_id))
      for (const f of flyersR.data || []) {
        for (const userId of optedIn) {
          const ok = await notifyOnce(subsByUser, {
            userId, kind: 'flyer', pref: 'notify_flyers',
            title: '📰 Folheto novo no PriceLens.AI',
            body: `Chegaram ofertas novas do ${marketName.get(f.market_id) || 'mercado'}. Vem conferir os preços!`,
            url: '/?view=folhetos',
            dedupeKey: `flyer:${f.id}`,
          })
          if (ok) created++
        }
      }
    }
    return res.status(200).json({ ok: true, created })
  } catch (e) {
    console.error('notify', e)
    return res.status(502).json({ error: 'Não consegui processar os avisos agora.' })
  }
}
