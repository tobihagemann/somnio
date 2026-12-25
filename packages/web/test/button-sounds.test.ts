import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { soundButtons } from '@/ui/buttonSounds';
import { button, element } from '@/ui/dom';

describe("a button's sounds", () => {
  let page: HTMLElement;
  let heard: string[];
  let listening: AbortController;

  beforeEach(() => {
    page = element('div');
    document.body.append(page);
    heard = [];
    listening = new AbortController();
    soundButtons((cue) => heard.push(cue), listening.signal);
  });

  afterEach(() => {
    listening.abort();
    page.remove();
  });

  /** A button on the page that notes its own click among the sounds, with a word inside it to press on. */
  function placed(attributes: Record<string, string> = {}): HTMLButtonElement {
    const node = button('Options', () => heard.push('click'));
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    page.append(node);
    return node;
  }

  const pointer = (type: string, target: EventTarget, init: PointerEventInit = {}): boolean =>
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, ...init }));
  const key = (type: string, target: EventTarget, init: KeyboardEventInit): boolean =>
    target.dispatchEvent(new KeyboardEvent(type, { bubbles: true, ...init }));

  it('plays one as it goes down and one as it comes up, ahead of what its click does', () => {
    const node = placed();
    node.append(element('span', { text: 'M' }));
    pointer('pointerdown', node.querySelector('span')!);
    expect(heard).toEqual(['ui-press']);
    pointer('pointerup', node);
    node.click();
    expect(heard).toEqual(['ui-press', 'ui-release', 'click']);
  });

  it.each(['pointerup', 'pointercancel'])('comes up at a %s off the button, and once', (end) => {
    pointer('pointerdown', placed());
    pointer(end, page);
    pointer(end, page);
    expect(heard).toEqual(['ui-press', 'ui-release']);
  });

  it.each(['Enter', ' '])('goes down and comes up with %j held on a focused one, however often the key repeats', (name) => {
    const node = placed();
    key('keydown', node, { key: name });
    key('keydown', node, { key: name, repeat: true });
    expect(heard).toEqual(['ui-press']);
    key('keyup', node, { key: name });
    expect(heard).toEqual(['ui-press', 'ui-release']);
  });

  it('comes up though its press took it off the page', () => {
    const node = placed();
    pointer('pointerdown', node);
    node.remove();
    pointer('pointerup', page);
    expect(heard).toEqual(['ui-press', 'ui-release']);
  });

  it('forgets a press the window lost the focus under, whose release it may never see', () => {
    pointer('pointerdown', placed());
    window.dispatchEvent(new Event('blur'));
    pointer('pointerup', page);
    expect(heard).toEqual(['ui-press']);
  });

  it("is silent on the book's row of an ability not learned, which does nothing", () => {
    const node = placed();
    node.classList.add('tw__row', 'tw__row--off');
    pointer('pointerdown', node);
    pointer('pointerup', node);
    expect(heard).toEqual([]);
  });

  it('is silent on a disabled button, an item, a right press, a key of its own, and Alt+Enter, and off any button', () => {
    pointer('pointerdown', placed({ disabled: '' }));
    pointer('pointerdown', placed({ 'data-item': 'cudgel' }));
    pointer('pointerdown', placed(), { button: 2 });
    pointer('pointerdown', page);
    key('keydown', placed(), { key: 'c' });
    key('keydown', placed(), { key: 'Enter', altKey: true });
    pointer('pointerup', page);
    expect(heard).toEqual([]);
  });
});
