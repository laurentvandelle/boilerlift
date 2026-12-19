import { Bounded, Clock } from '#src/core/smoke/smoke.model';

/**
 * A clock whose `sleep` resolves at once and moves `now` on by its ms, so a wait takes no real time. `within` times out
 * only a promise that never settles: one still pending once the pending callbacks have run, which moves `now` on by its ms.
 */
export interface FakeClock extends Clock {
  /** Every pause asked, in ms, in order. */
  sleeps: number[];
}

export function fakeClock(start = 0): FakeClock {
  let time = start;
  const sleeps: number[] = [];
  return {
    now: () => time,
    sleep: (ms): Promise<void> => {
      sleeps.push(ms);
      time += ms;
      return Promise.resolve();
    },
    within: <T>(promise: Promise<T>, ms: number): Promise<Bounded<T>> => {
      let settled = false;
      const value = promise.then(
        (result): Bounded<T> => {
          settled = true;
          return { status: 'settled', value: result };
        },
        (error: unknown) => {
          settled = true;
          throw error;
        },
      );
      const never = new Promise<Bounded<T>>((done) => {
        setImmediate(() => {
          if (!settled) {
            time += ms;
            done({ status: 'timed-out' });
          }
        });
      });
      return Promise.race([value, never]);
    },
    sleeps,
  };
}
