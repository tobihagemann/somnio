import { onTestFinished } from 'vitest';
import type { AppShell } from '@/ui';

/**
 * Hands `shell` back, disposed once the test that built it has finished, failed or not, so its
 * listeners, viewport watcher and timers reach no later test.
 */
export function ownShell(shell: AppShell): AppShell {
  onTestFinished(() => shell.dispose());
  return shell;
}
