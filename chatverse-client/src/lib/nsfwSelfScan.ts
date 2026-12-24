import * as nsfwjs from 'nsfwjs'

// ============================================================
//  nsfwSelfScan — page-independent NSFW self-scan of the local camera.
//
//  The old scanners lived inside the call pages and read frames from the
//  page's own <video> element. As soon as the user navigated away (while
//  the call kept running in the background) the scan silently stopped —
//  a moderation hole. This version owns a tiny hidden <video> attached to
//  <body>, fed straight from the camera MediaStreamTrack, so it keeps
//  scanning no matter which page is on screen.
//
//  False-positive guard (same as before): a frame only counts when the
//  Porn/Hentai probability is > 0.92, and the call is only flagged after
//  three CONSECUTIVE flagged frames (~12 s). A clean frame resets the
//  streak.
// ============================================================

export interface NsfwHit {
  className: string
  probability: number
}

const FRAME_THRESHOLD = 0.92
const CONSECUTIVE_REQUIRED = 3
const SCAN_INTERVAL_MS = 4000

// One model download per page load, shared by every scanner.
let modelPromise: Promise<nsfwjs.NSFWJS> | null = null
function loadModel() {
  if (!modelPromise) {
    modelPromise = nsfwjs.load().catch((err) => {
      modelPromise = null // allow a retry on the next call
      throw err
    })
  }
  return modelPromise
}

/**
 * Starts scanning frames of whatever camera track `getTrack` returns.
 * `onFlag` fires once (then the scanner stops itself). Returns a stop
 * function — always call it when the call ends.
 */
export function startNsfwSelfScan(
  getTrack: () => MediaStreamTrack | null | undefined,
  onFlag: (hit: NsfwHit) => void,
): () => void {
  let stopped = false
  let interval: number | null = null
  let consecutiveBad = 0
  let currentTrack: MediaStreamTrack | null = null

  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.setAttribute('aria-hidden', 'true')
  // Kept in the DOM (1px, invisible) so browsers keep decoding frames.
  video.style.cssText =
    'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none;z-index:-1'
  document.body.appendChild(video)

  const canvas = document.createElement('canvas')
  canvas.width = 224
  canvas.height = 224
  const ctx = canvas.getContext('2d')

  const stop = () => {
    if (stopped) return
    stopped = true
    if (interval) window.clearInterval(interval)
    interval = null
    try { video.pause() } catch { /* ignore */ }
    video.srcObject = null
    video.remove()
  }

  loadModel()
    .then((model) => {
      if (stopped) return
      interval = window.setInterval(async () => {
        if (stopped || !ctx) return
        const track = getTrack() ?? null
        if (!track || track.readyState !== 'live' || !track.enabled) return
        if (track !== currentTrack) {
          currentTrack = track
          video.srcObject = new MediaStream([track])
          video.play().catch(() => { /* muted autoplay is allowed */ })
          return // give the element a tick to get a frame
        }
        if (video.readyState < 2 || video.videoWidth === 0) return

        try {
          ctx.drawImage(video, 0, 0, 224, 224)
          const preds = await model.classify(canvas)
          if (stopped) return
          const bad = preds.find(
            (p) => ['Porn', 'Hentai'].includes(p.className) && p.probability > FRAME_THRESHOLD,
          )
          if (bad) {
            consecutiveBad++
            console.warn(`[nsfw] frame ${consecutiveBad}/${CONSECUTIVE_REQUIRED} flagged as ${bad.className} (${(bad.probability * 100).toFixed(0)}%)`)
            if (consecutiveBad >= CONSECUTIVE_REQUIRED) {
              stop()
              onFlag({ className: bad.className, probability: bad.probability })
            }
          } else if (consecutiveBad > 0) {
            console.log(`[nsfw] streak reset (${consecutiveBad} → 0)`)
            consecutiveBad = 0
          }
        } catch {
          /* ignore individual frame errors */
        }
      }, SCAN_INTERVAL_MS)
    })
    .catch((err) => {
      console.warn('nsfwjs load failed — skipping self-scan', err)
    })

  return stop
}
