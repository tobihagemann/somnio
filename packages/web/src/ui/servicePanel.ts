import {
  BOUNTY_BOARD,
  QUEST_IDS,
  TRIAL_QUESTS,
  TRIAL_REWARDS,
  WARES,
  advancedQuests,
  bagHasRoom,
  buyBackable,
  boardTurnsAt,
  bountyIdOf,
  bountiesOfferedAt,
  bountyQuest,
  bountyTurnedInAt,
  canBuy,
  grantPlace,
  masterRole,
  ownedItems,
  mayAccept,
  mayTakeBounty,
  commonItem,
  SPEC_LEVEL,
  pointsSpent,
  pointsSpentInBuild,
  price,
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
  unofferedBounties,
  visiting,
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
  QuestTerms,
  Ware,
} from '@somnio/core';
import type { ProgressionMessage, Role, Service, Spec } from '@somnio/protocol';
import type { ServiceCarrier } from '@/client';
import { itemName, t } from '@/i18n';
import { button, element, replaceChildren, setHidden } from './dom';
import { itemIcon } from './itemIcons';
import { itemLines, itemSetLines, itemTitle, rarityName, requiredLevelText } from './itemText';
import type { ItemReader } from './itemText';
import { pathSignatures } from './talentWindow';
import { pathLine, pathName, roleName } from './talentText';
import { bountyTurnInLine, questAsks, questLines, questTitle, rewardNote, takeRefusal, timeLeft } from './questText';

/**
 * What a carrier offers: a master, the shopkeeper, or the bounty board, the quests a carrier gives
 * or takes, and a land's keeper's bounties, opened by a press at it and closed by walking away. It sits beside the world
 * rather than over it: it is no overlay, so the player keeps moving. Every control in it asks the
 * server. The panel shows the outcome once the frame answering it arrives, and a refused request
 * gets no answer.
 */

export interface ServicePanelCallbacks {
  onAcceptQuest: (questId: QuestOrBountyId) => void;
  onTurnInQuest: (questId: QuestOrBountyId) => void;
  onAbandonQuest: (questId: QuestOrBountyId) => void;
  /** A master's Reset, which takes back every talent point the dreamer spent in their role's tree and the tree of the path in use. */
  onResetTalents: () => void;
  /** A master's "Become a Twinblade", which makes one of the role's paths the one in use. */
  onChooseSpec: (spec: Spec) => void;
  onBuy: (baseId: string) => void;
  onBuyBack: (itemId: string) => void;
  /** The shopkeeper's "Sell from bag", where the Character window cannot stand beside the panel. */
  onSellFromBag: () => void;
  onClose: () => void;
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
};

/** A committed quest held, which no bounty is. */
type HeldQuest = Extract<ActiveQuest, { questId: QuestId }>;

function paragraph(text: string, className = 'service-text'): HTMLElement {
  return element('p', { className, text });
}

/** A row's buttons, at the row's trailing edge as every row of the panel has them. */
function actionRow(...actions: HTMLElement[]): HTMLElement {
  return element('div', { className: 'teaching-action', children: actions });
}

/** The talents held, each by its rank, as one value a shop's `reads` compares. */
function talentRanks(talents: ProgressionMessage['talents']): string {
  return talents.map(({ talentId, rank }) => `${talentId}:${rank}`).join(' ');
}

/**
 * A row of the shop: the item's icon edged and its name in its rarity's color, with its rarity unless common, the level it requires
 * as its tip says it, red for a reader below it, what it does, a set piece's set as its tip says it, and the button that trades it.
 */
function tradeRow(attributes: Record<string, string>, item: Item, reader: ItemReader, notes: readonly HTMLElement[], action: HTMLButtonElement): HTMLElement {
  const icon = itemIcon(item);
  icon.classList.add('ware-icon', `hud-rarity--${item.rarity}`);
  const required = requiredLevelText(item);
  return element('div', {
    className: 'ware-row',
    attributes,
    children: [
      element('div', {
        className: 'ware-head',
        children: [
          icon,
          element('strong', { className: `ware-name hud-rarity--${item.rarity}`, text: itemTitle(item) }),
          ...(item.rarity === 'common' ? [] : [element('span', { className: 'ware-tag', text: rarityName(item.rarity) })]),
        ],
      }),
      ...(required === undefined ? [] : [paragraph(required, reachesLevel(item, reader.level) ? 'service-text' : 'service-text service-text--refused')]),
      ...itemLines(item, reader).map((line) => paragraph(line)),
      ...itemSetLines(item, reader).map((line) => paragraph(line.text, line.on ? 'service-text' : 'service-text service-text--off')),
      ...notes,
      element('div', { className: 'ware-action', children: [action] }),
    ],
  });
}

/** Why a trade for `coins` cannot go ahead: the coins the purse lacks, else a bag with no room. */
function tradeNotes(coins: number, inventory: Inventory): HTMLElement[] {
  const short = coins - inventory.coins;
  if (short > 0) return [paragraph(t('You need %@c more.', String(short)), 'form-note')];
  return bagHasRoom(inventory) ? [] : [paragraph(t('Your bag is full.'), 'form-note')];
}

export class ServicePanel {
  readonly root: HTMLElement;

  private readonly callbacks: ServicePanelCallbacks;
  /** The time now in epoch milliseconds, from which the board counts down to its turn. */
  private readonly wallNow: () => number;
  private readonly title: HTMLElement;
  private readonly subtitle: HTMLElement;
  private readonly purse: HTMLElement;
  private readonly purseAmount: HTMLElement;
  private readonly body: HTMLElement;
  private shown: { carrierId: string; reads: readonly unknown[] } | undefined;

  constructor(callbacks: ServicePanelCallbacks, wallNow: () => number = () => Date.now()) {
    this.callbacks = callbacks;
    this.wallNow = wallNow;
    this.title = element('h1', { className: 'overlay-title' });
    this.subtitle = element('p', { className: 'form-note service-subtitle' });
    this.purseAmount = element('strong');
    // Above the scrolling body, so what the dreamer can afford stays in view however far the wares are scrolled.
    this.purse = element('p', { className: 'shop-purse', children: [element('span', { text: t('Your purse') }), this.purseAmount] });
    this.body = element('div', { className: 'service-body' });
    this.root = element('section', {
      className: 'fantasy-panel service-panel hidden',
      children: [
        this.title,
        this.subtitle,
        this.purse,
        this.body,
        element('div', { className: 'form-actions', children: [button(t('Close'), () => callbacks.onClose())] }),
      ],
    });
  }

  /** Whether the panel holds a carrier's offer, shown or stepped aside for the Character window. */
  get open(): boolean {
    return this.shown !== undefined;
  }

  /**
   * `beside` says whether the windows stand beside the panel, `steppedAside` that the shop's panel
   * is hidden while the Character window stands in its place, and `inFight` that a nightmare fights
   * the player, which grays a master's Reset.
   */
  render(
    carrier: ServiceCarrier | undefined,
    progression: ProgressionMessage,
    people: People | undefined,
    quests: QuestLog,
    bounties: readonly Bounty[],
    inventory: Inventory,
    tradeLocked: boolean,
    buyBack: readonly ItemInstance[],
    beside: boolean,
    steppedAside: boolean,
    inFight = false,
  ): void {
    setHidden(this.root, carrier === undefined || steppedAside);
    if (carrier === undefined) {
      this.shown = undefined;
      return;
    }
    // An NPC goes by its name over what it does; a fixture goes by its service alone.
    const serviceTitle = carrier.service === undefined ? undefined : SERVICE_TITLE[carrier.service]();
    const name = carrier.name ?? serviceTitle ?? '';
    // The shell renders on every state change, each `energy` frame of a recovering pool included,
    // and a button replaced while the pointer is held on it never gets its click.
    const { reads, purse, build } = this.bodyFor(carrier, name, progression, people, quests, bounties, inventory, tradeLocked, buyBack, beside, inFight);
    const shown = this.shown;
    if (shown?.carrierId === carrier.id && reads.every((read, index) => read === shown.reads[index])) return;
    this.shown = { carrierId: carrier.id, reads };
    const subtitle = carrier.name === undefined ? undefined : serviceTitle;
    this.root.setAttribute('aria-label', name);
    this.title.textContent = name;
    setHidden(this.subtitle, subtitle === undefined);
    this.subtitle.textContent = subtitle ?? '';
    setHidden(this.purse, purse === undefined);
    if (purse !== undefined) this.purseAmount.textContent = t('%@c', String(purse));
    replaceChildren(this.body, build());
  }

  /**
   * The body a carrier shows, with the inputs it reads, so a frame it does not read leaves it
   * standing: the quests it gives or takes that a master's trial does not show, then a land's
   * keeper's bounties, then its own service's, so a quest stands in view above the service. The
   * shopkeeper's also carries the purse shown above it.
   */
  private bodyFor(
    carrier: ServiceCarrier,
    name: string,
    progression: ProgressionMessage,
    people: People | undefined,
    quests: QuestLog,
    bounties: readonly Bounty[],
    inventory: Inventory,
    tradeLocked: boolean,
    buyBack: readonly ItemInstance[],
    beside: boolean,
    inFight: boolean,
  ): { reads: readonly unknown[]; purse?: number; build: () => HTMLElement[] } {
    const own =
      carrier.service === undefined
        ? undefined
        : this.serviceBody(carrier, name, carrier.service, progression, people, quests, bounties, inventory, tradeLocked, buyBack, beside, inFight);
    const carries = QUEST_IDS.some((questId) => questCarriedBy(quest(questId).giver, carrier) || questCarriedBy(quest(questId).turnIn, carrier));
    // A land's keeper offers its land's bounties and takes them in, as the board does under its own service.
    const kept = bountiesAt(carrier, quests, bounties);
    const keeps = carrier.service !== BOUNTY_BOARD && (kept.offered.length > 0 || kept.held.length > 0);
    if (own !== undefined && !carries && !keeps) return own;
    // Of what the dreamer carries, the quests read only whether a reward's item has a place to go.
    const roomForGear = bagHasRoom(inventory);
    const build = (): HTMLElement[] => [
      ...this.questOffers(carrier, name, progression, people, quests, roomForGear),
      ...(keeps
        ? [element('h2', { className: 'service-heading', text: t('Bounties') }), ...this.bountyBoard(carrier, progression, quests, bounties, roomForGear)]
        : []),
      ...(own?.build() ?? []),
    ];
    return {
      // The day's bounties are read only by a keeper's.
      reads: [...(own?.reads ?? []), progression, people, quests, keeps, ...(keeps ? [bounties] : []), roomForGear],
      ...(own?.purse === undefined ? {} : { purse: own.purse }),
      build,
    };
  }

  private serviceBody(
    carrier: QuestCarrier,
    name: string,
    service: Service,
    progression: ProgressionMessage,
    people: People | undefined,
    quests: QuestLog,
    bounties: readonly Bounty[],
    inventory: Inventory,
    tradeLocked: boolean,
    buyBack: readonly ItemInstance[],
    beside: boolean,
    inFight: boolean,
  ): { reads: readonly unknown[]; purse?: number; build: () => HTMLElement[] } {
    switch (service) {
      case 'fighterMaster':
      case 'healerMaster':
      case 'mysticMaster': {
        const role = masterRole(service);
        const reward = TRIAL_REWARDS[role];
        // Of what the dreamer carries, a master reads only whether the trial's reward has a place to go.
        const rewardFits = reward === undefined || grantPlace(inventory, commonItem(reward), progression.level) !== undefined;
        // And, for each path, which worn piece would have to go to a bag with no room for it.
        const blocked = specsOf(role).map((spec) => (stowedFor(inventory, role, spec) === undefined ? inventory.equipped.offHand : undefined));
        return {
          reads: [progression, quests, rewardFits, inFight, ...blocked],
          build: () => this.master(carrier, name, role, progression, quests, rewardFits, inFight, blocked),
        };
      }
      case 'shopkeeper':
        return {
          // Of the progression the shop reads only what its rows show: the role and path light a set piece's steps, and the level
          // and talents, with the people, say how many swings a weapon makes before a stumble. So a frame of experience leaves its buttons standing.
          reads: [inventory, progression.role, progression.spec, progression.level, talentRanks(progression.talents), people, tradeLocked, buyBack, beside],
          purse: inventory.coins,
          build: () => this.shop(name, inventory, progression, people, tradeLocked, buyBack, beside),
        };
      case 'bountyBoard': {
        // Of what the dreamer carries, the board reads only whether a bounty's item has a place to go.
        const roomForGear = bagHasRoom(inventory);
        return { reads: [progression, quests, bounties, roomForGear], build: () => this.bountyBoard(carrier, progression, quests, bounties, roomForGear) };
      }
    }
  }

  /**
   * The day's bounties the carrier offers, the board's three or a keeper's own land's, after how long
   * until the board turns, worked out as the panel is built, or that there are none today. Then,
   * under their own heading, the bounties held that are offered nowhere today and that the carrier
   * takes in, as after a deploy rolled the day again, each by what it was taken on as.
   */
  private bountyBoard(
    carrier: QuestCarrier,
    progression: ProgressionMessage,
    quests: QuestLog,
    bounties: readonly Bounty[],
    roomForGear: boolean,
  ): HTMLElement[] {
    const { offered, held } = bountiesAt(carrier, quests, bounties);
    const day = offered[0]?.day;
    const turnsIn = day === undefined ? undefined : timeLeft(boardTurnsAt(day), this.wallNow());
    return [
      ...(turnsIn === undefined
        ? [paragraph(t('No bounties today.'), 'form-note')]
        : [
            paragraph(
              carrier.service === BOUNTY_BOARD
                ? t('Three new bounties go up every day at 00:00 UTC, in %@. Any bounty you hold runs out then, done or not.', turnsIn)
                : t('A new bounty is offered here every day at 00:00 UTC, in %@. Any bounty you hold runs out then, done or not.', turnsIn),
            ),
            ...offered.map((bounty) => this.bountyRow(carrier, bounty, progression, quests, roomForGear)),
          ]),
      ...(held.length === 0
        ? []
        : [
            element('h2', { className: 'service-heading', text: t('Taken before the board changed') }),
            ...held.map((definition) => this.bountyRow(carrier, definition, progression, quests, roomForGear)),
          ]),
    ];
  }

  /**
   * A bounty: what it asks and pays, and where the dreamer stands with it. Not held, it offers a way
   * to take it, grayed out while `mayTakeBounty` refuses it. Held, it shows how far it has come and a
   * way to give it up, and once done a way to turn it in where the carrier takes it in, or elsewhere a
   * note of where it is turned in. Turned in, it says so. A bounty's title names only its land, so each button's
   * accessible name also says what the bounty asks.
   */
  private bountyRow(carrier: QuestCarrier, bounty: Bounty, progression: ProgressionMessage, quests: QuestLog, roomForGear: boolean): HTMLElement {
    const questId = bountyIdOf(bounty);
    const held = quests.active.find((candidate) => candidate.questId === questId);
    // A bounty held is said as it was taken on: its id leaves out its count and its reward, which
    // the day's offer of it may have changed since, as the spawns did.
    const taken = held?.definition ?? bounty;
    const said = bountyQuest(taken);
    const title = questTitle(said, taken);
    if (quests.done.includes(questId)) return this.questRow(questId, title, [], [], t('Turned in'));
    if (held === undefined) {
      const take = button(t('Take the quest'), () => this.callbacks.onAcceptQuest(questId));
      take.disabled = !mayTakeBounty(bounty, quests);
      take.setAttribute('aria-label', t('Take %1$@. %2$@', title, questAsks(said)));
      return this.questRow(
        questId,
        title,
        [
          ...questLines(said, undefined),
          ...rewardNote(said.reward, turnInExperience(taken, progression.level), progression.role),
          ...this.refusalNote(quests, bounty),
        ],
        [take],
      );
    }
    const giveUp = this.giveUpButton(questId, title, said);
    if (turnInFor(questId, quests, progression) === undefined) {
      return this.questRow(
        questId,
        title,
        [...questLines(said, held), ...rewardNote(said.reward, turnInExperience(taken, progression.level), progression.role)],
        [giveUp],
        t('Taken'),
      );
    }
    if (!bountyTurnedInAt(taken, carrier)) {
      const elsewhere = paragraph(bountyTurnInLine(taken, this.callbacks.carrierName), 'form-note');
      return this.questRow(
        questId,
        title,
        [...questLines(said, held), ...rewardNote(said.reward, turnInExperience(taken, progression.level), progression.role), elsewhere],
        [giveUp],
        t('Done'),
      );
    }
    return this.questRow(
      questId,
      title,
      [...questLines(said, held), ...this.turnInNotes(said.reward, turnInExperience(taken, progression.level), progression.role, roomForGear)],
      [this.turnInButton(held, t('Turn in %1$@. %2$@', title, questAsks(said)), said.reward, roomForGear), giveUp],
      t('Done'),
    );
  }

  /** The button that gives a bounty held up, under an accessible name that says what it asks, as its title names only its land. */
  private giveUpButton(questId: QuestOrBountyId, title: string, said: QuestTerms): HTMLButtonElement {
    const action = button(t('Give up'), () => this.callbacks.onAbandonQuest(questId));
    action.setAttribute('aria-label', t('Give up %1$@. %2$@', title, questAsks(said)));
    return action;
  }

  /**
   * The quests the carrier gives that the dreamer may take on, and those they hold that it gives or
   * takes, each with what it asks and pays. A trial is shown in the master's own body.
   */
  private questOffers(
    carrier: QuestCarrier,
    name: string,
    progression: ProgressionMessage,
    people: People | undefined,
    quests: QuestLog,
    roomForGear: boolean,
  ): HTMLElement[] {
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
    return [
      ...held.map((active) => this.heldQuestRow(carrier, name, active, quests, progression, roomForGear)),
      ...offered.map((questId) =>
        this.questRow(
          questId,
          questTitle(quest(questId)),
          [...questLines(quest(questId), undefined), ...rewardNote(quest(questId).reward, turnInExperience(questId, progression.level), progression.role)],
          [this.offerButton(t('Take the quest'), questId, quests)],
        ),
      ),
    ];
  }

  /**
   * A quest held: how far it has come, and the way to turn it in once it is done here, grayed out
   * while the item it pays has nowhere to go. A quest given elsewhere names who gave it. Done is
   * judged as the turn-in and the marker judge it, once asking here has counted as a visit.
   */
  private heldQuestRow(
    carrier: QuestCarrier,
    name: string,
    held: HeldQuest,
    quests: QuestLog,
    progression: ProgressionMessage,
    roomForGear: boolean,
  ): HTMLElement {
    const said = quest(held.questId);
    const title = questTitle(said);
    if (!questCarriedBy(said.turnIn, carrier) || turnInFor(held.questId, advancedQuests(quests, visiting(carrier.id)), progression) === undefined) {
      return this.questRow(held.questId, title, questLines(said, held), []);
    }
    const asker = said.giver === said.turnIn ? name : this.callbacks.carrierName(said.giver);
    const notes = [
      paragraph(t('You did what %@ asked.', asker), 'form-note'),
      ...this.turnInNotes(said.reward, turnInExperience(held.questId, progression.level), progression.role, roomForGear),
    ];
    return this.questRow(held.questId, title, notes, [this.turnInButton(held, t('Turn in %@', title), said.reward, roomForGear)]);
  }

  /** What a quest done pays, and that the bag is full while the item it pays has nowhere to go. */
  private turnInNotes(reward: QuestReward | undefined, experience: number, role: Role | undefined, roomForGear: boolean): HTMLElement[] {
    const fits = reward?.gear === undefined || roomForGear;
    return [
      ...rewardNote(reward, experience, role),
      ...(fits ? [] : [paragraph(t('Your bag is full. Make room in it before you turn this in.'), 'form-error')]),
    ];
  }

  /** The button that turns a quest done in, under its accessible `name`, grayed out while the item it pays has nowhere to go. */
  private turnInButton(held: ActiveQuest, name: string, reward: QuestReward | undefined, roomForGear: boolean): HTMLButtonElement {
    const action = button(t('Turn in'), () => this.callbacks.onTurnInQuest(held.questId));
    action.setAttribute('aria-label', name);
    action.disabled = reward?.gear !== undefined && !roomForGear;
    return action;
  }

  /** A quest's row, under its title and, for a bounty, where it stands. */
  private questRow(questId: QuestOrBountyId, title: string, notes: readonly HTMLElement[], actions: readonly HTMLElement[], standing?: string): HTMLElement {
    return element('div', {
      className: 'teaching-row',
      attributes: { 'data-quest': questId },
      children: [
        element('div', {
          className: 'teaching-head',
          children: [element('strong', { text: title }), ...(standing === undefined ? [] : [element('span', { className: 'teaching-rank', text: standing })])],
        }),
        ...notes,
        ...(actions.length === 0 ? [] : [actionRow(...actions)]),
      ],
    });
  }

  /**
   * Every ware, to buy, and what the shopkeeper still holds that the dreamer sold him, newest
   * first, to buy back. They sell from their own bag in the Character window, which a "Sell from bag" button
   * brings in where it cannot stand beside the panel. Every trade's button is disabled while a
   * trade holds the lock.
   */
  private shop(
    name: string,
    inventory: Inventory,
    { role, spec, level, talents }: Pick<ProgressionMessage, 'role' | 'spec' | 'level' | 'talents'>,
    people: People | undefined,
    tradeLocked: boolean,
    buyBack: readonly ItemInstance[],
    beside: boolean,
  ): HTMLElement[] {
    const reader: ItemReader = { role, spec, level, talents, people, equipped: inventory.equipped, owned: ownedItems(inventory) };
    return [
      paragraph(t('%@ sells common gear and buys what you find.', name)),
      ...(beside ? [] : [actionRow(button(t('Sell from bag'), () => this.callbacks.onSellFromBag()))]),
      element('h2', { className: 'service-heading', text: t('For sale') }),
      ...WARES.map((ware) => this.wareRow(ware, inventory, reader, tradeLocked)),
      ...(buyBack.length === 0
        ? []
        : [
            element('h2', { className: 'service-heading', text: t('Buy back') }),
            ...buyBack.map((item) => this.buyBackRow(item, inventory, reader, tradeLocked, buyBack)),
          ]),
    ];
  }

  /** A ware to buy, a common one at its base's tier. */
  private wareRow(ware: Ware, inventory: Inventory, reader: ItemReader, tradeLocked: boolean): HTMLElement {
    const item = commonItem(ware);
    const coins = price(ware);
    const action = button(t('Buy for %@c', String(coins)), () => this.callbacks.onBuy(ware));
    // Several wares share a price, so the button's accessible name says which one it buys.
    action.setAttribute('aria-label', t('Buy %1$@ for %2$@c', itemName(ware, item.tier, undefined, t), String(coins)));
    action.disabled = tradeLocked || !canBuy(inventory, ware);
    return tradeRow({ 'data-ware': ware }, item, reader, tradeNotes(coins, inventory), action);
  }

  /** An item the dreamer sold, to buy back for what it fetched. */
  private buyBackRow(item: ItemInstance, inventory: Inventory, reader: ItemReader, tradeLocked: boolean, buyBack: readonly ItemInstance[]): HTMLElement {
    const coins = salePrice(item);
    const action = button(t('Buy back for %@c', String(coins)), () => this.callbacks.onBuyBack(item.id));
    action.setAttribute('aria-label', t('Buy back %1$@ for %2$@c', itemTitle(item), String(coins)));
    action.disabled = tradeLocked || buyBackable(inventory, buyBack, item.id) === undefined;
    return tradeRow({ 'data-item': item.id }, item, reader, tradeNotes(coins, inventory), action);
  }

  /**
   * A master's offer. A dreamer with no role is offered its trial. One of its role is offered the
   * role's two paths, which they take from level 10 and change between for free, and, once any point
   * is spent, a way to take back the talent points spent in the role's tree and the tree of the path
   * in use. A change of path and a reset are grayed out in a fight, and so is a change of path while
   * a worn piece the path may not wear has no room in the bag (`blocked`, one for each of the role's
   * paths). Only the carrier a trial names as its giver offers it, and only the one it names as its
   * turn-in takes it, as the server judges both.
   */
  private master(
    carrier: QuestCarrier,
    name: string,
    role: Role,
    progression: ProgressionMessage,
    quests: QuestLog,
    rewardFits: boolean,
    inFight: boolean,
    blocked: readonly (ItemInstance | undefined)[],
  ): HTMLElement[] {
    if (progression.role === undefined) return this.trial(carrier, name, role, quests, rewardFits);
    if (progression.role !== role) return [paragraph(t('You are a %1$@. %2$@ has nothing to teach you.', roleName(progression.role), name))];
    return [...this.paths(role, progression, inFight, blocked), ...this.reset(name, role, progression, inFight)];
  }

  /** The role's two paths: what each is and comes with, the one in use, the points held in the other, and the way to take one. */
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
    const rows = specsOf(role).map((spec, index) => {
      const mine = spec === inUse;
      const kept = mine ? 0 : pointsSpent(talents, spec);
      const worn = blocked[index];
      let refusal: string | undefined;
      if (!mine && open && inFight) refusal = t('Not while a nightmare fights you.');
      else if (!mine && open && worn !== undefined)
        refusal = t('Your bag is full. A %1$@ cannot wear the %2$@ in your off hand. Make room for it first.', pathName(spec), itemTitle(worn));
      const become = button(t('Become a %@', pathName(spec)), () => this.callbacks.onChooseSpec(spec));
      become.disabled = refusal !== undefined;
      return element('div', {
        className: 'teaching-row',
        attributes: { 'data-path': spec },
        children: [
          element('div', {
            className: 'teaching-head',
            children: [element('strong', { text: pathName(spec) }), ...(mine ? [element('span', { className: 'teaching-rank', text: t('Your path') })] : [])],
          }),
          paragraph(pathLine(spec)),
          ...pathSignatures(spec),
          ...(kept === 0 ? [] : [paragraph(kept === 1 ? t('You have 1 point spent here.') : t('You have %@ points spent here.', String(kept)), 'form-note')]),
          ...(refusal === undefined ? [] : [paragraph(refusal, 'form-error')]),
          ...(mine || !open ? [] : [actionRow(become)]),
        ],
      });
    });
    return [element('h2', { className: 'service-heading', text: inUse === undefined ? t('Choose your path') : t('Your path') }), paragraph(line), ...rows];
  }

  /** The reset of the role's tree and the tree of the path in use, once any point is spent there, the other path's talents kept. */
  private reset(name: string, role: Role, { spec, talents }: ProgressionMessage, inFight: boolean): HTMLElement[] {
    const spent = pointsSpentInBuild(talents, role, spec);
    const heading = element('h2', { className: 'service-heading', text: t('Talents') });
    if (spent === 0) return [heading, paragraph(t('Each level from 2 gives you a talent point. %@ takes back every point you spent, free of charge.', name))];
    const reset = button(t('Reset talents'), () => this.callbacks.onResetTalents());
    reset.disabled = inFight;
    let says: string;
    if (spec === undefined)
      says =
        spent === 1
          ? t('Take back the 1 point you spent as a %@, to spend it anew. It is free.', roleName(role))
          : t('Take back all %1$@ points you spent as a %2$@, to spend them anew. It is free.', String(spent), roleName(role));
    else
      says =
        spent === 1
          ? t('Take back the 1 point you spent as a %1$@ and a %2$@, to spend it anew. It is free.', roleName(role), pathName(spec))
          : t('Take back all %1$@ points you spent as a %2$@ and a %3$@, to spend them anew. It is free.', String(spent), roleName(role), pathName(spec));
    const other = specsOf(role).find((candidate) => candidate !== spec);
    const stays = spec !== undefined && other !== undefined && pointsSpent(talents, other) > 0 ? t('Your %@ talents stay.', pathName(other)) : undefined;
    return [
      heading,
      paragraph(says),
      ...(stays === undefined ? [] : [paragraph(stays)]),
      ...(inFight ? [paragraph(t('Not while a nightmare fights you.'), 'form-error')] : []),
      actionRow(reset),
    ];
  }

  /** A dreamer with no role yet: the offer, the trial under way, or the choice it earned, which waits while what it gives has nowhere to go. */
  private trial(carrier: QuestCarrier, name: string, role: Role, quests: QuestLog, rewardFits: boolean): HTMLElement[] {
    const own = TRIAL_QUESTS[role];
    const held = quests.active.find((candidate) => trialRole(candidate.questId) !== undefined);
    if (held === undefined) {
      const gives = questCarriedBy(quest(own).giver, carrier);
      return [
        paragraph(
          t('%1$@ takes on those who pass a trial. Passing it commits you to nothing: you choose afterwards whether to become a %2$@.', name, roleName(role)),
        ),
        ...questLines(quest(own), undefined),
        ...(gives ? [...this.refusalNote(quests), actionRow(this.offerButton(t('Ask for the trial'), own, quests))] : []),
      ];
    }
    if (held.questId !== own) {
      return [
        paragraph(t("You hold another master's trial. One trial at a time.")),
        actionRow(button(t('Give up that trial'), () => this.callbacks.onAbandonQuest(held.questId))),
      ];
    }
    if (!questComplete(held) || !questCarriedBy(quest(own).turnIn, carrier)) {
      return [
        element('h2', { className: 'service-heading', text: t('Your trial') }),
        ...questLines(quest(own), held),
        actionRow(button(t('Give up the trial'), () => this.callbacks.onAbandonQuest(own))),
      ];
    }
    const accept = button(t('Become a %@', roleName(role)), () => this.callbacks.onTurnInQuest(own));
    accept.disabled = !rewardFits;
    return [
      element('h2', { className: 'service-heading', text: t('Become a %@?', roleName(role)) }),
      paragraph(
        t('You passed the trial. Accepting makes you a %@ for good. It cannot be undone, and the other masters will not teach you afterwards.', roleName(role)),
      ),
      ...(rewardFits ? [] : [paragraph(t('Your bag is full. Make room in it before you accept.'), 'form-error')]),
      element('div', { className: 'form-actions', children: [button(t('Not yet'), () => this.callbacks.onClose()), accept] }),
    ];
  }

  /** The button that takes a quest on, grayed out while the quest log is full. */
  private offerButton(label: string, questId: QuestOrBountyId, quests: QuestLog): HTMLButtonElement {
    const offer = button(label, () => this.callbacks.onAcceptQuest(questId));
    offer.disabled = questLogFull(quests);
    return offer;
  }

  /** Why an offer beside it is grayed out (`takeRefusal`), `bounty` being the bounty offered, if one is. */
  private refusalNote(quests: QuestLog, bounty?: Bounty): HTMLElement[] {
    const refusal = takeRefusal(bounty, quests);
    return refusal === undefined ? [] : [paragraph(refusal, 'form-error')];
  }
}

/** The bounties a carrier shows: the day's it offers, and those held that are offered nowhere today that it takes in. */
function bountiesAt(carrier: QuestCarrier, quests: QuestLog, bounties: readonly Bounty[]): { offered: Bounty[]; held: Bounty[] } {
  return {
    offered: bountiesOfferedAt(carrier, bounties),
    held: unofferedBounties(quests, bounties).filter((bounty) => bountyTurnedInAt(bounty, carrier)),
  };
}
