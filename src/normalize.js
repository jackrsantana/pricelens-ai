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

const STOP = new Set(['de', 'do', 'da', 'dos', 'das', 'com', 'sem', 'e', 'em',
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

// Nome canônico do tipo de produto (sem marca, sem sabor de bebida, sem ruído).
export function canonicalProduct(rawProduct, rawBrand = '') {
  let { product } = splitBrand(rawProduct, rawBrand)
  product = product.replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
  let words = product.split(' ').filter(Boolean)
  const generic = GENERIC_TYPES.find((t) => words.includes(t))
  if (generic) return generic
  // "guarana antarctica" sem a palavra refrigerante: a marca saiu e sobrou o sabor
  if (words.length === 1 && FLAVOR_WORDS.includes(words[0])) return 'refrigerante'
  // Só a marca de refrigerante ("Pepsi 2 litros"): o tipo é refrigerante.
  const { brand } = splitBrand(rawProduct, rawBrand)
  const SODA = ['pepsi', 'coca cola', 'coca-cola', 'fanta', 'sprite', 'kuat', 'sukita', 'dolly', 'schweppes', 'antarctica', 'guarana antarctica']
  if (SODA.includes(norm(brand)) && !words.some((w) => /[a-z]{3}/.test(w) && !['litro', 'litros'].includes(w))) return 'refrigerante'
  words = words.filter((w) => !STOP.has(w))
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

export function comparisonKey(offer) {
  const c = canonicalQty(offer.qty, offer.unit)
  return `${canonicalProduct(offer.product, offer.brand)}|${c.qty}|${c.unit}`
}

// Nome de exibição limpo, com inicial maiúscula, mantendo o tipo do produto.
export function displayProduct(rawProduct, rawBrand = '') {
  const canonical = canonicalProduct(rawProduct, rawBrand)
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
    product: displayProduct(o.product, o.brand),
    brand: brand || o.brand || '',
    qty: Number(o.qty) || 1,
    unit: o.unit === 'l' || o.unit === 'lt' ? 'L' : (o.unit || 'un'),
    price: Number(o.price) || 0,
    oldPrice: Number(o.oldPrice ?? o.old_price) > Number(o.price)
      ? Number(o.oldPrice ?? o.old_price) : null,
    condition: String(o.condition ?? o.condicao ?? '').trim(),
    alert: String(o.alert ?? o.alerta ?? '').trim(),
  }
}
