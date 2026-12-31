import type { ClientToServerTag } from '@somnio/protocol';
import { SPEECH_PACE } from '@somnio/core';
import type { Budgets } from './attemptLimiter.ts';

/**
 * The gameplay budgets of one account: a burst of frames, then one more per refill interval. They
 * budget the frames that fan out to other players, and those the server answers with the account's
 * characters or its whole chest. Every `refillMs` is whole, so a full budget admits exactly its burst.
 *
 * - `move` covers a walker's 7.5 s stall (75 reports at 10 Hz) plus a path's waypoints, and bounds
 *   what crossing a sector boundary back and forth sends everyone who sees it. A slower walk can
 *   bunch for longer within the allowance; the reports past the budget are dropped, and the
 *   allowance judges the next one accepted.
 * - `speech` lets the shipped client's lines through bunched by up to 8 s. Every emote says a line,
 *   so it spends this budget too.
 * - `posture` paces standing up, taking a seat, handling a thing, and swapping with, pushing, or
 *   dragging another dreamer, which say no line, so they never spend what the speech budget holds
 *   for the client's own pace. It holds more than the moves' cooldowns let through.
 * - `turn` paces a sitter's body turning on the spot. It is a budget of its own, so looking round
 *   never holds back the `stand` that walks off. The client asks a turn each time the look passes a
 *   quarter, so a look swept round once a second asks four a second. The refill holds that, and the
 *   burst holds two quick sweeps. Each turn taken shows everyone who sees the sitter a `posture`. A
 *   sitter's look itself rides `move`.
 * - `items` is one budget over every frame that can change what others see the dreamer hold or
 *   what lies on the ground, sheathing and drawing included. It also covers a change of path, which
 *   puts away what the new path may not wear, a talent spent or the talents reset, a repair, and a
 *   firework lit, which everyone near sees. A change of path, a change of talents, and a repair can
 *   each change the dreamer's maxima, and so the condition others see. Interleaving them buys
 *   nothing.
 * - `transfer` paces doors, and leaving the world for the character card, since coming back in from
 *   there shows everyone near the arrival as a door does. A leave asked again on the card, and a
 *   character created or deleted there, spend it too, since the list each is answered with works out
 *   anew where every character would join. All but a door wait past it rather than being dropped
 *   (`ConnectionActor.admitInTurn`).
 * - `share` paces the quest offers a dreamer puts before everyone near them: four shares, then one
 *   every 5 s. It is a budget of its own, so sharing never spends what the speech budget holds for
 *   the client's own pace.
 * - `chest` paces the chest's requests. Each is answered with the whole chest, some hundred times as
 *   long as the request. The burst holds a full bag put in as fast as the presses come.
 */
export const FRAME_LIMITS = {
  move: { burst: 100, refillMs: 33 },
  speech: { burst: SPEECH_PACE.burst + 8 * SPEECH_PACE.perSecond, refillMs: 1000 / SPEECH_PACE.perSecond },
  posture: { burst: 8, refillMs: 1000 },
  turn: { burst: 8, refillMs: 250 },
  transfer: { burst: 8, refillMs: 1000 },
  items: { burst: 20, refillMs: 200 },
  share: { burst: 4, refillMs: 5000 },
  chest: { burst: 40, refillMs: 100 },
} as const;

export type FrameKind = keyof typeof FRAME_LIMITS;

export const FRAME_BUDGETS: Budgets<FrameKind> = { limits: FRAME_LIMITS, keyField: 'account_id', throttleMessage: 'gameplay frame throttled' };

/**
 * The budget each client frame spends in the world, so a new tag has to say whether it fans out, or is
 * answered at many times its length.
 * `leaveGame` spends its own in `ConnectionActor.admitInTurn`, as `createCharacter` and
 * `deleteCharacter` do on the character card. A tag mapped to `undefined` spends none here. Either it answers only its sender, or it is refused once
 * the player is in the world, or something else already paces what it shows others: the global
 * cooldown paces `useAbility`, an NPC's reading time and its skip floor `interact`, the swing and touch timers
 * `engage`'s blows, having to fall first `wake`, and a quest turned in only once the gift a trial's
 * `turnInQuest` hands. The space's step paces the attacking stance that `engage` and `target` show.
 * It tells viewers of a change at most once per 250 ms a dreamer, whatever the client sends. A pose
 * taken clears the stance at once, in the pose's own `posture`. A budget on either frame would drop
 * an honest player's slot-1 toggle silently, since nothing tells the client its toggle was dropped.
 * The budgeted `shareQuest` paces `answerQuestOffer`, since each answer settles one offer a share
 * made. The follow cooldown paces a `follow` that starts. One that stops
 * tells the leader only of a follow a start recorded, so it needs no budget of its own, and none
 * ever drops the stop a leader is owed. A `posture` that `engage`, `interact`, or `useAbility` sends by
 * standing the dreamer up or drawing their hands is paced by the budgeted frame that posed them or
 * sheathed their hands.
 */
export const FRAME_KINDS: Record<ClientToServerTag, FrameKind | undefined> = {
  login: undefined,
  register: undefined,
  createCharacter: undefined,
  selectCharacter: undefined,
  deleteCharacter: undefined,
  move: 'move',
  clientSay: 'speech',
  emote: 'speech',
  stand: 'posture',
  sheathe: 'items',
  takeSeat: 'posture',
  turn: 'turn',
  swap: 'posture',
  push: 'posture',
  drag: 'posture',
  follow: undefined,
  equip: 'items',
  unequip: 'items',
  moveItem: 'items',
  dropItem: 'items',
  dropCoins: 'items',
  pickUp: 'items',
  useItem: 'items',
  interact: undefined,
  handle: 'posture',
  target: undefined,
  engage: undefined,
  useAbility: undefined,
  useDoor: 'transfer',
  acceptQuest: undefined,
  turnInQuest: undefined,
  abandonQuest: undefined,
  shareQuest: 'share',
  answerQuestOffer: undefined,
  spendTalent: 'items',
  resetTalents: 'items',
  chooseSpec: 'items',
  setBar: undefined,
  askGoods: undefined,
  buy: undefined,
  sell: undefined,
  buyBack: undefined,
  buyWare: undefined,
  repair: 'items',
  openChest: 'chest',
  putInChest: 'chest',
  takeFromChest: 'chest',
  buyShelf: 'chest',
  wake: undefined,
  leaveGame: 'transfer',
  redeemSession: undefined,
  revokeSession: undefined,
  revokeOtherSessions: undefined,
};
