// Runs on ChatVerse pages. A tiny bridge: the theater page posts
// window messages ({ __cvPage: true, type }) and this script forwards
// them to the background worker; replies come back as
// { __cvExt: true, type }. It does nothing until the page talks to it.

(() => {
  let VERSION = '0'
  try { VERSION = chrome.runtime.getManifest().version } catch { return }

  const post = (m) => {
    try { window.postMessage({ __cvExt: true, version: VERSION, ...m }, window.location.origin) } catch { /* ignore */ }
  }
  const toBackground = (m) => {
    try { return chrome.runtime.sendMessage(m) } catch { return Promise.resolve(null) } // extension reloaded
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== window.location.origin) return
    const d = e.data
    if (!d || d.__cvPage !== true) return
    switch (d.type) {
      case 'ping':
        post({ type: 'hello' })
        break
      case 'open-ott':
        Promise.resolve(toBackground({ type: 'open-ott', url: d.url, roomName: d.roomName }))
          .then((r) => post({ type: 'open-ott-result', ok: !!(r && r.ok), error: r && r.error }))
          .catch(() => post({ type: 'open-ott-result', ok: false }))
        break
      case 'remote':
        toBackground({ type: 'remote', action: d.action, position: d.position, senderName: d.senderName })
        break
      case 'leave':
        toBackground({ type: 'leave' })
        break
    }
  })

  try {
    chrome.runtime.onMessage.addListener((msg) => {
      if (!msg) return
      if (msg.type === 'local') post({ type: 'local', action: msg.action, position: msg.position })
      else if (msg.type === 'ott-status') {
        post({ type: 'ott-status', attached: !!msg.attached, service: msg.service || null, closed: !!msg.closed })
      }
    })
  } catch { /* ignore */ }

  post({ type: 'hello' })
})()
