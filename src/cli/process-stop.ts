/** The signals that stop a command: Ctrl+C, and the one a supervisor or a CI runner sends. */
const SIGNALS = ['SIGINT', 'SIGTERM'] as const;

/**
 * Calls `restore` when this process exits, for whatever reason, or receives a signal of `SIGNALS`, then lets the signal
 * end it as it would have without a handler. Returns the function that stops listening.
 */
export function onProcessStop(restore: () => void): () => void {
  const onSignal = (signal: NodeJS.Signals): void => {
    // The author's code may handle the signal itself: then it decides what comes next, as without this handler.
    if (process.listenerCount(signal) > 1) {
      return;
    }
    restore();
    forget();
    process.kill(process.pid, signal);
  };
  const forget = (): void => {
    process.off('exit', restore);
    SIGNALS.forEach((signal) => process.off(signal, onSignal));
  };
  process.on('exit', restore);
  SIGNALS.forEach((signal) => process.on(signal, onSignal));
  return forget;
}
