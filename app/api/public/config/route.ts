import { canVerifyEmail } from '@/lib/admin/mail-queue';
import { stripeCheckout } from '@/lib/admin/stripe';
import { connection, NextResponse } from 'next/server';
import { copyGroups } from '@/lib/admin/catalog';
import { productDeposit } from '@/lib/admin/pricing';
import { loadDB, type DB } from '@/lib/admin/store';
import { isOpenAt, nextOpening } from '@/lib/admin/hours';


function effective(db: DB, mode: 'pickup' | 'delivery') {
  const hours = db.settings.hours[mode];
  const special = db.settings.specialHours?.[mode];
  const manual = db.settings.manualOff[mode];
  const manualOnEntry = db.settings.manualOn?.[mode];
  const now = Date.now();
  const manualOff = !!manual && new Date(manual.until).getTime() > now;
  const manualOn = !!manualOnEntry && new Date(manualOnEntry.until).getTime() > now;
  const open = isOpenAt(hours, new Date(now), special, db.settings.vacations);
  const next = manualOff ? nextOpening(hours, new Date(Math.max(now, new Date(manual.until).getTime() - 1)), special, db.settings.vacations)
    : (open || manualOn) ? null : nextOpening(hours, new Date(now), special, db.settings.vacations);
  return {
    enabled: (open || manualOn) && !manualOff,
    open,
    manualOff,
    manualOffUntil: manualOff ? manual.until : null,
    manualOn,
    manualOnUntil: manualOn ? manualOnEntry!.until : null,
    nextOpening: next ? next.toISOString() : null,
  };
}

export async function GET() {
  await connection();
  let db: DB;
  try { db = await loadDB(); }
  catch {
    return NextResponse.json({ error: 'Speisekarte ist vorübergehend nicht verfügbar.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const pickup = effective(db, 'pickup');
  const delivery = effective(db, 'delivery');
  const categories = db.categories.filter((entry) => entry.active).sort((a, b) => a.sort - b.sort)
    .map(({ id, name, nav, title, note, sort }) => ({ id, name, nav, title, note, sort, active: true }));
  const categoryIds = new Set(categories.map((entry) => entry.id));
  const products = db.products.filter((entry) => entry.active && categoryIds.has(entry.sec)).sort((a, b) => a.sort - b.sort)
    .map((entry) => {
      const { id, sec, name, desc, codes, base, from, img, video, tag, sort, launch } = entry;
      const groups = copyGroups(entry.groups).map((group) => {
        const options = group.options.filter((option) => option.active);
        return { ...group, options, def: group.def.filter((label) => options.some((option) => option.label === label)) };
      });
      return { id, sec, name, desc, codes, base, from, img, video, tag, sort, launch, groups, active: true, deposit: productDeposit(entry) };
    });
  return NextResponse.json({
    pickup_enabled: pickup.enabled,
    delivery_enabled: delivery.enabled,
    pickup_open: pickup.open,
    delivery_open: delivery.open,
    pickup_manual_off: pickup.manualOff,
    delivery_manual_off: delivery.manualOff,
    pickup_manual_off_until: pickup.manualOffUntil,
    delivery_manual_off_until: delivery.manualOffUntil,
    pickup_manual_on: pickup.manualOn,
    delivery_manual_on: delivery.manualOn,
    pickup_manual_on_until: pickup.manualOnUntil,
    delivery_manual_on_until: delivery.manualOnUntil,
    pickup_next_opening: pickup.nextOpening,
    delivery_next_opening: delivery.nextOpening,
    accepting_orders: db.settings.acceptingOrders,
    online_orders: db.settings.onlineOrders,
    request_enabled: db.settings.requestEnabled,
    email_enabled: canVerifyEmail(db),
    stripe_enabled: !!stripeCheckout(db.settings),
    hours: db.settings.hours,
    specialHours: db.settings.specialHours ?? { pickup: {}, delivery: {} },
    vacations: db.settings.vacations ?? [],
    catalog: { categories, products },
    zones: db.zones.filter((z) => z.active).sort((a, b) => a.sort - b.sort).map((z) => ({
      id: z.id, places: z.places, plz: z.plz, min: z.min, fee: z.fee,
    })),
    now: new Date().toISOString(),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
