import { create } from 'zustand'
import { connectionsApi } from '../api'

// ============================================================
//  Connections — who I'm connected with, and pending requests.
//  Loaded once after sign-in and refreshed by the live ChatHub
//  events (ConnectionRequest / ConnectionAccepted / ConnectionChanged).
// ============================================================

export type ConnectionStatus = 'none' | 'outgoing' | 'incoming' | 'connected'

export interface ConnectionRow { userId: string; username: string; since: string }
export interface RequestRow {
  userId: string
  /** null for a random-call partner who hasn't accepted yet (anonymous). */
  username: string | null
  source: 'direct' | 'random'
  requestedAt: string
}

interface ConnectionsState {
  connections: ConnectionRow[]
  incoming: RequestRow[]
  outgoing: RequestRow[]
  loaded: boolean
  load: () => Promise<void>
  /** Status with one person, from the loaded lists. */
  statusOf: (userId: string) => ConnectionStatus
  clear: () => void
}

export const useConnectionsStore = create<ConnectionsState>((set, get) => ({
  connections: [],
  incoming: [],
  outgoing: [],
  loaded: false,

  load: async () => {
    try {
      const r = await connectionsApi.list()
      const d = r.data?.data ?? {}
      set({
        connections: d.connections ?? [],
        incoming: d.incoming ?? [],
        outgoing: d.outgoing ?? [],
        loaded: true,
      })
    } catch { /* signed out / offline — keep what we have */ }
  },

  statusOf: (userId) => {
    const s = get()
    if (s.connections.some((c) => c.userId === userId)) return 'connected'
    if (s.outgoing.some((c) => c.userId === userId)) return 'outgoing'
    if (s.incoming.some((c) => c.userId === userId)) return 'incoming'
    return 'none'
  },

  clear: () => set({ connections: [], incoming: [], outgoing: [], loaded: false }),
}))
