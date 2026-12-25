# ChatVerse Watch Party Sync (browser extension)

Lets a ChatVerse **theater** watch Netflix, Prime Video, JioHotstar,
JioCinema, SonyLIV, ZEE5 or Disney+ together. **Everyone uses their own
account** in their own tab; the extension only keeps play / pause / jumps
in step with the room. ChatVerse never streams, records or re-shares the
video — it can't (DRM), and it isn't allowed.

Desktop Chrome / Edge only (phone browsers don't run extensions).

## How it works

```
theater page (in the call) ──postMessage── content-chatverse.js
        │                                         │
   ChatVerse hub                           background.js  (relay only)
 (BroadcastTheaterControl)                        │
                                           content-ott.js  ── <video> in YOUR
                                                              Netflix/Prime tab
```

- The host switches the theater to **Own subscription** mode and pastes a
  title link. Everyone clicks **Open … — synced**; the extension opens that
  link in a new tab and remembers the pair (theater tab ↔ OTT tab).
- `content-ott.js` stays idle on every OTT page that was **not** opened from
  a theater. In a linked tab it finds the main `<video>`, sends your own
  play / pause / seek to the room, applies everyone else's, and sends a
  position heartbeat every 5 s (followers only ever jump *forward*).
- Netflix can't be seeked by setting `currentTime`, so `netflix-main.js`
  (page world) uses Netflix's own player object for jumps.

## Install (until it's on the Chrome Web Store)

1. Download `chatverse-watch-sync.zip` from the theater page (or zip this
   folder) and unzip it.
2. Open `chrome://extensions` (Edge: `edge://extensions`) and turn on
   **Developer mode**.
3. Click **Load unpacked** and choose the unzipped folder.
4. Reload the ChatVerse theater page.

## Building the download

`./build-zip.ps1` writes `../chatverse-client/public/chatverse-watch-sync.zip`
(served by the site at `/chatverse-watch-sync.zip`). Run it after changing
anything here.

## If the site moves to a new domain

ChatVerse pages are matched in `manifest.json` (`*.pages.dev`,
`chatverse.app`, localhost). Add the new domain to the first
`content_scripts` entry, bump `version`, rebuild the zip.

## Publishing to the Chrome Web Store

Zip this folder, create a developer account (one-time fee), upload, and fill
in the privacy section: the extension stores only tab ids in session
storage; it sends nothing anywhere except to the ChatVerse page in the same
browser.

## Known limits

- OTT sites change their players; if sync stops working on one, the fix is
  usually in `pickVideo()` / `seekTo()` in `content-ott.js`.
- Ads, "skip intro" and profile screens differ per person — the sync works
  from the moment everyone's video is playing.
- Tested end-to-end against a stand-in video page; not yet against the real
  services (each needs a paid account).
