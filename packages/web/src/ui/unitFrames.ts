import { clamp, conColorOf, conditionOf, nightmareLabelKey, peopleLabelKey, poolShare } from '@somnio/core';
import type { ConColor, EffectId, People } from '@somnio/core';
import type { Condition, Energy, Role, Spec, TelegraphKind, ThreatMessage } from '@somnio/protocol';
import { raiseShownAt, wholeSecondsLeft } from '@/client';
import type { ClientChannel, ClientEffect, ClientEntity, ClientRaise, ShadeState } from '@/client';
import { abilityName, currentLocale, formatNameList, t, tenths } from '@/i18n';
import { ABILITY_PICTURES, effectPicture } from './abilityPictures';
import { element, iconButton, picture, setHidden } from './dom';
import { EFFECT_GLYPHS, HUD_ICONS, glyph } from './hudIcons';
import { setTip } from './hudTooltip';
import type { Tip } from './hudTooltip';
import { pathName, roleName } from './talentText';

/**
 * The unit frames at the top: the player's own at the top left, a press on which makes them their
 * own target, with their Shade's under it while one stands, and the target's at the top center, with
 * the player's threat on its top edge, its target's frame beside it, and a boss's cast under it.
 * Each is a portrait in a ring with its name and Health on a slim plate beside it. The player's own
 * frame and the target's each carry a row of the effects on their entity. The player's own channel is
 * a cast bar above the belt.
 */

/** A condition as a word, which the target frame carries in its accessible name. */
const CONDITION_WORDS: Record<Condition, () => string> = {
  hale: () => t('hale'),
  grazed: () => t('grazed'),
  wounded: () => t('wounded'),
  hurt: () => t('hurt'),
  failing: () => t('failing'),
  fallen: () => t('fallen'),
};

const EFFECT_NAMES: Record<EffectId, () => string> = {
  braced: () => t('Braced'),
  challenged: () => t('Challenged'),
  rallied: () => t('Rallied'),
  renewing: () => t('Renewing'),
  calmed: () => t('Calmed'),
  warded: () => t('Warded'),
  weakened: () => t('Weakened'),
  bound: () => t('Bound'),
  veiled: () => t('Veiled'),
  stony: () => t('Stony'),
  shielded: () => t('Shielded'),
  spent: () => t('Spent'),
  hungry: () => t('Hungry'),
  'gorged-1': () => t('Gorged'),
  'gorged-2': () => t('Gorged'),
  'gorged-3': () => t('Gorged'),
  'gorged-4': () => t('Gorged'),
  overgrown: () => t('Overgrown'),
  'blood-1': () => t('Taste of Blood'),
  'blood-2': () => t('Taste of Blood'),
  'blood-3': () => t('Taste of Blood'),
  'blood-4': () => t('Taste of Blood'),
  'royal-jelly': () => t('Royal Jelly'),
  stumbling: () => t('Stumbling'),
  'shield-walled': () => t('Shield Wall'),
  flurrying: () => t('Flurry'),
  'borrowed-time': () => t('Borrowed Time'),
  overflow: () => t('Overflow'),
  'creeping-dark': () => t('Creeping Dark'),
  'cold-grasp': () => t('Cold Grasp'),
};

/** What an effect does to whoever holds it, in its tip. */
const EFFECT_LINES: Record<EffectId, () => string> = {
  braced: () => t('Takes half the harm and moves slowly.'),
  challenged: () => t('Goes after the dreamer who challenged it.'),
  rallied: () => t('Swings cost no Balance.'),
  renewing: () => t('Mends a little every second.'),
  calmed: () => t("Stirs the nightmares' anger half as much."),
  warded: () => t('A shield takes the harm of the next blows.'),
  weakened: () => t('Strikes softer.'),
  bound: () => t('Cannot move from where it stands.'),
  veiled: () => t('Nightmares leave this dreamer alone.'),
  stony: () => t('Takes less harm.'),
  shielded: () => t('A shield takes the harm and grows back once broken.'),
  spent: () => t('Takes more harm.'),
  hungry: () => t('Lost health to hunger.'),
  'gorged-1': () => t('Strikes harder for each feeding.'),
  'gorged-2': () => t('Strikes harder for each feeding.'),
  'gorged-3': () => t('Strikes harder for each feeding.'),
  'gorged-4': () => t('Strikes harder for each feeding.'),
  overgrown: () => t('Strikes harder while its Thornlings stand.'),
  'blood-1': () => t('Strikes harder for each dreamer caught.'),
  'blood-2': () => t('Strikes harder for each dreamer caught.'),
  'blood-3': () => t('Strikes harder for each dreamer caught.'),
  'blood-4': () => t('Strikes harder for each dreamer caught.'),
  'royal-jelly': () => t('Deals more harm and mends a little every second.'),
  'shield-walled': () => t('Takes less harm.'),
  flurrying: () => t('Swings come faster.'),
  'borrowed-time': () => t('No Balance comes back.'),
  stumbling: () => t('Nightmares hit more often.'),
  overflow: () => t('A shield takes the harm of the next blows.'),
  'creeping-dark': () => t('Takes harm a little every second.'),
  'cold-grasp': () => t('Slowed to a walk.'),
};

/**
 * The effects on a framed entity, each with the whole seconds it has left, in the order the server
 * sent them. One that comes from an ability shows that ability's picture, any other its glyph. An
 * effect keeps its element while it holds, refreshed or not.
 */
export class EffectRow {
  readonly root: HTMLElement;
  private readonly items = new Map<EffectId, { root: HTMLElement; seconds: HTMLElement; endsAtMs: number | undefined; shown: string | undefined }>();
  private shown: string | undefined;

  constructor() {
    this.root = element('span', { className: 'hud-effects', attributes: { role: 'list', 'aria-label': t('Effects'), 'aria-hidden': 'true' } });
  }

  render(effects: readonly ClientEffect[], nowMs: number): void {
    const shown = JSON.stringify(effects);
    if (shown === this.shown) return;
    this.shown = shown;
    // An empty row stays out of the frame's name.
    if (effects.length === 0) this.root.setAttribute('aria-hidden', 'true');
    else this.root.removeAttribute('aria-hidden');
    const held = new Set(effects.map(({ effectId }) => effectId));
    for (const effectId of this.items.keys()) if (!held.has(effectId)) this.items.delete(effectId);
    for (const { effectId, endsAtMs } of effects) {
      const item = this.items.get(effectId);
      if (item !== undefined) {
        item.endsAtMs = endsAtMs;
        continue;
      }
      const seconds = element('span', { className: 'hud-effect__seconds', attributes: { 'aria-hidden': 'true' } });
      const source = effectPicture(effectId);
      const root = element('span', {
        className: 'hud-effect',
        attributes: { role: 'listitem' },
        children: [source === undefined ? glyph(EFFECT_GLYPHS[effectId]!) : picture(source), seconds],
      });
      const created = { root, seconds, endsAtMs, shown: undefined };
      setTip(root, (nowMs) => ({
        title: EFFECT_NAMES[effectId](),
        ...(created.endsAtMs === undefined ? {} : { aside: t('%@s', String(wholeSecondsLeft(created.endsAtMs, nowMs))) }),
        lines: [EFFECT_LINES[effectId]()],
      }));
      this.items.set(effectId, created);
    }
    const roots = effects.map(({ effectId }) => this.items.get(effectId)!.root);
    if (roots.some((root, index) => this.root.children[index] !== root) || this.root.children.length !== roots.length) this.root.replaceChildren(...roots);
    this.tick(nowMs);
  }

  /** The whole seconds each effect has left, and its name with them for assistive tech. An effect without an end shows none. */
  tick(nowMs: number): void {
    for (const [effectId, item] of this.items) {
      const left = item.endsAtMs === undefined ? undefined : String(wholeSecondsLeft(item.endsAtMs, nowMs));
      const shown = left ?? '';
      if (shown === item.shown) continue;
      item.shown = shown;
      item.seconds.textContent = left === undefined ? '' : t('%@s', left);
      item.root.setAttribute('aria-label', left === undefined ? EFFECT_NAMES[effectId]() : t('%1$@, %2$@ s left', EFFECT_NAMES[effectId](), left));
    }
  }
}

/**
 * What a frame's timed bar shows: a channel draining from its start, or a raise filling in its gold
 * from its snapshot, to its end on the session's clock, or, `held`, a hold on a rope, full and still.
 * A raise fills by `easing`, its schedule.
 */
type Timing = { label: string } & ({ look: 'channel' | 'raise'; startedAtMs: number; endsAtMs: number; easing?: string } | { look: 'held' });

/** The raise of a framed entity, or else the hold on it, or else its channel, since a fallen dreamer channels nothing. */
function timingOf(raise: ClientRaise | undefined, channel: ClientChannel | undefined, heldBy?: string): Timing | undefined {
  if (raise !== undefined) return raiseTiming(raise);
  if (heldBy !== undefined) return { look: 'held', label: t('Dragged by %@', heldBy) };
  if (channel === undefined) return undefined;
  const label = t('Channeling %@', abilityName(channel.abilityId, t));
  return { look: 'channel', label, startedAtMs: channel.startedAtMs, endsAtMs: channel.endsAtMs };
}

export function raiseTiming(raise: ClientRaise): Timing {
  const label = raise.healerNames.length === 0 ? t('Being drawn back') : t('Being drawn back by %@', formatNameList(raise.healerNames, currentLocale()));
  return { look: 'raise', label, startedAtMs: raise.atMs, endsAtMs: raise.endsAtMs, easing: raiseEasing(raise) };
}

/**
 * The share a raise shows done over its seconds, as a CSS `linear()` easing of the fill: `raiseShownAt`
 * at its snapshot, at each pause's end within its seconds, where its pace changes, and at its end.
 */
function raiseEasing(raise: ClientRaise): string {
  const turns = [0, ...(raise.pausedSeconds ?? []).filter((paused) => paused > 0 && paused < raise.seconds), raise.seconds].sort((a, b) => a - b);
  const stops = turns.map((at) => `${raiseShownAt(raise, at).toFixed(4)} ${(raise.seconds === 0 ? 100 : (at / raise.seconds) * 100).toFixed(2)}%`);
  return `linear(${stops.join(', ')})`;
}

/**
 * A thin bar hung under a frame while its entity channels, is raised, or is held on a rope, or in
 * `look` a bar in the kit's frame, as the fallen notice shows a raise. A
 * channel's or a raise's fill is a CSS animation timed from the start, on the page's clock, so it
 * keeps pace in a tab drawing slowly or hidden. An animation restarts only on a new element, so each
 * new timing gets a new fill, started as far in as it has run, and the same timing keeps its elements.
 */
export class TimedBar {
  readonly root: HTMLElement;
  private fill: HTMLElement;
  private shown: string | undefined;

  constructor(look: 'hud-timed' | 'hud-bar' = 'hud-timed') {
    this.fill = element('span', { className: 'hud-timed__fill' });
    this.root = setTip(element('span', { className: `${look} hidden`, attributes: { role: 'img' }, children: [this.fill] }));
  }

  render(timing: Timing | undefined, nowMs: number): void {
    const shown = JSON.stringify(timing ?? null);
    if (shown === this.shown) return;
    this.shown = shown;
    setHidden(this.root, timing === undefined);
    if (timing === undefined) return;
    this.root.setAttribute('aria-label', timing.label);
    const fill = element('span', { className: `hud-timed__fill hud-timed__fill--${timing.look}` });
    if (timing.look !== 'held') {
      fill.style.animationDuration = `${Math.round(timing.endsAtMs - timing.startedAtMs)}ms`;
      fill.style.animationDelay = `${Math.round(timing.startedAtMs - nowMs)}ms`;
      if (timing.easing !== undefined) fill.style.animationTimingFunction = timing.easing;
    }
    this.fill.replaceWith(fill);
    this.fill = fill;
  }
}

/** What a cast bar shows: what is cast, named, from its start to its end on the session's clock. */
export interface CastTiming {
  name: string;
  /** What a reader hears of it, which stays put while the seconds count down. */
  label: string;
  startedAtMs: number;
  endsAtMs: number;
}

/** A boss's telegraphed move under way, from when its warning began to its strike, on the session's clock. */
interface ClientCast {
  kind: TelegraphKind;
  startedAtMs: number;
  endsAtMs: number;
}

const MOVE_NAMES: Record<TelegraphKind, () => string> = {
  wail: () => t('Wail'),
  sting: () => t('Sting'),
  'wing-gust': () => t('Wing Gust'),
  choke: () => t('Choke'),
  bloom: () => t('Bloom'),
  bud: () => t('Bud'),
  charge: () => t('Charge'),
  roar: () => t('Roar'),
  wave: () => t('The Wave'),
  pull: () => t('The Pull'),
  noon: () => t('High Noon'),
};

/**
 * A named bar with the seconds left in tenths: a boss's cast under the target frame, filling toward
 * its strike in the telegraph's red (`filling`), and the player's own channel above the belt, draining
 * in the Moonstone's light, as World of Warcraft fills a cast and drains a channel. Its fill is a CSS
 * animation, as a timed bar's is, and its seconds tick on the HUD's clock until it ends.
 */
export class CastBar {
  readonly root: HTMLElement;
  private fill: HTMLElement;
  private readonly name: HTMLElement;
  private readonly left: HTMLElement;
  private readonly look: 'cast' | 'channel';
  private timing: CastTiming | undefined;
  private shown: string | undefined;
  private shownLeft: string | undefined;

  constructor(look: 'cast' | 'channel') {
    this.look = look;
    this.fill = element('span', { className: 'hud-cast__fill' });
    this.name = element('span', { className: 'hud-cast__name', attributes: { 'aria-hidden': 'true' } });
    this.left = element('span', { className: 'hud-cast__left', attributes: { 'aria-hidden': 'true' } });
    this.root = element('span', { className: `hud-cast hud-cast--${look} hidden`, attributes: { role: 'img' }, children: [this.fill, this.name, this.left] });
  }

  render(timing: CastTiming | undefined, nowMs: number): void {
    const shown = JSON.stringify(timing ?? null);
    if (shown === this.shown) {
      this.tick(nowMs);
      return;
    }
    this.shown = shown;
    this.timing = timing;
    this.shownLeft = undefined;
    if (timing !== undefined) {
      this.name.textContent = timing.name;
      this.root.setAttribute('aria-label', timing.label);
      const fill = element('span', { className: `hud-cast__fill hud-cast__fill--${this.look}` });
      fill.style.animationDuration = `${Math.round(timing.endsAtMs - timing.startedAtMs)}ms`;
      fill.style.animationDelay = `${Math.round(timing.startedAtMs - nowMs)}ms`;
      this.fill.replaceWith(fill);
      this.fill = fill;
    }
    this.tick(nowMs);
  }

  /** Counts the seconds left down, and hides the bar once they have run, with no frame to say so. */
  tick(nowMs: number): void {
    const timing = this.timing;
    const running = timing !== undefined && nowMs < timing.endsAtMs;
    setHidden(this.root, !running);
    if (!running) return;
    const left = tenths(Math.ceil((timing.endsAtMs - nowMs) / 100) / 10);
    if (left === this.shownLeft) return;
    this.shownLeft = left;
    this.left.textContent = left;
  }
}

/** The cast bar of a boss's move: the move's name, filling from its warning's start. */
function castTiming(cast: ClientCast): CastTiming {
  const name = MOVE_NAMES[cast.kind]();
  return { name, label: t('Casting %@', name), startedAtMs: cast.startedAtMs, endsAtMs: cast.endsAtMs };
}

/** The cast bar of the player's own channel: the ability's name, draining from its start. */
export function channelTiming(channel: ClientChannel): CastTiming {
  const name = abilityName(channel.abilityId, t);
  return { name, label: t('Channeling %@', name), startedAtMs: channel.startedAtMs, endsAtMs: channel.endsAtMs };
}

/** A pool's bar: a dark track in a frame, and a fill as wide as its share. */
export interface ShareBar {
  root: HTMLElement;
  fill: HTMLElement;
  pool: 'health' | 'spirit' | 'balance';
}

export function shareBar(pool: ShareBar['pool']): ShareBar {
  const fill = element('span', { className: `hud-bar__fill hud-bar__fill--${pool}` });
  return { root: setTip(element('span', { className: 'hud-bar', attributes: { role: 'img' }, children: [fill] })), fill, pool };
}

/** Sets a bar's fill and the reading its tip and accessible name carry. A Health bar's color follows the band its share stands in (`data-band`), as the bars in the world do. */
export function showShare(bar: ShareBar, share: number, reading: string): void {
  bar.fill.style.width = `${(clamp(share, 0, 1) * 100).toFixed(2)}%`;
  if (bar.pool === 'health') bar.root.dataset['band'] = conditionOf(share, 1);
  bar.root.setAttribute('aria-label', reading);
}

/** The slim plate beside a frame's portrait, with what it says. */
function unitPlate(...children: HTMLElement[]): HTMLElement {
  return element('span', { className: 'fantasy-panel fantasy-panel--raised hud-unit__plate', children });
}

/**
 * A frame's portrait: a ring round a circle left open, through which the scene draws the body on the
 * canvas under the HUD (`scene/portraits.ts`).
 */
export function portraitSlot(): HTMLElement {
  return element('span', { className: 'hud-portrait', attributes: { 'aria-hidden': 'true' } });
}

/** The level in a chip on a portrait's ring, at its foot on the left, hidden for an entity with none. */
export function levelChip(portrait: HTMLElement): HTMLElement {
  const chip = element('span', { className: 'hud-level-chip hidden' });
  portrait.append(chip);
  return chip;
}

export function showLevel(chip: HTMLElement, level: number | undefined): void {
  setHidden(chip, level === undefined);
  chip.textContent = level === undefined ? '' : String(level);
}

/** What a nightmare's level against the player's says of it, in the tip of the target frame. */
const CON_LINES: Record<ConColor, () => string> = {
  gray: () => t('Far weaker than you. Driving it off gives no experience.'),
  green: () => t('Weaker than you. It gives less experience.'),
  yellow: () => t('An even match.'),
  orange: () => t('Stronger than you. It gives more experience.'),
  red: () => t('Far stronger than you.'),
};

/** What the player's own frame shows. Their people is unknown when the server names one this client does not know. */
export interface OwnFrameState {
  name: string;
  people: People | undefined;
  role: Role | undefined;
  /** The path in use, named in the role's place once taken. */
  spec: Spec | undefined;
  level: number;
  condition: Condition;
  /** Whether the player is their own target. */
  targeted: boolean;
  effects: readonly ClientEffect[];
  channel: ClientChannel | undefined;
  /** The raise under way while the player lies fallen. */
  raise: ClientRaise | undefined;
  /** The name of who holds the fallen player on a rope. */
  heldBy: string | undefined;
}

export class OwnFrame {
  readonly root: HTMLButtonElement;
  readonly portrait: HTMLElement;
  readonly effects = new EffectRow();
  readonly timed = new TimedBar();
  private readonly name: HTMLElement;
  /** The people and the role, on a mouse's frame. */
  private readonly traits: HTMLElement | undefined;
  private readonly health = shareBar('health');
  /** Spirit, on a finger's frame, which has no lantern for it. */
  private readonly spirit: ShareBar | undefined;
  private readonly level: HTMLElement;
  /** Who the player is, in the frame's tip under "Target yourself". */
  private who = '';
  private shown: string | undefined;
  private shownPools: string | undefined;

  constructor(onPress: () => void, coarse: boolean) {
    this.portrait = portraitSlot();
    this.level = levelChip(this.portrait);
    this.name = element('span', { className: 'hud-unit__name' });
    this.traits = coarse ? undefined : element('span', { className: 'hud-unit__traits' });
    this.spirit = coarse ? shareBar('spirit') : undefined;
    const plate = unitPlate(
      this.name,
      ...(this.traits === undefined ? [] : [this.traits]),
      this.health.root,
      ...(this.spirit === undefined ? [] : [this.spirit.root]),
      this.effects.root,
      this.timed.root,
    );
    this.root = element('button', {
      className: 'hud-unit hud-unit--self',
      attributes: { type: 'button', 'aria-pressed': 'false' },
      children: [this.portrait, plate],
    });
    this.root.addEventListener('click', onPress);
    setTip(this.root, () => ({ title: t('Target yourself'), lines: [this.who] }));
  }

  render(state: OwnFrameState, nowMs: number): void {
    this.effects.render(state.effects, nowMs);
    // The player's own channel shows on its cast bar above the belt.
    this.timed.render(timingOf(state.raise, undefined, state.heldBy), nowMs);
    const shown = JSON.stringify([state.name, state.people ?? null, state.role ?? null, state.spec ?? null, state.level, state.condition, state.targeted]);
    if (shown === this.shown) return;
    this.shown = shown;
    this.name.textContent = state.name;
    showLevel(this.level, state.level);
    // A path, once taken, is named in the role's place.
    let calling: string | undefined;
    if (state.spec !== undefined) calling = pathName(state.spec);
    else if (state.role !== undefined) calling = roleName(state.role);
    this.who = calling === undefined ? t('Level %@', String(state.level)) : t('Level %1$@ %2$@', String(state.level), calling);
    this.root.dataset['condition'] = state.condition;
    this.root.setAttribute('aria-pressed', String(state.targeted));
    if (this.traits !== undefined) {
      const role = calling ?? t('No role yet');
      this.traits.textContent = state.people === undefined ? role : `${t(peopleLabelKey(state.people))} · ${role}`;
    }
  }

  /** The player's Health, at the share `health`, and on a finger's frame their Spirit. */
  renderPools(energy: Energy, health: number): void {
    const shown = JSON.stringify([energy.healthCurrent, energy.healthMax, health, energy.spiritCurrent, energy.spiritMax]);
    if (shown === this.shownPools) return;
    this.shownPools = shown;
    showShare(this.health, health, `${t('Health')} ${energy.healthCurrent}/${energy.healthMax}`);
    if (this.spirit !== undefined) {
      showShare(this.spirit, poolShare(energy.spiritCurrent, energy.spiritMax), `${t('Spirit')} ${energy.spiritCurrent}/${energy.spiritMax}`);
    }
  }
}

/** How long the Shade's frame fades out as the Shade falls, in ms, as `hud.css` fades it. */
export const SHADE_FADE_MS = 800;

/** Below this share of its health the Shade's frame pulses. */
const SHADE_LOW_SHARE = 0.3;

/**
 * The player's Shade's frame, under their own while it stands: its picture on the dream color, its
 * name, and its Health, which pulses below `SHADE_LOW_SHARE`. As the Shade falls the frame fades
 * and goes, and as it is sent away it goes at once.
 */
export class ShadeFrame {
  readonly root: HTMLElement;
  private readonly health = shareBar('health');
  /** When the frame of a Shade that fell is gone, on the HUD's clock. */
  private goneAtMs: number | undefined;
  /** Whether the frame of a Shade that fell has faded out, while it still lies fallen before it leaves. */
  private faded = false;
  private shown: string | undefined;

  constructor() {
    const portrait = element('span', {
      className: 'hud-portrait hud-shade__portrait',
      attributes: { 'aria-hidden': 'true' },
      children: [picture(ABILITY_PICTURES['call-shade'])],
    });
    this.root = setTip(
      element('section', {
        className: 'hud-unit hud-unit--small hud-shade hidden',
        attributes: { 'aria-label': t('Your Shade') },
        children: [portrait, unitPlate(element('span', { className: 'hud-unit__name', text: t('Shade') }), this.health.root)],
      }),
      () => ({ title: t('Your Shade'), lines: [t('It fights what you fight. Out of a fight it heals by itself.')] }),
    );
  }

  /** The Shade as it stands, or `undefined` once it has left, whose frame still fades out where it fell. */
  render(state: ShadeState | undefined, nowMs: number): void {
    if (state === undefined || !state.fallen) this.faded = false;
    if (state === undefined) {
      if (this.goneAtMs === undefined) this.hide();
      return;
    }
    if (this.faded) return;
    if (state.fallen) this.goneAtMs ??= nowMs + SHADE_FADE_MS;
    else this.goneAtMs = undefined;
    const shown = JSON.stringify(state);
    if (shown === this.shown) return;
    this.shown = shown;
    setHidden(this.root, false);
    this.root.classList.toggle('hud-shade--gone', state.fallen);
    this.root.classList.toggle('hud-shade--low', !state.fallen && state.health < SHADE_LOW_SHARE);
    showShare(this.health, state.health, healthReading(state.health));
  }

  /** Takes the frame of a Shade that fell away once it has faded out. */
  tick(nowMs: number): void {
    if (this.goneAtMs === undefined || nowMs < this.goneAtMs) return;
    this.faded = true;
    this.hide();
  }

  private hide(): void {
    this.goneAtMs = undefined;
    this.shown = undefined;
    setHidden(this.root, true);
  }
}

/**
 * What the target frame shows: the entity, its effects, its channel or raise, the best share of its
 * health the client knows, and of a nightmare the player's threat with it,
 * its move under way, and whom it is after.
 */
export interface FramedEntity {
  entity: ClientEntity;
  health: number;
  effects: readonly ClientEffect[];
  channel: ClientChannel | undefined;
  raise: ClientRaise | undefined;
  threat?: ThreatMessage | undefined;
  cast?: ClientCast | undefined;
  targetOfTarget?: FramedTargetOfTarget | undefined;
}

/** Whom the target is after, and the share of their health the client knows. */
export interface FramedTargetOfTarget {
  entity: ClientEntity;
  health: number;
}

/** An entity's name as a frame shows it: a nightmare's kind's, or an elite's for one with a trait, "Shade" for a summon, and a dreamer's or an NPC's own. */
function frameName(entity: ClientEntity): string {
  if (entity.kind === 'monster') return t(nightmareLabelKey(entity.name, entity.trait, entity.named));
  return entity.kind === 'summon' ? t('Shade') : entity.name;
}

/** Where the player stands with the nightmare, in the threat box's tip, by the frame's `status`. */
const THREAT_LINES: readonly (() => string)[] = [
  () => t('It is after someone else.'),
  () => t('It is after someone else, and you are close behind.'),
  () => t('It is after you, but someone is close behind.'),
  () => t('It is after you.'),
];

/**
 * World of Warcraft's threat on the target frame's top edge: the player's threat in percent of the
 * threat of whom the nightmare is after, past 100 while they lead, in a small box whose line and
 * plate take the status's color (`data-threat`), dim at 0. Leading it alone reads 100%, and it hides
 * where the server sends no share otherwise.
 */
class ThreatBox {
  readonly root: HTMLElement;
  private shown: string | undefined;
  private tip: Tip = { title: '' };

  constructor() {
    this.root = setTip(element('span', { className: 'hud-threat hidden', attributes: { role: 'img' } }), () => this.tip);
  }

  render(threat: ThreatMessage | undefined): void {
    const shown = JSON.stringify(threat ?? null);
    if (shown === this.shown) return;
    this.shown = shown;
    const share = threat === undefined ? undefined : (threat.share ?? (threat.status === 3 ? 100 : undefined));
    setHidden(this.root, share === undefined);
    if (threat === undefined || share === undefined) return;
    const reading = t('%@%%', String(share));
    this.root.textContent = reading;
    this.root.dataset['threat'] = String(threat.status);
    this.root.setAttribute('aria-label', t('Threat %@', reading));
    const line = threat.status === 0 && threat.targetId === undefined ? t('It is after no one.') : (THREAT_LINES[threat.status] ?? THREAT_LINES[0]!)();
    this.tip = { title: t('Threat'), aside: reading, lines: [line] };
  }
}

/**
 * A small frame beside the target frame, on its right: whom the target is after, from the player's
 * threat frame, with its portrait, its name, and its health.
 */
class TargetOfTargetFrame {
  readonly root: HTMLElement;
  readonly portrait: HTMLElement;
  private readonly name = element('span', { className: 'hud-unit__name' });
  private readonly health = shareBar('health');
  private shown: string | undefined;

  constructor() {
    this.portrait = portraitSlot();
    this.root = setTip(
      element('section', {
        className: 'hud-unit hud-unit--small hud-tot hidden',
        attributes: { 'aria-label': t('Target of target') },
        children: [this.portrait, unitPlate(this.name, this.health.root)],
      }),
      () => ({ title: this.name.textContent ?? '', lines: [t("Your target's target")] }),
    );
  }

  render(framed: FramedTargetOfTarget | undefined): void {
    const shown =
      framed === undefined
        ? undefined
        : JSON.stringify([framed.entity.id, framed.entity.name, framed.entity.trait ?? null, framed.entity.condition, framed.health]);
    if (shown === this.shown) return;
    this.shown = shown;
    setHidden(this.root, framed === undefined);
    if (framed === undefined) return;
    this.name.textContent = frameName(framed.entity);
    showShare(this.health, framed.health, healthReading(framed.health));
  }
}

/**
 * The target's frame: its name, a dreamer's people or that it is a boss, a bar of its health, its level
 * on its portrait, and a ✕ that clears the target. A nightmare's level and name take the color of its level against the
 * player's (`conColorOf`), which its tip says in words. Its condition, and whether the player's facing is
 * locked on it, are in its accessible name; the world shows the lock by the reticle round the target.
 */
export class TargetFrame {
  readonly root: HTMLElement;
  readonly portrait: HTMLElement;
  readonly effects = new EffectRow();
  readonly timed = new TimedBar();
  readonly cast = new CastBar('cast');
  readonly targetOfTarget = new TargetOfTargetFrame();
  private readonly threat = new ThreatBox();
  private readonly name = element('span', { className: 'hud-unit__name' });
  private readonly traits = element('span', { className: 'hud-unit__traits' });
  private readonly level: HTMLElement;
  private readonly health = shareBar('health');
  /** What it shows, compared by value: an entity is a new object after each of its moves. */
  private shown: string | undefined;
  private tip: Tip = { title: '' };

  constructor(onClear: () => void) {
    const clear = setTip(iconButton(t('Clear target'), glyph(HUD_ICONS.close), onClear, { className: 'hud-unit__clear' }));
    this.portrait = portraitSlot();
    this.level = levelChip(this.portrait);
    const plate = unitPlate(this.name, this.traits, this.health.root, clear, this.timed.root, this.cast.root, this.effects.root, this.threat.root);
    this.root = setTip(
      element('section', {
        className: 'hud-unit hud-unit--target hidden',
        attributes: { 'aria-label': t('Target') },
        children: [this.portrait, plate, this.targetOfTarget.root],
      }),
      () => this.tip,
    );
  }

  /** `ownLevel` is the player's, which a nightmare's level is read against. */
  render(target: FramedEntity | undefined, gazeLocked: boolean, ownLevel: number, nowMs: number): void {
    this.effects.render(target?.effects ?? [], nowMs);
    this.timed.render(timingOf(target?.raise, target?.channel), nowMs);
    this.cast.render(target?.cast === undefined ? undefined : castTiming(target.cast), nowMs);
    this.threat.render(target?.threat);
    this.targetOfTarget.render(target?.targetOfTarget);
    const shown =
      target === undefined
        ? undefined
        : JSON.stringify([
            target.entity.id,
            target.entity.name,
            target.entity.trait ?? null,
            target.entity.kind,
            target.entity.people ?? null,
            target.entity.rank ?? null,
            target.entity.level ?? null,
            ownLevel,
            target.entity.condition,
            target.health,
            gazeLocked,
          ]);
    if (shown === this.shown) return;
    this.shown = shown;
    setHidden(this.root, target === undefined);
    if (target === undefined) return;
    const { entity, health } = target;
    const name = frameName(entity);
    this.name.textContent = name;
    let traits = '';
    if (entity.rank === 'boss') traits = t('Boss');
    else if (entity.people !== undefined) traits = t(peopleLabelKey(entity.people));
    this.traits.textContent = traits;
    setHidden(this.traits, traits === '');
    // A boss's cast bar keeps its place under the plate, so the effects below it hold still as one begins.
    this.root.classList.toggle('hud-unit--boss', entity.rank === 'boss');
    showLevel(this.level, entity.level);
    // What a level means for a fight is said of a nightmare alone, in its color and in words.
    const con = entity.level === undefined || entity.kind !== 'monster' ? undefined : conColorOf(entity.level, ownLevel);
    if (con === undefined) delete this.root.dataset['con'];
    else this.root.dataset['con'] = con;
    this.tip = {
      title: entity.level === undefined ? name : t('Level %1$@ %2$@', String(entity.level), name),
      ...(con === undefined ? {} : { lines: [{ text: CON_LINES[con](), con }] }),
    };
    const condition = CONDITION_WORDS[entity.condition]();
    this.root.setAttribute('aria-label', gazeLocked ? t('Target, %@, facing locked', condition) : t('Target, %@', condition));
    showShare(this.health, health, healthReading(health));
  }
}

/** A frame's Health as it is read out: the word and the share in whole percent. */
export function healthReading(share: number): string {
  return `${t('Health')} ${t('%@%%', String(Math.round(clamp(share, 0, 1) * 100)))}`;
}
