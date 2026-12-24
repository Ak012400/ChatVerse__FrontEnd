import type { HubConnection, HubConnectionState } from '@microsoft/signalr'

/**
 * Reads a shared hub connection's CURRENT state.
 *
 * The hub hooks do `if (ref.current?.state === Connected) return`, then
 * `await` a connect, then check the state again. TypeScript keeps the
 * narrowing from the first check across the `await` ("can't be Connected
 * here"), which flagged the second check as impossible (TS2367). Reading
 * through a function call gives the real, post-await value to both the
 * compiler and the reader.
 */
export function readHubState(ref: { current: HubConnection | null }): HubConnectionState | undefined {
  return ref.current?.state
}
