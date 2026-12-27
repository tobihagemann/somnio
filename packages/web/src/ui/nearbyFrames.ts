import { TOWN_SECTOR } from '@somnio/core';
import type { Point } from '@somnio/core';
import type { Outfit } from '@somnio/protocol';
import { outdoorDoorOf } from './mapMarks';
import { t } from '@/i18n';
import type { DeviceRect } from '@/scene/portraits';
import type { WorldScene } from '@/scene/worldScene';
import { element, isHidden, setHidden } from './dom';
import { setTip } from './hudTooltip';
import { NearbyPlaces } from './nearbyPlaces';
import type { NearbyScreen, NearbySize } from './nearbyPlaces';
import { readFlag, writeFlag } from './storedFlag';
import { EffectRow, healthReading, levelChip, portraitSlot, shareBar, showLevel, showShare } from './unitFrames';
import type { FramedEntity } from './unitFrames';

const OPEN_KEY = 'somnio.nearby.open';

/** What a frame shows of its dreamer. */
type FramedDreamer = Pick<FramedEntity, 'entity' | 'health' | 'effects'>;

/** The other dreamers as the player has them round them now. */
export interface NearbyView {
  /** Where the player stands, and the sector and the space that is in. */
  from: Point;
  sector: string;
  spaceId: string;
  /** Where every other dreamer the game shows stands, by entity id. */
  dreamers: ReadonlyMap<string, Point>;
  /** One of them as their frame shows them. */
  framed: (entityId: string) => FramedDreamer;
  target: string | undefined;
}

/** What the scene says of the body a still would show: whether it is drawn in all it wears, and whether it holds its head up rather than lying. */
export type StillBodies = Pick<WorldScene, 'isBodyDrawn' | 'holdsHeadUp'>;

/** A still a ring waits for: whose, where on the page it goes, and what takes it from a canvas they were just drawn on, with their head `headUp` there or not. */
export interface StillDue {
  readonly entityId: string;
  readonly ring: HTMLElement;
  keepStill(source: HTMLCanvasElement, drawn: DeviceRect, headUp: boolean): void;
}

/**
 * The dreamers near the player, under a heading that counts them and folds them away: a button for
 * each, a press on which makes them the target, with their name and exact Health, and by how many
 * there are also their picture and level, and their effects. Who has which place, and how large the
 * frames are, is `NearbyPlaces`' to say.
 *
 * The list is folded until the player opens it, a choice kept per browser. In town it folds as they
 * come in, and one opened there stays open through the town's doors until they leave, which changes
 * nothing of the choice kept.
 */
export class NearbyFrames {
  readonly root: HTMLElement;
  private readonly coarse: boolean;
  private readonly onPress: (entityId: string) => void;
  private readonly head: HTMLButtonElement;
  private readonly count = element('span', { className: 'hud-nearby__count' });
  private readonly list = element('div', { className: 'hud-nearby__list', attributes: { 'data-tip-beside': true } });
  private readonly more = element('p', { className: 'hud-nearby__more hidden' });
  private places: NearbyPlaces;
  /** The frame in each place, an empty one's faded out. */
  private standing: NearbyFrame[] = [];
  private size: NearbySize | undefined;
  private shownCounts: string | undefined;
  private spaceId: string | undefined;
  private open = readFlag(OPEN_KEY);
  private inTown = false;
  private openInTown = false;

  constructor(onPress: (entityId: string) => void, coarse: boolean) {
    this.onPress = onPress;
    this.coarse = coarse;
    this.places = new NearbyPlaces(coarse);
    this.head = element('button', {
      className: 'hud-nearby__head',
      attributes: { type: 'button' },
      children: [
        element('span', { text: t('Nearby') }),
        this.count,
        element('span', { className: 'hud-nearby__chevron', attributes: { 'aria-hidden': 'true' } }),
      ],
    });
    this.head.addEventListener('click', () => {
      if (this.inTown) this.openInTown = !this.openInTown;
      else {
        this.open = !this.open;
        writeFlag(OPEN_KEY, this.open);
      }
      this.showFold();
    });
    this.root = element('section', {
      className: 'hud-nearby hidden',
      attributes: { 'aria-label': t('Nearby') },
      children: [this.head, this.list, this.more],
    });
    this.showFold();
  }

  /** Follows who is near now, each frame, folded or not, since the places empty and the frames grow back with time. */
  follow(view: NearbyView, screen: NearbyScreen, nowMs: number): void {
    const inTown = isInTown(view.sector);
    if (inTown !== this.inTown) {
      this.inTown = inTown;
      this.openInTown = false;
      this.showFold();
    }
    if (view.spaceId !== this.spaceId) {
      this.spaceId = view.spaceId;
      this.places.enterSpace();
    }
    const { size, places, count, more } = this.places.update(view.dreamers, view.from, screen, nowMs);
    if (size !== this.size) {
      this.size = size;
      this.root.dataset['size'] = size;
    }
    const counts = `${count} ${more}`;
    if (counts !== this.shownCounts) {
      this.shownCounts = counts;
      this.count.textContent = String(count);
      this.more.textContent = t('+%@ more', String(more));
      setHidden(this.more, more === 0);
      setHidden(this.root, count === 0);
    }
    this.stand(places);
    if (this.folded) return;
    for (const frame of this.standing) if (frame.holder !== undefined) frame.render(view.framed(frame.holder), view.target === frame.holder, nowMs);
  }

  /** Lets go of who was near and of a list opened in town, as another dreamer is played. */
  forget(): void {
    this.places = new NearbyPlaces(this.coarse);
    this.inTown = false;
    this.openInTown = false;
    this.stand([]);
    this.shownCounts = undefined;
    setHidden(this.root, true);
    this.showFold();
  }

  /** Who holds each place, by entity id, `undefined` for an empty one, how large the frames are, `undefined` before the first `follow`, and whether the list is folded away. */
  get laidOut(): { places: readonly (string | undefined)[]; size: NearbySize | undefined; folded: boolean } {
    return { places: this.standing.map(({ holder }) => holder), size: this.size, folded: this.folded };
  }

  /** The next ring that waits for a still, the first in its place whose dreamer can be taken as `bodies` has them now. */
  stillDue(bodies: StillBodies): StillDue | undefined {
    if (this.folded || this.size !== 'portrait' || isHidden(this.root)) return undefined;
    return this.standing.find((frame) => frame.awaitsStill(bodies));
  }

  private get folded(): boolean {
    return this.inTown ? !this.openInTown : !this.open;
  }

  private showFold(): void {
    this.root.classList.toggle('hud-nearby--folded', this.folded);
    this.head.setAttribute('aria-expanded', String(!this.folded));
  }

  /**
   * Stands each dreamer's frame in their place. A dreamer keeps their frame while the places are packed,
   * so a press begun on it never lands on another's, and an empty place keeps the frame of who left it.
   */
  private stand(places: readonly (string | undefined)[]): void {
    const { standing } = this;
    if (places.length === standing.length && standing.every(({ holder }, index) => holder === places[index])) return;
    const known = new Map(standing.map((frame) => [frame.entityId, frame]));
    this.standing = places.map((holder, index) => {
      if (holder !== undefined) return known.get(holder) ?? new NearbyFrame(holder, this.onPress, this.coarse);
      const left = standing[index];
      return left === undefined || places.includes(left.entityId) ? new NearbyFrame('', this.onPress, this.coarse) : left;
    });
    this.standing.forEach((frame, index) => {
      frame.setGone(places[index] === undefined);
      const at = this.list.children[index];
      if (at === undefined) this.list.append(frame.root);
      else if (at !== frame.root) at.replaceWith(frame.root);
    });
    while (this.list.children.length > places.length) this.list.lastElementChild!.remove();
  }
}

/** One dreamer's frame. */
class NearbyFrame implements StillDue {
  readonly root: HTMLButtonElement;
  readonly entityId: string;
  readonly ring = portraitSlot();
  private readonly still = element('canvas', { className: 'hud-nearby__still' });
  private readonly chip = levelChip(this.ring);
  private readonly name = element('span', { className: 'hud-nearby__name' });
  private readonly health = shareBar('health');
  /** Right of the frame, on a mouse alone. */
  private readonly effects: EffectRow | undefined;
  private shown: { name: string; level: number | undefined; health: number; outfit: Outfit | undefined; targeted: boolean } | undefined;
  private shownEffects: FramedDreamer['effects'] | undefined;
  /** What the dreamer wore as their still was taken, and whether they held their head up. */
  private stillOf: { outfit: Outfit | undefined; headUp: boolean } | undefined;
  private gone = false;

  constructor(entityId: string, onPress: (entityId: string) => void, coarse: boolean) {
    this.entityId = entityId;
    this.ring.prepend(this.still);
    // The browser hands back a canvas whose context it lost blank.
    this.still.addEventListener('contextrestored', () => {
      this.stillOf = undefined;
    });
    this.effects = coarse ? undefined : new EffectRow();
    this.root = element('button', {
      className: 'hud-nearby__one',
      attributes: { type: 'button' },
      children: [
        this.ring,
        element('span', { className: 'hud-nearby__plate', children: [this.name, this.health.root] }),
        ...(this.effects === undefined ? [] : [this.effects.root]),
      ],
    });
    this.root.addEventListener('click', () => onPress(entityId));
    setTip(this.root, () => {
      const { name = '', level, health = 0 } = this.shown ?? {};
      return { title: level === undefined ? name : t('Level %1$@ %2$@', String(level), name), lines: [healthReading(health)] };
    });
  }

  /** Who holds the frame's place, or `undefined` once they have gone from it. */
  get holder(): string | undefined {
    return this.gone ? undefined : this.entityId;
  }

  /** Whether a still is to be taken: the first one, one in what they wear now, or one upright in place of one that shows them lying. */
  awaitsStill(bodies: StillBodies): boolean {
    const { shown, stillOf, entityId } = this;
    if (this.gone || shown === undefined) return false;
    if (stillOf !== undefined && stillOf.outfit === shown.outfit && (stillOf.headUp || !bodies.holdsHeadUp(entityId))) return false;
    return bodies.isBodyDrawn(entityId);
  }

  setGone(gone: boolean): void {
    this.gone = gone;
    this.root.inert = gone;
    this.root.classList.toggle('hud-nearby__one--gone', gone);
  }

  /** It runs on every frame for each dreamer near, so it touches what changed alone. */
  render({ entity: { name, level, outfit }, health, effects }: FramedDreamer, targeted: boolean, nowMs: number): void {
    const { shown } = this;
    if (name !== shown?.name) this.name.textContent = name;
    if (level !== shown?.level) showLevel(this.chip, level);
    if (health !== shown?.health) showShare(this.health, health, healthReading(health));
    if (targeted !== shown?.targeted) this.root.setAttribute('aria-pressed', String(targeted));
    this.shown = { name, level, health, outfit, targeted };
    if (effects === this.shownEffects) this.effects?.tick(nowMs);
    else this.effects?.render(effects, nowMs);
    this.shownEffects = effects;
  }

  keepStill(source: HTMLCanvasElement, { x, y, width, height }: DeviceRect, headUp: boolean): void {
    const context = this.still.getContext('2d');
    if (context === null) return;
    this.stillOf = { outfit: this.shown?.outfit, headUp };
    Object.assign(this.still, { width, height });
    // The drawing buffer counts from the bottom.
    context.drawImage(source, x, source.height - y - height, width, height, 0, 0, width, height);
  }
}

/** Whether a sector is Edaria, or a room its doors lead to. */
function isInTown(sector: string): boolean {
  return sector === TOWN_SECTOR || outdoorDoorOf(sector)?.sector === TOWN_SECTOR;
}
