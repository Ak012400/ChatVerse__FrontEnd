import type { PairKey } from '../../types/loveTriangle'

// ============================================================
//  TriangleDiagram — the three people and their three pair-chats,
//  drawn as an actual triangle. Used in two ways:
//    • member view:  my two lines are live (tap = open that chat),
//                    the third line is dashed + locked (private).
//    • audience view: line thickness/opacity follows the vote share,
//                    tap a line to vote for that pair.
// ============================================================

export type EdgeState = 'active' | 'mine' | 'hidden' | 'vote' | 'picked' | 'winner'

export interface EdgeSpec {
  state:   EdgeState
  /** 0..1 — vote share; drives stroke width in audience mode. */
  weight?: number
  /** Short text at the middle of the line (e.g. "42%" or a dot). */
  label?:  string
  /** Shows a small unread dot on the line. */
  unread?: boolean
}

const POS = { a: { x: 150, y: 56 }, b: { x: 50, y: 196 }, c: { x: 250, y: 196 } } as const
const ENDS: Record<PairKey, ['a' | 'b' | 'c', 'a' | 'b' | 'c']> = { 'a-b': ['a', 'b'], 'b-c': ['b', 'c'], 'a-c': ['a', 'c'] }
const NODE_TINT = { a: '#8b5cf6', b: '#ec4899', c: '#f59e0b' } as const

export default function TriangleDiagram({
  labels, me, edges, onEdgeClick, size = 260, ariaLabel, className = '',
}: {
  labels: { a: string; b: string; c: string }
  /** My corner (member view) — drawn with a ring. */
  me?: 'a' | 'b' | 'c' | null
  edges: Record<PairKey, EdgeSpec>
  onEdgeClick?: (pk: PairKey) => void
  size?: number
  ariaLabel?: string
  /** Extra classes on the <svg> (e.g. w-full to fill a sized wrapper). */
  className?: string
}) {
  return (
    <svg
      viewBox="0 0 300 250"
      width={size}
      height={(size * 250) / 300}
      role="img"
      aria-label={ariaLabel ?? 'Love triangle'}
      className={`max-w-full h-auto select-none ${className}`}
    >
      <defs>
        <linearGradient id="lt-edge" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--color-accent)" />
          <stop offset="100%" stopColor="#ec4899" />
        </linearGradient>
      </defs>

      {(Object.keys(ENDS) as PairKey[]).map((pk) => {
        const e = edges[pk]
        const [p, q] = ENDS[pk]
        const A = POS[p], B = POS[q]
        const mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 }
        const hidden = e.state === 'hidden'
        const strong = e.state === 'active' || e.state === 'picked' || e.state === 'winner'
        const width = e.state === 'vote' || e.state === 'picked' || e.state === 'winner'
          ? 2 + Math.round((e.weight ?? 0) * 10)
          : strong ? 5 : 3
        const stroke = hidden ? 'var(--color-line-strong)'
          : strong ? 'url(#lt-edge)'
          : e.state === 'mine' ? 'var(--color-accent)'
          : 'var(--color-fg-mute)'
        const clickable = !!onEdgeClick && !hidden
        return (
          <g
            key={pk}
            onClick={clickable ? () => onEdgeClick!(pk) : undefined}
            style={{ cursor: clickable ? 'pointer' : 'default' }}
            role={clickable ? 'button' : undefined}
            aria-label={clickable ? `${labels[p]} and ${labels[q]}` : undefined}
          >
            {/* Fat invisible hit area so the line is easy to tap on a phone. */}
            <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke="transparent" strokeWidth={26} />
            <line
              x1={A.x} y1={A.y} x2={B.x} y2={B.y}
              stroke={stroke}
              strokeWidth={width}
              strokeLinecap="round"
              strokeDasharray={hidden ? '4 7' : undefined}
              opacity={e.state === 'mine' ? 0.55 : 1}
              style={{ transition: 'stroke-width 400ms ease, opacity 300ms ease' }}
            />
            {(e.label || hidden) && (
              <g transform={`translate(${mid.x}, ${mid.y})`}>
                <rect x={-26} y={-13} width={52} height={26} rx={13}
                  fill="var(--color-surface-1)" stroke="var(--color-line)" />
                <text textAnchor="middle" dominantBaseline="central" fontSize="13"
                  fill={hidden ? 'var(--color-fg-faint)' : 'var(--color-fg)'} fontWeight={600}>
                  {hidden ? '🔒' : e.label}
                </text>
              </g>
            )}
            {e.unread && (
              <circle cx={mid.x + 22} cy={mid.y - 10} r={5} fill="#f43f5e" stroke="var(--color-surface-1)" strokeWidth={2} />
            )}
          </g>
        )
      })}

      {(['a', 'b', 'c'] as const).map((k) => {
        const P = POS[k]
        const mine = me === k
        const name = labels[k]
        return (
          <g key={k} transform={`translate(${P.x}, ${P.y})`}>
            {mine && <circle r={27} fill="none" stroke={NODE_TINT[k]} strokeWidth={2} opacity={0.6} />}
            <circle r={21} fill={NODE_TINT[k]} />
            <text textAnchor="middle" dominantBaseline="central" fontSize="16" fontWeight={700} fill="#fff">
              {k.toUpperCase()}
            </text>
            <text
              y={k === 'a' ? -33 : 42}
              textAnchor="middle"
              fontSize="15"
              fontWeight={mine ? 700 : 500}
              fill="var(--color-fg)"
            >
              {name.length > 12 ? name.slice(0, 11) + '…' : name}{mine ? ' (you)' : ''}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
