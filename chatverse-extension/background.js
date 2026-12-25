// ChatVerse Watch Party Sync — background service worker.
//
// It only RELAYS messages between two tabs of the same person:
//   theater tab (ChatVerse page, in the call)  <->  OTT tab (their own
//   Netflix / Prime / … tab, opened from the theater).
// The theater page talks to the room over ChatVerse's own connection;
// this worker never sees passwords, cookies or the video itself.
//
// Links live in chrome.storage.session so they survive the worker being
// put to sleep; they're dropped when either tab closes.

const KEY = 'cvLinks'

// Only these sites can be opened from a theater (localhost = development).
const OTT_HOSTS = [
  /(^|\.)netflix\.com$/,
  /(^|\.)primevideo\.com$/,
  /(^|\.)amazon\.(com|in|co\.uk)$/,
  /(^|\.)hotstar\.com$/,
  /(^|\.)jiocinema\.com$/,
  /(^|\.)sonyliv\.com$/,
  /(^|\.)zee5\.com$/,
  /(^|\.)disneyplus\.com$/,
  /^localhost$/,
  /^127\.0\.0\.1$/,
]

function allowedOttUrl(raw) {
  try {
    const u = new URL(String(raw))
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) return null
    return OTT_HOSTS.some((re) => re.test(u.hostname)) ? u.toString() : null
  } catch {
    return null
  }
}

async function load() {
  const r = await chrome.storage.session.get(KEY)
  return r[KEY] || { ott: {}, theater: {} }
}
async function save(s) {
  await chrome.storage.session.set({ [KEY]: s })
}
async function tell(tabId, msg) {
  try { await chrome.tabs.sendMessage(tabId, msg) } catch { /* tab gone or script not ready */ }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handle(msg || {}, sender)
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: String(err) }))
  return true // async response
})

async function handle(msg, sender) {
  const tabId = sender.tab && sender.tab.id
  if (tabId == null) return { ok: false }
  const s = await load()

  switch (msg.type) {
    // Theater page: "open this title in my OTT tab".
    case 'open-ott': {
      const url = allowedOttUrl(msg.url)
      if (!url) return { ok: false, error: 'not_allowed' }
      const prev = s.theater[tabId]
      let ottTabId = prev && prev.ottTabId
      let reused = false
      if (ottTabId != null) {
        try { await chrome.tabs.update(ottTabId, { url, active: true }); reused = true } catch { /* closed */ }
      }
      if (!reused) {
        const t = await chrome.tabs.create({ url, active: true, openerTabId: tabId })
        ottTabId = t.id
      }
      s.theater[tabId] = { ottTabId, roomName: msg.roomName || null }
      s.ott[ottTabId] = { theaterTabId: tabId, roomName: msg.roomName || null }
      await save(s)
      return { ok: true }
    }

    // Theater page: someone in the room played / paused / jumped.
    case 'remote': {
      const link = s.theater[tabId]
      if (link) {
        await tell(link.ottTabId, {
          type: 'remote',
          action: msg.action,
          position: msg.position,
          senderName: msg.senderName || null,
        })
      }
      return { ok: true }
    }

    // Theater page closed the room view.
    case 'leave': {
      const link = s.theater[tabId]
      if (link) {
        delete s.ott[link.ottTabId]
        delete s.theater[tabId]
        await save(s)
        await tell(link.ottTabId, { type: 'detach' })
      }
      return { ok: true }
    }

    // OTT tab: "am I the tab a theater opened?"
    case 'ott-hello': {
      const link = s.ott[tabId]
      return { linked: !!link, roomName: link ? link.roomName : null }
    }

    // OTT tab → theater page: my own play / pause / jump, or my status.
    case 'local':
    case 'ott-status': {
      const link = s.ott[tabId]
      if (!link) return { ok: false }
      await tell(link.theaterTabId, msg)
      return { ok: true }
    }
  }
  return { ok: false }
}

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const s = await load()
  let changed = false
  if (s.ott[tabId]) {
    const theaterTabId = s.ott[tabId].theaterTabId
    delete s.theater[theaterTabId]
    delete s.ott[tabId]
    changed = true
    await tell(theaterTabId, { type: 'ott-status', attached: false, closed: true })
  }
  if (s.theater[tabId]) {
    const ottTabId = s.theater[tabId].ottTabId
    delete s.ott[ottTabId]
    delete s.theater[tabId]
    changed = true
    await tell(ottTabId, { type: 'detach' })
  }
  if (changed) await save(s)
})
