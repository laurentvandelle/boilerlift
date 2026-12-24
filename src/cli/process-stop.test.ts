import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { onProcessStop } from '#src/cli/process-stop';

/** Listens for a stop, for one test, with `process.kill` recorded in `events` instead of sent. */
function listening(): { events: string[]; forget: () => void } {
  const events: string[] = [];
  const kill = vi.spyOn(process, 'kill').mockImplementation((_pid, signal) => {
    events.push(`kill ${String(signal)}`);
    return true;
  });
  const forget = onProcessStop(() => events.push('restore'));
  onTestFinished(() => {
    forget();
    kill.mockRestore();
  });
  return { events, forget };
}

describe('onProcessStop', () => {
  test.each(['SIGINT', 'SIGTERM'] as const)('Should restore, then end the process with the same signal, when it receives %s', (signal) => {
    const others = process.listenerCount(signal);
    const { events } = listening();

    process.emit(signal, signal);

    expect([events, process.listenerCount(signal)]).toEqual([['restore', `kill ${signal}`], others]);
  });

  test('Should leave the signal to the code of the author when it handles it', () => {
    const { events } = listening();
    const handler = (): void => void events.push('author');
    process.on('SIGINT', handler);
    onTestFinished(() => void process.off('SIGINT', handler));

    process.emit('SIGINT', 'SIGINT');

    expect(events).toEqual(['author']);
  });

  test('Should listen to nothing more when it is told to forget', () => {
    const before = ['exit', 'SIGINT', 'SIGTERM'].map((event) => process.listenerCount(event));
    const { forget } = listening();

    forget();

    expect(['exit', 'SIGINT', 'SIGTERM'].map((event) => process.listenerCount(event))).toEqual(before);
  });
});
