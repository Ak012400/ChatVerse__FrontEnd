import { useEffect } from 'react'
import { useActiveCallStore, type CallKind } from '../stores/activeCallStore'
import { randomCall, useRandomCallStore } from '../stores/randomCallStore'

// ============================================================
//  callSession — one place that knows about BOTH call engines:
//    • LiveKit calls (direct / random-group / hosted) → activeCallStore,
//      connected by the single <LiveKitRoom> in AppLayout.
//    • Random 1-on-1 (plain WebRTC over ChatHub) → randomCallStore.
//
//  Used to (a) stop a second call from starting on top of a running one
//  — two calls fighting over the camera, and LiveKit silently ignoring a
//  new token while already connected — and (b) end everything cleanly.
// ============================================================

/** What a page wants to start. 'random-1on1' is the WebRTC mode. */
export type CallIntent = CallKind | 'random-1on1'

export interface RunningCall {
  intent: CallIntent
  label: string
  returnPath: string
}

/** The call currently running, if any (non-reactive snapshot). */
export function getRunningCall(): RunningCall | null {
  const lk = useActiveCallStore.getState().call
  if (lk) return { intent: lk.kind, label: lk.label ?? 'Call', returnPath: lk.returnPath }
  const rnd = useRandomCallStore.getState().status
  if (rnd !== 'idle') {
    return {
      intent: 'random-1on1',
      label: rnd === 'searching' ? 'Finding a partner…' : 'Random 1-on-1',
      returnPath: '/video/random',
    }
  }
  return null
}

/**
 * DirectCallPage shows "The call connection was lost" whenever the call
 * ends without its own Leave button being pressed. When WE end the call
 * on purpose from elsewhere (busy gate, accepting another call, partner
 * left), flag it so that misleading toast is skipped.
 */
export function markCallEndIntentional() {
  const ref = (window as unknown as { __cv_call_leave_ref?: { current: boolean } }).__cv_call_leave_ref
  if (!ref) return
  ref.current = true
  window.setTimeout(() => { ref.current = false }, 1000)
}

/** Reactive version for components. */
export function useRunningCall(): RunningCall | null {
  const lk = useActiveCallStore((s) => s.call)
  const rnd = useRandomCallStore((s) => s.status)
  if (lk) return { intent: lk.kind, label: lk.label ?? 'Call', returnPath: lk.returnPath }
  if (rnd !== 'idle') {
    return {
      intent: 'random-1on1',
      label: rnd === 'searching' ? 'Finding a partner…' : 'Random 1-on-1',
      returnPath: '/video/random',
    }
  }
  return null
}

/**
 * Ends every running call. Clearing activeCallStore flips AppLayout's
 * <LiveKitRoom connect> to false, which disconnects the room (camera &
 * mic released). The random call notifies the partner and frees media.
 */
export function endAllCalls() {
  markCallEndIntentional()
  if (useActiveCallStore.getState().call) useActiveCallStore.getState().endCall()
  if (useRandomCallStore.getState().status !== 'idle') randomCall.hangUp({ releaseMedia: true })
}

/**
 * While any call runs, ask before a refresh / tab close / typed URL.
 * A reload can't keep a live call, so an accidental F5 would otherwise
 * silently hang up on the other person.
 */
export function useCallLeaveWarning() {
  const running = useRunningCall()
  const active = !!running
  useEffect(() => {
    if (!active) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = '' // required by Chrome/Edge to show the prompt
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [active])
}
