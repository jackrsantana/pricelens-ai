// PWA instalável + Web Push + avisos dentro do sistema.
// Permissão de push só é pedida quando a pessoa toca em "Ativar avisos"
// (nunca na primeira visita). No iPhone, push só funciona com o app
// instalado na tela inicial — a interface explica isso.
export function createPwa({ getSb, getUser, getView, toast, render, esc }) {
  const ua = navigator.userAgent || ''
  const isIOS = /iphone|ipad|ipod/i.test(ua)
  const isAndroid = /android/i.test(ua)
  const isEdge = /edg(a|ios)?\//i.test(ua)
  const isFirefox = /firefox|fxios/i.test(ua)
  const isSamsung = /samsungbrowser/i.test(ua)
  const isChrome = /chrome|crios/i.test(ua) && !isEdge && !isSamsung
  const isSafari = isIOS && /safari/i.test(ua) && !/crios|edgios|fxios/i.test(ua)
  const isStandalone = () => window.matchMedia(
    '(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui), (display-mode: window-controls-overlay)',
  ).matches || window.navigator.standalone === true
  // Recusa respeitada: "Agora não" esconde o convite por 90 dias. A opção
  // continua sempre disponível, sem insistência, em Minha conta.
  const INSTALL_DISMISSED_KEY = 'pricelens-install-dismissed-at'
  const INSTALL_SNOOZE_MS = 90 * 24 * 60 * 60 * 1000
  const readDismissedAt = () => {
    try { return Number(localStorage.getItem(INSTALL_DISMISSED_KEY)) || 0 } catch { return 0 }
  }
  const state = {
    supported: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
    permission: 'Notification' in window ? Notification.permission : 'unsupported',
    subscribed: false, notifyWishes: true, notifyFlyers: false,
    configured: null, busy: false, installPrompt: null, installBusy: false,
    installed: isStandalone(),
    inviteReady: false, inviteStepsOpen: false,
    installDismissedAt: readDismissedAt(),
    notifications: [],
  }
  const isMobileLike = () => isIOS || isAndroid
    || window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 900
  const installSnoozed = () => state.installDismissedAt > 0
    && Date.now() - state.installDismissedAt < INSTALL_SNOOZE_MS
  const snoozeInstallInvite = () => {
    state.installDismissedAt = Date.now()
    state.inviteStepsOpen = false
    try { localStorage.setItem(INSTALL_DISMISSED_KEY, String(state.installDismissedAt)) } catch { /* ok */ }
  }
  const typingNow = () => /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')

  window.addEventListener('beforeinstallprompt', (e) => {
    // Chrome/Edge (Android e desktop) oferecem instalação em um toque.
    e.preventDefault(); state.installPrompt = e
    if (state.inviteReady && !typingNow() && (!getView || ['inicio', 'conta'].includes(getView()))) render()
  })
  window.addEventListener('appinstalled', () => {
    state.installed = true; state.installPrompt = null; state.inviteStepsOpen = false
    toast('PriceLens.AI instalado! Agora é só abrir pelo ícone na tela inicial. 🎉')
    render()
  })
  // Convite discreto, no fluxo da página e só depois de alguns segundos de
  // uso — nunca um pop-up bloqueando a primeira visita.
  setTimeout(() => {
    state.inviteReady = true
    if (!state.installed && !installSnoozed() && !typingNow() && (!getView || getView() === 'inicio')) render()
  }, 6000)

  // Quem já instalou mas abriu pelo navegador (fora do standalone) também
  // não deve receber convite: o Chrome sabe responder isso quando o
  // manifest declara o próprio app em related_applications.
  if (navigator.getInstalledRelatedApps) {
    navigator.getInstalledRelatedApps()
      .then((apps) => { if (apps?.length) { state.installed = true; state.installPrompt = null } })
      .catch(() => {})
  }

  let swRegistration = null
  async function registerSW() {
    if (!('serviceWorker' in navigator)) return null
    if (swRegistration) return swRegistration
    try {
      const hadController = Boolean(navigator.serviceWorker.controller)
      // updateViaCache 'none': a checagem de SW novo nunca usa cache HTTP.
      const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
      swRegistration = reg
      const checkUpdate = () => { reg.update().catch(() => {}) }
      checkUpdate()
      // O PWA instalado costuma ficar aberto/resumido por dias sem navegar:
      // sem checagem ativa ele nunca via deploy novo. Checa ao voltar para
      // o app, ao recuperar conexão e a cada 15 minutos com ele aberto.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkUpdate()
      })
      window.addEventListener('focus', checkUpdate)
      window.addEventListener('online', checkUpdate)
      setInterval(checkUpdate, 15 * 60 * 1000)
      // Se um SW novo ficar esperando, manda assumir na hora.
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing
        if (!installing) return
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            (reg.waiting || installing).postMessage({ type: 'SKIP_WAITING' })
          }
        })
      })
      if (reg.waiting && navigator.serviceWorker.controller) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' })
      }
      // SW novo assumiu (deploy novo): recarrega para não misturar tela
      // nova com arquivo velho. A trava é por TEMPO (60s), não "uma vez
      // por sessão": no PWA a sessão dura dias e a trava antiga impedia
      // todas as atualizações seguintes à primeira.
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController) return
        try {
          const last = Number(sessionStorage.getItem('pricelens-sw-reloaded-at')) || 0
          if (Date.now() - last < 60000) return
          sessionStorage.setItem('pricelens-sw-reloaded-at', String(Date.now()))
        } catch { /* sem sessionStorage, recarrega mesmo assim */ }
        location.reload()
      })
      return reg
    } catch (e) { console.warn('SW não registrou', e); return null }
  }

  const b64ToBytes = (b64) => {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4)
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
    return Uint8Array.from(raw, (c) => c.charCodeAt(0))
  }

  async function refresh() {
    const sb = getSb(); const user = getUser()
    state.permission = 'Notification' in window ? Notification.permission : 'unsupported'
    if (state.configured === null) {
      try {
        const r = await fetch('/api/push-config')
        state.configured = r.ok ? Boolean((await r.json()).configured) : false
      } catch { state.configured = false }
    }
    if (state.supported) {
      const reg = await navigator.serviceWorker.getRegistration().catch(() => null)
      const sub = reg ? await reg.pushManager.getSubscription().catch(() => null) : null
      state.subscribed = Boolean(sub)
      if (sub && sb && user) {
        const { data } = await sb.from('push_subscriptions')
          .select('notify_wishes,notify_flyers').eq('endpoint', sub.endpoint).maybeSingle()
        if (data) { state.notifyWishes = data.notify_wishes; state.notifyFlyers = data.notify_flyers }
      }
    }
    if (sb && user) {
      const { data } = await sb.from('user_notifications').select('*')
        .order('created_at', { ascending: false }).limit(20)
      state.notifications = data || []
    } else state.notifications = []
  }

  // Mensagem amigável com o motivo real (nunca o genérico de antes).
  function pushErrorMessage(e) {
    const name = e?.name || ''
    const msg = String(e?.message || e || '')
    if (name === 'NotAllowedError' || /permission denied/i.test(msg)) {
      return 'O navegador não liberou as notificações. Toque no cadeado/menu do navegador, permita Notificações para este site e tente de novo.'
    }
    if (name === 'AbortError' || /registration failed|push service/i.test(msg)) {
      return isAndroid && isEdge
        ? 'O Edge no Android não conseguiu criar a inscrição de avisos (limitação do serviço de push dele). Abra o PriceLens.AI no Chrome, instale por lá e ative os avisos — funciona na hora.'
        : 'O serviço de notificações do navegador falhou agora. Confira se as notificações do navegador estão ligadas nas configurações do aparelho e tente de novo em instantes.'
    }
    if (name === 'InvalidStateError' || /no active service worker|different applicationServerKey/i.test(msg)) {
      return 'A inscrição antiga de avisos travou. Feche e reabra o PriceLens.AI e toque em ativar de novo.'
    }
    if (e?.code || /push_subscriptions|row-level security|JWT/i.test(msg)) {
      return 'Os avisos foram liberados no aparelho, mas não consegui salvar sua inscrição. Confira a internet, entre de novo na conta e tente outra vez.'
    }
    if (/fetch|network|load failed/i.test(msg)) {
      return 'Sem conexão para ativar os avisos agora. Confira a internet e tente de novo.'
    }
    return `Não consegui ativar os avisos (${name || 'erro'}). Tente de novo; se repetir, abra pelo Chrome.`
  }

  async function enable() {
    const sb = getSb(); const user = getUser()
    if (!user || !sb) { toast('Entre na sua conta para ativar os avisos.'); return }
    if (!state.supported) {
      toast(isIOS && !state.installed
        ? 'No iPhone, instale o PriceLens.AI na tela inicial primeiro: Compartilhar → Adicionar à Tela de Início.'
        : 'Este navegador não suporta notificações push. Tente pelo Chrome.')
      return
    }
    state.busy = true; render()
    try {
      const perm = await Notification.requestPermission()
      state.permission = perm
      if (perm !== 'granted') {
        toast('Permissão de notificação não concedida. Libere as notificações para este site nas configurações do navegador e tente de novo.',
          { duration: 9000 })
        return
      }
      const cfgRes = await fetch('/api/push-config')
      const cfg = cfgRes.ok ? await cfgRes.json() : {}
      if (!cfg.configured || !cfg.publicKey) { toast('Avisos push ainda em configuração no servidor.'); return }
      const reg = await registerSW()
      if (!reg) { toast('Não consegui registrar o aplicativo neste aparelho. Recarregue a página e tente de novo.'); return }
      // subscribe() exige service worker ATIVO; sem isso o Chromium lança
      // AbortError/InvalidStateError ("no active Service Worker").
      const ready = await navigator.serviceWorker.ready
      const activeReg = ready?.active ? ready : reg
      if (!activeReg.active) {
        await new Promise((resolve) => {
          const worker = activeReg.installing || activeReg.waiting
          if (!worker) return resolve()
          const timer = setTimeout(resolve, 8000)
          worker.addEventListener('statechange', () => {
            if (worker.state === 'activated') { clearTimeout(timer); resolve() }
          })
        })
      }
      const keyBytes = b64ToBytes(cfg.publicKey)
      let sub = await activeReg.pushManager.getSubscription()
      // Inscrição antiga com outra chave VAPID trava o subscribe: refazer.
      const existingKey = sub?.options?.applicationServerKey
      if (sub && existingKey) {
        const existing = new Uint8Array(existingKey)
        const same = existing.length === keyBytes.length
          && existing.every((v, i) => v === keyBytes[i])
        if (!same) { await sub.unsubscribe().catch(() => {}); sub = null }
      }
      if (!sub) {
        try {
          sub = await activeReg.pushManager.subscribe({
            userVisibleOnly: true, applicationServerKey: keyBytes,
          })
        } catch (e) {
          // AbortError do serviço de push costuma ser transitório: 1 retry.
          if (e?.name !== 'AbortError') throw e
          await new Promise((r) => setTimeout(r, 1500))
          sub = await activeReg.pushManager.subscribe({
            userVisibleOnly: true, applicationServerKey: keyBytes,
          })
        }
      }
      const json = sub.toJSON()
      // Edge no Android pode devolver endpoint placeholder
      // (permanently-removed.invalid) sem chaves: push nunca chegaria.
      if (!json.endpoint || /permanently-removed\.invalid/i.test(json.endpoint)
        || !json.keys?.p256dh || !json.keys?.auth) {
        await sub.unsubscribe().catch(() => {})
        toast(isAndroid && isEdge
          ? 'O Edge no Android não entrega avisos push de verdade neste aparelho. Abra o PriceLens.AI no Chrome, instale por lá e ative os avisos — aí funciona.'
          : 'Este navegador criou uma inscrição de avisos inválida. Tente pelo Chrome.',
        { duration: 12000 })
        return
      }
      const { error } = await sb.from('push_subscriptions').upsert({
        user_id: user.id, endpoint: json.endpoint,
        p256dh: json.keys.p256dh, auth: json.keys.auth,
        user_agent: navigator.userAgent.slice(0, 200),
        notify_wishes: state.notifyWishes, notify_flyers: state.notifyFlyers,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'endpoint' })
      if (error) throw error
      state.subscribed = true
      toast('Avisos ativados! Você será avisado quando um desejo entrar em oferta.')
    } catch (e) {
      console.error('ativar push falhou', e?.name, e?.message, e)
      toast(pushErrorMessage(e), { duration: 12000 })
    } finally { state.busy = false; render() }
  }

  async function disable() {
    const sb = getSb()
    state.busy = true; render()
    try {
      const reg = await navigator.serviceWorker.getRegistration()
      const sub = reg ? await reg.pushManager.getSubscription() : null
      if (sub) {
        if (sb) await sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
        await sub.unsubscribe()
      }
      state.subscribed = false
      toast('Avisos desativados neste aparelho.')
    } catch (e) { console.error(e); toast('Não consegui desativar agora.') }
    finally { state.busy = false; render() }
  }

  async function savePrefs() {
    const sb = getSb(); const user = getUser()
    if (!sb || !user) return
    await sb.from('push_subscriptions')
      .update({ notify_wishes: state.notifyWishes, notify_flyers: state.notifyFlyers,
        updated_at: new Date().toISOString() })
      .eq('user_id', user.id)
    toast('Preferências de aviso salvas.')
  }

  async function markAllRead() {
    const sb = getSb(); const user = getUser()
    if (!sb || !user) return
    await sb.from('user_notifications').update({ read_at: new Date().toISOString() })
      .eq('user_id', user.id).is('read_at', null)
    state.notifications = state.notifications.map((n) => ({ ...n, read_at: n.read_at || new Date().toISOString() }))
    render()
  }

  const pl = (n, sing, plur) => `${n} ${Number(n) === 1 ? sing : plur}`
  const unread = () => state.notifications.filter((n) => !n.read_at).length

  function installSteps() {
    if (state.installPrompt) {
      return ['Toque em <b>Instalar agora</b> aqui no PriceLens.AI.',
        'Confirme em <b>Instalar</b> na janelinha do navegador.',
        'Pronto: o ícone aparece na tela inicial do aparelho.']
    }
    if (isIOS) {
      return [isSafari
          ? 'Toque em <b>Compartilhar</b> <span class="install-glyph" aria-hidden="true">⎙</span> na barra do Safari (quadrado com seta para cima).'
          : 'Toque em <b>Compartilhar</b> <span class="install-glyph" aria-hidden="true">⎙</span> no menu deste navegador. Se a opção não aparecer, abra o site no <b>Safari</b>.',
        'Role a lista e toque em <b>Adicionar à Tela de Início</b>.',
        'Toque em <b>Adicionar</b> no canto superior. O ícone fica na tela inicial.']
    }
    if (isAndroid && isFirefox) {
      return ['Toque no menu <b>⋮</b> do Firefox.',
        'Toque em <b>Instalar</b> (ou <b>Adicionar à tela inicial</b>).',
        'Confirme em <b>Instalar</b>. O ícone fica na tela inicial.']
    }
    if (isAndroid && isSamsung) {
      return ['Toque no menu <b>☰</b> do Samsung Internet.',
        'Toque em <b>Adicionar página a</b> → <b>Tela inicial</b>.',
        'Confirme em <b>Adicionar</b>. O ícone fica na tela inicial.']
    }
    if (isAndroid && isEdge) {
      return ['Toque no menu <b>…</b> do Edge, na parte de baixo.',
        'Toque em <b>Adicionar ao telefone</b> (ou <b>Instalar aplicativo</b>, conforme a versão).',
        'Confirme em <b>Instalar</b>. O ícone fica na tela inicial.']
    }
    if (isAndroid) {
      return ['Toque no menu <b>⋮</b> do navegador.',
        'Toque em <b>Instalar app</b> (ou <b>Adicionar à tela inicial</b>).',
        'Confirme em <b>Instalar</b>. O ícone fica na tela inicial.']
    }
    if (isEdge) {
      return ['Clique no ícone de <b>instalar aplicativo</b> na barra de endereço, se ele aparecer.',
        'Se não aparecer, abra o menu <b>…</b> → <b>Mais ferramentas</b> → <b>Aplicativos</b> → <b>Instalar este site como aplicativo</b>.',
        'Confirme em <b>Instalar</b>.']
    }
    if (isChrome) {
      return ['Clique no ícone de <b>instalar</b> na barra de endereço, se ele aparecer.',
        'Se não aparecer, abra o menu <b>⋮</b> → <b>Salvar e compartilhar</b> → <b>Instalar página como aplicativo</b>.',
        'Confirme em <b>Instalar</b>.']
    }
    return ['Abra o menu do navegador.',
      'Procure <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.',
      'Confirme a instalação. Se não houver essa opção, tente no Chrome, Edge ou Safari.']
  }

  const installStepsHTML = () => `
    <ol class="install-steps">
      ${installSteps().map((step) => `<li><span>${step}</span></li>`).join('')}
    </ol>
    <p class="small muted install-after">Depois de instalar, abra o PriceLens.AI pelo ícone: ele abre em tela cheia,
    e mostra as ofertas da última atualização guardada neste aparelho, mesmo sem internet dentro do mercado. Confira a validade, porque sem internet o preço pode ter mudado.</p>`

  async function installNow() {
    if (state.installed) { toast('O PriceLens.AI já está instalado neste aparelho.'); return }
    if (!state.installPrompt) {
      state.inviteStepsOpen = true; render(); return
    }
    state.installBusy = true; render()
    try {
      const promptEvent = state.installPrompt
      await promptEvent.prompt()
      const choice = await promptEvent.userChoice.catch(() => null)
      state.installPrompt = null
      if (choice?.outcome === 'accepted') {
        toast('Instalando o PriceLens.AI… 🎉')
      } else {
        // Recusou na janelinha do navegador: respeitar e não insistir.
        snoozeInstallInvite()
        toast('Tudo bem, sem insistência. Dá para instalar depois em Minha conta.')
      }
    } catch {
      toast('Não consegui abrir a instalação agora. Veja o passo a passo em Minha conta.')
      state.inviteStepsOpen = true
    } finally { state.installBusy = false; render() }
  }

  function dismissInstallInvite() {
    snoozeInstallInvite()
    toast('Tudo bem, sem insistência. Dá para instalar depois em Minha conta → Aplicativo e avisos.')
    render()
  }

  // Banner discreto no Dashboard. Visitante também vê, mas só este card no
  // fluxo da página (sem pop-up), depois de alguns segundos e uma vez —
  // recusou, some por 90 dias e só volta em Minha conta.
  function inviteHTML({ view } = {}) {
    if (view !== 'inicio' || state.installed || isStandalone()) return ''
    if (!state.inviteReady || installSnoozed()) return ''
    if (!isMobileLike() && !state.installPrompt) return ''
    const canOneTap = Boolean(state.installPrompt)
    return `<section class="card install-invite" aria-label="Instalar o PriceLens.AI">
      <button class="install-close" data-pwa-dismiss aria-label="Agora não, não mostrar de novo">×</button>
      <img class="install-mascot" src="/lupi-ofertas.png" alt="">
      <div class="install-copy">
        <h2>Instalar o PriceLens.AI 📲</h2>
        <p>Ícone na tela inicial, abre em tela cheia e mostra as ofertas da última atualização neste aparelho, mesmo sem internet no mercado.</p>
        <div class="install-actions">
          ${canOneTap
            ? `<button class="btn narrow" data-pwa-install ${state.installBusy ? 'disabled' : ''}>${state.installBusy ? 'Instalando…' : 'Instalar agora'}</button>`
            : `<button class="btn narrow" data-pwa-steps aria-expanded="${state.inviteStepsOpen}">${state.inviteStepsOpen ? 'Esconder o passo a passo' : 'Ver como instalar'}</button>`}
          <button class="btn ghost narrow" data-pwa-dismiss>Agora não</button>
        </div>
        <div id="pwa-install-steps" ${state.inviteStepsOpen ? '' : 'hidden'}>${installStepsHTML()}</div>
      </div>
    </section>`
  }

  function settingsHTML() {
    const iosHint = isIOS && !state.installed
      ? `<p class="small muted">📱 <b>No iPhone</b>, os avisos só funcionam com o app instalado: siga o passo a passo acima, abra o PriceLens.AI pelo ícone e ative os avisos aqui.</p>`
      : (isAndroid && isEdge && !state.subscribed
        ? `<p class="small muted">📱 <b>No Edge do Android</b>, o serviço de avisos pode falhar. Se der erro ao ativar, abra o PriceLens.AI no <b>Chrome</b>, instale por lá e ative os avisos — aí funciona.</p>` : '')
    const installBlock = state.installed || isStandalone()
      ? `<div class="install-settings installed"><b>✅ PriceLens.AI instalado neste aparelho</b>
          <p class="small muted">Você já abre pelo ícone, em tela cheia. Nada para fazer aqui.</p></div>`
      : `<div class="install-settings">
          <div class="install-settings-head">
            <img class="install-mascot small" src="/lupi-ofertas.png" alt="">
            <div><b>Instalar o PriceLens.AI neste aparelho</b>
            <p class="small muted">Ícone na tela inicial, tela cheia e ofertas da última atualização neste aparelho, mesmo sem internet.</p></div>
          </div>
          ${state.installPrompt
            ? `<button class="btn narrow" data-pwa-install ${state.installBusy ? 'disabled' : ''}>📲 ${state.installBusy ? 'Instalando…' : 'Instalar agora — um toque'}</button>`
            : installStepsHTML()}
        </div>`
    let pushBlock = ''
    if (!state.supported) {
      pushBlock = `<p class="small muted">Este navegador não suporta notificações push${isIOS ? ' fora do app instalado' : ''}. Os avisos dentro do sistema continuam aparecendo aqui e no topo da página.</p>`
    } else if (state.permission === 'denied') {
      pushBlock = `<p class="small muted">As notificações estão <b>bloqueadas</b> para este site nas configurações do navegador. Libere por lá para ativar os avisos.</p>`
    } else if (state.subscribed) {
      pushBlock = `
        <p class="small">✅ Avisos push <b>ativados</b> neste aparelho.</p>
        <label class="check-row"><input type="checkbox" id="push-wishes" ${state.notifyWishes ? 'checked' : ''}>
          Avisar quando um desejo da minha lista entrar em oferta no preço que eu quero</label>
        <label class="check-row"><input type="checkbox" id="push-flyers" ${state.notifyFlyers ? 'checked' : ''}>
          Avisar quando entrar folheto novo de qualquer mercado</label>
        <button class="btn ghost narrow" id="push-disable" ${state.busy ? 'disabled' : ''}>Desativar avisos neste aparelho</button>`
    } else {
      pushBlock = `
        <p class="small muted">Ative para receber um aviso no celular quando um produto da sua lista de desejos entrar em oferta no preço que você quer — sem precisar abrir o site.</p>
        <button class="btn narrow" id="push-enable" ${state.busy ? 'disabled' : ''}>🔔 Ativar avisos push</button>`
    }
    const list = state.notifications.length ? `
      <h4 style="margin:14px 0 6px">Seus avisos ${unread() ? `<span class="badge warn">${pl(unread(),'novo','novos')} entre os recentes</span>` : ''}</h4>
      <p class="small muted">Mostrando os ${state.notifications.length} avisos mais recentes (até 20).</p>
      ${state.notifications.map((n) => `
        <div class="radio-card ${n.read_at ? '' : 'on'}" style="margin-bottom:8px">
          <b>${esc(n.title)}</b>
          <p class="small" style="margin:.3em 0">${esc(n.body)}</p>
          <span class="small muted">${new Date(n.created_at).toLocaleString('pt-BR')}</span>
        </div>`).join('')}
      ${unread() ? '<button class="chip" id="notif-read-all">Marcar todos como lidos</button>' : ''}` : ''
    return `<h3>Aplicativo e avisos</h3>
      ${installBlock}${iosHint}${pushBlock}${list}`
  }

  function bind() {
    document.querySelectorAll('[data-pwa-install]').forEach((b) => { b.onclick = installNow })
    document.querySelectorAll('[data-pwa-dismiss]').forEach((b) => { b.onclick = dismissInstallInvite })
    document.querySelectorAll('[data-pwa-steps]').forEach((b) => {
      b.onclick = () => {
        state.inviteStepsOpen = !state.inviteStepsOpen
        const steps = document.querySelector('#pwa-install-steps')
        if (steps) {
          steps.hidden = !state.inviteStepsOpen
          b.textContent = state.inviteStepsOpen ? 'Esconder o passo a passo' : 'Ver como instalar'
          b.setAttribute('aria-expanded', String(state.inviteStepsOpen))
        } else render()
      }
    })
    const en = document.querySelector('#push-enable'); if (en) en.onclick = enable
    const dis = document.querySelector('#push-disable'); if (dis) dis.onclick = disable
    const w = document.querySelector('#push-wishes')
    if (w) w.onchange = () => { state.notifyWishes = w.checked; savePrefs() }
    const f = document.querySelector('#push-flyers')
    if (f) f.onchange = () => { state.notifyFlyers = f.checked; savePrefs() }
    const readAll = document.querySelector('#notif-read-all')
    if (readAll) readAll.onclick = markAllRead
  }

  return { state, registerSW, refresh, settingsHTML, inviteHTML, bind, unread }
}
