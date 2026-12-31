import {
  MASTER_NAMES,
  SPEC_GRANTS,
  SPEC_LEVEL,
  TALENT_IDS,
  abilitiesTaught,
  abilityChannelSeconds,
  abilityCooldownSeconds,
  abilityCost,
  abilityAt,
  abilityTalent,
  activeBuild,
  choicePartner,
  deepenedTalent,
  pointsSpent,
  progressionOf,
  resetPrice,
  specsOf,
  specTreePoints,
  treePoints,
  takenRank,
  talent,
  talentRefusal,
  unmetNeed,
} from '@somnio/core';
import type { AbilityId, Build, SetBonuses, TalentId, TalentTree } from '@somnio/core';
import type { ProgressionMessage, Role, Spec } from '@somnio/protocol';
import { abilityName, decimal, t, wholeNumber } from '@/i18n';
import { ABILITY_PICTURES } from './abilityPictures';
import { element, isHidden, picture, prefersReducedMotion, setHidden } from './dom';
import { PASSIVE_GLYPHS, TALENT_GLYPHS, glyph } from './hudIcons';
import { setTip, tipNodes } from './hudTooltip';
import type { Tip } from './hudTooltip';
import { HUDCard, HUDWindow } from './hudWindows';
import {
  abilityReach,
  pathAbilitySays,
  pathLine,
  pathName,
  pathPassiveSays,
  pointsToSpendLine,
  roleName,
  talentName,
  talentRankLines,
  talentSays,
} from './talentText';

/**
 * The Talents window. Its Talents tab has the role's tree on the left and on the right the tree of
 * the path in use, or before one is taken the two paths the role divides into from level 10. A role's
 * tree lays its talents in four columns and a path's in three, their rows from the top, each row
 * opening once the tree holds the points it asks. A mouse's click learns a talent's next rank, and a finger's tap, or Enter,
 * opens its card with a Learn button. Its Abilities tab is the book of the path's and the role's
 * abilities, which the player puts on the bar's places, slots 2 to 6, once learned.
 */

/** What the window reads: the player's progression, the bonuses of the set they wear (`GameplaySession.setBonuses`), which set the numbers an ability's tip gives, whether a nightmare fights them, the ability picked up in the book, and one newly learned that found no empty place. */
export interface TalentWindowState {
  progression: ProgressionMessage;
  bonuses: SetBonuses;
  inFight: boolean;
  picked: AbilityId | undefined;
  unplaced: AbilityId | undefined;
}

/** What the window asks of the HUD: a talent's next rank, an ability picked up in the book or put down, and a press on an ability's row that may carry it to a slot. */
export interface TalentWindowCallbacks {
  onSpend: (talentId: TalentId) => void;
  onPick: (abilityId: AbilityId, row: HTMLElement) => void;
  onBookPress: (event: PointerEvent, abilityId: AbilityId, source: HTMLElement) => void;
}

/** The window's tabs. */
const TALENT_TABS = ['talents', 'abilities'] as const;
type TalentTab = (typeof TALENT_TABS)[number];

/**
 * The column, from the left, each talent stands in within its row. One that needs another stands right under
 * it, or right after it in the same row, where the line between them reaches it.
 */
const TALENT_COLUMNS: Record<TalentId, 0 | 1 | 2 | 3> = {
  strike: 0,
  guard: 1,
  'balance-recovery': 2,
  toughening: 3,
  lunge: 0,
  brace: 1,
  rally: 2,
  cleave: 3,
  challenge: 1,
  'follow-through': 3,
  'keen-eye': 0,
  momentum: 1,
  'true-aim': 2,
  touch: 0,
  depth: 1,
  renewal: 2,
  'healer-spirit-deepening': 3,
  'drawing-back': 0,
  radiance: 1,
  'drawn-breath': 2,
  'giving-hands': 3,
  'deep-mend': 1,
  calm: 2,
  'welling-light': 0,
  ward: 0,
  'dream-bolt': 1,
  'gathered-dreams': 2,
  listening: 3,
  weaken: 0,
  'sense-the-fallen': 2,
  'mystic-spirit-deepening': 3,
  bind: 0,
  veil: 1,
  'no-escape': 0,
  'broad-wall': 0,
  'carrying-voice': 2,
  'sure-step': 0,
  'dig-in': 1,
  riposte: 2,
  'stand-between': 2,
  'last-stand': 1,
  'rousing-wall': 2,
  'alternating-hands': 0,
  'running-start': 2,
  'whirling-cleave': 0,
  'single-minded': 1,
  unbroken: 2,
  sidestep: 2,
  'heat-of-battle': 0,
  'borrowed-time': 1,
  'finishing-blows': 2,
  'far-light': 0,
  afterglow: 2,
  unhurried: 0,
  'swift-light': 1,
  overflow: 2,
  'swift-return': 2,
  'full-moon': 1,
  'pool-of-light': 2,
  'wide-moonlight': 0,
  'rising-moon': 2,
  'shining-arc': 0,
  'silver-skin': 1,
  'strength-in-need': 2,
  'renewing-blows': 2,
  moonflare: 0,
  'last-light': 1,
  'heavy-moon': 2,
  'unseen-hand': 0,
  'wandering-dark': 2,
  'split-bolt': 0,
  'cold-grasp': 1,
  'gift-of-the-dark': 2,
  'shared-secret': 2,
  'long-night': 1,
  'sudden-night': 2,
  'shared-ward': 0,
  'parting-grip': 2,
  'giving-shade': 0,
  'defiant-shade': 1,
  'leaping-shade': 2,
  'last-farewell': 2,
  'in-your-place': 1,
  'one-mind': 2,
};

/** A tree's grid in px. `hud.css` sizes the role's tree from the same columns (`--tw-tree`). */
const TREE = {
  columns: { role: 4, path: 3 },
  /** A column's width, for a mouse and for a finger. */
  column: { fine: 82, coarse: 92 },
  /** From the tree's top, or from the foot of a path's strip, to the first row's talents. */
  top: { role: 10, path: 14 },
  /** From one row's talents to the next's. */
  row: 104,
  /** How far over its talents the line of a row that opens later runs. */
  gate: 8,
  /** The height of a path's strip of what comes with it. */
  grants: 46,
} as const;

/** A node in px: half its cell, which `hud.css` draws 56 px across, and where a name of two lines ends under the cell's top. */
const NODE = { half: 28, foot: 89 } as const;

/** Each of the tree's rows in order from the top: the points it holds before the row opens, and its talents. */
function treeRows(tree: TalentTree): { opensAfter: number; talents: TalentId[] }[] {
  const rows = new Map<number, TalentId[]>();
  for (const talentId of TALENT_IDS) {
    const { tree: of, opensAfter } = talent(talentId);
    if (of === tree) rows.set(opensAfter, [...(rows.get(opensAfter) ?? []), talentId]);
  }
  return [...rows].sort(([a], [b]) => a - b).map(([opensAfter, talents]) => ({ opensAfter, talents }));
}

/** A tree's name: its role's or its path's. */
function treeName(tree: TalentTree, role: Role): string {
  return tree === role ? roleName(role) : pathName(tree as Spec);
}

/** What comes with a path, free: its abilities, then its passive. */
type Grant = { kind: 'ability'; abilityId: AbilityId } | { kind: 'passive'; spec: Spec };

function grantsOf(spec: Spec): Grant[] {
  const { abilities, passiveKey } = SPEC_GRANTS[spec];
  return [...abilities.map((abilityId): Grant => ({ kind: 'ability', abilityId })), ...(passiveKey === undefined ? [] : [{ kind: 'passive' as const, spec }])];
}

function grantName(grant: Grant): string {
  return grant.kind === 'ability' ? abilityName(grant.abilityId, t) : t(SPEC_GRANTS[grant.spec].passiveKey!);
}

/** What a piece that comes with a path is drawn as: an ability's picture, or a passive's glyph. */
function grantArt(grant: Grant): HTMLElement {
  return grant.kind === 'ability' ? picture(ABILITY_PICTURES[grant.abilityId]) : glyph(PASSIVE_GLYPHS[grant.spec]!);
}

/** What a piece that comes with a path does, said in a line. */
function grantSays(grant: Grant): string {
  return (grant.kind === 'ability' ? pathAbilitySays(grant.abilityId) : pathPassiveSays(grant.spec)) ?? '';
}

/** The facts an ability's tip leads with: its cost, its channel or none, and its cooldown, at the rank and with the set worn. */
function abilityFacts(abilityId: AbilityId, rank: number, bonuses: SetBonuses): NonNullable<Tip['facts']> {
  const channel = abilityChannelSeconds(abilityId, rank, bonuses);
  return [
    { text: t('%@ Spirit', String(abilityCost(abilityId, bonuses))), pool: 'spirit' },
    { text: channel === undefined ? t('Instant') : t('%@ s channel', decimal(channel)) },
    { text: t('%@ s cooldown', decimal(abilityCooldownSeconds(abilityId, rank, bonuses))) },
  ];
}

/** Why a talent's next rank cannot be learned now, as its tip says it: what its tree says, then a fight; `undefined` when it can, or at its last rank, which says nothing. */
function refusalLine(reader: Build & { role: Role }, talentId: TalentId, inFight: boolean): string | undefined {
  const { role, talents } = reader;
  const tree = talent(talentId).tree;
  const refusal = talentRefusal(reader, talentId);
  switch (refusal) {
    case 'full':
      return undefined;
    case 'row': {
      const after = talent(talentId).opensAfter;
      const toGo = after - pointsSpent(talents, tree);
      return toGo === 1
        ? t('Opens after %1$@ points in %2$@ talents. 1 point to go.', String(after), treeName(tree, role))
        : t('Opens after %1$@ points in %2$@ talents. %3$@ points to go.', String(after), treeName(tree, role), String(toGo));
    }
    case 'needs': {
      const needs = unmetNeed(talents, talentId)!;
      const name = talentName(needs.talentId as TalentId);
      return needs.rank === 1 ? t('Needs %@.', name) : t('Needs %1$@ at rank %2$@.', name, String(needs.rank));
    }
    case 'choice':
      return t(
        'You chose %1$@. %2$@ resets your talents for %3$@c.',
        talentName(choicePartner(talentId)!),
        MASTER_NAMES[role],
        wholeNumber(resetPrice(reader.level)),
      );
    case 'points':
      return t('No point left for %@ talents.', treeName(tree, role));
    case 'tree':
      return undefined;
    case undefined:
      return inFight ? t('Not while a nightmare fights you.') : undefined;
  }
}

export class TalentWindow {
  readonly window: HUDWindow;
  readonly card: HUDCard;
  private readonly coarse: boolean;
  private readonly callbacks: TalentWindowCallbacks;
  private readonly reducedMotion = prefersReducedMotion();
  private readonly pages: Record<TalentTab, HTMLElement>;
  private readonly tabs = new Map<TalentTab, HTMLButtonElement>();
  private tab: TalentTab = 'talents';
  private shown: TalentWindowState | undefined;
  /** Each talent's node as last built, which a new render replaces. */
  private readonly nodes = new Map<TalentId, HTMLButtonElement>();

  /** `onCardClose` hears the talent's card close. */
  constructor(callbacks: TalentWindowCallbacks, coarse: boolean, onClose: () => void, onCardClose: () => void, signal: AbortSignal) {
    this.callbacks = callbacks;
    this.coarse = coarse;
    this.card = new HUDCard(onCardClose, signal);
    const label = (tab: TalentTab): string => (tab === 'talents' ? t('Talents') : t('Abilities'));
    this.pages = {
      talents: element('div', { className: 'hud-page fantasy-scroll', attributes: { role: 'tabpanel', 'aria-label': label('talents') } }),
      abilities: element('div', { className: 'hud-page fantasy-scroll', attributes: { role: 'tabpanel', 'aria-label': label('abilities') } }),
    };
    for (const tab of TALENT_TABS) {
      const button = element('button', { className: 'hud-tab', text: label(tab), attributes: { type: 'button', role: 'tab', 'data-tab': tab } });
      button.addEventListener('click', () => this.showTab(tab));
      this.tabs.set(tab, button);
    }
    const tablist = element('div', { className: 'hud-tabs', attributes: { role: 'tablist' }, children: [...this.tabs.values()] });
    const pages = element('div', { className: 'tw__pages', children: [this.pages.talents, this.pages.abilities] });
    this.window = new HUDWindow(t('Talents'), onClose, [tablist, pages]);
    this.window.root.classList.add('hud-window--talents');
    // A talent's tip and card stand beside the window, so they never cover a tree.
    this.window.root.setAttribute('data-tip-beside', '');
    this.showTab('talents');
  }

  /** Whether the Abilities tab shows. */
  get showsBook(): boolean {
    return this.tab === 'abilities';
  }

  /** As the window closes, its card goes with it. */
  closed(): void {
    this.card.close();
  }

  private showTab(tab: TalentTab): void {
    this.tab = tab;
    this.card.close();
    for (const [id, button] of this.tabs) {
      button.setAttribute('aria-selected', String(id === tab));
      setHidden(this.pages[id], id !== tab);
    }
    // A finger's book stands clear of the thumb's arc, so the slots it fills show beside it.
    this.window.root.classList.toggle('hud-window--book', tab === 'abilities');
  }

  /**
   * Builds the trees and the book for what the player holds. The shell renders on every state
   * change, and a node replaced between press and release is never pressed, so it builds again only
   * on a new progression or set bonuses, as a fight begins or ends, or as an ability is picked up or
   * put down or newly waits.
   */
  render(state: TalentWindowState): void {
    const shown = this.shown;
    if (
      shown?.progression === state.progression &&
      shown.bonuses === state.bonuses &&
      shown.inFight === state.inFight &&
      shown.picked === state.picked &&
      shown.unplaced === state.unplaced
    )
      return;
    const { progression, bonuses, inFight } = state;
    const learned =
      shown === undefined ? [] : progression.talents.filter((held) => held.rank > takenRank(shown.progression.talents, held.talentId as TalentId));
    this.shown = state;
    const opened = this.card.key;
    const refocus = this.card.root.contains(document.activeElement);
    const { role } = progression;
    if (role === undefined) {
      const none = (): HTMLElement =>
        element('p', { className: 'tw__note', text: t("Pass a master's trial to take up a role. Its talents grow with your level.") });
      this.pages.talents.replaceChildren(none());
      this.pages.abilities.replaceChildren(none());
      this.card.close();
      return;
    }
    const reader = { ...activeBuild(progressionOf(progression)), role };
    this.nodes.clear();
    const { spec } = reader;
    this.pages.talents.replaceChildren(
      element('div', {
        className: 'tw__trees',
        children: [
          element('div', { className: 'tw__column', children: [this.treeHead(role, reader), this.tree(role, reader, bonuses, inFight)] }),
          element('div', {
            className: 'tw__column tw__side',
            children: spec === undefined ? this.paths(role, progression) : [this.treeHead(spec, reader), this.tree(spec, reader, bonuses, inFight)],
          }),
        ],
      }),
    );
    this.pages.abilities.replaceChildren(this.book(reader, bonuses, inFight, state));
    // Only a rank learned while the window shows flashes: one marked while it is closed would flash as it next opens.
    if (!this.reducedMotion && !isHidden(this.window.root))
      for (const { talentId } of learned) this.nodes.get(talentId as TalentId)?.classList.add('tw__node--learned');
    // A talent whose card was open keeps it open on its new node.
    const reopen = opened === undefined ? undefined : this.nodes.get(opened as TalentId);
    if (reopen !== undefined) this.openCard(reopen, opened as TalentId, reader, bonuses, inFight, refocus);
    else this.card.close();
  }

  /** The tree's name and how many points are left to spend in it, or how many are spent once none is. */
  private treeHead(tree: TalentTree, reader: Build & { role: Role }): HTMLElement {
    const spent = pointsSpent(reader.talents, tree);
    const left = treePoints(tree, reader.level) - spent;
    const points = left > 0 ? pointsToSpendLine(left) : t('%@ spent', String(spent));
    return element('div', {
      className: 'tw__head',
      children: [
        element('strong', { text: treeName(tree, reader.role) }),
        element('span', { className: left > 0 ? 'tw__points tw__points--open' : 'tw__points', text: points }),
      ],
    });
  }

  /** The role's paths before one is taken: who opens them and when, the points that wait for them from level 10, and what each is and comes with. */
  private paths(role: Role, { level }: ProgressionMessage): HTMLElement[] {
    const waiting = specTreePoints(level);
    const master = MASTER_NAMES[role];
    let note = t('At level 10, %@ lets you take one. You can change paths for free.', master);
    if (level >= SPEC_LEVEL) {
      note =
        waiting === 1
          ? t('Ask %@ to take one. Your point waits until you do, and you can change paths for free.', master)
          : t('Ask %@ to take one. Your points wait until you do, and you can change paths for free.', master);
    }
    const head = element('div', {
      className: 'tw__head',
      children: [
        element('strong', { text: t('Two paths for a %@', roleName(role)) }),
        ...(level >= SPEC_LEVEL
          ? [
              element('span', {
                className: 'tw__points tw__points--open',
                text: waiting === 1 ? t('1 point waiting') : t('%@ points waiting', String(waiting)),
              }),
            ]
          : []),
      ],
    });
    return [
      head,
      element('div', {
        className: 'tw__paths',
        children: [
          element('p', { className: level >= SPEC_LEVEL ? 'tw__note tw__note--wait' : 'tw__note', text: note }),
          ...specsOf(role).map((spec) => pathCard(spec)),
        ],
      }),
    ];
  }

  /**
   * A tree: for a path its strip of the pieces that come with it, then row by row an either-or's
   * frame, the row's line, and the talents, each with the line to the one that needs it.
   */
  private tree(tree: TalentTree, reader: Build & { role: Role }, bonuses: SetBonuses, inFight: boolean): HTMLElement {
    const column = this.coarse ? TREE.column.coarse : TREE.column.fine;
    const spec = tree === reader.role ? undefined : (tree as Spec);
    const kind = spec === undefined ? 'role' : 'path';
    const top = (spec === undefined ? 0 : TREE.grants) + TREE.top[kind];
    // From the tree's middle, so the tree can be as wide as its column, and the strip and the rows' lines
    // reach the edges of the head over it.
    const x = (talentId: TalentId): number => (TALENT_COLUMNS[talentId] - (TREE.columns[kind] - 1) / 2) * column;
    const fromMiddle = (px: number): string => `calc(50% + ${px}px)`;
    const y = (row: number): number => top + row * TREE.row;
    const rows = treeRows(tree);
    const spent = pointsSpent(reader.talents, tree);
    const parts: HTMLElement[] = [];
    if (spec !== undefined) parts.push(this.grantStrip(spec, reader, bonuses));
    rows.forEach((row, index) => {
      const either = row.talents.filter((talentId) => talent(talentId).choice !== undefined);
      if (either.length === 2) {
        const [left, right] = either as [TalentId, TalentId];
        const frame = element('div', { className: 'tw__either' });
        // Its top is the line of the row it stands in, where the row has one, whose words stand over it.
        frame.style.left = fromMiddle(x(left) - column / 2);
        frame.style.top = `${y(index) - TREE.gate}px`;
        frame.style.width = `${2 * column}px`;
        frame.style.height = `${TREE.gate + NODE.foot}px`;
        const or = element('span', { className: 'tw__or', text: t('or') });
        or.style.left = fromMiddle((x(left) + x(right)) / 2);
        // Well over the middle, where the two round cells leave room for the longer German word too.
        or.style.top = `${y(index) + NODE.half - 20}px`;
        parts.push(frame, or);
      }
      if (row.opensAfter > 0) {
        const toGo = row.opensAfter - spent;
        let text = '';
        if (toGo === 1) text = t('1 more point to open');
        else if (toGo > 1) text = t('%@ more points to open', String(toGo));
        const gate = element('div', {
          className: toGo > 0 ? 'tw__gate tw__gate--shut' : 'tw__gate',
          children: text === '' ? [] : [element('span', { className: 'tw__gate-text', text })],
        });
        gate.style.top = `${y(index) - TREE.gate}px`;
        parts.push(gate);
      }
      for (const talentId of row.talents) {
        const place = this.place(talentId, row.talents, reader, bonuses, inFight);
        place.style.left = fromMiddle(x(talentId));
        place.style.top = `${y(index)}px`;
        parts.push(place);
      }
    });
    const box = element('div', { className: 'tw__tree', children: parts });
    box.style.setProperty('--tw-between', `${column - 2 * NODE.half}px`);
    box.style.height = `${y(rows.length - 1) + NODE.foot}px`;
    return box;
  }

  /** A path's strip of what comes with it, held already: its abilities and its passive, each drawn and named. */
  private grantStrip(spec: Spec, reader: Build & { role: Role }, bonuses: SetBonuses): HTMLElement {
    const strip = element('div', { className: 'tw__grants', children: [element('span', { className: 'tw__grants-label', text: t('Yours already') })] });
    strip.style.height = `${TREE.grants}px`;
    grantsOf(spec).forEach((grant) => {
      const node = element('button', {
        className: ['tw__node', 'tw__node--granted', grant.kind === 'ability' ? 'tw__node--ability' : ''].filter(Boolean).join(' '),
        attributes: { type: 'button', 'aria-label': grantName(grant), 'aria-disabled': 'true', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' },
        children: [element('span', { className: 'tw__cell', children: [grantArt(grant)] }), element('span', { className: 'tw__name', text: grantName(grant) })],
      });
      setTip(node, () => grantTip(grant, spec, reader, bonuses));
      node.addEventListener('click', (event) => {
        if (!this.coarse && event.detail !== 0) return;
        const key = `grant:${grantName(grant)}`;
        if (this.card.key === key && event.detail !== 0) this.card.close();
        else this.card.present(node, key, grantName(grant), tipNodes(grantTip(grant, spec, reader, bonuses)), [], undefined);
      });
      strip.append(node);
    });
    return strip;
  }

  /** A talent's place in the tree: its node, and the line to each talent that needs it, a row down or a gap across. */
  private place(talentId: TalentId, inRow: readonly TalentId[], reader: Build & { role: Role }, bonuses: SetBonuses, inFight: boolean): HTMLElement {
    const place = element('div', { className: 'tw__place', children: [this.node(talentId, reader, bonuses, inFight)] });
    for (const needing of TALENT_IDS) {
      if (talent(needing).needs?.talentId !== talentId) continue;
      const link = element('span', { className: 'tw__link' });
      link.classList.toggle('tw__link--met', unmetNeed(reader.talents, needing) === undefined);
      if (inRow.includes(needing)) link.classList.add('tw__link--beside');
      else place.style.height = `${TREE.row}px`;
      place.append(link);
    }
    return place;
  }

  /** A talent's node: the picture of the ability it teaches in a square, or its glyph in a circle, its rank, and its name, drawn as it stands for the player. */
  private node(talentId: TalentId, reader: Build & { role: Role }, bonuses: SetBonuses, inFight: boolean): HTMLButtonElement {
    const held = takenRank(reader.talents, talentId);
    const { maxRank, ability: taught } = talent(talentId);
    const refusal = talentRefusal(reader, talentId);
    const learnable = refusal === undefined && !inFight;
    let state = held > 0 ? 'tw__node--held' : 'tw__node--shut';
    if (refusal === 'full') state = 'tw__node--full';
    else if (refusal === 'choice') state = 'tw__node--shut tw__node--passed';
    else if (learnable) state = held > 0 ? 'tw__node--held tw__node--open' : 'tw__node--open';
    const name = talentName(talentId);
    const node = element('button', {
      className: ['tw__node', taught === undefined ? '' : 'tw__node--ability', state].filter(Boolean).join(' '),
      attributes: {
        type: 'button',
        'data-talent': talentId,
        'aria-label': t('%1$@, rank %2$@ of %3$@', name, String(held), String(maxRank)),
        'aria-disabled': String(!learnable),
        'aria-haspopup': 'dialog',
        'aria-expanded': 'false',
      },
      children: [
        element('span', { className: 'tw__cell', children: [taught === undefined ? glyph(TALENT_GLYPHS[talentId]!) : picture(ABILITY_PICTURES[taught])] }),
        element('span', { className: 'tw__rank', text: `${held}/${maxRank}` }),
        element('span', { className: 'tw__name', text: name }),
      ],
    });
    setTip(node, () => this.tip(talentId, reader, bonuses, inFight, this.coarse ? 'card' : 'tree'));
    node.addEventListener('click', (event) => {
      // A keyboard's click, of no pointer, opens the card as a finger's tap does.
      if (this.coarse || event.detail === 0) this.openCard(node, talentId, reader, bonuses, inFight, event.detail === 0);
      else this.callbacks.onSpend(talentId);
    });
    this.nodes.set(talentId, node);
    return node;
  }

  /** A talent's card: what its tip says and Learn, grayed out while it cannot be learned, and no button at its last rank. */
  private openCard(node: HTMLButtonElement, talentId: TalentId, reader: Build & { role: Role }, bonuses: SetBonuses, inFight: boolean, focus: boolean): void {
    if (this.card.key === talentId && !focus && node.getAttribute('aria-expanded') === 'true') {
      this.card.close();
      return;
    }
    const held = takenRank(reader.talents, talentId);
    const refusal = talentRefusal(reader, talentId);
    const learnable = refusal === undefined && !inFight;
    const learn =
      refusal === 'full'
        ? undefined
        : this.card.button(held === 0 ? t('Learn') : t('Learn rank %@', String(held + 1)), learnable ? () => this.callbacks.onSpend(talentId) : undefined);
    const lines = tipNodes(this.tip(talentId, reader, bonuses, inFight, 'card'));
    this.card.present(node, talentId, talentName(talentId), lines, learn === undefined ? [] : [learn], focus ? learn : undefined);
  }

  /**
   * A talent's tip: its name and rank, for an ability its cost and timing at the rank held and with
   * the set worn and whom it reaches, what it does, each rank's line, its either-or, what it deepens,
   * and, in a tree, why it cannot be learned, and on a mouse's tree how to learn it. A book's row,
   * where nothing is learned, leaves both out.
   */
  private tip(talentId: TalentId, reader: Build & { role: Role }, bonuses: SetBonuses, inFight: boolean, shownIn: 'tree' | 'card' | 'book'): Tip {
    const held = takenRank(reader.talents, talentId);
    const { maxRank, ability: taught } = talent(talentId);
    const deepened = deepenedTalent(talentId);
    const says = talentSays(talentId);
    const partner = choicePartner(talentId);
    const shut = talentRefusal(reader, talentId);
    const refusal = shownIn === 'book' ? undefined : refusalLine(reader, talentId, inFight);
    const ranks = talentRankLines(talentId);
    let hint: string | undefined;
    if (shownIn === 'tree' && shut === undefined && !inFight) hint = held === 0 ? t('Click to learn.') : t('Click to learn rank %@.', String(held + 1));
    return {
      title: talentName(talentId),
      aside: `${held}/${maxRank}`,
      ...(taught === undefined ? {} : { facts: abilityFacts(taught, Math.max(1, held), bonuses) }),
      lines: [
        ...(taught === undefined ? [] : [abilityReach(abilityAt(taught, reader.talents))]),
        ...(says === undefined ? [] : [says]),
        ...(maxRank === 1
          ? ranks
          : ranks.map((text, index) => {
              let state: 'held' | 'next' | 'other' = 'other';
              if (index + 1 === held) state = 'held';
              else if (index === held && shut !== 'choice') state = 'next';
              return { text, rank: index + 1, state };
            })),
        ...(partner === undefined ? [] : [t('Either this or %@.', talentName(partner))]),
        ...(deepened !== undefined && takenRank(reader.talents, deepened) === 0
          ? [{ text: t('Does nothing until you learn %@.', talentName(deepened)), warning: true as const }]
          : []),
      ],
      ...(refusal === undefined ? {} : { warning: refusal }),
      ...(hint === undefined ? {} : { hint }),
    };
  }

  /**
   * The book: how to put an ability on a slot, the ability newly learned that waits for a place,
   * then the role's abilities, and with a path taken its own first, each under its tree's name, each
   * with where it stands on the bar, or "Not learned".
   */
  private book(reader: Build & { role: Role }, bonuses: SetBonuses, inFight: boolean, { picked, unplaced }: TalentWindowState): HTMLElement {
    let how = this.coarse
      ? t('Drag an ability onto a slot, or tap it and then the slot.')
      : t('Drag an ability onto slots 2 to 6. Drag it off a slot to clear it.');
    if (picked !== undefined) how = this.coarse ? t('Now tap a slot.') : t('Now click a slot, or press 2 to 6.');
    const known = new Set(abilitiesTaught(reader));
    const own = TALENT_IDS.flatMap((talentId) => {
      const { tree, ability: taught } = talent(talentId);
      return tree === reader.role && taught !== undefined ? [taught] : [];
    });
    const { spec } = reader;
    const row = (abilityId: AbilityId): HTMLElement => this.bookRow(abilityId, known.has(abilityId), reader, bonuses, inFight, picked === abilityId);
    return element('div', {
      className: 'tw__book',
      children: [
        element('p', { className: 'tw__note tw__how', text: how }),
        ...(unplaced === undefined
          ? []
          : [
              element('p', {
                className: 'tw__note tw__note--wait',
                text: t('%@ is new and your slots are full. Put it where you want it.', abilityName(unplaced, t)),
              }),
            ]),
        ...(spec === undefined
          ? []
          : [element('h3', { text: pathName(spec) }), ...SPEC_GRANTS[spec].abilities.map(row), element('h3', { text: roleName(reader.role) })]),
        ...own.map(row),
      ],
    });
  }

  /** An ability's row in the book: its picture, its name, what it does, and where it stands on the bar. */
  private bookRow(abilityId: AbilityId, known: boolean, reader: Build & { role: Role }, bonuses: SetBonuses, inFight: boolean, picked: boolean): HTMLElement {
    const place = reader.bar.indexOf(abilityId);
    const talentId = abilityTalent(abilityId);
    const onSlot = known && place >= 0;
    let where: HTMLElement;
    if (!known) where = element('span', { className: 'tw__where', text: t('Not learned') });
    else if (!onSlot) where = element('span', { className: 'tw__where', text: t('Not on a slot') });
    else if (this.coarse) where = element('span', { className: 'tw__where', text: t('Slot %@', String(place + 2)) });
    else where = element('span', { className: 'tw__where', children: [element('b', { text: String(place + 2) })] });
    const cell = element('span', { className: 'tw__cell', children: [picture(ABILITY_PICTURES[abilityId])] });
    const says = talentId === undefined ? pathAbilitySays(abilityId) : (talentSays(talentId) ?? talentRankLines(talentId)[0]);
    const row = element('button', {
      className: known ? 'tw__row cursor-open' : 'tw__row tw__row--off',
      attributes: { type: 'button', 'data-ability': abilityId, 'aria-pressed': String(picked), 'aria-disabled': String(!known) },
      children: [
        cell,
        element('span', {
          className: 'tw__row-text',
          children: [
            // A slot stands at the row's end. That there is none is said beside the name, so it takes no width from what the ability does.
            element('span', { className: 'tw__row-head', children: [element('strong', { text: abilityName(abilityId, t) }), ...(onSlot ? [] : [where])] }),
            element('small', { text: says ?? '' }),
          ],
        }),
        ...(onSlot ? [where] : []),
      ],
    });
    setTip(row, () => {
      if (talentId === undefined) return grantTip({ kind: 'ability', abilityId }, reader.spec!, reader, bonuses);
      return this.tip(talentId, reader, bonuses, inFight, 'book');
    });
    if (!known) return row;
    row.addEventListener('click', () => this.callbacks.onPick(abilityId, row));
    row.addEventListener('pointerdown', (event) => {
      // A finger drags an ability by its picture, so the rest of the row scrolls the list.
      if (event.pointerType === 'touch' && !cell.contains(event.target as Node)) return;
      this.callbacks.onBookPress(event, abilityId, cell);
    });
    return row;
  }
}

/** A path as a dreamer chooses it before taking one: its name, how it plays, and the two pieces that come with it. */
function pathCard(spec: Spec): HTMLElement {
  return element('div', {
    className: 'tw__path',
    attributes: { 'data-path': spec },
    children: [
      element('strong', { className: 'tw__path-name', text: pathName(spec) }),
      element('p', { className: 'tw__path-line', text: pathLine(spec) }),
      ...pathSignatures(spec),
    ],
  });
}

/** The two pieces that come with a path, a row each. */
export function pathSignatures(spec: Spec): HTMLElement[] {
  return grantsOf(spec).map(signatureRow);
}

/** A piece that comes with a path, in a row: its picture in a square for an ability or its glyph in a circle for a passive, its name, and what it does. */
function signatureRow(grant: Grant): HTMLElement {
  return element('div', {
    className: grant.kind === 'ability' ? 'tw__sig tw__sig--ability' : 'tw__sig',
    children: [
      element('span', { className: 'tw__cell', children: [grantArt(grant)] }),
      element('span', { className: 'tw__sig-text', children: [element('span', { text: grantName(grant) }), element('small', { text: grantSays(grant) })] }),
    ],
  });
}

/** The tip of a piece that comes with a path: for an ability its cost, timing, and reach, then what it does, and that it comes with the path. */
function grantTip(grant: Grant, spec: Spec, reader: Build, bonuses: SetBonuses): Tip {
  return {
    title: grantName(grant),
    ...(grant.kind === 'ability' ? { facts: abilityFacts(grant.abilityId, 1, bonuses) } : {}),
    lines: [
      ...(grant.kind === 'ability' ? [abilityReach(abilityAt(grant.abilityId, reader.talents))] : []),
      grantSays(grant),
      t('Comes with being a %@.', pathName(spec)),
    ],
  };
}
