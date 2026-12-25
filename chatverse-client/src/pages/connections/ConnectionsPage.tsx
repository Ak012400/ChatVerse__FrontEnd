import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Users, UserPlus, Send, MessageCircle, Phone, UserMinus, Check, X, Shuffle, Shield } from 'lucide-react'

import Card from '../../components/ui/Card'
import Avatar from '../../components/ui/Avatar'
import Button from '../../components/ui/Button'
import { connectionsApi } from '../../api'
import { useToastStore } from '../../stores/toastStore'
import { useConnectionsStore } from '../../stores/connectionsStore'

// ============================================================
//  /connections — people you're connected with, requests you got,
//  requests you sent, and who may ring you with a direct call.
//  Random 1-on-1 and group calls never need a connection.
// ============================================================

type Tab = 'connections' | 'requests' | 'sent'

export default function ConnectionsPage() {
  const navigate = useNavigate()
  const { showToast } = useToastStore()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'connections'
  const setTab = (t: Tab) => setParams(t === 'connections' ? {} : { tab: t }, { replace: true })

  const { connections, incoming, outgoing, loaded, load } = useConnectionsStore()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [callsFrom, setCallsFrom] = useState<'connections' | 'everyone' | null>(null)

  useEffect(() => {
    load()
    connectionsApi.getSettings().then((r) => setCallsFrom(r.data?.data?.callsFrom ?? 'connections')).catch(() => setCallsFrom('connections'))
  }, [load])

  const act = async (userId: string, fn: () => Promise<any>, ok?: string) => {
    if (busyId) return
    setBusyId(userId)
    try {
      await fn()
      await load()
      if (ok) showToast({ type: 'success', title: ok, message: '', duration: 2500 })
    } catch (err: any) {
      showToast({ type: 'error', title: 'Couldn’t update', message: err?.response?.data?.error ?? 'Try again.', duration: 3500 })
    } finally { setBusyId(null) }
  }

  const saveCallsFrom = async (v: 'connections' | 'everyone') => {
    const prev = callsFrom
    setCallsFrom(v)
    try { await connectionsApi.setCallsFrom(v) }
    catch { setCallsFrom(prev); showToast({ type: 'error', title: 'Couldn’t save', message: 'Try again.', duration: 3000 }) }
  }

  const tabs: { key: Tab; label: string; icon: typeof Users; count: number }[] = [
    { key: 'connections', label: 'Connections', icon: Users, count: connections.length },
    { key: 'requests', label: 'Requests', icon: UserPlus, count: incoming.length },
    { key: 'sent', label: 'Sent', icon: Send, count: outgoing.length },
  ]

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-8 py-6 sm:py-10">
      <div className="max-w-2xl mx-auto cv-fade-up flex flex-col gap-5">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 text-white"
            style={{ background: 'linear-gradient(135deg, var(--color-accent) 0%, #22c55e 100%)' }}>
            <Users size={20} />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-semibold leading-tight">Connections</h1>
            <p className="text-sm text-[var(--color-fg-dim)] mt-1">
              Connect with people to call them directly. Random 1-on-1 and group calls stay open to everyone.
            </p>
          </div>
        </div>

        <div role="tablist" className="grid grid-cols-3 gap-1 p-1 bg-[var(--color-surface-2)] rounded-lg border border-[var(--color-line)]">
          {tabs.map((t) => {
            const Icon = t.icon
            const active = tab === t.key
            return (
              <button
                key={t.key}
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.key)}
                className={`cv-press h-9 inline-flex items-center justify-center gap-1.5 rounded-md text-sm font-medium transition-colors
                  ${active ? 'bg-[var(--color-surface-1)] text-[var(--color-fg)] shadow-sm' : 'text-[var(--color-fg-dim)] hover:text-[var(--color-fg)]'}`}
              >
                <Icon size={14} className="hidden sm:inline" />
                <span>{t.label}</span>
                {t.count > 0 && (
                  <span className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-semibold inline-flex items-center justify-center
                    ${t.key === 'requests' ? 'bg-rose-500 text-white' : 'bg-[var(--color-surface-2)] text-[var(--color-fg-mute)]'}`}>
                    {t.count}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {!loaded ? (
          <div className="flex flex-col gap-2">{[0, 1, 2].map((i) => <div key={i} className="cv-skeleton h-16" />)}</div>
        ) : tab === 'connections' ? (
          connections.length === 0 ? (
            <Empty
              icon={<Users size={24} />}
              title="No connections yet"
              text="Send a request from someone’s DM or the direct-call page — or meet someone new in a random call and tap Connect."
              action={<Button size="sm" variant="primary" leftIcon={<Shuffle size={13} />} onClick={() => navigate('/video/random')}>Try a random call</Button>}
            />
          ) : (
            <div className="flex flex-col gap-2">
              {connections.map((c) => (
                <Card key={c.userId} padding="sm" className="flex items-center gap-3">
                  <Avatar name={c.username} size="md" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{c.username}</p>
                    <p className="text-[11px] text-[var(--color-fg-faint)]">Connected {new Date(c.since).toLocaleDateString()}</p>
                  </div>
                  <IconAction label={`Message ${c.username}`} onClick={() => navigate(`/dms/${c.userId}`)}><MessageCircle size={15} /></IconAction>
                  <IconAction label={`Call ${c.username}`} onClick={() => navigate('/video/invite', { state: { callUser: { userId: c.userId, username: c.username } } })}><Phone size={15} /></IconAction>
                  <IconAction label={`Remove ${c.username}`} danger disabled={busyId === c.userId}
                    onClick={() => { if (window.confirm(`Remove ${c.username} from your connections? You won’t be able to call each other directly.`)) act(c.userId, () => connectionsApi.remove(c.userId), 'Removed') }}>
                    <UserMinus size={15} />
                  </IconAction>
                </Card>
              ))}
            </div>
          )
        ) : tab === 'requests' ? (
          incoming.length === 0 ? (
            <Empty icon={<UserPlus size={24} />} title="No requests" text="When someone wants to connect, it shows up here." />
          ) : (
            <div className="flex flex-col gap-2">
              {incoming.map((r) => (
                <Card key={r.userId} padding="sm" className="flex items-center gap-3">
                  <Avatar name={r.username ?? '?'} size="md" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{r.username}</p>
                    <p className="text-[11px] text-[var(--color-fg-faint)]">
                      {r.source === 'random' ? 'From your random call · ' : ''}{new Date(r.requestedAt).toLocaleString()}
                    </p>
                  </div>
                  <Button size="sm" variant="primary" leftIcon={<Check size={13} />} disabled={busyId === r.userId}
                    onClick={() => act(r.userId, () => connectionsApi.accept(r.userId), `Connected with ${r.username}`)}>
                    Accept
                  </Button>
                  <Button size="sm" variant="secondary" disabled={busyId === r.userId} aria-label={`Decline ${r.username}`}
                    onClick={() => act(r.userId, () => connectionsApi.decline(r.userId))}>
                    <X size={13} />
                  </Button>
                </Card>
              ))}
            </div>
          )
        ) : (
          outgoing.length === 0 ? (
            <Empty icon={<Send size={24} />} title="Nothing pending" text="Requests you send wait here until the other person answers." />
          ) : (
            <div className="flex flex-col gap-2">
              {outgoing.map((r) => (
                <Card key={r.userId} padding="sm" className="flex items-center gap-3">
                  <Avatar name={r.username ?? '?'} size="md" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{r.username ?? 'Someone from a random call'}</p>
                    <p className="text-[11px] text-[var(--color-fg-faint)]">Waiting for them · {new Date(r.requestedAt).toLocaleString()}</p>
                  </div>
                  <Button size="sm" variant="ghost" disabled={busyId === r.userId}
                    onClick={() => act(r.userId, () => connectionsApi.remove(r.userId), 'Request withdrawn')}>
                    Withdraw
                  </Button>
                </Card>
              ))}
            </div>
          )
        )}

        <Card padding="md" className="flex flex-col gap-3">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Shield size={15} className="text-[var(--color-accent-fg)]" /> Who can call me directly?
          </div>
          <div className="grid sm:grid-cols-2 gap-2" role="radiogroup" aria-label="Who can call me directly">
            {([
              { v: 'connections', title: 'Only my connections', text: 'Recommended — strangers can’t ring you.' },
              { v: 'everyone', title: 'Everyone', text: 'Any registered user can ring you.' },
            ] as const).map((o) => {
              const on = callsFrom === o.v
              return (
                <button
                  key={o.v}
                  role="radio"
                  aria-checked={on}
                  disabled={callsFrom === null}
                  onClick={() => saveCallsFrom(o.v)}
                  className={`text-left rounded-lg border p-3 transition-colors cv-press
                    ${on ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)]' : 'border-[var(--color-line)] bg-[var(--color-surface-2)] hover:border-[var(--color-line-strong)]'}`}
                >
                  <div className="text-sm font-medium">{o.title}</div>
                  <div className="text-[11px] text-[var(--color-fg-faint)] mt-0.5">{o.text}</div>
                </button>
              )
            })}
          </div>
          <p className="text-[11px] text-[var(--color-fg-faint)]">Random 1-on-1 and group calls aren’t affected — anyone can match there.</p>
        </Card>
      </div>
    </div>
  )
}

function Empty({ icon, title, text, action }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="text-center py-12 flex flex-col items-center gap-2">
      <div className="text-[var(--color-fg-faint)]">{icon}</div>
      <div className="text-sm font-medium text-[var(--color-fg-dim)]">{title}</div>
      <div className="text-xs text-[var(--color-fg-faint)] max-w-sm">{text}</div>
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

function IconAction({ label, onClick, children, danger, disabled }: {
  label: string; onClick: () => void; children: React.ReactNode; danger?: boolean; disabled?: boolean
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`w-9 h-9 shrink-0 rounded-md inline-flex items-center justify-center border border-[var(--color-line)] transition-colors cv-press disabled:opacity-50
        ${danger ? 'text-[var(--color-fg-dim)] hover:text-white hover:bg-[var(--color-danger)]' : 'text-[var(--color-fg-dim)] hover:text-[var(--color-fg)] hover:bg-[var(--color-surface-2)]'}`}
    >
      {children}
    </button>
  )
}
