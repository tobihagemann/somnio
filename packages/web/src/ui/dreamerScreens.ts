import { PROTOCOL_BYTE_CAPS, SOMNIO_PROTOCOL_CONSTANTS, utf8ByteLength } from '@somnio/protocol';
import type { CharacterSummaryMessage } from '@somnio/protocol';
import { PEOPLES, PEOPLE_TRAITS, isPeople, peopleLabelKey, smoothstep } from '@somnio/core';
import type { People } from '@somnio/core';
import { t } from '@/i18n';
import type { PortraitSlot } from '@/scene/portraits';
import type { StageBody } from '@/splash/dreamerStage';
import { TURN_PER_PX } from './characterWindow';
import { hideFist, showFist } from './cursors';
import { button, element, prefersReducedMotion, replaceChildren, setHidden, smallButton } from './dom';
import { statLine } from './itemText';
import { LoadingNote } from './loadingCover';
import { peopleTraitSays, roleName } from './talentText';
import { portraitSlot } from './unitFrames';

/** The portrait slots a screen's portraits are drawn in, one to a dreamer or a people. They are the HUD's, which is hidden until the player is in the world. */
const SCREEN_SLOTS = ['own', 'target', 'targetOfTarget', 'carrier'] as const satisfies readonly PortraitSlot[];

/** How long a dreamer let go of takes to face the player again. */
const TURN_BACK_MS = 500;

/** A people the client does not know shows as sent rather than not at all. */
function peopleName(people: string): string {
  return isPeople(people) ? t(peopleLabelKey(people)) : people;
}

function calling({ role }: CharacterSummaryMessage): string {
  return role === undefined ? t('No role yet') : roleName(role);
}

/** A screen over the stage: the panel at its right, what stands beside it, and the buttons under both. */
function screen(title: string, beside: readonly HTMLElement[], panel: readonly Node[], under: readonly HTMLElement[], modifier: string): HTMLElement {
  return element('div', {
    className: `dreamer-screen dreamer-screen--${modifier}`,
    attributes: { role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    children: [
      ...beside,
      element('div', { className: 'fantasy-panel dreamer-panel', children: [element('h1', { className: 'overlay-title', text: title }), ...panel] }),
      ...under,
    ],
  });
}

/** A corner at a screen's foot, the left one unless `modifier` says otherwise. */
function cornerOf(control: HTMLElement, modifier = ''): HTMLElement {
  return element('div', { className: `dreamer-screen__corner ${modifier}`.trim(), children: [control] });
}

/** A portrait on a screen as it is to be drawn: whose it is, where, and the part of the panel that cuts it. */
export interface ScreenPortrait {
  slot: PortraitSlot;
  body: StageBody;
  place: HTMLElement;
  within: HTMLElement;
}

/** What the stage and the portraits need of either screen. */
export interface StageScreen {
  /** What the panel and the buttons leave free, where a drag turns whoever stands there. */
  readonly room: HTMLElement;
  readonly panel: HTMLElement;
  readonly chosenBody: StageBody | undefined;
  readonly portraits: readonly ScreenPortrait[];
  turnDegrees(nowMs: number): number;
}

/**
 * The part of a screen the body on the stage stands in. A drag there turns the body for as long as it
 * holds it, and it faces the player again once let go.
 */
class TurningRoom {
  readonly root: HTMLElement;
  /** How far a drag has turned the body, in radians, and when it let go of it. */
  private turn: { radians: number; letGoAtMs: number | undefined } = { radians: 0, letGoAtMs: undefined };
  private turning: { pointerId: number; x: number; radians: number } | undefined;
  private readonly now: () => number;
  private readonly turnBackMs = prefersReducedMotion() ? 0 : TURN_BACK_MS;

  constructor(label: string, now: () => number) {
    this.now = now;
    this.root = element('div', { className: 'dreamer-screen__room cursor-open', attributes: { role: 'img', 'aria-label': label } });
    this.root.addEventListener('pointerdown', (event) => this.startTurn(event));
    this.root.addEventListener('pointermove', (event) => {
      if (this.turning?.pointerId === event.pointerId) this.turn.radians = this.turning.radians + (event.clientX - this.turning.x) * TURN_PER_PX;
    });
    // The browser takes the capture back however the press ends.
    this.root.addEventListener('lostpointercapture', (event) => {
      if (this.turning?.pointerId !== event.pointerId) return;
      this.turning = undefined;
      // The shorter way round, however often the drag took the body about.
      this.turn = { radians: Math.atan2(Math.sin(this.turn.radians), Math.cos(this.turn.radians)), letGoAtMs: this.now() };
      hideFist();
    });
  }

  /** How far the body is turned from facing the player: by the drag that holds it, and less and less once it has let go. */
  turnDegrees(nowMs: number): number {
    return (this.turnedBy(nowMs) * 180) / Math.PI;
  }

  /** Another body stands there now, facing the player. */
  face(): void {
    this.turn = { radians: 0, letGoAtMs: undefined };
  }

  private turnedBy(nowMs: number): number {
    const { radians, letGoAtMs } = this.turn;
    if (letGoAtMs === undefined) return radians;
    return nowMs >= letGoAtMs + this.turnBackMs ? 0 : radians * (1 - smoothstep(letGoAtMs, letGoAtMs + this.turnBackMs, nowMs));
  }

  private startTurn(event: PointerEvent): void {
    if (event.button !== 0 || this.turning !== undefined) return;
    this.root.setPointerCapture(event.pointerId);
    const radians = this.turnedBy(this.now());
    this.turn = { radians, letGoAtMs: undefined };
    this.turning = { pointerId: event.pointerId, x: event.clientX, radians };
    showFist(event.pointerType);
  }
}

/** A name standing large over the body on the stage, with a line under it. */
function nameOver(): { root: HTMLElement; name: HTMLElement; line: HTMLElement } {
  const name = element('strong');
  const line = element('span');
  return { root: element('p', { className: 'dreamer-who', children: [name, line] }), name, line };
}

export interface DreamersScreenCallbacks {
  /** Another dreamer stands before the player, or none does. */
  onChoose: (characterId: string | undefined) => void;
  onPlay: (characterId: string) => void;
  /** The player asks to load the world again, after a long wait for it before a join. */
  onRetryLoading: () => void;
  onDelete: (character: CharacterSummaryMessage) => void;
  onNewDreamer: () => void;
  onLogOut: () => void;
}

/**
 * Your Dreamers: every dreamer of the account in a list, the chosen one named large over the body the
 * stage stands before the camera, with Play and Delete for them. A double click on a row plays that
 * dreamer. The first of the list, the one played last, is chosen as it arrives, and the one just made
 * after a create.
 */
export class DreamersScreen implements StageScreen {
  readonly root: HTMLElement;
  readonly panel: HTMLElement;

  private readonly list: HTMLElement;
  private readonly none: HTMLElement;
  private readonly full: HTMLElement;
  private readonly newDreamer: HTMLButtonElement;
  private readonly who = nameOver();
  private readonly turning: TurningRoom;
  private readonly play: HTMLButtonElement;
  private readonly remove: HTMLButtonElement;
  private readonly error: HTMLElement;
  private readonly loading: LoadingNote;
  private readonly callbacks: DreamersScreenCallbacks;
  private characters: readonly CharacterSummaryMessage[] | undefined;
  private chosenId: string | undefined;
  private locked = false;
  private rows: { characterId: string; button: HTMLButtonElement; portrait: HTMLElement }[] = [];

  constructor(callbacks: DreamersScreenCallbacks, now: () => number = () => performance.now()) {
    this.turning = new TurningRoom(t('Your dreamer, wearing what is equipped. Drag to turn.'), now);
    this.callbacks = callbacks;
    this.loading = new LoadingNote(() => callbacks.onRetryLoading());
    this.list = element('div', { className: 'fantasy-scroll dreamer-list', attributes: { role: 'group', 'aria-label': t('Your Dreamers') } });
    this.none = element('p', { className: 'service-text hidden', text: t('No dreamers yet. Create one to enter the world.') });
    this.full = element('p', { className: 'form-note hidden', text: t('Delete a dreamer to make room for a new one.') });
    this.newDreamer = button(t('New Dreamer'), () => callbacks.onNewDreamer());
    this.error = element('p', { className: 'dreamer-error hidden', attributes: { role: 'alert' } });
    this.play = button(
      t('Play'),
      () => {
        if (this.chosenId !== undefined) callbacks.onPlay(this.chosenId);
      },
      { className: 'fantasy-button fantasy-button--main dreamer-play' },
    );
    this.remove = smallButton(
      '',
      () => {
        const chosen = this.chosen;
        if (chosen !== undefined) callbacks.onDelete(chosen);
      },
      'danger',
    );
    const foot = element('div', {
      className: 'dreamer-screen__foot',
      children: [element('div', { className: 'dreamer-screen__middle', children: [this.error, this.loading.root, this.play] })],
    });
    const corners = [
      cornerOf(smallButton(t('Log Out'), () => callbacks.onLogOut())),
      // As far from Play and Log Out as the window has.
      cornerOf(this.remove, 'dreamer-screen__corner--far'),
    ];
    this.root = screen(t('Your Dreamers'), [this.who.root, this.room], [this.none, this.list, this.full, this.newDreamer], [foot, ...corners], 'dreamers');
    this.panel = this.root.querySelector('.dreamer-panel')!;
  }

  get room(): HTMLElement {
    return this.turning.root;
  }

  /** The dreamer Play sends in, and whose body the stage shows. */
  get chosenBody(): StageBody | undefined {
    return this.chosenId === undefined ? undefined : { dreamer: this.chosenId };
  }

  turnDegrees(nowMs: number): number {
    return this.turning.turnDegrees(nowMs);
  }

  /** Every row's portrait, in the list's order. */
  get portraits(): ScreenPortrait[] {
    return this.rows.map(({ characterId, portrait }, index) => ({
      slot: SCREEN_SLOTS[index]!,
      body: { dreamer: characterId },
      place: portrait,
      within: this.list,
    }));
  }

  private get chosen(): CharacterSummaryMessage | undefined {
    return this.characters?.find(({ id }) => id === this.chosenId);
  }

  /**
   * The account's dreamers, or `undefined` off the screens and until the list arrives. While the server
   * answers, everything but Log Out is locked. The shell repaints on every state change, and a row replaced
   * between press and release loses its click, so the rows stand while the list is the same.
   */
  render(characters: readonly CharacterSummaryMessage[] | undefined, locked: boolean): void {
    if (characters === this.characters && locked === this.locked) return;
    if (characters !== this.characters) {
      const made = this.characters === undefined ? undefined : characters?.find(({ id }) => !this.characters!.some((known) => known.id === id));
      this.characters = characters;
      if (made !== undefined) this.choose(made.id);
      else if (this.chosen === undefined) this.choose(characters?.[0]?.id);
      else this.callbacks.onChoose(this.chosenId);
      this.rows = (characters ?? []).slice(0, SCREEN_SLOTS.length).map((character) => this.row(character));
      replaceChildren(
        this.list,
        this.rows.map((row) => row.button),
      );
    }
    this.locked = locked;
    this.paint();
  }

  showError(message: string | undefined): void {
    this.error.textContent = message ?? '';
    setHidden(this.error, message === undefined);
  }

  /** Shows that the world is loading while the join waits for it, and hides it otherwise. */
  renderLoading(loading: boolean, nowMs: number): void {
    this.loading.render(loading, nowMs);
  }

  private choose(characterId: string | undefined): void {
    if (characterId !== this.chosenId) this.turning.face();
    this.chosenId = characterId;
    this.callbacks.onChoose(characterId);
  }

  private row(character: CharacterSummaryMessage): (typeof this.rows)[number] {
    const portrait = portraitSlot();
    const row = element('button', {
      className: 'dreamer-row',
      attributes: { type: 'button' },
      children: [
        portrait,
        element('span', {
          className: 'dreamer-row__who',
          children: [
            element('strong', { text: character.name }),
            element('span', { text: `${t('Level %@', String(character.level))} · ${calling(character)}` }),
          ],
        }),
      ],
    });
    row.addEventListener('click', () => {
      this.choose(character.id);
      this.paint();
    });
    row.addEventListener('dblclick', () => this.callbacks.onPlay(character.id));
    return { characterId: character.id, button: row, portrait };
  }

  private paint(): void {
    const count = this.characters?.length ?? 0;
    const full = count >= SOMNIO_PROTOCOL_CONSTANTS.maxCharactersPerAccount;
    const chosen = this.chosen;
    for (const { characterId, button: row } of this.rows) {
      row.setAttribute('aria-pressed', String(characterId === this.chosenId));
      row.disabled = this.locked;
    }
    setHidden(this.none, this.characters === undefined || count > 0);
    setHidden(this.list, count === 0);
    setHidden(this.full, !full);
    setHidden(this.newDreamer, full);
    this.newDreamer.classList.toggle('fantasy-button--main', this.characters?.length === 0);
    for (const part of [this.who.root, this.play, this.remove]) setHidden(part, chosen === undefined);
    this.room.classList.toggle('dreamer-screen__room--empty', chosen === undefined);
    for (const control of [this.newDreamer, this.play, this.remove]) control.disabled = this.locked;
    if (chosen === undefined) return;
    this.who.name.textContent = chosen.name;
    this.who.line.textContent = [t('Level %@', String(chosen.level)), peopleName(chosen.people), calling(chosen)].join(' · ');
    this.remove.replaceChildren(element('span', { text: t('Delete %@', chosen.name) }));
  }
}

/** Who each people are, as the world tells it, in the words of the player's language. */
const PEOPLE_WORDS: Record<People, () => { epithet: string; born: string; nature: string }> = {
  vigils: () => ({
    epithet: t('the Waking'),
    born: t("Born of spring's memory"),
    nature: t('Curious and adaptable, fresh through the Library gate.'),
  }),
  sopors: () => ({ epithet: t('the Deep'), born: t("Born of winter's memory"), nature: t('Stone-skinned giants who speak rarely.') }),
  umbrae: () => ({ epithet: t('the Shadow'), born: t("Born of autumn's memory"), nature: t('Quick, wary, and half-translucent.') }),
  lumina: () => ({ epithet: t('the Light'), born: t("Born of summer's memory"), nature: t('Warm and selfless, born to mend.') }),
};

/** The pools a people's points go into, in the order the HUD names them. */
const LEANING_POOLS = ['healthMax', 'balanceMax', 'spiritMax'] as const;

export interface NewDreamerScreenCallbacks {
  onCreate: (name: string, people: People) => void;
  onBack: () => void;
  /** Whether the primary pointer is a finger, whose keyboard would cover the peoples as the screen opens. */
  coarse: boolean;
}

/**
 * New Dreamer: the four peoples to choose from as portraits in the panel, the chosen one named large over
 * the body the stage stands before the camera, who they are and what they bring under the portraits, and
 * the name at the foot.
 */
export class NewDreamerScreen implements StageScreen {
  readonly root: HTMLElement;
  readonly panel: HTMLElement;

  private readonly callbacks: NewDreamerScreenCallbacks;
  private readonly choices: HTMLElement;
  private readonly peoples: Record<People, { root: HTMLElement; input: HTMLInputElement; portrait: HTMLElement }>;
  private readonly who = nameOver();
  private readonly turning: TurningRoom;
  private readonly words: { born: HTMLElement; nature: HTMLElement; trait: HTMLElement; gift: HTMLElement; pools: HTMLElement };
  private readonly name: HTMLInputElement;
  private readonly submit: HTMLButtonElement;
  private readonly error: HTMLElement;

  constructor(callbacks: NewDreamerScreenCallbacks, now: () => number = () => performance.now()) {
    this.callbacks = callbacks;
    this.turning = new TurningRoom(t('The people chosen. Drag to turn.'), now);
    const choice = (people: People) => {
      const input = element('input', { attributes: { type: 'radio', name: 'somnio-people', value: people } });
      input.addEventListener('change', () => {
        this.turning.face();
        this.paintPeople();
      });
      const portrait = portraitSlot();
      const root = element('label', { className: 'people-choice', children: [input, portrait, element('span', { text: peopleName(people) })] });
      return { root, input, portrait };
    };
    this.peoples = { vigils: choice('vigils'), sopors: choice('sopors'), umbrae: choice('umbrae'), lumina: choice('lumina') };
    this.choices = element('div', {
      className: 'people-choices',
      attributes: { role: 'radiogroup', 'aria-label': t('People') },
      children: PEOPLES.map((people) => this.peoples[people].root),
    });
    this.words = {
      born: element('p', { className: 'people-words__born' }),
      nature: element('p'),
      trait: element('h3'),
      gift: element('p'),
      pools: element('p', { className: 'people-words__pools' }),
    };
    this.name = element('input', {
      className: 'fantasy-field',
      attributes: {
        id: 'somnio-dreamer-name',
        type: 'text',
        autocomplete: 'off',
        spellcheck: 'false',
        maxlength: PROTOCOL_BYTE_CAPS.identifier,
        placeholder: t('Name your dreamer'),
      },
    });
    this.name.addEventListener('input', () => this.showError(undefined));
    this.submit = element('button', { className: 'fantasy-button fantasy-button--main', text: t('Create Dreamer'), attributes: { type: 'submit' } });
    this.error = element('p', { className: 'dreamer-error hidden', attributes: { id: 'somnio-dreamer-name-error', role: 'alert' } });
    const form = element('form', {
      className: 'fantasy-panel fantasy-panel--raised dreamer-form',
      children: [element('label', { text: t('Name'), attributes: { for: this.name.id } }), this.name, this.submit, this.error],
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      this.create();
    });
    const foot = element('div', {
      className: 'dreamer-screen__foot',
      children: [element('div', { className: 'dreamer-screen__middle', children: [form] }), cornerOf(smallButton(t('Back'), () => callbacks.onBack()))],
    });
    const words = element('div', {
      className: 'fantasy-scroll people-words',
      attributes: { 'aria-live': 'polite' },
      children: [this.words.born, this.words.nature, element('hr', { className: 'fantasy-divider' }), this.words.trait, this.words.gift, this.words.pools],
    });
    this.root = screen(t('New Dreamer'), [this.who.root, this.room], [this.choices, words], [foot], 'new');
    this.panel = this.root.querySelector('.dreamer-panel')!;
    this.clear();
  }

  get room(): HTMLElement {
    return this.turning.root;
  }

  get chosenBody(): StageBody {
    return { people: this.chosen };
  }

  turnDegrees(nowMs: number): number {
    return this.turning.turnDegrees(nowMs);
  }

  /** The four peoples' portraits, in the order they stand. */
  get portraits(): ScreenPortrait[] {
    return PEOPLES.map((people, index) => ({ slot: SCREEN_SLOTS[index]!, body: { people }, place: this.peoples[people].portrait, within: this.choices }));
  }

  setLocked(locked: boolean): void {
    this.submit.disabled = locked;
  }

  /** As the screen opens. */
  focus(): void {
    if (!this.callbacks.coarse) this.name.focus();
  }

  clear(): void {
    this.name.value = '';
    this.peoples[PEOPLES[0]].input.checked = true;
    this.turning.face();
    this.paintPeople();
    this.showError(undefined);
  }

  showError(message: string | undefined): void {
    this.error.textContent = message ?? '';
    setHidden(this.error, message === undefined);
    if (message === undefined) {
      this.name.removeAttribute('aria-invalid');
      this.name.removeAttribute('aria-describedby');
      return;
    }
    this.name.setAttribute('aria-invalid', 'true');
    this.name.setAttribute('aria-describedby', this.error.id);
  }

  private get chosen(): People {
    return PEOPLES.find((people) => this.peoples[people].input.checked) ?? PEOPLES[0];
  }

  private paintPeople(): void {
    const chosen = this.chosen;
    for (const people of PEOPLES) this.peoples[people].root.classList.toggle('people-choice--on', people === chosen);
    const { epithet, born, nature } = PEOPLE_WORDS[chosen]();
    const { leans, traitKey } = PEOPLE_TRAITS[chosen];
    this.who.name.textContent = peopleName(chosen);
    this.who.line.textContent = epithet;
    this.words.born.textContent = born;
    this.words.nature.textContent = nature;
    this.words.trait.textContent = t(traitKey);
    this.words.gift.textContent = peopleTraitSays(chosen);
    const pools = LEANING_POOLS.flatMap((pool) => (leans[pool] === undefined ? [] : [element('span', { text: statLine(pool, leans[pool]) })]));
    this.words.pools.replaceChildren(...pools.flatMap((line, index) => (index === 0 ? [line] : [' · ', line])));
  }

  /** The server holds a dreamer's name to the name policy; this only spares the round trip for an empty or over-long one. */
  private create(): void {
    const name = this.name.value.trim();
    const bytes = utf8ByteLength(name);
    if (bytes === 0 || bytes > PROTOCOL_BYTE_CAPS.identifier) {
      this.showError(bytes === 0 ? t('Give your dreamer a name first.') : t('That name is too long.'));
      this.name.focus();
      return;
    }
    this.showError(undefined);
    this.callbacks.onCreate(name, this.chosen);
  }
}
