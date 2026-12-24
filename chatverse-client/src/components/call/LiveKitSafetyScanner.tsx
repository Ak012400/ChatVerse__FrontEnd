import { useEffect, useRef } from 'react'
import { useConnectionState, useLocalParticipant, useParticipants } from '@livekit/components-react'
import { ConnectionState, Track } from 'livekit-client'
import { useActiveCallStore } from '../../stores/activeCallStore'
import { useAuthStore } from '../../stores/authStore'
import { useToastStore } from '../../stores/toastStore'
import { randomGroupApi } from '../../api'
import { startNsfwSelfScan } from '../../lib/nsfwSelfScan'
import { markCallEndIntentional } from '../../lib/callSession'
import { useModerationPolicy } from '../../lib/moderationPolicy'

/**
 * NSFW self-scan for random group calls, mounted inside AppLayout's
 * <LiveKitRoom>. It used to run inside RandomGroupPage and read frames
 * from the page's own video tile, so it stopped the moment the user
 * opened another page while staying in the call. Here it reads the
 * camera track directly and runs for as long as the call does.
 */
export default function LiveKitSafetyScanner() {
  const call = useActiveCallStore((s) => s.call)
  const endCall = useActiveCallStore((s) => s.endCall)
  const { localParticipant } = useLocalParticipant()
  const connectionState = useConnectionState()
  const selfId = useAuthStore((s) => s.user?.userId)

  // Switched by the server's ModerationPolicy
  // (Moderation__RandomGroupVideo__NsfwScan, on by default).
  const policy = useModerationPolicy()
  const roomName = call?.kind === 'random-group' ? call.roomName : null
  const active = !!roomName && connectionState === ConnectionState.Connected && policy.randomGroupVideo.nsfwScan

  useEffect(() => {
    if (!active || !roomName) return
    return startNsfwSelfScan(
      () => localParticipant.getTrackPublication(Track.Source.Camera)?.track?.mediaStreamTrack,
      async (hit) => {
        useToastStore.getState().showToast({
          type: 'danger',
          title: 'Removed',
          message: 'Inappropriate content detected on your camera.',
          duration: 5000,
        })
        try {
          await randomGroupApi.report({
            roomName,
            violatorUserId: selfId ?? '',
            selfReport: true,
            label: hit.className,
            confidence: hit.probability,
          })
        } catch { /* best effort */ }
        randomGroupApi.leave(roomName).catch(() => { /* best effort */ })
        endCall()
      },
    )
  }, [active, roomName, localParticipant, selfId, endCall])

  return null
}

// How long a 1-on-1 direct call waits for the other person to come back
// (e.g. they refreshed their tab) before it ends on its own.
const PARTNER_GONE_GRACE_MS = 15_000

/**
 * Direct (1-on-1) calls: when the other person hangs up, our side used
 * to sit alone in the room forever — on another page, with only the
 * floating widget saying "in call". Now, once they've left for longer
 * than a short grace period, the call ends for us too.
 */
export function DirectCallPartnerWatcher() {
  const call = useActiveCallStore((s) => s.call)
  const endCall = useActiveCallStore((s) => s.endCall)
  const participants = useParticipants()
  const remoteCount = participants.filter((p) => !p.isLocal).length
  const hadPartnerRef = useRef(false)
  const isDirect = call?.kind === 'direct'
  const token = call?.token

  // New call → forget the previous call's partner.
  useEffect(() => { hadPartnerRef.current = false }, [token])

  useEffect(() => {
    if (!isDirect) return
    if (remoteCount > 0) {
      hadPartnerRef.current = true
      return
    }
    if (!hadPartnerRef.current) return
    const t = window.setTimeout(() => {
      // Tell DirectCallPage (if open) this wasn't a network failure, so it
      // doesn't add a misleading "connection was lost" toast.
      markCallEndIntentional()
      useToastStore.getState().showToast({
        type: 'info',
        title: 'Call ended',
        message: 'The other person left the call.',
        duration: 3000,
      })
      endCall()
    }, PARTNER_GONE_GRACE_MS)
    return () => window.clearTimeout(t)
  }, [isDirect, remoteCount, endCall])

  return null
}
