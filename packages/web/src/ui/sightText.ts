import { boardTurnsAt, conColorOf } from '@somnio/core';
import type { PlacedSight, QuestLog } from '@somnio/core';
import type { LandLevels } from '@somnio/protocol';
import { t } from '@/i18n';
import type { Tip } from './hudTooltip';
import { placeName } from './placeNames';
import { takenToday, timeLeft } from './questText';

/**
 * A sight's tip: what it is, what it says, and for a signpost a line for each arm, with `way` its
 * direction on the screen, the land, and the levels at home there, in the color the highest reads in
 * against the player's own. A land with no nightmares has no levels.
 */
export function sightTip({ sight, arms }: PlacedSight, way: (facing: number) => number, levels: ReadonlyMap<string, LandLevels>, ownLevel: number): Tip {
  const lines = arms.map(({ land, facing }) => {
    const { lowest, highest } = levels.get(land) ?? {};
    if (lowest === undefined || highest === undefined) return { way: way(facing), text: placeName(land) };
    const said = lowest === highest ? t('Level %@', String(lowest)) : t('Level %1$@ to %2$@', String(lowest), String(highest));
    return { way: way(facing), text: placeName(land), level: said, con: conColorOf(highest, ownLevel) };
  });
  return { title: t(sight.title), lines: [...(sight.line === undefined ? [] : [t(sight.line)]), ...lines] };
}

/** The bounty board's tip: how many bounties of the day the player has taken and how long until new ones come, in the words of its window. */
export function boardTip(quests: QuestLog, nowMs: number): Tip {
  const day = quests.bounties[0]?.day;
  if (day === undefined) return { title: t('Bounty board'), lines: [t('No bounties today.')] };
  return { title: t('Bounty board'), lines: [takenToday(quests), t('New bounties in %@', timeLeft(boardTurnsAt(day), nowMs))] };
}
