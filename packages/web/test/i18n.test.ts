import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { REPO_ROOT } from './helpers/paths';
import { sourceFiles } from './helpers/sourceFiles';
import { describe, expect, it } from 'vitest';
import {
  CATALOG_LOCALES,
  RENDERED_KEYS,
  catalogCollisions,
  catalogTables,
  catalogViolations,
  coreCatalog,
  formatTemplate,
  mergeCatalogs,
  renderChatLine,
  resolveLocale,
  translate,
  webCatalog,
} from '@/i18n';
import { COMPASS_POINTS, parseChatInput } from '@/client';
import type { ChatLine, EmoteTarget } from '@/client';
import { EMOTES, QUEST_SHARE_OUTCOMES } from '@somnio/protocol';
import type { Emote, QuestShareOutcome } from '@somnio/protocol';
import type { BountyId, QuestOrBountyId } from '@somnio/core';

/**
 * The catalog discipline: `RENDERED_KEYS` is checked for en/de presence, placeholder parity, and
 * the no-Unicode-ellipsis rule — and nothing forces a newly rendered string *into* that allowlist,
 * so a key the author forgets to add would ship unguarded. The source scan at the bottom closes
 * that hole: it reads the UI sources and fails on any rendered key missing from `RENDERED_KEYS`.
 */

/** A British spelling of a word the game's English uses, which a player reads in American English, but not the name of the font Alegreya. */
const BRITISH_SPELLING =
  /\w*(?:colour|centre|metre|armour|neighbour|jewellery|(?<!Ale)grey|behaviour|honour|humour|favour|vigour|defence|offence|licence|travell|cancell|labell|channell|modell|sabre|whilst|amongst)\w*/gi;

/** A word used the British way, as in "turn round" or "afterwards". A round that somebody walks stays. */
const BRITISH_USE = /\b(?:after|back|down|for|to|up)wards\b|(?<!\b(?:a|her|his|its|my|the|their|your) )\bround\b/g;

/** Placeholders in a template, normalized so `%@` and `%1$@` compare as the same requirement. */
function placeholders(template: string): string[] {
  return [...template.matchAll(/%(\d+)\$@|%@/g)].map((match) => (match[1] === undefined ? '@' : `${match[1]}$@`));
}

/** Every committed file of texts in both languages. */
const TEXT_FILES = [
  'packages/core/data/catalog.json',
  'packages/core/data/dialog.json',
  'packages/web/src/i18n/catalog.json',
  'packages/web/src/i18n/stories.json',
  'packages/cli/src/catalog.json',
];

/** Every English text of a file, however deep its entries lie. */
function englishTexts(path: string): string[] {
  const texts: string[] = [];
  JSON.parse(readFileSync(resolve(REPO_ROOT, path), 'utf8'), (key, value: unknown) => {
    if (key === 'en' && typeof value === 'string') texts.push(value);
    return value;
  });
  return texts;
}

describe('catalog coverage', () => {
  it('satisfies every catalog rule for the rendered keys', () => {
    expect(catalogViolations(catalogTables, RENDERED_KEYS)).toEqual([]);
  });

  it.each(RENDERED_KEYS)('resolves %j in both locales', (key) => {
    for (const locale of CATALOG_LOCALES) {
      const value = catalogTables[locale][key];
      expect(value, `${key} is missing a ${locale} value`).toBeDefined();
      expect(value?.length ?? 0).toBeGreaterThan(0);
    }
  });

  /**
   * The two keys whose English value is *not* their own key, pinned by value: dropping the `en`
   * value for either of these would ship the literal key to every English player. Every other
   * rendered key is its own English text.
   */
  it.each([
    ['Copyright', '© Copyright 2026 Tobias Hagemann'],
    ['Thanks paragraph', undefined],
  ] as const)('carries a real English value for %j', (key, expected) => {
    const value = catalogTables.en[key];
    expect(value).toBeDefined();
    expect(value).not.toBe(key);
    if (expected !== undefined) expect(value).toBe(expected);
  });

  it.each(RENDERED_KEYS)('keeps placeholders in parity for %j', (key) => {
    const english = catalogTables.en[key] ?? key;
    const german = catalogTables.de[key] ?? key;
    // A German string that drops a placeholder renders the argument nowhere; one that adds a
    // placeholder renders a literal `%@` to the player.
    expect(placeholders(german).sort()).toEqual(placeholders(english).sort());
  });

  it.each(RENDERED_KEYS)('uses ASCII ellipsis in %j', (key) => {
    for (const locale of CATALOG_LOCALES) {
      expect(catalogTables[locale][key] ?? '').not.toContain('\u2026');
    }
  });

  /**
   * A catalog writes each soft hyphen as the escape, since a raw one is invisible in a diff or an
   * editor. A rewrite through `JSON.stringify` writes it raw, which this catches.
   */
  it.each(TEXT_FILES)('writes no raw soft hyphen in %s', (path) => {
    const lines = readFileSync(resolve(REPO_ROOT, path), 'utf8').split('\n');
    const raw = lines.flatMap((line, index) => (line.includes('\u00AD') ? [index + 1] : []));
    expect(raw, 'write each soft hyphen on these lines as the escape \\u00AD').toEqual([]);
  });

  it.each(TEXT_FILES)('writes the English of %s the American way', (path) => {
    const english = englishTexts(path);
    expect(english.length).toBeGreaterThan(0);
    expect(english.flatMap((text) => [BRITISH_SPELLING, BRITISH_USE].flatMap((british) => text.match(british) ?? []))).toEqual([]);
  });

  it('takes a British spelling for one and leaves its American twin alone', () => {
    const british = 'Colour, centre, Armour, neighbours, jewellery, greyed, travelled, channelling, Defence, Offence, Vigour, a sabre';
    expect(british.match(BRITISH_SPELLING)).toHaveLength(12);
    const american = 'Color, center, Armor, neighbors, jewelry, grayed, traveled, channeling, Defense, Offense, Vigor, a saber, ours, sentence';
    expect(american.match(BRITISH_SPELLING)).toBeNull();
  });

  it('takes a British use for one and leaves the American one and a round that is walked alone', () => {
    expect('Turn round. Pots round the oak, and afterwards the whole way round.'.match(BRITISH_USE)).toEqual(['round', 'round', 'afterwards', 'round']);
    expect('Turn around. Pots around the oak, and afterward he walks his round, two rounds in all.'.match(BRITISH_USE)).toBeNull();
  });

  it('has no key defined by more than one catalog', () => {
    // Merge order is Core, UI, App, browser with later winning. A collision means two catalogs
    // disagree about the same English key and the winner is decided by import order — which is
    // exactly the silent outcome this assertion exists to prevent.
    expect(catalogCollisions).toEqual([]);
  });

  it('carries real German rather than the English fallback', () => {
    // If the catalog silently stopped loading, every lookup would fall back to its English key and
    // this is the assertion that notices.
    expect(translate('de', 'The connection was lost.')).not.toBe('The connection was lost.');
    expect(translate('de', 'Leave Game')).toBe('Spiel verlassen');
  });

  it('falls back to the English key for an unknown lookup', () => {
    // Safe only because catalog keys *are* the English source strings.
    expect(translate('de', 'Not A Catalog Key')).toBe('Not A Catalog Key');
    expect(translate('de', 'constructor')).toBe('constructor');
  });
});

describe('the browser-owned catalog', () => {
  it('translates every one of its own keys into German', () => {
    for (const key of Object.keys(webCatalog.en)) {
      expect(webCatalog.de[key], `${key} has no German`).toBeDefined();
    }
  });

  it('covers the browser-only surfaces', () => {
    const keys = Object.keys(webCatalog.en);
    expect(keys).toContain('This browser cannot render 3D graphics.');
    expect(keys).toContain('Turn your phone sideways.');
    expect(keys).toContain('Loading the world...');
    expect(keys).toContain('Fullscreen');
    expect(keys).toContain('Your session expired. Please log in again.');
    expect(keys).toContain('Reconnecting...');
  });
});

describe('mergeCatalogs', () => {
  it('lets the later catalog win and reports the collision', () => {
    const first = { en: { Shared: 'Shared' }, de: { Shared: 'Erst' } };
    const second = { en: { Shared: 'Shared' }, de: { Shared: 'Zweit' } };

    const merged = mergeCatalogs([first, second]);

    expect(merged.tables.de.Shared).toBe('Zweit');
    expect(merged.collisions).toEqual(['Shared']);
  });
});

describe('formatTemplate', () => {
  it('substitutes bare placeholders in order', () => {
    expect(formatTemplate('%@ and %@', ['a', 'b'])).toBe('a and b');
  });

  it('honors positional placeholders', () => {
    expect(formatTemplate('%2$@ before %1$@', ['second', 'first'])).toBe('first before second');
  });

  it('does not re-scan a substituted argument as a placeholder', () => {
    // A player-supplied name containing `%@` would otherwise consume the next argument — a
    // format-string injection reachable from any chat message.
    expect(formatTemplate('%1$@ says, "%2$@"', ['%@', 'hi'])).toBe('%@ says, "hi"');
  });

  it('leaves a placeholder with no argument alone rather than rendering undefined', () => {
    expect(formatTemplate('%@ and %@', ['only'])).toBe('only and %@');
  });

  it('unescapes a literal percent', () => {
    expect(formatTemplate('100%% done', [])).toBe('100% done');
  });
});

describe('resolveLocale', () => {
  it.each([
    [['de'], 'de'],
    [['de-AT'], 'de'],
    [['DE-CH'], 'de'],
    [['en-GB', 'de'], 'en'],
    [['fr'], 'en'],
    [[], 'en'],
    // Three-letter codes that merely *begin* with a bundled one. `den` is Slavey and `eng` is a
    // valid ISO 639-2 alpha-3 for English that this app does not advertise; a prefix match would
    // claim both. The primary subtag is compared whole.
    [['den'], 'en'],
    [['enm'], 'en'],
    [['den', 'de'], 'de'],
  ])('maps %j to %s', (tags, expected) => {
    expect(resolveLocale(tags)).toBe(expected);
  });
});

/** A bounty set in Autumn Wood. */
const BOUNTY: BountyId = 'bounty:20000:AutumnWood:ghost:driveOff';

describe('renderChatLine', () => {
  const lines: ChatLine[] = [
    { kind: 'spokenByOwn', senderName: 'Ich', message: 'Hallo', speech: 'say' },
    { kind: 'spokenByPeer', senderName: 'Peer', message: 'Was?', speech: 'say' },
    { kind: 'spokenByNPC', senderName: 'Wirt', message: 'Halt!', speech: 'say' },
    { kind: 'spokenByOwn', senderName: 'Ich', message: 'psst', speech: 'whisper' },
    { kind: 'spokenByPeer', senderName: 'Peer', message: 'Hilfe!', speech: 'yell' },
    ...COMPASS_POINTS.map((direction): ChatLine => ({ kind: 'spokenByPeer', senderName: 'Peer', message: 'Da.', speech: 'say', direction })),
    { kind: 'spokenByPeer', senderName: 'Peer', message: 'Wo?', speech: 'say', direction: 'west' },
    { kind: 'spokenByPeer', senderName: 'Peer', message: 'Halt!', speech: 'say', direction: 'west' },
    { kind: 'spokenByPeer', senderName: 'Peer', message: 'psst', speech: 'whisper', direction: 'west' },
    { kind: 'spokenByPeer', senderName: 'Peer', message: 'Hilfe!', speech: 'yell', direction: 'west' },
    { kind: 'adminBroadcast', message: 'Wartung' },
    { kind: 'connectionLost' },
    { kind: 'serverUnreachable' },
    { kind: 'badCredentials' },
    { kind: 'alreadyLoggedIn' },
    { kind: 'throttled' },
    { kind: 'errorCode', code: 'client_only_tag' },
    { kind: 'unknownCommand', command: '/tanz', finger: false },
    { kind: 'unknownCommand', command: '/tanz', finger: true },
    { kind: 'emoteList', finger: false },
    { kind: 'emoteList', finger: true },
    ...EMOTES.flatMap((emoteId): ChatLine[] => [
      { kind: 'emotedByOwn', emoteId },
      { kind: 'emotedByOwn', emoteId, target: { name: 'Mira' } },
      { kind: 'emotedByPeer', name: 'Aurel', emoteId, targetIsYou: false },
      { kind: 'emotedByPeer', name: 'Aurel', emoteId, target: { name: 'Mira' }, targetIsYou: false },
      { kind: 'emotedByPeer', name: 'Aurel', emoteId, target: { name: 'Mira' }, targetIsYou: true },
    ]),
    { kind: 'joined', playerName: 'Peer' },
    { kind: 'left', playerName: 'Peer' },
    { kind: 'startupGreeting' },
    { kind: 'purseBalance', coins: 42 },
    { kind: 'coinsGained', coins: 4 },
    { kind: 'bought', baseId: 'dagger', tier: 1, coins: 60 },
    { kind: 'sold', baseId: 'sword', tier: 1, coins: 75 },
    { kind: 'boughtBack', baseId: 'fireworks', tier: 1, count: 5, coins: 62 },
    { kind: 'repaired', item: { baseId: 'cap', tier: 1 }, coins: 4 },
    { kind: 'repaired', coins: 9 },
    { kind: 'resetPaid', coins: 600 },
    { kind: 'shelfBought', coins: 500 },
    { kind: 'dropped', contents: { kind: 'coins', amount: 1 } },
    { kind: 'pickedUp', contents: { kind: 'coins', amount: 40 } },
    { kind: 'gearRefused', refusal: 'fight' },
    { kind: 'gearRefused', refusal: 'fallen' },
    { kind: 'openSkyOnly' },
    { kind: 'pickedUp', contents: { kind: 'item', baseId: 'cap', tier: 1, rarity: 'common' } },
    { kind: 'pickedUp', contents: { kind: 'trophy', monsterKind: 'skeleton-warrior' } },
    { kind: 'rewarded', contents: { kind: 'item', baseId: 'tunic', tier: 1, rarity: 'rare' } },
    { kind: 'bagFull' },
    { kind: 'becameRole', role: 'healer' },
    { kind: 'rankGained', talentId: 'follow-through', rank: 2 },
    { kind: 'levelReached', level: 10 },
    { kind: 'noExperience', monsterKind: 'wolf' },
    { kind: 'noExperience', monsterKind: 'ver' },
    { kind: 'placeFound', found: 1, total: 3 },
    { kind: 'questDone', questId: 'healer-trial', turnIn: 'Sana' },
    { kind: 'questDone', questId: 'word-for-memor-fighter', turnIn: 'Memor' },
    { kind: 'bountyDone' },
    { kind: 'bountyDone', turnIn: 'Memor' },
    { kind: 'questShared', reached: 0 },
    { kind: 'questShared', reached: 1 },
    { kind: 'questShared', reached: 2 },
    ...QUEST_SHARE_OUTCOMES.map((outcome): ChatLine => ({ kind: 'questShareAnswer', name: 'Bren', questId: 'restless-graves', outcome })),
    { kind: 'questShareAnswer', name: 'Bren', questId: BOUNTY, outcome: 'took' },
    { kind: 'questTakenFrom', questId: 'restless-graves', fromName: 'Bren' },
    { kind: 'bountiesRanOut', count: 1 },
    { kind: 'bountiesRanOut', count: 2 },
    { kind: 'fell' },
    { kind: 'raised', healerNames: ['Lumi'] },
    { kind: 'raised', healerNames: ['Lumi', 'Bren'] },
    { kind: 'raiseBroken', healerNames: ['Lumi'] },
    { kind: 'raiseBroken', healerNames: ['Lumi', 'Bren'] },
    { kind: 'raisedOther', targetName: 'Bren' },
    { kind: 'raiseBrokenOther', targetName: 'Bren' },
    { kind: 'wokeWeakened' },
    { kind: 'doorOpensAtNight' },
    { kind: 'credentialSaveFailed' },
    { kind: 'loggedOutOtherBrowsers', count: 0 },
    { kind: 'loggedOutOtherBrowsers', count: 1 },
    { kind: 'loggedOutOtherBrowsers', count: 2 },
    { kind: 'logOutOtherBrowsersFailed' },
    { kind: 'sessionExpired' },
    { kind: 'reconnecting' },
  ];

  it.each(lines)('renders %j in both locales without leaking a placeholder', (line) => {
    for (const locale of CATALOG_LOCALES) {
      const rendered = renderChatLine(line, catalogTables, locale);
      expect(rendered.length).toBeGreaterThan(0);
      expect(rendered).not.toContain('%@');
      expect(rendered).not.toContain('$@');
    }
  });

  it('counts coins and a stack in the lines about them, and names what a repair mended', () => {
    const said = (line: ChatLine) => CATALOG_LOCALES.map((locale) => renderChatLine(line, catalogTables, locale)).toSorted();
    expect(said({ kind: 'dropped', contents: { kind: 'coins', amount: 1 } })).toEqual(['1 Münze fallen gelassen.', '1 coin dropped.']);
    expect(said({ kind: 'pickedUp', contents: { kind: 'coins', amount: 40 } })).toEqual(['40 Münzen aufgehoben.', '40 coins picked up.']);
    expect(said({ kind: 'dropped', contents: { kind: 'coins', amount: 1355 } })).toEqual(['1,355 coins dropped.', '1.355 Münzen fallen gelassen.']);
    expect(said({ kind: 'shelfBought', coins: 10_000 })).toEqual(['Neues Fach für 10.000c gekauft.', 'New shelf bought for 10,000c.']);
    expect(said({ kind: 'bought', baseId: 'fireworks', tier: 1, count: 5, coins: 125 })).toEqual([
      'Feuerwerk ×5 für 125c gekauft.',
      'Fireworks ×5 bought for 125c.',
    ]);
    expect(said({ kind: 'repaired', coins: 9 })).toEqual(['Deine Ausrüstung wurde für 9c repariert.', 'Your gear is repaired for 9c.']);
  });

  /** Rendered as "Bad credentials.", it would tell a player with the right password that it is wrong. */
  it('tells a throttled player to wait, in both locales', () => {
    expect(renderChatLine({ kind: 'throttled' }, catalogTables, 'en')).toBe('Too many attempts. Wait a little before trying again.');
    expect(renderChatLine({ kind: 'throttled' }, catalogTables, 'de')).toBe('Zu viele Versuche. Bitte warte einen Moment und versuche es dann erneut.');
  });

  it('says how many other browsers were logged out, none, or that it failed', () => {
    expect(renderChatLine({ kind: 'loggedOutOtherBrowsers', count: 0 }, catalogTables, 'en')).toBe('Every other browser is logged out.');
    expect(renderChatLine({ kind: 'loggedOutOtherBrowsers', count: 1 }, catalogTables, 'en')).toBe('Logged out one other browser.');
    expect(renderChatLine({ kind: 'loggedOutOtherBrowsers', count: 3 }, catalogTables, 'en')).toBe('Logged out 3 other browsers.');
    expect(renderChatLine({ kind: 'loggedOutOtherBrowsers', count: 3 }, catalogTables, 'de')).toBe('3 andere Browser abgemeldet.');
    expect(renderChatLine({ kind: 'logOutOtherBrowsersFailed' }, catalogTables, 'en')).toBe('Could not log out other browsers. Try again.');
  });

  /** Two placeholders and two names looked up on the way: swapped or left unlocalized, each still renders something. */
  it('names the talent learned and its rank where it has more than one, the master who reset the talents, the role by its name, and the Healer who raised', () => {
    expect(renderChatLine({ kind: 'rankGained', talentId: 'strike', rank: 2 }, catalogTables, 'en')).toBe('You learned Strike, rank 2.');
    expect(renderChatLine({ kind: 'rankGained', talentId: 'strike', rank: 2 }, catalogTables, 'de')).toBe('Du hast Schlag gelernt, Rang 2.');
    expect(renderChatLine({ kind: 'rankGained', talentId: 'challenge', rank: 1 }, catalogTables, 'en')).toBe('You learned Challenge.');
    expect(renderChatLine({ kind: 'talentsReset', master: 'Pugnax', points: 9 }, catalogTables, 'en')).toBe('Pugnax gave you back 9 talent points.');
    expect(renderChatLine({ kind: 'talentsReset', master: 'Pugnax', points: 1 }, catalogTables, 'de')).toBe('Pugnax hat dir 1 Talentpunkt zurückgegeben.');
    expect(renderChatLine({ kind: 'becameRole', role: 'fighter' }, catalogTables, 'en')).toBe('You are now a Fighter.');
    expect(renderChatLine({ kind: 'raised', healerNames: ['Lumi'] }, catalogTables, 'en')).toBe('Lumi draws you back into the dream.');
    expect(renderChatLine({ kind: 'raiseBroken', healerNames: ['Lumi'] }, catalogTables, 'en')).toBe('Lumi loses hold of you.');
    expect(renderChatLine({ kind: 'raisedOther', targetName: 'Bren' }, catalogTables, 'en')).toBe('You draw Bren back into the dream.');
    expect(renderChatLine({ kind: 'raiseBrokenOther', targetName: 'Bren' }, catalogTables, 'en')).toBe('You lose hold of Bren.');
    expect(renderChatLine({ kind: 'raiseBrokenOther', targetName: 'Bren' }, catalogTables, 'de')).toBe('Du verlierst Bren.');
  });

  /** The item is named in the line's own locale, which a lookup through the active one would miss. */
  it('names the ware traded and the coins, the item or the trophy picked up, and the item a turn-in gave', () => {
    expect(renderChatLine({ kind: 'bought', baseId: 'dagger', tier: 1, coins: 60 }, catalogTables, 'en')).toBe('Dagger bought for 60c.');
    expect(renderChatLine({ kind: 'bought', baseId: 'dagger', tier: 1, coins: 60 }, catalogTables, 'de')).toBe('Dolch für 60c gekauft.');
    expect(renderChatLine({ kind: 'sold', baseId: 'sword', tier: 1, coins: 75 }, catalogTables, 'en')).toBe('Short Sword sold for 75c.');
    expect(renderChatLine({ kind: 'sold', baseId: 'lantern', tier: 1, coins: 1 }, catalogTables, 'en')).toBe('lantern sold for 1c.');
    const cap = { kind: 'item', baseId: 'cap', tier: 1, rarity: 'uncommon' } as const;
    const skull = { kind: 'trophy', monsterKind: 'skeleton-warrior' } as const;
    expect(renderChatLine({ kind: 'pickedUp', contents: cap }, catalogTables, 'en')).toBe('Courier Straw Hat picked up.');
    expect(renderChatLine({ kind: 'pickedUp', contents: cap }, catalogTables, 'de')).toBe('Botenstrohhut aufgehoben.');
    expect(renderChatLine({ kind: 'pickedUp', contents: skull }, catalogTables, 'en')).toBe('Cracked Skull picked up.');
    expect(renderChatLine({ kind: 'pickedUp', contents: skull }, catalogTables, 'de')).toBe('Gesprungener Schädel aufgehoben.');
    expect(renderChatLine({ kind: 'rewarded', contents: cap }, catalogTables, 'en')).toBe('Courier Straw Hat received.');
    expect(renderChatLine({ kind: 'rewarded', contents: cap }, catalogTables, 'de')).toBe('Botenstrohhut erhalten.');
    // Armor and jewelry are named after their design at the tier they rolled.
    const brim = { ...cap, tier: 3 } as const;
    expect(renderChatLine({ kind: 'bought', baseId: 'tunic', tier: 3, coins: 90 }, catalogTables, 'en')).toBe("Ferryman's Raincoat bought for 90c.");
    expect(renderChatLine({ kind: 'sold', baseId: 'tunic', tier: 3, coins: 45 }, catalogTables, 'de')).toBe('Fährmannsregenmantel für 45c verkauft.');
    expect(renderChatLine({ kind: 'pickedUp', contents: brim }, catalogTables, 'en')).toBe('Tarred Reed Brim picked up.');
    expect(renderChatLine({ kind: 'rewarded', contents: brim }, catalogTables, 'de')).toBe('Geteerte Schilfkrempe erhalten.');
    // A set piece is named after its line's design.
    const wimple = { ...brim, rarity: 'epic', line: 'healer' } as const;
    expect(renderChatLine({ kind: 'pickedUp', contents: wimple }, catalogTables, 'en')).toBe('Linen Wimple picked up.');
    expect(renderChatLine({ kind: 'sold', baseId: 'cap', tier: 3, line: 'healer', coins: 40 }, catalogTables, 'en')).toBe('Linen Wimple sold for 40c.');
    expect(renderChatLine({ kind: 'sold', baseId: 'cap', tier: 3, line: 'healer', coins: 40 }, catalogTables, 'de')).toBe('Leinenhaube für 40c verkauft.');
  });

  it('says how many dreamers a share reached, one of them by its own line, and how many bounties ran out', () => {
    const render = (line: ChatLine) => renderChatLine(line, catalogTables, 'en');
    expect(render({ kind: 'questShared', reached: 0 })).toBe('No dreamer is near enough to share with.');
    expect(render({ kind: 'questShared', reached: 1 })).toBe('You shared a quest with one dreamer near you.');
    expect(render({ kind: 'questShared', reached: 3 })).toBe('You shared a quest with 3 dreamers near you.');
    expect(render({ kind: 'bountiesRanOut', count: 1 })).toBe('Your bounty ran out as the board turned.');
    expect(render({ kind: 'bountiesRanOut', count: 2 })).toBe('Your 2 bounties ran out as the board turned.');
  });

  it('says how each dreamer a quest was shared with came out of it, the quest by its title, a bounty by its land', () => {
    const answer = (outcome: QuestShareOutcome, questId: QuestOrBountyId = 'restless-graves', locale: 'en' | 'de' = 'en') =>
      renderChatLine({ kind: 'questShareAnswer', name: 'Bren', questId, outcome }, catalogTables, locale);
    expect(QUEST_SHARE_OUTCOMES.map((outcome) => answer(outcome))).toEqual([
      'Bren took on Restless Graves.',
      "Bren didn't take Restless Graves.",
      "Bren's quest log is full.",
      'Bren already holds Restless Graves.',
      'Bren turned in Restless Graves before.',
      'Bren has already taken three bounties today.',
      "Bren can't take Restless Graves yet.",
    ]);
    expect(answer('took', BOUNTY)).toBe('Bren took on Bounty: Autumn Wood.');
    expect(answer('took', BOUNTY, 'de')).toBe('Bren hat Kopfgeld: Herbstwald angenommen.');
  });

  it('says which quest the player took on from whom, a bounty by its land', () => {
    const taken = (questId: QuestOrBountyId, locale: 'en' | 'de') =>
      renderChatLine({ kind: 'questTakenFrom', questId, fromName: 'Bren' }, catalogTables, locale);
    expect(taken('restless-graves', 'en')).toBe('You took on Restless Graves from Bren.');
    expect(taken(BOUNTY, 'de')).toBe('Du hast Kopfgeld: Herbstwald von Bren angenommen.');
  });

  it('says to return a quest done where it was given, and to turn one given elsewhere in where it goes', () => {
    expect(renderChatLine({ kind: 'questDone', questId: 'restless-graves', turnIn: 'Memor' }, catalogTables, 'en')).toBe(
      'Quest done: Restless Graves. Return to Memor.',
    );
    expect(renderChatLine({ kind: 'questDone', questId: 'word-for-memor-fighter', turnIn: 'Verna' }, catalogTables, 'en')).toBe(
      'Quest done: A Word for Verna. Turn it in to Verna.',
    );
  });

  it("says to turn a bounty done in to its land's keeper, or to return to the board while its land has none", () => {
    expect(renderChatLine({ kind: 'bountyDone', turnIn: 'Memor' }, catalogTables, 'en')).toBe('Bounty done. Turn it in to Memor.');
    expect(renderChatLine({ kind: 'bountyDone', turnIn: 'Memor' }, catalogTables, 'de')).toBe('Kopfgeld erfüllt. Gib es bei Memor ab.');
    expect(renderChatLine({ kind: 'bountyDone' }, catalogTables, 'en')).toBe('Bounty done. Return to the bounty board.');
  });

  it('names several Healers as the language lists them', () => {
    const three = ['Lumi', 'Bren', 'Kai'];
    expect(renderChatLine({ kind: 'raised', healerNames: three }, catalogTables, 'en')).toBe('Lumi, Bren, and Kai draw you back into the dream.');
    expect(renderChatLine({ kind: 'raised', healerNames: three }, catalogTables, 'de')).toBe('Lumi, Bren und Kai holen dich in den Traum zurück.');
    expect(renderChatLine({ kind: 'raiseBroken', healerNames: ['Lumi', 'Bren'] }, catalogTables, 'de')).toBe('Lumi und Bren verlieren dich.');
  });

  it('selects the verb from the trailing punctuation', () => {
    const asks = renderChatLine({ kind: 'spokenByPeer', senderName: 'Peer', message: 'Wo?', speech: 'say' }, catalogTables, 'de');
    const says = renderChatLine({ kind: 'spokenByPeer', senderName: 'Peer', message: 'Da.', speech: 'say' }, catalogTables, 'de');

    expect(asks).not.toBe(says);
  });

  it('substitutes the sender and message in the right order', () => {
    const rendered = renderChatLine({ kind: 'spokenByPeer', senderName: 'Alice', message: 'Bob', speech: 'say' }, catalogTables, 'en');

    // Both arguments are single words, so a swapped positional order would still read plausibly —
    // asserting on the exact string is the only way to catch it.
    expect(rendered).toBe('Alice says, "Bob"');
  });

  /** A whisper that asks and a yell that exclaims keep their own verb. */
  it.each<[ChatLine, string, string]>([
    [
      { kind: 'spokenByPeer', senderName: 'Alice', message: 'Bist du da?', speech: 'whisper' },
      'Alice whispers, "Bist du da?"',
      'Alice flüstert: „Bist du da?“',
    ],
    [{ kind: 'spokenByOwn', senderName: 'Alice', message: 'Hilfe!', speech: 'yell' }, 'Alice yells, "Hilfe!"', 'Alice schreit: „Hilfe!“'],
    [
      { kind: 'spokenByPeer', senderName: 'Alice', message: 'Hier drüben.', speech: 'say', direction: 'north-east' },
      'Alice says from the north-east, "Hier drüben."',
      'Alice sagt aus dem Nordosten: „Hier drüben.“',
    ],
    [
      { kind: 'unknownCommand', command: '/tanz', finger: false },
      '/tanz is not a command. Write /w to whisper or /y to yell. For emotes, write /emotes or hold E.',
      '/tanz ist kein Befehl. Schreib /w zum Flüstern oder /y zum Schreien. Für Gesten schreib /gesten oder halte E gedrückt.',
    ],
    [
      { kind: 'unknownCommand', command: '/tanz', finger: true },
      '/tanz is not a command. Write /w to whisper or /y to yell. For emotes, write /emotes.',
      '/tanz ist kein Befehl. Schreib /w zum Flüstern oder /y zum Schreien. Für Gesten schreib /gesten.',
    ],
    [
      { kind: 'emoteList', finger: false },
      'Emotes: /wave, /cheer, /bow, /salute, /point, /laugh, /cry, /dance, /kneel, /sit, /lie, /pushups, /situps, /stand. On your target: /swap, /push, /drag, /follow. Hold E to choose one.',
      'Gesten: /winken, /jubeln, /verbeugen, /salutieren, /zeigen, /lachen, /weinen, /tanzen, /knien, /sitzen, /liegen, /liegestütze, /situps, /aufstehen. Auf dein Ziel: /tauschen, /schubsen, /schleppen, /folgen. Halte E gedrückt, um eine zu wählen.',
    ],
    [
      { kind: 'emoteList', finger: true },
      'Emotes: /wave, /cheer, /bow, /salute, /point, /laugh, /cry, /dance, /kneel, /sit, /lie, /pushups, /situps, /stand. On your target: /swap, /push, /drag, /follow. Open ≡ › Emotes.',
      'Gesten: /winken, /jubeln, /verbeugen, /salutieren, /zeigen, /lachen, /weinen, /tanzen, /knien, /sitzen, /liegen, /liegestütze, /situps, /aufstehen. Auf dein Ziel: /tauschen, /schubsen, /schleppen, /folgen. Öffne ≡ › Gesten.',
    ],
  ])('renders %j in both locales', (line, english, german) => {
    expect(renderChatLine(line, catalogTables, 'en')).toBe(english);
    expect(renderChatLine(line, catalogTables, 'de')).toBe(german);
  });

  /**
   * The unknown-command line and the emote list name their commands by hand in both languages, so
   * each has to be one the chat takes. The unknown command the line echoes is left out.
   */
  const unknown = '/tanz';
  it.each<ChatLine>([
    { kind: 'unknownCommand', command: unknown, finger: false },
    { kind: 'unknownCommand', command: unknown, finger: true },
    { kind: 'emoteList', finger: false },
    { kind: 'emoteList', finger: true },
  ])('names only commands the chat takes in %j', (line) => {
    for (const locale of CATALOG_LOCALES) {
      // A command is a slash at the start of a word, up to a space or the comma or full stop after it.
      const named = [...renderChatLine(line, catalogTables, locale).matchAll(/(?<!\S)\/[^\s,.]+/g)]
        .map(([command]) => command)
        .filter((command) => command !== unknown);
      expect(named.length, locale).toBeGreaterThan(0);
      for (const command of named) expect(parseChatInput(command), `${locale} ${command}`).not.toEqual({ unknownCommand: command });
    }
  });
});

describe('an emote line', () => {
  /** Each emote's five forms in English and German: the player's own, aimed and not, another's, aimed and not, and another's aimed at the player. */
  it.each<[Emote, string[], string[]]>([
    [
      'wave',
      ['You wave.', 'You wave at Mira.', 'Aurel waves.', 'Aurel waves at Mira.', 'Aurel waves at you.'],
      ['Du winkst.', 'Du winkst Mira zu.', 'Aurel winkt.', 'Aurel winkt Mira zu.', 'Aurel winkt dir zu.'],
    ],
    [
      'cheer',
      ['You cheer.', 'You cheer for Mira.', 'Aurel cheers.', 'Aurel cheers for Mira.', 'Aurel cheers for you.'],
      ['Du jubelst.', 'Du jubelst Mira zu.', 'Aurel jubelt.', 'Aurel jubelt Mira zu.', 'Aurel jubelt dir zu.'],
    ],
    [
      'bow',
      ['You bow.', 'You bow to Mira.', 'Aurel bows.', 'Aurel bows to Mira.', 'Aurel bows to you.'],
      ['Du verbeugst dich.', 'Du verbeugst dich vor Mira.', 'Aurel verbeugt sich.', 'Aurel verbeugt sich vor Mira.', 'Aurel verbeugt sich vor dir.'],
    ],
    [
      'salute',
      ['You salute.', 'You salute Mira.', 'Aurel salutes.', 'Aurel salutes Mira.', 'Aurel salutes you.'],
      ['Du salutierst.', 'Du salutierst vor Mira.', 'Aurel salutiert.', 'Aurel salutiert vor Mira.', 'Aurel salutiert vor dir.'],
    ],
    [
      'point',
      ['You point.', 'You point at Mira.', 'Aurel points.', 'Aurel points at Mira.', 'Aurel points at you.'],
      ['Du zeigst nach vorn.', 'Du zeigst auf Mira.', 'Aurel zeigt nach vorn.', 'Aurel zeigt auf Mira.', 'Aurel zeigt auf dich.'],
    ],
    [
      'laugh',
      ['You laugh.', 'You laugh with Mira.', 'Aurel laughs.', 'Aurel laughs with Mira.', 'Aurel laughs with you.'],
      ['Du lachst.', 'Du lachst mit Mira.', 'Aurel lacht.', 'Aurel lacht mit Mira.', 'Aurel lacht mit dir.'],
    ],
    [
      'cry',
      ['You cry.', 'You cry in front of Mira.', 'Aurel cries.', 'Aurel cries in front of Mira.', 'Aurel cries in front of you.'],
      ['Du weinst.', 'Du weinst vor Mira.', 'Aurel weint.', 'Aurel weint vor Mira.', 'Aurel weint vor dir.'],
    ],
    [
      'dance',
      ['You dance.', 'You dance with Mira.', 'Aurel dances.', 'Aurel dances with Mira.', 'Aurel dances with you.'],
      ['Du tanzt.', 'Du tanzt mit Mira.', 'Aurel tanzt.', 'Aurel tanzt mit Mira.', 'Aurel tanzt mit dir.'],
    ],
    [
      'kneel',
      ['You kneel.', 'You kneel before Mira.', 'Aurel kneels.', 'Aurel kneels before Mira.', 'Aurel kneels before you.'],
      ['Du kniest nieder.', 'Du kniest vor Mira nieder.', 'Aurel kniet nieder.', 'Aurel kniet vor Mira nieder.', 'Aurel kniet vor dir nieder.'],
    ],
    [
      'sit',
      ['You sit down.', 'You sit down across from Mira.', 'Aurel sits down.', 'Aurel sits down across from Mira.', 'Aurel sits down across from you.'],
      ['Du setzt dich.', 'Du setzt dich Mira gegenüber.', 'Aurel setzt sich.', 'Aurel setzt sich Mira gegenüber.', 'Aurel setzt sich dir gegenüber.'],
    ],
    [
      'lie',
      ['You lie down.', 'You lie down across from Mira.', 'Aurel lies down.', 'Aurel lies down across from Mira.', 'Aurel lies down across from you.'],
      [
        'Du legst dich hin.',
        'Du legst dich Mira gegenüber hin.',
        'Aurel legt sich hin.',
        'Aurel legt sich Mira gegenüber hin.',
        'Aurel legt sich dir gegenüber hin.',
      ],
    ],
    [
      'pushups',
      [
        'You do push-ups.',
        'You do push-ups in front of Mira.',
        'Aurel does push-ups.',
        'Aurel does push-ups in front of Mira.',
        'Aurel does push-ups in front of you.',
      ],
      [
        'Du machst Liegestütze.',
        'Du machst Liegestütze vor Mira.',
        'Aurel macht Liegestütze.',
        'Aurel macht Liegestütze vor Mira.',
        'Aurel macht Liegestütze vor dir.',
      ],
    ],
    [
      'situps',
      [
        'You do sit-ups.',
        'You do sit-ups in front of Mira.',
        'Aurel does sit-ups.',
        'Aurel does sit-ups in front of Mira.',
        'Aurel does sit-ups in front of you.',
      ],
      ['Du machst Sit-ups.', 'Du machst Sit-ups vor Mira.', 'Aurel macht Sit-ups.', 'Aurel macht Sit-ups vor Mira.', 'Aurel macht Sit-ups vor dir.'],
    ],
  ])('says %s in each form and both languages', (emoteId, english, german) => {
    const lines: ChatLine[] = [
      { kind: 'emotedByOwn', emoteId },
      { kind: 'emotedByOwn', emoteId, target: { name: 'Mira' } },
      { kind: 'emotedByPeer', name: 'Aurel', emoteId, targetIsYou: false },
      { kind: 'emotedByPeer', name: 'Aurel', emoteId, target: { name: 'Mira' }, targetIsYou: false },
      { kind: 'emotedByPeer', name: 'Aurel', emoteId, target: { name: 'Mira' }, targetIsYou: true },
    ];
    expect(lines.map((line) => renderChatLine(line, catalogTables, 'en'))).toEqual(english);
    expect(lines.map((line) => renderChatLine(line, catalogTables, 'de'))).toEqual(german);
  });

  it('names a nightmare in its definite form, an elite by its trait, in German in the dative', () => {
    const at = (target: EmoteTarget, emoteId: Emote, locale: 'en' | 'de'): string =>
      renderChatLine({ kind: 'emotedByPeer', name: 'Aurel', emoteId, target, targetIsYou: false }, catalogTables, locale);

    expect(at({ nightmare: 'Ghost' }, 'wave', 'en')).toBe('Aurel waves at the Ghost.');
    expect(at({ nightmare: 'Ghost' }, 'wave', 'de')).toBe('Aurel winkt dem Gespenst zu.');
    expect(at({ nightmare: 'Ghost', trait: 'stony' }, 'cheer', 'en')).toBe('Aurel cheers for the Stony Ghost.');
    expect(at({ nightmare: 'Ghost', trait: 'stony' }, 'cheer', 'de')).toBe('Aurel jubelt dem Steinernen Gespenst zu.');
    expect(at({ nightmare: 'Necromancer' }, 'pushups', 'de')).toBe('Aurel macht Liegestütze vor dem Nekromanten.');
    expect(renderChatLine({ kind: 'emotedByOwn', emoteId: 'sit', target: { nightmare: 'Wolf', trait: 'shielded' } }, catalogTables, 'de')).toBe(
      'Du setzt dich dem Schildbewehrten Wolf gegenüber.',
    );
  });

  it('points at a nightmare in German in the accusative, an elite by its trait', () => {
    const own = (target: EmoteTarget, locale: 'en' | 'de'): string => renderChatLine({ kind: 'emotedByOwn', emoteId: 'point', target }, catalogTables, locale);
    const peer = (target: EmoteTarget, locale: 'en' | 'de'): string =>
      renderChatLine({ kind: 'emotedByPeer', name: 'Aurel', emoteId: 'point', target, targetIsYou: false }, catalogTables, locale);

    expect([own({ nightmare: 'Ghost' }, 'en'), own({ nightmare: 'Ghost' }, 'de')]).toEqual(['You point at the Ghost.', 'Du zeigst auf das Gespenst.']);
    expect([peer({ nightmare: 'Boar', trait: 'stony' }, 'en'), peer({ nightmare: 'Boar', trait: 'stony' }, 'de')]).toEqual([
      'Aurel points at the Stony Boar.',
      'Aurel zeigt auf den Steinernen Keiler.',
    ]);
    expect(own({ nightmare: 'Ghost', trait: 'shielded' }, 'de')).toBe('Du zeigst auf das Schildbewehrte Gespenst.');
  });

  it('says a line aimed at a nightmare this build does not know as one aimed at no one', () => {
    expect(
      renderChatLine({ kind: 'emotedByPeer', name: 'Aurel', emoteId: 'wave', target: { nightmare: 'Wyrm' }, targetIsYou: false }, catalogTables, 'en'),
    ).toBe('Aurel waves.');
    expect(renderChatLine({ kind: 'emotedByOwn', emoteId: 'lie', target: { nightmare: 'Wyrm' } }, catalogTables, 'de')).toBe('Du legst dich hin.');
  });
});

describe('the rendered-key allowlist', () => {
  /**
   * Comments are stripped first. Without that, a doc comment mentioning `t('...')` — which the
   * helpers here do, to explain why they take localized text rather than keys — is scanned as a
   * rendered key and the check fails on its own prose.
   */
  function withoutComments(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  }

  /**
   * Every first-argument string literal passed to `t(...)` or the chat renderer's `lookup(...)`, in the
   * whole tree under `src` rather than `src/ui` plus the chat renderer, because the complementary assertion
   * below — no allowlisted key that nothing renders — makes the narrow scan actively hazardous: a
   * string rendered from `src/client` or `src/scene` is invisible to the scan, so adding it to the
   * allowlist *fails* while leaving it out ships it unguarded, with no en/de, placeholder-parity, or
   * ellipsis check. The unguarded shape was the one that passed.
   */
  function renderedKeysInSources(): Map<string, string[]> {
    const found = new Map<string, string[]>();
    for (const path of sourceFiles(/\.ts$/)) {
      const source = withoutComments(readFileSync(path, 'utf8'));
      for (const match of source.matchAll(/\b(?:t|lookup)\(\s*(['"])((?:\\.|(?!\1).)*)\1/g)) {
        const key = (match[2] ?? '').replace(/\\(['"\\])/g, '$1');
        found.set(key, [...(found.get(key) ?? []), path]);
      }
    }
    return found;
  }

  it('finds keys to check, so a broken scan cannot pass vacuously', () => {
    expect(renderedKeysInSources().size).toBeGreaterThan(20);
  });

  it('lists every key the UI sources render', () => {
    const allowed = new Set(RENDERED_KEYS);
    const missing = [...renderedKeysInSources().keys()].filter((key) => !allowed.has(key)).sort();

    // This is the assertion an allowlist alone cannot make: a new user-facing string that never
    // reached the allowlist would otherwise ship with no en/de or placeholder guard at all.
    expect(missing, 'add these to RENDERED_KEYS in src/i18n/index.ts').toEqual([]);
  });

  it('has no allowlisted key that nothing renders', () => {
    // Chat lines are rendered through the switch in `chatLineText.ts`, so every entry has a real
    // call site. A leftover key means the allowlist is guarding something the player can no longer
    // see. The core catalog's keys are the exception: they are looked up through a label key from
    // `@somnio/core`, never a literal, and the core suite pins them to the labels its models name.
    //
    // One filter suffices: `renderedKeysInSources` covers `chatLineText.ts` along with the rest of
    // `src`, and its regex matches `lookup(...)` as well as `t(...)`, so a separate chat-key pass
    // would be a subset of this one.
    const rendered = new Set([...renderedKeysInSources().keys(), ...Object.keys(coreCatalog.en)]);
    const stale = RENDERED_KEYS.filter((key) => !rendered.has(key));

    expect(stale).toEqual([]);
  });
});
