import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Lock, Clock, XCircle, UserPlus, Check, X } from 'lucide-react'
import { roomsApi } from '../../api'
import { useToastStore } from '../../stores/toastStore'

// ============================================================
//  Owner approval for user-created rooms — chat-page pieces.
//    useRoomAccess(slug)  → caller's status for the room
//    <RoomAccessGate>     → shown instead of the chat when locked
//    <RoomRequestsButton> → owner's pending-requests panel
// ============================================================

export type RoomAccessStatus = 'open' | 'owner' | 'approved' | 'pending' | 'declined' | 'none'

export function useRoomAccess(slug?: string) {
  const [status, setStatus] = useState<RoomAccessStatus | null>(null)
  const [name, setName] = useState('')

  const refresh = useCallback(() => {
    if (!slug) { setStatus(null); return }
    roomsApi.access(slug)
      .then((r) => { setStatus(r.data.data.status); setName(r.data.data.displayName ?? '') })
      // Unknown / closed room — let the page show its normal "not found".
      .catch(() => setStatus('open'))
  }, [slug])

  useEffect(() => { setStatus(null); refresh() }, [refresh])

  // Owner decided (approve → re-check, which flips the page to the chat).
  useEffect(() => {
    const onDecision = (e: Event) => {
      const d = (e as CustomEvent<{ roomSlug: string }>).detail
      if (d?.roomSlug === slug) refresh()
    }
    const onDenied = (e: Event) => {
      const d = (e as CustomEvent<{ roomSlug: string }>).detail
      if (d?.roomSlug === slug) refresh()
    }
    window.addEventListener('chatverse:room-join-decision', onDecision as EventListener)
    window.addEventListener('chatverse:room-access-denied', onDenied as EventListener)
    return () => {
      window.removeEventListener('chatverse:room-join-decision', onDecision as EventListener)
      window.removeEventListener('chatverse:room-access-denied', onDenied as EventListener)
    }
  }, [slug, refresh])

  const canEnter = status === null ? null : ['open', 'owner', 'approved'].includes(status)
  return { status, name, canEnter, refresh, setStatus }
}

export function RoomAccessGate({ slug, name, status, onStatus }: {
  slug: string; name: string; status: RoomAccessStatus; onStatus: (s: RoomAccessStatus) => void
}) {
  const navigate = useNavigate()
  const { showToast } = useToastStore()
  const [busy, setBusy] = useState(false)

  const request = async () => {
    if (busy) return
    setBusy(true)
    try {
      const r = await roomsApi.requestEntry(slug)
      onStatus(r.data.data.status)
    } catch (err: any) {
      showToast({ type: 'error', title: 'Could not send the request', message: err?.response?.data?.error ?? 'Try again.', duration: 4000 })
    } finally { setBusy(false) }
  }

  return (
    <div className="h-full flex items-center justify-center px-6">
      <div className="text-center max-w-sm">
        {status === 'pending' ? <Clock size={22} className="mx-auto mb-3 text-[var(--color-accent-fg)]" />
          : status === 'declined' ? <XCircle size={22} className="mx-auto mb-3 text-[var(--color-danger)]" />
          : <Lock size={22} className="mx-auto mb-3 text-[var(--color-fg-dim)]" />}
        <p className="text-sm font-medium text-[var(--color-fg)] mb-1">{name || 'Private room'}</p>
        <p className="text-xs text-[var(--color-fg-faint)] mb-4">
          {status === 'pending'
            ? "Request sent — waiting for the owner's approval. You'll get in as soon as they approve."
            : status === 'declined'
              ? 'The owner declined your last request.'
              : "This room's owner approves everyone who enters."}
        </p>
        {status !== 'pending' && (
          <button
            onClick={request}
            disabled={busy}
            className="h-9 px-4 rounded-md bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-white text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            <UserPlus size={14} /> {status === 'declined' ? 'Ask again' : 'Request to join'}
          </button>
        )}
        <div>
          <button onClick={() => navigate('/chat')} className="mt-4 text-xs text-[var(--color-fg-mute)] hover:text-[var(--color-fg-dim)]">
            ← Back to rooms
          </button>
        </div>
      </div>
    </div>
  )
}

interface PendingRequest { userId: string; username: string; requestedAt: string }

export function RoomRequestsButton({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<PendingRequest[]>([])
  const { showToast } = useToastStore()

  const load = useCallback(() => {
    roomsApi.requests(slug).then((r) => setItems(r.data.data ?? [])).catch(() => setItems([]))
  }, [slug])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    const onReq = (e: Event) => {
      const d = (e as CustomEvent<{ roomSlug: string }>).detail
      if (d?.roomSlug === slug) load()
    }
    window.addEventListener('chatverse:room-join-request', onReq as EventListener)
    return () => window.removeEventListener('chatverse:room-join-request', onReq as EventListener)
  }, [slug, load])

  const decide = async (userId: string, approve: boolean) => {
    try {
      if (approve) await roomsApi.approve(slug, userId)
      else await roomsApi.decline(slug, userId)
    } catch (err: any) {
      if (err?.response?.status !== 404)
        showToast({ type: 'error', title: 'Could not update the request', message: 'Try again.', duration: 3000 })
    }
    load()
  }

  return (
    <div className="relative">
      <button
        onClick={() => { setOpen((o) => !o); load() }}
        className="hidden sm:inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium bg-[var(--color-surface-2)] hover:bg-[var(--color-accent-soft)] text-[var(--color-fg-dim)] hover:text-[var(--color-accent-fg)] border border-[var(--color-line)] transition-colors"
        title="People waiting to enter"
      >
        <UserPlus size={12} /> Requests{items.length > 0 ? ` · ${items.length}` : ''}
      </button>
      {open && (
        <div className="absolute right-0 mt-1 z-30 w-72 rounded-md border border-[var(--color-line)] bg-[var(--color-surface-1)] shadow-xl p-2">
          {items.length === 0 ? (
            <p className="text-xs text-[var(--color-fg-faint)] text-center py-4">No one is waiting.</p>
          ) : items.map((r) => (
            <div key={r.userId} className="flex items-center gap-2 px-2 py-1.5">
              <span className="flex-1 text-sm truncate">{r.username}</span>
              <button onClick={() => decide(r.userId, true)} aria-label={`Approve ${r.username}`}
                className="h-7 px-2 rounded bg-[var(--color-accent)] text-white text-xs inline-flex items-center gap-1"><Check size={12} />Approve</button>
              <button onClick={() => decide(r.userId, false)} aria-label={`Decline ${r.username}`}
                className="h-7 px-2 rounded bg-[var(--color-surface-2)] text-[var(--color-fg-dim)] text-xs inline-flex items-center gap-1"><X size={12} />Decline</button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
