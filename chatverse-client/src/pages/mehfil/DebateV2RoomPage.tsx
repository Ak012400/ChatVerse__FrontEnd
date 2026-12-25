import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Flame, Mic, MicOff, Hand, Send, Shield, Crown, X, Lock, Globe,
  Copy, Check, Power, Sparkles, BadgeCheck, ChevronUp,
} from 'lucide-react'
import { LiveKitRoom, RoomAudioRenderer, useLocalParticipant } from '@livekit/components-react'
import TapToHear from '../../components/audio/TapToHear'
import type { RoomOptions } from 'livekit-client'

import Button from '../../components/ui/Button'
import { useAuthStore } from '../../stores/authStore'
import { useStageBracketStore } from '../../stores/stageBracketStore'
import { useStageBracketHub } from '../../hooks/useStageBracketHub'
import type {
  StageBracketPrivacy, StageBracketPreferredSide,
  StageBracketSeatDto, StageBracketNominationPrivate,
} from '../../types/stageBracket'
import type { MehfilRoomCard } from '../../types/mehfil'

// ============================================================
//  DebateV2RoomPage — 5v5 debate stage with server-driven mic
//  rotation, audience challenge, and real-time LiveKit audio.
//
//  Architecture: shares the StageBracket backend with the upcoming
//  Roast page. Theme + labels are the only differences.
// ============================================================

const SECONDS_PER_TURN_OPTIONS = [60, 90, 120]
const ROUND_MINUTES_OPTIONS = [3, 5, 10]
const CHALLENGE_SECONDS_OPTIONS = [30, 60, 90]

const audioOnlyRoomOptions: RoomOptions = {
  adaptiveStream: true, dynacast: true,
  publishDefaults: { dtx: true, red: true },
}

type Props = {
  room: MehfilRoomCard
  iAmHost: boolean
  onLeave: () => void
  onEndRoom: () => void
  /** Optional — exposed by MehfilPage so the in-room banner can also
   *  flip the Mehfil itself live (room.status: scheduled → live). Without
   *  it the StageBracket goes live but the Mehfil card stays scheduled.
   *  Pass-through; if omitted, only the StageBracket flips. */
  onStartMehfil?: () => Promise<void> | void
}

export default function DebateV2RoomPage({ room, iAmHost, onLeave, onEndRoom, onStartMehfil }: Props) {
  const me = useAuthStore((s) => s.user)
  const hub = useStageBracketHub()
  const roomState = useStageBracketStore((s) => s.roomState)
  const seatNominations = useStageBracketStore((s) => s.seatNominations)
  const challengeNominations = useStageBracketStore((s) => s.challengeNominations)
  const micLivekit = useStageBracketStore((s) => s.micLivekit)

  const [showJoinPrompt, setShowJoinPrompt] = useState(false)
  const [inviteCodeInput, setInviteCodeInput] = useState('')
  // "Take a seat" sheet — opened from the spotlight or the chat bar.
  const [seatFormOpen, setSeatFormOpen] = useState(false)

  // Join on mount
  useEffect(() => {
    if (!hub.isConnected()) return
    hub.joinRoom(room.id).catch((err) => {
      const msg = String(err?.message ?? '')
      if (msg.toLowerCase().includes('invite')) setShowJoinPrompt(true)
    })
    return () => {
      hub.leaveRoom(room.id).catch(() => {})
      useStageBracketStore.getState().clear()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.id, hub.isConnected()])

  // Host: pull bios
  useEffect(() => {
    if (!iAmHost || !hub.isConnected()) return
    hub.getNominationsForHost(room.id).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iAmHost, room.id, hub.isConnected()])

  // Re-fetch mic token whenever active speaker changes
  const activeSide = roomState?.round?.activeSide
  const activeSeatPos = roomState?.round?.activeSeatPosition
  const challengerUid = roomState?.round?.challengerUserId
  const roundLive = roomState?.round?.status === 'live'
  useEffect(() => {
    if (!roundLive) return
    hub.getActiveMicToken(room.id).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roundLive, activeSide, activeSeatPos, challengerUid])

  // Kick/ban → leave
  useEffect(() => {
    const onKicked = (e: Event) => {
      const ce = e as CustomEvent<{ roomId: string }>
      if (ce.detail?.roomId === room.id) onLeave()
    }
    const onBanned = (e: Event) => {
      const ce = e as CustomEvent<{ roomId: string }>
      if (ce.detail?.roomId === room.id) onLeave()
    }
    window.addEventListener('cv:sb-kicked', onKicked)
    window.addEventListener('cv:sb-banned', onBanned)
    return () => {
      window.removeEventListener('cv:sb-kicked', onKicked)
      window.removeEventListener('cv:sb-banned', onBanned)
    }
  }, [room.id, onLeave])

  if (showJoinPrompt) {
    return (
      <InviteCodeGate
        value={inviteCodeInput}
        setValue={setInviteCodeInput}
        onSubmit={async () => {
          const s = await hub.joinRoom(room.id, inviteCodeInput.trim())
          if (s) setShowJoinPrompt(false)
        }}
        onBack={onLeave}
      />
    )
  }

  const config = roomState?.config
  const round = roomState?.round
  const seats = roomState?.seats ?? []
  const messages = roomState?.messages ?? []
  const leftSeats = useMemo(
    () => seats.filter((s) => s.side === 'left').sort((a, b) => a.position - b.position),
    [seats],
  )
  const rightSeats = useMemo(
    () => seats.filter((s) => s.side === 'right').sort((a, b) => a.position - b.position),
    [seats],
  )

  const myUid = me?.userId
  const amISeated = useMemo(() => seats.some((s) => s.occupantUserId === myUid), [seats, myUid])
  const amICurrentSpeaker = useMemo(() => {
    if (!round || round.status !== 'live') return false
    if (round.challengerUserId) return round.challengerUserId === myUid
    const activeSeat = seats.find(
      (s) => s.side === round.activeSide && s.position === round.activeSeatPosition,
    )
    return activeSeat?.occupantUserId === myUid
  }, [round, seats, myUid])
  const amINominated = seatNominations.some((n) => n.userId === myUid)

  // ── One-shot "Go fully live" — flips Mehfil status (if still
  // scheduled) AND fires StageBracket QuickStart so the room appears
  // in Discover's Live filter AND has an active mic round. Safe to
  // call from either the top status banner or HostControlsBar.
  const quickStartFullStack = async () => {
    if (onStartMehfil && room.status === 'scheduled') {
      try { await onStartMehfil() } catch { /* non-fatal */ }
    }
    await hub.quickStart(room.id, 'debate', config?.hostTopic ?? undefined)
  }

  const iCanVote = !iAmHost && !amISeated && round?.challengerUserId !== myUid

  return (
    <div className="cv-debate-v2-stage cv-pop p-4 sm:p-5 border border-[var(--color-line)] relative">
      {/* One header: what this room is, who runs it, is it live — and the
          host's go-live button. (It used to be two stacked headers that
          repeated the title.) */}
      <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className="w-11 h-11 rounded-2xl shrink-0 inline-flex items-center justify-center cv-halo shadow-lg"
            style={{ background: 'linear-gradient(135deg, #f97316 0%, #ef4444 100%)' }}
          >
            <Flame size={20} className="text-white" />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider text-[var(--color-fg-faint)] inline-flex items-center gap-1.5 flex-wrap">
              <span>Debate</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">host {room.hostUsername} <BadgeCheck size={10} /></span>
              {room.status === 'live' && <><span>·</span><span>{room.currentAudienceCount} in room</span></>}
            </div>
            <div className="text-lg sm:text-2xl font-semibold cv-text-gradient mt-0.5 leading-tight break-words">{room.title || 'Untitled debate'}</div>
            <div className="text-xs text-[var(--color-fg-faint)] mt-1 inline-flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1">
                {config?.privacy === 'private' ? <Lock size={11} /> : <Globe size={11} />}
                {config?.privacy ?? 'public'}
              </span>
              {config && <><span>·</span><span>{config.secondsPerTurn}s per turn · {config.roundDurationMinutes} min round</span></>}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <RoundStatusPill round={round ?? null} />
          <HostGoLive
            room={room}
            iAmHost={iAmHost}
            roundStatus={round?.status ?? null}
            onQuickStartFullStack={quickStartFullStack}
          />
        </div>
      </div>

      {/* Audio for everyone — mounted at the top level so it plays on
          every screen size (it used to live inside a desktop-only column). */}
      {micLivekit && (
        <div style={{ height: 0, overflow: 'hidden' }}>
          <LiveKitRoom
            token={micLivekit.token}
            serverUrl={micLivekit.serverUrl}
            connect={true}
            audio={micLivekit.canPublish}
            video={false}
            options={audioOnlyRoomOptions}
            data-lk-theme="default"
          >
            <RoomAudioRenderer />
            <TapToHear />
            {amICurrentSpeaker && <PerformerMicHelper />}
          </LiveKitRoom>
        </div>
      )}

      {/* Topic banner */}
      {round?.topic && (
        <div className="cv-debate-v2-topic mb-3">
          <div className="text-[10px] uppercase tracking-wider text-[var(--color-fg-faint)] mb-1">Topic</div>
          <div className="text-base sm:text-lg font-semibold text-[var(--color-fg)] leading-snug">{round.topic}</div>
        </div>
      )}

      {/* Who's talking right now — big, on every screen size. */}
      <Spotlight
        round={round ?? null}
        seats={seats}
        amICurrentSpeaker={amICurrentSpeaker}
        iAmHost={iAmHost}
        amISeated={amISeated}
        amINominated={amINominated}
        hostUsername={room.hostUsername}
        onTakeSeat={() => setSeatFormOpen(true)}
      />

      {/* Host controls */}
      {iAmHost && (
        <HostControlsBar
          config={config ?? null}
          round={round ?? null}
          /* Both the rail's ⚡ button and the top status banner now
             share `quickStartFullStack`, so wherever the host clicks
             the room flips both Mehfil-live and round-live in one go. */
          onQuickStart={quickStartFullStack}
          onConfigure={(p, secs, mins, chal, topic) =>
            hub.configureRoom(room.id, 'debate', p, secs, mins, chal, topic)}
          onStartRound={() => hub.startRound(room.id)}
          onGoLive={() => hub.goLive(room.id)}
          onEndRound={() => hub.endRound(room.id)}
          onEndRoom={onEndRoom}
          /* Re-open seats: ends the current round and immediately
             starts a fresh one in 'open_seats' state, so audience can
             nominate again. Useful when a round went live with empty
             seats. */
          onReopenSeats={async () => {
            await hub.endRound(room.id)
            await hub.startRound(room.id)
          }}
        />
      )}

      {/* The 5v5 stage — PRO and CON side by side even on phones. */}
      <div className="cv-debate-v2-arena grid grid-cols-2 lg:grid-cols-[1fr_auto_1fr] gap-2 sm:gap-3 lg:gap-4 mt-4">
        <SideStage
          label="PRO"
          accent="#22c55e"
          seats={leftSeats}
          activeSide={round?.activeSide ?? null}
          activeSeatPosition={round?.activeSeatPosition ?? -1}
          challengerActive={!!round?.challengerUserId}
          iAmHost={iAmHost}
          onUnseat={(uid) => hub.unseatUser(room.id, uid)}
        />
        <CenterColumn round={round ?? null} />
        <SideStage
          label="CON"
          accent="#ef4444"
          seats={rightSeats}
          activeSide={round?.activeSide ?? null}
          activeSeatPosition={round?.activeSeatPosition ?? -1}
          challengerActive={!!round?.challengerUserId}
          iAmHost={iAmHost}
          onUnseat={(uid) => hub.unseatUser(room.id, uid)}
        />
      </div>

      {/* Body — chat + (host: queue | audience: verdict) */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-4 mt-5">
        {/* Audience: the verdict comes first on phones (above the chat). */}
        {!iAmHost && (
          <div className="lg:order-2 flex flex-col gap-3">
            <VerdictMeter
              roomId={room.id}
              round={round ?? null}
              canVote={iCanVote}
              cast={(side) => hub.castVerdict(room.id, side)}
              fetchMine={() => hub.getMyVerdict(room.id)}
            />
          </div>
        )}
        <div className="lg:order-1 min-w-0">
          <ChatColumn
            myUserId={myUid}
            iAmHost={iAmHost}
            amISeated={amISeated}
            amINominated={amINominated}
            pendingCount={roomState?.pendingNominationCount ?? 0}
            messages={messages}
            roundStatus={round?.status ?? null}
            seatFormOpen={seatFormOpen}
            setSeatFormOpen={setSeatFormOpen}
            onSendChat={(text) => hub.sendChat(room.id, text)}
            onNominate={(side, note) => hub.nominateForSeat(room.id, side, note)}
            onWithdrawNomination={() => hub.withdrawNomination(room.id)}
            onRaiseHandChallenge={(note) => hub.raiseHandToChallenge(room.id, note)}
          />
        </div>
        {iAmHost ? (
          <div className="lg:order-2">
            <HostSidebar
              seatNoms={seatNominations}
              challengeNoms={challengeNominations}
              onAssign={(nomId, side, pos) => hub.assignSeat(room.id, nomId, side, pos)}
              onRejectSeat={(nomId) => hub.rejectChallenge(room.id, nomId)}
              onApproveChallenge={(nomId) => hub.approveChallenge(room.id, nomId)}
              onRejectChallenge={(nomId) => hub.rejectChallenge(room.id, nomId)}
              seats={seats}
            />
          </div>
        ) : null}
      </div>

      <div className="mt-4 flex items-center justify-between gap-2">
        <button
          onClick={onLeave}
          className="text-xs text-[var(--color-fg-mute)] hover:text-[var(--color-fg)] transition-colors"
        >
          ← Back to Mehfil
        </button>
        <div className="text-[10px] text-[var(--color-fg-faint)] inline-flex items-center gap-1.5">
          <Mic size={10} /> {config?.secondsPerTurn ?? 90}s per turn · audience can raise hand to challenge
        </div>
      </div>
    </div>
  )
}

/* ─────────────────────────────────────────────────────────────
   Building blocks
───────────────────────────────────────────────────────────── */

/**
 * Always-visible status banner. Shown ABOVE the styled header so it
 * cannot be hidden by downstream CSS, animation, or stage aurora
 * artefacts. Renders cheap inline styles only — no cv-* utilities —
 * so even if the theme stylesheet fails to load, this still paints.
 *
 * Three CTA states for the host:
 *   - `room.status === 'scheduled'` → giant "START NOW" (full-stack)
 *   - `room.status === 'live'` + no round → "Open the stage" hint
 *   - `room.status === 'live'` + round live → tiny "Live ✓" badge
 */
/** Host's one-click "go live / open the stage" button (and the
 *  audience's "waiting for host" hint before the room starts). */
function HostGoLive({
  room, iAmHost, roundStatus, onQuickStartFullStack,
}: {
  room: MehfilRoomCard
  iAmHost: boolean
  roundStatus: 'open_seats' | 'live' | 'ended' | null
  onQuickStartFullStack: () => void | Promise<void>
}) {
  const isScheduled = room.status === 'scheduled'
  const isLive      = room.status === 'live'
  const isEnded     = room.status === 'ended' || room.status === 'cancelled'
  const roundLive   = roundStatus === 'live' || roundStatus === 'open_seats'
  const [busy, setBusy] = useState(false)

  const handleGoLive = async () => {
    if (busy) return
    setBusy(true)
    try { await onQuickStartFullStack() }
    finally { setBusy(false) }
  }

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      {/* Host CTA */}
      {iAmHost && !isEnded && (
        isScheduled ? (
          <button
            onClick={handleGoLive}
            disabled={busy}
            style={{
              padding: '8px 16px',
              borderRadius: 8,
              border: '1px solid #ef4444',
              background: busy
                ? 'rgba(239,68,68,0.4)'
                : 'linear-gradient(135deg, #f97316 0%, #ef4444 100%)',
              color: 'white',
              fontSize: 13,
              fontWeight: 700,
              cursor: busy ? 'wait' : 'pointer',
              boxShadow: '0 4px 16px rgba(239,68,68,0.35)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Flame size={14} /> {busy ? 'Starting…' : 'START NOW'}
          </button>
        ) : isLive && !roundLive ? (
          <button
            onClick={handleGoLive}
            disabled={busy}
            style={{
              padding: '6px 12px',
              borderRadius: 8,
              border: '1px solid rgba(249,115,22,0.6)',
              background: 'rgba(249,115,22,0.15)',
              color: '#fdba74',
              fontSize: 12,
              fontWeight: 600,
              cursor: busy ? 'wait' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Mic size={12} /> {busy ? 'Opening…' : 'Open the stage'}
          </button>
        ) : (
          <span style={{ fontSize: 11, color: '#86efac', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Mic size={11} /> Stage live
          </span>
        )
      )}

      {/* Audience-side hint */}
      {!iAmHost && isScheduled && (
        <span style={{ fontSize: 11, color: 'var(--color-fg-faint)' }}>
          Waiting for host to start…
        </span>
      )}
    </div>
  )
}

function InviteCodeGate({
  value, setValue, onSubmit, onBack,
}: { value: string; setValue: (v: string) => void; onSubmit: () => void; onBack: () => void }) {
  return (
    <div className="cv-debate-v2-stage cv-pop p-6 sm:p-8 border border-[var(--color-line)] max-w-md mx-auto">
      <div className="text-center space-y-4">
        <div className="inline-flex w-14 h-14 rounded-full items-center justify-center cv-halo"
             style={{ background: 'linear-gradient(135deg, #f97316 0%, #ef4444 100%)' }}>
          <Lock size={22} className="text-white" />
        </div>
        <div>
          <h2 className="text-lg font-semibold cv-text-gradient">Private Debate</h2>
          <p className="text-xs text-[var(--color-fg-dim)] mt-1">Enter the host's invite code.</p>
        </div>
        <input
          value={value}
          onChange={(e) => setValue(e.target.value.toUpperCase().slice(0, 8))}
          placeholder="XXXXXXXX"
          className="w-full text-center font-mono tracking-widest text-lg px-4 py-2 rounded-md bg-[var(--color-surface-2)] border border-[var(--color-line)] focus:border-orange-400 outline-none"
          autoFocus
        />
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" fullWidth onClick={onBack}>Cancel</Button>
          <Button variant="primary" size="sm" fullWidth onClick={onSubmit} disabled={value.length < 4}>Enter</Button>
        </div>
      </div>
    </div>
  )
}

function RoundStatusPill({ round }: { round: any | null }) {
  if (!round) {
    return (
      <span className="text-[10px] uppercase tracking-wider font-medium px-2.5 py-1 rounded-full bg-[var(--color-surface-2)] border border-[var(--color-line)] text-[var(--color-fg-faint)]">
        Waiting for host
      </span>
    )
  }
  if (round.status === 'live') {
    return (
      <span className="cv-debate-v2-pulse inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider font-bold px-2.5 py-1 rounded-full bg-red-500/15 text-red-300 border border-red-500/40">
        <span className="w-2 h-2 rounded-full bg-red-500" />
        Live
      </span>
    )
  }
  if (round.status === 'ended') {
    return (
      <span className="text-[10px] uppercase tracking-wider font-medium px-2.5 py-1 rounded-full bg-[var(--color-surface-2)] border border-[var(--color-line)] text-[var(--color-fg-faint)]">
        Ended
      </span>
    )
  }
  return (
    <span className="text-[10px] uppercase tracking-wider font-medium px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/40">
      Open seats
    </span>
  )
}

function HostControlsBar({
  config, round, onQuickStart, onConfigure, onStartRound, onGoLive, onEndRound, onEndRoom,
  onReopenSeats,
}: {
  config: any | null
  round: any | null
  onQuickStart: () => void
  onConfigure: (privacy: StageBracketPrivacy, secs: number, mins: number, challenge: number, topic: string | null) => void
  onStartRound: () => void
  onGoLive: () => void
  onEndRound: () => void
  onEndRoom: () => void
  /** Optional — when supplied, a "Re-open seats" button appears while
   *  the round is live so the host can return to 'open_seats' phase and
   *  accept fresh nominations. Useful when QuickStart fired into an
   *  empty room and no one had a chance to nominate. */
  onReopenSeats?: () => void | Promise<void>
}) {
  const [showConfig, setShowConfig] = useState(false)
  const [topicDraft, setTopicDraft] = useState(config?.hostTopic ?? '')
  useEffect(() => { setTopicDraft(config?.hostTopic ?? '') }, [config?.hostTopic])

  const isOpen = round?.status === 'open_seats'
  const isLive = round?.status === 'live'
  const noRound = !round || round.status === 'ended'

  return (
    <div className="cv-debate-v2-monitor-rail rounded-md border border-[var(--color-line)] bg-[var(--color-surface-1)] p-3 flex flex-wrap items-center gap-2">
      <div className="text-[10px] uppercase tracking-wider font-semibold text-orange-300 inline-flex items-center gap-1.5">
        <Shield size={12} /> Host
      </div>
      {/* ⚡ Quick-start — the fastest path from "empty room" to "live
          mic + open seats". Default config (public/90s/5min/60s), random
          topic from the bank. Audience can nominate immediately. */}
      {noRound && (
        <Button size="sm" variant="primary" onClick={onQuickStart} leftIcon={<Flame size={12} />}>
          ⚡ Start instantly
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={() => setShowConfig((v) => !v)} leftIcon={<Sparkles size={12} />}>
        {showConfig ? 'Hide config' : 'Config'}
      </Button>
      {noRound && (
        <Button size="sm" variant="ghost" onClick={onStartRound} leftIcon={<Flame size={12} />}>
          Open seats (no mic)
        </Button>
      )}
      {isOpen && (
        <Button size="sm" variant="primary" onClick={onGoLive} leftIcon={<Mic size={12} />}>
          Go live (start mic rotation)
        </Button>
      )}
      {isLive && onReopenSeats && (
        <Button size="sm" variant="ghost" onClick={onReopenSeats} leftIcon={<Hand size={12} />}>
          Re-open seats
        </Button>
      )}
      {isLive && (
        <Button size="sm" variant="ghost" onClick={onEndRound} leftIcon={<X size={12} />}>
          End round
        </Button>
      )}
      <div className="ml-auto">
        <Button size="sm" variant="ghost" onClick={onEndRoom} leftIcon={<Power size={12} />}>
          End Mehfil
        </Button>
      </div>
      {showConfig && config && (
        <div className="basis-full mt-2 grid grid-cols-1 sm:grid-cols-4 gap-2 text-[11px]">
          <PrivacyPicker
            value={config.privacy}
            onChange={(p) => onConfigure(p, config.secondsPerTurn, config.roundDurationMinutes, config.challengeSlotSeconds, config.hostTopic)}
          />
          <NumberPills
            label="Sec / turn"
            options={SECONDS_PER_TURN_OPTIONS}
            value={config.secondsPerTurn}
            onChange={(n) => onConfigure(config.privacy, n, config.roundDurationMinutes, config.challengeSlotSeconds, config.hostTopic)}
          />
          <NumberPills
            label="Round min"
            options={ROUND_MINUTES_OPTIONS}
            value={config.roundDurationMinutes}
            onChange={(n) => onConfigure(config.privacy, config.secondsPerTurn, n, config.challengeSlotSeconds, config.hostTopic)}
          />
          <NumberPills
            label="Challenge s"
            options={CHALLENGE_SECONDS_OPTIONS}
            value={config.challengeSlotSeconds}
            onChange={(n) => onConfigure(config.privacy, config.secondsPerTurn, config.roundDurationMinutes, n, config.hostTopic)}
          />
          <div className="sm:col-span-4">
            <div className="text-[10px] uppercase tracking-wider text-[var(--color-fg-faint)] mb-1">Topic (optional)</div>
            <div className="flex gap-1.5">
              <input
                value={topicDraft}
                onChange={(e) => setTopicDraft(e.target.value.slice(0, 200))}
                placeholder="Leave empty for random topic"
                className="flex-1 px-3 py-1.5 rounded-md bg-[var(--color-surface-2)] border border-[var(--color-line)] focus:border-orange-400 outline-none text-sm"
              />
              <Button
                size="sm" variant="ghost"
                onClick={() => onConfigure(config.privacy, config.secondsPerTurn, config.roundDurationMinutes, config.challengeSlotSeconds, topicDraft.trim() || null)}
              >Save</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function PrivacyPicker({ value, onChange }: { value: StageBracketPrivacy; onChange: (v: StageBracketPrivacy) => void }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-[var(--color-fg-faint)] mb-1">Privacy</div>
      <div className="inline-flex rounded-md overflow-hidden border border-[var(--color-line)]">
        {(['public', 'private'] as StageBracketPrivacy[]).map((p) => (
          <button
            key={p} onClick={() => onChange(p)}
            className={[
              'px-2.5 h-7 capitalize',
              value === p ? 'bg-orange-500/20 text-orange-300' : 'bg-[var(--color-surface-2)] text-[var(--color-fg-dim)] hover:text-[var(--color-fg)]',
            ].join(' ')}
          >
            {p === 'public' ? <Globe size={11} className="inline mr-1" /> : <Lock size={11} className="inline mr-1" />}
            {p}
          </button>
        ))}
      </div>
    </div>
  )
}

function NumberPills({ label, options, value, onChange }: { label: string; options: number[]; value: number; onChange: (n: number) => void }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-[var(--color-fg-faint)] mb-1">{label}</div>
      <div className="inline-flex rounded-md overflow-hidden border border-[var(--color-line)]">
        {options.map((n) => (
          <button
            key={n} onClick={() => onChange(n)}
            className={[
              'px-2.5 h-7 font-mono',
              value === n ? 'bg-orange-500/20 text-orange-300' : 'bg-[var(--color-surface-2)] text-[var(--color-fg-dim)] hover:text-[var(--color-fg)]',
            ].join(' ')}
          >{n}</button>
        ))}
      </div>
    </div>
  )
}

function SideStage({
  label, accent, seats, activeSide, activeSeatPosition, challengerActive, iAmHost, onUnseat,
}: {
  label: 'PRO' | 'CON'
  accent: string
  seats: StageBracketSeatDto[]
  activeSide: string | null
  activeSeatPosition: number
  challengerActive: boolean
  iAmHost: boolean
  onUnseat: (uid: string) => void
}) {
  const myLabel = label === 'PRO' ? 'left' : 'right'
  // Show who's actually seated, plus ONE open seat — five rows of "empty"
  // per side pushed the chat off a phone screen.
  const filled = seats.filter((s) => s.occupantUserId)
  const open = seats.filter((s) => !s.occupantUserId)
  const shown = [...filled, ...open.slice(0, 1)]
  const moreOpen = Math.max(0, open.length - 1)
  return (
    <div className="rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-1)] p-2.5 sm:p-3 min-w-0">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[10px] uppercase tracking-wider font-semibold" style={{ color: accent }}>{label}</span>
        <span className="text-[10px] text-[var(--color-fg-faint)] tabular-nums">{filled.length}/{seats.length || 5}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        {shown.map((s) => {
          const isActive = !challengerActive && activeSide === myLabel && activeSeatPosition === s.position
          return (
            <SeatTile
              key={s.id}
              seat={s}
              accent={accent}
              isActive={isActive}
              iAmHost={iAmHost}
              onUnseat={() => s.occupantUserId && onUnseat(s.occupantUserId)}
            />
          )
        })}
        {seats.length === 0 && (
          <div className="text-[11px] text-[var(--color-fg-faint)] py-2 text-center">Seats open when the host starts a round.</div>
        )}
        {moreOpen > 0 && (
          <div className="text-[10px] text-[var(--color-fg-faint)] text-center pt-0.5">+{moreOpen} more open seat{moreOpen > 1 ? 's' : ''}</div>
        )}
      </div>
    </div>
  )
}

function SeatTile({
  seat, accent, isActive, iAmHost, onUnseat,
}: {
  seat: StageBracketSeatDto
  accent: string
  isActive: boolean
  iAmHost: boolean
  onUnseat: () => void
}) {
  const empty = !seat.occupantUserId
  return (
    <div
      className={[
        'cv-debate-v2-seat relative rounded-md border px-2.5 h-10 flex items-center gap-2 transition-colors',
        empty
          ? 'border-dashed border-[var(--color-line)] bg-[var(--color-surface-2)] text-[var(--color-fg-mute)]'
          : 'bg-[var(--color-surface-2)] text-[var(--color-fg)]',
        isActive ? 'cv-debate-v2-seat-active' : '',
      ].join(' ')}
      style={empty ? undefined : { borderColor: accent }}
    >
      <div
        className="w-6 h-6 shrink-0 rounded-full inline-flex items-center justify-center text-[10px] font-bold"
        style={{ background: empty ? 'transparent' : accent, color: empty ? accent : 'white', border: `1px solid ${accent}` }}
      >
        {seat.position + 1}
      </div>
      <div className="flex-1 min-w-0">
        {empty ? <span className="text-[11px]">open seat</span> : (
          <span className="text-sm font-medium truncate">{seat.occupantUsername}</span>
        )}
      </div>
      {isActive && <Mic size={12} className="text-emerald-300" />}
      {!isActive && !empty && <MicOff size={12} className="text-[var(--color-fg-mute)]" />}
      {iAmHost && !empty && (
        <button onClick={onUnseat} className="text-[var(--color-fg-mute)] hover:text-[var(--color-danger)]" title="Unseat">
          <X size={12} />
        </button>
      )}
    </div>
  )
}

/** Desktop-only "VS" divider between the two sides. Timers and the
 *  "your mic" state now live in the Spotlight (visible on phones too). */
function CenterColumn({ round }: { round: any | null }) {
  const isLive = round?.status === 'live'
  return (
    <div className="hidden lg:flex flex-col items-center justify-center px-2 text-[var(--color-fg-faint)] gap-2">
      <Crown size={16} className="text-amber-300" />
      <div className="text-[11px] uppercase tracking-[0.2em] font-semibold">vs</div>
      {round?.endsAt && isLive && (
        <TurnCountdown endsAt={round.endsAt} label="Round" tone="dim" />
      )}
    </div>
  )
}

/** Big "who's talking now" card — speaker, side, turn timer, and what
 *  the viewer can do right now. Shown on every screen size. */
function Spotlight({
  round, seats, amICurrentSpeaker, iAmHost, amISeated, amINominated, hostUsername, onTakeSeat,
}: {
  round: any | null
  seats: StageBracketSeatDto[]
  amICurrentSpeaker: boolean
  iAmHost: boolean
  amISeated: boolean
  amINominated: boolean
  hostUsername: string
  onTakeSeat: () => void
}) {
  if (!round) {
    return (
      <div className="rounded-xl border border-[var(--color-line)] bg-[var(--color-surface-1)] px-4 py-3 flex items-center gap-3">
        <Sparkles size={16} className="text-amber-300 animate-pulse shrink-0" />
        <div className="text-sm text-[var(--color-fg-dim)]">
          {iAmHost ? 'Start a round to open the seats.' : `Waiting for ${hostUsername} to start a round — you can take a seat the moment it opens.`}
        </div>
      </div>
    )
  }

  if (round.status === 'open_seats' || round.status === 'ended') {
    const filled = seats.filter((s) => s.occupantUserId).length
    return (
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 flex items-center gap-3 flex-wrap">
        <Hand size={16} className="text-amber-300 shrink-0" />
        <div className="flex-1 min-w-0 text-sm text-[var(--color-fg)]">
          {round.status === 'ended' ? 'Round over. ' : 'Seats are open. '}
          <span className="text-[var(--color-fg-dim)]">{filled} of {seats.length || 10} taken — pick PRO or CON and make your case.</span>
        </div>
        {!iAmHost && !amISeated && (
          amINominated
            ? <span className="text-xs text-amber-300">Request sent — waiting for the host</span>
            : <Button size="sm" variant="primary" onClick={onTakeSeat} leftIcon={<Hand size={12} />}>Take a seat</Button>
        )}
      </div>
    )
  }

  // Live.
  const challenger = round.challengerUserId ? round.challengerUsername : null
  const seat = seats.find((s) => s.side === round.activeSide && s.position === round.activeSeatPosition)
  const name = challenger ?? seat?.occupantUsername ?? '—'
  const isPro = round.activeSide === 'left'
  const accent = challenger ? '#f59e0b' : isPro ? '#22c55e' : '#ef4444'
  const sideLabel = challenger ? 'Challenger' : isPro ? 'PRO' : 'CON'
  const endsAt: string | null = challenger ? round.challengerEndsAt : round.currentTurnEndsAt
  return (
    <div
      className="rounded-xl border px-4 py-3 flex items-center gap-3"
      style={{ borderColor: `${accent}66`, background: `color-mix(in srgb, ${accent} 10%, var(--color-surface-1))` }}
      aria-live="polite"
    >
      <div className="relative shrink-0">
        <div className="w-11 h-11 rounded-full inline-flex items-center justify-center text-white font-bold text-lg" style={{ background: accent }}>
          {name.slice(0, 1).toUpperCase()}
        </div>
        <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[var(--color-surface-1)] inline-flex items-center justify-center">
          <Mic size={10} className="text-emerald-300" />
        </span>
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-[10px] uppercase tracking-wider font-semibold" style={{ color: accent }}>
          {challenger ? '⚡ Challenge' : 'Now speaking'} · {sideLabel}
        </div>
        <div className="text-base font-semibold text-[var(--color-fg)] truncate">
          {amICurrentSpeaker ? 'You — your mic is live' : name}
        </div>
        {endsAt && <TurnBar endsAt={endsAt} accent={accent} />}
      </div>
      {endsAt && <BigCountdown endsAt={endsAt} />}
    </div>
  )
}

/** Shrinking bar under the speaker's name — how much of the turn is left. */
function TurnBar({ endsAt, accent }: { endsAt: string; accent: string }) {
  const [now, setNow] = useState(() => Date.now())
  const startRef = useRef<{ key: string; total: number }>({ key: '', total: 1 })
  if (startRef.current.key !== endsAt) {
    startRef.current = { key: endsAt, total: Math.max(1, new Date(endsAt).getTime() - Date.now()) }
  }
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(t)
  }, [])
  const left = Math.max(0, new Date(endsAt).getTime() - now)
  const pct = Math.min(100, (left / startRef.current.total) * 100)
  return (
    <div className="mt-1.5 h-1 rounded-full bg-[var(--color-surface-2)] overflow-hidden">
      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${pct}%`, background: accent }} />
    </div>
  )
}

function BigCountdown({ endsAt }: { endsAt: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(t)
  }, [])
  const sec = Math.max(0, Math.ceil((new Date(endsAt).getTime() - now) / 1000))
  const text = sec >= 60 ? `${Math.floor(sec / 60)}:${(sec % 60).toString().padStart(2, '0')}` : `${sec}s`
  return (
    <div className={`shrink-0 text-2xl font-semibold tabular-nums ${sec <= 10 ? 'text-rose-300' : 'text-[var(--color-fg)]'}`}>{text}</div>
  )
}

/** The audience's live tug-of-war: who's winning you over? */
function VerdictMeter({
  roomId, round, canVote, cast, fetchMine,
}: {
  roomId: string
  round: any | null
  canVote: boolean
  cast: (side: 'left' | 'right') => Promise<{ mine: 'left' | 'right' | null } | null>
  fetchMine: () => Promise<{ roundId: string | null; mine: 'left' | 'right' | null } | null>
}) {
  const [mine, setMine] = useState<'left' | 'right' | null>(null)
  const [busy, setBusy] = useState(false)
  const roundId: string | undefined = round?.id
  useEffect(() => {
    setMine(null)
    if (!roundId) return
    fetchMine().then((v) => { if (v && v.roundId === roundId) setMine(v.mine) }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, roundId])

  const left = round?.verdict?.left ?? 0
  const right = round?.verdict?.right ?? 0
  const total = left + right
  const proPct = total === 0 ? 50 : Math.round((left / total) * 100)
  const live = round?.status === 'live'

  const vote = async (side: 'left' | 'right') => {
    if (busy || !canVote || !live) return
    setBusy(true)
    try {
      const r = await cast(side)
      if (r?.mine) setMine(r.mine)
    } finally { setBusy(false) }
  }

  return (
    <div className="rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-1)] p-3">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] uppercase tracking-wider font-medium text-[var(--color-fg-faint)]">Who’s winning you over?</span>
        <span className="text-[10px] text-[var(--color-fg-faint)] tabular-nums">{total} vote{total === 1 ? '' : 's'}</span>
      </div>
      <div className="relative h-3 rounded-full overflow-hidden bg-[#ef4444]/70" role="img" aria-label={`PRO ${proPct}%, CON ${100 - proPct}%`}>
        <div className="absolute inset-y-0 left-0 bg-[#22c55e] transition-[width] duration-500" style={{ width: `${proPct}%` }} />
      </div>
      <div className="flex justify-between text-[11px] mt-1 tabular-nums">
        <span className="text-emerald-300 font-semibold">PRO {total ? `${proPct}%` : '—'}</span>
        <span className="text-rose-300 font-semibold">{total ? `${100 - proPct}%` : '—'} CON</span>
      </div>
      {canVote ? (
        <div className="grid grid-cols-2 gap-2 mt-3">
          {(['left', 'right'] as const).map((side) => {
            const picked = mine === side
            const isPro = side === 'left'
            return (
              <button
                key={side}
                onClick={() => vote(side)}
                disabled={!live || busy}
                className={`cv-press h-9 rounded-md text-sm font-semibold border transition-colors disabled:opacity-50
                  ${picked
                    ? (isPro ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200' : 'bg-rose-500/20 border-rose-400 text-rose-200')
                    : 'bg-[var(--color-surface-2)] border-[var(--color-line)] text-[var(--color-fg)] hover:border-[var(--color-line-strong)]'}`}
                aria-pressed={picked}
              >
                {picked ? '✓ ' : ''}{isPro ? 'PRO' : 'CON'}
              </button>
            )
          })}
        </div>
      ) : (
        <div className="mt-2 text-[11px] text-[var(--color-fg-faint)]">You’re on stage — the audience decides.</div>
      )}
      {canVote && (
        <div className="mt-2 text-[11px] text-[var(--color-fg-faint)]">
          {live ? (mine ? 'You can switch sides any time.' : 'One vote — change it whenever they change your mind.') : 'Voting opens when the round goes live.'}
        </div>
      )}
    </div>
  )
}

function TurnCountdown({ endsAt, label, tone }: { endsAt: string; label: string; tone?: 'amber' | 'dim' }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(t)
  }, [])
  const ms = new Date(endsAt).getTime() - now
  if (ms <= 0) return <span className="text-[10px] text-[var(--color-warning-fg)]">{label} 0s</span>
  const sec = Math.floor(ms / 1000)
  const min = Math.floor(sec / 60)
  const r = sec % 60
  const text = min > 0 ? `${min}:${r.toString().padStart(2, '0')}` : `${r}s`
  const color = tone === 'amber' ? 'text-amber-300' : tone === 'dim' ? 'text-[var(--color-fg-mute)]' : 'text-[var(--color-fg)]'
  return <div className={`text-[10px] tabular-nums ${color}`}>{label} {text}</div>
}

function PerformerMicHelper() {
  const { localParticipant } = useLocalParticipant()
  useEffect(() => {
    localParticipant?.setMicrophoneEnabled(true).catch(() => {})
  }, [localParticipant])
  return null
}

function ChatColumn({
  myUserId, iAmHost, amISeated, amINominated, pendingCount, messages, roundStatus,
  seatFormOpen: showSeatForm, setSeatFormOpen: setShowSeatForm,
  onSendChat, onNominate, onWithdrawNomination, onRaiseHandChallenge,
}: {
  myUserId: string | undefined
  iAmHost: boolean
  amISeated: boolean
  amINominated: boolean
  pendingCount: number
  messages: any[]
  /** Round phase. Drives which audience actions are even meaningful. */
  roundStatus: 'open_seats' | 'live' | 'ended' | null
  seatFormOpen: boolean
  setSeatFormOpen: (open: boolean) => void
  onSendChat: (t: string) => void
  onNominate: (side: StageBracketPreferredSide, note: string) => void
  onWithdrawNomination: () => void
  onRaiseHandChallenge: (note: string) => void
}) {
  const [draft, setDraft] = useState('')
  const [showChallengeForm, setShowChallengeForm] = useState(false)
  // Scroll the CHAT box only. scrollIntoView() also scrolled the whole
  // page, so opening the room and every new message yanked the stage
  // (header, speakers) out of view.
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [messages.length])

  const send = () => {
    const t = draft.trim()
    if (!t) return
    onSendChat(t)
    setDraft('')
  }

  // Backend gates: NominateForSeat only accepts 'open_seats' or no-round
  // states; RaiseHandToChallenge only when 'live'. Mirror these client-
  // side so we don't surface buttons that will error out.
  const canNominate = !amISeated && (roundStatus === null || roundStatus === 'open_seats' || roundStatus === 'ended')
  const canChallenge = !amISeated && roundStatus === 'live'

  return (
    <div className="rounded-md border border-[var(--color-line)] bg-[var(--color-surface-1)] flex flex-col h-[420px] lg:h-[460px]">
      <div className="border-b border-[var(--color-line)] px-3 py-2 flex items-center gap-2 flex-wrap text-[11px]">
        <span className="text-[var(--color-fg-faint)] inline-flex items-center gap-1">
          <Hand size={11} /> {pendingCount} {pendingCount === 1 ? 'hand' : 'hands'}
        </span>

        {/* Host doesn't compete — they only moderate. So we hide
            nominate/challenge entirely. Their "remove" affordance lives
            on each seat tile, and their assign/approve flow lives in
            the HostSidebar (right column). */}
        {iAmHost ? (
          <span className="ml-auto inline-flex items-center gap-1 text-orange-300/85">
            <Shield size={11} /> Moderating
          </span>
        ) : (
          <>
            {canNominate && (
              amINominated ? (
                <button
                  onClick={onWithdrawNomination}
                  className="ml-auto text-[var(--color-warning-fg)] hover:underline"
                >Withdraw nomination</button>
              ) : (
                <button
                  onClick={() => setShowSeatForm(true)}
                  className="ml-auto text-[var(--color-accent-fg)] hover:underline inline-flex items-center gap-1"
                >
                  <Hand size={11} /> Nominate yourself
                </button>
              )
            )}
            {/* Round is mid-rotation — no new seats, but audience can cut
                in via Challenge. Keep them informed; don't show a dead
                Nominate button that would error with "No round to join". */}
            {!amISeated && roundStatus === 'live' && !canNominate && (
              <span className="ml-auto text-[var(--color-fg-faint)] italic inline-flex items-center gap-1">
                <Mic size={11} /> Round in progress
              </span>
            )}
            {canChallenge && (
              <button
                onClick={() => setShowChallengeForm(true)}
                className="text-amber-300 hover:underline inline-flex items-center gap-1"
                title="Cut in on a current speaker"
              >
                ⚡ Challenge
              </button>
            )}
            {amISeated && (
              <span className="ml-auto inline-flex items-center gap-1 text-emerald-300">
                <Mic size={11} /> You're on stage
              </span>
            )}
          </>
        )}
      </div>

      <div ref={listRef} className="flex-1 overflow-y-auto px-3 py-3 space-y-1.5">
        {messages.length === 0 && (
          <p className="text-[11px] text-[var(--color-fg-mute)] text-center mt-3">
            No messages yet — start the debate.
          </p>
        )}
        {messages.map((m) => {
          const mine = m.senderUserId === myUserId
          return (
            <div key={m.id} className={`group flex gap-1.5 ${mine ? 'flex-row-reverse' : ''}`}>
              <div className={`max-w-[80%] rounded-2xl px-3 py-1.5 text-sm ${
                m.senderIsHost
                  ? 'bg-orange-500/20 border border-orange-400 text-[var(--color-fg)]'
                  : mine
                    ? 'bg-[var(--color-accent)] text-white'
                    : 'bg-[var(--color-surface-2)] text-[var(--color-fg)]'
              }`}>
                <div className="text-[10px] opacity-70 inline-flex items-center gap-1">
                  {m.senderUsername}
                  {m.senderIsHost && <Shield size={9} />}
                  {m.senderIsSeated && !m.senderIsHost && <Mic size={9} />}
                </div>
                <div className="mt-0.5 break-words">{m.content}</div>
              </div>
            </div>
          )
        })}
      </div>

      <div className="border-t border-[var(--color-line)] p-2 flex items-end gap-1.5">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={2}
          maxLength={1000}
          placeholder="Say something…"
          className="flex-1 resize-none rounded-md cv-glass text-sm leading-relaxed p-2 border border-[var(--color-line)] focus:outline-none focus:border-orange-400"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
          }}
        />
        <Button size="sm" variant="primary" disabled={!draft.trim()} onClick={send} leftIcon={<Send size={12} />}>
          Send
        </Button>
      </div>

      {showSeatForm && (
        <NominationForm
          title="Take a seat"
          onSubmit={(side, note) => { onNominate(side, note); setShowSeatForm(false) }}
          onClose={() => setShowSeatForm(false)}
        />
      )}
      {showChallengeForm && (
        <ChallengeForm
          onSubmit={(note) => { onRaiseHandChallenge(note); setShowChallengeForm(false) }}
          onClose={() => setShowChallengeForm(false)}
        />
      )}
    </div>
  )
}

function NominationForm({
  title, onSubmit, onClose,
}: {
  title: string
  onSubmit: (side: StageBracketPreferredSide, note: string) => void
  onClose: () => void
}) {
  const [side, setSide] = useState<StageBracketPreferredSide>('either')
  const [note, setNote] = useState('')
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm">
      <div className="cv-sheet-up w-full sm:max-w-md sm:rounded-xl rounded-t-2xl bg-[var(--color-surface-1)] border border-[var(--color-line)] shadow-2xl">
        <header className="p-4 border-b border-[var(--color-line)] flex items-center justify-between">
          <div className="text-sm font-semibold inline-flex items-center gap-2">
            <Hand size={14} className="text-orange-300" /> {title}
          </div>
          <button onClick={onClose}><X size={16} /></button>
        </header>
        <div className="p-4 space-y-3 text-sm">
          <p className="text-[11px] text-[var(--color-fg-mute)] leading-snug">
            In public mode, server seats you automatically when a slot opens. In private mode, the host approves.
          </p>
          <div>
            <label className="block text-[11px] uppercase tracking-wider font-medium text-[var(--color-fg-faint)] mb-1">Preferred side</label>
            <div className="inline-flex rounded-md overflow-hidden border border-[var(--color-line)]">
              {(['left', 'right', 'either'] as StageBracketPreferredSide[]).map((s) => (
                <button
                  key={s} onClick={() => setSide(s)}
                  className={[
                    'px-3 h-7 text-[11px] capitalize',
                    side === s ? 'bg-orange-500/20 text-orange-300' : 'bg-[var(--color-surface-2)] text-[var(--color-fg-dim)] hover:text-[var(--color-fg)]',
                  ].join(' ')}
                >
                  {s === 'left' ? 'Pro' : s === 'right' ? 'Con' : 'Either'}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-[11px] uppercase tracking-wider font-medium text-[var(--color-fg-faint)] mb-1">Note (optional, host-only)</label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 120))}
              placeholder="Stance / angle"
              className="w-full px-3 py-2 rounded-md bg-[var(--color-surface-2)] border border-[var(--color-line)] focus:border-orange-400 outline-none text-sm"
            />
          </div>
        </div>
        <footer className="p-4 border-t border-[var(--color-line)]">
          <Button
            fullWidth variant="primary"
            onClick={() => onSubmit(side, note.trim())}
            leftIcon={<Hand size={14} />}
          >Raise hand</Button>
        </footer>
      </div>
    </div>
  )
}

function ChallengeForm({
  onSubmit, onClose,
}: { onSubmit: (note: string) => void; onClose: () => void }) {
  const [note, setNote] = useState('')
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm">
      <div className="cv-sheet-up w-full sm:max-w-md sm:rounded-xl rounded-t-2xl bg-[var(--color-surface-1)] border border-[var(--color-line)] shadow-2xl">
        <header className="p-4 border-b border-[var(--color-line)] flex items-center justify-between">
          <div className="text-sm font-semibold inline-flex items-center gap-2">
            ⚡ Challenge the current speaker
          </div>
          <button onClick={onClose}><X size={16} /></button>
        </header>
        <div className="p-4 space-y-3 text-sm">
          <p className="text-[11px] text-[var(--color-fg-mute)] leading-snug">
            If the host approves, the current speaker's mic mutes briefly while you get the floor.
          </p>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, 120))}
            placeholder="What's your counterpoint?"
            className="w-full px-3 py-2 rounded-md bg-[var(--color-surface-2)] border border-[var(--color-line)] focus:border-amber-400 outline-none text-sm"
          />
        </div>
        <footer className="p-4 border-t border-[var(--color-line)]">
          <Button fullWidth variant="primary" onClick={() => onSubmit(note.trim())} leftIcon={<Hand size={14} />}>
            Send challenge request
          </Button>
        </footer>
      </div>
    </div>
  )
}

function HostSidebar({
  seatNoms, challengeNoms, onAssign, onRejectSeat, onApproveChallenge, onRejectChallenge, seats,
}: {
  seatNoms: StageBracketNominationPrivate[]
  challengeNoms: StageBracketNominationPrivate[]
  onAssign: (nomId: string, side: 'left' | 'right', pos: number) => void
  onRejectSeat: (nomId: string) => void
  onApproveChallenge: (nomId: string) => void
  onRejectChallenge: (nomId: string) => void
  seats: StageBracketSeatDto[]
}) {
  const [picking, setPicking] = useState<string | null>(null)
  const emptyLeft = seats.filter((s) => s.side === 'left' && !s.occupantUserId)
  const emptyRight = seats.filter((s) => s.side === 'right' && !s.occupantUserId)

  return (
    <aside className="rounded-md border border-[var(--color-line)] bg-[var(--color-surface-1)] p-3 flex flex-col gap-3 max-h-[60vh] overflow-y-auto">
      {/* Seat nominations */}
      <div>
        <div className="text-[10px] uppercase tracking-wider font-semibold text-orange-300 inline-flex items-center gap-1.5">
          <Hand size={12} /> Seat queue ({seatNoms.length})
        </div>
        {seatNoms.length === 0 && (
          <p className="text-[11px] text-[var(--color-fg-faint)] py-2 text-center">No hands.</p>
        )}
        {seatNoms.map((n) => (
          <div key={n.id} className="mt-1.5 rounded-md border border-[var(--color-line)] bg-[var(--color-surface-2)] p-2 text-xs space-y-1">
            <div className="font-medium inline-flex items-center gap-1.5">
              {n.username}
              <span className="text-[10px] text-[var(--color-fg-mute)]">· prefers {n.preferredSide}</span>
            </div>
            {n.note && <div className="text-[10px] italic text-[var(--color-fg-dim)]">"{n.note}"</div>}
            {picking === n.id ? (
              <div className="flex flex-col gap-1 pt-1">
                {emptyLeft.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    <span className="text-[10px] uppercase text-emerald-300">Pro</span>
                    {emptyLeft.map((s) => (
                      <button
                        key={s.id}
                        onClick={() => { onAssign(n.id, 'left', s.position); setPicking(null) }}
                        className="text-[10px] h-6 px-2 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30"
                      >Seat {s.position + 1}</button>
                    ))}
                  </div>
                )}
                {emptyRight.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    <span className="text-[10px] uppercase text-red-300">Con</span>
                    {emptyRight.map((s) => (
                      <button
                        key={s.id}
                        onClick={() => { onAssign(n.id, 'right', s.position); setPicking(null) }}
                        className="text-[10px] h-6 px-2 rounded-full bg-red-500/15 text-red-300 border border-red-500/40 hover:bg-red-500/30"
                      >Seat {s.position + 1}</button>
                    ))}
                  </div>
                )}
                <button
                  onClick={() => setPicking(null)}
                  className="text-[10px] text-[var(--color-fg-mute)] hover:text-[var(--color-fg)] self-start"
                >Cancel</button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-1 pt-1">
                <button
                  onClick={() => setPicking(n.id)}
                  className="text-[10px] h-6 px-2 rounded-full bg-orange-500/20 text-orange-300 border border-orange-400 inline-flex items-center gap-1"
                ><ChevronUp size={10} /> Seat</button>
                <button
                  onClick={() => onRejectSeat(n.id)}
                  className="text-[10px] h-6 px-2 rounded-full bg-[var(--color-surface-3)] text-[var(--color-fg-dim)]"
                >Reject</button>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Challenge requests */}
      {challengeNoms.length > 0 && (
        <div>
          <div className="text-[10px] uppercase tracking-wider font-semibold text-amber-300 inline-flex items-center gap-1.5">
            ⚡ Challenge requests ({challengeNoms.length})
          </div>
          {challengeNoms.map((n) => (
            <div key={n.id} className="mt-1.5 rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-xs space-y-1">
              <div className="font-medium">{n.username}</div>
              {n.note && <div className="text-[10px] italic text-[var(--color-fg-dim)]">"{n.note}"</div>}
              <div className="flex gap-1 pt-1">
                <button
                  onClick={() => onApproveChallenge(n.id)}
                  className="text-[10px] h-6 px-2 rounded-full bg-amber-500/30 text-amber-300 border border-amber-400"
                >⚡ Approve</button>
                <button
                  onClick={() => onRejectChallenge(n.id)}
                  className="text-[10px] h-6 px-2 rounded-full bg-[var(--color-surface-3)] text-[var(--color-fg-dim)]"
                >Reject</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </aside>
  )
}

// Silence unused-import warnings for narrow checks.
void Copy; void Check
