import { useEffect, useMemo, useState } from 'react'
import { LiveKitRoom, RoomAudioRenderer, TrackToggle, useLocalParticipant, useParticipants } from '@livekit/components-react'
import { Track } from 'livekit-client'
import { Hand, Mic, UserMinus, Check, Crown, Loader2, Users } from 'lucide-react'
import { useMehfilHub, type VoiceJoin, type VoiceStageState } from '../../hooks/useMehfilHub'
import { useToastStore } from '../../stores/toastStore'
import TapToHear from '../audio/TapToHear'

// ============================================================
//  VoiceStage — Mehfil "Voice room": many people talk at once.
//   Host is always on stage. Up to `speakerCap` others (default 6,
//   host sets 1–40) hold open mics; everyone else listens and can
//   raise a hand. Mic rights change live (no reconnect).
// ============================================================

export default function VoiceStage({ roomId, myUserId, iAmHost }: { roomId: string; myUserId: string; iAmHost: boolean }) {
  const hub = useMehfilHub()
  const [join, setJoin] = useState<VoiceJoin | null>(null)
  const [state, setState] = useState<VoiceStageState | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    hub.joinVoice(roomId)
      .then((j) => { if (!cancelled) { setJoin(j); setState(j.state) } })
      .catch((e) => { if (!cancelled) setError(e?.message ?? 'Could not open the voice stage.') })
    const onState = (e: Event) => {
      const s = (e as CustomEvent<VoiceStageState>).detail
      if (s?.roomId === roomId) setState(s)
    }
    window.addEventListener('chatverse:voice-state', onState as EventListener)
    return () => { cancelled = true; window.removeEventListener('chatverse:voice-state', onState as EventListener) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId])

  if (error) return <p className="text-xs text-[var(--color-danger)]">{error}</p>
  if (!join || !state) {
    return <div className="text-xs text-[var(--color-fg-faint)] inline-flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Opening the voice stage…</div>
  }

  return (
    <LiveKitRoom
      token={join.livekit.token}
      serverUrl={join.livekit.serverUrl}
      connect
      audio={join.livekit.canPublish}
      video={false}
      data-lk-theme="default"
    >
      <RoomAudioRenderer />
      <TapToHear />
      <StageInner roomId={roomId} myUserId={myUserId} iAmHost={iAmHost} state={state} />
    </LiveKitRoom>
  )
}

function StageInner({ roomId, myUserId, iAmHost, state }: {
  roomId: string; myUserId: string; iAmHost: boolean; state: VoiceStageState
}) {
  const hub = useMehfilHub()
  const { showToast } = useToastStore()
  const { localParticipant } = useLocalParticipant()
  const participants = useParticipants()
  const [busy, setBusy] = useState(false)

  const iAmSpeaker = state.speakers.some((s) => s.userId === myUserId)
  const onStage = iAmHost || iAmSpeaker
  const myHandUp = state.hands.some((h) => h.userId === myUserId)
  const full = state.speakers.length >= state.speakerCap
  const speaking = useMemo(() => new Set(participants.filter((p) => p.isSpeaking).map((p) => p.identity)), [participants])
  const micOn = useMemo(() => new Set(participants.filter((p) => p.isMicrophoneEnabled).map((p) => p.identity)), [participants])

  // Brought on stage → open the mic; taken off → release it (LiveKit has
  // already revoked publishing server-side).
  useEffect(() => {
    if (!localParticipant) return
    localParticipant.setMicrophoneEnabled(onStage).catch(() => {})
  }, [onStage, localParticipant])

  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    try { await fn() } catch (e: any) {
      showToast({ type: 'error', title: 'Voice stage', message: (e?.message ?? 'Try again.').replace(/^.*HubException: /, ''), duration: 4000 })
    } finally { setBusy(false) }
  }

  const Chip = ({ userId, username, host }: { userId: string; username: string; host?: boolean }) => (
    <span
      data-speaking={speaking.has(userId) ? 'true' : 'false'}
      className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border transition-colors
        ${speaking.has(userId) ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)] text-[var(--color-fg)]' : 'border-[var(--color-line)] text-[var(--color-fg-dim)]'}`}
    >
      {host ? <Crown size={11} className="text-amber-400" /> : <Mic size={11} className={micOn.has(userId) ? '' : 'opacity-30'} />}
      {username}{userId === myUserId ? ' (you)' : ''}
      {iAmHost && !host && (
        <button onClick={() => run(() => hub.removeSpeaker(roomId, userId))} aria-label={`Remove ${username} from stage`} className="ml-0.5 text-[var(--color-fg-mute)] hover:text-[var(--color-danger)]">
          <UserMinus size={11} />
        </button>
      )}
    </span>
  )

  return (
    <div className="rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-1)] p-3 space-y-3" aria-label="Voice stage">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-xs font-medium text-[var(--color-fg)] inline-flex items-center gap-1.5">
          <Users size={13} /> On stage · <span data-testid="speaker-count">{state.speakers.length}/{state.speakerCap}</span> speakers
        </div>
        {iAmHost && (
          <label className="text-[11px] text-[var(--color-fg-dim)] inline-flex items-center gap-1.5">
            Mic limit
            <select
              aria-label="Speaker limit"
              value={state.speakerCap}
              onChange={(e) => run(() => hub.setSpeakerCap(roomId, Number(e.target.value)))}
              className="h-7 rounded-md bg-[var(--color-surface-2)] border border-[var(--color-line)] px-1 text-xs"
            >
              {Array.from({ length: state.maxCap }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        <Chip userId={state.host.userId} username={state.host.username} host />
        {state.speakers.map((s) => <Chip key={s.userId} userId={s.userId} username={s.username} />)}
      </div>

      {iAmHost && state.hands.length > 0 && (
        <div className="space-y-1">
          <div className="text-[11px] uppercase tracking-wider text-[var(--color-fg-faint)]">Raised hands · {state.hands.length}</div>
          {state.hands.map((h) => (
            <div key={h.userId} className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1"><Hand size={11} className="text-amber-400" /> {h.username}</span>
              <button
                onClick={() => run(() => hub.approveSpeaker(roomId, h.userId))}
                disabled={busy || full}
                title={full ? 'Stage is full — raise the mic limit or remove someone' : 'Let them speak'}
                className="h-7 px-2 rounded bg-[var(--color-accent)] text-white inline-flex items-center gap-1 disabled:opacity-50"
              >
                <Check size={11} /> Let speak
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        {onStage && (
          <TrackToggle source={Track.Source.Microphone} className="h-8 px-3 rounded-md text-xs bg-[var(--color-surface-2)] border border-[var(--color-line)]" />
        )}
        {iAmSpeaker && (
          <button onClick={() => run(() => hub.removeSpeaker(roomId, myUserId))} className="h-8 px-3 rounded-md text-xs bg-[var(--color-surface-2)] border border-[var(--color-line)]">
            Leave stage
          </button>
        )}
        {!onStage && (
          <button
            onClick={() => run(() => (myHandUp ? hub.lowerHand(roomId) : hub.raiseHand(roomId)))}
            disabled={busy}
            className={`h-8 px-3 rounded-md text-xs inline-flex items-center gap-1.5 ${myHandUp ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40' : 'bg-[var(--color-accent)] text-white'}`}
          >
            <Hand size={12} /> {myHandUp ? 'Lower hand' : 'Raise hand to speak'}
          </button>
        )}
        {!onStage && full && !myHandUp && (
          <span className="text-[11px] text-[var(--color-fg-faint)]">Stage is full right now — you can still raise your hand.</span>
        )}
      </div>
    </div>
  )
}
