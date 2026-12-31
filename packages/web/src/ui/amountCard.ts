import { t, wholeNumber } from '@/i18n';
import { element, endsLine, picture, setHidden, smallButton } from './dom';
import { HUDCard } from './hudWindows';

/** How many coins the card asks to drop the first time it opens. */
const FIRST_AMOUNT = 50;

/** What an arrow key and the field's two buttons add or take, and an arrow with Shift. */
const STEP = 10;
const SHIFT_STEP = 100;

/** The amounts offered by a press, each while the purse holds it. */
const PRESETS = [10, 100, 1000] as const;

/**
 * The card beside the purse that asks how many coins to drop: a field, steps, a few amounts, and what
 * stays. Opened for a keyboard or a mouse it has the field selected, so a number typed replaces the one
 * there. Enter drops them and Escape closes the card. A finger's field waits for a tap, since the
 * keyboard it brings up covers the lower half of a phone. It opens again on the amount dropped last.
 */
export class AmountCard extends HUDCard {
  private readonly coarse: boolean;
  private readonly field: HTMLInputElement;
  private readonly stays: HTMLElement;
  private readonly presets: readonly HTMLElement[];
  private readonly content: readonly HTMLElement[];
  private readonly dropping: HTMLButtonElement;
  private readonly buttons: readonly HTMLButtonElement[];
  private amount = 0;
  private lastDropped = FIRST_AMOUNT;
  /** The purse the card stands beside, what it holds, and whether a key opened the card there. */
  private purse: { part: HTMLElement; coins: number; byKey: boolean } | undefined;

  constructor(onDrop: (amount: number) => void, onClose: () => void, coarse: boolean, signal: AbortSignal) {
    super(onClose, signal, 'hud-item-card amount-card');
    this.coarse = coarse;
    this.field = element('input', {
      className: 'fantasy-field amount-card__field',
      attributes: { type: 'text', inputmode: 'numeric', autocomplete: 'off', 'aria-label': t('How many coins') },
    });
    this.field.addEventListener('input', () => this.setAmount(Number(this.field.value.replace(/\D/g, ''))));
    const press = (label: string, amount: () => number): HTMLButtonElement =>
      smallButton(label, () => {
        this.setAmount(amount());
        // The HUD has taken the keyboard from a button a mouse pressed, and Enter is to drop the coins.
        if (!this.coarse && !this.root.contains(document.activeElement)) this.takeKeyboard();
      });
    const [less, more] = [press('−', () => this.amount - STEP), press('+', () => this.amount + STEP)];
    less.setAttribute('aria-label', t('%@ fewer', String(STEP)));
    more.setAttribute('aria-label', t('%@ more', String(STEP)));
    this.presets = PRESETS.map((amount) => press(wholeNumber(amount), () => amount));
    const shares = [press(t('Half'), () => this.coins / 2), press(t('All'), () => this.coins)];
    this.stays = element('p', { className: 'amount-card__stays' });
    this.content = [
      element('strong', { className: 'ware-name', text: t('Drop how many coins?') }),
      element('div', { className: 'amount-card__row', children: [picture('/assets/UI/Kit/coins.png'), less, this.field, more] }),
      element('div', { className: 'amount-card__presets', children: [...this.presets, ...shares] }),
      this.stays,
    ];
    this.dropping = this.button(t('Drop'), () => {
      this.lastDropped = this.amount;
      onDrop(this.amount);
    });
    this.dropping.classList.add('fantasy-button--main');
    this.buttons = [this.button(t('Cancel'), () => undefined), this.dropping];
    this.root.addEventListener('keydown', (event) => this.keydown(event));
  }

  /** Opens the card beside the purse, which holds `coins`, one at least. `byKey` tells a key's press from a pointer's. */
  open(part: HTMLElement, coins: number, byKey: boolean): void {
    this.close();
    // Filled before it is placed, since its height decides where it stands.
    this.purse = { part, coins, byKey };
    this.follow(coins);
    this.setAmount(this.lastDropped);
    this.present(part, 'coins', t('Drop coins'), this.content, this.buttons, undefined);
    if (byKey || !this.coarse) this.takeKeyboard();
  }

  /** Keeps the amount within a purse that changes under the open card, and closes the card once it is empty. */
  follow(coins: number): void {
    if (this.purse === undefined) return;
    if (coins < 1) {
      this.close();
      return;
    }
    this.purse.coins = coins;
    this.presets.forEach((node, index) => setHidden(node, PRESETS[index]! > coins));
    this.setAmount(this.amount);
  }

  /** A card a pointer opened hands the keyboard back to the world rather than to the purse, so the next Enter opens the chat. */
  override close(): void {
    if (this.key === undefined) return;
    const { purse } = this;
    this.purse = undefined;
    super.close();
    if (purse?.byKey === false) purse.part.blur();
  }

  private get coins(): number {
    return this.purse?.coins ?? 0;
  }

  private takeKeyboard(): void {
    this.field.focus();
    this.field.select();
  }

  private setAmount(amount: number): void {
    this.amount = Math.max(0, Math.min(Math.floor(amount), this.coins));
    const typed = this.amount === 0 ? '' : String(this.amount);
    if (this.field.value !== typed) this.field.value = typed;
    this.dropping.disabled = this.amount === 0;
    this.stays.textContent = staysLine(this.coins - this.amount);
  }

  /** What is typed into the field is the card's alone, so no digit there uses an ability. */
  private keydown(event: KeyboardEvent): void {
    const typing = event.target === this.field;
    if (typing || event.key === 'Escape') event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    } else if (typing && endsLine(event)) {
      event.preventDefault();
      // The Enter held down since it opened the card is no answer to it.
      if (!event.repeat) this.dropping.click();
    } else if (typing && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      this.setAmount(this.amount + (event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? SHIFT_STEP : STEP));
    }
  }
}

function staysLine(coins: number): string {
  if (coins === 0) return t('This empties your purse');
  return coins === 1 ? t('1 stays in your purse') : t('%@ stay in your purse', wholeNumber(coins));
}
