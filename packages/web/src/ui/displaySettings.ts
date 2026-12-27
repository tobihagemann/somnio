/** What of the HUD the player keeps on the screen, kept per browser in `localStorage` with every access guarded, as `audio/soundSettings.ts` guards its own. */
import { safeLocalStorage } from '@/client/sessionStore';
import type { SessionStorageLike } from '@/client/sessionStore';

export interface DisplaySettings {
  /** Whether the small map stands in its corner. */
  smallMap: boolean;
}

const DEFAULT_DISPLAY_SETTINGS: Readonly<DisplaySettings> = { smallMap: true };

const STORAGE_KEY = 'somnio.display';

/** The saved settings, each field that is missing or not valid at its default. */
export function readDisplaySettings(storage: Pick<SessionStorageLike, 'getItem'> | undefined = safeLocalStorage()): DisplaySettings {
  try {
    const saved: unknown = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null');
    const smallMap = typeof saved === 'object' && saved !== null && 'smallMap' in saved ? saved.smallMap : undefined;
    return typeof smallMap === 'boolean' ? { smallMap } : { ...DEFAULT_DISPLAY_SETTINGS };
  } catch {
    return { ...DEFAULT_DISPLAY_SETTINGS };
  }
}

export function writeDisplaySettings(settings: DisplaySettings, storage: Pick<SessionStorageLike, 'setItem'> | undefined = safeLocalStorage()): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // A choice that cannot be kept holds for this page alone.
  }
}
