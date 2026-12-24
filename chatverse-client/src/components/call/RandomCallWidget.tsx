import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { randomCall, useRandomCallStore } from '../../stores/randomCallStore'
import { MiniCallCard } from './FloatingCallWidget'
import { formatCallTime, useCallSeconds } from '../../lib/callTime'

const RANDOM_CALL_PATH = '/video/random'

/** Floating card for the random 1-on-1 (WebRTC) call, shown on every
 *  page except /video/random itself. Audio comes from RandomCallEngine. */
export default function RandomCallWidget() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const status = useRandomCallStore((s) => s.status)
  const remoteStream = useRandomCallStore((s) => s.remoteStream)
  const micOn = useRandomCallStore((s) => s.micOn)
  const camOn = useRandomCallStore((s) => s.camOn)
  const startedAt = useRandomCallStore((s) => s.startedAt)
  const seconds = useCallSeconds(startedAt)

  if (status === 'idle' || pathname === RANDOM_CALL_PATH) return null

  if (status === 'searching') {
    return (
      <MiniCallCard
        label="Random 1-on-1"
        statusText="Finding a partner…"
        tone="pending"
        placeholder="Searching — you'll be connected here automatically."
        onHangUp={() => randomCall.cancelSearch()}
        hangUpLabel="Cancel search"
        onReturn={() => navigate(RANDOM_CALL_PATH)}
      />
    )
  }

  return (
    <MiniCallCard
      label="Random 1-on-1"
      timeText={formatCallTime(seconds)}
      video={remoteStream ? <StreamVideo stream={remoteStream} /> : undefined}
      placeholder="Connecting video…"
      micOn={micOn}
      camOn={camOn}
      onToggleMic={() => randomCall.toggleMic()}
      onToggleCam={() => randomCall.toggleCam()}
      onHangUp={() => randomCall.hangUp()}
      onReturn={() => navigate(RANDOM_CALL_PATH)}
    />
  )
}

/** Muted <video> bound to a MediaStream (audio plays elsewhere). */
export function StreamVideo({ stream, className, mirror }: { stream: MediaStream; className?: string; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream
  }, [stream])
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className={className ?? `absolute inset-0 w-full h-full object-cover${mirror ? ' -scale-x-100' : ''}`}
    />
  )
}
