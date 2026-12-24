import { create } from 'zustand'

// ============================================================
//  activeGameStore — "you still have a seat in this game".
//
//  Game rooms deliberately keep your seat when the page goes away
//  (a refresh or network blip must not cost you the game). But the
//  game hub lives on the game page, so if you clicked anything else
//  in the app mid-game you silently kept the seat — opponents waited
//  on you and nothing told you you were still in. This store records
//  the room you're seated in so AppLayout can show a "Return / Leave"
//  pill on every other page.
//
//  sessionStorage: survives a reload of this tab, not other tabs.
// ============================================================

export type ActiveGameKind = 'quiz' | 'chess' | 'ludo'

export interface ActiveGameEntry {
  slug: string
  /** Route that renders this room, e.g. /ludo/abc123. */
  path: string
  kind: ActiveGameKind
}

const KEY = 'cv:active-game'

function load(): ActiveGameEntry | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as ActiveGameEntry) : null
  } catch {
    return null
  }
}

interface ActiveGameState {
  entry: ActiveGameEntry | null
  setEntry: (entry: ActiveGameEntry) => void
  /** Clear; when slug is given, only if it's the room we have. */
  clear: (slug?: string) => void
}

export const useActiveGameStore = create<ActiveGameState>((set, get) => ({
  entry: load(),
  setEntry: (entry) => {
    try { sessionStorage.setItem(KEY, JSON.stringify(entry)) } catch { /* private mode */ }
    set({ entry })
  },
  clear: (slug) => {
    const cur = get().entry
    if (!cur || (slug && cur.slug !== slug)) return
    try { sessionStorage.removeItem(KEY) } catch { /* ignore */ }
    set({ entry: null })
  },
}))
