import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Phone, PhoneOff, Users, ChevronDown, ChevronUp } from 'lucide-react'

import { useCallStore, type IncomingCall } from '../../stores/callStore'
import { useChatHub } from '../../hooks/useChatHub'
import { endAllCalls } from '../../lib/callSession'
import Avatar from '../ui/Avatar'

const INVITE_TTL_SECS = 60

/**
 * Global "someone is calling you" surface. Mounted once at AppLayout
 * level, listens to useCallStore which is populated by useChatHub.
 *
 * Shown as a small heads-up card at the top of the screen (name,
 * decline, accept). It does NOT cover or block the rest of the app —
 * people can keep chatting/scrolling while it rings.
 *
 * Multi-call semantics:
 *   • The primary (newest) ringer is the card's main row.
 *   • When ≥2 calls are queued, the card grows a collapsible list
 *     of the rest with a "+N more" badge, plus a "Reject all" button
 *     so the user can dismiss the whole pile in one tap. Picking any
 *     individual call auto-declines the others — talking to two people
 *     in parallel isn't a real workflow.
 *
 * Per-call countdown:
 *   Each invite has its own 60s TTL tied to receivedAt so older calls
 *   in the queue expire on their own schedule, not the whole queue.
 *
 * Side effects while ringing:
 *   • Web-audio ringtone — single voice no matter how many calls
 *     (a 10-call orchestra would be torture).
 *   • Browser title pulses so a backgrounded tab gets attention.
 */
export default function IncomingCallModal() {
  const navigate = useNavigate()
  const incoming = useCallStore((s) => s.incoming)
  const removeIncoming = useCallStore((s) => s.removeIncoming)
  const clearAllIncoming = useCallStore((s) => s.clearAllIncoming)
  const { acceptCall, declineCall } = useChatHub()

  const primary = incoming[0] // newest ringer
  const others = incoming.slice(1)

  // Per-invite-id countdown so the right card auto-expires.
  const [nowMs, setNowMs] = useState(Date.now())
  useEffect(() => {
    if (incoming.length === 0) return
    const id = window.setInterval(() => setNowMs(Date.now()), 500)
    return () => window.clearInterval(id)
  }, [incoming.length])

  // Auto-expire any individual call that has crossed the 60s mark.
  useEffect(() => {
    for (const c of incoming) {
      const secondsLeft = INVITE_TTL_SECS - Math.floor((nowMs - c.receivedAt) / 1000)
      if (secondsLeft <= 0) removeIncoming(c.inviteId)
    }
  }, [nowMs, incoming, removeIncoming])

  // ── Ringtone (Web Audio API — no asset file needed)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const ringIntervalRef = useRef<number | null>(null)
  useEffect(() => {
    if (incoming.length === 0) return
    try {
      const ctx = audioCtxRef.current ?? new (window.AudioContext || (window as any).webkitAudioContext)()
      audioCtxRef.current = ctx
      const playBeep = () => {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.frequency.value = 440
        gain.gain.setValueAtTime(0.0001, ctx.currentTime)
        gain.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + 0.05)
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.5)
        osc.start()
        osc.stop(ctx.currentTime + 0.55)
      }
      playBeep()
      ringIntervalRef.current = window.setInterval(playBeep, 1800)
    } catch { /* audio blocked — silent ring is fine */ }
    return () => {
      if (ringIntervalRef.current) window.clearInterval(ringIntervalRef.current)
      ringIntervalRef.current = null
    }
  }, [incoming.length > 0])

  // ── Title pulse for backgrounded tabs
  const originalTitleRef = useRef<string>('')
  const titleSwapRef = useRef<number | null>(null)
  useEffect(() => {
    if (incoming.length === 0) return
    originalTitleRef.current = document.title
    let on = false
    titleSwapRef.current = window.setInterval(() => {
      on = !on
      const tag = incoming.length > 1 ? `(${incoming.length}) ` : ''
      document.title = on ? `📞 ${tag}Incoming call…` : originalTitleRef.current
    }, 1000)
    return () => {
      if (titleSwapRef.current) window.clearInterval(titleSwapRef.current)
      document.title = originalTitleRef.current
    }
  }, [incoming.length])

  // ── Expanded "Others" list toggle (collapsed by default)
  const [othersExpanded, setOthersExpanded] = useState(false)
  useEffect(() => { if (others.length === 0) setOthersExpanded(false) }, [others.length])

  if (incoming.length === 0) return null
  if (!primary) return null

  const secondsLeftFor = (c: IncomingCall) =>
    Math.max(0, INVITE_TTL_SECS - Math.floor((nowMs - c.receivedAt) / 1000))

  const handleAccept = async (c: IncomingCall) => {
    // Auto-decline all other ringers so the queue is clear when the
    // user lands in the live call. acceptCall fires on the hub; we
    // also need to decline the rest so they don't keep ringing.
    for (const other of incoming) {
      if (other.inviteId === c.inviteId) continue
      declineCall(other.inviteId).catch(() => { /* silent */ })
    }
    clearAllIncoming()
    // Already in a call? Hang that one up first. LiveKit ignores a new
    // token while it's still connected ("already connected"), so without
    // this the accepted call showed its UI but you stayed in the OLD room.
    endAllCalls()
    acceptCall(c.inviteId)
    navigate(`/video/invite`, { state: { roomName: c.roomName, inviteId: c.inviteId } })
  }

  const handleDecline = (c: IncomingCall) => {
    declineCall(c.inviteId).catch(() => { /* silent */ })
    removeIncoming(c.inviteId)
  }

  const handleRejectAll = () => {
    for (const c of incoming) declineCall(c.inviteId).catch(() => { /* silent */ })
    clearAllIncoming()
  }

  const primaryLeft = secondsLeftFor(primary)

  // A heads-up card at the top of the screen — NOT a full-screen modal.
  // The old version dimmed and blocked the whole app while ringing; now
  // only this card takes clicks and everything else keeps working.
  // (Top-centre, because the top-right corner already holds toasts, game
  // invites and room requests.)
  return (
    <div
      className="fixed top-3 left-1/2 -translate-x-1/2 z-[10000] w-[calc(100vw-1.5rem)] sm:w-[400px]"
      role="alertdialog"
      aria-modal="false"
      aria-label={`Incoming call from ${primary.callerName}`}
    >
      <div
        className="cv-pop bg-[var(--color-surface-1)] border border-[var(--color-line-strong)]
                   rounded-2xl shadow-2xl flex flex-col max-h-[70vh] overflow-hidden"
      >
        {/* Primary call — one compact row */}
        <div className="px-3 py-3 flex items-center gap-3">
          <div className="relative shrink-0">
            <span className="absolute inset-0 rounded-full bg-[var(--color-success)]/40 animate-ping" aria-hidden="true" />
            <Avatar name={primary.callerName} size="md" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-[var(--color-fg)] truncate">
              {primary.callerName}
              {others.length > 0 && (
                <span className="ml-1.5 align-middle text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-[var(--color-surface-2)] text-[var(--color-fg-mute)]">
                  1 of {incoming.length}
                </span>
              )}
            </p>
            <p className="text-[11px] text-[var(--color-fg-mute)] truncate">
              Incoming call · {primaryLeft}s
              {primary.message && <span className="italic text-[var(--color-fg-dim)]"> · "{primary.message}"</span>}
            </p>
          </div>
          <button
            onClick={() => handleDecline(primary)}
            className="w-10 h-10 shrink-0 rounded-full bg-[var(--color-danger)] hover:bg-[var(--color-danger-hover)] text-white inline-flex items-center justify-center active:scale-95 transition-transform"
            aria-label="Decline"
            title="Decline"
          >
            <PhoneOff size={16} />
          </button>
          <button
            onClick={() => handleAccept(primary)}
            className="w-10 h-10 shrink-0 rounded-full bg-[var(--color-success)] hover:bg-[var(--color-success-hover)] text-white inline-flex items-center justify-center active:scale-95 transition-transform"
            aria-label="Accept"
            title="Accept"
          >
            <Phone size={16} />
          </button>
        </div>

        {/* Ring time left */}
        <div className="h-0.5 bg-[var(--color-surface-2)]">
          <div
            className="h-full bg-[var(--color-success)] transition-[width] duration-500 ease-linear"
            style={{ width: `${(primaryLeft / INVITE_TTL_SECS) * 100}%` }}
          />
        </div>

        {/* 2–5 calls at once: one slim strip under the main call. Collapsed
            it shows who else is calling as a row of faces; tap to open the
            full list. A single call looks exactly like before. */}
        {others.length > 0 && (
          <div className="border-t border-[var(--color-line)] flex flex-col min-h-0">
            <div className="shrink-0 pl-3 pr-2 py-1.5 flex items-center gap-2">
              <button
                onClick={() => setOthersExpanded((v) => !v)}
                className="flex-1 min-w-0 flex items-center gap-2 text-left cv-press"
                aria-expanded={othersExpanded}
                aria-label={othersExpanded ? 'Hide other calls' : `Show ${others.length} more calls`}
              >
                <span className="flex -space-x-2 shrink-0" aria-hidden="true">
                  {others.slice(0, 4).map((c) => (
                    <span key={c.inviteId} className="rounded-full ring-2 ring-[var(--color-surface-1)]">
                      <Avatar name={c.callerName} size="xs" />
                    </span>
                  ))}
                </span>
                <span className="text-[12px] text-[var(--color-fg-dim)] truncate">
                  <span className="font-semibold text-[var(--color-fg)]">+{others.length}</span> more calling
                  {!othersExpanded && others[0] && <span className="text-[var(--color-fg-faint)]"> · {others.map((c) => c.callerName).join(', ')}</span>}
                </span>
                <span className="ml-auto shrink-0 text-[var(--color-fg-mute)]">
                  {othersExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </span>
              </button>
              <button
                onClick={handleRejectAll}
                className="shrink-0 h-7 px-2.5 rounded-full text-[11px] font-semibold
                           bg-[var(--color-danger-soft)] text-[var(--color-danger-fg)]
                           hover:bg-[var(--color-danger)] hover:text-white transition-colors"
                title="Decline every call"
              >
                Reject all
              </button>
            </div>

            {othersExpanded && (
              <>
                <div className="px-3 pb-1 text-[10px] text-[var(--color-fg-faint)] inline-flex items-center gap-1">
                  <Users size={10} /> Answering one call declines the others.
                </div>
                <ul className="flex-1 overflow-y-auto px-2 pb-2 space-y-1">
                  {others.map((c) => {
                    const left = secondsLeftFor(c)
                    return (
                      <li
                        key={c.inviteId}
                        className="rounded-lg bg-[var(--color-surface-2)] overflow-hidden"
                      >
                        <div className="flex items-center gap-2 px-2 py-1.5">
                          <Avatar name={c.callerName} size="sm" />
                          <span className="flex-1 min-w-0">
                            <span className="block text-[13px] font-medium text-[var(--color-fg)] truncate">
                              {c.callerName}
                            </span>
                            <span className="block text-[10px] text-[var(--color-fg-mute)] truncate">
                              {left}s left{c.message && <span className="italic"> · "{c.message}"</span>}
                            </span>
                          </span>
                          <button
                            onClick={() => handleDecline(c)}
                            className="w-8 h-8 shrink-0 rounded-full bg-[var(--color-danger)] hover:bg-[var(--color-danger-hover)] text-white inline-flex items-center justify-center active:scale-95 transition-transform"
                            aria-label={`Decline ${c.callerName}`}
                            title="Decline"
                          >
                            <PhoneOff size={13} />
                          </button>
                          <button
                            onClick={() => handleAccept(c)}
                            className="w-8 h-8 shrink-0 rounded-full bg-[var(--color-success)] hover:bg-[var(--color-success-hover)] text-white inline-flex items-center justify-center active:scale-95 transition-transform"
                            aria-label={`Accept ${c.callerName}`}
                            title="Accept (declines the others)"
                          >
                            <Phone size={13} />
                          </button>
                        </div>
                        <div className="h-0.5 bg-[var(--color-surface-1)]">
                          <div className="h-full bg-[var(--color-success)]/70 transition-[width] duration-500 ease-linear" style={{ width: `${(left / INVITE_TTL_SECS) * 100}%` }} />
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
