import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { GameHUD } from '@/ui/hud';
import { SHADE_FADE_MS } from '@/ui/unitFrames';
import { CHAT_IDLE_MS } from '@/ui/chatPane';
import { REFUSAL_MS, TAB_SPRING_MS } from '@/ui/characterWindow';
import type { CharacterSituation } from '@/ui/characterWindow';
import { WEAR_NOTICE_MS } from '@/ui/wearNotice';
import { ChestShelves } from '@/ui/chestShelves';
import { EXPERIENCE_GAIN_MS } from '@/ui/belt';
import { ABILITY_PICTURES, SLOT_ONE_PICTURES } from '@/ui/abilityPictures';
import { HUD_ICONS } from '@/ui/hudIcons';
import { pathAbilitySays, talentRankLines } from '@/ui/talentText';
import { ITEM_ICONS, WARDROBE_ICONS, WARDROBE_LINE_ICONS } from '@/ui/itemIcons';
import { QUEST_BANNER_MS, QUEST_LINE_MS } from '@/ui/questFeedback';
import { HEALTH_COLORS } from '@/scene/nameplates';
import { placeName } from '@/ui/placeNames';
import { TRACKER_SHOWN } from '@/ui/questTracker';
import { SensedMarkers } from '@/ui/sensedMarkers';
import { placeBeside } from '@/ui/hudTooltip';
import { emoteChoices } from '@/ui/emoteWheel';
import { committedNPCNames } from '@/splash/sectors';
import { NAMED_PLACES, catalogTables, setLocale } from '@/i18n';
import { SECTOR_FIXTURE_NAMES } from '../../core/test/support/sectorFixture.ts';
import { LEVEL_CAP, SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { Energy, Posture, ProgressionMessage, Role, Spec } from '@somnio/protocol';
import { FINGER_HOLD_MS, NO_PROGRESSION_MESSAGE, TAP_SLOP_PX } from '@/client';
import type { AbilitySlotState, ChatLine, ClientEntity, QuestNews, QuestTurnedIn } from '@/client';
import {
  NO_SET_BONUSES,
  ABILITIES,
  QUEST_IDS,
  TALENT_IDS,
  ability,
  abilityAt,
  abilityChannelSeconds,
  abilityCooldownSeconds,
  abilityCost,
  abilityTalent,
  barMessage,
  barOf,
  boardTurnsAt,
  bountyIdOf,
  heldQuest,
  objectiveLines,
  quest,
  setPieceItem,
  countingSetBonuses,
  talent,
  OUTDOOR_SPACE_ID,
} from '@somnio/core';
import type { AbilityId, ActiveQuest, Chest, Inventory, ItemInstance, People, QuestLog, SetBonuses, TalentId } from '@somnio/core';
import type { HUDCallbacks } from '@/ui/hud';
import { carrying, chestWith, item, setOf } from './helpers/inventory';
import { WEB_ROOT } from './helpers/paths';
import { experienceOf } from './helpers/questPay';
import { readOut } from './helpers/readOut';
import { expectSameElements } from './helpers/sameElements';
import { clientEntity } from './helpers/worldFixture';
import type * as Lands from '../../core/src/lands.ts';

/**
 * The HUD on its own, against `happy-dom`: what each part shows for the state it is handed, what a
 * press on it reports, and that it keeps its elements while what it shows is unchanged. Its wiring
 * to the session through the shell is in `ui.test.ts`.
 */

/** Every press the HUD reports, by callback, in order. */
function recording() {
  const calls: [keyof HUDCallbacks, ...unknown[]][] = [];
  const record =
    <K extends keyof HUDCallbacks>(name: K) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
    };
  /** Whether the session takes a line the chat sends, as one not said too fast. */
  const chat = { takes: true };
  const callbacks: HUDCallbacks = {
    onSubmitChat: (text) => {
      calls.push(['onSubmitChat', text]);
      return chat.takes;
    },
    onChatFocusChange: record('onChatFocusChange'),
    onSpendTalent: record('onSpendTalent'),
    onSetBar: record('onSetBar'),
    onTellPurse: record('onTellPurse'),
    onEquip: record('onEquip'),
    onUnequip: record('onUnequip'),
    onMoveItem: record('onMoveItem'),
    onDropItem: record('onDropItem'),
    onDropCoins: record('onDropCoins'),
    onUseItem: record('onUseItem'),
    onSell: record('onSell'),
    onPutInChest: record('onPutInChest'),
    onTakeFromChest: record('onTakeFromChest'),
    onRefused: record('onRefused'),
    onToggleWalk: record('onToggleWalk'),
    onToggleGazeLock: record('onToggleGazeLock'),
    onNextTarget: record('onNextTarget'),
    onPickUp: record('onPickUp'),
    onToggleEngage: record('onToggleEngage'),
    onUseAbility: record('onUseAbility'),
    onPressPlayer: record('onPressPlayer'),
    onPressOwnFrame: record('onPressOwnFrame'),
    onPressNearby: record('onPressNearby'),
    onClearTarget: record('onClearTarget'),
    onShareQuest: record('onShareQuest'),
    onAbandonQuest: record('onAbandonQuest'),
    onOpenSettings: record('onOpenSettings'),
    onEmote: record('onEmote'),
    onWindowOpened: record('onWindowOpened'),
    onWindowClosed: record('onWindowClosed'),
    onPlayerToggledWindow: record('onPlayerToggledWindow'),
    onHoverChange: record('onHoverChange'),
    stick: { onPush: () => undefined, onRest: () => undefined, onLift: () => undefined },
    carrierName: NAMES,
  };
  return { callbacks, calls, chat, named: (name: keyof HUDCallbacks) => calls.filter(([called]) => called === name).map(([, ...args]) => args) };
}

function point(node: Element, type: string, init: PointerEventInit = {}): void {
  node.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'mouse', ...init }));
}

/** A pointer coming to rest on `node`, as a mouse with no button held unless `init` says otherwise. */
function hover(node: Element, init: PointerEventInit = {}): void {
  point(node, 'pointerover', init);
}

/** A browser's own click for a pointer. */
function clickOf(node: Element, pointerId: number, detail = 1): void {
  node.dispatchEvent(new PointerEvent('click', { bubbles: true, cancelable: true, detail, pointerId }));
}

let lastFinger = 1000;

/** A press as a pointer of the type makes it: down, up, and a click. A finger has a new id each time it lands. */
function pointerPress(node: Element, pointerType = 'mouse', detail = 1): void {
  const pointerId = pointerType === 'mouse' ? 1 : (lastFinger += 1);
  point(node, 'pointerdown', { pointerType, pointerId });
  point(node, 'pointerup', { pointerType, pointerId });
  clickOf(node, pointerId, detail);
}

/** Two presses in quick succession, as a browser reports a double click. */
function doubleClick(node: Element, pointerType = 'mouse'): void {
  pointerPress(node, pointerType);
  pointerPress(node, pointerType, 2);
  node.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
}

/** What the open item's card says, its buttons' labels last, or `undefined` while it is closed. */
function cardSays(root: HTMLElement): (string | null)[] | undefined {
  const card = root.querySelector('.hud-item-card');
  if (card === null || card.classList.contains('hidden')) return undefined;
  return [...card.querySelectorAll('.hud-tip__title, .hud-tip__fact, .hud-tip__line, .hud-tip__warning, button')].map((node) => node.textContent);
}

/** What the HUD's tip says, part by part, or `undefined` while it is hidden. */
function tipSays(root: HTMLElement): (string | null)[] | undefined {
  const tip = root.querySelector('[role="tooltip"]');
  if (tip === null || tip.classList.contains('hidden')) return undefined;
  return [...tip.querySelectorAll('.hud-tip__title, .hud-tip__aside, .hud-tip__fact, .hud-tip__line, .hud-tip__rank, .hud-tip__warning, .hud-tip__hint')].map(
    (node) => node.textContent,
  );
}

/** The mask image of the glyph in `node`, which says which glyph it draws. */
function drawnGlyph(node: Element | null): string | undefined {
  return node?.querySelector<HTMLElement>('.hud-glyph')?.style.getPropertyValue('--hud-glyph');
}

/** The picture of an ability, of slot 1, or of a control in `node`. */
function drawnPicture(node: Element | null): string | undefined {
  return node?.querySelector<HTMLImageElement>('.hud-picture')?.getAttribute('src') ?? undefined;
}

/** The picture of the item in `node`, which says which item it draws. */
function drawnIcon(node: Element | null): string | undefined {
  return node?.querySelector<HTMLImageElement>('.hud-item-icon')?.getAttribute('src') ?? undefined;
}

const HOUR_MS = 60 * 60 * 1000;
let clock = 0;
/** The time now in epoch milliseconds, as the HUD reads it, five hours before the board turns after day 3. */
let wall = 0;
const mounted: HTMLElement[] = [];
const lifetimes: AbortController[] = [];

/** What a part measures for the rest of the test, which happy-dom lays out as nothing. */
function laid(of: 'offsetTop' | 'offsetHeight' | 'clientHeight' | 'scrollHeight', at: (node: HTMLElement) => number): void {
  const spy = vi.spyOn(HTMLElement.prototype, of, 'get').mockImplementation(function (this: HTMLElement) {
    return at(this);
  });
  onTestFinished(() => spy.mockRestore());
}

/** Stands in for the browser's `ResizeObserver`, which happy-dom stubs to report nothing, and returns what reports a new size of each part observed, as the browser does once the page is laid out. */
function watchedSizes(): (part: Element) => void {
  const watching = new Map<Element, () => void>();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly report: () => void;

      constructor(report: () => void) {
        this.report = report;
      }

      observe(part: Element): void {
        watching.set(part, this.report);
      }

      disconnect(): void {
        for (const [part, report] of watching) if (report === this.report) watching.delete(part);
      }
    },
  );
  onTestFinished(() => void vi.unstubAllGlobals());
  return (part) => {
    expect(watching.has(part)).toBe(true);
    watching.get(part)!();
  };
}

/** A HUD in the document, so focus and blur behave as in a browser, on clocks the test moves. */
function makeHUD(coarse = false) {
  const record = recording();
  clock = 1000;
  wall = boardTurnsAt(3) - 5 * HOUR_MS;
  const lifetime = new AbortController();
  lifetimes.push(lifetime);
  const hud = new GameHUD(record.callbacks, { tables: catalogTables, locale: 'en', coarse, now: () => clock, wallNow: () => wall, signal: lifetime.signal });
  document.body.append(hud.root);
  mounted.push(hud.root);
  hud.setShown(true);
  const $ = <T extends Element = HTMLElement>(selector: string): T => {
    const node = hud.root.querySelector<T>(selector);
    if (node === null) throw new Error(`no ${selector}`);
    return node;
  };
  const button = (label: string): HTMLButtonElement => $(`button[aria-label="${label}"]`);
  return { hud, $, button, lifetime, ...record };
}

afterEach(() => {
  for (const root of mounted.splice(0)) root.remove();
  for (const lifetime of lifetimes.splice(0)) lifetime.abort();
  document.documentElement.classList.remove('hud-grabbing');
  setLocale('en');
  localStorage.clear();
});

const POOLS: Energy = { healthCurrent: 30, healthMax: 60, balanceCurrent: 1, balanceMax: 4, spiritCurrent: 5, spiritMax: 10 };
const HEALER = {
  name: 'Smokewalker',
  people: 'vigils',
  role: 'healer',
  condition: 'hale',
  level: 1,
  targeted: false,
  effects: [],
  channel: undefined,
  raise: undefined,
  heldBy: undefined,
  spec: undefined,
} as const;
/** Whose panel stands open at the left, by the service that sets its width. */
const BOARD = { service: 'bountyBoard' } as const;
const SHOP = { service: 'shopkeeper' } as const;
const MASTER = { service: 'fighterMaster' } as const;
const NO_CLOCK = { worldSeconds: undefined, place: undefined };
const FIGHTER: ProgressionMessage = { ...NO_PROGRESSION_MESSAGE, level: 1, experience: 0, role: 'fighter', talents: [] };

/** A land of the year that Memor keeps, which the committed land table does not hold yet. */
vi.mock('../../core/src/lands.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Lands>()),
  keeperOf: (sector: string) => (sector === 'Barrow' ? 'npc:Graveyard/memor' : undefined),
}));

/** The carriers the quests in these tests are turned in at, by name. */
const NAMES = (carrierId: string): string =>
  ({
    'npc:EdariaLibrary/libus': 'Libus',
    'npc:EdariaFighterHall/pugnax': 'Pugnax',
    'npc:EdariaHealerHall/sana': 'Sana',
    'npc:Graveyard/memor': 'Memor',
    'npc:BlossomMeadow/verna': 'Verna',
  })[carrierId] ?? carrierId;

/** The news of a quest held whose first line came as far as `progress` says. */
const moved = (held: ActiveQuest): QuestNews => ({ kind: 'progress', held, line: objectiveLines(heldQuest(held), held.progress)[0]! });

/** An ability's slot the server would act on now, at the rank and with the set given, with no cooldown running. */
const ready = (abilityId: AbilityId, rank = 1, bonuses: SetBonuses = NO_SET_BONUSES): AbilitySlotState => ({
  abilityId,
  used: ability(abilityId),
  rank,
  cost: abilityCost(abilityId, bonuses),
  cooldownSeconds: abilityCooldownSeconds(abilityId, rank, bonuses),
  channelSeconds: abilityChannelSeconds(abilityId, rank, bonuses),
  refusal: undefined,
  cooldown: undefined,
});

describe("a mouse's HUD", () => {
  it('lays out the frames, the clock, the belt with its six slots, the gaze lock, and Walk, the menu, and the chat', () => {
    const { hud, $ } = makeHUD();

    expect($('.hud-unit--self').tagName).toBe('BUTTON');
    expect($('.hud-unit--target').classList.contains('hidden')).toBe(true);
    expect($('.hud-clock')).toBeDefined();
    expect([...hud.root.querySelectorAll('.hud-globe')].map((globe) => globe.getAttribute('aria-label'))).toEqual(['Health', 'Spirit']);
    expect($('.hud-belt__panel > .hud-balance .hud-bar')).toBeDefined();
    const keys = [...$('.hud-slots').children].map((slot) => slot.querySelector('.hud-slot__key')?.textContent);
    expect(keys).toEqual(['1', '2', '3', '4', '5', '6', 'F', 'R']);
    // Slots 2 to 6 wait for abilities: nothing to press, and no ability drawn in them.
    for (const slot of hud.root.querySelectorAll('.hud-slot--empty')) {
      expect(slot.tagName).toBe('SPAN');
      expect(slot.getAttribute('aria-hidden')).toBe('true');
      expect(slot.querySelector('.hud-picture')).toBeNull();
    }
    expect([...$('.hud-menu').querySelectorAll('button')].map((node) => node.getAttribute('aria-label'))).toEqual([
      'Players',
      'Character',
      'Talents',
      'Quest log',
      'Map',
      'Settings',
    ]);
    expect($('.chat-scrollback').getAttribute('role')).toBe('log');
    expect([...hud.root.querySelectorAll('.hud-window')].every((window) => window.classList.contains('hidden'))).toBe(true);
  });

  it('fills the lanterns and the Balance bar with the exact pools, each by its own maximum', () => {
    const { hud, $ } = makeHUD();
    hud.renderPools(POOLS, 0.5);

    const globe = (pool: string) => $(`.hud-globe--${pool}`);
    expect(globe('health').querySelector<HTMLElement>('.hud-globe__level')?.style.height).toBe('50.00%');
    expect(globe('health').querySelector('.hud-globe__number')?.textContent).toBe('30');
    expect([globe('health').getAttribute('aria-valuenow'), globe('health').getAttribute('aria-valuemax')]).toEqual(['30', '60']);
    expect(globe('spirit').querySelector<HTMLElement>('.hud-globe__level')?.style.height).toBe('50.00%');
    expect(globe('spirit').querySelector('.hud-globe__number')?.textContent).toBe('5');
    expect($('.hud-balance .hud-bar__fill').style.width).toBe('25.00%');
    expect($('.hud-balance').getAttribute('aria-label')).toBe('Balance 1/4');

    // A maximum that arrives as zero empties the pool rather than drawing NaN.
    hud.renderPools({ ...POOLS, healthMax: 0 }, 0);
    expect(globe('health').querySelector<HTMLElement>('.hud-globe__level')?.style.height).toBe('0.00%');
  });

  it("shows the player's Health on their own frame, and gives every Health bar the band its share stands in", () => {
    const { hud, $ } = makeHUD();
    const own = $('.hud-unit--self .hud-bar');
    const wolf = clientEntity({ id: 'monster:1', kind: 'monster', name: 'Wolf' });
    hud.renderPools(POOLS, 0.5);
    expect([own.getAttribute('aria-label'), own.querySelector<HTMLElement>('.hud-bar__fill')!.style.width]).toEqual(['Health 30/60', '50.00%']);
    expect(hud.root.querySelectorAll('.hud-unit--self .hud-bar')).toHaveLength(1);
    const bands = [1, 0.99, 0.75, 0.5, 0.25, 0.01, 0].map((share) => {
      hud.renderPools(POOLS, share);
      hud.renderTarget({ entity: wolf, health: share, effects: [], channel: undefined, raise: undefined }, false, 1);
      hud.renderShade({ health: share, fallen: false });
      return [own, $('.hud-unit--target .hud-bar'), $('.hud-shade .hud-bar')].map((bar) => bar.dataset['band']);
    });
    expect(bands).toEqual(['hale', 'grazed', 'wounded', 'hurt', 'failing', 'failing', 'fallen'].map((band) => [band, band, band]));
    expect(hud.root.style.getPropertyValue('--hud-health-failing')).toBe(HEALTH_COLORS.failing);
    // The Balance bar and the lanterns take no band.
    expect($('.hud-balance .hud-bar').dataset['band']).toBeUndefined();
  });

  it('flashes the Balance bar for what a landed swing gives back', () => {
    const { hud, $ } = makeHUD();
    hud.renderPools(POOLS, 0.5);
    hud.flashBalanceGivenBack();
    expect($('.hud-balance').classList.contains('hud-balance--given-back')).toBe(true);
  });

  it('names and draws slot 1 for what it does at the target, grays it out at nothing, and lights it while on', () => {
    const { hud, $ } = makeHUD();
    const slot = $<HTMLButtonElement>('.hud-slot--act');
    const shown = () => [slot.getAttribute('aria-label'), slot.dataset['look'], drawnPicture(slot), slot.disabled, slot.getAttribute('aria-pressed')];

    hud.renderSlotOne(false, undefined, false, undefined);
    expect(shown()).toEqual(['Attack', 'attack', SLOT_ONE_PICTURES.attack, true, 'false']);
    hud.renderSlotOne(true, 'attack', false, undefined);
    expect(shown()).toEqual(['Attack', 'attack', SLOT_ONE_PICTURES.attack, false, 'true']);
    hud.renderSlotOne(true, 'mend', false, undefined);
    expect(shown()).toEqual(['Mend', 'mend', SLOT_ONE_PICTURES.mend, false, 'true']);
    hud.renderSlotOne(false, 'mend', true, undefined);
    expect(shown()).toEqual(['Raise', 'raise', SLOT_ONE_PICTURES.raise, false, 'false']);
    // At nothing it keeps the look it last had.
    hud.renderSlotOne(false, undefined, false, undefined);
    expect(shown()).toEqual(['Raise', 'raise', SLOT_ONE_PICTURES.raise, true, 'false']);
    // Out of the world it forgets that, since the next dreamer may never raise anyone.
    hud.setShown(false);
    hud.setShown(true);
    hud.renderSlotOne(false, undefined, false, undefined);
    expect(shown()).toEqual(['Attack', 'attack', SLOT_ONE_PICTURES.attack, true, 'false']);
    expect($('.hud-slot--act')).toBe(slot);
  });

  it('reports slot 1 and Walk, and lights Walk while it is on', () => {
    const { hud, $, button, named } = makeHUD();
    hud.renderSlotOne(false, 'attack', false, undefined);
    $<HTMLButtonElement>('.hud-slot--act').click();
    button('Walk').click();
    hud.renderWalk(true);
    expect(named('onToggleEngage')).toHaveLength(1);
    expect(named('onToggleWalk')).toHaveLength(1);
    expect(button('Walk').getAttribute('aria-pressed')).toBe('true');
  });

  it.each([false, true])('draws the gaze lock, beside Walk on a mouse, always enabled, lit while locked, and reports a press (coarse %s)', (coarse) => {
    const { hud, $, named } = makeHUD(coarse);
    const lock = $<HTMLButtonElement>(coarse ? '.hud-orb--lock' : '.hud-slot--lock');
    const shown = () => [lock.disabled, lock.getAttribute('aria-pressed'), drawnPicture(lock)];
    expect(lock.getAttribute('aria-label')).toBe('Lock facing');
    if (!coarse) expect(lock.nextElementSibling).toBe($('.hud-slot--walk'));
    hud.renderGazeLock(false);
    expect(shown()).toEqual([false, 'false', '/assets/UI/Kit/lock.png']);
    lock.click();
    expect(named('onToggleGazeLock')).toHaveLength(1);
    hud.renderGazeLock(true);
    expect(shown()).toEqual([false, 'true', '/assets/UI/Kit/lock.png']);
    expect($(coarse ? '.hud-orb--lock' : '.hud-slot--lock')).toBe(lock);
  });

  it('puts the abilities learned in the slots after slot 1, in the order given, each named, drawn, and keyed, and reports a press', () => {
    const { hud, $, button, named } = makeHUD();
    const slots = () =>
      [...$('.hud-slots').children].slice(1, 6).map((slot) => [slot.querySelector('.hud-slot__key')?.textContent, slot.getAttribute('aria-label')]);

    hud.renderAbilities([ready('cleave'), ready('lunge')]);
    expect(slots()).toEqual([
      ['2', 'Cleave'],
      ['3', 'Lunge'],
      ['4', null],
      ['5', null],
      ['6', null],
    ]);
    expect([drawnPicture(button('Cleave')), drawnPicture(button('Lunge'))]).toEqual([ABILITY_PICTURES.cleave, ABILITY_PICTURES.lunge]);
    button('Lunge').click();
    expect(named('onUseAbility')).toEqual([['lunge']]);

    // An ability learned earlier in the order moves the later ones along.
    hud.renderAbilities([ready('cleave'), ready('brace'), ready('lunge')]);
    expect(slots().map(([key, label]) => `${label}:${key}`)).toEqual(['Cleave:2', 'Brace:3', 'Lunge:4', 'null:5', 'null:6']);
    hud.renderAbilities([]);
    expect($('.hud-slots').querySelectorAll('.hud-slot--empty')).toHaveLength(5);
  });

  it('grays an ability out while the server would not act on it, and sweeps it from the start the server gave while it waits on a cooldown, counting its own down', () => {
    const { hud, button } = makeHUD();
    const slot = () => button('Brace');
    const sweep = () => slot().querySelector<HTMLElement>('.hud-sweep')!;
    const seconds = () => slot().querySelector('.hud-sweep__seconds')?.textContent;
    const look = () => [
      slot().disabled,
      slot().classList.contains('hud-ability--grayed'),
      sweep().classList.contains('hidden'),
      slot().getAttribute('aria-description'),
    ];

    hud.renderAbilities([{ ...ready('brace'), refusal: 'recipient' }]);
    expect(look()).toEqual([true, true, true, null]);
    hud.renderAbilities([ready('brace')]);
    expect(look()).toEqual([false, false, true, null]);

    // Fifteen seconds that began five ago, at 1000 on the HUD's clock.
    const ownCooldown = { startedAtMs: -4000, endsAtMs: 11000, global: false };
    hud.renderAbilities([{ ...ready('brace'), cooldown: ownCooldown }]);
    expect(look()).toEqual([true, false, false, 'cooling down']);
    expect([sweep().style.animationDuration, sweep().style.animationDelay, seconds()]).toEqual(['15000ms', '-5000ms', '10s']);
    const swept = sweep();
    clock = 2000;
    hud.tick(clock, NO_CLOCK);
    expect(seconds()).toBe('9s');
    // Out of reach as well, it is grayed out under the same sweep.
    hud.renderAbilities([{ ...ready('brace'), refusal: 'recipient', cooldown: ownCooldown }]);
    expect(look()).toEqual([true, true, false, 'cooling down']);
    expect(sweep()).toBe(swept);

    // The global cooldown sweeps anew and counts nothing down.
    hud.renderAbilities([{ ...ready('brace'), cooldown: { startedAtMs: 2000, endsAtMs: 2750, global: true } }]);
    expect(sweep()).not.toBe(swept);
    expect([sweep().style.animationDuration, sweep().style.animationDelay, seconds()]).toEqual(['750ms', '0ms', '']);
    hud.renderAbilities([ready('brace')]);
    expect(look()).toEqual([false, false, true, null]);
  });

  it("shows the player's Shade's own frame under theirs while it stands, pulsing below 30%, fading out as it falls", () => {
    const { hud, $ } = makeHUD();
    const frame = $('.hud-shade');
    const shown = () => [
      frame.classList.contains('hidden'),
      frame.classList.contains('hud-shade--low'),
      frame.classList.contains('hud-shade--gone'),
      frame.querySelector('.hud-bar')!.getAttribute('aria-label'),
    ];
    hud.renderShade(undefined);
    expect(frame.classList.contains('hidden')).toBe(true);
    hud.renderShade({ health: 0.5, fallen: false });
    expect(shown()).toEqual([false, false, false, 'Health 50%']);
    hover(frame);
    expect(tipSays(hud.root)).toEqual(['Your Shade', 'It fights what you fight. Out of a fight it heals by itself.']);
    hud.renderShade({ health: 0.2, fallen: false });
    expect(shown()).toEqual([false, true, false, 'Health 20%']);
    hud.renderShade({ health: 0, fallen: true });
    // It leaves at once, and its frame fades out where it fell.
    hud.renderShade(undefined);
    expect(shown()).toEqual([false, false, true, 'Health 0%']);
    clock += SHADE_FADE_MS;
    hud.tick(clock, NO_CLOCK);
    expect(frame.classList.contains('hidden')).toBe(true);
    // Sent away standing, it goes at once.
    hud.renderShade({ health: 1, fallen: false });
    hud.renderShade(undefined);
    expect(frame.classList.contains('hidden')).toBe(true);
  });

  it("shows the player's own frame with their portrait, name, people, and role, and reports a press on it", () => {
    const { hud, $, named } = makeHUD();
    const frame = $<HTMLButtonElement>('.hud-unit--self');
    const portrait = hud.portraits.own;
    expect(portrait.parentElement).toBe(frame);
    expect([portrait.className, portrait.getAttribute('aria-hidden')]).toEqual(['hud-portrait', 'true']);

    hud.renderSelf(HEALER);
    // The portrait carries the player's level alone, uncolored.
    expect([...portrait.children].map((child) => [child.className, child.textContent])).toEqual([['hud-level-chip', '1']]);
    expect(frame.hasAttribute('data-con')).toBe(false);
    expect(frame.querySelector('.hud-unit__name')?.textContent).toBe('Smokewalker');
    expect(frame.querySelector('.hud-unit__traits')?.textContent).toBe('Vigils · Healer');
    expect(frame.getAttribute('aria-pressed')).toBe('false');

    hud.renderSelf({ ...HEALER, people: 'lumina', role: undefined, condition: 'grazed', targeted: true });
    expect(frame.querySelector('.hud-unit__traits')?.textContent).toBe('Lumina · No role yet');
    // The name stays plain text, and no word names the condition.
    expect(frame.querySelector('.hud-unit__name')?.getAttribute('style')).toBeNull();
    expect(frame.textContent).toBe('1SmokewalkerLumina · No role yet');
    expect(frame.getAttribute('aria-pressed')).toBe('true');

    // A people this client does not know is not named.
    hud.renderSelf({ ...HEALER, people: undefined });
    expect(frame.querySelector('.hud-unit__traits')?.textContent).toBe('Healer');
    expect(frame.querySelector('.hud-portrait')).toBe(portrait);
    expect(hud.portraits.own).toBe(portrait);

    frame.click();
    expect(named('onPressOwnFrame')).toEqual([[]]);
  });

  it('shows the effects on the player and on their target in a row on each frame, each with the whole seconds it has left, by the picture of the ability it comes from or its own glyph', () => {
    const { hud, $ } = makeHUD();
    const ghost = clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost' });
    const own = $('.hud-unit--self .hud-effects');
    const shown = (row: Element) =>
      [...row.querySelectorAll<HTMLElement>('.hud-effect')].map((effect) => [
        drawnPicture(effect) ?? drawnGlyph(effect),
        effect.textContent,
        effect.getAttribute('aria-label'),
      ]);
    expect(own.getAttribute('aria-label')).toBe('Effects');
    // Empty, the row stays out of the frame's accessible name.
    hud.renderSelf(HEALER);
    expect(own.getAttribute('aria-hidden')).toBe('true');

    hud.renderSelf({ ...HEALER, effects: [{ effectId: 'braced', endsAtMs: 4200 }] });
    expect(own.getAttribute('aria-hidden')).toBeNull();
    expect(shown(own)).toEqual([[ABILITY_PICTURES.brace, '4s', 'Braced, 4 s left']]);
    const braced = own.firstElementChild;
    clock = 2300;
    hud.tick(clock, NO_CLOCK);
    expect(shown(own)).toEqual([[ABILITY_PICTURES.brace, '2s', 'Braced, 2 s left']]);
    // Applied again, it keeps its element and starts its seconds over.
    hud.renderSelf({ ...HEALER, effects: [{ effectId: 'braced', endsAtMs: 7000 }] });
    expect(own.firstElementChild).toBe(braced);
    expect(own.textContent).toBe('5s');

    // One without seconds lasts while its holder does.
    hud.renderTarget(
      { entity: ghost, health: 1, effects: [{ effectId: 'challenged' }, { effectId: 'stony' }], channel: undefined, raise: undefined },
      false,
      1,
    );
    expect(shown($('.hud-unit--target .hud-effects'))).toEqual([
      [ABILITY_PICTURES.challenge, '', 'Challenged'],
      [HUD_ICONS.stony.image, '', 'Stony'],
    ]);
    hud.renderSelf(HEALER);
    expect(own.childElementCount).toBe(0);
    expect(own.getAttribute('aria-hidden')).toBe('true');
  });

  it("shows the player's own channel on a named bar above the belt and another's under the target frame, each draining from when it began, and keeps its elements while the channel is the same", () => {
    const { hud, $ } = makeHUD();
    const bren = clientEntity({ id: 'peer-1', kind: 'peer', name: 'Bren' });
    const own = $('.hud-belt__panel .hud-cast--channel');
    const fill = (bar: Element) => bar.querySelector<HTMLElement>('.hud-timed__fill, .hud-cast__fill')!;
    hud.renderSelf(HEALER);
    expect(own.classList.contains('hidden')).toBe(true);

    const channel = { abilityId: 'deep-mend', startedAtMs: 1000, endsAtMs: 2500 } as const;
    clock = 1200;
    hud.renderSelf({ ...HEALER, channel });
    expect(own.classList.contains('hidden')).toBe(false);
    expect(own.getAttribute('aria-label')).toBe('Channeling Deep Mend');
    expect([$('.hud-cast--channel .hud-cast__name').textContent, $('.hud-cast--channel .hud-cast__left').textContent]).toEqual(['Deep Mend', '1.3']);
    expect(fill(own).classList.contains('hud-cast__fill--channel')).toBe(true);
    // The thin bar under the own frame does not show the player's own channel.
    expect($('.hud-unit--self .hud-timed').classList.contains('hidden')).toBe(true);
    // Rendered late, a tab hidden or drawing slowly, it is already as far drained as the channel has run.
    const drained = fill(own);
    expect([drained.style.animationDuration, drained.style.animationDelay]).toEqual(['1500ms', '-200ms']);
    clock = 1800;
    hud.renderSelf({ ...HEALER, channel: { ...channel } });
    expect(fill(own)).toBe(drained);
    hud.tick(1840, NO_CLOCK);
    expect($('.hud-cast--channel .hud-cast__left').textContent).toBe('0.7');
    // Its seconds run out with no frame to say so.
    hud.tick(2500, NO_CLOCK);
    expect(own.classList.contains('hidden')).toBe(true);

    // A new channel starts a new drain.
    clock = 1800;
    hud.renderSelf({ ...HEALER, channel: { abilityId: 'deep-mend', startedAtMs: 1800, endsAtMs: 3000 } });
    expect(fill(own)).not.toBe(drained);
    expect([fill(own).style.animationDuration, fill(own).style.animationDelay]).toEqual(['1200ms', '0ms']);
    hud.renderSelf(HEALER);
    expect(own.classList.contains('hidden')).toBe(true);

    const target = $('.hud-unit--target .hud-timed');
    hud.renderTarget({ entity: bren, health: 1, effects: [], channel, raise: undefined }, false, 1);
    expect(target.classList.contains('hidden')).toBe(false);
    expect(target.getAttribute('aria-label')).toBe('Channeling Deep Mend');
    hud.renderTarget({ entity: bren, health: 1, effects: [], channel: undefined, raise: undefined }, false, 1);
    expect(target.classList.contains('hidden')).toBe(true);
  });

  it("names a boss's move under way on a bar under the target frame, filling in the telegraph's red toward its strike, with the seconds left", () => {
    const { hud, $ } = makeHUD();
    const ver = clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ver', rank: 'boss' });
    const cast = $('.hud-unit--target .hud-cast--cast');
    clock = 2000;
    hud.renderTarget(
      { entity: ver, health: 1, effects: [], channel: undefined, raise: undefined, cast: { kind: 'choke', startedAtMs: 1000, endsAtMs: 5000 } },
      false,
      1,
    );
    expect(cast.classList.contains('hidden')).toBe(false);
    expect([$('.hud-cast--cast .hud-cast__name').textContent, $('.hud-cast--cast .hud-cast__left').textContent]).toEqual(['Choke', '3.0']);
    expect(cast.getAttribute('aria-label')).toBe('Casting Choke');
    const filling = cast.querySelector<HTMLElement>('.hud-cast__fill')!;
    expect(filling.classList.contains('hud-cast__fill--cast')).toBe(true);
    expect([filling.style.animationDuration, filling.style.animationDelay]).toEqual(['4000ms', '-1000ms']);
    hud.tick(4950, NO_CLOCK);
    expect($('.hud-cast--cast .hud-cast__left').textContent).toBe('0.1');
    hud.tick(5000, NO_CLOCK);
    expect(cast.classList.contains('hidden')).toBe(true);
    clock = 5000;
    hud.renderTarget(
      { entity: ver, health: 1, effects: [], channel: undefined, raise: undefined, cast: { kind: 'wing-gust', startedAtMs: 5000, endsAtMs: 7000 } },
      false,
      1,
    );
    expect($('.hud-cast--cast .hud-cast__name').textContent).toBe('Wing Gust');
    hud.renderTarget({ entity: ver, health: 1, effects: [], channel: undefined, raise: undefined }, false, 1);
    expect(cast.classList.contains('hidden')).toBe(true);
  });

  it("puts the player's threat on the target frame's top edge, tinted by its status, 100% while they lead it alone, and none without a share", () => {
    const { hud, $ } = makeHUD();
    const ghost = clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost' });
    const box = $('.hud-unit--target .hud-threat');
    const render = (threat: { status: number; share?: number; targetId?: string } | undefined) =>
      hud.renderTarget(
        { entity: ghost, health: 1, effects: [], channel: undefined, raise: undefined, threat: threat && { monsterId: 'monster:1', ...threat } },
        false,
        1,
      );
    const reads = () => (box.classList.contains('hidden') ? undefined : [box.textContent, box.dataset['threat']]);
    render(undefined);
    expect(reads()).toBeUndefined();
    render({ status: 3, share: 140, targetId: 'self' });
    expect(reads()).toEqual(['140%', '3']);
    expect(box.getAttribute('aria-label')).toBe('Threat 140%');
    render({ status: 3, targetId: 'self' });
    expect(reads()).toEqual(['100%', '3']);
    render({ status: 2, share: 104, targetId: 'self' });
    expect(reads()).toEqual(['104%', '2']);
    render({ status: 1, share: 92, targetId: 'peer' });
    expect(reads()).toEqual(['92%', '1']);
    render({ status: 0, share: 61, targetId: 'peer' });
    expect(reads()).toEqual(['61%', '0']);
    render({ status: 0 });
    expect(reads()).toBeUndefined();
  });

  it('stands whom the target is after beside the target frame, with their name and health, and none while it is after no one', () => {
    const { hud, $ } = makeHUD();
    const ghost = clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost' });
    const mira = clientEntity({ id: 'peer-1', kind: 'peer', name: 'Mira', condition: 'wounded' });
    const tot = $('.hud-unit--target .hud-tot');
    expect(hud.portraits.targetOfTarget.parentElement).toBe(tot);
    const render = (targetOfTarget: { entity: typeof mira; health: number } | undefined) =>
      hud.renderTarget({ entity: ghost, health: 1, effects: [], channel: undefined, raise: undefined, targetOfTarget }, false, 1);
    render(undefined);
    expect(tot.classList.contains('hidden')).toBe(true);
    render({ entity: mira, health: 0.6 });
    expect(tot.classList.contains('hidden')).toBe(false);
    expect($('.hud-tot .hud-unit__name').textContent).toBe('Mira');
    expect($<HTMLElement>('.hud-tot .hud-bar__fill').style.width).toBe('60.00%');
    expect(hud.occluders).toContain(tot);
    render(undefined);
    expect(tot.classList.contains('hidden')).toBe(true);
    hud.renderTarget(undefined, false, 1);
    expect(tot.classList.contains('hidden')).toBe(true);
  });

  it("pulses the screen's edge red under every other part while the Health is at 35% or below, and not while fallen", () => {
    const { hud, $ } = makeHUD();
    const edge = $('.hud-low-health');
    expect(hud.root.firstElementChild).toBe(edge);
    hud.renderLowHealth(undefined, false);
    expect(edge.classList.contains('hidden')).toBe(true);
    hud.renderLowHealth(0.36, false);
    expect(edge.classList.contains('hidden')).toBe(true);
    hud.renderLowHealth(0.35, false);
    expect(edge.classList.contains('hidden')).toBe(false);
    hud.renderLowHealth(0, true);
    expect(edge.classList.contains('hidden')).toBe(true);
  });

  it("hangs a raise's bar under the target frame and the own frame, filling from as far as the raise has gone, and re-timed only at a new snapshot", () => {
    const { hud, $ } = makeHUD();
    const mira = clientEntity({ id: 'peer-1', kind: 'peer', name: 'Mira', condition: 'fallen' });
    const target = $('.hud-unit--target .hud-timed');
    const fill = (bar: Element) => bar.querySelector<HTMLElement>('.hud-timed__fill')!;
    const timing = (bar: Element) => [fill(bar).style.animationDuration, fill(bar).style.animationDelay, fill(bar).style.animationTimingFunction];
    const raise = { progress: 0.25, seconds: 4.5, healerNames: ['Lumi'], atMs: 1000, endsAtMs: 5500 };
    clock = 1200;
    hud.renderTarget({ entity: mira, health: 0, effects: [], channel: undefined, raise }, false, 1);
    expect(target.classList.contains('hidden')).toBe(false);
    expect(target.getAttribute('aria-label')).toBe('Being drawn back by Lumi');
    expect(fill(target).classList.contains('hud-timed__fill--raise')).toBe(true);
    // Rendered late, it is already as far filled as the raise has gone since its snapshot.
    expect(timing(target)).toEqual(['4500ms', '-200ms', 'linear(0.2500 0.00%, 1.0000 100.00%)']);
    const filling = fill(target);
    clock = 2500;
    hud.renderTarget({ entity: { ...mira }, health: 0, effects: [], channel: undefined, raise: { ...raise } }, false, 1);
    expect(fill(target)).toBe(filling);

    // At twice the pace, half done with 1.5 s left, the new fill starts half full.
    hud.renderTarget(
      {
        entity: mira,
        health: 0,
        effects: [],
        channel: undefined,
        raise: { progress: 0.5, seconds: 1.5, healerNames: ['Lumi', 'Bren'], atMs: 2500, endsAtMs: 4000 },
      },
      false,
      1,
    );
    expect(fill(target)).not.toBe(filling);
    expect(target.getAttribute('aria-label')).toBe('Being drawn back by Lumi and Bren');
    expect(timing(target)).toEqual(['1500ms', '0ms', 'linear(0.5000 0.00%, 1.0000 100.00%)']);
    hud.renderTarget({ entity: mira, health: 0, effects: [], channel: undefined, raise: undefined }, false, 1);
    expect(target.classList.contains('hidden')).toBe(true);

    // The player lying fallen sees it under their own frame, and a raise is shown over a channel.
    const own = $('.hud-unit--self .hud-timed');
    const channel = { abilityId: 'deep-mend', startedAtMs: 1000, endsAtMs: 2500 } as const;
    hud.renderSelf({ ...HEALER, condition: 'fallen', channel, raise: { progress: 0, seconds: 6, healerNames: [], atMs: 2500, endsAtMs: 8500 } });
    expect(own.classList.contains('hidden')).toBe(false);
    expect(own.getAttribute('aria-label')).toBe('Being drawn back');
    expect(fill(own).classList.contains('hud-timed__fill--raise')).toBe(true);
    hud.renderSelf({ ...HEALER, condition: 'fallen' });
    expect(own.classList.contains('hidden')).toBe(true);
  });

  it('hangs a full, still bar under the own frame while the player is dragged, named for who drags them, and shows a raise over it', () => {
    const { hud, $ } = makeHUD();
    const own = $('.hud-unit--self .hud-timed');
    const fill = () => own.querySelector<HTMLElement>('.hud-timed__fill')!;
    hud.renderSelf({ ...HEALER, condition: 'fallen', heldBy: 'Mira' });
    expect(own.classList.contains('hidden')).toBe(false);
    expect(own.getAttribute('aria-label')).toBe('Dragged by Mira');
    expect(fill().classList.contains('hud-timed__fill--held')).toBe(true);
    expect([fill().style.animationDuration, fill().style.animationDelay]).toEqual(['', '']);
    const held = fill();
    clock += 5000;
    hud.renderSelf({ ...HEALER, condition: 'fallen', heldBy: 'Mira' });
    expect(fill()).toBe(held);

    hud.renderSelf({
      ...HEALER,
      condition: 'fallen',
      heldBy: 'Mira',
      raise: { progress: 0, seconds: 6, healerNames: ['Lumi'], atMs: clock, endsAtMs: clock + 6000 },
    });
    expect(own.getAttribute('aria-label')).toBe('Being drawn back by Lumi');
    hud.renderSelf({ ...HEALER, condition: 'fallen' });
    expect(own.classList.contains('hidden')).toBe(true);
  });

  it("holds a raise's bar while a channel holds a Healer's pace back, and fills it on from there to where the next snapshot starts it", () => {
    const { hud, $ } = makeHUD();
    const mira = clientEntity({ id: 'peer-1', kind: 'peer', name: 'Mira', condition: 'fallen' });
    const target = $('.hud-unit--target .hud-timed');
    const easing = () => target.querySelector<HTMLElement>('.hud-timed__fill')!.style.animationTimingFunction;
    const show = (raise: { progress: number; seconds: number; pausedSeconds?: number[] }) =>
      hud.renderTarget(
        { entity: mira, health: 0, effects: [], channel: undefined, raise: { ...raise, healerNames: ['Lumi'], atMs: 0, endsAtMs: raise.seconds * 1000 } },
        false,
        1,
      );

    // A lone Healer channeling for 1.5 s of the 6 left: it holds a quarter done until the channel ends.
    show({ progress: 0.25, seconds: 6, pausedSeconds: [1.5] });
    expect(easing()).toBe('linear(0.2500 0.00%, 0.2500 25.00%, 1.0000 100.00%)');
    // Two, one channeling for a second: one pace until then, two after, so a sixth of the raise is done by then.
    show({ progress: 0.25, seconds: 2.75, pausedSeconds: [0, 1] });
    expect(easing()).toBe('linear(0.2500 0.00%, 0.4167 36.36%, 1.0000 100.00%)');
    // The snapshot as the channel ends starts the bar where it stood.
    show({ progress: 0.25 + 1 / 6, seconds: 1.75 });
    expect(easing()).toBe('linear(0.4167 0.00%, 1.0000 100.00%)');
  });

  it('names an elite target by its trait and its kind, and again once its trait changes', () => {
    const { hud, $ } = makeHUD();
    const ghost = clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost', rank: 'elite', trait: 'stony' });
    hud.renderTarget({ entity: ghost, health: 1, effects: [], channel: undefined, raise: undefined }, false, 1);
    expect($('.hud-unit--target .hud-unit__name').textContent).toBe('Stony Ghost');
    hud.renderTarget({ entity: { ...ghost, trait: 'shielded' }, health: 1, effects: [], channel: undefined, raise: undefined }, false, 1);
    expect($('.hud-unit--target .hud-unit__name').textContent).toBe('Shielded Ghost');
  });

  it('frames the target with its name, its health, and a ✕ that clears it, and names its condition and the lock only to assistive tech', () => {
    const { hud, $, button, named } = makeHUD();
    const frame = $('.hud-unit--target');
    const ghost = clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost', condition: 'wounded' });
    // Its portrait is drawn by the scene in the circle, and carries no sigil, only a level, hidden for a target with none.
    expect(hud.portraits.target.parentElement).toBe(frame);
    expect([...hud.portraits.target.children].map((child) => child.className)).toEqual(['hud-level-chip hidden']);

    hud.renderTarget({ entity: ghost, health: 0.625, effects: [], channel: undefined, raise: undefined }, false, 1);
    expect(frame.classList.contains('hidden')).toBe(false);
    expect(frame.textContent).toBe('Ghost');
    expect(frame.querySelector('.hud-unit__name')?.textContent).toBe('Ghost');
    expect(frame.getAttribute('style')).toBeNull();
    expect(frame.getAttribute('aria-label')).toBe('Target, wounded');
    expect(frame.querySelector<HTMLElement>('.hud-bar__fill')?.style.width).toBe('62.50%');
    const children = [...frame.querySelectorAll('*')];
    hud.renderTarget({ entity: ghost, health: 0.42, effects: [], channel: undefined, raise: undefined }, true, 1);
    expect(frame.querySelector<HTMLElement>('.hud-bar__fill')?.style.width).toBe('42.00%');
    expect(frame.getAttribute('aria-label')).toBe('Target, wounded, facing locked');
    expect(frame.textContent).toBe('Ghost');
    hud.renderTarget({ entity: { ...ghost, condition: 'hurt' }, health: 0.3, effects: [], channel: undefined, raise: undefined }, false, 1);
    expect(frame.getAttribute('aria-label')).toBe('Target, hurt');
    // A frame that swapped its elements under the pointer would lose a press on its ✕.
    expectSameElements([...frame.querySelectorAll('*')], children);
    hud.renderTarget(
      { entity: clientEntity({ id: 'peer-1', kind: 'peer', name: 'Mira' }), health: 1, effects: [], channel: undefined, raise: undefined },
      false,
      1,
    );
    expect(frame.querySelector('.hud-portrait')).toBe(hud.portraits.target);

    button('Clear target').click();
    expect(named('onClearTarget')).toEqual([[]]);
    hud.renderTarget(undefined, false, 1);
    expect(frame.classList.contains('hidden')).toBe(true);
  });

  it("colors a nightmare's level and name by its level against the player's, says in its tip what that means for experience, and colors no one else", () => {
    const { hud, $ } = makeHUD();
    const frame = $('.hud-unit--target');
    const framed = (entity: ClientEntity) => ({ entity, health: 1, effects: [], channel: undefined, raise: undefined });
    const shown = () => [frame.querySelector('.hud-level-chip')?.textContent, frame.dataset['con']];
    const wolf = clientEntity({ id: 'monster:1', kind: 'monster', name: 'Wolf', level: 3 });

    // Two levels below the player.
    hud.renderTarget(framed(wolf), false, 5);
    expect(shown()).toEqual(['3', 'green']);
    hover(frame);
    expect(tipSays(hud.root)).toEqual(['Level 3 Wolf', 'Weaker than you. It gives less experience.']);
    expect(hud.root.querySelector('[role="tooltip"] .hud-tip__line')?.getAttribute('data-con')).toBe('green');

    // The gray gap is 5 levels up to level 10 and 6 above it.
    hud.renderTarget(framed({ ...wolf, level: 5 }), false, 10);
    expect(shown()).toEqual(['5', 'gray']);
    hud.renderTarget(framed({ ...wolf, level: 6 }), false, 11);
    expect(shown()).toEqual(['6', 'green']);
    hud.renderTarget(framed({ ...wolf, level: 10 }), false, 11);
    expect(shown()).toEqual(['10', 'yellow']);
    hud.renderTarget(framed({ ...wolf, level: 13 }), false, 11);
    expect(shown()).toEqual(['13', 'orange']);
    hud.renderTarget(framed({ ...wolf, level: 15 }), false, 11);
    expect(shown()).toEqual(['15', 'red']);

    // A boss says so under its name, and a dreamer their people.
    const traits = () => {
      const node = $('.hud-unit--target .hud-unit__traits');
      return node.classList.contains('hidden') ? undefined : node.textContent;
    };
    expect(traits()).toBeUndefined();
    const boar = clientEntity({ id: 'monster:2', kind: 'monster', name: 'Boar', level: 9, rank: 'boss' });
    hud.renderTarget(framed(boar), false, 9);
    expect(traits()).toBe('Boss');
    hud.tick(clock, NO_CLOCK);
    expect(tipSays(hud.root)).toEqual(['Level 9 Boar', 'An even match.']);

    // Another dreamer is no enemy, so they have a level and no color, and an NPC has neither.
    hud.renderTarget(framed(clientEntity({ id: 'peer-1', kind: 'peer', name: 'Mira', level: 12, people: 'sopors' })), false, 9);
    expect([...shown(), traits()]).toEqual(['12', undefined, 'Sopors']);
    hud.tick(clock, NO_CLOCK);
    expect(tipSays(hud.root)).toEqual(['Level 12 Mira']);
    hud.renderTarget(framed(clientEntity({ id: 'npc:EdariaLibrary/libus', kind: 'npc', name: 'Libus' })), false, 9);
    expect([frame.querySelector('.hud-level-chip')?.classList.contains('hidden'), frame.dataset['con']]).toEqual([true, undefined]);
  });

  it("recolors the target as the player's level or the target's changes, keeping its elements", () => {
    const { hud, $ } = makeHUD();
    const frame = $('.hud-unit--target');
    const wolf = clientEntity({ id: 'monster:1', kind: 'monster', name: 'Wolf', level: 7 });
    const framed = (entity: ClientEntity) => ({ entity, health: 1, effects: [], channel: undefined, raise: undefined });
    hud.renderTarget(framed(wolf), false, 7);
    expect(frame.dataset['con']).toBe('yellow');
    const children = [...frame.querySelectorAll('*')];
    // The player's progression raises them past it.
    hud.renderTarget(framed(wolf), false, 9);
    expect(frame.dataset['con']).toBe('green');
    hud.renderTarget(framed({ ...wolf, level: 8 }), false, 9);
    expect([frame.querySelector('.hud-level-chip')?.textContent, frame.dataset['con']]).toEqual(['8', 'yellow']);
    expectSameElements([...frame.querySelectorAll('*')], children);
  });

  it("names the player's level and role in their own frame's tip, their level alone before a role", () => {
    const { hud, $ } = makeHUD();
    const frame = $('.hud-unit--self');
    hud.renderSelf({ ...HEALER, level: 12 });
    expect(frame.querySelector('.hud-level-chip')?.textContent).toBe('12');
    hover(frame);
    expect(tipSays(hud.root)).toEqual(['Target yourself', 'Level 12 Healer']);
    hud.renderSelf({ ...HEALER, role: undefined, level: 2 });
    hud.tick(clock, NO_CLOCK);
    expect(tipSays(hud.root)).toEqual(['Target yourself', 'Level 2']);
  });

  it('fills the level bar under the slots by how far the player has come toward the next level, and moves it with each progression', () => {
    const { hud, $ } = makeHUD();
    const bar = $('.hud-belt__panel > .hud-level');
    const widths = () => ['.hud-level__light', '.hud-level__fill'].map((part) => bar.querySelector<HTMLElement>(part)!.style.width);
    hud.renderProgression({ ...NO_PROGRESSION_MESSAGE, level: 9, experience: 1512, talents: [] });
    expect([bar.textContent, bar.getAttribute('aria-label'), ...widths()]).toEqual(['Level 9', 'Level 9', '42.00%', '42.00%']);
    hover(bar);
    expect(tipSays(hud.root)).toEqual(['Level 9', '1,512 of 3,600 experience to level 10.']);
    const fill = bar.querySelector('.hud-level__fill');
    hud.renderProgression({ ...NO_PROGRESSION_MESSAGE, level: 9, experience: 1800, talents: [] });
    expect(widths()).toEqual(['50.00%', '50.00%']);
    // A gain moves the fills it has, so they slide there.
    expect(bar.querySelector('.hud-level__fill')).toBe(fill);
    // A level risen starts them afresh, rather than sliding back.
    hud.renderProgression({ ...NO_PROGRESSION_MESSAGE, level: 10, experience: 0, talents: [] });
    expect([bar.textContent, ...widths(), bar.querySelector('.hud-level__fill') === fill]).toEqual(['Level 10', '0.00%', '0.00%', false]);
    // At the cap the bar is full, and the tip asks for nothing more.
    hud.renderProgression({ ...NO_PROGRESSION_MESSAGE, level: LEVEL_CAP, experience: 0, talents: [] });
    hud.tick(clock, NO_CLOCK);
    expect([widths(), tipSays(hud.root)]).toEqual([['100.00%', '100.00%'], ['Level 30']]);
  });

  it('says a gain of experience by the belt for its time, and a level risen in a banner with what its points are for and what it gave the pools', () => {
    const { hud, $ } = makeHUD();
    const bar = $('.hud-level');
    const banner = $('.hud-quest-banner');
    const gain = () => bar.querySelector('.hud-level__gain')?.textContent;
    hud.renderProgression({ ...NO_PROGRESSION_MESSAGE, level: 9, experience: 3460, talents: [] });
    hud.showExperience(0.4, undefined, 'fighter', undefined);
    expect(gain()).toBeUndefined();
    hud.showExperience(68.4, undefined, 'fighter', undefined);
    expect([gain(), banner.classList.contains('hidden'), bar.classList.contains('hud-level--risen')]).toEqual(['+68 experience', true, false]);
    clock += EXPERIENCE_GAIN_MS;
    hud.tick(clock, NO_CLOCK);
    expect(gain()).toBeUndefined();

    hud.renderProgression({ ...NO_PROGRESSION_MESSAGE, level: 11, experience: 20, talents: [] });
    hud.showExperience(3780, { from: 9, to: 11 }, 'fighter', undefined);
    expect([gain(), bar.classList.contains('hud-level--risen')]).toEqual(['+3,780 experience', true]);
    expect([...banner.querySelectorAll('p')].map((line) => line.textContent)).toEqual([
      'Level 11',
      '1 point for your Fighter talents',
      'Pugnax can show you two new ways to fight',
      '+4 Health · +2 Balance · +2 Spirit',
    ]);
  });

  it.each<[string, number, Role | undefined, Spec | undefined, string[]]>([
    ['a later path level, a point waiting for the path', 11, 'mystic', undefined, ['1 point waits for the path you choose']],
    ["a path level on a path, a point for the path's talents", 11, 'mystic', 'mystic-summoner', ['1 point for your Shadecaller talents']],
    ['a level with no role, no point line', 3, undefined, undefined, []],
  ])('says what the points of %s are for', (_label, from, role, spec, lines) => {
    const { hud, $ } = makeHUD();
    hud.showExperience(500, { from, to: from + 1 }, role, spec);
    expect([...$('.hud-quest-banner').querySelectorAll('.hud-quest-banner__line:not(.hud-quest-banner__line--small)')].map((line) => line.textContent)).toEqual(
      lines,
    );
  });

  it('says a path taken as a banner: what it gave the first time, what went to the bag, and an ability with no empty place, or that all is as left', () => {
    const { hud, $ } = makeHUD();
    const said = (): (string | null)[] => [...$('.hud-quest-banner').querySelectorAll('p')].map((line) => line.textContent);
    hud.showPathTaken({ spec: 'fighter-tank', again: false, stowed: [item('sword', 'sword-2')], waiting: 'shield-wall' });
    expect(said()).toEqual([
      'You are now a',
      'Shieldbearer',
      'You learned Shield Wall and Stand Fast.',
      'Your Short Sword went into your bag.',
      'Your slots are full. Shield Wall waits in Talents, under Abilities.',
    ]);
    clock += 10_000;
    hud.tick(clock, NO_CLOCK);
    hud.showPathTaken({ spec: 'mystic-summoner', again: true, stowed: [], waiting: undefined });
    expect(said()).toEqual(['You are now a', 'Shadecaller', 'Your talents and your slots are as you left them.']);
  });

  it('says a level risen on a finger without what it gave the pools, the level bar standing on its own', () => {
    const { hud, $ } = makeHUD(true);
    expect($('.hud-level').parentElement).toBe(hud.root);
    hud.showExperience(200, { from: 3, to: 4 }, 'healer', undefined);
    expect([...$('.hud-quest-banner').querySelectorAll('p')].map((line) => line.textContent)).toEqual(['Level 4', '1 point for your Healer talents']);
  });

  it('shows the world clock with the moon by night and the sun by day, and the place the player stands in', () => {
    const { hud, $ } = makeHUD();
    const day = 500 * 336 * 86400;
    const time = () => `${$('.hud-clock__glyph').classList.contains('hud-clock__glyph--day') ? 'sun' : 'moon'} ${$('.hud-clock__time').textContent}`;

    hud.tick(clock, { worldSeconds: day + 22 * 3600 + 40 * 60 + 30, place: placeName('EdariaArena') });
    expect(time()).toBe('moon 22:40');
    expect($('.hud-clock__place').textContent).toBe('Arena');
    hud.tick(clock, { worldSeconds: day + 14 * 3600 + 5 * 60, place: placeName('EdariaSquare') });
    expect(time()).toBe('sun 14:05');
    expect($('.hud-clock__glyph').getAttribute('aria-hidden')).toBe('true');
    expect($('.hud-clock__place').textContent).toBe('Edaria');
    // The sun is up from 6 to 20, as the world's light has it.
    hud.tick(clock, { worldSeconds: day + 5 * 3600 + 59 * 60, place: undefined });
    expect(time()).toBe('moon 05:59');
    hud.tick(clock, { worldSeconds: day + 6 * 3600, place: undefined });
    expect(time()).toBe('sun 06:00');
    hud.tick(clock, { worldSeconds: day + 19 * 3600 + 59 * 60, place: undefined });
    expect(time()).toBe('sun 19:59');
    hud.tick(clock, { worldSeconds: day + 20 * 3600, place: undefined });
    expect(time()).toBe('moon 20:00');
  });

  it('opens the Players and Character windows from the menu, Players beside Character, lit while open, and closes each with the ✕ on its corner', () => {
    const { hud, $, button, named } = makeHUD();
    const players = $('.hud-window--players');
    const character = $('.hud-window--character');

    button('Players').click();
    button('Character').click();
    expect([players.classList.contains('hidden'), character.classList.contains('hidden')]).toEqual([false, false]);
    expect([button('Players').getAttribute('aria-pressed'), button('Character').getAttribute('aria-pressed')]).toEqual(['true', 'true']);
    expect([players.classList.contains('hud-window--beside'), character.classList.contains('hud-window--beside')]).toEqual([true, false]);
    // The newest on top.
    expect(Number(character.style.getPropertyValue('--hud-window-order'))).toBeGreaterThan(Number(players.style.getPropertyValue('--hud-window-order')));
    // The banner and the ✕ stand on the frame, outside the body, whose pages scroll.
    for (const window of [players, character]) {
      expect([...window.children].map((node) => node.className)).toEqual(['overlay-title', 'fantasy-close', 'hud-window__body']);
    }

    // The banner names the dreamer, while the window and its ✕ go by what the window is.
    hud.renderSelf(HEALER);
    expect([character.querySelector('.overlay-title')?.textContent, character.getAttribute('aria-label')]).toEqual(['Smokewalker', 'Character']);

    button('Close Character').click();
    expect(character.classList.contains('hidden')).toBe(true);
    expect(players.classList.contains('hud-window--beside')).toBe(false);
    button('Players').click();
    expect(hud.isWindowOpen('players')).toBe(false);

    button('Settings').click();
    expect(named('onOpenSettings')).toEqual([[]]);
  });

  it("names the Character window, the Players window, and the Quest log with their keys in the menu buttons' tips", () => {
    const { hud, button } = makeHUD();
    hover(button('Character'));
    expect([tipSays(hud.root), drawnGlyph(button('Character'))]).toEqual([['Character', 'C'], HUD_ICONS.character.image]);
    hover(button('Players'));
    expect([tipSays(hud.root), drawnGlyph(button('Players'))]).toEqual([['Players', 'O'], HUD_ICONS.players.image]);
    hover(button('Quest log'));
    expect([tipSays(hud.root), drawnGlyph(button('Quest log'))]).toEqual([['Quest log', 'L'], HUD_ICONS.quests.image]);
  });

  it('opens the Quest log from the menu, beside the Character window, lit while open, and closes it with Escape and its ✕', () => {
    const { hud, $, button } = makeHUD();
    const quests = $('.hud-window--quests');
    button('Quest log').click();
    expect([quests.classList.contains('hidden'), button('Quest log').getAttribute('aria-pressed')]).toEqual([false, 'true']);
    expect(quests.classList.contains('hud-window--beside')).toBe(false);
    button('Character').click();
    expect(quests.classList.contains('hud-window--beside')).toBe(true);
    expect(hud.occluders.includes(quests)).toBe(true);
    expect(hud.escape()).toBe(true);
    expect(hud.escape()).toBe(true);
    expect(hud.isWindowOpen('quests')).toBe(false);
    button('Quest log').click();
    button('Close Quest log').click();
    expect(quests.classList.contains('hidden')).toBe(true);
  });

  it('stands the Players window, Talents, and the Quest log beside the Character window where the window has room for both, and else stacks them, the newer on top', () => {
    const { hud, $, button } = makeHUD();
    const beside = () => (['players', 'talents', 'quests'] as const).map((id) => $(`.hud-window--${id}`).classList.contains('hud-window--beside'));
    for (const label of ['Talents', 'Quest log', 'Players']) button(label).click();
    expect(beside()).toEqual([false, false, false]);
    // The edge each side, the 456 px Character window, the gap, and Talents' 676 px, the log's 452 px, or the Players' 300 px.
    hud.setViewport(1176, 800);
    button('Character').click();
    expect(beside()).toEqual([true, true, true]);
    hud.setViewport(1175, 800);
    expect(beside()).toEqual([true, false, true]);
    hud.setViewport(951, 800);
    expect(beside()).toEqual([true, false, false]);
    hud.setViewport(799, 800);
    expect(beside()).toEqual([false, false, false]);
    // An open carrier's panel takes its width and a gap more: the board leaves the log room at 1440 px, and a master's does not.
    hud.setViewport(1440, 900);
    hud.setCarrierPanelOpen(BOARD);
    expect(beside()).toEqual([true, false, true]);
    hud.setCarrierPanelOpen(MASTER);
    expect(beside()).toEqual([true, false, false]);
  });

  it.each([
    [1440, 'shop', SHOP, [true, true, true, true]],
    [1440, 'board', BOARD, [true, true, true, true]],
    [1440, 'master', MASTER, [true, true, true, true]],
    [1100, 'shop', SHOP, [true, false, true, true]],
    [1100, 'board', BOARD, [true, false, true, true]],
    [1100, 'master', MASTER, [true, false, true, true]],
    [915, 'shop', SHOP, [false, false, true, true]],
    [759, 'shop', SHOP, [false, false, false, false]],
    [759, 'board', BOARD, [false, false, false, false]],
    [759, 'master', MASTER, [false, false, false, false]],
  ] as const)(
    'at %i px keeps beside the %s the windows both widths leave room for, and closes the others as it opens or the window narrows',
    (width, _label, carrier, fits) => {
      const { hud } = makeHUD();
      const ids = ['character', 'talents', 'quests', 'players'] as const;
      const open = () => ids.map((id) => hud.isWindowOpen(id));
      hud.setViewport(width, 900);
      for (const id of ids) hud.openWindow(id);
      expect([open(), ids.map((id) => hud.fitsBeside(id, carrier))]).toEqual([[true, true, true, true], fits]);
      hud.setCarrierPanelOpen(carrier);
      expect(open()).toEqual(fits);

      const { hud: wide } = makeHUD();
      wide.setCarrierPanelOpen(carrier);
      for (const id of ids) wide.openWindow(id);
      wide.setViewport(width, 900);
      expect(ids.map((id) => wide.isWindowOpen(id))).toEqual(fits);
    },
  );

  it('closes only what no longer fits as one panel gives way to a wider one', () => {
    const { hud } = makeHUD();
    hud.setViewport(1000, 800);
    hud.setCarrierPanelOpen(SHOP);
    hud.openWindow('character');
    hud.openWindow('players');
    hud.setCarrierPanelOpen(MASTER);
    expect([hud.isWindowOpen('character'), hud.isWindowOpen('players')]).toEqual([false, true]);
  });

  it("marks itself while the Shade's frame shows, its fading out included, so a carrier's panel starts under it", () => {
    const { hud } = makeHUD();
    const marked = () => hud.root.classList.contains('hud--shade-shown');
    expect(marked()).toBe(false);
    hud.renderShade({ health: 0.4, fallen: false });
    expect(marked()).toBe(true);
    hud.renderShade({ health: 0, fallen: true });
    expect(marked()).toBe(true);
    hud.tick(clock + SHADE_FADE_MS, NO_CLOCK);
    expect(marked()).toBe(false);
  });

  it('tells of every window it opens once it shows, and of every window it closes once it hides', () => {
    const { hud, $, button, named, callbacks } = makeHUD();
    const shown: boolean[] = [];
    const opened = callbacks.onWindowOpened;
    callbacks.onWindowOpened = (id) => {
      shown.push(hud.isWindowOpen(id) && !$(`.hud-window--${id}`).classList.contains('hidden'));
      opened(id);
    };
    button('Character').click();
    button('Quest log').click();
    button('Close Quest log').click();
    hud.setCarrierPanelOpen(BOARD);
    hud.setViewport(700, 800);
    expect([named('onWindowOpened'), named('onWindowClosed')]).toEqual([
      [['character'], ['quests']],
      [['quests'], ['character']],
    ]);
    expect(shown).toEqual([true, true]);
  });

  it('lists each quest held with its lines and how far it has come, and says where to turn in one that is done', () => {
    const { hud, $ } = makeHUD();
    const entries = () => [...$('.hud-list--quests').querySelectorAll('[role="listitem"]')].map((node) => [...node.querySelectorAll('h3, p')].map(readOut));
    const empty = $('.hud-quests__empty');
    hud.renderQuests({ active: [], done: [], bounties: [] }, 1, undefined);
    expect([empty.classList.contains('hidden'), empty.textContent, entries()]).toEqual([
      false,
      'You hold no quests. A gold ! marks who offers one, and a blue ! who has a bounty for you.',
      [],
    ]);
    expect([$('.hud-window--quests .overlay-title').textContent, $('.hud-quests__head').textContent]).toEqual(['Quest log', 'Your quests0/10']);

    hud.renderQuests(
      {
        active: [
          { questId: 'mystic-trial', progress: [1, 0, 1] },
          { questId: 'follow-through-task', progress: [3] },
          { questId: 'word-for-memor-fighter', progress: [1] },
        ],
        done: ['fighter-trial'],
        bounties: [],
      },
      1,
      undefined,
    );
    expect(empty.classList.contains('hidden')).toBe(true);
    expect(entries()).toEqual([
      ["The Mystics' Trial", 'Find the hidden places Tacita speaks of. 2 of 3', `Reward: ${experienceOf('mystic-trial')}`],
      [
        'Three Without a Fall',
        'Drive off 3 nightmares. 3 of 3',
        'Falling starts the count over.',
        'Return to Pugnax.',
        `Reward: ${experienceOf('follow-through-task')}`,
      ],
      ['A Word for Verna', 'Find Verna in the Blossom Meadow. 1 of 1', 'Turn it in to Verna.', `Reward: ${experienceOf('word-for-memor-fighter')}`],
    ]);
    expect([...$('.hud-list--quests').querySelectorAll('[role="listitem"]')].map((node) => node.classList.contains('quest-card--done'))).toEqual([
      false,
      true,
      true,
    ]);
    // A line met is struck through; a run met in part, two of the three hidden places, is not.
    expect([...$('.hud-list--quests').querySelectorAll('.quest-objective--met')].map((line) => line.textContent)).toEqual([
      'Drive off 3 nightmares. 3 of 3',
      'Find Verna in the Blossom Meadow. 1 of 1',
    ]);
    expect($('.hud-quests__count').textContent).toBe('3/10');
  });

  it('shares every quest held but a trial, from a row under the quest beside Give up', () => {
    const { hud, $, button, named } = makeHUD();
    const actions = () =>
      [...$('.hud-list--quests').querySelectorAll('[role="listitem"]')].map((node) => [
        node.getAttribute('data-quest'),
        [...node.querySelectorAll('.quest-card__actions button')].map((action) => action.textContent),
      ]);
    hud.renderQuests(
      {
        active: [
          { questId: 'fighter-trial', progress: [0] },
          { questId: 'restless-graves', progress: [2] },
        ],
        done: [],
        bounties: [],
      },
      1,
      undefined,
    );
    expect(actions()).toEqual([
      ['fighter-trial', ['Give up']],
      ['restless-graves', ['Share', 'Give up']],
    ]);
    button('Share Restless Graves with dreamers near you').click();
    expect(named('onShareQuest')).toEqual([['restless-graves']]);
  });

  it('shares a bounty held as it does a quest', () => {
    const { hud, $ } = makeHUD();
    const bounty = { day: 3, land: 'EdariaArena', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72 } } as const;
    hud.renderQuests({ active: [{ questId: bountyIdOf(bounty), progress: [2], definition: bounty }], done: [], bounties: [bounty] }, 1, undefined);
    expect([...$('.hud-list--quests').querySelectorAll('.quest-card__actions button')].map((action) => action.textContent)).toEqual(['Share', 'Give up']);
  });

  it('lists a bounty held by its definition, by what it asks over its land, and says to return to the bounty board once it is done', () => {
    const { hud, $ } = makeHUD();
    const entries = () => [...$('.hud-list--quests').querySelectorAll('[role="listitem"]')].map((node) => [...node.querySelectorAll('h3, p')].map(readOut));
    const bounty = { day: 3, land: 'EdariaArena', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72, gear: 1 } } as const;
    const holding = (count: number) => ({ active: [{ questId: bountyIdOf(bounty), progress: [count], definition: bounty }], done: [], bounties: [] });
    hud.renderQuests(holding(2), 1, undefined);
    expect(entries()).toEqual([['Drive off 6 Ghosts', 'Arena 2 of 6', 'Runs out in 5 h', 'Reward: 72c, 173 experience, a magic item']]);
    hud.renderQuests(holding(6), 1, undefined);
    expect(entries()).toEqual([
      ['Drive off 6 Ghosts', 'Arena 6 of 6', 'Return to the bounty board.', 'Runs out in 5 h', 'Reward: 72c, 173 experience, a magic item'],
    ]);
  });

  it("says to turn a bounty done in to its land's keeper", () => {
    const { hud, $ } = makeHUD();
    const bounty = { day: 3, land: 'Barrow', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72 } } as const;
    hud.renderQuests({ active: [{ questId: bountyIdOf(bounty), progress: [6], definition: bounty }], done: [], bounties: [] }, 1, undefined);
    expect($('.quest-card__return').textContent).toBe('Turn the bounty in to Memor.');
  });

  it("says each quest's reward under its lines, its experience among it, and rebuilds the log when the player's level changes", () => {
    const { hud, $ } = makeHUD();
    // Into the Crypt asks for two things, the others for one, and what follows the lines is what is read.
    const lines = [1, 2, 1];
    const rewards = () =>
      [...$('.hud-list--quests').querySelectorAll('[role="listitem"]')].map((node, index) =>
        readOut(node.querySelector(`p:nth-of-type(${lines[index]! + 1})`)),
      );
    const log: QuestLog = {
      active: [
        { questId: 'restless-graves', progress: [2] },
        { questId: 'into-the-crypt', progress: [0, 0] },
        { questId: 'follow-through-task', progress: [1] },
      ],
      done: [],
      bounties: [],
    };
    // Into the Crypt asks for the Necromancer, a boss of 18, and pays six kills of 135.
    hud.renderQuests(log, 3, undefined);
    expect(rewards()).toEqual([
      `Reward: 60c, ${experienceOf('restless-graves')}`,
      'Reward: 250c, 810 experience, a piece of gear',
      'Falling starts the count over.',
    ]);
    const giveUp = $('.hud-window--quests button[aria-label="Give up Restless Graves"]');
    hud.renderQuests(log, 3, undefined);
    expect($('.hud-window--quests button[aria-label="Give up Restless Graves"]')).toBe(giveUp);
    // A bounty's experience is read against the player's level, so a new level rebuilds the log.
    hud.renderQuests(log, 4, undefined);
    expect($('.hud-window--quests button[aria-label="Give up Restless Graves"]')).not.toBe(giveUp);
    // To a dreamer with a role, "Into the Crypt" pays a piece of that role's set.
    hud.renderQuests(log, 4, 'healer');
    expect(rewards()[1]).toBe("Reward: 250c, 810 experience, a piece of your role's set");
  });

  it('keeps the Quest log while what it says is unchanged, and rebuilds it when a count moves', () => {
    const { hud, $ } = makeHUD();
    const holding = (progress: number) => ({ active: [{ questId: 'follow-through-task' as const, progress: [progress] }], done: [], bounties: [] });
    const giveUp = () => $('.hud-window--quests button[aria-label="Give up Three Without a Fall"]');
    hud.renderQuests(holding(1), 1, undefined);
    const before = [...$('.hud-window--quests').querySelectorAll('*')];
    const pressed = giveUp();
    hud.renderQuests(holding(1), 1, undefined);
    expectSameElements([...$('.hud-window--quests').querySelectorAll('*')], before);
    hud.renderQuests(holding(2), 1, undefined);
    expect(giveUp()).not.toBe(pressed);
  });

  describe("the card the Quest log's Give up opens", () => {
    const BOUNTY = { day: 3, land: 'Barrow', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72 } } as const;
    const holding = (...active: ActiveQuest[]): QuestLog => ({ active, done: [], bounties: [] });
    const GRAVES: ActiveQuest = { questId: 'restless-graves', progress: [0] };
    const FALL: ActiveQuest = { questId: 'follow-through-task', progress: [1] };

    /** The Quest log open on the quests held, and its card. */
    function asking(...active: ActiveQuest[]) {
      const made = makeHUD();
      made.hud.openWindow('quests');
      made.hud.renderQuests(holding(...active), 1, undefined);
      const card = made.$('.give-up-card');
      const giveUp = (title: string) => made.button(`Give up ${title}`);
      /** Its title and its sentence, or `undefined` while it is closed. */
      const says = () =>
        card.classList.contains('hidden')
          ? undefined
          : [card.getAttribute('aria-label'), card.querySelector(`#${card.getAttribute('aria-describedby')}`)!.textContent];
      const press = (label: string) => [...card.querySelectorAll('button')].find((node) => node.textContent === label)!;
      return { ...made, card, giveUp, says, press };
    }

    it('closes as the player falls, and opens again for one who lies fallen', () => {
      const { hud, giveUp, says } = asking(GRAVES);
      giveUp('Restless Graves').click();
      hud.renderFallen(false);
      expect(says()).toBeDefined();
      hud.renderFallen(true);
      expect(says()).toBeUndefined();
      giveUp('Restless Graves').click();
      hud.renderFallen(true);
      expect(says()).toBeDefined();
    });

    it.each<[string, ActiveQuest, string, string, string]>([
      ['a quest nothing is done toward', GRAVES, 'Restless Graves', 'Give Up Quest', 'Give up "Restless Graves"? You can take it again from Memor.'],
      [
        'a quest under way',
        { questId: 'restless-graves', progress: [2] },
        'Restless Graves',
        'Give Up Quest',
        'Your progress on "Restless Graves" will be lost. You can take it again from Memor.',
      ],
      [
        'a quest turned in to another than its giver',
        { questId: 'word-for-memor-fighter', progress: [1] },
        'A Word for Verna',
        'Give Up Quest',
        'Your progress on "A Word for Verna" will be lost. You can take it again from Pugnax.',
      ],
      [
        'a trial',
        { questId: 'fighter-trial', progress: [0] },
        "The Fighters' Trial",
        'Give Up Trial',
        `Give up "The Fighters' Trial"? You can take it again from Pugnax.`,
      ],
      [
        "a bounty of a keeper's land",
        { questId: bountyIdOf(BOUNTY), progress: [2], definition: BOUNTY },
        'Bounty: Barrow. Drive off 6 Ghosts.',
        'Give Up Bounty',
        'Your progress on "Drive off 6 Ghosts" will be lost. You can take it again from Memor until it runs out.',
      ],
      [
        'a bounty of a land without a keeper',
        { questId: bountyIdOf({ ...BOUNTY, land: 'EdariaArena' }), progress: [0], definition: { ...BOUNTY, land: 'EdariaArena' } },
        'Bounty: Arena. Drive off 6 Ghosts.',
        'Give Up Bounty',
        'Give up "Drive off 6 Ghosts"? You can take it again at the bounty board until it runs out.',
      ],
    ])('says what giving up %s loses, and who gives it again', (_, held, title, heading, sentence) => {
      const p = asking(held);
      expect(p.says()).toBeUndefined();
      p.giveUp(title).click();
      expect(p.says()).toEqual([heading, sentence]);
    });

    it('has a person to name for every quest, whose giver is no mere service', () => {
      expect(QUEST_IDS.filter((questId) => !committedNPCNames().has(quest(questId).giver))).toEqual([]);
    });

    it('gives the quest up on Give up alone, and closes on Cancel and on Escape before anything else the HUD has open', () => {
      const p = asking(GRAVES, FALL);
      p.hud.openWindow('players');
      p.giveUp('Restless Graves').click();
      p.press('Cancel').click();
      expect(p.says()).toBeUndefined();
      p.giveUp('Restless Graves').click();
      expect(p.hud.escape()).toBe(true);
      expect([p.says(), p.hud.isWindowOpen('players'), p.hud.isWindowOpen('quests')]).toEqual([undefined, true, true]);
      expect(p.named('onAbandonQuest')).toEqual([]);
      p.giveUp('Restless Graves').click();
      // Another quest's Give up takes the card over.
      p.giveUp('Three Without a Fall').click();
      expect(p.says()?.[1]).toContain('Three Without a Fall');
      p.press('Give up').click();
      expect([p.says(), p.named('onAbandonQuest')]).toEqual([undefined, [['follow-through-task']]]);
    });

    it('follows its quest while it is open, writing its sentence alone and only when that changes, and closes once the log holds the quest no longer', () => {
      const p = asking(GRAVES, FALL);
      p.giveUp('Restless Graves').click();
      const before = [...p.card.querySelectorAll('*')];
      const text = p.card.querySelector('p')!.firstChild;
      p.hud.renderQuests(holding(GRAVES, { ...FALL, progress: [2] }), 1, undefined);
      expect(p.card.querySelector('p')!.firstChild).toBe(text);
      p.hud.renderQuests(holding({ ...GRAVES, progress: [1] }, FALL), 1, undefined);
      expect(p.says()?.[1]).toBe('Your progress on "Restless Graves" will be lost. You can take it again from Memor.');
      expectSameElements([...p.card.querySelectorAll('*')], before);
      p.hud.renderQuests(holding(FALL), 1, undefined);
      expect(p.says()).toBeUndefined();
      // Taken on again, the quest does not bring the question back.
      p.hud.renderQuests(holding(GRAVES, FALL), 1, undefined);
      expect(p.says()).toBeUndefined();
    });

    it('goes with the Quest log and with the HUD', () => {
      const p = asking(GRAVES);
      p.giveUp('Restless Graves').click();
      p.button('Close Quest log').click();
      expect(p.says()).toBeUndefined();
      p.hud.openWindow('quests');
      p.giveUp('Restless Graves').click();
      p.hud.setShown(false);
      p.hud.setShown(true);
      expect(p.says()).toBeUndefined();
    });

    it('takes the keyboard from a key that opened it and hands it back to the log, and leaves it with the world after a press by pointer', () => {
      const p = asking(GRAVES, FALL);
      const byKey = (node: HTMLElement): void => {
        node.focus();
        node.click();
      };
      byKey(p.giveUp('Restless Graves'));
      expect(document.activeElement).toBe(p.press('Cancel'));
      byKey(p.press('Cancel'));
      expect(document.activeElement).toBe(p.giveUp('Restless Graves'));
      byKey(p.giveUp('Restless Graves'));
      byKey(p.press('Give up'));
      p.hud.renderQuests(holding(FALL), 1, undefined);
      expect(document.activeElement).toBe(p.button('Close Quest log'));

      const giveUp = p.giveUp('Three Without a Fall');
      giveUp.focus();
      pointerPress(giveUp);
      expect([p.says()?.[0], document.activeElement]).toEqual(['Give Up Quest', document.body]);
      pointerPress(p.press('Cancel'));
      expect([p.says(), document.activeElement]).toEqual([undefined, document.body]);
    });

    it('covers the world as a window does, and lets the wheel go as it closes under the pointer', () => {
      const p = asking(GRAVES);
      expect(p.hud.occluders).toContain(p.card);
      p.giveUp('Restless Graves').click();
      point(p.card, 'pointerenter');
      p.press('Cancel').click();
      expect(p.named('onHoverChange')).toEqual([[true], [false]]);
    });
  });

  it('keeps the keyboard on the same button of the Quest log as the log is rebuilt', () => {
    const { hud, button } = makeHUD();
    const holding = (progress: number) => ({ active: [{ questId: 'restless-graves' as const, progress: [progress] }], done: [], bounties: [] });
    const share = () => button('Share Restless Graves with dreamers near you');
    hud.openWindow('quests');
    hud.renderQuests(holding(1), 1, undefined);
    const pressed = share();
    pressed.focus();
    hud.renderQuests(holding(2), 1, undefined);
    expect(share()).not.toBe(pressed);
    expect(document.activeElement).toBe(share());
  });

  it('says a count that moved in a line over the world for its time, and starts it over for a newer count', () => {
    const { hud, $ } = makeHUD();
    const line = $('.hud-quest-line');
    expect(line.classList.contains('hidden')).toBe(true);
    hud.showQuestNews(moved({ questId: 'restless-graves', progress: [2] }));
    const said = line.firstElementChild;
    expect([line.classList.contains('hidden'), line.textContent, line.querySelector('.hud-quest-line__count')?.textContent]).toEqual([
      false,
      'Drive off 4 Skeletons in the Graveyard: 2/4',
      '2/4',
    ]);
    clock += QUEST_LINE_MS - 1;
    hud.tick(clock, NO_CLOCK);
    hud.showQuestNews(moved({ questId: 'restless-graves', progress: [3] }));
    // A new element, so its fade starts over.
    expect([line.textContent, line.firstElementChild === said]).toEqual(['Drive off 4 Skeletons in the Graveyard: 3/4', false]);
    clock += QUEST_LINE_MS;
    hud.tick(clock, NO_CLOCK);
    expect([line.classList.contains('hidden'), line.childElementCount]).toEqual([true, 0]);

    // The hidden places are one line, counted as a whole.
    hud.showQuestNews(moved({ questId: 'mystic-trial', progress: [1, 0, 1] }));
    expect(line.textContent).toBe('Find the hidden places Tacita speaks of: 2/3');
  });

  it('says a quest done in a banner, cutting the line short, and holds every later saying until the banner has had its time', () => {
    const { hud, $ } = makeHUD();
    const line = $('.hud-quest-line');
    const banner = $('.hud-quest-banner');
    const shown = () => [line, banner].map((node) => (node.classList.contains('hidden') ? undefined : node.textContent));
    hud.showQuestNews(moved({ questId: 'restless-graves', progress: [3] }));
    hud.showQuestNews({ kind: 'done', held: { questId: 'newcomer-errand', progress: [1, 1, 1, 1, 1] } });
    expect(shown()).toEqual([undefined, "A Newcomer's Errand completeReturn to Libus."]);

    // Another banner and two counts arrive while it shows: the banner waits its turn, and only the newer count after it.
    hud.showQuestNews({ kind: 'done', held: { questId: 'follow-through-task', progress: [3] } });
    hud.showQuestNews(moved({ questId: 'drawing-back-task', progress: [10] }));
    hud.showQuestNews(moved({ questId: 'drawing-back-task', progress: [20] }));
    clock += QUEST_BANNER_MS - 1;
    hud.tick(clock, NO_CLOCK);
    expect(shown()).toEqual([undefined, "A Newcomer's Errand completeReturn to Libus."]);
    clock += 1;
    hud.tick(clock, NO_CLOCK);
    expect(shown()).toEqual([undefined, 'Three Without a Fall completeReturn to Pugnax.']);
    clock += QUEST_BANNER_MS;
    hud.tick(clock, NO_CLOCK);
    expect(shown()).toEqual(['Mend 60 health on other dreamers: 20/60', undefined]);
    clock += QUEST_LINE_MS;
    hud.tick(clock, NO_CLOCK);
    expect(shown()).toEqual([undefined, undefined]);

    // Hiding the HUD takes away what shows and what waits.
    hud.showQuestNews({ kind: 'done', held: { questId: 'newcomer-errand', progress: [1, 1, 1, 1, 1] } });
    hud.showQuestNews(moved({ questId: 'drawing-back-task', progress: [30] }));
    hud.setShown(false);
    hud.setShown(true);
    clock += QUEST_BANNER_MS;
    hud.tick(clock, NO_CLOCK);
    expect(shown()).toEqual([undefined, undefined]);
  });

  it("says a place's name alone, behind every quest banner and before a count, the newest in place of one that waits", () => {
    const { hud, $ } = makeHUD();
    const shown = () => [$('.hud-quest-line'), $('.hud-quest-banner')].map((node) => (node.classList.contains('hidden') ? undefined : node.textContent));
    const told: [string, number][] = [];
    const enter = (name: string) => hud.showPlace(name, (atMs) => told.push([name, atMs]));
    const next = () => {
      clock += QUEST_BANNER_MS;
      hud.tick(clock, NO_CLOCK);
      return shown();
    };
    enter('Edaria');
    hud.tick(clock, NO_CLOCK);
    expect(shown()).toEqual([undefined, 'Edaria']);
    enter('Inn');
    enter('Library');
    hud.showQuestNews(moved({ questId: 'drawing-back-task', progress: [20] }));
    hud.showQuestNews({ kind: 'done', held: { questId: 'follow-through-task', progress: [3] } });
    expect(next()).toEqual([undefined, 'Three Without a Fall completeReturn to Pugnax.']);
    expect(next()).toEqual([undefined, 'Library']);
    expect(next()).toEqual(['Mend 60 health on other dreamers: 20/60', undefined]);
    expect(told).toEqual([
      ['Edaria', 1000],
      ['Library', 1000 + 2 * QUEST_BANNER_MS],
    ]);
  });

  describe('while something else asks for the player where the line and the banner stand', () => {
    const DONE = "A Newcomer's Errand completeReturn to Libus.";
    const NEXT = 'Three Without a Fall completeReturn to Pugnax.';
    const COUNT = 'Mend 60 health on other dreamers: 20/60';

    function saying(coarse = true) {
      const { hud, $ } = makeHUD(coarse);
      const shown = () => [$('.hud-quest-line'), $('.hud-quest-banner')].map((node) => (node.classList.contains('hidden') ? undefined : node.textContent));
      const tick = (elapsedMs = 0) => {
        clock += elapsedMs;
        hud.tick(clock, NO_CLOCK);
      };
      const done = () => hud.showQuestNews({ kind: 'done', held: { questId: 'newcomer-errand', progress: [1, 1, 1, 1, 1] } });
      const later = () => {
        hud.showQuestNews(moved({ questId: 'drawing-back-task', progress: [20] }));
        hud.showQuestNews({ kind: 'done', held: { questId: 'follow-through-task', progress: [3] } });
      };
      return { hud, shown, tick, done, later };
    }

    /** What a prompt or the fallen notice is to the HUD: a part of it that shows or not. */
    function asking(stand: (part: HTMLElement) => void): HTMLElement {
      const part = document.createElement('section');
      part.className = 'hidden';
      stand(part);
      return part;
    }

    it.each<[string, (hud: GameHUD) => (open: boolean) => void]>([
      ["a carrier's panel", (hud) => (open) => hud.setCarrierPanelOpen(open ? BOARD : undefined)],
      ['a window', (hud) => (open) => (open ? hud.openWindow('character') : hud.closeWindow('character'))],
      ['the menu', (hud) => () => hud.root.querySelector<HTMLButtonElement>('.hud-sheet-toggle')!.click()],
    ])('keeps them back under %s on a finger, then says them in their order', (_label, part) => {
      const { hud, shown, tick, done, later } = saying();
      const open = part(hud);
      open(true);
      tick();
      done();
      later();
      tick(QUEST_BANNER_MS);
      expect(shown()).toEqual([undefined, undefined]);
      open(false);
      tick();
      expect(shown()).toEqual([undefined, DONE]);
      tick(QUEST_BANNER_MS);
      expect(shown()).toEqual([undefined, NEXT]);
      tick(QUEST_BANNER_MS);
      expect(shown()).toEqual([COUNT, undefined]);
    });

    it("says them at once beside a mouse's windows and a carrier's panel", () => {
      const { hud, shown, tick, done } = saying(false);
      hud.setCarrierPanelOpen(BOARD);
      tick();
      done();
      expect(shown()).toEqual([undefined, DONE]);
    });

    /**
     * The column under the target frame `column` px high, a prompt of 348 px in it, or 200 px squeezed to by a banner, and what is
     * said: a count of 24 px, a banner of 163, or as tall as `tall` says. A part hidden or empty has no height.
     */
    function under(hud: GameHUD, column: () => number, squeezed = () => false, tall: (said: string) => number | undefined = () => undefined): HTMLElement {
      const prompt = asking((part) => hud.standUnderTarget(part));
      const asks = document.createElement('div');
      asks.className = 'fantasy-scroll';
      prompt.append(asks);
      laid('clientHeight', (node) => (node === prompt.parentElement ? column() : node === asks && squeezed() ? 34 : 182));
      laid('scrollHeight', () => 182);
      laid('offsetHeight', (node) => {
        if (node === prompt) return squeezed() ? 200 : 348;
        if (node.classList.contains('hidden') || node.textContent === '') return 0;
        return tall(node.textContent) ?? (node.classList.contains('hud-quest-line') ? 24 : 163);
      });
      prompt.classList.remove('hidden');
      return prompt;
    }

    it("says under a shared quest's prompt on a mouse what the column has the height for, and the rest once it is answered", () => {
      const { hud, shown, tick, done } = saying(false);
      let column = 519;
      const prompt = under(hud, () => column);
      tick();
      done();
      expect(shown()).toEqual([undefined, DONE]);
      // A px less, and the banner waits, while the count queued behind it passes, and the next is said at once.
      hud.showQuestNews(moved({ questId: 'drawing-back-task', progress: [20] }));
      column = 518;
      tick();
      expect(shown()).toEqual([COUNT, undefined]);
      tick(QUEST_LINE_MS);
      expect(shown()).toEqual([undefined, undefined]);
      hud.showQuestNews(moved({ questId: 'drawing-back-task', progress: [20] }));
      expect(shown()).toEqual([COUNT, undefined]);
      // The banner cuts the count short as soon as it has the room.
      prompt.classList.add('hidden');
      tick();
      expect(shown()).toEqual([undefined, DONE]);
    });

    it('holds a banner that arrives where it does not fit, without a trace of it, and one behind it that would', () => {
      const { hud, shown, tick, done, later } = saying(false);
      const prompt = under(
        hud,
        () => 480,
        () => false,
        (said) => (said === NEXT ? 60 : undefined),
      );
      tick();
      done();
      const parts = document.querySelectorAll('*').length;
      expect(shown()).toEqual([undefined, undefined]);
      later();
      tick();
      expect(shown()).toEqual([COUNT, undefined]);
      expect(document.querySelectorAll('.hud-quest-banner, .hud-quest-line')).toHaveLength(2);
      expect(document.querySelectorAll('*').length - parts).toBe(2);
      prompt.classList.add('hidden');
      tick();
      expect(shown()).toEqual([undefined, DONE]);
      tick(QUEST_BANNER_MS);
      expect(shown()).toEqual([undefined, NEXT]);
    });

    it('says the newer of two counts alone, whichever of them fits', () => {
      const { hud, shown, tick } = saying(false);
      const OLD = 'Mend 60 health on other dreamers: 10/60';
      const count = (progress: number) => hud.showQuestNews(moved({ questId: 'drawing-back-task', progress: [progress] }));
      let column = 390;
      let tall = OLD;
      const prompt = under(
        hud,
        () => column,
        () => false,
        (said) => (said === tall ? 48 : undefined),
      );
      tick();
      // The older waits, and the newer fits and takes its place.
      count(10);
      expect(shown()).toEqual([undefined, undefined]);
      count(20);
      expect(shown()).toEqual([COUNT, undefined]);
      tick(QUEST_LINE_MS);
      expect(shown()).toEqual([undefined, undefined]);
      // The older shows, untouched as the newer is measured and waits, and is not said again as its room goes.
      tall = COUNT;
      count(10);
      const said = document.querySelector('.hud-quest-line')?.firstElementChild;
      count(20);
      expect([shown()[0], document.querySelector('.hud-quest-line')?.firstElementChild === said]).toEqual([OLD, true]);
      column = 0;
      tick();
      expect(shown()).toEqual([undefined, undefined]);
      prompt.classList.add('hidden');
      tick();
      expect(shown()).toEqual([COUNT, undefined]);
    });

    it('measures what waits and what shows again as the column takes another width', () => {
      const { hud, shown, tick, done } = saying(false);
      let wraps = true;
      under(
        hud,
        () => 519,
        () => false,
        () => (wraps ? 190 : undefined),
      );
      const column = document.querySelector<HTMLElement>('.hud-under-target')!;
      const width = vi.spyOn(column, 'clientWidth', 'get').mockReturnValue(300);
      tick();
      done();
      tick();
      expect(shown()).toEqual([undefined, undefined]);
      wraps = false;
      width.mockReturnValue(600);
      tick();
      const said = document.querySelector('.hud-quest-banner')?.firstElementChild;
      expect(shown()).toEqual([undefined, DONE]);
      width.mockReturnValue(500);
      tick();
      expect([shown()[1], document.querySelector('.hud-quest-banner')?.firstElementChild === said]).toEqual([DONE, true]);
      wraps = true;
      width.mockReturnValue(300);
      tick();
      expect(shown()).toEqual([undefined, undefined]);
    });

    it('takes back a banner that squeezes a prompt come up over it, whose own height then says little', () => {
      const { hud, shown, tick, done } = saying(false);
      done();
      tick();
      expect(shown()).toEqual([undefined, DONE]);
      under(
        hud,
        () => 420,
        () => shown()[1] !== undefined,
      );
      tick();
      expect(shown()).toEqual([undefined, undefined]);
    });

    it("says nothing under a shared quest's prompt on a finger, however high the screen", () => {
      const { hud, shown, tick, done } = saying();
      const prompt = under(hud, () => 2000);
      tick();
      done();
      tick();
      expect(shown()).toEqual([undefined, undefined]);
      prompt.classList.add('hidden');
      tick();
      expect(shown()).toEqual([undefined, DONE]);
    });

    it.each<[string, boolean, (hud: GameHUD, part: HTMLElement) => void]>([
      ["a shared quest's prompt on a finger", true, (hud, part) => hud.standUnderTarget(part)],
      ['the fallen notice on a finger', true, (hud, part) => hud.standFallenNotice(part)],
      ['the fallen notice on a mouse', false, (hud, part) => hud.standFallenNotice(part)],
    ])('takes a banner back as %s comes up, and says it again ahead of the rest, unless it had half its time', (_label, coarse, stand) => {
      const { hud, shown, tick, done, later } = saying(coarse);
      const part = asking((node) => stand(hud, node));
      done();
      later();
      tick(QUEST_BANNER_MS / 2 - 1);
      part.classList.remove('hidden');
      tick();
      expect(shown()).toEqual([undefined, undefined]);
      part.classList.add('hidden');
      tick();
      expect(shown()).toEqual([undefined, DONE]);
      tick(QUEST_BANNER_MS / 2);
      part.classList.remove('hidden');
      tick();
      part.classList.add('hidden');
      tick();
      expect(shown()).toEqual([undefined, NEXT]);
    });
  });

  it('says a quest taken on in a banner, under a small line saying so, with what it asks a line each, and a second waits its turn', () => {
    const { hud, $ } = makeHUD();
    const banner = $('.hud-quest-banner');
    const said = () => (banner.classList.contains('hidden') ? undefined : [...banner.querySelectorAll('p')].map((line) => [line.className, line.textContent]));
    const KICKER = ['hud-quest-banner__kicker', 'Quest accepted'];
    const TITLE = 'hud-quest-banner__title';
    const LINE = 'hud-quest-banner__line';

    hud.showQuestNews({ kind: 'accepted', held: { questId: 'newcomer-errand', progress: [0, 0, 0, 0, 0] } });
    // The hidden places are one line, and a bounty is titled by its land.
    hud.showQuestNews({ kind: 'accepted', held: { questId: 'mystic-trial', progress: [0, 0, 0] } });
    const bounty = { day: 3, land: 'EdariaArena', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72, gear: 1 } } as const;
    hud.showQuestNews({ kind: 'accepted', held: { questId: bountyIdOf(bounty), progress: [0], definition: bounty } });
    expect(said()).toEqual([
      KICKER,
      [TITLE, "A Newcomer's Errand"],
      [LINE, 'Visit Mercus in his shop.'],
      [LINE, 'Read the bounty board on the square.'],
      [LINE, 'Meet Pugnax and Sana in their halls.'],
      [LINE, "Find the Mystics' tower on the square."],
    ]);
    clock += QUEST_BANNER_MS;
    hud.tick(clock, NO_CLOCK);
    expect(said()).toEqual([KICKER, [TITLE, "The Mystics' Trial"], [LINE, 'Find the hidden places Tacita speaks of.']]);
    clock += QUEST_BANNER_MS;
    hud.tick(clock, NO_CLOCK);
    expect(said()).toEqual([KICKER, [TITLE, 'Bounty: Arena'], [LINE, 'Drive off 6 Ghosts.']]);
  });

  it('says a quest turned in in a banner, with what it granted and paid in one line and each item it gave in its rarity, waiting behind a banner that shows', () => {
    const { hud, $ } = makeHUD();
    const banner = $('.hud-quest-banner');
    const said = () => (banner.classList.contains('hidden') ? undefined : [...banner.querySelectorAll('p')].map((line) => [line.className, line.textContent]));
    const turnedIn = (held: ActiveQuest, paid: Partial<Pick<QuestTurnedIn, 'experience' | 'coins' | 'items'>> = {}): QuestNews => ({
      kind: 'turnedIn',
      held,
      experience: 0,
      coins: undefined,
      items: [],
      ...paid,
    });
    const TITLE = 'hud-quest-banner__title';
    const LINE = 'hud-quest-banner__line';

    hud.showQuestNews(turnedIn({ questId: 'restless-graves', progress: [4] }, { experience: 1234.6, coins: 60 }));
    expect(said()).toEqual([
      [TITLE, 'Restless Graves'],
      [LINE, '60c · 1,235 experience'],
    ]);

    // A turn-in arriving while that banner shows waits its turn, and names the item it gave in its rarity's color, a set piece after its line's design.
    const wimple = { kind: 'item', baseId: 'cap', tier: 3, rarity: 'epic', line: 'healer' } as const;
    hud.showQuestNews(turnedIn({ questId: 'into-the-crypt', progress: [1, 1] }, { experience: 810, coins: 250, items: [wimple] }));
    expect(said()?.[0]).toEqual([TITLE, 'Restless Graves']);
    clock += QUEST_BANNER_MS;
    hud.tick(clock, NO_CLOCK);
    expect(said()).toEqual([
      [TITLE, 'Into the Crypt'],
      [LINE, '250c · 810 experience'],
      [`${LINE} hud-quest-banner__item hud-rarity--epic`, 'Linen Wimple'],
    ]);

    // A trial says the role it makes theirs, the first talent it gives, and the Moonstone it gives.
    clock += QUEST_BANNER_MS;
    hud.tick(clock, NO_CLOCK);
    const moonstone = { kind: 'item', baseId: 'moonstone', tier: 1, rarity: 'common' } as const;
    hud.showQuestNews(turnedIn({ questId: 'healer-trial', progress: [1] }, { items: [moonstone] }));
    expect(said()).toEqual([
      [TITLE, "The Healers' Trial"],
      [LINE, 'You are a Healer · Touch, rank 1'],
      [`${LINE} hud-quest-banner__item hud-rarity--common`, 'Moonstone'],
    ]);

    // A turn-in that gives no role, no coins or item, and no whole point of experience says its title alone.
    clock += QUEST_BANNER_MS;
    hud.tick(clock, NO_CLOCK);
    hud.showQuestNews(turnedIn({ questId: 'follow-through-task', progress: [3] }, { experience: 0.4 }));
    expect(said()).toEqual([[TITLE, 'Three Without a Fall']]);

    // A bounty pays coins and an item.
    clock += QUEST_BANNER_MS;
    hud.tick(clock, NO_CLOCK);
    const bounty = { day: 3, land: 'EdariaArena', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72, gear: 1 } } as const;
    const cap = { kind: 'item', baseId: 'cap', tier: 3, rarity: 'uncommon' } as const;
    hud.showQuestNews(turnedIn({ questId: bountyIdOf(bounty), progress: [6], definition: bounty }, { coins: 72, items: [cap] }));
    expect(said()).toEqual([
      [TITLE, 'Bounty: Arena'],
      [LINE, '72c'],
      [`${LINE} hud-quest-banner__item hud-rarity--uncommon`, 'Tarred Reed Brim'],
    ]);
  });

  it('tracks a quest just taken on first', () => {
    const { hud, $ } = makeHUD();
    const taken: ActiveQuest = { questId: 'newcomer-errand', progress: [0, 0, 0, 0, 0] };
    hud.showQuestNews({ kind: 'accepted', held: taken });
    hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }, taken], done: [], bounties: [] }, 1, undefined);
    expect($('.hud-tracker [role="listitem"]').getAttribute('data-quest')).toBe('newcomer-errand');
  });

  it('tracks each quest held under the clock, the one that last moved first, and does not show with none held or while the Quest log is open', () => {
    const { hud, $, button } = makeHUD();
    const tracker = $('.hud-tracker');
    const says = () =>
      [...tracker.querySelectorAll('[role="listitem"]')].map((node) => [...node.querySelectorAll('p')].map((line) => [line.className, line.textContent]));
    hud.renderQuests({ active: [], done: [], bounties: [] }, 1, undefined);
    expect(tracker.classList.contains('hidden')).toBe(true);

    const log: QuestLog = {
      active: [
        { questId: 'restless-graves', progress: [2] },
        { questId: 'newcomer-errand', progress: [1, 1, 1, 1, 1] },
      ],
      done: [],
      bounties: [],
    };
    hud.renderQuests(log, 1, undefined);
    expect(tracker.classList.contains('hidden')).toBe(false);
    expect(says()).toEqual([
      [
        ['hud-tracker__title', 'Restless Graves'],
        ['hud-tracker__line', 'Drive off 4 Skeletons in the Graveyard: 2/4'],
      ],
      [
        ['hud-tracker__title', "A Newcomer's Errand"],
        ['hud-tracker__return', 'Return to Libus.'],
      ],
    ]);
    expect(tracker.querySelector('[data-quest="newcomer-errand"]')?.classList.contains('hud-tracker__quest--done')).toBe(true);

    const errand: ActiveQuest = { questId: 'newcomer-errand', progress: [1, 0, 0, 0, 0] };
    hud.showQuestNews(moved(errand));
    hud.renderQuests({ active: [log.active[0]!, errand], done: [], bounties: [] }, 1, undefined);
    expect(says()[0]).toEqual([
      ['hud-tracker__title', "A Newcomer's Errand"],
      ['hud-tracker__line', 'Read the bounty board on the square: 0/1'],
      ['hud-tracker__line', 'Meet Pugnax and Sana in their halls: 0/2'],
      ['hud-tracker__line', "Find the Mystics' tower on the square: 0/1"],
      ['hud-tracker__met', '1 done'],
    ]);
    expect(tracker.querySelector('[data-quest="newcomer-errand"]')?.classList.contains('hud-tracker__quest--moved')).toBe(true);
    // The lines met fold into one count under those left; a run met in part, Pugnax without Sana, stays open.
    const further: ActiveQuest = { questId: 'newcomer-errand', progress: [1, 1, 1, 0, 0] };
    hud.renderQuests({ active: [log.active[0]!, further], done: [], bounties: [] }, 1, undefined);
    expect(says()[0]).toEqual([
      ['hud-tracker__title', "A Newcomer's Errand"],
      ['hud-tracker__line', 'Meet Pugnax and Sana in their halls: 1/2'],
      ['hud-tracker__line', "Find the Mystics' tower on the square: 0/1"],
      ['hud-tracker__met', '2 done'],
    ]);
    // Given up, the quest that moved leaves the log's order as it was.
    hud.renderQuests({ active: [log.active[0]!], done: [], bounties: [] }, 1, undefined);
    expect(hud.questTracker.quests.map(({ questId }) => questId)).toEqual(['restless-graves']);

    button('Quest log').click();
    expect(tracker.classList.contains('hidden')).toBe(true);
    button('Close Quest log').click();
    expect(tracker.classList.contains('hidden')).toBe(false);
  });

  it('tracks only what counts now of a quest that counts in order, while the Quest log says all it asks', () => {
    const { hud, $ } = makeHUD();
    const lines = (progress: number[]): (string | null)[] => {
      hud.renderQuests({ active: [{ questId: 'somebody-rings-back', progress }], done: [], bounties: [] }, 1, undefined);
      return [...$('.hud-tracker__quest').querySelectorAll('.hud-tracker__line, .hud-tracker__met')].map((line) => line.textContent);
    };
    expect(lines([0, 0])).toEqual(['Ring the ferry bell: 0/1']);
    expect($('.quest-card').textContent).toContain('Wait at the bell for 20 seconds.');
    expect(lines([1, 0])).toEqual(['Wait at the bell for 20 seconds: 0/20', '1 done']);
  });

  it("hides and shows the tracker's list from its heading, saying which, and keeps the choice for the next page", () => {
    const { hud, $ } = makeHUD();
    hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }], done: [], bounties: [] }, 1, undefined);
    const head = $<HTMLButtonElement>('.hud-tracker__head');
    expect([head.getAttribute('aria-label'), head.getAttribute('aria-expanded'), head.textContent]).toEqual(['Hide quests', 'true', 'Quests1/10']);
    head.click();
    expect([head.getAttribute('aria-label'), head.getAttribute('aria-expanded'), head.textContent]).toEqual(['Show quests (1)', 'false', 'Quests1/10']);
    expect([$('.hud-tracker__list').classList.contains('hidden'), hud.questTracker.listShown]).toEqual([true, false]);

    const next = makeHUD();
    next.hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }], done: [], bounties: [] }, 1, undefined);
    expect(next.$('.hud-tracker__head').getAttribute('aria-label')).toBe('Show quests (1)');
    next.$<HTMLButtonElement>('.hud-tracker__head').click();
    expect(localStorage.getItem('somnio.questTracker.hidden')).toBeNull();
  });

  it('keeps the tracker while what it says is unchanged, and rebuilds only its list when a count moves', () => {
    const { hud, $ } = makeHUD();
    const holding = (progress: number) => ({ active: [{ questId: 'restless-graves' as const, progress: [progress] }], done: [], bounties: [] });
    hud.renderQuests(holding(1), 1, undefined);
    const before = [...$('.hud-tracker').querySelectorAll('*')];
    hud.renderQuests(holding(1), 1, undefined);
    expectSameElements([...$('.hud-tracker').querySelectorAll('*')], before);
    const head = $('.hud-tracker__head');
    const quest = $('.hud-tracker__quest');
    hud.renderQuests(holding(2), 1, undefined);
    expect([$('.hud-tracker__head') === head, $('.hud-tracker__quest') === quest]).toEqual([true, false]);
  });

  it('tracks the 3 quests that moved most recently, the latest first, then "+N more", which opens the Quest log', () => {
    const { hud, $, named } = makeHUD();
    const listed = () => hud.questTracker.quests.map(({ questId }) => questId);
    const more = $<HTMLButtonElement>('.hud-tracker__more');
    const log: QuestLog = {
      active: [
        { questId: 'restless-graves', progress: [1] },
        { questId: 'cracked-skulls', progress: [1] },
        { questId: 'into-the-crypt', progress: [0, 0] },
        { questId: 'follow-through-task', progress: [1] },
      ],
      done: [],
      bounties: [],
    };
    hud.renderQuests(log, 1, undefined);
    expect([listed(), $('.hud-tracker__held').textContent, more.classList.contains('hidden'), more.textContent]).toEqual([
      ['restless-graves', 'cracked-skulls', 'into-the-crypt'],
      '4/10',
      false,
      '+1 more',
    ]);
    expect(TRACKER_SHOWN).toBe(3);

    hud.showQuestNews(moved({ questId: 'follow-through-task', progress: [2] }));
    hud.showQuestNews(moved({ questId: 'cracked-skulls', progress: [2] }));
    hud.renderQuests(log, 1, undefined);
    expect(listed()).toEqual(['cracked-skulls', 'follow-through-task', 'restless-graves']);

    more.click();
    expect([hud.isWindowOpen('quests'), named('onWindowOpened')]).toEqual([true, [['quests']]]);
    hud.closeWindow('quests');
    hud.renderQuests({ active: log.active.slice(0, 3), done: [], bounties: [] }, 1, undefined);
    expect([$('.hud-tracker__held').textContent, more.classList.contains('hidden')]).toEqual(['3/10', true]);
  });

  it("moves a bounty's time left in the tracker and the log with time alone, from hours to minutes down to the turn", () => {
    const { hud, $ } = makeHUD();
    const bounty = { day: 3, land: 'EdariaArena', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72 } } as const;
    wall = boardTurnsAt(3) - HOUR_MS;
    hud.renderQuests({ active: [{ questId: bountyIdOf(bounty), progress: [2], definition: bounty }], done: [], bounties: [] }, 1, undefined);
    const tracker = $('.hud-tracker__expires');
    const log = $('.quest-card__expires');
    const says = () => [tracker.textContent, log.textContent];
    expect(says()).toEqual(['Runs out in 1 h', 'Runs out in 1 h']);
    wall += 1;
    hud.tick(clock, NO_CLOCK);
    expect(says()).toEqual(['Runs out in 59 min', 'Runs out in 59 min']);
    wall = boardTurnsAt(3) + 5000;
    hud.tick(clock, NO_CLOCK);
    expect(says()).toEqual(['Runs out in 0 min', 'Runs out in 0 min']);
    expect([$('.hud-tracker__expires'), $('.quest-card__expires')]).toEqual([tracker, log]);
  });

  it('keeps the tracker in its column, its list giving way to a window that reaches up to it, and the heading to one that reaches that too', () => {
    const resized = watchedSizes();
    const { hud, $, button } = makeHUD();
    const tracker = $('.hud-tracker');
    let windowTop = 400;
    laid('offsetTop', (node) => (node === tracker ? 80 : node.classList.contains('hud-window') ? windowTop : 0));
    laid('offsetHeight', (node) => (node !== tracker ? 0 : tracker.classList.contains('hud-tracker--collapsed') ? 36 : 250));
    const shows = () => (tracker.classList.contains('hidden') ? 'nothing' : hud.questTracker.listShown ? 'list' : 'heading');
    /** What the tracker shows once the Character window's top edge moves, with nothing drawing the HUD again. */
    const over = (top: number) => {
      windowTop = top;
      resized($('.hud-window--character'));
      return shows();
    };
    hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }], done: [], bounties: [] }, 1, undefined);
    hud.setViewport(1440, 900);
    button('Character').click();
    // The tracker ends at 330 px with its list and at 116 without, and a window stands 12 px clear of either.
    expect([over(342), over(341), over(128), over(127), over(342)]).toEqual(['list', 'heading', 'heading', 'nothing', 'list']);

    over(341);
    // A window beside the Character window stands left of the tracker's column.
    const talents = $('.hud-window--talents');
    laid('offsetTop', (node) => (node === tracker ? 80 : node === talents ? 100 : 341));
    button('Talents').click();
    expect(shows()).toBe('heading');
    button('Close Character').click();
    expect(shows()).toBe('nothing');
    button('Close Talents').click();
    expect(shows()).toBe('list');
  });

  it('opens the Quest log from the heading a window leaves alone, and keeps the choice to show the list', () => {
    const { hud, $, button } = makeHUD();
    const tracker = $('.hud-tracker');
    laid('offsetTop', (node) => (node.classList.contains('hud-window') ? 200 : 0));
    laid('offsetHeight', (node) => (node === tracker ? (tracker.classList.contains('hud-tracker--collapsed') ? 36 : 250) : 0));
    hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }], done: [], bounties: [] }, 1, undefined);
    hud.setViewport(1440, 900);
    const head = $('.hud-tracker__head');
    const says = () => [head.getAttribute('aria-label'), head.getAttribute('aria-expanded')];
    expect(says()).toEqual(['Hide quests', 'true']);
    button('Character').click();
    expect(says()).toEqual(['Quest log', null]);
    head.click();
    expect(hud.isWindowOpen('quests')).toBe(true);
    button('Close Quest log').click();
    button('Close Character').click();
    expect([says(), hud.questTracker.listShown]).toEqual([['Hide quests', 'true'], true]);
  });

  it('leaves the heading alone over a window for a list the player hid as well, and keeps that choice', () => {
    const { hud, $, button } = makeHUD();
    const tracker = $('.hud-tracker');
    laid('offsetTop', (node) => (node.classList.contains('hud-window') ? 200 : 0));
    laid('offsetHeight', (node) => (node === tracker ? (tracker.classList.contains('hud-tracker--collapsed') ? 36 : 250) : 0));
    hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }], done: [], bounties: [] }, 1, undefined);
    hud.setViewport(1440, 900);
    const head = $('.hud-tracker__head');
    head.click();
    button('Character').click();
    expect(head.getAttribute('aria-label')).toBe('Quest log');
    head.click();
    expect(hud.isWindowOpen('quests')).toBe(true);
    button('Close Quest log').click();
    button('Close Character').click();
    expect([head.getAttribute('aria-label'), localStorage.getItem('somnio.questTracker.hidden')]).toEqual(['Show quests (1)', '1']);
  });

  it('lays the tracker out again only as what it says changes', () => {
    const { hud, $, button } = makeHUD();
    const tracker = $('.hud-tracker');
    let layouts = 0;
    laid('offsetTop', (node) => (node.classList.contains('hud-window') ? 200 : 0));
    laid('offsetHeight', (node) => (node === tracker ? ((layouts += 1), 250) : 0));
    const holding = (progress: number) => ({ active: [{ questId: 'restless-graves' as const, progress: [progress] }], done: [], bounties: [] });
    hud.setViewport(1440, 900);
    button('Character').click();
    const measures = (act: () => void): boolean => {
      const before = layouts;
      act();
      return layouts > before;
    };
    expect(measures(() => hud.renderQuests(holding(1), 1, undefined))).toBe(true);
    expect(measures(() => hud.renderQuests(holding(1), 1, undefined))).toBe(false);
    expect(measures(() => hud.renderQuests(holding(2), 1, undefined))).toBe(true);
  });

  it('holds the tracker to the taller of two windows that share its column', () => {
    const { hud, $, button } = makeHUD();
    const tracker = $('.hud-tracker');
    const tops = { 'hud-window--players': 500, 'hud-window--talents': 200 };
    laid('offsetTop', (node) => (node === tracker ? 80 : (Object.entries(tops).find(([name]) => node.classList.contains(name))?.[1] ?? 0)));
    laid('offsetHeight', (node) => (node !== tracker ? 0 : tracker.classList.contains('hud-tracker--collapsed') ? 36 : 250));
    hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }], done: [], bounties: [] }, 1, undefined);
    hud.setViewport(1440, 900);
    button('Players').click();
    expect(hud.questTracker.listShown).toBe(true);
    button('Talents').click();
    expect([hud.questTracker.listShown, tracker.classList.contains('hidden')]).toEqual([false, false]);
  });

  it('shows the tracker down to a window that leaves nothing said beside it room, the line and the banners beside it where it reaches under the target frame', () => {
    const { hud } = makeHUD();
    const placed = () => ['hud--tracker-shown', 'hud--said-between'].map((name) => hud.root.classList.contains(name));
    hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }], done: [], bounties: [] }, 1, undefined);
    // The edge, the gap, half the target frame, and the column take 436 px of each half.
    hud.setViewport(872, 900);
    expect(placed()).toEqual([true, false]);
    hud.setViewport(871, 900);
    expect(placed()).toEqual([true, true]);
    // The HUD shrinks to 0.617 there, which leaves 320 px between the tracker, the edges, and their gaps.
    hud.setViewport(532, 900);
    expect(placed()).toEqual([true, true]);
    hud.setViewport(531, 900);
    expect(placed()).toEqual([false, false]);
  });

  describe('beside the stylesheet, whose widths it counts', () => {
    const css = readFileSync(resolve(WEB_ROOT, 'src/ui/hud.css'), 'utf8');
    const px = (pattern: RegExp): number => {
      const found = pattern.exec(css)?.[1];
      expect(found, String(pattern)).toBeDefined();
      return Number(found);
    };
    const edge = px(/\n\.hud--fine \{[^}]*--somnio-edge-padding: (\d+)px;/);
    const column = px(/--hud-column-width: (\d+)px;/);
    const chat = px(/\n {2}\.hud--fine \.hud-chat \{[^}]*width: (\d+)px;/);
    const shadeFrame = px(/\n\.hud-unit\.hud-shade \{[^}]*width: (\d+)px;/);
    const map = px(/\n\.hud--fine\.hud--map-shown \{\s*--hud-map-room: calc\((\d+)px \* var\(--hud-scale\)\);/);
    const clockRoom = px(/--hud-under-clock: calc\(var\(--somnio-edge-padding\) \+ var\(--hud-map-room\) \+ (\d+)px \* var\(--hud-scale\)\);/);
    /** Whether the HUD carries the class in a window this wide and 900 px tall, and in one a pixel narrower. */
    const atAndUnder = (hud: GameHUD, name: string, width: number): boolean[] =>
      [width, width - 1].map((across) => {
        hud.setViewport(across, 900);
        return hud.root.classList.contains(name);
      });

    it('keeps the big map clear of the widest row of tiles at the left', () => {
      const tile = px(/--hud-tile-width: (\d+)px;/);
      const across = px(/\[data-size='tile'\] \.hud-nearby__list \{\s*grid-template-columns: repeat\((\d+), var\(--hud-tile-width\)\);/);
      const gap = px(/\[data-size='tile'\] \.hud-nearby__list \{[^}]*\bgap: (\d+)px;/);
      expect(px(/--hud-left-column-width: (\d+)px;/)).toBe(across * tile + (across - 1) * gap);
      expect(css).toMatch(/\n\.hud--fine \.hud-window--map \{[^}]*var\(--hud-left-column-width\) \+ 12px/);
    });

    it("takes a finger's closer rows in a mouse's carrier's panel with under 440 px of room, which it measures as the panel's own height is capped", () => {
      const resized = watchedSizes();
      let room = 440;
      laid('offsetHeight', (node) => (node.classList.contains('hud-panel-room') ? room : 0));
      const { hud, $ } = makeHUD();
      const low = (): boolean => {
        resized($('.hud-panel-room'));
        return hud.root.classList.contains('hud--panel-low');
      };
      expect(low()).toBe(false);
      room = 439;
      expect(low()).toBe(true);
      room = 440;
      expect(low()).toBe(false);
      const [, top, foot] = /\n\.hud--fine > \.service-panel \{[^}]*max-height: calc\(100% - (max\(.*\)) - (var\(.*\))\);/.exec(css)!;
      expect(css).toContain(`\n.hud > .hud-panel-room {\n  position: absolute;\n  top: ${top};\n  bottom: ${foot};`);
    });

    it("never takes a finger's carrier's panel for a low one, whose room it does not measure", () => {
      const resized = watchedSizes();
      const { hud, $ } = makeHUD(true);
      const panel = document.createElement('section');
      hud.standCarrierPanel(panel);
      resized(panel);
      expect(hud.root.classList.contains('hud--panel-low')).toBe(false);
      expect(() => $('.hud-panel-room')).toThrow();
    });

    it("leaves the tracker's heading alone at its whole height, however low the window, for the HUD to measure", () => {
      expect(css).toMatch(/\n\.hud-tracker \{[^}]*max-height: calc[^]*\n\.hud-tracker--collapsed \{\s*max-height: none;/);
    });

    it('hides the closed chat under a window that reaches it, and ends one that reaches the Shade under its frame', () => {
      const { hud, button } = makeHUD();
      button('Talents').click();
      // Talents is 676 px wide, with a gap of 12 px left of it.
      expect(atAndUnder(hud, 'hud--chat-covered', 2 * edge + 676 + 12 + chat)).toEqual([false, true]);
      expect(atAndUnder(hud, 'hud--windows-by-shade', 2 * edge + 676 + 12 + shadeFrame)).toEqual([false, true]);
      button('Close Talents').click();
      hud.setViewport(1000, 900);
      expect(hud.root.classList.contains('hud--chat-covered')).toBe(false);
      hud.setCarrierPanelOpen(BOARD);
      expect(hud.root.classList.contains('hud--chat-covered')).toBe(true);
      hud.setCarrierPanelOpen(undefined);
      // Nothing lies over it, however narrow the window.
      expect(atAndUnder(hud, 'hud--chat-covered', 300)).toEqual([false, false]);
    });

    it('ends the small map and the clock where the windows are measured against them', () => {
      const { hud, $ } = makeHUD();
      expect(map).toBeGreaterThan(Number.parseInt(hud.root.style.getPropertyValue('--hud-map-ring')));
      let windowTop = edge + map + clockRoom;
      laid('offsetTop', () => windowTop);
      hud.setViewport(1440, 900);
      hud.openWindow('players');
      const shown = [!$('.hud-map').classList.contains('hidden')];
      hud.closeWindow('players');
      windowTop -= 1;
      hud.openWindow('players');
      shown.push(!$('.hud-map').classList.contains('hidden'));
      expect(shown).toEqual([true, false]);
    });

    it('stands as many of the dreamers near as fit over the closed chat at its tallest, whatever stands over the list or beside the belt', () => {
      const chrome = readFileSync(resolve(WEB_ROOT, 'src/ui/chrome.css'), 'utf8');
      const small = Number(/--somnio-text-small: (\d+)px;/.exec(chrome)?.[1]);
      const line = Number(/\n {2}font: var\(--somnio-text-body\) \/ ([\d.]+) /.exec(chrome)?.[1]);
      const gap = 12;
      const chatHeight = px(/\n\.hud-chat \.chat-scrollback \{\s*max-height: (\d+)px;/);
      const overBelt =
        px(/--hud-over-belt: calc\((\d+)px \+ \d+px \* var\(--hud-scale\)\);/) + px(/--hud-over-belt: calc\(\d+px \+ (\d+)px \* var\(--hud-scale\)\);/);
      const narrow = px(/\n@media \(max-width: (\d+)px\) \{\n {2}\.hud--fine \{\n {4}--hud-over-belt:/);
      const top = px(/\n\.hud--fine > \.hud-nearby \{\s*top: calc\(var\(--somnio-edge-padding\) \+ (\d+)px \* var\(--hud-scale\)\);/);
      const underShade = px(/--hud-under-shade: calc\(var\(--somnio-edge-padding\) \+ (\d+)px \* var\(--hud-scale\)\);/);
      const [, below, above, foot] = /\n\.hud-nearby__head \{[^}]*margin: 0 0 (\d+)px;\s*padding: (\d+)px \d+px (\d+)px/.exec(css)!.map(Number);
      const heading = Math.ceil(below! + above! + foot! + small * px(/\n\.hud-nearby__head \{[^}]*font: 500 var\(--somnio-text-small\) \/ ([\d.]+) /));
      const more = Math.ceil(px(/\n\.hud-nearby__more \{[^}]*padding-top: (\d+)px;/) + small * line);
      const portrait = { height: px(/\n\.hud-nearby__one \{\s*--hud-ring: (\d+)px;/), gap: px(/\n\.hud-nearby__list \{[^}]*gap: (\d+)px;/) };
      const bar = {
        height: px(/\n\.hud-nearby\[data-size='bar'\] \.hud-nearby__plate \{[^}]*height: (\d+)px;/),
        gap: px(/\n\.hud-nearby\[data-size='bar'\] \.hud-nearby__list \{\s*gap: (\d+)px;/),
      };
      const tile = {
        height: px(/\n\.hud-nearby\[data-size='tile'\] \{[^}]*--hud-tile-height: (\d+)px;/),
        gap: px(/\n\.hud-nearby\[data-size='tile'\] \.hud-nearby__list \{[^}]*gap: (\d+)px;/),
      };
      const rows = (count: number, row: { height: number; gap: number }): number => count * (row.height + row.gap) - row.gap;
      const fieldPoint = { x: 0, z: 0 };
      const listed = (width: number, height: number, shade: boolean, count: number): string => {
        const { hud } = makeHUD();
        hud.setViewport(width, height);
        if (shade) hud.renderShade({ health: 1, fallen: false });
        const dreamers = new Map(Array.from({ length: count }, (_, index) => [`d${index}`, fieldPoint]));
        const framed = (id: string) => ({ entity: clientEntity({ id, kind: 'peer' }), health: 1, effects: [] });
        hud.followNearby({ from: fieldPoint, sector: 'NorthMeadow', spaceId: OUTDOOR_SPACE_ID, dreamers, framed, target: undefined }, clock);
        return `${hud.nearby.laidOut.places.length} ${hud.nearby.laidOut.size}`;
      };
      for (const [width, shade] of [
        [narrow, false],
        [narrow, true],
        [narrow + 1, false],
      ] as const) {
        const around = edge + (shade ? underShade : top) + heading + gap + chatHeight + (width === narrow ? overBelt : edge);
        const atAndUnderHeight = (list: number, count: number): string[] => [0, 1].map((less) => listed(width, around + list - less, shade, count));
        expect(atAndUnderHeight(rows(5, portrait), 5), `${width} ${shade}`).toEqual(['5 portrait', '5 bar']);
        expect(atAndUnderHeight(rows(8, bar), 8), `${width} ${shade}`).toEqual(['8 bar', '8 tile']);
        expect(atAndUnderHeight(rows(5, tile) + more, 30), `${width} ${shade}`).toEqual(['25 tile', '20 tile']);
      }
      expect([listed(1280, 720, false, 8), listed(1280, 720, false, 9)]).toEqual(['8 bar', '9 tile']);
    });

    it("leaves the column at the right free of the target frame, which gives way to the own frame's width on both sides", () => {
      const chrome = readFileSync(resolve(WEB_ROOT, 'src/ui/chrome.css'), 'utf8');
      const target = /\n\.hud--fine \.hud-unit--target \{([^}]*)\}/.exec(css)?.[1];
      expect(target).toContain('max-width: calc((100% - 2 * (var(--somnio-edge-left) + 8px)) / var(--hud-scale) - 2 * var(--somnio-self-frame-width));');
      expect(Number(/--somnio-self-frame-width: (\d+)px;/.exec(chrome)?.[1])).toBeGreaterThanOrEqual(column);
    });

    it("keeps the fallen notice clear of the player's own frame and of a clock as wide as its column", () => {
      const { hud, button } = makeHUD();
      // The edge and 8 px on each side, the own frame's 280 px, the clock's column with 8 px more, and the 320 px the notice needs.
      expect(atAndUnder(hud, 'hud--notice-beside', 2 * (edge + 8) + 280 + (column + 8) + 320)).toEqual([true, false]);
      button('Character').click();
      expect(atAndUnder(hud, 'hud--notice-beside', 2 * (edge + 8) + 280 + (456 + 12) + 320)).toEqual([true, false]);
    });
  });

  it("hides the tracker for a carrier's panel at the left that reaches both across and up to it, and for none else", () => {
    const { hud, $ } = makeHUD();
    const tracker = $('.hud-tracker');
    const panel = document.createElement('div');
    hud.standCarrierPanel(panel);
    let panelTop = 112;
    laid('offsetTop', (node) => (node === panel ? panelTop : node === tracker ? 80 : 0));
    laid('offsetHeight', (node) => (node === tracker ? 36 : 0));
    const shown = () => !tracker.classList.contains('hidden');
    hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }], done: [], bounties: [] }, 1, undefined);
    // Only a window low enough to shrink the HUD leaves the two so close: a master's panel and its gap end
    // 588 px in, and the tracker, at 0.621 of its size, starts 181 px from the right.
    hud.setViewport(769, 380);
    hud.setCarrierPanelOpen(MASTER);
    expect(shown()).toBe(true);
    hud.setViewport(768, 380);
    expect(shown()).toBe(false);
    // Its heading ends at 102 px, 36 px tall at that scale, so it stands 12 px clear of a panel from 115 px down.
    panelTop = 115;
    hud.setViewport(768, 380);
    expect(shown()).toBe(true);
  });

  it('marks the HUD while the tracker shows, so what stands under the target frame keeps clear of it', () => {
    const { hud } = makeHUD();
    const marked = () => hud.root.classList.contains('hud--tracker-shown');
    hud.setViewport(1280, 720);
    expect(marked()).toBe(false);
    hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }], done: [], bounties: [] }, 1, undefined);
    expect(marked()).toBe(true);
    hud.openWindow('quests');
    expect(marked()).toBe(false);
  });

  it('stands the column under the target frame in the middle of what the windows, the panel, and the tracker leave free where they reach under that frame, and at the foot only where that is too narrow', () => {
    const { hud, button } = makeHUD();
    const placed = () => [
      ['between', 'at-foot'].find((place) => hud.root.classList.contains(`hud--said-${place}`)),
      ...['--hud-windows-beside', '--hud-panel-beside'].map((name) => hud.root.style.getPropertyValue(name)),
    ];
    hud.setViewport(1440, 900);
    expect(placed()).toEqual([undefined, '0px', '0px']);
    button('Character').click();
    expect(placed()).toEqual([undefined, '468px', '0px']);
    button('Talents').click();
    expect(placed()).toEqual(['at-foot', '1156px', '0px']);
    // Talents and the Players window share a place, the widest counting.
    button('Close Character').click();
    button('Players').click();
    expect(placed()).toEqual(['between', '688px', '0px']);
    hud.setViewport(1920, 1080);
    expect(placed()).toEqual([undefined, '688px', '0px']);
    hud.setCarrierPanelOpen(BOARD);
    expect(placed()).toEqual([undefined, '688px', '474px']);
    button('Close Talents').click();
    button('Close Players').click();
    hud.setViewport(1440, 900);
    hud.setCarrierPanelOpen(MASTER);
    expect(placed()).toEqual(['between', '0px', '572px']);
    button('Character').click();
    expect(placed()).toEqual(['between', '468px', '572px']);
    hud.setViewport(1379, 900);
    expect(placed()).toEqual(['at-foot', '468px', '572px']);
  });

  it('counts the column of the small map and the quest tracker as taken while either shows where the line and the banners stand between', () => {
    const { hud } = makeHUD();
    const between = () => hud.root.classList.contains('hud--said-between');
    hud.setViewport(1100, 900);
    hud.setCarrierPanelOpen(MASTER);
    const beside = [between()];
    hud.showSmallMap(false);
    beside.push(between());
    hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }], done: [], bounties: [] }, 1, undefined);
    beside.push(between());
    expect(beside).toEqual([false, true, false]);
  });

  describe('the small map over the clock', () => {
    /** A HUD at 1440 x 900 px with a quest held, its open windows reaching up to `windowTop`. */
    function withWindows() {
      const made = makeHUD();
      const { hud, $ } = made;
      const at = { windowTop: 0 };
      const tracker = $('.hud-tracker');
      const underClock = (): number => 16 + (hud.root.classList.contains('hud--map-shown') ? 254 : 64) * Number(hud.root.style.getPropertyValue('--hud-scale'));
      laid('offsetTop', (node) => (node.classList.contains('hud-window') ? at.windowTop : node === tracker ? underClock() : 0));
      laid('offsetHeight', (node) => (node === tracker ? (tracker.classList.contains('hud-tracker--collapsed') ? 36 : 180) : 0));
      hud.setViewport(1440, 900);
      hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }], done: [], bounties: [] }, 1, undefined);
      const shows = () => ({ map: !$('.hud-map').classList.contains('hidden'), marked: hud.root.classList.contains('hud--map-shown'), ...hud.questTracker });
      return { ...made, at, shows };
    }

    it('gives way with the clock and the quests moving up while a window at the right reaches the clock under it, and is back once that closes', () => {
      const { hud, at, shows } = withWindows();
      expect(shows()).toMatchObject({ map: true, marked: true, shown: true, listShown: true });
      // The map and the clock end at 16 + 190 + 64 px.
      at.windowTop = 270;
      hud.openWindow('players');
      expect(shows()).toMatchObject({ map: true, marked: true, shown: false });
      hud.closeWindow('players');
      at.windowTop = 269;
      hud.openWindow('players');
      // In the map's place there is room for the quests under the clock.
      expect(shows()).toMatchObject({ map: false, marked: false, shown: true, listShown: false });
      hud.closeWindow('players');
      expect(shows()).toMatchObject({ map: true, marked: true, shown: true, listShown: true });
    });

    it('stays beside a window that stands left of the column', () => {
      const { hud, at, shows } = withWindows();
      at.windowTop = 100;
      hud.openWindow('character');
      expect(shows().map).toBe(false);
      hud.closeWindow('character');
      hud.setCarrierPanelOpen(BOARD);
      expect(shows().map).toBe(true);
    });

    it('is gone while the player keeps it off the screen, the clock and the quests in its corner, and no longer hovered', () => {
      const { hud, $, named, shows } = withWindows();
      $('.hud-map').dispatchEvent(new Event('pointerenter'));
      hud.showSmallMap(false);
      expect(shows()).toMatchObject({ map: false, marked: false, shown: true, listShown: true });
      expect(named('onHoverChange')).toEqual([[true], [false]]);
      hud.openWindow('players');
      hud.closeWindow('players');
      expect(shows().map).toBe(false);
      hud.showSmallMap(true);
      expect(shows()).toMatchObject({ map: true, marked: true });
    });

    it('stays in a low window, where the quests give way: under 584 px to their heading, whose press opens the Quest log, and to nothing where that would reach the menu', () => {
      const { hud, $, shows } = withWindows();
      const at = (height: number, width = 1280) => {
        hud.setViewport(width, height);
        const { map, shown, listShown } = shows();
        return [map, shown ? (listShown ? 'list' : 'heading') : 'nothing'];
      };
      // The menu's top is 214 px over the window's foot, and the heading ends 306 px down.
      expect([at(584), at(583), at(520), at(519)]).toEqual([
        [true, 'list'],
        [true, 'heading'],
        [true, 'heading'],
        [true, 'nothing'],
      ]);
      hud.showSmallMap(false);
      expect(at(486)).toEqual([false, 'list']);
      hud.showSmallMap(true);
      // Lower still the HUD shrinks, but in a wide window the list ends 168 px over the foot at any scale.
      expect([at(380), at(379), at(379, 1363), at(379, 1364), at(290, 1364), at(289, 1364)]).toEqual([
        [true, 'heading'],
        [true, 'list'],
        [true, 'list'],
        [true, 'heading'],
        [true, 'heading'],
        [true, 'list'],
      ]);
      expect(at(583)).toEqual([true, 'heading']);
      $('.hud-tracker__head').click();
      expect(hud.isWindowOpen('quests')).toBe(true);
    });
  });

  describe('the big map', () => {
    /** Whether it is open, what of the right column shows, and what the map stands over. */
    const reads = ({ hud, $ }: ReturnType<typeof makeHUD>) => ({
      open: hud.isWindowOpen('map'),
      smallMap: !$('.hud-map').classList.contains('hidden'),
      tracker: hud.questTracker.shown && hud.questTracker.listShown,
      overColumns: hud.root.classList.contains('hud--map-over-columns'),
      byShade: hud.root.classList.contains('hud--windows-by-shade'),
      chatCovered: hud.root.classList.contains('hud--chat-covered'),
    });

    /** A mouse's HUD 900 px tall with a quest held, whose windows all reach up to the screen's top. */
    function withQuest(width: number) {
      const made = makeHUD();
      laid('offsetTop', (node) => (node.classList.contains('hud-window') ? 0 : 270));
      laid('offsetHeight', (node) => (node.classList.contains('hud-tracker') ? 180 : 0));
      made.hud.setViewport(width, 900);
      made.hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }], done: [], bounties: [] }, 1, undefined);
      return made;
    }

    it('opens and closes on a press of the small map, and lies beside the small map and the quests, however high it reaches, in a window over 1240 px wide', () => {
      const made = withQuest(1241);
      made.$<HTMLButtonElement>('.hud-map').click();
      expect(reads(made)).toEqual({ open: true, smallMap: true, tracker: true, overColumns: false, byShade: false, chatCovered: true });
      made.$<HTMLButtonElement>('.hud-map').click();
      expect(reads(made)).toMatchObject({ open: false, chatCovered: false });
      expect(made.named('onPlayerToggledWindow')).toEqual([
        ['map', true],
        ['map', false],
      ]);
    });

    it('stands over the columns in a window up to 1240 px wide, where the small map and the quests give way until it closes', () => {
      const made = withQuest(1240);
      made.hud.openWindow('map');
      expect(reads(made)).toEqual({ open: true, smallMap: false, tracker: false, overColumns: true, byShade: true, chatCovered: true });
      made.hud.setViewport(1241, 900);
      expect(reads(made)).toMatchObject({ smallMap: true, tracker: true, overColumns: false });
      made.hud.setViewport(1240, 900);
      made.hud.closeWindow('map');
      expect(reads(made)).toMatchObject({ open: false, smallMap: true, tracker: true, overColumns: false });
    });

    it("takes turns with a carrier's panel in a window of any width", () => {
      const { hud } = withQuest(4000);
      hud.openWindow('quests');
      hud.openWindow('map');
      expect(hud.fitsBeside('map', BOARD)).toBe(false);
      hud.setCarrierPanelOpen(BOARD);
      expect([hud.isWindowOpen('map'), hud.isWindowOpen('quests')]).toEqual([false, true]);
    });

    it("opens on a finger's press of the small map, which gives way to it", () => {
      const made = makeHUD(true);
      made.$<HTMLButtonElement>('.hud-map').click();
      expect(reads(made)).toMatchObject({ open: true, smallMap: false });
    });

    it('covers the play field for speech bubbles, and keeps the wheel from the world while the mouse is over it', () => {
      const { hud, $, named } = withQuest(1440);
      hud.openWindow('map');
      const map = $('.hud-window--map');
      expect(hud.occluders).toContain(map);
      map.dispatchEvent(new Event('pointerenter'));
      hud.closeWindow('map');
      expect(named('onHoverChange')).toEqual([[true], [false]]);
    });
  });

  it('moves the fallen notice between the windows and the carrier panel only where they leave it room', () => {
    const { hud, button } = makeHUD();
    const beside = () => hud.root.classList.contains('hud--notice-beside');
    hud.setViewport(1440, 900);
    button('Character').click();
    const withWindow = beside();
    hud.setCarrierPanelOpen(BOARD);
    const withBoth = beside();
    hud.setViewport(1200, 900);
    expect([withWindow, withBoth, beside()]).toEqual([true, true, false]);
  });

  it('closes the newest window on Escape, then the next, then reports nothing left to close', () => {
    const { hud, button } = makeHUD();
    button('Players').click();
    button('Character').click();

    expect(hud.escape()).toBe(true);
    expect([hud.isWindowOpen('players'), hud.isWindowOpen('character')]).toEqual([true, false]);
    expect(hud.escape()).toBe(true);
    expect(hud.isWindowOpen('players')).toBe(false);
    expect(hud.escape()).toBe(false);
  });

  it('lists every dreamer by name, the press on one targeting them and on the own name the player, and marks the target', () => {
    const { hud, $, named } = makeHUD();
    const names = (): HTMLButtonElement[] => [...$('.hud-list--players').querySelectorAll<HTMLButtonElement>('button')];

    hud.renderPlayers(['Bren', '<b>Cara</b>', 'Tester'], { own: 'Tester', target: 'Bren' });
    expect(names().map((node) => [node.textContent, node.getAttribute('aria-pressed')])).toEqual([
      ['Bren', 'true'],
      ['<b>Cara</b>', 'false'],
      ['Tester', 'false'],
    ]);
    expect($('.hud-list--players').querySelector('b')).toBeNull();
    names()[0]!.click();
    names()[2]!.click();
    expect(named('onPressPlayer')).toEqual([['Bren']]);
    expect(named('onPressOwnFrame')).toEqual([[]]);
    expect($('.hud-window--players .hud-list__footer').textContent).toBe('Dreamers here: 3');
    hud.renderPlayers(['Tester'], { own: 'Tester', target: undefined });
    expect($('.hud-window--players .hud-list__footer').textContent).toBe('Dreamers here: 1');
  });

  it('keeps every element of the belt, the frames, and the windows across energy frames and repaints that change nothing they show, the tip shown over a slot included', () => {
    const { hud, button } = makeHUD();
    const ghost = clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost', condition: 'wounded' });
    const inventory = carrying({ coins: 5, worn: [item('cudgel')], bag: [item('cap')] });
    const history: ChatLine[] = [{ kind: 'joined', playerName: 'Bren' }];
    const paint = (balanceCurrent: number, health: number): void => {
      hud.renderPools({ ...POOLS, balanceCurrent }, 0.5);
      hud.renderWalk(false);
      hud.renderSlotOne(false, 'attack', false, undefined);
      // A sweep restarted on every frame would jump back to its start.
      hud.renderAbilities([{ ...ready('brace'), cooldown: { startedAtMs: 0, endsAtMs: 9000, global: false } }, ready('lunge')]);
      hud.renderSelf({ ...HEALER, effects: [{ effectId: 'braced', endsAtMs: 5000 }] });
      hud.renderTarget({ entity: { ...ghost }, health, effects: [{ effectId: 'challenged', endsAtMs: 6000 }], channel: undefined, raise: undefined }, false, 1);
      hud.renderPlayers(['Bren', 'Tester'], { own: 'Tester', target: undefined });
      hud.renderCharacter(inventory, FIGHTER, undefined, undefined);
      hud.renderQuests({ active: [{ questId: 'fighter-trial', progress: [0] }], done: [], bounties: [] }, 1, undefined);
      hud.renderChat(history);
      hud.tick(clock, NO_CLOCK);
    };
    paint(1, 0.5);
    // An item's open card is kept, so its button is pressed whatever frames arrive between press and release.
    pointerPress(hud.root.querySelector<HTMLButtonElement>('.hud-bag button')!, 'touch');
    // A tip shown over a slot is kept too, so a recovering pool does not make it flicker.
    hover(button('Lunge'));
    hud.tick(clock, NO_CLOCK);
    expect(tipSays(hud.root)?.[0]).toBe('Lunge');
    const before = [...hud.root.querySelectorAll('*')];

    for (const balanceCurrent of [2, 3, 4]) paint(balanceCurrent, 0.5);
    paint(4, 0.4);

    const after = [...hud.root.querySelectorAll('*')];
    expect(after).toHaveLength(before.length);
    after.forEach((node, index) => expect(node).toBe(before[index]));
  });

  it('lists what covers the play field for speech bubbles to keep clear of, open windows, an item card, and the chat while it shows included', () => {
    const { hud, $, button } = makeHUD();
    const covers = (selector: string) => hud.occluders.includes($(selector));
    expect(
      [
        '.hud-unit--self',
        '.hud-unit--self .hud-effects',
        '.hud-unit--self .hud-timed',
        '.hud-unit--target',
        '.hud-unit--target .hud-effects',
        '.hud-unit--target .hud-timed',
        '.hud-clock',
        '.hud-map',
        '.hud-globe--health',
        '.hud-belt__panel',
        '.hud-globe--spirit',
        '.hud-menu',
        '.hud-chat',
        '.hud-tracker',
      ].map(covers),
    ).toEqual(Array(14).fill(true));
    button('Players').click();
    expect([covers('.hud-window--players'), covers('.hud-item-card')]).toEqual([true, true]);
    hud.tick(clock + CHAT_IDLE_MS + 1, { worldSeconds: undefined, place: undefined });
    expect(covers('.hud-chat')).toBe(false);
  });

  it('reports hover as an aggregate, so sliding from one part to the next does not flicker', () => {
    const { $, named } = makeHUD();
    $('.hud-unit--self').dispatchEvent(new Event('pointerenter'));
    $('.hud-belt').dispatchEvent(new Event('pointerenter'));
    $('.hud-unit--self').dispatchEvent(new Event('pointerleave'));
    expect(named('onHoverChange')).toEqual([[true]]);
  });

  it('shrinks evenly to fit a window too narrow or too short for it, and keeps its size in one it fits', () => {
    const { hud } = makeHUD();
    const scaleAt = (width: number, height: number): string => {
      hud.setViewport(width, height);
      return hud.root.style.getPropertyValue('--hud-scale');
    };
    expect([scaleAt(1440, 900), scaleAt(1280, 720), scaleAt(900, 600), scaleAt(832, 486)]).toEqual(['1', '1', '1', '1']);
    // The belt decides across, and room for a window under it decides down.
    expect([scaleAt(640, 600), scaleAt(560, 600), scaleAt(560, 360), scaleAt(480, 330), scaleAt(1280, 380)]).toEqual([
      '0.755',
      '0.653',
      '0.55',
      '0.442',
      '0.621',
    ]);
    // A window too small for any HUD keeps it at a quarter rather than dividing by nothing or less.
    expect([scaleAt(1280, 162), scaleAt(1280, 100), scaleAt(40, 600)]).toEqual(['0.25', '0.25', '0.25']);
  });

  it('names the lanterns Gesundheit and Willenskraft in German', () => {
    setLocale('de');
    const { hud } = makeHUD();
    expect([...hud.root.querySelectorAll('.hud-globe')].map((globe) => globe.getAttribute('aria-label'))).toEqual(['Gesundheit', 'Willenskraft']);
  });
});

/** The rect of a portrait that does not show. */
const NO_RECT = new DOMRect(0, 0, 0, 0);

describe('the Character window', () => {
  /** The place of a slot on the doll, or of the bag. */
  const slotPlace = (root: HTMLElement, slot: string): HTMLElement => root.querySelector<HTMLElement>(`[data-slot="${slot}"]`)!;
  const bagPlace = (root: HTMLElement, place: number): HTMLElement => root.querySelector<HTMLElement>(`[data-place="${place}"]`)!;
  const itemIn = (place: HTMLElement): HTMLButtonElement => place.querySelector<HTMLButtonElement>('button')!;
  /** What the refusal's line says, or `undefined` while none shows. */
  const refusal = (root: HTMLElement): string | undefined => {
    const notice = root.querySelector('.hud-notice');
    return notice === null || notice.classList.contains('hidden') ? undefined : (notice.textContent ?? undefined);
  };

  /** A pointer of the type taking the item in `from` and moving it over `over`, where `document.elementFromPoint` finds it. */
  function lift(from: Element, over: Element, pointerType = 'mouse'): void {
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(over);
    point(from, 'pointerdown', { pointerType, clientX: 10, clientY: 10 });
    point(document.body, 'pointermove', { pointerType, clientX: 40, clientY: 50 });
    point(document.body, 'pointermove', { pointerType, clientX: 60, clientY: 70 });
  }

  /** The same, let go over `onto`. */
  function carry(from: Element, onto: Element, pointerType = 'mouse'): void {
    lift(from, onto, pointerType);
    point(document.body, 'pointerup', { pointerType, clientX: 60, clientY: 70 });
    vi.restoreAllMocks();
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("lays the doll on the bag's columns at 8 and at 6, the head to the feet down the first in the body's order, the neck, the hands, and the bracelets down the last, the main and the off hand over the body's foot, and the bag's items at their places", () => {
    const { hud, $, named } = makeHUD();
    const rare: ItemInstance = { ...item('cap'), rarity: 'rare', affixes: [{ affixId: 'health', value: 4 }] };
    hud.renderCharacter(
      {
        coins: 107,
        equipped: { head: rare, mainHand: item('cudgel'), bracelet1: item('bracelet') },
        bag: [
          { place: 5, item: { ...item('dagger'), rarity: 'uncommon' } },
          { place: 0, item: item('moonstone') },
          { place: 2, item: { id: 'wimple', baseId: 'cap', tier: 3, rarity: 'epic', affixes: [], line: 'healer', requiredLevel: 1 } },
        ],
      },
      FIGHTER,
      undefined,
      undefined,
    );
    expect([$('.hud-purse').textContent, $('.hud-purse').getAttribute('aria-label')]).toEqual(['107', 'Your purse: 107']);
    const grid = (node: HTMLElement): string => `${node.style.gridColumn} ${node.style.gridRow}`;
    const slots = ['head', 'shoulders', 'chest', 'legs', 'feet', 'neck', 'hands', 'bracelet1', 'bracelet2', 'mainHand', 'offHand'];
    expect(slots.map((slot) => grid(slotPlace(hud.root, slot)))).toEqual(['1 1', '1 2', '1 3', '1 4', '1 5', '8 1', '8 2', '8 3', '8 4', '4 5', '5 5']);
    expect(grid(hud.portraits.body)).toBe('2 / 8 1 / 6');
    const finger = makeHUD(true).hud;
    expect(slots.map((slot) => grid(slotPlace(finger.root, slot)))).toEqual(['1 1', '1 2', '1 3', '1 4', '1 5', '6 1', '6 2', '6 3', '6 4', '3 5', '4 5']);
    expect(grid(finger.portraits.body)).toBe('2 / 6 1 / 6');
    expect(slots.map((slot) => slotPlace(hud.root, slot).textContent)).toEqual([
      '',
      // A soft hyphen breaks Shoulders and Bracelet over two lines in their place, which English hyphenation leaves whole.
      'Shoul­ders',
      'Chest',
      'Legs',
      'Feet',
      'Neck',
      'Hands',
      '',
      'Brace­let',
      '',
      'Off hand',
    ]);
    expect([itemIn(slotPlace(hud.root, 'head')).getAttribute('aria-label'), itemIn(slotPlace(hud.root, 'bracelet1')).getAttribute('aria-label')]).toEqual([
      'Head: Courier Straw Hat of Vigor',
      'Bracelet 1: Dispatch Wristband',
    ]);
    expect([itemIn(slotPlace(hud.root, 'head')).className, drawnIcon(slotPlace(hud.root, 'head'))]).toEqual([
      'hud-item cursor-open hud-rarity--rare',
      WARDROBE_ICONS.cap[1],
    ]);
    const cells = [...$('.hud-bag').children];
    expect(cells).toHaveLength(SOMNIO_PROTOCOL_CONSTANTS.maxBagItems);
    expect([0, 1, 2, 5].map((place) => [cells[place]!.querySelector('button')?.getAttribute('aria-label'), drawnIcon(cells[place]!)])).toEqual([
      ['Moonstone', ITEM_ICONS.moonstone],
      [undefined, undefined],
      ['Linen Wimple', WARDROBE_LINE_ICONS.cap.healer[3]],
      ['Dagger', ITEM_ICONS.dagger],
    ]);
    // Rarity colors are the loot markers' on the ground.
    expect(hud.root.style.getPropertyValue('--hud-rarity-uncommon')).toBe('#7aea4b');

    doubleClick($('.hud-purse'));
    expect([named('onTellPurse'), hud.root.querySelector('.amount-card:not(.hidden)')]).toEqual([[[]], null]);
  });

  it("gives a mouse Items and Stats tabs and a finger Gear, Items, and Stats, the finger's doll on a tab of its own", () => {
    for (const coarse of [false, true]) {
      const { hud, $ } = makeHUD(coarse);
      const tabs = [...$('.hud-window--character [role="tablist"]').children] as HTMLButtonElement[];
      const showing = () =>
        [...$('.hud-window--character').querySelectorAll<HTMLElement>('.hud-page')]
          .filter((page) => !page.classList.contains('hidden'))
          .map((page) => page.getAttribute('aria-label'));
      expect(tabs.map((tab) => [tab.textContent, tab.getAttribute('aria-selected')])).toEqual(
        coarse
          ? [
              ['Gear', 'true'],
              ['Items', 'false'],
              ['Stats', 'false'],
            ]
          : [
              ['Items', 'true'],
              ['Stats', 'false'],
            ],
      );
      expect(showing()).toEqual([coarse ? 'Gear' : 'Items']);
      expect(hud.portraits.body.closest('.hud-page')?.getAttribute('aria-label')).toBe(coarse ? 'Gear' : 'Items');
      // The purse stands beside a mouse's tabs whichever shows, and under a finger's bag, whose three tabs leave it no room.
      expect($('.hud-purse').closest('.hud-page')?.getAttribute('aria-label')).toBe(coarse ? 'Items' : undefined);
      tabs.at(-1)!.click();
      expect([showing(), tabs.at(-1)!.getAttribute('aria-selected')]).toEqual([['Stats'], 'true']);
    }
  });

  it('totals what the level, talents, and gear give, grouped, with where each comes from, and marks a total that changed since it was last shown', () => {
    const { hud, $ } = makeHUD();
    const sword: ItemInstance = {
      ...item('sword'),
      rarity: 'uncommon',
      affixes: [
        { affixId: 'damage', value: 2 },
        { affixId: 'swing-speed', value: 5 },
      ],
    };
    const fighter = (level: number): ProgressionMessage => ({
      ...NO_PROGRESSION_MESSAGE,
      level,
      experience: 0,
      role: 'fighter',
      talents: [
        { talentId: 'toughening', rank: 2 },
        { talentId: 'strike', rank: 1 },
        { talentId: 'guard', rank: 1 },
        { talentId: 'follow-through', rank: 1 },
      ],
    });
    const of = (role: NonNullable<ProgressionMessage['role']>, talents: ProgressionMessage['talents'] = []): ProgressionMessage => ({
      ...NO_PROGRESSION_MESSAGE,
      level: 1,
      experience: 0,
      role,
      talents,
    });
    const worn = carrying({ worn: [sword, item('shield'), item('cap')] });
    hud.renderCharacter(worn, fighter(1), undefined, undefined);
    $<HTMLButtonElement>('[data-tab="stats"]').click();
    const says = () =>
      [...hud.root.querySelectorAll('.hud-stats__group')].map((group) => [
        group.querySelector('.hud-stats__title')?.textContent,
        ...[...group.querySelectorAll('.hud-stat')].map((line) => [...line.children].map((part) => part.textContent).join(' | ')),
      ]);
    expect(says()).toEqual([
      ['Pools', 'Health | 120 | +20 talents', 'Spirit | 100', 'Balance | 100'],
      [
        'Offense',
        'Damage a second | 20 | Short Sword: 12 · +3 talents · +2 gear · +15% Swing Speed',
        'Damage a swing | 19',
        'Time between swings | 0.94 s',
        'Balance a swing | 26',
        'Your swings land | 75%',
        'Critical strikes | 5% | 5% base',
      ],
      [
        'Defense',
        'Guard | 12 | +8 talents · +4 gear',
        'Ghost strikes land | 48% | 60% − 12% Guard',
        '...from behind | 60% | Guard counts only against strikes from the front',
        '...while stumbling | 63%',
      ],
      [
        'Recovery',
        'Health a second in a fight | 1',
        '...outside a fight | 1',
        'Balance a second | 14',
        'Spirit a second in a fight | 1.05 | +5% Spirit Recovery',
        '...outside a fight | 10',
      ],
    ]);
    expect(hud.root.querySelectorAll('.hud-stat--changed')).toHaveLength(0);

    // Changed while the Items tab shows, marked once the Stats show again.
    $<HTMLButtonElement>('[data-tab="items"]').click();
    hud.renderCharacter(carrying({ worn: [sword, item('shield'), item('cap'), item('amulet')] }), fighter(1), undefined, undefined);
    $<HTMLButtonElement>('[data-tab="stats"]').click();
    expect([...hud.root.querySelectorAll('.hud-stat--changed')].map((line) => line.getAttribute('data-stat'))).toEqual(['spirit']);
    // A level adds to every pool, told apart from the talents and the gear.
    hud.renderCharacter(carrying({ worn: [sword, item('shield'), item('cap'), item('amulet')] }), fighter(3), undefined, undefined);
    expect(says()[0]).toEqual(['Pools', 'Health | 124 | +4 level · +20 talents', 'Spirit | 107 | +2 level · +5 gear', 'Balance | 102 | +2 level']);
    expect([...hud.root.querySelectorAll('.hud-stat--changed')].map((line) => line.getAttribute('data-stat'))).toEqual(['health', 'spirit', 'balance']);

    hud.renderCharacter(carrying(), of('healer', [{ talentId: 'depth', rank: 1 }]), undefined, undefined);
    expect(says().at(-1)).toEqual(['Mending', 'Health a mend | 15 | +5 talents', 'Critical mends | 5% | 5% base']);
    // Welling Light counts toward a heal alone, and talents and gear add no more than 25 between them.
    const precise: ItemInstance = { ...item('gloves'), rarity: 'uncommon', affixes: [{ affixId: 'crit', value: 24 }] };
    hud.renderCharacter(carrying({ worn: [precise] }), of('healer', [{ talentId: 'welling-light', rank: 2 }]), undefined, undefined);
    expect(says().find(([title]) => title === 'Offense')).toContain('Critical strikes | 29% | 5% base · +24% gear');
    expect(says().at(-1)).toContain('Critical mends | 30% | 5% base · +2% talents · +24% gear · at most +25% from both');
    hud.renderCharacter(carrying(), of('mystic'), undefined, undefined);
    expect(says().at(-1)).toEqual(['Warding', 'Ward strength | 100%']);

    // A piece of the role's set adds its Warding line at once, and its set's group as its tip says it. The group names the
    // pieces worn and how many more the next step needs, then every step, dimming those not reached. Its first step takes
    // hold at two pieces, and Ward's share counts in Ward strength.
    const dimmed = () => [...hud.root.querySelectorAll('.hud-stats__group:last-child .hud-stat')].map((line) => line.classList.contains('hud-stat--off'));
    hud.renderCharacter(carrying({ worn: setOf(1, 'mystic') }), of('mystic'), undefined, undefined);
    expect(says().slice(-2)).toEqual([
      ['Warding', 'Ward strength | 130% | +30% Ward Strength'],
      [
        'The Marsh Witch',
        '1 of 6 pieces worn · 1 more for (2) | ',
        '(2) Ward holds a quarter more. | ',
        '(4) Dream-Bolt harms a fifth more. | ',
        '(6) Bind also Weakens its nightmare. | ',
      ],
    ]);
    expect(dimmed()).toEqual([false, true, true, true]);
    hud.renderCharacter(carrying({ worn: setOf(2, 'mystic') }), of('mystic'), undefined, undefined);
    expect([says().at(-2), says().at(-1)?.[1], dimmed()]).toEqual([
      ['Warding', 'Ward strength | 200% | +60% Ward Strength'],
      '2 of 6 pieces worn · 2 more for (4) | ',
      [false, false, true, true],
    ]);
    // A piece in every armor and jewelry slot still counts to the set's six.
    hud.renderCharacter(carrying({ worn: setOf(9, 'mystic') }), of('mystic'), undefined, undefined);
    expect([says().at(-1)?.slice(0, 2), dimmed()]).toEqual([
      ['The Marsh Witch', '6 of 6 pieces worn | '],
      [false, false, false, false],
    ]);
    // Another role's pieces count toward nothing.
    hud.renderCharacter(carrying({ worn: setOf(2, 'healer') }), of('mystic'), undefined, undefined);
    expect(says().at(-1)).toEqual(['Warding', 'Ward strength | 100%']);
    // Pieces above the reader's level count toward nothing until they reach it, neither their lines nor their set.
    hud.renderCharacter(carrying({ worn: setOf(2, 'mystic').map((piece) => ({ ...piece, requiredLevel: 2 })) }), of('mystic'), undefined, undefined);
    expect(says().at(-1)).toEqual(['Warding', 'Ward strength | 100%']);
  });

  it("names each people's lean among where a pool comes from, and its trait with what it does", () => {
    const { hud, $ } = makeHUD();
    const fighter: ProgressionMessage = { ...NO_PROGRESSION_MESSAGE, level: 2, experience: 0, role: 'fighter' };
    const shown = (people: People | undefined) => {
      hud.renderCharacter(carrying(), fighter, people, undefined);
      $<HTMLButtonElement>('[data-tab="stats"]').click();
      return [...hud.root.querySelectorAll('.hud-stats__group')].map((group) => [
        group.querySelector('.hud-stats__title')?.textContent,
        ...[...group.querySelectorAll('.hud-stat')].map((line) => [...line.children].map((part) => part.textContent).join(' | ')),
      ]);
    };
    const pools = (people: People | undefined) => shown(people)[0];
    const told = (people: People | undefined) => shown(people).at(-1);

    expect(pools('vigils')).toEqual([
      'Pools',
      'Health | 105 | +2 level · +3 Vigils',
      'Spirit | 103 | +1 level · +2 Vigils',
      'Balance | 104 | +1 level · +3 Vigils',
    ]);
    expect(pools('lumina')).toEqual(['Pools', 'Health | 104 | +2 level · +2 Lumina', 'Spirit | 107 | +1 level · +6 Lumina', 'Balance | 101 | +1 level']);
    expect(pools('umbrae')).toEqual(['Pools', 'Health | 102 | +2 level', 'Spirit | 105 | +1 level · +4 Umbrae', 'Balance | 105 | +1 level · +4 Umbrae']);
    expect(pools('sopors')).toEqual(['Pools', 'Health | 110 | +2 level · +8 Sopors', 'Spirit | 101 | +1 level', 'Balance | 101 | +1 level']);
    expect(told('vigils')).toEqual(['Vigils', 'Half Awake |  | When you give up and wake at the inn, you wake with half of each pool instead of a quarter.']);
    expect(told('lumina')).toEqual([
      'Lumina',
      'Shared Warmth |  | Other dreamers within 5 m of you get Health back a quarter faster while no nightmare fights them.',
    ]);
    expect(told('umbrae')).toEqual(['Umbrae', 'Light Step |  | Nightmares notice you from 1 m less far away.']);
    expect(told('sopors')).toEqual(['Sopors', 'Long Breath |  | Out of a fight, your Health comes back half again as fast.']);
    // Long Breath is in the Health a Sopor gets back outside a fight.
    expect(
      shown('sopors')
        .find(([title]) => title === 'Recovery')
        ?.slice(1, 3),
    ).toEqual(['Health a second in a fight | 1', '...outside a fight | 1.5']);
    // A people this build does not know leans nowhere and has no trait to tell.
    expect(pools(undefined)).toEqual(['Pools', 'Health | 102 | +2 level', 'Spirit | 101 | +1 level', 'Balance | 101 | +1 level']);
    expect(told(undefined)?.[0]).toBe('Recovery');
  });

  it("shows an item's tip with its icon on a mouse resting on it, with how a double click or a right click acts", () => {
    const { hud, button } = makeHUD();
    hud.renderCharacter(carrying({ worn: [item('cudgel')], bag: [item('wand')] }), FIGHTER, undefined, undefined);
    button('Character').click();
    hover(itemIn(bagPlace(hud.root, 0)));
    expect(tipSays(hud.root)).toEqual([
      'Wand',
      'Common',
      'Off hand',
      'In the off hand, it lets a Mystic use their abilities.',
      'Nothing worn · Off hand',
      'No change.',
      'Sells for 40c',
      'Right-click or double-click to equip.',
    ]);
    expect(drawnIcon(hud.root.querySelector('[role="tooltip"] .hud-tip__top'))).toBe(ITEM_ICONS.wand);
    hover(itemIn(slotPlace(hud.root, 'mainHand')));
    expect(tipSays(hud.root)?.at(-1)).toBe('Right-click or double-click to unequip.');
  });

  it("draws armor as its design's icon at the tier it rolled, in its place and in its tip", () => {
    const { hud, button } = makeHUD();
    hud.renderCharacter(carrying({ worn: [{ ...item('tunic'), tier: 3 }], bag: [item('tunic', 'tunic-2')] }), FIGHTER, undefined, undefined);
    button('Character').click();
    expect([drawnIcon(slotPlace(hud.root, 'chest')), drawnIcon(bagPlace(hud.root, 0))]).toEqual([
      '/assets/UI/Items/tunic-t3.png',
      '/assets/UI/Items/tunic.png',
    ]);
    hover(itemIn(slotPlace(hud.root, 'chest')));
    expect([tipSays(hud.root)?.[0], drawnIcon(hud.root.querySelector('[role="tooltip"] .hud-tip__top'))]).toEqual([
      "Ferryman's Raincoat",
      '/assets/UI/Items/tunic-t3.png',
    ]);
  });

  it("totals each stat of an item's base and its rolls on one line, and names it after its strongest roll", () => {
    const { hud, button } = makeHUD();
    const trousers: ItemInstance = {
      ...item('trousers'),
      rarity: 'uncommon',
      affixes: [
        { affixId: 'health', value: 3 },
        { affixId: 'guard', value: 2 },
      ],
    };
    const bracelet: ItemInstance = { ...item('bracelet'), rarity: 'uncommon', affixes: [{ affixId: 'damage', value: 2 }] };
    hud.renderCharacter(carrying({ bag: [trousers, bracelet] }), FIGHTER, undefined, undefined);
    button('Character').click();
    hover(itemIn(bagPlace(hud.root, 0)));
    expect(tipSays(hud.root)).toEqual([
      'Field Pants of the Bulwark',
      'Magic',
      'Legs',
      '+9 Health',
      '+2 Guard',
      'Nothing worn · Legs',
      '+9 Health',
      '+2 Guard',
      'Sells for 40c',
      'Right-click or double-click to equip.',
    ]);
    hover(itemIn(bagPlace(hud.root, 1)));
    expect(tipSays(hud.root)).toEqual([
      'Dispatch Wristband of Might',
      'Magic',
      'Brace­let',
      '+3 Damage a second',
      'Nothing worn · Bracelet 1',
      '+3 Damage a second',
      'Sells for 38c',
      'Right-click or double-click to equip.',
    ]);
  });

  it("shows an item's tip on a finger's hold, without a click to act by", () => {
    vi.useFakeTimers();
    try {
      const { hud } = makeHUD(true);
      hud.renderCharacter(carrying({ bag: [item('wand')] }), FIGHTER, undefined, undefined);
      hud.openWindow('character');
      hud.root.querySelector<HTMLButtonElement>('[data-tab="items"]')!.click();
      point(itemIn(bagPlace(hud.root, 0)), 'pointerdown', { pointerType: 'touch' });
      vi.advanceTimersByTime(FINGER_HOLD_MS);
      expect(tipSays(hud.root)).toEqual(['Wand', 'Common', 'Off hand', 'In the off hand, it lets a Mystic use their abilities.', 'Sells for 40c']);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does nothing on a mouse's single click, and wears or puts away an item on its double click or right click, never on a finger's", () => {
    const { hud, named } = makeHUD();
    hud.renderCharacter(carrying({ worn: [item('cudgel')], bag: [item('moonstone'), item('bracelet')] }), FIGHTER, undefined, undefined);
    pointerPress(itemIn(bagPlace(hud.root, 0)));
    expect([named('onEquip'), cardSays(hud.root)]).toEqual([[], undefined]);

    doubleClick(itemIn(bagPlace(hud.root, 0)));
    point(itemIn(bagPlace(hud.root, 1)), 'pointerdown', { button: 2 });
    itemIn(bagPlace(hud.root, 1)).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    doubleClick(itemIn(slotPlace(hud.root, 'mainHand')));
    expect([named('onEquip'), named('onUnequip'), cardSays(hud.root)]).toEqual([[['moonstone-1'], ['bracelet-1']], [['mainHand']], undefined]);

    doubleClick(itemIn(bagPlace(hud.root, 0)), 'touch');
    point(itemIn(bagPlace(hud.root, 1)), 'pointerdown', { pointerType: 'touch' });
    itemIn(bagPlace(hud.root, 1)).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(named('onEquip')).toHaveLength(2);
  });

  it("sells an item from the bag on a mouse's right click or double click at the shop, and wears it elsewhere", () => {
    const { hud, button, named } = makeHUD();
    const bag = carrying({ worn: [item('cudgel')], bag: [item('cap'), item('bracelet')] });
    hud.renderCharacter(bag, FIGHTER, undefined, { carrier: 'shop' });
    button('Character').click();
    hover(itemIn(bagPlace(hud.root, 0)));
    expect(tipSays(hud.root)?.slice(-2)).toEqual(['Sells for 12c', 'Right-click or double-click to sell.']);
    point(itemIn(bagPlace(hud.root, 0)), 'pointerdown', { button: 2 });
    itemIn(bagPlace(hud.root, 0)).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    doubleClick(itemIn(bagPlace(hud.root, 1)));
    doubleClick(itemIn(slotPlace(hud.root, 'mainHand')));
    expect([named('onSell'), named('onEquip'), named('onUnequip')]).toEqual([[['cap-1'], ['bracelet-1']], [], [['mainHand']]]);

    hud.renderCharacter(bag, FIGHTER, undefined, undefined);
    doubleClick(itemIn(bagPlace(hud.root, 0)));
    expect([named('onSell'), named('onEquip')]).toEqual([[['cap-1'], ['bracelet-1']], [['cap-1']]]);
  });

  it('never sells the Moonstone at the shop, which it wears', () => {
    const { hud, named } = makeHUD();
    hud.renderCharacter(carrying({ bag: [item('moonstone')] }), FIGHTER, undefined, { carrier: 'shop' });
    doubleClick(itemIn(bagPlace(hud.root, 0)));
    expect([named('onSell'), named('onEquip')]).toEqual([[], [['moonstone-1']]]);
  });

  it("offers Sell on a finger's card at the shop, named for the item", () => {
    const { hud, $, named } = makeHUD(true);
    const uncommon: ItemInstance = { ...item('sword'), rarity: 'uncommon', affixes: [{ affixId: 'damage', value: 2 }] };
    hud.renderCharacter(carrying({ bag: [uncommon, item('moonstone')] }), FIGHTER, undefined, { carrier: 'shop' });
    pointerPress(itemIn(bagPlace(hud.root, 0)), 'touch');
    expect(cardSays(hud.root)?.slice(-3)).toEqual(['Drop', 'Equip', 'Sell for 88c']);
    const sell = (): HTMLButtonElement => $<HTMLButtonElement>('.hud-item-card button:last-child');
    expect([sell().getAttribute('aria-label'), sell().disabled]).toEqual(['Sell Short Sword of Might for 88c', false]);
    pointerPress(sell(), 'touch');
    expect([named('onSell'), cardSays(hud.root)]).toEqual([[['sword-1']], undefined]);

    pointerPress(itemIn(bagPlace(hud.root, 1)), 'touch');
    expect(cardSays(hud.root)?.at(-1)).toBe('Equip');
  });

  it('shows the bag on asking for the Items tab', () => {
    const { hud, $ } = makeHUD(true);
    hud.openWindow('character');
    expect($('[data-tab="items"]').getAttribute('aria-selected')).toBe('false');
    hud.showCharacterTab('items');
    expect([$('[data-tab="items"]').getAttribute('aria-selected'), $('.hud-bag').closest('.hud-page')!.classList.contains('hidden')]).toEqual(['true', false]);
  });

  it("refuses a mouse's unequip into a full bag, saying why beside the slot, which shakes, and tells the shell of the refusal", () => {
    const { hud, named } = makeHUD();
    const bag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item('cap', `cap-${index}`));
    hud.renderCharacter(carrying({ worn: [item('cudgel')], bag }), FIGHTER, undefined, undefined);
    doubleClick(itemIn(slotPlace(hud.root, 'mainHand')));
    expect([named('onUnequip'), refusal(hud.root), slotPlace(hud.root, 'mainHand').classList.contains('hud-place--shake'), named('onRefused')]).toEqual([
      [],
      'Your bag is full.',
      true,
      [[]],
    ]);
  });

  it("opens an item's card on a finger's tap, Drop and Equip on a carried item and Unequip on a worn one, each doing what it says", () => {
    const { hud, $, named } = makeHUD(true);
    const uncommon: ItemInstance = { ...item('sword'), rarity: 'uncommon', affixes: [{ affixId: 'damage', value: 2 }] };
    hud.renderCharacter(carrying({ worn: [item('cudgel')], bag: [uncommon, item('moonstone'), item('cap')] }), FIGHTER, undefined, undefined);
    const sword = itemIn(bagPlace(hud.root, 0));
    pointerPress(sword, 'touch');
    expect(cardSays(hud.root)).toEqual([
      'Short Sword of Might',
      'Magic',
      'Main hand',
      '14 damage a second',
      'A swing every 1.1 s',
      '15 damage a swing',
      'You stumble only after more than 20 swings in a row.',
      'Sells for 88c',
      'Compare',
      'Drop',
      'Equip',
    ]);
    expect([sword.getAttribute('aria-expanded'), $('.hud-item-card').getAttribute('aria-label')]).toEqual(['true', 'Short Sword of Might']);
    pointerPress($('.hud-item-card button:last-child'), 'touch');
    expect([named('onEquip'), cardSays(hud.root), sword.getAttribute('aria-expanded')]).toEqual([[['sword-1']], undefined, 'false']);

    // The Moonstone is never dropped, and a worn item is put away rather than dropped.
    pointerPress(itemIn(bagPlace(hud.root, 1)), 'touch');
    expect(cardSays(hud.root)?.slice(-3)).toEqual(['In the off hand, it lets a Healer mend and use their abilities.', 'Compare', 'Equip']);
    pointerPress(itemIn(slotPlace(hud.root, 'mainHand')), 'touch');
    expect(cardSays(hud.root)?.slice(-2)).toEqual(['Sells for 1c', 'Unequip']);
    pointerPress($('.hud-item-card button'), 'touch');
    pointerPress(itemIn(bagPlace(hud.root, 2)), 'touch');
    pointerPress(
      [...hud.root.querySelectorAll('.hud-item-card button')].find((node) => node.textContent === 'Drop')!,
      'touch',
    );
    expect([named('onUnequip'), named('onDropItem')]).toEqual([[['mainHand']], [['cap-1']]]);
  });

  it("closes an item's card on a second tap on it, a press anywhere else, a scroll that moves the item, and a resize, and keeps it open on a press inside it", () => {
    const { hud, $ } = makeHUD(true);
    hud.renderCharacter(carrying({ bag: [item('cap'), item('boots')] }), FIGHTER, undefined, undefined);
    const [cap, boots] = [itemIn(bagPlace(hud.root, 0)), itemIn(bagPlace(hud.root, 1))];
    pointerPress(cap, 'touch');
    pointerPress(cap, 'touch');
    expect(cardSays(hud.root)).toBeUndefined();
    pointerPress(cap, 'touch');
    point($('.hud-item-card .hud-tip__title'), 'pointerdown', { pointerType: 'touch' });
    expect(cardSays(hud.root)?.[0]).toBe('Courier Straw Hat');
    pointerPress(boots, 'touch');
    expect(cardSays(hud.root)?.[0]).toBe('Trail Boots');
    point(document.body, 'pointerdown', { pointerType: 'touch' });
    expect(cardSays(hud.root)).toBeUndefined();

    pointerPress(cap, 'touch');
    $('.hud-bag').dispatchEvent(new Event('scroll'));
    expect(cardSays(hud.root)).toBeUndefined();
    pointerPress(cap, 'touch');
    window.dispatchEvent(new Event('resize'));
    expect(cardSays(hud.root)).toBeUndefined();
  });

  it("keeps where a card's lines were scrolled to as a new inventory opens it again on its item, and starts another item's at the top", () => {
    const { hud, $ } = makeHUD(true);
    const inventory = () => carrying({ bag: [item('cap'), item('boots')] });
    hud.renderCharacter(inventory(), FIGHTER, undefined, undefined);
    pointerPress(itemIn(bagPlace(hud.root, 0)), 'touch');
    // `happy-dom` lays nothing out, so the lines are given a browser's scroll, which a hidden card takes none of.
    const lines = $('.hud-item-card__lines');
    const shown = () => !$('.hud-item-card').classList.contains('hidden');
    let offset = 0;
    Object.defineProperty(lines, 'scrollTop', {
      get: () => (shown() ? offset : 0),
      set: (value: number) => {
        if (shown()) offset = value;
      },
    });
    lines.scrollTop = 40;
    hud.renderCharacter(inventory(), FIGHTER, undefined, undefined);
    expect([cardSays(hud.root)?.[0], lines.scrollTop]).toEqual(['Courier Straw Hat', 40]);
    pointerPress(itemIn(bagPlace(hud.root, 1)), 'touch');
    expect([cardSays(hud.root)?.[0], lines.scrollTop]).toEqual(['Trail Boots', 0]);
  });

  it('opens a card from the keyboard with its button focused, and hands the keyboard back to the item when Escape closes it', () => {
    const { hud, $ } = makeHUD();
    hud.renderCharacter(carrying({ worn: [item('cudgel')] }), FIGHTER, undefined, undefined);
    const worn = itemIn(slotPlace(hud.root, 'mainHand'));
    worn.focus();
    worn.click();
    expect(document.activeElement).toBe($('.hud-item-card button'));
    expect(hud.escape()).toBe(true);
    expect([cardSays(hud.root), document.activeElement]).toEqual([undefined, worn]);
  });

  it("gives the keyboard to a card's own action rather than Drop, and to the card itself while that action is grayed out", () => {
    const { hud, $ } = makeHUD();
    const bag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item('cap', `cap-${index}`));
    hud.renderCharacter(carrying({ worn: [item('cudgel')], bag }), FIGHTER, undefined, undefined);
    const carried = itemIn(bagPlace(hud.root, 0));
    carried.focus();
    carried.click();
    expect(document.activeElement?.textContent).toBe('Equip');
    hud.escape();
    const worn = itemIn(slotPlace(hud.root, 'mainHand'));
    worn.focus();
    worn.click();
    expect(document.activeElement).toBe($('.hud-item-card'));
  });

  it("grays out a worn item's Unequip while the bag is full, says why, and gives it back once there is room", () => {
    const { hud, $, named } = makeHUD(true);
    const bag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item('cap', `cap-${index}`));
    hud.renderCharacter(carrying({ worn: [item('cudgel')], bag }), FIGHTER, undefined, undefined);
    pointerPress(itemIn(slotPlace(hud.root, 'mainHand')), 'touch');
    expect(cardSays(hud.root)).toEqual([
      'Cudgel',
      'Common',
      'Main hand',
      '8 damage a second',
      'A swing every 1 s',
      '8 damage a swing',
      "Your Balance keeps up, so you don't stumble.",
      'Sells for 1c',
      'Your bag is full.',
      'Unequip',
    ]);
    expect($<HTMLButtonElement>('.hud-item-card button').disabled).toBe(true);

    hud.renderCharacter(carrying({ worn: [item('cudgel')], bag: bag.slice(1) }), FIGHTER, undefined, undefined);
    expect([cardSays(hud.root)?.at(-1), $<HTMLButtonElement>('.hud-item-card button').disabled]).toEqual(['Unequip', false]);
    pointerPress($('.hud-item-card button'), 'touch');
    expect(named('onUnequip')).toEqual([['mainHand']]);
  });

  it('keeps an open card on its item where the item now stands, and closes it once the item is gone', () => {
    const { hud } = makeHUD(true);
    hud.renderCharacter(carrying({ bag: [item('cap'), item('boots')] }), FIGHTER, undefined, undefined);
    pointerPress(itemIn(bagPlace(hud.root, 1)), 'touch');
    hud.renderCharacter({ coins: 0, equipped: {}, bag: [{ place: 7, item: item('boots') }] }, FIGHTER, undefined, undefined);
    expect([cardSays(hud.root)?.[0], itemIn(bagPlace(hud.root, 7)).getAttribute('aria-expanded')]).toEqual(['Trail Boots', 'true']);
    hud.renderCharacter(carrying({ worn: [item('boots')] }), FIGHTER, undefined, undefined);
    expect([cardSays(hud.root)?.at(-1), itemIn(slotPlace(hud.root, 'feet')).getAttribute('aria-expanded')]).toEqual(['Unequip', 'true']);
    hud.renderCharacter(carrying(), FIGHTER, undefined, undefined);
    expect(cardSays(hud.root)).toBeUndefined();
  });

  it("closes an open item's card on Escape before the window, and with the window", () => {
    const { hud, button } = makeHUD(true);
    hud.renderCharacter(carrying({ bag: [item('cap')] }), FIGHTER, undefined, undefined);
    hud.openWindow('character');
    pointerPress(itemIn(bagPlace(hud.root, 0)), 'touch');
    expect(hud.escape()).toBe(true);
    expect([cardSays(hud.root), hud.isWindowOpen('character')]).toEqual([undefined, true]);
    pointerPress(itemIn(bagPlace(hud.root, 0)), 'touch');
    button('Close Character').click();
    expect(cardSays(hud.root)).toBeUndefined();
  });

  it('carries an item to another place of the bag, onto an occupied one too, with a ghost at a fixed offset from the pointer, and asks nothing for its own place', () => {
    const { hud, named } = makeHUD();
    hud.renderCharacter(carrying({ bag: [item('cap'), item('boots')] }), FIGHTER, undefined, undefined);
    lift(itemIn(bagPlace(hud.root, 0)), bagPlace(hud.root, 9));
    const ghost = hud.root.querySelector<HTMLElement>('.hud-ghost')!;
    expect([ghost.classList.contains('hidden'), ghost.style.transform, drawnIcon(ghost)]).toEqual([false, 'translate3d(50px, 60px, 0)', WARDROBE_ICONS.cap[1]]);
    expect([itemIn(bagPlace(hud.root, 0)).classList.contains('hud-item--lifted'), bagPlace(hud.root, 9).classList.contains('hud-place--over')]).toEqual([
      true,
      true,
    ]);
    point(document.body, 'pointerup', { clientX: 60, clientY: 70 });
    vi.restoreAllMocks();
    expect([ghost.classList.contains('hidden'), hud.root.querySelectorAll('.hud-item--lifted, .hud-place--over')]).toEqual([
      true,
      expect.objectContaining({ length: 0 }),
    ]);

    carry(itemIn(bagPlace(hud.root, 0)), bagPlace(hud.root, 1));
    carry(itemIn(bagPlace(hud.root, 1)), bagPlace(hud.root, 1));
    expect(named('onMoveItem')).toEqual([
      ['cap-1', 9],
      ['cap-1', 1],
    ]);
  });

  it('carries an item into a slot its base fits, lighting both bracelet slots for a bracelet, and wears it in the slot it was let go on', () => {
    const { hud, named } = makeHUD();
    hud.renderCharacter(carrying({ worn: [item('bracelet', 'bracelet-0')], bag: [item('bracelet'), item('cap')] }), FIGHTER, undefined, undefined);
    lift(itemIn(bagPlace(hud.root, 0)), slotPlace(hud.root, 'bracelet2'));
    expect([...hud.root.querySelectorAll('.hud-place--fits')].map((node) => node.getAttribute('data-slot'))).toEqual(['bracelet1', 'bracelet2']);
    point(document.body, 'pointerup', { clientX: 60, clientY: 70 });
    vi.restoreAllMocks();
    // One bracelet slot to the other.
    carry(itemIn(slotPlace(hud.root, 'bracelet1')), slotPlace(hud.root, 'bracelet2'));
    carry(itemIn(bagPlace(hud.root, 1)), slotPlace(hud.root, 'head'));
    expect(named('onEquip')).toEqual([
      ['bracelet-1', 'bracelet2'],
      ['bracelet-0', 'bracelet2'],
      ['cap-1', 'head'],
    ]);
  });

  it('refuses a slot the base does not fit: the ghost says where it goes, and the slot shakes with the reason', () => {
    const { hud, named } = makeHUD();
    hud.renderCharacter(carrying({ bag: [item('trousers')] }), FIGHTER, undefined, undefined);
    lift(itemIn(bagPlace(hud.root, 0)), slotPlace(hud.root, 'feet'));
    const ghost = hud.root.querySelector<HTMLElement>('.hud-ghost')!;
    expect([
      ghost.classList.contains('hud-ghost--refuse'),
      ghost.querySelector('.hud-ghost__caption--refuse')?.textContent,
      slotPlace(hud.root, 'feet').className,
    ]).toEqual([true, 'Legs only', 'hud-place hud-place--slot hud-place--empty hud-place--refuse']);
    point(document.body, 'pointerup', { clientX: 60, clientY: 70 });
    expect([named('onEquip'), refusal(hud.root), slotPlace(hud.root, 'feet').classList.contains('hud-place--shake')]).toEqual([
      [],
      'Fits only the Legs slot.',
      true,
    ]);
  });

  describe('a weapon in the off hand', () => {
    const TWINBLADE: ProgressionMessage = { ...FIGHTER, level: 10, spec: 'fighter-blades' };
    const fits = (root: HTMLElement) => [...root.querySelectorAll('.hud-place--fits')].map((node) => node.getAttribute('data-slot'));

    it('lights only the main hand for anyone but a Twinblade, and refuses the off hand saying who can hold it there', () => {
      const { hud, named } = makeHUD();
      hud.renderCharacter(carrying({ worn: [item('cudgel')], bag: [item('sword')] }), FIGHTER, undefined, undefined);
      lift(itemIn(bagPlace(hud.root, 0)), slotPlace(hud.root, 'offHand'));
      const ghost = hud.root.querySelector<HTMLElement>('.hud-ghost')!;
      expect([fits(hud.root), ghost.querySelector('.hud-ghost__caption--refuse')?.textContent]).toEqual([['mainHand'], 'Twinblades only']);
      point(document.body, 'pointerup', { clientX: 60, clientY: 70 });
      vi.restoreAllMocks();
      expect([named('onEquip'), refusal(hud.root)]).toEqual([[], 'Only Twinblades can hold a weapon in the off hand.']);
    });

    it("lights both hands for a Twinblade, and refuses a hand whose item cannot take the carried weapon's place", () => {
      const { hud, named } = makeHUD();
      hud.renderCharacter(carrying({ worn: [item('cudgel')], bag: [item('sword')] }), TWINBLADE, undefined, undefined);
      lift(itemIn(bagPlace(hud.root, 0)), slotPlace(hud.root, 'offHand'));
      expect(fits(hud.root)).toEqual(['mainHand', 'offHand']);
      point(document.body, 'pointerup', { clientX: 60, clientY: 70 });
      vi.restoreAllMocks();
      expect(named('onEquip')).toEqual([['sword-1', 'offHand']]);

      hud.renderCharacter(carrying({ worn: [item('cudgel'), item('shield')] }), TWINBLADE, undefined, undefined);
      lift(itemIn(slotPlace(hud.root, 'mainHand')), slotPlace(hud.root, 'offHand'));
      expect(fits(hud.root)).toEqual(['mainHand']);
      point(document.body, 'pointerup', { clientX: 60, clientY: 70 });
      vi.restoreAllMocks();
      expect([named('onEquip'), refusal(hud.root)]).toEqual([[['sword-1', 'offHand']], 'Fits only the Off hand slot.']);
    });
  });

  describe("another role's set piece", () => {
    const wimple: ItemInstance = { id: 'wimple-1', ...setPieceItem('cap', 3, 'healer', 1) };
    const HEALER_READER: ProgressionMessage = { ...NO_PROGRESSION_MESSAGE, level: 1, experience: 0, role: 'healer', talents: [] };
    /** Who alone can wear the set piece in a tip or a card, and whether it rules the reader out. */
    const restriction = (part: Element | null): [string | null, boolean] | undefined => {
      const fact = part?.querySelectorAll('.hud-tip__fact')[2];
      return fact === undefined ? undefined : [fact.textContent, fact.classList.contains('hud-tip__fact--refused')];
    };
    /** The set's title, the pieces worn, and each of its steps in a tip or a card, each with whether it is lit. */
    const setSays = (part: Element | null): [string | null, boolean][] =>
      [...(part?.querySelectorAll('.hud-tip__line') ?? [])]
        .filter((line) => /^The Votive Flame$|pieces worn|^\(\d\)/.test(line.textContent ?? ''))
        .map((line) => [line.textContent, !line.classList.contains('hud-tip__line--off')]);
    const tip = (root: HTMLElement) => root.querySelector('[role="tooltip"]');
    const card = (root: HTMLElement) => root.querySelector('.hud-item-card');

    it("says in red on its tip and card that only its line's role can wear it, and lists its set's steps unlit", () => {
      const { hud, button } = makeHUD();
      hud.renderCharacter(carrying({ bag: [wimple] }), FIGHTER, undefined, undefined);
      button('Character').click();
      hover(itemIn(bagPlace(hud.root, 0)));
      const unlit: [string, boolean][] = [
        ['The Votive Flame', true],
        ['0 of 6 pieces worn', true],
        ['(2) Renewal lasts 4 s longer.', false],
        ["(4) Deep Mend's channel is a third shorter.", false],
        ['(6) Radiance heals a third more.', false],
      ];
      expect([restriction(tip(hud.root)), setSays(tip(hud.root))]).toEqual([['Healers only', true], unlit]);
      itemIn(bagPlace(hud.root, 0)).click();
      expect([restriction(card(hud.root)), setSays(card(hud.root))]).toEqual([['Healers only', true], unlit]);
    });

    it('counts the pieces of its set a reader of its line wears, lighting each step they reach, and at most six', () => {
      const { hud, button } = makeHUD();
      hud.renderCharacter(carrying({ worn: setOf(3, 'healer'), bag: [wimple] }), HEALER_READER, undefined, undefined);
      button('Character').click();
      hover(itemIn(bagPlace(hud.root, 0)));
      expect([restriction(tip(hud.root)), setSays(tip(hud.root))]).toEqual([
        ['Healers only', false],
        [
          ['The Votive Flame', true],
          ['3 of 6 pieces worn · 1 more for (4)', true],
          ['(2) Renewal lasts 4 s longer.', true],
          ["(4) Deep Mend's channel is a third shorter.", false],
          ['(6) Radiance heals a third more.', false],
        ],
      ]);
      // The set follows the stat lines, and what Mercus pays and the equip hint close the tip.
      const said = [...(tip(hud.root)?.querySelectorAll('.hud-tip__line') ?? [])].map((line) => line.textContent ?? '');
      expect(said.slice(said.indexOf('(6) Radiance heals a third more.') + 1)).toEqual([
        expect.stringMatching(/^Sells for /),
        'Right-click or double-click to equip.',
        'Hold Shift to see who drops the set.',
      ]);

      hud.renderCharacter(carrying({ worn: setOf(9, 'healer'), bag: [wimple] }), HEALER_READER, undefined, undefined);
      itemIn(bagPlace(hud.root, 0)).click();
      expect(setSays(card(hud.root))).toEqual([
        ['The Votive Flame', true],
        ['6 of 6 pieces worn', true],
        ['(2) Renewal lasts 4 s longer.', true],
        ["(4) Deep Mend's channel is a third shorter.", true],
        ['(6) Radiance heals a third more.', true],
      ]);
    });

    it("counts no piece above the reader's level toward its set, nor toward which set counts", () => {
      const { hud, button } = makeHUD();
      button('Character').click();
      const shown = (worn: ItemInstance[]) => {
        hud.renderCharacter(carrying({ worn, bag: [wimple] }), HEALER_READER, undefined, undefined);
        hover(itemIn(bagPlace(hud.root, 0)));
        hud.tick(clock, NO_CLOCK);
        return setSays(tip(hud.root)).slice(1, 3);
      };
      expect(shown(setOf(3, 'healer').map((piece) => ({ ...piece, requiredLevel: 13 })))).toEqual([
        ['0 of 6 pieces worn · 2 more for (2)', true],
        ['(2) Renewal lasts 4 s longer.', false],
      ]);
      // Three spring pieces above the level would outnumber the two of this set worn and make spring's the set that counts.
      expect(shown(setOf(5, 'healer').map((piece, index) => (index < 2 ? piece : { ...piece, tier: 1, requiredLevel: 13 })))).toEqual([
        ['2 of 6 pieces worn · 2 more for (4)', true],
        ['(2) Renewal lasts 4 s longer.', true],
      ]);
    });

    it('grays out Equip on its card, saying who can wear it, keeps Drop, and leaves the equip hint off its tip', () => {
      const { hud, $, button, named } = makeHUD();
      hud.renderCharacter(carrying({ bag: [wimple] }), FIGHTER, undefined, undefined);
      button('Character').click();
      hover(itemIn(bagPlace(hud.root, 0)));
      expect(tipSays(hud.root)).not.toContain('Right-click or double-click to equip.');
      itemIn(bagPlace(hud.root, 0)).click();
      expect(restriction(card(hud.root))).toEqual(['Healers only', true]);
      expect(cardSays(hud.root)?.slice(-4)).toEqual(['Only Healers can wear this.', 'Who drops it', 'Drop', 'Equip']);
      expect([...hud.root.querySelectorAll<HTMLButtonElement>('.hud-item-card button')].map((node) => [node.textContent, node.disabled])).toEqual([
        ['Who drops it', false],
        ['Drop', false],
        ['Equip', true],
      ]);
      $<HTMLButtonElement>('.hud-item-card button:last-child').click();
      expect(named('onEquip')).toEqual([]);
    });

    it('refuses it to a double click, a drag onto a slot, and a worn piece dragged onto its place, saying who can wear it, but moves it within the bag', () => {
      const { hud, named } = makeHUD();
      hud.renderCharacter(carrying({ worn: [item('cap')], bag: [wimple] }), FIGHTER, undefined, undefined);
      doubleClick(itemIn(bagPlace(hud.root, 0)));
      expect([named('onEquip'), refusal(hud.root), bagPlace(hud.root, 0).classList.contains('hud-place--shake')]).toEqual([
        [],
        'Only Healers can wear this.',
        true,
      ]);

      lift(itemIn(bagPlace(hud.root, 0)), slotPlace(hud.root, 'head'));
      const ghost = hud.root.querySelector<HTMLElement>('.hud-ghost')!;
      expect([hud.root.querySelectorAll('.hud-place--fits').length, ghost.querySelector('.hud-ghost__caption--refuse')?.textContent]).toEqual([
        0,
        'Healers only',
      ]);
      point(document.body, 'pointerup', { clientX: 60, clientY: 70 });
      vi.restoreAllMocks();
      expect([named('onEquip'), refusal(hud.root)]).toEqual([[], 'Only Healers can wear this.']);

      carry(itemIn(slotPlace(hud.root, 'head')), bagPlace(hud.root, 0));
      expect([named('onMoveItem'), refusal(hud.root), bagPlace(hud.root, 0).classList.contains('hud-place--shake')]).toEqual([
        [],
        'Only Healers can wear this.',
        true,
      ]);

      carry(itemIn(bagPlace(hud.root, 0)), bagPlace(hud.root, 9));
      expect(named('onMoveItem')).toEqual([['wimple-1', 9]]);
    });
  });

  describe('an item to use up', () => {
    it('says what it does and names no slot in its tip, lights with a double click and from its card, and is not worn', () => {
      const { hud, button, named } = makeHUD();
      hud.renderCharacter(carrying({ worn: [item('sword')], bag: [item('fireworks')] }), FIGHTER, undefined, { underSky: true });
      button('Character').click();
      hover(itemIn(bagPlace(hud.root, 0)));
      expect(tipSays(hud.root)).toEqual([
        'Fireworks',
        'To use up',
        'Goes up where you stand. Everyone near sees and hears it.',
        'Sells for 12c',
        'Right-click or double-click to light one.',
      ]);
      itemIn(bagPlace(hud.root, 0)).click();
      expect(cardSays(hud.root)?.slice(-3)).toEqual(['Sells for 12c', 'Drop', 'Light one']);
      hud.root.querySelector<HTMLButtonElement>('.hud-item-card button:last-child')!.click();
      doubleClick(itemIn(bagPlace(hud.root, 0)));
      expect([named('onUseItem'), named('onEquip')]).toEqual([[['fireworks-1'], ['fireworks-1']], []]);
      carry(itemIn(bagPlace(hud.root, 0)), slotPlace(hud.root, 'mainHand'));
      expect([named('onEquip'), refusal(hud.root)]).toEqual([[], "You can't wear this."]);
    });
  });

  it('lights no firework with a roof over the player, and says so in its tip and beside it', () => {
    const { hud, button, named } = makeHUD();
    hud.renderCharacter(carrying({ bag: [item('fireworks')] }), FIGHTER, undefined, { underSky: false });
    button('Character').click();
    const firework = itemIn(bagPlace(hud.root, 0));
    hover(firework);
    expect(tipSays(hud.root)?.at(-1)).toBe('Only under the open sky.');
    doubleClick(firework);
    expect([named('onUseItem'), refusal(hud.root)]).toEqual([[], 'Only under the open sky.']);
  });

  it.each<[string, CharacterSituation, keyof HUDCallbacks]>([
    ['sells it at a trader', { carrier: 'shop' }, 'onSell'],
    ['puts it in at the chest', { carrier: 'chest', chest: { shelves: 1, items: [] } }, 'onPutInChest'],
    ['lights one with neither', { underSky: true }, 'onUseItem'],
  ])('does one thing on a double click or a right click on a stack: %s', (_what, situation, callback) => {
    const { hud, calls } = makeHUD();
    hud.renderCharacter(carrying({ bag: [{ ...item('fireworks'), count: 5 }] }), FIGHTER, undefined, situation);
    const stack = itemIn(bagPlace(hud.root, 0));
    expect([stack.querySelector('.hud-item-count')?.textContent, stack.getAttribute('aria-label')]).toEqual(['5', 'Fireworks ×5']);
    doubleClick(stack);
    point(stack, 'pointerdown', { button: 2 });
    stack.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(calls).toEqual([
      [callback, 'fireworks-1'],
      [callback, 'fireworks-1'],
    ]);
  });

  describe("an item above the reader's level", () => {
    const helm: ItemInstance = { ...item('cap', 'helm-1'), requiredLevel: 13 };
    const atLevel = (level: number): ProgressionMessage => ({ ...FIGHTER, level });
    /** The level the item requires in a tip or a card, and whether it rules the reader out, or `undefined` where it says none. */
    const required = (part: Element | null): [string | null, boolean] | undefined => {
      const fact = [...(part?.querySelectorAll('.hud-tip__fact') ?? [])].find((node) => node.textContent?.startsWith('Requires level'));
      return fact === undefined ? undefined : [fact.textContent, fact.classList.contains('hud-tip__fact--refused')];
    };
    const tip = (root: HTMLElement) => root.querySelector('[role="tooltip"]');
    const warnings = (root: HTMLElement) => [...(tip(root)?.querySelectorAll('.hud-tip__warning') ?? [])].map((node) => node.textContent);

    it('says the level it requires after its rarity and slot, in red while the reader is below it and plain from it, and none at the first level', () => {
      const { hud, button } = makeHUD();
      hud.renderCharacter(carrying({ bag: [helm, item('boots')] }), atLevel(12), undefined, undefined);
      button('Character').click();
      hover(itemIn(bagPlace(hud.root, 0)));
      expect(tipSays(hud.root)?.slice(0, 4)).toEqual([expect.any(String), 'Common', 'Head', 'Requires level 13']);
      expect(required(tip(hud.root))).toEqual(['Requires level 13', true]);
      hud.renderCharacter(carrying({ bag: [helm, item('boots')] }), atLevel(13), undefined, undefined);
      hud.tick(clock, NO_CLOCK);
      expect(required(tip(hud.root))).toEqual(['Requires level 13', false]);
      hover(itemIn(bagPlace(hud.root, 1)));
      expect(required(tip(hud.root))).toBeUndefined();
    });

    it('grays out Equip on its card and refuses it to a double click and a drag onto its slot, saying the level it needs', () => {
      const { hud, named } = makeHUD();
      hud.renderCharacter(carrying({ bag: [helm] }), atLevel(12), undefined, undefined);
      itemIn(bagPlace(hud.root, 0)).click();
      expect(cardSays(hud.root)?.slice(-4)).toEqual(['You need level 13 to wear this.', 'Compare', 'Drop', 'Equip']);
      expect(hud.root.querySelector<HTMLButtonElement>('.hud-item-card button:last-child')?.disabled).toBe(true);

      doubleClick(itemIn(bagPlace(hud.root, 0)));
      expect([named('onEquip'), refusal(hud.root)]).toEqual([[], 'You need level 13 to wear this.']);
      lift(itemIn(bagPlace(hud.root, 0)), slotPlace(hud.root, 'head'));
      expect(hud.root.querySelector('.hud-ghost .hud-ghost__caption--refuse')?.textContent).toBe('Requires level 13');
      point(document.body, 'pointerup', { clientX: 60, clientY: 70 });
      vi.restoreAllMocks();
      expect(named('onEquip')).toEqual([]);

      hud.renderCharacter(carrying({ bag: [helm] }), atLevel(13), undefined, undefined);
      doubleClick(itemIn(bagPlace(hud.root, 0)));
      expect(named('onEquip')).toEqual([['helm-1']]);
    });

    it('edges one worn in red until the reader reaches its level, its name saying it adds nothing yet, and never one in the bag', () => {
      const { hud, button } = makeHUD();
      button('Character').click();
      const shown = (place: HTMLElement): [boolean, string | null] => {
        const node = itemIn(place);
        return [node.classList.contains('hud-item--idle'), node.getAttribute('aria-label')];
      };
      const carried = carrying({ worn: [helm], bag: [{ ...helm, id: 'helm-2' }] });
      hud.renderCharacter(carried, atLevel(12), undefined, undefined);
      const [, bagged] = shown(bagPlace(hud.root, 0));
      expect(shown(slotPlace(hud.root, 'head'))).toEqual([true, `Head: ${bagged}. Adds nothing until you reach level 13.`]);
      expect(shown(bagPlace(hud.root, 0))).toEqual([false, bagged]);

      hud.renderCharacter(carried, atLevel(13), undefined, undefined);
      expect(shown(slotPlace(hud.root, 'head'))).toEqual([false, `Head: ${bagged}`]);
    });

    it('says in red first on the tip of one worn that it adds nothing until the reader reaches its level', () => {
      const { hud, button } = makeHUD();
      hud.renderCharacter(carrying({ worn: [helm] }), atLevel(12), undefined, undefined);
      button('Character').click();
      hover(itemIn(slotPlace(hud.root, 'head')));
      expect(warnings(hud.root)).toEqual(['Adds nothing until you reach level 13.']);
      expect(tipSays(hud.root)?.[4]).toBe('Adds nothing until you reach level 13.');
      hud.renderCharacter(carrying({ worn: [helm] }), atLevel(13), undefined, undefined);
      hud.tick(clock, NO_CLOCK);
      expect(warnings(hud.root)).toEqual([]);
    });
  });

  describe('an item that compares', () => {
    const HEALER_READER: ProgressionMessage = { ...NO_PROGRESSION_MESSAGE, level: 1, experience: 0, role: 'healer', talents: [] };
    /** The tip that stands beside the item's, or `undefined` while none shows. */
    const besideSays = (root: HTMLElement): (string | null)[] | undefined => {
      const beside = root.querySelector('.hud-tip--beside');
      if (beside === null || beside.classList.contains('hidden')) return undefined;
      return [...beside.querySelectorAll('.hud-tip__worn, .hud-tip__title')].map((node) => node.textContent);
    };
    /** Each difference the tip shows, with whether it is a gain. */
    const differences = (root: HTMLElement): [string | null, boolean][] =>
      [...root.querySelectorAll('[role="tooltip"] .hud-tip__diff')].map((line) => [line.textContent, line.classList.contains('hud-tip__diff--up')]);
    const capOf = (id: string, guard: number): ItemInstance => ({ ...item('cap', id), rarity: 'uncommon', affixes: [{ affixId: 'guard', value: guard }] });
    /** What a tip or a card says, its soft hyphens left out. */
    const plain = (lines: (string | null)[] | undefined) => lines?.map((line) => line?.replaceAll('\u00AD', ''));

    it('compares a bag piece on a mouse with what its slot holds, whose tip stands beside it, gains in green and losses in red', () => {
      const { hud, button } = makeHUD();
      hud.renderCharacter(carrying({ worn: [capOf('cap-worn', 3), item('cudgel')], bag: [item('cap'), item('sword')] }), FIGHTER, undefined, undefined);
      button('Character').click();
      hover(itemIn(bagPlace(hud.root, 0)));
      expect(tipSays(hud.root)).toContain('Instead of your Courier Straw Hat of the Bulwark');
      expect(differences(hud.root)).toEqual([['\u22123 Guard', false]]);
      expect(besideSays(hud.root)).toEqual(['Worn · Head', 'Courier Straw Hat of the Bulwark']);
      hover(itemIn(bagPlace(hud.root, 1)));
      expect(differences(hud.root)).toEqual([
        ['+2.9 Damage a second', true],
        ['You stumble only after more than 20 swings in a row.', false],
      ]);
      // A worn piece compares with nothing.
      hover(itemIn(slotPlace(hud.root, 'head')));
      expect([tipSays(hud.root)?.some((line) => line?.startsWith('Instead of')), besideSays(hud.root)]).toEqual([false, undefined]);
    });

    it("compares with a worn piece above the reader's level as with one that adds nothing", () => {
      const { hud, button } = makeHUD();
      const above: ItemInstance = { ...capOf('cap-worn', 3), requiredLevel: 13 };
      hud.renderCharacter(carrying({ worn: [above, item('cudgel')], bag: [item('cap')] }), { ...FIGHTER, level: 12 }, undefined, undefined);
      button('Character').click();
      hover(itemIn(bagPlace(hud.root, 0)));
      // The worn helm counts for nothing yet, so the bag cap's own Spirit Recovery is all gain and its Guard no loss.
      expect(differences(hud.root)).toEqual([['+5% Spirit Recovery', true]]);
    });

    /** What the tip compares: each caption and the differences under it, up to what Mercus pays. */
    const comparison = (root: HTMLElement): (string | undefined)[] => {
      const said = plain(tipSays(root)) ?? [];
      return said.slice(
        said.findIndex((line) => /^(Instead of|Nothing worn)/.test(line ?? '')),
        said.findIndex((line) => line?.startsWith('Sells for')),
      );
    };
    /** Each worn piece's tip standing beside the item's: its caption and its title. */
    const besidesSay = (root: HTMLElement): (string | undefined)[][] =>
      [...root.querySelectorAll('.hud-tip--beside:not(.hidden)')].map((beside) =>
        plain([...beside.querySelectorAll('.hud-tip__worn, .hud-tip__title')].map((node) => node.textContent))!,
      );

    it('compares a bracelet with the free bracelet slot, and with both bracelets while both are worn, their tips beside', () => {
      const { hud, button } = makeHUD();
      const mighty: ItemInstance = { ...item('bracelet', 'worn-1'), rarity: 'uncommon', affixes: [{ affixId: 'damage', value: 2 }] };
      hud.renderCharacter(carrying({ worn: [mighty], bag: [item('bracelet')] }), FIGHTER, undefined, undefined);
      button('Character').click();
      hover(itemIn(bagPlace(hud.root, 0)));
      expect([comparison(hud.root), besidesSay(hud.root)]).toEqual([['Nothing worn · Bracelet 2', '+1 Damage a second'], []]);

      hud.renderCharacter(carrying({ worn: [mighty, item('bracelet', 'worn-2')], bag: [item('bracelet')] }), FIGHTER, undefined, undefined);
      hud.tick(clock, NO_CLOCK);
      expect(comparison(hud.root)).toEqual([
        'Instead of your Dispatch Wristband of Might on Bracelet 1',
        '\u22122 Damage',
        'Instead of your Dispatch Wristband on Bracelet 2',
        'No change.',
      ]);
      expect(besidesSay(hud.root)).toEqual([
        ['Worn · Bracelet 1', 'Dispatch Wristband of Might'],
        ['Worn · Bracelet 2', 'Dispatch Wristband'],
      ]);
    });

    it("compares a Twinblade's weapon with both hands while both hold one, the off hand by its own swing there, and anyone else's with the main hand", () => {
      const { hud, button } = makeHUD();
      const TWINBLADE: ProgressionMessage = { ...FIGHTER, level: 10, spec: 'fighter-blades' };
      const poised: ItemInstance = { ...item('mace'), rarity: 'uncommon', affixes: [{ affixId: 'balance', value: 5 }] };
      hud.renderCharacter(
        carrying({ worn: [item('sword', 'sword-worn'), item('cudgel')], bag: [poised], spec: 'fighter-blades' }),
        TWINBLADE,
        undefined,
        undefined,
      );
      button('Character').click();
      hover(itemIn(bagPlace(hud.root, 0)));
      // In the off hand a weapon does 35% of what it does a second in the main hand, at the main hand's speed, and the mace's Balance line counts as it does in the main hand.
      expect(comparison(hud.root)).toEqual([
        'Instead of your Short Sword in your main hand',
        '+4.3 Damage a second',
        'A swing every 1.3 s instead of 1.1 s',
        '6 fewer swings before you stumble',
        '+5 Balance',
        'Instead of your Cudgel in your off hand',
        '+2.5 Damage a second',
        '7 fewer swings before you stumble',
        '+5 Balance',
      ]);
      expect(besidesSay(hud.root)).toEqual([
        ['Worn · Main hand', 'Short Sword'],
        ['Worn · Off hand', 'Cudgel'],
      ]);

      hud.renderCharacter(carrying({ worn: [item('cudgel')], bag: [item('sword')], spec: 'fighter-blades' }), TWINBLADE, undefined, undefined);
      hover(itemIn(bagPlace(hud.root, 0)));
      expect([comparison(hud.root), besidesSay(hud.root)]).toEqual([
        ['Nothing worn · Off hand', '+3.8 Damage a second', 'You stumble after about 15 swings in a row.'],
        [],
      ]);

      hud.renderCharacter(carrying({ worn: [item('sword', 'sword-worn'), item('shield')], bag: [poised] }), FIGHTER, undefined, undefined);
      hover(itemIn(bagPlace(hud.root, 0)));
      expect([comparison(hud.root), besidesSay(hud.root)]).toEqual([
        [
          'Instead of your Short Sword',
          '+4.3 Damage a second',
          'A swing every 1.3 s instead of 1.1 s',
          'You stumble after about 8 swings in a row.',
          '+5 Balance',
        ],
        [['Worn · Main hand', 'Short Sword']],
      ]);
    });

    it("says what a Twinblade's off-hand weapon does there, and counts its Balance line, which a piece in its place gives up", () => {
      const { hud, button } = makeHUD();
      const TWINBLADE: ProgressionMessage = { ...FIGHTER, level: 10, spec: 'fighter-blades' };
      const poised: ItemInstance = { ...item('dagger', 'dagger-worn'), rarity: 'uncommon', affixes: [{ affixId: 'balance', value: 8 }] };
      hud.renderCharacter(
        carrying({ worn: [item('sword', 'sword-worn'), poised], bag: [item('dagger')], spec: 'fighter-blades' }),
        TWINBLADE,
        undefined,
        undefined,
      );
      button('Character').click();
      hover(itemIn(slotPlace(hud.root, 'offHand')));
      // The Magic dagger's 6.6 a swing over its 0.8 s, at 35% and at the sword's 1.1 s.
      expect(plain(tipSays(hud.root))).toEqual([
        'Dagger of Poise',
        'Magic',
        'Off hand',
        '2.9 damage a second',
        'A swing every 1.1 s',
        '3 damage a swing',
        'You stumble only after more than 20 swings in a row.',
        '+8 Balance',
        'Sells for 50c',
        'Right-click or double-click to unequip.',
      ]);
      hover(itemIn(bagPlace(hud.root, 0)));
      // A common dagger in its place does a tenth less than the Magic one, and gives up its Balance.
      expect(comparison(hud.root).slice(4)).toEqual(['Instead of your Dagger of Poise in your off hand', '\u22120.3 Damage a second', '\u22128 Balance']);
    });

    it('stands the second worn tip beside the first, away from the item, and under it where there is no room there', () => {
      const { hud, button } = makeHUD();
      hud.renderCharacter(carrying({ worn: [item('bracelet', 'worn-1'), item('bracelet', 'worn-2')], bag: [item('bracelet')] }), FIGHTER, undefined, undefined);
      button('Character').click();
      const bounds = { width: 1600 };
      const tips = () => [hud.root.querySelector('[role="tooltip"]')!, ...hud.root.querySelectorAll('.hud-tip--beside')];
      // Each tip is 200 px wide and 300 px tall where it stands, the window at the right and the item near its top.
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        if (this === hud.root) return new DOMRect(0, 0, bounds.width, 1000);
        if (this.matches('.hud-window--character')) return new DOMRect(bounds.width - 420, 100, 400, 560);
        if (this === itemIn(bagPlace(hud.root, 0))) return new DOMRect(bounds.width - 400, 300, 40, 40);
        if (this.matches('.hud-tip')) {
          const node = this as HTMLElement;
          return new DOMRect(parseFloat(node.style.left), parseFloat(node.style.top), 200, 300);
        }
        return new DOMRect(0, 0, 0, 0);
      });
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
        return this.matches('.hud-tip') ? 200 : 0;
      });
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return this.matches('.hud-tip') ? 300 : 0;
      });
      onTestFinished(() => void vi.restoreAllMocks());
      const placed = () => tips().map((tip) => [(tip as HTMLElement).style.left, (tip as HTMLElement).style.top]);

      hover(itemIn(bagPlace(hud.root, 0)));
      // The item's tip left of the window, the first worn tip left of it, and the second left of that.
      expect(placed()).toEqual([
        ['972px', '300px'],
        ['764px', '300px'],
        ['556px', '300px'],
      ]);

      bounds.width = 1000;
      window.dispatchEvent(new Event('resize'));
      hover(itemIn(bagPlace(hud.root, 0)));
      // No room left of the first, so the second stands under it rather than over the item's tip.
      expect(placed()).toEqual([
        ['372px', '300px'],
        ['164px', '300px'],
        ['164px', '608px'],
      ]);
    });

    it("compares no piece of another role's set", () => {
      const { hud, button } = makeHUD();
      hud.renderCharacter(
        carrying({ worn: [item('cap', 'cap-worn')], bag: [{ id: 'wimple-1', ...setPieceItem('cap', 3, 'healer', 1) }] }),
        FIGHTER,
        undefined,
        undefined,
      );
      button('Character').click();
      hover(itemIn(bagPlace(hud.root, 0)));
      expect([tipSays(hud.root)?.some((line) => line?.startsWith('Instead of')), besideSays(hud.root)]).toEqual([false, undefined]);
    });

    it('is never narrower than a line that cannot wrap, though nothing sticks out of its padding', () => {
      const { hud, button } = makeHUD();
      hud.renderCharacter(carrying({ bag: [{ id: 'garland-1', ...setPieceItem('cap', 1, 'healer', 1) }] }), HEALER_READER, undefined, undefined);
      button('Character').click();
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
        return this.style.width === 'min-content' ? 120 : parseFloat(this.style.width) || 120;
      });
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(20);
      onTestFinished(() => void vi.restoreAllMocks());
      hover(itemIn(bagPlace(hud.root, 0)));
      expect(parseFloat(hud.root.querySelector<HTMLElement>('[role="tooltip"]')!.style.width)).toBeGreaterThanOrEqual(120);
    });

    it('is no wider than its wrapped text needs, and as wide without Shift as with it', () => {
      const { hud, button } = makeHUD();
      const shift = (type: 'keydown' | 'keyup') => window.dispatchEvent(new KeyboardEvent(type, { key: 'Shift' }));
      hud.renderCharacter(carrying({ bag: [{ id: 'garland-1', ...setPieceItem('cap', 1, 'healer', 1) }] }), HEALER_READER, undefined, undefined);
      button('Character').click();
      // A text that wraps at the widest a tip may be, and takes a line more in less than its longest line needs.
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
        return this.style.width === 'min-content' ? 60 : parseFloat(this.style.width) || 280;
      });
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return this.offsetWidth < (this.querySelector('.hud-tip__source') === null ? 150 : 190) ? 60 : 40;
      });
      onTestFinished(() => {
        vi.restoreAllMocks();
        shift('keyup');
      });
      hover(itemIn(bagPlace(hud.root, 0)));
      const tip = hud.root.querySelector<HTMLElement>('[role="tooltip"]')!;
      expect(tip.style.width).toBe('190px');
      shift('keydown');
      expect(tip.style.width).toBe('190px');
    });

    it('shows while Shift is held who drops each piece of its set, those held struck through, without moving the top of the tip', () => {
      const { hud, button } = makeHUD();
      const sources = () =>
        [...hud.root.querySelectorAll('[role="tooltip"] .hud-tip__source')].map((source) => [
          source.querySelector('.hud-tip__source-name')?.textContent,
          source.querySelector('.hud-tip__source-have')?.textContent,
          [...source.querySelectorAll('.hud-tip__slot')].map((slot) => [
            slot.textContent?.replaceAll('\u00AD', ''),
            slot.classList.contains('hud-tip__slot--held'),
          ]),
        ]);
      const shift = (type: 'keydown' | 'keyup') => window.dispatchEvent(new KeyboardEvent(type, { key: 'Shift' }));
      const spring = [
        { id: 'garland-1', ...setPieceItem('cap', 1, 'healer', 1) },
        { id: 'band-1', ...setPieceItem('bracelet', 1, 'healer', 1) },
      ];
      hud.renderCharacter(carrying({ worn: [spring[1]!], bag: [spring[0]!] }), HEALER_READER, undefined, undefined);
      button('Character').click();
      // The window's place on the screen, the item's near the foot of it, and each tip's height by its lines.
      const rects = new Map<Element, DOMRect>([
        [hud.root, new DOMRect(0, 0, 1200, 800)],
        [hud.root.querySelector('.hud-window--character')!, new DOMRect(700, 200, 400, 560)],
        [itemIn(bagPlace(hud.root, 0)), new DOMRect(720, 700, 40, 40)],
      ]);
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        return rects.get(this) ?? new DOMRect(0, 0, 0, 0);
      });
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return this.matches('[role="tooltip"]') ? this.children.length * 30 : 0;
      });
      onTestFinished(() => {
        vi.restoreAllMocks();
        shift('keyup');
      });
      hover(itemIn(bagPlace(hud.root, 0)));
      const tip = hud.root.querySelector<HTMLElement>('[role="tooltip"]')!;
      const top = tip.style.top;
      expect(tipSays(hud.root)?.at(-1)).toBe('Hold Shift to see who drops the set.');
      expect(sources()).toEqual([]);
      shift('keydown');
      expect(sources()).toEqual([
        [
          'Hive Queen',
          'You have 2 of 5',
          [
            ['Head', true],
            ['Shoulders', false],
            ['Hands', false],
            ['Bracelet 1', true],
            ['Bracelet 2', false],
          ],
        ],
        [
          'Ver',
          'You have 0 of 4',
          [
            ['Chest', false],
            ['Legs', false],
            ['Feet', false],
            ['Neck', false],
          ],
        ],
      ]);
      expect(tipSays(hud.root)).toContain('The quests The Queen in the Comb and Soothing Ver each give its neck piece or a bracelet.');
      expect(tipSays(hud.root)).not.toContain('Hold Shift to see who drops the set.');
      expect(tip.style.top).toBe(top);
      shift('keyup');
      expect(sources()).toEqual([]);
      expect(tip.style.top).toBe(top);

      // The Necromancer drops all nine of his set, and one quest gives its neck piece or a bracelet. A worn piece's own tip shows them too.
      hud.renderCharacter(carrying({ worn: setOf(1, 'healer') }), HEALER_READER, undefined, undefined);
      hover(itemIn(slotPlace(hud.root, 'head')));
      shift('keydown');
      expect(sources().map(([name, have, slots]) => [name, have, (slots as [string, boolean][]).length])).toEqual([['Necromancer', 'You have 1 of 9', 9]]);
      expect(tipSays(hud.root)).toContain('The quest Into the Crypt gives its neck piece or a bracelet.');
    });

    it("adds and takes away the comparison and who drops a set's pieces with the buttons of a finger's card", () => {
      const { hud } = makeHUD(true);
      hud.renderCharacter(
        carrying({ worn: [setOf(1, 'healer')[0]!], bag: [{ id: 'wimple-2', ...setPieceItem('cap', 3, 'healer', 1) }] }),
        HEALER_READER,
        undefined,
        undefined,
      );
      pointerPress(itemIn(bagPlace(hud.root, 0)), 'touch');
      const pressed = (label: string) => [...hud.root.querySelectorAll<HTMLButtonElement>('.hud-item-card button')].find((node) => node.textContent === label)!;
      expect([pressed('Compare').getAttribute('aria-pressed'), pressed('Who drops it').getAttribute('aria-pressed')]).toEqual(['false', 'false']);
      expect(cardSays(hud.root)).not.toContain('Instead of your Linen Wimple');
      pointerPress(pressed('Compare'), 'touch');
      expect(cardSays(hud.root)).toContain('Instead of your Linen Wimple');
      expect(cardSays(hud.root)).toContain('No change.');
      // As the page lays it out, the part added lies under the lines a short window shows.
      const offsetTop = vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
        return this.textContent === 'Who drops its pieces' ? 310 : 10;
      });
      onTestFinished(() => offsetTop.mockRestore());
      pointerPress(pressed('Who drops it'), 'touch');
      expect(hud.root.querySelector('.hud-item-card__lines')!.scrollTop).toBe(300);
      expect(cardSays(hud.root)).toContain('Who drops its pieces');
      expect(pressed('Who drops it').getAttribute('aria-pressed')).toBe('true');
      pointerPress(pressed('Compare'), 'touch');
      expect(cardSays(hud.root)).not.toContain('Instead of your Linen Wimple');
      expect(cardSays(hud.root)).toContain('Who drops its pieces');
    });
  });

  it('puts a worn item away at the place it is let go on, and refuses a full bag where the item there does not fit its slot', () => {
    const { hud, named } = makeHUD();
    hud.renderCharacter(carrying({ worn: [item('cap')], bag: [item('boots')] }), FIGHTER, undefined, undefined);
    carry(itemIn(slotPlace(hud.root, 'head')), bagPlace(hud.root, 4));
    expect(named('onMoveItem')).toEqual([['cap-1', 4]]);

    const bag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item(index === 3 ? 'cap' : 'boots', `piece-${index}`));
    hud.renderCharacter(carrying({ worn: [item('cap')], bag }), FIGHTER, undefined, undefined);
    carry(itemIn(slotPlace(hud.root, 'head')), bagPlace(hud.root, 5));
    expect([named('onMoveItem'), refusal(hud.root)]).toEqual([[['cap-1', 4]], 'Your bag is full.']);
    carry(itemIn(slotPlace(hud.root, 'head')), bagPlace(hud.root, 3));
    expect(named('onMoveItem')).toEqual([
      ['cap-1', 4],
      ['cap-1', 3],
    ]);
  });

  describe('with the chest open', () => {
    const cap = item('cap');
    /** A HUD holding the chest's panel, and what shows it and the bag anew. */
    function atChest(coarse = false) {
      const made = makeHUD(coarse);
      const shelves = new ChestShelves({ onBuyShelf: () => undefined, onOpenBag: () => undefined }, coarse, () => undefined);
      const panel = document.createElement('section');
      panel.append(shelves.tabs, shelves.root);
      made.hud.standCarrierPanel(panel);
      const show = (inventory: Inventory, chest: Chest): void => {
        const reader = { ...FIGHTER, role: 'fighter' as const, spec: undefined, people: undefined, equipped: inventory.equipped, owned: [] };
        shelves.render({ chest, inventory, tradeLocked: false, beside: !coarse, reader });
        made.hud.renderCharacter(inventory, FIGHTER, undefined, { carrier: 'chest', chest });
      };
      const place = (number: number) => panel.querySelector<HTMLElement>(`[data-chest="${number}"]`)!;
      return { ...made, panel, show, place };
    }
    const fullBag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item('boots', `piece-${index}`));

    it('stands the tip of what is worn beside the tip of an item in the chest', () => {
      const { hud, show, place } = atChest();
      show(carrying({ worn: [{ ...item('cap', 'cap-worn'), rarity: 'uncommon', affixes: [{ affixId: 'guard', value: 3 }] }] }), chestWith(1, [0, 2, cap]));
      hover(itemIn(place(2)));
      const beside = hud.root.querySelector('.hud-tip--beside:not(.hidden)');
      expect([...beside!.querySelectorAll('.hud-tip__worn, .hud-tip__title')].map((node) => node.textContent)).toEqual([
        'Worn · Head',
        'Courier Straw Hat of the Bulwark',
      ]);
    });

    it('says on an item in the chest how to take it out, and with a full bag why it cannot be now', () => {
      const { hud, show, place } = atChest();
      const says = (): string => {
        hover(itemIn(place(2)));
        hud.tick(1000, NO_CLOCK);
        return hud.root.querySelector('.hud-tip:not(.hidden, .hud-tip--beside)')!.textContent;
      };
      show(carrying(), chestWith(1, [0, 2, cap]));
      expect(says()).toContain('Right-click or double-click to take it out.');
      expect(says()).not.toContain('Your bag is full.');
      show(carrying({ bag: fullBag }), chestWith(1, [0, 2, cap]));
      expect(says()).toContain('Your bag is full.');
    });

    it('carries an item between the bag and the chest, and within the chest with a full bag too', () => {
      const { hud, named, show, place } = atChest();
      show(carrying({ bag: [item('sword')] }), chestWith(1, [0, 2, cap]));
      carry(itemIn(bagPlace(hud.root, 0)), place(6));
      carry(itemIn(place(2)), bagPlace(hud.root, 4));
      expect([named('onPutInChest'), named('onTakeFromChest')]).toEqual([[['sword-1', { shelf: 0, place: 6 }]], [['cap-1', 4]]]);
      show(carrying({ bag: fullBag }), chestWith(1, [0, 2, cap], [0, 3, item('amulet')]));
      carry(itemIn(place(2)), place(3));
      expect(named('onPutInChest').at(-1)).toEqual(['cap-1', { shelf: 0, place: 3 }]);
      expect([named('onMoveItem'), named('onEquip')]).toEqual([[], []]);
    });

    it.each<[string, Inventory, Chest, (root: HTMLElement, place: (number: number) => HTMLElement) => [HTMLElement, HTMLElement], string]>([
      ['taking into a full bag', carrying({ bag: fullBag }), chestWith(1, [0, 0, cap]), (root, place) => [place(0), bagPlace(root, 2)], 'Your bag is full.'],
      ['wearing from the chest', carrying(), chestWith(1, [0, 0, cap]), (root, place) => [place(0), slotPlace(root, 'head')], 'Put it in your bag first.'],
      ['putting in what is worn', carrying({ worn: [cap] }), chestWith(1), (root, place) => [slotPlace(root, 'head'), place(0)], 'Take it off first.'],
      [
        'putting in the Moonstone',
        carrying({ bag: [item('moonstone')] }),
        chestWith(1),
        (root, place) => [bagPlace(root, 0), place(0)],
        'This stays with you.',
      ],
      [
        'putting into a full chest',
        carrying({ bag: [cap] }),
        chestWith(1, ...fullBag.map((held, index): [number, number, ItemInstance] => [0, index, held])),
        (root, place) => [bagPlace(root, 0), place(0)],
        'Your chest is full.',
      ],
    ])('refuses %s, and says why', (_what, inventory, chest, ends, says) => {
      const { hud, named, show, place } = atChest();
      show(inventory, chest);
      const [from, onto] = ends(hud.root, place);
      carry(itemIn(from), onto);
      expect([refusal(hud.root), named('onPutInChest'), named('onTakeFromChest'), named('onEquip')]).toEqual([says, [], [], []]);
    });

    it('takes an item out on a double click, and refuses it where the bag has no room', () => {
      const { hud, named, show, place } = atChest();
      show(carrying(), chestWith(1, [0, 0, cap]));
      doubleClick(itemIn(place(0)));
      expect(named('onTakeFromChest')).toEqual([['cap-1']]);
      show(carrying({ bag: fullBag }), chestWith(1, [0, 0, cap]));
      doubleClick(itemIn(place(0)));
      expect([named('onTakeFromChest'), refusal(hud.root)]).toEqual([[['cap-1']], 'Your bag is full.']);
    });

    it("takes an item out from the card a finger's tap opens, grayed with the reason where the bag has no room", () => {
      const { hud, named, show, place } = atChest(true);
      const take = () => [...hud.root.querySelectorAll<HTMLButtonElement>('.hud-item-card button')].find((node) => node.textContent === 'Take out')!;
      show(carrying({ bag: fullBag }), chestWith(1, [0, 0, cap]));
      pointerPress(itemIn(place(0)), 'touch');
      expect([take().disabled, cardSays(hud.root)]).toEqual([true, expect.arrayContaining(['Your bag is full.'])]);
      // The card stays open on its item as the bag makes room.
      show(carrying(), chestWith(1, [0, 0, cap]));
      expect(take().disabled).toBe(false);
      pointerPress(take(), 'touch');
      expect(named('onTakeFromChest')).toEqual([['cap-1']]);
    });

    it('puts an item of the bag in on a double click, saying so in its tip, and refuses the Moonstone and a full chest', () => {
      const { hud, named, show, button } = atChest();
      button('Character').click();
      show(carrying({ worn: [item('cudgel')], bag: [cap, item('moonstone')] }), chestWith(1));
      hover(itemIn(bagPlace(hud.root, 0)));
      expect(tipSays(hud.root)?.at(-1)).toBe('Right-click or double-click to put it in the chest.');
      doubleClick(itemIn(bagPlace(hud.root, 0)));
      doubleClick(itemIn(bagPlace(hud.root, 1)));
      expect([named('onPutInChest'), refusal(hud.root), named('onEquip')]).toEqual([[['cap-1']], 'This stays with you.', []]);
      show(carrying({ bag: [cap] }), chestWith(1, ...fullBag.map((held, index): [number, number, ItemInstance] => [0, index, held])));
      doubleClick(itemIn(bagPlace(hud.root, 0)));
      expect([named('onPutInChest'), refusal(hud.root)]).toEqual([[['cap-1']], 'Your chest is full.']);
    });

    it('does nothing on a double click while the chest has not arrived', () => {
      const { hud, named } = makeHUD();
      hud.renderCharacter(carrying({ bag: [cap] }), FIGHTER, undefined, { carrier: 'chest' });
      doubleClick(itemIn(bagPlace(hud.root, 0)));
      expect([named('onPutInChest'), named('onEquip'), refusal(hud.root)]).toEqual([[], [], undefined]);
    });

    it("puts an item of the bag in from the card a finger's tap opens, beside what else it can do", () => {
      const { hud, $, named, show } = atChest(true);
      const labels = () => [...$('.hud-item-card').querySelectorAll('button')].map((node) => node.textContent);
      show(carrying({ bag: [{ ...item('fireworks'), count: 4 }, item('moonstone')] }), chestWith(1));
      pointerPress(itemIn(bagPlace(hud.root, 1)), 'touch');
      expect(labels()).toEqual(['Compare', 'Equip']);
      pointerPress(itemIn(bagPlace(hud.root, 0)), 'touch');
      expect(labels()).toEqual(['Drop', 'Light one', 'Put in chest']);
      pointerPress($('.hud-item-card button:last-child'), 'touch');
      expect(named('onPutInChest')).toEqual([['fireworks-1']]);
    });

    it('brings up a shelf an item is held over, so it can be moved there', () => {
      vi.useFakeTimers();
      try {
        const { panel, named, show, place } = atChest();
        show(carrying(), chestWith(2, [0, 0, cap]));
        const tab = panel.querySelectorAll('[role="tab"]')[1]!;
        lift(itemIn(place(0)), tab);
        vi.advanceTimersByTime(TAB_SPRING_MS);
        expect(tab.getAttribute('aria-selected')).toBe('true');
        vi.spyOn(document, 'elementFromPoint').mockReturnValue(place(24));
        point(document.body, 'pointerup', { clientX: 60, clientY: 70 });
        vi.restoreAllMocks();
        expect(named('onPutInChest')).toEqual([['cap-1', { shelf: 1, place: 0 }]]);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('the card that asks how many coins to drop', () => {
    const press = (node: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
      node.dispatchEvent(event);
      return event;
    };
    const shiftClick = (node: Element): void => {
      point(node, 'pointerdown');
      point(node, 'pointerup');
      node.dispatchEvent(new PointerEvent('click', { bubbles: true, cancelable: true, detail: 1, shiftKey: true }));
    };
    /** A HUD whose purse holds `coins`, with what its card shows: the amount, what stays, and the amounts offered. */
    function withPurse(coins: number, coarse = false) {
      const made = makeHUD(coarse);
      const hold = (held: number, situation?: CharacterSituation): void => made.hud.renderCharacter(carrying({ coins: held }), FIGHTER, undefined, situation);
      hold(coins);
      made.hud.openWindow('character');
      const { $ } = made;
      // The card holds its field from the first time it opens.
      const field = (): HTMLInputElement => $<HTMLInputElement>('.amount-card__field');
      const card = $('.amount-card');
      const type = (typed: string): void => {
        field().value = typed;
        field().dispatchEvent(new Event('input', { bubbles: true }));
      };
      const offered = () => [...card.querySelectorAll('.amount-card__presets button:not(.hidden)')].map((node) => node.textContent);
      const named = (label: string) => [...card.querySelectorAll('button')].find((node) => node.textContent === label)!;
      return {
        ...made,
        hold,
        field,
        card,
        type,
        offered,
        pressed: named,
        says: () => [field().value, $('.amount-card__stays').textContent],
        open: () => !card.classList.contains('hidden'),
      };
    }

    it('opens on Shift and a click with the number selected, and Enter drops it, the last amount dropped standing there the next time', () => {
      const p = withPurse(2480);
      pointerPress(p.$('.hud-purse'));
      expect(p.open()).toBe(false);
      shiftClick(p.$('.hud-purse'));
      expect([p.open(), document.activeElement, p.field().selectionStart, p.field().selectionEnd, p.says(), p.offered()]).toEqual([
        true,
        p.field(),
        0,
        2,
        ['50', '2,430 stay in your purse'],
        ['10', '100', '1,000', 'Half', 'All'],
      ]);
      p.type('120');
      press(p.field(), 'Enter');
      expect([p.named('onDropCoins'), p.open(), document.activeElement]).toEqual([[[120]], false, document.body]);
      shiftClick(p.$('.hud-purse'));
      expect(p.says()[0]).toBe('120');
    });

    it('opens from the keyboard, takes no answer from the Enter still held down, and hands the keyboard back to the purse', () => {
      const p = withPurse(80);
      p.$('.hud-purse').focus();
      p.$('.hud-purse').click();
      press(p.field(), 'Enter', { repeat: true });
      expect([p.open(), document.activeElement, p.named('onDropCoins')]).toEqual([true, p.field(), []]);
      expect(press(p.field(), 'Escape').defaultPrevented).toBe(true);
      expect([p.open(), document.activeElement, p.hud.isWindowOpen('character')]).toEqual([false, p.$('.hud-purse'), true]);
    });

    it('keeps what is typed into it from the world, and Escape for itself alone', () => {
      const p = withPurse(80);
      const heard: string[] = [];
      const listen = (event: KeyboardEvent): void => void heard.push(event.key);
      window.addEventListener('keydown', listen);
      shiftClick(p.$('.hud-purse'));
      for (const key of ['1', 'c', 'Escape']) press(p.field(), key);
      window.removeEventListener('keydown', listen);
      expect([heard, p.open()]).toEqual([[], false]);
    });

    it('steps by 10 with the arrows and its buttons and by 100 with Shift, takes an amount pressed, and stays within the purse', () => {
      const p = withPurse(260);
      shiftClick(p.$('.hud-purse'));
      const after = (act: () => unknown) => {
        act();
        return p.says();
      };
      expect(after(() => press(p.field(), 'ArrowUp'))).toEqual(['60', '200 stay in your purse']);
      expect(after(() => press(p.field(), 'ArrowUp', { shiftKey: true }))[0]).toBe('160');
      expect(after(() => press(p.field(), 'ArrowDown', { shiftKey: true }))[0]).toBe('60');
      expect(after(() => pointerPress(p.card.querySelector('[aria-label="10 fewer"]')!))[0]).toBe('50');
      // A press on one leaves the field the keyboard, so Enter still drops the coins.
      expect(document.activeElement).toBe(p.field());
      expect(after(() => pointerPress(p.pressed('Half')))[0]).toBe('130');
      expect(after(() => pointerPress(p.pressed('All')))).toEqual(['260', 'This empties your purse']);
      expect(after(() => p.type('259'))[1]).toBe('1 stays in your purse');
      expect(after(() => p.type('9x99'))[0]).toBe('260');
      expect([after(() => p.type('')), p.pressed('Drop').disabled]).toEqual([['', '260 stay in your purse'], true]);
      press(p.field(), 'Enter');
      expect([p.named('onDropCoins'), p.offered()]).toEqual([[], ['10', '100', 'Half', 'All']]);
    });

    it("opens on a finger's tap without bringing up the keyboard, and closes on a second", () => {
      const p = withPurse(2480, true);
      p.hud.showCharacterTab('items');
      pointerPress(p.$('.hud-purse'), 'touch');
      expect([p.open(), document.activeElement]).toEqual([true, document.body]);
      pointerPress(p.pressed('100'), 'touch');
      expect([p.says()[0], document.activeElement]).toEqual(['100', document.body]);
      pointerPress(p.$('.hud-purse'), 'touch');
      expect([p.open(), p.named('onDropCoins')]).toEqual([false, []]);
    });

    it('keeps the amount within a purse that shrinks under it, and is not open over an empty purse or a fallen player', () => {
      const p = withPurse(80);
      shiftClick(p.$('.hud-purse'));
      p.hold(30);
      expect([p.says(), p.offered()]).toEqual([
        ['30', 'This empties your purse'],
        ['10', 'Half', 'All'],
      ]);
      p.hold(0);
      expect(p.open()).toBe(false);
      shiftClick(p.$('.hud-purse'));
      expect(p.open()).toBe(false);
      p.hold(80, { fallen: true });
      shiftClick(p.$('.hud-purse'));
      expect(p.open()).toBe(false);
    });

    it("says in the purse's tip what it holds, and how to drop some while there is some", () => {
      const p = withPurse(2480);
      hover(p.$('.hud-purse'));
      expect(tipSays(p.hud.root)).toEqual(['Your purse', '2,480 coins', 'Shift-click to drop some.']);
      p.hold(0);
      p.hud.tick(clock, NO_CLOCK);
      expect(tipSays(p.hud.root)).toEqual(['Your purse', '0 coins']);
    });

    it('closes on Escape before the window while the world has the keyboard, and with the window', () => {
      const p = withPurse(80, true);
      p.hud.showCharacterTab('items');
      pointerPress(p.$('.hud-purse'), 'touch');
      expect([p.hud.escape(), p.open(), p.hud.isWindowOpen('character')]).toEqual([true, false, true]);
      pointerPress(p.$('.hud-purse'), 'touch');
      p.hud.closeWindow('character');
      expect(p.open()).toBe(false);
    });
  });

  describe('gear that wears', () => {
    const left = (piece: ItemInstance, condition: number): ItemInstance => ({ ...piece, wear: 100 - condition });
    const mark = (place: HTMLElement) => {
      const node = itemIn(place);
      return [node.querySelector('.hud-item-wear') !== null, node.classList.contains('hud-item--worn-out'), node.getAttribute('aria-label')];
    };

    it('marks a piece from 30 percent down, worn or in the bag, and names one at 0 worn out, in red', () => {
      const { hud } = makeHUD();
      hud.renderCharacter(
        carrying({ worn: [left(item('cap'), 31), left(item('boots'), 30), left(item('sword'), 0)], bag: [left(item('buckler'), 0), left(item('gloves'), 10)] }),
        FIGHTER,
        undefined,
      );
      const gone = 'Worn out. Adds nothing until it is repaired.';
      expect(['head', 'feet', 'mainHand'].map((slot) => mark(slotPlace(hud.root, slot)))).toEqual([
        [false, false, 'Head: Courier Straw Hat'],
        [true, false, 'Feet: Trail Boots. Nearly worn out: 30% left'],
        [true, true, `Main hand: Short Sword. ${gone}`],
      ]);
      expect([mark(bagPlace(hud.root, 0)), mark(bagPlace(hud.root, 1))]).toEqual([
        [true, true, `Buckler. ${gone}`],
        [true, false, 'Dispatch Gloves. Nearly worn out: 10% left'],
      ]);
      expect(hud.root.querySelectorAll('.hud-item--idle')).toHaveLength(2);
    });

    it("says the condition in an item's tip below 100, and at 0 what the repair costs", () => {
      const { hud, button } = makeHUD();
      button('Character').click();
      const tipAt = (condition: number) => {
        hud.renderCharacter(carrying({ worn: [left(item('sword'), condition)] }), FIGHTER, undefined);
        hover(itemIn(slotPlace(hud.root, 'mainHand')));
        hud.tick(clock, NO_CLOCK);
        const [tip] = hud.root.querySelectorAll('[role="tooltip"]');
        return [tipSays(hud.root)!.filter((line) => /worn|Worn|Condition|Repair/.test(line!)), tip!.querySelectorAll('.hud-tip__warning').length];
      };
      expect([100, 80, 20, 0].map(tipAt)).toEqual([
        [[], 0],
        [['Condition: 80%'], 0],
        [['Nearly worn out: 20% left'], 1],
        [['Worn out. Adds nothing until it is repaired.', 'Repair it for 150c.'], 1],
      ]);
    });

    it("badges the Character button, or a finger's ≡ and its Character entry, while something worn is at 30 or less, and says why", () => {
      const parts = (coarse: boolean, root: HTMLElement): HTMLElement[] =>
        coarse
          ? [
              root.querySelector<HTMLElement>('.hud-sheet-toggle')!,
              [...root.querySelectorAll<HTMLElement>('.hud-sheet__item')].find((node) => node.textContent === 'Character')!,
            ]
          : [root.querySelector<HTMLElement>('.hud-menu button[aria-label="Character"]')!];
      for (const coarse of [false, true]) {
        const { hud } = makeHUD(coarse);
        const badges = (condition: number) => {
          // One in the bag badges nothing.
          hud.renderCharacter(carrying({ worn: [item('cap'), left(item('boots'), condition)], bag: [left(item('gloves'), 0)] }), FIGHTER, undefined);
          return parts(coarse, hud.root).map((part) => {
            const badge = part.querySelector('.hud-badge--wear')!;
            return [!badge.classList.contains('hidden'), badge.classList.contains('hud-badge--worn-out'), part.getAttribute('aria-description')];
          });
        };
        const all = (state: unknown[]) => parts(coarse, hud.root).map(() => state);
        expect(badges(40)).toEqual(all([false, false, null]));
        expect(badges(30)).toEqual(all([true, false, 'Some of your gear is nearly worn out']));
        expect(badges(0)).toEqual(all([true, true, 'Some of your gear is worn out']));
        expect(badges(100)).toEqual(all([false, false, null]));
      }
    });

    /** A HUD wearing a cap at 20 and boots at 0, and what its notice says of worn gear, after a tick `ms` later. */
    function withNotice(coarse = false) {
      const made = makeHUD(coarse);
      const [cap, boots] = [left(item('cap'), 20), left(item('boots'), 0)];
      const wear = (...worn: ItemInstance[]): void => made.hud.renderCharacter(carrying({ worn }), FIGHTER, undefined);
      wear(cap, boots);
      const says = (ms = 0) => {
        clock += ms;
        made.hud.tick(clock, NO_CLOCK);
        const notice = made.$('.hud-wear-notice');
        return notice.classList.contains('hidden') ? undefined : [...notice.querySelectorAll('p')].map((line) => line.textContent);
      };
      return { ...made, cap, boots, wear, says };
    }

    it('says what a fall wore out and nearly so in one notice, for a while, until a repair or the next fall', () => {
      const { hud, cap, boots, wear, says } = withNotice();
      hud.showGearWorn({ gone: [boots], low: [cap] });
      expect(says()).toEqual([
        'Your Trail Boots wore out and adds nothing until repaired.',
        'Your Courier Straw Hat will soon be worn out. Any trader repairs gear.',
      ]);
      expect(says(WEAR_NOTICE_MS - 1)).toHaveLength(2);
      expect(says(1)).toBeUndefined();

      hud.showGearWorn({ gone: [], low: [cap, item('gloves')] });
      expect(says()).toEqual(['2 pieces of your gear are nearly worn out. Any trader repairs them.']);
      wear(item('cap'), item('boots'));
      expect(says()).toBeUndefined();
      wear(cap, boots);
      hud.showGearWorn({ gone: [cap, boots], low: [] });
      expect(says()).toEqual(['2 pieces of your gear are worn out. They add nothing until they are repaired.']);
      hud.renderFallen(true);
      expect(says()).toBeUndefined();
    });

    it("holds the notice back on a finger while a place's name shows where it stands, and on a mouse shows both", () => {
      for (const coarse of [true, false]) {
        const { hud, boots, says } = withNotice(coarse);
        hud.showGearWorn({ gone: [boots], low: [] });
        hud.showPlace('Inn', () => undefined);
        expect(says() === undefined).toBe(coarse);
        expect(says(QUEST_BANNER_MS)).toEqual([expect.any(String)]);
      }
    });

    it('holds the notice back on a finger while a window is open, its time standing still', () => {
      const { hud, boots, says } = withNotice(true);
      hud.showGearWorn({ gone: [boots], low: [] });
      expect([says(), says(1000)]).toEqual([expect.any(Array), expect.any(Array)]);
      hud.openWindow('character');
      expect(says(WEAR_NOTICE_MS)).toBeUndefined();
      hud.closeWindow('character');
      expect([says(), says(WEAR_NOTICE_MS - 1001)]).toEqual([expect.any(Array), expect.any(Array)]);
      expect(says(1)).toBeUndefined();
    });
  });

  describe('an inventory frame that leaves an item where it lies', () => {
    it('keeps its button, so a double click across the frame still sells it, and the keyboard stays on it', () => {
      const { hud, named } = makeHUD();
      const show = (...bag: ItemInstance[]): void => hud.renderCharacter(carrying({ worn: [item('cudgel')], bag }), FIGHTER, undefined, { carrier: 'shop' });
      show(item('cap'), item('boots'));
      const cap = itemIn(bagPlace(hud.root, 0));
      pointerPress(cap);
      cap.focus();
      show(item('cap'));
      expect([itemIn(bagPlace(hud.root, 0)) === cap, document.activeElement === cap]).toEqual([true, true]);
      pointerPress(cap, 'mouse', 2);
      cap.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
      expect(named('onSell')).toEqual([['cap-1']]);
      // Another item in its place has a button of its own.
      show(item('gloves'));
      expect(itemIn(bagPlace(hud.root, 0))).not.toBe(cap);
    });

    it('has its name, its mark, its count, and its tip follow the newest frame', () => {
      const { hud, button } = makeHUD();
      const TWINBLADE: ProgressionMessage = { ...FIGHTER, level: 10, spec: 'fighter-blades' };
      const full = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems - 1 }, (_, index) => item('cap', `cap-${index}`));
      button('Character').click();
      hud.renderCharacter(carrying({ worn: [item('cudgel')], bag: [item('sword'), { ...item('fireworks'), count: 3 }] }), TWINBLADE, undefined);
      const [worn, sword, stack] = [itemIn(slotPlace(hud.root, 'mainHand')), itemIn(bagPlace(hud.root, 0)), itemIn(bagPlace(hud.root, 1))];
      hover(sword);
      expect(tipSays(hud.root)).toContain('Nothing worn · Off hand');
      hud.renderCharacter(
        carrying({
          worn: [{ ...item('cudgel'), wear: 100 }, item('dagger')],
          bag: [item('sword'), { ...item('fireworks'), count: 2 }],
          spec: 'fighter-blades',
        }),
        TWINBLADE,
        undefined,
      );
      hud.tick(clock, NO_CLOCK);
      expect(tipSays(hud.root)).toContain('Instead of your Dagger in your off hand');
      expect([itemIn(bagPlace(hud.root, 1)) === stack, stack.querySelector('.hud-item-count')?.textContent, stack.getAttribute('aria-label')]).toEqual([
        true,
        '2',
        'Fireworks ×2',
      ]);
      expect([itemIn(slotPlace(hud.root, 'mainHand')) === worn, worn.classList.contains('hud-item--worn-out')]).toEqual([true, true]);

      hover(worn);
      expect(tipSays(hud.root)).not.toContain('Your bag is full.');
      hud.renderCharacter(carrying({ worn: [item('cudgel')], bag: [item('sword'), ...full] }), TWINBLADE, undefined);
      hud.tick(clock, NO_CLOCK);
      expect(tipSays(hud.root)?.at(-1)).toBe('Your bag is full.');
    });
  });

  describe('a slot a fight or a fall keeps as it is', () => {
    const FIGHT = 'Not while a nightmare fights you.';
    const FALLEN = 'Not while you lie fallen.';
    const heldSlots = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('.hud-place--held')].map((node) => node.dataset.slot);

    it('is gray with the reason in its tip, all but the hands in a fight and every one while fallen', () => {
      const { hud, button } = makeHUD();
      const show = (situation: CharacterSituation) => hud.renderCharacter(carrying({ worn: [item('cap'), item('cudgel')] }), FIGHTER, undefined, situation);
      button('Character').click();
      show({ inFight: true });
      expect([heldSlots(hud.root).length, heldSlots(hud.root).includes('mainHand'), heldSlots(hud.root).includes('offHand')]).toEqual([9, false, false]);
      hover(itemIn(slotPlace(hud.root, 'head')));
      expect([tipSays(hud.root)?.at(-1), itemIn(slotPlace(hud.root, 'head')).getAttribute('aria-description')]).toEqual([FIGHT, FIGHT]);
      hover(slotPlace(hud.root, 'legs').querySelector('.hud-place__name')!);
      expect(tipSays(hud.root)).toEqual(['Legs', FIGHT]);
      show({ inFight: true, fallen: true });
      expect(heldSlots(hud.root)).toHaveLength(11);
      hover(itemIn(slotPlace(hud.root, 'mainHand')));
      expect(tipSays(hud.root)?.at(-1)).toBe(FALLEN);
      show({});
      expect([heldSlots(hud.root), itemIn(slotPlace(hud.root, 'head')).hasAttribute('aria-description')]).toEqual([[], false]);
    });

    it('refuses every way to change it, saying why, while the hands and the bag stay free in a fight', () => {
      const { hud, named } = makeHUD();
      const asked = () => ['onEquip', 'onUnequip', 'onMoveItem', 'onDropItem'].map((name) => named(name as keyof HUDCallbacks).length);
      hud.renderCharacter(carrying({ worn: [item('cap'), item('cudgel')], bag: [item('boots'), item('sword')] }), FIGHTER, undefined, { inFight: true });
      const [head, hand, boots, sword] = [slotPlace(hud.root, 'head'), slotPlace(hud.root, 'mainHand'), bagPlace(hud.root, 0), bagPlace(hud.root, 1)];
      const world = document.createElement('canvas');
      const refused = [
        () => doubleClick(itemIn(head)),
        () => doubleClick(itemIn(boots)),
        () => carry(itemIn(head), bagPlace(hud.root, 9)),
        () => carry(itemIn(head), world),
        () => carry(itemIn(boots), slotPlace(hud.root, 'feet')),
      ].map((act) => {
        act();
        const said = refusal(hud.root);
        hud.closeWindow('character');
        hud.openWindow('character');
        return said;
      });
      expect([refused, asked()]).toEqual([Array(5).fill(FIGHT), [0, 0, 0, 0]]);
      doubleClick(itemIn(hand));
      doubleClick(itemIn(sword));
      carry(itemIn(boots), bagPlace(hud.root, 9));
      carry(itemIn(hand), world);
      expect(asked()).toEqual([1, 1, 1, 1]);
      lift(itemIn(boots), hand);
      expect(hud.root.querySelectorAll('.hud-place--fits')).toHaveLength(0);
    });

    it("grays a card's Unequip and Equip with the reason", () => {
      const { hud, $ } = makeHUD(true);
      hud.renderCharacter(carrying({ worn: [item('cap')], bag: [item('boots')] }), FIGHTER, undefined, { inFight: true });
      for (const [place, label] of [
        [slotPlace(hud.root, 'head'), 'Unequip'],
        [bagPlace(hud.root, 0), 'Equip'],
      ] as const) {
        pointerPress(itemIn(place), 'touch');
        expect([cardSays(hud.root), $<HTMLButtonElement>('.hud-item-card button:last-child').disabled]).toEqual([expect.arrayContaining([FIGHT, label]), true]);
      }
    });
  });

  it("stops a refused move's timer once the HUD's lifetime ends", () => {
    vi.useFakeTimers();
    try {
      const { hud, lifetime } = makeHUD();
      const bag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item('boots', `piece-${index}`));
      hud.renderCharacter(carrying({ worn: [item('cap')], bag }), FIGHTER, undefined, undefined);
      carry(itemIn(slotPlace(hud.root, 'head')), bagPlace(hud.root, 5));
      expect(refusal(hud.root)).toBe('Your bag is full.');
      const timers = vi.getTimerCount();

      lifetime.abort();
      expect(vi.getTimerCount()).toBe(timers - 1);
      const shown = refusal(hud.root);
      vi.advanceTimersByTime(REFUSAL_MS);
      expect(refusal(hud.root)).toBe(shown);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says on a worn item's ghost over a place that the full bag refuses it, marking the place refused, and refuses it there on letting go", () => {
    const { hud, named } = makeHUD();
    const bag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item(index === 3 ? 'cap' : 'boots', `piece-${index}`));
    hud.renderCharacter(carrying({ worn: [item('cap')], bag }), FIGHTER, undefined, undefined);
    const ghost = hud.root.querySelector<HTMLElement>('.hud-ghost')!;
    const over = (): [boolean, string | null | undefined, boolean, boolean] => [
      ghost.classList.contains('hud-ghost--refuse'),
      ghost.querySelector('.hud-ghost__caption--refuse')?.textContent,
      bagPlace(hud.root, 5).classList.contains('hud-place--refuse'),
      bagPlace(hud.root, 5).classList.contains('hud-place--over'),
    ];
    lift(itemIn(slotPlace(hud.root, 'head')), bagPlace(hud.root, 5));
    expect(over()).toEqual([true, 'Bag full', true, false]);
    point(document.body, 'pointerup', { clientX: 60, clientY: 70 });
    vi.restoreAllMocks();
    expect([named('onMoveItem'), refusal(hud.root), bagPlace(hud.root, 5).classList.contains('hud-place--shake')]).toEqual([[], 'Your bag is full.', true]);

    // Over the place of a cap, which the head takes in its stead, the ghost refuses nothing.
    lift(itemIn(slotPlace(hud.root, 'head')), bagPlace(hud.root, 3));
    expect([ghost.classList.contains('hud-ghost--refuse'), bagPlace(hud.root, 3).className]).toEqual([false, 'hud-place hud-place--over']);
  });

  it('drops an item carried out onto the world toward where it is let go, a worn one too whatever room the bag has, saying Drop on the ghost, but keeps the Moonstone, its ghost saying it stays', () => {
    const { hud, named } = makeHUD();
    const letGo = { clientX: 60, clientY: 70 };
    const world = document.body.appendChild(document.createElement('canvas'));
    try {
      hud.renderCharacter(carrying({ worn: [item('cap')], bag: [item('boots'), item('moonstone')] }), FIGHTER, undefined, undefined);
      lift(itemIn(bagPlace(hud.root, 0)), world);
      const ghost = hud.root.querySelector<HTMLElement>('.hud-ghost')!;
      expect([ghost.classList.contains('hud-ghost--world'), ghost.classList.contains('hud-ghost--refuse')]).toEqual([true, false]);
      point(document.body, 'pointerup', { clientX: 60, clientY: 70 });
      vi.restoreAllMocks();
      carry(itemIn(slotPlace(hud.root, 'head')), world);
      // Over the world the Moonstone's ghost says it stays rather than Drop.
      lift(itemIn(bagPlace(hud.root, 1)), world);
      expect([
        ghost.classList.contains('hud-ghost--world'),
        ghost.classList.contains('hud-ghost--refuse'),
        ghost.querySelector('.hud-ghost__caption--refuse')?.textContent,
      ]).toEqual([false, true, 'Stays with you']);
      point(document.body, 'pointerup', { clientX: 60, clientY: 70 });
      vi.restoreAllMocks();
      expect([named('onDropItem'), refusal(hud.root)]).toEqual([
        [
          ['boots-1', letGo],
          ['cap-1', letGo],
        ],
        'This stays with you.',
      ]);

      const bag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item('boots', `boots-${index}`));
      hud.renderCharacter(carrying({ worn: [item('cap')], bag }), FIGHTER, undefined, undefined);
      carry(itemIn(slotPlace(hud.root, 'head')), world);
      expect(named('onDropItem')).toEqual([
        ['boots-1', letGo],
        ['cap-1', letGo],
        ['cap-1', letGo],
      ]);
    } finally {
      world.remove();
    }
  });

  it("lets a finger's tap open the card while its drag carries the item, and opens a tab the item is held over", () => {
    vi.useFakeTimers();
    try {
      const { hud, named } = makeHUD(true);
      hud.renderCharacter(carrying({ bag: [item('cap')] }), FIGHTER, undefined, undefined);
      hud.openWindow('character');
      hud.root.querySelector<HTMLButtonElement>('[data-tab="items"]')!.click();
      const tab = hud.root.querySelector<HTMLButtonElement>('[data-tab="gear"]')!;
      lift(itemIn(bagPlace(hud.root, 0)), tab, 'touch');
      vi.advanceTimersByTime(TAB_SPRING_MS);
      expect(tab.getAttribute('aria-selected')).toBe('true');
      vi.spyOn(document, 'elementFromPoint').mockReturnValue(slotPlace(hud.root, 'head'));
      point(document.body, 'pointerup', { pointerType: 'touch', clientX: 60, clientY: 70 });
      // A drag lets go of no tap.
      itemIn(bagPlace(hud.root, 0)).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      expect([named('onEquip'), cardSays(hud.root)]).toEqual([[['cap-1', 'head']], undefined]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens no tab an item is held over once the HUD's lifetime ends", () => {
    vi.useFakeTimers();
    try {
      const { hud, lifetime } = makeHUD(true);
      hud.renderCharacter(carrying({ bag: [item('cap')] }), FIGHTER, undefined, undefined);
      hud.openWindow('character');
      hud.root.querySelector<HTMLButtonElement>('[data-tab="items"]')!.click();
      const tab = hud.root.querySelector<HTMLButtonElement>('[data-tab="gear"]')!;
      lift(itemIn(bagPlace(hud.root, 0)), tab);
      const timers = vi.getTimerCount();

      lifetime.abort();
      expect(vi.getTimerCount()).toBe(timers - 1);
      vi.advanceTimersByTime(TAB_SPRING_MS);
      expect(tab.getAttribute('aria-selected')).toBe('false');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the fist over the whole page from the press on an item until it is let go or Escape lets go of it', () => {
    const { hud } = makeHUD();
    hud.renderCharacter(carrying({ bag: [item('cap')] }), FIGHTER, undefined, undefined);
    hud.openWindow('character');
    const carryingNow = (): boolean => document.documentElement.classList.contains('hud-grabbing');
    point(itemIn(bagPlace(hud.root, 0)), 'pointerdown', { clientX: 10, clientY: 10 });
    const pressed = carryingNow();
    point(document.body, 'pointerup', { clientX: 10, clientY: 10 });
    lift(itemIn(bagPlace(hud.root, 0)), bagPlace(hud.root, 4));
    const lifted = carryingNow();
    point(document.body, 'pointerup', { clientX: 60, clientY: 70 });
    const letGo = carryingNow();
    lift(itemIn(bagPlace(hud.root, 0)), bagPlace(hud.root, 4));
    hud.escape();
    expect([pressed, lifted, letGo, carryingNow()]).toEqual([true, true, false, false]);
  });

  it.each<[string, (hud: GameHUD) => void]>([
    ['a release', () => point(document.body, 'pointerup', { clientX: 10, clientY: 10 })],
    ['a cancel', () => point(document.body, 'pointercancel', { clientX: 10, clientY: 10 })],
    ['the window losing the focus', () => window.dispatchEvent(new Event('blur'))],
    ['the Character window closing', (hud) => hud.closeWindow('character')],
  ])('opens the hand again on %s, after a still press on an item and on the body', (_what, end) => {
    const { hud } = makeHUD();
    hud.renderCharacter(carrying({ bag: [item('cap')] }), FIGHTER, undefined, undefined);
    const fist = (): boolean => document.documentElement.classList.contains('hud-grabbing');
    const shown = [itemIn(bagPlace(hud.root, 0)), hud.portraits.body].map((held) => {
      hud.openWindow('character');
      point(held, 'pointerdown', { clientX: 10, clientY: 10 });
      const pressed = fist();
      end(hud);
      return [pressed, fist()];
    });
    expect(shown).toEqual([
      [true, false],
      [true, false],
    ]);
  });

  it('puts an item carried back where it lay as the window loses the focus', () => {
    const { hud, named } = makeHUD();
    hud.renderCharacter(carrying({ bag: [item('cap')] }), FIGHTER, undefined, undefined);
    hud.openWindow('character');
    lift(itemIn(bagPlace(hud.root, 0)), bagPlace(hud.root, 4));
    window.dispatchEvent(new Event('blur'));
    point(document.body, 'pointerup', { clientX: 60, clientY: 70 });
    expect([named('onMoveItem'), hud.root.querySelector('.hud-ghost')!.classList.contains('hidden')]).toEqual([[], true]);
  });

  it('shows no fist under a finger', () => {
    const { hud } = makeHUD(true);
    hud.renderCharacter(carrying({ bag: [item('cap')] }), FIGHTER, undefined, undefined);
    hud.openWindow('character');
    lift(itemIn(bagPlace(hud.root, 0)), bagPlace(hud.root, 4), 'touch');
    expect(document.documentElement.classList.contains('hud-grabbing')).toBe(false);
  });

  it('lets go of an item carried on Escape, before the card and the window', () => {
    const { hud, named } = makeHUD();
    hud.renderCharacter(carrying({ bag: [item('cap')] }), FIGHTER, undefined, undefined);
    hud.openWindow('character');
    lift(itemIn(bagPlace(hud.root, 0)), bagPlace(hud.root, 4));
    expect(hud.escape()).toBe(true);
    point(document.body, 'pointerup', { clientX: 60, clientY: 70 });
    expect([named('onMoveItem'), hud.isWindowOpen('character'), hud.root.querySelector('.hud-ghost')!.classList.contains('hidden')]).toEqual([[], true, true]);
  });

  it('turns the body by a drag, in its view alone, holds it there a while, and then sways it slowly round that turn', () => {
    const { hud } = makeHUD();
    expect(hud.bodyTurn(clock)).toBe(0);
    point(hud.portraits.body, 'pointerdown', { clientX: 100 });
    point(document.body, 'pointermove', { clientX: 150 });
    expect(hud.bodyTurn(clock)).toBeCloseTo(0.6, 6);
    point(document.body, 'pointerup', { clientX: 150 });
    expect(hud.bodyTurn(clock + 3000)).toBeCloseTo(0.6, 6);
    // A quarter of the sway's period after the hold, it stands at the sway's far side.
    expect(hud.bodyTurn(clock + 3500 + 3500)).toBeCloseTo(0.6 + (40 * Math.PI) / 180, 6);
  });

  it('shows the fist over the whole page while the body is turned by a drag, until the drag lets go', () => {
    const { hud } = makeHUD();
    const grabbing = (): boolean => document.documentElement.classList.contains('hud-grabbing');
    point(hud.portraits.body, 'pointerdown', { clientX: 100 });
    point(document.body, 'pointermove', { clientX: 150 });
    const turning = grabbing();
    point(document.body, 'pointerup', { clientX: 150 });
    expect([turning, grabbing()]).toEqual([true, false]);
  });

  it("leaves the window's plate open over the body's rect, and closes it while the body is not shown", () => {
    const { hud, $ } = makeHUD();
    const window = $('.hud-window--character');
    const hole = () => ['left', 'top', 'width', 'height'].map((side) => window.style.getPropertyValue(`--hud-hole-${side}`));
    vi.spyOn(window, 'getBoundingClientRect').mockReturnValue(new DOMRect(900, 100, 388, 500));
    hud.openHoles(new DOMRect(964.4, 182, 256, 172), NO_RECT);
    expect(hole()).toEqual(['64px', '82px', '256px', '172px']);
    hud.openHoles(NO_RECT, NO_RECT);
    expect(hole()).toEqual(['', '', '', '']);
  });

  it("closes the window's plate over the body where its page fades out at the foot", () => {
    const { hud, $ } = makeHUD();
    const window = $('.hud-window--character');
    const fade = () => ['from', 'to'].map((end) => window.style.getPropertyValue(`--hud-hole-fade-${end}`));
    vi.spyOn(window, 'getBoundingClientRect').mockReturnValue(new DOMRect(900, 100, 388, 300));
    vi.spyOn(hud.bodyPage, 'getBoundingClientRect').mockReturnValue(new DOMRect(910, 180, 370, 200));
    const cutAtFoot = new DOMRect(964, 180, 256, 200);
    const scrolls = (below: number, blank: number): void => {
      Object.entries({ below, blank, 'fade-depth': 32 }).forEach(([name, px]) => hud.bodyPage.style.setProperty(`--somnio-scroll-${name}`, `${px}px`));
    };

    scrolls(300, 0);
    hud.openHoles(cutAtFoot, NO_RECT);
    expect(fade()).toEqual(['32px', '0px']);
    // The fade ends over the foot, on a row that shows.
    scrolls(300, 14);
    hud.openHoles(cutAtFoot, NO_RECT);
    expect(fade()).toEqual(['46px', '14px']);
    // A body whose foot stands 20 px over the page's reaches only the start of the fade.
    scrolls(300, 0);
    hud.openHoles(new DOMRect(964, 180, 256, 180), NO_RECT);
    expect(fade()).toEqual(['12px', '-20px']);
    // Scrolled to the page's end, nothing fades.
    scrolls(0, 0);
    hud.openHoles(cutAtFoot, NO_RECT);
    expect(fade()).toEqual(['0px', '0px']);
  });

  it("cuts the body's rect out of every part under the Character window that reaches it, and out of no window opened after it", () => {
    const { hud, $ } = makeHUD();
    const talents = $('.hud-window--talents');
    const target = $('.hud-unit--target');
    const clock = $('.hud-clock');
    const place = (node: HTMLElement, rect: DOMRect) => vi.spyOn(node, 'getBoundingClientRect').mockReturnValue(rect);
    place(hud.root, new DOMRect(0, 0, 900, 700));
    place($('.hud-window--character'), new DOMRect(500, 104, 388, 416));
    place(talents, new DOMRect(192, 104, 696, 416));
    place(target, new DOMRect(325, 12, 250, 200));
    place(clock, new DOMRect(780, 12, 108, 60));
    const body = new DOMRect(564, 189, 260, 172);
    const clips = () => [talents, target, clock, $('.hud-window--character')].map((node) => node.style.clipPath);

    hud.openWindow('talents');
    hud.openWindow('character');
    hud.openHoles(body, NO_RECT);
    expect(clips()).toEqual([
      "path(evenodd, 'M -192 -104 h 900 v 700 h -900 Z M 372 85 h 260 v 172 h -260 Z')",
      "path(evenodd, 'M -325 -12 h 900 v 700 h -900 Z M 239 177 h 260 v 172 h -260 Z')",
      '',
      '',
    ]);
    // A mouse's open chat stands over the window, so it is left whole.
    const chat = $('.hud-chat');
    place(chat, new DOMRect(400, 300, 330, 200));
    hud.openHoles(body, NO_RECT);
    const closed = chat.style.clipPath;
    hud.openChat();
    hud.openHoles(body, NO_RECT);
    expect([closed.startsWith('path('), chat.style.clipPath]).toEqual([true, '']);
    // Talents brought forward covers the body, and the body not shown cuts nothing.
    hud.openWindow('talents');
    hud.openHoles(body, NO_RECT);
    expect(clips()[0]).toBe('');
    hud.openHoles(NO_RECT, NO_RECT);
    expect(clips()).toEqual(['', '', '', '']);
  });

  it("cuts a carrier's portrait out of what reaches under the panel, and out of neither the panel nor a mouse's open chat over it", () => {
    const { hud, $ } = makeHUD();
    const panel = document.createElement('section');
    hud.standCarrierPanel(panel);
    const place = (node: HTMLElement, rect: DOMRect) => vi.spyOn(node, 'getBoundingClientRect').mockReturnValue(rect);
    place(hud.root, new DOMRect(0, 0, 700, 600));
    place(panel, new DOMRect(118, 300, 560, 200));
    place($('.hud-chat'), new DOMRect(12, 280, 330, 200));
    const clips = () => [$('.hud-chat'), panel, $('.hud-clock')].map((node) => node.style.clipPath);
    hud.openHoles(NO_RECT, new DOMRect(150, 350, 62, 62));
    expect(clips()).toEqual(["path(evenodd, 'M -12 -280 h 700 v 600 h -700 Z M 138 70 h 62 v 62 h -62 Z')", '', '']);
    hud.openChat();
    hud.openHoles(NO_RECT, new DOMRect(150, 350, 62, 62));
    expect(clips()).toEqual(['', '', '']);
  });
});

describe("a mouse's chat", () => {
  const lines = (count: number): ChatLine[] => Array.from({ length: count }, (_, index) => ({ kind: 'joined', playerName: `Dreamer${index}` }));

  it('fades its lines once nothing was said for a while, and brings them back with a new line and while the pointer rests on them', () => {
    const { hud, $ } = makeHUD();
    const pane = $('.hud-chat');
    const idle = () => pane.classList.contains('hud-chat--idle');
    hud.renderChat(lines(1));

    hud.tick(clock + CHAT_IDLE_MS - 1, { worldSeconds: undefined, place: undefined });
    expect(idle()).toBe(false);
    clock += CHAT_IDLE_MS + 1;
    hud.tick(clock, { worldSeconds: undefined, place: undefined });
    expect(idle()).toBe(true);

    hud.renderChat(lines(2));
    expect(idle()).toBe(false);

    clock += CHAT_IDLE_MS + 1;
    hud.tick(clock, { worldSeconds: undefined, place: undefined });
    const scrollback = $('.chat-scrollback');
    scrollback.getBoundingClientRect = () => new DOMRect(12, 560, 296, 140);
    hud.revealChatAt(600, 600);
    expect(idle()).toBe(true);
    hud.revealChatAt(100, 600);
    expect(idle()).toBe(false);
    pane.dispatchEvent(new Event('pointerenter'));
    clock += CHAT_IDLE_MS + 1;
    hud.tick(clock, { worldSeconds: undefined, place: undefined });
    expect(idle()).toBe(false);
  });

  it('opens with the field focused, sends a line on Enter and closes, and hands the keyboard back', () => {
    const { hud, $, named } = makeHUD();
    const field = hud.chatInput;
    expect(field.classList.contains('hidden')).toBe(true);

    hud.openChat();
    expect(hud.chatOpen).toBe(true);
    expect($('.hud-chat').classList.contains('hud-chat--open')).toBe(true);
    expect(field.classList.contains('hidden')).toBe(false);
    expect(document.activeElement).toBe(field);

    field.value = '/y hallo';
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(named('onSubmitChat')).toEqual([['/y hallo']]);
    expect([hud.chatOpen, field.value, document.activeElement === field]).toEqual([false, '', false]);
    expect(named('onChatFocusChange')).toEqual([[true], [false]]);
  });

  it('keeps a line the session did not take in the field, with the chat open and the keyboard there', () => {
    const { hud, chat, named } = makeHUD();
    chat.takes = false;
    hud.openChat();
    hud.chatInput.value = 'noch einmal';
    hud.chatInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(named('onSubmitChat')).toEqual([['noch einmal']]);
    expect([hud.chatOpen, hud.chatInput.value, document.activeElement === hud.chatInput]).toEqual([true, 'noch einmal', true]);
  });

  it('closes on Enter in an empty field, sending nothing', () => {
    const { hud, named } = makeHUD();
    hud.openChat();
    hud.chatInput.value = '   ';
    hud.chatInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(named('onSubmitChat')).toEqual([]);
    expect(hud.chatOpen).toBe(false);
  });

  it('leaves an Enter an input method takes to it, sending nothing and keeping the chat open', () => {
    const { hud, named } = makeHUD();
    hud.openChat();
    hud.chatInput.value = 'こんにちは';
    // While composing, and WebKit's confirming Enter after the composition ended.
    for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init });
      hud.chatInput.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(named('onSubmitChat')).toEqual([]);
    expect([hud.chatOpen, hud.chatInput.value, document.activeElement === hud.chatInput]).toEqual([true, 'こんにちは', true]);
  });

  it('swallows Shift-Enter rather than inserting a line break, keeping the field and its draft', () => {
    const { hud, named } = makeHUD();
    hud.openChat();
    hud.chatInput.value = 'zwei';
    const event = new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true });
    hud.chatInput.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(named('onSubmitChat')).toEqual([]);
    expect([hud.chatOpen, hud.chatInput.value, document.activeElement === hud.chatInput]).toEqual([true, 'zwei', true]);
  });

  it('opens on a press at its lines, for a player with no keyboard at hand', () => {
    const { hud, $ } = makeHUD();
    $('.chat-scrollback').click();
    expect(hud.chatOpen).toBe(true);
  });

  it('inserts chat as text, never as markup, under the greeting, and keeps its lines across a render that brought none', () => {
    const { hud, $ } = makeHUD();
    const rows = (): Element[] => [...$('.chat-scrollback').querySelectorAll('.chat-line')];
    const history: ChatLine[] = [{ kind: 'spokenByPeer', senderName: '<img src=x onerror=alert(1)>', message: '<script>x</script>', speech: 'say' }];

    hud.renderChat(history);
    expect($('.chat-scrollback').querySelector('img')).toBeNull();
    expect(hud.root.querySelector('script')).toBeNull();
    expect(rows()[0]?.textContent).toBe('Welcome to Somnio!');
    expect(rows()[1]?.textContent).toContain('<img src=x onerror=alert(1)>');
    const shown = rows();
    hud.renderChat(history);
    rows().forEach((row, index) => expect(row).toBe(shown[index]));
  });

  it('teaches the whisper and yell commands in the empty field', () => {
    const { hud } = makeHUD();
    expect(hud.chatInput.getAttribute('placeholder')).toBe('Talk here. /w to whisper, /y to yell');
  });
});

describe('the Talents window', () => {
  /** A level-12 Fighter holding Strike 2, Guard, Lunge, Brace, Toughening, Cleave, and the talents given, Strike's first rank free. */
  const fighter = (more: Record<string, number> = {}): ProgressionMessage => ({
    ...NO_PROGRESSION_MESSAGE,
    level: 12,
    experience: 0,
    role: 'fighter',
    talents: Object.entries({ strike: 2, guard: 1, lunge: 1, brace: 1, toughening: 1, cleave: 1, ...more }).map(([talentId, rank]) => ({ talentId, rank })),
  });

  it("stands each talent of a row in a column of its own, the role's whole tree", () => {
    for (const role of ['fighter', 'healer', 'mystic'] as const) {
      const { hud, $ } = makeHUD();
      hud.renderTalents({
        progression: { ...NO_PROGRESSION_MESSAGE, level: 1, experience: 0, role, talents: [] },
        bonuses: NO_SET_BONUSES,
        inFight: false,
        unplaced: undefined,
      });
      const nodes = [...$('.hud-window--talents').querySelectorAll<HTMLElement>('[data-talent]')];
      expect(nodes.map((node) => node.dataset['talent']).sort()).toEqual(TALENT_IDS.filter((talentId) => talent(talentId).tree === role).sort());
      const places = nodes.map(({ parentElement }) => `${parentElement!.style.left} ${parentElement!.style.top}`);
      expect(new Set(places).size).toBe(places.length);
    }
  });

  it('stands each talent that needs another where the line between them reaches it, a row under it or right after it', () => {
    const across = (place: HTMLElement): number => Number(/\+ (-?[\d.]+)px/.exec(place.style.left)![1]);
    for (const role of ['fighter', 'healer', 'mystic'] as const) {
      const { hud, $ } = makeHUD();
      hud.renderTalents({
        progression: { ...NO_PROGRESSION_MESSAGE, level: 1, experience: 0, role, talents: [] },
        bonuses: NO_SET_BONUSES,
        inFight: false,
        unplaced: undefined,
      });
      const placeOf = (talentId: string): HTMLElement => $(`[data-talent="${talentId}"]`).parentElement!;
      for (const talentId of TALENT_IDS.filter((id) => talent(id).tree === role)) {
        const needs = talent(talentId).needs;
        if (needs === undefined) continue;
        const [from, to] = [placeOf(needs.talentId), placeOf(talentId)];
        const beside = from.style.top === to.style.top;
        expect([talentId, across(to) - across(from), parseFloat(to.style.top) - parseFloat(from.style.top)]).toEqual([
          talentId,
          beside ? 82 : 0,
          beside ? 0 : parseFloat(from.style.height),
        ]);
      }
    }
  });

  it("says in a talent's tip what each rank does and why it cannot be learned, else how to learn it, and nothing is learned in a fight", () => {
    const { hud, $ } = makeHUD();
    const tipOf = (talentId: string): (string | null)[] | undefined => {
      hover($(`[data-talent="${talentId}"]`));
      return tipSays(hud.root);
    };
    hud.openWindow('talents');
    hud.renderTalents({ progression: fighter({ 'true-aim': 1 }), bonuses: NO_SET_BONUSES, inFight: false, unplaced: undefined });
    expect(tipOf('rally')).toEqual([
      'Rally',
      '0/3',
      '10 Spirit',
      'Instant',
      '30 s cooldown',
      'You and dreamers up to 12 m around you',
      'Shout to steady yourself and every dreamer who hears you. For 4 s after, their swings cost no Balance and never stumble.',
      '1Gives 20 Balance.',
      '230.',
      '340.',
      'Needs Balance Recovery.',
    ]);
    expect(tipOf('momentum')?.slice(-2)).toEqual(['Either this or True Aim.', 'You chose True Aim. Pugnax resets your talents for 600c.']);
    expect(tipOf('follow-through')).toEqual([
      'Follow-Through',
      '0/3',
      '1The pause between swings is 10% shorter.',
      '220% shorter.',
      '330% shorter.',
      'Click to learn.',
    ]);
    expect($('[data-talent="follow-through"]').classList.contains('tw__node--open')).toBe(true);

    hud.renderTalents({ progression: fighter({ 'true-aim': 1 }), bonuses: NO_SET_BONUSES, inFight: true, unplaced: undefined });
    expect(tipOf('follow-through')?.at(-1)).toBe('Not while a nightmare fights you.');
    expect($('[data-talent="follow-through"]').classList.contains('tw__node--open')).toBe(false);
  });

  it('flashes a rank learned while the window shows, and none learned while it was closed', () => {
    const { hud, $ } = makeHUD();
    const flashing = (): (string | undefined)[] =>
      [...$('.hud-window--talents').querySelectorAll<HTMLElement>('.tw__node--learned')].map((node) => node.dataset['talent']);
    const render = (progression: ProgressionMessage): void => hud.renderTalents({ progression, bonuses: NO_SET_BONUSES, inFight: false, unplaced: undefined });
    render(fighter());
    render(fighter({ rally: 1 }));
    expect(flashing()).toEqual([]);
    hud.openWindow('talents');
    render(fighter({ rally: 1, 'follow-through': 1 }));
    expect(flashing()).toEqual(['follow-through']);
  });
});

describe('the paths and the ability book', () => {
  /** A level-12 Fighter on the path, or none, holding Strike and Lunge, Brace, and Rally, with the bar's places. */
  const fighterOn = (spec: Spec | undefined, bar: (AbilityId | undefined)[], talents: Record<string, number> = {}): ProgressionMessage => ({
    ...NO_PROGRESSION_MESSAGE,
    level: 12,
    experience: 0,
    role: 'fighter',
    ...(spec === undefined ? {} : { spec }),
    talents: Object.entries({ strike: 1, lunge: 1, brace: 1, rally: 1, ...talents }).map(([talentId, rank]) => ({ talentId, rank })),
    bar: barMessage(bar),
  });

  /** The HUD with the Talents window open on its Abilities tab, the bar on the belt, each of its five places a 48 px square 60 px apart. */
  function book(progression: ProgressionMessage, inFight = false, coarse = false) {
    const made = makeHUD(coarse);
    const { hud, $ } = made;
    hud.openWindow('talents');
    $<HTMLButtonElement>('.hud-window--talents [data-tab="abilities"]').click();
    const show = (shown: ProgressionMessage, fight: boolean): void => {
      hud.renderAbilities(barOf(shown.bar).map((abilityId) => (abilityId === undefined ? undefined : ready(abilityId))));
      hud.renderTalents({ progression: shown, bonuses: NO_SET_BONUSES, inFight: fight, unplaced: undefined });
      hud.root.querySelectorAll<HTMLElement>('[data-bar-place]').forEach((slot) => {
        const index = Number(slot.dataset['barPlace']);
        slot.getBoundingClientRect = () => new DOMRect(400 + 60 * index, 800, 48, 48);
      });
    };
    show(progression, inFight);
    const slot = (index: number): HTMLElement => $(`[data-bar-place="${index}"]`);
    const row = (abilityId: AbilityId): HTMLElement => $(`.tw__row[data-ability="${abilityId}"]`);
    /** A mouse taking what `from` holds and letting it go at the point. */
    const drag = (from: Element, to: { x: number; y: number }, init: { pointerType?: string; shiftKey?: boolean } = {}): void => {
      const held = { pointerType: 'mouse', ...init };
      point(from, 'pointerdown', { ...held, clientX: 10, clientY: 10 });
      point(from, 'pointermove', { ...held, clientX: to.x, clientY: to.y });
      point(from, 'pointerup', { ...held, clientX: to.x, clientY: to.y });
    };
    const over = (index: number): { x: number; y: number } => ({ x: 424 + 60 * index, y: 824 });
    return { ...made, show, slot, row, drag, over };
  }

  it("shows the path's tree on the right once taken, with what comes with it held already, and the two paths before", () => {
    const { hud, $ } = makeHUD();
    hud.openWindow('talents');
    hud.renderTalents({ progression: fighterOn(undefined, []), bonuses: NO_SET_BONUSES, inFight: false, unplaced: undefined });
    const window = $('.hud-window--talents');
    expect([...window.querySelectorAll('.tw__path .tw__path-name')].map((node) => node.textContent)).toEqual(['Shieldbearer', 'Twinblade']);
    expect([...window.querySelectorAll('[data-path="fighter-blades"] .tw__sig-text > span')].map((node) => node.textContent)).toEqual([
      'Flurry',
      'Second Blade',
    ]);

    hud.renderTalents({
      progression: fighterOn('fighter-blades', [], { 'alternating-hands': 1 }),
      bonuses: NO_SET_BONUSES,
      inFight: false,
      unplaced: undefined,
    });
    expect([...window.querySelectorAll('.tw__head strong')].map((node) => node.textContent)).toEqual(['Fighter', 'Twinblade']);
    expect([...window.querySelectorAll('.tw__head .tw__points')].map((node) => node.textContent)).toEqual(['6 points to spend', '1 point to spend']);
    const nodes = [...window.querySelectorAll<HTMLElement>('[data-talent]')].map((node) => node.dataset['talent']);
    expect(nodes.filter((talentId) => talent(talentId as TalentId).tree === 'fighter-blades').sort()).toEqual(
      TALENT_IDS.filter((talentId) => talent(talentId).tree === 'fighter-blades').sort(),
    );
    const granted = window.querySelectorAll<HTMLElement>('.tw__node--granted');
    expect([...granted].map((node) => node.getAttribute('aria-label'))).toEqual(['Flurry', 'Second Blade']);
    hover(granted[0]!);
    expect(tipSays(hud.root)?.at(-1)).toBe('Comes with being a Twinblade.');
  });

  it("stands a row's words over the frame of an either-or in it, whose top is the row's line", () => {
    const { $ } = book(fighterOn('fighter-blades', []));
    const parts = [...$('.hud-window--talents').querySelectorAll('.tw__either, .tw__gate-text')];
    const over = [...$('.hud-window--talents').querySelectorAll<HTMLElement>('.tw__either')].map((frame) => {
      const line = parts[parts.indexOf(frame) + 1]?.parentElement;
      return [line?.className, line?.style.top === frame.style.top];
    });
    expect(over).toEqual([
      ['tw__gate tw__gate--shut', true],
      ['tw__gate tw__gate--shut', true],
      ['tw__gate tw__gate--shut', true],
    ]);
  });

  it('lists the abilities the path and the role give, with where each stands on the bar, or that it is not learned', () => {
    const { $, show } = book(fighterOn('fighter-blades', [undefined, 'brace', 'flurry', undefined, undefined]));
    const rows = [...$('.tw__book').querySelectorAll('.tw__row')].map((row) => [
      row.querySelector('strong')!.textContent,
      row.querySelector('.tw__where')!.textContent,
    ]);
    expect(rows).toEqual([
      ['Flurry', '4'],
      ['Lunge', 'Not on a slot'],
      ['Brace', '3'],
      ['Rally', 'Not on a slot'],
      ['Cleave', 'Not learned'],
      ['Challenge', 'Not learned'],
    ]);
    const headings = () => [...$('.tw__book').querySelectorAll('h3')].map((node) => node.textContent);
    expect(headings()).toEqual(['Twinblade', 'Fighter']);
    // With the role's alone, no heading tells them apart.
    show(fighterOn(undefined, []), false);
    expect(headings()).toEqual([]);
  });

  it("gives an ability's cost and cooldown by the steps of the set worn", () => {
    const { hud, $ } = makeHUD();
    hud.openWindow('talents');
    const progression = fighterOn('fighter-blades', []);
    const lungeFacts = (worn: ItemInstance[]): (string | null)[] | undefined => {
      const bonuses = countingSetBonuses(carrying({ worn }).equipped, { role: 'fighter', spec: 'fighter-blades', level: progression.level });
      hud.renderTalents({ progression, bonuses, inFight: false, unplaced: undefined });
      hover($('[data-talent="lunge"]'));
      return tipSays(hud.root)?.slice(2, 5);
    };
    // The Twinblade's four Crypt Warden pieces cut Lunge, which the Fighter's own line does only at six.
    expect(lungeFacts(setOf(4, 'fighter'))).toEqual(['6 Spirit', 'Instant', '6.67 s cooldown']);
    expect(lungeFacts([])).toEqual(['12 Spirit', 'Instant', '10 s cooldown']);
  });

  it("badges the Talents button with the points left in the role's tree and the tree of the path in use, and hides it at none", () => {
    const { hud, button } = makeHUD();
    const badge = () => button('Talents').querySelector('.hud-badge')!;
    // Level 12 gives 9 role points and 2 for each path: 3 role points and a Shieldbearer's are spent.
    hud.renderTalents({ progression: fighterOn('fighter-tank', [], { riposte: 1 }), bonuses: NO_SET_BONUSES, inFight: false, unplaced: undefined });
    expect([badge().textContent, badge().classList.contains('hidden')]).toEqual(['7', false]);
    hud.renderTalents({ progression: { ...fighterOn(undefined, []), level: 4 }, bonuses: NO_SET_BONUSES, inFight: false, unplaced: undefined });
    expect(badge().classList.contains('hidden')).toBe(true);
  });

  it('puts an ability dragged from the book on a slot, swaps two slots, and clears one dragged off', () => {
    const { row, slot, drag, over, named } = book(fighterOn(undefined, ['lunge', 'brace', undefined, undefined, undefined]));
    drag(row('rally'), over(3));
    drag(slot(0), over(1));
    drag(slot(1), { x: 100, y: 100 });
    expect(named('onSetBar')).toEqual([
      [['lunge', 'brace', undefined, 'rally', undefined]],
      [['brace', 'lunge', undefined, undefined, undefined]],
      [['lunge', undefined, undefined, undefined, undefined]],
    ]);
  });

  it('lifts an ability off a slot only with Shift held once Talents is closed, and else leaves the press to use it', () => {
    const { hud, slot, drag, over, named } = book(fighterOn(undefined, ['lunge', 'brace', undefined, undefined, undefined]));
    hud.closeWindow('talents');
    drag(slot(0), { x: 100, y: 100 });
    slot(0).click();
    expect([named('onSetBar'), named('onUseAbility')]).toEqual([[], [['lunge']]]);

    drag(slot(0), over(1), { shiftKey: true });
    drag(slot(1), { x: 100, y: 100 }, { shiftKey: true });
    expect(named('onSetBar')).toEqual([[['brace', 'lunge', undefined, undefined, undefined]], [['lunge', undefined, undefined, undefined, undefined]]]);
  });

  it('shows the open hand and, from the press, the fist where a drag takes an ability along: in the book, and on a slot with Talents open or Shift held', () => {
    const { hud, row, slot } = book(fighterOn(undefined, ['lunge', undefined, undefined, undefined, undefined]));
    const open = (node: HTMLElement): boolean => node.classList.contains('cursor-open');
    const fist = (): boolean => document.documentElement.classList.contains('hud-grabbing');
    const pressed = (node: HTMLElement, init: PointerEventInit = {}): boolean[] => {
      point(node, 'pointerdown', { clientX: 10, clientY: 10, ...init });
      const during = fist();
      point(node, 'pointerup', { clientX: 10, clientY: 10, ...init });
      return [during, fist()];
    };
    expect([open(row('rally')), open(row('cleave')), open(slot(0)), open(slot(1))]).toEqual([true, false, true, false]);
    expect([pressed(row('rally')), pressed(row('cleave')), pressed(slot(0)), pressed(slot(1))]).toEqual([
      [true, false],
      [false, false],
      [true, false],
      [false, false],
    ]);
    // Closing Talents ends a press in the book.
    point(row('rally'), 'pointerdown', { clientX: 10, clientY: 10 });
    hud.closeWindow('talents');
    expect(fist()).toBe(false);
    expect([pressed(slot(0)), pressed(slot(0), { shiftKey: true })]).toEqual([
      [false, false],
      [true, false],
    ]);
  });

  it('picks an ability up from the book, rings every slot in gold, and puts it where a slot is pressed', () => {
    const { hud, $, row, slot, named } = book(fighterOn(undefined, ['lunge', undefined, undefined, undefined, undefined]));
    pointerPress(row('rally'));
    expect($('.tw__how').textContent).toBe('Now click a slot, or press 2 to 6.');
    expect(slot(2).classList.contains('hud-bar-place--fits')).toBe(true);
    pointerPress(slot(2));
    expect(named('onSetBar')).toEqual([[['lunge', undefined, 'rally', undefined, undefined]]]);
    expect(named('onUseAbility')).toEqual([]);
    expect(slot(2).classList.contains('hud-bar-place--fits')).toBe(false);

    pointerPress(row('brace'));
    expect(hud.placePicked(0)).toBe(true);
    expect(named('onSetBar').at(-1)).toEqual([['brace', undefined, undefined, undefined, undefined]]);
    pointerPress(row('rally'));
    expect(hud.escape()).toBe(true);
    expect(hud.placePicked(0)).toBe(false);
  });

  it.each<[string, (hud: GameHUD) => void]>([
    ['the window losing the focus', () => window.dispatchEvent(new Event('blur'))],
    ['the player leaving the world', (hud) => hud.setShown(false)],
  ])('puts an ability carried off a slot back on %s', (_what, end) => {
    const { hud, slot, named } = book(fighterOn(undefined, ['lunge', undefined, undefined, undefined, undefined]));
    point(slot(0), 'pointerdown', { clientX: 10, clientY: 10 });
    point(slot(0), 'pointermove', { clientX: 100, clientY: 100 });
    const ghost = hud.root.querySelector('.hud-ghost--ability')!;
    expect(ghost.classList.contains('hidden')).toBe(false);
    end(hud);
    point(document.body, 'pointerup', { clientX: 100, clientY: 100 });
    expect([named('onSetBar'), ghost.classList.contains('hidden')]).toEqual([[], true]);
  });

  it('moves nothing on the bar in a fight, saying so on the ghost and beside the slot', () => {
    const { hud, row, slot, drag, over, named } = book(fighterOn(undefined, ['lunge', undefined, undefined, undefined, undefined]), true);
    point(row('rally'), 'pointerdown', { clientX: 10, clientY: 10 });
    point(row('rally'), 'pointermove', { ...over(2), clientX: over(2).x, clientY: over(2).y });
    const ghost = hud.root.querySelector('.hud-ghost--ability')!;
    expect(ghost.classList.contains('hud-ghost--refuse')).toBe(true);
    expect(ghost.querySelector('.hud-ghost__caption--refuse')!.textContent).toBe('Not in a fight');
    point(row('rally'), 'pointerup', { clientX: over(2).x, clientY: over(2).y });
    drag(slot(0), { x: 100, y: 100 });
    pointerPress(row('brace'));
    expect(named('onSetBar')).toEqual([]);
    expect(hud.root.querySelector('.hud-notice:not(.hidden)')?.textContent).toBe('Not while a nightmare fights you.');
    expect(named('onRefused').length).toBe(2);
  });

  it("stops a refused drop's timer once the HUD's lifetime ends", () => {
    vi.useFakeTimers();
    try {
      const { hud, row, drag, over, lifetime } = book(fighterOn(undefined, ['lunge', undefined, undefined, undefined, undefined]), true);
      const notice = (): string | null | undefined => hud.root.querySelector('.hud-notice:not(.hidden)')?.textContent;
      drag(row('rally'), over(2));
      expect(notice()).toBe('Not while a nightmare fights you.');
      const timers = vi.getTimerCount();

      lifetime.abort();
      expect(vi.getTimerCount()).toBe(timers - 1);
      const shown = notice();
      vi.advanceTimersByTime(REFUSAL_MS);
      expect(notice()).toBe(shown);
    } finally {
      vi.useRealTimers();
    }
  });

  it('takes an ability from the book, moves it, clears it, and uses none for a finger that carries one, back onto its own slot too', () => {
    const { slot, row, drag, over, named } = book(fighterOn(undefined, ['lunge', 'brace', undefined, undefined, undefined]), false, true);
    const under = vi.spyOn(document, 'elementFromPoint').mockImplementation((x, y) => {
      const at = [0, 1, 2, 3, 4].find((index) => Math.abs(x - over(index).x) <= 24 && Math.abs(y - over(index).y) <= 24);
      return at === undefined ? document.body : slot(at);
    });
    onTestFinished(() => under.mockRestore());
    const touch = { pointerType: 'touch' };
    drag(row('rally').querySelector('.tw__cell')!, over(3), touch);
    drag(slot(0), over(1), touch);
    drag(slot(1), { x: 100, y: 100 }, touch);
    drag(slot(0), over(0), touch);
    expect([named('onSetBar'), named('onUseAbility')]).toEqual([
      [
        [['lunge', 'brace', undefined, 'rally', undefined]],
        [['brace', 'lunge', undefined, undefined, undefined]],
        [['lunge', undefined, undefined, undefined, undefined]],
        [['lunge', 'brace', undefined, undefined, undefined]],
      ],
      [],
    ]);
    // A tap uses it, and one after an ability is picked up in the book puts that there instead.
    point(slot(0), 'pointerdown', { ...touch, clientX: over(0).x, clientY: over(0).y });
    point(slot(0), 'pointerup', { ...touch, clientX: over(0).x, clientY: over(0).y });
    pointerPress(row('rally'), 'touch');
    point(slot(1), 'pointerdown', { ...touch, clientX: over(1).x, clientY: over(1).y });
    point(slot(1), 'pointerup', { ...touch, clientX: over(1).x, clientY: over(1).y });
    expect([named('onSetBar').at(-1), named('onUseAbility')]).toEqual([[['lunge', 'rally', undefined, undefined, undefined]], [['lunge']]]);
  });

  it("drops a finger's ability on the nearest slot within 44 px, and drags it by its glyph alone", () => {
    const { $, row, drag, named } = book(fighterOn(undefined, [undefined, undefined, undefined, undefined, undefined]), false, true);
    expect($('.tw__how').textContent).toBe('Drag an ability onto a slot, or tap it and then the slot.');
    // Beside slot 3, nearer it than slot 4, past the slot's own edge.
    drag(row('lunge').querySelector('.tw__cell')!, { x: 424 + 60 + 26, y: 824 + 20 }, { pointerType: 'touch' });
    drag(row('brace').querySelector('strong')!, { x: 424, y: 824 }, { pointerType: 'touch' });
    drag(row('rally').querySelector('.tw__cell')!, { x: 424, y: 824 + 80 }, { pointerType: 'touch' });
    expect(named('onSetBar')).toEqual([[[undefined, 'lunge', undefined, undefined, undefined]]]);
  });
});

describe("a finger's HUD", () => {
  it('puts the frames in one strip at the top, with the chat and ≡ at its end and the clock under the small map, and the pools on the own frame', () => {
    const { hud, $ } = makeHUD(true);
    const strip = $('.hud-strip');
    expect([...strip.children].map((node) => node.className.split(' ').find((name) => name.startsWith('hud-')))).toEqual([
      'hud-unit',
      'hud-unit',
      'hud-strip__spacer',
      'hud-chat-toggle',
      'hud-sheet-toggle',
    ]);
    expect($('.hud-map').nextElementSibling).toBe($('.hud-clock'));
    expect(hud.root.querySelector('.hud-globe')).toBeNull();
    hud.renderPools(POOLS, 0.5);
    expect([...$('.hud-unit--self').querySelectorAll('.hud-bar:not(.hidden)')].map((bar) => bar.getAttribute('aria-label'))).toEqual([
      'Health 30/60',
      'Spirit 5/10',
    ]);
    hud.renderSelf(HEALER);
    expect([hud.portraits.own.parentElement, hud.portraits.target.parentElement]).toEqual([$('.hud-unit--self'), $('.hud-unit--target')]);
    expect($('.hud-balance .hud-bar__fill').style.width).toBe('25.00%');
  });

  it('stands the open chat on the keyboard at its newest line, and hides nothing once the chat closes, though nothing says the keyboard went', () => {
    const { hud, $ } = makeHUD(true);
    const scrollback = $('.hud-chat .chat-scrollback');
    Object.defineProperty(scrollback, 'scrollHeight', { value: 400 });
    const typing = (): boolean => hud.root.classList.contains('hud--typing');
    hud.setKeyboard({ hiddenFoot: 186, seenHeight: 157 });
    expect(typing()).toBe(false);
    hud.openChat();
    expect(typing()).toBe(true);
    expect(['--hud-hidden-foot', '--hud-seen-height'].map((name) => hud.root.style.getPropertyValue(name))).toEqual(['186px', '157px']);
    hud.closeChat();
    expect(typing()).toBe(false);

    hud.setKeyboard(undefined);
    hud.openChat();
    scrollback.scrollTop = 100;
    hud.setKeyboard({ hiddenFoot: 186, seenHeight: 157 });
    expect([typing(), scrollback.scrollTop]).toEqual([true, 400]);
    // A reader who scrolled back meanwhile stays there as the keyboard goes.
    scrollback.scrollTop = 350;
    hud.setKeyboard(undefined);
    expect([typing(), scrollback.scrollTop]).toEqual([false, 350]);
  });

  it('keeps the chat at its newest line as its lines wrap anew, but for a reader who scrolled back in the open one', () => {
    const resized = watchedSizes();
    const { hud, $ } = makeHUD();
    const scrollback = $('.hud-chat .chat-scrollback');
    const laidOut = { scrollHeight: 400, clientHeight: 100, clientWidth: 300 };
    for (const name of ['scrollHeight', 'clientHeight', 'clientWidth'] as const) Object.defineProperty(scrollback, name, { get: () => laidOut[name] });
    const scrollTo = (top: number): void => {
      scrollback.scrollTop = top;
      scrollback.dispatchEvent(new Event('scroll'));
    };
    /** The browser moves the scroll with the lines and says so before it reports the new width. */
    const wrapAt = (clientWidth: number, scrollHeight: number, top: number): number => {
      Object.assign(laidOut, { clientWidth, scrollHeight });
      scrollTo(top);
      resized(scrollback);
      return scrollback.scrollTop;
    };

    expect(wrapAt(260, 500, 340)).toBe(500);
    hud.openChat();
    expect(wrapAt(240, 600, 420)).toBe(600);
    scrollTo(30);
    expect(wrapAt(220, 700, 40)).toBe(40);
  });

  it('folds the tracker to the quest that last moved, unfolds the rest from "+N more", and gives way to a window', () => {
    const { hud, $ } = makeHUD(true);
    const log: QuestLog = {
      active: [
        { questId: 'restless-graves', progress: [2] },
        { questId: 'cracked-skulls', progress: [1] },
        { questId: 'newcomer-errand', progress: [0, 1, 0, 0, 0] },
      ],
      done: [],
      bounties: [],
    };
    const shownQuests = () =>
      [...$('.hud-tracker__list').children].filter((node) => !node.classList.contains('hidden')).map((node) => node.getAttribute('data-quest'));
    hud.showQuestNews(moved(log.active[1]!));
    hud.renderQuests(log, 1, undefined);
    const fold = $<HTMLButtonElement>('.hud-tracker__fold');
    expect([shownQuests(), fold.textContent, hud.questTracker.folded]).toEqual([['cracked-skulls'], '+2 more', true]);
    fold.click();
    expect([shownQuests(), fold.textContent, hud.questTracker.folded]).toEqual([
      ['cracked-skulls', 'restless-graves', 'newcomer-errand'],
      'Tap to fold',
      false,
    ]);
    fold.click();
    expect(shownQuests()).toEqual(['cracked-skulls']);
    // The heading hides the list and the fold with it.
    $<HTMLButtonElement>('.hud-tracker__head').click();
    expect(fold.classList.contains('hidden')).toBe(true);
    $<HTMLButtonElement>('.hud-tracker__head').click();
    // One quest held has nothing more to unfold.
    hud.renderQuests({ active: [log.active[0]!], done: [], bounties: [] }, 1, undefined);
    expect(fold.classList.contains('hidden')).toBe(true);

    // Folded, it counts all the others held. Unfolding shows the 3 listed and "+N more" for the rest.
    hud.renderQuests({ active: [...log.active, { questId: 'into-the-crypt', progress: [0] }], done: [], bounties: [] }, 1, undefined);
    const more = $('.hud-tracker__more');
    expect([shownQuests(), fold.textContent, more.classList.contains('hidden')]).toEqual([['restless-graves'], '+3 more', true]);
    fold.click();
    expect([shownQuests(), more.classList.contains('hidden'), more.textContent]).toEqual([
      ['restless-graves', 'cracked-skulls', 'newcomer-errand'],
      false,
      '+1 more',
    ]);

    hud.openWindow('players');
    expect($('.hud-tracker').classList.contains('hidden')).toBe(true);
    hud.closeWindow('players');
    hud.setCarrierPanelOpen(BOARD);
    expect($('.hud-tracker').classList.contains('hidden')).toBe(true);
  });

  it('keeps its size in a small window', () => {
    const { hud } = makeHUD(true);
    hud.setViewport(480, 330);
    expect(hud.root.style.getPropertyValue('--hud-scale')).toBe('');
  });

  it('puts slot 1 under the right thumb, slots 2 to 6 on an arc round it, and left of them the pickup, the next target over it and the gaze lock beside it, with no Walk', () => {
    const { hud, $, button, named } = makeHUD(true);
    const orbs = [...$('.hud-thumb').children] as HTMLElement[];
    expect(orbs.map((orb) => orb.className)).toEqual([
      'hud-orb hud-orb--act',
      ...Array(5).fill('hud-orb hud-orb--empty'),
      'hud-orb hud-orb--next-target',
      'hud-orb hud-orb--pickup',
      'hud-orb hud-orb--lock',
    ]);
    expect(orbs.slice(1, 6).map((orb) => orb.textContent)).toEqual(['2', '3', '4', '5', '6']);
    const at = (orb: HTMLElement) => ({ x: Number.parseFloat(orb.style.left), y: Number.parseFloat(orb.style.top) });
    const [act, , , , , , nextTarget, pickup, lock] = orbs.map(at);
    for (const orb of orbs.slice(1, 6)) expect(Math.hypot(at(orb).x - act!.x, at(orb).y - act!.y)).toBeCloseTo(106, 3);
    expect([nextTarget!.x, nextTarget!.y < pickup!.y, lock!.y, lock!.x < pickup!.x]).toEqual([pickup!.x, true, pickup!.y, true]);

    // Each stands clear of the rest, whole in the corner's box.
    const sized = (name: string): number => Number.parseFloat(hud.root.style.getPropertyValue(name));
    const css = readFileSync(resolve(WEB_ROOT, 'src/ui/hud.css'), 'utf8');
    const slotOne = Number(/\n\.hud-orb--act \{\s*width: (\d+)px;/.exec(css)?.[1]);
    const placed = orbs.map((orb, index) => ({ ...at(orb), size: index === 0 ? slotOne : sized('--hud-orb') }));
    const crowded = placed.flatMap((a, index) => placed.slice(index + 1).filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < (a.size + b.size) / 2));
    const outside = placed.filter(
      ({ x, y, size }) => Math.min(x, y) < size / 2 || x + size / 2 > sized('--hud-thumb-width') || y + size / 2 > sized('--hud-thumb-height'),
    );
    expect([crowded, outside]).toEqual([[], []]);
    for (const orb of orbs) expect(hud.occluders).toContain(orb);

    button('Next target').click();
    button('Pick up').click();
    expect([named('onNextTarget'), named('onPickUp')]).toEqual([[[]], [[]]]);
    hud.renderSlotOne(false, 'mend', false, undefined);
    expect(orbs[0]!.getAttribute('aria-label')).toBe('Mend');
    expect(hud.root.querySelector('.hud-menu, button[aria-label="Walk"]')).toBeNull();
  });

  it('leaves whom the target is after what the strip has left, and the fallen notice clear of its icons', () => {
    const css = readFileSync(resolve(WEB_ROOT, 'src/ui/hud.css'), 'utf8');
    const px = (pattern: RegExp): number => Number(pattern.exec(css)?.[1]);
    const gap = px(/\n\.hud-strip \{[^}]*gap: (\d+)px;/);
    const icons = 2 * (gap + px(/\n\.hud-chat-toggle \{\s*width: (\d+)px;/));
    const own = px(/--somnio-self-frame-width: (\d+)px;/);
    const target = px(/\n\.hud--coarse \.hud-unit--target \{\s*width: (\d+)px;/);
    const beside = px(/\n\.hud--coarse \.hud-tot \{[^}]*left: calc\(100% \+ (\d+)px\);/);
    expect(px(/\n\.hud--coarse \.hud-tot \{[^}]*var\(--hud-map-across\) - (\d+)px\);/)).toBe(own + gap + target + beside + icons);
    expect(px(/--hud-clock-room: calc\(var\(--hud-map-across\) \+ (\d+)px\);/)).toBe(icons);
  });

  it('shows a mouse no next-target or pickup orb, since Tab and G serve it', () => {
    const { hud } = makeHUD();
    expect(hud.root.querySelector('.hud-orb--next-target, .hud-orb--pickup')).toBeNull();
  });

  it("puts an ability's round button at its slot's place on the arc, among what covers the play field", () => {
    const { hud, $, button } = makeHUD(true);
    const empty = [...$('.hud-thumb').children][1] as HTMLElement;
    expect(hud.occluders).toContain(empty);

    hud.renderAbilities([ready('cleave')]);
    const orb = button('Cleave');
    expect([orb.className, orb.querySelector('.hud-slot__key')]).toEqual(['hud-orb hud-orb--ability', null]);
    expect([orb.style.left, orb.style.top]).toEqual([empty.style.left, empty.style.top]);
    expect(hud.occluders).toContain(orb);
    expect(hud.occluders).not.toContain(empty);
  });

  it('opens a sheet from ≡ with Players, Character, Talents, the Quest log, Emotes, the Map, and Settings, and shows one window at a time in its place', () => {
    const { hud, $, button, named } = makeHUD(true);
    const sheet = $('.hud-sheet');
    expect(sheet.classList.contains('hidden')).toBe(true);

    button('Menu').click();
    expect(sheet.classList.contains('hidden')).toBe(false);
    expect(button('Menu').getAttribute('aria-expanded')).toBe('true');
    expect([...sheet.querySelectorAll('button')].map((node) => node.textContent)).toEqual([
      'Players',
      'Character',
      'Talents',
      'Quest log',
      'Emotes',
      'Map',
      'Settings',
    ]);

    const press = (label: string) => [...sheet.querySelectorAll('button')].find((node) => node.textContent === label)!.click();
    press('Players');
    expect([sheet.classList.contains('hidden'), hud.isWindowOpen('players')]).toEqual([true, true]);
    button('Menu').click();
    press('Character');
    expect([hud.isWindowOpen('players'), hud.isWindowOpen('character')]).toEqual([false, true]);
    button('Menu').click();
    press('Talents');
    expect([hud.isWindowOpen('character'), hud.isWindowOpen('talents')]).toEqual([false, true]);
    button('Menu').click();
    press('Quest log');
    expect([hud.isWindowOpen('talents'), hud.isWindowOpen('quests')]).toEqual([false, true]);
    button('Menu').click();
    press('Emotes');
    expect([hud.isWindowOpen('quests'), hud.isWindowOpen('emotes')]).toEqual([false, true]);
    button('Menu').click();
    press('Map');
    expect([hud.isWindowOpen('emotes'), hud.isWindowOpen('map')]).toEqual([false, true]);
    button('Menu').click();
    press('Settings');
    expect(named('onOpenSettings')).toEqual([[]]);
    expect(sheet.classList.contains('hidden')).toBe(true);
  });

  /** The Emotes window's places for a body that stands as `posture` says, with no other dreamer targeted. */
  const ownPlaces = (posture: Posture | undefined): ReturnType<typeof emoteChoices> =>
    emoteChoices(posture, false, {
      targetName: undefined,
      holding: false,
      following: false,
      state: () => ({ refusal: 'target', readyAtMs: undefined }),
      follow: { refusal: 'target', readyAtMs: undefined },
      nowMs: 0,
    });

  /** The emotes' places in the Emotes window, with Stand up in `standing`'s place when given. */
  const emotePlaces = (standing?: string): string[] =>
    ['Wave', 'Cheer', 'Bow', 'Salute', 'Point', 'Laugh', 'Cry', 'Dance', 'Kneel', 'Sit', 'Lie down', 'Push-ups', 'Sit-ups'].map((label) =>
      label === standing ? 'Stand up' : label,
    );

  it('offers the emotes in a window of three columns that follows how the body stands, and keeps it open on a tap', () => {
    const { hud, $, button, named } = makeHUD(true);
    hud.renderEmotes(ownPlaces(undefined));
    hud.openWindow('emotes', true);
    const window = $('.hud-window--emotes');
    const choices = (): string[] => [...window.querySelectorAll('.hud-emote')].map((node) => node.textContent ?? '');
    expect([window.classList.contains('hidden'), window.getAttribute('aria-label')]).toEqual([false, 'Emotes']);
    expect(choices()).toEqual([...emotePlaces(), 'Sheathe', 'Swap', 'Push', 'Drag', 'Follow']);
    expect(hud.occluders).toContain(window);

    const shown = [...window.querySelectorAll('.hud-emote')];
    hud.renderEmotes(ownPlaces(undefined));
    expectSameElements([...window.querySelectorAll('.hud-emote')], shown);
    [...window.querySelectorAll<HTMLButtonElement>('.hud-emote')].find((node) => node.textContent === 'Wave')!.click();
    expect([named('onEmote'), hud.isWindowOpen('emotes')]).toEqual([[['wave']], true]);

    // Each tile keeps its place: Stand up takes the pose held's, and Sheathe turns to Draw.
    hud.renderEmotes(ownPlaces({ pose: 'lying', sheathed: true }));
    expect(choices()).toEqual([...emotePlaces('Lie down'), 'Draw', 'Swap', 'Push', 'Drag', 'Follow']);
    expect(window.querySelector('.hud-emote--stand')?.textContent).toBe('Stand up');
    // A seat is no pose an emote takes, so Stand up takes Sit's place.
    hud.renderEmotes(ownPlaces({ pose: 'seated', seat: { sector: 'Inn', placementId: 'chair-1', place: 0 } }));
    expect(choices()).toEqual([...emotePlaces('Sit'), 'Sheathe', 'Swap', 'Push', 'Drag', 'Follow']);

    button('Close Emotes').click();
    expect(hud.isWindowOpen('emotes')).toBe(false);
  });

  it("closes its window as a carrier's panel opens, and tells of a window opening while the panel is open", () => {
    const { hud, named } = makeHUD(true);
    hud.openWindow('quests');
    hud.setCarrierPanelOpen(BOARD);
    expect([hud.isWindowOpen('quests'), hud.fitsBeside('quests', BOARD)]).toEqual([false, false]);
    hud.openWindow('character');
    expect([hud.isWindowOpen('character'), named('onWindowOpened'), named('onWindowClosed')]).toEqual([true, [['quests'], ['character']], [['quests']]]);
  });

  it('closes the sheet on Escape before the window under it', () => {
    const { hud, button } = makeHUD(true);
    hud.openWindow('players');
    button('Menu').click();
    expect(hud.escape()).toBe(true);
    expect([button('Menu').getAttribute('aria-expanded'), hud.isWindowOpen('players')]).toEqual(['false', true]);
    expect(hud.escape()).toBe(true);
    expect(hud.isWindowOpen('players')).toBe(false);
  });

  it('keeps the chat behind an icon, its newest lines peeking above it, and opens it as a panel with a ✕', () => {
    const { hud, $, button } = makeHUD(true);
    hud.renderChat([
      { kind: 'joined', playerName: 'A' },
      { kind: 'joined', playerName: 'B' },
      { kind: 'joined', playerName: 'C' },
    ]);
    expect([...$('.hud-chat-peek__rows').children].map((line) => line.textContent)).toEqual([
      'A entered the game.',
      'B entered the game.',
      'C entered the game.',
    ]);
    const css = readFileSync(resolve(WEB_ROOT, 'src/ui/hud.css'), 'utf8');
    expect(css).toMatch(/\n\.hud-chat-peek__rows \{[^}]*max-height: calc\(2 \* var\(--chat-line-height\)\);\s*overflow: hidden;/);
    expect(css).toMatch(/\n\.chat-line \{[^}]*line-height: var\(--chat-line-height\);/);
    const panel = $('.hud-chat');
    expect(panel.classList.contains('hidden')).toBe(true);

    button('Chat').click();
    expect([panel.classList.contains('hidden'), $('.hud-chat-peek').classList.contains('hidden'), document.activeElement === hud.chatInput]).toEqual([
      false,
      true,
      true,
    ]);
    button('Close Chat').click();
    expect([panel.classList.contains('hidden'), hud.chatOpen, document.activeElement === hud.chatInput]).toEqual([true, false, false]);

    clock += CHAT_IDLE_MS + 1;
    hud.tick(clock, { worldSeconds: undefined, place: undefined });
    expect($('.hud-chat-peek').classList.contains('hud-chat--idle')).toBe(true);
  });
});

describe("the HUD's tip", () => {
  it('shows at once over an ability: its name, key, cost in Spirit, timing and reach at the rank held, what it teaches, and why it waits', () => {
    const { hud, button } = makeHUD();
    hud.renderAbilities([{ ...ready('deep-mend', 2), refusal: 'cost' }]);
    const slot = button('Deep Mend');
    hover(slot.querySelector('.hud-picture')!);

    const tip = hud.root.querySelector<HTMLElement>('[role="tooltip"]')!;
    expect(tipSays(hud.root)).toEqual([
      'Deep Mend',
      '2',
      '18 Spirit',
      '1.35 s channel',
      '6 s cooldown',
      'The dreamer you target, up to 5 m away, or yourself',
      'Stand still and pour out a deep mend. Moving breaks it off.',
      '45 Health after 1.35 s.',
      'Not enough Spirit',
    ]);
    expect(tip.querySelector('.hud-tip__fact')?.className).toBe('hud-tip__fact hud-tip__fact--spirit');
    expect(slot.getAttribute('aria-describedby')).toBe(tip.id);

    // An ability that strikes says it as slot 1 does.
    hud.renderAbilities([{ ...ready('dream-bolt', 2), refusal: 'striking' }]);
    const bolt = button('Dream-Bolt');
    hover(bolt.querySelector('.hud-picture')!);
    expect([tipSays(hud.root)?.at(-1), bolt.disabled]).toEqual(['Not while a quest forbids striking', true]);
    hud.renderAbilities([ready('deep-mend', 2)]);
    hover(button('Deep Mend').querySelector('.hud-picture')!);

    // Waiting only on its own cooldown, it counts down to ready.
    hud.renderAbilities([{ ...ready('deep-mend', 2), cooldown: { startedAtMs: 0, endsAtMs: 4200, global: false } }]);
    hud.tick(clock, NO_CLOCK);
    expect(tipSays(hud.root)?.at(-1)).toBe('Ready in 4 s');
    clock = 2300;
    hud.tick(clock, NO_CLOCK);
    expect(tipSays(hud.root)?.at(-1)).toBe('Ready in 2 s');

    // A Fighter's ability spends Spirit too, lands at once, and names what it needs in hand.
    hud.renderAbilities([{ ...ready('cleave'), refusal: 'hand' }]);
    hover(button('Cleave'));
    expect(tipSays(hud.root)?.slice(2, 6)).toEqual(['16 Spirit', 'Instant', '3 s cooldown', 'Nightmares in reach, in front of you']);
    expect(tipSays(hud.root)?.at(-1)).toBe('Needs a weapon or an empty main hand');

    // The set worn shortens what its steps change: the Fighters' six pieces Lunge's cooldown and cost, the Healers' four Deep Mend's channel.
    hud.renderAbilities([
      ready('lunge', 1, countingSetBonuses(carrying({ worn: setOf(6, 'fighter') }).equipped, { role: 'fighter', spec: undefined, level: 1 })),
    ]);
    hover(button('Lunge'));
    expect(tipSays(hud.root)?.slice(2, 5)).toEqual(['6 Spirit', 'Instant', '6.67 s cooldown']);
    hud.renderAbilities([
      ready('deep-mend', 2, countingSetBonuses(carrying({ worn: setOf(4, 'healer') }).equipped, { role: 'healer', spec: undefined, level: 1 })),
    ]);
    hover(button('Deep Mend'));
    expect(tipSays(hud.root)?.slice(2, 5)).toEqual(['18 Spirit', '0.9 s channel', '6 s cooldown']);
  });

  it('warns that a wall is in the way of a leap it cuts off', () => {
    const { hud, button } = makeHUD();
    hud.renderAbilities([{ ...ready('lunge'), refusal: 'wall' }]);
    hover(button('Lunge'));
    expect(hud.root.querySelector('.hud-tip__warning')?.textContent).toBe('A wall is in the way.');
  });

  it("gives an area ability round dreamers its reach center to center, the rule's own number, and one round nightmares its reach beyond contact", () => {
    const { hud, button } = makeHUD();
    hud.renderAbilities([ready('radiance'), ready('veil'), ready('challenge')]);
    hover(button('Radiance'));
    expect(tipSays(hud.root)).toContain('You and dreamers up to 5 m around you');
    hover(button('Veil'));
    expect(tipSays(hud.root)).toContain('You and dreamers up to 5 m around you');
    hover(button('Challenge'));
    expect(tipSays(hud.root)).toContain('Nightmares up to 5 m around you');
  });

  it("says what a path's ability does on its slot, with its reach as the build's talents make it and what it needs in hand", () => {
    const { hud, button } = makeHUD();
    hud.renderAbilities([
      { ...ready('shield-wall'), used: abilityAt('shield-wall', [{ talentId: 'broad-wall', rank: 1 }]), refusal: 'hand' },
      ready('flurry'),
      ready('shared-light'),
      ready('moonstrike'),
      ready('creeping-dark'),
    ]);
    hover(button('Shield Wall'));
    expect(tipSays(hud.root)?.slice(5)).toEqual([
      'You and dreamers up to 6 m around you',
      'Everyone it covers takes 30% less harm for 6 s.',
      'Needs a shield in your off hand',
    ]);
    hover(button('Flurry'));
    expect(tipSays(hud.root)?.slice(5)).toEqual(['Yourself', 'Both hands swing a ninth faster for 6 s.']);
    hover(button('Shared Light'));
    expect(tipSays(hud.root)?.slice(5)).toEqual([
      'The dreamer you target, up to 5 m away, or yourself',
      'Mend your target and the two most hurt within 6 m of them, 50 Health each.',
    ]);
    hover(button('Moonstrike'));
    expect(tipSays(hud.root)?.slice(5)).toEqual([
      'The nightmare you target, in reach',
      'One blow for 2.3 times the harm, which mends the most hurt dreamer near you by all of it.',
    ]);
    hover(button('Creeping Dark'));
    expect(tipSays(hud.root)?.slice(5)).toEqual(['The nightmare you target, up to 8 m away', 'It takes 312 harm over 12 s.']);
  });

  it("says each rank of every talent, a line a rank, and what every path's ability does, each in the reader's words", () => {
    for (const talentId of TALENT_IDS) {
      const lines = talentRankLines(talentId);
      expect(lines, talentId).toHaveLength(talent(talentId).maxRank);
      for (const line of lines) expect(line, talentId).toMatch(/^[A-Z0-9].*\.$/);
    }
    expect(talentRankLines('broad-wall')).toEqual(['Shield Wall reaches 6 m, as far as a Mystic stands.', '8 m.']);
    expect(talentRankLines('running-start')).toEqual(['A Lunge starts a Flurry for 1.5 s as you arrive.', 'For 3 s.']);
    expect(talentRankLines('overflow')).toEqual(['Mending past full Health becomes a shield of up to 10 for 8 s.', 'Up to 20.']);
    expect(talentRankLines('gift-of-the-dark')).toEqual(['Each Creeping Dark gives you 1 Spirit every 3 s.', 'Every 2 s.']);
    for (const abilityId of Object.keys(ABILITIES) as AbilityId[]) {
      expect(pathAbilitySays(abilityId) === undefined, abilityId).toBe(abilityTalent(abilityId) !== undefined);
    }
  });

  it('names slot 1, Walk, and an empty slot with their keys, Walk with whether the player runs or walks, and an effect with what it does and its seconds left', () => {
    const { hud, $, button } = makeHUD();
    hud.renderSlotOne(false, 'attack', false, undefined);
    hover($('.hud-slot--act'));
    expect(tipSays(hud.root)).toEqual(['Attack', '1']);
    hover(button('Walk'));
    expect(tipSays(hud.root)).toEqual(['Walk', 'R', 'You run. Press to walk instead.']);
    hud.renderWalk(true);
    hud.tick(clock, NO_CLOCK);
    expect(tipSays(hud.root)).toEqual(['Walk', 'R', 'You walk. Press again to run.']);
    hover($('.hud-slot--empty'));
    expect(tipSays(hud.root)).toEqual(['Empty slot', '2', 'Put an ability here from Talents, under Abilities.']);

    hud.renderSelf({ ...HEALER, effects: [{ effectId: 'renewing', endsAtMs: 9200 }] });
    hover($('.hud-effect .hud-picture'));
    expect(tipSays(hud.root)).toEqual(['Renewing', '9s', 'Mends a little every second.']);
    const tip = hud.root.querySelector('[role="tooltip"]');
    clock = 3200;
    hud.tick(clock, NO_CLOCK);
    expect(tipSays(hud.root)).toEqual(['Renewing', '6s', 'Mends a little every second.']);
    expect(hud.root.querySelector('[role="tooltip"]')).toBe(tip);
  });

  it('says in red why slot 1 cannot attack the nightmare targeted, looking like Attack there, and drops the reason once it can', () => {
    const { hud, $ } = makeHUD();
    const slot = $<HTMLButtonElement>('.hud-slot--act');
    hud.renderSlotOne(false, 'mend', false, undefined);
    hud.renderSlotOne(false, undefined, false, 'striking');
    hover(slot);
    expect([tipSays(hud.root), slot.disabled, slot.dataset['look']]).toEqual([['Attack', '1', 'Not while a quest forbids striking'], true, 'attack']);
    expect(hud.root.querySelector('.hud-tip__warning')).not.toBeNull();
    hud.renderSlotOne(false, undefined, false, 'hand');
    hud.tick(clock, NO_CLOCK);
    expect(tipSays(hud.root)).toEqual(['Attack', '1', 'Needs a weapon or an empty main hand']);
    hud.renderSlotOne(false, 'attack', false, undefined);
    hud.tick(clock, NO_CLOCK);
    expect([tipSays(hud.root), slot.disabled]).toEqual([['Attack', '1'], false]);
  });

  it('hides when the pointer leaves, presses, or scrolls, when its part goes, and when the HUD hides', () => {
    const { hud, $, button } = makeHUD();
    hud.renderAbilities([ready('brace')]);
    const slot = button('Brace');
    const picture = slot.querySelector('.hud-picture')!;

    hover(picture);
    // Moving within the part keeps it.
    point(picture, 'pointerout', { relatedTarget: slot });
    expect(tipSays(hud.root)?.[0]).toBe('Brace');
    point(slot, 'pointerout', { relatedTarget: $('.hud-slots') });
    expect(tipSays(hud.root)).toBeUndefined();
    expect(slot.hasAttribute('aria-describedby')).toBe(false);

    hover(slot);
    point(slot, 'pointerdown');
    expect(tipSays(hud.root)).toBeUndefined();

    hover(button('Walk'));
    document.dispatchEvent(new Event('scroll'));
    expect(tipSays(hud.root)).toBeUndefined();

    hover(slot);
    hud.renderAbilities([ready('lunge')]);
    hud.tick(clock, NO_CLOCK);
    expect(tipSays(hud.root)).toBeUndefined();

    hover(button('Walk'));
    hud.setShown(false);
    expect(tipSays(hud.root)).toBeUndefined();
  });

  it('shows nothing for a press held from the play field or for a finger passing over', () => {
    const { hud, button } = makeHUD();
    hover(button('Walk'), { buttons: 1 });
    expect(tipSays(hud.root)).toBeUndefined();
    hover(button('Walk'), { pointerType: 'touch' });
    expect(tipSays(hud.root)).toBeUndefined();
  });

  it("shows a finger's tip after a hold, without using what it holds, while a quick tap uses it as ever", () => {
    vi.useFakeTimers();
    try {
      const { hud, button, named } = makeHUD(true);
      hud.renderAbilities([ready('cleave')]);
      const orb = button('Cleave');
      const under = vi.spyOn(document, 'elementFromPoint').mockReturnValue(orb);
      onTestFinished(() => under.mockRestore());
      const tap = (held: number): void => {
        point(orb, 'pointerdown', { pointerType: 'touch' });
        vi.advanceTimersByTime(held);
        point(orb, 'pointerup', { pointerType: 'touch' });
        orb.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      };

      point(orb, 'pointerdown', { pointerType: 'touch' });
      vi.advanceTimersByTime(FINGER_HOLD_MS);
      expect(tipSays(hud.root)?.[0]).toBe('Cleave');
      point(orb, 'pointerup', { pointerType: 'touch' });
      orb.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      expect(tipSays(hud.root)).toBeUndefined();
      expect(named('onUseAbility')).toEqual([]);

      tap(FINGER_HOLD_MS - 50);
      expect(tipSays(hud.root)).toBeUndefined();
      expect(named('onUseAbility')).toEqual([['cleave']]);
    } finally {
      vi.useRealTimers();
    }
  });

  describe('for a finger on what acts as it lifts', () => {
    /** A finger's HUD with Cleave and Brace on slots 2 and 3, and what lies under a finger, by default what it landed on. */
    function fingers() {
      vi.useFakeTimers();
      onTestFinished(() => void vi.useRealTimers());
      const made = makeHUD(true);
      made.hud.renderAbilities([ready('cleave'), ready('brace')]);
      const under = vi.spyOn(document, 'elementFromPoint');
      onTestFinished(() => under.mockRestore());
      const down = (node: Element, pointerId = 1) => point(node, 'pointerdown', { pointerType: 'touch', pointerId });
      const up = (node: Element, pointerId = 1, over: Element = node) => {
        under.mockReturnValue(over);
        point(node, 'pointerup', { pointerType: 'touch', pointerId });
      };
      const nativeClick = (node: Element, pointerId = 1) => clickOf(node, pointerId);
      return { ...made, under, down, up, nativeClick, used: () => made.named('onUseAbility').map(([abilityId]) => abilityId) };
    }

    it.each([false, true])('presses once on a tap and not after a hold, with a click of the browser after it or without (%s)', (clicks) => {
      const { button, down, up, nativeClick, used } = fingers();
      const orb = button('Cleave');
      const press = (heldMs: number): void => {
        down(orb);
        vi.advanceTimersByTime(heldMs);
        up(orb);
        if (clicks) nativeClick(orb);
      };
      press(FINGER_HOLD_MS - 50);
      expect(used()).toEqual(['cleave']);
      press(FINGER_HOLD_MS);
      expect(used()).toEqual(['cleave']);
      press(0);
      expect(used()).toEqual(['cleave', 'cleave']);
    });

    it('presses nothing for a finger that lifts off the button, over another one, or that the browser took', () => {
      const { $, button, down, up, used } = fingers();
      const orb = button('Cleave');
      for (const over of [$('.hud-thumb'), button('Brace')]) {
        down(orb);
        up(orb, 1, over);
      }
      down(orb);
      point(orb, 'pointercancel', { pointerType: 'touch' });
      expect(used()).toEqual([]);
    });

    it('presses each of two at once by its own finger, whichever clicks the browser makes, and neither for a tip the other cut short', () => {
      const { hud, button, down, up, nativeClick, used } = fingers();
      const [cleave, brace] = [button('Cleave'), button('Brace')];
      down(cleave, 1);
      down(brace, 2);
      up(cleave, 1);
      up(brace, 2);
      nativeClick(brace, 2);
      nativeClick(cleave, 1);
      expect(used()).toEqual(['cleave', 'brace']);

      down(cleave, 1);
      vi.advanceTimersByTime(FINGER_HOLD_MS);
      expect(tipSays(hud.root)?.[0]).toBe('Cleave');
      down(brace, 2);
      expect(tipSays(hud.root)).toBeUndefined();
      up(cleave, 1);
      up(brace, 2);
      expect(used()).toEqual(['cleave', 'brace', 'brace']);
    });

    it('leaves a pen, a mouse, and what is not under a thumb to the browser', () => {
      const { button, down, up, used, under } = fingers();
      const orb = button('Cleave');
      under.mockReturnValue(orb);
      for (const pointerType of ['pen', 'mouse']) {
        point(orb, 'pointerdown', { pointerType });
        point(orb, 'pointerup', { pointerType });
      }
      down(button('Menu'));
      up(button('Menu'));
      expect([used(), button('Menu').getAttribute('aria-expanded')]).toEqual([[], 'false']);
    });

    it("opens the big map from the small one, and keeps it open as the browser's click then lands on its ✕", () => {
      const { hud, $, button, down, up, nativeClick } = fingers();
      down($('.hud-map'));
      up($('.hud-map'));
      expect(hud.isWindowOpen('map')).toBe(true);
      nativeClick(button('Close Map'));
      expect(hud.isWindowOpen('map')).toBe(true);
    });

    it("presses nothing with the browser's click for a finger that lifted beside the button, and swallows no later tap and no keyboard's click for it", () => {
      const { $, button, down, up, nativeClick, used } = fingers();
      const [cleave, brace, menu] = [button('Cleave'), button('Brace'), button('Menu')];
      const liftBeside = (): void => {
        down(cleave);
        up(cleave, 1, $('.hud-thumb'));
      };
      liftBeside();
      nativeClick(cleave);
      expect(used()).toEqual([]);

      // The browser makes no click for these.
      liftBeside();
      cleave.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }));
      expect(used()).toEqual(['cleave']);
      liftBeside();
      down(brace, 2);
      up(brace, 2);
      nativeClick(brace, 2);
      expect(used()).toEqual(['cleave', 'brace']);
      liftBeside();
      down(menu, 3);
      up(menu, 3);
      nativeClick(menu, 3);
      expect(menu.getAttribute('aria-expanded')).toBe('true');
    });

    it("presses a button once though the browser's click for its finger comes after another finger landed", () => {
      const { button, down, up, nativeClick, used } = fingers();
      const [cleave, brace] = [button('Cleave'), button('Brace')];
      down(cleave, 1);
      up(cleave, 1);
      down(brace, 2);
      nativeClick(cleave, 1);
      expect(used()).toEqual(['cleave']);
      up(brace, 2);
      expect(used()).toEqual(['cleave', 'brace']);
    });

    it.each(['mouse', 'touch'])('leaves a click of a %s that rested on Menu as a finger lifted off its button to Menu', (pointerType) => {
      const { button, down, up, nativeClick, used } = fingers();
      const [cleave, menu] = [button('Cleave'), button('Menu')];
      point(menu, 'pointerdown', { pointerType, pointerId: 7 });
      down(cleave, 2);
      up(cleave, 2);
      point(menu, 'pointerup', { pointerType, pointerId: 7 });
      nativeClick(menu, 7);
      expect([used(), menu.getAttribute('aria-expanded')]).toEqual([['cleave'], 'true']);
    });

    it("takes a click for the browser's own for a finger until a second after it lifted", () => {
      const { button, down, up, nativeClick, used } = fingers();
      const cleave = button('Cleave');
      const clickAfter = (ms: number): number => {
        down(cleave);
        up(cleave);
        clock += ms;
        nativeClick(cleave);
        return used().length;
      };
      expect(clickAfter(1000)).toBe(1);
      expect(clickAfter(1001)).toBe(3);
    });

    it('swallows the click of a finger whose hold showed a tip wherever it lands', () => {
      const { hud, button, down, up, nativeClick, used } = fingers();
      const [cleave, menu] = [button('Cleave'), button('Menu')];
      down(cleave);
      vi.advanceTimersByTime(FINGER_HOLD_MS);
      expect(tipSays(hud.root)?.[0]).toBe('Cleave');
      up(cleave, 1, menu);
      nativeClick(menu);
      expect([used(), menu.getAttribute('aria-expanded')]).toEqual([[], 'false']);
    });

    it('swallows one click that says no pointer after a finger lifted, as older Safari makes them', () => {
      const { button, down, up, used } = fingers();
      const [cleave, menu] = [button('Cleave'), button('Menu')];
      down(cleave);
      up(cleave);
      const menuOpens = (): boolean => {
        menu.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
        return menu.getAttribute('aria-expanded') === 'true';
      };
      expect([used(), menuOpens(), menuOpens()]).toEqual([['cleave'], false, true]);
    });

    it('takes a click that says no pointer for the click of the finger that lifted last, whichever landed since and however many lifts had none', () => {
      const { button, down, up, used } = fingers();
      const [cleave, brace, menu] = [button('Cleave'), button('Brace'), button('Menu')];
      const namelessClick = (node: Element) => node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
      down(cleave, 2);
      up(cleave, 2);
      down(brace, 3);
      namelessClick(cleave);
      expect(used()).toEqual(['cleave']);
      up(brace, 3);
      down(cleave, 4);
      up(cleave, 4);
      down(menu, 5);
      up(menu, 5);
      namelessClick(menu);
      expect([used(), menu.getAttribute('aria-expanded')]).toEqual([['cleave', 'brace', 'cleave'], 'true']);
    });

    it('presses a button by a pen right after it held another for its tip, of which the browser made no click', () => {
      const { hud, button, nativeClick } = fingers();
      const [cleave, menu] = [button('Cleave'), button('Menu')];
      point(cleave, 'pointerdown', { pointerType: 'pen' });
      vi.advanceTimersByTime(FINGER_HOLD_MS);
      expect(tipSays(hud.root)?.[0]).toBe('Cleave');
      point(cleave, 'pointerup', { pointerType: 'pen' });
      point(menu, 'pointerdown', { pointerType: 'pen' });
      point(menu, 'pointerup', { pointerType: 'pen' });
      nativeClick(menu);
      expect(menu.getAttribute('aria-expanded')).toBe('true');
    });

    it('targets a dreamer near by their tile once, while another finger holds the stick', () => {
      const { hud, $, down, up, nativeClick, named } = fingers();
      const at = { x: 0, z: 0 };
      const framed = (id: string) => ({ entity: clientEntity({ id, kind: 'peer' }), health: 1, effects: [] });
      hud.followNearby({ from: at, sector: 'NorthMeadow', spaceId: OUTDOOR_SPACE_ID, dreamers: new Map([['mira', at]]), framed, target: undefined }, clock);
      const tile = $('.hud-nearby__one');
      down($('.hud-stick'), 1);
      down(tile, 2);
      up(tile, 2);
      // The browser makes a click of a first finger alone.
      expect(named('onPressNearby')).toEqual([['mira']]);
      down(tile);
      up(tile);
      nativeClick(tile);
      expect(named('onPressNearby')).toEqual([['mira'], ['mira']]);
    });
  });

  it("names the gaze lock's round button on a finger's hold, with no key beside it", () => {
    vi.useFakeTimers();
    try {
      const { hud } = makeHUD(true);
      hud.renderGazeLock(false);
      const orb = hud.root.querySelector<HTMLButtonElement>('.hud-orb--lock')!;
      point(orb, 'pointerdown', { pointerType: 'touch' });
      vi.advanceTimersByTime(FINGER_HOLD_MS);
      expect(tipSays(hud.root)).toEqual(['Lock facing']);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a finger's hold once the HUD's lifetime ends, showing no tip", () => {
    vi.useFakeTimers();
    try {
      const { hud, button, lifetime } = makeHUD(true);
      hud.renderAbilities([ready('cleave')]);
      point(button('Cleave'), 'pointerdown', { pointerType: 'touch' });
      const timers = vi.getTimerCount();

      lifetime.abort();
      expect(vi.getTimerCount()).toBe(timers - 1);
      vi.advanceTimersByTime(FINGER_HOLD_MS);
      expect(tipSays(hud.root)).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("lets go of a finger's hold that slides past the tap slop, showing no tip, and the press is a press as ever", () => {
    vi.useFakeTimers();
    try {
      const { hud, button, named } = makeHUD(true);
      hud.renderAbilities([ready('cleave')]);
      const orb = button('Cleave');
      const under = vi.spyOn(document, 'elementFromPoint').mockReturnValue(orb);
      onTestFinished(() => under.mockRestore());
      const press = (slide: number): void => {
        point(orb, 'pointerdown', { pointerType: 'touch', clientX: 100, clientY: 100 });
        point(orb, 'pointermove', { pointerType: 'touch', clientX: 100 + slide, clientY: 100 });
        vi.advanceTimersByTime(FINGER_HOLD_MS);
      };
      const release = (): void => {
        point(orb, 'pointerup', { pointerType: 'touch' });
        orb.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      };

      press(TAP_SLOP_PX);
      expect(tipSays(hud.root)?.[0]).toBe('Cleave');
      release();
      expect(named('onUseAbility')).toEqual([]);

      press(TAP_SLOP_PX + 1);
      expect(tipSays(hud.root)).toBeUndefined();
      release();
      expect(named('onUseAbility')).toEqual([['cleave']]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('takes the colors the world draws its effects, drops, quest markers, and names in, on the HUD and on the sensed markers', () => {
    for (const root of [makeHUD().hud.root, new SensedMarkers().root]) {
      expect(
        ['--hud-moonlight', '--hud-raise', '--hud-dream', '--hud-rarity-uncommon', '--hud-quest-gold', '--hud-quest-gray', '--hud-con-orange'].map((name) =>
          root.style.getPropertyValue(name),
        ),
      ).toEqual(['#d8e6ff', '#ffd27a', '#c4a8ff', '#7aea4b', '#f4ad3e', '#b8b8b8', '#ff9c3f']);
    }
  });

  it('leaves no browser tooltip on any part of the HUD', () => {
    const { hud } = makeHUD();
    const ghost = clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost' });
    hud.renderPools(POOLS, 0.5);
    hud.renderSlotOne(false, 'attack', false, undefined);
    hud.renderAbilities([ready('brace')]);
    hud.renderSelf({ ...HEALER, effects: [{ effectId: 'braced', endsAtMs: 4200 }], channel: { abilityId: 'deep-mend', startedAtMs: 1000, endsAtMs: 2500 } });
    hud.renderTarget({ entity: ghost, health: 1, effects: [{ effectId: 'challenged' }], channel: undefined, raise: undefined }, false, 1);
    expect(hud.root.querySelectorAll('[title]')).toHaveLength(0);
    expect(makeHUD(true).hud.root.querySelectorAll('[title]')).toHaveLength(0);
    const sensed = new SensedMarkers();
    const mira = { name: 'Mira', at: { x: 30, z: 10 }, center: { x: 3, y: 0 }, toward: 0 };
    sensed.render({ halfSize: { x: 4, y: 3 }, markers: [mira] }, new DOMRect(0, 0, 800, 600), { x: 10, z: 10 });
    expect(sensed.root.querySelectorAll('.hud-sensed__marker')).toHaveLength(1);
    expect(sensed.root.querySelectorAll('[title]')).toHaveLength(0);
  });

  it('stands over its part, else under it, and rises over the part rather than past the foot of the screen', () => {
    const container = document.createElement('div');
    const anchor = document.createElement('div');
    const node = document.createElement('div');
    container.getBoundingClientRect = () => new DOMRect(0, 0, 844, 390);
    Object.defineProperty(node, 'offsetWidth', { value: 240 });
    Object.defineProperty(node, 'offsetHeight', { value: 200 });
    const place = (top: number): string => {
      anchor.getBoundingClientRect = () => new DOMRect(700, top, 48, 48);
      placeBeside(node, anchor, container);
      return node.style.top;
    };
    expect([place(260), place(20), place(150)]).toEqual(['52px', '76px', '182px']);
  });
});

describe('place names', () => {
  it('names every committed sector, and splits an unnamed one into words', () => {
    expect([...NAMED_PLACES].sort()).toEqual([...SECTOR_FIXTURE_NAMES].sort());
    expect(placeName('NorthWood')).toBe('North Wood');
    expect(placeName('MistyHollow2')).toBe('Misty Hollow2');
  });
});
