// Kit "Gerar folheto no Gemini" (26/12/2026, aprovado por Jackson).
// Para ofertas sem imagem (ex.: Mercadão do Sheik via WhatsApp copiado):
// o sistema NÃO gera imagem via API; monta prompt no template travado do
// Estúdio + legenda pronta para Jackson colar no Gemini Plus com as
// referências (layout aprovado + folha do mascote). Admin-only na UI.
const money = (v) => 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',')
const fmtDate = (iso) => { if (!iso) return ''; const [y, m, d] = String(iso).slice(0, 10).split('-'); return `${d}/${m}/${y}` }

export const MASCOTS = {
  lupi: 'Lupi, a lupa da logo (aro amarelo, rosto preto sorrindo, etiqueta laranja como chapéu) — anfitrião da marca',
  faro: 'Faro, a raposa mocinha de óculos redondos amarelos tipo lupa e sacola preta com etiqueta — fareja ofertas',
  olivia: 'Olívia, a coruja mocinha de laços laranja e vestido azul-marinho, a analista de olho vivo',
}

export function groupMissingByMarketDay(offers, marketName) {
  const groups = new Map()
  for (const o of offers.filter((x) => !x.crop)) {
    const day = (o.validUntil || o.createdAt || '').slice(0, 10) || 'sem-validade'
    const key = `${o.marketId}|${day}`
    if (!groups.has(key)) groups.set(key, { marketId: o.marketId, market: marketName(o.marketId), day, offers: [] })
    groups.get(key).offers.push(o)
  }
  return [...groups.values()].sort((a, b) => a.market.localeCompare(b.market) || a.day.localeCompare(b.day))
}

const offerLine = (o, market) => {
  const qty = o.qty && o.unit ? ` ${o.qty}${o.unit}` : ''
  const brand = o.brand ? ` ${o.brand}` : ''
  const old = o.oldPrice ? ` (de ${money(o.oldPrice)})` : ''
  const cond = o.condition ? ` — condição: ${o.condition}` : ''
  const valid = o.validUntil ? ` — válido até ${fmtDate(o.validUntil)}` : ' — validade não especificada no folheto'
  return `- ${o.product}${brand}${qty}: ${money(o.price)}${old} no ${market}${valid}${cond}`
}

export function buildGeminiFlyerKit({ offers, market, mascot = 'lupi', dateLabel = '' }) {
  const list = offers || []
  const title = `OFERTAS ${String(market || '').toUpperCase()}`
  const subtitle = dateLabel || (list[0]?.validUntil ? `Válido até ${fmtDate(list[0].validUntil)}` : 'Confira a validade no site')
  const prompt = [
    'Use EXACTLY the locked PriceLens.AI template from the attached approved layout (Anexo 1) and the mascot sheet (Anexo 2). Do not redesign identity, logo, palette or mascot.',
    `Palette: black background, vivid yellow and intense orange, strong contrast. Mascot: ${MASCOTS[mascot] || MASCOTS.lupi}. Keep the mascot identity exactly as in Anexo 2; never invent a new character or logo.`,
    'Layout rules: professional composition, NO text overlapping any element, nothing cropped at the edges, generous margins, every price/text verbatim as given below — never invent or change numbers, products, brands, quantities, market or validity.',
    'Product images are generic and merely illustrative, with NO readable packaging/brand text, and a small "imagem ilustrativa" seal on each product image.',
    `Title verbatim: "${title}"`,
    `Subtitle verbatim: "${subtitle}"`,
    'Cards verbatim (one per offer):',
    ...list.map((o) => offerLine(o, market)),
    'Footer verbatim: "fase BETA · Apoie pelo link da bio · @pricelens.ai · tinyurl.com/pricelens-ai"',
    'ABSOLUTE HONESTY RULE: never claim lowest price, cheapest market or savings; show only the prices listed, with any club/group condition written next to the price.',
    'Checklist before delivering: no overlap, no cropped element, prices identical to the list, condition written next to the price when present, illustrative seal visible, mascot and logo unchanged.',
  ].join('\n')
  const utm = `https://pricelens-ai-blue.vercel.app/?utm_source=instagram&utm_medium=organic&utm_campaign=folheto-${String(market || 'mercado').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
  const highlights = list.slice(0, 3).map((o) => `• ${o.product}${o.qty && o.unit ? ` ${o.qty}${o.unit}` : ''} — ${money(o.price)}`).join('\n')
  const caption = [
    `🔎 Ofertas do ${market} no PriceLens.AI!`,
    highlights,
    list[0]?.validUntil ? `Válido até ${fmtDate(list[0].validUntil)}. Confira todas no site e reporte qualquer divergência por lá.` : 'Confira todas no site e reporte qualquer divergência por lá.',
    `Siga @pricelens.ai, salve e compartilhe. Compare agora: ${utm}`,
    '#SaoGotardo #supermercado #ofertas #promocao #PriceLensAI',
  ].filter(Boolean).join('\n')
  return { title, subtitle, prompt, caption, count: list.length }
}
