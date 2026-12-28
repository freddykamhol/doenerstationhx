import { isRecord } from './request';
import { isCents } from './pricing';
import type { CategoryRec, GroupDef, ProductRec, ZoneRec } from './store';

export function boundedText(value: unknown, length: number): value is string {
  return typeof value === 'string' && value.length <= length && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value);
}
function sorted(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && Math.abs(value) <= 100_000;
}
function duplicate(values: string[]) { return new Set(values).size !== values.length; }

export function validGroup(group: unknown): group is GroupDef {
  if (!isRecord(group) || !boundedText(group.id, 80) || !group.id || !boundedText(group.label, 80) || !group.label ||
      (group.type !== 'single' && group.type !== 'multi') || typeof group.required !== 'boolean' ||
      (group.absolute !== undefined && typeof group.absolute !== 'boolean') ||
      (group.note !== undefined && !boundedText(group.note, 500)) ||
      !sorted(group.min) || !sorted(group.max) || group.min < 0 || group.max < group.min || group.max > 100 ||
      (group.absolute && (group.type !== 'single' || !group.required)) ||
      !Array.isArray(group.options) || !group.options.length || group.options.length > 100 || !Array.isArray(group.def) || group.def.length > group.max) return false;
  const labels: string[] = [];
  for (const option of group.options) {
    if (!isRecord(option) || !boundedText(option.label, 120) || !option.label.trim() || !isCents(option.price) ||
        typeof option.active !== 'boolean' || (option.codes !== undefined && !boundedText(option.codes, 120)) ||
        (option.desc !== undefined && !boundedText(option.desc, 500))) return false;
    labels.push(option.label);
  }
  return !duplicate(labels) && !duplicate(group.def) && group.def.every((label) => labels.includes(label));
}

export function validProduct(product: ProductRec): boolean {
  return boundedText(product.name, 120) && !!product.name.trim() && boundedText(product.sec, 80) &&
    boundedText(product.desc, 2000) && boundedText(product.codes, 120) && isCents(product.base) &&
    (product.from === undefined || isCents(product.from)) && (product.deposit === undefined || isCents(product.deposit)) &&
    (product.img === undefined || (boundedText(product.img, 300) && /^\/?img\/(?:[a-z0-9_-]+\/)*[a-z0-9_.-]+\.(?:webp|jpe?g|png)$/i.test(product.img))) &&
    (product.video === undefined || (boundedText(product.video, 300) && /^\/?img\/(?:[a-z0-9_-]+\/)*[a-z0-9_.-]+\.(?:mp4|webm)$/i.test(product.video))) &&
    (product.tag === undefined || boundedText(product.tag, 80)) &&
    typeof product.active === 'boolean' && sorted(product.sort) &&
    Array.isArray(product.groups) && product.groups.length <= 30 && product.groups.every(validGroup) &&
    !duplicate(product.groups.map((g) => g.id)) && product.groups.filter((g) => g.absolute).length <= 1;
}

export function validCategory(category: CategoryRec): boolean {
  return boundedText(category.name, 120) && !!category.name.trim() && boundedText(category.nav, 40) &&
    boundedText(category.note, 1000) && sorted(category.sort) && typeof category.active === 'boolean';
}

export function validZone(zone: ZoneRec): boolean {
  return boundedText(zone.name, 60) && !!zone.name.trim() && sorted(zone.sort) && typeof zone.active === 'boolean' &&
    isCents(zone.min) && isCents(zone.fee) && Array.isArray(zone.places) && zone.places.length > 0 && zone.places.length <= 100 &&
    zone.places.every((place) => boundedText(place, 100) && !!place.trim()) && !duplicate(zone.places) &&
    Array.isArray(zone.plz) && zone.plz.length > 0 && zone.plz.length <= 100 &&
    zone.plz.every((plz) => typeof plz === 'string' && /^\d{5}$/.test(plz)) && !duplicate(zone.plz);
}

// Only schema fields enter persisted options and groups.
export function copyGroups(groups: GroupDef[]): GroupDef[] {
  return groups.map(({ id, label, type, required, min, max, def, note, absolute, options }) => ({
    id, label, type, required, min, max, def, note, absolute,
    options: options.map(({ label, price, codes, desc, active }) => ({ label, price, codes, desc, active })),
  }));
}
