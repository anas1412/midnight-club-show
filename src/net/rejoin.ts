/**
 * The way back into a room after this browser lost its link to the host, worked out
 * without any network: the session asks it what to do next, does it, and reports how
 * it went. Kept apart from the session so it can be tested on its own.
 *
 * Nobody can tell from their own side whether the host went or only their own link
 * did, so everyone does the same thing: knock at the room. If the host is still there
 * it answers, and this browser walks back in as the guest it was. If nobody answers,
 * the guests reopen the room in the order of `line`, one turn each: the first claims
 * the room's name straight away, the second a turn later, and so on. The broker lets
 * only one browser hold a name, so two claiming at once is harmless: the loser finds
 * the name taken and knocks at the winner.
 */

/** How a knock or a claim went, when it did not get this browser back in. */
export type Outcome =
  /** Knock: the broker knows no one by the room's name. */
  | 'no-room'
  /** Knock: someone holds the name but did not answer. A host that vanished keeps its name on the broker for a while. */
  | 'no-answer'
  /** Claim: the name is held by someone else. */
  | 'held'
  /** No broker could be reached at all. */
  | 'unreachable';

export type Step =
  | { act: 'knock' }
  | { act: 'claim' }
  /** Ask again with `next` after `ms` milliseconds. */
  | { act: 'wait'; ms: number }
  | { act: 'stop' };

export interface RejoinTimes {
  /** How long each place in the line waits after the one before it may claim. */
  turn: number;
  /** How long to keep trying before the room is taken for closed. */
  deadline: number;
  /** The pause between tries that found nobody. */
  pause: number;
}

/**
 * A crashed host's name stays on the broker until the broker misses its heartbeats:
 * 75 s on our server (see `server/index.mjs`), unknown on PeerJS's public one. The
 * deadline outlasts that with room to spare.
 */
export const REJOIN: RejoinTimes = { turn: 8000, deadline: 120000, pause: 1500 };

export class Rejoin {
  /** This browser's place in the line, or -1 when it never claims. */
  readonly rank: number;
  readonly until: number;
  /** When this browser first found the room's name free, or Infinity. */
  private freeAt = Infinity;

  constructor(line: readonly number[], me: number, private start: number, private times: RejoinTimes = REJOIN) {
    this.rank = line.indexOf(me);
    this.until = start + times.deadline;
  }

  /**
   * When this browser may claim the room: its turn after the start, and its turn after it
   * first found the name free. The second keeps the line's order when the name frees late,
   * as when a crashed host's name runs out on the broker: everyone sees it free at about the
   * same moment, and the first in line gets a head start of one turn on the second.
   */
  get turnAt(): number {
    if (this.rank < 0) return Infinity;
    const wait = this.rank * this.times.turn;
    return this.rank === 0 ? this.start : Math.max(this.start + wait, this.freeAt + wait);
  }

  /** What to do now, at time `now`: at the start, and after a wait. */
  next(now: number): Step {
    if (now >= this.until) return { act: 'stop' };
    return now >= this.turnAt ? { act: 'claim' } : { act: 'knock' };
  }

  /** What to do after a knock or a claim that did not get this browser back in. */
  after(outcome: Outcome, now: number): Step {
    if (now >= this.until) return { act: 'stop' };
    // Someone has the name: the room is open, or about to be. Go and knock.
    if (outcome === 'held') return { act: 'knock' };
    // No broker at all: nothing to do but wait for the network.
    if (outcome === 'unreachable') return { act: 'wait', ms: this.times.pause * 2 };
    if (outcome === 'no-room') this.freeAt = Math.min(this.freeAt, now);
    // Nobody there, or nobody answering. Claim if it is our turn and the name may be free;
    // otherwise wait a moment and look again: whoever is ahead in the line may be opening it.
    if (now >= this.turnAt && outcome === 'no-room') return { act: 'claim' };
    return { act: 'wait', ms: Math.max(0, Math.min(this.times.pause, this.until - now)) };
  }
}
