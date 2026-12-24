import { useEffect, useState } from 'react'
import { moderationApi } from '../api'

// ============================================================
//  moderationPolicy — the browser side of the server's
//  ModerationPolicy (ChatVerse.API/Moderation/ModerationPolicy.cs).
//
//  The server owns every switch (env vars like
//  Moderation__RandomVideo__NsfwScan); this module just fetches the
//  flags the browser enforces itself — today the camera NSFW self-scan
//  for random 1-on-1 and random group video. Fetched once per page
//  load and cached.
//
//  If the fetch fails we fall back to the same defaults the server
//  ships with, so a network blip doesn't silently change behaviour.
// ============================================================

export interface ModerationClientPolicy {
  enabled: boolean
  randomVideo: { nsfwScan: boolean }
  randomGroupVideo: { nsfwScan: boolean }
}

const DEFAULTS: ModerationClientPolicy = {
  enabled: true,
  randomVideo: { nsfwScan: false },
  randomGroupVideo: { nsfwScan: true },
}

let cached: ModerationClientPolicy | null = null
let inflight: Promise<ModerationClientPolicy> | null = null

export function loadModerationPolicy(): Promise<ModerationClientPolicy> {
  if (cached) return Promise.resolve(cached)
  if (inflight) return inflight
  inflight = moderationApi
    .policy()
    .then((r) => {
      const d = r.data?.data as Partial<ModerationClientPolicy> | undefined
      cached = {
        enabled: d?.enabled ?? DEFAULTS.enabled,
        randomVideo: { nsfwScan: d?.randomVideo?.nsfwScan ?? DEFAULTS.randomVideo.nsfwScan },
        randomGroupVideo: { nsfwScan: d?.randomGroupVideo?.nsfwScan ?? DEFAULTS.randomGroupVideo.nsfwScan },
      }
      return cached
    })
    .catch(() => DEFAULTS) // don't cache the fallback — retry next time
    .finally(() => { inflight = null })
  return inflight
}

/** Reactive read for components (defaults until the fetch lands). */
export function useModerationPolicy(): ModerationClientPolicy {
  const [policy, setPolicy] = useState<ModerationClientPolicy>(cached ?? DEFAULTS)
  useEffect(() => {
    let cancelled = false
    loadModerationPolicy().then((p) => { if (!cancelled) setPolicy(p) })
    return () => { cancelled = true }
  }, [])
  return policy
}
