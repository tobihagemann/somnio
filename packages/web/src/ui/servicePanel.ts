import {
  BOUNTY_BOARD,
  MARKET_WARES,
  QUEST_IDS,
  TRIAL_QUESTS,
  TRIAL_REWARDS,
  advancedQuests,
  bagHasRoom,
  baseItem,
  boardTurnsAt,
  bountyIdOf,
  bountiesOfferedAt,
  bountyQuest,
  bountyTurnedInAt,
  grantPlace,
  masterRole,
  mayAccept,
  mayTakeBounty,
  objectiveLines,
  commonItem,
  SPEC_LEVEL,
  pointsSpent,
  pointsSpentInBuild,
  goodPrice,
  itemCondition,
  repairAllPrice,
  repairPrice,
  resetPrice,
  specTreePoints,
  specsOf,
  stowedFor,
  quest,
  reachesLevel,
  questCarriedBy,
  questComplete,
  questLogFull,
  salePrice,
  trialRole,
  turnInExperience,
  turnInFor,
  visiting,
  itemState,
} from '@somnio/core';
import type {
  ActiveQuest,
  Bounty,
  Inventory,
  Item,
  ItemInstance,
  People,
  QuestId,
  QuestLog,
  QuestOrBountyId,
  QuestCarrier,
  QuestReward,
  MarketWare,
} from '@somnio/core';
import type { ProgressionMessage, Role, Service, Spec } from '@somnio/protocol';
import type { ServiceCarrier, DayGoods, ShownChest } from '@/client';
import type { QuestOwnMarker } from '@/scene/questMarkers';
import { t, wholeNumber } from '@/i18n';
import { PATH_PICTURES } from './abilityPictures';
import { ChestShelves } from './chestShelves';
import { button, element, picture, replaceChildren, setHidden, smallButton } from './dom';
import { HUD_ICONS, glyph } from './hudIcons';
import { setTip } from './hudTooltip';
import { closeButton } from './hudWindows';
import { itemSlot } from './itemIcons';
import {
  comparable,
  conditionText,
  itemLines,
  itemSetLines,
  itemTip,
  itemTitle,
  rarityName,
  requiredLevelText,
  slotName,
  wearText,
  readerOf,
} from './itemText';
import type { ItemReader } from './itemText';
import { wearMark } from './itemPart';
import { questMark, questPlate } from './questPictures';
import { pathSignatures } from './talentWindow';
import { pathLine, pathName, roleName } from './talentText';
import {
  bountyTurnInLine,
  cardLines,
  countdown,
  questAsks,
  questCard,
  countText,
  lineMet,
  questLines,
  questStoryText,
  questTitle,
  rewardRow,
  logFullRefusal,
  takenToday,
  tickCountdowns,
} from './questText';
import type { Countdown } from './questText';
import { coinsMissing, priceButton, tradeRefusal } from './trades';
import { portraitSlot } from './unitFrames';

/**
 * What a carrier offers: a master, a trader, the smith, the market, the chest, or the bounty board, the quests a carrier gives
 * or takes, and a land's keeper's bounties, opened by a press at it and closed by walking away. Its
 * name stands on the banner, and under it an NPC's own body in a ring, with what they do. It sits
 * beside the world rather than over it: it is no overlay, so the player keeps moving. Every control in
 * it asks the server. The panel shows the outcome once the frame answering it arrives, and a refused
 * request gets no answer.
 */

export interface ServicePanelCallbacks {
  onAcceptQuest: (questId: QuestOrBountyId) => void;
  onTurnInQuest: (questId: QuestOrBountyId) => void;
  /** A master's Reset, which takes back every talent point the dreamer spent in their role's tree and the tree of the path in use. */
  onResetTalents: () => void;
  /** A master's "Become a Twinblade", which makes one of the role's paths the one in use. */
  onChooseSpec: (spec: Spec) => void;
  /** One of a trader's goods of the day, by its id on his shelf. */
  onBuy: (itemId: string) => void;
  onBuyBack: (itemId: string) => void;
  onBuyWare: (baseId: string, count: number) => void;
  /** One worn piece by its id, or everything worn without one. */
  onRepair: (itemId?: string) => void;
  /** The chest's next shelf, counted from 0. */
  onBuyShelf: (shelf: number) => void;
  /** A trader's "Sell from bag" and the chest's "Put in from bag", where the Character window cannot stand beside the panel. */
  onOpenBag: () => void;
  onClose: () => void;
  /** The one quest a carrier had for the dreamer is taken, turned in, or gone, which ends its panel. */
  onSettled: () => void;
  /** The name of a carrier, by its id, that gave a quest handed off to another, or that takes a bounty in. */
  carrierName: (carrierId: string) => string;
}

/** Thunks rather than constants so `t` runs after the locale resolves, each key in a literal `t('...')` the catalog test can find. */
const SERVICE_TITLE: Record<Service, () => string> = {
  fighterMaster: () => t('Master of the Fighters'),
  healerMaster: () => t('Master of the Healers'),
  mysticMaster: () => t('Master of the Mystics'),
  shopkeeper: () => t('Shopkeeper'),
  bountyBoard: () => t('Bounty board'),
  smith: () => t('Smith'),
  market: () => t('Market'),
  chest: () => t('Your chest'),
};

/** What the panel is rendered from besides its carrier. */
export interface ServicePanelState {
  progression: ProgressionMessage;
  people: People | undefined;
  /** The player's, which a quest's story calls them by. */
  dreamerName: string;
  quests: QuestLog;
  inventory: Inventory;
  tradeLocked: boolean;
  buyBack: readonly ItemInstance[];
  /** Whether the windows stand beside the panel. */
  beside: boolean;
  /** Whether the panel is hidden while the Character window stands in its place. */
  steppedAside: boolean;
  /** Whether a nightmare fights the player, which grays a master's Reset. */
  inFight: boolean;
  /** Those of the trader whose panel is open. */
  goods: DayGoods | undefined;
  chest: ShownChest;
}

/** A trader's tabs: his goods of the day, and what the dreamer sold him. */
type TraderTab = 'today' | 'back';

/** How many of a ware the market sells at once, a row each. */
const WARE_COUNTS = [1, 5] as const;

/** What a ware of the market does, as its row says it. */
const WARE_LINES: Record<MarketWare, () => string> = {
  fireworks: () => t('Everyone near sees and hears it.'),
};

/** A committed quest held, which no bounty is. */
type HeldQuest = Extract<ActiveQuest, { questId: QuestId }>;

function paragraph(text: string, className = 'service-text'): HTMLElement {
  return element('p', { className, text });
}

/** Buttons under what they act on, at the panel's trailing edge. */
function actionRow(...actions: HTMLElement[]): HTMLElement {
  return element('div', { className: 'service-actions', children: actions });
}

/** What stands in the panel: the body's parts, which scroll, and the foot's under them, which stay in view. */
interface PanelParts {
  body: HTMLElement[];
  foot: HTMLElement[];
}

/** What a carrier shows: the inputs it reads, the purse where it takes coins (but for the chest, whose next shelf says what the purse lacks), what it does, the tabs over the body, and the parts it builds. */
interface PanelContent {
  reads: readonly unknown[];
  purse?: number;
  says?: string;
  tabs?: () => HTMLElement;
  build: () => PanelParts;
}

/** What a carrier's own service shows. The quests it gives or takes stand between `before` and `build`, and the foot is the service's while no quest's page is open. */
interface ServiceContent extends Omit<PanelContent, 'build'> {
  before?: () => PanelParts;
  build: () => HTMLElement[];
}

/** The id a quest's page gives its story, which describes the page's main button. */
const STORY_ID = 'somnio-quest-story';

/** A quest the carrier gives or takes in, as its line and its page show it: held by the dreamer or on offer, and the mark the carrier wears for it. */
interface CarriedQuest {
  questId: QuestId;
  held: HeldQuest | undefined;
  marker: QuestOwnMarker;
}

/** A quest's page, `alone` when the panel would hold nothing but its line. */
interface QuestPage extends CarriedQuest {
  alone: boolean;
}

/**
 * Whether the panel would hold this one quest's line and nothing else, no bounty and nothing of a
 * service. Such a panel opens on the quest's page, which has no Back, and closes with it.
 */
function isAlone(carrier: QuestCarrier, carried: readonly CarriedQuest[], keepsBounties: boolean): boolean {
  return carrier.service === undefined && !keepsBounties && carried.length === 1;
}

/** The talents held, each by its rank, as one value a shop's `reads` compares. */
function talentRanks(talents: ProgressionMessage['talents']): string {
  return talents.map(({ talentId, rank }) => `${talentId}:${rank}`).join(' ');
}

/** What a row of the shop trades: the item, for how many coins, the trade's accessible name, and whether it is held back. */
interface Trade {
  item: Item;
  coins: number;
  name: string;
  disabled: boolean;
  onTrade: () => void;
}

/** An item's lines run together as sentences, which its button's description says to a screen reader. */
function itemDescription(item: Item, reader: ItemReader): string {
  const required = requiredLevelText(item);
  const { slot } = baseItem(item.baseId);
  const condition = conditionText(item);
  return [
    rarityName(item.rarity),
    ...(slot === undefined ? [] : [slotName(slot)]),
    ...(required === undefined ? [] : [required]),
    ...itemLines(item, reader),
    ...itemSetLines(item, reader).map(({ text }) => text),
    ...(condition === undefined ? [] : [condition]),
  ]
    .map((line) => (line.endsWith('.') ? line : `${line}.`))
    .join(' ');
}

/**
 * A row of the shop: the item's icon and its name, both in its rarity's color, a button of its price that
 * trades it, and under the name why the trade cannot go ahead (`refusal`).
 * On a mouse what the item does is in the row's tip, beside what the reader wears in its place, and the
 * button's description says all of it to a screen reader.
 * On a finger, which points at nothing, all of it stands in the row, with the level it requires in red for a
 * reader below it.
 */
function tradeRow(
  attributes: Record<string, string>,
  { item, coins, name, disabled, onTrade }: Trade,
  reader: ItemReader,
  refusal: string | undefined,
  coarse: boolean,
): HTMLElement {
  const trade = priceButton(coins, name, onTrade, disabled);
  const row = (says: readonly HTMLElement[], details: readonly HTMLElement[]): HTMLElement => wareRow(attributes, item, says, trade, details);
  const refused = refusal === undefined ? [] : [paragraph(refusal, 'ware-refusal')];
  if (!coarse) {
    const description = element('p', {
      className: 'hidden',
      attributes: { id: `somnio-${Object.values(attributes).join('-')}` },
      text: itemDescription(item, reader),
    });
    trade.setAttribute('aria-describedby', description.id);
    return setTip(row(refused, [description]), () => itemTip(item, {}, reader, { compare: comparable(item, reader) }));
  }
  const required = requiredLevelText(item);
  const condition = conditionText(item);
  return row(item.rarity === 'common' ? [] : [element('span', { className: 'ware-tag', text: rarityName(item.rarity) })], [
    element('div', {
      className: 'ware-details',
      children: [
        ...(required === undefined ? [] : [paragraph(required, reachesLevel(item, reader.level) ? '' : 'service-text--refused')]),
        ...itemLines(item, reader).map((line) => paragraph(line, '')),
        ...itemSetLines(item, reader).map((line) => paragraph(line.text, line.on ? '' : 'service-text--off')),
        ...(condition === undefined ? [] : [paragraph(condition, wearText(item) === undefined ? '' : 'service-text--refused')]),
        ...refused,
      ],
    }),
  ]);
}

/** A row of a panel that takes coins: an item's picture, its name in its rarity's color over what the row says of it, and its price. */
function wareRow(
  attributes: Record<string, string>,
  item: Item,
  says: readonly HTMLElement[],
  trade: HTMLButtonElement,
  details: readonly HTMLElement[] = [],
): HTMLElement {
  const title = element('strong', { className: `ware-name hud-rarity--${item.rarity}`, text: itemTitle(item) });
  const slot = itemSlot(item);
  slot.append(...wearMark(item));
  return element('div', {
    className: 'ware-row',
    attributes,
    children: [slot, element('div', { className: 'ware-text', children: [title, ...says] }), trade, ...details],
  });
}

/** How soon after a press, in ms, another at the same spot is its second half, and how near that is, in CSS pixels. */
const DOUBLE_PRESS_MS = 300;
const DOUBLE_PRESS_PX = 8;

export class ServicePanel {
  readonly root: HTMLElement;
  /**
   * The circle the scene draws an NPC's body in, hidden for a fixture and on a finger, where the target
   * frame above shows them. `hud.css` hides it in a low panel.
   */
  readonly portrait: HTMLElement;

  private readonly callbacks: ServicePanelCallbacks;
  private readonly coarse: boolean;
  /** The time now in epoch milliseconds, from which the board counts down to its turn. */
  private readonly wallNow: () => number;
  private readonly now: () => number;
  /** The last press on a button, by what it was a press on. */
  private lastPress: { on: string; atMs: number; x: number; y: number } | undefined;
  private readonly title: HTMLElement;
  /** Under the banner: the portrait, what the carrier does, and the purse where it takes coins. */
  private readonly speaker: HTMLElement;
  private readonly speakerSays: HTMLElement;
  private readonly subtitle: HTMLElement;
  /** A finger's way to the bag at a trader, beside the purse, where it takes no row from his goods. */
  private readonly sellFromBag: HTMLButtonElement;
  private readonly purse: HTMLElement;
  private readonly purseAmount: HTMLElement;
  /** Over the body and out of its scroll: a trader's tabs, or the chest's shelves. */
  private readonly tabs: HTMLElement;
  private readonly body: HTMLElement;
  /** Under the body and out of its scroll: what an open quest's page, or a trial, asks and pays, and its buttons. */
  private readonly foot: HTMLElement;
  private readonly close: HTMLButtonElement;
  private countdowns: Countdown[] = [];
  private traderTab: TraderTab = 'today';
  private readonly chestShelves: ChestShelves;
  /** The quest whose page stands in the list's place. */
  private pageOf: QuestId | undefined;
  /** How far the list was scrolled as the page opened. */
  private listTop = 0;
  private shown: { carrierId: string; page: QuestPage | undefined; reads: readonly unknown[] } | undefined;
  /** Renders again from the last inputs, for a page opened or closed in the panel itself. */
  private renderAgain: () => void = () => {};

  constructor(callbacks: ServicePanelCallbacks, coarse: boolean, wallNow: () => number = () => Date.now(), now: () => number = () => performance.now()) {
    this.callbacks = callbacks;
    this.coarse = coarse;
    this.wallNow = wallNow;
    this.now = now;
    this.title = element('h1', { className: 'overlay-title' });
    this.portrait = portraitSlot();
    this.speakerSays = element('p');
    this.subtitle = element('p', { className: 'service-subtitle' });
    this.purseAmount = element('strong');
    this.purse = element('div', {
      className: 'service-purse',
      attributes: { role: 'group', 'aria-label': t('Your purse') },
      children: [picture('/assets/UI/Kit/coins.png'), this.purseAmount],
    });
    this.sellFromBag = smallButton(t('Sell from bag'), () => callbacks.onOpenBag());
    // Above the scrolling body, so what the dreamer can afford stays in view however far the wares are scrolled.
    this.speaker = element('div', {
      className: 'service-speaker',
      children: [this.portrait, element('div', { className: 'service-speaker__text', children: [this.speakerSays, this.subtitle] }), this.purse],
    });
    this.tabs = element('div', { className: 'service-tabs hidden' });
    this.chestShelves = new ChestShelves(callbacks, coarse, () => (this.body.scrollTop = 0));
    // Its rows' tips stand beside it, over none of them.
    this.body = element('div', { className: 'fantasy-scroll service-body', attributes: { 'data-tip-beside': true } });
    this.foot = element('div', { className: 'service-foot hidden' });
    this.close = closeButton('', () => callbacks.onClose());
    this.root = element('section', {
      className: 'fantasy-panel fantasy-panel--opaque service-panel hidden',
      children: [this.title, this.speaker, this.tabs, this.body, this.foot, this.close],
    });
    this.root.addEventListener('click', (event) => this.dropSecondHalf(event), { capture: true });
  }

  /**
   * Drops the second half of a double press that lands on another button than the first. A press can
   * bring another button under the pointer at once: a quest turned in gives way to the goods, and an
   * item bought back to the one below it. The keyboard's presses have no such spot (`detail` 0).
   */
  private dropSecondHalf(event: MouseEvent): void {
    const pressed = event.target instanceof Element ? event.target.closest('button') : null;
    if (pressed === null || event.detail === 0) return;
    const { lastPress: last } = this;
    const on = `${pressed.closest<HTMLElement>('[data-item]')?.dataset.item ?? ''} ${pressed.getAttribute('aria-label') ?? pressed.textContent}`;
    const press = { on, atMs: this.now(), x: event.clientX, y: event.clientY };
    if (last !== undefined && last.on !== on && press.atMs - last.atMs < DOUBLE_PRESS_MS && Math.hypot(press.x - last.x, press.y - last.y) < DOUBLE_PRESS_PX) {
      event.stopPropagation();
      event.preventDefault();
      return;
    }
    this.lastPress = press;
  }

  render(carrier: ServiceCarrier | undefined, state: ServicePanelState): void {
    const { progression, people, dreamerName, quests, inventory, tradeLocked, beside, steppedAside, chest } = state;
    setHidden(this.root, carrier === undefined || steppedAside);
    if (carrier === undefined) {
      this.shown = undefined;
      this.countdowns = [];
      return;
    }
    this.renderAgain = () => this.render(carrier, state);
    // A land's keeper offers its land's bounties and takes them in, as the board does under its own service.
    const keeps = carrier.service !== BOUNTY_BOARD && bountiesOfferedAt(carrier, quests.bounties).length > 0;
    const carried = this.carriedQuests(carrier, progression, people, quests);
    const alone = isAlone(carrier, carried, keeps);
    const shown = this.shown?.carrierId === carrier.id ? this.shown : undefined;
    if (shown === undefined) {
      this.pageOf = alone ? carried[0]?.questId : undefined;
      this.traderTab = 'today';
      this.chestShelves.open();
    }
    let open = carried.find(({ questId }) => questId === this.pageOf);
    const was = shown?.page;
    // A page goes with its quest: once it is taken or turned in, or is no longer offered or held.
    if (was !== undefined && was.questId === this.pageOf && (open === undefined || (was.held === undefined && open.held !== undefined))) {
      if (was.alone) {
        this.callbacks.onSettled();
        return;
      }
      open = undefined;
    }
    this.pageOf = open?.questId;
    const page = open === undefined ? undefined : { ...open, alone };
    // An NPC goes by its name over what it does; a fixture goes by its service alone.
    const serviceTitle = carrier.service === undefined ? undefined : SERVICE_TITLE[carrier.service]();
    const name = carrier.name ?? serviceTitle ?? '';
    const own = carrier.service === undefined ? undefined : this.serviceContent(carrier, name, carrier.service, state);
    if (carrier.service === 'chest') this.chestShelves.render({ chest, inventory, tradeLocked, beside, reader: readerOf(progression, people, inventory) });
    // The shell renders on every state change, each `energy` frame of a recovering pool included,
    // and a button replaced while the pointer is held on it never gets its click.
    const { reads, purse, says, tabs, build } =
      page === undefined
        ? this.listContent(carrier, own, carried, keeps, progression, people, quests, inventory)
        : this.pageContent(carrier, own, page, progression, dreamerName, inventory);
    if (shown !== undefined && shown.page?.questId === page?.questId && reads.every((read, index) => read === shown.reads[index])) return;
    // Read before the parts are replaced, which may leave less to scroll and drops a focused button.
    if (shown === undefined) this.listTop = 0;
    else if (was === undefined && page !== undefined) this.listTop = this.body.scrollTop;
    const focused = this.root.contains(document.activeElement);
    this.shown = { carrierId: carrier.id, page, reads };
    const subtitle = carrier.name === undefined ? undefined : serviceTitle;
    const portrayed = carrier.name !== undefined && !this.coarse;
    this.root.setAttribute('aria-label', name);
    this.root.classList.toggle('service-panel--portrait', portrayed);
    this.root.classList.toggle('service-panel--shop', carrier.service === 'shopkeeper');
    this.title.textContent = name;
    this.close.setAttribute('aria-label', t('Close %@', name));
    setHidden(this.portrait, !portrayed);
    setHidden(this.speakerSays, says === undefined);
    this.speakerSays.textContent = says ?? '';
    setHidden(this.subtitle, subtitle === undefined);
    this.subtitle.textContent = subtitle ?? '';
    if (!this.coarse || carrier.service !== 'shopkeeper' || page !== undefined) this.sellFromBag.remove();
    else if (this.sellFromBag.parentElement === null) this.purse.before(this.sellFromBag);
    setHidden(this.purse, purse === undefined);
    if (purse !== undefined) this.purseAmount.textContent = wholeNumber(purse);
    // A giver of quests alone goes by no service, so their portrait stands by itself.
    const portraitAlone = subtitle === undefined;
    this.root.classList.toggle('service-panel--portrait-alone', portrayed && portraitAlone);
    setHidden(this.speaker, portraitAlone && !portrayed);
    this.countdowns = [];
    replaceChildren(this.tabs, tabs === undefined || page !== undefined ? [] : [tabs()]);
    setHidden(this.tabs, this.tabs.childElementCount === 0);
    const { body, foot } = build();
    replaceChildren(this.body, body);
    replaceChildren(this.foot, foot);
    setHidden(this.foot, foot.length === 0);
    // Every carrier's panel and every page opens at its top, and the list comes back where it was.
    if (shown === undefined || was?.questId !== page?.questId) this.body.scrollTop = page === undefined ? this.listTop : 0;
    if (focused && !this.root.contains(document.activeElement)) this.handOnFocus(page, was);
    this.tick();
  }

  /** The shelf of the chest an item put in without a place goes on. */
  get chestShelf(): number {
    return this.chestShelves.shelfForItems;
  }

  /** Closes a quest's page for the list it was opened from. Reports whether there was one to go back to. */
  back(): boolean {
    if (this.shown?.page === undefined || this.shown.page.alone) return false;
    this.showPage(undefined);
    return true;
  }

  private showPage(questId: QuestId | undefined): void {
    this.pageOf = questId;
    this.renderAgain();
  }

  /** Hands the keyboard on as the button that held it goes: to a page's last button a press works, and from a page `left` to its quest's line. */
  private handOnFocus(page: QuestPage | undefined, left: QuestPage | undefined): void {
    if (page !== undefined) ([...this.foot.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].at(-1) ?? this.close).focus();
    else if (left !== undefined) (this.body.querySelector<HTMLButtonElement>(`.quest-line[data-quest="${left.questId}"]`) ?? this.close).focus();
  }

  /** How long until the board turns, which moves with time rather than with a frame from the server. */
  tick(): void {
    tickCountdowns(this.countdowns, this.wallNow());
  }

  /**
   * What a carrier shows while no quest's page is open: a master's trial or paths, then a line for each
   * quest it gives or takes that no trial shows, then a land's keeper's bounties, then the rest of its
   * own service's, a master's Reset among them.
   */
  private listContent(
    carrier: ServiceCarrier,
    own: ServiceContent | undefined,
    carried: readonly CarriedQuest[],
    keeps: boolean,
    progression: ProgressionMessage,
    people: People | undefined,
    quests: QuestLog,
    inventory: Inventory,
  ): PanelContent {
    // Of what the dreamer carries, a keeper's bounties read only whether a reward's item has a place to go.
    const roomForGear = bagHasRoom(inventory);
    const build = (): PanelParts => {
      const before = own?.before?.() ?? { body: [], foot: [] };
      return {
        body: [
          ...before.body,
          ...(before.body.length > 0 && carried.length > 0 ? [element('div', { className: 'fantasy-divider' })] : []),
          ...(keeps && carried.length > 0 ? [element('h2', { className: 'service-heading', text: t('Quests') })] : []),
          ...carried.map((entry) => this.questLine(entry)),
          ...(keeps
            ? [element('h2', { className: 'service-heading', text: t('Bounties') }), ...this.bountyBoard(carrier, progression, quests, roomForGear)]
            : []),
          ...(own?.build() ?? []),
        ],
        foot: before.foot,
      };
    };
    const carries = QUEST_IDS.some((questId) => questCarriedBy(quest(questId).giver, carrier) || questCarriedBy(quest(questId).turnIn, carrier));
    if (own !== undefined && !carries && !keeps) return { ...own, build };
    return { ...own, reads: [...(own?.reads ?? []), progression, people, quests, roomForGear], build };
  }

  /**
   * A quest's page: its picture and title over what its giver tells, the closing words once it is done
   * here. Its foot holds what it asks, but for a quest done here, what it pays, and the ways back and
   * on. It reads each thing it says by itself, so a frame that changes none of them leaves its buttons
   * standing.
   */
  private pageContent(
    carrier: QuestCarrier,
    own: ServiceContent | undefined,
    { questId, held, marker, alone }: QuestPage,
    progression: ProgressionMessage,
    dreamerName: string,
    inventory: Inventory,
  ): PanelContent {
    const said = quest(questId);
    const { role } = progression;
    const experience = turnInExperience(questId, progression.level);
    const roomForGear = bagHasRoom(inventory);
    const done = marker === 'turnIn';
    const build = (): PanelParts => {
      const story = questStoryText(questId, done ? 'closing' : 'story', dreamerName);
      const asks = [
        ...(done ? [] : questLines(said, held)),
        ...(questCarriedBy(said.turnIn, carrier)
          ? []
          : [
              paragraph(
                t('Turn it in to %@.', this.callbacks.carrierName(said.turnIn)),
                held !== undefined && questComplete(held) ? 'quest-card__return' : 'form-note',
              ),
            ]),
        ...rewardRow(said.reward, experience, role),
        ...(done ? this.roomNote(said.reward, roomForGear) : []),
      ];
      let main: HTMLButtonElement | undefined;
      if (held === undefined) main = this.takeButton(questId, t('Take %@', questTitle(said)));
      else if (done) main = this.turnInButton(held, t('Turn in %@', questTitle(said)), said.reward, roomForGear);
      // The keyboard goes to this button as the page opens, so a screen reader says the story with it.
      story.id = STORY_ID;
      main?.setAttribute('aria-describedby', STORY_ID);
      const actions = [...(alone ? [] : [smallButton(t('Back'), () => this.back())]), ...(main === undefined ? [] : [main])];
      return { body: [this.pageHead(carrier, questId), story], foot: [...asks, ...(actions.length === 0 ? [] : [actionRow(...actions)])] };
    };
    return {
      ...own,
      reads: [own?.purse, marker, held?.progress.join(), alone, dreamerName, role, experience, roomForGear],
      build,
    };
  }

  /** The head of a quest's page: its picture beside its title, and under that who gave a quest given elsewhere, whose words stand below. */
  private pageHead(carrier: QuestCarrier, questId: QuestId): HTMLElement {
    const said = quest(questId);
    return element('div', {
      className: 'quest-page__head',
      children: [
        ...questPlate(questId, said),
        element('div', {
          children: [
            element('h2', { className: 'quest-page__title', text: questTitle(said) }),
            ...(questCarriedBy(said.giver, carrier) ? [] : [paragraph(t('Given by %@', this.callbacks.carrierName(said.giver)), 'quest-page__giver')]),
          ],
        }),
      ],
    });
  }

  private serviceContent(carrier: QuestCarrier, name: string, service: Service, state: ServicePanelState): ServiceContent {
    const { progression, people, dreamerName, quests, inventory, tradeLocked, buyBack, beside, inFight, goods } = state;
    switch (service) {
      case 'fighterMaster':
      case 'healerMaster':
      case 'mysticMaster': {
        const role = masterRole(service);
        const reward = TRIAL_REWARDS[role];
        // Of what the dreamer carries, a master reads whether the trial's reward has a place to go, and the purse while a reset has its price.
        const rewardFits = reward === undefined || grantPlace(inventory, commonItem(reward), progression.level) !== undefined;
        // And, for each path, which worn piece would have to go to a bag with no room for it.
        const blocked = specsOf(role).map((spec) => (stowedFor(inventory, role, spec) === undefined ? inventory.equipped.offHand : undefined));
        const resets = progression.role === role && pointsSpentInBuild(progression.talents, role, progression.spec) > 0;
        return {
          reads: [progression, quests, dreamerName, rewardFits, inFight, ...(resets ? [inventory.coins, tradeLocked] : [undefined, undefined]), ...blocked],
          ...(resets ? { purse: inventory.coins } : {}),
          before: () => this.master(carrier, name, role, progression, dreamerName, quests, rewardFits, inFight, blocked),
          build: () => (progression.role === role ? this.reset(name, role, progression, inFight, inventory.coins, tradeLocked) : []),
        };
      }
      case 'shopkeeper':
        return {
          // Of the progression the shop reads only what its rows show: the role and path light a set piece's steps, and the level
          // and talents, with the people, say how many swings a weapon makes before a stumble. So a frame of experience leaves its buttons standing.
          reads: [
            inventory,
            progression.role,
            progression.spec,
            progression.level,
            talentRanks(progression.talents),
            people,
            tradeLocked,
            buyBack,
            beside,
            goods,
            this.traderTab,
          ],
          purse: inventory.coins,
          says: t('%@ sells and repairs gear, and buys what you find.', name),
          tabs: () => this.traderTabs(buyBack.length),
          before: () => ({ body: [], foot: this.repairAll(inventory, tradeLocked) }),
          build: () => this.shop(state),
        };
      case 'bountyBoard': {
        // Of what the dreamer carries, the board reads only whether a bounty's item has a place to go.
        const roomForGear = bagHasRoom(inventory);
        return { reads: [progression, quests, roomForGear], build: () => this.bountyBoard(carrier, progression, quests, roomForGear) };
      }
      case 'smith':
        return {
          reads: [inventory, progression.role, progression.spec, progression.level, talentRanks(progression.talents), people, tradeLocked],
          purse: inventory.coins,
          says: t('%@ repairs what you wear.', name),
          before: () => ({ body: [], foot: this.repairAll(inventory, tradeLocked) }),
          build: () => this.repairs(inventory, readerOf(progression, people, inventory), tradeLocked),
        };
      case 'market':
        return {
          reads: [inventory, tradeLocked],
          purse: inventory.coins,
          says: t('%@ sells what nobody needs and everybody wants.', name),
          build: () => this.market(inventory, tradeLocked),
        };
      case 'chest':
        // The shelves follow the chest themselves, so an item's part outlives the frame between two clicks on it.
        return { reads: [], tabs: () => this.chestShelves.tabs, build: () => [this.chestShelves.root] };
    }
  }

  /**
   * The player's bounties of the day the carrier offers: the board all of them, and a keeper its own
   * land's. Over them stand how long until the board turns, how many of the day's the player has taken,
   * wherever they took them, and that those held run out as it turns. With none offered, it says there are
   * none today.
   */
  private bountyBoard(carrier: QuestCarrier, progression: ProgressionMessage, quests: QuestLog, roomForGear: boolean): HTMLElement[] {
    const offered = bountiesOfferedAt(carrier, quests.bounties);
    const day = offered[0]?.day;
    if (day === undefined) return [paragraph(t('No bounties today.'), 'form-note')];
    return [...this.bountyHead(carrier, day, quests), ...offered.map((bounty) => this.bountyRow(carrier, bounty, progression, quests, roomForGear))];
  }

  private bountyHead(carrier: QuestCarrier, day: number, quests: QuestLog): HTMLElement[] {
    const turns = countdown('service-bounties__turn', boardTurnsAt(day), (left) =>
      carrier.service === BOUNTY_BOARD ? t('New bounties in %@', left) : t('New bounty in %@', left),
    );
    this.countdowns.push(turns);
    return [
      element('div', {
        className: 'service-bounties',
        children: [
          turns.node,
          paragraph(takenToday(quests), 'service-bounties__taken'),
          paragraph(t('Any bounty you hold runs out then, done or not.'), 'service-bounties__runs-out'),
        ],
      }),
    ];
  }

  /**
   * A bounty's card (`questCard`), with the land it is set in, whom it is turned in to unless the carrier
   * takes it in, and what it pays. Not held, it offers a way to take it, grayed out while `mayTakeBounty`
   * refuses it, which the card then says. Held, it shows how far it has come, and once done a way to turn
   * it in where the carrier takes it in. Turned in, it says so. A bounty's title names only its land, so
   * each button's accessible name also says what the bounty asks.
   */
  private bountyRow(carrier: QuestCarrier, bounty: Bounty, progression: ProgressionMessage, quests: QuestLog, roomForGear: boolean): HTMLElement {
    const questId = bountyIdOf(bounty);
    const held = quests.active.find((candidate) => candidate.questId === questId);
    const said = bountyQuest(bounty);
    const title = questTitle(said, bounty);
    const lines = cardLines(said, held, bounty);
    if (quests.done.includes(questId))
      return questCard(questId, said, bounty, lines, false, [element('span', { className: 'quest-card__standing', text: t('Turned in') })]);
    const done = turnInFor(questId, quests, progression) !== undefined;
    const turnedInHere = bountyTurnedInAt(bounty, carrier);
    const body = [
      ...lines,
      ...(turnedInHere ? [] : [paragraph(bountyTurnInLine(bounty, this.callbacks.carrierName), done ? 'quest-card__return' : 'form-note')]),
      ...rewardRow(said.reward, turnInExperience(bounty, progression.level), progression.role),
    ];
    if (held === undefined) {
      const take = this.takeButton(questId, t('Take %1$@. %2$@', title, questAsks(said)));
      take.disabled = !mayTakeBounty(bounty, quests);
      return questCard(questId, said, bounty, [...body, ...this.refusalNote(quests)], false, [take]);
    }
    if (!done || !turnedInHere) return questCard(questId, said, bounty, body, done);
    const turnIn = this.turnInButton(held, t('Turn in %1$@. %2$@', title, questAsks(said)), said.reward, roomForGear);
    return questCard(questId, said, bounty, [...body, ...this.roomNote(said.reward, roomForGear)], true, [turnIn]);
  }

  /**
   * The quests the carrier gives that the dreamer may take on, and those they hold that it gives or
   * takes: those to turn in here first, then the others held, then those on offer. A trial is shown in
   * the master's own body.
   */
  private carriedQuests(carrier: QuestCarrier, progression: ProgressionMessage, people: People | undefined, quests: QuestLog): CarriedQuest[] {
    const ownQuest = (questId: QuestId): boolean => trialRole(questId) === undefined;
    const offered = QUEST_IDS.filter(
      (questId) => ownQuest(questId) && questCarriedBy(quest(questId).giver, carrier) && mayAccept(questId, quests, { ...progression, people }),
    );
    const held = quests.active.filter(
      (active): active is HeldQuest =>
        active.definition === undefined &&
        ownQuest(active.questId) &&
        (questCarriedBy(quest(active.questId).giver, carrier) || questCarriedBy(quest(active.questId).turnIn, carrier)),
    );
    const toTurnIn = held.filter((active) => this.turnedInHere(carrier, active, quests, progression));
    const underWay = held.filter((active) => !toTurnIn.includes(active));
    return [
      ...toTurnIn.map((active): CarriedQuest => ({ questId: active.questId, held: active, marker: 'turnIn' })),
      ...underWay.map((active): CarriedQuest => ({ questId: active.questId, held: active, marker: 'inProgress' })),
      ...offered.map((questId): CarriedQuest => ({ questId, held: undefined, marker: 'offer' })),
    ];
  }

  /**
   * Whether a quest held is done and turned in at the carrier, judged as the turn-in and the marker
   * judge it, once asking here has counted as a visit.
   */
  private turnedInHere(carrier: QuestCarrier, held: HeldQuest, quests: QuestLog, progression: ProgressionMessage): boolean {
    return (
      questCarriedBy(quest(held.questId).turnIn, carrier) && turnInFor(held.questId, advancedQuests(quests, visiting(carrier.id)), progression) !== undefined
    );
  }

  /**
   * A quest's line in the list, a button that opens its page: its picture, its title over how far one
   * held has come, and at its end the mark its carrier wears for it.
   */
  private questLine({ questId, held, marker }: CarriedQuest): HTMLElement {
    const said = quest(questId);
    const title = questTitle(said);
    const done = marker === 'turnIn';
    const lines = held === undefined || done ? [] : objectiveLines(said, held.progress);
    const standing = done
      ? [t('Done')]
      : lines.length > 1
        ? [t('%1$@ of %2$@ steps', String(lines.filter(lineMet).length), String(lines.length))]
        : lines.map((line) => countText(line));
    const line = button('', () => this.showPage(questId), { className: 'quest-line' });
    line.setAttribute('data-quest', questId);
    line.setAttribute('aria-label', [title, ...(held === undefined ? [t('New')] : standing)].join(', '));
    line.append(
      ...questPlate(questId, said),
      element('span', {
        className: 'quest-line__text',
        children: [
          element('span', { className: 'quest-line__title', text: title }),
          ...(standing.length === 0
            ? []
            : [element('span', { className: `quest-line__standing${done ? ' quest-line__standing--done' : ''}`, text: standing.join('') })]),
        ],
      }),
      questMark(marker),
    );
    return line;
  }

  /** That the bag is full, while the item a quest done pays has nowhere to go. */
  private roomNote(reward: QuestReward | undefined, roomForGear: boolean): HTMLElement[] {
    return reward?.gear === undefined || roomForGear ? [] : [paragraph(t('Your bag is full. Make room in it before you turn this in.'), 'form-error')];
  }

  /** The button that takes a quest or a bounty on, under its accessible `name`. */
  private takeButton(questId: QuestOrBountyId, name: string): HTMLButtonElement {
    const take = smallButton(t('Take'), () => this.callbacks.onAcceptQuest(questId), 'main');
    take.setAttribute('aria-label', name);
    return take;
  }

  /** The button that turns a quest done in, under its accessible `name`, grayed out while the item it pays has nowhere to go. */
  private turnInButton(held: ActiveQuest, name: string, reward: QuestReward | undefined, roomForGear: boolean): HTMLButtonElement {
    const action = smallButton(t('Turn in'), () => this.callbacks.onTurnInQuest(held.questId), 'main');
    action.setAttribute('aria-label', name);
    action.disabled = reward?.gear !== undefined && !roomForGear;
    return action;
  }

  /** A trader's tabs, his goods of the day and what he holds for the dreamer to buy back, with its count. */
  private traderTabs(held: number): HTMLElement {
    const tab = (id: TraderTab, label: string): HTMLButtonElement => {
      const node = element('button', {
        className: 'hud-tab',
        text: label,
        attributes: { type: 'button', role: 'tab', 'aria-selected': String(this.traderTab === id) },
      });
      node.addEventListener('click', () => {
        const focused = document.activeElement === node;
        this.traderTab = id;
        this.renderAgain();
        this.body.scrollTop = 0;
        if (focused) this.tabs.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus();
      });
      return node;
    };
    return element('div', {
      className: 'hud-tabs',
      attributes: { role: 'tablist' },
      children: [tab('today', t('Today')), tab('back', held === 0 ? t('Buy back') : t('Buy back (%@)', String(held)))],
    });
  }

  /**
   * On its tab, what a trader sells the dreamer today, with how long until his next goods, or what he
   * still holds that they sold him, newest first, to buy back. They sell from their own bag in the
   * Character window, which a "Sell from bag" button brings in where it cannot stand beside the
   * panel. Every purchase's button is disabled while one holds the lock, which buying back needs not.
   */
  private shop({ inventory, progression, people, tradeLocked, buyBack, beside, goods }: ServicePanelState): HTMLElement[] {
    const reader = readerOf(progression, people, inventory);
    if (this.traderTab === 'back') {
      if (buyBack.length === 0) return [paragraph(t('What you sell can be bought back here for what you got.'), 'form-note')];
      return buyBack.map((item) => this.buyBackRow(item, inventory, reader));
    }
    return [
      ...(beside || this.coarse ? [] : [actionRow(smallButton(t('Sell from bag'), () => this.callbacks.onOpenBag()))]),
      ...(goods === undefined ? [] : [this.goodsNote(goods, progression), ...goods.items.map((good) => this.goodRow(good, inventory, reader, tradeLocked))]),
    ];
  }

  /** Over a trader's goods: whom they are picked for, and how long until the next. */
  private goodsNote({ day }: DayGoods, { role, level }: Pick<ProgressionMessage, 'role' | 'level'>): HTMLElement {
    const next = countdown('goods-note__next', boardTurnsAt(day), (left) => t('New goods in %@', left));
    this.countdowns.push(next);
    const picked = role === undefined ? t('Picked for level %@', String(level)) : t('Picked for a level %1$@ %2$@', String(level), roleName(role));
    return element('div', { className: 'goods-note', children: [element('span', { text: picked }), next.node] });
  }

  /** One of a trader's goods, to buy. */
  private goodRow(good: ItemInstance, inventory: Inventory, reader: ItemReader, tradeLocked: boolean): HTMLElement {
    const coins = goodPrice(good);
    const refusal = tradeRefusal(good, coins, inventory);
    const trade: Trade = {
      item: good,
      coins,
      name: t('Buy %1$@ for %2$@c', itemTitle(good), wholeNumber(coins)),
      disabled: tradeLocked || refusal !== undefined,
      onTrade: () => this.callbacks.onBuy(good.id),
    };
    return tradeRow({ 'data-good': good.id }, trade, reader, refusal, this.coarse);
  }

  /** An item the dreamer sold, to buy back for what it fetched. */
  private buyBackRow(item: ItemInstance, inventory: Inventory, reader: ItemReader): HTMLElement {
    const coins = salePrice(item);
    const refusal = tradeRefusal(item, coins, inventory);
    const trade: Trade = {
      item,
      coins,
      name: t('Buy back %1$@ for %2$@c', itemTitle(item), wholeNumber(coins)),
      disabled: refusal !== undefined,
      onTrade: () => this.callbacks.onBuyBack(item.id),
    };
    return tradeRow({ 'data-item': item.id }, trade, reader, refusal, this.coarse);
  }

  /** Each worn piece that wears, the most worn first, to repair by itself. */
  private repairs(inventory: Inventory, reader: ItemReader, tradeLocked: boolean): HTMLElement[] {
    const worn = Object.values(inventory.equipped)
      .filter((item) => itemCondition(item) < 100)
      .sort((a, b) => itemCondition(a) - itemCondition(b));
    if (worn.length === 0) return [paragraph(t('Nothing you wear needs repair.'), 'form-note')];
    return worn.map((item) => {
      const coins = repairPrice(item);
      const condition = itemCondition(item);
      const missing = coinsMissing(coins, inventory.coins);
      const says = [
        condition === 0 ? paragraph(t('Worn out. Adds nothing.'), 'ware-does ware-does--gone') : paragraph(t('%@%% left', String(condition)), 'ware-does'),
        ...(missing === undefined ? [] : [paragraph(missing, 'ware-refusal')]),
      ];
      const name = t('Repair %1$@ for %2$@c', itemTitle(item), wholeNumber(coins));
      const repair = priceButton(coins, name, () => this.callbacks.onRepair(item.id), tradeLocked || missing !== undefined);
      return setTip(wareRow({ 'data-worn': item.id }, item, says, repair), () => itemTip(item, {}, reader));
    });
  }

  /** The foot that repairs everything worn at once, while anything worn has worn. */
  private repairAll({ equipped, coins: purse }: Inventory, tradeLocked: boolean): HTMLElement[] {
    const coins = repairAllPrice(equipped);
    if (coins === 0) return [];
    const least = Math.min(...Object.values(equipped).map(itemCondition));
    const missing = coinsMissing(coins, purse);
    return [
      element('div', {
        className: 'repair-all',
        children: [
          glyph(HUD_ICONS.anvil),
          element('div', {
            className: 'repair-all__text',
            children: [
              element('strong', { text: least === 0 ? t('Some of your gear is worn out') : t('Your gear is worn') }),
              paragraph(missing ?? (this.coarse ? t('%@%% left', String(least)) : t('The most worn piece has %@%% left.', String(least))), 'ware-does'),
            ],
          }),
          priceButton(
            coins,
            t('Repair all for %@c', wholeNumber(coins)),
            () => this.callbacks.onRepair(),
            tradeLocked || missing !== undefined,
            t('Repair all'),
          ),
        ],
      }),
    ];
  }

  /** What the market sells, one and five at a time. */
  private market(inventory: Inventory, tradeLocked: boolean): HTMLElement[] {
    return MARKET_WARES.flatMap((baseId) =>
      WARE_COUNTS.map((count) => {
        const ware = { ...commonItem(baseId), ...itemState({ count }) };
        const coins = goodPrice(ware);
        const refusal = tradeRefusal(ware, coins, inventory);
        const says = refusal === undefined ? paragraph(WARE_LINES[baseId](), 'ware-does') : paragraph(refusal, 'ware-refusal');
        const name = t('Buy %1$@ for %2$@c', itemTitle(ware), wholeNumber(coins));
        const buy = priceButton(coins, name, () => this.callbacks.onBuyWare(baseId, count), tradeLocked || refusal !== undefined);
        return wareRow({ 'data-ware': `${baseId}-${count}` }, ware, [says], buy);
      }),
    );
  }

  /**
   * What a master offers above its quests. A dreamer with no role is offered its trial. One of its
   * role is offered the role's two paths, which they take from level 10 and change between for free. A
   * change of path is grayed out in a fight, and while a worn piece the path may not wear has no room
   * in the bag (`blocked`, one for each of the role's paths). Only the carrier a trial names as its
   * giver offers it, and only the one it names as its turn-in takes it, as the server judges both.
   */
  private master(
    carrier: QuestCarrier,
    name: string,
    role: Role,
    progression: ProgressionMessage,
    dreamerName: string,
    quests: QuestLog,
    rewardFits: boolean,
    inFight: boolean,
    blocked: readonly (ItemInstance | undefined)[],
  ): PanelParts {
    if (progression.role === undefined) return this.trial(carrier, name, role, progression.level, dreamerName, quests, rewardFits);
    if (progression.role !== role)
      return { body: [paragraph(t('You are a %1$@. %2$@ has nothing to teach you.', roleName(progression.role), name))], foot: [] };
    return { body: this.paths(role, progression, inFight, blocked), foot: [] };
  }

  /** The role's two paths in cards side by side: what each is and comes with, the one in use, the points held in the other, and the way to take one. */
  private paths(role: Role, progression: ProgressionMessage, inFight: boolean, blocked: readonly (ItemInstance | undefined)[]): HTMLElement[] {
    const { level, spec: inUse, talents } = progression;
    const open = level >= SPEC_LEVEL;
    let line = t('From level 10 you can fight in one of two ways. You are level %@.', String(level));
    if (inUse !== undefined) line = t('You can change paths here for free. Each path keeps its own talents and slots.');
    else if (open)
      line =
        specTreePoints(level) === 1
          ? t('You can fight in one of two ways. 1 talent point waits for your choice, and you can change paths here for free.')
          : t(
              'You can fight in one of two ways. %@ talent points wait for your choice, and you can change paths here for free.',
              String(specTreePoints(level)),
            );
    const cards = specsOf(role).map((spec, index) => {
      const mine = spec === inUse;
      const kept = mine ? 0 : pointsSpent(talents, spec);
      const worn = blocked[index];
      let refusal: string | undefined;
      if (!mine && open && inFight) refusal = t('Not while a nightmare fights you.');
      else if (!mine && open && worn !== undefined)
        refusal = t('Your bag is full. A %1$@ cannot wear the %2$@ in your off hand. Make room for it first.', pathName(spec), itemTitle(worn));
      const become = button(t('Become a %@', pathName(spec)), () => this.callbacks.onChooseSpec(spec), { className: 'fantasy-button fantasy-button--main' });
      become.disabled = refusal !== undefined;
      return element('div', {
        className: `service-path${mine ? ' service-path--mine' : ''}`,
        attributes: { 'data-path': spec },
        children: [
          element('div', {
            className: 'service-path__head',
            children: [
              element('span', { className: 'service-path__picture', children: [picture(PATH_PICTURES[spec])] }),
              element('div', {
                children: [
                  element('h3', { className: 'service-path__name', text: pathName(spec) }),
                  ...(mine ? [element('span', { className: 'service-path__mine', text: t('Your path') })] : []),
                ],
              }),
            ],
          }),
          paragraph(pathLine(spec)),
          ...pathSignatures(spec),
          ...(kept === 0 ? [] : [paragraph(kept === 1 ? t('You have 1 point spent here.') : t('You have %@ points spent here.', String(kept)), 'form-note')]),
          ...(refusal === undefined ? [] : [paragraph(refusal, 'form-error')]),
          ...(mine || !open ? [] : [become]),
        ],
      });
    });
    return [
      element('h2', { className: 'service-heading', text: inUse === undefined ? t('Choose your path') : t('Your path') }),
      paragraph(line, 'service-paths__line'),
      element('div', { className: 'service-paths', children: cards }),
    ];
  }

  /** The reset of the role's tree and the tree of the path in use for its price, once any point is spent there, the other path's talents kept. */
  private reset(name: string, role: Role, { level, spec, talents }: ProgressionMessage, inFight: boolean, purse: number, tradeLocked: boolean): HTMLElement[] {
    const spent = pointsSpentInBuild(talents, role, spec);
    const heading = element('h2', { className: 'service-heading', text: t('Talents') });
    const coins = resetPrice(level);
    if (spent === 0)
      return [heading, paragraph(t('Each level from 2 gives you a talent point. For %1$@c, %2$@ takes back every point you spent.', wholeNumber(coins), name))];
    const refusal = inFight ? t('Not while a nightmare fights you.') : coinsMissing(coins, purse);
    const reset = priceButton(
      coins,
      t('Reset talents for %@c', wholeNumber(coins)),
      () => this.callbacks.onResetTalents(),
      tradeLocked || refusal !== undefined,
      t('Reset talents'),
    );
    let says: string;
    if (spec === undefined)
      says =
        spent === 1
          ? t('Take back the 1 point you spent as a %@, to spend it anew.', roleName(role))
          : t('Take back all %1$@ points you spent as a %2$@, to spend them anew.', String(spent), roleName(role));
    else
      says =
        spent === 1
          ? t('Take back the 1 point you spent as a %1$@ and a %2$@, to spend it anew.', roleName(role), pathName(spec))
          : t('Take back all %1$@ points you spent as a %2$@ and a %3$@, to spend them anew.', String(spent), roleName(role), pathName(spec));
    const other = specsOf(role).find((candidate) => candidate !== spec);
    const stays = spec !== undefined && other !== undefined && pointsSpent(talents, other) > 0 ? t('Your %@ talents stay.', pathName(other)) : undefined;
    return [
      heading,
      element('div', {
        className: 'service-reset',
        children: [
          element('div', {
            children: [
              paragraph(says),
              ...(stays === undefined ? [] : [paragraph(stays)]),
              ...(refusal === undefined ? [] : [paragraph(refusal, 'form-error')]),
            ],
          }),
          reset,
        ],
      }),
    ];
  }

  /**
   * A dreamer with no role yet: the offer, the trial under way, or the choice it earned, which waits
   * while what it gives has nowhere to go. The trial's story, and its closing words once the role is
   * offered, stand in the body, and what it asks and pays, the choice, and the buttons in the foot, as on
   * a quest's page.
   */
  private trial(carrier: QuestCarrier, name: string, role: Role, level: number, dreamerName: string, quests: QuestLog, rewardFits: boolean): PanelParts {
    const own = TRIAL_QUESTS[role];
    const said = quest(own);
    const pays = rewardRow(said.reward, turnInExperience(own, level), undefined);
    const held = quests.active.find((candidate) => trialRole(candidate.questId) !== undefined);
    if (held === undefined) {
      const gives = questCarriedBy(said.giver, carrier);
      const ask = smallButton(t('Ask for the trial'), () => this.callbacks.onAcceptQuest(own), 'main');
      ask.disabled = questLogFull(quests);
      return {
        body: [
          questStoryText(own, 'story', dreamerName),
          paragraph(
            t('%1$@ takes on those who pass a trial. Passing it commits you to nothing: you choose afterward whether to become a %2$@.', name, roleName(role)),
          ),
        ],
        foot: [...questLines(said, undefined), ...pays, ...(gives ? [...this.refusalNote(quests), actionRow(ask)] : [])],
      };
    }
    if (held.questId !== own) {
      return {
        body: [paragraph(t("You hold another master's trial. One trial at a time. You can give it up in your quest log."))],
        foot: [],
      };
    }
    if (!questComplete(held) || !questCarriedBy(said.turnIn, carrier)) {
      return {
        body: [element('h2', { className: 'service-heading', text: t('Your trial') }), questStoryText(own, 'story', dreamerName)],
        foot: [...questLines(said, held), ...pays],
      };
    }
    const accept = smallButton(t('Become a %@', roleName(role)), () => this.callbacks.onTurnInQuest(own), 'main');
    accept.disabled = !rewardFits;
    return {
      body: [element('h2', { className: 'service-heading', text: t('Become a %@?', roleName(role)) }), questStoryText(own, 'closing', dreamerName)],
      foot: [
        paragraph(
          t(
            'You passed the trial. Accepting makes you a %@ for good. It cannot be undone, and the other masters will not teach you afterward.',
            roleName(role),
          ),
        ),
        ...pays,
        ...(rewardFits ? [] : [paragraph(t('Your bag is full. Make room in it before you accept.'), 'form-error')]),
        actionRow(
          smallButton(t('Not yet'), () => this.callbacks.onClose()),
          accept,
        ),
      ],
    };
  }

  /** Why an offer beside it is grayed out (`logFullRefusal`). */
  private refusalNote(quests: QuestLog): HTMLElement[] {
    const refusal = logFullRefusal(quests);
    return refusal === undefined ? [] : [paragraph(refusal, 'form-error')];
  }
}
