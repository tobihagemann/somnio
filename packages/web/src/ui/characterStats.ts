import {
  COMBAT,
  NO_STATS,
  PEOPLE_TRAITS,
  balancePerSecond,
  balanceRecoveryShare,
  countingEquipment,
  countingSetBonuses,
  countingSetTier,
  countingStats,
  damagePerSecond,
  dreamerCritChance,
  healthPerSecond,
  levelStats,
  maxPools,
  mendAmount,
  monsterKind,
  peopleLabelKey,
  peopleStats,
  spiritPerSecond,
  statsOf,
  strikeChance,
  swingFor,
  wardShare,
  wholeAmount,
} from '@somnio/core';
import type { CritKind, Inventory, People, StatId } from '@somnio/core';
import type { ProgressionMessage } from '@somnio/protocol';
import { decimal, itemName, t } from '@/i18n';
import { setLines, statLine, toTenth } from './itemText';
import { peopleTraitSays } from './talentText';

/** One line of the Stats tab: what it measures, its whole total, and where that comes from. */
interface StatRow {
  /** Names the line from one showing to the next, so a total that changed can be marked. */
  key: string;
  label: string;
  value: string;
  note?: string;
  /** A note that says what the line does, too long to stand beside it, so it wraps under it. */
  long?: true;
  /** A line not in effect, dimmed: a step of a set not reached. */
  off?: true;
}

export interface StatGroup {
  title: string;
  rows: StatRow[];
}

/** The nightmare the Defense lines measure strikes against, the one Edaria's lands start with. */
const MEASURED_NIGHTMARE = monsterKind('ghost');

function percent(share: number): string {
  return t('%@%%', String(Math.round(share * 100)));
}

/**
 * The dreamer's whole totals as the rules read them, from their level, people, talents, and what they wear that counts at their level (`countingStats`):
 * the pools, the swing, how often a nightmare's strike lands, recovery, a Healer's mend or a Mystic's
 * ward, their people's trait, and the set of their role that counts as a set piece's tip shows it
 * (`setLines`). A people this build does not know leans nowhere and shows no trait.
 */
export function statGroups(inventory: Inventory, { level, role, spec, talents }: ProgressionMessage, people: People | undefined): StatGroup[] {
  const stats = countingStats(inventory.equipped, { role, level, talents, people });
  const equipped = countingEquipment(inventory.equipped, level);
  const fromLevel = levelStats(level);
  const fromPeople = peopleStats(people);
  const fromTalents = statsOf({}, { role, talents });
  const fromGear = statsOf(equipped, { talents: [] });
  const pools = maxPools(stats);
  const sources = (stat: StatId): string | undefined => {
    const parts = [
      ...(fromLevel[stat] === 0 ? [] : [t('+%@ level', String(fromLevel[stat]))]),
      ...(people === undefined || fromPeople[stat] === 0 ? [] : [t('+%1$@ %2$@', String(fromPeople[stat]), t(peopleLabelKey(people)))]),
      ...(fromTalents[stat] === 0 ? [] : [t('+%@ talents', String(fromTalents[stat]))]),
      ...(fromGear[stat] === 0 ? [] : [t('+%@ gear', String(fromGear[stat]))]),
    ];
    return parts.length === 0 ? undefined : parts.join(' · ');
  };
  const added = (stat: StatId): string | undefined => (stats[stat] === 0 ? undefined : statLine(stat, stats[stat]));
  /** A chance of a critical strike, `heal`'s with Welling Light beside it: the base, then what the talents and the gear add, no more than the cap between them. */
  const critRow = (key: string, label: string, kind: CritKind): StatRow => {
    const ofTalents = fromTalents.critChance + (kind === 'heal' ? fromTalents.mendCritChance : 0);
    const capped = ofTalents + fromGear.critChance > COMBAT.crit.gearCap * 100;
    const note = [
      t('%@%% base', String(COMBAT.crit.chance * 100)),
      ...(ofTalents === 0 ? [] : [t('+%@%% talents', String(ofTalents))]),
      ...(fromGear.critChance === 0 ? [] : [t('+%@%% gear', String(fromGear.critChance))]),
      ...(capped ? [t('at most +%@%% from both', String(COMBAT.crit.gearCap * 100))] : []),
    ];
    return row(key, label, percent(dreamerCritChance(stats, kind)), note.join(' · '));
  };
  const { mainHand } = equipped;
  const swing = swingFor(mainHand, stats);
  const groups: StatGroup[] = [
    {
      title: t('Pools'),
      rows: [
        row('health', t('Health'), String(pools.healthMax), sources('healthMax')),
        row('spirit', t('Spirit'), String(pools.spiritMax), sources('spiritMax')),
        row('balance', t('Balance'), String(pools.balanceMax), sources('balanceMax')),
      ],
    },
    {
      title: t('Offense'),
      rows:
        swing === undefined
          ? []
          : [
              row(
                'perSecond',
                t('Damage a second'),
                toTenth(damagePerSecond(swing)),
                [
                  t(
                    '%1$@: %2$@',
                    mainHand === undefined ? t('Bare hands') : itemName(mainHand.baseId, mainHand.tier, mainHand.line, t),
                    toTenth(damagePerSecond(swingFor(mainHand, NO_STATS)!)),
                  ),
                  sources('damage'),
                  added('swingSpeed'),
                ]
                  .filter((part) => part !== undefined)
                  .join(' · '),
              ),
              row('damage', t('Damage a swing'), String(wholeAmount(swing.damage))),
              row('interval', t('Time between swings'), t('%@ s', decimal(swing.seconds))),
              row('cost', t('Balance a swing'), String(swing.balanceCost)),
              row('hit', t('Your swings land'), percent(COMBAT.hitChance)),
              critRow('crit', t('Critical strikes'), 'harm'),
            ],
    },
    {
      title: t('Defense'),
      rows: [
        row('guard', t('Guard'), String(stats.guard), sources('guard')),
        row(
          'struck',
          t('%@ strikes land', t(MEASURED_NIGHTMARE.name)),
          percent(strikeChance(MEASURED_NIGHTMARE, stats, [], true)),
          t('%1$@ − %2$@ Guard', percent(MEASURED_NIGHTMARE.hitChance), percent(COMBAT.hitChancePerGuard * stats.guard)),
        ),
        {
          ...row(
            'struckBehind',
            t('...from behind'),
            percent(strikeChance(MEASURED_NIGHTMARE, stats, [], false)),
            t('Guard counts only against strikes from the front'),
          ),
          long: true,
        },
        row('struckStumbling', t('...while stumbling'), percent(strikeChance(MEASURED_NIGHTMARE, stats, ['stumbling'], true))),
      ],
    },
    {
      title: t('Recovery'),
      rows: [
        row('healthRecovery', t('Health a second in a fight'), decimal(healthPerSecond(people, true, false))),
        row('healthRest', t('...outside a fight'), decimal(healthPerSecond(people, false, false))),
        row('balanceRecovery', t('Balance a second'), decimal(balancePerSecond(role, talents)), balanceRecoveryNote(talents)),
        row('spiritRecovery', t('Spirit a second in a fight'), decimal(spiritPerSecond(stats, true)), added('spiritRecovery')),
        row('spiritRest', t('...outside a fight'), decimal(spiritPerSecond(stats, false))),
      ],
    },
  ];
  if (role === 'healer') {
    groups.push({
      title: t('Mending'),
      rows: [row('mend', t('Health a mend'), String(mendAmount(stats)), sources('mendDepth')), critRow('mendCrit', t('Critical mends'), 'heal')],
    });
  }
  if (role === 'mystic') {
    const ward = percent(wardShare(stats, countingSetBonuses(inventory.equipped, { role, spec, level })));
    groups.push({ title: t('Warding'), rows: [row('ward', t('Ward strength'), ward, added('wardStrength'))] });
  }
  if (people !== undefined)
    groups.push({ title: t(peopleLabelKey(people)), rows: [{ ...row('trait', t(PEOPLE_TRAITS[people].traitKey), '', peopleTraitSays(people)), long: true }] });
  const setTier = countingSetTier(inventory.equipped, { role, level });
  if (role !== undefined && setTier !== undefined) {
    const [title, ...lines] = setLines(role, setTier, { role, spec, level, equipped: inventory.equipped });
    groups.push({
      title: title!.text,
      rows: lines.map(({ text, on }, index) => ({ ...row(`set${index}`, text, ''), ...(on ? {} : { off: true as const }) })),
    });
  }
  return groups;
}

function row(key: string, label: string, value: string, note?: string): StatRow {
  return { key, label, value, ...(note === undefined || note === '' ? {} : { note }) };
}

/** What the dreamer's rank of Balance Recovery adds to their Balance's recovery, the one thing that raises it. */
function balanceRecoveryNote(talents: ProgressionMessage['talents']): string | undefined {
  const share = balanceRecoveryShare(talents);
  return share === 0 ? undefined : t('+%@%% Balance Recovery', String(share));
}
