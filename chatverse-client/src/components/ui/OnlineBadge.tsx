import { usePresence } from '../../hooks/usePresence'

/**
 * "X online now" indicator. Reads from /api/presence/stats every 30s and
 * stays hidden until the first fetch resolves so we don't flash a zero.
 *
 *  - default: pill ("● 12 online"), positioned by the parent (LandingPage).
 *  - compact: small stacked dot + number for the narrow primary sidebar.
 */
export default function OnlineBadge({
  className = '',
  compact = false,
}: {
  className?: string
  compact?: boolean
}) {
  const stats = usePresence()

  if (!stats) return null

  // Round to friendly numbers for big counts so "12,358" doesn't visually
  // wobble the badge each tick.
  const display = stats.globalOnline >= 1000
    ? `${(stats.globalOnline / 1000).toFixed(1)}k`
    : stats.globalOnline.toString()
  const title = `${stats.globalOnline.toLocaleString()} users online right now`

  if (compact) {
    return (
      <div
        className={`flex flex-col items-center gap-0.5 text-[10px] font-medium text-[var(--color-fg-dim)] ${className}`}
        title={title}
        aria-label={title}
      >
        <span className="dot-live" aria-hidden="true" />
        <span>{display}</span>
      </div>
    )
  }

  return (
    <div
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--color-surface-2)] border border-[var(--color-line)] text-[11px] font-medium text-[var(--color-fg-dim)] ${className}`}
      title={title}
    >
      <span className="dot-live" aria-hidden="true" />
      <span>{display} online</span>
    </div>
  )
}
