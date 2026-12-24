import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { takePendingOutgoing } from '../../lib/outgoingCalls'
import { useToastStore } from '../../stores/toastStore'

const DIRECT_CALL_PATH = '/video/invite'

/**
 * App-wide: when someone accepts a call WE rang while we're on another
 * page, take us into the call (DirectCallPage auto-joins from the
 * navigation state). On the call page itself the page handles it.
 */
export default function OutgoingCallListener() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const pathRef = useRef(pathname)
  useEffect(() => { pathRef.current = pathname }, [pathname])

  useEffect(() => {
    const onAccepted = (e: Event) => {
      const d = (e as CustomEvent<{ inviteId: string; roomName: string }>).detail
      if (!d?.inviteId || !d.roomName) return
      if (pathRef.current === DIRECT_CALL_PATH) return // DirectCallPage handles it
      if (!takePendingOutgoing(d.inviteId)) return     // not ours / cancelled / expired
      useToastStore.getState().showToast({
        type: 'success',
        title: 'Call accepted',
        message: 'Joining the call…',
        duration: 2000,
      })
      navigate(DIRECT_CALL_PATH, { state: { roomName: d.roomName } })
    }
    window.addEventListener('chatverse:call-accepted', onAccepted)
    return () => window.removeEventListener('chatverse:call-accepted', onAccepted)
  }, [navigate])

  return null
}
