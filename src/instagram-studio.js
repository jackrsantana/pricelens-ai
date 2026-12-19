// ---------- Estúdio Instagram / Post do dia (somente admin) ----------
// Desenho: a arte é um template em canvas com textos e preços EXATOS vindos
// dos dados cadastrados. Nenhum modelo de imagem escreve preço/número aqui —
// IA (quando usada no resto do sistema) só ajuda em texto, nunca na arte.
// A imagem de referência fica só no navegador (sem upload para servidor).

const PRESETS = {
  marca: { label: 'Marca (preto/amarelo/laranja)', bg: '#0a0a0a', accent: '#ffd21f', accent2: '#ff7a1a', text: '#f5f5f0', card: '#1b1b1b' },
  claro: { label: 'Claro', bg: '#fff6df', accent: '#ff7a1a', accent2: '#ffb300', text: '#241a00', card: '#ffffff' },
  vibrante: { label: 'Laranja vibrante', bg: '#ff7a1a', accent: '#ffd21f', accent2: '#141000', text: '#1d0f00', card: '#fff8ec' },
  minimalista: { label: 'Minimalista', bg: '#f4f4ef', accent: '#141414', accent2: '#ffb300', text: '#161616', card: '#ffffff' },
}

const normCmd = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))

function hexToRgb(hex) {
  const m = String(hex || '').match(/^#?([0-9a-f]{6})$/i)
  if (!m) return { r: 20, g: 20, b: 20 }
  const n = parseInt(m[1], 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}
const rgbToHex = ({ r, g, b }) => '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')
const luminance = (hex) => { const { r, g, b } = hexToRgb(hex); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 }
const contrastText = (bgHex) => (luminance(bgHex) > 0.55 ? '#161006' : '#ffffff')
function shade(hex, amt) { // amt -1..1 (negativo escurece)
  const { r, g, b } = hexToRgb(hex)
  const f = (v) => (amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)
  return rgbToHex({ r: f(r), g: f(g), b: f(b) })
}
function readableOn(color, bg, fallback) {
  // Garante que preço/destaque não suma no fundo do card (ex.: amarelo no branco).
  return Math.abs(luminance(color) - luminance(bg)) >= 0.28 ? color : fallback
}

export function createInstagramStudio(ctx) {
  const { esc, money, marketName, todayISO, fmtDate, isValid, normalizeValidity, addDays,
    groups, categoryOf, discountPct, realDiscountPct, priceVerdict, toast } = ctx

  const st = {
    format: 'feed', // feed 1080x1350 | story 1080x1920
    title: 'Ofertas do dia',
    subtitle: 'Compare e pague menos em São Gotardo',
    showSubtitle: true, showDate: true, showMarket: true, showValid: true,
    showDiscount: true, showCTA: true, showLogo: true,
    count: 5, selectedIds: null, includeExpired: false,
    preset: 'marca', colors: { ...PRESETS.marca },
    refDataUrl: '', refMode: 'none', overlay: 0.55, overlayTone: 'dark', extracted: [],
    priceScale: 1, fontScale: 1,
    captionTone: 'economia', caption: '', captionVariant: 0, captionDirty: false,
    commandMsg: '', commandOk: true, hiddenTexts: [],
    layout: 'dia', // dia | top14 (preset diário de maiores descontos)
    baseOffset: 0, // 0 = hoje, 1 = amanhã (postar cedinho)
    mascot: 'lupi', // lupi | faro (Olívia só após a revelação)
    mascotPose: '', // texto livre: pose/cena desejada do mascote
    poseStatus: '', poseBusy: false, // geração da pose com IA
    topCount: 10, // 5 | 10 | 15 | 20
    topCriterion: 'desconto', // desconto | diferenca | preco | vencendo
  }
  let refImg = null
  let logoImg = null
  let logoTried = false
  let lupiImg = null
  let lupiTried = false
  let faroImg = null
  let faroTried = false
  const poseImgs = {} // pose gerada por IA, por mascote (imagem já sem fundo)
  const mascotImg = () => poseImgs[st.mascot] || (st.mascot === 'faro' ? faroImg : lupiImg)
  const hasPoseImg = () => Boolean(poseImgs[st.mascot])
  const mascotName = () => (st.mascot === 'faro' ? 'Faro' : 'Lupi')
  const generatedStamp = () => {
    const now = new Date()
    const d = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(now)
    const t = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(now)
    return `Gerado em ${d} às ${t}`
  }
  const cropImgs = new Map()

  // ---------- seleção inteligente das ofertas do dia ----------
  function scoredOffers() {
    const today = todayISO()
    const gmap = new Map(groups(true).map((g) => [g.best.id, g]))
    const groupByKey = new Map()
    for (const g of groups(true)) for (const o of g.offers) groupByKey.set(o.id, g)
    const pool = ctx.getOffers().filter((o) => {
      if (isValid(o)) return true
      if (!st.includeExpired) return false
      const d = normalizeValidity(o.validUntil, o.createdAt)
      return d && d >= addDays(-14) && d < today // vencida recente, rotulada
    })
    const scored = pool.map((o) => {
      const g = groupByKey.get(o.id)
      const isBest = g && g.best.id === o.id && g.markets >= 2
      const savingPct = isBest ? g.savingPct : 0
      const saving = isBest ? g.saving : 0
      const disc = discountPct(o)
      const real = realDiscountPct(o)
      const valid = normalizeValidity(o.validUntil, o.createdAt)
      const expired = !isValid(o)
      const daysLeft = valid ? Math.round((Date.parse(valid + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 864e5) : 99
      const verdict = priceVerdict(o)
      let score = Math.max(savingPct, disc, real * 0.9)
      score += Math.min(18, saving * 1.6) // economia em R$ também pesa
      if (!expired && daysLeft <= 0) score += 14 // vence hoje
      else if (!expired && daysLeft <= 1) score += 9
      else if (!expired && daysLeft <= 3) score += 5
      if (verdict.count >= 3 && (verdict.label === 'Menor preço já visto' || verdict.label === 'Desconto real')) score += 8
      if (expired) score -= 25
      return { o, g, isBest, saving, savingPct, disc, real, valid, expired, daysLeft, verdict, score,
        category: categoryOf(o.product) }
    }).sort((a, b) => b.score - a.score || a.o.price - b.o.price)
    // Diversidade: penaliza repetir categoria/mercado ao montar o ranking.
    const ranked = []
    const rest = [...scored]
    while (rest.length) {
      let bestIdx = 0, bestVal = -Infinity
      rest.forEach((item, i) => {
        let v = item.score
        v -= ranked.filter((r) => r.category === item.category).length * 7
        v -= ranked.filter((r) => r.o.marketId === item.o.marketId).length * 5
        if (v > bestVal) { bestVal = v; bestIdx = i }
      })
      ranked.push(rest.splice(bestIdx, 1)[0])
    }
    return ranked
  }
  function selectedItems(ranked) {
    const top = ranked.slice(0, st.count)
    if (!st.selectedIds) return top
    const chosen = ranked.filter((r) => st.selectedIds.includes(r.o.id))
    return chosen.length ? chosen.slice(0, 6) : top
  }
  function dayInsights(ranked) {
    const valid = ctx.getOffers().filter(isValid)
    const comp = groups(true).filter((g) => g.markets >= 2)
    const out = []
    const today = todayISO()
    const expiringToday = valid.filter((o) => normalizeValidity(o.validUntil, o.createdAt) === today)
    const wins = {}
    for (const g of comp) wins[g.best.marketId] = (wins[g.best.marketId] || 0) + 1
    const leader = Object.entries(wins).sort((a, b) => b[1] - a[1])[0]
    if (comp.length) {
      const t = [...comp].sort((a, b) => b.saving - a.saving)[0]
      out.push(`Maior economia entre mercados: ${t.product} ${t.qty}${t.unit} — ${money(t.saving)} (${t.savingPct.toFixed(0)}%) no ${marketName(t.best.marketId)} vs ${marketName(t.worst.marketId)}.`)
      out.push(`Economia potencial somada nos ${comp.length} produto(s) comparado(s): ${money(comp.reduce((a, g) => a + g.saving, 0))}.`)
    }
    const bestDisc = [...valid].sort((a, b) => discountPct(b) - discountPct(a))[0]
    if (bestDisc && discountPct(bestDisc) >= 1) {
      out.push(`Maior desconto de folheto: ${bestDisc.product} ${bestDisc.qty}${bestDisc.unit} de ${money(bestDisc.oldPrice)} por ${money(bestDisc.price)} (−${discountPct(bestDisc).toFixed(0)}%) no ${marketName(bestDisc.marketId)}.`)
    }
    if (leader && leader[1] > 0) out.push(`${marketName(leader[0])} é o mais barato em ${leader[1]} produto(s) comparado(s).`)
    if (expiringToday.length) out.push(`${expiringToday.length} oferta(s) vencem hoje (${fmtDate(today)}) — urgência real para o post.`)
    const verdictWin = ranked.find((r) => r.verdict.count >= 3 && r.verdict.label === 'Menor preço já visto')
    if (verdictWin) out.push(`${verdictWin.o.product} ${verdictWin.o.qty}${verdictWin.o.unit} está no menor preço já visto no histórico.`)
    out.push(`${valid.length} oferta(s) vigente(s) em ${ctx.getMarkets().length} mercado(s) cadastrado(s).`)
    return out
  }

  // ---------- legenda dinâmica (só números reais) ----------
  function buildCaption(items) {
    const today = fmtDate(todayISO())
    const lines = items.map((r) => {
      const bits = [`• ${r.o.product} ${r.o.qty}${r.o.unit} — ${money(r.o.price)}`]
      if (st.showMarket) bits.push(`no ${marketName(r.o.marketId)}`)
      if (r.disc >= 1) bits.push(`(de ${money(r.o.oldPrice)}, −${r.disc.toFixed(0)}%)`)
      else if (r.isBest && r.saving > 0) bits.push(`(economia de ${money(r.saving)} vs outro mercado)`)
      if (r.expired) bits.push(`⚠️ venceu em ${fmtDate(r.valid)}`)
      else if (st.showValid && r.valid) bits.push(`válido até ${fmtDate(r.valid)}`)
      return bits.join(' ')
    })
    const topSaving = items.filter((r) => r.isBest && r.saving > 0).sort((a, b) => b.saving - a.saving)[0]
    const openers = {
      direto: [`Ofertas do dia em São Gotardo (${today}):`, `Preços conferidos hoje (${today}) nos mercados da cidade:`],
      animado: [`🔎 Achamos preço bom hoje em São Gotardo! (${today})`, `🚨 Ofertas do dia no ar — ${today} em São Gotardo:`],
      economia: [`💰 Onde está mais barato hoje em São Gotardo (${today}):`, `Antes de ir ao mercado, olha isso (${today}):`],
    }
    const closers = {
      direto: 'Compare tudo no link da bio antes de sair de casa.',
      animado: 'Corre no link da bio, compara e paga menos! 👇',
      economia: 'A comparação completa, produto a produto, está no link da bio. Compare e pague menos. 👇',
    }
    const opener = openers[st.captionTone][st.captionVariant % openers[st.captionTone].length]
    const parts = [opener, '', ...lines]
    if (topSaving) parts.push('', `Maior economia do recorte: ${money(topSaving.saving)} em ${topSaving.o.product} ${topSaving.o.qty}${topSaving.o.unit}.`)
    parts.push('', closers[st.captionTone], '@pricelens.ai · preços sob a lupa 🔎')
    const cats = [...new Set(items.map((r) => r.category))]
      .map((c) => '#' + normCmd(c).replace(/[^a-z0-9]+/g, ''))
      .filter((t) => t.length > 3 && t !== '#outros')
    const tags = ['#SaoGotardo', '#SaoGotardoMG', '#OfertasDoDia', '#Economia', '#PrecoBaixo',
      '#Mercado', '#PriceLensAI', ...cats].slice(0, 10)
    parts.push('', tags.join(' '))
    return parts.join('\n')
  }
  function refreshCaption(items, force = false) {
    if (st.captionDirty && !force) return
    st.caption = items.length ? buildCaption(items)
      : 'Sem ofertas vigentes para montar a legenda de hoje. Cadastre um folheto novo ou inclua vencidas recentes (rotuladas) no Estúdio.'
    st.captionDirty = false
  }

  // ---------- desenho da arte (canvas, textos exatos) ----------
  const isHidden = (text) => st.hiddenTexts.some((h) => h && normCmd(text).includes(h))
  function wrapText(g, text, maxW, maxLines) {
    const words = String(text || '').split(/\s+/).filter(Boolean)
    const lines = []
    let line = ''
    for (const w of words) {
      const test = line ? line + ' ' + w : w
      if (g.measureText(test).width <= maxW || !line) line = test
      else { lines.push(line); line = w; if (lines.length === maxLines) break }
    }
    if (lines.length < maxLines && line) lines.push(line)
    if (lines.length === maxLines) {
      let last = lines[maxLines - 1]
      while (last && g.measureText(last + '…').width > maxW) last = last.slice(0, -1)
      const consumed = lines.join(' ').split(/\s+/).length
      if (consumed < words.length) lines[maxLines - 1] = last + '…'
    }
    return lines
  }
  function roundRect(g, x, y, w, h, r) {
    g.beginPath()
    g.moveTo(x + r, y)
    g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r)
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath()
  }

  // ---------- preset Top 14 descontos (folheto diário) ----------
  const baseDate = () => addDays(st.baseOffset)
  function top14Items() {
    const base = baseDate()
    const seen = new Set()
    return ctx.getOffers()
      .filter((o) => o.oldPrice > o.price)
      .map((o) => ({ o, disc: discountPct(o), valid: normalizeValidity(o.validUntil, o.createdAt) }))
      .filter((r) => !r.valid || r.valid >= base)
      .sort((a, b) => {
        if (st.topCriterion === 'diferenca') return (b.o.oldPrice - b.o.price) - (a.o.oldPrice - a.o.price)
        if (st.topCriterion === 'preco') return a.o.price - b.o.price
        if (st.topCriterion === 'vencendo') return (a.valid || '9999-12-31').localeCompare(b.valid || '9999-12-31')
        return b.disc - a.disc || a.o.price - b.o.price
      })
      .filter((r) => {
        const k = `${r.o.product.toLowerCase()}|${r.o.marketId}`
        if (seen.has(k)) return false
        seen.add(k); return true
      })
      .slice(0, st.topCount)
  }
  function top14Caption(items) {
    const maxDisc = items.length ? Math.round(Math.max(...items.map((r) => r.disc))) : 0
    return [
      `🔎 TOP ${st.topCount} OFERTAS de hoje em São Gotardo!`,
      '',
      `O ${mascotName()} ficou de olho nos folhetos e separou as ofertas vigentes do ranking, com preço antigo, preço atual e o mercado de cada uma. 🛒💛`, 
      '',
      `Tem desconto de até ${maxDisc}% esperando por você. Corre no link da bio, compara tudo e paga menos. 👇`,
      '',
      'O PriceLens.AI ainda está em fase beta: se ele te ajuda a economizar, apoie o projeto pelo link da bio e ajude a manter no ar. 💛',
      '',
      '#SãoGotardo #Ofertas #Economia #Supermercado #PriceLensAI',
    ].join('\n')
  }
  function drawTop14(canvas, items) {
    const W = 1080, H = 1350
    canvas.width = W; canvas.height = H
    const g = canvas.getContext('2d')
    const font = (weight, size) => `${weight} ${size}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`
    const bgGrad = g.createLinearGradient(0, 0, W, H)
    bgGrad.addColorStop(0, '#241a02'); bgGrad.addColorStop(0.5, '#080808'); bgGrad.addColorStop(1, '#1c1402')
    g.fillStyle = bgGrad; g.fillRect(0, 0, W, H)
    if (logoImg) { g.save(); roundRect(g, 44, 26, 68, 68, 17); g.clip(); g.drawImage(logoImg, 44, 26, 68, 68); g.restore() }
    g.textAlign = 'left'; g.textBaseline = 'alphabetic'
    g.font = font(800, 42)
    g.fillStyle = '#ffffff'; g.fillText('Price', 128, 74)
    const pw = g.measureText('Price').width
    g.fillStyle = '#ffc400'; g.fillText('Lens', 128 + pw, 74)
    const lw = g.measureText('Lens').width
    g.fillStyle = '#ff6a00'; g.fillText('.AI', 128 + pw + lw, 74)
    const titleGrad = g.createLinearGradient(44, 0, 720, 0)
    titleGrad.addColorStop(0, '#ffc400'); titleGrad.addColorStop(1, '#ff6a00')
    g.fillStyle = titleGrad; g.font = font(900, 80)
    g.fillText(`TOP ${st.topCount} OFERTAS`, 44, 178)
    const sub = `Maiores descontos de São Gotardo · ${fmtDate(baseDate())}`
    g.font = font(700, 29)
    const sw = g.measureText(sub).width + 56
    g.fillStyle = '#1c1810'; g.strokeStyle = '#5c460e'; g.lineWidth = 1
    g.beginPath()
    ;[[44,192],[44+sw,192],[44+sw-18,212],[44+sw,232],[44,232],[62,212]]
      .forEach(([px,py],k)=>k?g.lineTo(px,py):g.moveTo(px,py))
    g.closePath(); g.fill(); g.stroke()
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'
    g.fillText(sub, 44 + sw / 2, 213)
    g.textAlign = 'left'; g.textBaseline = 'alphabetic'
    const mImg = mascotImg()
    if (mImg) {
      const s = 240 / Math.max(mImg.width, mImg.height)
      g.drawImage(mImg, W - mImg.width * s - 14, 2, mImg.width * s, mImg.height * s)
    }
    const gx = 34, gy = 232, cw = 498, gap = 10
    const rows = Math.max(1, Math.ceil(items.length / 2))
    const ch = Math.min(190, Math.floor((1350 - gy - 150) / rows) - gap)
    const fs = Math.min(1, ch / 190) // escala de fonte p/ Top 15/20 sem sobrepor
    items.forEach((r, idx) => {
      const i = idx + 1
      const x = gx + (idx % 2) * (cw + gap)
      const y = gy + Math.floor(idx / 2) * (ch + gap)
      const panel = g.createLinearGradient(0, y, 0, y + ch)
      panel.addColorStop(0, '#221d14'); panel.addColorStop(1, '#1a1712')
      g.fillStyle = panel; roundRect(g, x, y, cw, ch, 22); g.fill()
      g.strokeStyle = '#5c460e'; g.lineWidth = 2; roundRect(g, x, y, cw, ch, 22); g.stroke()
      const isz = Math.max(56, ch - 42), ix = x + 16, iy = y + (ch - isz) / 2
      const crop = r.o.crop ? cropImgs.get(r.o.crop) : null
      if (crop && crop.complete && crop.naturalWidth) {
        g.save(); roundRect(g, ix, iy, isz, isz, 16); g.clip()
        const s = Math.max(isz / crop.width, isz / crop.height)
        g.drawImage(crop, ix + (isz - crop.width * s) / 2, iy + (isz - crop.height * s) / 2,
          crop.width * s, crop.height * s)
        g.restore()
      } else {
        g.fillStyle = '#2b2103'; roundRect(g, ix, iy, isz, isz, 16); g.fill()
        g.fillStyle = '#ffc400'; g.font = font(900, 52); g.textAlign = 'center'
        g.fillText('%', ix + isz / 2, iy + isz / 2 + 18); g.textAlign = 'left'
        // ícone IA no canto superior direito da imagem
        g.fillStyle = '#ff6a00'; g.beginPath(); g.arc(ix + isz - 24, iy + 24, 22, 0, Math.PI * 2); g.fill()
        g.fillStyle = '#ffffff'
        const cx = ix + isz - 24, cy = iy + 24, rr = 13
        g.beginPath()
        ;[[0,-1],[0.28,-0.28],[1,0],[0.28,0.28],[0,1],[-0.28,0.28],[-1,0],[-0.28,-0.28]]
          .forEach(([dx, dy], k) => k ? g.lineTo(cx + dx * rr, cy + dy * rr) : g.moveTo(cx + dx * rr, cy + dy * rr))
        g.closePath(); g.fill()
      }
      // ranking centralizado
      const medal = { 1: '#ffcd3c', 2: '#d7dce4', 3: '#de9154' }[i] || '#ffc400'
      if (i <= 3) {
        g.fillStyle = '#be2828'; g.beginPath()
        g.moveTo(x + 17, y + 42); g.lineTo(x + 28, y + 42); g.lineTo(x + 22, y + 70); g.lineTo(x + 14, y + 62)
        g.closePath(); g.fill()
        g.fillStyle = '#961c1c'; g.beginPath()
        g.moveTo(x + 32, y + 42); g.lineTo(x + 43, y + 42); g.lineTo(x + 46, y + 62); g.lineTo(x + 38, y + 70)
        g.closePath(); g.fill()
      }
      g.fillStyle = medal; g.beginPath(); g.arc(x + 30, y + 30, 21, 0, Math.PI * 2); g.fill()
      g.strokeStyle = '#78540a'; g.lineWidth = 3; g.stroke()
      g.fillStyle = '#3c2804'; g.font = font(900, 25); g.textAlign = 'center'; g.textBaseline = 'middle'
      g.fillText(String(i), x + 30, y + 31)
      g.textAlign = 'left'; g.textBaseline = 'alphabetic'
      g.strokeStyle = '#96701a'; g.lineWidth = 3; roundRect(g, ix - 3, iy - 3, isz + 6, isz + 6, 18); g.stroke()
      const tx = x + 16 + isz + 18
      g.fillStyle = '#ffffff'; g.font = font(800, Math.round(27 * fs) + 4)
      let ty = y + 45 * fs + 8
      for (const line of wrapText(g, r.o.product, Math.max(90, cw - isz - 150), ch < 120 ? 1 : 2)) { g.fillText(line, tx, ty); ty += 33 * fs }
      if (ch >= 120) {
        g.fillStyle = '#9e9b91'; g.font = font(500, 21)
        g.fillText(`${r.o.brand ? r.o.brand + ' · ' : ''}${r.o.qty}${r.o.unit}`, tx, y + 107)
      }
      // selo de desconto em pílula, menor e centralizado
      const pct = `-${Math.round(r.disc)}%`
      g.font = font(900, 27)
      const pw2 = g.measureText(pct).width + 30
      g.fillStyle = '#ff6a00'; roundRect(g, x + cw - 16 - pw2, y + 34, pw2, 42, 21); g.fill()
      g.strokeStyle = '#ffaa50'; g.lineWidth = 2; roundRect(g, x + cw - 16 - pw2, y + 34, pw2, 42, 21); g.stroke()
      g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'
      g.fillText(pct, x + cw - 16 - pw2 / 2, y + 56)
      g.textAlign = 'left'; g.textBaseline = 'alphabetic'
      if (!r.o.crop) {
        g.font = font(700, 17)
        const iaw = g.measureText('IA').width + 34
        g.fillStyle = '#282214'; roundRect(g, x + cw - 14 - iaw, y + 8, iaw, 24, 12); g.fill()
        g.strokeStyle = '#5c460e'; g.lineWidth = 1; roundRect(g, x + cw - 14 - iaw, y + 8, iaw, 24, 12); g.stroke()
        g.fillStyle = '#ffc400'
        const cx = x + cw - 14 - iaw + 15, cy = y + 20, rr = 8
        g.beginPath()
        ;[[0,-1],[0.28,-0.28],[1,0],[0.28,0.28],[0,1],[-0.28,0.28],[-1,0],[-0.28,-0.28]]
          .forEach(([dx, dy], k) => k ? g.lineTo(cx + dx * rr, cy + dy * rr) : g.moveTo(cx + dx * rr, cy + dy * rr))
        g.closePath(); g.fill()
        g.fillStyle = '#d2d0c8'; g.textBaseline = 'middle'
        g.fillText('IA', x + cw - 14 - iaw + 27, y + 21)
        g.textBaseline = 'alphabetic'
      }
      // preço antigo e atual em zona própria
      g.fillStyle = '#9e9b91'; g.font = font(500, Math.round(22 * fs) + 3); g.textAlign = 'right'
      const old = `De: ${money(r.o.oldPrice)}`
      const oldY = y + ch - 78 * fs - 6
      g.fillText(old, x + cw - 18, oldY)
      const ow = g.measureText(old).width
      g.strokeStyle = '#ff6a00'; g.lineWidth = 2
      g.beginPath(); g.moveTo(x + cw - 20 - ow, oldY - 8); g.lineTo(x + cw - 16, oldY - 8); g.stroke()
      g.textAlign = 'left'
      g.fillStyle = '#ffc400'; g.font = font(900, Math.round(42 * fs) + 6); g.textAlign = 'right'
      g.fillText(money(r.o.price), x + cw - 18, y + ch - 44 * fs - 4)
      g.textAlign = 'left'
      // linha de baixo: mercado e validade sem se tocar
      const by = y + ch - 40 * fs - 2
      const market = marketName(r.o.marketId).replace(' Atacado e Varejo', '')
      g.font = font(700, 21)
      const mw = g.measureText(market).width + 26
      g.fillStyle = '#342804'; roundRect(g, tx, by, mw, 30, 15); g.fill()
      g.strokeStyle = '#5c460e'; g.lineWidth = 1; roundRect(g, tx, by, mw, 30, 15); g.stroke()
      g.fillStyle = '#ffc400'; g.textAlign = 'center'; g.textBaseline = 'middle'
      g.fillText(market, tx + mw / 2, by + 16)
      g.textAlign = 'left'; g.textBaseline = 'alphabetic'
      if (r.valid) {
        g.fillStyle = '#d2d0c8'; g.font = font(700, 21); g.textAlign = 'right'
        g.fillText(`válido até ${fmtDate(r.valid)}`, x + cw - 18, by + 22)
        g.textAlign = 'left'
      }
    })
    if (!items.length) {
      g.fillStyle = '#ffffff'; g.font = font(800, 40); g.textAlign = 'center'
      g.fillText('Sem descontos vigentes nessa data', W / 2, 640); g.textAlign = 'left'
    }
    const fy = gy + rows * (ch + gap) + 14
    g.fillStyle = '#18150f'; roundRect(g, 34, fy - 14, W - 68, H - fy - 4, 18); g.fill()
    g.strokeStyle = '#5c460e'; g.lineWidth = 2; roundRect(g, 34, fy - 14, W - 68, H - fy - 4, 18); g.stroke()
    g.textAlign = 'center'
    g.fillStyle = '#d2d0c8'; g.font = font(700, 26)
    g.fillText('Sistema em fase beta · Apoie o projeto no link da bio e ajude a manter no ar', W / 2, fy + 24)
    g.fillStyle = '#ffc400'; g.font = font(700, 28)
    g.fillText('@pricelens.ai · tinyurl.com/pricelens-ai', W / 2, fy + 61)
    g.fillStyle = '#9e9b91'; g.font = font(500, 19)
    g.fillText(`Preços dos folhetos vigentes, confira a validade no site. ${generatedStamp()}.`, W / 2, fy + 94)
    if (st.mascotPose.trim() && !hasPoseImg()) {
      g.font = font(600, 19)
      const pose = wrapText(g, `${mascotName()}: ${st.mascotPose.trim()}`, W - 140, 1)[0] || ''
      if (pose) g.fillText(pose, W / 2, fy + 120)
    }
    g.textAlign = 'left'
  }

  function drawArt(canvas, items) {
    const W = 1080, H = st.format === 'story' ? 1920 : 1350
    canvas.width = W; canvas.height = H
    const g = canvas.getContext('2d')
    const c = st.colors
    const cardText = contrastText(c.card)
    const priceColor = readableOn(c.accent2, c.card, cardText) !== cardText ? c.accent2
      : readableOn(c.accent, c.card, cardText)
    const font = (weight, size) => `${weight} ${Math.round(size * st.fontScale)}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`

    // fundo
    g.fillStyle = c.bg; g.fillRect(0, 0, W, H)
    if (st.refMode === 'bg' && refImg) {
      const scale = Math.max(W / refImg.width, H / refImg.height)
      const w = refImg.width * scale, h = refImg.height * scale
      g.drawImage(refImg, (W - w) / 2, (H - h) / 2, w, h)
      g.fillStyle = st.overlayTone === 'dark'
        ? `rgba(0,0,0,${st.overlay})` : `rgba(255,255,255,${st.overlay})`
      g.fillRect(0, 0, W, H)
    } else {
      const grad = g.createLinearGradient(0, 0, W, H)
      grad.addColorStop(0, shade(c.bg, luminance(c.bg) > 0.5 ? -0.04 : 0.10))
      grad.addColorStop(1, c.bg)
      g.fillStyle = grad; g.fillRect(0, 0, W, H)
      // anel de lupa decorativo (sem texto)
      g.save(); g.globalAlpha = 0.16; g.strokeStyle = c.accent; g.lineWidth = 46
      g.beginPath(); g.arc(W - 90, 210, 300, 0, Math.PI * 2); g.stroke()
      g.lineWidth = 58; g.beginPath(); g.moveTo(W - 300, 430); g.lineTo(W - 470, 610); g.stroke(); g.restore()
    }
    const onBg = st.refMode === 'bg'
      ? (st.overlayTone === 'dark' ? '#ffffff' : '#161006') : c.text
    const pad = 64
    let y = st.format === 'story' ? 110 : 64

    // cabeçalho: logo + marca + data
    if (st.showLogo && !isHidden('PriceLens.AI')) {
      if (logoImg) {
        g.save(); roundRect(g, pad, y, 104, 104, 26); g.clip()
        g.drawImage(logoImg, pad, y, 104, 104); g.restore()
      } else {
        g.fillStyle = c.accent; roundRect(g, pad, y, 104, 104, 26); g.fill()
        g.fillStyle = contrastText(c.accent); g.font = font(800, 56)
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('PL', pad + 52, y + 56)
      }
      g.textAlign = 'left'; g.textBaseline = 'alphabetic'
      g.fillStyle = onBg; g.font = font(800, 52); g.fillText('PriceLens.AI', pad + 130, y + 52)
      g.globalAlpha = 0.78; g.font = font(600, 30)
      g.fillText('Preços sob a lupa', pad + 132, y + 94); g.globalAlpha = 1
    }
    if (st.showDate && !isHidden(fmtDate(todayISO()))) {
      const label = fmtDate(todayISO())
      g.font = font(800, 32)
      const w = g.measureText(label).width + 44
      g.fillStyle = c.accent; roundRect(g, W - pad - w, y + 22, w, 58, 29); g.fill()
      g.fillStyle = contrastText(c.accent); g.textAlign = 'center'
      g.fillText(label, W - pad - w / 2, y + 62); g.textAlign = 'left'
    }
    y += 150

    // título + subtítulo
    if (st.title && !isHidden(st.title)) {
      g.fillStyle = onBg; g.font = font(900, st.format === 'story' ? 96 : 88)
      for (const line of wrapText(g, st.title, W - pad * 2, 2)) { y += 96; g.fillText(line, pad, y) }
      y += 18
    }
    if (st.showSubtitle && st.subtitle && !isHidden(st.subtitle)) {
      g.globalAlpha = 0.85; g.fillStyle = onBg; g.font = font(600, 38)
      for (const line of wrapText(g, st.subtitle, W - pad * 2, 2)) { y += 46; g.fillText(line, pad, y) }
      g.globalAlpha = 1; y += 16
    }
    // faixa de destaque
    g.fillStyle = c.accent2; roundRect(g, pad, y + 14, 180, 14, 7); g.fill()
    y += 58

    // ofertas
    const footerH = st.showCTA ? 150 : 60
    const areaH = H - y - footerH - 30
    if (!items.length) {
      g.fillStyle = c.card; roundRect(g, pad, y, W - pad * 2, 300, 32); g.fill()
      g.fillStyle = cardText; g.font = font(800, 44); g.textAlign = 'center'
      const msg = st.includeExpired ? 'Sem ofertas para destacar hoje' : 'Sem ofertas vigentes hoje'
      wrapText(g, msg, W - pad * 2 - 90, 2).forEach((line, i) => g.fillText(line, W / 2, y + 120 + i * 56))
      g.globalAlpha = 0.75; g.font = font(600, 32)
      g.fillText('Novos folhetos em breve no link da bio', W / 2, y + 240)
      g.globalAlpha = 1; g.textAlign = 'left'
    } else {
      const gap = 22
      const cardH = Math.min(300, (areaH - gap * (items.length - 1)) / items.length)
      items.forEach((r, idx) => {
        const top = y + idx * (cardH + gap)
        g.save(); g.globalAlpha = st.refMode === 'bg' ? 0.94 : 1
        g.fillStyle = c.card; roundRect(g, pad, top, W - pad * 2, cardH, 30); g.fill(); g.restore()
        // barra lateral
        g.fillStyle = idx === 0 ? c.accent2 : c.accent
        roundRect(g, pad, top, 16, cardH, 8); g.fill()
        const tx = pad + 44
        const priceW = 330
        const textW = W - pad * 2 - 44 - priceW
        let ty = top + 62
        g.fillStyle = cardText; g.font = font(800, cardH < 190 ? 40 : 46)
        const name = `${r.o.product} ${r.o.qty}${r.o.unit}`
        for (const line of wrapText(g, name, textW, 2)) { g.fillText(line, tx, ty); ty += 52 }
        const meta = []
        if (st.showMarket && !isHidden(marketName(r.o.marketId))) meta.push(marketName(r.o.marketId))
        if (r.expired) meta.push(`VENCIDA em ${fmtDate(r.valid)}`)
        else if (st.showValid && r.valid) meta.push(`válido até ${fmtDate(r.valid)}`)
        if (meta.length) {
          g.globalAlpha = 0.72; g.font = font(600, 31)
          g.fillText(wrapText(g, meta.join(' · '), textW + 120, 1)[0] || '', tx, Math.min(ty + 6, top + cardH - 58))
          g.globalAlpha = 1
        }
        // selos
        const badges = []
        if (st.showDiscount && r.disc >= 1) badges.push(`−${r.disc.toFixed(0)}%`)
        if (r.isBest && r.saving > 0) badges.push(`economize ${money(r.saving)}`)
        if (r.verdict.count >= 3 && r.verdict.label === 'Menor preço já visto') badges.push('menor preço já visto')
        if (r.expired) badges.push('vencida')
        let bx = tx
        const by = top + cardH - 52
        g.font = font(800, 27)
        for (const b of badges.slice(0, 3)) {
          if (isHidden(b)) continue
          const w = g.measureText(b).width + 34
          if (bx + w > W - pad - priceW + 60) break
          g.fillStyle = r.expired && b === 'vencida' ? '#c62828' : c.accent
          roundRect(g, bx, by - 34, w, 46, 23); g.fill()
          g.fillStyle = r.expired && b === 'vencida' ? '#fff' : contrastText(c.accent)
          g.textAlign = 'center'; g.fillText(b, bx + w / 2, by - 2); g.textAlign = 'left'
          bx += w + 12
        }
        // preço (exato, do cadastro)
        g.textAlign = 'right'
        if (r.o.oldPrice > r.o.price) {
          g.globalAlpha = 0.65; g.fillStyle = cardText; g.font = font(600, 32)
          const old = `de ${money(r.o.oldPrice)}`
          g.fillText(old, W - pad - 36, top + 58)
          const w = g.measureText(old).width
          g.globalAlpha = 0.8; g.strokeStyle = cardText; g.lineWidth = 3
          g.beginPath(); g.moveTo(W - pad - 36 - w, top + 47); g.lineTo(W - pad - 36, top + 47); g.stroke()
          g.globalAlpha = 1
        }
        g.fillStyle = priceColor
        g.font = `900 ${Math.round((cardH < 190 ? 66 : 78) * st.priceScale)}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`
        g.fillText(money(r.o.price), W - pad - 36, top + cardH / 2 + 52)
        g.textAlign = 'left'
      })
    }

    // mascote escolhido (canto inferior direito, fora dos cards) + pose
    const mImg2 = mascotImg()
    if (mImg2) {
      const ms = 170 / Math.max(mImg2.width, mImg2.height)
      g.drawImage(mImg2, W - mImg2.width * ms - 28, H - mImg2.height * ms - 150,
        mImg2.width * ms, mImg2.height * ms)
    }
    // data/hora de geração sempre visíveis
    g.fillStyle = onBg; g.globalAlpha = 0.85; g.font = font(600, 26); g.textAlign = 'left'
    g.fillText(generatedStamp(), pad, H - 158); g.globalAlpha = 1
    if (st.mascotPose.trim() && !hasPoseImg()) {
      g.fillStyle = onBg; g.globalAlpha = 0.85; g.font = font(600, 26)
      const pose = wrapText(g, `${mascotName()}: ${st.mascotPose.trim()}`, W - pad * 2 - 220, 1)[0] || ''
      if (pose) g.fillText(pose, pad, H - 192)
      g.globalAlpha = 1
    }
    // rodapé / chamada
    if (st.showCTA && !isHidden('@pricelens.ai')) {
      const label = 'Compare no link da bio · @pricelens.ai'
      g.font = font(800, 38)
      const w = Math.min(W - pad * 2, g.measureText(label).width + 72)
      g.fillStyle = c.accent; roundRect(g, (W - w) / 2, H - 138, w, 82, 41); g.fill()
      g.fillStyle = contrastText(c.accent); g.textAlign = 'center'
      g.fillText(label, W / 2, H - 84); g.textAlign = 'left'
    }
  }

  // ---------- paleta a partir da referência ----------
  function extractPalette() {
    if (!refImg) return []
    const cv = document.createElement('canvas'); cv.width = 90; cv.height = 90
    const g = cv.getContext('2d', { willReadFrequently: true })
    g.drawImage(refImg, 0, 0, 90, 90)
    let data
    try { data = g.getImageData(0, 0, 90, 90).data } catch { return [] }
    const buckets = new Map()
    for (let i = 0; i < data.length; i += 16) {
      const r = data[i], gg = data[i + 1], b = data[i + 2]
      const key = `${r >> 5},${gg >> 5},${b >> 5}`
      const cur = buckets.get(key) || { r: 0, g: 0, b: 0, n: 0 }
      cur.r += r; cur.g += gg; cur.b += b; cur.n++
      buckets.set(key, cur)
    }
    const colors = [...buckets.values()]
      .map((v) => ({ hex: rgbToHex({ r: v.r / v.n, g: v.g / v.n, b: v.b / v.n }), n: v.n }))
      .sort((a, b) => b.n - a.n).slice(0, 6).map((v) => v.hex)
    if (colors.length >= 2) {
      const byLum = [...colors].sort((a, b) => luminance(a) - luminance(b))
      const saturated = [...colors].sort((a, b) => {
        const sat = (h) => { const { r, g: gg, b } = hexToRgb(h); return Math.max(r, gg, b) - Math.min(r, gg, b) }
        return sat(b) - sat(a)
      })
      const bg = byLum[0]
      st.colors = { ...st.colors, bg, accent: saturated[0], accent2: saturated[1] || saturated[0],
        text: contrastText(bg), card: luminance(bg) > 0.5 ? '#ffffff' : shade(bg, 0.16) }
      st.preset = 'referencia'
    }
    st.extracted = colors
    return colors
  }

  // ---------- comando de texto (pt-BR, local e honesto) ----------
  function applyCommand(raw) {
    const applied = []
    const parts = String(raw || '').split(';').map((p) => p.trim()).filter(Boolean)
    for (const part of parts) {
      const cmd = normCmd(part)
      const numWords = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6 }
      let m
      if (/story|stories|9:16|vertical/.test(cmd)) { st.format = 'story'; applied.push('formato Story 1080×1920') }
      else if (/feed|4:5|retrato/.test(cmd)) { st.format = 'feed'; applied.push('formato Feed 1080×1350') }
      else if ((m = cmd.match(/(?:mostrar|colocar|usar)?\s*(\d|um|uma|dois|duas|tres|quatro|cinco|seis)\s*ofertas/))) {
        st.count = clamp(numWords[m[1]] || Number(m[1]), 3, 6); st.selectedIds = null
        applied.push(`${st.count} ofertas na arte`)
      } else if (/mais ofertas/.test(cmd)) { st.count = clamp(st.count + 1, 3, 6); st.selectedIds = null; applied.push(`${st.count} ofertas na arte`) }
      else if (/menos ofertas/.test(cmd)) { st.count = clamp(st.count - 1, 3, 6); st.selectedIds = null; applied.push(`${st.count} ofertas na arte`) }
      else if (/incluir vencidas|mostrar vencidas|com vencidas/.test(cmd)) { st.includeExpired = true; st.selectedIds = null; applied.push('incluí vencidas recentes (rotuladas)') }
      else if (/so vigentes|apenas vigentes|tirar vencidas|sem vencidas/.test(cmd)) { st.includeExpired = false; st.selectedIds = null; applied.push('só ofertas vigentes') }
      else if (/tirar (a )?imagem de fundo|sem imagem de fundo|remover (a )?imagem|sem fundo/.test(cmd)) {
        st.refMode = 'none'; applied.push('tirei a imagem de fundo')
      } else if (/usar (a )?imagem de fundo|imagem como fundo|fundo com a imagem/.test(cmd) && refImg) {
        st.refMode = 'bg'; applied.push('imagem de referência como fundo')
      } else if (/extrair (a )?paleta|paleta da imagem|cores da imagem/.test(cmd) && refImg) {
        extractPalette(); applied.push('extraí a paleta da imagem de referência')
      } else if (/preco maior|aumentar (o )?preco/.test(cmd)) { st.priceScale = clamp(st.priceScale + 0.15, 0.7, 1.5); applied.push('preço maior') }
      else if (/preco menor|diminuir (o )?preco/.test(cmd)) { st.priceScale = clamp(st.priceScale - 0.15, 0.7, 1.5); applied.push('preço menor') }
      else if (/fonte maior|letra maior|texto maior/.test(cmd)) { st.fontScale = clamp(st.fontScale + 0.1, 0.8, 1.3); applied.push('fonte maior') }
      else if (/fonte menor|letra menor|texto menor/.test(cmd)) { st.fontScale = clamp(st.fontScale - 0.1, 0.8, 1.3); applied.push('fonte menor') }
      else if (/fundo preto/.test(cmd)) { st.colors.bg = '#0a0a0a'; st.colors.text = '#f5f5f0'; st.preset = 'custom'; applied.push('fundo preto') }
      else if (/fundo branco/.test(cmd)) { st.colors.bg = '#ffffff'; st.colors.text = '#161006'; st.colors.card = '#fff6df'; st.preset = 'custom'; applied.push('fundo branco') }
      else if (/fundo laranja/.test(cmd)) { Object.assign(st.colors, PRESETS.vibrante); st.preset = 'vibrante'; applied.push('fundo laranja vibrante') }
      else if (/fundo amarelo/.test(cmd)) { st.colors.bg = '#ffd21f'; st.colors.text = '#1d1400'; st.colors.card = '#ffffff'; st.preset = 'custom'; applied.push('fundo amarelo') }
      else if (/mais escuro/.test(cmd)) { st.colors.bg = shade(st.colors.bg, -0.25); st.colors.text = contrastText(st.colors.bg); st.preset = 'custom'; applied.push('fundo mais escuro') }
      else if (/mais claro/.test(cmd)) { st.colors.bg = shade(st.colors.bg, 0.3); st.colors.text = contrastText(st.colors.bg); st.preset = 'custom'; applied.push('fundo mais claro') }
      else if (/paleta clara|tema claro/.test(cmd)) { Object.assign(st.colors, PRESETS.claro); st.preset = 'claro'; applied.push('paleta clara') }
      else if (/minimalista/.test(cmd)) { Object.assign(st.colors, PRESETS.minimalista); st.preset = 'minimalista'; applied.push('paleta minimalista') }
      else if (/cores da marca|paleta da marca|voltar.*marca/.test(cmd)) { Object.assign(st.colors, PRESETS.marca); st.preset = 'marca'; applied.push('cores da marca') }
      else if ((m = part.match(/(?:trocar|mudar|alterar)\s+(?:o\s+)?t[ií]tulo\s+para\s+(.+)/i)) ||
               (m = part.match(/t[ií]tulo\s*:\s*(.+)/i))) {
        st.title = m[1].trim().replace(/^["“]|["”]$/g, ''); applied.push(`título agora é “${st.title}”`)
      } else if ((m = part.match(/(?:trocar|mudar|alterar)\s+(?:o\s+)?subt[ií]tulo\s+para\s+(.+)/i))) {
        st.subtitle = m[1].trim(); st.showSubtitle = true; applied.push(`subtítulo agora é “${st.subtitle}”`)
      } else if (/legenda animada/.test(cmd)) { st.captionTone = 'animado'; st.captionDirty = false; applied.push('legenda em tom animado') }
      else if (/legenda direta/.test(cmd)) { st.captionTone = 'direto'; st.captionDirty = false; applied.push('legenda em tom direto') }
      else if (/legenda.*economia/.test(cmd)) { st.captionTone = 'economia'; st.captionDirty = false; applied.push('legenda com foco em economia') }
      else {
        const toggles = [
          [/validade/, 'showValid', 'validade'], [/mercado/, 'showMarket', 'mercado'],
          [/desconto/, 'showDiscount', 'desconto'], [/subtitulo/, 'showSubtitle', 'subtítulo'],
          [/data/, 'showDate', 'data'], [/chamada|link da bio|rodape/, 'showCTA', 'chamada do rodapé'],
          [/logo/, 'showLogo', 'logo'],
        ]
        const hide = /^(tirar|remover|esconder|ocultar|sem)\b/.test(cmd) || /\bsem\b/.test(cmd)
        const show = /^(mostrar|colocar|voltar|com)\b/.test(cmd)
        const hit = toggles.find(([re]) => re.test(cmd))
        if (hit && (hide || show)) {
          st[hit[1]] = show && !hide
          applied.push(`${st[hit[1]] ? 'mostrei' : 'tirei'}: ${hit[2]}`)
        } else if ((m = part.match(/(?:remover|tirar|apagar)\s+(?:o\s+)?texto\s+["“]?(.+?)["”]?$/i)) ||
                   (m = part.match(/(?:remover|tirar|apagar)\s+["“](.+?)["”]$/i))) {
          const target = m[1].trim()
          if (normCmd(st.title).includes(normCmd(target))) { st.title = ''; applied.push('removi o título') }
          else if (normCmd(st.subtitle).includes(normCmd(target))) { st.showSubtitle = false; applied.push('removi o subtítulo') }
          else { st.hiddenTexts.push(normCmd(target)); applied.push(`ocultei o texto “${target}” onde ele aparecia`) }
        } else if (/remover.*titulo|tirar.*titulo|sem titulo/.test(cmd)) { st.title = ''; applied.push('removi o título') }
      }
    }
    if (applied.length) {
      st.commandOk = true
      st.commandMsg = 'Feito: ' + applied.join('; ') + '.'
    } else {
      st.commandOk = false
      st.commandMsg = 'Não entendi esse comando — e não fingi que apliquei. Tente por exemplo: “tirar a validade”, “sem mercado”, “mais ofertas”, “fundo preto”, “preço maior”, “formato story”, “trocar título para Achadinhos do dia” ou “remover o texto Ofertas do dia”.'
    }
    return applied.length > 0
  }

  // ---------- tela ----------
  function viewHTML() {
    const ranked = scoredOffers()
    const items = st.layout === 'top14' ? top14Items() : selectedItems(ranked)
    if (st.layout === 'top14') { if (!st.captionDirty) st.caption = top14Caption(items) }
    else refreshCaption(items)
    const insightsList = dayInsights(ranked)
    const validCount = ctx.getOffers().filter(isValid).length
    const check = (id, label, on) => `<label class="check studio-check"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}> ${label}</label>`
    return `
    <h1>Estúdio Instagram</h1>
    <p class="muted">Post do dia do <b>@pricelens.ai</b> a partir das ofertas reais cadastradas.
      A arte é gerada por template: preço, mercado e validade são desenhados exatamente como estão no sistema —
      nenhuma IA escreve número na imagem. Só você, admin, vê esta tela. Nada é publicado automaticamente.</p>
    ${validCount === 0 ? `<div class="notice">Nenhuma oferta vigente hoje (${fmtDate(todayISO())}).
      Cadastre um folheto novo ou ligue “incluir vencidas recentes” abaixo — elas entram claramente rotuladas como vencidas, sem inventar oferta.</div>` : ''}
    <div class="studio-grid">
      <section class="studio-preview">
        <div class="card">
          <div class="row"><span><b>Prévia da arte</b> <span class="small muted">${st.layout === 'top14' ? 'Top 10 · Feed 1080×1350' : st.format === 'story' ? 'Story 1080×1920' : 'Feed 1080×1350'}</span></span>
          <span class="narrow row" style="gap:6px">
            <button class="chip ${st.layout === 'dia' ? 'on' : ''}" data-studio-layout="dia">Post do dia</button>
            <button class="chip ${st.layout === 'top14' ? 'on' : ''}" data-studio-layout="top14">Top ofertas</button>
          </span></div>
          ${st.layout === 'top14' ? `<div class="row" style="margin:8px 0">
            <span class="small muted">Folheto diário do ranking de ofertas vigentes. Data-base:</span>
            <span class="narrow row" style="gap:6px">
              <button class="chip ${st.baseOffset === 0 ? 'on' : ''}" data-studio-base="0">Hoje</button>
              <button class="chip ${st.baseOffset === 1 ? 'on' : ''}" data-studio-base="1">Amanhã</button>
            </span></div>` : `<div class="row" style="margin:8px 0"><span></span>
            <span class="narrow row" style="gap:6px">
              <button class="chip ${st.format === 'feed' ? 'on' : ''}" data-studio-format="feed">Feed 4:5</button>
              <button class="chip ${st.format === 'story' ? 'on' : ''}" data-studio-format="story">Story 9:16</button>
            </span></div>`}
          <canvas id="studio-canvas" class="studio-canvas" width="1080" height="${st.layout === 'top14' ? 1350 : st.format === 'story' ? 1920 : 1350}"
            aria-label="Prévia da arte do post do dia"></canvas>
          <div class="community-actions" style="margin-top:12px">
            <button class="btn narrow" id="studio-download">Baixar PNG</button>
            <button class="btn ghost narrow" id="studio-share">Compartilhar arte</button>
            <button class="btn ghost narrow" id="studio-copy-caption">Copiar legenda</button>
          </div>
          <p class="small muted">Baixe o PNG, copie a legenda e poste no Instagram. No celular, “Compartilhar arte”
            abre o menu do aparelho quando o navegador suporta enviar a imagem.</p>
        </div>
        <div class="card" style="margin-top:14px">
          <h3 style="margin-top:0">Relatório do dia</h3>
          ${insightsList.map((i) => `<p style="margin:.45em 0">${esc(i)}</p>`).join('')}
          <p class="small muted">Só números reais do cadastro, fuso America/Sao_Paulo. Seleção por economia entre
            mercados, desconto de folheto, validade acabando e histórico, com diversidade de categoria/mercado.</p>
        </div>
      </section>

      <section class="studio-controls">
        <div class="card">
          <h3 style="margin-top:0">Mascote e ranking</h3>
          <label>Mascote da arte</label>
          <div class="row" style="gap:6px">
            <button class="chip ${st.mascot === 'lupi' ? 'on' : ''}" data-studio-mascot="lupi">🔎 Lupi</button>
            <button class="chip ${st.mascot === 'faro' ? 'on' : ''}" data-studio-mascot="faro">🦊 Faro</button>
          </div>
          <label>Pose / cena do mascote (texto livre)</label>
          <input id="studio-mascot-pose" value="${esc(st.mascotPose)}" maxlength="90"
            placeholder="Ex.: farejando uma sacola cheia de ofertas">
          <div class="row" style="gap:6px;margin-top:8px">
            <button class="btn narrow" id="studio-pose-generate" ${st.poseBusy ? 'disabled' : ''}>${st.poseBusy ? 'Gerando pose…' : '✨ Gerar pose com IA'}</button>
            ${hasPoseImg() ? '<button class="btn ghost narrow" id="studio-pose-clear">Voltar à pose original</button>' : ''}
          </div>
          ${st.poseStatus ? `<p class="small muted">${esc(st.poseStatus)}</p>` : ''}
          <p class="small muted">Descreva a pose e toque em “Gerar pose com IA”: o mascote oficial é a referência e a IA desenha ele na pose pedida, sem fundo, direto na arte. Sem gerar, a pose entra só como texto guia. Data e hora de geração aparecem sempre na arte.</p>
          <div class="row">
            <div><label>Quantidade do Top</label>
              <select id="studio-top-count">${[5,10,15,20].map((n) =>
                `<option value="${n}" ${st.topCount === n ? 'selected' : ''}>Top ${n}</option>`).join('')}</select></div>
            <div><label>Critério do ranking</label>
              <select id="studio-top-criterion">
                <option value="desconto" ${st.topCriterion === 'desconto' ? 'selected' : ''}>Maior desconto %</option>
                <option value="diferenca" ${st.topCriterion === 'diferenca' ? 'selected' : ''}>Maior diferença em R$</option>
                <option value="preco" ${st.topCriterion === 'preco' ? 'selected' : ''}>Menor preço</option>
                <option value="vencendo" ${st.topCriterion === 'vencendo' ? 'selected' : ''}>Vencendo primeiro</option>
              </select></div>
          </div>
        </div>
        <div class="card" style="margin-top:14px">
          <h3 style="margin-top:0">Ofertas na arte (${items.length})</h3>
          <label>Quantidade (3 a 6)</label>
          <input id="studio-count" type="range" min="3" max="6" step="1" value="${st.count}">
          <div class="small muted"><b id="studio-count-label">${st.count}</b> oferta(s) — as mais importantes do dia, na ordem do ranking.</div>
          ${check('studio-expired', 'Incluir vencidas recentes (rotuladas como vencidas)', st.includeExpired)}
          ${ranked.length ? `<div class="studio-candidates">
            ${ranked.slice(0, 12).map((r) => `<label class="check studio-check">
              <input type="checkbox" data-studio-offer="${r.o.id}" ${items.some((i) => i.o.id === r.o.id) ? 'checked' : ''}>
              <span><b>${esc(r.o.product)} ${r.o.qty}${esc(r.o.unit)}</b> — ${money(r.o.price)}
              <span class="muted small">${esc(marketName(r.o.marketId))}${r.disc >= 1 ? ` · −${r.disc.toFixed(0)}%` : ''}${r.isBest && r.saving > 0 ? ` · economize ${money(r.saving)}` : ''}${r.expired ? ` · VENCIDA ${fmtDate(r.valid)}` : r.valid ? ` · até ${fmtDate(r.valid)}` : ''}</span></span>
            </label>`).join('')}
            </div><p class="small muted">Desmarque/marcar para escolher manualmente (máx. 6). Mudar a quantidade volta à seleção automática.</p>`
          : '<p class="small muted">Nenhuma oferta disponível para selecionar.</p>'}
        </div>

        <div class="card" style="margin-top:14px">
          <h3 style="margin-top:0">Textos da arte</h3>
          <label>Título</label><input id="studio-title" value="${esc(st.title)}" maxlength="60">
          <label>Subtítulo</label><input id="studio-subtitle" value="${esc(st.subtitle)}" maxlength="80">
          <div class="studio-checks">
            ${check('studio-show-subtitle', 'Subtítulo', st.showSubtitle)}
            ${check('studio-show-date', 'Data', st.showDate)}
            ${check('studio-show-market', 'Mercado', st.showMarket)}
            ${check('studio-show-valid', 'Validade', st.showValid)}
            ${check('studio-show-discount', 'Desconto/economia', st.showDiscount)}
            ${check('studio-show-cta', 'Chamada link da bio', st.showCTA)}
            ${check('studio-show-logo', 'Logo/marca', st.showLogo)}
          </div>
          <label>Tamanho do preço</label>
          <input id="studio-price-scale" type="range" min="0.7" max="1.5" step="0.05" value="${st.priceScale}">
          <label>Tamanho da fonte</label>
          <input id="studio-font-scale" type="range" min="0.8" max="1.3" step="0.05" value="${st.fontScale}">
        </div>

        <div class="card" style="margin-top:14px">
          <h3 style="margin-top:0">Estilo e imagem de referência</h3>
          <div>${Object.entries(PRESETS).map(([k, p]) =>
            `<button class="chip ${st.preset === k ? 'on' : ''}" data-studio-preset="${k}">${esc(p.label)}</button>`).join('')}
            ${st.preset === 'referencia' ? '<span class="chip on">Paleta da referência</span>' : ''}
            ${st.preset === 'custom' ? '<span class="chip on">Personalizado</span>' : ''}</div>
          <div class="studio-colors">
            ${[['bg', 'Fundo'], ['accent', 'Destaque'], ['accent2', 'Destaque 2'], ['text', 'Texto'], ['card', 'Card']].map(([k, label]) =>
              `<label>${label}<input type="color" data-studio-color="${k}" value="${esc(st.colors[k])}"></label>`).join('')}
          </div>
          <label>Imagem de referência (fica só no seu navegador)</label>
          <input id="studio-ref" type="file" accept="image/*">
          ${st.refDataUrl ? `<img class="studio-ref-preview" src="${st.refDataUrl}" alt="Imagem de referência">
            <div class="studio-checks">
              <label class="check studio-check"><input type="radio" name="studio-ref-mode" value="bg" ${st.refMode === 'bg' ? 'checked' : ''}> Usar como fundo</label>
              <label class="check studio-check"><input type="radio" name="studio-ref-mode" value="palette" ${st.refMode === 'palette' ? 'checked' : ''}> Só extrair a paleta</label>
              <label class="check studio-check"><input type="radio" name="studio-ref-mode" value="none" ${st.refMode === 'none' ? 'checked' : ''}> Não usar</label>
            </div>
            <label>Overlay sobre o fundo (${Math.round(st.overlay * 100)}%)</label>
            <input id="studio-overlay" type="range" min="0" max="0.9" step="0.05" value="${st.overlay}">
            <div class="row"><button class="btn ghost small narrow" id="studio-overlay-tone">Overlay ${st.overlayTone === 'dark' ? 'escuro' : 'claro'} (trocar)</button>
            <button class="btn ghost small narrow" id="studio-extract">Extrair paleta da imagem</button>
            <button class="btn ghost small narrow" id="studio-ref-remove">Remover referência</button></div>
            ${st.extracted.length ? `<div class="studio-swatches">${st.extracted.map((hex) =>
              `<span title="${esc(hex)}" style="background:${esc(hex)}"></span>`).join('')}</div>` : ''}`
          : '<p class="small muted">Envie uma arte que você gosta: uso como fundo com overlay ou extraio as cores dominantes dela para a paleta.</p>'}
        </div>

        <div class="card" style="margin-top:14px">
          <h3 style="margin-top:0">Peça uma alteração</h3>
          <p class="small muted">Digite em português e aplico na arte na hora. Ex.: “tirar a validade”,
            “sem mercado”, “mais ofertas”, “fundo preto”, “mais escuro”, “preço maior”, “formato story”,
            “trocar título para Achadinhos do dia”, “remover o texto Ofertas do dia”.</p>
          <div class="row"><input id="studio-command" placeholder="Ex.: fundo preto e preço maior" style="flex:1">
          <button class="btn narrow" id="studio-command-apply" style="margin-top:0">Aplicar</button></div>
          ${st.commandMsg ? `<div class="notice ${st.commandOk ? 'ok' : 'err'}" style="margin-bottom:0">${esc(st.commandMsg)}</div>` : ''}
        </div>

        <div class="card" style="margin-top:14px">
          <h3 style="margin-top:0">Legenda + hashtags</h3>
          <label>Tom</label>
          <select id="studio-tone">
            <option value="economia" ${st.captionTone === 'economia' ? 'selected' : ''}>Foco em economia</option>
            <option value="animado" ${st.captionTone === 'animado' ? 'selected' : ''}>Animado</option>
            <option value="direto" ${st.captionTone === 'direto' ? 'selected' : ''}>Direto</option>
          </select>
          <label>Legenda (editável)</label>
          <textarea id="studio-caption" rows="12">${esc(st.caption)}</textarea>
          <div class="community-actions" style="margin-top:10px">
            <button class="btn narrow" id="studio-copy-caption-2">Copiar legenda</button>
            <button class="btn ghost narrow" id="studio-regen-caption">Regerar variação</button>
          </div>
          <p class="small muted">Gerada só com as ofertas, preços, mercados e validades selecionados. Confira antes de postar.</p>
        </div>
      </section>
    </div>`
  }

  // Remove o fundo magenta sólido da pose gerada (chroma key com suavização
  // de borda) e apara as margens, para compor na arte sem quadro.
  function removeMagentaBg(img) {
    const cv = document.createElement('canvas')
    cv.width = img.naturalWidth || img.width; cv.height = img.naturalHeight || img.height
    const g = cv.getContext('2d', { willReadFrequently: true })
    g.drawImage(img, 0, 0)
    try {
      const data = g.getImageData(0, 0, cv.width, cv.height)
      const px = data.data
      let minX = cv.width, minY = cv.height, maxX = -1, maxY = -1
      for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
        const i = (y * cv.width + x) * 4
        const r = px[i], gg = px[i + 1], b = px[i + 2]
        // distância ao magenta puro: perto = fundo
        const d = Math.max(Math.abs(r - 255), gg, Math.abs(b - 255))
        if (d < 60) px[i + 3] = 0
        else if (d < 140) { // borda: transparência parcial e tira o vazamento magenta
          px[i + 3] = Math.round(((d - 60) / 80) * 255)
          const avg = (r + b) / 2
          if (avg > gg) { const cut = (avg - gg) * 0.7; px[i] = Math.max(0, r - cut); px[i + 2] = Math.max(0, b - cut) }
        }
        if (px[i + 3] > 12) {
          if (x < minX) minX = x; if (x > maxX) maxX = x
          if (y < minY) minY = y; if (y > maxY) maxY = y
        }
      }
      g.putImageData(data, 0, 0)
      if (maxX > minX && maxY > minY) {
        const out = document.createElement('canvas')
        out.width = maxX - minX + 1; out.height = maxY - minY + 1
        out.getContext('2d').drawImage(cv, minX, minY, out.width, out.height, 0, 0, out.width, out.height)
        out.width = out.width; return out
      }
    } catch { /* sem acesso aos pixels: usa a imagem como veio */ }
    return cv
  }

  function redraw() {
    const canvas = document.querySelector('#studio-canvas')
    if (!canvas) return
    if (!logoTried) {
      logoTried = true
      const img = new Image()
      img.onload = () => { logoImg = img; redraw() }
      img.src = '/logo.webp'
    }
    if (!lupiTried) {
      lupiTried = true
      const img = new Image()
      img.onload = () => { lupiImg = img; redraw() }
      img.src = '/lupi-ofertas.png'
    }
    if (!faroTried) {
      faroTried = true
      const img = new Image()
      img.onload = () => { faroImg = img; redraw() }
      img.src = '/faro-pose.png'
    }
    if (st.layout === 'top14') {
      const items = top14Items()
      for (const r of items) {
        if (r.o.crop && !cropImgs.has(r.o.crop)) {
          const img = new Image()
          img.crossOrigin = 'anonymous'
          img.onload = () => redraw()
          img.src = r.o.crop
          cropImgs.set(r.o.crop, img)
        }
      }
      drawTop14(canvas, items)
    } else drawArt(canvas, selectedItems(scoredOffers()))
  }
  const rerender = () => ctx.render()

  function bind() {
    redraw()
    document.querySelectorAll('[data-studio-format]').forEach((b) => {
      b.onclick = () => { st.format = b.dataset.studioFormat; rerender() }
    })
    document.querySelectorAll('[data-studio-layout]').forEach((b) => {
      b.onclick = () => { st.layout = b.dataset.studioLayout; st.captionDirty = false; rerender() }
    })
    document.querySelectorAll('[data-studio-base]').forEach((b) => {
      b.onclick = () => { st.baseOffset = Number(b.dataset.studioBase); st.captionDirty = false; rerender() }
    })
    document.querySelectorAll('[data-studio-mascot]').forEach((b) => {
      b.onclick = () => { st.mascot = b.dataset.studioMascot; st.captionDirty = false; rerender() }
    })
    const pose = document.querySelector('#studio-mascot-pose')
    if (pose) pose.oninput = () => { st.mascotPose = pose.value; redraw() }
    const poseClear = document.querySelector('#studio-pose-clear')
    if (poseClear) poseClear.onclick = () => {
      delete poseImgs[st.mascot]; st.poseStatus = 'Pose original restaurada.'; rerender()
    }
    const poseGen = document.querySelector('#studio-pose-generate')
    if (poseGen) poseGen.onclick = async () => {
      const poseText = st.mascotPose.trim()
      if (!poseText) { toast('Descreva a pose ou cena desejada primeiro'); return }
      const ref = st.mascot === 'faro' ? faroImg : lupiImg
      if (!ref) { toast('A imagem oficial do mascote ainda está carregando, tente de novo'); return }
      st.poseBusy = true; st.poseStatus = `Gerando ${mascotName()} na pose pedida…`; rerender()
      try {
        const token = ctx.getAuthToken ? await ctx.getAuthToken() : ''
        if (!token) throw new Error('Entre como administrador para gerar a pose com IA.')
        const cv = document.createElement('canvas')
        const scale = Math.min(1, 640 / Math.max(ref.width, ref.height))
        cv.width = Math.round(ref.width * scale); cv.height = Math.round(ref.height * scale)
        cv.getContext('2d').drawImage(ref, 0, 0, cv.width, cv.height)
        const r = await fetch('/api/mascot-pose', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ mascot: st.mascot, pose: poseText, image: cv.toDataURL('image/png'), mimeType: 'image/png' }),
        })
        const data = await r.json().catch(() => ({}))
        if (!r.ok || !data.image) throw new Error(data.error || 'A IA não conseguiu gerar a pose agora.')
        const img = new Image()
        await new Promise((res, rej) => { img.onload = res; img.onerror = rej
          img.src = `data:${data.mimeType || 'image/png'};base64,${data.image}` })
        poseImgs[st.mascot] = removeMagentaBg(img)
        st.poseStatus = `Pose gerada com IA (${data.model || 'Gemini'}). Se não gostar, ajuste a descrição e gere de novo.`
        toast('Pose do mascote gerada e aplicada na arte ✨')
      } catch (e) {
        st.poseStatus = e.message || 'A geração da pose falhou agora.'
        toast(st.poseStatus)
      } finally { st.poseBusy = false; rerender() }
    }
    const topCount = document.querySelector('#studio-top-count')
    if (topCount) topCount.onchange = () => { st.topCount = Number(topCount.value); st.captionDirty = false; rerender() }
    const topCrit = document.querySelector('#studio-top-criterion')
    if (topCrit) topCrit.onchange = () => { st.topCriterion = topCrit.value; st.captionDirty = false; rerender() }
    const count = document.querySelector('#studio-count')
    if (count) {
      count.oninput = () => { const l = document.querySelector('#studio-count-label'); if (l) l.textContent = count.value }
      count.onchange = () => { st.count = clamp(Number(count.value), 3, 6); st.selectedIds = null; st.captionDirty = false; rerender() }
    }
    const expired = document.querySelector('#studio-expired')
    if (expired) expired.onchange = () => { st.includeExpired = expired.checked; st.selectedIds = null; st.captionDirty = false; rerender() }
    document.querySelectorAll('[data-studio-offer]').forEach((box) => {
      box.onchange = () => {
        const ranked = scoredOffers()
        const current = selectedItems(ranked).map((r) => r.o.id)
        let next = box.checked ? [...current, box.dataset.studioOffer]
          : current.filter((id) => id !== box.dataset.studioOffer)
        next = [...new Set(next)]
        if (next.length > 6) { toast('Máximo de 6 ofertas na arte'); box.checked = false; return }
        if (!next.length) { toast('Deixe pelo menos uma oferta selecionada'); box.checked = true; return }
        st.selectedIds = next; st.count = clamp(next.length, 3, 6); st.captionDirty = false; rerender()
      }
    })
    const title = document.querySelector('#studio-title')
    if (title) title.oninput = () => { st.title = title.value; redraw() }
    const subtitle = document.querySelector('#studio-subtitle')
    if (subtitle) subtitle.oninput = () => { st.subtitle = subtitle.value; redraw() }
    const toggles = { 'studio-show-subtitle': 'showSubtitle', 'studio-show-date': 'showDate',
      'studio-show-market': 'showMarket', 'studio-show-valid': 'showValid',
      'studio-show-discount': 'showDiscount', 'studio-show-cta': 'showCTA', 'studio-show-logo': 'showLogo' }
    for (const [id, key] of Object.entries(toggles)) {
      const el = document.getElementById(id)
      if (el) el.onchange = () => { st[key] = el.checked; st.captionDirty = false; rerender() }
    }
    const ps = document.querySelector('#studio-price-scale')
    if (ps) ps.oninput = () => { st.priceScale = Number(ps.value); redraw() }
    const fs = document.querySelector('#studio-font-scale')
    if (fs) fs.oninput = () => { st.fontScale = Number(fs.value); redraw() }
    document.querySelectorAll('[data-studio-preset]').forEach((b) => {
      b.onclick = () => { st.preset = b.dataset.studioPreset; st.colors = { ...PRESETS[st.preset] }; rerender() }
    })
    document.querySelectorAll('[data-studio-color]').forEach((input) => {
      input.oninput = () => { st.colors[input.dataset.studioColor] = input.value; st.preset = 'custom'; redraw() }
      input.onchange = () => rerender()
    })
    const ref = document.querySelector('#studio-ref')
    if (ref) ref.onchange = () => {
      const file = ref.files?.[0]; if (!file) return
      const reader = new FileReader()
      reader.onload = () => {
        const img = new Image()
        img.onload = () => {
          refImg = img; st.refDataUrl = String(reader.result); st.refMode = 'bg'
          extractPalette(); st.refMode = 'bg'
          toast('Referência aplicada como fundo — ajuste o overlay ou extraia só a paleta')
          rerender()
        }
        img.onerror = () => toast('Não consegui ler essa imagem')
        img.src = String(reader.result)
      }
      reader.readAsDataURL(file)
    }
    document.querySelectorAll('input[name="studio-ref-mode"]').forEach((radio) => {
      radio.onchange = () => {
        st.refMode = radio.value
        if (radio.value === 'palette') extractPalette()
        rerender()
      }
    })
    const overlay = document.querySelector('#studio-overlay')
    if (overlay) overlay.oninput = () => { st.overlay = Number(overlay.value); redraw() }
    const toneBtn = document.querySelector('#studio-overlay-tone')
    if (toneBtn) toneBtn.onclick = () => { st.overlayTone = st.overlayTone === 'dark' ? 'light' : 'dark'; rerender() }
    const extractBtn = document.querySelector('#studio-extract')
    if (extractBtn) extractBtn.onclick = () => {
      const colors = extractPalette()
      toast(colors.length ? 'Paleta extraída da referência e aplicada' : 'Não consegui extrair cores dessa imagem')
      rerender()
    }
    const removeRef = document.querySelector('#studio-ref-remove')
    if (removeRef) removeRef.onclick = () => {
      refImg = null; st.refDataUrl = ''; st.refMode = 'none'; st.extracted = []; rerender()
    }
    const cmdInput = document.querySelector('#studio-command')
    const applyBtn = document.querySelector('#studio-command-apply')
    const runCommand = () => {
      const value = cmdInput?.value.trim(); if (!value) return
      // "fundo preto e preço maior": tenta separar comandos simples ligados por " e "
      const chunks = value.split(';').flatMap((p) =>
        /^(fundo|mais|menos|preço|preco|fonte|formato|tirar|remover|sem|mostrar|com)\b/i.test(p.trim())
          ? p.split(/\s+e\s+(?=(?:fundo|mais|menos|preço|preco|fonte|formato|tirar|remover|sem|mostrar|com)\b)/i) : [p])
      applyCommand(chunks.join(';'))
      st.captionDirty = false
      rerender()
    }
    if (applyBtn) applyBtn.onclick = runCommand
    if (cmdInput) cmdInput.onkeydown = (e) => { if (e.key === 'Enter') runCommand() }
    const tone = document.querySelector('#studio-tone')
    if (tone) tone.onchange = () => { st.captionTone = tone.value; st.captionDirty = false; rerender() }
    const caption = document.querySelector('#studio-caption')
    if (caption) caption.oninput = () => { st.caption = caption.value; st.captionDirty = true }
    const regen = document.querySelector('#studio-regen-caption')
    if (regen) regen.onclick = () => { st.captionVariant++; st.captionDirty = false; rerender() }
    const copyCaption = async () => {
      const text = document.querySelector('#studio-caption')?.value || st.caption
      try { await navigator.clipboard.writeText(text); toast('Legenda copiada') }
      catch { prompt('Copie a legenda:', text) }
    }
    for (const id of ['#studio-copy-caption', '#studio-copy-caption-2']) {
      const b = document.querySelector(id); if (b) b.onclick = copyCaption
    }
    const fileName = () => st.layout === 'top14' ? `pricelens-top${st.topCount}-${baseDate()}.png` : `pricelens-ofertas-${todayISO()}-${st.format}.png`
    const canvasBlob = () => new Promise((res) => {
      redraw()
      document.querySelector('#studio-canvas')?.toBlob(res, 'image/png')
    })
    const download = document.querySelector('#studio-download')
    if (download) download.onclick = async () => {
      const blob = await canvasBlob(); if (!blob) { toast('Não consegui gerar o PNG'); return }
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob); a.download = fileName(); a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 4000)
      toast('PNG baixado — agora é só postar com a legenda')
    }
    const share = document.querySelector('#studio-share')
    if (share) share.onclick = async () => {
      const blob = await canvasBlob(); if (!blob) { toast('Não consegui gerar o PNG'); return }
      const file = new File([blob], fileName(), { type: 'image/png' })
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: 'PriceLens.AI — Ofertas do dia', text: st.caption }) }
        catch { /* usuário cancelou */ }
      } else {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob); a.download = fileName(); a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 4000)
        await copyCaption()
        toast('Este navegador não compartilha a imagem direto: baixei o PNG e copiei a legenda')
      }
    }
  }

  return { viewHTML, bind, redraw }
}
