import { beforeEach, afterEach, describe, expect, test, vi } from 'vitest';
import { ProgressText } from '#src/cli/cli.model';
import { OutputStream, liveProgress, plainProgress } from '#src/cli/progress-output';

const HIDE = '\x1b[?25l';
const SHOW = '\x1b[?25h';
const ERASE = '\r\x1b[2K';

const ORDERS: ProgressText = { before: 'Smoke testing ', workflow: 'orders', after: ' (2/5)' };

/** What a terminal receives from stdout and stderr, in order, on `columns` columns. */
function terminal(columns = 80): { stdout: OutputStream; stderr: OutputStream; written: string[]; take: () => string } {
  const written: string[] = [];
  const stream = (): OutputStream => ({ isTTY: true, columns, write: (text): boolean => written.push(text) > 0 });
  return { stdout: stream(), stderr: stream(), written, take: () => written.splice(0).join('') };
}

function live(streams: { stdout: OutputStream; stderr: OutputStream }, options: { color?: boolean; onStop?: (restore: () => void) => () => void } = {}): ReturnType<typeof liveProgress> {
  return liveProgress({ stdout: streams.stdout, stderr: streams.stderr, color: false, now: () => Date.now(), onStop: () => () => undefined, ...options });
}

/** The live line `text`, as it is drawn in place. */
function drawn(text: string): string {
  return `\r${text}\x1b[K`;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('plainProgress', () => {
  test('Should write the text of each step on its own line when it starts', () => {
    const { stderr, take } = terminal();
    const progress = plainProgress(stderr);

    progress.show(ORDERS);
    progress.clear();

    expect(take()).toBe('Smoke testing orders (2/5)\n');
  });
});

describe('liveProgress', () => {
  test('Should hide the cursor and draw the line at once when a step starts', () => {
    const screen = terminal();

    live(screen).show(ORDERS);

    expect(screen.take()).toBe(`${HIDE}${drawn('⠋ Smoke testing orders (2/5) 0s')}`);
  });

  test('Should turn the spinner and count the elapsed time when the step lasts', () => {
    const screen = terminal();
    live(screen).show(ORDERS);

    vi.advanceTimersByTime(65_100);

    expect(screen.written.at(-1)).toBe(drawn('⠙ Smoke testing orders (2/5) 1m 05s'));
  });

  test('Should restart the elapsed time when a new step starts', () => {
    const screen = terminal();
    const progress = live(screen);
    progress.show(ORDERS);
    vi.advanceTimersByTime(5_000);

    progress.show({ before: 'Listing workflows', workflow: '', after: '' });

    expect(screen.written.at(-1)).toBe(drawn('⠋ Listing workflows 0s'));
  });

  test('Should erase the line, show the cursor and stop drawing when it is cleared', () => {
    const screen = terminal();
    const progress = live(screen);
    progress.show(ORDERS);
    screen.take();

    progress.clear();
    vi.advanceTimersByTime(1_000);

    expect(screen.take()).toBe(`${ERASE}${SHOW}`);
  });

  test('Should give the streams their own write back when it is cleared', () => {
    const screen = terminal();
    const before = [screen.stdout.write, screen.stderr.write];
    const progress = live(screen);
    progress.show(ORDERS);

    progress.clear();

    expect([screen.stdout.write, screen.stderr.write]).toEqual(before);
  });

  test('Should write nothing when it is cleared with no line on screen', () => {
    const screen = terminal();

    live(screen).clear();

    expect(screen.take()).toBe('');
  });

  test('Should print the text intact above the line when other code writes a line to stdout', () => {
    const screen = terminal();
    live(screen).show(ORDERS);
    screen.take();

    screen.stdout.write('seeded 3 orders\n');

    expect(screen.take()).toBe(`${ERASE}seeded 3 orders\n${drawn('⠋ Smoke testing orders (2/5) 0s')}`);
  });

  test('Should draw the line below the text when other code writes no line break to stderr', () => {
    const screen = terminal();
    live(screen).show(ORDERS);
    screen.take();

    screen.stderr.write('seeding');

    expect(screen.take()).toBe(`${ERASE}seeding\n${drawn('⠋ Smoke testing orders (2/5) 0s')}`);
  });

  test('Should leave the line alone when other code writes to a stdout that is not a terminal', () => {
    const screen = terminal();
    screen.stdout.isTTY = false;
    live(screen).show(ORDERS);
    screen.take();

    screen.stdout.write('seeding');

    expect(screen.take()).toBe('seeding');
  });

  test('Should shorten the workflow name only when the line is wider than the terminal', () => {
    const screen = terminal(33);

    live(screen).show({ ...ORDERS, workflow: 'orders-to-invoices' });

    expect(screen.written.at(-1)).toBe(drawn('⠋ Smoke testing orders… (2/5) 0s'));
  });

  test('Should cut the whole line when the terminal has no room for a name', () => {
    const screen = terminal(11);

    live(screen).show(ORDERS);

    expect(screen.written.at(-1)).toBe(drawn('⠋ Smoke te'));
  });

  test('Should dim the spinner and the elapsed time only when colour is on', () => {
    const screen = terminal();

    live(screen, { color: true }).show(ORDERS);

    expect(screen.written.at(-1)).toBe(drawn('\x1b[2m⠋\x1b[22m Smoke testing orders (2/5) \x1b[2m0s\x1b[22m'));
  });

  test('Should erase the line and show the cursor when the process stops', () => {
    const screen = terminal();
    const restores: (() => void)[] = [];
    live(screen, { onStop: (restore) => (restores.push(restore), (): void => undefined) }).show(ORDERS);
    screen.take();

    restores.forEach((restore) => restore());

    expect(screen.take()).toBe(`${ERASE}${SHOW}`);
  });
});
