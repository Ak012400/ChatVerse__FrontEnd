import { useEffect, useState } from 'react'
import {
  LiveKitRoom, RoomAudioRenderer, StartAudio, TrackToggle, VideoTrack,
  useParticipants, useTracks,
} from '@livekit/components-react'
import { Track } from 'livekit-client'
import { Mic, Loader2 } from 'lucide-react'
import { usePyaarLiveHub } from '../../hooks/usePyaarLiveHub'

// ============================================================
//  CoupleMediaStage — the LIVE part of a PYAAR LIVE couple.
//    • the couple's two members publish (mic on by default, camera
//      optional) and see who is speaking;
//    • spectators hear them and see their cameras.
//  Before this the "on air" state only showed a fake waveform —
//  nothing was transmitted.
// ============================================================

interface Creds { roomName: string; serverUrl: string; token: string; canPublish: boolean }

export default function CoupleMediaStage({ coupleId, tint, publish }: {
  coupleId: string
  tint: string
  /** true for the couple's own members (server still decides). */
  publish: boolean
}) {
  const { getCoupleMediaToken } = usePyaarLiveHub()
  const [creds, setCreds] = useState<Creds | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setCreds(null); setError(null)
    getCoupleMediaToken(coupleId)
      .then((c) => { if (!cancelled) setCreds(c) })
      .catch((e) => { if (!cancelled) setError(e?.message ?? 'Could not connect to the live stage.') })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coupleId])

  if (error) return <p className="text-xs text-[var(--color-danger)] px-3 pt-3">{error}</p>
  if (!creds) {
    return (
      <div className="px-3 pt-3 text-xs text-[var(--color-fg-faint)] inline-flex items-center gap-1.5">
        <Loader2 size={12} className="animate-spin" /> Connecting to the live stage…
      </div>
    )
  }

  const canPublish = creds.canPublish && publish
  return (
    <LiveKitRoom
      token={creds.token}
      serverUrl={creds.serverUrl}
      connect
      audio={canPublish}
      video={false}
      data-lk-theme="default"
      className="px-3 pt-3"
    >
      <RoomAudioRenderer />
      <StageBody tint={tint} canPublish={canPublish} />
    </LiveKitRoom>
  )
}

function StageBody({ tint, canPublish }: { tint: string; canPublish: boolean }) {
  const participants = useParticipants()
  const cameras = useTracks([Track.Source.Camera], { onlySubscribed: false })
    .filter((t) => t.publication?.track && !t.publication.isMuted)
  const onStage = participants.filter((p) => p.permissions?.canPublish || p.isMicrophoneEnabled || p.isCameraEnabled)

  return (
    <div className="rounded-lg border border-[var(--color-line)] overflow-hidden"
      style={{ background: `radial-gradient(circle at 30% 30%, ${tint}33, transparent 60%), linear-gradient(135deg, rgba(0,0,0,0.6), rgba(0,0,0,0.85))` }}>
      {cameras.length > 0 && (
        <div className={`grid gap-1 p-1 ${cameras.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {cameras.map((t) => (
            <VideoTrack key={t.publication!.trackSid} trackRef={t} className="w-full aspect-video object-cover rounded" />
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 p-2">
        <div className="flex flex-wrap gap-1.5">
          {onStage.length === 0 && (
            <span className="text-[11px] text-[var(--color-fg-faint)]">Waiting for the couple to go live…</span>
          )}
          {onStage.map((p) => (
            <span
              key={p.identity}
              data-speaking={p.isSpeaking ? 'true' : 'false'}
              className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border transition-colors
                ${p.isSpeaking ? 'text-white' : 'text-[var(--color-fg-dim)]'}`}
              style={{ borderColor: p.isSpeaking ? tint : 'var(--color-line)', background: p.isSpeaking ? `${tint}55` : 'transparent' }}
            >
              <Mic size={10} className={p.isMicrophoneEnabled ? '' : 'opacity-30'} />
              {p.name || p.identity}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          {/* Shown only when the browser blocked autoplay. */}
          <StartAudio label="Tap to hear" className="h-7 px-2.5 rounded-md text-xs font-medium bg-[var(--color-accent)] text-white" />
          {canPublish && (
            <>
              <TrackToggle source={Track.Source.Microphone} className="h-7 px-2.5 rounded-md text-xs bg-[var(--color-surface-2)] border border-[var(--color-line)]" />
              <TrackToggle source={Track.Source.Camera} className="h-7 px-2.5 rounded-md text-xs bg-[var(--color-surface-2)] border border-[var(--color-line)]" />
            </>
          )}
        </div>
      </div>
    </div>
  )
}
