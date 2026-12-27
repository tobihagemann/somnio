import { PROTOCOL_BYTE_CAPS, utf8ByteLength } from '@somnio/protocol';
import type { CharacterSummaryMessage } from '@somnio/protocol';
import type { LoginCredentials, OverlayKind, RegistrationForm, VersionSkew } from '@/client';
import { isEmailAddress } from '@somnio/core';
import type { People } from '@somnio/core';
import { t } from '@/i18n';
import { SOUND_LEVELS } from '@/audio/soundSettings';
import type { SoundLevel, SoundSettings } from '@/audio/soundSettings';
import type { DisplaySettings } from './displaySettings';
import { button, card, checkbox, element, field, keyCaps, scrim, setHidden, setSliderValue, slider } from './dom';
import { DreamersScreen, NewDreamerScreen } from './dreamerScreens';

/**
 * The `OverlayKind` cases. A browser client updates by reloading, so the version-skew overlay
 * offers a retry rather than an update action.
 *
 * Each overlay is built once and shown or hidden, so focus and typed-but-unsubmitted text survive a
 * state change that re-presents the same overlay.
 */

export interface OverlayCallbacks {
  onLogin: (credentials: LoginCredentials) => void;
  onRegister: (form: RegistrationForm) => void;
  onShowOverlay: (overlay: OverlayKind | undefined) => void;
  onResume: () => void;
  /** Back out to the game menu. */
  onDismissOverlay: () => void;
  /** Back out of the registration form to login, dropping its inline error. Bound to Esc and Cancel alike. */
  onCancelRegistration: () => void;
  onLeaveGame: () => void;
  onLogOut: () => void;
  /** Another dreamer stands before the player on Your Dreamers, or none does. */
  onChooseCharacter: (characterId: string | undefined) => void;
  onPlay: (characterId: string) => void;
  onCreateCharacter: (name: string, people: People) => void;
  /** Back out of New Dreamer to Your Dreamers, dropping its inline error. Bound to Esc and Back alike. */
  onCancelNewCharacter: () => void;
  onDeleteCharacter: (characterId: string) => void;
  onLogOutOtherBrowsers: () => void;
  onRetryConnection: () => void;
  onRetryLoading: () => void;
  onToggleFullscreen: () => void;
  /** Whether the page can go fullscreen, which no page can on an iPhone. */
  offersFullscreen: boolean;
  /** The volume settings as they stand, which the Options overlay shows each time it opens. */
  soundSettings: () => SoundSettings;
  onSoundSettings: (settings: SoundSettings) => void;
  /** What of the HUD the player keeps on the screen, which the Options overlay alone changes. */
  displaySettings: () => DisplaySettings;
  onDisplaySettings: (settings: DisplaySettings) => void;
  /** Whether the primary pointer is a finger, whose device has none of the keys Options names. */
  coarse: boolean;
}

/** A sound level from 0 to 1 as a slider's value, in hundredths. */
function sliderValue(level: number): number {
  return Math.round(level * 100);
}

/** Names on `control` the keys pressed together that do the same, drawn as keys after the words in `place` and read out as the control's description. */
function nameKeys(control: HTMLElement, place: HTMLElement, ...keys: readonly string[]): void {
  place.append(keyCaps(keys));
  control.setAttribute('aria-description', keys.join('+'));
}

/** What the world is built on that others made, by whom: the models first, then what is heard, then the letters. */
function credits(): HTMLElement {
  const lines: readonly (readonly [work: string, ...by: string[]])[] = [
    [t('Some of the characters and props'), 'KayKit'],
    [t('The Ghost, and how the Wolf moves'), 'Quaternius'],
    [t('The model behind the Boar'), 'Teh_Bucket'],
    [t('Sound effects'), 'Imphenzia'],
    [t("The music's instruments"), 'Versilian Studios'],
    [t('Fonts'), 'Omnibus-Type', 'Huerta Tipográfica'],
  ];
  return element('dl', {
    className: 'about-credits',
    children: lines.flatMap(([work, ...by]) => [element('dt', { text: work }), ...by.map((name) => element('dd', { text: name }))]),
  });
}

export class Overlays {
  readonly root: HTMLElement;
  readonly loginEmail: HTMLInputElement;

  private readonly callbacks: OverlayCallbacks;
  /**
   * Keyed by the union rather than by `string`, so adding an `OverlayKind` case fails to build here
   * the way it already does in `AppShell.handleEscape` and the controller's dispatch. Under
   * `Record<string, …>` a missing view compiled fine and `present` simply hid all the others,
   * rendering the new overlay as a blank screen with a green suite.
   */
  private readonly views: Record<OverlayKind['kind'], HTMLElement>;
  private readonly loginPassword: HTMLInputElement;
  private readonly loginRemember: HTMLInputElement;
  /** One line under the login form: the form's own check, or else the controller's session status. */
  private readonly loginError: HTMLElement;
  private loginInvalid: string | undefined;
  private loginStatus: string | undefined;
  private readonly registration: {
    email: HTMLInputElement;
    password: HTMLInputElement;
    passwordRepeat: HTMLInputElement;
    error: HTMLElement;
  };
  readonly dreamers: DreamersScreen;
  readonly newDreamer: NewDreamerScreen;
  private readonly deleteMessage: HTMLElement;
  private deleteTarget: CharacterSummaryMessage | undefined;
  private readonly skewMessage: HTMLElement;
  private readonly logOutOtherBrowsers: HTMLButtonElement;
  private readonly soundLevels: Record<SoundLevel, { row: HTMLElement; input: HTMLInputElement }>;
  private readonly mute: HTMLInputElement;
  private presentedKind: OverlayKind['kind'] | undefined;

  constructor(callbacks: OverlayCallbacks) {
    this.callbacks = callbacks;

    // Login. Real `type="password"` and standard autocomplete tokens, so a password manager
    // recognizes the form — the whole reason the overlay is DOM rather than something drawn in WebGL.
    // The email is the account's username, so the login form asks for it as one.
    const email = field(t('Email'), {
      type: 'email',
      autocomplete: 'username',
      maxUTF8Bytes: PROTOCOL_BYTE_CAPS.identifier,
    });
    const password = field(t('Password'), {
      type: 'password',
      autocomplete: 'current-password',
      maxUTF8Bytes: PROTOCOL_BYTE_CAPS.password,
    });
    const remember = checkbox(t('Remember password'), false);
    this.loginEmail = email.input;
    this.loginPassword = password.input;
    this.loginRemember = remember.input;
    this.loginError = element('p', { className: 'form-error hidden' });
    const loginForm = element('form', {
      children: [
        email.row,
        password.row,
        remember.row,
        this.loginError,
        element('button', {
          className: 'fantasy-button fantasy-button--main login-submit',
          text: t('Log In'),
          attributes: { type: 'submit' },
        }),
        element('p', {
          className: 'form-note login-new',
          children: [
            document.createTextNode(`${t('New here?')} `),
            button(t('Create an account'), () => this.callbacks.onShowOverlay({ kind: 'registration' }), { className: 'link-button' }),
          ],
        }),
      ],
    });
    // The address check below and its localized line are the only gate: the browser's own refuses a
    // non-ASCII local part and blocks the submit.
    loginForm.noValidate = true;
    loginForm.addEventListener('submit', (event) => {
      event.preventDefault();
      this.submitLogin();
    });

    const regEmail = field(t('Email'), {
      type: 'email',
      autocomplete: 'username',
      maxUTF8Bytes: PROTOCOL_BYTE_CAPS.identifier,
    });
    const regPassword = field(t('Password'), {
      type: 'password',
      autocomplete: 'new-password',
      maxUTF8Bytes: PROTOCOL_BYTE_CAPS.password,
    });
    const regRepeat = field(t('Repeat password'), {
      type: 'password',
      autocomplete: 'new-password',
      maxUTF8Bytes: PROTOCOL_BYTE_CAPS.password,
    });
    const regError = element('p', { className: 'form-error hidden' });
    this.registration = {
      email: regEmail.input,
      password: regPassword.input,
      passwordRepeat: regRepeat.input,
      error: regError,
    };
    const registrationForm = element('form', {
      children: [
        regEmail.row,
        regPassword.row,
        regRepeat.row,
        regError,
        element('div', {
          className: 'form-actions',
          children: [
            // Through the same callback Escape uses, not a direct `onShowOverlay`. `AppShell`
            // clears the inline error there, so backing out with the button rather than the key
            // would carry the previous attempt's "Another account already uses that email." into a
            // reopened form.
            button(t('Cancel'), () => this.callbacks.onCancelRegistration()),
            element('button', {
              className: 'fantasy-button fantasy-button--main',
              text: t('Sign Up'),
              attributes: { type: 'submit' },
            }),
          ],
        }),
      ],
    });
    registrationForm.noValidate = true;
    registrationForm.addEventListener('submit', (event) => {
      event.preventDefault();
      this.submitRegistration();
    });

    this.dreamers = new DreamersScreen({
      onChoose: (characterId) => this.callbacks.onChooseCharacter(characterId),
      onPlay: (characterId) => this.callbacks.onPlay(characterId),
      onRetryLoading: () => this.callbacks.onRetryLoading(),
      onDelete: (character) => this.callbacks.onShowOverlay({ kind: 'deleteCharacter', character }),
      onNewDreamer: () => this.callbacks.onShowOverlay({ kind: 'newCharacter' }),
      onLogOut: () => this.callbacks.onLogOut(),
    });
    this.newDreamer = new NewDreamerScreen({
      onCreate: (name, people) => this.callbacks.onCreateCharacter(name, people),
      onBack: () => this.callbacks.onCancelNewCharacter(),
      coarse: this.callbacks.coarse,
    });

    this.deleteMessage = element('p', { className: 'service-text' });
    const confirmDelete = button(
      t('Delete'),
      () => {
        if (this.deleteTarget !== undefined) this.callbacks.onDeleteCharacter(this.deleteTarget.id);
      },
      { className: 'fantasy-button fantasy-button--danger' },
    );
    const keep = button(t('Cancel'), () => this.callbacks.onShowOverlay({ kind: 'characters' }));
    const deleteCharacter = element('div', {
      children: [this.deleteMessage, element('div', { className: 'menu-actions', children: [confirmDelete, keep] })],
    });

    // Game menu, options, about, version skew
    this.logOutOtherBrowsers = button(t('Log Out Other Browsers'), () => this.callbacks.onShowOverlay({ kind: 'logOutOtherBrowsers' }));
    setHidden(this.logOutOtherBrowsers, true);
    // A vertical stack of full-width buttons, not a row of actions: the menu is a 280pt column, and
    // laying it out as a form footer both reorders the entries and squeezes each label until it wraps or clips.
    const gameMenu = element('div', {
      className: 'menu-actions',
      children: [
        button(t('Resume'), () => this.callbacks.onResume(), { className: 'fantasy-button fantasy-button--main' }),
        button(t('Options'), () => this.callbacks.onShowOverlay({ kind: 'options' })),
        button(t('Leave Game'), () => this.callbacks.onLeaveGame()),
        this.logOutOtherBrowsers,
        button(t('About Somnio'), () => this.callbacks.onShowOverlay({ kind: 'about' })),
      ],
    });

    const logOutOtherBrowsers = element('div', {
      children: [
        element('p', { className: 'service-text', text: t('Every other browser that remembers your password will have to log in again.') }),
        element('div', {
          className: 'menu-actions',
          children: [button(t('Log Them Out'), () => this.callbacks.onLogOutOtherBrowsers()), button(t('Cancel'), () => this.callbacks.onDismissOverlay())],
        }),
      ],
    });

    const sound = this.callbacks.soundSettings();
    const level = (labelText: string, key: SoundLevel) => {
      const { row, input } = slider(labelText);
      setSliderValue(input, sliderValue(sound[key]));
      input.addEventListener('input', () => this.changeSound({ [key]: Number(input.value) / 100 }));
      return { row, input };
    };
    this.soundLevels = {
      master: level(t('Master'), 'master'),
      music: level(t('Music'), 'music'),
      ambience: level(t('Ambience'), 'ambience'),
      effects: level(t('Effects'), 'effects'),
    };
    const mute = checkbox(t('Mute'), sound.muted);
    this.mute = mute.input;
    this.mute.addEventListener('change', () => this.changeSound({ muted: this.mute.checked }));
    const smallMap = checkbox(t('Small map'), this.callbacks.displaySettings().smallMap);
    smallMap.input.addEventListener('change', () =>
      this.callbacks.onDisplaySettings({ ...this.callbacks.displaySettings(), smallMap: smallMap.input.checked }),
    );
    const fullscreen = button(t('Fullscreen'), () => this.callbacks.onToggleFullscreen());
    if (!this.callbacks.coarse) {
      nameKeys(mute.input, mute.row, t('Shift'), 'M');
      nameKeys(fullscreen, fullscreen, 'Alt', 'Enter');
    }
    const options = element('div', {
      className: 'options',
      children: [
        element('div', {
          children: [
            element('section', {
              children: [
                element('h2', { className: 'service-heading options-heading', text: t('Sound') }),
                ...SOUND_LEVELS.map((key) => this.soundLevels[key].row),
                mute.row,
              ],
            }),
            element('section', { children: [element('h2', { className: 'service-heading', text: t('Display') }), smallMap.row] }),
          ],
        }),
        element('hr', { className: 'fantasy-divider' }),
        element('div', {
          className: 'menu-actions',
          children: [
            ...(this.callbacks.offersFullscreen ? [fullscreen] : []),
            button(t('Close'), () => this.callbacks.onDismissOverlay(), { className: 'fantasy-button fantasy-button--main' }),
          ],
        }),
      ],
    });

    // A centered column: the copyright, the revival blurb, then the credits under a rule.
    const about = element('div', {
      className: 'about-panel',
      children: [
        element('p', { className: 'about-caption', text: t('Copyright') }),
        element('p', { className: 'about-caption about-blurb', text: t('Thanks paragraph') }),
        element('hr', { className: 'fantasy-divider' }),
        element('p', {
          className: 'about-caption about-blurb',
          text: t('The music, the interface, and much of the world were made for Somnio. Some of it builds on the work of others:'),
        }),
        credits(),
        element('div', {
          className: 'form-actions',
          children: [button(t('OK'), () => this.callbacks.onDismissOverlay())],
        }),
      ],
    });

    this.skewMessage = element('p', { className: 'service-text' });
    const updateRequired = element('div', {
      className: 'notice',
      children: [
        this.skewMessage,
        element('div', {
          className: 'form-actions',
          children: [button(t('Try Again'), () => this.callbacks.onRetryConnection())],
        }),
      ],
    });

    this.views = {
      // The wordmark above the card names the game, so the card shows no title of its own.
      login: scrim(card(t('Somnio'), [loginForm], 'credentials', 'accessibleOnly')),
      registration: scrim(card(t('Sign Up'), [registrationForm], 'credentials')),
      characters: scrim(this.dreamers.root),
      newCharacter: scrim(this.newDreamer.root),
      deleteCharacter: scrim(card(t('Delete Dreamer'), [deleteCharacter], 'menu')),
      gameMenu: scrim(card(t('Somnio'), [gameMenu], 'menu')),
      logOutOtherBrowsers: scrim(card(t('Log Out Other Browsers'), [logOutOtherBrowsers], 'menu')),
      options: scrim(card(t('Options'), [options], 'options')),
      about: scrim(card(t('About Somnio'), [about])),
      updateRequired: scrim(card(t('Update required'), [updateRequired])),
    };
    this.root = element('div', { children: Object.values(this.views) });
  }

  get presentedCard(): HTMLElement | undefined {
    return this.presentedKind === undefined ? undefined : (this.views[this.presentedKind].firstElementChild as HTMLElement);
  }

  present(overlay: OverlayKind | undefined): void {
    for (const [kind, view] of Object.entries(this.views)) {
      setHidden(view, overlay?.kind !== kind);
    }
    if (overlay?.kind === 'updateRequired') this.renderSkew(overlay.skew);
    if (overlay?.kind === 'deleteCharacter') this.renderDeleteCharacter(overlay.character);
    // Focus only on the transition into a credential form, never on a repaint of one already
    // showing. `AppShell.render` re-presents on every chat line, so focusing unconditionally moves
    // the caret to field one mid-keystroke: the rest of a password being typed lands in the
    // plaintext email box and Return submits it as the email.
    const entered = overlay?.kind !== this.presentedKind;
    this.presentedKind = overlay?.kind;
    if (!entered) return;
    if (overlay?.kind === 'options') this.showSoundSettings(this.callbacks.soundSettings());
    if (overlay?.kind === 'login') this.loginEmail.focus();
    if (overlay?.kind === 'registration') this.registration.email.focus();
    if (overlay?.kind === 'newCharacter') this.newDreamer.focus();
  }

  /** The account's dreamers, or `undefined` while no screen shows them; `locked` while the server answers a request about them. */
  renderCharacters(characters: readonly CharacterSummaryMessage[] | undefined, locked: boolean): void {
    this.dreamers.render(characters, locked);
    this.newDreamer.setLocked(locked);
  }

  private renderDeleteCharacter(character: CharacterSummaryMessage): void {
    this.deleteTarget = character;
    this.deleteMessage.textContent = t('%@ will be gone for good, with every rank and everything they carry.', character.name);
  }

  /** Sets the Options overlay's sliders and Mute to `settings`. */
  showSoundSettings(settings: SoundSettings): void {
    for (const key of SOUND_LEVELS) setSliderValue(this.soundLevels[key].input, sliderValue(settings[key]));
    this.mute.checked = settings.muted;
  }

  private changeSound(change: Partial<SoundSettings>): void {
    this.callbacks.onSoundSettings({ ...this.callbacks.soundSettings(), ...change });
  }

  setLogOutOtherBrowsersShown(shown: boolean): void {
    setHidden(this.logOutOtherBrowsers, !shown);
  }

  /**
   * Empties every credential field the overlays own — both forms — and unticks "Remember password".
   *
   * Each overlay is built once and shown or hidden, so a field keeps its value for the lifetime of
   * the page unless something clears it. Bound to the controller's `onSessionIdentityEnded`, which
   * is what keeps a departing player's credentials from being handed to whoever opens the login card
   * next on a shared browser. The registration form counts: abandoning it leaves a plaintext
   * password in the DOM that no later login touches, and it is reachable from the same card. The
   * dreamers' last error and a half-typed New Dreamer go too, since they belong to the departing account.
   */
  clearCredentialForms(): void {
    this.loginEmail.value = '';
    this.loginPassword.value = '';
    this.loginRemember.checked = false;
    this.showLoginError(undefined);
    this.registration.email.value = '';
    this.registration.password.value = '';
    this.registration.passwordRepeat.value = '';
    this.showRegistrationError(undefined);
    this.newDreamer.clear();
    this.dreamers.showError(undefined);
  }

  showLoginError(message: string | undefined): void {
    this.loginInvalid = message;
    this.paintLoginError();
  }

  /** Kept apart from the form's own check, because `render()` repaints often and would otherwise clear it. */
  showLoginStatus(message: string | undefined): void {
    this.loginStatus = message;
    this.paintLoginError();
  }

  private paintLoginError(): void {
    const message = this.loginInvalid ?? this.loginStatus;
    this.loginError.textContent = message ?? '';
    setHidden(this.loginError, message === undefined);
  }

  showRegistrationError(message: string | undefined): void {
    this.registration.error.textContent = message ?? '';
    setHidden(this.registration.error, message === undefined);
  }

  /**
   * `clientOutdated` means the server advertises a newer version than this build understands;
   * `serverOutdated` means the deploy is mid-rollout. Different sentences, because the action the
   * player should take is different.
   */
  private renderSkew(skew: VersionSkew): void {
    this.skewMessage.textContent =
      skew === 'clientOutdated'
        ? t('A newer version is available. Please update your client to keep playing.')
        : t('The server is being updated. Please try again in a few moments.');
  }

  /**
   * In-form pre-validation against the protocol byte caps. The server enforces these too, so this
   * is not the security boundary — it is what turns a silent rejection into a visible message
   * before a round trip.
   */
  private submitLogin(): void {
    const email = this.loginEmail.value.trim();
    const password = this.loginPassword.value;
    if (!isEmailAddress(email) || utf8ByteLength(email) > PROTOCOL_BYTE_CAPS.identifier) {
      this.showLoginError(t('Enter a valid email address.'));
      return;
    }
    // Empty as well as over-cap: a blank password would ship a `login` frame on a round trip that
    // cannot succeed, so the guard answers immediately with the message the server would send
    // anyway. It shows the message rather than disabling the submit button, because a disabled
    // button with no explanation reads as a broken page in a browser, where the player cannot
    // tell a validation gate from a stalled script.
    if (utf8ByteLength(password) === 0 || utf8ByteLength(password) > PROTOCOL_BYTE_CAPS.password) {
      this.showLoginError(t('Bad credentials.'));
      return;
    }
    this.showLoginError(undefined);
    this.callbacks.onLogin({ email, password, rememberMe: this.loginRemember.checked });
  }

  private submitRegistration(): void {
    // The handler answers an email that is not an address, or past the cap, with a bare `failure`,
    // which would read as an unexplained rejection; the same check here says what is wrong.
    const email = this.registration.email.value.trim();
    const password = this.registration.password.value;
    const passwordRepeat = this.registration.passwordRepeat.value;
    if (!isEmailAddress(email) || utf8ByteLength(email) > PROTOCOL_BYTE_CAPS.identifier) {
      this.showRegistrationError(t('Enter a valid email address.'));
      return;
    }
    if (utf8ByteLength(password) < PROTOCOL_BYTE_CAPS.minPassword || utf8ByteLength(password) > PROTOCOL_BYTE_CAPS.password || password !== passwordRepeat) {
      this.showRegistrationError(t('Registration failed.'));
      return;
    }
    this.showRegistrationError(undefined);
    // Pre-fill login from the same values before the request goes out, so the overlay a successful
    // registration returns to is already filled in — the ordering `submitRegistration` uses.
    this.loginEmail.value = email;
    this.loginPassword.value = password;
    this.callbacks.onRegister({ email, password, passwordRepeat });
  }
}

function noticeText(text: string): HTMLElement {
  return element('div', { className: 'notice', children: [element('p', { className: 'service-text', text })] });
}

/**
 * Full-page notices that replace the game rather than layering over it: no WebGL, a phone held
 * upright, and the first-load asset progress.
 */
export class BlockingNotices {
  readonly root: HTMLElement;

  private readonly webglView: HTMLElement;
  private readonly uprightView: HTMLElement;
  private readonly loadingView: HTMLElement;

  constructor() {
    this.webglView = element('div', {
      className: 'blocking-notice hidden',
      children: [
        card(t('This browser cannot render 3D graphics.'), [noticeText(t('Somnio needs WebGL. Try a current version of Safari, Chrome, or Firefox.'))]),
      ],
    });
    this.uprightView = element('div', {
      className: 'blocking-notice hidden',
      children: [
        card(t('Turn your phone sideways.'), [
          noticeText(t('Somnio is played in landscape. Walk with the stick on the left, and tap a nightmare to target it.')),
        ]),
      ],
    });
    this.loadingView = element('div', {
      className: 'blocking-notice hidden',
      children: [card(t('Loading the world...'), [noticeText(t('Loading the world...'))], 'menu', 'accessibleOnly')],
    });
    this.root = element('div', {
      children: [this.loadingView, this.uprightView, this.webglView],
    });
  }

  /** Whether a notice stands over the page, so nothing behind it is to take the keyboard. */
  get standing(): boolean {
    return [this.webglView, this.uprightView, this.loadingView].some((view) => !view.classList.contains('hidden'));
  }

  showWebGLUnavailable(): void {
    setHidden(this.webglView, false);
  }

  /** Over everything while the phone is upright, gone once it is turned. */
  setUpright(upright: boolean): void {
    setHidden(this.uprightView, !upright);
  }

  /**
   * Indeterminate on purpose. `ModelAssets.prewarm()` resolves once for the whole pack and reports
   * nothing along the way, so the only fraction this could ever have shown is 0% — a bar pinned at
   * zero for the entire wait reads as hung, which is worse than no bar. Restoring a real one means
   * threading a per-model completion count out of `prewarm` first.
   */
  setLoading(visible: boolean): void {
    setHidden(this.loadingView, !visible);
  }
}
