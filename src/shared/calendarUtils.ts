import type { CalendarEvent, CalendarEventCategory } from './types';

function escapeIcsText(val: string): string {
  return (val || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function unescapeIcsText(val: string): string {
  return (val || '')
    .replace(/\\n/gi, '\n')
    .replace(/\\;/g, ';')
    .replace(/\\,/g, ',')
    .replace(/\\\\/g, '\\')
    .trim();
}

function toIcsDateTime(dateStr: string, timeStr: string): string {
  const cleanDate = (dateStr || '2026-01-01').replace(/-/g, '').slice(0, 8);
  const [hh = '18', mm = '00'] = (timeStr || '18:00').split(':');
  return `${cleanDate}T${hh.padStart(2, '0')}${mm.padStart(2, '0')}00`;
}

function parseIcsDateTime(raw: string): { date: string; time: string } | null {
  const clean = (raw || '').trim().replace(/Z$/i, '');
  const m = clean.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/);
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  const time = m[4] && m[5] ? `${m[4]}:${m[5]}` : '09:00';
  return { date, time };
}

export function serializeCalendarEventsToIcs(events: CalendarEvent[]): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Churchly//Church Calendar//EN',
    'CALSCALE:GREGORIAN',
  ];

  for (const ev of events) {
    const uid = `churchly-event-${ev.id}@churchly.local`;
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${uid}`);
    lines.push(`DTSTART:${toIcsDateTime(ev.event_date, ev.start_time)}`);
    lines.push(`DTEND:${toIcsDateTime(ev.event_date, ev.end_time || ev.start_time)}`);
    lines.push(`SUMMARY:${escapeIcsText(ev.title)}`);
    if (ev.location) lines.push(`LOCATION:${escapeIcsText(ev.location)}`);
    if (ev.description) lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
    lines.push(`CATEGORIES:${escapeIcsText((ev.category || 'service').toUpperCase())}`);
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export interface ParsedIcsEventInput {
  title: string;
  event_date: string;
  start_time: string;
  end_time: string;
  location: string;
  description: string;
  category: CalendarEventCategory;
}

const VALID_CATEGORIES = new Set<CalendarEventCategory>([
  'service',
  'prayer',
  'youth',
  'bible_study',
  'rehearsal',
  'special',
]);

export function parseIcsEvents(icsText: string): ParsedIcsEventInput[] {
  if (!icsText || !/BEGIN:VCALENDAR/i.test(icsText)) {
    throw new Error('Invalid ICS file: missing BEGIN:VCALENDAR header.');
  }

  // Unfold RFC 5545 folded lines
  const unfolded = icsText.replace(/\r?\n[ \t]/g, '');
  const rawLines = unfolded.split(/\r?\n/);

  const events: ParsedIcsEventInput[] = [];
  let current: Partial<ParsedIcsEventInput> | null = null;

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^BEGIN:VEVENT$/i.test(trimmed)) {
      current = {
        category: 'service',
        location: '',
        description: '',
        start_time: '18:00',
        end_time: '20:00',
      };
      continue;
    }
    if (/^END:VEVENT$/i.test(trimmed)) {
      if (current?.title && current.event_date) {
        events.push({
          title: current.title,
          event_date: current.event_date,
          start_time: current.start_time || '18:00',
          end_time: current.end_time || '20:00',
          location: current.location || '',
          description: current.description || '',
          category: current.category || 'service',
        });
      }
      current = null;
      continue;
    }
    if (!current) continue;

    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) continue;
    const rawProp = trimmed.slice(0, colonIdx).split(';')[0].toUpperCase();
    const value = trimmed.slice(colonIdx + 1);

    if (rawProp === 'SUMMARY') {
      current.title = unescapeIcsText(value);
    } else if (rawProp === 'LOCATION') {
      current.location = unescapeIcsText(value);
    } else if (rawProp === 'DESCRIPTION') {
      current.description = unescapeIcsText(value);
    } else if (rawProp === 'DTSTART') {
      const parsed = parseIcsDateTime(value);
      if (parsed) {
        current.event_date = parsed.date;
        current.start_time = parsed.time;
      }
    } else if (rawProp === 'DTEND') {
      const parsed = parseIcsDateTime(value);
      if (parsed) {
        current.end_time = parsed.time;
      }
    } else if (rawProp === 'CATEGORIES') {
      const cat = unescapeIcsText(value).toLowerCase() as CalendarEventCategory;
      if (VALID_CATEGORIES.has(cat)) {
        current.category = cat;
      }
    }
  }

  return events;
}

export function buildMonthGridDates(year: number, monthIndex0: number): string[] {
  const firstDay = new Date(Date.UTC(year, monthIndex0, 1));
  const startDow = firstDay.getUTCDay(); // 0 = Sun
  const start = new Date(Date.UTC(year, monthIndex0, 1 - startDow));
  const dates: string[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getTime() + i * 86400000);
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
}

export function buildWeekDates(anchorDateStr: string): string[] {
  const base = new Date(`${anchorDateStr}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return [];
  const dow = base.getUTCDay();
  const sun = new Date(base.getTime() - dow * 86400000);
  const out: string[] = [];
  for (let i = 0; i < 7; i++) {
    out.push(new Date(sun.getTime() + i * 86400000).toISOString().slice(0, 10));
  }
  return out;
}
