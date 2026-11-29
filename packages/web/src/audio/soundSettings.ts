/**
 * The volume settings, kept per browser in `localStorage` with every access guarded, as
 * `client/sessionStore.ts` guards its own: access throws in a sandboxed iframe and when the user
 * blocks site data.
 */
import { safeLocalStorage } from '@/client/sessionStore';
import type { SessionStorageLike } from '@/client/sessionStore';

/** Each level from 0 (silent) to 1 (full), and whether the sound is muted whatever they say. */
export interface SoundSettings {
  master: number;
  music: number;
  ambience: number;
  effects: number;
  muted: boolean;
}

export const SOUND_LEVELS = ['master', 'music', 'ambience', 'effects'] as const;
export type SoundLevel = (typeof SOUND_LEVELS)[number];

export const DEFAULT_SOUND_SETTINGS: Readonly<SoundSettings> = { master: 1, music: 1, ambience: 1, effects: 1, muted: false };

const STORAGE_KEY = 'somnio.sound';

/** The quietest a level above 0 plays, in dB. */
const QUIETEST_LEVEL_DB = -40;

/**
 * The settings last written this session, held in memory so they survive a blocked write. Only the
 * production path (no explicit `storage`) touches it, so a test's storage stays its own.
 */
let sessionSettings: SoundSettings | undefined;

/** The saved settings, each field that is missing or not valid at its default. */
export function readSoundSettings(storage?: Pick<SessionStorageLike, 'getItem'>): SoundSettings {
  if (storage === undefined && sessionSettings !== undefined) return { ...sessionSettings };
  return settingsOf(readItem(storage ?? safeLocalStorage()));
}

export function writeSoundSettings(settings: SoundSettings, storage?: Pick<SessionStorageLike, 'setItem'>): void {
  if (storage === undefined) sessionSettings = { ...settings };
  try {
    (storage ?? safeLocalStorage())?.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // A blocked store loses only persistence across sessions; the in-memory value above holds.
  }
}

/** The gain a level plays at: from −40 dB just above 0 to 0 dB at 1, and silence at 0. */
export function levelGain(level: number): number {
  return level <= 0 ? 0 : dbGain(QUIETEST_LEVEL_DB * (1 - Math.min(level, 1)));
}

export function dbGain(db: number): number {
  return 10 ** (db / 20);
}

function settingsOf(raw: string | null): SoundSettings {
  const settings = { ...DEFAULT_SOUND_SETTINGS };
  let parsed: unknown;
  try {
    parsed = raw === null ? undefined : JSON.parse(raw);
  } catch {
    return settings;
  }
  if (typeof parsed !== 'object' || parsed === null) return settings;
  const record = parsed as Record<string, unknown>;
  for (const level of SOUND_LEVELS) {
    const value = record[level];
    if (typeof value === 'number' && value >= 0 && value <= 1) settings[level] = value;
  }
  if (typeof record['muted'] === 'boolean') settings.muted = record['muted'];
  return settings;
}

function readItem(storage: Pick<SessionStorageLike, 'getItem'> | undefined): string | null {
  try {
    return storage?.getItem(STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}
