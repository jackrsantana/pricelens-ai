// Critério absoluto anti-propaganda-enganosa (Jackson, 26/12/2026):
// nunca afirmar menor preço/economia se houver menor real vigente fora
// do comparativo, rival mais barato/igual, ou condição de clube/grupo
// sem sinalização junto do preço. Puro, testável sem DOM.
export function auditHonesty(items = []) {
  const violations = []
  for (const r of items) {
    const o = r.o || r
    const name = o.product || 'oferta'
    const rivals = r.rivals || []
    for (const rival of rivals) {
      if (rival.price <= o.price) violations.push(
        `${name}: rival ${rival.price} não é maior que o destaque ${o.price} — proibido afirmar menor/economia`)
    }
    if ((r.outside || []).length && r.claimsLowest) violations.push(
      `${name}: há menor fora do comparativo — só com nota ⚠️ Há menor, sem afirmar menor preço`)
    if ((o.condition || r.condition) && r.claimsGeneralPrice) violations.push(
      `${name}: preço condicionado (clube/grupo/pack) não pode ser anunciado como preço geral`)
  }
  return { ok: violations.length === 0, violations }
}
export const HONESTY_CLAUSE = 'ABSOLUTE HONESTY RULE: never claim lowest price, cheapest market or savings for any card unless the comparison line on that same card proves it with the second-lowest price of the same product, quantity and brand; if a ⚠️ Há menor note is present, keep it verbatim and make no lowest-price claim for that card; club/group/pack conditions must stay written next to the price and never be presented as the general price.'
