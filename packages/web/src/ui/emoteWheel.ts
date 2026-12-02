import { EMOTE_POSES, clamp } from '@somnio/core';
import { EMOTES } from '@somnio/protocol';
import type { Emote, Pose, Posture } from '@somnio/protocol';
import { t } from '@/i18n';
import { element, isHidden, setHidden } from './dom';
import { HUD_ICONS, glyph } from './hudIcons';
import type { HUDGlyph } from './hudIcons';

/**
 * The emotes as a mouse reaches them, on a wheel round the player's body held open by E, and as a
 * finger does, on the ≡ sheet's Emotes window of the same choices. Every choice keeps its place,
 * and both follow how the player's own body stands: Stand up takes the place of the pose it holds,
 * and Sheathe turns to Draw while the hands are put away.
 */

/** Held, it opens the wheel. Let go, it does the choice the pointer points at. */
export const EMOTE_WHEEL_KEY = 'e';

/** Sits on the floor, and stands up out of any pose. */
export const SIT_KEY = 'x';

/** Puts away what the hands hold, or draws it again. A German keyboard swaps Y and Z, so the key beside X is bound by both letters. */
export const SHEATHE_KEYS: readonly string[] = ['y', 'z'];

/** What a choice on the wheel or in the window does: an emote, standing up, or putting away or drawing what the hands hold. */
export type EmoteChoice = Emote | 'stand' | 'sheathe' | 'draw';

/** Each choice's name, a thunk so `t` runs in the locale of the moment, and its glyph. */
const CHOICES: Record<EmoteChoice, { label: () => string; art: HUDGlyph }> = {
  stand: { label: () => t('Stand up'), art: HUD_ICONS.stand },
  wave: { label: () => t('Wave'), art: HUD_ICONS.wave },
  cheer: { label: () => t('Cheer'), art: HUD_ICONS.cheer },
  sit: { label: () => t('Sit'), art: HUD_ICONS.sit },
  lie: { label: () => t('Lie down'), art: HUD_ICONS.lie },
  pushups: { label: () => t('Push-ups'), art: HUD_ICONS.pushups },
  situps: { label: () => t('Sit-ups'), art: HUD_ICONS.situps },
  sheathe: { label: () => t('Sheathe'), art: HUD_ICONS.sheathe },
  draw: { label: () => t('Draw'), art: HUD_ICONS.draw },
};

/**
 * The choices for a body that stands as `posture` says, `undefined` standing with its hands drawn, in
 * the order they are offered: the emotes, then Sheathe or Draw. While posed, Stand up takes the place
 * of the emote whose pose the body holds (`standsIn`).
 */
export function emoteChoices(posture: Posture | undefined): EmoteChoice[] {
  const standing = standsIn(posture?.pose);
  return [...EMOTES.map((emote): EmoteChoice => (emote === standing ? 'stand' : emote)), posture?.sheathed === true ? 'draw' : 'sheathe'];
}

/** The emote whose place Stand up takes while the body holds `pose`: the one that takes it, and Sit for a seat, which no emote takes. */
function standsIn(pose: Pose | undefined): Emote | undefined {
  if (pose === undefined) return undefined;
  return pose === 'seated' ? 'sit' : EMOTES.find((emote) => EMOTE_POSES[emote] === pose);
}

/** A choice drawn as its glyph over its name. */
function choiceNodes(choice: EmoteChoice): HTMLElement[] {
  const { label, art } = CHOICES[choice];
  return [glyph(art), element('span', { text: label() })];
}

/**
 * The wheel's sizes, in px: how far the spokes stand from the middle, half a spoke, and the hub,
 * inside which the pointer points at nothing. Half a spoke and the hub mirror `.hud-wheel__spoke` and
 * `.hud-wheel__hub` in `hud.css`.
 */
const WHEEL = { radius: 118, spokeHalf: 37, hub: 46 } as const;

/** A spoke of the wheel, and the direction it stands in from the middle, in radians clockwise on the page from the right. */
interface Spoke {
  choice: EmoteChoice;
  node: HTMLElement;
  angle: number;
}

/**
 * The wheel, a ring of round spokes round the player's body with a hub that chooses nothing. It
 * takes no pointer: the spoke lit is the one whose direction from the middle lies nearest the
 * pointer's, once the pointer has moved since the wheel opened and stands outside the hub.
 */
export class EmoteWheel {
  readonly root: HTMLElement;
  private readonly spokeLayer: HTMLElement;
  private spokes: Spoke[] = [];
  private shown: string | undefined;
  private centre = { x: 0, y: 0 };
  /** Where the pointer was last seen on the page since the wheel opened. */
  private pointer: { x: number; y: number } | undefined;
  private lit: EmoteChoice | undefined;

  constructor() {
    this.spokeLayer = element('div');
    this.root = element('div', {
      className: 'hud-wheel hidden',
      attributes: { role: 'group', 'aria-label': t('Emotes') },
      children: [
        element('div', { className: 'hud-wheel__ring', attributes: { 'aria-hidden': 'true' } }),
        element('div', { className: 'hud-wheel__hub', text: t('Let go of E to choose') }),
        this.spokeLayer,
      ],
    });
  }

  get isOpen(): boolean {
    return !isHidden(this.root);
  }

  /** Opens round a point of the page, kept whole inside the window, with nothing lit until the pointer moves. */
  open(at: { x: number; y: number }, choices: readonly EmoteChoice[]): void {
    const reach = WHEEL.radius + WHEEL.spokeHalf;
    this.centre = { x: clamp(at.x, reach, window.innerWidth - reach), y: clamp(at.y, reach, window.innerHeight - reach) };
    this.root.style.left = `${this.centre.x}px`;
    this.root.style.top = `${this.centre.y}px`;
    this.pointer = undefined;
    this.render(choices);
    this.light();
    setHidden(this.root, false);
  }

  /** The spokes for these choices, rebuilt only when they changed, each at its place clockwise from the top. */
  render(choices: readonly EmoteChoice[]): void {
    const shown = choices.join();
    if (shown === this.shown) return;
    this.shown = shown;
    this.spokes = choices.map((choice, index) => {
      const angle = -Math.PI / 2 + (index * 2 * Math.PI) / choices.length;
      const node = element('div', { className: 'hud-wheel__spoke', attributes: { 'data-choice': choice }, children: choiceNodes(choice) });
      node.style.left = `${Math.cos(angle) * WHEEL.radius}px`;
      node.style.top = `${Math.sin(angle) * WHEEL.radius}px`;
      return { choice, node, angle };
    });
    this.spokeLayer.replaceChildren(...this.spokes.map(({ node }) => node));
    this.light();
  }

  /** Follows the pointer at a point of the page while the wheel is open. */
  pointAt(x: number, y: number): void {
    if (!this.isOpen) return;
    this.pointer = { x, y };
    this.light();
  }

  /** Closes the wheel, answering the choice lit as it closed, if any. */
  close(): EmoteChoice | undefined {
    const chosen = this.lit;
    setHidden(this.root, true);
    this.pointer = undefined;
    this.light();
    return chosen;
  }

  private light(): void {
    this.lit = this.pointedAt();
    for (const { choice, node } of this.spokes) node.classList.toggle('hud-wheel__spoke--lit', choice === this.lit);
  }

  private pointedAt(): EmoteChoice | undefined {
    if (this.pointer === undefined) return undefined;
    const dx = this.pointer.x - this.centre.x;
    const dy = this.pointer.y - this.centre.y;
    if (Math.hypot(dx, dy) < WHEEL.hub) return undefined;
    const pointing = Math.atan2(dy, dx);
    const apart = (angle: number): number => Math.abs(Math.atan2(Math.sin(pointing - angle), Math.cos(pointing - angle)));
    let nearest: Spoke | undefined;
    for (const spoke of this.spokes) if (nearest === undefined || apart(spoke.angle) < apart(nearest.angle)) nearest = spoke;
    return nearest?.choice;
  }
}

/** The finger's Emotes window's choices, two to a row, each done by a tap while the window stays open. */
export class EmoteGrid {
  readonly root: HTMLElement;
  private readonly onChoose: (choice: EmoteChoice) => void;
  private shown: string | undefined;

  constructor(onChoose: (choice: EmoteChoice) => void) {
    this.onChoose = onChoose;
    this.root = element('div', { className: 'hud-emotes' });
  }

  /** The buttons for these choices, kept while they are unchanged, so a tap is never lost to a repaint. */
  render(choices: readonly EmoteChoice[]): void {
    const shown = choices.join();
    if (shown === this.shown) return;
    this.shown = shown;
    this.root.replaceChildren(
      ...choices.map((choice) => {
        const node = element('button', {
          className: `fantasy-button hud-emote${choice === 'stand' ? ' hud-emote--stand' : ''}`,
          attributes: { type: 'button' },
          children: choiceNodes(choice),
        });
        node.addEventListener('click', () => this.onChoose(choice));
        return node;
      }),
    );
  }
}
