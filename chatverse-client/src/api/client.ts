import axios from 'axios'
import { useAuthStore } from '../stores/authStore'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? 'https://localhost:7217/api',
  headers: { 'Content-Type': 'application/json' },
})

// Attach JWT token to every request
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('cv_token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

// Sign-in style endpoints answer 401 for a wrong password / code — that is
// a form error for the page to show, not an expired session.
const AUTH_FORM_CALL = /\/auth\/(login|register|verify-otp|resend-otp|forgot-password|reset-password|google|guest)\b/

// Expired / revoked session → sign out and go to the login page.
//
// Before: ANY 401 did a hard reload to /login. A wrong password on the
// login page is a 401, so the page reloaded, the form emptied and the
// "Invalid email or password" message never appeared. It also only removed
// cv_token while the persisted auth store kept the old token.
api.interceptors.response.use(
  (res) => res,
  (err) => {
    const status = err.response?.status
    const url: string = err.config?.url ?? ''
    const sentToken = !!err.config?.headers?.Authorization
    if (status === 401 && sentToken && !AUTH_FORM_CALL.test(url)) {
      useAuthStore.getState().clearAuth()
      if (!window.location.pathname.startsWith('/login')) window.location.href = '/login'
    }
    return Promise.reject(err)
  }
)

export default api
