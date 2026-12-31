import type { WorldEntityKind } from '@somnio/core';
import type { Service } from '@somnio/protocol';
import type { PressTarget } from '@/scene/worldScene';
import { preloadPictures } from './framePictures';

/** The gauntlet's shapes, each the class `cursor-<name>` of `hud.css` but the fist, which `showFist` puts over the whole page. */
export const CURSOR_PICTURES = {
  point: '/assets/UI/Cursors/point.png 1x, /assets/UI/Cursors/point-2x.png 2x',
  open: '/assets/UI/Cursors/open.png 1x, /assets/UI/Cursors/open-2x.png 2x',
  fist: '/assets/UI/Cursors/fist.png 1x, /assets/UI/Cursors/fist-2x.png 2x',
  attack: '/assets/UI/Cursors/attack.png 1x, /assets/UI/Cursors/attack-2x.png 2x',
  talk: '/assets/UI/Cursors/talk.png 1x, /assets/UI/Cursors/talk-2x.png 2x',
  notice: '/assets/UI/Cursors/notice.png 1x, /assets/UI/Cursors/notice-2x.png 2x',
  door: '/assets/UI/Cursors/door.png 1x, /assets/UI/Cursors/door-2x.png 2x',
  stool: '/assets/UI/Cursors/stool.png 1x, /assets/UI/Cursors/stool-2x.png 2x',
  chest: '/assets/UI/Cursors/chest.png 1x, /assets/UI/Cursors/chest-2x.png 2x',
};
export type CursorShape = keyof typeof CURSOR_PICTURES;
export type CursorName = Exclude<CursorShape, 'fist'>;

/** How wide and tall every picture is, in CSS px. */
export const CURSOR_SIZE = 48;

/** The point each shape points at, in CSS px from its picture's top left, as `hud.css` gives it to the browser. */
export const HOTSPOTS: Readonly<Record<CursorShape, readonly [x: number, y: number]>> = {
  point: [3, 3],
  open: [26, 28],
  fist: [26, 28],
  attack: [4, 2],
  talk: [5, 2],
  notice: [4, 6],
  door: [6, 8],
  stool: [6, 8],
  chest: [12, 4],
};

/** The cursor over what a press on the play field would land on, saying what a mouse's left press does there. `service` is a fixture's. */
export function cursorFor(target: PressTarget | undefined, entityKind: WorldEntityKind | undefined, service: Service | undefined): CursorName {
  switch (target?.kind) {
    case 'loot':
    case 'thing':
      return 'open';
    case 'entity':
      return entityKind === 'monster' ? 'attack' : entityKind === 'npc' ? 'talk' : 'point';
    case 'fixture':
      return service === 'chest' ? 'chest' : 'notice';
    case 'seat':
      return 'stool';
    case 'door':
      return 'door';
    // A sight's tip says all it has to, so the cursor stays the ground's.
    case 'sight':
    case 'ground':
    case undefined:
      return 'point';
  }
}

/** Closes the gauntlet over the whole page while a press holds something. A finger has none. */
export function showFist(pointerType: string): void {
  if (pointerType !== 'touch') document.documentElement.classList.add('hud-grabbing');
}

export function hideFist(): void {
  document.documentElement.classList.remove('hud-grabbing');
}

/** Loads every shape ahead, since the browser shows its own arrow until a cursor's picture is in. */
export function preloadCursors(): void {
  preloadPictures(Object.values(CURSOR_PICTURES));
}
