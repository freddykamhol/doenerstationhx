// Öffnungszeiten-Logik (Europe/Berlin), inkl. Über-Mitternacht-Intervalle,
// Schließtage und manuelle Deaktivierung mit automatischer Wiederaktivierung.
export type Mode = 'pickup' | 'delivery';
export type DayHours = { open: string; close: string } | null; // null = geschlossen
export type WeekHours = Record<number, DayHours>; // 0=So … 6=Sa
export type SpecialHours = Record<string, DayHours>;
export interface Vacation { from: string; to: string; note?: string }
export interface PublicHoursConfig {
  hours?: Record<Mode, WeekHours>;
  specialHours?: Record<Mode, SpecialHours>;
  vacations?: Vacation[];
  now?: string;
}

interface HoursNotice {
  date: string;
  title: string;
  detail: string;
  note?: string;
}

export const DEFAULT_HOURS: Record<Mode, WeekHours> = {
  pickup: { 0: null, 1: { open: '11:30', close: '21:00' }, 2: { open: '11:30', close: '21:00' }, 3: { open: '11:30', close: '21:00' }, 4: { open: '11:30', close: '21:00' }, 5: { open: '11:30', close: '21:00' }, 6: { open: '11:30', close: '21:00' } },
  delivery: { 0: null, 1: { open: '17:00', close: '21:00' }, 2: { open: '17:00', close: '21:00' }, 3: { open: '17:00', close: '21:00' }, 4: { open: '17:00', close: '21:00' }, 5: { open: '17:00', close: '21:00' }, 6: { open: '17:00', close: '21:00' } },
};

/** Gruppiert aufeinanderfolgende Tage mit gleichen Zeiten, z. B. „Mo–Sa 11:30–21:00 Uhr · So geschlossen“. */
export function formatWeekHours(hours: WeekHours): string {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const names = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  const key = (v: DayHours) => (v ? v.open + '–' + v.close : 'geschlossen');
  const groups: { days: number[]; label: string }[] = [];
  for (const d of order) {
    const k = key(hours[d] ?? null);
    const last = groups[groups.length - 1];
    if (last && last.label === k) last.days.push(d);
    else groups.push({ days: [d], label: k });
  }
  const dayLabel = (days: number[]) => (days.length === 1 ? names[days[0]] : names[days[0]] + '–' + names[days[days.length - 1]]);
  return groups.map((g) => (g.label === 'geschlossen' ? dayLabel(g.days) + ' geschlossen' : dayLabel(g.days) + ' ' + g.label + ' Uhr')).join(' · ');
}

function hm(t: string): number {
  const p = String(t || '').split(':');
  return (+p[0] || 0) * 60 + (+p[1] || 0);
}

const berlinClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
  weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function berlinParts(date = new Date()): { weekday: number; minutes: number; dateStr: string } {
  try {
    const parts = berlinClock.formatToParts(date);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
    const wdMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return {
      weekday: wdMap[get('weekday')] ?? date.getDay(),
      minutes: (+get('hour') || 0) * 60 + (+get('minute') || 0),
      dateStr: `${get('year')}-${get('month')}-${get('day')}`,
    };
  } catch {
    return { weekday: date.getDay(), minutes: date.getHours() * 60 + date.getMinutes(), dateStr: date.toISOString().slice(0, 10) };
  }
}

function isWithin(day: DayHours, minutes: number, prevDay: DayHours): boolean {
  if (day) {
    const o = hm(day.open), c = hm(day.close);
    if (o === c) return true; // 24 Stunden geöffnet
    if (o < c) return minutes >= o && minutes < c;
    if (o > c && minutes >= o) return true; // über Mitternacht
  }
  // Vorheriger Tag über Mitternacht?
  if (prevDay && hm(prevDay.open) > hm(prevDay.close) && minutes < hm(prevDay.close)) return true;
  return false;
}

function calendarHours(hours: WeekHours, special: SpecialHours, day: Date, vacations: Vacation[] = []) {
  const key = day.toISOString().slice(0, 10);
  if (Object.hasOwn(special, key)) return special[key];
  if (isVacationDate(key, vacations)) return null;
  return hours[day.getUTCDay()] ?? null;
}

export function isVacationDate(dateStr: string, vacations: Vacation[] = []): boolean {
  return vacations.some((v) => dateStr >= v.from && dateStr <= v.to);
}

const serviceNames: Record<Mode, string> = { pickup: 'Abholung', delivery: 'Lieferung' };
const modes = ['pickup', 'delivery'] as const;
const noticeDate = new Intl.DateTimeFormat('de-DE', {
  weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC',
});

function displayDate(date: string) {
  return noticeDate.format(new Date(date + 'T00:00:00Z'));
}

function displayDay(hours: DayHours) {
  return hours ? hours.open + '–' + hours.close + ' Uhr' : 'geschlossen';
}

export function publicHoursSchedule(config?: PublicHoursConfig | null) {
  const { dateStr: today } = berlinParts(config?.now ? new Date(config.now) : new Date());
  const upcoming = new Date(Date.parse(today + 'T00:00:00Z') + 7 * 86_400_000).toISOString().slice(0, 10);
  const vacations = (config?.vacations ?? []).filter(({ to }) => to >= today);
  const vacationToday = isVacationDate(today, vacations);
  const special = config?.specialHours;
  const specialDates = [...new Set(modes.flatMap((mode) => Object.keys(special?.[mode] ?? {})))].filter((date) => date >= today);
  const overrides: Partial<Record<Mode, string>> = {};
  for (const mode of modes) {
    const hours = special?.[mode]?.[today];
    if (hours !== undefined || vacationToday) overrides[mode] = 'Heute ' + displayDay(hours ?? null);
  }
  const specialNotices = specialDates.map((date): HoursNotice => {
    const services = modes.flatMap((mode) => {
      const hours = special?.[mode]?.[date];
      return hours === undefined ? [] : [serviceNames[mode] + ' ' + displayDay(hours)];
    });
    const title = modes.some((mode) => special?.[mode]?.[date]) ? 'Sonderöffnungszeiten' : 'Abweichende Öffnungszeiten';
    return { date, title, detail: displayDate(date) + ' · ' + services.join(' · ') };
  });
  const vacationNotices = vacations.map(({ from, to, note }): HoursNotice => {
    const range = from === to ? displayDate(from) : displayDate(from) + ' bis ' + displayDate(to);
    const hasOpening = specialDates.some((date) => date >= from && date <= to &&
      modes.some((mode) => special?.[mode]?.[date]));
    return { date: from, title: 'Betriebsurlaub', detail: range + (hasOpening ? ' · Sonderöffnungen beachten' : ' · geschlossen'), note };
  });
  const notices = [...vacationNotices, ...specialNotices].sort((a, b) => a.date.localeCompare(b.date));
  const openingToday = vacationToday && specialNotices.find(({ date, title }) => date === today && title === 'Sonderöffnungszeiten');
  const hero = openingToday || notices.find(({ date }) => date <= upcoming);
  return { notices, overrides, hero };
}

export function validateVacations(value: unknown): value is Vacation[] {
  if (!Array.isArray(value) || value.length > 20) return false;
  const ranges: [string, string][] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
    const { from, to, note } = entry as Partial<Vacation>;
    if (typeof from !== 'string' || typeof to !== 'string' || !parseBerlinSlot(from + ' 00:00') || !parseBerlinSlot(to + ' 00:00')) return false;
    if (from > to) return false;
    const days = (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86_400_000;
    if (!Number.isFinite(days) || days > 366) return false;
    if (note !== undefined && (typeof note !== 'string' || note.length > 120 || /[\r\n\x00]/.test(note))) return false;
    ranges.push([from, to]);
  }
  ranges.sort(([a], [b]) => a.localeCompare(b));
  for (let i = 1; i < ranges.length; i++) if (ranges[i][0] <= ranges[i - 1][1]) return false;
  return true;
}

export function isOpenAt(hours: WeekHours, date = new Date(), special: SpecialHours = {}, vacations: Vacation[] = []): boolean {
  const { minutes, dateStr } = berlinParts(date);
  const day = new Date(dateStr + 'T00:00:00Z');
  const previous = new Date(day.getTime() - 86_400_000);
  return isWithin(calendarHours(hours, special, day, vacations), minutes, calendarHours(hours, special, previous, vacations));
}

const berlinOffset = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', timeZoneName: 'shortOffset' });

// Offset (ms) von Europe/Berlin gegenüber UTC für einen Zeitpunkt.
export function berlinOffsetMs(date: Date): number {
  try {
    const m = berlinOffset.formatToParts(date).find((p) => p.type === 'timeZoneName')?.value || 'GMT+1';
    const mm = m.match(/GMT([+-])(\d+)(?::(\d+))?/);
    if (!mm) return 3600000;
    const sign = mm[1] === '-' ? -1 : 1;
    return sign * ((+mm[2]) * 3600000 + (+(mm[3] || 0)) * 60000);
  } catch { return 3600000; }
}

export function parseBerlinSlot(value: string) {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value)) return null;
  const wall = new Date(value.replace(' ', 'T') + ':00Z');
  if (!Number.isFinite(wall.getTime()) || wall.toISOString().slice(0, 16).replace('T', ' ') !== value) return null;
  const timestamp = wall.getTime();
  const offsets = [berlinOffsetMs(new Date(timestamp - 86_400_000)), berlinOffsetMs(wall), berlinOffsetMs(new Date(timestamp + 86_400_000))];
  for (const offset of new Set(offsets)) {
    const instant = new Date(timestamp - offset);
    const local = berlinParts(instant);
    if (local.dateStr === value.slice(0, 10) && local.minutes === Number(value.slice(11, 13)) * 60 + Number(value.slice(14, 16))) return instant;
  }
  return null;
}

function nextBoundary(hours: WeekHours, from: Date, key: 'open' | 'close', special: SpecialHours, vacations: Vacation[] = []) {
  const local = berlinParts(from);
  const day = Date.parse(local.dateStr + 'T00:00:00Z');
  for (let d = key === 'close' ? -1 : 0; d < 14; d++) {
    const wall = new Date(day + d * 86_400_000);
    const hoursForDay = calendarHours(hours, special, wall, vacations);
    if (!hoursForDay) continue;
    const minute = hm(hoursForDay[key]);
    if (key === 'close' && minute < hm(hoursForDay.open)) wall.setUTCDate(wall.getUTCDate() + 1);
    wall.setUTCMinutes(minute);
    // A configured boundary in the spring gap becomes effective at the next real minute.
    for (let shift = 0; shift <= 60; shift++) {
      const wallSlot = new Date(wall.getTime() + shift * 60_000).toISOString().slice(0, 16).replace('T', ' ');
      const candidate = parseBerlinSlot(wallSlot);
      if (!candidate) continue;
      if (candidate.getTime() > from.getTime()) return candidate;
      break;
    }
  }
  return null;
}

export function nextOpening(hours: WeekHours, from = new Date(), special: SpecialHours = {}, vacations: Vacation[] = []): Date | null {
  return nextBoundary(hours, from, 'open', special, vacations);
}

export function nextClosing(hours: WeekHours, from = new Date(), special: SpecialHours = {}, vacations: Vacation[] = []): Date | null {
  return nextBoundary(hours, from, 'close', special, vacations);
}

export function formatBerlinTime(date: Date): string {
  return date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
}

export function formatBerlinDateTime(date: Date): string {
  return date.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
}

export function validateHours(hours: unknown): hours is WeekHours {
  if (!hours || typeof hours !== 'object' || Array.isArray(hours)) return false;
  const time = /^(?:[01]?\d|2[0-3]):[0-5]\d$/;
  for (let d = 0; d <= 6; d++) {
    const h = (hours as Partial<WeekHours>)[d];
    if (h === null || h === undefined) continue;
    if (typeof h.open !== 'string' || typeof h.close !== 'string' || !time.test(h.open) || !time.test(h.close) || h.open === h.close) return false;
  }
  return true;
}
