/** What a node says once read out: its text, each part drawn as one picture (`role="img"`) by its accessible name. */
export function readOut(node: Element | null | undefined): string {
  if (!node) return '';
  if (node.getAttribute('role') === 'img') return node.getAttribute('aria-label') ?? '';
  return [...node.childNodes].map((child) => (child instanceof Element ? readOut(child) : (child.textContent ?? ''))).join('');
}
