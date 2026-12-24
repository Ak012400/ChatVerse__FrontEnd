import { useNavigate } from 'react-router-dom'
import { PhoneCall, PhoneOff, ArrowLeft } from 'lucide-react'
import { endAllCalls, useRunningCall, type CallIntent } from '../../lib/callSession'

/**
 * Wraps a page that starts a call. If a DIFFERENT call is already running
 * (e.g. you're in a direct call and open Random 1-on-1), show a choice
 * instead of letting two calls fight over the camera:
 *   • Return to the running call, or
 *   • End it and continue to this page.
 * The page's own call (same intent) passes straight through, so coming
 * back to your call page still works.
 */
export default function CallBusyGate({
  intent,
  children,
}: {
  intent: CallIntent
  children: React.ReactNode
}) {
  const navigate = useNavigate()
  const running = useRunningCall()

  if (!running || running.intent === intent) return <>{children}</>

  return (
    <div className="h-full flex items-center justify-center bg-[var(--color-bg)] text-[var(--color-fg)] px-6">
      <div className="w-full max-w-sm bg-[var(--color-surface-1)] border border-[var(--color-line)] rounded-lg p-6 text-center">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-[var(--color-accent-soft)] mb-4">
          <PhoneCall size={20} className="text-[var(--color-accent-fg)]" />
        </div>
        <h2 className="text-base font-semibold mb-1">You're already in a call</h2>
        <p className="text-sm text-[var(--color-fg-dim)] mb-5">
          {running.label} is still running. Return to it, or end it to start something new.
        </p>
        <div className="flex flex-col gap-2">
          <button
            onClick={() => navigate(running.returnPath)}
            className="h-10 rounded-md bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <ArrowLeft size={14} /> Return to call
          </button>
          <button
            onClick={() => endAllCalls()}
            className="h-10 rounded-md bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-3)] border border-[var(--color-line)] text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <PhoneOff size={14} /> End it and continue
          </button>
        </div>
      </div>
    </div>
  )
}
