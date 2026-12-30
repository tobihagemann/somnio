import { bountyKeeper, heldQuest, quest, trialRole } from '@somnio/core';
import type { ActiveQuest, QuestLog, QuestOrBountyId } from '@somnio/core';
import { t } from '@/i18n';
import { button, element, setHidden } from './dom';
import { questHeading } from './questText';

/** The id of the card's sentence, which describes the card to a screen reader. */
const SAYS_ID = 'somnio-give-up-says';

/**
 * The card the Quest log's Give up opens, which asks before a quest is given up: whether what was done
 * toward it is lost, and who gives it again. It is no overlay, so the world goes on behind it. It
 * follows its quest while it is open (`render`), and only its text is written then, so a button held
 * down gets its click.
 */
export class GiveUpCard {
  readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly says: HTMLElement;
  private readonly cancel: HTMLButtonElement;
  private readonly onClose: (questId: QuestOrBountyId, focused: boolean) => void;
  /** Names the carrier, by its id, that gives a quest again. */
  private readonly carrierName: (carrierId: string) => string;
  /** The quest the card asks about, `undefined` while it is closed. */
  private questId: QuestOrBountyId | undefined;

  /** `onClose` hears of every close, with the quest the card asked about and whether the card held the keyboard. */
  constructor(
    onGiveUp: (questId: QuestOrBountyId) => void,
    onClose: (questId: QuestOrBountyId, focused: boolean) => void,
    carrierName: (carrierId: string) => string,
  ) {
    this.onClose = onClose;
    this.carrierName = carrierName;
    this.title = element('h2', { className: 'overlay-title' });
    this.says = element('p', { className: 'service-text', attributes: { id: SAYS_ID } });
    const giveUp = button(
      t('Give up'),
      () => {
        const { questId } = this;
        this.close();
        if (questId !== undefined) onGiveUp(questId);
      },
      { className: 'fantasy-button fantasy-button--danger' },
    );
    this.cancel = button(t('Cancel'), () => this.close());
    this.root = element('section', {
      className: 'fantasy-panel fantasy-panel--opaque overlay-card overlay-card--menu give-up-card hidden',
      attributes: { role: 'dialog', 'aria-describedby': SAYS_ID },
      children: [
        this.title,
        element('div', { className: 'fantasy-scroll', children: [this.says, element('div', { className: 'menu-actions', children: [giveUp, this.cancel] })] }),
      ],
    });
  }

  get isOpen(): boolean {
    return this.questId !== undefined;
  }

  /** Opens the card for a quest held, in place of any it asked about before. `focus` gives Cancel the keyboard. */
  ask(held: ActiveQuest, focus: boolean): void {
    this.questId = held.questId;
    this.say(held);
    setHidden(this.root, false);
    if (focus) this.cancel.focus();
  }

  /** Says anew what giving the quest up loses, and closes once the log holds it no longer. */
  render(quests: QuestLog): void {
    if (this.questId === undefined) return;
    const held = quests.active.find(({ questId }) => questId === this.questId);
    if (held === undefined) this.close();
    else this.say(held);
  }

  close(): void {
    const { questId } = this;
    if (questId === undefined) return;
    this.questId = undefined;
    const focused = this.root.contains(document.activeElement);
    setHidden(this.root, true);
    this.onClose(questId, focused);
  }

  private say(held: ActiveQuest): void {
    const title = giveUpTitle(held);
    const name = questHeading(heldQuest(held), held.definition);
    const lost = held.progress.some((count) => count > 0) ? t('Your progress on "%@" will be lost.', name) : t('Give up "%@"?', name);
    const says = `${lost} ${this.againLine(held)}`;
    if (this.title.textContent !== title) {
      this.title.textContent = title;
      this.root.setAttribute('aria-label', title);
    }
    if (this.says.textContent !== says) this.says.textContent = says;
  }

  /** Who gives the quest again: its giver, or for a bounty its land's keeper, or the board while its land has none. */
  private againLine(held: ActiveQuest): string {
    if (held.definition === undefined) return t('You can take it again from %@.', this.carrierName(quest(held.questId).giver));
    const keeper = bountyKeeper(held.definition);
    if (keeper === undefined) return t('You can take it again at the bounty board until it runs out.');
    return t('You can take it again from %@ until it runs out.', this.carrierName(keeper));
  }
}

function giveUpTitle({ questId, definition }: ActiveQuest): string {
  if (definition !== undefined) return t('Give Up Bounty');
  return trialRole(questId) === undefined ? t('Give Up Quest') : t('Give Up Trial');
}
