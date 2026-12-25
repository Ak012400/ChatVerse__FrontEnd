import { useEffect, useState, useCallback } from 'react'
import * as signalR from '@microsoft/signalr'
import { readHubState } from '../lib/readHubState'
import { useAuthStore } from '../stores/authStore'
import { useToastStore } from '../stores/toastStore'
import { useMehfilStore } from '../stores/mehfilStore'
import type {
  MehfilRoomCard, MehfilMessage, DiscoverResponse, RoomDetailResponse,
  RoomMessageEvent, RoomAudienceEvent, RoomTipEvent, MehfilTemplate,
} from '../types/mehfil'

const HUB_URL =
  (import.meta.env.VITE_API_URL ?? 'https://localhost:7217/api')
    .replace('/api', '') + '/hubs/mehfil'

const sharedConnectionRef: { current: signalR.HubConnection | null } = { current: null }
const sharedConnectionPromiseRef: { current: Promise<void> | null } = { current: null }
let sharedConsumerCount = 0
const sharedStateSubscribers = new Set<(s: signalR.HubConnectionState) => void>()
function broadcastConnState(s: signalR.HubConnectionState) {
  for (const fn of sharedStateSubscribers) fn(s)
}
// Rooms we're inside. An automatic reconnect gets a new connection id
// with no group membership (and the server closes the old connection's
// attendance), so we re-join these in onreconnected — otherwise the room
// went silent after any network blip.
const joinedRoomIds = new Set<string>()

export function useMehfilHub() {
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
    hub.onreconnected(() => {
      setConnState(signalR.HubConnectionState.Connected)
      for (const roomId of joinedRoomIds) {
        hub.invoke('JoinRoom', roomId).catch(() => { joinedRoomIds.delete(roomId) })
      }
    })
    hub.onclose(()        => setConnState(signalR.HubConnectionState.Disconnected))

    // Events are applied only to the room that's open — the store holds one
    // room, and a tab can still be in another room's group for a moment
    // while switching rooms.
    const isOpen = (roomId?: string) => !roomId || useMehfilStore.getState().openRoom?.id === roomId
    hub.on('RoomMessage', (m: RoomMessageEvent & { senderUserId?: string; roomId?: string }) => {
      if (!m?.id || !isOpen(m.roomId)) return
      // The pushed copy is viewer-neutral — work out "mine" here.
      const me = useAuthStore.getState().user?.userId
      useMehfilStore.getState().appendMessage({ ...m, mine: !!me && m.senderUserId === me })
    })
    hub.on('RoomAudience', (p: RoomAudienceEvent) => {
      if (!p?.roomId || !isOpen(p.roomId)) return
      useMehfilStore.getState().applyAudienceChange(p.currentAudienceCount)
    })
    hub.on('RoomTip', (p: RoomTipEvent) => {
      if (!p?.roomId || !isOpen(p.roomId)) return
      useMehfilStore.getState().applyTip({
        senderUsername: p.senderUsername,
        giftType:       p.giftType,
        tokenAmount:    p.tokenAmount,
        createdAt:      new Date().toISOString(),
      }, p.totalTipsTokens)
      showToast({
        type: 'info',
        title: `🎁  ${p.senderUsername} sent a ${p.giftType}`,
        message: `+${p.tokenAmount} tokens to the host`,
        duration: 4000,
      })
    })
    hub.on('RoomStarted', (room: MehfilRoomCard) => {
      if (!room?.id || !isOpen(room.id)) return
      useMehfilStore.getState().applyStatusChange('live')
      if (useMehfilStore.getState().openRoomIAmHost) return   // the host just pressed Start
      showToast({ type: 'success', title: `🎙  ${room.title} is live`, message: 'Tap to join.', duration: 6000 })
    })
    hub.on('RoomEnded', (room: MehfilRoomCard) => {
      if (!room?.id || !isOpen(room.id)) return
      useMehfilStore.getState().applyStatusChange('ended')
      if (useMehfilStore.getState().openRoomIAmHost) return   // the host just pressed End
      showToast({ type: 'info', title: `🎬  ${room.title} wrapped`, message: 'See you next time.', duration: 5000 })
    })

    // Voice Room stage — speakers / raised hands / cap changed.
    hub.on('VoiceStateChanged', (s: { roomId: string }) => {
      if (!s?.roomId) return
      window.dispatchEvent(new CustomEvent('chatverse:voice-state', { detail: s }))
    })
    // I was brought on stage / taken off it.
    hub.on('VoiceRoleChanged', (r: { roomId: string; speaker: boolean }) => {
      if (!r?.roomId) return
      window.dispatchEvent(new CustomEvent('chatverse:voice-role', { detail: r }))
      showToast(r.speaker
        ? { type: 'success', title: '🎙  You\'re on stage', message: 'Your mic is on — tap it to mute.', duration: 4000 }
        : { type: 'info', title: 'Off stage', message: 'You\'re listening again.', duration: 3000 })
    })

    const startPromise = hub.start()
      .then(() => {
        sharedConnectionRef.current = hub
        setConnState(signalR.HubConnectionState.Connected)
      })
      .catch((err) => {
        console.error('[MehfilHub] connect failed', err)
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
      throw new Error('Mehfil service is offline. Try again in a moment.')
    }
  }

  return {
    isConnected: connState === signalR.HubConnectionState.Connected,
    connectionState: connState,
    discover: async (filter: string, template?: string): Promise<DiscoverResponse> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<DiscoverResponse>('Discover', filter, template ?? null)
    },
    getRoom: async (roomId: string): Promise<RoomDetailResponse> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<RoomDetailResponse>('GetRoom', roomId)
    },
    myRooms: async (): Promise<{ count: number; rooms: MehfilRoomCard[] }> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<{ count: number; rooms: MehfilRoomCard[] }>('MyRooms')
    },
    createRoom: async (
      templateKind: MehfilTemplate, title: string, description: string,
      scheduledFor: string, maxAudience: number,
    ): Promise<MehfilRoomCard> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<MehfilRoomCard>(
        'CreateRoom', templateKind, title, description, scheduledFor, maxAudience,
      )
    },
    cancelRoom: async (roomId: string): Promise<{ ok: boolean }> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<{ ok: boolean }>('CancelRoom', roomId)
    },
    startRoom: async (roomId: string): Promise<MehfilRoomCard> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<MehfilRoomCard>('StartRoom', roomId)
    },
    endRoom: async (roomId: string): Promise<MehfilRoomCard> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<MehfilRoomCard>('EndRoom', roomId)
    },
    joinRoom: async (roomId: string): Promise<MehfilRoomCard> => {
      await ensureConnected()
      const card = await sharedConnectionRef.current!.invoke<MehfilRoomCard>('JoinRoom', roomId)
      joinedRoomIds.add(roomId)
      return card
    },
    leaveRoom: async (roomId: string): Promise<{ ok: boolean }> => {
      joinedRoomIds.delete(roomId)
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<{ ok: boolean }>('LeaveRoom', roomId)
    },
    /** Leave only if this tab actually joined the room. Used when the room
     *  view closes ("Back to Mehfil" or navigating to another page): the
     *  hub is app-level, so without this the user stayed counted in the
     *  audience and kept receiving the room's events with no way to see
     *  they were still "in" it. */
    leaveRoomIfJoined: async (roomId: string): Promise<void> => {
      const conn = sharedConnectionRef.current
      if (!joinedRoomIds.has(roomId)) {
        // Only looked at it — stop its live events (opening a room
        // subscribes the tab to them).
        if (conn?.state === 'Connected') await conn.invoke('UnwatchRoom', roomId).catch(() => {})
        return
      }
      joinedRoomIds.delete(roomId)
      if (!conn || conn.state !== 'Connected') return   // disconnect already auto-leaves
      await conn.invoke('LeaveRoom', roomId).catch(() => {})
    },
    sendMessage: async (roomId: string, content: string): Promise<MehfilMessage> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<MehfilMessage>('SendMessage', roomId, content)
    },
    tip: async (roomId: string, giftType: string): Promise<{ id: string; giftType: string; tokenAmount: number }> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<{ id: string; giftType: string; tokenAmount: number }>('Tip', roomId, giftType)
    },

    // ── Voice Room stage ──────────────────────────────────────
    joinVoice: async (roomId: string): Promise<VoiceJoin> => {
      await ensureConnected()
      return sharedConnectionRef.current!.invoke<VoiceJoin>('JoinVoice', roomId)
    },
    raiseHand: async (roomId: string) => { await ensureConnected(); return sharedConnectionRef.current!.invoke('RaiseHand', roomId) },
    lowerHand: async (roomId: string) => { await ensureConnected(); return sharedConnectionRef.current!.invoke('LowerHand', roomId) },
    approveSpeaker: async (roomId: string, userId: string) => { await ensureConnected(); return sharedConnectionRef.current!.invoke('ApproveSpeaker', roomId, userId) },
    removeSpeaker: async (roomId: string, userId: string) => { await ensureConnected(); return sharedConnectionRef.current!.invoke('RemoveSpeaker', roomId, userId) },
    setSpeakerCap: async (roomId: string, cap: number) => { await ensureConnected(); return sharedConnectionRef.current!.invoke('SetSpeakerCap', roomId, cap) },
  }
}

export interface VoiceStageState {
  roomId: string
  speakerCap: number
  maxCap: number
  host: { userId: string; username: string }
  speakers: { userId: string; username: string; since: string }[]
  hands: { userId: string; username: string; raisedAt: string }[]
}
export interface VoiceJoin {
  livekit: { roomName: string; serverUrl: string; token: string; canPublish: boolean }
  state: VoiceStageState
}
