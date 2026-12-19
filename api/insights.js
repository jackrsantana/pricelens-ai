// Insights estratégicos de economia com IA (Google Gemini).
// Recebe só um resumo agregado de preços públicos (sem dados pessoais),
// com cache em memória por hash para não gastar a chave à toa.
import { createHash } from 'node:crypto'

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash'
const FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.6-flash']
const cache = new Map() // hash -> { at, insights }
const CACHE_MS = 6 * 3600e3

const PROMPT = `Você é o analista de economia do PriceLens.AI, comparador de preços de mercados de São Gotardo, MG.
Com base SOMENTE no resumo JSON de preços vigentes abaixo, gere insights estratégicos curtos para o consumidor decidir onde comprar.
Responda SOMENTE com JSON válido: {"insights": ["...", "..."]}
Regras:
- De 3 a 6 insights, cada um com no máximo 220 caracteres, em português brasileiro direto.
- Use apenas números presentes no resumo; nunca invente preço, mercado ou validade.
- Cubra, quando os dados permitirem: onde comprar o quê (mercado mais barato no geral e por produto), maior economia em R$ e %, categoria com maior diferença, ofertas vencendo em breve que valem aproveitar, e estratégia (concentrar num mercado x dividir a lista).
- Se houver um mercado só, diga isso com honestidade e destaque os melhores preços atuais e o que vence em breve.
- Sem saudação, sem repetir o mesmo dado em dois insights.`

function sanitize(value, depth = 0) {
  if (depth > 4) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') return value.slice(0, 90)
  if (typeof value === 'boolean' || value === null) return value
  if (Array.isArray(value)) return value.slice(0, 40).map((v) => sanitize(v, depth + 1))
  if (value && typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value).slice(0, 30)) out[String(k).slice(0, 40)] = sanitize(v, depth + 1)
    return out
  }
  return null
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' })
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) return res.status(501).json({ error: 'Insights com IA ainda não ativados.', code: 'ai_not_configured' })
  const summary = sanitize(req.body?.summary)
  if (!summary || typeof summary !== 'object' || !summary.ofertasVigentes) {
    return res.status(400).json({ error: 'Resumo de ofertas vazio.' })
  }
  const payload = JSON.stringify(summary)
  if (payload.length > 30000) return res.status(413).json({ error: 'Resumo muito grande.' })
  const hash = createHash('sha256').update(payload).digest('hex')
  const hit = cache.get(hash)
  if (hit && Date.now() - hit.at < CACHE_MS) {
    return res.status(200).json({ insights: hit.insights, cached: true })
  }
  const body = JSON.stringify({
    contents: [{ parts: [{ text: `${PROMPT}\n\nResumo:\n${payload}` }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.3, maxOutputTokens: 900 },
  })
  try {
    for (const model of [MODEL, ...FALLBACK_MODELS]) {
      let r
      try {
        r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, body, signal: AbortSignal.timeout(18000) })
      } catch (e) {
        console.error('Gemini insights timeout/erro', model, e?.name || e)
        continue
      }
      if (!r.ok) {
        console.error('Gemini insights error', model, r.status)
        if ([404, 429, 500, 502, 503].includes(r.status)) continue
        break
      }
      const data = await r.json()
      const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || ''
      let parsed
      try { parsed = JSON.parse(text) } catch { continue }
      const insights = Array.isArray(parsed.insights)
        ? parsed.insights.map((i) => String(i).trim()).filter(Boolean).slice(0, 6) : []
      if (!insights.length) continue
      cache.set(hash, { at: Date.now(), insights })
      if (cache.size > 50) cache.delete(cache.keys().next().value)
      return res.status(200).json({ insights, model })
    }
    return res.status(502).json({ error: 'A IA não conseguiu gerar insights agora.' })
  } catch (e) {
    console.error('insights', e?.name || e)
    return res.status(502).json({ error: 'A IA não conseguiu gerar insights agora.' })
  }
}
