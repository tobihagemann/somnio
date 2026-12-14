import type { MoveKind } from '@somnio/core';
import type { Emote, SpeechKind } from '@somnio/protocol';

/** The commands that pick how a line is spoken, for that line only. `/s` says it as a line with no command would. */
const SPEECH_COMMANDS = new Map<string, SpeechKind>([
  ['w', 'whisper'],
  ['whisper', 'whisper'],
  ['flüstern', 'whisper'],
  ['s', 'say'],
  ['say', 'say'],
  ['sagen', 'say'],
  ['y', 'yell'],
  ['yell', 'yell'],
  ['schreien', 'yell'],
]);

/** The commands that emote, in both languages. */
const EMOTE_COMMANDS = new Map<string, Emote>([
  ['wave', 'wave'],
  ['winken', 'wave'],
  ['cheer', 'cheer'],
  ['jubeln', 'cheer'],
  ['bow', 'bow'],
  ['verbeugen', 'bow'],
  ['salute', 'salute'],
  ['salutieren', 'salute'],
  ['point', 'point'],
  ['zeigen', 'point'],
  ['laugh', 'laugh'],
  ['lachen', 'laugh'],
  ['cry', 'cry'],
  ['weinen', 'cry'],
  ['dance', 'dance'],
  ['tanzen', 'dance'],
  ['kneel', 'kneel'],
  ['knien', 'kneel'],
  ['sit', 'sit'],
  ['sitzen', 'sit'],
  ['lie', 'lie'],
  ['sleep', 'lie'],
  ['liegen', 'lie'],
  ['schlafen', 'lie'],
  ['pushups', 'pushups'],
  ['liegestütze', 'pushups'],
  ['situps', 'situps'],
]);

/** The commands that move another dreamer, the one targeted, in both languages. */
const MOVE_COMMANDS = new Map<string, MoveKind>([
  ['swap', 'swap'],
  ['tauschen', 'swap'],
  ['push', 'push'],
  ['schubsen', 'push'],
  ['drag', 'drag'],
  ['schleppen', 'drag'],
]);

const STAND_COMMANDS = new Set(['stand', 'aufstehen']);
/** The commands that follow the dreamer targeted, or stop following. */
const FOLLOW_COMMANDS = new Set(['follow', 'folgen']);
const LIST_EMOTES_COMMANDS = new Set(['emotes', 'gesten']);

export type ChatInput =
  | { kind: SpeechKind; text: string }
  | { emote: Emote }
  | { move: MoveKind }
  | { follow: true }
  | { stand: true }
  | { listEmotes: true }
  | { unknownCommand: string };

/**
 * What the chat field asks for: a line said plainly, or as the kind its leading command names, an
 * emote, a move on the dreamer targeted, following them or stopping, standing up, or the list of
 * emotes. An emote command, a move command, `/follow`, `/stand`, and `/emotes` ignore what follows
 * them. `undefined` sends nothing: a blank line, a `/` with no command right after it, or a speech
 * command with no text.
 */
export function parseChatInput(raw: string): ChatInput | undefined {
  const line = raw.trim();
  if (!line.startsWith('/')) return line === '' ? undefined : { kind: 'say', text: line };
  const [, command = '', text = ''] = /^\/(\S*)\s*(.*)$/s.exec(line) ?? [];
  if (command === '') return undefined;
  const name = command.toLowerCase();
  const emote = EMOTE_COMMANDS.get(name);
  if (emote !== undefined) return { emote };
  const move = MOVE_COMMANDS.get(name);
  if (move !== undefined) return { move };
  if (FOLLOW_COMMANDS.has(name)) return { follow: true };
  if (STAND_COMMANDS.has(name)) return { stand: true };
  if (LIST_EMOTES_COMMANDS.has(name)) return { listEmotes: true };
  const kind = SPEECH_COMMANDS.get(name);
  if (kind === undefined) return { unknownCommand: `/${command}` };
  return text === '' ? undefined : { kind, text };
}
