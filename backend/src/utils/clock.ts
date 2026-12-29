// Retries and waits for the network are timed on the engine's awake clock: a monotonic clock
// (performance.now()) that leaves out the time the Mac spent asleep. The wall clock is wrong for
// this twice over. It jumps forward over a night's sleep, so a transfer that was waiting for the
// network gave up the moment the Mac woke, before Wi-Fi had rejoined. And it can be set back, which
// would hold a retry until it caught up. A monotonic clock fixes the second. Whether it counts
// sleep differs between systems (macOS's does not, Windows's does), so a step of more than
// MAX_STEP_MS between two readings is taken as sleep, or as a stopped process, and counts as no
// time. The download manager reads the clock every second, so its steps are short while awake.

export interface ClockSource {
  /** Milliseconds, never going back (performance.now()). */
  monotonic(): number;
  /** Milliseconds since 1970 (Date.now()), for times shown to people. */
  wall(): number;
}

export const systemClock: ClockSource = { monotonic: () => performance.now(), wall: () => Date.now() };

/** A longer step between two readings is sleep (or a stopped process), not time awake. */
export const MAX_STEP_MS = 30_000;

export class AwakeClock {
  private lastMonotonic: number;
  private lastWall: number;
  private awake = 0;
  private asleep = 0;

  constructor(private readonly source: ClockSource = systemClock) {
    this.lastMonotonic = source.monotonic();
    this.lastWall = source.wall();
  }

  /** Milliseconds the engine has been awake since this clock was made. */
  now(): number {
    this.read();
    return this.awake;
  }

  /** The wall clock, for times shown to people (ISO strings in the API). */
  wall(): number {
    return this.source.wall();
  }

  /** Milliseconds of sleep found since the last call, 0 if none. */
  slept(): number {
    this.read();
    const asleep = this.asleep;
    this.asleep = 0;
    return asleep;
  }

  private read() {
    const monotonic = this.source.monotonic();
    const wall = this.source.wall();
    const step = monotonic - this.lastMonotonic;
    const wallStep = wall - this.lastWall;
    this.lastMonotonic = monotonic;
    this.lastWall = wall;
    // The monotonic clock counted the sleep.
    if (step > MAX_STEP_MS) {
      this.asleep += step;
      return;
    }
    this.awake += Math.max(0, step);
    // The wall clock moved on much further than the monotonic one, which stopped while the Mac slept.
    if (wallStep - step > MAX_STEP_MS) this.asleep += wallStep - step;
  }
}
