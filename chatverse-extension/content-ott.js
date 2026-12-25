// Runs on supported OTT sites — but stays completely idle unless this tab
// was opened from a ChatVerse theater (the background worker says so).
// Then it finds the page's main <video>, reports your own play / pause /
// jumps to the room, and applies everyone else's.
//
// Nothing here reads the video, the account or the page content beyond
// the player's current time and paused state.

(() => {
  const DRIFT = 1.5          // seconds: closer than this, don't jump
  const SYNC_DRIFT = 2.0     // heartbeat only pulls you FORWARD past this
  const ECHO_GUARD_MS = 1000 // ignore our own events right after applying a remote one
  const HEARTBEAT_MS = 5000

  const host = location.hostname
  const service =
    /netflix\./.test(host) ? 'Netflix'
    : /primevideo\.|amazon\./.test(host) ? 'Prime Video'
    : /hotstar\./.test(host) ? 'JioHotstar'
    : /jiocinema\./.test(host) ? 'JioCinema'
    : /sonyliv\./.test(host) ? 'SonyLIV'
    : /zee5\./.test(host) ? 'ZEE5'
    : /disneyplus\./.test(host) ? 'Disney+'
    : 'Video'

  let video = null
  let applyingUntil = 0
  let finder = null
  let heartbeat = null
  let ui = null

  const send = (m) => {
    try { chrome.runtime.sendMessage(m).catch(() => {}) } catch { teardown() } // extension reloaded
  }

  // ── Player ─────────────────────────────────────────────────────
  function pickVideo() {
    const vids = [...document.querySelectorAll('video')].filter((v) => v.currentSrc || v.src || v.readyState > 0)
    if (!vids.length) return null
    return vids.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0]
  }

  const local = (action) => {
    if (!video || Date.now() < applyingUntil) return
    send({ type: 'local', action, position: video.currentTime })
  }
  const onPlay = () => local('play')
  const onPause = () => { if (video && !video.ended) local('pause') }
  const onSeeked = () => local('seek')

  function attach(v) {
    if (video === v) return
    detachVideo()
    video = v
    v.addEventListener('play', onPlay)
    v.addEventListener('pause', onPause)
    v.addEventListener('seeked', onSeeked)
    send({ type: 'ott-status', attached: true, service })
    badge(true)
  }

  function detachVideo() {
    if (!video) return
    video.removeEventListener('play', onPlay)
    video.removeEventListener('pause', onPause)
    video.removeEventListener('seeked', onSeeked)
    video = null
  }

  function seekTo(t) {
    if (service === 'Netflix') {
      // Netflix's player breaks if currentTime is set directly; the
      // page-world helper (netflix-main.js) uses its own seek instead.
      window.postMessage({ __cvNetflix: 'seek', ms: Math.round(t * 1000) }, location.origin)
    } else {
      video.currentTime = t
    }
  }

  function applyRemote(m) {
    if (!video) return
    const t = Math.max(0, Number(m.position) || 0)
    const drift = t - video.currentTime
    applyingUntil = Date.now() + ECHO_GUARD_MS
    try {
      switch (m.action) {
        case 'play':
          if (Math.abs(drift) > DRIFT) seekTo(t)
          video.play().catch(() => {})
          toast(`▶ Playing — ${m.senderName || 'someone'}`)
          break
        case 'pause':
          video.pause()
          if (Math.abs(drift) > DRIFT) seekTo(t)
          toast(`❚❚ Paused by ${m.senderName || 'someone'}`)
          break
        case 'seek':
          if (Math.abs(drift) > 0.5) seekTo(t)
          break
        case 'sync':
          if (!video.paused && drift > SYNC_DRIFT) seekTo(t)
          break
      }
    } catch { /* player not ready */ }
  }

  // ── Small on-page indicator (shadow DOM so the site's CSS can't touch it)
  function ensureUi() {
    if (ui) return ui
    const hostEl = document.createElement('div')
    hostEl.id = 'chatverse-sync-indicator'
    hostEl.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:2147483647;pointer-events:none'
    const root = hostEl.attachShadow({ mode: 'open' })
    root.innerHTML = `
      <style>
        .pill{font:600 12px system-ui,sans-serif;color:#fff;background:rgba(20,20,28,.88);border:1px solid rgba(255,255,255,.18);
              padding:6px 10px;border-radius:999px;box-shadow:0 4px 18px rgba(0,0,0,.4);display:inline-flex;gap:6px;align-items:center}
        .dot{width:8px;height:8px;border-radius:50%;background:#f59e0b}
        .on .dot{background:#22c55e}
        .toast{margin-top:6px;font:600 12px system-ui,sans-serif;color:#fff;background:rgba(124,58,237,.92);padding:6px 10px;border-radius:8px;display:none}
      </style>
      <div class="pill" part="pill"><span class="dot"></span><span class="label">ChatVerse — looking for the video…</span></div>
      <div class="toast"></div>`
    ;(document.body || document.documentElement).appendChild(hostEl)
    ui = { hostEl, root, pill: root.querySelector('.pill'), label: root.querySelector('.label'), toast: root.querySelector('.toast'), t: 0 }
    return ui
  }
  function badge(on) {
    const u = ensureUi()
    u.pill.classList.toggle('on', on)
    u.label.textContent = on ? 'ChatVerse — synced with your room' : 'ChatVerse — looking for the video…'
  }
  function toast(text) {
    const u = ensureUi()
    u.toast.textContent = text
    u.toast.style.display = 'block'
    clearTimeout(u.t)
    u.t = setTimeout(() => { u.toast.style.display = 'none' }, 2500)
  }

  // ── Lifecycle ──────────────────────────────────────────────────
  function teardown() {
    clearInterval(finder); finder = null
    clearInterval(heartbeat); heartbeat = null
    detachVideo()
    if (ui) { ui.hostEl.remove(); ui = null }
  }

  async function init() {
    let r = null
    try { r = await chrome.runtime.sendMessage({ type: 'ott-hello' }) } catch { return }
    if (!r || !r.linked) return // not opened from a theater — stay idle

    badge(false)
    send({ type: 'ott-status', attached: false, service })
    // OTT sites are single-page apps: the <video> shows up (and gets
    // replaced) long after load, so keep looking.
    finder = setInterval(() => {
      if (video && !video.isConnected) {
        detachVideo()
        badge(false)
        send({ type: 'ott-status', attached: false, service })
      }
      const v = pickVideo()
      if (v && v !== video) attach(v)
    }, 1000)
    heartbeat = setInterval(() => {
      if (video && !video.paused && Date.now() > applyingUntil) {
        send({ type: 'local', action: 'sync', position: video.currentTime })
      }
    }, HEARTBEAT_MS)
  }

  try {
    chrome.runtime.onMessage.addListener((m) => {
      if (!m) return
      if (m.type === 'remote') applyRemote(m)
      else if (m.type === 'detach') teardown()
    })
  } catch { return }

  init()
})()
