// Runs in the Netflix page itself (not the isolated extension world), only
// to seek. Setting <video>.currentTime on Netflix crashes their player, so
// seeking goes through Netflix's own player object, which only page code
// can reach. content-ott.js asks for it with a window message.

window.addEventListener('message', (e) => {
  if (e.source !== window) return
  const d = e.data
  if (!d || d.__cvNetflix !== 'seek' || typeof d.ms !== 'number') return
  try {
    const vp = window.netflix.appContext.state.playerApp.getAPI().videoPlayer
    const ids = vp.getAllPlayerSessionIds()
    const id = ids.find((s) => String(s).startsWith('watch')) || ids[0]
    vp.getVideoPlayerBySessionId(id).seek(d.ms)
  } catch {
    // Player API not available (layout changed) — skip this seek rather
    // than risk breaking playback.
  }
})
