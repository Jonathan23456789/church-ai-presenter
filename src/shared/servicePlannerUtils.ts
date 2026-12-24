import type {
  BilingualVerseComparisonRow,
  PresentationSlide,
  ServicePlanSection,
  ServicePlanV2,
  ServicePlaylistItem,
  ServiceSectionType,
  ServiceTimelineState,
  StageTimerState,
  UILanguage,
} from './types';

export const SERVICE_SECTION_CATALOG: Array<{
  type: ServiceSectionType;
  labelAr: string;
  labelEn: string;
  defaultDurationSec: number;
}> = [
  { type: 'opening', labelAr: 'افتتاح وترحيب', labelEn: 'Opening Welcome', defaultDurationSec: 300 },
  { type: 'hymns', labelAr: 'ترانيم وتسبيح', labelEn: 'Hymns & Worship', defaultDurationSec: 900 },
  { type: 'prayer', labelAr: 'فقرة صلاة', labelEn: 'Prayer Time', defaultDurationSec: 300 },
  { type: 'bible', labelAr: 'قراءة كتابية', labelEn: 'Scripture Reading', defaultDurationSec: 420 },
  { type: 'sermon', labelAr: 'العظة / الكلمة', labelEn: 'Sermon / Teaching', defaultDurationSec: 1800 },
  { type: 'announcements', labelAr: 'الإعلانات الكنسية', labelEn: 'Announcements', defaultDurationSec: 240 },
  { type: 'video', labelAr: 'عرض فيديو', labelEn: 'Video Item', defaultDurationSec: 300 },
  { type: 'image', labelAr: 'عرض صور', labelEn: 'Image Slide', defaultDurationSec: 180 },
  { type: 'pdf', labelAr: 'مستند PDF', labelEn: 'PDF Document', defaultDurationSec: 300 },
  { type: 'custom', labelAr: 'فقرة مخصصة', labelEn: 'Custom Section', defaultDurationSec: 300 },
];

export function getSectionTypeMeta(type: ServiceSectionType, lang: UILanguage): string {
  const found = SERVICE_SECTION_CATALOG.find((c) => c.type === type);
  if (!found) return type;
  return lang === 'ar' ? found.labelAr : found.labelEn;
}

export function calculateTotalDurationSec(sections: ServicePlanSection[]): number {
  return sections.reduce((sum, s) => {
    if (s.skipped) return sum;
    const val = Number(s.durationSec);
    return sum + (Number.isFinite(val) && val > 0 ? Math.round(val) : 0);
  }, 0);
}

export function formatMinutesSeconds(totalSec: number): string {
  const safe = Math.max(0, Math.round(Number(totalSec) || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function reorderSections<T>(list: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length ||
    fromIndex === toIndex
  ) {
    return list;
  }
  const copy = [...list];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

export function computeLiveTimerDisplaySec(timer: StageTimerState, nowMs = Date.now()): {
  elapsedSec: number;
  displaySec: number;
  isOvertime: boolean;
} {
  let elapsed = Math.max(0, Number(timer.elapsedSec) || 0);
  if (timer.running && timer.startedAtMs) {
    elapsed += Math.max(0, (nowMs - timer.startedAtMs) / 1000);
  }
  const roundedElapsed = Math.floor(elapsed);
  if (timer.mode === 'countdown') {
    const remaining = Math.max(0, (Number(timer.durationSec) || 0) - roundedElapsed);
    return {
      elapsedSec: roundedElapsed,
      displaySec: remaining,
      isOvertime: roundedElapsed > (Number(timer.durationSec) || 0),
    };
  }
  return {
    elapsedSec: roundedElapsed,
    displaySec: roundedElapsed,
    isOvertime: timer.durationSec > 0 && roundedElapsed > timer.durationSec,
  };
}

export function computeServiceTimelineMetrics(
  timeline: ServiceTimelineState | undefined,
  nowMs = Date.now()
): {
  actualElapsedSec: number;
  totalPlannedSec: number;
  remainingSec: number;
  varianceSec: number;
  activeSegmentElapsedSec: number;
  activeSegmentPlannedSec: number;
  activeSegmentVarianceSec: number;
} {
  if (!timeline) {
    return {
      actualElapsedSec: 0,
      totalPlannedSec: 0,
      remainingSec: 0,
      varianceSec: 0,
      activeSegmentElapsedSec: 0,
      activeSegmentPlannedSec: 0,
      activeSegmentVarianceSec: 0,
    };
  }
  const actualElapsedSec = timeline.serviceStartedAtMs
    ? Math.max(0, Math.floor((nowMs - timeline.serviceStartedAtMs) / 1000))
    : 0;
  const activeSegmentElapsedSec = timeline.activeSegmentStartedAtMs
    ? Math.max(0, Math.floor((nowMs - timeline.activeSegmentStartedAtMs) / 1000))
    : 0;
  const totalPlannedSec = Math.max(0, Math.round(timeline.totalPlannedSec || 0));
  const activeSegmentPlannedSec = Math.max(0, Math.round(timeline.activeSegmentPlannedSec || 0));
  const completedPlannedSec = Math.max(0, Math.round(timeline.completedPlannedSec || 0));
  const remainingSec = Math.max(0, totalPlannedSec - actualElapsedSec);
  const expectedByNowSec = completedPlannedSec + activeSegmentPlannedSec;
  const varianceSec =
    expectedByNowSec > 0 && timeline.serviceStartedAtMs
      ? actualElapsedSec - expectedByNowSec
      : 0;
  const activeSegmentVarianceSec =
    activeSegmentPlannedSec > 0 && timeline.activeSegmentStartedAtMs
      ? activeSegmentElapsedSec - activeSegmentPlannedSec
      : 0;

  return {
    actualElapsedSec,
    totalPlannedSec,
    remainingSec,
    varianceSec,
    activeSegmentElapsedSec,
    activeSegmentPlannedSec,
    activeSegmentVarianceSec,
  };
}

export function convertSectionsToPlaylistCues(
  sections: ServicePlanSection[],
  nowIso = new Date().toISOString()
): ServicePlaylistItem[] {
  return sections.map((sec, idx) => {
    const sharedMeta = {
      sectionType: sec.sectionType,
      durationSec: sec.durationSec,
      speakerName: sec.speakerName?.trim() || undefined,
      cueNote: (sec.cueNote || sec.notes || '').trim() || undefined,
      cueKind: sec.cueKind || 'general',
      skipped: Boolean(sec.skipped),
    };
    if (sec.cue) {
      return {
        ...sec.cue,
        ...sharedMeta,
        id: `cue-${sec.id || idx}-${idx}`,
        addedAt: nowIso,
      };
    }
    const itemTypeMap: Record<ServiceSectionType, ServicePlaylistItem['itemType']> = {
      opening: 'custom',
      hymns: 'custom',
      prayer: 'custom',
      bible: 'custom',
      sermon: 'custom',
      announcements: 'announcement',
      video: 'video',
      image: 'image',
      pdf: 'pdf',
      custom: 'custom',
    };
    return {
      id: `cue-${sec.id || idx}-${idx}`,
      itemType: itemTypeMap[sec.sectionType] || 'custom',
      title: sec.title,
      subtitle: sec.subtitle || sec.notes || '',
      ...sharedMeta,
      customSlide: {
        title: sec.title,
        subtitle: sec.subtitle || '',
        body: sec.notes || sec.title,
        direction: /[\u0600-\u06FF]/.test(`${sec.title} ${sec.notes || ''}`) ? 'rtl' : 'ltr',
      },
      addedAt: nowIso,
    };
  });
}

export function formatServicePlanAsText(plan: Pick<ServicePlanV2, 'name' | 'scheduled_date' | 'theme_topic' | 'total_duration_sec' | 'sections' | 'notes'>): string {
  const lines: string[] = [
    `Churchly Service Plan: ${plan.name}`,
    plan.scheduled_date ? `Date: ${plan.scheduled_date}` : '',
    plan.theme_topic ? `Theme: ${plan.theme_topic}` : '',
    `Total Duration: ${formatMinutesSeconds(plan.total_duration_sec)}`,
    '----------------------------------------',
  ].filter(Boolean);

  plan.sections.forEach((sec, idx) => {
    const speakerStr = sec.speakerName ? ` · Speaker: ${sec.speakerName}` : '';
    const skippedStr = sec.skipped ? ' [SKIPPED]' : '';
    lines.push(
      `${idx + 1}. [${sec.sectionType.toUpperCase()}] ${sec.title} (${formatMinutesSeconds(sec.durationSec)})${speakerStr}${skippedStr}`
    );
    if (sec.subtitle) lines.push(`   ${sec.subtitle}`);
    if (sec.cueNote) lines.push(`   Cue (${sec.cueKind || 'general'}): ${sec.cueNote}`);
    if (sec.notes) lines.push(`   Notes: ${sec.notes}`);
  });

  if (plan.notes) {
    lines.push('----------------------------------------');
    lines.push(`Plan Notes: ${plan.notes}`);
  }
  return lines.join('\n');
}

export function buildBilingualBibleSlides(
  rows: BilingualVerseComparisonRow[],
  bookCode: string,
  chapter: number,
  groupSize = 1
): PresentationSlide[] {
  if (rows.length === 0) return [];
  const step = Math.max(1, Math.min(4, Math.round(groupSize)));
  const slides: PresentationSlide[] = [];
  for (let i = 0; i < rows.length; i += step) {
    const chunk = rows.slice(i, i + step);
    const vStart = chunk[0].verse;
    const vEnd = chunk[chunk.length - 1].verse;
    const verseLabel = vStart === vEnd ? `${vStart}` : `${vStart}-${vEnd}`;
    const arName = chunk[0].bookNameAr || bookCode;
    const enName = chunk[0].bookNameEn || bookCode;

    const arBody = chunk
      .map((r) => `${chunk.length > 1 ? `(${r.verse}) ` : ''}${r.svdText}`)
      .filter(Boolean)
      .join('\n');
    const enBody = chunk
      .map((r) => `${chunk.length > 1 ? `(${r.verse}) ` : ''}${r.webText}`)
      .filter(Boolean)
      .join('\n');

    slides.push({
      id: `bilingual-${bookCode}-${chapter}-${vStart}-${vEnd}`,
      itemType: 'bible',
      title: `${arName} ${chapter}:${verseLabel} | ${enName}`,
      subtitle: `${arName} ${chapter}:${verseLabel}`,
      body: arBody || enBody,
      secondaryBody: enBody && arBody ? enBody : undefined,
      direction: 'rtl',
      reference: `${arName} ${chapter}:${verseLabel} · ${enName} ${chapter}:${verseLabel}`,
      label: 'SVD + WEB',
    });
  }
  return slides;
}
