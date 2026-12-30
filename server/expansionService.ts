import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getDb, getDbPath, replaceDatabaseFile } from './db';
import { getWorshipSetById, updateWorshipSet } from './worshipService';
import {
  calculateTotalDurationSec,
  convertSectionsToPlaylistCues,
  formatServicePlanAsText,
} from '../src/shared/servicePlannerUtils';
import { parseIcsEvents, serializeCalendarEventsToIcs } from '../src/shared/calendarUtils';
import type {
  AnnouncementItem,
  AnnouncementLayoutPreset,
  AttendanceRecord,
  BackupSnapshotRecord,
  BackupValidationPreview,
  CalendarEvent,
  CalendarEventCategory,
  ChurchMemberRecord,
  ChurchlyBackupBundle,
  ChurchlyReportsData,
  PresentationSlide,
  PresentationTemplateCategory,
  PresentationTemplateRecord,
  PresentationTheme,
  ServiceHistoryEntry,
  ServicePlanSection,
  ServicePlanStatus,
  ServicePlanV2,
  ServicePlaylistItem,
  WorshipSet,
} from '../src/shared/types';

export function getBackupsDir(): string {
  const override = String(process.env.CHURCHLY_BACKUPS_DIR || '').trim();
  if (override) {
    return path.resolve(override);
  }
  return path.resolve(process.cwd(), 'data', 'backups');
}

export function ensureBackupsDir(): void {
  fs.mkdirSync(getBackupsDir(), { recursive: true });
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(String(raw)) as T;
  } catch {
    return fallback;
  }
}

// ============================================================
// 1. SERVICE PLANNER V2 & SERVICE HISTORY
// ============================================================

function mapServicePlanRow(row: Record<string, any>): ServicePlanV2 {
  const items = safeParseJson<ServicePlaylistItem[]>(row.items_json, []);
  let sections = safeParseJson<ServicePlanSection[]>(row.sections_json, []);

  // Backward compatibility: if legacy plan has items but no sections_json, derive sections cleanly
  if (sections.length === 0 && items.length > 0) {
    sections = items.map((cue, idx) => ({
      id: cue.id || `sec-${idx + 1}`,
      sectionType:
        cue.sectionType ||
        (cue.itemType === 'hymn'
          ? 'hymns'
          : cue.itemType === 'bible'
          ? 'bible'
          : cue.itemType === 'video'
          ? 'video'
          : cue.itemType === 'image'
          ? 'image'
          : cue.itemType === 'pdf'
          ? 'pdf'
          : cue.itemType === 'announcement'
          ? 'announcements'
          : 'custom'),
      title: cue.title,
      subtitle: cue.subtitle,
      durationSec: cue.durationSec || 300,
      cue: {
        itemType: cue.itemType,
        title: cue.title,
        subtitle: cue.subtitle,
        hymnId: cue.hymnId,
        mediaId: cue.mediaId,
        announcementId: cue.announcementId,
        bibleRef: cue.bibleRef,
        customSlide: cue.customSlide,
      },
    }));
  }

  const totalDur = Number(row.total_duration_sec) || calculateTotalDurationSec(sections);

  return {
    id: Number(row.id),
    name: String(row.name || ''),
    theme_topic: String(row.theme_topic || ''),
    notes: String(row.notes || ''),
    status: (['draft', 'prepared', 'completed'].includes(String(row.status))
      ? row.status
      : 'prepared') as ServicePlanStatus,
    is_template: Boolean(Number(row.is_template || 0)),
    scheduled_date: String(row.scheduled_date || ''),
    total_duration_sec: totalDur,
    sections,
    items,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

export function listServicePlansV2(filters?: {
  q?: string;
  status?: ServicePlanStatus | 'all';
  templatesOnly?: boolean;
}): ServicePlanV2[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM service_plans ORDER BY updated_at DESC, id DESC')
    .all() as Array<Record<string, any>>;

  let mapped = rows.map(mapServicePlanRow);
  if (filters?.templatesOnly) {
    mapped = mapped.filter((p) => p.is_template);
  }
  if (filters?.status && filters.status !== 'all') {
    mapped = mapped.filter((p) => p.status === filters.status);
  }
  if (filters?.q && filters.q.trim()) {
    const q = filters.q.trim().toLowerCase();
    mapped = mapped.filter((p) =>
      `${p.name} ${p.theme_topic} ${p.notes} ${p.scheduled_date} ${p.sections.map((s) => s.title).join(' ')}`
        .toLowerCase()
        .includes(q)
    );
  }
  return mapped;
}

export function getServicePlanV2(id: number): ServicePlanV2 | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM service_plans WHERE id = ?').get(id) as
    | Record<string, any>
    | undefined;
  return row ? mapServicePlanRow(row) : null;
}

export function saveServicePlanV2(params: {
  id?: number;
  name: string;
  theme_topic?: string;
  notes?: string;
  status?: ServicePlanStatus;
  is_template?: boolean;
  scheduled_date?: string;
  sections?: ServicePlanSection[];
  items?: ServicePlaylistItem[];
}): ServicePlanV2 {
  const db = getDb();
  const cleanName = (params.name || '').trim();
  if (!cleanName) {
    throw new Error('Service plan title is required');
  }

  const sections = Array.isArray(params.sections) ? params.sections : [];
  const items =
    Array.isArray(params.items) && params.items.length > 0
      ? params.items
      : convertSectionsToPlaylistCues(sections);
  const totalDurationSec = calculateTotalDurationSec(sections);
  const status: ServicePlanStatus =
    params.status === 'draft' || params.status === 'completed' ? params.status : 'prepared';
  const isTemplate = params.is_template ? 1 : 0;
  const scheduledDate = (params.scheduled_date || '').trim();
  const themeTopic = (params.theme_topic || '').trim();
  const notes = (params.notes || '').trim();

  if (params.id) {
    const existing = getServicePlanV2(params.id);
    if (!existing) throw new Error('Service plan not found');
    db.prepare(
      `UPDATE service_plans
       SET name = ?, theme_topic = ?, notes = ?, status = ?, is_template = ?,
           scheduled_date = ?, total_duration_sec = ?, sections_json = ?, items_json = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      cleanName,
      themeTopic,
      notes,
      status,
      isTemplate,
      scheduledDate,
      totalDurationSec,
      JSON.stringify(sections),
      JSON.stringify(items),
      params.id
    );
    const saved = getServicePlanV2(params.id)!;
    if (status === 'completed' && existing.status !== 'completed') {
      recordServiceHistoryEntry({
        service_plan_id: saved.id,
        title: saved.name,
        scheduled_date: saved.scheduled_date,
        total_duration_sec: saved.total_duration_sec,
        sections: saved.sections,
        status: 'completed',
        notes: saved.notes,
      });
    }
    return saved;
  }

  const res = db
    .prepare(
      `INSERT INTO service_plans
       (name, theme_topic, notes, status, is_template, scheduled_date, total_duration_sec, sections_json, items_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      cleanName,
      themeTopic,
      notes,
      status,
      isTemplate,
      scheduledDate,
      totalDurationSec,
      JSON.stringify(sections),
      JSON.stringify(items)
    );
  return getServicePlanV2(Number(res.lastInsertRowid))!;
}

export function duplicateServicePlanV2(planId: number, asTemplate = false): ServicePlanV2 {
  const existing = getServicePlanV2(planId);
  if (!existing) throw new Error('Service plan not found');
  const suffix = asTemplate ? ' (Template)' : ' (Copy)';
  return saveServicePlanV2({
    name: `${existing.name}${suffix}`,
    theme_topic: existing.theme_topic,
    notes: existing.notes,
    status: asTemplate ? 'prepared' : 'draft',
    is_template: asTemplate,
    scheduled_date: asTemplate ? '' : existing.scheduled_date,
    sections: existing.sections.map((s, idx) => ({ ...s, id: `sec-${Date.now()}-${idx}` })),
  });
}

export function deleteServicePlanV2(planId: number): void {
  const db = getDb();
  db.prepare('UPDATE calendar_events SET service_plan_id = NULL WHERE service_plan_id = ?').run(planId);
  db.prepare('UPDATE worship_sets SET service_plan_id = NULL WHERE service_plan_id = ?').run(planId);
  db.prepare('DELETE FROM service_plans WHERE id = ?').run(planId);
}

export function attachWorshipSetToServicePlan(
  setId: number,
  planId: number,
  options?: { mode?: 'replace_worship' | 'append' }
): {
  plan: ServicePlanV2;
  worshipSet: WorshipSet;
  addedSections: number;
  skippedMissingHymns: number;
} {
  const worshipSet = getWorshipSetById(setId);
  if (!worshipSet) {
    throw new Error('Worship set not found');
  }
  const plan = getServicePlanV2(planId);
  if (!plan) {
    throw new Error('Service plan not found');
  }

  const availableItems = worshipSet.items.filter((it) => it.is_available !== false);
  const skippedMissingHymns = worshipSet.items.length - availableItems.length;
  if (availableItems.length === 0) {
    throw new Error('Worship set has no available hymns to attach');
  }

  const newSections: ServicePlanSection[] = availableItems.map((it, idx) => ({
    id: `sec-ws-${worshipSet.id}-${it.hymn_id}-${idx}`,
    sectionType: 'hymns',
    title: it.hymn_title,
    subtitle: `${worshipSet.name} · #${idx + 1}${it.target_bpm > 0 ? ` · ${it.target_bpm} BPM` : ''}`,
    durationSec: 240,
    cueKind: 'stage',
    cueNote: it.notes || undefined,
    notes: it.notes || undefined,
    worshipSetId: worshipSet.id,
    worshipSetName: worshipSet.name,
    cue: {
      itemType: 'hymn',
      title: it.hymn_title,
      subtitle: `${worshipSet.name} · #${idx + 1}${it.target_bpm > 0 ? ` · ${it.target_bpm} BPM` : ''}`,
      hymnId: it.hymn_id,
      worshipSetId: worshipSet.id,
      worshipSetName: worshipSet.name,
      cueKind: 'stage',
      cueNote: it.notes || undefined,
    },
  }));

  const mode = options?.mode || 'replace_worship';
  let mergedSections: ServicePlanSection[];
  if (mode === 'replace_worship') {
    const firstWorshipIdx = plan.sections.findIndex(
      (s) => s.worshipSetId === worshipSet.id || (s.sectionType === 'hymns' && !s.cue)
    );
    const filtered = plan.sections.filter(
      (s) => s.worshipSetId !== worshipSet.id && !(s.sectionType === 'hymns' && !s.cue && !s.notes?.trim())
    );
    const insertAt = firstWorshipIdx >= 0 ? Math.min(firstWorshipIdx, filtered.length) : filtered.length;
    mergedSections = [
      ...filtered.slice(0, insertAt),
      ...newSections,
      ...filtered.slice(insertAt),
    ];
  } else {
    mergedSections = [...plan.sections, ...newSections];
  }

  const updatedSet = updateWorshipSet(worshipSet.id, { servicePlanId: plan.id });
  const savedPlan = saveServicePlanV2({
    id: plan.id,
    name: plan.name,
    theme_topic: plan.theme_topic,
    notes: plan.notes,
    status: plan.status,
    is_template: plan.is_template,
    scheduled_date: plan.scheduled_date,
    sections: mergedSections,
  });

  return {
    plan: savedPlan,
    worshipSet: updatedSet,
    addedSections: newSections.length,
    skippedMissingHymns,
  };
}

export function exportServicePlanAsText(planId: number): string {
  const plan = getServicePlanV2(planId);
  if (!plan) throw new Error('Service plan not found');
  return formatServicePlanAsText(plan);
}

// --- Service History ---

function mapServiceHistoryRow(row: Record<string, any>): ServiceHistoryEntry {
  return {
    id: Number(row.id),
    service_plan_id:
      row.service_plan_id !== null && row.service_plan_id !== undefined
        ? Number(row.service_plan_id)
        : null,
    title: String(row.title || ''),
    scheduled_date: String(row.scheduled_date || ''),
    completed_at: String(row.completed_at || ''),
    total_duration_sec: Number(row.total_duration_sec || 0),
    sections: safeParseJson<ServicePlanSection[]>(row.sections_json, []),
    status: String(row.status || 'completed'),
    notes: String(row.notes || ''),
    created_at: String(row.created_at || ''),
  };
}

export function recordServiceHistoryEntry(input: {
  service_plan_id?: number | null;
  title: string;
  scheduled_date?: string;
  total_duration_sec?: number;
  sections?: ServicePlanSection[];
  status?: string;
  notes?: string;
}): ServiceHistoryEntry {
  const db = getDb();
  const res = db
    .prepare(
      `INSERT INTO service_history
       (service_plan_id, title, scheduled_date, total_duration_sec, sections_json, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.service_plan_id ?? null,
      input.title.trim() || 'Service',
      input.scheduled_date || '',
      Math.max(0, Number(input.total_duration_sec || 0)),
      JSON.stringify(input.sections || []),
      input.status || 'completed',
      input.notes || ''
    );
  const row = db
    .prepare('SELECT * FROM service_history WHERE id = ?')
    .get(res.lastInsertRowid) as Record<string, any>;
  return mapServiceHistoryRow(row);
}

export function listServiceHistory(q = '', limit = 100): ServiceHistoryEntry[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM service_history ORDER BY completed_at DESC, id DESC LIMIT ?')
    .all(Math.max(1, Math.min(300, limit))) as Array<Record<string, any>>;
  let entries = rows.map(mapServiceHistoryRow);
  if (q.trim()) {
    const clean = q.trim().toLowerCase();
    entries = entries.filter((e) =>
      `${e.title} ${e.scheduled_date} ${e.notes} ${e.sections.map((s) => s.title).join(' ')}`
        .toLowerCase()
        .includes(clean)
    );
  }
  return entries;
}

export function reopenHistoryAsServicePlan(historyId: number): ServicePlanV2 {
  const db = getDb();
  const row = db.prepare('SELECT * FROM service_history WHERE id = ?').get(historyId) as
    | Record<string, any>
    | undefined;
  if (!row) throw new Error('Service history entry not found');
  const entry = mapServiceHistoryRow(row);
  return saveServicePlanV2({
    name: `${entry.title} (Reopened)`,
    notes: entry.notes,
    status: 'draft',
    scheduled_date: new Date().toISOString().slice(0, 10),
    sections: entry.sections.map((s, idx) => ({ ...s, id: `sec-${Date.now()}-${idx}` })),
  });
}

// ============================================================
// 2. BIBLE USAGE TRACKING
// ============================================================

export function recordBibleUsage(input: {
  translation: string;
  bookCode: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  refLabel: string;
  sourceTrigger?: string;
}): void {
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO bible_usage_history
       (translation_code, book_code, chapter, verse_start, verse_end, ref_label, source_trigger)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      input.translation,
      input.bookCode,
      input.chapter,
      input.verseStart,
      input.verseEnd,
      input.refLabel,
      input.sourceTrigger || 'manual'
    );
  } catch {
    // non-fatal analytics logging
  }
}

export function listRecentBibleUsage(limit = 50) {
  const db = getDb();
  return db
    .prepare(
      `SELECT id, translation_code, book_code, chapter, verse_start, verse_end, ref_label, source_trigger, presented_at
       FROM bible_usage_history
       ORDER BY presented_at DESC, id DESC
       LIMIT ?`
    )
    .all(limit);
}

// ============================================================
// 3. CHURCH CALENDAR EVENTS
// ============================================================

function mapCalendarRow(row: Record<string, any>): CalendarEvent {
  return {
    id: Number(row.id),
    title: String(row.title || ''),
    event_date: String(row.event_date || ''),
    start_time: String(row.start_time || '18:00'),
    end_time: String(row.end_time || '20:00'),
    location: String(row.location || ''),
    description: String(row.description || ''),
    category: (row.category || 'service') as CalendarEventCategory,
    service_plan_id:
      row.service_plan_id !== null && row.service_plan_id !== undefined
        ? Number(row.service_plan_id)
        : null,
    service_plan_name: row.service_plan_name ? String(row.service_plan_name) : null,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

export function listCalendarEvents(filters?: {
  q?: string;
  category?: CalendarEventCategory | 'all';
  fromDate?: string;
  toDate?: string;
}): CalendarEvent[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT ce.*, sp.name AS service_plan_name
       FROM calendar_events ce
       LEFT JOIN service_plans sp ON sp.id = ce.service_plan_id
       ORDER BY ce.event_date ASC, ce.start_time ASC, ce.id ASC`
    )
    .all() as Array<Record<string, any>>;

  let events = rows.map(mapCalendarRow);
  if (filters?.category && filters.category !== 'all') {
    events = events.filter((e) => e.category === filters.category);
  }
  if (filters?.fromDate) {
    events = events.filter((e) => e.event_date >= filters.fromDate!);
  }
  if (filters?.toDate) {
    events = events.filter((e) => e.event_date <= filters.toDate!);
  }
  if (filters?.q && filters.q.trim()) {
    const q = filters.q.trim().toLowerCase();
    events = events.filter((e) =>
      `${e.title} ${e.location} ${e.description} ${e.category} ${e.service_plan_name || ''}`
        .toLowerCase()
        .includes(q)
    );
  }
  return events;
}

export function getUpcomingCalendarEvents(limit = 6, fromDate = new Date().toISOString().slice(0, 10)): CalendarEvent[] {
  const events = listCalendarEvents({ fromDate });
  return events.slice(0, limit);
}

export function createCalendarEvent(input: {
  title: string;
  event_date: string;
  start_time?: string;
  end_time?: string;
  location?: string;
  description?: string;
  category?: CalendarEventCategory;
  service_plan_id?: number | null;
}): CalendarEvent {
  const title = (input.title || '').trim();
  const eventDate = (input.event_date || '').trim();
  if (!title) throw new Error('Event title is required');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
    throw new Error('Event date must be formatted as YYYY-MM-DD');
  }
  const db = getDb();
  const res = db
    .prepare(
      `INSERT INTO calendar_events
       (title, event_date, start_time, end_time, location, description, category, service_plan_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      title,
      eventDate,
      (input.start_time || '18:00').trim(),
      (input.end_time || '20:00').trim(),
      (input.location || '').trim(),
      (input.description || '').trim(),
      input.category || 'service',
      input.service_plan_id ?? null
    );
  return listCalendarEvents().find((e) => e.id === Number(res.lastInsertRowid))!;
}

export function updateCalendarEvent(
  id: number,
  updates: Partial<{
    title: string;
    event_date: string;
    start_time: string;
    end_time: string;
    location: string;
    description: string;
    category: CalendarEventCategory;
    service_plan_id: number | null;
  }>
): CalendarEvent {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM calendar_events WHERE id = ?').get(id) as
    | Record<string, any>
    | undefined;
  if (!existing) throw new Error('Calendar event not found');

  const title = updates.title !== undefined ? updates.title.trim() || String(existing.title) : String(existing.title);
  const eventDate = updates.event_date !== undefined ? updates.event_date.trim() : String(existing.event_date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
    throw new Error('Event date must be formatted as YYYY-MM-DD');
  }

  db.prepare(
    `UPDATE calendar_events
     SET title = ?, event_date = ?, start_time = ?, end_time = ?, location = ?,
         description = ?, category = ?, service_plan_id = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    title,
    eventDate,
    updates.start_time !== undefined ? updates.start_time : existing.start_time,
    updates.end_time !== undefined ? updates.end_time : existing.end_time,
    updates.location !== undefined ? updates.location : existing.location,
    updates.description !== undefined ? updates.description : existing.description,
    updates.category !== undefined ? updates.category : existing.category,
    updates.service_plan_id !== undefined ? updates.service_plan_id : existing.service_plan_id,
    id
  );
  return listCalendarEvents().find((e) => e.id === id)!;
}

export function deleteCalendarEvent(id: number): void {
  getDb().prepare('DELETE FROM calendar_events WHERE id = ?').run(id);
}

export function exportCalendarIcs(): string {
  return serializeCalendarEventsToIcs(listCalendarEvents());
}

export function importCalendarPayload(content: string, format: 'ics' | 'json'): { importedCount: number; events: CalendarEvent[] } {
  const created: CalendarEvent[] = [];
  if (format === 'ics') {
    const parsed = parseIcsEvents(content);
    for (const ev of parsed) {
      created.push(createCalendarEvent(ev));
    }
    return { importedCount: created.length, events: created };
  }
  const json = JSON.parse(content);
  const list = Array.isArray(json) ? json : Array.isArray(json?.events) ? json.events : null;
  if (!list) throw new Error('Invalid JSON calendar payload: expected array or { events: [...] }');
  for (const item of list) {
    if (!item?.title || !item?.event_date) continue;
    created.push(
      createCalendarEvent({
        title: String(item.title),
        event_date: String(item.event_date),
        start_time: item.start_time ? String(item.start_time) : '18:00',
        end_time: item.end_time ? String(item.end_time) : '20:00',
        location: item.location ? String(item.location) : '',
        description: item.description ? String(item.description) : '',
        category: item.category || 'service',
      })
    );
  }
  return { importedCount: created.length, events: created };
}

// ============================================================
// 4. ANNOUNCEMENTS SYSTEM
// ============================================================

function mapAnnouncementRow(row: Record<string, any>): AnnouncementItem {
  return {
    id: Number(row.id),
    title: String(row.title || ''),
    body: String(row.body || ''),
    event_date: String(row.event_date || ''),
    media_id: row.media_id !== null && row.media_id !== undefined ? Number(row.media_id) : null,
    image_url: String(row.image_url || ''),
    display_duration_sec: Number(row.display_duration_sec || 15),
    layout_preset: (row.layout_preset || 'classic_card') as AnnouncementLayoutPreset,
    target_service_plan_id:
      row.target_service_plan_id !== null && row.target_service_plan_id !== undefined
        ? Number(row.target_service_plan_id)
        : null,
    is_active: Boolean(Number(row.is_active ?? 1)),
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

export function listAnnouncements(): AnnouncementItem[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM announcements ORDER BY updated_at DESC, id DESC')
    .all() as Array<Record<string, any>>;
  return rows.map(mapAnnouncementRow);
}

export function getAnnouncementById(id: number): AnnouncementItem | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM announcements WHERE id = ?').get(id) as
    | Record<string, any>
    | undefined;
  return row ? mapAnnouncementRow(row) : null;
}

export function createAnnouncement(input: {
  title: string;
  body?: string;
  event_date?: string;
  media_id?: number | null;
  image_url?: string;
  display_duration_sec?: number;
  layout_preset?: AnnouncementLayoutPreset;
  target_service_plan_id?: number | null;
  is_active?: boolean;
}): AnnouncementItem {
  const title = (input.title || '').trim();
  if (!title) throw new Error('Announcement title is required');
  const db = getDb();
  const imageUrl =
    input.image_url?.trim() || (input.media_id ? `/api/media/${input.media_id}/stream` : '');
  const res = db
    .prepare(
      `INSERT INTO announcements
       (title, body, event_date, media_id, image_url, display_duration_sec, layout_preset, target_service_plan_id, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      title,
      (input.body || '').trim(),
      (input.event_date || '').trim(),
      input.media_id ?? null,
      imageUrl,
      Math.max(3, Math.min(300, Number(input.display_duration_sec || 15))),
      input.layout_preset || 'classic_card',
      input.target_service_plan_id ?? null,
      input.is_active === false ? 0 : 1
    );
  return getAnnouncementById(Number(res.lastInsertRowid))!;
}

export function updateAnnouncement(
  id: number,
  updates: Partial<{
    title: string;
    body: string;
    event_date: string;
    media_id: number | null;
    image_url: string;
    display_duration_sec: number;
    layout_preset: AnnouncementLayoutPreset;
    target_service_plan_id: number | null;
    is_active: boolean;
  }>
): AnnouncementItem {
  const existing = getAnnouncementById(id);
  if (!existing) throw new Error('Announcement not found');
  const db = getDb();
  const mediaId = updates.media_id !== undefined ? updates.media_id : existing.media_id;
  const imageUrl =
    updates.image_url !== undefined
      ? updates.image_url.trim()
      : mediaId && mediaId !== existing.media_id
      ? `/api/media/${mediaId}/stream`
      : existing.image_url;

  db.prepare(
    `UPDATE announcements
     SET title = ?, body = ?, event_date = ?, media_id = ?, image_url = ?,
         display_duration_sec = ?, layout_preset = ?, target_service_plan_id = ?, is_active = ?,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    updates.title !== undefined ? updates.title.trim() || existing.title : existing.title,
    updates.body !== undefined ? updates.body.trim() : existing.body,
    updates.event_date !== undefined ? updates.event_date.trim() : existing.event_date,
    mediaId,
    imageUrl,
    updates.display_duration_sec !== undefined
      ? Math.max(3, Math.min(300, Number(updates.display_duration_sec)))
      : existing.display_duration_sec,
    updates.layout_preset || existing.layout_preset,
    updates.target_service_plan_id !== undefined
      ? updates.target_service_plan_id
      : existing.target_service_plan_id,
    updates.is_active !== undefined ? (updates.is_active ? 1 : 0) : existing.is_active ? 1 : 0,
    id
  );
  return getAnnouncementById(id)!;
}

export function duplicateAnnouncement(id: number): AnnouncementItem {
  const existing = getAnnouncementById(id);
  if (!existing) throw new Error('Announcement not found');
  return createAnnouncement({
    title: `${existing.title} (Copy)`,
    body: existing.body,
    event_date: existing.event_date,
    media_id: existing.media_id,
    image_url: existing.image_url,
    display_duration_sec: existing.display_duration_sec,
    layout_preset: existing.layout_preset,
    target_service_plan_id: existing.target_service_plan_id,
    is_active: existing.is_active,
  });
}

export function deleteAnnouncement(id: number): void {
  getDb().prepare('DELETE FROM announcements WHERE id = ?').run(id);
}

export function buildAnnouncementSlide(item: AnnouncementItem, idPrefix = 'ann'): PresentationSlide {
  const dir = /[\u0600-\u06FF]/.test(`${item.title} ${item.body}`) ? 'rtl' : 'ltr';
  return {
    id: `${idPrefix}-${item.id}-${Date.now().toString(36)}`,
    itemType: 'announcement',
    title: item.title,
    subtitle: item.event_date || (dir === 'rtl' ? 'إعلان كنسي' : 'Church Announcement'),
    body: item.body || item.title,
    direction: dir,
    reference: item.event_date ? `${item.title} · ${item.event_date}` : item.title,
    label: dir === 'rtl' ? 'إعلانات الكنيسة' : 'Announcements',
    imageUrl: item.image_url || undefined,
    announcementLayout: item.layout_preset,
    announcementDate: item.event_date || undefined,
  };
}

// ============================================================
// 5. PRESENTATION TEMPLATES
// ============================================================

function mapTemplateRow(row: Record<string, any>): PresentationTemplateRecord {
  return {
    id: Number(row.id),
    name: String(row.name || ''),
    category: (row.category || 'custom') as PresentationTemplateCategory,
    is_builtin: Boolean(Number(row.is_builtin || 0)),
    config: safeParseJson<Partial<PresentationTheme>>(row.config_json, {}),
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

export function listPresentationTemplates(): PresentationTemplateRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM presentation_templates ORDER BY is_builtin DESC, id ASC')
    .all() as Array<Record<string, any>>;
  return rows.map(mapTemplateRow);
}

export function getPresentationTemplateById(id: number): PresentationTemplateRecord | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM presentation_templates WHERE id = ?').get(id) as
    | Record<string, any>
    | undefined;
  return row ? mapTemplateRow(row) : null;
}

export function createPresentationTemplate(input: {
  name: string;
  category?: PresentationTemplateCategory;
  config: Partial<PresentationTheme>;
}): PresentationTemplateRecord {
  const name = (input.name || '').trim();
  if (!name) throw new Error('Template name is required');
  const db = getDb();
  const res = db
    .prepare(
      'INSERT INTO presentation_templates (name, category, is_builtin, config_json) VALUES (?, ?, 0, ?)'
    )
    .run(name, input.category || 'custom', JSON.stringify(input.config || {}));
  return getPresentationTemplateById(Number(res.lastInsertRowid))!;
}

export function updatePresentationTemplate(
  id: number,
  updates: { name?: string; category?: PresentationTemplateCategory; config?: Partial<PresentationTheme> }
): PresentationTemplateRecord {
  const existing = getPresentationTemplateById(id);
  if (!existing) throw new Error('Template not found');
  const db = getDb();
  db.prepare(
    `UPDATE presentation_templates
     SET name = ?, category = ?, config_json = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    updates.name !== undefined ? updates.name.trim() || existing.name : existing.name,
    updates.category || existing.category,
    JSON.stringify(updates.config ? { ...existing.config, ...updates.config } : existing.config),
    id
  );
  return getPresentationTemplateById(id)!;
}

export function deletePresentationTemplate(id: number): void {
  const existing = getPresentationTemplateById(id);
  if (!existing) return;
  if (existing.is_builtin) {
    throw new Error('Built-in presentation templates cannot be deleted');
  }
  getDb().prepare('DELETE FROM presentation_templates WHERE id = ?').run(id);
}

// ============================================================
// 6. REAL SQLITE REPORTS & ANALYTICS
// ============================================================

export function getChurchlyReports(): ChurchlyReportsData {
  const db = getDb();

  const totalPlans = (db.prepare('SELECT COUNT(*) AS c FROM service_plans').get() as { c: number }).c;
  const draftCount = (
    db.prepare("SELECT COUNT(*) AS c FROM service_plans WHERE status = 'draft'").get() as { c: number }
  ).c;
  const preparedCount = (
    db.prepare("SELECT COUNT(*) AS c FROM service_plans WHERE status = 'prepared'").get() as { c: number }
  ).c;
  const completedHistoryCount = (
    db.prepare('SELECT COUNT(*) AS c FROM service_history').get() as { c: number }
  ).c;
  const totalDurRow = db
    .prepare('SELECT COALESCE(SUM(total_duration_sec), 0) AS s FROM service_plans')
    .get() as { s: number };
  const totalPlannedMinutes = Math.round(Number(totalDurRow.s || 0) / 60);
  const averageServiceMinutes =
    totalPlans > 0 ? Math.round(totalPlannedMinutes / totalPlans) : 0;

  const topHymns = db
    .prepare(
      `SELECT id, title, category, language, use_count, last_used_at
       FROM hymns
       WHERE use_count > 0 OR last_used_at IS NOT NULL
       ORDER BY use_count DESC, last_used_at DESC
       LIMIT 10`
    )
    .all() as unknown as ChurchlyReportsData['topHymns'];

  const topBiblePassages = db
    .prepare(
      `SELECT ref_label, book_code, chapter, verse_start, verse_end, translation_code,
              COUNT(*) AS usage_count, MAX(presented_at) AS last_used_at
       FROM bible_usage_history
       GROUP BY book_code, chapter, verse_start, verse_end, translation_code
       ORDER BY usage_count DESC, last_used_at DESC
       LIMIT 10`
    )
    .all() as unknown as ChurchlyReportsData['topBiblePassages'];

  const recentMedia = db
    .prepare(
      `SELECT id, title, media_type, use_count, last_opened_at
       FROM media_items
       WHERE last_opened_at IS NOT NULL OR use_count > 0
       ORDER BY COALESCE(last_opened_at, updated_at) DESC, use_count DESC
       LIMIT 10`
    )
    .all() as unknown as ChurchlyReportsData['recentMedia'];

  const upcomingEvents = getUpcomingCalendarEvents(8);
  const recentServices = listServiceHistory('', 8);

  const hymnsTotal = (db.prepare('SELECT COUNT(*) AS c FROM hymns').get() as { c: number }).c;
  const mediaTotal = (db.prepare('SELECT COUNT(*) AS c FROM media_items').get() as { c: number }).c;
  const announcementsTotal = (
    db.prepare('SELECT COUNT(*) AS c FROM announcements').get() as { c: number }
  ).c;
  const templatesTotal = (
    db.prepare('SELECT COUNT(*) AS c FROM presentation_templates').get() as { c: number }
  ).c;
  const calendarEventsTotal = (
    db.prepare('SELECT COUNT(*) AS c FROM calendar_events').get() as { c: number }
  ).c;
  const presentationsLogged = (
    db.prepare('SELECT COUNT(*) AS c FROM presentation_history').get() as { c: number }
  ).c;

  return {
    generatedAt: new Date().toISOString(),
    services: {
      totalPlans,
      draftCount,
      preparedCount,
      completedHistoryCount,
      totalPlannedMinutes,
      averageServiceMinutes,
    },
    topHymns,
    topBiblePassages,
    recentMedia,
    upcomingEvents,
    recentServices,
    counts: {
      hymnsTotal,
      mediaTotal,
      announcementsTotal,
      templatesTotal,
      calendarEventsTotal,
      presentationsLogged,
    },
  };
}

// ============================================================
// 7. BACKUP & VALIDATED RESTORE ENGINE
// ============================================================

function ensureBackupEcosystemTables(db: ReturnType<typeof getDb>): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS connect_publications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id INTEGER NOT NULL DEFAULT 0,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      reference TEXT NOT NULL DEFAULT '',
      media_url TEXT NOT NULL DEFAULT '',
      event_date TEXT NOT NULL DEFAULT '',
      is_published INTEGER NOT NULL DEFAULT 1,
      published_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_connect_pub_entity
      ON connect_publications(entity_type, entity_id);

    CREATE TABLE IF NOT EXISTS connect_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'general',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS bible_verse_highlights (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      translation TEXT NOT NULL DEFAULT 'SVD',
      book_code TEXT NOT NULL,
      chapter INTEGER NOT NULL,
      verse INTEGER NOT NULL,
      color TEXT NOT NULL DEFAULT 'pink',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(translation, book_code, chapter, verse)
    );

    CREATE TABLE IF NOT EXISTS bible_study_collections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      topic TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS bible_study_collection_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      collection_id INTEGER NOT NULL,
      translation TEXT NOT NULL DEFAULT 'SVD',
      book_code TEXT NOT NULL,
      chapter INTEGER NOT NULL,
      verse_start INTEGER NOT NULL,
      verse_end INTEGER NOT NULL,
      verse_text TEXT NOT NULL DEFAULT '',
      study_note TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (collection_id) REFERENCES bible_study_collections(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS church_rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      output_profile TEXT NOT NULL DEFAULT 'projector_16_9',
      sync_mode TEXT NOT NULL DEFAULT 'independent',
      is_primary INTEGER NOT NULL DEFAULT 0,
      last_seen_at TEXT,
      state_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS ecosystem_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      template_kind TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL,
      schema_version TEXT NOT NULL DEFAULT 'churchly-template-v1',
      checksum TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

function computeBundleDataChecksum(data: ChurchlyBackupBundle['data']): string {
  return crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

export function exportFullBackupBundle(): ChurchlyBackupBundle {
  const db = getDb();
  ensureBackupEcosystemTables(db);
  const data: ChurchlyBackupBundle['data'] = {
    app_settings: db.prepare('SELECT key, value FROM app_settings').all() as Array<{
      key: string;
      value: string;
    }>,
    service_plans: db.prepare('SELECT * FROM service_plans').all() as Array<Record<string, unknown>>,
    service_history: db.prepare('SELECT * FROM service_history').all() as Array<
      Record<string, unknown>
    >,
    calendar_events: db.prepare('SELECT * FROM calendar_events').all() as Array<
      Record<string, unknown>
    >,
    announcements: db.prepare('SELECT * FROM announcements').all() as Array<
      Record<string, unknown>
    >,
    presentation_templates: db.prepare('SELECT * FROM presentation_templates').all() as Array<
      Record<string, unknown>
    >,
    bible_usage_history: db.prepare('SELECT * FROM bible_usage_history').all() as Array<
      Record<string, unknown>
    >,
    favorite_verses: db.prepare('SELECT * FROM favorite_verses').all() as Array<
      Record<string, unknown>
    >,
    verse_collections: db.prepare('SELECT * FROM verse_collections').all() as Array<
      Record<string, unknown>
    >,
    verse_collection_items: db.prepare('SELECT * FROM verse_collection_items').all() as Array<
      Record<string, unknown>
    >,
    custom_hymns: db.prepare('SELECT * FROM hymns').all() as Array<Record<string, unknown>>,
    connect_publications: db
      .prepare('SELECT * FROM connect_publications')
      .all() as Array<Record<string, unknown>>,
    connect_notifications: db
      .prepare('SELECT * FROM connect_notifications')
      .all() as Array<Record<string, unknown>>,
    bible_verse_highlights: db
      .prepare('SELECT * FROM bible_verse_highlights')
      .all() as Array<Record<string, unknown>>,
    bible_study_collections: db
      .prepare('SELECT * FROM bible_study_collections')
      .all() as Array<Record<string, unknown>>,
    bible_study_collection_items: db
      .prepare('SELECT * FROM bible_study_collection_items')
      .all() as Array<Record<string, unknown>>,
    church_rooms: db.prepare('SELECT * FROM church_rooms').all() as Array<Record<string, unknown>>,
    ecosystem_templates: db
      .prepare('SELECT * FROM ecosystem_templates')
      .all() as Array<Record<string, unknown>>,
  };

  const mediaCount = (db.prepare('SELECT COUNT(*) AS c FROM media_items').get() as { c: number }).c;

  return {
    format: 'churchly-backup-v1',
    version: 1,
    exportedAt: new Date().toISOString(),
    checksumSha256: computeBundleDataChecksum(data),
    counts: {
      service_plans: data.service_plans.length,
      service_history: data.service_history.length,
      calendar_events: data.calendar_events.length,
      announcements: data.announcements.length,
      presentation_templates: data.presentation_templates.length,
      hymns: data.custom_hymns.length,
      bible_usage_history: data.bible_usage_history.length,
      favorite_verses: data.favorite_verses.length,
      verse_collections: data.verse_collections.length,
      media_items: mediaCount,
      app_settings: data.app_settings.length,
      connect_publications: data.connect_publications?.length || 0,
      connect_notifications: data.connect_notifications?.length || 0,
      bible_verse_highlights: data.bible_verse_highlights?.length || 0,
      bible_study_collections: data.bible_study_collections?.length || 0,
      church_rooms: data.church_rooms?.length || 0,
      ecosystem_templates: data.ecosystem_templates?.length || 0,
    },
    data,
  };
}

export function createBackupSnapshot(backupType: 'manual' | 'auto' | 'pre_restore' = 'manual'): BackupSnapshotRecord {
  ensureBackupsDir();
  const bundle = exportFullBackupBundle();
  const jsonText = JSON.stringify(bundle, null, 2);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `churchly_${backupType}_${stamp}.churchly.json`;
  const targetPath = path.join(getBackupsDir(), filename);
  fs.writeFileSync(targetPath, jsonText, 'utf8');
  const sizeBytes = fs.statSync(targetPath).size;

  const db = getDb();
  const res = db
    .prepare(
      `INSERT INTO backup_snapshots (filename, backup_type, size_bytes, summary_json, checksum)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(filename, backupType, sizeBytes, JSON.stringify(bundle.counts), bundle.checksumSha256);

  db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('last_backup_at', ?)").run(
    new Date().toISOString()
  );

  const row = db
    .prepare('SELECT * FROM backup_snapshots WHERE id = ?')
    .get(res.lastInsertRowid) as Record<string, any>;
  return {
    id: Number(row.id),
    filename: String(row.filename),
    backup_type: row.backup_type as BackupSnapshotRecord['backup_type'],
    size_bytes: Number(row.size_bytes),
    summary: safeParseJson<Record<string, number>>(row.summary_json, {}),
    checksum: String(row.checksum),
    created_at: String(row.created_at),
  };
}

export function listBackupSnapshots(): BackupSnapshotRecord[] {
  ensureBackupsDir();
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM backup_snapshots ORDER BY created_at DESC, id DESC LIMIT 30')
    .all() as Array<Record<string, any>>;
  return rows.map((row) => ({
    id: Number(row.id),
    filename: String(row.filename),
    backup_type: row.backup_type as BackupSnapshotRecord['backup_type'],
    size_bytes: Number(row.size_bytes),
    summary: safeParseJson<Record<string, number>>(row.summary_json, {}),
    checksum: String(row.checksum),
    created_at: String(row.created_at),
  }));
}

export function getBackupSnapshotFilePath(filename: string): string | null {
  ensureBackupsDir();
  const clean = path.basename(filename || '');
  if (!clean || clean !== filename) return null;
  const backupsDir = getBackupsDir();
  const abs = path.resolve(backupsDir, clean);
  if (!abs.startsWith(backupsDir + path.sep)) return null;
  return fs.existsSync(abs) ? abs : null;
}

export function deleteBackupSnapshot(filename: string): boolean {
  ensureBackupsDir();
  const clean = path.basename(filename || '');
  if (!clean || clean !== filename) return false;
  const backupsDir = getBackupsDir();
  const abs = path.resolve(backupsDir, clean);
  if (!abs.startsWith(backupsDir + path.sep)) return false;
  let removed = false;
  if (fs.existsSync(abs)) {
    fs.unlinkSync(abs);
    removed = true;
  }
  const db = getDb();
  const res = db.prepare('DELETE FROM backup_snapshots WHERE filename = ?').run(clean);
  return removed || Number(res.changes || 0) > 0;
}

export function validateBackupBuffer(buffer: Buffer, filename = ''): BackupValidationPreview {
  if (!buffer || buffer.length < 32) {
    return {
      valid: false,
      kind: 'unknown',
      warnings: [],
      error: 'Backup file is empty or too small.',
    };
  }

  // Check SQLite header + real integrity_check & foreign_key_check in isolated temp file
  const header16 = buffer.subarray(0, 16).toString('utf8');
  if (header16.startsWith('SQLite format 3')) {
    if (buffer.length < 1024) {
      return {
        valid: false,
        kind: 'sqlite_db',
        warnings: [],
        error: 'SQLite file is truncated or incomplete.',
      };
    }
    const tmpPath = path.join(
      os.tmpdir(),
      `churchly_val_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.db`
    );
    try {
      fs.writeFileSync(tmpPath, buffer);
      const probe = new DatabaseSync(tmpPath, { readOnly: true });
      try {
        const integrityRows = probe.prepare('PRAGMA integrity_check').all() as Array<{ integrity_check?: string }>;
        if (integrityRows.length !== 1 || integrityRows[0]?.integrity_check !== 'ok') {
          return {
            valid: false,
            kind: 'sqlite_db',
            warnings: [],
            error: `SQLite integrity check failed: ${integrityRows.map((r) => r.integrity_check).join(', ') || 'corrupt'}`,
          };
        }
        const fkRows = probe.prepare('PRAGMA foreign_key_check').all() as Array<unknown>;
        if (fkRows.length > 0) {
          return {
            valid: false,
            kind: 'sqlite_db',
            warnings: [],
            error: `SQLite foreign key check failed (${fkRows.length} violation(s)).`,
          };
        }
        const hasBooks = probe
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='books'")
          .get();
        if (!hasBooks) {
          return {
            valid: false,
            kind: 'sqlite_db',
            warnings: [],
            error: 'Uploaded SQLite file is missing required Churchly Bible/Hymns tables.',
          };
        }
        const books = Number((probe.prepare('SELECT COUNT(*) AS c FROM books').get() as { c?: number })?.c || 0);
        const verses = Number((probe.prepare('SELECT COUNT(*) AS c FROM verses').get() as { c?: number })?.c || 0);
        const hymns = Number((probe.prepare('SELECT COUNT(*) AS c FROM hymns').get() as { c?: number })?.c || 0);
        return {
          valid: true,
          kind: 'sqlite_db',
          counts: { size_bytes: buffer.length, books, verses, hymns },
          warnings: [
            'Restoring a SQLite .db file replaces the full database after taking an automatic safety snapshot.',
          ],
        };
      } finally {
        probe.close();
      }
    } catch (err) {
      return {
        valid: false,
        kind: 'sqlite_db',
        warnings: [],
        error: `SQLite validation failed: ${(err as Error).message || 'corrupt database'}`,
      };
    } finally {
      if (fs.existsSync(tmpPath)) {
        try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
      }
    }
  }

  // Check JSON bundle
  try {
    const parsed = JSON.parse(buffer.toString('utf8')) as Partial<ChurchlyBackupBundle>;
    if (parsed.format !== 'churchly-backup-v1' || parsed.version !== 1 || !parsed.data) {
      return {
        valid: false,
        kind: 'json_bundle',
        warnings: [],
        error: `Unsupported or invalid Churchly backup structure (${filename || 'uploaded file'}).`,
      };
    }
    const expectedChecksum = computeBundleDataChecksum(parsed.data);
    const checksumValid = expectedChecksum === parsed.checksumSha256;
    if (!checksumValid) {
      return {
        valid: false,
        kind: 'json_bundle',
        checksumValid: false,
        warnings: [],
        error: 'Backup integrity checksum mismatch — file may be corrupted or modified.',
      };
    }

    const counts: Record<string, number> = {
      service_plans: Array.isArray(parsed.data.service_plans) ? parsed.data.service_plans.length : 0,
      service_history: Array.isArray(parsed.data.service_history)
        ? parsed.data.service_history.length
        : 0,
      calendar_events: Array.isArray(parsed.data.calendar_events)
        ? parsed.data.calendar_events.length
        : 0,
      announcements: Array.isArray(parsed.data.announcements) ? parsed.data.announcements.length : 0,
      presentation_templates: Array.isArray(parsed.data.presentation_templates)
        ? parsed.data.presentation_templates.length
        : 0,
      favorite_verses: Array.isArray(parsed.data.favorite_verses)
        ? parsed.data.favorite_verses.length
        : 0,
      app_settings: Array.isArray(parsed.data.app_settings) ? parsed.data.app_settings.length : 0,
    };
    if (Array.isArray(parsed.data.connect_publications)) {
      counts.connect_publications = parsed.data.connect_publications.length;
    }
    if (Array.isArray(parsed.data.bible_verse_highlights)) {
      counts.bible_verse_highlights = parsed.data.bible_verse_highlights.length;
    }
    if (Array.isArray(parsed.data.bible_study_collections)) {
      counts.bible_study_collections = parsed.data.bible_study_collections.length;
    }
    if (Array.isArray(parsed.data.church_rooms)) {
      counts.church_rooms = parsed.data.church_rooms.length;
    }
    if (Array.isArray(parsed.data.ecosystem_templates)) {
      counts.ecosystem_templates = parsed.data.ecosystem_templates.length;
    }

    return {
      valid: true,
      kind: 'json_bundle',
      checksumValid: true,
      exportedAt: parsed.exportedAt,
      counts,
      warnings: [
        'Bible translations (SVD & WEB) are preserved; operational tables (service plans, calendar, announcements, templates, favorites, highlights, study collections, rooms, Connect publications, settings) will be restored.',
      ],
    };
  } catch {
    return {
      valid: false,
      kind: 'unknown',
      warnings: [],
      error: 'File is neither a valid Churchly JSON backup nor a SQLite 3 database.',
    };
  }
}

export function restoreValidatedBackupBuffer(params: {
  buffer: Buffer;
  filename?: string;
  confirmOverwrite: boolean;
}): { ok: true; kind: 'json_bundle' | 'sqlite_db'; restoredCounts: Record<string, number> } {
  if (!params.confirmOverwrite) {
    throw new Error('Explicit confirmation (confirmOverwrite: true) is required before restoring.');
  }

  const check = validateBackupBuffer(params.buffer, params.filename);
  if (!check.valid || (check.kind !== 'json_bundle' && check.kind !== 'sqlite_db')) {
    throw new Error(check.error || 'Backup validation failed');
  }

  // Always create pre-restore safety snapshot first
  try {
    createBackupSnapshot('pre_restore');
  } catch {
    // proceed even if snapshot log failed, also backup raw file below
  }

  if (check.kind === 'sqlite_db') {
    replaceDatabaseFile(params.buffer);
    return { ok: true, kind: 'sqlite_db', restoredCounts: check.counts || {} };
  }

  const dbPath = getDbPath();
  const defaultPreRestoreBak = `${dbPath}.pre-restore.bak`;
  const preRestoreBak = fs.existsSync(defaultPreRestoreBak)
    ? `${dbPath}.pre-restore-${Date.now()}-${process.pid}.bak`
    : defaultPreRestoreBak;
  if (fs.existsSync(dbPath)) {
    fs.copyFileSync(dbPath, preRestoreBak);
  }

  const bundle = JSON.parse(params.buffer.toString('utf8')) as ChurchlyBackupBundle;
  const db = getDb();
  ensureBackupEcosystemTables(db);
  const data = bundle.data;

  db.exec('BEGIN IMMEDIATE;');
  try {
    db.exec(`
      DELETE FROM service_plans;
      DELETE FROM service_history;
      DELETE FROM calendar_events;
      DELETE FROM announcements;
      DELETE FROM presentation_templates WHERE is_builtin = 0;
      DELETE FROM bible_usage_history;
      DELETE FROM favorite_verses;
      DELETE FROM verse_collection_items;
      DELETE FROM verse_collections;
    `);
    if (Array.isArray(data.connect_publications)) db.exec('DELETE FROM connect_publications;');
    if (Array.isArray(data.connect_notifications)) db.exec('DELETE FROM connect_notifications;');
    if (Array.isArray(data.bible_verse_highlights)) db.exec('DELETE FROM bible_verse_highlights;');
    if (Array.isArray(data.bible_study_collection_items)) {
      db.exec('DELETE FROM bible_study_collection_items;');
    }
    if (Array.isArray(data.bible_study_collections)) db.exec('DELETE FROM bible_study_collections;');
    if (Array.isArray(data.church_rooms) && data.church_rooms.length > 0) {
      db.exec('DELETE FROM church_rooms;');
    }
    if (Array.isArray(data.ecosystem_templates)) db.exec('DELETE FROM ecosystem_templates;');

    const insSetting = db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)');
    for (const s of data.app_settings || []) {
      if (s?.key) insSetting.run(String(s.key), String(s.value ?? ''));
    }

    const insPlan = db.prepare(
      `INSERT INTO service_plans
       (id, name, theme_topic, notes, status, is_template, scheduled_date, total_duration_sec, sections_json, items_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const p of data.service_plans || []) {
      insPlan.run(
        Number(p.id),
        String(p.name || 'Service Plan'),
        String(p.theme_topic || ''),
        String(p.notes || ''),
        String(p.status || 'prepared'),
        Number(p.is_template || 0),
        String(p.scheduled_date || ''),
        Number(p.total_duration_sec || 0),
        String(p.sections_json || '[]'),
        String(p.items_json || '[]'),
        String(p.created_at || new Date().toISOString()),
        String(p.updated_at || new Date().toISOString())
      );
    }

    const insHist = db.prepare(
      `INSERT INTO service_history
       (id, service_plan_id, title, scheduled_date, completed_at, total_duration_sec, sections_json, status, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const h of data.service_history || []) {
      insHist.run(
        Number(h.id),
        h.service_plan_id !== null && h.service_plan_id !== undefined ? Number(h.service_plan_id) : null,
        String(h.title || 'Service'),
        String(h.scheduled_date || ''),
        String(h.completed_at || new Date().toISOString()),
        Number(h.total_duration_sec || 0),
        String(h.sections_json || '[]'),
        String(h.status || 'completed'),
        String(h.notes || ''),
        String(h.created_at || new Date().toISOString())
      );
    }

    const insEv = db.prepare(
      `INSERT INTO calendar_events
       (id, title, event_date, start_time, end_time, location, description, category, service_plan_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const ev of data.calendar_events || []) {
      insEv.run(
        Number(ev.id),
        String(ev.title || 'Event'),
        String(ev.event_date || '2026-01-01'),
        String(ev.start_time || '18:00'),
        String(ev.end_time || '20:00'),
        String(ev.location || ''),
        String(ev.description || ''),
        String(ev.category || 'service'),
        ev.service_plan_id !== null && ev.service_plan_id !== undefined ? Number(ev.service_plan_id) : null,
        String(ev.created_at || new Date().toISOString()),
        String(ev.updated_at || new Date().toISOString())
      );
    }

    const insAnn = db.prepare(
      `INSERT INTO announcements
       (id, title, body, event_date, media_id, image_url, display_duration_sec, layout_preset, target_service_plan_id, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const a of data.announcements || []) {
      insAnn.run(
        Number(a.id),
        String(a.title || 'Announcement'),
        String(a.body || ''),
        String(a.event_date || ''),
        a.media_id !== null && a.media_id !== undefined ? Number(a.media_id) : null,
        String(a.image_url || ''),
        Number(a.display_duration_sec || 15),
        String(a.layout_preset || 'classic_card'),
        a.target_service_plan_id !== null && a.target_service_plan_id !== undefined
          ? Number(a.target_service_plan_id)
          : null,
        Number(a.is_active ?? 1),
        String(a.created_at || new Date().toISOString()),
        String(a.updated_at || new Date().toISOString())
      );
    }

    const insTpl = db.prepare(
      `INSERT INTO presentation_templates (name, category, is_builtin, config_json, created_at, updated_at)
       VALUES (?, ?, 0, ?, ?, ?)`
    );
    for (const tpl of data.presentation_templates || []) {
      if (Number(tpl.is_builtin || 0) === 1) continue;
      insTpl.run(
        String(tpl.name || 'Custom Template'),
        String(tpl.category || 'custom'),
        String(tpl.config_json || '{}'),
        String(tpl.created_at || new Date().toISOString()),
        String(tpl.updated_at || new Date().toISOString())
      );
    }

    const insUsage = db.prepare(
      `INSERT INTO bible_usage_history
       (translation_code, book_code, chapter, verse_start, verse_end, ref_label, source_trigger, presented_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const u of data.bible_usage_history || []) {
      insUsage.run(
        String(u.translation_code || 'SVD'),
        String(u.book_code || 'GEN'),
        Number(u.chapter || 1),
        Number(u.verse_start || 1),
        Number(u.verse_end || 1),
        String(u.ref_label || ''),
        String(u.source_trigger || 'manual'),
        String(u.presented_at || new Date().toISOString())
      );
    }

    const insFav = db.prepare(
      `INSERT OR IGNORE INTO favorite_verses (translation_code, book_code, chapter, verse, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const f of data.favorite_verses || []) {
      insFav.run(
        String(f.translation_code || 'SVD'),
        String(f.book_code || 'GEN'),
        Number(f.chapter || 1),
        Number(f.verse || 1),
        String(f.note || ''),
        String(f.created_at || new Date().toISOString())
      );
    }

    const insCol = db.prepare(
      'INSERT INTO verse_collections (id, name, description, created_at) VALUES (?, ?, ?, ?)'
    );
    for (const c of data.verse_collections || []) {
      insCol.run(
        Number(c.id),
        String(c.name || 'Collection'),
        String(c.description || ''),
        String(c.created_at || new Date().toISOString())
      );
    }

    const insColItem = db.prepare(
      `INSERT INTO verse_collection_items
       (collection_id, translation_code, book_code, chapter, verse_start, verse_end, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const ci of data.verse_collection_items || []) {
      insColItem.run(
        Number(ci.collection_id),
        String(ci.translation_code || 'SVD'),
        String(ci.book_code || 'GEN'),
        Number(ci.chapter || 1),
        Number(ci.verse_start || 1),
        Number(ci.verse_end || 1),
        Number(ci.sort_order || 0)
      );
    }

    if (Array.isArray(data.connect_publications)) {
      const insPub = db.prepare(
        `INSERT INTO connect_publications
         (id, entity_type, entity_id, title, summary, body, reference, media_url, event_date, is_published, published_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const pub of data.connect_publications) {
        insPub.run(
          Number(pub.id),
          String(pub.entity_type || 'announcement'),
          Number(pub.entity_id || 0),
          String(pub.title || 'Publication'),
          String(pub.summary || ''),
          String(pub.body || ''),
          String(pub.reference || ''),
          String(pub.media_url || ''),
          String(pub.event_date || ''),
          Number(pub.is_published ?? 1),
          String(pub.published_at || new Date().toISOString()),
          String(pub.updated_at || new Date().toISOString())
        );
      }
    }

    if (Array.isArray(data.connect_notifications)) {
      const insNotif = db.prepare(
        `INSERT INTO connect_notifications (id, title, body, channel, created_at)
         VALUES (?, ?, ?, ?, ?)`
      );
      for (const n of data.connect_notifications) {
        insNotif.run(
          Number(n.id),
          String(n.title || ''),
          String(n.body || ''),
          String(n.channel || 'general'),
          String(n.created_at || new Date().toISOString())
        );
      }
    }

    if (Array.isArray(data.bible_verse_highlights)) {
      const insHl = db.prepare(
        `INSERT OR IGNORE INTO bible_verse_highlights
         (id, translation, book_code, chapter, verse, color, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const hl of data.bible_verse_highlights) {
        insHl.run(
          Number(hl.id),
          String(hl.translation || 'SVD'),
          String(hl.book_code || 'GEN'),
          Number(hl.chapter || 1),
          Number(hl.verse || 1),
          String(hl.color || 'pink'),
          String(hl.note || ''),
          String(hl.created_at || new Date().toISOString())
        );
      }
    }

    if (Array.isArray(data.bible_study_collections)) {
      const insSCol = db.prepare(
        `INSERT INTO bible_study_collections (id, name, topic, description, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      for (const sc of data.bible_study_collections) {
        insSCol.run(
          Number(sc.id),
          String(sc.name || 'Study Collection'),
          String(sc.topic || ''),
          String(sc.description || ''),
          String(sc.created_at || new Date().toISOString()),
          String(sc.updated_at || new Date().toISOString())
        );
      }
    }

    if (Array.isArray(data.bible_study_collection_items)) {
      const insSItem = db.prepare(
        `INSERT INTO bible_study_collection_items
         (id, collection_id, translation, book_code, chapter, verse_start, verse_end, verse_text, study_note, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const si of data.bible_study_collection_items) {
        insSItem.run(
          Number(si.id),
          Number(si.collection_id),
          String(si.translation || 'SVD'),
          String(si.book_code || 'GEN'),
          Number(si.chapter || 1),
          Number(si.verse_start || 1),
          Number(si.verse_end || 1),
          String(si.verse_text || ''),
          String(si.study_note || ''),
          Number(si.sort_order || 0),
          String(si.created_at || new Date().toISOString())
        );
      }
    }

    if (Array.isArray(data.church_rooms) && data.church_rooms.length > 0) {
      const insRoom = db.prepare(
        `INSERT INTO church_rooms
         (id, slug, name, location, output_profile, sync_mode, is_primary, last_seen_at, state_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const rm of data.church_rooms) {
        insRoom.run(
          Number(rm.id),
          String(rm.slug || `room-${rm.id}`),
          String(rm.name || 'Room'),
          String(rm.location || ''),
          String(rm.output_profile || 'projector_16_9'),
          String(rm.sync_mode || 'independent'),
          Number(rm.is_primary || 0),
          rm.last_seen_at ? String(rm.last_seen_at) : null,
          String(rm.state_json || '{}'),
          String(rm.created_at || new Date().toISOString()),
          String(rm.updated_at || new Date().toISOString())
        );
      }
    }

    if (Array.isArray(data.ecosystem_templates)) {
      const insEcoTpl = db.prepare(
        `INSERT INTO ecosystem_templates
         (id, template_kind, category, name, description, payload_json, schema_version, checksum, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const et of data.ecosystem_templates) {
        insEcoTpl.run(
          Number(et.id),
          String(et.template_kind || 'presentation'),
          String(et.category || 'general'),
          String(et.name || 'Template'),
          String(et.description || ''),
          String(et.payload_json || '{}'),
          String(et.schema_version || 'churchly-template-v1'),
          String(et.checksum || ''),
          String(et.created_at || new Date().toISOString()),
          String(et.updated_at || new Date().toISOString())
        );
      }
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  return { ok: true, kind: 'json_bundle', restoredCounts: check.counts || {} };
}

// ============================================================
// 8. CHURCH MEMBERS & ATTENDANCE MANAGEMENT
// ============================================================

export function listChurchMembers(filter?: {
  query?: string;
  role?: string;
  ministry?: string;
}): ChurchMemberRecord[] {
  const db = getDb();
  let sql = 'SELECT * FROM church_members WHERE is_active = 1';
  const params: string[] = [];

  if (filter?.role) {
    sql += ' AND role = ?';
    params.push(filter.role);
  }
  if (filter?.ministry) {
    sql += ' AND ministry LIKE ?';
    params.push(`%${filter.ministry}%`);
  }
  if (filter?.query && filter.query.trim()) {
    sql += ' AND (name LIKE ? OR name_ar LIKE ? OR ministry LIKE ? OR role LIKE ? OR notes LIKE ?)';
    const q = `%${filter.query.trim()}%`;
    params.push(q, q, q, q, q);
  }
  sql += ' ORDER BY name ASC';

  const rows = db.prepare(sql).all(...params) as Array<Record<string, any>>;
  return rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name || ''),
    name_ar: String(r.name_ar || ''),
    phone: String(r.phone || ''),
    email: String(r.email || ''),
    role: String(r.role || 'member'),
    ministry: String(r.ministry || ''),
    is_active: Boolean(r.is_active),
    notes: String(r.notes || ''),
    created_at: String(r.created_at || ''),
  }));
}

export function addChurchMember(input: {
  name: string;
  name_ar?: string;
  phone?: string;
  email?: string;
  role?: string;
  ministry?: string;
  notes?: string;
}): ChurchMemberRecord {
  const name = (input.name || '').trim();
  if (!name) throw new Error('Member name is required');
  const db = getDb();
  const res = db
    .prepare(
      `INSERT INTO church_members (name, name_ar, phone, email, role, ministry, is_active, notes)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
    )
    .run(
      name,
      (input.name_ar || '').trim(),
      (input.phone || '').trim(),
      (input.email || '').trim(),
      (input.role || 'member').trim(),
      (input.ministry || '').trim(),
      (input.notes || '').trim()
    );
  const row = db.prepare('SELECT * FROM church_members WHERE id = ?').get(res.lastInsertRowid) as Record<string, any>;
  return {
    id: Number(row.id),
    name: String(row.name || ''),
    name_ar: String(row.name_ar || ''),
    phone: String(row.phone || ''),
    email: String(row.email || ''),
    role: String(row.role || 'member'),
    ministry: String(row.ministry || ''),
    is_active: Boolean(row.is_active),
    notes: String(row.notes || ''),
    created_at: String(row.created_at || ''),
  };
}

export function listAttendanceRecords(limit = 10): AttendanceRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM church_attendance ORDER BY service_date DESC, id DESC LIMIT ?')
    .all(limit) as Array<Record<string, any>>;
  return rows.map((r) => ({
    id: Number(r.id),
    service_date: String(r.service_date || ''),
    service_title: String(r.service_title || ''),
    attendees_count: Number(r.attendees_count || 0),
    men_count: Number(r.men_count || 0),
    women_count: Number(r.women_count || 0),
    children_count: Number(r.children_count || 0),
    communion_count: Number(r.communion_count || 0),
    notes: String(r.notes || ''),
    created_at: String(r.created_at || ''),
  }));
}

export function recordServiceAttendance(input: {
  service_date: string;
  service_title?: string;
  attendees_count: number;
  men_count?: number;
  women_count?: number;
  children_count?: number;
  communion_count?: number;
  notes?: string;
}): AttendanceRecord {
  const db = getDb();
  const res = db
    .prepare(
      `INSERT INTO church_attendance
       (service_date, service_title, attendees_count, men_count, women_count, children_count, communion_count, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.service_date || new Date().toISOString().slice(0, 10),
      (input.service_title || '').trim(),
      Math.max(0, Number(input.attendees_count || 0)),
      Math.max(0, Number(input.men_count || 0)),
      Math.max(0, Number(input.women_count || 0)),
      Math.max(0, Number(input.children_count || 0)),
      Math.max(0, Number(input.communion_count || 0)),
      (input.notes || '').trim()
    );
  const row = db.prepare('SELECT * FROM church_attendance WHERE id = ?').get(res.lastInsertRowid) as Record<string, any>;
  return {
    id: Number(row.id),
    service_date: String(row.service_date || ''),
    service_title: String(row.service_title || ''),
    attendees_count: Number(row.attendees_count || 0),
    men_count: Number(row.men_count || 0),
    women_count: Number(row.women_count || 0),
    children_count: Number(row.children_count || 0),
    communion_count: Number(row.communion_count || 0),
    notes: String(row.notes || ''),
    created_at: String(row.created_at || ''),
  };
}

