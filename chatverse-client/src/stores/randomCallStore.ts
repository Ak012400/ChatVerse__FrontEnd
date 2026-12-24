import { create } from 'zustand'
import { useToastStore } from './toastStore'
import { startNsfwSelfScan } from '../lib/nsfwSelfScan'
import { loadModerationPolicy } from '../lib/moderationPolicy'

// ============================================================
//  Random 1-on-1 video — app-level call session.
//
//  The random 1-on-1 mode is plain WebRTC signalled over ChatHub (not
//  LiveKit). It used to live entirely inside VideoPage: the
//  RTCPeerConnection, the camera stream, the remote <video> (which was
//  also the only thing playing the partner's AUDIO) and the signalling
//  handlers. Navigating to /profile (or anywhere) unmounted the page:
//    • our side tore the call down without telling the partner
//      (no EndMatch → partner stared at a frozen frame),
//    • the partner's audio stopped, no "in call" indicator anywhere,
//    • coming back showed "Start matching" as if nothing happened,
//    • a search in progress stayed queued on the server (no CancelMatch)
//      and could match us later while we weren't even on the page,
//    • the NSFW self-scan stopped with the page.
//
//  Now the session lives here, outside React's page tree. RandomCallEngine
//  (mounted once in AppLayout) feeds it hub events, plays the remote audio
//  and keeps the NSFW scan running. VideoPage and the floating widget are
//  just views over this store.
// ============================================================

export type RandomCallStatus = 'idle' | 'searching' | 'connected'

interface RandomCallState {
  status: RandomCallStatus
  partnerId: string | null
  sessionId: string | null
  localStream: MediaStream | null
  remoteStream: MediaStream | null
  micOn: boolean
  camOn: boolean
  /** ms epoch when we got matched — drives the call timer everywhere. */
  startedAt: number | null
}

export const useRandomCallStore = create<RandomCallState>(() => ({
  status: 'idle',
  partnerId: null,
  sessionId: null,
  localStream: null,
  remoteStream: null,
  micOn: true,
  camOn: true,
  startedAt: null,
}))

type Invoke = (method: string, ...args: unknown[]) => Promise<void> | void

// ── Module-level internals (not React state) ───────────────────────
let invoke: Invoke = () => { console.warn('[random-call] hub not bound yet') }
let fireAndForget: Invoke = (method, ...args) => invoke(method, ...args)
let iceServers: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }]
let pc: RTCPeerConnection | null = null
let pendingCandidates: RTCIceCandidateInit[] = []
let disconnectTimer: number | null = null
let stopScan: (() => void) | null = null
let mediaPromise: Promise<MediaStream | null> | null = null
let pageMounted = false

// How long a WebRTC "disconnected" state may last before we decide the
// partner is gone (closed tab, lost network) and end the call.
const DISCONNECT_GRACE_MS = 10_000

const set = useRandomCallStore.setState
const get = useRandomCallStore.getState
const toast = (t: Parameters<ReturnType<typeof useToastStore.getState>['showToast']>[0]) =>
  useToastStore.getState().showToast(t)

function clearDisconnectTimer() {
  if (disconnectTimer) window.clearTimeout(disconnectTimer)
  disconnectTimer = null
}

function closePeer() {
  clearDisconnectTimer()
  stopScan?.()
  stopScan = null
  pendingCandidates = []
  if (pc) {
    pc.ontrack = null
    pc.onicecandidate = null
    pc.onconnectionstatechange = null
    try { pc.close() } catch { /* ignore */ }
  }
  pc = null
}

function stopLocalMedia() {
  get().localStream?.getTracks().forEach((t) => t.stop())
  set({ localStream: null })
}

/** Ends whatever random session is in progress and resets to idle.
 *  `fireAndForget` sends on the existing hub connection without trying to
 *  reconnect — used on logout, where reconnecting would only fail noisily. */
function finish(opts: { notifyPartner: boolean; releaseMedia: boolean; fireAndForget?: boolean }) {
  const { status, partnerId } = get()
  const send = opts.fireAndForget ? fireAndForget : invoke
  if (status === 'connected' && partnerId && opts.notifyPartner) send('EndMatch', partnerId)
  if (status === 'searching') send('CancelMatch')
  closePeer()
  set({ status: 'idle', partnerId: null, sessionId: null, remoteStream: null, startedAt: null })
  if (opts.releaseMedia) stopLocalMedia()
}

function startSafetyScan() {
  stopScan?.()
  stopScan = null
  // Switched by the server's ModerationPolicy
  // (Moderation__RandomVideo__NsfwScan) — off for 1-on-1 by default.
  const sessionAtStart = get().sessionId
  loadModerationPolicy().then((policy) => {
    if (!policy.randomVideo.nsfwScan) return
    // Call may have ended (or moved on) while the policy was loading.
    if (get().status !== 'connected' || get().sessionId !== sessionAtStart || stopScan) return
    stopScan = startScanNow()
  })
}

function startScanNow() {
  return startNsfwSelfScan(
    () => get().localStream?.getVideoTracks()[0],
    () => {
      toast({ type: 'danger', title: 'Call ended', message: 'Inappropriate content detected on your camera.', duration: 5000 })
      finish({ notifyPartner: true, releaseMedia: !pageMounted })
    },
  )
}

function createPeer(partnerId: string) {
  closePeer()
  const peer = new RTCPeerConnection({ iceServers })
  pc = peer

  const local = get().localStream
  local?.getTracks().forEach((track) => peer.addTrack(track, local))

  peer.ontrack = (event) => {
    const stream = event.streams[0] ?? new MediaStream([event.track])
    set({ remoteStream: stream })
  }
  peer.onicecandidate = (event) => {
    if (event.candidate) invoke('SendIceCandidate', partnerId, JSON.stringify(event.candidate))
  }
  peer.onconnectionstatechange = () => {
    if (pc !== peer) return
    const s = peer.connectionState
    if (s === 'connected') {
      clearDisconnectTimer()
    } else if (s === 'disconnected') {
      clearDisconnectTimer()
      disconnectTimer = window.setTimeout(() => {
        if (pc === peer && peer.connectionState !== 'connected') {
          toast({ type: 'warning', title: 'Disconnected', message: 'Lost connection to your partner.', duration: 2500 })
          finish({ notifyPartner: true, releaseMedia: !pageMounted })
        }
      }, DISCONNECT_GRACE_MS)
    } else if (s === 'failed') {
      toast({ type: 'warning', title: 'Disconnected', message: 'Lost connection to your partner.', duration: 2500 })
      finish({ notifyPartner: true, releaseMedia: !pageMounted })
    }
  }
  return peer
}

async function flushPendingCandidates() {
  if (!pc || !pc.remoteDescription) return
  const queued = pendingCandidates
  pendingCandidates = []
  for (const c of queued) {
    try { await pc.addIceCandidate(c) } catch { /* stale candidate */ }
  }
}

export const randomCall = {
  // ── Wiring from RandomCallEngine ─────────────────────────────
  bindHub(nextInvoke: Invoke, nextFireAndForget: Invoke) {
    invoke = nextInvoke
    fireAndForget = nextFireAndForget
  },
  bindIceServers(list: RTCIceServer[]) {
    if (list.length > 0) iceServers = list
  },
  /** VideoPage tells us when it is on screen so we know whether to keep
   *  the camera preview alive after a call ends. */
  setPageMounted(mounted: boolean) {
    pageMounted = mounted
  },

  // ── Media ─────────────────────────────────────────────────────
  async ensureLocalMedia(): Promise<MediaStream | null> {
    const existing = get().localStream
    if (existing && existing.getTracks().some((t) => t.readyState === 'live')) return existing
    if (mediaPromise) return mediaPromise
    mediaPromise = navigator.mediaDevices
      .getUserMedia({ video: true, audio: true })
      .then((stream) => {
        // The user left the page while the permission prompt / camera
        // start was pending and nothing else needs the camera — release
        // it right away instead of leaving the camera light on.
        if (get().status === 'idle' && !pageMounted) {
          stream.getTracks().forEach((t) => t.stop())
          return null
        }
        const { micOn, camOn } = get()
        stream.getAudioTracks().forEach((t) => { t.enabled = micOn })
        stream.getVideoTracks().forEach((t) => { t.enabled = camOn })
        set({ localStream: stream })
        return stream
      })
      .catch(() => {
        toast({ type: 'error', title: 'Camera unavailable', message: 'Please allow camera & microphone access.', duration: 5000 })
        return null
      })
      .finally(() => { mediaPromise = null })
    return mediaPromise
  },
  /** Releases the camera when nothing needs it (page left while idle). */
  releaseMediaIfIdle() {
    if (get().status === 'idle') stopLocalMedia()
  },

  // ── User actions ──────────────────────────────────────────────
  async startMatching() {
    if (get().status !== 'idle') return
    set({ status: 'searching' })
    await randomCall.ensureLocalMedia()
    if (get().status !== 'searching') return // cancelled while the camera prompt was open
    invoke('StartAutoMatch')
  },
  cancelSearch() {
    if (get().status === 'searching') finish({ notifyPartner: false, releaseMedia: !pageMounted })
  },
  /** Hang up. `releaseMedia` defaults to "only if the call page isn't open". */
  hangUp(opts?: { releaseMedia?: boolean }) {
    finish({ notifyPartner: true, releaseMedia: opts?.releaseMedia ?? !pageMounted })
  },
  async skip() {
    finish({ notifyPartner: true, releaseMedia: false })
    await randomCall.startMatching()
  },
  toggleMic() {
    const next = !get().micOn
    get().localStream?.getAudioTracks().forEach((t) => { t.enabled = next })
    set({ micOn: next })
  },
  toggleCam() {
    const next = !get().camOn
    get().localStream?.getVideoTracks().forEach((t) => { t.enabled = next })
    set({ camOn: next })
  },
  /** Best-effort notify on tab close / refresh. Uses fire-and-forget send
   *  so the frame leaves before the page is torn down. */
  notifyUnload() {
    const { status, partnerId } = get()
    if (status === 'connected' && partnerId) fireAndForget('EndMatch', partnerId)
    else if (status === 'searching') fireAndForget('CancelMatch')
  },

  // ── Hub events (registered by RandomCallEngine) ──────────────
  async onMatchFound(sessionId: string, partnerId: string, isInitiator: boolean) {
    if (get().status !== 'searching') {
      // A stale queue entry matched us while we weren't searching (e.g.
      // the old page never sent CancelMatch). Free the other person.
      invoke('EndMatch', partnerId)
      return
    }
    set({ status: 'connected', partnerId, sessionId, startedAt: Date.now(), remoteStream: null })
    const peer = createPeer(partnerId)
    startSafetyScan()
    if (isInitiator) {
      try {
        const offer = await peer.createOffer()
        await peer.setLocalDescription(offer)
        invoke('SendWebRTCOffer', partnerId, JSON.stringify(offer))
      } catch (err) {
        console.warn('[random-call] offer failed', err)
      }
    }
  },
  async onReceiveOffer(callerId: string, sdp: string) {
    if (!pc || get().partnerId !== callerId) return
    try {
      await pc.setRemoteDescription(JSON.parse(sdp))
      await flushPendingCandidates()
      const answer = await pc.createAnswer()
      await pc.setLocalDescription(answer)
      invoke('SendWebRTCAnswer', callerId, JSON.stringify(answer))
    } catch (err) {
      console.warn('[random-call] answer failed', err)
    }
  },
  async onReceiveAnswer(fromId: string, sdp: string) {
    if (!pc || get().partnerId !== fromId) return
    try {
      await pc.setRemoteDescription(JSON.parse(sdp))
      await flushPendingCandidates()
    } catch (err) {
      console.warn('[random-call] remote answer failed', err)
    }
  },
  async onReceiveIceCandidate(fromId: string, candidate: string) {
    if (!pc || get().partnerId !== fromId) return
    const parsed = JSON.parse(candidate) as RTCIceCandidateInit
    // Candidates can arrive before the offer/answer is applied —
    // queue them instead of throwing them away.
    if (!pc.remoteDescription) {
      pendingCandidates.push(parsed)
      return
    }
    try { await pc.addIceCandidate(parsed) } catch { /* stale candidate */ }
  },
  /** Server refused to queue us (e.g. trust score too low). */
  onMatchRejected(reason: string) {
    if (get().status !== 'searching') return
    toast({ type: 'warning', title: "Can't start matching", message: reason || 'Please try again later.', duration: 4000 })
    finish({ notifyPartner: false, releaseMedia: !pageMounted })
  },
  onPartnerLeft() {
    if (get().status !== 'connected') return
    toast({ type: 'warning', title: 'Disconnected', message: 'Partner left the call.', duration: 2500 })
    finish({ notifyPartner: false, releaseMedia: !pageMounted })
  },
  /** AppLayout is going away (logout, token expiry) — end everything. */
  teardown() {
    finish({ notifyPartner: true, releaseMedia: true, fireAndForget: true })
  },
}
