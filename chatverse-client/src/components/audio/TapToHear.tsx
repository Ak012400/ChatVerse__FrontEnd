import { createPortal } from 'react-dom'
import { StartAudio } from '@livekit/components-react'

/**
 * "Tap to hear" — appears ONLY when the browser blocked audio autoplay
 * (page reloaded / room opened without a click). Without it the listener
 * silently hears nothing. Must be rendered inside a <LiveKitRoom>; it is
 * portalled to <body> so it stays visible even when the room's audio
 * container is hidden (the stage pages keep it at height 0).
 */
export default function TapToHear({ label = 'Tap to hear the stage' }: { label?: string }) {
  return createPortal(
    <StartAudio
      label={label}
      className="fixed bottom-24 sm:bottom-8 left-1/2 -translate-x-1/2 z-[95] h-10 px-4 rounded-full bg-[var(--color-accent)] text-white text-sm font-medium shadow-xl"
    />,
    document.body,
  )
}
