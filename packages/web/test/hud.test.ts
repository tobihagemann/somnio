import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { GameHUD } from '@/ui/hud';
import { CHAT_IDLE_MS } from '@/ui/chatPane';
import { TAB_SPRING_MS } from '@/ui/characterWindow';
import { HUD_ICONS } from '@/ui/hudIcons';
import { ITEM_ICONS, WARDROBE_ICONS, WARDROBE_LINE_ICONS } from '@/ui/itemIcons';
import { QUEST_BANNER_MS, QUEST_LINE_MS } from '@/ui/questFeedback';
import { placeName } from '@/ui/placeNames';
import { TRACKER_SHOWN } from '@/ui/questTracker';
import { SensedMarkers } from '@/ui/sensedMarkers';
import { placeBeside } from '@/ui/hudTooltip';
import { emoteChoices } from '@/ui/emoteWheel';
import { NAMED_PLACES, catalogTables, setLocale } from '@/i18n';
import { SECTOR_FIXTURE_NAMES } from '../../core/test/support/sectorFixture.ts';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { Energy, LucidityMessage, Posture } from '@somnio/protocol';
import { FINGER_HOLD_MS, TAP_SLOP_PX } from '@/client';
import type { AbilitySlotState, ChatLine, QuestNews, QuestTurnedIn } from '@/client';
import {
  NO_SET_BONUSES,
  abilityChannelSeconds,
  abilityCooldownSeconds,
  boardTurnsAt,
  bountyIdOf,
  heldQuest,
  objectiveLines,
  setPieceItem,
  setBonusesOf,
} from '@somnio/core';
import type { AbilityId, ActiveQuest, ItemInstance, QuestLog, SetBonuses } from '@somnio/core';
import type { HUDCallbacks } from '@/ui/hud';
import { carrying, item, setOf } from './helpers/inventory';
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
    onTellPurse: record('onTellPurse'),
    onEquip: record('onEquip'),
    onUnequip: record('onUnequip'),
    onMoveItem: record('onMoveItem'),
    onDropItem: record('onDropItem'),
    onSell: record('onSell'),
    onRefused: record('onRefused'),
    onToggleRun: record('onToggleRun'),
    onToggleGazeLock: record('onToggleGazeLock'),
    onNextTarget: record('onNextTarget'),
    onPickUp: record('onPickUp'),
    onToggleEngage: record('onToggleEngage'),
    onUseAbility: record('onUseAbility'),
    onPressPlayer: record('onPressPlayer'),
    onPressOwnFrame: record('onPressOwnFrame'),
    onClearTarget: record('onClearTarget'),
    onShareQuest: record('onShareQuest'),
    onAbandonQuest: record('onAbandonQuest'),
    onOpenSettings: record('onOpenSettings'),
    onEmote: record('onEmote'),
    onWindowOpened: record('onWindowOpened'),
    onWindowClosed: record('onWindowClosed'),
    onPlayerToggledWindow: record('onPlayerToggledWindow'),
    onHoverChange: record('onHoverChange'),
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

/** A press as a pointer of the type makes it: down, up, and a click. */
function pointerPress(node: Element, pointerType = 'mouse'): void {
  point(node, 'pointerdown', { pointerType });
  point(node, 'pointerup', { pointerType });
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
}

/** Two presses in quick succession, as a browser reports a double click. */
function doubleClick(node: Element, pointerType = 'mouse'): void {
  pointerPress(node, pointerType);
  point(node, 'pointerdown', { pointerType });
  point(node, 'pointerup', { pointerType });
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 2 }));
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
  return [...tip.querySelectorAll('.hud-tip__title, .hud-tip__aside, .hud-tip__fact, .hud-tip__line, .hud-tip__warning')].map((node) => node.textContent);
}

/** The mask image of the glyph in `node`, which says which glyph it draws. */
function drawnGlyph(node: Element | null): string | undefined {
  return node?.querySelector<HTMLElement>('.hud-glyph')?.style.getPropertyValue('--hud-glyph');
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

/** A HUD in the document, so focus and blur behave as in a browser, on clocks the test moves. */
function makeHUD(coarse = false) {
  const record = recording();
  clock = 1000;
  wall = boardTurnsAt(3) - 5 * HOUR_MS;
  const hud = new GameHUD(record.callbacks, { tables: catalogTables, locale: 'en', coarse, now: () => clock, wallNow: () => wall });
  document.body.append(hud.root);
  mounted.push(hud.root);
  hud.setShown(true);
  const $ = <T extends Element = HTMLElement>(selector: string): T => {
    const node = hud.root.querySelector<T>(selector);
    if (node === null) throw new Error(`no ${selector}`);
    return node;
  };
  const button = (label: string): HTMLButtonElement => $(`button[aria-label="${label}"]`);
  return { hud, $, button, ...record };
}

afterEach(() => {
  for (const root of mounted.splice(0)) root.remove();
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
  targeted: false,
  effects: [],
  channel: undefined,
  raise: undefined,
  heldBy: undefined,
} as const;
const NO_CLOCK = { worldSeconds: undefined, place: undefined };
const FIGHTER: LucidityMessage = { role: 'fighter', ranks: [] };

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
  cooldownSeconds: abilityCooldownSeconds(abilityId, rank, bonuses),
  channelSeconds: abilityChannelSeconds(abilityId, rank, bonuses),
  refusal: undefined,
  cooldown: undefined,
});

describe("a mouse's HUD", () => {
  it('lays out the frames, the clock, the belt with its six slots, the gaze lock, and Run, the menu, and the chat', () => {
    const { hud, $ } = makeHUD();

    expect($('.hud-unit--self').tagName).toBe('BUTTON');
    expect($('.hud-unit--target').classList.contains('hidden')).toBe(true);
    expect($('.hud-clock')).toBeDefined();
    expect([...hud.root.querySelectorAll('.hud-globe')].map((globe) => globe.getAttribute('aria-label'))).toEqual(['Health', 'Spirit']);
    expect($('.hud-balance__arc')).toBeDefined();
    const keys = [...$('.hud-slots').children].map((slot) => slot.querySelector('.hud-slot__key')?.textContent);
    expect(keys).toEqual(['1', '2', '3', '4', '5', '6', 'F', 'R']);
    // Slots 2 to 6 wait for abilities: nothing to press, and no ability drawn in them.
    for (const slot of hud.root.querySelectorAll('.hud-slot--empty')) {
      expect(slot.tagName).toBe('SPAN');
      expect(slot.getAttribute('aria-hidden')).toBe('true');
      expect(slot.querySelector('.hud-glyph')).toBeNull();
    }
    expect([...$('.hud-menu').querySelectorAll('button')].map((node) => node.getAttribute('aria-label'))).toEqual([
      'Players',
      'Character',
      'Quest log',
      'Settings',
    ]);
    expect($('.chat-scrollback').getAttribute('role')).toBe('log');
    expect([...hud.root.querySelectorAll('.hud-window')].every((window) => window.classList.contains('hidden'))).toBe(true);
  });

  it('fills the globes and the Balance arc with the exact pools, each by its own maximum', () => {
    const { hud, $ } = makeHUD();
    hud.renderPools(POOLS, false);

    const globe = (pool: string) => $(`.hud-globe--${pool}`);
    expect(globe('health').querySelector<HTMLElement>('.hud-globe__level')?.style.height).toBe('50.00%');
    expect(globe('health').querySelector('.hud-globe__number')?.textContent).toBe('30');
    expect([globe('health').getAttribute('aria-valuenow'), globe('health').getAttribute('aria-valuemax')]).toEqual(['30', '60']);
    expect(globe('spirit').querySelector<HTMLElement>('.hud-globe__level')?.style.height).toBe('50.00%');
    expect(globe('spirit').querySelector('.hud-globe__number')?.textContent).toBe('5');
    expect($('.hud-balance__fill').getAttribute('stroke-dasharray')).toBe('25.00 200');
    expect($('.hud-balance').getAttribute('aria-label')).toBe('Balance 1/4');

    // A maximum that arrives as zero empties the pool rather than drawing NaN.
    hud.renderPools({ ...POOLS, healthMax: 0 }, false);
    expect(globe('health').querySelector<HTMLElement>('.hud-globe__level')?.style.height).toBe('0.00%');
  });

  it('turns the Balance arc orange with a Winded tag only while winded', () => {
    const { hud, $ } = makeHUD();
    hud.renderPools(POOLS, true);
    expect($('.hud-balance').classList.contains('hud-balance--winded')).toBe(true);
    expect($('.hud-winded').classList.contains('hidden')).toBe(false);
    expect($('.hud-winded').textContent).toBe('Winded');
    expect($('.hud-balance').getAttribute('aria-label')).toBe('Balance 1/4, winded');

    hud.renderPools({ ...POOLS, balanceCurrent: 3 }, false);
    expect($('.hud-balance').classList.contains('hud-balance--winded')).toBe(false);
    expect($('.hud-winded').classList.contains('hidden')).toBe(true);
  });

  it('names and draws slot 1 for what it does at the target, grays it out at nothing, and lights it while on', () => {
    const { hud, $ } = makeHUD();
    const slot = $<HTMLButtonElement>('.hud-slot--act');
    const shown = () => [slot.getAttribute('aria-label'), slot.dataset['look'], drawnGlyph(slot), slot.disabled, slot.getAttribute('aria-pressed')];

    hud.renderSlotOne(false, undefined, false, undefined);
    expect(shown()).toEqual(['Attack', 'attack', HUD_ICONS.attack.image, true, 'false']);
    hud.renderSlotOne(true, 'attack', false, undefined);
    expect(shown()).toEqual(['Attack', 'attack', HUD_ICONS.attack.image, false, 'true']);
    hud.renderSlotOne(true, 'mend', false, undefined);
    expect(shown()).toEqual(['Mend', 'mend', HUD_ICONS.mend.image, false, 'true']);
    hud.renderSlotOne(false, 'mend', true, undefined);
    expect(shown()).toEqual(['Raise', 'raise', HUD_ICONS.raise.image, false, 'false']);
    // At nothing it keeps the look it last had.
    hud.renderSlotOne(false, undefined, false, undefined);
    expect(shown()).toEqual(['Raise', 'raise', HUD_ICONS.raise.image, true, 'false']);
    expect($('.hud-slot--act')).toBe(slot);
  });

  it('reports slot 1 and Run, and lights Run while it is on', () => {
    const { hud, $, button, named } = makeHUD();
    hud.renderSlotOne(false, 'attack', false, undefined);
    $<HTMLButtonElement>('.hud-slot--act').click();
    button('Run').click();
    hud.renderRun(true, false);
    expect(named('onToggleEngage')).toHaveLength(1);
    expect(named('onToggleRun')).toHaveLength(1);
    expect(button('Run').getAttribute('aria-pressed')).toBe('true');
  });

  it.each([false, true])('draws the gaze lock beside Run, always enabled, as the reticle while locked, and reports a press (coarse %s)', (coarse) => {
    const { hud, $, named } = makeHUD(coarse);
    const lock = $<HTMLButtonElement>(coarse ? '.hud-orb--lock' : '.hud-slot--lock');
    const shown = () => [
      lock.disabled,
      lock.getAttribute('aria-pressed'),
      lock.querySelector<HTMLElement>('.hud-glyph')!.style.getPropertyValue('--hud-glyph'),
    ];
    expect(lock.getAttribute('aria-label')).toBe('Lock facing');
    if (!coarse) expect(lock.nextElementSibling).toBe($('.hud-slot--run'));
    hud.renderGazeLock(false);
    expect(shown()).toEqual([false, 'false', HUD_ICONS.gazeFree.image]);
    lock.click();
    expect(named('onToggleGazeLock')).toHaveLength(1);
    hud.renderGazeLock(true);
    expect(shown()).toEqual([false, 'true', HUD_ICONS.gazeLocked.image]);
    expect($(coarse ? '.hud-orb--lock' : '.hud-slot--lock')).toBe(lock);
  });

  it('shows Run held off while an effect keeps the player from running, still lit and still pressable', () => {
    const { hud, button, named } = makeHUD();
    hud.renderRun(true, true);
    expect(button('Run').classList).toContain('hud-run--held');
    expect(button('Run').getAttribute('aria-description')).toBe('held off');
    expect(button('Run').getAttribute('aria-pressed')).toBe('true');
    button('Run').click();
    expect(named('onToggleRun')).toHaveLength(1);
    hud.renderRun(true, false);
    expect(button('Run').classList).not.toContain('hud-run--held');
    expect(button('Run').hasAttribute('aria-description')).toBe(false);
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
    expect([drawnGlyph(button('Cleave')), drawnGlyph(button('Lunge'))]).toEqual([HUD_ICONS.cleave.image, HUD_ICONS.lunge.image]);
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

  it('says what the player studies and how far toward the next rank, else that they study nothing, and never a task', () => {
    const { hud, $ } = makeHUD();
    const study = () => $('.hud-study');

    hud.renderLucidity({ role: 'healer', ranks: [{ teachingId: 'touch', rank: 2, practice: 20 }], study: 'touch' });
    expect(study().textContent).toBe('Studying Touch · 40%');
    expect(study().querySelector('b')?.textContent).toBe('Touch');
    hud.renderLucidity({ role: 'fighter', ranks: [] });
    expect(study().textContent).toBe('Studying nothing');
    hud.renderLucidity({ ranks: [] });
    expect(study().textContent).toBe('');
  });

  it("shows the player's own frame with their portrait, name, people, and role, and reports a press on it", () => {
    const { hud, $, named } = makeHUD();
    const frame = $<HTMLButtonElement>('.hud-unit--self');
    const portrait = hud.portraits.own;
    expect(portrait.parentElement).toBe(frame);
    expect([portrait.className, portrait.getAttribute('aria-hidden')]).toEqual(['hud-portrait', 'true']);

    hud.renderSelf(HEALER);
    expect(portrait.childElementCount).toBe(0);
    expect(frame.querySelector('.hud-unit__name')?.textContent).toBe('Smokewalker');
    expect(frame.querySelector('.hud-unit__traits')?.textContent).toBe('Vigils · Healer');
    expect(frame.getAttribute('aria-pressed')).toBe('false');

    hud.renderSelf({ ...HEALER, people: 'lumina', role: undefined, condition: 'grazed', targeted: true });
    expect(frame.querySelector('.hud-unit__traits')?.textContent).toBe('Lumina · No role yet');
    // The tint rings the portrait. The name stays plain text, and no word names the condition.
    expect(frame.style.getPropertyValue('--hud-tint')).toBe('rgb(126, 201, 92)');
    expect(frame.style.getPropertyValue('--hud-tint-ink')).toBe('');
    expect(frame.querySelector('.hud-unit__name')?.getAttribute('style')).toBeNull();
    expect(frame.textContent).toBe('SmokewalkerLumina · No role yet');
    expect(frame.getAttribute('aria-pressed')).toBe('true');

    // A people this client does not know is not named.
    hud.renderSelf({ ...HEALER, people: undefined });
    expect(frame.querySelector('.hud-unit__traits')?.textContent).toBe('Healer');
    expect(frame.querySelector('.hud-portrait')).toBe(portrait);
    expect(hud.portraits.own).toBe(portrait);

    frame.click();
    expect(named('onPressOwnFrame')).toEqual([[]]);
  });

  it('shows the effects on the player and on their target in a row on each frame, a glyph each with the whole seconds it has left', () => {
    const { hud, $ } = makeHUD();
    const ghost = clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost' });
    const own = $('.hud-unit--self .hud-effects');
    const shown = (row: Element) =>
      [...row.querySelectorAll<HTMLElement>('.hud-effect')].map((effect) => [drawnGlyph(effect), effect.textContent, effect.getAttribute('aria-label')]);
    expect(own.getAttribute('aria-label')).toBe('Effects');
    // Empty, the row stays out of the frame's accessible name.
    hud.renderSelf(HEALER);
    expect(own.getAttribute('aria-hidden')).toBe('true');

    hud.renderSelf({ ...HEALER, effects: [{ effectId: 'braced', endsAtMs: 4200 }] });
    expect(own.getAttribute('aria-hidden')).toBeNull();
    expect(shown(own)).toEqual([[HUD_ICONS.brace.image, '4s', 'Braced, 4 s left']]);
    const braced = own.firstElementChild;
    clock = 2300;
    hud.tick(clock, NO_CLOCK);
    expect(shown(own)).toEqual([[HUD_ICONS.brace.image, '2s', 'Braced, 2 s left']]);
    // Applied again, it keeps its element and starts its seconds over.
    hud.renderSelf({ ...HEALER, effects: [{ effectId: 'braced', endsAtMs: 7000 }] });
    expect(own.firstElementChild).toBe(braced);
    expect(own.textContent).toBe('5s');

    // One without seconds lasts while its holder does.
    hud.renderTarget({ entity: ghost, health: 1, effects: [{ effectId: 'challenged' }], channel: undefined, raise: undefined }, false);
    expect(shown($('.hud-unit--target .hud-effects'))).toEqual([[HUD_ICONS.challenge.image, '', 'Challenged']]);
    hud.renderSelf(HEALER);
    expect(own.childElementCount).toBe(0);
    expect(own.getAttribute('aria-hidden')).toBe('true');
  });

  it("hangs a channel's bar under the own frame and the target's, draining from when it began, and keeps its elements while the channel is the same", () => {
    const { hud, $ } = makeHUD();
    const bren = clientEntity({ id: 'peer-1', kind: 'peer', name: 'Bren' });
    const own = $('.hud-unit--self .hud-timed');
    const fill = (bar: Element) => bar.querySelector<HTMLElement>('.hud-timed__fill')!;
    hud.renderSelf(HEALER);
    expect(own.classList.contains('hidden')).toBe(true);

    const channel = { abilityId: 'deep-mend', startedAtMs: 1000, endsAtMs: 2500 } as const;
    clock = 1200;
    hud.renderSelf({ ...HEALER, channel });
    expect(own.classList.contains('hidden')).toBe(false);
    expect(own.getAttribute('aria-label')).toBe('Channeling Deep Mend');
    expect(fill(own).classList.contains('hud-timed__fill--channel')).toBe(true);
    // Rendered late, a tab hidden or drawing slowly, it is already as far drained as the channel has run.
    const drained = fill(own);
    expect([drained.style.animationDuration, drained.style.animationDelay]).toEqual(['1500ms', '-200ms']);
    clock = 1800;
    hud.renderSelf({ ...HEALER, channel: { ...channel } });
    expect(fill(own)).toBe(drained);
    expect(drained.style.animationDelay).toBe('-200ms');

    // A new channel starts a new drain.
    hud.renderSelf({ ...HEALER, channel: { abilityId: 'deep-mend', startedAtMs: 1800, endsAtMs: 3000 } });
    expect(fill(own)).not.toBe(drained);
    expect([fill(own).style.animationDuration, fill(own).style.animationDelay]).toEqual(['1200ms', '0ms']);
    hud.renderSelf(HEALER);
    expect(own.classList.contains('hidden')).toBe(true);

    const target = $('.hud-unit--target .hud-timed');
    hud.renderTarget({ entity: bren, health: 1, effects: [], channel, raise: undefined }, false);
    expect(target.classList.contains('hidden')).toBe(false);
    hud.renderTarget({ entity: bren, health: 1, effects: [], channel: undefined, raise: undefined }, false);
    expect(target.classList.contains('hidden')).toBe(true);
  });

  it("hangs a raise's bar under the target frame and the own frame, filling from as far as the raise has gone, and re-timed only at a new snapshot", () => {
    const { hud, $ } = makeHUD();
    const mira = clientEntity({ id: 'peer-1', kind: 'peer', name: 'Mira', condition: 'fallen' });
    const target = $('.hud-unit--target .hud-timed');
    const fill = (bar: Element) => bar.querySelector<HTMLElement>('.hud-timed__fill')!;
    const timing = (bar: Element) => [fill(bar).style.animationDuration, fill(bar).style.animationDelay, fill(bar).style.animationTimingFunction];
    const raise = { progress: 0.25, seconds: 4.5, healerNames: ['Lumi'], atMs: 1000, endsAtMs: 5500 };
    clock = 1200;
    hud.renderTarget({ entity: mira, health: 0, effects: [], channel: undefined, raise }, false);
    expect(target.classList.contains('hidden')).toBe(false);
    expect(target.getAttribute('aria-label')).toBe('Being drawn back by Lumi');
    expect(fill(target).classList.contains('hud-timed__fill--raise')).toBe(true);
    // Rendered late, it is already as far filled as the raise has gone since its snapshot.
    expect(timing(target)).toEqual(['4500ms', '-200ms', 'linear(0.2500 0.00%, 1.0000 100.00%)']);
    const filling = fill(target);
    clock = 2500;
    hud.renderTarget({ entity: { ...mira }, health: 0, effects: [], channel: undefined, raise: { ...raise } }, false);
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
    );
    expect(fill(target)).not.toBe(filling);
    expect(target.getAttribute('aria-label')).toBe('Being drawn back by Lumi and Bren');
    expect(timing(target)).toEqual(['1500ms', '0ms', 'linear(0.5000 0.00%, 1.0000 100.00%)']);
    hud.renderTarget({ entity: mira, health: 0, effects: [], channel: undefined, raise: undefined }, false);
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
    hud.renderTarget({ entity: ghost, health: 1, effects: [], channel: undefined, raise: undefined }, false);
    expect($('.hud-unit--target .hud-unit__name').textContent).toBe('Stony Ghost');
    hud.renderTarget({ entity: { ...ghost, trait: 'shielded' }, health: 1, effects: [], channel: undefined, raise: undefined }, false);
    expect($('.hud-unit--target .hud-unit__name').textContent).toBe('Shielded Ghost');
  });

  it('frames the target with its name, its health, and a ✕ that clears it, and names its condition and the lock only to assistive tech', () => {
    const { hud, $, button, named } = makeHUD();
    const frame = $('.hud-unit--target');
    const ghost = clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost', condition: 'wounded' });
    // Its portrait is drawn by the scene in the circle, and carries no sigil.
    expect(hud.portraits.target.parentElement).toBe(frame);
    expect(hud.portraits.target.childElementCount).toBe(0);

    hud.renderTarget({ entity: ghost, health: undefined, effects: [], channel: undefined, raise: undefined }, false);
    expect(frame.classList.contains('hidden')).toBe(false);
    expect(frame.textContent).toBe('TargetGhost');
    expect(frame.querySelector('.hud-unit__name')?.textContent).toBe('Ghost');
    expect(frame.getAttribute('style')).toBeNull();
    expect(frame.getAttribute('aria-label')).toBe('Target, wounded');
    expect(frame.querySelector<HTMLElement>('.hud-bar__fill')?.style.width).toBe('62.50%');
    const children = [...frame.querySelectorAll('*')];
    hud.renderTarget({ entity: ghost, health: 0.42, effects: [], channel: undefined, raise: undefined }, true);
    expect(frame.querySelector<HTMLElement>('.hud-bar__fill')?.style.width).toBe('42.00%');
    expect(frame.getAttribute('aria-label')).toBe('Target, wounded, facing locked');
    expect(frame.textContent).toBe('TargetGhost');
    hud.renderTarget({ entity: { ...ghost, condition: 'hurt' }, health: 0.3, effects: [], channel: undefined, raise: undefined }, false);
    expect(frame.getAttribute('aria-label')).toBe('Target, hurt');
    // A frame that swapped its elements under the pointer would lose a press on its ✕.
    expectSameElements([...frame.querySelectorAll('*')], children);
    hud.renderTarget(
      { entity: clientEntity({ id: 'peer-1', kind: 'peer', name: 'Mira' }), health: 1, effects: [], channel: undefined, raise: undefined },
      false,
    );
    expect(frame.querySelector('.hud-portrait')).toBe(hud.portraits.target);

    button('Clear target').click();
    expect(named('onClearTarget')).toEqual([[]]);
    hud.renderTarget(undefined, false);
    expect(frame.classList.contains('hidden')).toBe(true);
  });

  it('shows the world clock with the moon by night and the sun by day, and the place the player stands in', () => {
    const { hud, $ } = makeHUD();
    const day = 500 * 336 * 86400;
    const time = () => $('.hud-clock__time').textContent;

    hud.tick(clock, { worldSeconds: day + 22 * 3600 + 40 * 60 + 30, place: placeName('EdariaArena') });
    expect(time()).toBe('☾22:40');
    expect($('.hud-clock__place').textContent).toBe('Arena');
    hud.tick(clock, { worldSeconds: day + 14 * 3600 + 5 * 60, place: placeName('EdariaSquare') });
    expect(time()).toBe('☀14:05');
    expect($('.hud-clock__glyph').getAttribute('aria-hidden')).toBe('true');
    expect($('.hud-clock__place').textContent).toBe('Edaria Square');
    // The sun is up from 6 to 20, as the world's light has it.
    hud.tick(clock, { worldSeconds: day + 5 * 3600 + 59 * 60, place: undefined });
    expect(time()).toBe('☾05:59');
    hud.tick(clock, { worldSeconds: day + 6 * 3600, place: undefined });
    expect(time()).toBe('☀06:00');
    hud.tick(clock, { worldSeconds: day + 19 * 3600 + 59 * 60, place: undefined });
    expect(time()).toBe('☀19:59');
    hud.tick(clock, { worldSeconds: day + 20 * 3600, place: undefined });
    expect(time()).toBe('☾20:00');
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
    // The ✕ leaves the title alone in its row, as a chrome button of the panel's own.
    for (const window of [players, character]) {
      expect([...window.querySelector('.hud-window__head')!.children].map((node) => node.tagName)).toEqual(['H2']);
      expect(window.querySelector('.hud-window__close')!.parentElement).toBe(window);
      expect(window.querySelector('.hud-window__close')!.classList.contains('fantasy-button')).toBe(true);
    }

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

  it("stands every window beside a carrier's panel where there is room, and else closes them as the panel opens", () => {
    const { hud, button } = makeHUD();
    hud.setViewport(1280, 800);
    button('Character').click();
    hud.setCarrierPanelOpen(true);
    button('Quest log').click();
    button('Players').click();
    expect([hud.root.classList.contains('hud--beside-carrier-panel'), hud.windowsBesideCarrierPanel]).toEqual([true, true]);
    expect((['character', 'quests', 'players'] as const).map((id) => hud.isWindowOpen(id))).toEqual([true, true, true]);

    // Too narrow for the Character window beside the panel: the window narrowing closes the windows,
    // and so does the panel opening.
    hud.setViewport(700, 800);
    expect([
      hud.root.classList.contains('hud--beside-carrier-panel'),
      hud.windowsBesideCarrierPanel,
      hud.isWindowOpen('character'),
      hud.isWindowOpen('quests'),
    ]).toEqual([false, false, false, false]);
    hud.setCarrierPanelOpen(false);
    button('Quest log').click();
    expect(hud.isWindowOpen('quests')).toBe(true);
    hud.setCarrierPanelOpen(true);
    expect(hud.isWindowOpen('quests')).toBe(false);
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
    hud.setCarrierPanelOpen(true);
    hud.setViewport(700, 800);
    expect([named('onWindowOpened'), named('onWindowClosed')]).toEqual([
      [['character'], ['quests']],
      [['quests'], ['character']],
    ]);
    expect(shown).toEqual([true, true]);
  });

  it('lists each quest held with its lines and how far it has come, says where to turn in one that is done, and gives each up', () => {
    const { hud, $, button, named } = makeHUD();
    const entries = () =>
      [...$('.hud-list--quests').querySelectorAll('[role="listitem"]')].map((node) => [...node.querySelectorAll('strong, p')].map((line) => line.textContent));
    const empty = $('.hud-quests__empty');
    hud.renderQuests({ active: [], done: [] }, [], undefined, undefined);
    expect([empty.classList.contains('hidden'), empty.textContent, entries()]).toEqual([false, 'You hold no quests. A gold ! marks who offers one.', []]);
    expect($('.hud-window--quests .overlay-title').textContent).toBe('Quest log0/10');

    hud.renderQuests(
      {
        active: [
          { questId: 'mystic-trial', progress: [1, 0, 1] },
          { questId: 'follow-through-task', progress: [3] },
          { questId: 'word-for-memor-fighter', progress: [1] },
        ],
        done: ['fighter-trial'],
      },
      [],
      undefined,
      undefined,
    );
    expect(empty.classList.contains('hidden')).toBe(true);
    expect(entries()).toEqual([
      ["The Mystics' Trial", 'Find the hidden places Tacita speaks of. 2 of 3'],
      ['Three Without a Fall', 'Drive off 3 nightmares. 3 of 3', 'Falling starts the count over.', 'Return to Pugnax.'],
      ['A Word for Verna', 'Find Verna in the Blossom Meadow. 1 of 1', 'Turn it in to Verna.'],
    ]);
    // A line met is struck through; a run met in part, two of the three hidden places, is not.
    expect([...$('.hud-list--quests').querySelectorAll('.service-text--met')].map((line) => line.textContent)).toEqual([
      'Drive off 3 nightmares. 3 of 3',
      'Find Verna in the Blossom Meadow. 1 of 1',
    ]);
    expect($('.hud-window--quests .overlay-title').textContent).toBe('Quest log3/10');
    button('Give up Three Without a Fall').click();
    expect(named('onAbandonQuest')).toEqual([['follow-through-task']]);
  });

  it('shares every quest held but a trial, from a row under the quest beside Give up', () => {
    const { hud, $, button, named } = makeHUD();
    const actions = () =>
      [...$('.hud-list--quests').querySelectorAll('[role="listitem"]')].map((node) => [
        node.getAttribute('data-quest'),
        [...node.querySelectorAll('.hud-quest__actions button')].map((action) => action.textContent),
      ]);
    hud.renderQuests(
      {
        active: [
          { questId: 'fighter-trial', progress: [0] },
          { questId: 'restless-graves', progress: [2] },
        ],
        done: [],
      },
      [],
      undefined,
      undefined,
    );
    expect(actions()).toEqual([
      ['fighter-trial', ['Give up']],
      ['restless-graves', ['Share quest', 'Give up']],
    ]);
    button('Share Restless Graves with dreamers near you').click();
    expect(named('onShareQuest')).toEqual([['restless-graves']]);
  });

  it('shares a bounty held only while it is offered somewhere today', () => {
    const { hud, $ } = makeHUD();
    const bounty = { day: 3, land: 'EdariaArena', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72 } } as const;
    const log = { active: [{ questId: bountyIdOf(bounty), progress: [2], definition: bounty }], done: [] };
    const actions = () => [...$('.hud-list--quests').querySelectorAll('.hud-quest__actions button')].map((action) => action.textContent);
    hud.renderQuests(log, [bounty], undefined, undefined);
    expect(actions()).toEqual(['Share quest', 'Give up']);
    hud.renderQuests(log, [{ ...bounty, land: 'NorthWood' }], undefined, undefined);
    expect(actions()).toEqual(['Give up']);
  });

  it('lists a bounty held by its definition, naming its land, and says to return to the bounty board once it is done', () => {
    const { hud, $, button, named } = makeHUD();
    const entries = () =>
      [...$('.hud-list--quests').querySelectorAll('[role="listitem"]')].map((node) => [...node.querySelectorAll('strong, p')].map((line) => line.textContent));
    const bounty = { day: 3, land: 'EdariaArena', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72, gear: 1 } } as const;
    const holding = (count: number) => ({ active: [{ questId: bountyIdOf(bounty), progress: [count], definition: bounty }], done: [] });
    hud.renderQuests(holding(2), [], undefined, undefined);
    expect(entries()).toEqual([['Bounty: Arena', 'Drive off 6 Ghosts there. 2 of 6', 'Runs out in 5 h, when the board turns.', 'Reward: 72c, a magic item']]);
    hud.renderQuests(holding(6), [], undefined, undefined);
    expect(entries()).toEqual([
      [
        'Bounty: Arena',
        'Drive off 6 Ghosts there. 6 of 6',
        'Runs out in 5 h, when the board turns.',
        'Reward: 72c, a magic item',
        'Return to the bounty board.',
      ],
    ]);
    button('Give up Bounty: Arena. Drive off 6 Ghosts there.').click();
    expect(named('onAbandonQuest')).toEqual([[bountyIdOf(bounty)]]);
  });

  it("says to turn a bounty done in to its land's keeper", () => {
    const { hud, $ } = makeHUD();
    const bounty = { day: 3, land: 'Barrow', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72 } } as const;
    hud.renderQuests({ active: [{ questId: bountyIdOf(bounty), progress: [6], definition: bounty }], done: [] }, [], undefined, undefined);
    expect([...$('.hud-list--quests').querySelectorAll('p')].at(-1)?.textContent).toBe('Turn the bounty in to Memor.');
  });

  it("says each quest's reward under its lines, its practice toward the teaching studied, and rebuilds the log when that teaching changes", () => {
    const { hud, $ } = makeHUD();
    const rewards = () => [...$('.hud-list--quests').querySelectorAll('[role="listitem"]')].map((node) => node.querySelector('p:nth-of-type(2)')?.textContent);
    const log: QuestLog = {
      active: [
        { questId: 'restless-graves', progress: [2] },
        { questId: 'into-the-crypt', progress: [0] },
        { questId: 'follow-through-task', progress: [1] },
      ],
      done: [],
    };
    hud.renderQuests(log, [], 'toughening', undefined);
    expect(rewards()).toEqual([
      'Reward: 60c, 30 practice toward Toughening',
      'Reward: 250c, 60 practice toward Toughening, a piece of gear',
      'Falling starts the count over.',
    ]);
    const giveUp = $('.hud-window--quests button[aria-label="Give up Restless Graves"]');
    hud.renderQuests(log, [], 'toughening', undefined);
    expect($('.hud-window--quests button[aria-label="Give up Restless Graves"]')).toBe(giveUp);
    // Studying nothing, the practice goes toward nothing, and the log says so.
    hud.renderQuests(log, [], undefined, undefined);
    expect(rewards().slice(0, 2)).toEqual(['Reward: 60c, 30 practice', 'Reward: 250c, 60 practice, a piece of gear']);
    expect($('.hud-window--quests button[aria-label="Give up Restless Graves"]')).not.toBe(giveUp);
    // To a dreamer with a role, "Into the Crypt" pays a piece of that role's set.
    hud.renderQuests(log, [], undefined, 'healer');
    expect(rewards()[1]).toBe("Reward: 250c, 60 practice, a piece of your role's set");
  });

  it('keeps the Quest log while what it says is unchanged, and rebuilds it when a count moves', () => {
    const { hud, $ } = makeHUD();
    const holding = (progress: number) => ({ active: [{ questId: 'follow-through-task' as const, progress: [progress] }], done: [] });
    const giveUp = () => $('.hud-window--quests button[aria-label="Give up Three Without a Fall"]');
    hud.renderQuests(holding(1), [], undefined, undefined);
    const before = [...$('.hud-window--quests').querySelectorAll('*')];
    const pressed = giveUp();
    hud.renderQuests(holding(1), [], undefined, undefined);
    expectSameElements([...$('.hud-window--quests').querySelectorAll('*')], before);
    hud.renderQuests(holding(2), [], undefined, undefined);
    expect(giveUp()).not.toBe(pressed);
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
    expect(banner.querySelector('.hud-quest-banner__title')?.classList.contains('overlay-title')).toBe(true);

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

  it('says a quest taken on in a banner, under a small line saying so, with what it asks a line each, and a second waits its turn', () => {
    const { hud, $ } = makeHUD();
    const banner = $('.hud-quest-banner');
    const said = () => (banner.classList.contains('hidden') ? undefined : [...banner.querySelectorAll('p')].map((line) => [line.className, line.textContent]));
    const KICKER = ['hud-quest-banner__kicker', 'Quest accepted'];
    const TITLE = 'overlay-title hud-quest-banner__title';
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
    expect(said()).toEqual([KICKER, [TITLE, 'Bounty: Arena'], [LINE, 'Drive off 6 Ghosts there.']]);
  });

  it('says a quest turned in in a banner, with what it granted and paid in one line and each item it gave in its rarity, waiting behind a banner that shows', () => {
    const { hud, $ } = makeHUD();
    const banner = $('.hud-quest-banner');
    const said = () => (banner.classList.contains('hidden') ? undefined : [...banner.querySelectorAll('p')].map((line) => [line.className, line.textContent]));
    const turnedIn = (held: ActiveQuest, paid: Partial<Pick<QuestTurnedIn, 'study' | 'coins' | 'items'>> = {}): QuestNews => ({
      kind: 'turnedIn',
      held,
      study: undefined,
      coins: undefined,
      items: [],
      ...paid,
    });
    const TITLE = 'overlay-title hud-quest-banner__title';
    const LINE = 'hud-quest-banner__line';

    hud.showQuestNews(turnedIn({ questId: 'restless-graves', progress: [4] }, { study: 'toughening', coins: 60 }));
    expect(said()).toEqual([
      [TITLE, 'Restless Graves'],
      [LINE, '60c · 30 practice toward Toughening'],
    ]);

    // A turn-in arriving while that banner shows waits its turn, and names the item it gave in its rarity's color, a set piece after its line's design.
    const wimple = { kind: 'item', baseId: 'cap', tier: 3, rarity: 'epic', line: 'healer' } as const;
    hud.showQuestNews(turnedIn({ questId: 'into-the-crypt', progress: [1] }, { coins: 250, items: [wimple] }));
    expect(said()?.[0]).toEqual([TITLE, 'Restless Graves']);
    clock += QUEST_BANNER_MS;
    hud.tick(clock, NO_CLOCK);
    expect(said()).toEqual([
      [TITLE, 'Into the Crypt'],
      [LINE, '250c · 60 practice'],
      [`${LINE} hud-quest-banner__item hud-rarity--epic`, 'Linen Wimple'],
    ]);

    // A trial says the role it makes theirs, the teaching it teaches, and the Moonstone it gives.
    clock += QUEST_BANNER_MS;
    hud.tick(clock, NO_CLOCK);
    const moonstone = { kind: 'item', baseId: 'moonstone', tier: 1, rarity: 'common' } as const;
    hud.showQuestNews(turnedIn({ questId: 'healer-trial', progress: [1] }, { items: [moonstone] }));
    expect(said()).toEqual([
      [TITLE, "The Healers' Trial"],
      [LINE, 'You are a Healer · Touch, rank 1'],
      [`${LINE} hud-quest-banner__item hud-rarity--common`, 'Moonstone'],
    ]);

    // A gate teaches its teaching's first rank and pays nothing else.
    clock += QUEST_BANNER_MS;
    hud.tick(clock, NO_CLOCK);
    hud.showQuestNews(turnedIn({ questId: 'follow-through-task', progress: [3] }, { study: 'strike' }));
    expect(said()?.[1]).toEqual([LINE, 'Follow-Through, rank 1']);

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
    hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }, taken], done: [] }, [], undefined, undefined);
    expect($('.hud-tracker [role="listitem"]').getAttribute('data-quest')).toBe('newcomer-errand');
  });

  it('tracks each quest held under the clock, the one that last moved first, and does not show with none held or while the Quest log is open', () => {
    const { hud, $, button } = makeHUD();
    const tracker = $('.hud-tracker');
    const says = () =>
      [...tracker.querySelectorAll('[role="listitem"]')].map((node) => [...node.querySelectorAll('p')].map((line) => [line.className, line.textContent]));
    hud.renderQuests({ active: [], done: [] }, [], undefined, undefined);
    expect(tracker.classList.contains('hidden')).toBe(true);

    const log: QuestLog = {
      active: [
        { questId: 'restless-graves', progress: [2] },
        { questId: 'newcomer-errand', progress: [1, 1, 1, 1, 1] },
      ],
      done: [],
    };
    hud.renderQuests(log, [], undefined, undefined);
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
    hud.renderQuests({ active: [log.active[0]!, errand], done: [] }, [], undefined, undefined);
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
    hud.renderQuests({ active: [log.active[0]!, further], done: [] }, [], undefined, undefined);
    expect(says()[0]).toEqual([
      ['hud-tracker__title', "A Newcomer's Errand"],
      ['hud-tracker__line', 'Meet Pugnax and Sana in their halls: 1/2'],
      ['hud-tracker__line', "Find the Mystics' tower on the square: 0/1"],
      ['hud-tracker__met', '2 done'],
    ]);
    // Given up, the quest that moved leaves the log's order as it was.
    hud.renderQuests({ active: [log.active[0]!], done: [] }, [], undefined, undefined);
    expect(hud.questTracker.quests.map(({ questId }) => questId)).toEqual(['restless-graves']);

    button('Quest log').click();
    expect(tracker.classList.contains('hidden')).toBe(true);
    button('Close Quest log').click();
    expect(tracker.classList.contains('hidden')).toBe(false);
  });

  it("hides and shows the tracker's list from its heading, saying which, and keeps the choice for the next page", () => {
    const { hud, $ } = makeHUD();
    hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }], done: [] }, [], undefined, undefined);
    const head = $<HTMLButtonElement>('.hud-tracker__head');
    expect([head.getAttribute('aria-label'), head.getAttribute('aria-expanded'), head.textContent]).toEqual(['Hide quests', 'true', 'Quests1/10']);
    head.click();
    expect([head.getAttribute('aria-label'), head.getAttribute('aria-expanded'), head.textContent]).toEqual(['Show quests (1)', 'false', 'Quests1/10']);
    expect([$('.hud-tracker__list').classList.contains('hidden'), hud.questTracker.listShown]).toEqual([true, false]);

    const next = makeHUD();
    next.hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }], done: [] }, [], undefined, undefined);
    expect(next.$('.hud-tracker__head').getAttribute('aria-label')).toBe('Show quests (1)');
    next.$<HTMLButtonElement>('.hud-tracker__head').click();
    expect(localStorage.getItem('somnio.questTracker.hidden')).toBeNull();
  });

  it('keeps the tracker while what it says is unchanged, and rebuilds only its list when a count moves', () => {
    const { hud, $ } = makeHUD();
    const holding = (progress: number) => ({ active: [{ questId: 'restless-graves' as const, progress: [progress] }], done: [] });
    hud.renderQuests(holding(1), [], undefined, undefined);
    const before = [...$('.hud-tracker').querySelectorAll('*')];
    hud.renderQuests(holding(1), [], undefined, undefined);
    expectSameElements([...$('.hud-tracker').querySelectorAll('*')], before);
    const head = $('.hud-tracker__head');
    const quest = $('.hud-tracker__quest');
    hud.renderQuests(holding(2), [], undefined, undefined);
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
        { questId: 'into-the-crypt', progress: [0] },
        { questId: 'follow-through-task', progress: [1] },
      ],
      done: [],
    };
    hud.renderQuests(log, [], undefined, undefined);
    expect([listed(), $('.hud-tracker__held').textContent, more.classList.contains('hidden'), more.textContent]).toEqual([
      ['restless-graves', 'cracked-skulls', 'into-the-crypt'],
      '4/10',
      false,
      '+1 more',
    ]);
    expect(TRACKER_SHOWN).toBe(3);

    hud.showQuestNews(moved({ questId: 'follow-through-task', progress: [2] }));
    hud.showQuestNews(moved({ questId: 'cracked-skulls', progress: [2] }));
    hud.renderQuests(log, [], undefined, undefined);
    expect(listed()).toEqual(['cracked-skulls', 'follow-through-task', 'restless-graves']);

    more.click();
    expect([hud.isWindowOpen('quests'), named('onWindowOpened')]).toEqual([true, [['quests']]]);
    hud.closeWindow('quests');
    hud.renderQuests({ active: log.active.slice(0, 3), done: [] }, [], undefined, undefined);
    expect([$('.hud-tracker__held').textContent, more.classList.contains('hidden')]).toEqual(['3/10', true]);
  });

  it("moves a bounty's time left in the tracker and the log with time alone, from hours to minutes down to the turn", () => {
    const { hud, $ } = makeHUD();
    const bounty = { day: 3, land: 'EdariaArena', monsterKind: 'ghost', objective: 'driveOff', count: 6, reward: { coins: 72 } } as const;
    wall = boardTurnsAt(3) - HOUR_MS;
    hud.renderQuests({ active: [{ questId: bountyIdOf(bounty), progress: [2], definition: bounty }], done: [] }, [], undefined, undefined);
    const tracker = $('.hud-tracker__expires');
    const log = $('.hud-quest__expires');
    const says = () => [tracker.textContent, log.textContent];
    expect(says()).toEqual(['Runs out in 1 h', 'Runs out in 1 h, when the board turns.']);
    wall += 1;
    hud.tick(clock, NO_CLOCK);
    expect(says()).toEqual(['Runs out in 59 min', 'Runs out in 59 min, when the board turns.']);
    wall = boardTurnsAt(3) + 5000;
    hud.tick(clock, NO_CLOCK);
    expect(says()).toEqual(['Runs out in 0 min', 'Runs out in 0 min, when the board turns.']);
    expect([$('.hud-tracker__expires'), $('.hud-quest__expires')]).toEqual([tracker, log]);
  });

  it("stands the tracker left of a carrier's panel and the windows open down the right edge where there is room beside the target frame, and else hides it", () => {
    const { hud, $, button } = makeHUD();
    const tracker = $('.hud-tracker');
    const beside = () => (tracker.classList.contains('hidden') ? undefined : hud.root.style.getPropertyValue('--hud-tracker-beside'));
    hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }], done: [] }, [], undefined, undefined);
    hud.setViewport(1920, 1080);
    expect(beside()).toBe('0px');
    hud.setCarrierPanelOpen(true);
    expect(beside()).toBe('348px');
    hud.setCarrierPanelOpen(false);
    button('Character').click();
    expect(beside()).toBe('396px');
    button('Players').click();
    expect(beside()).toBe(undefined);
    hud.setViewport(2560, 1440);
    expect(beside()).toBe('684px');
    hud.setViewport(1280, 720);
    expect(beside()).toBe(undefined);
    button('Close Character').click();
    button('Close Players').click();
    expect(beside()).toBe('0px');
    hud.setCarrierPanelOpen(true);
    expect(beside()).toBe(undefined);
  });

  it('counts the tracker by its heading alone while its list is hidden, laid out once per count it says', () => {
    const { hud, $, button } = makeHUD();
    const tracker = $('.hud-tracker');
    const measured = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this === tracker ? 120 : 0;
    });
    onTestFinished(() => measured.mockRestore());
    const placed = () => [tracker.classList.contains('hidden'), hud.root.style.getPropertyValue('--hud-tracker-across')];
    hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }], done: [] }, [], undefined, undefined);
    hud.setViewport(1600, 1000);
    button('Character').click();
    const listShown = placed();
    $<HTMLButtonElement>('.hud-tracker__head').click();
    const headingAlone = placed();
    const layouts = () => measured.mock.contexts.filter((node) => node === tracker).length;
    hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [3] }], done: [] }, [], undefined, undefined);
    const sameCount = layouts();
    hud.renderQuests(
      {
        active: [
          { questId: 'restless-graves', progress: [3] },
          { questId: 'cracked-skulls', progress: [1] },
        ],
        done: [],
      },
      [],
      undefined,
      undefined,
    );
    const newCount = layouts();
    $<HTMLButtonElement>('.hud-tracker__head').click();
    expect([listShown, headingAlone, sameCount, newCount, placed()]).toEqual([[true, ''], [false, '120px'], 1, 2, [true, '']]);
  });

  it('marks the HUD while the tracker shows, so what stands under the target frame keeps clear of it', () => {
    const { hud } = makeHUD();
    const marked = () => hud.root.classList.contains('hud--tracker-shown');
    hud.setViewport(1280, 720);
    expect(marked()).toBe(false);
    hud.renderQuests({ active: [{ questId: 'restless-graves', progress: [2] }], done: [] }, [], undefined, undefined);
    expect(marked()).toBe(true);
    hud.setCarrierPanelOpen(true);
    expect(marked()).toBe(false);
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
    expect($('.hud-window--players .hud-list__footer').textContent).toBe('Players: 3');
  });

  it('keeps every element of the belt, the frames, and the windows across energy frames and repaints that change nothing they show, the tip shown over a slot included', () => {
    const { hud, button } = makeHUD();
    const ghost = clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost', condition: 'wounded' });
    const inventory = carrying({ coins: 5, worn: [item('cudgel')], bag: [item('cap')] });
    const history: ChatLine[] = [{ kind: 'joined', playerName: 'Bren' }];
    const paint = (balanceCurrent: number, health: number): void => {
      hud.renderPools({ ...POOLS, balanceCurrent }, false);
      hud.renderRun(false, false);
      hud.renderSlotOne(false, 'attack', false, undefined);
      // A sweep restarted on every frame would jump back to its start.
      hud.renderAbilities([{ ...ready('brace'), cooldown: { startedAtMs: 0, endsAtMs: 9000, global: false } }, ready('lunge')]);
      hud.renderLucidity({ role: 'healer', ranks: [{ teachingId: 'touch', rank: 2, practice: 20 }], study: 'touch' });
      hud.renderSelf({ ...HEALER, effects: [{ effectId: 'braced', endsAtMs: 5000 }] });
      hud.renderTarget({ entity: { ...ghost }, health, effects: [{ effectId: 'challenged', endsAtMs: 6000 }], channel: undefined, raise: undefined }, false);
      hud.renderPlayers(['Bren', 'Tester'], { own: 'Tester', target: undefined });
      hud.renderCharacter(inventory, FIGHTER, undefined);
      hud.renderQuests({ active: [{ questId: 'fighter-trial', progress: [0] }], done: [] }, [], undefined, undefined);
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
        '.hud-unit--self .hud-timed',
        '.hud-unit--target',
        '.hud-unit--target .hud-timed',
        '.hud-clock',
        '.hud-globe--health',
        '.hud-belt__panel',
        '.hud-globe--spirit',
        '.hud-menu',
        '.hud-chat',
        '.hud-tracker',
      ].map(covers),
    ).toEqual(Array(11).fill(true));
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
    expect([scaleAt(1440, 900), scaleAt(1280, 720), scaleAt(900, 600), scaleAt(740, 404)]).toEqual(['1', '1', '1', '1']);
    // The belt decides across, and room for a window under it decides down.
    expect([scaleAt(640, 600), scaleAt(560, 600), scaleAt(560, 360), scaleAt(480, 330), scaleAt(1280, 380)]).toEqual([
      '0.857',
      '0.742',
      '0.742',
      '0.628',
      '0.908',
    ]);
    // A window too small for any HUD keeps it at a quarter rather than dividing by nothing or less.
    expect([scaleAt(1280, 142), scaleAt(1280, 100), scaleAt(40, 600)]).toEqual(['0.25', '0.25', '0.25']);
  });

  it('names the globes Gesundheit and Willenskraft in German', () => {
    setLocale('de');
    const { hud } = makeHUD();
    expect([...hud.root.querySelectorAll('.hud-globe')].map((globe) => globe.getAttribute('aria-label'))).toEqual(['Gesundheit', 'Willenskraft']);
  });
});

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

  it("lays the doll on the bag's columns at 8 and at 6, the head to the feet down the first in the body's order, the neck, the hands, and the bracelets down the last, the main and the off hand under the body, and the bag's items at their places", () => {
    const { hud, $, named } = makeHUD();
    const rare: ItemInstance = { ...item('cap'), rarity: 'rare', affixes: [{ affixId: 'health', value: 4 }] };
    hud.renderCharacter(
      {
        coins: 107,
        equipped: { head: rare, mainHand: item('cudgel'), bracelet1: item('bracelet') },
        bag: [
          { place: 5, item: { ...item('dagger'), rarity: 'uncommon' } },
          { place: 0, item: item('moonstone') },
          { place: 2, item: { id: 'wimple', baseId: 'cap', tier: 3, rarity: 'epic', affixes: [], line: 'healer' } },
        ],
      },
      FIGHTER,
      undefined,
    );
    expect($('.hud-purse').textContent).toBe('Your purse107c');
    const grid = (node: HTMLElement): string => `${node.style.gridColumn} ${node.style.gridRow}`;
    const slots = ['head', 'shoulders', 'chest', 'legs', 'feet', 'neck', 'hands', 'bracelet1', 'bracelet2', 'mainHand', 'offHand'];
    expect(slots.map((slot) => grid(slotPlace(hud.root, slot)))).toEqual(['1 1', '1 2', '1 3', '1 4', '1 5', '8 1', '8 2', '8 3', '8 4', '4 5', '5 5']);
    expect(grid(hud.portraits.body)).toBe('2 / 8 1 / 5');
    const finger = makeHUD(true).hud;
    expect(slots.map((slot) => grid(slotPlace(finger.root, slot)))).toEqual(['1 1', '1 2', '1 3', '1 4', '1 5', '6 1', '6 2', '6 3', '6 4', '3 5', '4 5']);
    expect(grid(finger.portraits.body)).toBe('2 / 6 1 / 5');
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
      'hud-item hud-rarity--rare',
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

    $('.hud-purse').dispatchEvent(new Event('dblclick'));
    $('.hud-purse').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(named('onTellPurse')).toEqual([[], []]);
  });

  it("gives a mouse Items and Stats tabs and a finger Gear, Items, and Stats, the finger's doll on a tab of its own", () => {
    for (const coarse of [false, true]) {
      const { hud, $ } = makeHUD(coarse);
      const tabs = [...$('.hud-window--character [role="tablist"]').children] as HTMLButtonElement[];
      const showing = () =>
        [...hud.root.querySelectorAll<HTMLElement>('.hud-page')]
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
      tabs.at(-1)!.click();
      expect([showing(), tabs.at(-1)!.getAttribute('aria-selected')]).toEqual([['Stats'], 'true']);
    }
  });

  it('totals what ranks and gear give, grouped, with where each comes from, and marks a total that changed since it was last shown', () => {
    const { hud, $ } = makeHUD();
    const sword: ItemInstance = {
      ...item('sword'),
      rarity: 'uncommon',
      affixes: [
        { affixId: 'damage', value: 2 },
        { affixId: 'swing-speed', value: 5 },
      ],
    };
    const fighter: LucidityMessage = {
      role: 'fighter',
      ranks: [
        { teachingId: 'toughening', rank: 2, practice: 0 },
        { teachingId: 'strike', rank: 1, practice: 0 },
        { teachingId: 'guard', rank: 1, practice: 0 },
        { teachingId: 'follow-through', rank: 1, practice: 0 },
      ],
    };
    const worn = carrying({ worn: [sword, item('shield'), item('cap')] });
    hud.renderCharacter(worn, fighter, undefined);
    $<HTMLButtonElement>('[data-tab="stats"]').click();
    const says = () =>
      [...hud.root.querySelectorAll('.hud-stats__group')].map((group) => [
        group.querySelector('.hud-stats__title')?.textContent,
        ...[...group.querySelectorAll('.hud-stat')].map((line) => [...line.children].map((part) => part.textContent).join(' | ')),
      ]);
    expect(says()).toEqual([
      ['Pools', 'Health | 120 | +20 ranks', 'Spirit | 100', 'Balance | 100'],
      [
        'Offense',
        'Damage a swing | 16 | Short Sword: 11 · +3 ranks · +2 gear',
        'Time between swings | 0.85 s | +15% Swing Speed',
        'Balance a swing | 24',
        'Your swings land | 75%',
      ],
      ['Defense', 'Guard | 12 | +8 ranks · +4 gear', 'Ghost strikes land | 48% | 60% − 12% Guard', '...with no Balance left | 78%'],
      ['Recovery', 'Health a second | 0.5', 'Balance a second | 12', 'Spirit a second | 1.05 | +5% Spirit Recovery'],
    ]);
    expect(hud.root.querySelectorAll('.hud-stat--changed')).toHaveLength(0);

    // Changed while the Items tab shows, marked once the Stats show again.
    $<HTMLButtonElement>('[data-tab="items"]').click();
    hud.renderCharacter(carrying({ worn: [sword, item('shield'), item('cap'), item('amulet')] }), fighter, undefined);
    $<HTMLButtonElement>('[data-tab="stats"]').click();
    expect([...hud.root.querySelectorAll('.hud-stat--changed')].map((line) => line.getAttribute('data-stat'))).toEqual(['spirit']);

    hud.renderCharacter(carrying(), { role: 'healer', ranks: [{ teachingId: 'depth', rank: 1, practice: 0 }] }, undefined);
    expect(says().at(-1)).toEqual(['Mending', 'Health a mend | 15 | +5 ranks']);
    hud.renderCharacter(carrying(), { role: 'mystic', ranks: [] }, undefined);
    expect(says().at(-1)).toEqual(['Warding', 'Ward strength | 100%']);

    // A piece of the role's set adds its Warding line at once. Its set's first step takes hold at two pieces, Ward's share included in Ward strength.
    hud.renderCharacter(carrying({ worn: setOf(1, 'mystic') }), { role: 'mystic', ranks: [] }, undefined);
    expect(says().slice(-2)).toEqual([['Warding', 'Ward strength | 130% | +30% Ward Strength'], ['The Marsh Witch (1/6)']]);
    hud.renderCharacter(carrying({ worn: setOf(2, 'mystic') }), { role: 'mystic', ranks: [] }, undefined);
    expect(says().slice(-2)).toEqual([
      ['Warding', 'Ward strength | 200% | +60% Ward Strength'],
      ['The Marsh Witch (2/6)', '(2) Ward holds a quarter more. | '],
    ]);
    // A piece in every armor and jewelry slot still counts to the set's six.
    hud.renderCharacter(carrying({ worn: setOf(9, 'mystic') }), { role: 'mystic', ranks: [] }, undefined);
    expect(says().at(-1)?.[0]).toBe('The Marsh Witch (6/6)');
    // Another role's pieces count toward nothing.
    hud.renderCharacter(carrying({ worn: setOf(2, 'healer') }), { role: 'mystic', ranks: [] }, undefined);
    expect(says().at(-1)).toEqual(['Warding', 'Ward strength | 100%']);
  });

  it("shows an item's tip with its icon on a mouse resting on it, with how a double click or a right click acts", () => {
    const { hud, button } = makeHUD();
    hud.renderCharacter(carrying({ worn: [item('cudgel')], bag: [item('wand')] }), FIGHTER, undefined);
    button('Character').click();
    hover(itemIn(bagPlace(hud.root, 0)));
    expect(tipSays(hud.root)).toEqual([
      'Wand',
      'Common',
      'Off hand',
      'In the off hand, it lets a Mystic use their abilities.',
      'Sells for 40c',
      'Right-click or double-click to equip.',
    ]);
    expect(drawnIcon(hud.root.querySelector('[role="tooltip"] .hud-tip__top'))).toBe(ITEM_ICONS.wand);
    hover(itemIn(slotPlace(hud.root, 'mainHand')));
    expect(tipSays(hud.root)?.at(-1)).toBe('Right-click or double-click to unequip.');
  });

  it("draws armor as its design's icon at the tier it rolled, in its place and in its tip", () => {
    const { hud, button } = makeHUD();
    hud.renderCharacter(carrying({ worn: [{ ...item('tunic'), tier: 3 }], bag: [item('tunic', 'tunic-2')] }), FIGHTER, undefined);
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
    hud.renderCharacter(carrying({ bag: [trousers, bracelet] }), FIGHTER, undefined);
    button('Character').click();
    hover(itemIn(bagPlace(hud.root, 0)));
    expect(tipSays(hud.root)).toEqual([
      'Field Pants of the Bulwark',
      'Magic',
      'Legs',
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
      '+3 Damage',
      'Sells for 38c',
      'Right-click or double-click to equip.',
    ]);
  });

  it("shows an item's tip on a finger's hold, without a click to act by", () => {
    vi.useFakeTimers();
    try {
      const { hud } = makeHUD(true);
      hud.renderCharacter(carrying({ bag: [item('wand')] }), FIGHTER, undefined);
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
    hud.renderCharacter(carrying({ worn: [item('cudgel')], bag: [item('moonstone'), item('bracelet')] }), FIGHTER, undefined);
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
    hud.renderCharacter(bag, FIGHTER, false);
    button('Character').click();
    hover(itemIn(bagPlace(hud.root, 0)));
    expect(tipSays(hud.root)?.slice(-2)).toEqual(['Sells for 12c', 'Right-click or double-click to sell.']);
    point(itemIn(bagPlace(hud.root, 0)), 'pointerdown', { button: 2 });
    itemIn(bagPlace(hud.root, 0)).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    doubleClick(itemIn(bagPlace(hud.root, 1)));
    doubleClick(itemIn(slotPlace(hud.root, 'mainHand')));
    expect([named('onSell'), named('onEquip'), named('onUnequip')]).toEqual([[['cap-1'], ['bracelet-1']], [], [['mainHand']]]);

    hud.renderCharacter(bag, FIGHTER, undefined);
    doubleClick(itemIn(bagPlace(hud.root, 0)));
    expect([named('onSell'), named('onEquip')]).toEqual([[['cap-1'], ['bracelet-1']], [['cap-1']]]);
  });

  it('sells nothing while a trade holds the lock, and never the Moonstone, which it wears', () => {
    const { hud, named } = makeHUD();
    hud.renderCharacter(carrying({ bag: [item('cap'), item('moonstone')] }), FIGHTER, true);
    doubleClick(itemIn(bagPlace(hud.root, 0)));
    doubleClick(itemIn(bagPlace(hud.root, 1)));
    expect([named('onSell'), named('onEquip')]).toEqual([[], [['moonstone-1']]]);
  });

  it("offers Sell on a finger's card at the shop, named for the item, and grays it out while a trade holds the lock", () => {
    const { hud, $, named } = makeHUD(true);
    const uncommon: ItemInstance = { ...item('sword'), rarity: 'uncommon', affixes: [{ affixId: 'damage', value: 2 }] };
    hud.renderCharacter(carrying({ bag: [uncommon, item('moonstone')] }), FIGHTER, true);
    pointerPress(itemIn(bagPlace(hud.root, 0)), 'touch');
    expect(cardSays(hud.root)?.slice(-3)).toEqual(['Drop', 'Equip', 'Sell for 88c']);
    const sell = (): HTMLButtonElement => $<HTMLButtonElement>('.hud-item-card button:last-child');
    expect([sell().getAttribute('aria-label'), sell().disabled]).toEqual(['Sell Short Sword of Might for 88c', true]);
    hud.renderCharacter(carrying({ bag: [uncommon, item('moonstone')] }), FIGHTER, false);
    expect(sell().disabled).toBe(false);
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
    hud.renderCharacter(carrying({ worn: [item('cudgel')], bag }), FIGHTER, undefined);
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
    hud.renderCharacter(carrying({ worn: [item('cudgel')], bag: [uncommon, item('moonstone'), item('cap')] }), FIGHTER, undefined);
    const sword = itemIn(bagPlace(hud.root, 0));
    pointerPress(sword, 'touch');
    expect(cardSays(hud.root)).toEqual(['Short Sword of Might', 'Magic', 'Main hand', '13 damage, 24 balance a swing', 'Sells for 88c', 'Drop', 'Equip']);
    expect([sword.getAttribute('aria-expanded'), $('.hud-item-card').getAttribute('aria-label')]).toEqual(['true', 'Short Sword of Might']);
    pointerPress($('.hud-item-card button:last-child'), 'touch');
    expect([named('onEquip'), cardSays(hud.root), sword.getAttribute('aria-expanded')]).toEqual([[['sword-1']], undefined, 'false']);

    // The Moonstone is never dropped, and a worn item is put away rather than dropped.
    pointerPress(itemIn(bagPlace(hud.root, 1)), 'touch');
    expect(cardSays(hud.root)?.slice(-2)).toEqual(['In the off hand, it lets a Healer mend and use their abilities.', 'Equip']);
    pointerPress(itemIn(slotPlace(hud.root, 'mainHand')), 'touch');
    expect(cardSays(hud.root)?.slice(-2)).toEqual(['Sells for 15c', 'Unequip']);
    pointerPress($('.hud-item-card button'), 'touch');
    pointerPress(itemIn(bagPlace(hud.root, 2)), 'touch');
    pointerPress($('.hud-item-card button'), 'touch');
    expect([named('onUnequip'), named('onDropItem')]).toEqual([[['mainHand']], [['cap-1']]]);
  });

  it("closes an item's card on a second tap on it, a press anywhere else, a scroll that moves the item, and a resize, and keeps it open on a press inside it", () => {
    const { hud, $ } = makeHUD(true);
    hud.renderCharacter(carrying({ bag: [item('cap'), item('boots')] }), FIGHTER, undefined);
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
    hud.renderCharacter(inventory(), FIGHTER, undefined);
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
    hud.renderCharacter(inventory(), FIGHTER, undefined);
    expect([cardSays(hud.root)?.[0], lines.scrollTop]).toEqual(['Courier Straw Hat', 40]);
    pointerPress(itemIn(bagPlace(hud.root, 1)), 'touch');
    expect([cardSays(hud.root)?.[0], lines.scrollTop]).toEqual(['Trail Boots', 0]);
  });

  it('opens a card from the keyboard with its button focused, and hands the keyboard back to the item when Escape closes it', () => {
    const { hud, $ } = makeHUD();
    hud.renderCharacter(carrying({ worn: [item('cudgel')] }), FIGHTER, undefined);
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
    hud.renderCharacter(carrying({ worn: [item('cudgel')], bag }), FIGHTER, undefined);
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
    hud.renderCharacter(carrying({ worn: [item('cudgel')], bag }), FIGHTER, undefined);
    pointerPress(itemIn(slotPlace(hud.root, 'mainHand')), 'touch');
    expect(cardSays(hud.root)).toEqual(['Cudgel', 'Common', 'Main hand', '8 damage, 18 balance a swing', 'Sells for 15c', 'Your bag is full.', 'Unequip']);
    expect($<HTMLButtonElement>('.hud-item-card button').disabled).toBe(true);

    hud.renderCharacter(carrying({ worn: [item('cudgel')], bag: bag.slice(1) }), FIGHTER, undefined);
    expect([cardSays(hud.root)?.at(-1), $<HTMLButtonElement>('.hud-item-card button').disabled]).toEqual(['Unequip', false]);
    pointerPress($('.hud-item-card button'), 'touch');
    expect(named('onUnequip')).toEqual([['mainHand']]);
  });

  it('keeps an open card on its item where the item now stands, and closes it once the item is gone', () => {
    const { hud } = makeHUD(true);
    hud.renderCharacter(carrying({ bag: [item('cap'), item('boots')] }), FIGHTER, undefined);
    pointerPress(itemIn(bagPlace(hud.root, 1)), 'touch');
    hud.renderCharacter({ coins: 0, equipped: {}, bag: [{ place: 7, item: item('boots') }] }, FIGHTER, undefined);
    expect([cardSays(hud.root)?.[0], itemIn(bagPlace(hud.root, 7)).getAttribute('aria-expanded')]).toEqual(['Trail Boots', 'true']);
    hud.renderCharacter(carrying({ worn: [item('boots')] }), FIGHTER, undefined);
    expect([cardSays(hud.root)?.at(-1), itemIn(slotPlace(hud.root, 'feet')).getAttribute('aria-expanded')]).toEqual(['Unequip', 'true']);
    hud.renderCharacter(carrying(), FIGHTER, undefined);
    expect(cardSays(hud.root)).toBeUndefined();
  });

  it("closes an open item's card on Escape before the window, and with the window", () => {
    const { hud, button } = makeHUD(true);
    hud.renderCharacter(carrying({ bag: [item('cap')] }), FIGHTER, undefined);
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
    hud.renderCharacter(carrying({ bag: [item('cap'), item('boots')] }), FIGHTER, undefined);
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
    hud.renderCharacter(carrying({ worn: [item('bracelet', 'bracelet-0')], bag: [item('bracelet'), item('cap')] }), FIGHTER, undefined);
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
    hud.renderCharacter(carrying({ bag: [item('trousers')] }), FIGHTER, undefined);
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

  describe("another role's set piece", () => {
    const wimple: ItemInstance = { id: 'wimple-1', ...setPieceItem('cap', 3, 'healer') };
    const HEALER_READER: LucidityMessage = { role: 'healer', ranks: [] };
    /** Who alone can wear the set piece in a tip or a card, and whether it rules the reader out. */
    const restriction = (part: Element | null): [string | null, boolean] | undefined => {
      const fact = part?.querySelectorAll('.hud-tip__fact')[2];
      return fact === undefined ? undefined : [fact.textContent, fact.classList.contains('hud-tip__fact--refused')];
    };
    /** The set's title and each of its steps in a tip or a card, each with whether it is lit. */
    const setSays = (part: Element | null): [string | null, boolean][] =>
      [...(part?.querySelectorAll('.hud-tip__line') ?? [])]
        .filter((line) => /\(\d\/6\)$|^\(\d\)/.test(line.textContent ?? ''))
        .map((line) => [line.textContent, !line.classList.contains('hud-tip__line--off')]);
    const tip = (root: HTMLElement) => root.querySelector('[role="tooltip"]');
    const card = (root: HTMLElement) => root.querySelector('.hud-item-card');

    it("says in red on its tip and card that only its line's role can wear it, and lists its set's steps unlit", () => {
      const { hud, button } = makeHUD();
      hud.renderCharacter(carrying({ bag: [wimple] }), FIGHTER, undefined);
      button('Character').click();
      hover(itemIn(bagPlace(hud.root, 0)));
      const unlit: [string, boolean][] = [
        ['The Votive Flame (0/6)', true],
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
      hud.renderCharacter(carrying({ worn: setOf(3, 'healer'), bag: [wimple] }), HEALER_READER, undefined);
      button('Character').click();
      hover(itemIn(bagPlace(hud.root, 0)));
      expect([restriction(tip(hud.root)), setSays(tip(hud.root))]).toEqual([
        ['Healers only', false],
        [
          ['The Votive Flame (3/6)', true],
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
      ]);

      hud.renderCharacter(carrying({ worn: setOf(9, 'healer'), bag: [wimple] }), HEALER_READER, undefined);
      itemIn(bagPlace(hud.root, 0)).click();
      expect(setSays(card(hud.root))).toEqual([
        ['The Votive Flame (6/6)', true],
        ['(2) Renewal lasts 4 s longer.', true],
        ["(4) Deep Mend's channel is a third shorter.", true],
        ['(6) Radiance heals a third more.', true],
      ]);
    });

    it('grays out Equip on its card, saying who can wear it, keeps Drop, and leaves the equip hint off its tip', () => {
      const { hud, $, button, named } = makeHUD();
      hud.renderCharacter(carrying({ bag: [wimple] }), FIGHTER, undefined);
      button('Character').click();
      hover(itemIn(bagPlace(hud.root, 0)));
      expect(tipSays(hud.root)).not.toContain('Right-click or double-click to equip.');
      itemIn(bagPlace(hud.root, 0)).click();
      expect(restriction(card(hud.root))).toEqual(['Healers only', true]);
      expect(cardSays(hud.root)?.slice(-3)).toEqual(['Only Healers can wear this.', 'Drop', 'Equip']);
      expect([...hud.root.querySelectorAll<HTMLButtonElement>('.hud-item-card button')].map((node) => [node.textContent, node.disabled])).toEqual([
        ['Drop', false],
        ['Equip', true],
      ]);
      $<HTMLButtonElement>('.hud-item-card button:last-child').click();
      expect(named('onEquip')).toEqual([]);
    });

    it('refuses it to a double click, a drag onto a slot, and a worn piece dragged onto its place, saying who can wear it, but moves it within the bag', () => {
      const { hud, named } = makeHUD();
      hud.renderCharacter(carrying({ worn: [item('cap')], bag: [wimple] }), FIGHTER, undefined);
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

  it('puts a worn item away at the place it is let go on, and refuses a full bag where the item there does not fit its slot', () => {
    const { hud, named } = makeHUD();
    hud.renderCharacter(carrying({ worn: [item('cap')], bag: [item('boots')] }), FIGHTER, undefined);
    carry(itemIn(slotPlace(hud.root, 'head')), bagPlace(hud.root, 4));
    expect(named('onMoveItem')).toEqual([['cap-1', 4]]);

    const bag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item(index === 3 ? 'cap' : 'boots', `piece-${index}`));
    hud.renderCharacter(carrying({ worn: [item('cap')], bag }), FIGHTER, undefined);
    carry(itemIn(slotPlace(hud.root, 'head')), bagPlace(hud.root, 5));
    expect([named('onMoveItem'), refusal(hud.root)]).toEqual([[['cap-1', 4]], 'Your bag is full.']);
    carry(itemIn(slotPlace(hud.root, 'head')), bagPlace(hud.root, 3));
    expect(named('onMoveItem')).toEqual([
      ['cap-1', 4],
      ['cap-1', 3],
    ]);
  });

  it("says on a worn item's ghost over a place that the full bag refuses it, marking the place refused, and refuses it there on letting go", () => {
    const { hud, named } = makeHUD();
    const bag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item(index === 3 ? 'cap' : 'boots', `piece-${index}`));
    hud.renderCharacter(carrying({ worn: [item('cap')], bag }), FIGHTER, undefined);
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
      hud.renderCharacter(carrying({ worn: [item('cap')], bag: [item('boots'), item('moonstone')] }), FIGHTER, undefined);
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
      hud.renderCharacter(carrying({ worn: [item('cap')], bag }), FIGHTER, undefined);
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
      hud.renderCharacter(carrying({ bag: [item('cap')] }), FIGHTER, undefined);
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

  it('marks the whole document as grabbing from the lift until the item is let go or Escape lets go of it, so the grabbing hand shows over the world too', () => {
    const { hud } = makeHUD();
    hud.renderCharacter(carrying({ bag: [item('cap')] }), FIGHTER, undefined);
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
    expect([pressed, lifted, letGo, carryingNow()]).toEqual([false, true, false, false]);
  });

  it('lets go of an item carried on Escape, before the card and the window', () => {
    const { hud, named } = makeHUD();
    hud.renderCharacter(carrying({ bag: [item('cap')] }), FIGHTER, undefined);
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

  it('marks the whole document as grabbing while the body is turned by a drag, until the drag lets go', () => {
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
    hud.openBodyHole(new DOMRect(964.4, 182, 256, 172));
    expect(hole()).toEqual(['64px', '82px', '256px', '172px']);
    hud.openBodyHole(new DOMRect(0, 0, 0, 0));
    expect(hole()).toEqual(['', '', '', '']);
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
    expect(hud.root.querySelector('img')).toBeNull();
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

describe("a finger's HUD", () => {
  it('puts the frames in one strip at the top, with the clock and ≡ at its end, and the pools on the own frame', () => {
    const { hud, $ } = makeHUD(true);
    const strip = $('.hud-strip');
    expect([...strip.children].map((node) => node.className.split(' ').find((name) => name.startsWith('hud-')))).toEqual([
      'hud-unit',
      'hud-unit',
      'hud-strip__spacer',
      'hud-clock',
      'hud-sheet-toggle',
    ]);
    expect(hud.root.querySelector('.hud-globe')).toBeNull();
    hud.renderPools(POOLS, false);
    expect([...$('.hud-unit--self').querySelectorAll('.hud-bar')].map((bar) => bar.getAttribute('aria-label'))).toEqual(['Health 30/60', 'Spirit 5/10']);
    hud.renderSelf(HEALER);
    expect([hud.portraits.own.parentElement, hud.portraits.target.parentElement]).toEqual([$('.hud-unit--self'), $('.hud-unit--target')]);
    expect($('.hud-balance--bar .hud-bar__fill').style.width).toBe('25.00%');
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
    };
    const shownQuests = () =>
      [...$('.hud-tracker__list').children].filter((node) => !node.classList.contains('hidden')).map((node) => node.getAttribute('data-quest'));
    hud.showQuestNews(moved(log.active[1]!));
    hud.renderQuests(log, [], undefined, undefined);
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
    hud.renderQuests({ active: [log.active[0]!], done: [] }, [], undefined, undefined);
    expect(fold.classList.contains('hidden')).toBe(true);

    // Past the 3 quests listed, unfolding shows the 3 and "+N more" for the rest.
    hud.renderQuests({ active: [...log.active, { questId: 'into-the-crypt', progress: [0] }], done: [] }, [], undefined, undefined);
    const more = $('.hud-tracker__more');
    expect([shownQuests(), fold.textContent, more.classList.contains('hidden')]).toEqual([['restless-graves'], '+2 more', true]);
    fold.click();
    expect([shownQuests(), more.classList.contains('hidden'), more.textContent]).toEqual([
      ['restless-graves', 'cracked-skulls', 'newcomer-errand'],
      false,
      '+1 more',
    ]);

    hud.openWindow('players');
    expect($('.hud-tracker').classList.contains('hidden')).toBe(true);
    hud.closeWindow('players');
    hud.setCarrierPanelOpen(true);
    expect($('.hud-tracker').classList.contains('hidden')).toBe(true);
  });

  it('keeps its size in a small window', () => {
    const { hud } = makeHUD(true);
    hud.setViewport(480, 330);
    expect(hud.root.style.getPropertyValue('--hud-scale')).toBe('');
  });

  it('puts slot 1 under the right thumb, slots 2 to 6 on an arc round it, Run at its end, the gaze lock beyond Run, and the next target and the pickup over the lock and Run', () => {
    const { hud, $, button, named } = makeHUD(true);
    const thumb = $('.hud-thumb');
    const orbs = [...thumb.children] as HTMLElement[];
    expect(orbs.map((orb) => orb.className)).toEqual([
      'hud-orb hud-orb--act',
      ...Array(5).fill('hud-orb hud-orb--empty'),
      'hud-orb hud-orb--run',
      'hud-orb hud-orb--lock',
      'hud-orb hud-orb--next-target',
      'hud-orb hud-orb--pickup',
    ]);
    expect(orbs.slice(1, 6).map((orb) => orb.textContent)).toEqual(['2', '3', '4', '5', '6']);
    // Each orb on the arc lies the arc's radius from slot 1.
    const at = (orb: HTMLElement) => ({ x: Number.parseFloat(orb.style.left), y: Number.parseFloat(orb.style.top) });
    const act = at(orbs[0]!);
    for (const orb of orbs.slice(1, 6)) expect(Math.hypot(at(orb).x - act.x, at(orb).y - act.y)).toBeCloseTo(145, 3);
    expect($('.hud-orb--run').textContent).toBe('Run');
    // The lock stands beyond Run from slot 1, and among what covers the play field.
    expect(at(orbs[7]!).x).toBeLessThan(at(orbs[6]!).x);
    expect(hud.occluders).toContain(orbs[7]);
    // The next target stands straight over the lock and the pickup over Run, each a 52 px orb and the arc's gap higher, clear of the arc.
    const arcGap = Math.hypot(at(orbs[2]!).x - at(orbs[1]!).x, at(orbs[2]!).y - at(orbs[1]!).y) - 48;
    for (const [over, under] of [
      [orbs[8]!, orbs[7]!],
      [orbs[9]!, orbs[6]!],
    ] as const) {
      expect([at(over).x, at(under).y - at(over).y]).toEqual([at(under).x, expect.closeTo(52 + arcGap, 0)]);
      for (const slot of orbs.slice(1, 6)) expect(Math.hypot(at(over).x - at(slot).x, at(over).y - at(slot).y)).toBeGreaterThan(52 / 2 + 48 / 2);
      expect(hud.occluders).toContain(over);
    }
    button('Next target').click();
    button('Pick up').click();
    expect([named('onNextTarget'), named('onPickUp')]).toEqual([[[]], [[]]]);
    hud.renderSlotOne(false, 'mend', false, undefined);
    expect(orbs[0]!.getAttribute('aria-label')).toBe('Mend');
    expect(hud.root.querySelector('.hud-menu')).toBeNull();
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

  it('opens a sheet from ≡ with Players, Character, the Quest log, Emotes, Settings, and the study line, and shows one window at a time in its place', () => {
    const { hud, $, button, named } = makeHUD(true);
    const sheet = $('.hud-sheet');
    hud.renderLucidity({ role: 'healer', ranks: [{ teachingId: 'touch', rank: 2, practice: 20 }], study: 'touch' });
    expect(sheet.classList.contains('hidden')).toBe(true);

    button('Menu').click();
    expect(sheet.classList.contains('hidden')).toBe(false);
    expect(button('Menu').getAttribute('aria-expanded')).toBe('true');
    expect([...sheet.querySelectorAll('button')].map((node) => node.textContent)).toEqual(['Players', 'Character', 'Quest log', 'Emotes', 'Settings']);
    expect(sheet.querySelector('.hud-study')?.textContent).toBe('Studying Touch · 40%');

    const press = (label: string) => [...sheet.querySelectorAll('button')].find((node) => node.textContent === label)!.click();
    press('Players');
    expect([sheet.classList.contains('hidden'), hud.isWindowOpen('players')]).toEqual([true, true]);
    button('Menu').click();
    press('Character');
    expect([hud.isWindowOpen('players'), hud.isWindowOpen('character')]).toEqual([false, true]);
    // The window covers the thumb, which would show through the plate's opening over the body.
    expect(hud.root.classList.contains('hud--character-open')).toBe(true);
    button('Menu').click();
    press('Quest log');
    expect([hud.isWindowOpen('character'), hud.isWindowOpen('quests')]).toEqual([false, true]);
    button('Menu').click();
    press('Emotes');
    expect([hud.isWindowOpen('quests'), hud.isWindowOpen('emotes')]).toEqual([false, true]);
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
    hud.setCarrierPanelOpen(true);
    expect([hud.isWindowOpen('quests'), hud.root.classList.contains('hud--beside-carrier-panel'), hud.windowsBesideCarrierPanel]).toEqual([
      false,
      false,
      false,
    ]);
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
    expect([...$('.hud-chat-peek').children].map((line) => line.textContent)).toEqual(['A entered the game.', 'B entered the game.', 'C entered the game.']);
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
  it('shows at once over an ability: its name, key, cost in its pool, timing and reach at the rank held, what it teaches, and why it waits', () => {
    const { hud, button } = makeHUD();
    hud.renderAbilities([{ ...ready('deep-mend', 2), refusal: 'cost' }]);
    const slot = button('Deep Mend');
    hover(slot.querySelector('.hud-glyph')!);

    const tip = hud.root.querySelector<HTMLElement>('[role="tooltip"]')!;
    expect(tipSays(hud.root)).toEqual([
      'Deep Mend',
      '2',
      '18 Spirit',
      '1.35 s channel',
      '6 s cooldown',
      'The dreamer you target, up to 5 m away, or yourself',
      'Stand still and pour a deep mend into the dreamer you target, or into yourself. Moving breaks it off. Each rank mends more, and sooner.',
      'Not enough Spirit',
    ]);
    expect(tip.querySelector('.hud-tip__fact')?.className).toBe('hud-tip__fact hud-tip__fact--spirit');
    expect(slot.getAttribute('aria-describedby')).toBe(tip.id);

    // Waiting only on its own cooldown, it counts down to ready.
    hud.renderAbilities([{ ...ready('deep-mend', 2), cooldown: { startedAtMs: 0, endsAtMs: 4200, global: false } }]);
    hud.tick(clock, NO_CLOCK);
    expect(tipSays(hud.root)?.at(-1)).toBe('Ready in 4 s');
    clock = 2300;
    hud.tick(clock, NO_CLOCK);
    expect(tipSays(hud.root)?.at(-1)).toBe('Ready in 2 s');

    // A Fighter's ability spends Balance, lands at once, and names what it needs in hand.
    hud.renderAbilities([{ ...ready('cleave'), refusal: 'hand' }]);
    hover(button('Cleave'));
    expect(tipSays(hud.root)?.slice(2, 6)).toEqual(['16 Balance', 'Instant', '6 s cooldown', 'Nightmares in reach, in front of you']);
    expect(tipSays(hud.root)?.at(-1)).toBe('Needs a weapon or an empty main hand');

    // The set worn shortens what its steps change: the Fighters' six pieces Lunge's cooldown, the Healers' four Deep Mend's channel.
    hud.renderAbilities([ready('lunge', 1, setBonusesOf(carrying({ worn: setOf(6, 'fighter') }).equipped, 'fighter'))]);
    hover(button('Lunge'));
    expect(tipSays(hud.root)?.slice(2, 5)).toEqual(['12 Balance', 'Instant', '6.67 s cooldown']);
    hud.renderAbilities([ready('deep-mend', 2, setBonusesOf(carrying({ worn: setOf(4, 'healer') }).equipped, 'healer'))]);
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

  it('names slot 1, Run, and an empty slot with their keys, and an effect with what it does and its seconds left', () => {
    const { hud, $, button } = makeHUD();
    hud.renderSlotOne(false, 'attack', false, undefined);
    hover($('.hud-slot--act'));
    expect(tipSays(hud.root)).toEqual(['Attack', '1']);
    hover(button('Run'));
    expect(tipSays(hud.root)).toEqual(['Run', 'R']);
    hover($('.hud-slot--empty'));
    expect(tipSays(hud.root)).toEqual(['Empty slot', '2', 'An ability you learn takes this slot.']);

    hud.renderSelf({ ...HEALER, effects: [{ effectId: 'renewing', endsAtMs: 9200 }] });
    hover($('.hud-effect__glyph'));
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
    const glyph = slot.querySelector('.hud-glyph')!;

    hover(glyph);
    // Moving within the part keeps it.
    point(glyph, 'pointerout', { relatedTarget: slot });
    expect(tipSays(hud.root)?.[0]).toBe('Brace');
    point(slot, 'pointerout', { relatedTarget: $('.hud-slots') });
    expect(tipSays(hud.root)).toBeUndefined();
    expect(slot.hasAttribute('aria-describedby')).toBe(false);

    hover(slot);
    point(slot, 'pointerdown');
    expect(tipSays(hud.root)).toBeUndefined();

    hover(button('Run'));
    document.dispatchEvent(new Event('scroll'));
    expect(tipSays(hud.root)).toBeUndefined();

    hover(slot);
    hud.renderAbilities([ready('lunge')]);
    hud.tick(clock, NO_CLOCK);
    expect(tipSays(hud.root)).toBeUndefined();

    hover(button('Run'));
    hud.setShown(false);
    expect(tipSays(hud.root)).toBeUndefined();
  });

  it('shows nothing for a press held from the play field or for a finger passing over', () => {
    const { hud, button } = makeHUD();
    hover(button('Run'), { buttons: 1 });
    expect(tipSays(hud.root)).toBeUndefined();
    hover(button('Run'), { pointerType: 'touch' });
    expect(tipSays(hud.root)).toBeUndefined();
  });

  it("shows a finger's tip after a hold, without using what it holds, while a quick tap uses it as ever", () => {
    vi.useFakeTimers();
    try {
      const { hud, button, named } = makeHUD(true);
      hud.renderAbilities([ready('cleave')]);
      const orb = button('Cleave');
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

  it("lets go of a finger's hold that slides past the tap slop, showing no tip, and the press is a press as ever", () => {
    vi.useFakeTimers();
    try {
      const { hud, button, named } = makeHUD(true);
      hud.renderAbilities([ready('cleave')]);
      const orb = button('Cleave');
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

  it('takes the colors the world draws its effects, drops, and quest markers in, on the HUD and on the sensed markers', () => {
    for (const root of [makeHUD().hud.root, new SensedMarkers().root]) {
      expect(
        ['--hud-moonlight', '--hud-raise', '--hud-dream', '--hud-rarity-uncommon', '--hud-quest-gold', '--hud-quest-gray'].map((name) =>
          root.style.getPropertyValue(name),
        ),
      ).toEqual(['#d8e6ff', '#ffd27a', '#c4a8ff', '#7aea4b', '#ffcf40', '#b8b8b8']);
    }
  });

  it('leaves no browser tooltip on any part of the HUD', () => {
    const { hud } = makeHUD();
    const ghost = clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost' });
    hud.renderPools(POOLS, false);
    hud.renderSlotOne(false, 'attack', false, undefined);
    hud.renderAbilities([ready('brace')]);
    hud.renderSelf({ ...HEALER, effects: [{ effectId: 'braced', endsAtMs: 4200 }], channel: { abilityId: 'deep-mend', startedAtMs: 1000, endsAtMs: 2500 } });
    hud.renderTarget({ entity: ghost, health: 1, effects: [{ effectId: 'challenged' }], channel: undefined, raise: undefined }, false);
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
