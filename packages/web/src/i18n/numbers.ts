import type { CatalogLocale } from '@somnio/core/catalog';

/** A whole number as the locale writes it, with its thousands grouped. */
export function wholeNumberIn(locale: CatalogLocale, value: number): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);
}
