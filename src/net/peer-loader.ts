import type { Peer } from 'peerjs';

let loading: Promise<typeof Peer> | null = null;

/**
 * PeerJS, the link between browsers in a shared room. It is a tenth of the game's
 * script and nothing on the way in needs it, so it is fetched on its own: in the
 * background once the house is drawn, or at the latest when a room is opened or joined.
 * A failed fetch is forgotten, so the next attempt tries again.
 */
export function loadPeer(): Promise<typeof Peer> {
  return (loading ??= import('peerjs').then((m) => m.Peer).catch((e: unknown) => { loading = null; throw e; }));
}
