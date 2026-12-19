// PWA instalável + Web Push + avisos dentro do sistema.
// Permissão de push só é pedida quando a pessoa toca em "Ativar avisos"
// (nunca na primeira visita). No iPhone, push só funciona com o app
// instalado na tela inicial — a interface explica isso.
export function createPwa({ getSb, getUser, toast, render, esc }) {
  const state = {
    supported: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
    permission: 'Notification' in window ? Notification.permission : 'unsupported',
    subscribed: false, notifyWishes: true, notifyFlyers: false,
    configured: null, busy: false, installPrompt: null,
    installed: window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true,
    notifications: [],
  }
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent)

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); state.installPrompt = e; render()
  })
  window.addEventListener('appinstalled', () => { state.installed = true; state.installPrompt = null; render() })

  async function registerSW() {
    if (!('serviceWorker' in navigator)) return null
    try { return await navigator.serviceWorker.register('/sw.js') }
    catch (e) { console.warn('SW não registrou', e); return null }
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

  async function enable() {
    const sb = getSb(); const user = getUser()
    if (!user) { toast('Entre na sua conta para ativar os avisos.'); return }
    if (!state.supported) {
      toast(isIOS && !state.installed
        ? 'No iPhone, instale o PriceLens.AI na tela inicial primeiro: Compartilhar → Adicionar à Tela de Início.'
        : 'Este navegador não suporta notificações push.')
      return
    }
    state.busy = true; render()
    try {
      const perm = await Notification.requestPermission()
      state.permission = perm
      if (perm !== 'granted') { toast('Permissão de notificação não concedida.'); return }
      const cfg = await (await fetch('/api/push-config')).json()
      if (!cfg.configured || !cfg.publicKey) { toast('Avisos push ainda em configuração.'); return }
      const reg = await registerSW()
      if (!reg) { toast('Não consegui ativar neste aparelho.'); return }
      await navigator.serviceWorker.ready
      let sub = await reg.pushManager.getSubscription()
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true, applicationServerKey: b64ToBytes(cfg.publicKey),
        })
      }
      const json = sub.toJSON()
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
      console.error(e); toast('Não consegui ativar os avisos agora.')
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

  const unread = () => state.notifications.filter((n) => !n.read_at).length

  function settingsHTML() {
    const iosHint = isIOS && !state.installed
      ? `<p class="small muted">📱 <b>No iPhone</b>, os avisos só funcionam com o app instalado: toque em <b>Compartilhar → Adicionar à Tela de Início</b>, abra o PriceLens.AI pelo ícone e ative os avisos aqui.</p>` : ''
    const installBtn = !state.installed && state.installPrompt
      ? `<button class="btn narrow" id="pwa-install">📲 Instalar o PriceLens.AI neste aparelho</button>` : ''
    const installHint = !state.installed && !state.installPrompt && !isIOS
      ? `<p class="small muted">Você pode instalar o PriceLens.AI como aplicativo pelo menu do navegador (“Instalar app” / “Adicionar à tela inicial”) e abrir direto pelo ícone, até sem internet para ver as últimas ofertas.</p>` : ''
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
      <h4 style="margin:14px 0 6px">Seus avisos ${unread() ? `<span class="badge warn">${unread()} novo(s)</span>` : ''}</h4>
      ${state.notifications.map((n) => `
        <div class="radio-card ${n.read_at ? '' : 'on'}" style="margin-bottom:8px">
          <b>${esc(n.title)}</b>
          <p class="small" style="margin:.3em 0">${esc(n.body)}</p>
          <span class="small muted">${new Date(n.created_at).toLocaleString('pt-BR')}</span>
        </div>`).join('')}
      ${unread() ? '<button class="chip" id="notif-read-all">Marcar todos como lidos</button>' : ''}` : ''
    return `<h3>Aplicativo e avisos</h3>
      ${installBtn}${installHint}${iosHint}${pushBlock}${list}`
  }

  function bind() {
    const install = document.querySelector('#pwa-install')
    if (install) install.onclick = async () => {
      if (!state.installPrompt) return
      state.installPrompt.prompt()
      await state.installPrompt.userChoice.catch(() => {})
      state.installPrompt = null; render()
    }
    const en = document.querySelector('#push-enable'); if (en) en.onclick = enable
    const dis = document.querySelector('#push-disable'); if (dis) dis.onclick = disable
    const w = document.querySelector('#push-wishes')
    if (w) w.onchange = () => { state.notifyWishes = w.checked; savePrefs() }
    const f = document.querySelector('#push-flyers')
    if (f) f.onchange = () => { state.notifyFlyers = f.checked; savePrefs() }
    const readAll = document.querySelector('#notif-read-all')
    if (readAll) readAll.onclick = markAllRead
  }

  return { state, registerSW, refresh, settingsHTML, bind, unread }
}
