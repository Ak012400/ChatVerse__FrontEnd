import { useEffect } from 'react'
import {
  Mic, MicOff, Video as VideoIcon, VideoOff, SkipForward, X, Flag, Loader2, Shuffle,
} from 'lucide-react'

import { useAuthStore } from '../../stores/authStore'
import { useToastStore } from '../../stores/toastStore'
import { randomCall, useRandomCallStore } from '../../stores/randomCallStore'
import { StreamVideo } from '../../components/call/RandomCallWidget'
import { formatCallTime, useCallSeconds } from '../../lib/callTime'
import { useModerationPolicy } from '../../lib/moderationPolicy'
import IconButton from '../../components/ui/IconButton'
import ConnectButton from '../../components/connections/ConnectButton'

/**
 * Random 1-on-1 video — VIEW ONLY.
 *
 * The call itself (peer connection, camera, signalling, partner audio,
 * NSFW self-scan) lives in stores/randomCallStore + RandomCallEngine, so
 * it keeps running when the user opens another page; a floating
 * mini-call takes over there and this page picks the call back up when
 * they return. See randomCallStore.ts for the full history.
 */
export default function VideoPage() {
  const user = useAuthStore((s) => s.user)
  const { showToast } = useToastStore()

  const status = useRandomCallStore((s) => s.status)
  const localStream = useRandomCallStore((s) => s.localStream)
  const remoteStream = useRandomCallStore((s) => s.remoteStream)
  const micOn = useRandomCallStore((s) => s.micOn)
  const camOn = useRandomCallStore((s) => s.camOn)
  const startedAt = useRandomCallStore((s) => s.startedAt)
  const partnerId = useRandomCallStore((s) => s.partnerId)
  const callSeconds = useCallSeconds(status === 'connected' ? startedAt : null)

  const isConnected = status === 'connected'
  const isSearching = status === 'searching'
  // Copy must match what actually runs (server ModerationPolicy).
  const moderation = useModerationPolicy()

  // Camera preview while on the page. Leaving the page only releases the
  // camera when no search / call is running — otherwise the call goes on.
  useEffect(() => {
    randomCall.setPageMounted(true)
    randomCall.ensureLocalMedia()
    return () => {
      randomCall.setPageMounted(false)
      randomCall.releaseMediaIfIdle()
    }
  }, [])

  const handleReport = () => {
    if (!isConnected) return
    showToast({
      type: 'info',
      title: 'Report submitted',
      message: 'Our team will review the session.',
      duration: 2500,
    })
    randomCall.hangUp({ releaseMedia: false })
  }

  return (
    <div className="relative w-full h-full bg-black text-white overflow-hidden">
      {/* Partner video. Muted on purpose: the partner's audio plays from
          RandomCallEngine's app-wide <audio>, so it never cuts out when
          this page unmounts (and never plays twice). */}
      <div className={`absolute inset-0 transition-opacity duration-500 ${isConnected && remoteStream ? 'opacity-100' : 'opacity-0'}`}>
        {remoteStream && (
          <StreamVideo stream={remoteStream} className="absolute inset-0 w-full h-full object-cover" />
        )}
      </div>

      {isConnected && (
        <div className="absolute top-0 inset-x-0 z-20 px-5 py-3 flex items-center justify-between bg-gradient-to-b from-black/70 to-transparent">
          <div className="flex items-center gap-2.5">
            <span className="dot-live" />
            <span className="text-xs font-medium tracking-tight">{remoteStream ? 'Connected' : 'Connecting…'}</span>
            <span className="text-xs text-white/50 tabular-nums">· {formatCallTime(callSeconds)}</span>
          </div>
          <div className="flex items-center gap-2">
            {/* Liked talking? Connect — your name stays hidden from them
                until they accept, theirs from you. Guests can't connect. */}
            {partnerId && !user?.isGuest && (
              <ConnectButton key={partnerId} userId={partnerId} source="random" tone="dark" />
            )}
            <button
              onClick={handleReport}
              className="text-xs text-white/70 hover:text-white transition-colors flex items-center gap-1.5 px-2.5 py-1 rounded-md hover:bg-white/10"
            >
              <Flag size={13} />
              Report
            </button>
          </div>
        </div>
      )}

      {isSearching && (
        <div className="absolute inset-0 flex items-center justify-center z-10">
          <div className="text-center max-w-sm px-6">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-[var(--color-surface-1)] border border-[var(--color-line)] mb-5">
              <Loader2 size={24} className="text-[var(--color-accent-fg)]" style={{ animation: 'spin 1s linear infinite' }} />
            </div>
            <h2 className="text-lg font-semibold mb-1.5">Finding a partner</h2>
            <p className="text-sm text-white/50">
              Hang tight — we're matching you with someone right now. You can browse other pages; we'll connect you there.
            </p>
            <button
              onClick={() => randomCall.cancelSearch()}
              className="mt-6 px-4 h-9 rounded-md text-sm bg-white/10 hover:bg-white/15 text-white transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {status === 'idle' && (
        <div className="absolute inset-0 flex items-center justify-center z-10 px-6">
          <div className="text-center max-w-md">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-[var(--color-surface-1)] border border-[var(--color-line)] mb-5">
              <Shuffle size={22} className="text-[var(--color-accent-fg)]" />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight mb-2">Meet someone new</h1>
            <p className="text-sm text-white/55 mb-7 leading-relaxed">
              {moderation.randomVideo.nsfwScan
                ? "We'll match you with another verified user. AI checks run on every session."
                : "We'll match you with another user. Be respectful — you can skip or report anyone."}
            </p>
            <button
              onClick={() => randomCall.startMatching()}
              className="px-5 h-11 rounded-md bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-white text-sm font-medium transition-colors inline-flex items-center gap-2 focus-ring"
            >
              Start matching
            </button>
            <p className="mt-4 text-[11px] text-white/35">
              By starting, you agree to our community guidelines.
            </p>
          </div>
        </div>
      )}

      <div
        className="absolute bottom-24 right-5 w-32 sm:w-40 aspect-[3/4] rounded-lg overflow-hidden z-20 bg-[var(--color-surface-2)]"
        style={{ boxShadow: 'var(--shadow-md)', border: '1px solid var(--color-line-strong)' }}
      >
        {localStream && camOn && (
          <StreamVideo stream={localStream} className="w-full h-full object-cover transform -scale-x-100" />
        )}
        {(!localStream || !camOn) && (
          <div className="absolute inset-0 flex items-center justify-center bg-[var(--color-surface-2)]">
            <VideoOff size={22} className="text-[var(--color-fg-mute)]" />
          </div>
        )}
        <div className="absolute bottom-1.5 left-1.5 text-[10px] text-white/80 bg-black/45 backdrop-blur px-1.5 py-0.5 rounded">
          {user?.username ?? 'You'}
        </div>
      </div>

      <div className="absolute bottom-0 inset-x-0 z-30 px-5 pb-5 pt-12 flex items-center justify-center gap-2 bg-gradient-to-t from-black/85 via-black/40 to-transparent">
        <IconButton
          variant="subtle"
          size="lg"
          onClick={() => randomCall.toggleMic()}
          aria-label={micOn ? 'Mute' : 'Unmute'}
          className={!micOn ? '!bg-[var(--color-danger)] !text-white !border-[var(--color-danger)]' : ''}
        >
          {micOn ? <Mic size={18} /> : <MicOff size={18} />}
        </IconButton>

        <IconButton
          variant="subtle"
          size="lg"
          onClick={() => randomCall.toggleCam()}
          aria-label={camOn ? 'Stop camera' : 'Start camera'}
          className={!camOn ? '!bg-[var(--color-danger)] !text-white !border-[var(--color-danger)]' : ''}
        >
          {camOn ? <VideoIcon size={18} /> : <VideoOff size={18} />}
        </IconButton>

        {isConnected ? (
          <>
            <button
              onClick={() => randomCall.skip()}
              className="h-11 px-5 rounded-md text-sm font-medium bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-white inline-flex items-center gap-1.5 focus-ring transition-colors"
            >
              <SkipForward size={15} />
              Skip
            </button>
            <button
              onClick={() => randomCall.hangUp({ releaseMedia: false })}
              className="h-11 px-4 rounded-md text-sm font-medium bg-[var(--color-danger)] hover:bg-[#dc2626] text-white inline-flex items-center gap-1.5 focus-ring transition-colors"
            >
              <X size={15} />
              End
            </button>
          </>
        ) : isSearching ? (
          <button
            onClick={() => randomCall.cancelSearch()}
            className="h-11 px-5 rounded-md text-sm font-medium bg-[var(--color-danger)] hover:bg-[#dc2626] text-white inline-flex items-center gap-1.5 focus-ring transition-colors"
          >
            <X size={15} />
            Stop
          </button>
        ) : null}
      </div>
    </div>
  )
}
