import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Gamepad2 } from 'lucide-react'
import { gamesApi } from '../../api'
import { leaveGameRoomFromAnywhere } from '../../hooks/useGameHub'
import { useActiveGameStore } from '../../stores/activeGameStore'
import { useToastStore } from '../../stores/toastStore'

// ============================================================
//  ActiveGamePill — shown on every page except the game itself
//  while you still hold a seat in a game room. Mirrors the floating
//  mini-call: leaving the page doesn't end the game, so the user
//  gets a visible way back (or out). Opponents were otherwise left
//  waiting on someone who had wandered off to another page.
// ============================================================

const KIND_LABEL = { quiz: 'Quiz', chess: 'Chess', ludo: 'Ludo' } as const

export default function ActiveGamePill() {
  const entry = useActiveGameStore((s) => s.entry)
  const clear = useActiveGameStore((s) => s.clear)
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { showToast } = useToastStore()
  const [busy, setBusy] = useState(false)

  const onGamePage = !!entry && pathname === entry.path
  const slug = entry?.slug

  // The game hub isn't connected off-page, so we'd miss RoomClosed /
  // idle-close. Check the room still exists while the pill is up.
  useEffect(() => {
    if (!slug || onGamePage) return
    let cancelled = false
    const check = () => {
      gamesApi.snapshot(slug)
        .then((r) => {
          const room = r.data?.data?.room
          if (!cancelled && (!room || room.status === 'Ended')) clear(slug)
        })
        .catch((err) => {
          const status = err?.response?.status
          if (!cancelled && (status === 404 || status === 410)) clear(slug)
        })
    }
    check()
    const t = window.setInterval(check, 30_000)
    return () => { cancelled = true; window.clearInterval(t) }
  }, [slug, onGamePage, clear])

  if (!entry || onGamePage) return null

  const handleLeave = async () => {
    if (busy) return
    if (!window.confirm('Leave this game? If you are the host, the room closes for everyone.')) return
    setBusy(true)
    try {
      await leaveGameRoomFromAnywhere(entry.slug)
      showToast({ type: 'info', title: 'Left the game', message: 'Your seat is free now.', duration: 3000 })
    } catch {
      showToast({ type: 'error', title: 'Could not leave', message: 'Open the game and use Leave.', duration: 4000 })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      role="status"
      className="fixed bottom-20 left-3 sm:bottom-5 sm:left-5 z-[90] flex items-center gap-2 rounded-full border border-[var(--color-line)] bg-[var(--color-surface,var(--color-bg))] shadow-xl pl-3 pr-1.5 py-1.5 text-xs"
    >
      <Gamepad2 size={14} className="text-[var(--color-accent,currentColor)]" />
      <span className="text-[var(--color-fg)] whitespace-nowrap">
        {KIND_LABEL[entry.kind]} in progress
      </span>
      <button
        onClick={() => navigate(entry.path)}
        className="h-7 px-3 rounded-full bg-[var(--color-accent,#6366f1)] text-white font-medium cv-press"
      >
        Return
      </button>
      <button
        onClick={handleLeave}
        disabled={busy}
        className="h-7 px-3 rounded-full text-[var(--color-fg-dim)] hover:text-[var(--color-fg)] disabled:opacity-50 cv-press"
      >
        {busy ? 'Leaving…' : 'Leave'}
      </button>
    </div>
  )
}
