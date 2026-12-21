import { abilityTalent, clamp, experienceToNext, poolShare } from '@somnio/core';
import type { Ability, AbilityId, AbilityRefusal, AttackRefusal, EngageAction, HandNeed } from '@somnio/core';
import type { ProgressionMessage } from '@somnio/protocol';
import { wholeSecondsLeft } from '@/client';
import type { AbilitySlotState, CooldownSpan } from '@/client';
import { abilityName, decimal, t, wholeNumber } from '@/i18n';
import { SVG_NAMESPACE, element, iconButton, setHidden } from './dom';
import { ABILITY_GLYPHS, HUD_ICONS, glyph, showGlyph } from './hudIcons';
import { setTip } from './hudTooltip';
import type { Tip } from './hudTooltip';
import { abilityReach, heldRankLine, pathAbilitySays, talentSays } from './talentText';
import { shareBar, showShare } from './unitFrames';
import type { ShareBar } from './unitFrames';

/**
 * The controls the HUD's belt is built from: the Health and Spirit globes, the Balance meter, slot 1,
 * the ability slots, Walk, and the level bar. A mouse's belt sits at the bottom center; a finger's
 * keeps slot 1 and Walk under the right thumb, and Balance and the level bar near the bottom, left of
 * center.
 */

/**
 * A globe's ring, in a box as wide as the globe: its line, and an arc outside it at the top and at
 * the bottom, as the chrome's borders carry brackets outside their corners. The sides stay bare,
 * where the belt's panel tucks under the globe.
 */
const GLOBE_RING = { size: 110, radius: 54, bracketRadius: 58.5, bracketDegrees: 44 } as const;

function globeRing(): SVGSVGElement {
  const { size, radius, bracketRadius, bracketDegrees } = GLOBE_RING;
  const center = size / 2;
  const point = (degrees: number): string => {
    const radians = (degrees * Math.PI) / 180;
    return `${(center + bracketRadius * Math.cos(radians)).toFixed(2)} ${(center + bracketRadius * Math.sin(radians)).toFixed(2)}`;
  };
  const brackets = [90, 270].map((at) => `M${point(at - bracketDegrees / 2)}A${bracketRadius} ${bracketRadius} 0 0 1 ${point(at + bracketDegrees / 2)}`);
  const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('hud-globe__ring');
  const circle = document.createElementNS(SVG_NAMESPACE, 'circle');
  circle.setAttribute('cx', String(center));
  circle.setAttribute('cy', String(center));
  circle.setAttribute('r', String(radius));
  const arcs = document.createElementNS(SVG_NAMESPACE, 'path');
  arcs.setAttribute('d', brackets.join(''));
  svg.append(circle, arcs);
  return svg;
}

/** A pool as a dark well in a line-art ring, filled flat from the bottom to its share, and showing its number. */
export class PoolGlobe {
  readonly root: HTMLElement;
  private readonly level: HTMLElement;
  private readonly value: HTMLElement;
  private shown: string | undefined;

  constructor(pool: 'health' | 'spirit', label: string) {
    this.level = element('span', { className: 'hud-globe__level' });
    this.value = element('span', { className: 'hud-globe__number' });
    this.root = element('div', {
      className: `hud-globe hud-globe--${pool}`,
      attributes: { role: 'meter', 'aria-label': label, 'aria-valuemin': 0 },
      children: [
        element('span', { className: 'hud-globe__well', children: [this.level] }),
        globeRing(),
        element('span', { className: 'hud-globe__value', attributes: { 'aria-hidden': 'true' }, children: [this.value, element('small', { text: label })] }),
      ],
    });
  }

  render(current: number, max: number): void {
    const shown = JSON.stringify([current, max]);
    if (shown === this.shown) return;
    this.shown = shown;
    this.level.style.height = `${(poolShare(current, max) * 100).toFixed(2)}%`;
    this.value.textContent = String(current);
    this.root.setAttribute('aria-valuenow', String(current));
    this.root.setAttribute('aria-valuemax', String(max));
  }
}

/** The arc across the belt's top, in a box as wide as the belt that it is stretched to. */
const BALANCE_ARC = 'M4 15 Q196 -1 388 15';

/** Balance: a gold arc across a mouse's belt, or a thin bar on a finger's layout. A swing that lands flashes it. */
export class BalanceMeter {
  readonly root: HTMLElement;
  private readonly arcFill: SVGPathElement | undefined;
  private readonly bar: ShareBar | undefined;
  private shown: string | undefined;

  constructor(shape: 'arc' | 'bar') {
    if (shape === 'arc') {
      const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
      svg.setAttribute('viewBox', '0 0 392 18');
      svg.setAttribute('preserveAspectRatio', 'none');
      svg.setAttribute('aria-hidden', 'true');
      svg.classList.add('hud-balance__arc');
      const path = (className: string): SVGPathElement => {
        const node = document.createElementNS(SVG_NAMESPACE, 'path');
        node.setAttribute('d', BALANCE_ARC);
        node.setAttribute('class', className);
        svg.append(node);
        return node;
      };
      path('hud-balance__edge');
      path('hud-balance__track');
      this.arcFill = path('hud-balance__fill');
      this.arcFill.setAttribute('pathLength', '100');
      this.arcFill.setAttribute('stroke-dasharray', '0 200');
      this.arcFill.setAttribute('stroke-opacity', '0');
      this.root = setTip(element('div', { className: 'hud-balance hud-balance--arc', attributes: { role: 'meter', 'aria-valuemin': 0 } }));
      this.root.append(svg);
    } else {
      this.bar = shareBar('hud-bar__fill--balance');
      this.bar.root.removeAttribute('role');
      this.root = setTip(
        element('div', {
          className: 'hud-balance hud-balance--bar',
          attributes: { role: 'meter', 'aria-valuemin': 0 },
          children: [this.bar.root],
        }),
      );
    }
  }

  render(current: number, max: number): void {
    const shown = JSON.stringify([current, max]);
    if (shown === this.shown) return;
    this.shown = shown;
    const share = poolShare(current, max);
    const reading = `${t('Balance')} ${current}/${max}`;
    // The gap runs past the path's end, so the dash is drawn once.
    this.arcFill?.setAttribute('stroke-dasharray', `${(share * 100).toFixed(2)} 200`);
    // An empty pool draws no round cap at all.
    this.arcFill?.setAttribute('stroke-opacity', share > 0 ? '1' : '0');
    if (this.bar !== undefined) showShare(this.bar, share, reading);
    this.root.setAttribute('aria-label', reading);
    this.root.setAttribute('aria-valuenow', String(current));
    this.root.setAttribute('aria-valuemax', String(max));
  }

  /** Flashes what a swing that landed gave back, from the start again for each. */
  flashGivenBack(): void {
    this.root.classList.remove('hud-balance--given-back');
    // Reading the layout ends the animation under way, so adding the class starts it afresh.
    void this.root.offsetWidth;
    this.root.classList.add('hud-balance--given-back');
  }
}

/** What slot 1 looks like: Attack at a nightmare, Mend at a standing dreamer, and Raise at a fallen one. */
export type SlotOneLook = EngageAction | 'raise';

const SLOT_ONE_LABELS: Record<SlotOneLook, () => string> = {
  attack: () => t('Attack'),
  mend: () => t('Mend'),
  raise: () => t('Raise'),
};

/** What keeps slot 1 from attacking the nightmare targeted, as its tip says it. */
function attackRefusalLine(refusal: AttackRefusal): string {
  switch (refusal) {
    case 'hand':
      return handLine('mainHand');
    case 'striking':
      return t('Not while a quest forbids striking');
  }
}

/**
 * Slot 1's toggle, named and drawn for what it does at the target, lit and pressed while it is on,
 * and grayed out while it can do nothing there, keeping its last look then. At a nightmare it cannot
 * attack it looks like Attack, and its tip says why not. It stays one element, its glyph swapped in
 * place, so a click is never lost to a repaint.
 */
export class SlotOneButton {
  readonly root: HTMLButtonElement;
  private readonly glyph: HTMLElement;
  private look: SlotOneLook = 'attack';
  private refusal: AttackRefusal | undefined;
  private shown: string | undefined;

  /** `orb` is a finger's big round button; otherwise a square slot with its key number. */
  constructor(onPress: () => void, orb: boolean) {
    this.glyph = glyph(HUD_ICONS.attack);
    this.root = element('button', {
      className: orb ? 'hud-orb hud-orb--act' : 'fantasy-button hud-slot hud-slot--act',
      attributes: { type: 'button', 'aria-pressed': 'false' },
      children: [...(orb ? [] : [element('span', { className: 'hud-slot__key', text: '1', attributes: { 'aria-hidden': 'true' } })]), this.glyph],
    });
    this.root.addEventListener('click', onPress);
    setTip(this.root, () => ({
      title: SLOT_ONE_LABELS[this.look](),
      ...(orb ? {} : { aside: '1' }),
      ...(this.refusal === undefined ? {} : { warning: attackRefusalLine(this.refusal) }),
    }));
  }

  /** `refusal` is what keeps it from attacking a nightmare targeted, from the `attackRefusal` rule `engageAction` reads. */
  render(engaged: boolean, action: EngageAction | undefined, targetFallen: boolean, refusal: AttackRefusal | undefined): void {
    if (action !== undefined) this.look = action === 'mend' && targetFallen ? 'raise' : action;
    else if (refusal !== undefined) this.look = 'attack';
    this.refusal = refusal;
    const shown = JSON.stringify([engaged, action ?? null, this.look]);
    if (shown === this.shown) return;
    this.shown = shown;
    this.root.setAttribute('aria-pressed', String(engaged));
    this.root.disabled = action === undefined;
    this.root.dataset['look'] = this.look;
    showGlyph(this.glyph, HUD_ICONS[this.look]);
    this.root.setAttribute('aria-label', SLOT_ONE_LABELS[this.look]());
  }
}

/** The key that frees the facing and holds it again. */
export const GAZE_LOCK_KEY = 'f';

/** The key that switches between running and walking. */
export const WALK_KEY = 'r';

/** The key that gathers the player's own drops nearby, one more each press. */
export const PICKUP_KEY = 'g';

/** The key that walks the player on toward where the mouse points, without a press held. */
export const AUTORUN_KEY = 't';

/** The key that lines up behind the target the next nightmare toward where the mouse points, or with no target makes it the target without walking. */
export const CHAIN_TARGET_KEY = 'q';

/**
 * The facing lock's toggle, drawn as the target's ring and lit as its reticle while the facing is held.
 * It is never disabled, since what it holds decides how the next target is faced. It stays one element,
 * its glyph swapped in place.
 */
export class GazeLockButton {
  readonly root: HTMLButtonElement;
  private readonly glyph: HTMLElement;
  private shown: boolean | undefined;

  /** `orb` is a finger's round button; otherwise a square slot with its key. */
  constructor(onPress: () => void, orb: boolean) {
    this.glyph = glyph(HUD_ICONS.gazeFree);
    this.root = element('button', {
      className: orb ? 'hud-orb hud-orb--lock' : 'fantasy-button hud-slot hud-slot--lock',
      attributes: { type: 'button', 'aria-pressed': 'false', 'aria-label': t('Lock facing') },
      children: [
        ...(orb ? [] : [element('span', { className: 'hud-slot__key', text: GAZE_LOCK_KEY.toUpperCase(), attributes: { 'aria-hidden': 'true' } })]),
        this.glyph,
      ],
    });
    this.root.addEventListener('click', onPress);
    setTip(this.root, () => ({ title: t('Lock facing'), ...(orb ? {} : { aside: GAZE_LOCK_KEY.toUpperCase() }) }));
  }

  render(held: boolean): void {
    if (held === this.shown) return;
    this.shown = held;
    this.root.setAttribute('aria-pressed', String(held));
    showGlyph(this.glyph, held ? HUD_ICONS.gazeLocked : HUD_ICONS.gazeFree);
  }
}

/** The Walk toggle, lit while the player walks rather than runs. Its tip says which they do. */
export function walkButton(onPress: () => void, orb: boolean): HTMLButtonElement {
  const node = orb
    ? element('button', { className: 'hud-orb hud-orb--walk', text: t('Walk'), attributes: { type: 'button', 'aria-pressed': 'false' } })
    : element('button', {
        className: 'fantasy-button hud-slot hud-slot--walk',
        attributes: { type: 'button', 'aria-pressed': 'false', 'aria-label': t('Walk') },
        children: [element('span', { className: 'hud-slot__key', text: WALK_KEY.toUpperCase(), attributes: { 'aria-hidden': 'true' } }), glyph(HUD_ICONS.walk)],
      });
  setTip(node, () => ({
    title: t('Walk'),
    ...(orb ? {} : { aside: WALK_KEY.toUpperCase() }),
    lines: [node.getAttribute('aria-pressed') === 'true' ? t('You walk. Press again to run.') : t('You run. Press to walk instead.')],
  }));
  node.addEventListener('click', onPress);
  return node;
}

/** A finger's orb that targets the next nightmare on screen, as Tab does on a keyboard. */
export function nextTargetButton(onPress: () => void): HTMLButtonElement {
  return setTip(iconButton(t('Next target'), glyph(HUD_ICONS.nextTarget), onPress, { className: 'hud-orb hud-orb--next-target' }));
}

/** A finger's orb that gathers the player's own drops nearby, one more each press, as `PICKUP_KEY` does on a keyboard. */
export function pickupButton(onPress: () => void): HTMLButtonElement {
  return setTip(iconButton(t('Pick up'), glyph(HUD_ICONS.pickup), onPress, { className: 'hud-orb hud-orb--pickup' }));
}

/** What a kit needs in hand that the player does not hold. */
function handLine(need: HandNeed): string {
  switch (need) {
    case 'mainHand':
      return t('Needs a weapon or an empty main hand');
    case 'moonstone':
      return t('Needs the Moonstone in your off hand');
    case 'focus':
      return t('Needs a wand or a staff in your off hand');
    case 'shield':
      return t('Needs a shield in your off hand');
    case 'twoWeapons':
      return t('Needs a weapon in each hand');
    case 'moonblade':
      return t('Needs a weapon and the Moonstone');
  }
}

/**
 * What keeps an ability from acting, where the player can do something about it. A belt slot holds
 * only a taught ability, and shows its cooldown itself.
 */
function refusalLine(used: Ability, refusal: AbilityRefusal): string | undefined {
  switch (refusal) {
    case 'fallen':
      return t('Not while fallen');
    case 'channeling':
      return t('Not while channeling');
    case 'dragging':
      return t('Not while dragging');
    case 'hand':
      return handLine(used.hand);
    case 'cost':
      return t('Not enough Spirit');
    case 'recipient':
      if (used.aim === 'enemy') return t('Target a nightmare in range');
      return used.aim === 'ally' ? t('Your target has fallen or is out of range') : undefined;
    case 'wall':
      return t('A wall is in the way.');
    case 'summoned':
      return t('Your Shade is already here');
    case 'unsummoned':
      return t('Call your Shade first');
    case 'untaught':
    case 'notOnBar':
    case 'cooldown':
      return undefined;
  }
}

/**
 * What an ability's slot says it does: whom it reaches, as the build's talents make it reach, then
 * what its talent does and the held rank's line, or what a path's ability does.
 */
function abilityLines(abilityId: AbilityId, used: Ability, rank: number): string[] {
  const talentId = abilityTalent(abilityId);
  if (talentId === undefined) return [abilityReach(used), ...[pathAbilitySays(abilityId)].filter((line) => line !== undefined)];
  const says = talentSays(talentId);
  return [abilityReach(used), ...(says === undefined ? [] : [says]), heldRankLine(talentId, rank)];
}

/** An ability's tip: its cost, timing at the rank held and with the set worn, and reach, what it does, and what keeps it from acting now. */
function abilityTip(abilityId: AbilityId, state: AbilitySlotState, key: string | undefined, nowMs: number): Tip {
  const used = state.used;
  const ownCooldown = state.cooldown === undefined || state.cooldown.global ? undefined : state.cooldown;
  const ready = ownCooldown === undefined ? undefined : t('Ready in %@ s', String(wholeSecondsLeft(ownCooldown.endsAtMs, nowMs)));
  const warning = (state.refusal === undefined ? undefined : refusalLine(used, state.refusal)) ?? ready;
  return {
    title: abilityName(abilityId, t),
    ...(key === undefined ? {} : { aside: key }),
    facts: [
      { text: t('%@ Spirit', String(state.cost)), pool: 'spirit' },
      { text: state.channelSeconds === undefined ? t('Instant') : t('%@ s channel', decimal(state.channelSeconds)) },
      { text: t('%@ s cooldown', decimal(state.cooldownSeconds)) },
    ],
    lines: abilityLines(abilityId, used, state.rank),
    ...(warning === undefined ? {} : { warning }),
  };
}

/**
 * An ability's slot, named and drawn for it, grayed out while the server would not act on it, and
 * swept dark while it waits on a cooldown. The sweep is a CSS animation timed from when the server
 * says the cooldown began, so the slot keeps its elements while what it shows is unchanged, and only
 * a new cooldown starts a new sweep. Its own cooldown counts down in whole seconds; the short global
 * one only sweeps.
 */
export class AbilitySlot {
  readonly root: HTMLButtonElement;
  readonly abilityId: AbilityId;
  private sweep: HTMLElement;
  private readonly seconds: HTMLElement;
  private state: AbilitySlotState | undefined;
  private cooldown: CooldownSpan | undefined;
  private shown: string | undefined;
  private shownSeconds = '';

  /** `orb` is a finger's round button on the arc; otherwise a square slot with its key number. */
  constructor(abilityId: AbilityId, key: number, onPress: () => void, orb: boolean) {
    this.abilityId = abilityId;
    const label = abilityName(abilityId, t);
    this.sweep = element('span', { className: 'hud-sweep hidden', attributes: { 'aria-hidden': 'true' } });
    this.seconds = element('span', { className: 'hud-sweep__seconds', attributes: { 'aria-hidden': 'true' } });
    this.root = element('button', {
      className: orb ? 'hud-orb hud-orb--ability' : 'fantasy-button hud-slot hud-slot--ability',
      attributes: { type: 'button', 'aria-label': label },
      children: [
        ...(orb ? [] : [element('span', { className: 'hud-slot__key', text: String(key), attributes: { 'aria-hidden': 'true' } })]),
        glyph(ABILITY_GLYPHS[abilityId]),
        this.sweep,
        this.seconds,
      ],
    });
    this.root.addEventListener('click', onPress);
    // The HUD renders a slot before it places it, so a tip never reads a slot unrendered.
    setTip(this.root, (nowMs) => abilityTip(abilityId, this.state!, orb ? undefined : String(key), nowMs));
  }

  render(state: AbilitySlotState, nowMs: number): void {
    this.state = state;
    const shown = JSON.stringify([state.refusal ?? null, state.cooldown ?? null]);
    if (shown === this.shown) return;
    this.shown = shown;
    const usable = state.refusal === undefined;
    const cooling = state.cooldown !== undefined;
    // A slot short of Spirit stays pressable, so a press says what it lacks.
    this.root.disabled = (!usable && state.refusal !== 'cost') || cooling;
    this.root.classList.toggle('hud-ability--grayed', !usable);
    if (state.refusal === 'cost') this.root.setAttribute('aria-disabled', 'true');
    else this.root.removeAttribute('aria-disabled');
    if (cooling) this.root.setAttribute('aria-description', t('cooling down'));
    else this.root.removeAttribute('aria-description');
    if (JSON.stringify(state.cooldown ?? null) !== JSON.stringify(this.cooldown ?? null)) this.startSweep(state.cooldown, nowMs);
    this.tick(nowMs);
  }

  /** The whole seconds left on the slot's own cooldown. */
  tick(nowMs: number): void {
    const cooldown = this.cooldown;
    const seconds = cooldown === undefined || cooldown.global ? '' : t('%@s', String(wholeSecondsLeft(cooldown.endsAtMs, nowMs)));
    if (seconds === this.shownSeconds) return;
    this.shownSeconds = seconds;
    this.seconds.textContent = seconds;
  }

  /** A new sweep for a new cooldown, already as far along as the cooldown is: an animation restarts only on a new element. */
  private startSweep(cooldown: CooldownSpan | undefined, nowMs: number): void {
    this.cooldown = cooldown;
    if (cooldown === undefined) {
      setHidden(this.sweep, true);
      return;
    }
    const sweep = element('span', { className: 'hud-sweep', attributes: { 'aria-hidden': 'true' } });
    sweep.style.animationDuration = `${Math.round(cooldown.endsAtMs - cooldown.startedAtMs)}ms`;
    sweep.style.animationDelay = `${Math.round(cooldown.startedAtMs - nowMs)}ms`;
    this.sweep.replaceWith(sweep);
    this.sweep = sweep;
  }
}

/** A slot no ability fills yet, with its key number. */
export function emptySlot(key: number, orb: boolean): HTMLElement {
  const slot = element('span', {
    className: orb ? 'hud-orb hud-orb--empty' : 'fantasy-button hud-slot hud-slot--empty',
    attributes: { 'aria-hidden': 'true' },
    children: [element('span', { className: 'hud-slot__key', text: String(key) })],
  });
  return setTip(slot, () => ({
    title: t('Empty slot'),
    ...(orb ? {} : { aside: String(key) }),
    lines: [t('Put an ability here from Talents, under Abilities.')],
  }));
}

/** How long a gain of experience rises by the level bar, in ms, fading in and out over its time. */
export const EXPERIENCE_GAIN_MS = 1800;

/**
 * The player's level and how far toward the next: "Level 9" before a track of ten segments filled in
 * the experience color. A gain moves a light fill at once, and the color follows it. A level risen
 * starts both fills afresh at the new share, since sliding back from the old one would read as a loss,
 * and flashes the track. A gain says itself beside it for `EXPERIENCE_GAIN_MS`, on the HUD's clock.
 */
export class LevelBar {
  readonly root: HTMLElement;
  private readonly label: HTMLElement;
  private readonly track: HTMLElement;
  private light: HTMLElement;
  private fill: HTMLElement;
  private gain: { node: HTMLElement; endsAtMs: number } | undefined;
  private progression: ProgressionMessage | undefined;
  private shown: string | undefined;

  constructor() {
    this.label = element('span', { className: 'hud-level__label' });
    this.light = element('span', { className: 'hud-level__light' });
    this.fill = element('span', { className: 'hud-level__fill' });
    this.track = element('span', {
      className: 'hud-level__track',
      children: [this.light, this.fill, element('span', { className: 'hud-level__ticks' })],
    });
    this.root = setTip(element('div', { className: 'hud-level', attributes: { role: 'meter', 'aria-valuemin': 0 }, children: [this.label, this.track] }), () =>
      this.tip(),
    );
  }

  render(progression: ProgressionMessage): void {
    const shown = JSON.stringify(progression);
    if (shown === this.shown) return;
    this.shown = shown;
    const rose = this.progression !== undefined && progression.level !== this.progression.level;
    this.progression = progression;
    const { level, experience } = progression;
    const next = experienceToNext(level);
    const width = `${((next === undefined ? 1 : clamp(experience / next, 0, 1)) * 100).toFixed(2)}%`;
    if (rose) {
      // A new element takes its width without the transition from the old one.
      for (const part of ['light', 'fill'] as const) {
        const fresh = element('span', { className: `hud-level__${part}` });
        this[part].replaceWith(fresh);
        this[part] = fresh;
      }
    }
    this.light.style.width = width;
    this.fill.style.width = width;
    const name = t('Level %@', String(level));
    const at = name.indexOf(String(level));
    this.label.replaceChildren(name.slice(0, at), element('b', { text: String(level) }), name.slice(at + String(level).length));
    this.root.setAttribute('aria-label', name);
    this.root.setAttribute('aria-valuenow', String(Math.floor(experience)));
    if (next === undefined) this.root.removeAttribute('aria-valuemax');
    else this.root.setAttribute('aria-valuemax', String(next));
  }

  /** Says a gain beside the bar, replacing the one it says already. */
  showGain(gathered: number, nowMs: number): void {
    const amount = Math.round(gathered);
    if (amount < 1) return;
    this.gain?.node.remove();
    const node = element('span', { className: 'hud-level__gain', text: t('+%@ experience', wholeNumber(amount)), attributes: { 'aria-hidden': 'true' } });
    node.style.animationDuration = `${EXPERIENCE_GAIN_MS}ms`;
    this.root.append(node);
    this.gain = { node, endsAtMs: nowMs + EXPERIENCE_GAIN_MS };
  }

  /** Flashes the track as a level is risen, from the start again for each. */
  flashRisen(): void {
    this.root.classList.remove('hud-level--risen');
    // Reading the layout ends the animation under way, so adding the class starts it afresh.
    void this.root.offsetWidth;
    this.root.classList.add('hud-level--risen');
  }

  /** Ends the gain said once its time is up. */
  tick(nowMs: number): void {
    if (this.gain === undefined || nowMs < this.gain.endsAtMs) return;
    this.gain.node.remove();
    this.gain = undefined;
  }

  private tip(): Tip {
    const { level, experience } = this.progression ?? { level: 1, experience: 0 };
    const next = experienceToNext(level);
    return {
      title: t('Level %@', String(level)),
      ...(next === undefined
        ? {}
        : { lines: [t('%1$@ of %2$@ experience to level %3$@.', wholeNumber(Math.floor(experience)), wholeNumber(next), String(level + 1))] }),
    };
  }
}
