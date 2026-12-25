import { useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation } from 'react-router-dom'
import { rememberPostLoginPath, postLoginPath } from './lib/postLoginRedirect'
import { GoogleOAuthProvider } from '@react-oauth/google'
import { useAuthStore } from './stores/authStore'
import { authApi } from './api/auth'

import ToastContainer from './components/ui/ToastContainer'
import ThemeProvider from './components/ui/ThemeProvider'
import AppLayout from './components/layout/AppLayout'
import ErrorBoundary from './components/ui/ErrorBoundary'
import CallBusyGate from './components/call/CallBusyGate'

// Google OAuth — exposes the popup/button machinery. If the client ID
// isn't set we still render the app (Login page renders a disabled button).
// A "YOUR_…" placeholder (as in .env.example) counts as not configured —
// otherwise the provider mounts with a bogus client id and the Google
// popup fails with invalid_client instead of the button saying it's off.
const RAW_GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined
const GOOGLE_CLIENT_ID =
  RAW_GOOGLE_CLIENT_ID && !RAW_GOOGLE_CLIENT_ID.startsWith('YOUR_') ? RAW_GOOGLE_CLIENT_ID : undefined

// Pages
import LandingPage         from './pages/auth/LandingPage'
import LoginPage           from './pages/auth/LoginPage'
import RegisterPage        from './pages/auth/RegisterPage'
import VerifyOtpPage       from './pages/auth/VerifyOtpPage'
import ForgotPasswordPage  from './pages/auth/ForgotPasswordPage'
import ResetPasswordPage   from './pages/auth/ResetPasswordPage'
import ChatPage            from './pages/chat/ChatPage'
import VideoLobbyPage      from './pages/video/VideoLobbyPage'
import VideoPage           from './pages/video/VideoPage'           // random 1-on-1
import RandomGroupPage     from './pages/video/RandomGroupPage'
import DirectCallPage      from './pages/video/DirectCallPage'
import HostedGroupPage     from './pages/video/HostedGroupPage'
import TheaterRoomPage     from './pages/video/TheaterRoomPage'
import ProfilePage         from './pages/profile/ProfilePage'
import AgeDeclarePage      from './pages/verify/AgeDeclarePage'
import AiQuizPage          from './pages/verify/AiQuizPage'
import DocumentUploadPage  from './pages/verify/DocumentUploadPage'
import PricingPage         from './pages/billing/PricingPage'
import AdminDashboardPage  from './pages/admin/AdminDashboardPage'
import DmsPage             from './pages/dms/DmsPage'
import ConnectionsPage     from './pages/connections/ConnectionsPage'
import CreateRoomPage      from './pages/rooms/CreateRoomPage'
import JoinRoomPage        from './pages/rooms/JoinRoomPage'
import GamingHallPage      from './pages/games/GamingHallPage'
import QuizRoomPage         from './pages/games/QuizRoomPage'
import PlayRoomPage         from './pages/games/PlayRoomPage'
import LudoRoomPage         from './pages/games/LudoRoomPage'
import TimeCapsulePage      from './pages/timeCapsule/TimeCapsulePage'
import AboutFeaturesPage    from './pages/about/AboutFeaturesPage'
import AboutUsPage          from './pages/about/AboutUsPage'
import SupportPage          from './pages/support/SupportPage'
import PersonaPage          from './pages/persona/PersonaPage'
import StoryChainPage       from './pages/storyChain/StoryChainPage'
import ConfessionsPage      from './pages/confessions/ConfessionsPage'
import GhostDatePage        from './pages/ghostDate/GhostDatePage'
import LoveTrianglePage     from './pages/loveTriangle/LoveTrianglePage'
import CipherPage           from './pages/cipher/CipherPage'
import PyaarLivePage        from './pages/pyaarLive/PyaarLivePage'
import MehfilPage           from './pages/mehfil/MehfilPage'
import TokensPage           from './pages/tokens/TokensPage'
import MockGatewayPage      from './pages/tokens/MockGatewayPage'

// Guards
//
// AuthedShell is ONE layout route that renders AppLayout exactly once for
// every logged-in page. Before this, PrivateRoute and RegisteredRoute
// each rendered their own <AppLayout>. Navigating between a
// RegisteredRoute page (e.g. /video/invite, /dms) and a PrivateRoute page
// (e.g. /profile, /chat) changed the element type at the top of the tree,
// so React unmounted the whole AppLayout — including the app-level
// <LiveKitRoom> — and the active call was torn down mid-call (camera
// still re-acquired by the remounted room, but no UI, no audio, no
// floating widget). With a single layout route, AppLayout (and the call)
// survives every in-app navigation.
function AuthedShell() {
  const { token, isReady } = useAuthStore()
  const location = useLocation()
  if (!isReady) return null
  if (!token) {
    // Signed-out visitor opened e.g. a room invite link — remember it so
    // sign-in / guest entry lands them there.
    rememberPostLoginPath(location.pathname)
    return <Navigate to="/" replace />
  }
  return <AppLayout><Outlet /></AppLayout>
}

// Token + layout are handled by AuthedShell; this is now only a marker so
// the route table still reads "any logged-in user (guests included)".
function PrivateRoute({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}

function GuestRoute({ children }: { children: React.ReactNode }) {
  const { token, isReady } = useAuthStore()
  if (!isReady) return null
  return !token ? <>{children}</> : <Navigate to={postLoginPath()} replace />
}

/**
 * RegisteredRoute — wraps PrivateRoute and additionally redirects guests
 * back to the lobby. Used for features that only registered users can
 * access (direct invite, hosted group, DMs, verification, admin).
 */
function RegisteredRoute({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user)
  if (user?.isGuest) return <Navigate to="/video" replace />
  return <>{children}</>
}

export default function App() {
  const { token, setAuth, setReady } = useAuthStore()

  useEffect(() => {
    // ── Auth bootstrap. Splash stays up (gated by `cv:app-ready`
    //    event below) until this resolves, so the user never sees the
    //    `null`-rendering route guards.
    const markReady = () => {
      setReady(true)
      // One paint cycle after ready flips so the first real page has
      // a chance to commit before we tell the splash to fade.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        window.dispatchEvent(new Event('cv:app-ready'))
      }))
    }

    if (!token) { markReady(); return }
    authApi.me()
      .then((res) => setAuth(res.data.data, token))
      .catch(() => { useAuthStore.getState().clearAuth() })
      .finally(markReady)
  }, [])

  const tree = (
    <ErrorBoundary>
    <ThemeProvider>
      <ToastContainer />
      <BrowserRouter>
        <Routes>
          {/* Public */}
          <Route path="/" element={<GuestRoute><LandingPage /></GuestRoute>} />
          <Route path="/login" element={<GuestRoute><LoginPage /></GuestRoute>} />
          <Route path="/register" element={<GuestRoute><RegisterPage /></GuestRoute>} />
          <Route path="/verify-otp" element={<VerifyOtpPage />} />
          <Route path="/forgot-password" element={<GuestRoute><ForgotPasswordPage /></GuestRoute>} />
          <Route path="/reset-password" element={<GuestRoute><ResetPasswordPage /></GuestRoute>} />

          {/* Public "About Us" — no auth gate so press / curious visitors
              can read the pitch before signing up. */}
          <Route path="/about-us" element={<AboutUsPage />} />

          {/* Everything below shares ONE AppLayout instance (see
              AuthedShell) so calls survive navigation. */}
          <Route element={<AuthedShell />}>

          {/* Protected — Chat */}
          <Route path="/chat" element={<PrivateRoute><ChatPage /></PrivateRoute>} />
          <Route path="/chat/:slug" element={<PrivateRoute><ChatPage /></PrivateRoute>} />

          {/* DMs — registered only */}
          <Route path="/dms" element={<RegisteredRoute><DmsPage /></RegisteredRoute>} />
          <Route path="/dms/:otherUserId" element={<RegisteredRoute><DmsPage /></RegisteredRoute>} />
          <Route path="/connections" element={<RegisteredRoute><ConnectionsPage /></RegisteredRoute>} />

          {/* Time Capsule — registered only. Guests aren't a stable
              recipient pool (24h auto-expire) so the feature would
              orphan capsules if guests could write/receive. */}
          <Route path="/time-capsule" element={<RegisteredRoute><TimeCapsulePage /></RegisteredRoute>} />

          {/* Persona Roulette — registered only. Same recipient-pool
              reasoning as Time Capsule. */}
          <Route path="/persona" element={<RegisteredRoute><PersonaPage /></RegisteredRoute>} />

          {/* Story Chain — registered only. Authorship needs a stable
              identity (the "one sentence per user" guard would otherwise
              be cheap to bypass with guest re-signups). */}
          <Route path="/story-chain" element={<RegisteredRoute><StoryChainPage /></RegisteredRoute>} />

          {/* Confession Box — registered only. The reveal-or-ghost
              choice needs a persistent identity to anchor against. */}
          <Route path="/confessions" element={<RegisteredRoute><ConfessionsPage /></RegisteredRoute>} />

          {/* Ghost Date — registered only. The 30-min anonymous date +
              re-pair memory mechanic both need a stable user identity. */}
          <Route path="/ghost-date" element={<RegisteredRoute><GhostDatePage /></RegisteredRoute>} />

          {/* Love Triangle — registered only. 7-day cross-pair drama
              needs the same stable identity guarantees. */}
          <Route path="/love-triangle" element={<RegisteredRoute><LoveTrianglePage /></RegisteredRoute>} />

          {/* The Cipher — registered only. Members need a stable
              identity for the assigned-fragment claim. */}
          <Route path="/cipher" element={<RegisteredRoute><CipherPage /></RegisteredRoute>} />

          {/* PYAAR LIVE — registered only. Couple participation +
              vote auditing both anchor on stable identity. */}
          <Route path="/pyaar-live" element={<RegisteredRoute><PyaarLivePage /></RegisteredRoute>} />

          {/* MEHFIL — registered only. Hosting + tipping both need
              a stable identity to anchor against. */}
          <Route path="/mehfil" element={<RegisteredRoute><MehfilPage /></RegisteredRoute>} />

          {/* Token wallet — registered only. Mock gateway page is
              its own route so the topup redirect URL works exactly
              like a real PSP redirect. */}
          <Route path="/tokens" element={<RegisteredRoute><TokensPage /></RegisteredRoute>} />
          <Route path="/tokens/mock-gateway" element={<RegisteredRoute><MockGatewayPage /></RegisteredRoute>} />

          {/* Create-room — registered only */}
          <Route path="/rooms/new" element={<RegisteredRoute><CreateRoomPage /></RegisteredRoute>} />
          {/* Shared room invite links (guests can join too). */}
          <Route path="/rooms/join/:token" element={<PrivateRoute><JoinRoomPage /></PrivateRoute>} />

          {/* Gaming Hall — registered only (no guests).
              GamingHallPage is the entry + room browser; QuizRoomPage
              is the live room view. Both gated behind RegisteredRoute
              because scoreboards/persistence need a stable user identity. */}
          <Route path="/games" element={<RegisteredRoute><GamingHallPage /></RegisteredRoute>} />
          <Route path="/games/:slug" element={<RegisteredRoute><QuizRoomPage /></RegisteredRoute>} />
          {/* Heavy games (Chess, future Ludo) use a dedicated full-
              screen overlay. PrivateRoute (not RegisteredRoute) so
              guests CAN view the board + chat, just can't make moves. */}
          <Route path="/play/:slug" element={<PrivateRoute><PlayRoomPage /></PrivateRoute>} />
          {/* Ludo — same guest-can-watch policy as chess. */}
          <Route path="/ludo/:slug" element={<PrivateRoute><LudoRoomPage /></PrivateRoute>} />

          {/* Video — lobby + four call modes (last two need an account) */}
          <Route path="/video" element={<PrivateRoute><VideoLobbyPage /></PrivateRoute>} />
          {/* CallBusyGate: if a DIFFERENT call is already running, offer
              "return to it" / "end it" instead of starting a second call
              that fights over the camera. */}
          <Route path="/video/random" element={<PrivateRoute><CallBusyGate intent="random-1on1"><VideoPage /></CallBusyGate></PrivateRoute>} />
          <Route path="/video/random-group" element={<PrivateRoute><CallBusyGate intent="random-group"><RandomGroupPage /></CallBusyGate></PrivateRoute>} />
          <Route path="/video/invite" element={<RegisteredRoute><CallBusyGate intent="direct"><DirectCallPage /></CallBusyGate></RegisteredRoute>} />
          <Route path="/video/hosted" element={<RegisteredRoute><CallBusyGate intent="hosted"><HostedGroupPage /></CallBusyGate></RegisteredRoute>} />
          {/* Theater (Watch Party) — shared screen + per-user cams */}
          <Route path="/theater/:roomName" element={<RegisteredRoute><CallBusyGate intent="theater"><TheaterRoomPage /></CallBusyGate></RegisteredRoute>} />

          <Route path="/profile" element={<PrivateRoute><ProfilePage /></PrivateRoute>} />

          {/* Age verification — registered users only */}
          <Route path="/verify/age" element={<RegisteredRoute><AgeDeclarePage /></RegisteredRoute>} />
          <Route path="/verify/ai-quiz" element={<RegisteredRoute><AiQuizPage /></RegisteredRoute>} />
          <Route path="/verify/document" element={<RegisteredRoute><DocumentUploadPage /></RegisteredRoute>} />

          {/* Billing */}
          <Route path="/pricing" element={<PrivateRoute><PricingPage /></PrivateRoute>} />

          {/* Admin — page itself checks /admin/whoami */}
          <Route path="/admin" element={<RegisteredRoute><AdminDashboardPage /></RegisteredRoute>} />

          {/* Feature rules / how-it-works — open to everyone logged in,
              including guests, so they can learn what they're missing. */}
          <Route path="/about" element={<PrivateRoute><AboutFeaturesPage /></PrivateRoute>} />

          {/* Support — AI assistant + ticket form. Auth-gated so the
              backend can stamp the user's identity on email tickets. */}
          <Route path="/support" element={<PrivateRoute><SupportPage /></PrivateRoute>} />

          {/* Fallback — inside the shell so a bad link while logged in
              redirects WITHOUT remounting AppLayout (which would end a
              running call). Logged-out users still land on "/" because
              AuthedShell redirects them there. */}
          <Route path="*" element={<Navigate to="/chat" replace />} />

          </Route>
        </Routes>
      </BrowserRouter>
    </ThemeProvider>
    </ErrorBoundary>
  )

  // Only mount the OAuth provider when the client ID is configured —
  // an empty clientId crashes the popup. Without a client ID the rest
  // of the app still loads; the Google button stays disabled.
  return GOOGLE_CLIENT_ID
    ? <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>{tree}</GoogleOAuthProvider>
    : tree
}
