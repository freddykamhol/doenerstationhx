import { type DB, type ProductRec } from './store';
import { isRecord } from './request';
import { PRODUCTS } from '../data';
import { berlinParts } from './hours';

const legacyDeposits = new Map(PRODUCTS.filter((p) => p.dep).map((p) => [p.id, p.dep]));
export function productDeposit(product: ProductRec): number { return product.deposit ?? legacyDeposits.get(product.id) ?? 0; }

export const MAX_CENTS = 100_000;
export function isCents(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_CENTS;
}

export function findProduct(db: DB, pid: string, date = new Date()): ProductRec | undefined {
  return db.products.find((p) => p.id === pid && p.active && db.categories.some((c) => c.id === p.sec && c.active) &&
    (!p.launch || p.launch <= berlinParts(date).dateStr));
}

export function priceItem(product: ProductRec, sel: unknown): { unit: number; selections: { group: string; label: string; price: number }[] } | { error: string } {
  const invalid = { error: 'Produkt oder Auswahl nicht verfügbar' };
  if (!isRecord(sel) || !isCents(product.base) || !Array.isArray(product.groups) ||
      Object.keys(sel).some((key) => !product.groups.some((g) => g?.id === key))) return invalid;
  const selections: { group: string; label: string; price: number }[] = [];
  let delta = 0;
  let absolutePrice: number | null = null;
  for (const g of product.groups) {
    if (!g || !Array.isArray(g.options) || (g.type !== 'single' && g.type !== 'multi')) return invalid;
    const chosen = Object.hasOwn(sel, g.id) ? sel[g.id] : [];
    if (!Array.isArray(chosen) || chosen.length > 100 || new Set(chosen).size !== chosen.length) return invalid;
    if (g.type === 'single') {
      if (((g.required || g.absolute) && chosen.length !== 1) || chosen.length > 1) return invalid;
    } else if (chosen.length < Math.max(g.min, Number(g.required)) || chosen.length > g.max) return invalid;
    for (const label of chosen) {
      const option = g.options.find((o) => o?.active && o.label === label);
      if (!option || !isCents(option.price)) return invalid;
      selections.push({ group: g.label, label: option.label, price: option.price });
      if (g.absolute) {
        if (g.type !== 'single' || absolutePrice !== null) return invalid;
        absolutePrice = option.price;
      } else {
        delta += option.price;
      }
    }
  }
  const unit = (absolutePrice ?? product.base) + delta;
  return isCents(unit) ? { unit, selections } : invalid;
}
