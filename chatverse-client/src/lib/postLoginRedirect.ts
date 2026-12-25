// Remember where a signed-out visitor was heading (e.g. a room invite link)
// so sign-in / guest entry can take them there instead of always /chat.
//
// Read with peek (no side effect — safe during render). Every redirect
// after sign-in uses the same value, so GuestRoute's own <Navigate> and the
// page's navigate() agree instead of racing (the later one used to win and
// dump the user on /chat). The target page clears it once it's reached.

const KEY = 'cv:after-login'
// Only in-app paths we deliberately allow — never an arbitrary URL.
const ALLOWED = /^\/rooms\/join\/[A-Za-z0-9-]{8,80}$/

export function rememberPostLoginPath(path: string) {
  if (!ALLOWED.test(path)) return
  try { sessionStorage.setItem(KEY, path) } catch { /* private mode */ }
}

/** Where to go after sign-in: the remembered path, else the fallback. */
export function postLoginPath(fallback = '/chat'): string {
  try {
    const p = sessionStorage.getItem(KEY)
    if (p && ALLOWED.test(p)) return p
  } catch { /* ignore */ }
  return fallback
}

export function clearPostLoginPath() {
  try { sessionStorage.removeItem(KEY) } catch { /* ignore */ }
}
