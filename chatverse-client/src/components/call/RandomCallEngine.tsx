import { useEffect, useRef } from 'react'
import { useChatHub } from '../../hooks/useChatHub'
import { useIceServers } from '../../hooks/useIceServers'
import { randomCall, useRandomCallStore } from '../../stores/randomCallStore'

/**
 * Invisible, mounted ONCE in AppLayout. Keeps the random 1-on-1 call
 * alive no matter which page is on screen:
 *   • registers the ChatHub signalling handlers (MatchFound, offers,
 *     answers, ICE, PartnerLeft) — previously these only existed while
 *     VideoPage was mounted,
 *   • plays the partner's audio through one hidden <audio> element, so
 *     sound keeps going on /profile, /chat, anywhere,
 *   • tells the partner we left when the tab is closed / refreshed,
 *   • ends the call if AppLayout itself goes away (logout).
 */
export default function RandomCallEngine() {
  const { getConnection, safeInvoke } = useChatHub()
  const iceServers = useIceServers()
  const remoteStream = useRandomCallStore((s) => s.remoteStream)
  const audioRef = useRef<HTMLAudioElement>(null)

  const conn = getConnection()

  // Keep the store's hub bindings fresh (safeInvoke reconnects if needed).
  useEffect(() => {
    randomCall.bindHub(
      (method, ...args) => safeInvoke(method, ...args),
      (method, ...args) => {
        const c = getConnection()
        if (c) c.send(method, ...args).catch(() => { /* page is closing */ })
      },
    )
  })

  useEffect(() => { randomCall.bindIceServers(iceServers) }, [iceServers])

  // Signalling handlers — re-registered only when the hub object changes.
  useEffect(() => {
    if (!conn) return
    const onMatchFound = (sessionId: string, partnerId: string, isInitiator: boolean) =>
      randomCall.onMatchFound(sessionId, partnerId, isInitiator)
    const onOffer = (callerId: string, sdp: string) => randomCall.onReceiveOffer(callerId, sdp)
    const onAnswer = (fromId: string, sdp: string) => randomCall.onReceiveAnswer(fromId, sdp)
    const onIce = (fromId: string, candidate: string) => randomCall.onReceiveIceCandidate(fromId, candidate)
    const onPartnerLeft = () => randomCall.onPartnerLeft()
    const onMatchRejected = (reason: string) => randomCall.onMatchRejected(reason)

    conn.on('MatchFound', onMatchFound)
    conn.on('MatchRejected', onMatchRejected)
    conn.on('ReceiveOffer', onOffer)
    conn.on('ReceiveAnswer', onAnswer)
    conn.on('ReceiveIceCandidate', onIce)
    conn.on('PartnerLeft', onPartnerLeft)
    return () => {
      conn.off('MatchFound', onMatchFound)
      conn.off('MatchRejected', onMatchRejected)
      conn.off('ReceiveOffer', onOffer)
      conn.off('ReceiveAnswer', onAnswer)
      conn.off('ReceiveIceCandidate', onIce)
      conn.off('PartnerLeft', onPartnerLeft)
    }
  }, [conn])

  // Partner audio, app-wide. Video elements elsewhere are muted.
  useEffect(() => {
    const el = audioRef.current
    if (!el) return
    el.srcObject = remoteStream
    if (remoteStream) el.play().catch(() => { /* autoplay needs a gesture; the user already clicked Start */ })
  }, [remoteStream])

  // Tab close / refresh → tell the partner / leave the queue.
  useEffect(() => {
    const onPageHide = () => randomCall.notifyUnload()
    window.addEventListener('pagehide', onPageHide)
    return () => window.removeEventListener('pagehide', onPageHide)
  }, [])

  // AppLayout unmount = logout / session expiry → end the call for real.
  useEffect(() => () => randomCall.teardown(), [])

  return <audio ref={audioRef} autoPlay playsInline className="hidden" aria-hidden="true" />
}
