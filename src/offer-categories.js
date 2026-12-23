// Associação oferta↔categoria, fonte única (23/12/2026).
//
// Categoria principal do produto (categoryOf, em main.js) + temas
// aplicáveis derivados pelas regras daqui. Tema se sobrepõe de
// propósito: Chester é Natal, Carnes e Frango & Aves; panetone é
// Natal e Doces & Sobremesas.
//
// Estúdio de Prompts (lista, filtro, fila/preset, prévia, prompt e
// legenda) e aba Ofertas (filtro e selos do card) consultam ESTA
// mesma associação — nenhuma tela tem lista de palavras própria,
// senão o filtro mente e o folheto sai inconsistente.

const normTxt = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

// Categorias temáticas da arte (lista do Jack). O casamento usa a
// categoria já calculada do produto + termos do tema; é classificação
// para montar a arte, nunca altera preço/validade/mercado.
export const THEME_CATEGORIES = ['Cesta Econômica', 'Hortifruti', 'Dia do Hortifruti',
  'Quarta Verde', 'Carnes', 'Churrasco', 'Frango & Aves', 'Peixes & Frutos do Mar',
  'Frios & Embutidos', 'Laticínios & Ovos', 'Padaria & Café da Manhã',
  'Mercearia', 'Arroz, Feijão & Básicos', 'Massas & Molhos', 'Congelados',
  'Bebidas', 'Vinhos', 'Cervejas', 'Refrigerantes & Sucos', 'Café & Chás',
  'Bombonière', 'Doces & Sobremesas', 'Biscoitos & Snacks', 'Fitness',
  'Limpeza', 'Lavanderia', 'Cuidados Pessoais', 'Beleza', 'Bebê & Crianças',
  'Pet', 'Casa & Utilidades', 'Natal', 'Ano Novo', 'Páscoa', 'Festa Junina',
  'Dia das Mães', 'Dia dos Pais', 'Dia dos Namorados', 'Carnaval',
  'Volta às Aulas', 'Black Friday', 'Fim de Semana', 'Economia da Semana']
export const THEME_TERMS = {
  'Dia do Hortifruti': [], 'Quarta Verde': [],
  Churrasco: ['carne', 'linguica', 'frango', 'costela', 'picanha', 'acem', 'patinho', 'pernil', 'lombo', 'carvao', 'cerveja', 'farofa', 'pao de alho'],
  'Frango & Aves': ['frango', 'galinha', 'peito de frango', 'coxa de frango', 'sobrecoxa', 'asa de frango', 'coxinha da asa', 'file de coxa', 'chester', 'peru', 'fiesta'],
  'Peixes & Frutos do Mar': ['peixe', 'tilapia', 'salmao', 'camarao', 'atum', 'sardinha', 'bacalhau'],
  'Frios & Embutidos': ['presunto', 'queijo', 'mortadela', 'salame', 'bacon', 'salsicha', 'linguica', 'mussarela'],
  'Laticínios & Ovos': ['leite', 'queijo', 'iogurte', 'manteiga', 'margarina', 'requeijao', 'ovo', 'nata'],
  'Arroz, Feijão & Básicos': ['arroz', 'feijao', 'oleo', 'acucar', 'sal', 'farinha', 'macarrao', 'cafe'],
  'Massas & Molhos': ['macarrao', 'massa', 'molho', 'extrato', 'lasanha', 'pizza', 'ketchup', 'maionese'],
  Congelados: ['congelado', 'pizza', 'lasanha', 'sorvete', 'hamburguer', 'nuggets', 'batata frita', 'polpa'],
  Vinhos: ['vinho', 'espumante', 'prosecco', 'frisante', 'sangria', 'sidra'],
  Cervejas: ['cerveja', 'long neck', 'latao'],
  'Refrigerantes & Sucos': ['refrigerante', 'suco', 'nectar', 'refresco', 'energetico', 'isotonico', 'agua'],
  'Café & Chás': ['cafe', 'cha', 'achocolatado', 'capuccino', 'cappuccino'],
  'Doces & Sobremesas': ['chocolate', 'doce', 'bombom', 'pudim', 'mousse', 'sorvete', 'panetone', 'bolo', 'leite condensado'],
  'Biscoitos & Snacks': ['biscoito', 'bolacha', 'salgadinho', 'amendoim', 'castanha', 'pipoca', 'batata palha'],
  Lavanderia: ['sabao', 'amaciante', 'detergente', 'agua sanitaria', 'alvejante', 'tira manchas'],
  Beleza: ['shampoo', 'condicionador', 'hidratante', 'protetor solar', 'sabonete', 'desodorante', 'tintura'],
  'Bebê & Crianças': ['fralda', 'lenco umedecido', 'papinha', 'leite em po', 'mucilon', 'achocolatado', 'biscoito'],
  Pet: ['racao', 'petisco para caes', 'petisco para gatos', 'areia higienica', 'areia sanitaria', 'areia para gatos', 'sache para gatos', 'sache para caes', 'antipulgas', 'coleira'],
  'Casa & Utilidades': ['papel higienico', 'papel toalha', 'guardanapo', 'esponja', 'saco de lixo', 'vela', 'pilha', 'lampada'],
  Natal: ['panetone', 'chocotone', 'peru', 'chester', 'tender', 'fiesta', 'ave natalina', 'bacalhau', 'lombo', 'pernil', 'vinho', 'espumante', 'sidra', 'nozes', 'castanha', 'uva passa', 'frutas secas', 'damasco', 'tamara', 'pistache', 'amendoa', 'cereja', 'farofa', 'azeite'],
  'Ano Novo': ['espumante', 'vinho', 'cerveja', 'lentilha', 'uva', 'pernil', 'lombo', 'queijo'],
  'Páscoa': ['chocolate', 'ovo de pascoa', 'bacalhau', 'peixe', 'azeite', 'vinho'],
  'Festa Junina': ['milho', 'canjica', 'pacoca', 'amendoim', 'pipoca', 'cuscuz', 'fuba', 'quentao', 'vinho'],
  'Dia das Mães': ['chocolate', 'vinho', 'queijo', 'bolo', 'cafe', 'espumante', 'bombom'],
  'Dia dos Pais': ['cerveja', 'carne', 'churrasco', 'vinho', 'queijo', 'amendoim'],
  'Dia dos Namorados': ['vinho', 'chocolate', 'queijo', 'espumante', 'morango', 'fondue'],
  Carnaval: ['cerveja', 'refrigerante', 'energetico', 'agua', 'salgadinho', 'amendoim'],
  'Volta às Aulas': ['biscoito', 'suco', 'leite', 'achocolatado', 'cereal', 'pao', 'fruta', 'iogurte'],
  'Black Friday': [],
  'Fim de Semana': ['cerveja', 'carne', 'linguica', 'refrigerante', 'pizza', 'sorvete', 'chocolate'],
  'Economia da Semana': [],
  'Cuidados Pessoais': ['shampoo', 'condicionador', 'pasta de dente', 'creme dental',
    'sabonete', 'desodorante', 'escova de dente', 'fio dental', 'absorvente', 'fralda',
    'protetor solar', 'hidratante', 'barbeador', 'lenco'],
  Fitness: ['whey', 'proteina', 'creatina', 'barra proteica', 'isotonico', 'aveia',
    'granola', 'iogurte grego', 'castanha', 'amendoim', 'chia', 'linhaca', 'quinoa'],
  'Padaria & Café da Manhã': ['pao', 'bolo', 'croissant', 'rosca', 'cafe', 'leite',
    'manteiga', 'margarina', 'achocolatado', 'cereal', 'tapioca', 'cuscuz', 'queijo',
    'presunto', 'geleia', 'mel'],
  'Bombonière': ['chocolate', 'bala', 'bombom', 'pirulito', 'chiclete', 'pacoca',
    'doce', 'brigadeiro', 'beijinho', 'nutella', 'bis', 'kit kat', 'sonho de valsa'],
}

export const CESTA_TERMS = ['arroz', 'feijao', 'oleo', 'cafe', 'acucar', 'leite', 'ovos', 'macarrao',
  'farinha', 'frango', 'carne', 'queijo', 'manteiga', 'margarina', 'sabao', 'detergente',
  'papel higienico', 'sabonete', 'banana', 'tomate', 'batata', 'cebola']

// Casamento por palavra inteira (23/12): substring vazava categoria —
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

// Um tema do campo "Categoria / tema" do Estúdio casa com a oferta?
// product = nome do produto; category = categoria principal
// (categoryOf(product)); theme = item de THEME_CATEGORIES.
export function themeMatchOffer(product, category, theme) {
  switch (theme) {
    case 'Hortifruti': case 'Dia do Hortifruti': case 'Quarta Verde':
      return category === 'Hortifruti'
    case 'Carnes': return category === 'Carnes e frios'
    case 'Black Friday': case 'Economia da Semana': return true
    case 'Limpeza': return category === 'Limpeza'
    case 'Cuidados Pessoais': return category === 'Higiene' ||
      termMatch(product, THEME_TERMS['Cuidados Pessoais'])
    case 'Bebidas': return category === 'Bebidas'
    case 'Mercearia': return ['Mercearia', 'Laticínios e ovos'].includes(category)
    case 'Cesta Econômica': return termMatch(product, CESTA_TERMS) &&
      !termMatch(product, ['leite condensado', 'creme de leite',
        'batata palha', 'batata chips', 'leite em po'])
    default: return termMatch(product, THEME_TERMS[theme] || [])
  }
}

// Todos os temas aplicáveis à oferta, na ordem de THEME_CATEGORIES.
export const themesOfOffer = (product, category) =>
  THEME_CATEGORIES.filter((c) => themeMatchOffer(product, category, c))
