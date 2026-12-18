import { Clock } from '#src/core/smoke/smoke.model';

/** A clock whose `sleep` resolves at once and moves `now` on by its ms, so a wait takes no real time. */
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
    sleeps,
  };
}
