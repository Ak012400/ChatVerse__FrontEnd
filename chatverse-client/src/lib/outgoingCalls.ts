// ============================================================
//  outgoingCalls — remembers direct-call invites WE sent that are still
//  ringing, independent of which page is open.
//
//  Before: the caller's "they accepted" handling lived only inside
//  DirectCallPage. Ring someone → open another page while it rings →
//  they accept → nobody on our side handled CallAccepted, so the other
//  person sat alone in the room and we never joined. And pressing
//  "Cancel" only reset the page, so a late accept could still drag us
//  into a call we had cancelled.
//
//  useChatHub re-dispatches the hub events as window events
//  ('chatverse:call-invite-sent' / '-declined' / '-accepted'); we track
//  them here at module level so nothing depends on a mounted page.
// ============================================================

export interface PendingOutgoing {
  inviteId: string
  targetUserId: string
  roomName: string
  sentAt: number
}

// Server-side invites live 60s; keep a little slack.
const INVITE_TTL_MS = 70_000
const pending = new Map<string, PendingOutgoing>()

function prune() {
  const now = Date.now()
  for (const [id, p] of pending) if (now - p.sentAt > INVITE_TTL_MS) pending.delete(id)
}

if (typeof window !== 'undefined') {
  window.addEventListener('chatverse:call-invite-sent', (e) => {
    const d = (e as CustomEvent<{ inviteId: string; targetUserId: string; roomName: string }>).detail
    if (d?.inviteId) pending.set(d.inviteId, { ...d, sentAt: Date.now() })
  })
  window.addEventListener('chatverse:call-declined', (e) => {
    const d = (e as CustomEvent<{ inviteId: string }>).detail
    if (d?.inviteId) pending.delete(d.inviteId)
  })
}

/** True (and forgets it) if `inviteId` is a live invite we sent. */
export function takePendingOutgoing(inviteId: string): boolean {
  prune()
  return pending.delete(inviteId)
}

/** Most recent invite we sent that is still ringing, if any. */
export function latestPendingOutgoing(): PendingOutgoing | null {
  prune()
  let latest: PendingOutgoing | null = null
  for (const p of pending.values()) if (!latest || p.sentAt > latest.sentAt) latest = p
  return latest
}

/** The caller pressed Cancel — a late accept must not start the call. */
export function cancelOutgoingInvite(inviteId?: string) {
  if (inviteId) pending.delete(inviteId)
  else pending.clear()
}
