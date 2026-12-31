import type { ItemInstance } from '@somnio/core';
import type { GearWorn } from '@/client';
import { t } from '@/i18n';
import { element, isHidden, setHidden } from './dom';
import { HUD_ICONS, glyph } from './hudIcons';
import { itemTitle } from './itemText';

/** How long the notice stands, in ms. */
export const WEAR_NOTICE_MS = 6500;

/**
 * What says over the belt, or at a phone's top edge, that a fall wore gear out or nearly so: an anvil, in
 * red once a piece is worn out, and a line for each of the two. It is timed on the HUD's clock, and
 * waits while something else has its place, its time standing still.
 */
export class WearNotice {
  readonly root: HTMLElement;
  private readonly lines: HTMLElement;
  /** What of its time is left, and the tick it was counted from last. */
  private leftMs = 0;
  private tickedAtMs = 0;

  constructor() {
    this.lines = element('div', { attributes: { role: 'status' } });
    this.root = element('div', { className: 'fantasy-panel fantasy-panel--thin hud-wear-notice hidden', children: [glyph(HUD_ICONS.anvil), this.lines] });
  }

  show({ gone, low }: GearWorn, nowMs: number): void {
    const said = [...(gone.length === 0 ? [] : [goneLine(gone)]), ...(low.length === 0 ? [] : [lowLine(low)])];
    this.lines.replaceChildren(...said.map((text) => element('p', { text })));
    this.root.classList.toggle('hud-wear-notice--gone', gone.length > 0);
    this.leftMs = WEAR_NOTICE_MS;
    this.tickedAtMs = nowMs;
  }

  /** `waits` says whether something else has its place. */
  tick(nowMs: number, waits: boolean): void {
    if (!waits && !isHidden(this.root)) this.leftMs -= nowMs - this.tickedAtMs;
    this.tickedAtMs = nowMs;
    setHidden(this.root, waits || this.leftMs <= 0);
  }

  hide(): void {
    this.leftMs = 0;
    setHidden(this.root, true);
  }
}

function goneLine(gone: readonly ItemInstance[]): string {
  return gone.length === 1
    ? t('Your %@ wore out and adds nothing until repaired.', itemTitle(gone[0]!))
    : t('%@ pieces of your gear are worn out. They add nothing until they are repaired.', String(gone.length));
}

function lowLine(low: readonly ItemInstance[]): string {
  return low.length === 1
    ? t('Your %@ will soon be worn out. Any trader repairs gear.', itemTitle(low[0]!))
    : t('%@ pieces of your gear are nearly worn out. Any trader repairs them.', String(low.length));
}
