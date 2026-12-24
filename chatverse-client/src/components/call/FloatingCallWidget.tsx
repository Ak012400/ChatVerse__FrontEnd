import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  Mic, MicOff, Video as VideoIcon, VideoOff, PhoneOff, Maximize2, ChevronDown, ChevronUp,
} from 'lucide-react'
import {
  useLocalParticipant, useRoomContext, useParticipants, useConnectionState, useTracks, VideoTrack,
} from '@livekit/components-react'
import { ConnectionState, Track } from 'livekit-client'
import { useActiveCallStore } from '../../stores/activeCallStore'
import { randomGroupApi } from '../../api'
import { formatCallTime, useCallSeconds } from '../../lib/callTime'

// ─────────────────────────────────────────────────────────────────
//  MiniCallCard — the floating "you're still in a call" card that sits
//  in the corner of EVERY page while a call runs and you're not on the
//  call's own page. Shows the other person's video, a live timer, and
//  mic / camera / hang-up controls; tapping the video goes back to the
//  full call. Collapsible to a slim pill so it never blocks the page.
//  Shared by the LiveKit widget below and RandomCallWidget.
// ─────────────────────────────────────────────────────────────────

export function MiniCallCard({
  label,
  timeText,
  statusText,
  tone = 'live',
  video,
  placeholder,
  micOn,
  camOn,
  onToggleMic,
  onToggleCam,
  onHangUp,
  hangUpLabel = 'End call',
  onReturn,
}: {
  label: string
  timeText?: string
  statusText?: string
  tone?: 'live' | 'pending'
  video?: React.ReactNode
  placeholder?: string
  micOn?: boolean
  camOn?: boolean
  onToggleMic?: () => void
  onToggleCam?: () => void
  onHangUp: () => void
  hangUpLabel?: string
  onReturn: () => void
}) {
  const [collapsed, setCollapsed] = useState(false)

  const ctlBtn = (on: boolean) =>
    [
      'w-8 h-8 shrink-0 rounded-full inline-flex items-center justify-center transition-colors',
      on ? 'text-white hover:bg-white/15' : 'bg-[var(--color-danger)] text-white',
    ].join(' ')

  return (
    <div
      className="fixed bottom-20 right-3 sm:bottom-5 sm:right-5 z-[100] w-52 sm:w-64 rounded-xl overflow-hidden bg-black/90 backdrop-blur-md border border-white/10 shadow-2xl text-white"
      role="region"
      aria-label="Active call"
    >
      {!collapsed && (
        <button
          onClick={onReturn}
          className="relative block w-full aspect-video bg-black group"
          title="Return to call"
        >
          {video ?? (
            <div className="absolute inset-0 flex items-center justify-center px-3 text-center text-[11px] text-white/60">
              {placeholder}
            </div>
          )}
          <span className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors" />
          <Maximize2 size={14} className="absolute top-2 right-2 text-white/80 drop-shadow" />
        </button>
      )}

      <div className="flex items-center gap-1 pl-2.5 pr-1 py-1.5">
        <button onClick={onReturn} className="flex-1 min-w-0 text-left" title="Return to call">
          <span className="flex items-center gap-1.5">
            <span
              className={[
                'w-2 h-2 shrink-0 rounded-full animate-pulse',
                tone === 'live' ? 'bg-emerald-400' : 'bg-amber-400',
              ].join(' ')}
            />
            <span className="text-xs font-medium truncate">{label}</span>
          </span>
          <span className="block text-[10px] text-white/60 font-mono truncate">
            {statusText ?? timeText ?? ''}
          </span>
        </button>

        {onToggleMic && (
          <button onClick={onToggleMic} className={ctlBtn(!!micOn)} aria-label={micOn ? 'Mute' : 'Unmute'} title={micOn ? 'Mute' : 'Unmute'}>
            {micOn ? <Mic size={14} /> : <MicOff size={14} />}
          </button>
        )}
        {onToggleCam && (
          <button onClick={onToggleCam} className={ctlBtn(!!camOn)} aria-label={camOn ? 'Camera off' : 'Camera on'} title={camOn ? 'Camera off' : 'Camera on'}>
            {camOn ? <VideoIcon size={14} /> : <VideoOff size={14} />}
          </button>
        )}
        <button
          onClick={onHangUp}
          className="w-8 h-8 shrink-0 rounded-full bg-[var(--color-danger)] hover:bg-[#dc2626] text-white inline-flex items-center justify-center"
          aria-label={hangUpLabel}
          title={hangUpLabel}
        >
          <PhoneOff size={14} />
        </button>
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="w-6 h-8 shrink-0 rounded-full inline-flex items-center justify-center text-white/60 hover:text-white"
          aria-label={collapsed ? 'Show call video' : 'Hide call video'}
          title={collapsed ? 'Show video' : 'Hide video'}
        >
          {collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>
    </div>
  )
}

/**
 * LiveKit call widget (direct / random-group / hosted). Rendered INSIDE
 * AppLayout's <LiveKitRoom>, so the room hooks resolve. Audio keeps
 * playing through AppLayout's <RoomAudioRenderer>; this only adds the
 * picture + controls.
 */
export default function FloatingCallWidget() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const call = useActiveCallStore((s) => s.call)
  const endCall = useActiveCallStore((s) => s.endCall)

  const room = useRoomContext()
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant()
  const participants = useParticipants()
  const connectionState = useConnectionState()
  const cameraTracks = useTracks([Track.Source.Camera], { onlySubscribed: true })
  const remoteCam = cameraTracks.find((t) => !t.participant.isLocal)

  const seconds = useCallSeconds(call?.startedAt)

  if (!call) return null
  // On the call's own page the page owns the controls.
  if (pathname === call.returnPath) return null

  const hangUp = async () => {
    if (call.kind === 'random-group') {
      randomGroupApi.leave(call.roomName).catch(() => { /* best effort */ })
    }
    try { await room.disconnect() } catch { /* ignore */ }
    endCall()
  }

  const statusText =
    connectionState === ConnectionState.Reconnecting ? 'Reconnecting…'
    : connectionState === ConnectionState.Connecting ? 'Connecting…'
    : undefined
  const others = Math.max(0, participants.length - 1)

  return (
    <MiniCallCard
      label={call.label ?? 'Call'}
      timeText={`${formatCallTime(seconds)} · ${others + 1} in call`}
      statusText={statusText}
      tone={statusText ? 'pending' : 'live'}
      video={remoteCam ? <VideoTrack trackRef={remoteCam} className="absolute inset-0 w-full h-full object-cover" /> : undefined}
      placeholder={others === 0 ? 'Waiting for the other person…' : 'Camera is off'}
      micOn={isMicrophoneEnabled}
      camOn={isCameraEnabled}
      onToggleMic={() => { localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled).catch(() => {}) }}
      onToggleCam={() => { localParticipant.setCameraEnabled(!isCameraEnabled).catch(() => {}) }}
      onHangUp={hangUp}
      onReturn={() => navigate(call.returnPath)}
    />
  )
}
