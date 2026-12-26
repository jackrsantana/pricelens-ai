// Normalização de produto para comparação: TIPO + QUANTIDADE, ignorando a marca.
// "ref. Guaraná Antarctica 2L" e "Coca-Cola 2 litros" viram o mesmo grupo
// (refrigerante|2000ml); 2L nunca agrupa com 1,5L ou 3L.

export const norm = (s) => String(s || '').toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim()

const ABBREV = {
  ref: 'refrigerante', refri: 'refrigerante', refrig: 'refrigerante',
  pct: 'pacote', pc: 'pacote', un: 'unidade', unid: 'unidade',
  lt: 'litro', lts: 'litro', cx: 'caixa', fd: 'fardo', dz: 'duzia',
  choc: 'chocolate', cond: 'condensado', desod: 'desodorante',
  deterg: 'detergente', amac: 'amaciante', biscoit: 'biscoito',
  macar: 'macarrao', feij: 'feijao', acuc: 'acucar', marg: 'margarina',
  mant: 'manteiga', pres: 'presunto', muss: 'mussarela', muca: 'mussarela',
  ling: 'linguica', sals: 'salsicha', hamb: 'hamburguer', cong: 'congelado',
  hig: 'higienico', pap: 'papel', sab: 'sabao', xamp: 'shampoo',
  tt: 'tinto', bco: 'branco', rs: 'rose', panettone: 'panetone',
  pitaia: 'pitaya', mussarela: 'mussarela',
}

// Marcas conhecidas: saem do nome do produto e vão para o campo marca.
const BRANDS = [
  'coca cola', 'coca-cola', 'pepsi', 'antarctica', 'guarana antarctica', 'fanta',
  'sprite', 'kuat', 'sukita', 'dolly', 'schweppes', 'heineken', 'brahma', 'skol',
  'itaipava', 'amstel', 'budweiser', 'corona', 'stella artois', 'eisenbahn',
  'nestle', 'itambe', 'piracanjuba', 'parmalat', 'elege', 'batavo', 'danone',
  'vigor', 'sad ia', 'sadia', 'perdigao', 'seara', 'aurora', 'friboi', 'swift',
  'camil', 'tio joao', 'kicaldo', 'broto legal', 'vasconcelos', 'urbano',
  'uniao', 'barra', 'caravelas', 'alto alegre', 'pilao', 'melitta', '3 coracoes',
  'santa clara', 'caboclo', 'cafe brasileiro', 'liza', 'soya', 'concordia',
  'gallo', 'andorinha', 'borges', 'qualy', 'doriana', 'delicia', 'claybom',
  'omo', 'ype', 'limpol', 'veja', 'ajax', 'pinho sol', 'downy', 'comfort',
  'seda', 'pantene', 'dove', 'nivea', 'rexona', 'colgate', 'oral b', 'sorriso',
  'pampers', 'huggies', 'mili', 'neve', 'personal', 'bauducco', 'visconti',
  'adria', 'renata', 'barilla', 'galo', 'dona benta', 'sol', 'venturelli',
  'mucilon', 'ninho', 'italac', 'frimesa', 'tirol', 'castrolanda', 'catupiry',
  'polenghi', 'president', 'tirolez', 'scala', 'aurora', 'cotoches', 'mococa',
  'quero', 'knorr', 'maggi', 'sazon', 'ajinomoto', 'heinz', 'hellmanns', 'arisco',
  'tang', 'clight', 'fresh', 'del valle', 'maguary', 'tial', 'sufresh',
  'red bull', 'monster', 'tnt', 'fusion', 'gatorade', 'powerade', 'h2oh',
]

// Sabores/variantes que NÃO mudam o tipo para fins de comparação de preço.
const FLAVOR_WORDS = ['cola', 'guarana', 'laranja', 'limao', 'uva', 'morango',
  'abacaxi', 'maracuja', 'pessego', 'manga', 'tangerina', 'framboesa', 'cereja',
  'zero', 'diet', 'light', 'sem acucar', 'tradicional', 'original', 'pilsen',
  'lager', 'long neck', 'lata', 'garrafa', 'pet', 'retornavel', 'descartavel']

// Tipos em que o sabor é só variante da mesma bebida/produto.
const GENERIC_TYPES = ['refrigerante', 'cerveja', 'energetico', 'isotonico']

const STOP = new Set(['de', 'do', 'da', 'dos', 'das', 'com', 'sem', 'e', 'em', 'a',
  'tipo', 'especial', 'premium', 'selecionado', 'oferta', 'promocao', 'novo',
  'nova', 'grande', 'pequeno', 'familia', 'economico', 'super', 'mega'])

export function expandAbbreviations(text) {
  return norm(text).split(' ').map((w) => ABBREV[w.replace(/\.$/, '')] || w.replace(/\.$/, '')).join(' ')
}

export function splitBrand(rawProduct, rawBrand = '') {
  let product = expandAbbreviations(rawProduct)
  let brand = String(rawBrand || '').trim()
  if (brand) {
    const b = norm(brand)
    if (product.includes(b)) product = product.replace(b, ' ').replace(/\s+/g, ' ').trim()
  }
  if (!brand) {
    for (const b of [...BRANDS].sort((a, b2) => b2.length - a.length)) {
      const bn = norm(b)
      if (product === bn || product.startsWith(bn + ' ') || product.endsWith(' ' + bn)
          || product.includes(' ' + bn + ' ')) {
        brand = b.replace(/\b\w/g, (c) => c.toUpperCase())
        product = product.replace(bn, ' ').replace(/\s+/g, ' ').trim()
        break
      }
    }
  }
  return { product, brand }
}


// Dicionário de ruído/sinônimos (auditoria Pérgola 25/12): palavra que
// não muda o produto não pode separar o grupo de comparação. Regras são
// por contexto para não apagar variante de verdade (doce só sai de
// biscoito champagne; caixa/caixinha/UHT só de creme de leite).
const SYNONYMS = { panettone: 'panetone', temperado: 'tempero', temperada: 'tempero',
  garotices: '', passarinha: 'passarinho' }
function cleanCanonicalWords(words, brand = '') {
  let w = words.map((x) => SYNONYMS[x] ?? x).filter(Boolean)
  const has = (...xs) => xs.every((x) => w.includes(x))
  // Ruído genérico que não distingue produto comparável.
  w = w.filter((x) => x !== 'tradicional')
  if (has('biscoito', 'champagne')) w = w.filter((x) => x !== 'doce')
  if (has('creme', 'leite')) w = w.filter((x) => !['caixa', 'caixinha', 'uht', 'lata'].includes(x))
  if (has('bombom', 'sortido')) w = w.filter((x) => x !== 'caixa')
  if (has('maionese')) w = w.filter((x) => x !== 'tradicional')
  // Azeitona (brecha 25/12): com/sem caroço e cor são variante de
  // verdade — nunca agrupar com caroço com sem caroço. Plural e
  // embalagem (pouch/sachê) são ruído; fatiada/recheada mantêm.
  if (w.includes('azeitona') || w.includes('azeitonas')) {
    w = w.map((x) => x === 'azeitonas' ? 'azeitona' : x === 'verdes' ? 'verde'
      : x === 'pretas' ? 'preta' : x)
      .filter((x) => !['pouch', 'sache'].includes(x))
  }
  // Linguiça: tipo é variante (toscana ≠ calabresa ≠ suína ≠
  // caseira/artesanal); "para/de churrasco" é uso, não tipo, e
  // "premiada" no nome é marca/linha. Só uso/genérica cai em
  // "linguica" e ganha alerta de tipo não especificado abaixo.
  if (w.includes('linguica')) {
    w = w.filter((x) => !['para', 'churrasco', 'premiada'].includes(x))
  }
  // Carvão de mercado: "carvão", "carvão vegetal" e "carvão para
  // churrasco" são o mesmo produto. Ativado/briquete/em pó têm
  // palavra extra e continuam grupos próprios.
  if (w.includes('carvao')) {
    const extra = w.filter((x) => !['carvao', 'vegetal', 'para', 'churrasco'].includes(x))
    if (!extra.length) w = ['carvao', 'churrasco']
  }
  // Whisky: variante pode vir no produto ("Red Label") ou na marca
  // ("Johnnie Walker Red"); canonicaliza para whisky + cor da variante.
  if (w.includes('whisky')) {
    const b = norm(brand)
    const variant = ['red', 'black', 'gold', 'blue', 'green'].find((v) => w.includes(v) || b.split(' ').includes(v))
    w = w.filter((x) => x !== 'label')
    if (variant && !w.includes(variant)) w.push(variant)
  }
  return w
}
export const brandKey = (brand) => norm(brand).replace(/[^a-z0-9 ]/g, ' ')
  .replace(/\s+/g, ' ').trim()
// Variantes obrigatórias: tipo genérico demais não entra limpo na
// comparação — ganha alerta, sem inventar a variante que o folheto
// não imprimiu (Pérgola do Dalila: "Vinho" sem tinto/suave).
export function variantMissingAlert(product, brand = '') {
  const w = canonicalProduct(product, brand).split(' ').filter(Boolean)
  const raw = norm(product).split(' ')
  if (w.includes('vinho') && !w.includes('espumante')) {
    const cor = ['tinto', 'branco', 'rose'].some((x) => w.includes(x))
    const gosto = ['seco', 'suave', 'demi', 'brut', 'frisante'].some((x) => w.includes(x))
    if (!cor || !gosto) return 'variante não especificada no folheto (vinho sem cor e/ou seco-suave)'
  }
  if (w.length === 1 && w[0] === 'leite')
    return 'variante não especificada no folheto (leite sem integral/desnatado)'
  if (w.length === 1 && w[0] === 'arroz' && !raw.some((x) => ['1','2','3','integral','parboilizado'].includes(x)))
    return 'variante não especificada no folheto (arroz sem tipo)'
  // Azeitona: cor + com/sem caroço são obrigatórios; fatiada/
  // recheada já são o tipo. Sem isso não inventa: alerta e só
  // aparece como nota "Há menor", fora do comparativo principal.
  if (w.includes('azeitona')) {
    const cor = ['verde', 'preta'].some((x) => w.includes(x))
    const caroço = (w.includes('com') || w.includes('sem')) && w.includes('caroco')
    const tipo = ['fatiada', 'recheada'].some((x) => w.includes(x))
    if (!cor || (!caroço && !tipo))
      return 'variante não especificada no folheto (azeitona sem cor e/ou com-sem caroço)'
  }
  // Linguiça genérica ou só "para churrasco": tipo não impresso
  // (toscana/calabresa/suína não se deduz pelo preço/foto).
  if (w.length === 1 && w[0] === 'linguica')
    return 'variante não especificada no folheto (linguiça sem tipo: toscana/calabresa/suína)'
  return ''
}
// "com/sem" antes de caroço/osso é variante, não ruído: apagar
// agrupava azeitona com caroço com sem caroço (e com/sem osso).
const stripStop = (words) => words.filter((w, i) =>
  !STOP.has(w) || ((w === 'com' || w === 'sem') &&
    ['caroco', 'osso'].includes(words[i + 1])))
const wordSet = (o) => new Set(canonicalProduct(o.product, o.brand, o.qty, o.unit).split(' ').filter(Boolean))
// Menor preço FORA do grupo que invalidaria afirmar "menor/2º menor":
// mesma quantidade canônica, outro mercado, preço abaixo do rival
// publicado (ou do destaque, sem rival), e identidade plausível —
// mesma marca, nome contido no outro ou similaridade de palavras.
// Limpo ou condicionado/alertado: condição não some mais em silêncio.
export const isClubCondition = (o) => /clube/i.test(String(o?.condition ?? o?.condicao ?? ''))
export function lowerOutsideGroup(highlight, offers, rivalPrice = null) {
  const ceiling = rivalPrice && rivalPrice > highlight.price ? rivalPrice : highlight.price
  const hq = canonicalQty(highlight.qty, highlight.unit)
  const hw = wordSet(highlight), hb = brandKey(highlight.brand)
  const out = []
  for (const o of offers || []) {
    if (!o || o.id === highlight.id || o.marketId === highlight.marketId) continue
    if (!(o.price > 0) || !(o.price < ceiling)) continue
    const q = canonicalQty(o.qty, o.unit)
    if (q.qty !== hq.qty || q.unit !== hq.unit) continue
    if (comparisonKey(o) === comparisonKey(highlight) &&
        (!String(o.condition ?? o.condicao ?? '').trim() || isClubCondition(o)) &&
        !String(o.alert ?? o.alerta ?? '').trim() &&
        (!hb || !brandKey(o.brand) || brandKey(o.brand) === hb)) continue // já é o rival legítimo
    const ow = wordSet(o)
    const inter = [...hw].filter((x) => ow.has(x)).length
    const sim = inter / Math.max(1, Math.min(hw.size, ow.size))
    const sameBrand = Boolean(hb && brandKey(o.brand) === hb)
    // Primeira palavra igual evita falso par por palavra solta
    // (picanha bovina x maçã de peito bovina, peru x lombo temperado).
    if ([...hw][0] !== [...ow][0]) continue
    if (!sameBrand && sim < 0.5) continue
    if (!inter) continue
    const badges = []
    const cond = String(o.condition ?? o.condicao ?? '').trim()
    if (cond) badges.push(/clube/i.test(cond) ? '🏷️ só no clube' : /pack|fardo|caixa com/i.test(cond) ? '🏷️ pack' : '🏷️ condição')
    if (variantMissingAlert(o.product, o.brand) || /variante/i.test(String(o.alert ?? o.alerta ?? ''))) badges.push('? variante')
    else if (canonicalProduct(o.product, o.brand, o.qty, o.unit) !==
        canonicalProduct(highlight.product, highlight.brand, highlight.qty, highlight.unit))
      badges.push('≠ tipo')
    if (hb && brandKey(o.brand) && brandKey(o.brand) !== hb) badges.push('≠ marca')
    out.push({ offer: o, badges, sameBrand, similarity: sim })
  }
  return out.sort((a, b) => a.offer.price - b.offer.price)
}

// Nome canônico do tipo de produto (sem marca, sem sabor de bebida, sem ruído).
// Fruta/hortifruti com nome de sabor (uva, cereja, manga, abacaxi...) NÃO
// vira refrigerante só pelo sabor (correção 21/12: ABC Hortifruti teve
// cereja/manga/uva/abacaxi renomeados). Só é refrigerante com contexto de
// bebida: palavra refrigerante/refri, marca de refrigerante conhecida, ou
// sabor sozinho acompanhado de volume de bebida (2L, 1,5L, 600ml, lata,
// garrafa PET). Peso (g/kg) ou unidade = fruta/item original. Suco é suco.
const SODA_BRANDS = ['pepsi', 'coca cola', 'coca-cola', 'fanta', 'sprite',
  'kuat', 'sukita', 'dolly', 'schweppes', 'antarctica', 'guarana antarctica']
const UNIT_WORDS = new Set(['kg', 'g', 'gr', 'grama', 'gramas', 'ml', 'l',
  'litro', 'litros', 'unidade', 'unidades', 'un'])
export function canonicalProduct(rawProduct, rawBrand = '', qty = null, unit = '') {
  let { product, brand } = splitBrand(rawProduct, rawBrand)
  const rawNorm = norm(rawProduct)
  product = product.replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
  let words = product.split(' ').filter(Boolean)
    .filter((w) => !/^\d+(?:[.,]\d+)?(kg|g|gr|ml|l|lt|un)?$/.test(w) && !UNIT_WORDS.has(w))
  if (words.includes('suco')) {
    return cleanCanonicalWords(stripStop(words), brand).join(' ') || 'suco'
  }
  const generic = GENERIC_TYPES.find((t) => words.includes(t))
  if (generic) return generic
  const sodaBrand = SODA_BRANDS.includes(norm(brand))
  const u = norm(unit).replace(/\.$/, '')
  const beverageVolume = ['l', 'lt', 'litro', 'litros', 'ml'].includes(u)
    || /\b\d+(?:[.,]\d+)?\s*(l|lt|litros?|ml)\b/.test(rawNorm)
    || /\b(lata|garrafa|pet)\b/.test(rawNorm)
  const solidQty = ['kg', 'g', 'gr', 'grama', 'gramas', 'un', 'unidade', 'unidades'].includes(u)
    || /\b\d+(?:[.,]\d+)?\s*(kg|g|gr)\b/.test(rawNorm)
  // Sabor sozinho + contexto de bebida ("Guaraná 2L"): refrigerante.
  // Sabor sozinho com peso/unidade ou sem contexto: é a fruta mesmo.
  if (words.length === 1 && FLAVOR_WORDS.includes(words[0])) {
    if (!solidQty && (beverageVolume || sodaBrand)) return 'refrigerante'
    return words[0]
  }
  // Só a marca de refrigerante ("Pepsi 2 litros"): o tipo é refrigerante.
  if (sodaBrand && !words.some((w) => /[a-z]{3}/.test(w))) return 'refrigerante'
  words = cleanCanonicalWords(stripStop(words), brand)
  return words.join(' ') || product
}

// Quantidade canônica na unidade-base: massa em g, volume em ml, resto em un.
export function canonicalQty(qty, unit) {
  const q = Number(qty) || 1
  const u = norm(unit).replace(/\.$/, '')
  if (u === 'kg') return { qty: Math.round(q * 1000), unit: 'g' }
  if (u === 'g' || u === 'gr' || u === 'grama' || u === 'gramas') return { qty: Math.round(q), unit: 'g' }
  if (u === 'mg') return { qty: Math.round(q / 1000), unit: 'g' }
  if (u === 'l' || u === 'lt' || u === 'litro' || u === 'litros') return { qty: Math.round(q * 1000), unit: 'ml' }
  if (u === 'ml') return { qty: Math.round(q), unit: 'ml' }
  return { qty: q, unit: 'un' }
}

// Memoizada: canonicalProduct e cara (regex/splitBrand) e a chave era
// recalculada ofertas x historico na Dashboard — segundos de thread
// principal travada no boot/F5 ("pagina nao esta respondendo", 22/12).
const _comparisonKeyCache = new Map()
export function comparisonKey(offer) {
  const cacheKey = `${offer.product || ''}|${offer.brand || ''}|${offer.qty ?? ''}|${offer.unit || ''}`
  if (_comparisonKeyCache.has(cacheKey)) return _comparisonKeyCache.get(cacheKey)
  const c = canonicalQty(offer.qty, offer.unit)
  const key = `${canonicalProduct(offer.product, offer.brand, offer.qty, offer.unit)}|${c.qty}|${c.unit}`
  if (_comparisonKeyCache.size > 20000) _comparisonKeyCache.clear()
  _comparisonKeyCache.set(cacheKey, key)
  return key
}

// Nome de exibição limpo, com inicial maiúscula, mantendo o tipo do produto.
export function displayProduct(rawProduct, rawBrand = '', qty = null, unit = '') {
  const canonical = canonicalProduct(rawProduct, rawBrand, qty, unit)
  if (GENERIC_TYPES.includes(canonical)) return canonical.charAt(0).toUpperCase() + canonical.slice(1)
  // Preserva acentos e caixa do texto original, só removendo a marca e expandindo abreviação.
  const { brand } = splitBrand(rawProduct, rawBrand)
  const brandWords = new Set(norm(brand).split(' ').filter(Boolean))
  let words = String(rawProduct || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  words = words.filter((w) => !brandWords.has(norm(w).replace(/[^a-z0-9]/g, '')))
  if (words.length) {
    const first = norm(words[0]).replace(/\.$/, '')
    if (ABBREV[first]) words[0] = ABBREV[first].charAt(0).toUpperCase() + ABBREV[first].slice(1)
  }
  const clean = words.join(' ').replace(/\s+/g, ' ').trim()
  if (!clean || !/[A-Za-zÀ-ÿ]{3}/.test(clean)) return canonical.replace(/\b\w/g, (c) => c.toUpperCase())
  return clean.charAt(0).toUpperCase() + clean.slice(1)
}

// Normaliza uma oferta inteira (manual, texto/áudio, OCR ou IA).
export function normalizeOffer(o) {
  const { brand } = splitBrand(o.product, o.brand)
  return {
    ...o,
    product: displayProduct(o.product, o.brand, o.qty, o.unit),
    brand: brand || o.brand || '',
    qty: Number(o.qty) || 1,
    unit: o.unit === 'l' || o.unit === 'lt' ? 'L' : (o.unit || 'un'),
    price: Number(o.price) || 0,
    oldPrice: Number(o.oldPrice ?? o.old_price) > Number(o.price)
      ? Number(o.oldPrice ?? o.old_price) : null,
    condition: String(o.condition ?? o.condicao ?? '').trim(),
    alert: [String(o.alert ?? o.alerta ?? '').trim(),
      variantMissingAlert(o.product, brand || o.brand)]
      .filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(' · '),
  }
}

// Desagrupamento (21/12, pedido de Jackson): mercado agrupa produtos
// diferentes na mesma oferta/preço ("Ameixa BJ 500g ou Cereja BJ 250g").
// Cada produto vira oferta própria, mesmo preço/antigo/condição e MESMO
// box/recorte da oferta-mãe — sem gerar imagem nova. Só desagrupa quando
// cada parte é identificável; se escapar, o alerta de agrupamento fica
// (salvaguarda: fora do lote/comparação até revisão individual).
const GROUP_ALERT = /agrup|alternativ|mesma oferta|produtos diferentes/i
function parseGroupedPart(part, fallback) {
  let text = String(part || '').replace(/\s+/g, ' ').trim()
  if (!/[A-Za-zÀ-ÿ]{3}/.test(text)) return null
  let qty = null, unit = ''
  const m = text.match(/(\d+(?:[.,]\d+)?)\s*(kg|g|gr|ml|l|lt|un)\b/i)
    || text.match(/\b(kg|g|ml|l|un)\b/i)
  if (m) {
    if (/^\d/.test(m[0])) { qty = Number(m[1].replace(',', '.')); unit = m[2].toLowerCase() }
    else { qty = 1; unit = m[1].toLowerCase() }
    text = text.replace(m[0], ' ').replace(/\s+/g, ' ').trim()
  }
  if (!text || !/[A-Za-zÀ-ÿ]{3}/.test(text)) return null
  if (unit === 'gr') unit = 'g'
  if (unit === 'lt') unit = 'L'
  if (unit === 'l') unit = 'L'
  return { name: text, qty: qty ?? fallback.qty, unit: unit || fallback.unit,
    explicitQty: qty !== null }
}
const BRAND_DISPLAY = { sadia: 'Sadia', perdigao: 'Perdigão', seara: 'Seara', aurora: 'Aurora' }
// Marcas distintas agrupadas no mesmo item do folheto (26/12, Peru
// Sadia e Perdigão): duas marcas conhecidas ligadas por e/ou/barra no
// produto ou no campo marca = ofertas separadas por marca, mesmo
// preço/quantidade/recorte. Variante (temperado etc.) só entra se
// estiver impressa no nome — nunca inventada.
export function groupedBrandsOf(o) {
  const hay = norm(`${o?.product || ''} ${o?.brand || ''}`)
  const found = []
  for (const b of [...BRANDS].sort((a, b2) => b2.length - a.length)) {
    const bn = norm(b)
    if (bn.length < 4 || found.some((x) => x.key === bn)) continue
    const at = hay.search(new RegExp(`(^| )${bn.replace(/[-]/g, '[- ]')}( |$)`)); if (at >= 0) found.push({ key: bn, at })
    if (found.length >= 4) break
  }
  if (found.length < 2) return []
  const joined = /(\be\b|\bou\b|\/|,|\+)/.test(hay)
  const brandFieldList = /(\be\b|\bou\b|\/|,|\+)/.test(norm(o?.brand || ''))
  if (!joined && !brandFieldList) return []
  return found.sort((a, b) => a.at - b.at).map((x) => BRAND_DISPLAY[x.key] ||
    x.key.replace(/\b\w/g, (c) => c.toUpperCase()))
}
export function splitGroupedOffer(o) {
  const product = String(o?.product || '').trim()
  const brands = groupedBrandsOf(o)
  if (brands.length >= 2) {
    let base = norm(product)
    for (const b of brands) {
      base = base.replace(new RegExp(`(^| )${norm(b).replace(/[-]/g, '[- ]')}( |$)`, 'g'), ' ')
    }
    base = base.replace(/\b(e|ou)\b/g, ' ').replace(/[/,+]/g, ' ')
      .replace(/\s+/g, ' ').trim()
    base = base.charAt(0).toUpperCase() + base.slice(1)
    if (/[A-Za-zÀ-ÿ]{3}/.test(base)) {
      const alert = String(o?.alert ?? o?.alerta ?? '').trim()
      const cleanAlert = GROUP_ALERT.test(alert) ? '' : alert
      return brands.map((brand) => ({ ...o, product: base, brand,
        alert: cleanAlert, alerta: cleanAlert }))
    }
  }
  const alert = String(o?.alert ?? o?.alerta ?? '').trim()
  if (!/\bou\b/i.test(product) && !GROUP_ALERT.test(alert)) return [o]
  // "A, B ou C" e "A ou B ou C": 2 a 4 produtos pelo mesmo preço.
  const parts = product.split(/\s*,\s*(?=[^,]*\bou\b)|\s+ou\s+/i)
    .map((p) => p.trim()).filter(Boolean)
  if (parts.length < 2 || parts.length > 4) return [o]
  const fallback = { qty: Number(o.qty) || 1, unit: o.unit || 'un' }
  const parsed = parts.map((p) => parseGroupedPart(p, fallback))
  // Sem quantidade explícita em nenhuma parte e sem qty útil da mãe:
  // não inventa peso — mantém sinalizada para revisão individual.
  // Conservador: só desagrupa sozinho quando CADA parte traz quantidade
  // própria impressa ("500g ou 250g", "kg ou kg"). "Batata branca ou
  // roxa" e "pacote almofada ou IQF" são variante do mesmo produto e
  // ficam como estão; agrupamento sinalizado sem detalhe suficiente
  // mantém o alerta (revisão individual), sem inventar quantidade.
  if (parsed.some((p) => !p || !p.explicitQty)) {
    return GROUP_ALERT.test(alert) ? [o] : [o]
  }
  const cleanAlert = GROUP_ALERT.test(alert) ? '' : alert
  return parsed.map((p) => {
    const { brand } = splitBrand(p.name, o.brand || '')
    return { ...o, product: p.name, brand: brand || o.brand || '',
      qty: p.qty, unit: p.unit, alert: cleanAlert, alerta: cleanAlert }
  })
}
export const expandGroupedOffers = (list) =>
  (Array.isArray(list) ? list : []).flatMap((o) => splitGroupedOffer(o))
