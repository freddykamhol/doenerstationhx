import { PRODUCTS, PROD, SECTIONS, type SeedGroup, type SeedProduct } from './data';
import type { CategoryRec, ProductRec } from './admin/store';

type PublicProduct = SeedProduct & {
  n: number; active?: boolean; ladder?: [string, number][]; rec?: string; city?: string; hidePrice?: boolean;
};
type PublicGroup = SeedGroup & { required: boolean; min: number; max: number; ohne?: boolean };
type Artwork = { name?: string; pic?: string; vid?: string; vposter?: string; photo?: boolean; pos?: string; pdesc?: string };

export function publicCatalog(catalog: { categories: CategoryRec[]; products: ProductRec[] }) {
  const priorSections = new Map(SECTIONS.map((section) => [section.id, section]));
  const sections = catalog.categories.map((section) => ({ ...section, sig: priorSections.get(section.id)?.sig }));
  const seeds = PROD as Record<string, PublicProduct>;
  const products = catalog.products.map((product, index): PublicProduct => {
    const original = Object.hasOwn(PROD, product.id) ? seeds[product.id] : undefined;
    const groups = product.groups.map((group): PublicGroup => {
      const priorGroup = original?.groups.find((item) => item.id === group.id) as PublicGroup | undefined;
      const oldOptions = new Map(priorGroup?.options().map((option) => [option.label, option as Artwork]));
      const options = group.options.map((option) => {
        const { name, pic, vid, vposter, photo, pos, pdesc } = oldOptions.get(option.label) ?? {};
        return { ...option, name, pic, vid, vposter, photo, pos, pdesc };
      });
      return { ...group, ohne: priorGroup?.ohne, options: () => options };
    });
    const size = original?.ladder ? product.groups.find((group) => group.id === 'size' && group.absolute) : undefined;
    const ladder = size?.options.map(({ label, price }): [string, number] => [label.split(' – ')[0], price]);
    const rec = ladder?.some(([label]) => label === original?.rec) ? original?.rec : undefined;
    return { ...product, city: original?.city, hidePrice: original?.hidePrice, groups, ladder, rec, dep: product.deposit,
      n: original?.n ?? PRODUCTS.length + index + 1 };
  });
  return { sections, products, byId: new Map(products.map((product) => [product.id, product])) };
}
