import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Clock, XCircle } from 'lucide-react'
import { roomsApi } from '../../api'
import { useChatStore } from '../../stores/chatStore'
import Loader from '../../components/ui/Loader'
import { clearPostLoginPath } from '../../lib/postLoginRedirect'

// ============================================================
//  /rooms/join/:token — the page a shared room invite link opens.
//
//  User-created rooms need the creator's approval: opening the link files
//  an entry request and this page waits ("Request sent — waiting for the
//  owner"). The moment the owner approves, the user is taken into the
//  room; a decline is shown here. The owner (or an already-approved
//  member) goes straight in.
// ============================================================

interface RoomInfo { slug: string; displayName: string; description?: string; category?: string; iconEmoji?: string }

function addToSidebar(d: RoomInfo) {
  const { rooms, setRooms } = useChatStore.getState()
  if (rooms.some((r) => r.slug === d.slug)) return
  setRooms([{
    slug: d.slug, displayName: d.displayName, description: d.description ?? '',
    category: d.category ?? 'public', iconEmoji: d.iconEmoji ?? '💬',
    activeNow: 0, totalMessages: 0, isPrivate: true,
  }, ...rooms])
}

export default function JoinRoomPage() {
  const { token = '' } = useParams<{ token: string }>()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const [room, setRoom] = useState<RoomInfo | null>(null)
  const [status, setStatus] = useState<'loading' | 'pending' | 'declined'>('loading')
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return   // StrictMode double-run guard
    started.current = true
    clearPostLoginPath()          // reached the remembered destination
    roomsApi.joinByInvite(token)
      .then((res) => {
        const d = res.data.data as RoomInfo & { status?: string }
        setRoom(d)
        if (d.status === 'pending' || d.status === 'declined') {
          setStatus(d.status)
          return
        }
        addToSidebar(d)
        navigate(`/chat/${d.slug}`, { replace: true })
      })
      .catch((err) => setError(err?.response?.data?.error ?? 'This invite is invalid or has expired.'))
  }, [token, navigate])

  // Owner decided while we wait.
  useEffect(() => {
    const onDecision = (e: Event) => {
      const d = (e as CustomEvent<{ roomSlug: string; approved: boolean }>).detail
      if (!room || d?.roomSlug !== room.slug) return
      if (d.approved) {
        addToSidebar(room)
        navigate(`/chat/${room.slug}`, { replace: true })
      } else {
        setStatus('declined')
      }
    }
    window.addEventListener('chatverse:room-join-decision', onDecision as EventListener)
    return () => window.removeEventListener('chatverse:room-join-decision', onDecision as EventListener)
  }, [room, navigate])

  return (
    <div className="h-full flex items-center justify-center px-6">
      {error ? (
        <div className="text-center max-w-sm">
          <p className="text-sm font-medium text-[var(--color-fg)] mb-1">Couldn't join the room</p>
          <p className="text-xs text-[var(--color-fg-faint)] mb-4">{error}</p>
          <button onClick={() => navigate('/chat', { replace: true })} className="text-xs text-[var(--color-accent-fg)] hover:text-[var(--color-fg)]">
            Go to rooms
          </button>
        </div>
      ) : status === 'pending' ? (
        <div className="text-center max-w-sm">
          <Clock size={22} className="mx-auto mb-3 text-[var(--color-accent-fg)]" />
          <p className="text-sm font-medium text-[var(--color-fg)] mb-1">
            {room?.iconEmoji} {room?.displayName}
          </p>
          <p className="text-xs text-[var(--color-fg-faint)] mb-4">
            Request sent — waiting for the owner's approval. You'll be taken in as soon as they approve.
          </p>
          <button onClick={() => navigate('/chat')} className="text-xs text-[var(--color-accent-fg)] hover:text-[var(--color-fg)]">
            Browse other rooms meanwhile
          </button>
        </div>
      ) : status === 'declined' ? (
        <div className="text-center max-w-sm">
          <XCircle size={22} className="mx-auto mb-3 text-[var(--color-danger)]" />
          <p className="text-sm font-medium text-[var(--color-fg)] mb-1">The owner declined your request</p>
          <p className="text-xs text-[var(--color-fg-faint)] mb-4">You can't enter {room?.displayName ?? 'this room'} right now.</p>
          <button onClick={() => navigate('/chat', { replace: true })} className="text-xs text-[var(--color-accent-fg)] hover:text-[var(--color-fg)]">
            Go to rooms
          </button>
        </div>
      ) : (
        <Loader text="Joining room…" />
      )}
    </div>
  )
}
