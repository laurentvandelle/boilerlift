import { stripVTControlCharacters, styleText } from 'node:util';
import { ProgressOutput, ProgressText } from '#src/cli/cli.model';

/** What progress needs of a stream of the process: `process.stdout` and `process.stderr` have it. */
export interface OutputStream {
  isTTY?: boolean;
  /** The width of the terminal. Absent, or 0 on some terminals that do not know it. */
  columns?: number;
  write: (text: string) => boolean;
}

export interface LiveProgressOptions {
  stdout: OutputStream;
  stderr: OutputStream;
  /** Dims the spinner and the elapsed time. */
  color: boolean;
  /** The time now, in ms. */
  now: () => number;
  /** Calls `restore` before the process ends or is stopped, until the function it returns is called. */
  onStop: (restore: () => void) => () => void;
}

const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const FRAME_MS = 100;

const HIDE_CURSOR = '\x1b[?25l';
const SHOW_CURSOR = '\x1b[?25h';
const ERASE_LINE = '\r\x1b[2K';
const ERASE_TO_END = '\x1b[K';

/** The width of a terminal that does not give one. */
const DEFAULT_COLUMNS = 80;

/** Progress without a terminal: one line per progress step, written when it starts. There is nothing to clear. */
export function plainProgress(stderr: OutputStream): ProgressOutput {
  return {
    show: ({ before, workflow, after }): void => void stderr.write(`${before}${workflow}${after}\n`),
    clear: () => undefined,
  };
}

/**
 * Progress on a terminal: one line on stderr, redrawn in place, with a spinner, the current progress step and its
 * elapsed time. While the line is on screen the cursor is hidden, and a write to stdout or stderr by the author's code
 * (workflow files, smoke hooks) prints above it. `clear` undoes all of it, so a question or the final output is written
 * as if there had been no line; the next `show` brings it back.
 */
export function liveProgress({ stdout, stderr, color, now, onStop }: LiveProgressOptions): ProgressOutput {
  let step: { text: ProgressText; startedAt: number } | undefined;
  let frame = 0;
  let printing = false;
  let release = (): void => undefined;
  let write = (text: string): void => void stderr.write(text);

  const draw = (): void => {
    if (step !== undefined) {
      const seconds = Math.max(0, Math.floor((now() - step.startedAt) / 1_000));
      // One column stays free: a line that fills the width makes some terminals wrap.
      const width = Math.max(1, (stderr.columns || DEFAULT_COLUMNS) - 1);
      write(`\r${liveLine(step.text, { spinner: FRAMES[frame % FRAMES.length] ?? '', elapsed: elapsed(seconds), width, color })}${ERASE_TO_END}`);
    }
  };

  /** Runs `print`, a write of `chunk` by other code, with the line out of the way. */
  const printAbove = (stream: OutputStream, chunk: unknown, print: () => unknown): unknown => {
    // A stream redirected to a file does not touch the line. A nested write is already out of its way.
    if (step === undefined || printing || stream.isTTY !== true) {
      return print();
    }
    printing = true;
    write(ERASE_LINE);
    try {
      return print();
    } finally {
      printing = false;
      if (!endsLine(chunk)) {
        write('\n');
      }
      draw();
    }
  };

  const start = (): void => {
    const original = stderr.write;
    write = (text): void => void Reflect.apply(original, stderr, [text]);
    write(HIDE_CURSOR);
    const restoreStreams = [stdout, stderr].map((stream) => interceptWrites(stream, (chunk, print) => printAbove(stream, chunk, print)));
    const timer = setInterval(() => {
      frame += 1;
      draw();
    }, FRAME_MS);
    timer.unref();
    const forgetStop = onStop(clear);
    release = (): void => {
      clearInterval(timer);
      forgetStop();
      restoreStreams.forEach((restore) => restore());
    };
  };

  const clear = (): void => {
    if (step === undefined) {
      return;
    }
    step = undefined;
    write(`${ERASE_LINE}${SHOW_CURSOR}`);
    release();
  };

  return {
    show: (text): void => {
      const starting = step === undefined;
      step = { text, startedAt: now() };
      if (starting) {
        start();
      }
      draw();
    },
    clear,
  };
}

/** Sends every write to `stream` through `around`, until the function it returns is called. */
function interceptWrites(stream: OutputStream, around: (chunk: unknown, print: () => unknown) => unknown): () => void {
  const original = stream.write;
  const intercepted = new Proxy(original, {
    apply: (target, self, args: unknown[]): unknown => around(args[0], () => Reflect.apply(target, self, args)),
  });
  stream.write = intercepted;
  return () => {
    // Other code may have replaced it since: its version stays, and the one here lets everything through.
    if (stream.write === intercepted) {
      stream.write = original;
    }
  };
}

/** True when the terminal is at the start of a line after `chunk`. */
function endsLine(chunk: unknown): boolean {
  const text = typeof chunk === 'string' ? chunk : chunk instanceof Uint8Array ? Buffer.from(chunk).toString('utf8') : '';
  const visible = stripVTControlCharacters(text);
  return visible === '' || visible.endsWith('\n');
}

/** An elapsed time: `42s`, then `1m 05s` from one minute on. */
function elapsed(seconds: number): string {
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
}

/**
 * `⠋ Smoke testing orders (2/5) 42s`, in `width` columns at most: the workflow name is shortened with `…` first, so the
 * count and the time stay, and when that is not enough the whole line is cut. Only ASCII but for the spinner and `…`, so
 * a character is a column.
 */
function liveLine(
  { before, workflow, after }: ProgressText,
  { spinner, elapsed: time, width, color }: { spinner: string; elapsed: string; width: number; color: boolean },
): string {
  const room = width - `${spinner} ${before}${after} ${time}`.length;
  const name = workflow.length > room && room >= 1 ? `${workflow.slice(0, room - 1)}…` : workflow;
  const dim = (text: string): string => (color && text !== '' ? styleText('dim', text, { validateStream: false }) : text);
  const head = spinner.slice(0, width);
  const text = ` ${before}${name}${after} `.slice(0, width - head.length);
  const tail = time.slice(0, width - head.length - text.length);
  return `${dim(head)}${text}${dim(tail)}`;
}
