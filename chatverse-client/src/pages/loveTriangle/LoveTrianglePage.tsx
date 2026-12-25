import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Users, BookOpen, Send, Eye, EyeOff, Trophy, Heart, Vote, Theater, Lock, ChevronRight,
} from 'lucide-react'

import Button from '../../components/ui/Button'
import Card from '../../components/ui/Card'
import Loader from '../../components/ui/Loader'
import TriangleDiagram, { type EdgeSpec } from '../../components/loveTriangle/TriangleDiagram'
import { useToastStore } from '../../stores/toastStore'
import { useLoveTriangleStore } from '../../stores/loveTriangleStore'
import { useLoveTriangleHub } from '../../hooks/useLoveTriangleHub'
import type {
  MyTriangle, PublicTriangle, PairKey, PairMessage, PublicExcerpt,
} from '../../types/loveTriangle'

// ============================================================
//  /love-triangle — weekly 3-person drama
//
//  Two top-level views:
//    • Mine — your triangle (lobby/countdown/chat/voting/outcome)
//    • Audience — public triangles + excerpts + voting
//
//  The triangle itself is drawn (TriangleDiagram): members tap one of
//  their two lines to switch chats; the audience reads each pair's
//  shared lines right next to that pair's vote button.
// ============================================================

type TopTab = 'mine' | 'audience'
const MAX_MSG = 1000
const PAIRS: PairKey[] = ['a-b', 'b-c', 'a-c']

export default function LoveTrianglePage() {
  const { showToast } = useToastStore()
  const {
    registration, myTriangle, publicTriangles, excerpts, history,
    setRegistration, setMyTriangle, setPublicTriangles, setExcerpts, setHistory,
    appendPairMessage, applyExcerptToggle,
  } = useLoveTriangleStore()
  const {
    isConnected,
    register, withdraw, getMyStatus,
    sendPairMessage, toggleShareExcerpt,
    getPublicTriangles, getTriangleExcerpts, vote,
    getMyHistory,
  } = useLoveTriangleHub()

  const [tab, setTab] = useState<TopTab>('mine')
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  const loadMine = () => Promise.all([getMyStatus(), getMyHistory()])
    .then(([s, h]) => {
      setRegistration(s.registration)
      setMyTriangle(s.activeTriangle)
      setHistory(h.triangles)
    })

  useEffect(() => {
    if (!isConnected) return
    setLoading(true)
    loadMine().catch(() => {}).finally(() => setLoading(false))
    // Public list too — the lobby shows "N triangles live, watch & vote".
    getPublicTriangles(0).then((r) => setPublicTriangles(r.triangles)).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected])

  // My triangle formed while I'm on the page → load it (used to need a reload).
  useEffect(() => {
    const onFormed = () => { loadMine().catch(() => {}) }
    window.addEventListener('chatverse:triangle-formed', onFormed)
    return () => window.removeEventListener('chatverse:triangle-formed', onFormed)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!isConnected || tab !== 'audience') return
    setLoading(true)
    getPublicTriangles(0)
      .then((r) => setPublicTriangles(r.triangles))
      .catch(() => {})
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, isConnected])

  const handleRegister = async () => {
    if (busy) return
    setBusy(true)
    try {
      const r = await register()
      setRegistration(r)
      showToast({ type: 'success', title: '💕  Signed up', message: 'See you Sunday 10pm IST.', duration: 5000 })
    } catch (err: any) {
      showToast({ type: 'error', title: 'Register failed', message: err?.message ?? 'Try again.', duration: 4000 })
    } finally { setBusy(false) }
  }

  const handleWithdraw = async () => {
    if (busy) return
    setBusy(true)
    try { setRegistration(await withdraw()) }
    catch (err: any) {
      showToast({ type: 'error', title: 'Withdraw failed', message: err?.message ?? 'Try again.', duration: 4000 })
    } finally { setBusy(false) }
  }

  const liveForAudience = publicTriangles.filter((t) => !t.isMember && t.status !== 'completed').length

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-8 py-6 sm:py-10">
      <div className="max-w-3xl mx-auto cv-fade-up">
        <Header />
        <TabStrip tab={tab} setTab={setTab} audienceCount={liveForAudience} />

        <div className="mt-6 cv-tab-slide" key={tab}>
          {tab === 'mine' ? (
            loading && !myTriangle && !registration
              ? <div className="flex justify-center py-12"><Loader /></div>
              : <MineView
                  registration={registration}
                  myTriangle={myTriangle}
                  busy={busy}
                  liveForAudience={liveForAudience}
                  onWatch={() => setTab('audience')}
                  onRegister={handleRegister}
                  onWithdraw={handleWithdraw}
                  sendPairMessage={async (pk, c) => {
                    const m = await sendPairMessage(pk, c)
                    appendPairMessage(pk, m)
                  }}
                  toggleShareExcerpt={async (pk, msgId) => {
                    const m = await toggleShareExcerpt(msgId)
                    applyExcerptToggle(pk, m.id, m.isShared, m.sharedByMe)
                  }}
                />
          ) : (
            <AudienceView
              triangles={publicTriangles}
              excerptsById={excerpts}
              loading={loading}
              onLoadExcerpts={async (id) => {
                try {
                  const r = await getTriangleExcerpts(id)
                  setExcerpts(id, r.excerpts)
                } catch { setExcerpts(id, []) }
              }}
              onVote={async (id, pairKey) => {
                try {
                  const updated = await vote(id, pairKey)
                  setPublicTriangles(useLoveTriangleStore.getState().publicTriangles.map((t) => t.id === id ? updated : t))
                  showToast({ type: 'success', title: '🗳  Vote in', message: `You picked ${pairLabel(pairKey, updated.members)}.`, duration: 4000 })
                } catch (err: any) {
                  showToast({ type: 'error', title: 'Vote failed', message: err?.message ?? 'Try again.', duration: 4000 })
                }
              }}
            />
          )}
        </div>

        {history.length > 0 && tab === 'mine' && (
          <div className="mt-10">
            <HistoryRail items={history} />
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Header ─────────────────────────────────────────────────

function Header() {
  return (
    <div className="cv-aurora rounded-2xl p-5 border border-[var(--color-line)] bg-[var(--color-surface-1)] mb-6">
      <div className="flex items-start gap-3">
        <div
          className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 text-white cv-halo"
          style={{ background: 'linear-gradient(135deg, var(--color-accent) 0%, #ec4899 100%)' }}
        >
          <Users size={20} />
        </div>
        <div className="flex-1 min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold leading-tight cv-text-gradient">Love Triangle</h1>
          <p className="text-sm text-[var(--color-fg-dim)] mt-1">
            Three strangers, three pair-chats, one winning duo. Sundays at 10pm IST. The audience reads shared lines and votes.
          </p>
          <Link
            to="/about#love-triangle"
            className="inline-flex items-center gap-1.5 mt-2 text-xs text-[var(--color-accent-fg)] hover:text-[var(--color-accent)] transition-colors"
          >
            <BookOpen size={12} />
            <span>Read the rules</span>
          </Link>
        </div>
      </div>
    </div>
  )
}

function TabStrip({ tab, setTab, audienceCount }: { tab: TopTab; setTab: (t: TopTab) => void; audienceCount: number }) {
  const items: { key: TopTab; label: string; icon: typeof Users; badge?: number }[] = [
    { key: 'mine',     label: 'My triangle', icon: Heart },
    { key: 'audience', label: 'Watch & vote', icon: Theater, badge: audienceCount },
  ]
  return (
    <div role="tablist" className="grid grid-cols-2 gap-1 p-1 bg-[var(--color-surface-2)] rounded-lg border border-[var(--color-line)]">
      {items.map((it) => {
        const Icon = it.icon
        const active = tab === it.key
        return (
          <button
            key={it.key}
            role="tab"
            aria-selected={active}
            onClick={() => setTab(it.key)}
            className={`cv-press h-9 inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors
              ${active
                ? 'bg-[var(--color-surface-1)] text-[var(--color-fg)] shadow-sm'
                : 'text-[var(--color-fg-dim)] hover:text-[var(--color-fg)]'}`}
          >
            <Icon size={15} />
            <span>{it.label}</span>
            {!!it.badge && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-semibold inline-flex items-center justify-center">
                {it.badge}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

// ─── Mine view ──────────────────────────────────────────────

type MineProps = {
  registration: ReturnType<typeof useLoveTriangleStore.getState>['registration']
  myTriangle:   MyTriangle | null
  busy:         boolean
  liveForAudience: number
  onWatch:      () => void
  onRegister:   () => void
  onWithdraw:   () => void
  sendPairMessage: (pk: PairKey, content: string) => Promise<void>
  toggleShareExcerpt: (pk: PairKey, msgId: string) => Promise<void>
}

function MineView(p: MineProps) {
  if (!p.myTriangle) {
    return <LobbyView {...p} />
  }
  const t = p.myTriangle
  if (t.status === 'completed') return <OutcomeView triangle={t} />
  if (t.status === 'voting') return <VotingPhaseView triangle={t} />
  return <ChatPhaseView triangle={t} send={p.sendPairMessage} toggleShare={p.toggleShareExcerpt} />
}

function LobbyView({ registration, busy, onRegister, onWithdraw, liveForAudience, onWatch }: MineProps) {
  const inQueue = registration?.status === 'pending' || registration?.status === 'matched'
  const steps = [
    { n: '1', title: 'Sunday 10pm', text: 'You’re matched with two strangers.' },
    { n: '2', title: '7 days', text: 'Chat with each of them — privately, in pairs.' },
    { n: '3', title: 'Audience votes', text: 'They read lines you choose to share and pick the winning pair.' },
  ]
  return (
    <div className="flex flex-col gap-4">
      <Card padding="lg" className="grid sm:grid-cols-[auto_1fr] gap-5 items-center">
        <div className="mx-auto">
          <TriangleDiagram
            size={190}
            labels={{ a: 'You', b: 'Stranger', c: 'Stranger' }}
            edges={{ 'a-b': { state: 'mine' }, 'a-c': { state: 'mine' }, 'b-c': { state: 'hidden' } }}
            ariaLabel="You and two strangers"
          />
        </div>
        <div className="flex flex-col gap-3 text-center sm:text-left">
          <h2 className="text-lg font-semibold">
            {inQueue ? 'You’re on the list' : 'Up for some drama this Sunday?'}
          </h2>
          <ol className="flex flex-col gap-2">
            {steps.map((s) => (
              <li key={s.n} className="flex items-start gap-2.5 text-left">
                <span className="w-5 h-5 shrink-0 rounded-full bg-[var(--color-accent-soft)] text-[var(--color-accent-fg)] text-[11px] font-semibold inline-flex items-center justify-center mt-0.5">{s.n}</span>
                <span className="text-sm text-[var(--color-fg-dim)]"><span className="text-[var(--color-fg)] font-medium">{s.title}</span> — {s.text}</span>
              </li>
            ))}
          </ol>
          {registration?.nextEventAt && <NextEventLine iso={registration.nextEventAt} />}
          <div className="flex justify-center sm:justify-start">
            {inQueue ? (
              <Button variant="secondary" loading={busy} onClick={onWithdraw} size="sm">Withdraw</Button>
            ) : (
              <Button variant="primary" loading={busy} onClick={onRegister} leftIcon={<Heart size={16} />}>
                I'm in
              </Button>
            )}
          </div>
        </div>
      </Card>

      {liveForAudience > 0 && (
        <button
          onClick={onWatch}
          className="cv-press w-full flex items-center gap-3 p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-left hover:bg-rose-500/15 transition-colors"
        >
          <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse shrink-0" />
          <span className="flex-1 text-sm text-[var(--color-fg)]">
            <span className="font-semibold">{liveForAudience} triangle{liveForAudience > 1 ? 's are' : ' is'} live</span>
            <span className="text-[var(--color-fg-dim)]"> — read what they’re saying and vote for a pair.</span>
          </span>
          <ChevronRight size={16} className="text-[var(--color-fg-dim)]" />
        </button>
      )}
    </div>
  )
}

function NextEventLine({ iso }: { iso: string }) {
  const [_, force] = useState(0)
  useEffect(() => {
    const t = setInterval(() => force((n) => n + 1), 30_000)
    return () => clearInterval(t)
  }, [])
  const ms = new Date(iso).getTime() - Date.now()
  const txt = useMemo(() => prettyDuration(ms), [ms])
  return (
    <div className="text-xs text-[var(--color-fg-faint)] tabular-nums">
      Next matching in <span className="text-[var(--color-fg)] font-medium">{txt}</span>
    </div>
  )
}

// ─── Chat phase ─────────────────────────────────────────────

function ChatPhaseView({
  triangle, send, toggleShare,
}: {
  triangle: MyTriangle
  send: (pk: PairKey, content: string) => Promise<void>
  toggleShare: (pk: PairKey, msgId: string) => Promise<void>
}) {
  const [activePair, setActivePair] = useState<PairKey>(triangle.myPairs[0])
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const thread = triangle.threads[activePair] ?? { count: 0, messages: [] }
  const otherMember = otherMemberOf(triangle, activePair)
  const me = triangle.myRole.toLowerCase() as 'a' | 'b' | 'c'

  // Unread dots: remember how many lines I've seen in each of my pairs.
  const seen = useRef<Record<string, number>>({})
  const lenOf = (pk: PairKey) => triangle.threads[pk]?.messages.length ?? 0
  if (seen.current[activePair] === undefined || seen.current[activePair] < lenOf(activePair)) {
    seen.current[activePair] = lenOf(activePair)
  }
  for (const pk of triangle.myPairs) if (seen.current[pk] === undefined) seen.current[pk] = lenOf(pk)
  const unread = (pk: PairKey) => pk !== activePair && lenOf(pk) > (seen.current[pk] ?? 0)

  const scrollRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [activePair, thread.messages.length])

  const handleSend = async () => {
    const content = draft.trim()
    if (!content || sending) return
    if (content.length > MAX_MSG) return
    setSending(true)
    try { await send(activePair, content); setDraft('') }
    finally { setSending(false) }
  }

  const edges = Object.fromEntries(PAIRS.map((pk): [PairKey, EdgeSpec] => {
    if (!triangle.myPairs.includes(pk)) return [pk, { state: 'hidden' }]
    return [pk, { state: pk === activePair ? 'active' : 'mine', unread: unread(pk) }]
  })) as Record<PairKey, EdgeSpec>

  return (
    <div className="grid md:grid-cols-[240px_1fr] gap-4">
      {/* Left: the triangle + phase info */}
      <Card padding="md" className="flex md:flex-col items-center gap-3 md:self-start">
        {/* Phones: a small triangle beside the timer, so the chat stays
            on screen. Desktop: full size in its own column. */}
        <div className="w-[130px] md:w-[210px] shrink-0">
          <TriangleDiagram
            size={210}
            className="w-full"
            me={me}
            labels={{ a: triangle.members.a.username, b: triangle.members.b.username, c: triangle.members.c.username }}
            edges={edges}
            onEdgeClick={(pk) => triangle.myPairs.includes(pk) && setActivePair(pk)}
            ariaLabel="Your triangle — tap a line to open that chat"
          />
        </div>
        <div className="flex flex-col gap-2 items-start md:items-center min-w-0">
          <PhaseCountdown iso={triangle.chatEndsAt} label="Chat ends in" />
          <p className="md:hidden text-[11px] text-[var(--color-fg-faint)] leading-relaxed">
            <Lock size={10} className="inline -mt-0.5 mr-1" />
            Dashed = the other two’s private chat.
          </p>
        </div>
        <p className="hidden md:block text-[11px] text-[var(--color-fg-faint)] text-center leading-relaxed">
          <Lock size={10} className="inline -mt-0.5 mr-1" />
          The dashed line is the other two talking — you’ll never see it. Tap <span className="text-[var(--color-fg-dim)]">share</span> under a line to show it (anonymously) to the audience.
        </p>
      </Card>

      {/* Right: the open pair chat */}
      <Card padding="md" className="flex flex-col gap-3 min-h-[420px]">
        <div className="grid grid-cols-2 gap-1 p-1 bg-[var(--color-surface-2)] rounded-md border border-[var(--color-line)]">
          {triangle.myPairs.map((pk) => {
            const active = activePair === pk
            const other = otherMemberOf(triangle, pk)
            return (
              <button
                key={pk}
                onClick={() => setActivePair(pk)}
                className={`cv-press relative h-9 rounded text-sm font-medium transition-colors
                  ${active
                    ? 'bg-[var(--color-surface-1)] text-[var(--color-fg)] shadow-sm'
                    : 'text-[var(--color-fg-dim)] hover:text-[var(--color-fg)]'}`}
              >
                ↔ {other.username}
                {unread(pk) && <span className="absolute top-1.5 right-2 w-2 h-2 rounded-full bg-rose-500" aria-label="new messages" />}
              </button>
            )
          })}
        </div>

        <div ref={scrollRef} className="flex-1 flex flex-col gap-2 max-h-[55vh] overflow-y-auto pr-1">
          {thread.messages.length === 0 && (
            <div className="text-xs text-[var(--color-fg-faint)] text-center py-10">
              No messages with {otherMember.username} yet. Open with a question.
            </div>
          )}
          {thread.messages.map((m) => (
            <PairBubble
              key={m.id} m={m}
              onToggleShare={() => toggleShare(activePair, m.id)}
            />
          ))}
        </div>

        <div className="pt-2 border-t border-[var(--color-line)] flex gap-2 items-end">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={2}
            placeholder={`Message ${otherMember.username}…`}
            maxLength={MAX_MSG + 64}
            className="flex-1 resize-none rounded-md bg-[var(--color-surface-2)] text-[var(--color-fg)]
              text-sm leading-relaxed p-2 border border-[var(--color-line)]
              focus:outline-none focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[var(--color-accent-soft)]"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleSend()
              }
            }}
          />
          <Button variant="primary" size="sm" loading={sending} disabled={!draft.trim()} onClick={handleSend} leftIcon={<Send size={12} />}>
            Send
          </Button>
        </div>
      </Card>
    </div>
  )
}

function PairBubble({
  m, onToggleShare,
}: { m: PairMessage; onToggleShare: () => void }) {
  return (
    <div className={`group flex gap-1.5 ${m.mine ? 'justify-end' : 'justify-start'} items-end`}>
      <div className={`flex flex-col ${m.mine ? 'items-end' : 'items-start'} max-w-[80%]`}>
        <div
          className={`px-3 py-2 rounded-2xl text-sm leading-relaxed break-words whitespace-pre-wrap
            ${m.mine
              ? 'bg-[var(--color-accent)] text-white rounded-br-sm'
              : 'bg-[var(--color-surface-2)] text-[var(--color-fg)] rounded-bl-sm border border-[var(--color-line)]'}
            ${m.isShared ? 'ring-2 ring-amber-400/50' : ''}`}
        >
          {m.content}
        </div>
        <button
          onClick={onToggleShare}
          className={`text-[10px] uppercase tracking-wider mt-0.5 inline-flex items-center gap-1 cv-press transition-opacity
            ${m.isShared ? 'text-amber-300/90' : 'text-[var(--color-fg-faint)] hover:text-[var(--color-accent-fg)] sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100'}`}
          title={m.isShared ? (m.sharedByMe ? 'Unshare from public feed' : 'Already shared') : 'Share to public feed as anonymous excerpt'}
        >
          {m.isShared
            ? <><Eye size={10} /> shared with audience</>
            : <><EyeOff size={10} /> share</>}
        </button>
      </div>
    </div>
  )
}

// ─── Voting phase (member view) ─────────────────────────────

function memberEdges(counts: Record<PairKey, number>, winner?: string | null): Record<PairKey, EdgeSpec> {
  const total = PAIRS.reduce((s, pk) => s + (counts[pk] ?? 0), 0)
  return Object.fromEntries(PAIRS.map((pk): [PairKey, EdgeSpec] => {
    const share = total === 0 ? 0 : (counts[pk] ?? 0) / total
    return [pk, { state: winner === pk ? 'winner' : 'vote', weight: share, label: `${Math.round(share * 100)}%` }]
  })) as Record<PairKey, EdgeSpec>
}

function VotingPhaseView({ triangle }: { triangle: MyTriangle }) {
  return (
    <Card padding="lg" className="flex flex-col items-center gap-3 text-center cv-pop">
      <div className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wider font-medium text-amber-300 bg-amber-500/15 px-2 h-5 rounded-full border border-amber-500/30">
        <Vote size={11} /> Voting is live
      </div>
      <TriangleDiagram
        size={240}
        me={triangle.myRole.toLowerCase() as 'a' | 'b' | 'c'}
        labels={{ a: triangle.members.a.username, b: triangle.members.b.username, c: triangle.members.c.username }}
        edges={memberEdges(triangle.voteCounts)}
      />
      <p className="text-sm text-[var(--color-fg-dim)] max-w-md">
        Chat phase wrapped. The audience now has 24 hours to pick the winning pair. You can't vote on your own triangle — sit back and watch.
      </p>
      <PhaseCountdown iso={triangle.votingEndsAt} label="Voting closes in" />
    </Card>
  )
}

// ─── Outcome view (member) ─────────────────────────────────

function OutcomeView({ triangle }: { triangle: MyTriangle }) {
  const wp = triangle.winningPair
  const names = { a: triangle.members.a.username, b: triangle.members.b.username, c: triangle.members.c.username }
  const label = wp === 'tie' ? 'A tie'
    : wp === 'no_votes' ? 'No one voted'
    : wp && (PAIRS as string[]).includes(wp) ? pairLabel(wp as PairKey, names) : '—'
  return (
    <Card aurora padding="lg" className="flex flex-col items-center gap-3 text-center cv-pop">
      <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[var(--color-accent)] to-[#ec4899] text-white inline-flex items-center justify-center cv-halo">
        <Trophy size={22} />
      </div>
      <h2 className="text-xl font-semibold cv-text-gradient">Triangle wrapped</h2>
      <p className="text-sm text-[var(--color-fg-dim)] max-w-md">Winning pair: <span className="text-[var(--color-fg)] font-medium">{label}</span></p>
      <TriangleDiagram
        size={240}
        me={triangle.myRole.toLowerCase() as 'a' | 'b' | 'c'}
        labels={names}
        edges={memberEdges(triangle.voteCounts, wp)}
      />
    </Card>
  )
}

// ─── Audience view ──────────────────────────────────────────

function AudienceView({
  triangles, excerptsById, loading, onLoadExcerpts, onVote,
}: {
  triangles: PublicTriangle[]
  excerptsById: Record<string, PublicExcerpt[]>
  loading: boolean
  onLoadExcerpts: (id: string) => void
  onVote: (id: string, pk: PairKey) => void
}) {
  // Load every visible triangle's shared lines up front — people should
  // read before they vote, not hunt for a "show excerpts" button.
  const requested = useRef(new Set<string>())
  useEffect(() => {
    for (const t of triangles) {
      if (excerptsById[t.id] || requested.current.has(t.id)) continue
      requested.current.add(t.id)
      onLoadExcerpts(t.id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triangles])

  if (triangles.length === 0) {
    if (loading) return <div className="flex justify-center py-12"><Loader /></div>
    return (
      <div className="text-center py-14">
        <Theater size={28} className="mx-auto text-[var(--color-fg-faint)] mb-3" />
        <div className="text-sm text-[var(--color-fg-dim)]">No active triangles right now.</div>
        <div className="text-xs text-[var(--color-fg-faint)] mt-1">Pairings happen Sunday 10pm IST.</div>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-4 cv-stagger">
      {triangles.map((t, i) => (
        <AudienceCard
          key={t.id}
          index={i + 1}
          t={t}
          excerpts={excerptsById[t.id]}
          onVote={(pk) => onVote(t.id, pk)}
        />
      ))}
    </div>
  )
}

function AudienceCard({
  t, index, excerpts, onVote,
}: {
  t: PublicTriangle
  index: number
  excerpts?: PublicExcerpt[]
  onVote: (pk: PairKey) => void
}) {
  const canVote = t.status === 'voting' && !t.isMember
  const total = PAIRS.reduce((s, pk) => s + (t.voteCounts[pk] ?? 0), 0)
  const edges = Object.fromEntries(PAIRS.map((pk): [PairKey, EdgeSpec] => {
    const share = total === 0 ? 0 : (t.voteCounts[pk] ?? 0) / total
    const state = t.winningPair === pk ? 'winner' : t.myVote === pk ? 'picked' : 'vote'
    return [pk, { state, weight: share, label: total ? `${Math.round(share * 100)}%` : undefined }]
  })) as Record<PairKey, EdgeSpec>

  return (
    <Card padding="md" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-[var(--color-fg-faint)]">
            Triangle #{index} · week of {t.weekStart}
          </div>
          <div className="text-sm text-[var(--color-fg-dim)] mt-0.5">
            {canVote ? 'Pick the pair with the best chemistry.' : t.status === 'active' ? 'Still chatting — read along, voting opens soon.' : t.isMember ? 'This is your triangle.' : 'Wrapped.'}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {t.status === 'voting' && <PhaseCountdown iso={t.votingEndsAt} label="Closes in" />}
          {t.status === 'active' && <PhaseCountdown iso={t.chatEndsAt} label="Voting in" />}
          <StatusChip status={t.status} />
        </div>
      </div>

      <div className="grid sm:grid-cols-[220px_1fr] gap-4 items-start">
        <div className="mx-auto">
          <TriangleDiagram
            size={210}
            labels={{ a: 'Member A', b: 'Member B', c: 'Member C' }}
            edges={edges}
            onEdgeClick={canVote ? onVote : undefined}
            ariaLabel={canVote ? 'Tap a line to vote for that pair' : 'Vote share per pair'}
          />
        </div>

        <div className="flex flex-col gap-2">
          {PAIRS.map((pk) => {
            const c = t.voteCounts[pk] ?? 0
            const pct = total === 0 ? 0 : Math.round((c / total) * 100)
            const mine = t.myVote === pk
            const lines = (excerpts ?? []).filter((e) => e.pairKey === pk).slice(-2)
            return (
              <div
                key={pk}
                className={`rounded-lg border p-3 transition-colors
                  ${mine ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)]' : 'border-[var(--color-line)] bg-[var(--color-surface-2)]'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-medium text-[var(--color-fg)]">
                    {pairLabel(pk, t.members)}
                    {mine && <span className="ml-2 text-[10px] uppercase tracking-wider text-[var(--color-accent-fg)]">your pick</span>}
                    {t.winningPair === pk && <span className="ml-2 text-[10px] uppercase tracking-wider text-amber-300">winner</span>}
                  </div>
                  {canVote && (
                    <Button
                      size="sm"
                      variant={mine ? 'primary' : 'secondary'}
                      onClick={() => onVote(pk)}
                      leftIcon={<Vote size={12} />}
                      aria-label={`Vote ${pk.toUpperCase()}`}
                    >
                      {mine ? 'Voted' : 'Vote'}
                    </Button>
                  )}
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <div className="flex-1 h-1.5 rounded-full bg-[var(--color-surface-1)] overflow-hidden">
                    <div
                      className={`h-full transition-[width] duration-500 ${mine ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-fg-mute)]'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="text-[11px] tabular-nums text-[var(--color-fg-faint)] w-14 text-right">{c} · {pct}%</span>
                </div>
                {excerpts === undefined ? null : lines.length === 0 ? (
                  <div className="mt-2 text-[11px] text-[var(--color-fg-faint)] italic">No lines shared from this pair yet.</div>
                ) : (
                  <div className="mt-2 flex flex-col gap-1">
                    {lines.map((e) => (
                      <div key={e.id} className="text-[13px] leading-snug">
                        <span className="text-[10px] uppercase tracking-wider text-[var(--color-fg-faint)] mr-1.5">{e.senderRole}</span>
                        <span className="text-[var(--color-fg)] italic">&ldquo;{e.content}&rdquo;</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
          {canVote && (
            <div className="text-[11px] text-[var(--color-fg-faint)]">One vote per person — tap another pair any time to switch.</div>
          )}
        </div>
      </div>
    </Card>
  )
}

function StatusChip({ status }: { status: PublicTriangle['status'] }) {
  const map = {
    active:    { label: 'chat phase', color: 'bg-[var(--color-accent-soft)] text-[var(--color-accent-fg)]' },
    voting:    { label: 'voting',     color: 'bg-amber-500/15 text-amber-300/85 border border-amber-500/30' },
    completed: { label: 'wrapped',    color: 'bg-[var(--color-surface-2)] text-[var(--color-fg-dim)] border border-[var(--color-line)]' },
  }
  const s = map[status]
  return (
    <span className={`text-[10px] uppercase tracking-wider px-1.5 h-4 inline-flex items-center rounded font-medium ${s.color}`}>
      {s.label}
    </span>
  )
}

// ─── History ────────────────────────────────────────────────

function HistoryRail({ items }: { items: ReturnType<typeof useLoveTriangleStore.getState>['history'] }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider font-medium text-[var(--color-fg-faint)] mb-2">
        Your past triangles
      </div>
      <div className="flex flex-col gap-2">
        {items.map((h) => (
          <Card key={h.id} padding="sm" className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm text-[var(--color-fg)]">
                {h.weekStart} · Member {h.myRole}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-[var(--color-fg-faint)]">
                {h.status}{h.winningPair && ` · won by ${h.winningPair === 'tie' ? 'tie' : h.winningPair === 'no_votes' ? 'nobody' : h.winningPair.toUpperCase()}`}
              </div>
            </div>
            {h.status === 'completed' && <Trophy size={14} className="text-[var(--color-fg-faint)]" />}
          </Card>
        ))}
      </div>
    </div>
  )
}

// ─── Helpers ────────────────────────────────────────────────

function pairLabel(pk: PairKey, names: { a: string; b: string; c: string }): string {
  const [x, y] = pk.split('-') as ['a' | 'b' | 'c', 'a' | 'b' | 'c']
  return `${names[x]} + ${names[y]}`
}

function PhaseCountdown({ iso, label }: { iso: string; label: string }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])
  const ms = new Date(iso).getTime() - now
  return (
    <span className="text-[11px] font-mono tabular-nums text-[var(--color-accent-fg)] bg-[var(--color-accent-soft)] px-2 py-0.5 rounded-full whitespace-nowrap">
      {label} {prettyDuration(ms)}
    </span>
  )
}

function otherMemberOf(t: MyTriangle, pk: PairKey): { username: string } {
  const meRole = t.myRole.toLowerCase()
  const other = pk.split('-').find((r) => r !== meRole) as 'a' | 'b' | 'c' | undefined
  if (!other) return { username: '???' }
  return t.members[other]
}

function prettyDuration(ms: number): string {
  if (ms <= 0) return 'any moment'
  const totalMin = Math.floor(ms / 60_000)
  const days  = Math.floor(totalMin / (60 * 24))
  const hours = Math.floor((totalMin % (60 * 24)) / 60)
  const mins  = totalMin % 60
  if (days > 0)  return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${mins}m`
  return `${mins}m`
}
