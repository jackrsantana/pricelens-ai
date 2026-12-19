// Geração de pose nova do mascote com IA de imagem (Google Gemini).
// Só admin autenticado no Supabase pode chamar — a chave nunca vai ao cliente.
// O cliente envia a imagem oficial do mascote como referência de identidade e
// a pose/cena desejada; o modelo devolve o mesmo personagem na pose pedida,
// sobre fundo magenta sólido (#FF00FF) que o cliente remove (chroma key)
// para compor na arte sem quadro. Nenhum texto/preço é gerado na imagem.
// Env vars na Vercel: GEMINI_API_KEY (obrigatória), GEMINI_IMAGE_MODEL (opcional).

const MODEL = process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image'
const FALLBACK_MODELS = ['gemini-3-pro-image-preview', 'gemini-2.0-flash-preview-image-generation']

const MASCOTS = {
  lupi: 'Lupi, a lupa da logo do PriceLens.AI como personagem 3D: aro amarelo, rosto preto sorrindo, etiqueta de desconto laranja como chapéu',
  faro: 'Faro, a raposinha 3D do PriceLens.AI: óculos redondos amarelos tipo lupa e sacola de compras preta com etiqueta de desconto laranja',
}

async function requireAdmin(req) {
  const supaUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
  const auth = req.headers.authorization || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!supaUrl || !anonKey) return { error: 'Servidor sem configuração do Supabase.', status: 501 }
  if (!token) return { error: 'Entre como administrador para gerar a pose com IA.', status: 401 }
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
    return { error: 'Somente o administrador pode gerar a pose com IA.', status: 403 }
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
      error: 'A geração de imagem com IA ainda não está ativada neste servidor.',
      code: 'ai_not_configured',
    })
  }

  const { mascot, pose, image, mimeType } = req.body || {}
  if (!MASCOTS[mascot]) return res.status(400).json({ error: 'Mascote inválido.' })
  const poseText = String(pose || '').trim().slice(0, 300)
  if (!poseText) return res.status(400).json({ error: 'Descreva a pose ou cena desejada.' })
  if (!image || typeof image !== 'string') {
    return res.status(400).json({ error: 'Envie a imagem de referência do mascote.' })
  }
  const base64 = image.includes(',') ? image.split(',').pop() : image
  if (base64.length > 3_000_000) {
    return res.status(413).json({ error: 'Imagem de referência muito grande.' })
  }

  const prompt = `Recrie EXATAMENTE o mesmo personagem da imagem de referência (${MASCOTS[mascot]}), ` +
    `mantendo identidade, cores, proporções, estilo 3D fofo e acessórios, em uma NOVA pose/cena: ${poseText}. ` +
    'Personagem inteiro visível, centralizado, com margem em volta, sem cortar nenhuma parte. ' +
    'Fundo 100% sólido na cor magenta pura #FF00FF, sem sombra, sem cenário, sem chão. ' +
    'NENHUM texto, letra, número, preço ou logotipo na imagem.'

  const body = JSON.stringify({
    contents: [{
      parts: [
        { text: prompt },
        { inline_data: { mime_type: mimeType || 'image/png', data: base64 } },
      ],
    }],
    generationConfig: { responseModalities: ['IMAGE'] },
  })

  try {
    let lastStatus = 0
    for (const model of [MODEL, ...FALLBACK_MODELS]) {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, body })
      if (!r.ok) {
        lastStatus = r.status
        const detail = await r.text().catch(() => '')
        console.error('Gemini image error', model, r.status, detail.slice(0, 400))
        if ([400, 403].includes(r.status)) break
        continue
      }
      const data = await r.json()
      const parts = data?.candidates?.[0]?.content?.parts || []
      const imgPart = parts.find((p) => p.inlineData?.data || p.inline_data?.data)
      const imgData = imgPart?.inlineData?.data || imgPart?.inline_data?.data
      const imgMime = imgPart?.inlineData?.mimeType || imgPart?.inline_data?.mime_type || 'image/png'
      if (imgData) return res.status(200).json({ image: imgData, mimeType: imgMime, model })
      console.error('Gemini image sem imagem', model)
    }
    return res.status(502).json({
      error: 'A IA não conseguiu gerar a pose agora. Tente de novo ou ajuste a descrição.',
      providerStatus: lastStatus || undefined,
    })
  } catch (e) {
    console.error('mascot-pose', e)
    return res.status(502).json({ error: 'A geração da pose falhou agora. Tente de novo em instantes.' })
  }
}
