// Extração de folheto com IA de visão (Google Gemini).
// Só admin autenticado no Supabase pode chamar — a chave nunca vai ao cliente.
// Env vars na Vercel: GEMINI_API_KEY (obrigatória),
// SUPABASE_URL e SUPABASE_ANON_KEY (ou as VITE_ já existentes).

import { applyQuantityGuard } from '../src/quantity-guard.js'
import { variantMissingAlert } from '../src/normalize.js'
import { CATEGORIES, classifyOffer } from '../src/offer-categories.js'

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash'
const FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.6-flash']

const PROMPT = `Você lê uma página de folheto de supermercado brasileiro e extrai as ofertas.
Responda SOMENTE com JSON válido, neste formato exato:
{
  "marketName": "nome do mercado impresso no folheto ou \\"\\"",
  "address": "endereço impresso do mercado ou \\"\\"",
  "validFrom": "AAAA-MM-DD ou \\"\\"",
  "validUntil": "AAAA-MM-DD ou \\"\\"",
  "offers": [
    {
      "product": "tipo do produto normalizado, sem a marca (ex.: Refrigerante, Arroz tipo 1, Leite integral, Café torrado e moído)",
      "brand": "marca ou \\"\\"",
      "qty": 2,
      "unit": "kg|g|L|ml|un",
      "price": 8.99,
      "oldPrice": 11.99,
      "condicao": "condição impressa do preço ou \"\"",
      "alerta": "incerteza de peso/quantidade ou \"\"",
      "categoria": "categoria principal do vocabulário controlado abaixo, ou \\"\\"",
      "texto": "transcrição literal da linha do produto como impressa (nome, variante, marca e quantidade), ou \"\"",
      "box_2d": [0, 0, 0, 0]
    }
  ]
}
Regras:
- Extraia TODAS as ofertas com preço visível na página. Não invente preço, produto nem validade: o que não estiver legível, omita a oferta.
- product é o TIPO do produto para comparar entre mercados ignorando a marca: "Ref. Guaraná Antarctica 2L" vira product "Refrigerante", brand "Guaraná Antarctica", qty 2, unit "L". "Coca-Cola 2L" vira product "Refrigerante", brand "Coca-Cola".
- Expanda abreviações de folheto (ref. = refrigerante, pct = pacote, un = unidade).
- Fruta/hortifruti com nome de sabor NÃO é refrigerante: "Uva Vitória 500g", "Cereja BJ 250g", "Manga Palmer kg" e "Abacaxi un" mantêm o nome da fruta como product. Só vira "Refrigerante" com contexto de bebida (ref./refrigerante, marca de refrigerante, garrafa/lata com volume em L/ml). "Suco de uva 1L" é product "Suco de uva", nunca refrigerante.
- Mantenha variantes que mudam o produto (leite integral x desnatado, arroz tipo 1 x tipo 2, café torrado e moído x solúvel, VINHO sempre com cor + seco/suave: tinto suave, branco seco, rosé demi, AZEITONA sempre com cor + com/sem caroço: verde com caroço x verde sem caroço são produtos diferentes, LINGUIÇA sempre com o tipo impresso: toscana, calabresa, suína, caseira, artesanal — "para churrasco" é uso, não tipo). CARVÃO de mercado ("carvão", "carvão vegetal", "carvão para churrasco") é o mesmo product "Carvão para churrasco"; carvão ativado é outro produto. VARIANTE OBRIGATÓRIA NÃO IMPRESSA: se o folheto diz só "Vinho Pérgola 1L" sem cor/seco-suave, só "Leite" sem integral/desnatado, só "Arroz" sem tipo, só "Azeitona" sem cor/com-sem caroço ou só "Linguiça"/"Linguiça para churrasco" sem tipo, NÃO invente a variante pelo rótulo/foto/preço: product genérico + alerta "variante não especificada no folheto".
- VARIANTE NUNCA SOME DO NOME: desfiado, cozido, pré-cozido, defumado, temperado, marinado, empanado, recheado, fatiado, ralado, desossado, moído, congelado, resfriado, sem osso/com osso, em cubos/em tiras e similares fazem parte do product (ex.: "Frango desfiado cozido", nunca só "Frango"). Se a variante estiver impressa, ela vai no product E na transcrição em texto.
- texto: transcreva literalmente o que está impresso na oferta (produto, variante, marca e quantidade, ex.: "Frango desfiado cozido Sadia 400g"). É a prova para conferir product/qty depois; não normalize a transcrição.
- qty e unit são da embalagem anunciada (500g = qty 500 unit g; 2 litros = qty 2 unit L; dúzia de ovos = qty 12 unit un).
- TRAVA DE QUANTIDADE: qty é EXATAMENTE a quantidade impressa da embalagem. Produto embalado com marca (pacote/bandeja/sachê) NUNCA vira 1kg por dedução: se o impresso é 400g, qty é 400 unit g, mesmo que o preço pareça preço por quilo. Só use qty 1 unit kg quando "1kg" (ou preço por kg de produto a granel/pesado na hora) estiver impresso de forma explícita. Preço "/kg" de embalagem fechada não transforma a embalagem em 1kg: transcreva o peso da embalagem e, se ele não estiver legível, use o alerta de incerteza abaixo.
- price é o preço promocional atual, número em reais com ponto decimal (8.99), sem "R$".
- oldPrice é o preço anterior impresso ("de R$ 11,99 por R$ 8,99", preço riscado/menor ao lado do promocional), também número com ponto decimal e maior que price. Se o folheto NÃO mostrar preço anterior, use null — nunca invente nem estime oldPrice.
- condicao: se o preço só vale numa condição impressa (só no pack/multipack/fardo, preço por unidade dentro do pack, clube de descontos/fidelidade, leve X pague Y, a partir de N unidades, só no Pix/dinheiro), transcreva a condição de forma curta e fiel (ex.: "preço por lata só no pack com 18", "preço no clube de descontos"). Sem condição impressa, use "". Nunca apresente preço condicionado como se fosse avulso.
- alerta: se o peso/quantidade NÃO estiver impresso, variar por tamanho/sabor (ex.: fralda M70/G60/XG50, bala 80/90g) ou estiver ambíguo (peso drenado x líquido), descreva curto (ex.: "peso não especificado no folheto", "quantidade varia por tamanho: M70/G60/XG50/XXG50"). Nesse caso NÃO invente qty: use qty 1, unit "un" e o alerta explica — quantidade incerta NUNCA vira 1kg. Produto embalado com marca lido como 1kg também leva alerta "conferir quantidade: embalado com marca lido como 1kg" para o admin confirmar no recorte. Sem incerteza, use "".
- PRODUTOS AGRUPADOS — DESAGRUPAR SEMPRE: mercado costuma juntar 2, 3 ou até 4 produtos diferentes na mesma oferta e preço (ex.: "Ameixa BJ 500g ou Cereja BJ 250g — R$ 7,99", "Maçã Fuji kg ou Manga Palmer kg — R$ 6,99", "Uva Vitória 500g ou Uva Thompson 500g"). Devolva UMA oferta separada para CADA produto, cada uma com seu product/brand/qty/unit próprios, repetindo o mesmo price, oldPrice, condicao e o MESMO box_2d da oferta agrupada para todas as irmãs (o recorte da imagem é o mesmo, não invente caixa nova). Nunca devolva product com "ou" juntando produtos diferentes, e não use alerta só por causa do agrupamento quando conseguiu desagrupar. Isso vale também para o MESMO produto de MARCAS distintas agrupadas (ex.: "Peru Sadia e Perdigão kg — R$ 42,90"): devolva uma oferta para Sadia e outra para Perdigão, mesmo preço/quantidade/box. Variante como "temperado" só entra no product se estiver impressa no folheto; nunca deduza temperado pela foto, época ou marca. Se não der para identificar cada produto/quantidade com segurança, devolva a oferta agrupada com alerta "produtos agrupados na mesma oferta — conferir e desagrupar", sem inventar peso nem preço.
- categoria: UMA categoria principal, exatamente um destes valores: ${CATEGORIES.join(' | ')}. É o corredor do produto (chester = Carnes e Aves, panetone = Padaria e Congelados, farofa = Mercearia); Natal/Páscoa NÃO são categoria. Se não tiver certeza, use "" — nunca invente categoria fora da lista.
- box_2d é a caixa aproximada da oferta na página no formato [ymin, xmin, ymax, xmax], com valores de 0 a 1000.
- Datas de validade: converta para AAAA-MM-DD. Se o folheto mostrar só dia/mês, use o ano da data de hoje informada abaixo. Nunca use ano passado para uma oferta vigente.`


const todaySP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
// Corrige ano lido errado (ex.: 2024 em folheto vigente): sobe o ano até a
// validade ficar plausível em relação a hoje.
function normalizeValidity(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return ''
  let d = `${m[1]}-${m[2]}-${m[3]}`
  const refMs = Date.parse(todaySP() + 'T12:00:00Z')
  for (let i = 0; i < 4 && Date.parse(d + 'T12:00:00Z') < refMs - 45 * 864e5; i++) {
    const [y, mo, dd] = d.split('-'); d = `${Number(y) + 1}-${mo}-${dd}`
  }
  return d
}

const moneyValue = (v) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(String(v).replace(/[^0-9,.-]/g, '').replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : null
}
// O Gemini localiza objetos na convenção 0-1000 (box_2d), mas às vezes
// responde caixa em porcentagem 0-100. Normaliza tudo para % 0-100 e
// sinaliza caixa inválida em vez de descartar em silêncio.
function normalizeBox(o) {
  let x, y, w, h
  if (Array.isArray(o.box_2d) && o.box_2d.length === 4 && o.box_2d.every((v) => Number.isFinite(Number(v)))) {
    const [ymin, xmin, ymax, xmax] = o.box_2d.map(Number)
    x = xmin / 10; y = ymin / 10; w = (xmax - xmin) / 10; h = (ymax - ymin) / 10
  } else if (o.box && [o.box.x, o.box.y, o.box.w, o.box.h].every((v) => Number.isFinite(Number(v)))) {
    ;({ x, y, w, h } = { x: Number(o.box.x), y: Number(o.box.y), w: Number(o.box.w), h: Number(o.box.h) })
    // escala pode vir mista por campo (x/y 0-1000, w/h %): normaliza campo a campo
    if (x > 100) x /= 10; if (y > 100) y /= 10; if (w > 100) w /= 10; if (h > 100) h /= 10
  } else return { box: null, boxInvalid: true }
  x = Math.min(99, Math.max(0, x)); y = Math.min(99, Math.max(0, y))
  w = Math.min(100 - x, w); h = Math.min(100 - y, h)
  if (!(w >= 3 && h >= 2.5 && w * h >= 15)) return { box: null, boxInvalid: true } // filete/caixa degenerada
  const r2 = (v) => Math.round(v * 100) / 100
  return { box: { x: r2(x), y: r2(y), w: r2(w), h: r2(h) }, boxInvalid: false }
}
function mapAiOffers(list) {
  return (Array.isArray(list) ? list : [])
    .map((o) => o && ({ ...o, price: moneyValue(o.price), oldPrice: moneyValue(o.oldPrice ?? o.old_price) }))
    .filter((o) => o && o.product && o.price > 0)
    .map((o) => {
      const base = {
        product: String(o.product).trim(),
        brand: String(o.brand || '').trim(),
        // Sem qty legível não se inventa: 1un sinalizado pela trava,
        // nunca 1kg silencioso (applyQuantityGuard abaixo).
        qty: Number(o.qty) > 0 ? Number(o.qty) : 1,
        unit: ['kg', 'g', 'L', 'ml', 'un'].includes(o.unit) ? o.unit : 'un',
        price: o.price,
        oldPrice: o.oldPrice && o.oldPrice > o.price ? o.oldPrice : null,
        condition: String(o.condicao ?? o.condition ?? '').trim().slice(0, 160),
        alert: String(o.alerta ?? o.alert ?? '').trim().slice(0, 200),
        sourceText: String(o.texto ?? o.sourceText ?? '').trim().slice(0, 200),
        // Categoria da extração validada contra o vocabulário
        // controlado; fora da lista ou vazia, vale a regra derivada
        // do nome e, se ela também não classificar, quarentena.
        category: CATEGORIES.includes(o.categoria ?? o.category)
          ? (o.categoria ?? o.category)
          : classifyOffer(String(o.product || '').trim()).category || '',
        ...normalizeBox(o),
      }
      // Trava determinística pós-IA (não depende do prompt ter sido
      // obedecido): 400g no texto gravado 1kg, variante sumida do nome,
      // embalado com marca em 1kg sem alerta e incerteza virando 1kg
      // ganham alerta de conferência e ficam fora da comparação até a
      // revisão do admin.
      const guarded = applyQuantityGuard(base, { sourceText: base.sourceText })
      const vm = variantMissingAlert(guarded.product, guarded.brand)
      if (vm && !guarded.alert.includes(vm)) guarded.alert = [guarded.alert, vm].filter(Boolean).join(' · ')
      guarded.alert = guarded.alert.slice(0, 400)
      return guarded
    })
}

async function requireAdmin(req) {
  const supaUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
  const auth = req.headers.authorization || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!supaUrl || !anonKey) return { error: 'Servidor sem configuração do Supabase.', status: 501 }
  if (!token) return { error: 'Entre como administrador para ler folhetos com IA.', status: 401 }
  const userRes = await fetch(`${supaUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
  })
  if (!userRes.ok) return { error: 'Sessão inválida. Entre novamente.', status: 401 }
  const user = await userRes.json()
  const profRes = await fetch(
    `${supaUrl}/rest/v1/profiles?id=eq.${user.id}&select=role`,
    { headers: { apikey: anonKey, Authorization: `Bearer ${token}` } })
  const profiles = profRes.ok ? await profRes.json() : []
  if (!profiles.length || profiles[0].role !== 'admin') {
    return { error: 'Somente o administrador pode ler folhetos com IA.', status: 403 }
  }
  return { user }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' })
  const gate = await requireAdmin(req).catch(() => ({ error: 'Falha ao validar a sessão.', status: 401 }))
  if (gate.error) return res.status(gate.status).json({ error: gate.error })

  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    return res.status(501).json({
      error: 'A leitura inteligente ainda não está ativada — usando a leitura local deste aparelho.',
      code: 'ai_not_configured',
    })
  }

  const { image, mimeType } = req.body || {}
  if (!image || typeof image !== 'string') {
    return res.status(400).json({ error: 'Envie a imagem da página do folheto.' })
  }
  const base64 = image.includes(',') ? image.split(',').pop() : image
  if (base64.length > 5_500_000) {
    return res.status(413).json({ error: 'Imagem muito grande. Envie a página em tamanho menor.' })
  }

  try {
    const body = JSON.stringify({
      contents: [{
        parts: [
          { text: PROMPT },
          { inline_data: { mime_type: mimeType || 'image/jpeg', data: base64 } },
        ],
      }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
    })
    let r = null
    let usedModel = MODEL
    for (const model of [MODEL, ...FALLBACK_MODELS]) {
      usedModel = model
      r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, body })
      if (r.ok) break
      const detail = await r.text().catch(() => '')
      console.error('Gemini error', model, r.status, detail.slice(0, 500))
      if (![404, 429, 500, 502, 503].includes(r.status)) break
    }
    if (!r || !r.ok) {
      return res.status(502).json({ error: 'A IA não conseguiu ler esta página agora. Tente de novo ou use a leitura local.' })
    }
    const data = await r.json()
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || ''
    let parsed
    try { parsed = JSON.parse(text) } catch {
      return res.status(502).json({ error: 'A IA respondeu num formato inesperado. Tente de novo.' })
    }
    const offers = mapAiOffers(parsed.offers)
    console.error('extract-flyer result', usedModel, 'offers', offers.length, 'textLen', text.length)
    if (!offers.length && usedModel !== FALLBACK_MODELS[FALLBACK_MODELS.length - 1]) {
      // modelo fraco/sobrecarregado devolveu vazio: tenta o próximo da fila
      const nextModels = [MODEL, ...FALLBACK_MODELS].slice([MODEL, ...FALLBACK_MODELS].indexOf(usedModel) + 1)
      for (const model of nextModels) {
        const r2 = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, body })
        if (!r2.ok) { console.error('Gemini error', model, r2.status); continue }
        const d2 = await r2.json()
        const t2 = d2?.candidates?.[0]?.content?.parts?.map((x) => x.text || '').join('') || ''
        try {
          const p2 = JSON.parse(t2)
          const o2 = mapAiOffers(p2.offers)
          console.error('extract-flyer retry', model, 'offers', o2.length)
          if (o2.length) {
            return res.status(200).json({
              marketName: String(p2.marketName || '').trim(), address: String(p2.address || '').trim(),
              validFrom: normalizeValidity(p2.validFrom), validUntil: normalizeValidity(p2.validUntil),
              offers: o2, model,
            })
          }
        } catch { console.error('extract-flyer retry parse fail', model) }
      }
    }
    return res.status(200).json({
      marketName: String(parsed.marketName || '').trim(),
      address: String(parsed.address || '').trim(),
      validFrom: normalizeValidity(parsed.validFrom),
      validUntil: normalizeValidity(parsed.validUntil),
      offers,
      model: usedModel,
    })
  } catch (e) {
    console.error('extract-flyer', e)
    return res.status(502).json({ error: 'A leitura com IA falhou agora. Tente de novo em instantes.' })
  }
}
