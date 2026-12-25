import { useEffect, useState, useCallback } from 'react'
import * as signalR from '@microsoft/signalr'
import { readHubState } from '../lib/readHubState'
import { useAuthStore } from '../stores/authStore'
import { useToastStore } from '../stores/toastStore'
import { usePyaarLiveStore } from '../stores/pyaarLiveStore'
import type {
  PyaarRegistration, ShowDto, MyCoupleDto, MyStatusResponse, SpectatorView,
  HistoryResponse, PyaarMessage,
  ShowStartedEvent, RoundAdvancedEvent, CoupleMessageEvent, SpectatorMessageEvent,
  EliminationAnnouncedEvent, ShowEndedEvent,
  DrilledCoupleView, EliminatedThreadsResponse, RecentReactionsResponse,
  CoupleSpectatorCountChangedEvent, CoupleVideoStateChangedEvent, ReactionFlashedEvent,
} from '../types/pyaarLive'

const HUB_URL =
  (import.meta.env.VITE_API_URL ?? 'https://localhost:7217/api')
    .replace('/api', '') + '/hubs/pyaar-live'

const sharedConnectionRef: { current: signalR.HubConnection | null } = { current: null }
const sharedConnectionPromiseRef: { current: Promise<void> | null } = { current: null }
let sharedConsumerCount = 0
const sharedStateSubscribers = new Set<(s: signalR.HubConnectionState) => void>()
function broadcastConnState(s: signalR.HubConnectionState) {
  for (const fn of sharedStateSubscribers) fn(s)
}

export function usePyaarLiveHub() {
  const token = useAuthStore((s) => s.token)
  const { showToast } = useToastStore()

  const [connState, setLocalConnState] = useState<signalR.HubConnectionState>(
    sharedConnectionRef.current?.state ?? signalR.HubConnectionState.Disconnected,
  )
  const setConnState = useCallback((s: signalR.HubConnectionState) => {
    setLocalConnState(s); broadcastConnState(s)
  }, [])
  useEffect(() => {
    const sub = (s: signalR.HubConnectionState) => setLocalConnState(s)
    sharedStateSubscribers.add(sub)
    return () => { sharedStateSubscribers.delete(sub) }
  }, [])

  const connect = useCallback(async () => {
    if (!token) return
    if (sharedConnectionRef.current?.state === signalR.HubConnectionState.Connected) return
    if (sharedConnectionPromiseRef.current) return sharedConnectionPromiseRef.current

    setConnState(signalR.HubConnectionState.Connecting)

    const hub = new signalR.HubConnectionBuilder()
      .withUrl(`${HUB_URL}?access_token=${token}`, {
        transport: signalR.HttpTransportType.WebSockets,
        skipNegotiation: true,
      })
      .withAutomaticReconnect()
      .build()

    hub.onreconnecting(() => setConnState(signalR.HubConnectionState.Reconnecting))
    hub.onreconnected(() => setConnState(signalR.HubConnectionState.Connected))
    hub.onclose(()        => setConnState(signalR.HubConnectionState.Disconnected))

    hub.on('ShowStarted', (p: ShowStartedEvent) => {
      if (!p?.showId) return
      showToast({
        type: 'success',
        title: '🎬  PYAAR LIVE just started',
        message: `${p.coupleCount} couples · Round 1: ${p.currentRoundLabel}`,
        duration: 8000,
      })
      // Pull the live show + my couple straight away. Before, the page
      // only loaded on mount, so someone waiting on /pyaar-live at 8pm
      // kept seeing "registered, waiting" and was never dropped into
      // their couple until they refreshed. GetMyStatus also puts this
      // connection into the show's SignalR group (spectator feed,
      // reactions, counts).
      hub.invoke<MyStatusResponse>('GetMyStatus')
        .then((s) => {
          const store = usePyaarLiveStore.getState()
          store.setRegistration(s.registration)
          store.setShow(s.activeShow)
          store.setMyCouple(s.myCouple)
        })
        .catch(() => { /* page load will retry */ })
    })

    hub.on('RoundAdvanced', (p: RoundAdvancedEvent) => {
      if (!p?.showId) return
      usePyaarLiveStore.getState().applyRoundAdvanced(
        p.currentRound, p.currentRoundLabel, p.currentRoundEndsAt,
      )
      showToast({
        type: 'info',
        title: `🎙  Round ${p.currentRound} · ${p.currentRoundLabel}`,
        message: 'Show advanced.',
        duration: 6000,
      })
    })

    hub.on('CoupleMessage', (m: CoupleMessageEvent) => {
      if (!m?.id) return
      usePyaarLiveStore.getState().appendCoupleMessage({
        ...m,
        mine: m.senderUserId === useAuthStore.getState().user?.userId,
      })
    })

    hub.on('SpectatorMessage', (m: SpectatorMessageEvent) => {
      if (!m?.id) return
      const store = usePyaarLiveStore.getState()
      store.appendSpectatorMessage(m)
      // Also append into the drilled-in view if the user is currently
      // expanded on that couple.
      if (store.drilled?.couple.id === m.coupleId) {
        store.appendDrilledMessage(m)
      }
    })

    // Ecosystem push events ────────────────────────────────────
    hub.on('CoupleSpectatorCountChanged', (p: CoupleSpectatorCountChangedEvent) => {
      if (!p?.coupleId) return
      usePyaarLiveStore.getState().applyCoupleSpectatorCount(p.coupleId, p.spectatorCount)
    })

    hub.on('CoupleVideoStateChanged', (p: CoupleVideoStateChangedEvent) => {
      if (!p?.coupleId) return
      usePyaarLiveStore.getState().applyCoupleVideoState(p.coupleId, p.videoActive)
    })

    // Live vote tally — spectators (show group) and couple members
    // (direct) both get it, so every count on screen stays current.
    hub.on('VoteCountsChanged', (p: { counts?: Array<{ coupleId: string; voteCount: number }> }) => {
      if (!p?.counts) return
      usePyaarLiveStore.getState().applyVoteCounts(p.counts)
    })
    hub.on('MyCoupleVotes', (p: { coupleId: string; voteCount: number }) => {
      if (!p?.coupleId) return
      usePyaarLiveStore.getState().applyVoteCounts([p])
    })

    hub.on('ReactionFlashed', (p: ReactionFlashedEvent) => {
      if (!p?.emoji) return
      usePyaarLiveStore.getState().pushReaction({
        id:        Math.random().toString(36).slice(2),
        emoji:     p.emoji,
        coupleId:  p.coupleId,
        createdAt: Date.now(),
      })
    })

    hub.on('EliminationAnnounced', (p: EliminationAnnouncedEvent) => {
      if (!p?.showId) return
      usePyaarLiveStore.getState().applyElimination(p.eliminatedCoupleIds)
      const n = p.eliminatedCoupleIds?.length ?? 0
      if (n === 0) return
      showToast({
        type: 'warning',
        title: `⚡  ${n} couple${n === 1 ? '' : 's'} just eliminated`,
        message: 'The audience has spoken. Round 3 begins.',
        duration: 7000,
      })
    })

    hub.on('ShowEnded', (p: ShowEndedEvent) => {
      if (!p?.showId) return
      usePyaarLiveStore.getState().applyShowEnded(p.winners)
      const top = p.winners.find((w) => w.rank === 1)
      showToast({
        type: 'success',
        title: '🏆  Show wrapped',
        message: top ? `${top.codename} took the crown.` : 'See you next Saturday.',
        duration: 9000,
      })
    })

    const startPromise = hub.start()
      .then(() => {
        sharedConnectionRef.current = hub
        setConnState(signalR.HubConnectionState.Connected)
      })
      .catch((err) => {
        console.error('[PyaarLiveHub] connect failed', err)
        sharedConnectionRef.current = null
        setConnState(signalR.HubConnectionState.Disconnected)
      })
      .finally(() => { sharedConnectionPromiseRef.current = null })

    sharedConnectionPromiseRef.current = startPromise
    return startPromise
  }, [token, setConnState, showToast])

  const disconnect = useCallback(async () => {
    if (sharedConnectionPromiseRef.current) {
      try { await sharedConnectionPromiseRef.current } catch { /* ignore */ }
    }
    // A consumer may have (re)mounted while we waited (React StrictMode,
    // quick route swap) - keep the connection it reused instead of killing it.
    if (sharedConsumerCount > 0) return
    const conn = sharedConnectionRef.current
    if (conn) {
      await conn.stop()
      if (sharedConnectionRef.current === conn) sharedConnectionRef.current = null
    }
    setConnState(signalR.HubConnectionState.Disconnected)
  }, [setConnState])

  useEffect(() => {
    if (!token) return
    sharedConsumerCount += 1
    connect()
    return () => {
      sharedConsumerCount -= 1
      if (sharedConsumerCount <= 0) {
        sharedConsumerCount = 0
        // Defer one tick so a remount in the same commit re-acquires first.
        setTimeout(() => { if (sharedConsumerCount === 0) disconnect() }, 0)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  async function ensureConnected() {
    if (sharedConnectionRef.current?.state === signalR.HubConnectionState.Connected) return
    if (sharedConnectionPromiseRef.current) {
      try { await sharedConnectionPromiseRef.current } catch { /* surface below */ }
    } else {
      await connect()
    }
    if (readHubState(sharedConnectionRef) !== signalR.HubConnectionState.Connected) {
      throw new Error('PYAAR LIVE service is offline. Try again in a moment.')
    }
  }

  return {
    isConnected: connState === signalR.HubConnectionState.Connected,
    connectionState: connState,
    register: async (): Promise<PyaarRegistration> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<PyaarRegistration>('Register')
    },
    withdraw: async (): Promise<PyaarRegistration> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<PyaarRegistration>('Withdraw')
    },
    getMyStatus: async (): Promise<MyStatusResponse> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<MyStatusResponse>('GetMyStatus')
    },
    getActiveShow: async (): Promise<ShowDto> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<ShowDto>('GetActiveShow')
    },
    getMyCouple: async (): Promise<MyCoupleDto> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<MyCoupleDto>('GetMyCouple')
    },
    sendCoupleMessage: async (content: string): Promise<PyaarMessage> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<PyaarMessage>('SendCoupleMessage', content)
    },
    getSpectatorView: async (): Promise<SpectatorView> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<SpectatorView>('GetSpectatorView')
    },
    vote: async (coupleId: string): Promise<ShowDto> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<ShowDto>('Vote', coupleId)
    },
    getMyHistory: async (): Promise<HistoryResponse> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<HistoryResponse>('GetMyHistory')
    },

    // ── Ecosystem ──────────────────────────────────────────────
    watchCouple: async (coupleId: string): Promise<DrilledCoupleView> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<DrilledCoupleView>('WatchCouple', coupleId)
    },
    unwatchCouple: async (coupleId: string): Promise<{ ok: boolean }> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<{ ok: boolean }>('UnwatchCouple', coupleId)
    },
    /** LiveKit creds for a couple's live stage — members may publish,
     *  everyone else listens/watches. */
    getCoupleMediaToken: async (coupleId: string): Promise<{ roomName: string; serverUrl: string; token: string; canPublish: boolean }> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke('GetCoupleMediaToken', coupleId)
    },
    toggleCoupleVideo: async (active: boolean): Promise<{ ok: boolean; videoActive: boolean; livekitRoomName: string | null }> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<{ ok: boolean; videoActive: boolean; livekitRoomName: string | null }>('ToggleCoupleVideo', active)
    },
    sendReaction: async (emoji: string, coupleId?: string): Promise<{ ok: boolean }> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<{ ok: boolean }>('SendReaction', emoji, coupleId ?? null)
    },
    getEliminatedThreads: async (): Promise<EliminatedThreadsResponse> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<EliminatedThreadsResponse>('GetEliminatedThreads')
    },
    getRecentReactions: async (): Promise<RecentReactionsResponse> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<RecentReactionsResponse>('GetRecentReactions')
    },
  }
}
