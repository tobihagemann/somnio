import { bountyQuest, bountyReplacedBy, heldOrDone, quest, turnInExperience } from '@somnio/core';
import type { QuestLog } from '@somnio/core';
import type { Role } from '@somnio/protocol';
import { wholeSecondsLeft } from '@/client';
import type { ClientQuestOffer } from '@/client';
import { bountyTitleIn, t } from '@/i18n';
import { button, element, setHidden } from './dom';
import { bountyTurnInLine, questLines, questStoryText, questTitle, rewardRow, shareRefusal } from './questText';

/**
 * What a player sees when a dreamer near them shares a quest: who shares it, the quest with its story
 * (`questStoryText`), what it asks and pays and where it is turned in, which of the player's own bounties of the day a bounty
 * takes the place of, the seconds left to answer, and the two answers. Take is grayed out beside a
 * line saying why while the player's own quest log is full or, for a bounty, once they have taken
 * all of theirs of the day. Take is hidden while they hold the quest or have turned it
 * in. The prompt shows while the offer waits, and goes once it is answered, its seconds run out, or
 * the session lets it go.
 */
export class QuestOfferPrompt {
  readonly root: HTMLElement;

  private readonly title: HTMLElement;
  private readonly quest: HTMLElement;
  /** What scrolls: a quest's story, or what a bounty asks and pays. */
  private readonly body: HTMLElement;
  /** What a quest asks and pays, out of the scroll. */
  private readonly asks: HTMLElement;
  private readonly secondsLeft: HTMLElement;
  private readonly actions: HTMLElement;
  /** The player's own bounty that taking the one offered gives up for the day. */
  private readonly replaced: HTMLElement;
  /** Why Take is grayed out, shown beside it while it is. */
  private readonly refusal: HTMLElement;
  private readonly onAnswer: (offerId: number, take: boolean) => void;
  /** Names the carrier, by its id, that a quest is turned in at. */
  private readonly carrierName: (carrierId: string) => string;
  private take: HTMLButtonElement | undefined;
  private offer: ClientQuestOffer | undefined;
  private shown: string | undefined;

  constructor(onAnswer: (offerId: number, take: boolean) => void, carrierName: (carrierId: string) => string) {
    this.onAnswer = onAnswer;
    this.carrierName = carrierName;
    this.title = element('h1', { className: 'overlay-title' });
    this.quest = element('p', { className: 'quest-offer-prompt__quest' });
    this.body = element('div', { className: 'quest-offer-prompt__body fantasy-scroll' });
    this.asks = element('div', { className: 'quest-offer-prompt__asks' });
    this.secondsLeft = element('p', { className: 'form-note' });
    this.actions = element('div', { className: 'form-actions' });
    this.replaced = element('p', { className: 'form-note' });
    this.refusal = element('p', { className: 'form-error' });
    this.root = element('section', {
      className: 'fantasy-panel fantasy-panel--opaque quest-offer-prompt hidden',
      attributes: { 'aria-live': 'polite' },
      children: [
        this.title,
        this.quest,
        this.body,
        this.asks,
        this.replaced,
        this.refusal,
        element('div', { className: 'quest-offer-prompt__answer', children: [this.secondsLeft, this.actions] }),
      ],
    });
  }

  /** `level` is the player's, which a bounty's experience is read against, `role` the player's, which a set piece it pays would be of, and `dreamerName` the player's, which its story calls them by. */
  render(offer: ClientQuestOffer | undefined, quests: QuestLog, level: number, role: Role | undefined, dreamerName: string, nowMs: number): void {
    this.offer = offer;
    // A button replaced between press and release is never pressed, so the prompt is built anew only
    // when what it says changes, and each button answers the offer it was built for.
    const shown = offer === undefined ? undefined : JSON.stringify([offer.offerId, offer.questId, level, role, dreamerName]);
    if (shown !== this.shown) {
      this.shown = shown;
      if (offer !== undefined) this.say(offer, level, role, dreamerName);
    }
    // A quest the player took on elsewhere while the prompt shows, or has turned in, is not theirs
    // to take again, so its Take goes rather than waiting on a remedy.
    const taken = offer !== undefined && heldOrDone(offer.questId, quests);
    const refusal = offer === undefined || taken ? undefined : shareRefusal(offer.bounty, quests);
    if (this.take !== undefined) {
      setHidden(this.take, taken);
      this.take.disabled = refusal !== undefined;
    }
    const replaced = offer?.bounty === undefined || taken ? undefined : bountyReplacedBy(offer.bounty, quests);
    setHidden(this.replaced, replaced === undefined);
    if (replaced !== undefined) {
      const text = t('It replaces "%@" today.', bountyTitleIn(replaced.land, t));
      if (this.replaced.textContent !== text) this.replaced.textContent = text;
    }
    setHidden(this.refusal, refusal === undefined);
    if (refusal !== undefined && this.refusal.textContent !== refusal) this.refusal.textContent = refusal;
    this.tick(nowMs);
  }

  /** The whole seconds left to answer, which move with time rather than with a frame from the server, and the prompt gone once they run out. */
  tick(nowMs: number): void {
    const offer = this.offer;
    const open = offer !== undefined && nowMs < offer.endsAtMs;
    setHidden(this.root, !open);
    if (!open) return;
    const text = t('%@ s to answer', String(wholeSecondsLeft(offer.endsAtMs, nowMs)));
    if (this.secondsLeft.textContent !== text) this.secondsLeft.textContent = text;
  }

  private say(offer: ClientQuestOffer, level: number, role: Role | undefined, dreamerName: string): void {
    const said = offer.bounty === undefined ? quest(offer.questId) : bountyQuest(offer.bounty);
    const heading = t('%@ shares a quest', offer.fromName);
    this.root.setAttribute('aria-label', heading);
    this.title.textContent = heading;
    const turnIn =
      offer.bounty === undefined ? t('Turn it in to %@.', this.carrierName(quest(offer.questId).turnIn)) : bountyTurnInLine(offer.bounty, this.carrierName);
    this.quest.replaceChildren(element('strong', { text: questTitle(said, offer.bounty) }));
    const lines = questLines(said, undefined);
    const terms = [
      ...rewardRow(said.reward, turnInExperience(offer.bounty ?? offer.questId, level), role),
      element('p', { className: 'form-note', text: turnIn }),
    ];
    this.body.replaceChildren(...(offer.bounty === undefined ? [questStoryText(offer.questId, 'story', dreamerName)] : [...lines, ...terms]));
    this.asks.replaceChildren(...(offer.bounty === undefined ? [...lines, element('div', { className: 'quest-offer-prompt__terms', children: terms })] : []));
    this.body.scrollTop = 0;
    this.take = button(t('Take the quest'), () => this.onAnswer(offer.offerId, true), { className: 'fantasy-button fantasy-button--main' });
    this.actions.replaceChildren(
      button(t('Not now'), () => this.onAnswer(offer.offerId, false)),
      this.take,
    );
  }
}
