import { useEffect, useState } from 'react'
import { UserPlus, Check, X } from 'lucide-react'
import { roomsApi } from '../../api'
import { useToastStore } from '../../stores/toastStore'

// ============================================================
//  RoomJoinRequestListener — mounted app-wide (AppLayout).
//  When someone asks to enter one of MY rooms, show a banner with
//  Approve / Decline wherever I am in the app. Several requests queue up.
// ============================================================

interface JoinRequest { roomSlug: string; roomName: string; userId: string; username: string }

export default function RoomJoinRequestListener() {
  const [queue, setQueue] = useState<JoinRequest[]>([])
  const [busy, setBusy] = useState(false)
  const { showToast } = useToastStore()

  useEffect(() => {
    const onReq = (e: Event) => {
      const r = (e as CustomEvent<JoinRequest>).detail
      if (!r?.roomSlug || !r.userId) return
      setQueue((q) => q.some((x) => x.roomSlug === r.roomSlug && x.userId === r.userId) ? q : [...q, r])
    }
    window.addEventListener('chatverse:room-join-request', onReq as EventListener)
    return () => window.removeEventListener('chatverse:room-join-request', onReq as EventListener)
  }, [])

  const current = queue[0]
  if (!current) return null

  const decide = async (approve: boolean) => {
    if (busy) return
    setBusy(true)
    try {
      if (approve) await roomsApi.approve(current.roomSlug, current.userId)
      else await roomsApi.decline(current.roomSlug, current.userId)
      showToast({
        type: approve ? 'success' : 'info',
        title: approve ? 'Approved' : 'Declined',
        message: `${current.username} ${approve ? 'can now enter' : 'was not let into'} ${current.roomName}.`,
        duration: 3000,
      })
    } catch (err: any) {
      // Already decided elsewhere (another tab / the Requests panel) → just drop it.
      if (err?.response?.status !== 404) {
        showToast({ type: 'error', title: 'Could not update the request', message: 'Try again from the room.', duration: 4000 })
        setBusy(false)
        return
      }
    }
    setQueue((q) => q.slice(1))
    setBusy(false)
  }

  return (
    <div className="fixed top-4 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] bg-[var(--color-surface-1)] border border-[var(--color-accent-fg)] rounded-md shadow-xl overflow-hidden" role="dialog" aria-label="Room entry request">
      <div className="px-4 py-2 bg-[var(--color-accent-soft)] flex items-center gap-2">
        <UserPlus size={12} className="text-[var(--color-accent-fg)]" />
        <span className="text-[10px] uppercase tracking-wide font-medium">Entry request{queue.length > 1 ? ` · ${queue.length}` : ''}</span>
      </div>
      <div className="px-4 py-3">
        <p className="text-sm">
          <strong>{current.username}</strong> wants to join{' '}
          <span className="text-[var(--color-accent-fg)]">{current.roomName}</span>.
        </p>
        <div className="flex items-center gap-2 mt-3">
          <button
            onClick={() => decide(true)}
            disabled={busy}
            className="flex-1 h-9 rounded-md bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
          >
            <Check size={13} /> Approve
          </button>
          <button
            onClick={() => decide(false)}
            disabled={busy}
            className="h-9 px-3 rounded-md bg-[var(--color-surface-2)] hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger-fg)] text-[var(--color-fg-dim)] text-xs inline-flex items-center gap-1 disabled:opacity-60"
          >
            <X size={12} /> Decline
          </button>
        </div>
      </div>
    </div>
  )
}
