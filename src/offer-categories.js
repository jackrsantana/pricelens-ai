// Categoria ÚNICA da oferta, fonte única (23/12/2026, decisão de Jackson
// após os 3 slides: farofa em Hortifruti e Chester repetido em Natal e
// Carnes). Cada oferta tem UMA categoria, a que mais se adequa ao
// produto, e é essa que vale na lista, no filtro, na fila, na prévia,
// no prompt, na legenda e na aba Ofertas. A associação multi-tema
// anterior (categoria principal + temas sobrepostos) foi substituída:
// tema de ocasião (Dia do Hortifruti, Quarta Verde, Churrasco, Cesta
// Econômica, Black Friday etc.) não é categoria de produto e saiu da
// lista; produto inerentemente natalino (chester, peru, tender, fiesta,
// panetone, chocotone) é Natal e só Natal — não volta em Carnes.
//
// Como reconcilia: a categoria principal antiga (categoryOf em main.js,
// taxonomia grossa: Carnes e frios, Padaria e congelados, Higiene...)
// continua existindo só como base interna; singleCategoryOf refina para
// a categoria única da lista abaixo com regras específicas primeiro
// (o específico vence o genérico) e a base como reserva. Nenhuma tela
// mantém lista de palavras própria.

const normTxt = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

// Categorias únicas (lista do Estúdio/aba Ofertas/fila). Nome do export
// mantido por compatibilidade com os imports existentes.
export const THEME_CATEGORIES = ['Natal', 'Hortifruti', 'Carnes',
  'Frango & Aves', 'Peixes & Frutos do Mar', 'Frios & Embutidos',
  'Laticínios & Ovos', 'Padaria & Café da Manhã', 'Mercearia',
  'Arroz, Feijão & Básicos', 'Massas & Molhos', 'Congelados',
  'Bebidas', 'Vinhos', 'Cervejas', 'Refrigerantes & Sucos', 'Café & Chás',
  'Bombonière', 'Doces & Sobremesas', 'Biscoitos & Snacks', 'Fitness',
  'Limpeza', 'Lavanderia', 'Cuidados Pessoais', 'Beleza',
  'Bebê & Crianças', 'Pet', 'Casa & Utilidades', 'Páscoa', 'Outros']
export const CATEGORIES = THEME_CATEGORIES

// Termos da cesta básica (critério editorial antigo, mantido só para o
// score interno; NÃO é categoria e não filtra oferta nenhuma).
export const CESTA_TERMS = ['arroz', 'feijao', 'oleo', 'cafe', 'acucar', 'leite', 'ovos', 'macarrao',
  'farinha', 'frango', 'carne', 'queijo', 'manteiga', 'margarina', 'sabao', 'detergente',
  'papel higienico', 'sabonete', 'banana', 'tomate', 'batata', 'cebola']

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

// Regras específicas, em ordem: a primeira que casa é a categoria única.
// Só entra aqui o que a categoria principal grossa não decide sozinha
// ou decide errado para a lista (chester, farofa, vinho, fralda...).
const SPECIFIC_RULES = [
  // Inerentemente natalino: Natal e só Natal (não repete em Carnes).
  ['Natal', ['panetone', 'chocotone', 'chester', 'peru', 'tender',
    'fiesta', 'ave natalina']],
  ['Páscoa', ['ovo de pascoa']],
  ['Pet', ['racao', 'petisco para caes', 'petisco para gatos',
    'areia higienica', 'areia sanitaria', 'areia para gatos',
    'sache para gatos', 'sache para caes', 'antipulgas', 'coleira']],
  ['Bebê & Crianças', ['fralda', 'lenco umedecido', 'papinha', 'mucilon']],
  // Farofa é mercearia, nunca Hortifruti/Natal/Churrasco.
  ['Mercearia', ['farofa', 'leite condensado', 'creme de leite',
    'leite em po', 'azeite', 'vinagre', 'atum', 'sardinha', 'azeitona',
    'palmito', 'batata palha', 'batata chips']],
  ['Biscoitos & Snacks', ['biscoito', 'bolacha', 'wafer', 'salgadinho',
    'chips', 'pipoca', 'torrada', 'barra de cereal', 'amendoim']],
  ['Bombonière', ['bala', 'bombom', 'pirulito', 'chiclete', 'chocolate',
    'pacoca', 'brigadeiro', 'beijinho']],
  ['Doces & Sobremesas', ['doce de leite', 'goiabada', 'gelatina',
    'pudim', 'mousse', 'creme de avela', 'nutella', 'geleia', 'mel']],
  ['Fitness', ['whey', 'creatina', 'barra proteica', 'proteina']],
  ['Vinhos', ['vinho', 'espumante', 'prosecco', 'frisante', 'sangria',
    'sidra', 'champagne']],
  ['Cervejas', ['cerveja', 'long neck', 'latao']],
  ['Café & Chás', ['cafe', 'cha', 'achocolatado', 'capuccino', 'cappuccino']],
  ['Refrigerantes & Sucos', ['refrigerante', 'suco', 'nectar', 'refresco',
    'energetico', 'isotonico', 'agua mineral', 'agua de coco', 'agua']],
  ['Congelados', ['congelado', 'congelada', 'sorvete', 'picole', 'acai',
    'nuggets', 'empanado', 'hamburguer', 'batata frita', 'pizza',
    'polpa de fruta', 'salgadinho congelado']],
  ['Frango & Aves', ['frango', 'galinha', 'sobrecoxa', 'coxinha da asa',
    'asa de frango', 'file de coxa']],
  ['Peixes & Frutos do Mar', ['peixe', 'tilapia', 'salmao', 'camarao',
    'bacalhau', 'atum fresco', 'sardinha fresca']],
  ['Frios & Embutidos', ['presunto', 'apresuntado', 'mortadela', 'salame',
    'bacon', 'salsicha', 'linguica']],
  ['Massas & Molhos', ['macarrao', 'espaguete', 'penne', 'fusilli', 'massa',
    'molho', 'extrato de tomate', 'ketchup', 'maionese', 'mostarda',
    'lasanha']],
  ['Arroz, Feijão & Básicos', ['arroz', 'feijao', 'oleo de soja', 'oleo',
    'acucar', 'sal', 'farinha', 'fuba', 'lentilha', 'grao de bico']],
  ['Lavanderia', ['sabao em po', 'sabao liquido', 'lava roupas',
    'amaciante', 'alvejante', 'tira manchas']],
  ['Casa & Utilidades', ['papel higienico', 'papel toalha', 'guardanapo',
    'esponja', 'saco de lixo', 'vela', 'pilha', 'lampada', 'fosforo',
    'isqueiro', 'papel aluminio', 'filme pvc']],
  ['Beleza', ['shampoo', 'condicionador', 'tintura', 'hidratante',
    'protetor solar', 'perfume', 'colonia', 'esmalte',
    'maquiagem', 'batom', 'mascara capilar', 'oleo corporal']],
  ['Cuidados Pessoais', ['sabonete', 'pasta de dente', 'creme dental',
    'escova de dente', 'fio dental', 'enxaguante bucal', 'desodorante',
    'absorvente', 'barbeador', 'algodao', 'cotonete', 'lenco de papel',
    'talco']],
]

// Categoria principal grossa (main.js) -> categoria única, quando
// nenhuma regra específica casa.
const PRINCIPAL_TO_SINGLE = {
  Pet: 'Pet',
  Limpeza: 'Limpeza',
  Higiene: 'Cuidados Pessoais',
  'Padaria e congelados': 'Padaria & Café da Manhã',
  'Carnes e frios': 'Carnes',
  'Laticínios e ovos': 'Laticínios & Ovos',
  Hortifruti: 'Hortifruti',
  Bebidas: 'Bebidas',
  Mercearia: 'Mercearia',
  'Utilidades e casa': 'Casa & Utilidades',
  Outros: 'Outros',
}

// A categoria única da oferta. product = nome do produto;
// principal = categoria principal grossa (interna do main.js, ou a
// própria categoria única já calculada — a função é idempotente).
export function singleCategoryOf(product, principal) {
  for (const [category, terms] of SPECIFIC_RULES) {
    if (termMatch(product, terms)) return category
  }
  if (THEME_CATEGORIES.includes(principal)) return principal
  return PRINCIPAL_TO_SINGLE[principal] || 'Outros'
}

// Compatibilidade com temas antigos gravados (fila/rascunhos/estado):
// tema de ocasião vira a categoria única mais próxima, sem inventar
// oferta fora da categoria. Categoria válida passa direto.
const LEGACY_THEME_MAP = {
  'Cesta Econômica': 'Mercearia',
  'Dia do Hortifruti': 'Hortifruti',
  'Quarta Verde': 'Hortifruti',
  Churrasco: 'Carnes',
  'Ano Novo': 'Bebidas',
  'Festa Junina': 'Mercearia',
  'Dia das Mães': 'Doces & Sobremesas',
  'Dia dos Pais': 'Carnes',
  'Dia dos Namorados': 'Doces & Sobremesas',
  Carnaval: 'Bebidas',
  'Volta às Aulas': 'Biscoitos & Snacks',
  'Black Friday': 'Mercearia',
  'Fim de Semana': 'Carnes',
  'Economia da Semana': 'Mercearia',
}
export const normalizeCategoryTheme = (theme) =>
  THEME_CATEGORIES.includes(theme) ? theme
    : LEGACY_THEME_MAP[theme] || 'Mercearia'

// A oferta pertence à categoria? Só se a categoria única dela for essa.
// (Assinatura antiga mantida: product, principal, theme.)
export function themeMatchOffer(product, principal, theme) {
  return singleCategoryOf(product, principal) ===
    normalizeCategoryTheme(theme)
}

// Lista com a categoria única (antes: todos os temas sobrepostos).
export const themesOfOffer = (product, principal) =>
  [singleCategoryOf(product, principal)]
