// © 2026 Jonathan. All Rights Reserved.
// Unified Churchly Ecosystem Backend Services:
// - Feature #1: Service Plan Readiness & Missing-Media Check
// - Feature #2: Churchly Connect (Public Companion Surface + Studio Publishing Controls + Consent Notifications + Privacy-Safe Member Profiles)
// - Feature #4: Smart Lyric Slide Auto-Splitter (verbatim wording preservation)
// - Feature #7: Bible Study Verse Highlights & Study Collections
// - Feature #8: SRT Export + Subtitle Appearance & Output Routing Settings
// - Feature #10: Media Health & Duplicate Scanner
// - Feature #11: Multi-Room & Campus Control (isolated room output routing)
// - Feature #12: Ecosystem Sync Health & Idempotency Guard
// - Feature #13: Safe Unified Template Library & Import/Export Foundation
import crypto from 'node:crypto';
import fs from 'node:fs';
import { getDb } from './db';
import { getSetting, updateSettings } from './presentationState';
import { getMediaById, getMediaFilePaths, listMediaItems } from './mediaService';
import { getHymnById } from './hymnService';
import { getVersesRange } from './bibleService';
import { getWorshipSetById } from './worshipService';
import {
  getAnnouncementById,
  getServicePlanV2,
  listAnnouncements,
  listCalendarEvents,
  listServicePlansV2,
} from './expansionService';
import { getMediaSubtitles, parseWebVttCues } from './contentToolsService';
import type { BibleTranslationCode, PresentationSlide } from '../src/shared/types';

// ============================================================================
// SCHEMA MIGRATIONS (strictly additive & backward-compatible)
// ============================================================================

let ecosystemSchemaReady = false;

export function ensureEcosystemSchema(): void {
  const db = getDb();
  if (ecosystemSchemaReady) {
    try {
      db.prepare('SELECT 1 FROM connect_publications LIMIT 1').get();
      return;
    } catch {
      ecosystemSchemaReady = false;
    }
  }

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

    CREATE TABLE IF NOT EXISTS connect_member_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_key TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL DEFAULT '',
      preferred_lang TEXT NOT NULL DEFAULT 'ar',
      notifications_consent INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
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

    CREATE TABLE IF NOT EXISTS room_sync_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_slug TEXT NOT NULL,
      event_type TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS ecosystem_idempotency_keys (
      idem_key TEXT PRIMARY KEY,
      endpoint TEXT NOT NULL,
      status_code INTEGER NOT NULL,
      response_json TEXT NOT NULL,
      created_at INTEGER NOT NULL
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

  // Seed default Main Sanctuary room idempotently (safe on existing databases)
  const roomCount = (db.prepare('SELECT COUNT(*) AS c FROM church_rooms').get() as { c: number }).c;
  if (roomCount === 0) {
    db.prepare(
      `INSERT INTO church_rooms (slug, name, location, output_profile, sync_mode, is_primary, state_json)
       VALUES (?, ?, ?, ?, ?, 1, ?)`
    ).run('main-sanctuary', 'Main Sanctuary', 'Primary Hall', 'projector_16_9', 'mirror_primary', JSON.stringify({ slides: [], activeTitle: '', isPresenting: false, updatedAt: new Date().toISOString() }));
  }

  ecosystemSchemaReady = true;
}

// ============================================================================
// FEATURE #1 — SERVICE PLAN READINESS & MISSING MEDIA CHECK
// ============================================================================

export interface ServicePlanUnavailableItem {
  sectionId: string;
  sectionTitle: string;
  itemType: 'media' | 'hymn' | 'bible' | 'announcement' | 'worship_set';
  targetId?: number;
  title: string;
  reason: string;
  actionAr: string;
  actionEn: string;
}

export interface ServicePlanReadinessReport {
  planId: number;
  planName: string;
  status: 'READY' | 'READY_WITH_WARNINGS' | 'NEEDS_REVIEW';
  totalSections: number;
  sectionsWithContent: number;
  preparedItems: number;
  emptySections: Array<{ id: string; title: string; sectionType: string }>;
  linkedMediaCount: number;
  missingMedia: Array<{ sectionTitle: string; mediaId?: number; title: string; reason: string }>;
  unavailableItems: ServicePlanUnavailableItem[];
  worshipSetsSummary: Array<{ setId: number; name: string; totalHymns: number; missingHymns: number }>;
  totalDurationSec: number;
  readinessPct: number;
  readyForLive: boolean;
  nextActionAr: string;
  nextActionEn: string;
}

export function computeServicePlanReadiness(planId: number): ServicePlanReadinessReport | null {
  ensureEcosystemSchema();
  const plan = getServicePlanV2(planId);
  if (!plan) return null;

  const sections = Array.isArray(plan.sections) ? plan.sections : [];
  const emptySections: ServicePlanReadinessReport['emptySections'] = [];
  const missingMedia: ServicePlanReadinessReport['missingMedia'] = [];
  const unavailableItems: ServicePlanUnavailableItem[] = [];
  const seenWorshipSets = new Map<number, { setId: number; name: string; totalHymns: number; missingHymns: number }>();
  let linkedMediaCount = 0;
  let sectionsWithContent = 0;
  let preparedItems = 0;
  let totalDurationSec = 0;

  for (const sec of sections) {
    if (sec.skipped) continue;
    totalDurationSec += Math.max(0, Number(sec.durationSec || 0));
    const cue = sec.cue as {
      mediaId?: number;
      hymnId?: number;
      announcementId?: number;
      worshipSetId?: number;
      worshipSetName?: string;
      bibleRef?: {
        translation?: BibleTranslationCode;
        bookCode?: string;
        chapter?: number;
        verseStart?: number;
        verseEnd?: number;
      };
      customSlide?: { body?: string };
      title?: string;
    } | undefined;
    const ref = (sec as unknown as {
      linkedRef?: { mediaId?: number; hymnId?: number; announcementId?: number; bookCode?: string; customBody?: string; label?: string };
    }).linkedRef;

    const mediaId = cue?.mediaId ?? ref?.mediaId;
    const hymnId = cue?.hymnId ?? ref?.hymnId;
    const announcementId = cue?.announcementId ?? ref?.announcementId;
    const worshipSetId = sec.worshipSetId ?? cue?.worshipSetId;

    const hasLinkedRef = Boolean(
      mediaId ||
        hymnId ||
        announcementId ||
        worshipSetId ||
        cue?.bibleRef?.bookCode ||
        ref?.bookCode ||
        (cue?.customSlide?.body && cue.customSlide.body.trim()) ||
        (ref?.customBody && ref.customBody.trim()) ||
        (sec.notes && sec.notes.trim())
    );

    let sectionUnavailable = false;

    if (worshipSetId) {
      if (!seenWorshipSets.has(worshipSetId)) {
        const ws = getWorshipSetById(Number(worshipSetId));
        if (!ws) {
          seenWorshipSets.set(Number(worshipSetId), {
            setId: Number(worshipSetId),
            name: sec.worshipSetName || cue?.worshipSetName || `Worship Set #${worshipSetId}`,
            totalHymns: 0,
            missingHymns: 1,
          });
          unavailableItems.push({
            sectionId: sec.id,
            sectionTitle: sec.title,
            itemType: 'worship_set',
            targetId: Number(worshipSetId),
            title: sec.worshipSetName || `Worship Set #${worshipSetId}`,
            reason: 'WORSHIP_SET_DELETED',
            actionAr: 'أعد ربط قائمة تسبيح صالحة من مخطط الخدمة أو مكتبة الترانيم.',
            actionEn: 'Re-attach an existing worship set from Service Planner or Hymns.',
          });
          sectionUnavailable = true;
        } else {
          const missingInSet = ws.items.filter((i) => i.is_available === false).length;
          seenWorshipSets.set(ws.id, {
            setId: ws.id,
            name: ws.name,
            totalHymns: ws.items.length,
            missingHymns: missingInSet,
          });
        }
      }
    }

    if (mediaId) {
      linkedMediaCount += 1;
      const item = getMediaById(Number(mediaId));
      if (!item) {
        missingMedia.push({
          sectionTitle: sec.title,
          mediaId: Number(mediaId),
          title: ref?.label || cue?.title || `Media #${mediaId}`,
          reason: 'MEDIA_RECORD_DELETED',
        });
        unavailableItems.push({
          sectionId: sec.id,
          sectionTitle: sec.title,
          itemType: 'media',
          targetId: Number(mediaId),
          title: ref?.label || cue?.title || sec.title,
          reason: 'MEDIA_RECORD_DELETED',
          actionAr: 'اربط ملف وسائط آخر من مركز الوسائط لهذه الفقرة.',
          actionEn: 'Link an existing media item from Media Center to this section.',
        });
        sectionUnavailable = true;
      } else if (item.storage_status === 'local') {
        const paths = getMediaFilePaths(item.id);
        const abs = paths?.absPlayablePath || paths?.absOriginalPath || '';
        if (!abs || !fs.existsSync(abs)) {
          missingMedia.push({
            sectionTitle: sec.title,
            mediaId: item.id,
            title: item.title,
            reason: 'LOCAL_FILE_MISSING',
          });
          unavailableItems.push({
            sectionId: sec.id,
            sectionTitle: sec.title,
            itemType: 'media',
            targetId: item.id,
            title: item.title,
            reason: 'LOCAL_FILE_MISSING',
            actionAr: 'أعد رفع أو استيراد ملف الوسائط المفقود على القرص المحلي.',
            actionEn: 'Re-upload or restore the missing local media file on disk.',
          });
          sectionUnavailable = true;
        }
      }
    }

    if (hymnId) {
      const hymn = getHymnById(Number(hymnId));
      if (!hymn) {
        unavailableItems.push({
          sectionId: sec.id,
          sectionTitle: sec.title,
          itemType: 'hymn',
          targetId: Number(hymnId),
          title: cue?.title || sec.title,
          reason: 'HYMN_RECORD_DELETED',
          actionAr: 'الترنيمة حُذفت؛ اختر ترنيمة أخرى أو فك الربط.',
          actionEn: 'Hymn was deleted; select a replacement hymn or unlink.',
        });
        sectionUnavailable = true;
      } else if (!Array.isArray(hymn.slides) || hymn.slides.length === 0) {
        unavailableItems.push({
          sectionId: sec.id,
          sectionTitle: sec.title,
          itemType: 'hymn',
          targetId: hymn.id,
          title: hymn.title,
          reason: 'HYMN_EMPTY_SLIDES',
          actionAr: 'أضف شرائح كلمات لهذه الترنيمة في مكتبة الترانيم.',
          actionEn: 'Add lyric slides to this hymn inside Hymn Library.',
        });
        sectionUnavailable = true;
      }
    }

    if (announcementId) {
      const ann = getAnnouncementById(Number(announcementId));
      if (!ann) {
        unavailableItems.push({
          sectionId: sec.id,
          sectionTitle: sec.title,
          itemType: 'announcement',
          targetId: Number(announcementId),
          title: cue?.title || sec.title,
          reason: 'ANNOUNCEMENT_RECORD_DELETED',
          actionAr: 'الإعلان لم يعد موجوداً؛ اختر إعلاناً آخر.',
          actionEn: 'Announcement record no longer exists; pick another announcement.',
        });
        sectionUnavailable = true;
      }
    }

    if (cue?.bibleRef?.bookCode && cue.bibleRef.chapter) {
      const verses = getVersesRange(
        cue.bibleRef.translation || 'SVD',
        cue.bibleRef.bookCode,
        Number(cue.bibleRef.chapter),
        Number(cue.bibleRef.verseStart || 1),
        Number(cue.bibleRef.verseEnd || cue.bibleRef.verseStart || 1)
      );
      if (verses.length === 0) {
        unavailableItems.push({
          sectionId: sec.id,
          sectionTitle: sec.title,
          itemType: 'bible',
          title: cue.title || `${cue.bibleRef.bookCode} ${cue.bibleRef.chapter}`,
          reason: 'BIBLE_PASSAGE_NOT_FOUND',
          actionAr: 'تحقق من رقم الإصحاح والآيات المرتبطة بالفقرة.',
          actionEn: 'Verify the linked Bible chapter and verse range.',
        });
        sectionUnavailable = true;
      }
    }

    if (hasLinkedRef) {
      sectionsWithContent += 1;
      if (!sectionUnavailable) preparedItems += 1;
    } else if (!['prayer', 'opening', 'closing', 'benediction', 'welcome'].includes(String(sec.sectionType))) {
      emptySections.push({
        id: sec.id,
        title: sec.title,
        sectionType: sec.sectionType,
      });
    } else {
      sectionsWithContent += 1;
      preparedItems += 1;
    }
  }

  const totalSections = sections.length;
  const issuePenalty = unavailableItems.length > 0 ? Math.min(60, unavailableItems.length * 20) : 0;
  const basePct = totalSections === 0 ? 0 : Math.round((sectionsWithContent / totalSections) * 100);
  const readinessPct = Math.max(0, Math.min(100, basePct - issuePenalty));
  const readyForLive = totalSections > 0 && missingMedia.length === 0 && unavailableItems.length === 0;
  const status: ServicePlanReadinessReport['status'] =
    totalSections === 0 || unavailableItems.length > 0
      ? 'NEEDS_REVIEW'
      : emptySections.length > 0
      ? 'READY_WITH_WARNINGS'
      : 'READY';

  let nextActionAr = 'الخطة مكتملة وجاهزة للتحميل إلى قائمة العرض أو إطلاق الخدمة.';
  let nextActionEn = 'Plan is verified and ready to Load to Playlist or Launch Service Live.';
  if (totalSections === 0) {
    nextActionAr = 'أضف فقرة واحدة على الأقل (افتتاح، ترانيم، قراءة، أو عظة).';
    nextActionEn = 'Add at least one service section to prepare the service.';
  } else if (unavailableItems.length > 0) {
    nextActionAr = `عالج ${unavailableItems.length} عنصر غير متاح قبل العرض (أعد الربط أو استبدل المفقود).`;
    nextActionEn = `Resolve ${unavailableItems.length} unavailable item(s) before presenting (re-link or replace).`;
  } else if (emptySections.length > 0) {
    nextActionAr = `اربط محتوى للفقرات غير المرتبطة (${emptySections.length}) أو اتركها كفقرات قيادية.`;
    nextActionEn = `Attach hymns, scripture, or media to ${emptySections.length} unlinked section(s) if slides are needed.`;
  }

  return {
    planId: plan.id,
    planName: plan.name,
    status,
    totalSections,
    sectionsWithContent,
    preparedItems,
    emptySections,
    linkedMediaCount,
    missingMedia,
    unavailableItems,
    worshipSetsSummary: Array.from(seenWorshipSets.values()),
    totalDurationSec,
    readinessPct,
    readyForLive,
    nextActionAr,
    nextActionEn,
  };
}

// ============================================================================
// FEATURE #2 — CHURCHLY CONNECT (Strictly Sanitized Public Surface)
// ============================================================================

export type ConnectEntityType = 'announcement' | 'event' | 'service' | 'media' | 'scripture' | 'resource';

const VALID_CONNECT_ENTITY_TYPES = new Set<ConnectEntityType>([
  'announcement',
  'event',
  'service',
  'media',
  'scripture',
  'resource',
]);

export interface ConnectPublicationRecord {
  id: number;
  entity_type: ConnectEntityType;
  entity_id: number;
  title: string;
  summary: string;
  body: string;
  reference: string;
  media_url: string;
  event_date: string;
  is_published: number;
  published_at: string;
  updated_at: string;
}

function sanitizePublicMediaUrl(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('/api/media/') || s.startsWith('/media/')) return s;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    return '';
  }
  return '';
}

export function listConnectPublications(publishedOnly = false): ConnectPublicationRecord[] {
  ensureEcosystemSchema();
  const db = getDb();
  const sql = publishedOnly
    ? 'SELECT * FROM connect_publications WHERE is_published = 1 ORDER BY published_at DESC, id DESC'
    : 'SELECT * FROM connect_publications ORDER BY updated_at DESC, id DESC';
  return db.prepare(sql).all() as unknown as ConnectPublicationRecord[];
}

export function upsertConnectPublication(input: {
  entityType: string;
  entityId?: number;
  title?: string;
  summary?: string;
  body?: string;
  reference?: string;
  mediaUrl?: string;
  eventDate?: string;
  isPublished?: boolean;
}): ConnectPublicationRecord {
  ensureEcosystemSchema();
  const entityType = String(input.entityType || '').trim().toLowerCase() as ConnectEntityType;
  if (!VALID_CONNECT_ENTITY_TYPES.has(entityType)) {
    throw new Error('Invalid Connect entityType');
  }
  const entityId = Number.isFinite(Number(input.entityId)) ? Math.max(0, Math.floor(Number(input.entityId))) : 0;

  let title = String(input.title || '').trim().slice(0, 200);
  let summary = String(input.summary || '').trim().slice(0, 400);
  let body = String(input.body || '').trim().slice(0, 4000);
  let reference = String(input.reference || '').trim().slice(0, 200);
  let mediaUrl = sanitizePublicMediaUrl(input.mediaUrl);
  let eventDate = String(input.eventDate || '').trim().slice(0, 40);

  // Pull real sanitized content when publishing an existing Studio record by ID
  if (entityId > 0) {
    if (entityType === 'announcement') {
      const a = getAnnouncementById(entityId);
      if (a) {
        title = title || a.title;
        body = body || a.body;
        eventDate = eventDate || a.event_date || '';
      }
    } else if (entityType === 'service') {
      const p = getServicePlanV2(entityId);
      if (p) {
        title = title || p.name;
        summary = summary || p.theme_topic || `${p.sections.length} service sections`;
        eventDate = eventDate || p.scheduled_date || '';
        // NEVER include private operator notes! Only public section titles + durations
        body =
          body ||
          p.sections
            .map((s) => `${s.title} (${Math.max(1, Math.round((s.durationSec || 60) / 60))}m)`)
            .join('\n');
      }
    } else if (entityType === 'media') {
      const m = getMediaById(entityId);
      if (m) {
        title = title || m.title;
        summary = summary || m.category || m.media_type;
        mediaUrl = mediaUrl || (m.storage_status === 'local' ? `/api/media/${m.id}/stream` : sanitizePublicMediaUrl(m.original_url || m.source_url));
      }
    }
  }

  if (!title) {
    throw new Error('Publication title is required');
  }

  const isPublished = input.isPublished === false ? 0 : 1;
  const db = getDb();
  const effectiveEntityId = entityId > 0 ? entityId : Math.floor(Date.now() % 1_000_000_000);

  if (entityId > 0) {
    db.prepare(
      `INSERT INTO connect_publications (entity_type, entity_id, title, summary, body, reference, media_url, event_date, is_published, published_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT(entity_type, entity_id) DO UPDATE SET
         title = excluded.title,
         summary = excluded.summary,
         body = excluded.body,
         reference = excluded.reference,
         media_url = excluded.media_url,
         event_date = excluded.event_date,
         is_published = excluded.is_published,
         updated_at = CURRENT_TIMESTAMP`
    ).run(entityType, effectiveEntityId, title, summary, body, reference, mediaUrl, eventDate, isPublished);
    return db
      .prepare('SELECT * FROM connect_publications WHERE entity_type = ? AND entity_id = ?')
      .get(entityType, effectiveEntityId) as unknown as ConnectPublicationRecord;
  }

  const r = db
    .prepare(
      `INSERT INTO connect_publications (entity_type, entity_id, title, summary, body, reference, media_url, event_date, is_published)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(entityType, effectiveEntityId, title, summary, body, reference, mediaUrl, eventDate, isPublished);
  return db
    .prepare('SELECT * FROM connect_publications WHERE id = ?')
    .get(Number(r.lastInsertRowid)) as unknown as ConnectPublicationRecord;
}

export function updateConnectPublication(
  id: number,
  patch: {
    title?: string;
    summary?: string;
    body?: string;
    reference?: string;
    mediaUrl?: string;
    eventDate?: string;
    isPublished?: boolean;
  }
): ConnectPublicationRecord | null {
  ensureEcosystemSchema();
  const db = getDb();
  const existing = db
    .prepare('SELECT * FROM connect_publications WHERE id = ?')
    .get(id) as unknown as ConnectPublicationRecord | undefined;
  if (!existing) return null;

  const title = typeof patch.title === 'string' ? patch.title.trim().slice(0, 200) : existing.title;
  if (!title) throw new Error('Publication title cannot be empty');
  const summary = typeof patch.summary === 'string' ? patch.summary.trim().slice(0, 400) : existing.summary;
  const body = typeof patch.body === 'string' ? patch.body.trim().slice(0, 4000) : existing.body;
  const reference = typeof patch.reference === 'string' ? patch.reference.trim().slice(0, 200) : existing.reference;
  const mediaUrl =
    patch.mediaUrl !== undefined ? sanitizePublicMediaUrl(patch.mediaUrl) : existing.media_url;
  const eventDate = typeof patch.eventDate === 'string' ? patch.eventDate.trim().slice(0, 40) : existing.event_date;
  const isPublished = typeof patch.isPublished === 'boolean' ? (patch.isPublished ? 1 : 0) : existing.is_published;

  db.prepare(
    `UPDATE connect_publications
     SET title = ?, summary = ?, body = ?, reference = ?, media_url = ?, event_date = ?, is_published = ?,
         published_at = CASE WHEN ? = 1 AND is_published = 0 THEN CURRENT_TIMESTAMP ELSE published_at END,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`
  ).run(title, summary, body, reference, mediaUrl, eventDate, isPublished, isPublished, id);
  return (db.prepare('SELECT * FROM connect_publications WHERE id = ?').get(id) as unknown as ConnectPublicationRecord) || null;
}

export function setConnectPublicationVisibility(id: number, isPublished: boolean): ConnectPublicationRecord | null {
  ensureEcosystemSchema();
  const db = getDb();
  const existing = db.prepare('SELECT id FROM connect_publications WHERE id = ?').get(id);
  if (!existing) return null;
  db.prepare(
    `UPDATE connect_publications
     SET is_published = ?,
         published_at = CASE WHEN ? = 1 THEN CURRENT_TIMESTAMP ELSE published_at END,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`
  ).run(isPublished ? 1 : 0, isPublished ? 1 : 0, id);
  return (db.prepare('SELECT * FROM connect_publications WHERE id = ?').get(id) as unknown as ConnectPublicationRecord) || null;
}

export function deleteConnectPublication(id: number): boolean {
  ensureEcosystemSchema();
  const r = getDb().prepare('DELETE FROM connect_publications WHERE id = ?').run(id);
  return Number(r.changes || 0) > 0;
}

export function createConnectNotification(input: { title: string; body: string; channel?: string }) {
  ensureEcosystemSchema();
  const title = String(input.title || '').trim().slice(0, 140);
  const body = String(input.body || '').trim().slice(0, 600);
  const channel = ['general', 'service', 'event', 'prayer'].includes(String(input.channel || ''))
    ? String(input.channel)
    : 'general';
  if (!title || !body) throw new Error('Notification title and body are required');
  const db = getDb();
  const r = db
    .prepare('INSERT INTO connect_notifications (title, body, channel) VALUES (?, ?, ?)')
    .run(title, body, channel);
  return db.prepare('SELECT * FROM connect_notifications WHERE id = ?').get(Number(r.lastInsertRowid));
}

export function listConnectNotifications(limit = 20) {
  ensureEcosystemSchema();
  return getDb()
    .prepare('SELECT id, title, body, channel, created_at FROM connect_notifications ORDER BY id DESC LIMIT ?')
    .all(Math.max(1, Math.min(50, limit)));
}

export function saveConnectMemberProfile(input: {
  deviceKey: string;
  displayName?: string;
  preferredLang?: 'ar' | 'en';
  notificationsConsent?: boolean;
}) {
  ensureEcosystemSchema();
  const deviceKey = String(input.deviceKey || '').trim().slice(0, 100);
  if (deviceKey.length < 6 || !/^[a-zA-Z0-9._-]+$/.test(deviceKey)) {
    throw new Error('Invalid deviceKey');
  }
  const displayName = String(input.displayName || '').trim().slice(0, 80);
  const preferredLang = input.preferredLang === 'en' ? 'en' : 'ar';
  const consent = input.notificationsConsent ? 1 : 0;
  const db = getDb();
  db.prepare(
    `INSERT INTO connect_member_profiles (device_key, display_name, preferred_lang, notifications_consent, updated_at)
     VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(device_key) DO UPDATE SET
       display_name = excluded.display_name,
       preferred_lang = excluded.preferred_lang,
       notifications_consent = excluded.notifications_consent,
       updated_at = CURRENT_TIMESTAMP`
  ).run(deviceKey, displayName, preferredLang, consent);
  return db
    .prepare('SELECT display_name, preferred_lang, notifications_consent, updated_at FROM connect_member_profiles WHERE device_key = ?')
    .get(deviceKey);
}

export function getConnectPublicFeed() {
  ensureEcosystemSchema();
  const publications = listConnectPublications(true);
  const notifications = listConnectNotifications(15);

  const publishedAnn = publications.filter((p) => p.entity_type === 'announcement');
  const publishedServices = publications.filter((p) => p.entity_type === 'service');
  const publishedEvents = publications.filter((p) => p.entity_type === 'event');
  const publishedMedia = publications.filter((p) => p.entity_type === 'media');
  const publishedScriptures = publications.filter((p) => p.entity_type === 'scripture');
  const publishedResources = publications.filter((p) => p.entity_type === 'resource');

  // Include upcoming public calendar events explicitly if marked auto-share
  const shareCalendar = getSetting('connect_share_calendar', '1') !== '0';
  const calendarEvents = shareCalendar
    ? listCalendarEvents()
        .filter((ev) => ev.event_date >= new Date().toISOString().slice(0, 10))
        .slice(0, 10)
        .map((ev) => ({
          id: ev.id,
          title: ev.title,
          description: ev.description,
          eventDate: ev.event_date,
          startTime: ev.start_time,
          category: ev.category,
        }))
    : [];

  return {
    churchName: getSetting('church_name', 'Churchly Sanctuary'),
    interactionEnabled: getSetting('interaction_enabled', '1') !== '0',
    announcements: publishedAnn,
    upcomingServices: publishedServices,
    events: [...publishedEvents],
    calendarEvents,
    sermonMedia: publishedMedia,
    scriptures: publishedScriptures,
    resources: publishedResources,
    notifications,
    generatedAt: new Date().toISOString(),
  };
}

export function getConnectStudioOverview() {
  ensureEcosystemSchema();
  return {
    publications: listConnectPublications(false),
    notifications: listConnectNotifications(20),
    shareCalendar: getSetting('connect_share_calendar', '1') !== '0',
    candidates: {
      announcements: listAnnouncements().slice(0, 25).map((a) => ({ id: a.id, title: a.title, body: a.body, eventDate: a.event_date })),
      services: listServicePlansV2({}).filter((p) => !p.is_template).slice(0, 25).map((p) => ({ id: p.id, name: p.name, scheduledDate: p.scheduled_date, status: p.status })),
      media: listMediaItems().slice(0, 30).map((m) => ({ id: m.id, title: m.title, mediaType: m.media_type, category: m.category })),
    },
  };
}

// ============================================================================
// FEATURE #4 — SMART LYRIC SLIDE AUTO-SPLITTER (Verbatim preservation)
// ============================================================================

export function splitLyricsIntoSlides(rawLyrics: string, maxLinesPerSlide = 4): string[] {
  const safeMax = Math.max(1, Math.min(8, Math.floor(maxLinesPerSlide || 4)));
  const normalized = String(rawLyrics || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // Split first by explicit stanza breaks (blank lines) so original stanzas stay intact
  const stanzas = normalized
    .split(/\n{2,}/)
    .map((block) =>
      block
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0)
    )
    .filter((lines) => lines.length > 0);

  const slides: string[] = [];
  for (const lines of stanzas) {
    const hasHeader = lines.length > 1 && /^\[[^\]]+\]$/.test(lines[0]);
    const header = hasHeader ? lines[0] : null;
    const lyricLines = hasHeader ? lines.slice(1) : lines;
    if (lyricLines.length <= safeMax) {
      slides.push(lines.join('\n'));
      continue;
    }
    for (let i = 0; i < lyricLines.length; i += safeMax) {
      const chunk = lyricLines.slice(i, i + safeMax);
      slides.push(header ? `${header}\n${chunk.join('\n')}` : chunk.join('\n'));
    }
  }
  return slides;
}

// ============================================================================
// FEATURE #7 — BIBLE STUDY HIGHLIGHTS & COLLECTIONS
// ============================================================================

const VALID_HIGHLIGHT_COLORS = new Set(['pink', 'gold', 'blue', 'green', 'purple']);

export function listVerseHighlights(filters?: { translation?: string; bookCode?: string; chapter?: number }) {
  ensureEcosystemSchema();
  const db = getDb();
  const where: string[] = [];
  const params: Array<string | number> = [];
  if (filters?.translation) {
    where.push('translation = ?');
    params.push(filters.translation);
  }
  if (filters?.bookCode) {
    where.push('book_code = ?');
    params.push(filters.bookCode);
  }
  if (filters?.chapter) {
    where.push('chapter = ?');
    params.push(Number(filters.chapter));
  }
  const sql = `SELECT * FROM bible_verse_highlights${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC`;
  return db.prepare(sql).all(...params);
}

export function upsertVerseHighlight(input: {
  translation?: string;
  bookCode: string;
  chapter: number;
  verse: number;
  color?: string;
  note?: string;
}) {
  ensureEcosystemSchema();
  const translation = String(input.translation || 'SVD').trim().toUpperCase().slice(0, 10);
  const bookCode = String(input.bookCode || '').trim().toUpperCase().slice(0, 10);
  const chapter = Math.max(1, Math.floor(Number(input.chapter)));
  const verse = Math.max(1, Math.floor(Number(input.verse)));
  const color = VALID_HIGHLIGHT_COLORS.has(String(input.color || '')) ? String(input.color) : 'pink';
  const note = String(input.note || '').trim().slice(0, 1000);
  if (!bookCode) throw new Error('bookCode is required');

  const db = getDb();
  db.prepare(
    `INSERT INTO bible_verse_highlights (translation, book_code, chapter, verse, color, note)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(translation, book_code, chapter, verse) DO UPDATE SET
       color = excluded.color,
       note = excluded.note`
  ).run(translation, bookCode, chapter, verse, color, note);
  return db
    .prepare('SELECT * FROM bible_verse_highlights WHERE translation = ? AND book_code = ? AND chapter = ? AND verse = ?')
    .get(translation, bookCode, chapter, verse);
}

export function deleteVerseHighlight(id: number): boolean {
  ensureEcosystemSchema();
  return Number(getDb().prepare('DELETE FROM bible_verse_highlights WHERE id = ?').run(id).changes || 0) > 0;
}

export function listStudyCollections() {
  ensureEcosystemSchema();
  const db = getDb();
  const cols = db.prepare('SELECT * FROM bible_study_collections ORDER BY updated_at DESC, id DESC').all() as Array<{
    id: number;
    name: string;
    topic: string;
    description: string;
    created_at: string;
    updated_at: string;
  }>;
  return cols.map((c) => ({
    ...c,
    items: db
      .prepare('SELECT * FROM bible_study_collection_items WHERE collection_id = ? ORDER BY sort_order ASC, id ASC')
      .all(c.id),
  }));
}

export function createStudyCollection(input: { name: string; topic?: string; description?: string }) {
  ensureEcosystemSchema();
  const name = String(input.name || '').trim().slice(0, 120);
  if (!name) throw new Error('Collection name is required');
  const db = getDb();
  const r = db
    .prepare('INSERT INTO bible_study_collections (name, topic, description) VALUES (?, ?, ?)')
    .run(name, String(input.topic || '').trim().slice(0, 120), String(input.description || '').trim().slice(0, 600));
  return { ...(db.prepare('SELECT * FROM bible_study_collections WHERE id = ?').get(Number(r.lastInsertRowid)) as Record<string, unknown>), items: [] };
}

export function addStudyCollectionItem(input: {
  collectionId: number;
  translation?: string;
  bookCode: string;
  chapter: number;
  verseStart: number;
  verseEnd?: number;
  verseText?: string;
  studyNote?: string;
}) {
  ensureEcosystemSchema();
  const db = getDb();
  const exists = db.prepare('SELECT id FROM bible_study_collections WHERE id = ?').get(input.collectionId);
  if (!exists) throw new Error('Study collection not found');
  const bookCode = String(input.bookCode || '').trim().toUpperCase().slice(0, 10);
  if (!bookCode) throw new Error('bookCode is required');
  const chapter = Math.max(1, Math.floor(Number(input.chapter)));
  const verseStart = Math.max(1, Math.floor(Number(input.verseStart)));
  const verseEnd = Math.max(verseStart, Math.floor(Number(input.verseEnd || verseStart)));
  const r = db
    .prepare(
      `INSERT INTO bible_study_collection_items (collection_id, translation, book_code, chapter, verse_start, verse_end, verse_text, study_note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.collectionId,
      String(input.translation || 'SVD').trim().toUpperCase().slice(0, 10),
      bookCode,
      chapter,
      verseStart,
      verseEnd,
      String(input.verseText || '').trim().slice(0, 2000),
      String(input.studyNote || '').trim().slice(0, 1000)
    );
  db.prepare('UPDATE bible_study_collections SET updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(input.collectionId);
  return db.prepare('SELECT * FROM bible_study_collection_items WHERE id = ?').get(Number(r.lastInsertRowid));
}

export function deleteStudyCollection(id: number): boolean {
  ensureEcosystemSchema();
  return Number(getDb().prepare('DELETE FROM bible_study_collections WHERE id = ?').run(id).changes || 0) > 0;
}

export function deleteStudyCollectionItem(itemId: number): boolean {
  ensureEcosystemSchema();
  return Number(getDb().prepare('DELETE FROM bible_study_collection_items WHERE id = ?').run(itemId).changes || 0) > 0;
}

// ============================================================================
// FEATURE #8 — SRT EXPORT & SUBTITLE APPEARANCE / ROUTING SETTINGS
// ============================================================================

function formatSrtTimestamp(sec: number): string {
  const clamped = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const totalMs = Math.round(clamped * 1000);
  const h = Math.floor(totalMs / 3_600_000);
  const m = Math.floor((totalMs % 3_600_000) / 60_000);
  const s = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function convertVttToSrt(vttText: string): string {
  const cues = parseWebVttCues(vttText || '').filter(
    (c) => Number.isFinite(c.startSec) && Number.isFinite(c.endSec) && c.endSec > c.startSec && c.text.trim().length > 0
  );
  return cues
    .map((c, idx) => `${idx + 1}\n${formatSrtTimestamp(c.startSec)} --> ${formatSrtTimestamp(c.endSec)}\n${c.text.trim()}\n`)
    .join('\n');
}

export function getMediaSubtitlesSrt(mediaId: number): string {
  const data = getMediaSubtitles(mediaId);
  const vtt = data.vtt || '';
  if (!vtt) return '';
  return convertVttToSrt(vtt);
}

export interface SubtitleDisplaySettings {
  fontSizePx: number;
  position: 'bottom' | 'top';
  bgOpacity: number;
  showOnProjector: boolean;
  showOnStage: boolean;
  showOnAudience: boolean;
  targetLanguage: 'preserve' | 'ar' | 'en';
}

const DEFAULT_SUBTITLE_SETTINGS: SubtitleDisplaySettings = {
  fontSizePx: 28,
  position: 'bottom',
  bgOpacity: 0.72,
  showOnProjector: true,
  showOnStage: true,
  showOnAudience: false,
  targetLanguage: 'preserve',
};

export function getSubtitleDisplaySettings(): SubtitleDisplaySettings {
  try {
    const raw = getSetting('subtitle_display_settings', '');
    if (!raw) return { ...DEFAULT_SUBTITLE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<SubtitleDisplaySettings>;
    return {
      fontSizePx: Math.max(16, Math.min(54, Number(parsed.fontSizePx || 28))),
      position: parsed.position === 'top' ? 'top' : 'bottom',
      bgOpacity: Math.max(0.2, Math.min(0.95, Number(parsed.bgOpacity ?? 0.72))),
      showOnProjector: parsed.showOnProjector !== false,
      showOnStage: parsed.showOnStage !== false,
      showOnAudience: Boolean(parsed.showOnAudience),
      targetLanguage: parsed.targetLanguage === 'ar' || parsed.targetLanguage === 'en' ? parsed.targetLanguage : 'preserve',
    };
  } catch {
    return { ...DEFAULT_SUBTITLE_SETTINGS };
  }
}

export function updateSubtitleDisplaySettings(patch: Partial<SubtitleDisplaySettings>): SubtitleDisplaySettings {
  const cur = getSubtitleDisplaySettings();
  const next: SubtitleDisplaySettings = {
    fontSizePx: Math.max(16, Math.min(54, Number(patch.fontSizePx ?? cur.fontSizePx))),
    position: patch.position === 'top' ? 'top' : patch.position === 'bottom' ? 'bottom' : cur.position,
    bgOpacity: Math.max(0.2, Math.min(0.95, Number(patch.bgOpacity ?? cur.bgOpacity))),
    showOnProjector: typeof patch.showOnProjector === 'boolean' ? patch.showOnProjector : cur.showOnProjector,
    showOnStage: typeof patch.showOnStage === 'boolean' ? patch.showOnStage : cur.showOnStage,
    showOnAudience: typeof patch.showOnAudience === 'boolean' ? patch.showOnAudience : cur.showOnAudience,
    targetLanguage:
      patch.targetLanguage === 'ar' || patch.targetLanguage === 'en' || patch.targetLanguage === 'preserve'
        ? patch.targetLanguage
        : cur.targetLanguage,
  };
  updateSettings({ subtitle_display_settings: JSON.stringify(next) });
  return next;
}

// ============================================================================
// FEATURE #10 — MEDIA LIBRARY HEALTH & DUPLICATE SCAN
// ============================================================================

export function scanMediaLibraryHealth() {
  const items = listMediaItems();
  const missingFiles: Array<{ id: number; title: string; filePath: string; mediaType: string }> = [];
  const dupBuckets = new Map<string, Array<{ id: number; title: string; mediaType: string }>>();
  let localOkCount = 0;
  let externalCount = 0;

  for (const item of items) {
    if (item.storage_status !== 'local') {
      externalCount += 1;
      if (item.provider && item.provider_content_id) {
        const k = `ext:${item.provider}:${item.provider_content_id}`;
        const list = dupBuckets.get(k) || [];
        list.push({ id: item.id, title: item.title, mediaType: item.media_type });
        dupBuckets.set(k, list);
      }
      continue;
    }

    const paths = getMediaFilePaths(item.id);
    const abs = paths?.absPlayablePath || paths?.absOriginalPath || '';
    if (!abs || !fs.existsSync(abs)) {
      missingFiles.push({ id: item.id, title: item.title, filePath: abs, mediaType: item.media_type });
    } else {
      localOkCount += 1;
    }

    const dupKey = `local:${String(item.original_filename || item.title).toLowerCase()}:${item.file_size || 0}`;
    const list = dupBuckets.get(dupKey) || [];
    list.push({ id: item.id, title: item.title, mediaType: item.media_type });
    dupBuckets.set(dupKey, list);
  }

  const duplicates = Array.from(dupBuckets.entries())
    .filter(([, group]) => group.length > 1)
    .map(([signature, group]) => ({ signature, count: group.length, items: group }));

  return {
    scannedAt: new Date().toISOString(),
    totalItems: items.length,
    localOkCount,
    externalCount,
    missingFiles,
    duplicates,
  };
}

// ============================================================================
// FEATURE #11 — MULTI-ROOM & CAMPUS CONTROL
// ============================================================================

export interface ChurchRoomState {
  slides: PresentationSlide[];
  activeTitle: string;
  isPresenting: boolean;
  isBlackScreen?: boolean;
  updatedAt: string;
}

export interface ChurchRoomRecord {
  id: number;
  slug: string;
  name: string;
  location: string;
  output_profile: string;
  sync_mode: 'independent' | 'mirror_primary';
  is_primary: number;
  last_seen_at: string | null;
  state: ChurchRoomState;
  created_at: string;
  updated_at: string;
}

export const MAIN_SANCTUARY_SLUG = 'main-sanctuary';
export const ROOM_SLUG_REGEX = /^[a-z0-9\u0600-\u06ff](?:[a-z0-9\u0600-\u06ff-]{0,46}[a-z0-9\u0600-\u06ff])?$/;

function normalizeRoomSlug(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function getChurchRoomByExactSlug(rawSlug: string): ChurchRoomRecord | null {
  ensureEcosystemSchema();
  if (typeof rawSlug !== 'string' || rawSlug.length === 0 || rawSlug.length > 48) return null;
  if (rawSlug !== rawSlug.trim() || rawSlug !== rawSlug.toLowerCase()) return null;
  if (!ROOM_SLUG_REGEX.test(rawSlug)) return null;
  const row = getDb().prepare('SELECT * FROM church_rooms WHERE slug = ?').get(rawSlug) as Record<string, unknown> | undefined;
  return row ? parseRoomRow(row) : null;
}

export type RoomSocketValidationResult =
  | {
      ok: true;
      slug: string;
      syncMode: 'mirror_primary' | 'independent';
      isPrimary: boolean;
      state?: ChurchRoomState;
    }
  | {
      ok: false;
      code: 'INVALID_ROOM_SLUG' | 'ROOM_NOT_FOUND';
      reason: string;
    };

export function validateRoomSocketParam(rawRoomParam: string | null): RoomSocketValidationResult {
  if (rawRoomParam === null) {
    return {
      ok: true,
      slug: MAIN_SANCTUARY_SLUG,
      syncMode: 'mirror_primary',
      isPrimary: true,
    };
  }
  if (rawRoomParam.length === 0 || rawRoomParam.length > 48 || rawRoomParam !== rawRoomParam.trim() || rawRoomParam !== rawRoomParam.toLowerCase()) {
    return {
      ok: false,
      code: 'INVALID_ROOM_SLUG',
      reason: 'Malformed room parameter',
    };
  }
  if (!ROOM_SLUG_REGEX.test(rawRoomParam)) {
    return {
      ok: false,
      code: 'INVALID_ROOM_SLUG',
      reason: 'Invalid room slug format',
    };
  }
  const room = getChurchRoomByExactSlug(rawRoomParam);
  if (!room) {
    return {
      ok: false,
      code: 'ROOM_NOT_FOUND',
      reason: 'Room not found',
    };
  }
  return {
    ok: true,
    slug: room.slug,
    syncMode: room.sync_mode,
    isPrimary: room.is_primary === 1,
    state: room.state,
  };
}

function parseRoomRow(row: Record<string, unknown>): ChurchRoomRecord {
  let parsedState: ChurchRoomState = {
    slides: [],
    activeTitle: '',
    isPresenting: false,
    isBlackScreen: false,
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
  try {
    const raw = JSON.parse(String(row.state_json || '{}'));
    if (raw && typeof raw === 'object') {
      parsedState = {
        slides: Array.isArray(raw.slides) ? raw.slides : [],
        activeTitle: typeof raw.activeTitle === 'string' ? raw.activeTitle : '',
        isPresenting: Boolean(raw.isPresenting),
        isBlackScreen: Boolean(raw.isBlackScreen),
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : parsedState.updatedAt,
      };
    }
  } catch {
    // ignore invalid json
  }
  return {
    id: Number(row.id),
    slug: String(row.slug),
    name: String(row.name),
    location: String(row.location || ''),
    output_profile: String(row.output_profile || 'projector_16_9'),
    sync_mode: row.sync_mode === 'mirror_primary' ? 'mirror_primary' : 'independent',
    is_primary: Number(row.is_primary || 0),
    last_seen_at: row.last_seen_at ? String(row.last_seen_at) : null,
    state: parsedState,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export function listChurchRooms(): ChurchRoomRecord[] {
  ensureEcosystemSchema();
  const rows = getDb().prepare('SELECT * FROM church_rooms ORDER BY is_primary DESC, id ASC').all() as Array<Record<string, unknown>>;
  return rows.map(parseRoomRow);
}

export function getChurchRoomBySlug(slug: string): ChurchRoomRecord | null {
  ensureEcosystemSchema();
  const clean = normalizeRoomSlug(slug);
  if (!clean) return null;
  const row = getDb().prepare('SELECT * FROM church_rooms WHERE slug = ?').get(clean) as Record<string, unknown> | undefined;
  return row ? parseRoomRow(row) : null;
}

export function createChurchRoom(input: {
  name: string;
  slug?: string;
  location?: string;
  outputProfile?: string;
  syncMode?: 'independent' | 'mirror_primary';
}): ChurchRoomRecord {
  ensureEcosystemSchema();
  const name = String(input.name || '').trim().slice(0, 80);
  if (!name) throw new Error('Room name is required');
  const slug = normalizeRoomSlug(input.slug || name) || `room-${Date.now().toString(36)}`;
  const location = String(input.location || '').trim().slice(0, 120);
  const outputProfile = ['projector_16_9', 'ultrawide', 'stage_monitor', 'lobby_tv'].includes(String(input.outputProfile || ''))
    ? String(input.outputProfile)
    : 'projector_16_9';
  const syncMode = input.syncMode === 'mirror_primary' ? 'mirror_primary' : 'independent';
  const db = getDb();
  const initState: ChurchRoomState = {
    slides: [],
    activeTitle: '',
    isPresenting: false,
    isBlackScreen: false,
    updatedAt: new Date().toISOString(),
  };
  const existingSlug = db.prepare('SELECT id FROM church_rooms WHERE slug = ?').get(slug);
  if (existingSlug) {
    throw new Error(`Room slug "${slug}" already exists`);
  }
  db.prepare(
    `INSERT INTO church_rooms (slug, name, location, output_profile, sync_mode, is_primary, state_json)
     VALUES (?, ?, ?, ?, ?, 0, ?)`
  ).run(slug, name, location, outputProfile, syncMode, JSON.stringify(initState));
  db.prepare('INSERT INTO room_sync_logs (room_slug, event_type, detail) VALUES (?, ?, ?)').run(slug, 'room_created', `Created room ${name}`);
  return getChurchRoomBySlug(slug)!;
}

const VALID_ROOM_OUTPUT_PROFILES = new Set(['projector_16_9', 'ultrawide', 'stage_monitor', 'lobby_tv']);

export function updateChurchRoom(
  id: number,
  patch: { name?: string; location?: string; outputProfile?: string; syncMode?: 'independent' | 'mirror_primary' }
): ChurchRoomRecord | null {
  ensureEcosystemSchema();
  const db = getDb();
  const existing = db.prepare('SELECT * FROM church_rooms WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) return null;
  const name = typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim().slice(0, 80) : String(existing.name);
  const location = typeof patch.location === 'string' ? patch.location.trim().slice(0, 120) : String(existing.location || '');
  const outputProfile =
    patch.outputProfile !== undefined
      ? VALID_ROOM_OUTPUT_PROFILES.has(String(patch.outputProfile))
        ? String(patch.outputProfile)
        : (() => {
            throw new Error('Invalid outputProfile');
          })()
      : String(existing.output_profile || 'projector_16_9');
  const syncMode = patch.syncMode === 'mirror_primary' || patch.syncMode === 'independent' ? patch.syncMode : String(existing.sync_mode);
  if (Number(existing.is_primary || 0) === 1 && syncMode !== 'mirror_primary') {
    throw new Error('Primary sanctuary room must remain in mirror_primary mode');
  }
  db.prepare(
    'UPDATE church_rooms SET name = ?, location = ?, output_profile = ?, sync_mode = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
  ).run(name, location, outputProfile, syncMode, id);
  return parseRoomRow(db.prepare('SELECT * FROM church_rooms WHERE id = ?').get(id) as Record<string, unknown>);
}

export function deleteChurchRoom(id: number): boolean {
  ensureEcosystemSchema();
  const db = getDb();
  const existing = db.prepare('SELECT is_primary, slug FROM church_rooms WHERE id = ?').get(id) as { is_primary: number; slug: string } | undefined;
  if (!existing) return false;
  if (existing.is_primary === 1) throw new Error('Cannot delete primary sanctuary room');
  db.prepare('DELETE FROM room_sync_logs WHERE room_slug = ?').run(existing.slug);
  return Number(db.prepare('DELETE FROM church_rooms WHERE id = ?').run(id).changes || 0) > 0;
}

export function pushContentToRoom(
  slug: string,
  payload: { slides: PresentationSlide[]; activeTitle: string; isPresenting?: boolean; isBlackScreen?: boolean }
): ChurchRoomRecord | null {
  ensureEcosystemSchema();
  const room = getChurchRoomBySlug(slug);
  if (!room) return null;
  if (room.is_primary === 1 || room.sync_mode === 'mirror_primary') {
    throw new Error('Cannot push isolated content to a mirror_primary room. Switch syncMode to independent first.');
  }
  const nextState: ChurchRoomState = {
    slides: Array.isArray(payload.slides) ? payload.slides : [],
    activeTitle: String(payload.activeTitle || '').slice(0, 200),
    isPresenting: payload.isPresenting !== false,
    isBlackScreen: Boolean(payload.isBlackScreen),
    updatedAt: new Date().toISOString(),
  };
  const db = getDb();
  db.prepare(
    'UPDATE church_rooms SET state_json = ?, last_seen_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
  ).run(JSON.stringify(nextState), room.id);
  db.prepare('INSERT INTO room_sync_logs (room_slug, event_type, detail) VALUES (?, ?, ?)').run(
    room.slug,
    'content_pushed',
    `${nextState.activeTitle || 'slide'} (${nextState.slides.length} slides)`
  );
  return getChurchRoomBySlug(room.slug);
}

export function recordRoomHeartbeat(slug: string): ChurchRoomRecord | null {
  ensureEcosystemSchema();
  const clean = normalizeRoomSlug(slug);
  if (!clean) return null;
  getDb().prepare('UPDATE church_rooms SET last_seen_at = CURRENT_TIMESTAMP WHERE slug = ?').run(clean);
  return getChurchRoomBySlug(clean);
}

export function listRoomSyncLogs(limit = 30) {
  ensureEcosystemSchema();
  return getDb()
    .prepare('SELECT id, room_slug, event_type, detail, created_at FROM room_sync_logs ORDER BY id DESC LIMIT ?')
    .all(Math.max(1, Math.min(100, limit)));
}

// ============================================================================
// FEATURE #12 — ECOSYSTEM IDEMPOTENCY GUARD
// ============================================================================

export function checkIdempotencyKey(key: string): { statusCode: number; body: unknown } | null {
  ensureEcosystemSchema();
  const clean = String(key || '').trim().slice(0, 128);
  if (!clean) return null;
  const row = getDb()
    .prepare('SELECT status_code, response_json, created_at FROM ecosystem_idempotency_keys WHERE idem_key = ?')
    .get(clean) as { status_code: number; response_json: string; created_at: number } | undefined;
  if (!row) return null;
  // Expire after 10 minutes (supports both Unix seconds and legacy millisecond values)
  const createdMs = row.created_at > 1e11 ? row.created_at : row.created_at * 1000;
  if (Date.now() - createdMs > 10 * 60 * 1000) {
    getDb().prepare('DELETE FROM ecosystem_idempotency_keys WHERE idem_key = ?').run(clean);
    return null;
  }
  try {
    return { statusCode: row.status_code, body: JSON.parse(row.response_json) };
  } catch {
    return null;
  }
}

export function recordIdempotencyKey(key: string, endpoint: string, statusCode: number, body: unknown): void {
  ensureEcosystemSchema();
  const clean = String(key || '').trim().slice(0, 128);
  if (!clean) return;
  try {
    const db = getDb();
    db.prepare(
      `INSERT OR REPLACE INTO ecosystem_idempotency_keys (idem_key, endpoint, status_code, response_json, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(clean, endpoint.slice(0, 160), statusCode, JSON.stringify(body ?? {}), Math.floor(Date.now() / 1000));
  } catch {
    // non-fatal
  }
}

// ============================================================================
// FEATURE #13 — SAFE UNIFIED TEMPLATE LIBRARY & IMPORT/EXPORT
// ============================================================================

export type EcosystemTemplateKind = 'presentation' | 'service_plan' | 'lyric_style' | 'production_scene';

const VALID_TEMPLATE_KINDS = new Set<EcosystemTemplateKind>([
  'presentation',
  'service_plan',
  'lyric_style',
  'production_scene',
]);

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeTemplateValue(val: unknown, depth = 0): unknown {
  if (depth > 8) throw new Error('Template nesting exceeds maximum safe depth');
  if (val === null || val === undefined) return val;
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) throw new Error('Template contains non-finite number');
    return val;
  }
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    if (/<script\b|<iframe\b|javascript:|vbscript:|data\s*:\s*text\/html|on(?:error|load|click|mouseover)\s*=|srcdoc\s*=/i.test(val)) {
      throw new Error('Template contains unsafe script or executable content');
    }
    return val.slice(0, 4000);
  }
  if (Array.isArray(val)) {
    if (val.length > 200) throw new Error('Template array exceeds maximum allowed size');
    return val.map((item) => sanitizeTemplateValue(item, depth + 1));
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.getOwnPropertyNames(val)) {
      if (FORBIDDEN_KEYS.has(k)) {
        throw new Error(`Template contains forbidden key: ${k}`);
      }
      out[k.slice(0, 80)] = sanitizeTemplateValue((val as Record<string, unknown>)[k], depth + 1);
    }
    return out;
  }
  throw new Error('Unsupported template value type');
}

export interface EcosystemTemplateRecord {
  id: number;
  template_kind: EcosystemTemplateKind;
  category: string;
  name: string;
  description: string;
  payload: Record<string, unknown>;
  schema_version: string;
  checksum: string;
  created_at: string;
  updated_at: string;
}

function parseTemplateRow(row: Record<string, unknown>): EcosystemTemplateRecord {
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(String(row.payload_json || '{}'));
  } catch {
    payload = {};
  }
  return {
    id: Number(row.id),
    template_kind: row.template_kind as EcosystemTemplateKind,
    category: String(row.category || 'general'),
    name: String(row.name || ''),
    description: String(row.description || ''),
    payload,
    schema_version: String(row.schema_version || 'churchly-template-v1'),
    checksum: String(row.checksum || ''),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export function listEcosystemTemplates(filters?: { kind?: string; category?: string }): EcosystemTemplateRecord[] {
  ensureEcosystemSchema();
  const where: string[] = [];
  const params: string[] = [];
  if (filters?.kind && VALID_TEMPLATE_KINDS.has(filters.kind as EcosystemTemplateKind)) {
    where.push('template_kind = ?');
    params.push(filters.kind);
  }
  if (filters?.category && filters.category !== 'all') {
    where.push('category = ?');
    params.push(filters.category.slice(0, 60));
  }
  const rows = getDb()
    .prepare(`SELECT * FROM ecosystem_templates${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY updated_at DESC, id DESC`)
    .all(...params) as Array<Record<string, unknown>>;
  return rows.map(parseTemplateRow);
}

export function createEcosystemTemplate(input: {
  templateKind: string;
  category?: string;
  name: string;
  description?: string;
  payload: unknown;
}): EcosystemTemplateRecord {
  ensureEcosystemSchema();
  const kind = String(input.templateKind || '').trim() as EcosystemTemplateKind;
  if (!VALID_TEMPLATE_KINDS.has(kind)) {
    throw new Error('Invalid templateKind. Must be presentation, service_plan, lyric_style, or production_scene');
  }
  const name = String(input.name || '').trim().slice(0, 140);
  if (!name) throw new Error('Template name is required');
  if (/<script\b|javascript:/i.test(name)) throw new Error('Unsafe template name');
  const description = String(input.description || '').trim().slice(0, 500);
  if (/<script\b|javascript:/i.test(description)) throw new Error('Unsafe template description');
  const category = String(input.category || 'general').trim().slice(0, 60) || 'general';
  if (!input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload)) {
    throw new Error('Template payload must be a JSON object');
  }

  const cleanPayload = sanitizeTemplateValue(input.payload) as Record<string, unknown>;
  const payloadJson = JSON.stringify(cleanPayload);
  const checksum = crypto.createHash('sha256').update(payloadJson).digest('hex');

  const db = getDb();
  const r = db
    .prepare(
      `INSERT INTO ecosystem_templates (template_kind, category, name, description, payload_json, schema_version, checksum)
       VALUES (?, ?, ?, ?, ?, 'churchly-template-v1', ?)`
    )
    .run(kind, category, name, description, payloadJson, checksum);
  return parseTemplateRow(db.prepare('SELECT * FROM ecosystem_templates WHERE id = ?').get(Number(r.lastInsertRowid)) as Record<string, unknown>);
}

export function updateEcosystemTemplate(
  id: number,
  patch: {
    category?: string;
    name?: string;
    description?: string;
    payload?: unknown;
  }
): EcosystemTemplateRecord | null {
  ensureEcosystemSchema();
  const db = getDb();
  const existing = db
    .prepare('SELECT * FROM ecosystem_templates WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  if (!existing) return null;
  const cur = parseTemplateRow(existing);

  const name = typeof patch.name === 'string' ? patch.name.trim().slice(0, 140) : cur.name;
  if (!name) throw new Error('Template name is required');
  if (/<script\b|javascript:/i.test(name)) throw new Error('Unsafe template name');
  const description = typeof patch.description === 'string' ? patch.description.trim().slice(0, 500) : cur.description;
  if (/<script\b|javascript:/i.test(description)) throw new Error('Unsafe template description');
  const category = typeof patch.category === 'string' && patch.category.trim() ? patch.category.trim().slice(0, 60) : cur.category;
  const nextPayload =
    patch.payload !== undefined
      ? (() => {
          if (!patch.payload || typeof patch.payload !== 'object' || Array.isArray(patch.payload)) {
            throw new Error('Template payload must be a JSON object');
          }
          return sanitizeTemplateValue(patch.payload) as Record<string, unknown>;
        })()
      : cur.payload;
  const payloadJson = JSON.stringify(nextPayload);
  const checksum = crypto.createHash('sha256').update(payloadJson).digest('hex');

  db.prepare(
    `UPDATE ecosystem_templates
     SET category = ?, name = ?, description = ?, payload_json = ?, checksum = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`
  ).run(category, name, description, payloadJson, checksum, id);
  return parseTemplateRow(db.prepare('SELECT * FROM ecosystem_templates WHERE id = ?').get(id) as Record<string, unknown>);
}

export function exportEcosystemTemplateBundle(id: number) {
  ensureEcosystemSchema();
  const row = getDb().prepare('SELECT * FROM ecosystem_templates WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  const tpl = parseTemplateRow(row);
  return {
    format: 'churchly-template-v1',
    exportedAt: new Date().toISOString(),
    templateKind: tpl.template_kind,
    category: tpl.category,
    name: tpl.name,
    description: tpl.description,
    checksum: tpl.checksum,
    payload: tpl.payload,
  };
}

export function importEcosystemTemplateBundle(rawBundle: unknown): EcosystemTemplateRecord {
  if (!rawBundle || typeof rawBundle !== 'object' || Array.isArray(rawBundle)) {
    throw new Error('Invalid template bundle JSON');
  }
  const obj = rawBundle as Record<string, unknown>;
  if (obj.format !== 'churchly-template-v1') {
    throw new Error('Unsupported template format (expected churchly-template-v1)');
  }
  if (!obj.payload || typeof obj.payload !== 'object' || Array.isArray(obj.payload)) {
    throw new Error('Template payload must be a JSON object');
  }
  // Strictly sanitize BEFORE computing checksum or inserting anything into SQLite
  const cleanPayload = sanitizeTemplateValue(obj.payload) as Record<string, unknown>;
  const expected = crypto
    .createHash('sha256')
    .update(JSON.stringify(cleanPayload))
    .digest('hex');
  const provided = String(obj.checksum ?? '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(provided) || provided !== expected) {
    throw new Error('Template checksum missing or mismatch — file may be corrupted or modified');
  }
  return createEcosystemTemplate({
    templateKind: String(obj.templateKind || ''),
    category: String(obj.category || 'imported'),
    name: String(obj.name || ''),
    description: String(obj.description || ''),
    payload: cleanPayload,
  });
}

export function deleteEcosystemTemplate(id: number): boolean {
  ensureEcosystemSchema();
  return Number(getDb().prepare('DELETE FROM ecosystem_templates WHERE id = ?').run(id).changes || 0) > 0;
}
