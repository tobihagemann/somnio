import { heldQuest, mayShare, questComplete, turnInExperience } from '@somnio/core';
import type { ActiveQuest, QuestLog, QuestOrBountyId } from '@somnio/core';
import type { Role } from '@somnio/protocol';
import { t } from '@/i18n';
import { element, setHidden, smallButton } from './dom';
import { cardLines, countdown, questAsks, questCard, questLogCount, questTitle, returnLine, rewardRow, runsOutAt, tickCountdowns } from './questText';
import type { Countdown } from './questText';

/**
 * The Quest log window's contents: how many quests the player holds against the log's room, and each
 * as a card (`questCard`) with how far it has come, where to turn in one that is done, how long a
 * bounty has left, and what it pays. Each has a Give up, which asks first (`GiveUpCard`), and each but
 * a trial a way to share it. Opened from the menu, the sheet, the tracker's "+N more" and its heading left alone, and L, like
 * the other windows.
 */
export class QuestLogList {
  readonly nodes: readonly HTMLElement[];
  /** How full the log is, "4/10". */
  private readonly count: HTMLElement;
  private readonly list: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly onShare: (questId: QuestOrBountyId) => void;
  private readonly onGiveUp: (held: ActiveQuest) => void;
  /** Names the carrier, by its id, that a done quest is turned in at. */
  private readonly carrierName: (carrierId: string) => string;
  private readonly onFocusGone: () => void;
  private countdowns: Countdown[] = [];
  private shown: string | undefined;

  /** `onFocusGone` takes the keyboard on where the quest whose button held it has left the log. */
  constructor(
    onShare: (questId: QuestOrBountyId) => void,
    onGiveUp: (held: ActiveQuest) => void,
    carrierName: (carrierId: string) => string,
    onFocusGone: () => void,
  ) {
    this.onShare = onShare;
    this.onGiveUp = onGiveUp;
    this.carrierName = carrierName;
    this.onFocusGone = onFocusGone;
    this.count = element('span', { className: 'hud-quests__count' });
    const head = element('p', { className: 'hud-quests__head', children: [element('span', { text: t('Your quests') }), this.count] });
    this.list = element('div', { className: 'hud-list hud-list--quests fantasy-scroll', attributes: { role: 'list' } });
    this.empty = element('p', {
      className: 'form-note hud-quests__empty',
      text: t('You hold no quests. A gold ! marks who offers one, and a blue ! who has a bounty for you.'),
    });
    this.nodes = [head, this.empty, this.list];
  }

  /**
   * `level` is the player's, which a bounty's experience is read against, `role` the player's, which
   * a set piece it pays is of, and `wallMs` the time now in epoch milliseconds.
   */
  render(quests: QuestLog, level: number, role: Role | undefined, wallMs: number): void {
    // A button replaced between press and release is never pressed, and the shell renders on every
    // `energy` frame, so the log is rebuilt only when what it says has changed.
    const entries = quests.active.map((held) => ({
      held,
      returnTo: questComplete(held) ? returnLine(held, this.carrierName) : undefined,
    }));
    const shown = JSON.stringify([level, role, entries]);
    if (shown === this.shown) return;
    this.shown = shown;
    this.count.textContent = questLogCount(entries.length);
    setHidden(this.empty, entries.length > 0);
    this.countdowns = [];
    const { activeElement } = document;
    const focused = activeElement !== null && this.list.contains(activeElement) ? activeElement.getAttribute('aria-label') : null;
    this.list.replaceChildren(
      ...entries.map(({ held, returnTo }) => {
        const said = heldQuest(held);
        const title = questTitle(said, held.definition);
        const actions: HTMLElement[] = [];
        if (mayShare(held.questId)) {
          const share = smallButton(t('Share'), () => this.onShare(held.questId));
          share.setAttribute('aria-label', t('Share %@ with dreamers near you', title));
          actions.push(share);
        }
        const giveUp = smallButton(t('Give up'), () => this.onGiveUp(held), 'danger');
        giveUp.setAttribute('aria-haspopup', 'dialog');
        // A bounty's title names only its land, so its Give up also says what it asks, as the board's buttons do.
        giveUp.setAttribute('aria-label', held.definition === undefined ? t('Give up %@', title) : t('Give up %1$@. %2$@', title, questAsks(said)));
        actions.push(giveUp);
        const turnsAtMs = runsOutAt(held);
        const runsOut = turnsAtMs === undefined ? undefined : countdown('quest-card__expires', turnsAtMs, (left) => t('Runs out in %@', left));
        if (runsOut !== undefined) this.countdowns.push(runsOut);
        const entry = questCard(
          held.questId,
          said,
          held.definition,
          [
            ...cardLines(said, held, held.definition),
            ...(returnTo === undefined ? [] : [element('p', { className: 'quest-card__return', text: returnTo })]),
            ...(runsOut === undefined ? [] : [runsOut.node]),
            ...rewardRow(said.reward, turnInExperience(held.definition ?? held.questId, level), role),
            element('div', { className: 'quest-card__actions', children: actions }),
          ],
          returnTo !== undefined,
        );
        entry.setAttribute('role', 'listitem');
        return entry;
      }),
    );
    if (focused !== null) this.focusButton((action) => action.getAttribute('aria-label') === focused);
    this.tick(wallMs);
  }

  /** Gives the keyboard to a quest's Give up. */
  focusGiveUp(questId: QuestOrBountyId): void {
    this.focusButton((action) => action.matches(`[data-quest="${questId}"] .fantasy-button--danger`));
  }

  private focusButton(wanted: (action: HTMLButtonElement) => boolean): void {
    const action = [...this.list.querySelectorAll('button')].find(wanted);
    if (action === undefined) this.onFocusGone();
    else action.focus();
  }

  /** How long each bounty held has left, which moves with time rather than with a frame from the server. */
  tick(wallMs: number): void {
    tickCountdowns(this.countdowns, wallMs);
  }
}
