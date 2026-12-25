/**
 * Scroll the chat box that contains `marker` to its bottom — and ONLY
 * that box. `marker.scrollIntoView()` also scrolls every scrollable
 * ancestor (the whole page), which yanked stage rooms' headers and
 * speakers out of view on open and on every new message.
 */
export function scrollChatToEnd(marker: HTMLElement | null, smooth = true) {
  let el = marker?.parentElement ?? null
  while (el) {
    const oy = getComputedStyle(el).overflowY
    if (oy === 'auto' || oy === 'scroll') {
      el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
      return
    }
    el = el.parentElement
  }
}
