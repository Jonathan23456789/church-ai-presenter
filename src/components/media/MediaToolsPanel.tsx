// © 2026 Jonathan. All Rights Reserved.
// Group 4 (#20, #21, #23, #24, #25, #27): Media Tools panel for
// Non-Destructive Media Editor, Video Trimming, Ambient Backgrounds, Format Conversion,
// Automatic WebVTT Subtitles + Cue Editor/Export, and Content Version History + Diff/Restore.
import React, { useEffect, useState } from 'react';
import {
  Download,
  Eye,
  History,
  Palette,
  Plus,
  RefreshCw,
  Save,
  Scissors,
  Sliders,
  Subtitles,
  Trash2,
} from 'lucide-react';
import { studioFetch } from '../../utils/studioApi';
import type { MediaItem, UILanguage } from '../../shared/types';

interface AmbientPreset {
  id: string;
  nameAr: string;
  nameEn: string;
  kind: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

interface SubtitleCue {
  id: number;
  startSec: number;
  endSec: number;
  text: string;
}

interface SubtitleCapabilities {
  strictOfflineActive: boolean;
  localWhisperAvailable: boolean;
  cloudGeminiAsrAvailable: boolean;
  audioActivityAlignmentAvailable: boolean;
  activeAsrEngine?: 'local_whisper' | 'gemini_3_5_transcribe' | 'none';
  limitationNote: string;
  limitationNoteAr?: string;
}

interface ContentVersion {
  id: number;
  entity_type: 'hymn' | 'announcement' | 'note';
  entity_id: number;
  title: string;
  note: string;
  created_at: string;
}

interface VersionDetail {
  version: ContentVersion;
  snapshot: Record<string, unknown>;
  currentRecord: Record<string, unknown> | null;
}

interface SnapshotTargetOption {
  id: number;
  label: string;
}

export const MediaToolsPanel: React.FC<{
  lang: UILanguage;
  initialMediaId?: number;
  onRefreshPresentation?: () => void;
}> = ({
  lang,
  initialMediaId,
  onRefreshPresentation,
}) => {
  const isAr = lang === 'ar';
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);
  const [selectedId, setSelectedId] = useState<number>(initialMediaId || 0);

  useEffect(() => {
    if (initialMediaId && initialMediaId > 0) {
      setSelectedId(initialMediaId);
    }
  }, [initialMediaId]);

  // Ambient (#23)
  const [presets, setPresets] = useState<AmbientPreset[]>([]);
  const [ambientEnabled, setAmbientEnabled] = useState(false);
  const [activePresetId, setActivePresetId] = useState('rose_sanctuary');
  const [hoveredPresetId, setHoveredPresetId] = useState<string | null>(null);
  const [customImageUrl, setCustomImageUrl] = useState('');

  // Editor adjustments (#20)
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [flipH, setFlipH] = useState(false);
  const [aspectPreset, setAspectPreset] = useState<'auto' | '16:9' | '4:3' | '1:1'>('auto');

  // Trim / Convert (#21, #24)
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(10);
  const [targetFormat, setTargetFormat] = useState<'mp4' | 'webm' | 'mp3' | 'wav'>('mp4');

  // Subtitles (#25)
  const [subText, setSubText] = useState('');
  const [subLanguage, setSubLanguage] = useState<'auto' | 'ar' | 'en'>('auto');
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [hasSavedVtt, setHasSavedVtt] = useState(false);
  const [asrCapabilities, setAsrCapabilities] = useState<SubtitleCapabilities | null>(null);
  const [subDisplay, setSubDisplay] = useState({
    fontSizePx: 28,
    position: 'bottom' as 'bottom' | 'top',
    showOnProjector: true,
    showOnStage: true,
    showOnAudience: false,
  });

  // Version History (#27)
  const [versions, setVersions] = useState<ContentVersion[]>([]);
  const [snapEntityType, setSnapEntityType] = useState<'announcement' | 'note' | 'hymn'>('announcement');
  const [snapTargetId, setSnapTargetId] = useState<number>(0);
  const [snapTargets, setSnapTargets] = useState<SnapshotTargetOption[]>([]);
  const [snapNote, setSnapNote] = useState('');
  const [inspectedVersion, setInspectedVersion] = useState<VersionDetail | null>(null);

  const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const flash = (text: string, isError = false) => {
    setNotice({ text, isError });
    window.setTimeout(() => setNotice(null), 5000);
  };

  const loadData = async () => {
    try {
      const [mRes, bRes, vRes] = await Promise.all([
        fetch('/api/media'),
        fetch('/api/backgrounds/ambient'),
        fetch('/api/versions'),
      ]);
      if (mRes.ok) {
        const data = await mRes.json();
        const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
        setMediaItems(list);
        setSelectedId((cur) => {
          if (initialMediaId && list.some((m: MediaItem) => m.id === initialMediaId)) return initialMediaId;
          if (cur && list.some((m: MediaItem) => m.id === cur)) return cur;
          return list[0]?.id || 0;
        });
      }
      if (bRes.ok) {
        const data = await bRes.json();
        if (Array.isArray(data?.presets)) setPresets(data.presets);
        if (data?.active) {
          setAmbientEnabled(Boolean(data.active.enabled));
          setActivePresetId(String(data.active.presetId || 'rose_sanctuary'));
          setCustomImageUrl(String(data.active.customImageUrl || ''));
        }
      }
      if (vRes.ok) {
        const rows = await vRes.json();
        if (Array.isArray(rows)) setVersions(rows);
      }
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    loadData();
    fetch('/api/subtitles/settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setSubDisplay({
            fontSizePx: Number(d.fontSizePx || 28),
            position: d.position === 'top' ? 'top' : 'bottom',
            showOnProjector: d.showOnProjector !== false,
            showOnStage: d.showOnStage !== false,
            showOnAudience: Boolean(d.showOnAudience),
          });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setCues([]);
      setHasSavedVtt(false);
      return;
    }
    fetch(`/api/media/${selectedId}/editor-settings`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setBrightness(Number(d.brightness ?? 100));
        setContrast(Number(d.contrast ?? 100));
        setSaturation(Number(d.saturation ?? 100));
        setFlipH(Boolean(d.flipHorizontal));
        setAspectPreset(d.aspectPreset || 'auto');
      })
      .catch(() => {});

    fetch(`/api/media/${selectedId}/subtitles`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setCues(Array.isArray(d.cues) ? d.cues : []);
        setHasSavedVtt(Boolean(d.subtitlePath && d.vtt));
        if (d.capabilities) setAsrCapabilities(d.capabilities);
      })
      .catch(() => {});
  }, [selectedId]);

  useEffect(() => {
    let active = true;
    const fetchTargets = async () => {
      try {
        if (snapEntityType === 'announcement') {
          const r = await fetch('/api/announcements');
          if (!r.ok || !active) return;
          const rows = (await r.json()) as Array<{ id: number; title: string }>;
          const mapped = Array.isArray(rows) ? rows.map((x) => ({ id: x.id, label: x.title || `#${x.id}` })) : [];
          setSnapTargets(mapped);
          setSnapTargetId(mapped[0]?.id || 0);
        } else if (snapEntityType === 'note') {
          const r = await fetch('/api/notes/library', { credentials: 'same-origin' });
          if (!r.ok || !active) return;
          const rows = (await r.json()) as Array<{ id: number; segment_title: string; note_text: string }>;
          const mapped = Array.isArray(rows)
            ? rows.map((x) => ({ id: x.id, label: x.segment_title || x.note_text.slice(0, 40) || `#${x.id}` }))
            : [];
          setSnapTargets(mapped);
          setSnapTargetId(mapped[0]?.id || 0);
        } else {
          const r = await fetch('/api/hymns?limit=40');
          if (!r.ok || !active) return;
          const data = await r.json();
          const list = (Array.isArray(data) ? data : data?.hymns || []) as Array<{ id: number; title: string }>;
          const mapped = list.map((x) => ({ id: x.id, label: x.title || `#${x.id}` }));
          setSnapTargets(mapped);
          setSnapTargetId(mapped[0]?.id || 0);
        }
      } catch {
        if (active) setSnapTargets([]);
      }
    };
    fetchTargets();
    return () => {
      active = false;
    };
  }, [snapEntityType]);

  const handleSaveEditor = async () => {
    if (!selectedId) return;
    setBusy(true);
    try {
      await studioFetch(`/api/media/${selectedId}/editor-settings`, {
        method: 'PUT',
        body: JSON.stringify({
          brightness,
          contrast,
          saturation,
          flipHorizontal: flipH,
          aspectPreset,
        }),
      });
      flash(isAr ? 'تم حفظ تعديلات الوسائط.' : 'Media adjustments saved.');
    } catch (err) {
      flash((err as Error).message || 'Failed to save.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleTrim = async () => {
    if (!selectedId) return;
    setBusy(true);
    try {
      const data = await studioFetch<{ title?: string }>(`/api/media/${selectedId}/trim`, {
        method: 'POST',
        body: JSON.stringify({ startSec: trimStart, endSec: trimEnd }),
      });
      flash(isAr ? `تم إنشاء مقطع مقصوص: ${data.title || ''}` : `Created trimmed clip: ${data.title || ''}`);
      loadData();
    } catch (err) {
      flash((err as Error).message || 'Trim failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleConvert = async () => {
    if (!selectedId) return;
    setBusy(true);
    try {
      await studioFetch(`/api/media/${selectedId}/convert`, {
        method: 'POST',
        body: JSON.stringify({ targetFormat }),
      });
      flash(isAr ? `تم التحويل إلى ${targetFormat.toUpperCase()}` : `Converted to ${targetFormat.toUpperCase()}`);
      loadData();
    } catch (err) {
      flash((err as Error).message || 'Conversion failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleAutoSubtitles = async (useSpeechToText = false) => {
    if (!selectedId) return;
    setBusy(true);
    try {
      const data = await studioFetch<{
        cueCount?: number;
        nonSilentSegmentsCount?: number;
        mode?: string;
        modelUsed?: string;
        cues?: SubtitleCue[];
        capabilities?: SubtitleCapabilities;
      }>(`/api/media/${selectedId}/subtitles/auto-generate`, {
        method: 'POST',
        body: JSON.stringify({
          text: useSpeechToText ? '' : subText,
          languageHint: subLanguage,
        }),
      });
      if (Array.isArray(data.cues)) setCues(data.cues);
      if (data.capabilities) setAsrCapabilities(data.capabilities);
      setHasSavedVtt(true);
      if (data.mode === 'gemini_transcribe_asr' || data.mode === 'local_whisper_asr') {
        flash(
          isAr
            ? `تم تفريغ الصوت وتوليد ${data.cueCount || 0} شريحة WebVTT (${data.modelUsed || data.mode}).`
            : `Transcribed ${data.cueCount || 0} WebVTT cues from audio (${data.modelUsed || data.mode}).`
        );
      } else {
        flash(
          isAr
            ? `تمت محاذاة ${data.cueCount || 0} شريحة ترجمة مع ${data.nonSilentSegmentsCount || 1} مقطع صوتي نشط.`
            : `Aligned ${data.cueCount || 0} WebVTT cues across ${data.nonSilentSegmentsCount || 1} active audio segment(s).`
        );
        setSubText('');
      }
    } catch (err) {
      flash((err as Error).message || 'Subtitle generation failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCues = async () => {
    if (!selectedId || cues.length === 0) return;
    setBusy(true);
    try {
      const res = await studioFetch<{ cues?: SubtitleCue[]; cueCount?: number }>(
        `/api/media/${selectedId}/subtitles`,
        {
          method: 'PUT',
          body: JSON.stringify({ cues }),
        }
      );
      if (Array.isArray(res.cues)) setCues(res.cues);
      setHasSavedVtt(true);
      flash(isAr ? `تم حفظ ${res.cueCount || cues.length} سطر ترجمة.` : `Saved ${res.cueCount || cues.length} subtitle cues.`);
    } catch (err) {
      flash((err as Error).message || 'Failed to save cues.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAmbient = async (presetId: string, enabled: boolean, nextCustomUrl?: string) => {
    const prevPresetId = activePresetId;
    const prevEnabled = ambientEnabled;
    setActivePresetId(presetId);
    setAmbientEnabled(enabled);
    try {
      const saved = await studioFetch<{ presetId: string; enabled: boolean; customImageUrl?: string }>(
        '/api/backgrounds/ambient',
        {
          method: 'PUT',
          body: JSON.stringify({
            presetId,
            enabled,
            ...(nextCustomUrl !== undefined ? { customImageUrl: nextCustomUrl } : {}),
          }),
        }
      );
      setActivePresetId(saved.presetId);
      setAmbientEnabled(saved.enabled);
      setCustomImageUrl(saved.customImageUrl || '');
      flash(
        saved.enabled
          ? isAr ? 'تم تفعيل خلفية العرض على البروجكتور.' : 'Ambient background active on projector.'
          : isAr ? 'تم إيقاف الخلفية البصرية.' : 'Ambient background turned off.'
      );
      onRefreshPresentation?.();
    } catch (err) {
      setActivePresetId(prevPresetId);
      setAmbientEnabled(prevEnabled);
      flash((err as Error).message || 'Ambient background update failed.', true);
    }
  };

  const handleCaptureSnapshot = async () => {
    if (!snapTargetId) return;
    setBusy(true);
    try {
      await studioFetch('/api/versions', {
        method: 'POST',
        body: JSON.stringify({
          entityType: snapEntityType,
          entityId: snapTargetId,
          captureCurrent: true,
          note: snapNote.trim(),
        }),
      });
      setSnapNote('');
      flash(isAr ? 'تم حفظ لقطة إصدار جديدة.' : 'Live content snapshot saved.');
      loadData();
    } catch (err) {
      flash((err as Error).message || 'Snapshot failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const previewPreset =
    presets.find((p) => p.id === (hoveredPresetId || activePresetId)) || presets[0];

  return (
    <div data-testid="media-tools-panel" className="space-y-4">
      {notice && (
        <div
          data-testid="media-tools-notice"
          className={`px-3.5 py-2 rounded-xl text-xs font-medium border ${
            notice.isError
              ? 'bg-[var(--semantic-danger)]/15 border-[var(--semantic-danger)] text-[var(--semantic-danger)]'
              : 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)]'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Ambient Background Visual Engine (#23) */}
      <section className="studio-surface rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Palette className="w-4 h-4 text-[var(--accent-ink)]" />
            <span>{isAr ? 'محرك الخلفيات البصرية (/present)' : 'Ambient Background Visual Engine'}</span>
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={ambientEnabled}
                onChange={(e) => handleSaveAmbient(activePresetId, e.target.checked)}
              />
              <span>{isAr ? 'تفعيل على شاشة العرض' : 'Enable on Projector'}</span>
            </label>
            {ambientEnabled && (
              <button
                data-testid="ambient-turn-off-btn"
                type="button"
                onClick={() => handleSaveAmbient(activePresetId, false)}
                className="studio-btn-secondary px-2.5 py-1 rounded-lg text-xs cursor-pointer"
              >
                {isAr ? 'إيقاف الخلفية' : 'Turn Off'}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
          <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                data-testid={`ambient-preset-${p.id}`}
                onMouseEnter={() => setHoveredPresetId(p.id)}
                onMouseLeave={() => setHoveredPresetId(null)}
                onClick={() => handleSaveAmbient(p.id, ambientEnabled)}
                className={`rounded-xl p-2.5 border text-start cursor-pointer transition-colors ${
                  activePresetId === p.id
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)]'
                }`}
              >
                <div
                  className="h-9 rounded-lg mb-2"
                  style={{
                    background: `linear-gradient(135deg, ${p.primaryColor}, ${p.secondaryColor}, ${p.accentColor})`,
                  }}
                />
                <div className="text-[11px] font-semibold truncate">{isAr ? p.nameAr : p.nameEn}</div>
              </button>
            ))}
          </div>

          {/* Live Stage Preview (#23) */}
          <div className="lg:col-span-4 flex flex-col gap-2">
            <div
              data-testid="ambient-preview-card"
              className="relative flex-1 min-h-[112px] rounded-xl overflow-hidden border border-[var(--border-hairline)] flex flex-col items-center justify-center p-3 text-center"
              style={
                previewPreset
                  ? {
                      background: `radial-gradient(circle at 20% 20%, ${previewPreset.accentColor}45, transparent 60%), linear-gradient(135deg, ${previewPreset.primaryColor}, ${previewPreset.secondaryColor})`,
                    }
                  : { backgroundColor: '#101A38' }
              }
            >
              {customImageUrl && (
                <img
                  src={customImageUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="absolute inset-0 w-full h-full object-cover opacity-50 pointer-events-none"
                />
              )}
              <div className="relative z-10 text-white">
                <div className="text-[10px] uppercase tracking-wider opacity-80">
                  {ambientEnabled ? (isAr ? 'معاينة البث المباشر' : 'LIVE PREVIEW') : isAr ? 'معاينة النمط' : 'STAGE PREVIEW'}
                </div>
                <div className="text-sm font-semibold mt-1">
                  {isAr ? 'الرَّبُّ رَاعِيَّ فَلَا يُعْوِزُنِي شَيْءٌ' : 'The Lord is my shepherd'}
                </div>
              </div>
            </div>
            <div className="flex gap-1.5 text-xs">
              <input
                data-testid="ambient-custom-url-input"
                value={customImageUrl}
                onChange={(e) => setCustomImageUrl(e.target.value)}
                placeholder={isAr ? 'رابط صورة مخصصة (اختياري)...' : 'Optional image URL (https://...)'}
                className="flex-1 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1 text-[11px]"
              />
              <button
                type="button"
                data-testid="ambient-apply-custom-url-btn"
                onClick={() => handleSaveAmbient(activePresetId, ambientEnabled, customImageUrl)}
                className="studio-btn-secondary px-2.5 py-1 rounded-lg text-[11px] cursor-pointer"
              >
                {isAr ? 'تطبيق' : 'Apply'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Media Selector for Editor / Trim / Convert / Subtitles */}
      <section className="studio-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[var(--accent-ink)]" />
            <span>{isAr ? 'محرر الوسائط والقص والتحويل والترجمة' : 'Media Editor, Trim, Convert & Subtitles'}</span>
          </h3>
          <select
            data-testid="media-tools-select"
            value={selectedId}
            onChange={(e) => setSelectedId(Number(e.target.value))}
            className="min-w-[220px] bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-1.5 text-xs"
          >
            {mediaItems.length === 0 && <option value={0}>{isAr ? 'لا توجد وسائط بعد' : 'No media items yet'}</option>}
            {mediaItems.map((m) => (
              <option key={m.id} value={m.id}>
                [{m.media_type}] {m.title}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Non-destructive visual editor (#20) */}
          <div className="studio-well rounded-xl p-4 space-y-3 text-xs">
            <div className="font-semibold">{isAr ? 'التعديلات البصرية (غير إتلافية)' : 'Non-Destructive Visual Adjustments'}</div>
            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span>{isAr ? 'السطوع' : 'Bright'}: {brightness}%</span>
                <input type="range" min={50} max={150} value={brightness} onChange={(e) => setBrightness(Number(e.target.value))} className="w-full accent-[var(--accent-primary)]" />
              </label>
              <label className="space-y-1">
                <span>{isAr ? 'التباين' : 'Contrast'}: {contrast}%</span>
                <input type="range" min={50} max={150} value={contrast} onChange={(e) => setContrast(Number(e.target.value))} className="w-full accent-[var(--accent-primary)]" />
              </label>
              <label className="space-y-1">
                <span>{isAr ? 'التشبع' : 'Sat'}: {saturation}%</span>
                <input type="range" min={0} max={200} value={saturation} onChange={(e) => setSaturation(Number(e.target.value))} className="w-full accent-[var(--accent-primary)]" />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={flipH} onChange={(e) => setFlipH(e.target.checked)} />
                <span>{isAr ? 'قلب أفقي' : 'Flip H'}</span>
              </label>
              <select
                value={aspectPreset}
                onChange={(e) => setAspectPreset(e.target.value as typeof aspectPreset)}
                className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded px-2 py-1"
              >
                <option value="auto">Auto</option>
                <option value="16:9">16:9</option>
                <option value="4:3">4:3</option>
                <option value="1:1">1:1</option>
              </select>
              <button
                type="button"
                disabled={!selectedId || busy}
                onClick={handleSaveEditor}
                className="studio-btn-primary ms-auto px-3 py-1.5 rounded-lg disabled:opacity-50 cursor-pointer"
              >
                {isAr ? 'حفظ التعديل' : 'Save Adjustments'}
              </button>
            </div>
          </div>

          {/* Video Trim (#21) & Format Conversion (#24) */}
          <div className="studio-well rounded-xl p-4 space-y-3 text-xs">
            <div className="space-y-2">
              <div className="font-semibold flex items-center gap-1.5">
                <Scissors className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                <span>{isAr ? 'قص الفيديو / الصوت (FFmpeg)' : 'Video / Audio Trimming (FFmpeg)'}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min={0}
                  value={trimStart}
                  onChange={(e) => setTrimStart(Number(e.target.value) || 0)}
                  aria-label="Trim start seconds"
                  className="w-20 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded px-2 py-1"
                />
                <span>→</span>
                <input
                  type="number"
                  min={1}
                  value={trimEnd}
                  onChange={(e) => setTrimEnd(Number(e.target.value) || 10)}
                  aria-label="Trim end seconds"
                  className="w-20 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded px-2 py-1"
                />
                <button
                  type="button"
                  disabled={!selectedId || busy}
                  onClick={handleTrim}
                  className="studio-btn-secondary ms-auto px-3 py-1.5 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {isAr ? 'قص وإنشاء نسخة' : 'Trim Clip'}
                </button>
              </div>
            </div>
            <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-wrap items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
              <span className="font-semibold">{isAr ? 'تحويل الصيغة:' : 'Convert to:'}</span>
              <select
                value={targetFormat}
                onChange={(e) => setTargetFormat(e.target.value as typeof targetFormat)}
                className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded px-2 py-1"
              >
                <option value="mp4">MP4</option>
                <option value="webm">WebM</option>
                <option value="mp3">MP3</option>
                <option value="wav">WAV</option>
              </select>
              <button
                type="button"
                disabled={!selectedId || busy}
                onClick={handleConvert}
                className="studio-btn-secondary ms-auto px-3 py-1.5 rounded-lg disabled:opacity-50 cursor-pointer"
              >
                {isAr ? 'تحويل الآن' : 'Convert'}
              </button>
            </div>
          </div>
        </div>

        {/* Auto WebVTT Subtitle Alignment & Interactive Cue Editor (#25) */}
        <div className="studio-well rounded-xl p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold flex items-center gap-1.5">
              <Subtitles className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
              <span>{isAr ? 'محاذاة ومحرّر الترجمة (WebVTT + FFmpeg)' : 'WebVTT Subtitles & Audio-Activity Alignment'}</span>
            </div>
            {hasSavedVtt && selectedId > 0 && (
              <div className="flex items-center gap-1.5">
                <a
                  data-testid="subtitle-export-vtt-link"
                  href={`/api/media/${selectedId}/subtitles/export.vtt`}
                  className="studio-btn-secondary px-2.5 py-1 rounded-lg inline-flex items-center gap-1"
                >
                  <Download className="w-3 h-3" />
                  <span>{isAr ? 'تصدير .VTT' : 'Export .VTT'}</span>
                </a>
                <a
                  data-testid="subtitle-export-srt-link"
                  href={`/api/media/${selectedId}/subtitles/export.srt`}
                  className="studio-btn-secondary px-2.5 py-1 rounded-lg inline-flex items-center gap-1"
                >
                  <Download className="w-3 h-3" />
                  <span>{isAr ? 'تصدير .SRT' : 'Export .SRT'}</span>
                </a>
              </div>
            )}
          </div>

          {asrCapabilities && (
            <div
              data-testid="subtitle-asr-capability-banner"
              className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-3 py-2 text-[11px] text-[var(--text-secondary)]"
            >
              {isAr
                ? asrCapabilities.limitationNoteAr || asrCapabilities.limitationNote
                : asrCapabilities.limitationNote}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <label className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1.5">
              <span>{isAr ? 'لغة التفريغ الصوتي:' : 'Transcription Language:'}</span>
              <select
                data-testid="subtitle-language-select"
                value={subLanguage}
                onChange={(e) => setSubLanguage(e.target.value as 'auto' | 'ar' | 'en')}
                className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2 py-1 text-xs"
              >
                <option value="auto">{isAr ? 'تلقائي (عربي + إنجليزي)' : 'Auto (Arabic + English)'}</option>
                <option value="ar">{isAr ? 'العربية' : 'Arabic'}</option>
                <option value="en">{isAr ? 'الإنجليزية' : 'English'}</option>
              </select>
            </label>
            <button
              type="button"
              data-testid="subtitle-auto-transcribe-btn"
              disabled={
                !selectedId ||
                busy ||
                (!asrCapabilities?.localWhisperAvailable && !asrCapabilities?.cloudGeminiAsrAvailable)
              }
              onClick={() => handleAutoSubtitles(true)}
              className="studio-btn-primary px-3 py-1.5 rounded-lg disabled:opacity-50 cursor-pointer"
            >
              {isAr ? 'تفريغ الصوت تلقائياً (ASR)' : 'Auto-Transcribe Audio'}
            </button>
          </div>

          <textarea
            rows={2}
            value={subText}
            onChange={(e) => setSubText(e.target.value)}
            placeholder={isAr ? 'ضع الكلمات أو النص للمحاذاة مع مقاطع الصوت النشطة...' : 'Paste lyrics or transcript lines (one cue per line) to align against detected audio segments...'}
            className="w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-3 py-2"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!selectedId || !subText.trim() || busy}
              onClick={() => handleAutoSubtitles(false)}
              className="studio-btn-primary px-3 py-1.5 rounded-lg disabled:opacity-50 cursor-pointer"
            >
              {isAr ? 'توليد ومحاذاة VTT' : 'Generate & Attach VTT'}
            </button>
            <button
              type="button"
              data-testid="subtitle-add-cue-btn"
              disabled={!selectedId || busy}
              onClick={() =>
                setCues((prev) => {
                  const lastEnd = prev.length ? prev[prev.length - 1].endSec : 0;
                  return [
                    ...prev,
                    { id: Date.now(), startSec: lastEnd, endSec: Number((lastEnd + 2.5).toFixed(2)), text: '' },
                  ];
                })
              }
              className="studio-btn-secondary px-3 py-1.5 rounded-lg inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isAr ? 'إضافة شريحة ترجمة' : 'Add Cue'}</span>
            </button>
          </div>

          {cues.length > 0 && (
            <div data-testid="subtitle-cue-editor" className="space-y-1.5 max-h-56 overflow-y-auto pt-1">
              {cues.map((cue, idx) => (
                <div key={cue.id || idx} className="grid grid-cols-12 gap-1.5 items-center bg-[var(--bg-surface)] p-2 rounded-lg border border-[var(--border-hairline)]">
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    aria-label={`Cue ${idx + 1} start`}
                    value={cue.startSec}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 0;
                      setCues((prev) => prev.map((c, i) => (i === idx ? { ...c, startSec: val } : c)));
                    }}
                    className="col-span-2 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded px-1.5 py-1 text-[11px]"
                  />
                  <input
                    type="number"
                    step="0.1"
                    min={0.1}
                    aria-label={`Cue ${idx + 1} end`}
                    value={cue.endSec}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 0;
                      setCues((prev) => prev.map((c, i) => (i === idx ? { ...c, endSec: val } : c)));
                    }}
                    className="col-span-2 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded px-1.5 py-1 text-[11px]"
                  />
                  <input
                    value={cue.text}
                    aria-label={`Cue ${idx + 1} text`}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCues((prev) => prev.map((c, i) => (i === idx ? { ...c, text: val } : c)));
                    }}
                    className="col-span-7 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded px-2 py-1 text-[11px]"
                  />
                  <button
                    type="button"
                    aria-label="Delete cue"
                    onClick={() => setCues((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 flex justify-center text-[var(--text-secondary)] hover:text-[var(--semantic-danger)] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                data-testid="subtitle-save-cues-btn"
                disabled={busy}
                onClick={handleSaveCues}
                className="studio-btn-primary px-3 py-1.5 rounded-lg inline-flex items-center gap-1 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isAr ? 'حفظ تعديلات الترجمة' : 'Save Edited Cues'}</span>
              </button>
            </div>
          )}

          {/* Subtitle Appearance & Output Screen Routing */}
          <div
            data-testid="subtitle-display-settings"
            className="pt-2.5 border-t border-[var(--border-hairline)] flex flex-wrap items-center gap-3 text-[11px]"
          >
            <span className="font-semibold text-[var(--text-secondary)]">
              {isAr ? 'مظهر الترجمة والشاشات:' : 'Display & Routing:'}
            </span>
            <label className="inline-flex items-center gap-1">
              <span>{isAr ? 'الحجم' : 'Size'}</span>
              <input
                type="number"
                min={16}
                max={54}
                value={subDisplay.fontSizePx}
                onChange={(e) => setSubDisplay((s) => ({ ...s, fontSizePx: Number(e.target.value) || 28 }))}
                className="w-14 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded px-1.5 py-0.5 font-mono-tabular"
              />
              <span>px</span>
            </label>
            <select
              value={subDisplay.position}
              onChange={(e) => setSubDisplay((s) => ({ ...s, position: e.target.value === 'top' ? 'top' : 'bottom' }))}
              aria-label="Subtitle position"
              className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded px-2 py-0.5"
            >
              <option value="bottom">{isAr ? 'أسفل الشاشة' : 'Bottom'}</option>
              <option value="top">{isAr ? 'أعلى الشاشة' : 'Top'}</option>
            </select>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={subDisplay.showOnProjector}
                onChange={(e) => setSubDisplay((s) => ({ ...s, showOnProjector: e.target.checked }))}
              />
              <span>{isAr ? 'البروجكتور' : 'Projector'}</span>
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={subDisplay.showOnStage}
                onChange={(e) => setSubDisplay((s) => ({ ...s, showOnStage: e.target.checked }))}
              />
              <span>{isAr ? 'المنصة' : 'Stage'}</span>
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={subDisplay.showOnAudience}
                onChange={(e) => setSubDisplay((s) => ({ ...s, showOnAudience: e.target.checked }))}
              />
              <span>{isAr ? 'الجمهور' : 'Audience'}</span>
            </label>
            <button
              type="button"
              data-testid="subtitle-save-display-btn"
              onClick={async () => {
                try {
                  const saved = await studioFetch<typeof subDisplay>('/api/subtitles/settings', {
                    method: 'PUT',
                    body: JSON.stringify(subDisplay),
                  });
                  setSubDisplay({
                    fontSizePx: Number(saved.fontSizePx || 28),
                    position: saved.position === 'top' ? 'top' : 'bottom',
                    showOnProjector: Boolean(saved.showOnProjector),
                    showOnStage: Boolean(saved.showOnStage),
                    showOnAudience: Boolean(saved.showOnAudience),
                  });
                  flash(isAr ? 'تم حفظ إعدادات عرض الترجمة.' : 'Subtitle display settings saved.');
                } catch (err) {
                  flash((err as Error).message || 'Failed to save subtitle settings.', true);
                }
              }}
              className="studio-btn-secondary ms-auto px-2.5 py-1 rounded-lg cursor-pointer"
            >
              {isAr ? 'حفظ المظهر' : 'Save Display'}
            </button>
          </div>
        </div>
      </section>

      {/* Content Version History (#27) */}
      <section className="studio-surface rounded-2xl p-5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <History className="w-4 h-4 text-[var(--accent-ink)]" />
            <span>{isAr ? 'سجل إصدارات المحتوى والاسترجاع' : 'Content Version History'}</span>
          </h3>
        </div>

        {/* Live Snapshot Capture bar */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2 studio-well rounded-xl p-3">
          <select
            data-testid="version-entity-type-select"
            value={snapEntityType}
            onChange={(e) => setSnapEntityType(e.target.value as typeof snapEntityType)}
            className="md:col-span-3 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2 py-1.5"
          >
            <option value="announcement">{isAr ? 'إعلان' : 'Announcement'}</option>
            <option value="note">{isAr ? 'ملاحظة' : 'Note'}</option>
            <option value="hymn">{isAr ? 'ترنيمة' : 'Hymn'}</option>
          </select>
          <select
            data-testid="version-entity-target-select"
            value={snapTargetId}
            onChange={(e) => setSnapTargetId(Number(e.target.value))}
            className="md:col-span-4 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2 py-1.5"
          >
            {snapTargets.length === 0 && <option value={0}>{isAr ? 'لا عناصر متاحة' : 'No items'}</option>}
            {snapTargets.map((t) => (
              <option key={t.id} value={t.id}>
                #{t.id} · {t.label}
              </option>
            ))}
          </select>
          <input
            data-testid="version-snapshot-note-input"
            value={snapNote}
            onChange={(e) => setSnapNote(e.target.value)}
            placeholder={isAr ? 'ملاحظة اللقطة...' : 'Snapshot note...'}
            className="md:col-span-3 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5"
          />
          <button
            type="button"
            data-testid="version-capture-btn"
            disabled={!snapTargetId || busy}
            onClick={handleCaptureSnapshot}
            className="md:col-span-2 studio-btn-primary px-3 py-1.5 rounded-lg disabled:opacity-50 cursor-pointer"
          >
            {isAr ? 'حفظ لقطة' : 'Capture'}
          </button>
        </div>

        {versions.length === 0 ? (
          <p className="text-[var(--text-secondary)]">
            {isAr ? 'لا توجد لقطات إصدارات محفوظة بعد.' : 'No saved content snapshots yet.'}
          </p>
        ) : (
          <div className="space-y-1.5 max-h-56 overflow-y-auto">
            {versions.map((v) => (
              <div key={v.id} data-testid={`version-row-${v.id}`} className="studio-well rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold">{v.title}</span>{' '}
                  <span className="text-[10px] text-[var(--accent-ink)]">({v.entity_type} #{v.entity_id})</span>
                  {v.note && <span className="text-[10px] text-[var(--text-secondary)] ms-1.5">· {v.note}</span>}
                  <div className="text-[10px] text-[var(--text-secondary)]">{v.created_at}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid={`version-inspect-btn-${v.id}`}
                    onClick={async () => {
                      try {
                        const detail = await studioFetch<VersionDetail>(`/api/versions/${v.id}`);
                        setInspectedVersion(detail);
                      } catch (err) {
                        flash((err as Error).message || 'Could not inspect version.', true);
                      }
                    }}
                    className="studio-btn-secondary px-2 py-1 rounded inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Eye className="w-3 h-3" />
                    <span>{isAr ? 'معاينة' : 'Inspect'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid={`version-restore-btn-${v.id}`}
                    onClick={async () => {
                      try {
                        const res = await studioFetch<{ preRestoreVersionId?: number }>(`/api/versions/${v.id}/restore`, {
                          method: 'POST',
                        });
                        flash(
                          res.preRestoreVersionId
                            ? isAr
                              ? `تم استرجاع الإصدار (وحفظ نسخة أمان #${res.preRestoreVersionId}).`
                              : `Version restored (safety backup #${res.preRestoreVersionId} saved).`
                            : isAr
                            ? 'تم استرجاع الإصدار بنجاح.'
                            : 'Version restored.'
                        );
                        loadData();
                        onRefreshPresentation?.();
                      } catch (err) {
                        flash((err as Error).message || 'Restore failed.', true);
                      }
                    }}
                    className="studio-btn-secondary px-2.5 py-1 rounded cursor-pointer"
                  >
                    {isAr ? 'استرجاع' : 'Restore'}
                  </button>
                  <button
                    type="button"
                    aria-label={isAr ? 'حذف اللقطة' : 'Delete snapshot'}
                    onClick={async () => {
                      await studioFetch(`/api/versions/${v.id}`, { method: 'DELETE' });
                      if (inspectedVersion?.version.id === v.id) setInspectedVersion(null);
                      loadData();
                    }}
                    className="text-[var(--text-secondary)] hover:text-[var(--semantic-danger)] p-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {inspectedVersion && (
          <div data-testid="version-inspect-panel" className="studio-well rounded-xl p-3 space-y-2 border border-[var(--accent-primary)]/40">
            <div className="flex items-center justify-between">
              <span className="font-semibold">
                {isAr ? 'مقارنة اللقطة مع الوضع الحالي:' : 'Snapshot vs Live Comparison:'} {inspectedVersion.version.title}
              </span>
              <button
                type="button"
                onClick={() => setInspectedVersion(null)}
                className="text-[11px] text-[var(--accent-ink)] underline cursor-pointer"
              >
                {isAr ? 'إغلاق' : 'Close'}
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] font-mono-tabular">
              <div className="bg-[var(--bg-surface)] rounded-lg p-2 overflow-auto max-h-36">
                <div className="font-semibold text-[var(--accent-ink)] mb-1">Snapshot</div>
                <pre className="whitespace-pre-wrap break-words">{JSON.stringify(inspectedVersion.snapshot, null, 2)}</pre>
              </div>
              <div className="bg-[var(--bg-surface)] rounded-lg p-2 overflow-auto max-h-36">
                <div className="font-semibold text-[var(--text-secondary)] mb-1">Live Record</div>
                <pre className="whitespace-pre-wrap break-words">
                  {inspectedVersion.currentRecord ? JSON.stringify(inspectedVersion.currentRecord, null, 2) : 'Target record deleted'}
                </pre>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

