import { useCallback, useEffect, useState } from 'react'
import { UserPlus, UserCheck, Clock, Check, X } from 'lucide-react'
import { connectionsApi } from '../../api'
import { useToastStore } from '../../stores/toastStore'
import { useConnectionsStore, type ConnectionStatus } from '../../stores/connectionsStore'

// ============================================================
//  ConnectButton — Connect / Requested / Accept·Decline / Connected
//  for one person. Used in the DM header, the direct-call page and
//  the random 1-on-1 call ("source = random" keeps the partner
//  anonymous to you until they accept).
// ============================================================

export default function ConnectButton({
  userId, source = 'direct', tone = 'default', onStatus,
}: {
  userId: string
  source?: 'direct' | 'random'
  /** 'dark' for use on top of video. */
  tone?: 'default' | 'dark'
  onStatus?: (s: ConnectionStatus, canCall: boolean) => void
}) {
  const { showToast } = useToastStore()
  const [status, setStatus] = useState<ConnectionStatus | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const r = await connectionsApi.status(userId)
      const d = r.data?.data
      if (d) { setStatus(d.status); onStatus?.(d.status, !!d.canCall) }
    } catch { setStatus('none') }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  useEffect(() => { refresh() }, [refresh])
  // Live: the other side accepted / declined / removed.
  useEffect(() => {
    const on = (e: Event) => {
      const id = (e as CustomEvent<{ userId?: string }>).detail?.userId
      if (!id || id === userId) refresh()
    }
    window.addEventListener('chatverse:connections-changed', on)
    return () => window.removeEventListener('chatverse:connections-changed', on)
  }, [userId, refresh])
  // A request that arrives while this button is on screen.
  const incomingHere = useConnectionsStore((s) => s.incoming.some((x) => x.userId === userId))
  useEffect(() => { if (incomingHere && status === 'none') refresh() }, [incomingHere, status, refresh])

  const run = async (fn: () => Promise<any>, next?: ConnectionStatus, toast?: string) => {
    if (busy) return
    setBusy(true)
    try {
      const r = await fn()
      const s: ConnectionStatus = r?.data?.data?.status ?? next ?? 'none'
      setStatus(s)
      onStatus?.(s, s === 'connected')
      useConnectionsStore.getState().load()
      if (toast) showToast({ type: 'success', title: toast, message: s === 'connected' ? 'You can call each other now.' : s === 'outgoing' ? 'They’ll get a notification.' : '', duration: 3000 })
    } catch (err: any) {
      showToast({ type: 'error', title: 'Couldn’t update', message: err?.response?.data?.error ?? err?.message ?? 'Try again.', duration: 4000 })
    } finally { setBusy(false) }
  }

  if (status === null) return null

  const base = 'inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium transition-colors disabled:opacity-60 cv-press'
  const ghost = tone === 'dark'
    ? 'bg-white/10 hover:bg-white/20 text-white'
    : 'bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-3,var(--color-surface-2))] text-[var(--color-fg)] border border-[var(--color-line)]'
  const primary = 'bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-white'

  if (status === 'connected') {
    return (
      <span className={`${base} ${ghost} cursor-default`} title="You're connected — you can call each other">
        <UserCheck size={13} className="text-emerald-400" /> Connected
      </span>
    )
  }
  if (status === 'outgoing') {
    return (
      <button
        className={`${base} ${ghost}`}
        disabled={busy}
        onClick={() => run(() => connectionsApi.remove(userId), 'none', 'Request withdrawn')}
        title="Withdraw your request"
      >
        <Clock size={13} /> Requested
      </button>
    )
  }
  if (status === 'incoming') {
    return (
      <span className="inline-flex items-center gap-1.5">
        <button className={`${base} ${primary}`} disabled={busy}
          onClick={() => run(() => connectionsApi.accept(userId), 'connected', 'Connected')}>
          <Check size={13} /> Accept
        </button>
        <button className={`${base} ${ghost}`} disabled={busy} aria-label="Decline connection request"
          onClick={() => run(() => connectionsApi.decline(userId), 'none')}>
          <X size={13} />
        </button>
      </span>
    )
  }
  return (
    <button
      className={`${base} ${primary}`}
      disabled={busy}
      onClick={() => run(() => connectionsApi.request(userId, source), 'outgoing', 'Request sent')}
      title="Connect so you can call each other"
    >
      <UserPlus size={13} /> Connect
    </button>
  )
}
