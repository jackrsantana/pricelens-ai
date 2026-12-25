// Taxonomia enxuta, categoria principal ÚNICA e obrigatória
// (23/12/2026, decisão de Jackson): cada oferta pertence a UMA
// categoria principal de corredor real de mercado, a mesma na lista,
// no filtro, na fila, na prévia, no prompt, na legenda, na aba
// Ofertas e no Dashboard. Subcategoria é só filtro (Frango e Aves
// dentro de Carnes e Aves). Natal/Páscoa são ETIQUETA de ocasião,
// não categoria: chester é Carnes e Aves com etiqueta Natal e
// panetone é Padaria e Congelados com etiqueta Natal; o slide de
// Natal filtra pela etiqueta e o produto nunca aparece em duas
// categorias principais.
//
// "Outros" NÃO existe mais como categoria: o que o dicionário não
// classifica cai em QUARENTENA de classificação, com alerta na
// auditoria do Estúdio e fora de seleção automática, arte e legenda
// até o admin classificar. Contagem por categoria + quarentena soma
// o total vigente, sem sobreposição e sem esconder furo.

const normTxt = (v) => String(v || '').toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')

// Categorias principais (corredores). Ordem = ordem de exibição.
export const CATEGORIES = ['Hortifruti', 'Carnes e Aves',
  'Frios e Laticínios', 'Mercearia', 'Arroz Feijão e Básicos',
  'Massas e Molhos', 'Padaria e Congelados', 'Bebidas',
  'Doces e Snacks', 'Limpeza e Lavanderia', 'Higiene e Beleza',
  'Bebê e Pet', 'Casa e Utilidades']

// Etiquetas de ocasião: filtram slide/tema, nunca são categoria.
export const OCCASION_TAGS = ['Natal', 'Páscoa']

// Temas selecionáveis no Estúdio/fila: categorias + etiquetas.
// Nome antigo mantido por compatibilidade com os imports.
export const THEME_CATEGORIES = [...OCCASION_TAGS, ...CATEGORIES]

export const QUARANTINE = 'Quarentena de classificação'

// Subcategorias (filtro apenas; a principal continua única).
export const SUBCATEGORIES = {
  'Carnes e Aves': ['Frango e Aves', 'Bovinas', 'Suínas',
    'Peixes e Frutos do Mar', 'Embutidos'],
  Bebidas: ['Vinhos', 'Cervejas', 'Refrigerantes e Sucos',
    'Café e Chás'],
  'Bebê e Pet': ['Bebê', 'Pet'],
  'Limpeza e Lavanderia': ['Limpeza', 'Lavanderia'],
  'Higiene e Beleza': ['Higiene', 'Beleza'],
}

// Termos da cesta básica (score interno; NÃO é categoria).
export const CESTA_TERMS = ['arroz', 'feijao', 'oleo', 'cafe', 'acucar',
  'leite', 'ovos', 'macarrao', 'farinha', 'frango', 'carne', 'queijo',
  'manteiga', 'margarina', 'sabao', 'detergente', 'papel higienico',
  'sabonete', 'banana', 'tomate', 'batata', 'cebola']

// Casamento por palavra inteira: substring vazava categoria —
// "asa" pegava lasanha, "coxa" pegava coxão, "pet" pegava espeto e
// "sache" pegava sachê de azeitona. Última palavra pode vir no plural.
export const termMatch = (product, terms) => {
  const tokens = normTxt(product).split(/[^a-z0-9]+/).filter(Boolean)
  return (terms || []).some((term) => {
    const wt = normTxt(term).split(/[^a-z0-9]+/).filter(Boolean)
    if (!wt.length) return false
    for (let i = 0; i + wt.length <= tokens.length; i++) {
      if (wt.every((t, j) => tokens[i + j] === t ||
        (j === wt.length - 1 && (tokens[i + j] === t + 's' ||
          tokens[i + j] === t + 'es')))) return true
    }
    return false
  })
}

// Regras em ordem: a primeira que casa é a categoria principal.
// Específico antes do genérico; frase inteira antes da palavra solta
// (maçã de peito é carne, batata palha é mercearia, suco de uva é
// bebida). Grafias variantes da extração entram aqui (panettone e
// chocottone com dois tês, mucarela, contrafile junto etc.).
const RULES = [
  // Bebê e Pet primeiro: fralda/racao não podem vazar para higiene.
  ['Bebê e Pet', 'Bebê', ['fralda', 'lenco umedecido', 'papinha',
    'mucilon', 'formula infantil', 'leite infantil', 'mamadeira',
    'chupeta']],
  ['Bebê e Pet', 'Pet', ['racao', 'petisco para caes',
    'petisco para gatos', 'areia higienica', 'areia sanitaria',
    'areia para gatos', 'sache para gatos', 'sache para caes',
    'antipulgas', 'coleira', 'shampoo pet']],
  // Carnes e Aves (subcategorias): aves antes de bovinas para
  // "filé de peito de frango" não cair em bovina por "filé".
  ['Carnes e Aves', 'Frango e Aves', ['frango', 'galinha', 'chester',
    'peru', 'tender', 'fiesta', 'ave natalina', 'sobrecoxa',
    'coxinha da asa', 'asa de frango', 'file de coxa', 'coxa de frango',
    'peito de frango', 'coracao de frango', 'moela', 'tulipa', 'ave']],
  ['Carnes e Aves', 'Peixes e Frutos do Mar', ['peixe', 'tilapia',
    'salmao', 'camarao', 'bacalhau', 'atum fresco', 'sardinha fresca',
    'pescada', 'merluza', 'lula', 'polvo']],
  ['Carnes e Aves', 'Embutidos', ['linguica', 'salsicha', 'presunto',
    'apresuntado', 'mortadela', 'salame', 'bacon', 'copa lombo',
    'paio', 'calabresa', 'salaminho', 'peperoni', 'pepperoni', 'charque',
    'carne seca']],
  ['Carnes e Aves', 'Suínas', ['pernil', 'lombo suino', 'lombo',
    'bisteca', 'panceta', 'barrigada', 'paleta suina', 'costelinha',
    'joelho', 'orelha de porco', 'pe de porco', 'suino', 'suina',
    'porco', 'leitao', 'sua']],
  ['Carnes e Aves', 'Bovinas', ['picanha', 'contra file', 'contrafile',
    'file mignon', 'maca de peito', 'carne moida', 'acem', 'patinho',
    'coxao', 'lagarto', 'musculo', 'costela', 'cupim', 'alcatra',
    'maminha', 'fraldinha', 'bife', 'ancho', 'chorizo', 'entrecote',
    'capa de contrafile', 'capa de file', 'rabada', 'mocoto',
    'bucho', 'figado', 'toucinho', 'carne bovina', 'bovino',
    'bovina', 'carne']],
  ['Mercearia', '', ['leite condensado', 'creme de leite', 'leite em po']],
  ['Doces e Snacks', '', ['ovo de pascoa']],
  // Frios e Laticínios: queijo/leite antes de mercearia genérica.
  ['Frios e Laticínios', '', ['queijo', 'mussarela', 'mucarela',
    'parmesao', 'provolone', 'gorgonzola', 'ricota', 'cream cheese',
    'requeijao', 'manteiga', 'margarina', 'iogurte', 'bebida lactea',
    'leite fermentado', 'yakult', 'coalhada', 'chantilly', 'nata',
    'ovo', 'ovos', 'duzia de ovos', 'bandeja de ovos', 'leite']],
  // Padaria e Congelados: panetone/panettone aqui (etiqueta Natal à
  // parte), congelado antes de hortifruti (legumes congelados).
  ['Padaria e Congelados', '', ['panetone', 'panettone', 'chocotone',
    'chocottone', 'pao de forma', 'pao frances', 'pao de queijo',
    'pao', 'bolo', 'rosquinha', 'croissant', 'rosca', 'torta', 'pizza', 'sorvete',
    'picole', 'acai', 'hamburguer', 'nuggets', 'empanado', 'coxinha',
    'esfiha', 'pastel congelado', 'lasanha congelada', 'batata frita',
    'polpa de fruta', 'ervilha congelada', 'milho congelado',
    'legumes congelados', 'mandioca congelada', 'congelado',
    'congelada', 'salgadinho congelado', 'queijo coalho espeto']],
  // Bebidas (subcategorias) antes de hortifruti: suco de uva, água
  // de coco e chá gelado são bebida, não fruta.
  ['Bebidas', 'Vinhos', ['vinho', 'espumante', 'prosecco', 'frisante',
    'sangria', 'sidra', 'champagne', 'licor', 'aperitivo']],
  ['Bebidas', 'Cervejas', ['cerveja', 'long neck', 'latao']],
  ['Bebidas', 'Café e Chás', ['cafe', 'cha', 'achocolatado',
    'capuccino', 'cappuccino', 'toddy', 'nescau']],
  ['Bebidas', 'Refrigerantes e Sucos', ['refrigerante', 'coca cola',
    'coca', 'guarana', 'suco', 'nectar', 'refresco', 'energetico',
    'isotonico', 'agua mineral', 'agua de coco', 'agua', 'vodka',
    'whisky', 'gin', 'cachaca', 'tequila', 'kombucha', 'bebida alcoolica', 'bebida mista', 'chopp', 'conhaque']],
  // Hortifruti depois das frases que vazam (batata palha/chips são
  // mercearia/doces, não hortifruti).
  ['Mercearia', '', ['batata palha', 'farofa', 'uva passa']],
  ['Doces e Snacks', '', ['biscoito de polvilho', 'biscoito polvilho']],
  ['Doces e Snacks', '', ['batata chips']],
  ['Hortifruti', '', ['banana', 'maca', 'laranja', 'limao', 'tangerina',
    'mexerica', 'ponkan', 'abacaxi', 'mamao', 'melancia', 'melao',
    'manga', 'pera', 'uva', 'morango', 'kiwi', 'pessego', 'ameixa',
    'goiaba', 'maracuja', 'abacate', 'coco', 'tomate', 'cebola',
    'alho', 'batata doce', 'batata', 'cenoura', 'beterraba', 'abobora',
    'abobrinha', 'mandioca', 'aipim', 'inhame', 'cara', 'chuchu',
    'pepino', 'pimentao', 'berinjela', 'jilo', 'quiabo', 'vagem',
    'milho verde', 'alface', 'couve', 'brocolis', 'couve flor',
    'repolho', 'rucula', 'agriao', 'espinafre', 'cheiro verde',
    'salsinha', 'cebolinha', 'coentro', 'hortela', 'gengibre',
    'cogumelo', 'champignon', 'cereja', 'mamaozinho', 'limao siciliano',
    'pitaya', 'pitaia']],
  ['Arroz Feijão e Básicos', '', ['arroz', 'feijao', 'oleo de soja',
    'oleo', 'acucar', 'adocante', 'sal', 'farinha', 'fuba', 'lentilha',
    'grao de bico', 'canjica', 'quirera', 'tapioca', 'polvilho',
    'amido']],
  ['Massas e Molhos', '', ['macarrao', 'espaguete', 'penne', 'fusilli',
    'massa', 'lasanha', 'molho', 'extrato de tomate', 'ketchup',
    'maionese', 'mostarda', 'tempero', 'caldo']],
  ['Doces e Snacks', '', ['biscoito', 'bolacha', 'wafer', 'salgadinho',
    'chips', 'pipoca', 'torrada', 'barra de cereal', 'amendoim',
    'bala', 'bombom', 'pirulito', 'chiclete', 'chocolate', 'pacoca',
    'brigadeiro', 'beijinho', 'doce de leite', 'goiabada', 'gelatina',
    'pudim', 'mousse', 'creme de avela', 'nutella', 'geleia', 'mel',
    'ovo de pascoa', 'whey', 'creatina', 'barra proteica']],
  ['Mercearia', '', ['leite condensado', 'creme de leite',
    'leite em po', 'azeite', 'vinagre', 'atum', 'sardinha', 'azeitona',
    'palmito', 'milho', 'ervilha', 'conserva', 'picles', 'fermento',
    'aveia', 'granola', 'cereal', 'castanha', 'nozes', 'passas',
    'uva passa', 'soja', 'creme de milho', 'doce de pessego']],
  ['Limpeza e Lavanderia', 'Lavanderia', ['sabao em po',
    'sabao liquido', 'lava roupas', 'amaciante', 'alvejante',
    'tira manchas']],
  ['Limpeza e Lavanderia', 'Limpeza', ['agua sanitaria', 'detergente',
    'sabao', 'desinfetante', 'esponja', 'alcool', 'limpador',
    'multiuso', 'veja', 'omo', 'cloro', 'lustra moveis', 'inseticida',
    'repelente', 'saco de lixo', 'vassoura', 'rodo', 'pano de chao',
    'flanela', 'desengordurante', 'limpa vidros', 'cera liquida']],
  ['Higiene e Beleza', 'Beleza', ['shampoo', 'condicionador',
    'tintura', 'hidratante', 'protetor solar', 'perfume', 'colonia',
    'esmalte', 'maquiagem', 'batom', 'mascara capilar',
    'oleo corporal', 'creme de tratamento']],
  ['Higiene e Beleza', 'Higiene', ['creme dental', 'pasta de dente',
    'escova de dente', 'fio dental', 'enxaguante bucal', 'sabonete',
    'desodorante', 'absorvente', 'barbeador', 'aparelho de barbear', 'lamina de barbear',
    'creme de barbear', 'algodao', 'cotonete', 'lenco de papel',
    'talco', 'antisseptico', 'palmolive']],
  ['Casa e Utilidades', '', ['papel higienico', 'papel toalha',
    'guardanapo', 'pilha', 'bateria', 'lampada', 'vela', 'fosforo',
    'isqueiro', 'papel aluminio', 'filme pvc', 'copo descartavel',
    'prato descartavel', 'talher descartavel', 'saco plastico',
    'marmita', 'panela', 'frigideira', 'copo', 'prato', 'talher',
    'faca', 'garfo', 'colher', 'pote', 'vasilha', 'balde', 'bacia',
    'cabide', 'toalha', 'lencol', 'travesseiro', 'cobertor', 'chinelo',
    'sandalia', 'meia', 'cueca', 'calcinha', 'camiseta', 'bermuda',
    'calca', 'vestido', 'brinquedo', 'caderno', 'caneta', 'lapis',
    'cola', 'tesoura', 'fita adesiva', 'tabua de passar', 'assadeira',
    'aspirador', 'churrasqueira', 'carvao', 'caixa termica', 'taca',
    'pneu', 'caixa organizadora', 'garrafa termica']],
]

// Etiquetas de ocasião por produto (não mudam a categoria principal).
const OCCASION_RULES = [
  ['Natal', ['panetone', 'panettone', 'chocotone', 'chocottone',
    'chester', 'peru', 'tender', 'fiesta', 'ave natalina', 'cereja',
    'nozes', 'castanha', 'passas', 'uva passa', 'espumante', 'sidra']],
  ['Páscoa', ['ovo de pascoa', 'bacalhau']],
]
export const occasionTagsOf = (product) => OCCASION_RULES
  .filter(([, terms]) => termMatch(product, terms)).map(([tag]) => tag)

// Categoria principal grossa antiga (main.js) -> categoria nova, só
// como reserva quando o dicionário acima não casa.
const PRINCIPAL_TO_CATEGORY = {
  Pet: 'Bebê e Pet',
  Limpeza: 'Limpeza e Lavanderia',
  Higiene: 'Higiene e Beleza',
  'Padaria e congelados': 'Padaria e Congelados',
  'Carnes e frios': 'Carnes e Aves',
  'Laticínios e ovos': 'Frios e Laticínios',
  Hortifruti: 'Hortifruti',
  Bebidas: 'Bebidas',
  Mercearia: 'Mercearia',
  'Utilidades e casa': 'Casa e Utilidades',
}

// Classificação completa da oferta. override = correção manual do
// admin (categoria principal do vocabulário controlado), que vence a
// regra automática quando presente. category null = quarentena.
export function classifyOffer(product, principal, override) {
  const occasions = occasionTagsOf(product)
  if (override && CATEGORIES.includes(override)) {
    return { category: override, subcategory: '', occasions,
      quarantine: false, source: 'manual' }
  }
  for (const [category, subcategory, terms] of RULES) {
    if (termMatch(product, terms)) {
      return { category, subcategory, occasions, quarantine: false,
        source: 'regra' }
    }
  }
  if (CATEGORIES.includes(principal)) {
    return { category: principal, subcategory: '', occasions,
      quarantine: false, source: 'principal' }
  }
  const mapped = PRINCIPAL_TO_CATEGORY[principal]
  if (mapped) {
    return { category: mapped, subcategory: '', occasions,
      quarantine: false, source: 'principal' }
  }
  return { category: null, subcategory: '', occasions,
    quarantine: true, source: 'quarentena' }
}

// Categoria principal da oferta, ou QUARANTINE quando não classifica.
// Nunca devolve "Outros": quarentena é alerta, não categoria de arte.
export function singleCategoryOf(product, principal, override) {
  return classifyOffer(product, principal, override).category || QUARANTINE
}
export const isQuarantined = (product, principal, override) =>
  classifyOffer(product, principal, override).quarantine

// Compatibilidade com temas/categorias antigos gravados (fila,
// rascunhos, estado): categoria antiga vira a principal nova mais
// próxima; etiqueta de ocasião passa direto; ocasião antiga de
// calendário vira a categoria que ela representava.
const LEGACY_MAP = {
  Natal: 'Natal', Páscoa: 'Páscoa',
  Carnes: 'Carnes e Aves', 'Frango & Aves': 'Carnes e Aves',
  'Peixes & Frutos do Mar': 'Carnes e Aves',
  'Frios & Embutidos': 'Carnes e Aves',
  'Laticínios & Ovos': 'Frios e Laticínios',
  'Padaria & Café da Manhã': 'Padaria e Congelados',
  Congelados: 'Padaria e Congelados',
  'Arroz, Feijão & Básicos': 'Arroz Feijão e Básicos',
  Vinhos: 'Bebidas', Cervejas: 'Bebidas',
  'Refrigerantes & Sucos': 'Bebidas', 'Café & Chás': 'Bebidas',
  Bombonière: 'Doces e Snacks', 'Doces & Sobremesas': 'Doces e Snacks',
  'Biscoitos & Snacks': 'Doces e Snacks', Fitness: 'Doces e Snacks',
  Limpeza: 'Limpeza e Lavanderia', Lavanderia: 'Limpeza e Lavanderia',
  'Cuidados Pessoais': 'Higiene e Beleza', Beleza: 'Higiene e Beleza',
  'Bebê & Crianças': 'Bebê e Pet', Pet: 'Bebê e Pet',
  Outros: QUARANTINE,
  'Cesta Econômica': 'Mercearia', 'Dia do Hortifruti': 'Hortifruti',
  'Quarta Verde': 'Hortifruti', Churrasco: 'Carnes e Aves',
  'Ano Novo': 'Bebidas', 'Festa Junina': 'Mercearia',
  'Dia das Mães': 'Doces e Snacks', 'Dia dos Pais': 'Carnes e Aves',
  'Dia dos Namorados': 'Doces e Snacks', Carnaval: 'Bebidas',
  'Volta às Aulas': 'Doces e Snacks', 'Black Friday': 'Mercearia',
  'Fim de Semana': 'Carnes e Aves', 'Economia da Semana': 'Mercearia',
}
export const normalizeCategoryTheme = (theme) =>
  THEME_CATEGORIES.includes(theme) ? theme
    : LEGACY_MAP[theme] || 'Mercearia'

// A oferta pertence ao tema? Tema de ocasião casa pela etiqueta;
// categoria casa só pela principal única. Quarentena não casa com
// categoria nenhuma (fora de seleção e arte).
export function themeMatchOffer(product, principal, theme, override) {
  const t = normalizeCategoryTheme(theme)
  if (OCCASION_TAGS.includes(t)) return occasionTagsOf(product).includes(t)
  return classifyOffer(product, principal, override).category === t
}

// Rótulos da oferta: categoria principal + etiquetas de ocasião.
export const themesOfOffer = (product, principal, override) => {
  const c = classifyOffer(product, principal, override)
  return [c.category || QUARANTINE, ...c.occasions]
}
