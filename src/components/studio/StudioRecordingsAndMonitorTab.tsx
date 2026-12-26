// © 2026 Jonathan. All Rights Reserved.
import React, { useMemo, useState } from 'react';
import {
  Activity,
  Check,
  CircleDot,
  Download,
  Edit3,
  Film,
  HardDrive,
  History,
  Pause,
  Play,
  Save,
  Search,
  Settings2,
  Square,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  BroadcastRecording,
  BroadcastSessionRecord,
  StreamHealthTelemetry,
  StudioFps,
  StudioRecordingFormat,
  StudioRecordingSettings,
  StudioResolution,
  StudioStorageStats,
} from '../../shared/studioTypes';
import { formatStorageBytes, formatStudioClock } from '../../shared/studioUtils';
import type { UILanguage } from '../../shared/types';
import { AnimatedModal } from '../ui/MotionPrimitives';

interface StudioRecordingsAndMonitorTabProps {
  lang: UILanguage;
  health: StreamHealthTelemetry;
  recordings: BroadcastRecording[];
  sessions: BroadcastSessionRecord[];
  recordingSettings: StudioRecordingSettings;
  storageStats: StudioStorageStats;
  supportedMimeLabel: string;
  recordingState: 'idle' | 'recording' | 'paused';
  localRecordingSec: number;
  estimatedRecordingBytes: number;
  recordingError: string;
  canManageRecordings: boolean;
  onStartLocalRecording: () => void;
  onPauseLocalRecording: () => void;
  onResumeLocalRecording: () => void;
  onStopLocalRecording: () => void;
  onSaveRecordingSettings: (next: StudioRecordingSettings) => Promise<void>;
  onRenameRecording: (id: number, newTitle: string) => Promise<void>;
  onDeleteRecording: (id: number) => Promise<void>;
}

export const StudioRecordingsAndMonitorTab: React.FC<StudioRecordingsAndMonitorTabProps> = ({
  lang,
  health,
  recordings,
  sessions,
  recordingSettings,
  storageStats,
  supportedMimeLabel,
  recordingState,
  localRecordingSec,
  estimatedRecordingBytes,
  recordingError,
  canManageRecordings,
  onStartLocalRecording,
  onPauseLocalRecording,
  onResumeLocalRecording,
  onStopLocalRecording,
  onSaveRecordingSettings,
  onRenameRecording,
  onDeleteRecording,
}) => {
  const isAr = lang === 'ar';
  const [previewRec, setPreviewRec] = useState<BroadcastRecording | null>(null);
  const [draftSettings, setDraftSettings] = useState<StudioRecordingSettings>(recordingSettings);
  const [searchQuery, setSearchQuery] = useState('');
  const [formatFilter, setFormatFilter] = useState<'all' | 'webm' | 'mp4' | 'recovered'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'largest' | 'longest'>('newest');
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  React.useEffect(() => {
    setDraftSettings(recordingSettings);
  }, [recordingSettings]);

  const qualityColors: Record<StreamHealthTelemetry['networkQuality'], string> = {
    excellent: 'text-[var(--semantic-success)]',
    good: 'text-[var(--semantic-success)]',
    fair: 'text-[var(--semantic-warning)]',
    poor: 'text-[var(--semantic-danger)]',
    offline: 'text-[var(--text-muted)]',
  };

  const filteredRecordings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = recordings.filter((r) => {
      if (formatFilter === 'webm' && r.format !== 'webm') return false;
      if (formatFilter === 'mp4' && r.format !== 'mp4') return false;
      if (formatFilter === 'recovered' && r.status !== 'recovered') return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.filename.toLowerCase().includes(q) ||
        r.resolution.toLowerCase().includes(q)
      );
    });
    list = [...list].sort((a, b) => {
      if (sortBy === 'oldest') return a.id - b.id;
      if (sortBy === 'largest') return b.file_size - a.file_size;
      if (sortBy === 'longest') return b.duration_sec - a.duration_sec;
      return b.id - a.id;
    });
    return list;
  }, [formatFilter, recordings, searchQuery, sortBy]);

  const diskUsedPct =
    storageStats.diskTotalBytes > 0
      ? Math.min(100, Math.round(((storageStats.diskTotalBytes - storageStats.diskFreeBytes) / storageStats.diskTotalBytes) * 100))
      : 0;

  return (
    <div className="space-y-4">
      {/* Live Network & Encoder Health Telemetry */}
      <section className="studio-surface rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[var(--accent-ink)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {isAr ? 'مراقب البث المباشر وصحة الشبكة' : 'Live Stream & Network Health Monitor'}
            </h3>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] ${
              qualityColors[health.networkQuality]
            }`}
          >
            {health.networkQuality === 'offline' ? (
              <WifiOff className="w-3.5 h-3.5" />
            ) : (
              <Wifi className="w-3.5 h-3.5" />
            )}
            <span className="uppercase">{health.networkQuality}</span>
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="rounded-xl studio-well p-3">
            <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'حالة البث' : 'Stream Status'}</div>
            <div className="text-sm font-bold text-[var(--text-primary)] mt-1 uppercase">
              {health.streamStatus}
            </div>
          </div>
          <div className="rounded-xl studio-well p-3">
            <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'مدة البث' : 'Live Duration'}</div>
            <div className="text-sm font-bold font-mono-tabular text-[var(--text-primary)] mt-1">
              {formatStudioClock(health.elapsedSec)}
            </div>
          </div>
          <div className="rounded-xl studio-well p-3">
            <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'معدل البت الفعلي' : 'Live Bitrate'}</div>
            <div className="text-sm font-bold font-mono-tabular text-[var(--text-primary)] mt-1">
              {health.bitrateKbps} <span className="text-[10px] font-normal">/ {health.targetBitrateKbps} kbps</span>
            </div>
          </div>
          <div className="rounded-xl studio-well p-3">
            <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'الإطارات' : 'Encoded FPS'}</div>
            <div className="text-sm font-bold font-mono-tabular text-[var(--text-primary)] mt-1">
              {health.encodedFps} <span className="text-[10px] font-normal">/ {health.targetFps} fps</span>
            </div>
          </div>
          <div className="rounded-xl studio-well p-3">
            <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'إطارات مفقودة' : 'Dropped Frames'}</div>
            <div className="text-sm font-bold font-mono-tabular text-[var(--text-primary)] mt-1">
              {health.droppedFrames}
            </div>
          </div>
          <div className="rounded-xl studio-well p-3">
            <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'البيانات المرسلة' : 'Data Sent'}</div>
            <div className="text-sm font-bold font-mono-tabular text-[var(--text-primary)] mt-1">
              {formatStorageBytes(health.bytesSent)}
            </div>
          </div>
        </div>

        {(health.lastError || health.warnings.length > 0 || recordingError) && (
          <div className="rounded-xl bg-[var(--semantic-warning)]/10 border border-[var(--semantic-warning)]/35 p-3 text-xs space-y-1">
            {health.lastError && <p className="font-bold text-[var(--semantic-danger)]">{health.lastError}</p>}
            {recordingError && <p className="font-bold text-[var(--semantic-danger)]">{recordingError}</p>}
            {health.warnings.map((w, i) => (
              <p key={i} className="text-[var(--text-secondary)]">
                • {w}
              </p>
            ))}
          </div>
        )}
      </section>

      {/* Independent Recorder Deck & Recording Settings */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Live Recorder Controls & Storage Meter */}
        <section className="xl:col-span-5 studio-surface rounded-2xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
            <div className="flex items-center gap-2">
              <CircleDot className="w-4 h-4 text-[var(--semantic-live)]" />
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {isAr ? 'مسجل البرنامج المحلي (Program Recorder)' : 'Program Output Recorder'}
              </h3>
            </div>
            <span
              data-testid="recording-status-badge"
              className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md ${
                recordingState === 'recording'
                  ? 'bg-[var(--semantic-live)] text-white'
                  : recordingState === 'paused'
                  ? 'bg-[var(--semantic-warning)] text-white'
                  : 'bg-[var(--bg-surface-subtle)] text-[var(--text-muted)]'
              }`}
            >
              {recordingState}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-xl studio-well p-2.5">
              <div className="text-[10px] text-[var(--text-muted)]">{isAr ? 'المدة' : 'Duration'}</div>
              <div
                data-testid="recording-elapsed-clock"
                className="text-sm font-bold font-mono-tabular text-[var(--text-primary)] mt-0.5"
              >
                {formatStudioClock(localRecordingSec)}
              </div>
            </div>
            <div className="rounded-xl studio-well p-2.5">
              <div className="text-[10px] text-[var(--text-muted)]">{isAr ? 'الحجم التقديري' : 'Est. Size'}</div>
              <div className="text-sm font-bold font-mono-tabular text-[var(--text-primary)] mt-0.5">
                {formatStorageBytes(estimatedRecordingBytes)}
              </div>
            </div>
            <div className="rounded-xl studio-well p-2.5">
              <div className="text-[10px] text-[var(--text-muted)]">{isAr ? 'الجودة' : 'Format'}</div>
              <div className="text-xs font-bold font-mono-tabular text-[var(--text-primary)] mt-1">
                {recordingSettings.format === 'mp4_server' ? 'MP4' : 'WEBM'} · {recordingSettings.resolution}
              </div>
            </div>
          </div>

          {/* Start / Pause / Resume / Stop Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            {recordingState === 'idle' ? (
              <button
                type="button"
                disabled={!canManageRecordings}
                data-testid="studio-tab-record-btn"
                onClick={onStartLocalRecording}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl studio-btn-primary text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <CircleDot className="w-4 h-4" />
                <span>{isAr ? 'بدء التسجيل المستقل' : 'Start Recording'}</span>
              </button>
            ) : (
              <>
                {recordingState === 'recording' ? (
                  <button
                    type="button"
                    disabled={!canManageRecordings}
                    data-testid="studio-tab-pause-btn"
                    onClick={onPauseLocalRecording}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl studio-btn-secondary text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Pause className="w-4 h-4" />
                    <span>{isAr ? 'إيقاف مؤقت' : 'Pause'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!canManageRecordings}
                    data-testid="studio-tab-resume-btn"
                    onClick={onResumeLocalRecording}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl studio-btn-primary text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Play className="w-4 h-4" />
                    <span>{isAr ? 'استئناف التسجيل' : 'Resume'}</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={!canManageRecordings}
                  data-testid="studio-tab-stop-btn"
                  onClick={onStopLocalRecording}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[var(--semantic-danger-solid)] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <Square className="w-4 h-4" />
                  <span>{isAr ? 'إيقاف وحفظ' : 'Stop & Save'}</span>
                </button>
              </>
            )}
          </div>

          {/* Storage Free Space Readout */}
          <div className="rounded-xl studio-well p-3 space-y-1.5 text-xs" data-testid="studio-disk-storage-box">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--text-primary)]">
                {isAr ? 'مساحة القرص المتاحة' : 'Server Disk Space'}
              </span>
              <span className="font-mono-tabular text-[var(--text-secondary)]">
                {storageStats.diskFreeBytes > 0
                  ? `${formatStorageBytes(storageStats.diskFreeBytes)} ${isAr ? 'متاح' : 'free'}`
                  : isAr
                  ? 'غير متاح'
                  : 'N/A'}
              </span>
            </div>
            {storageStats.diskTotalBytes > 0 && (
              <div className="h-2 rounded-full bg-[var(--bg-monitor)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[var(--accent-primary)] to-[var(--accent-turquoise)]"
                  style={{ width: `${diskUsedPct}%` }}
                />
              </div>
            )}
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span>
                {isAr
                  ? `ملفات التسجيل: ${storageStats.totalFiles} (${formatStorageBytes(storageStats.recordingsBytes)})`
                  : `Recordings: ${storageStats.totalFiles} files (${formatStorageBytes(storageStats.recordingsBytes)})`}
              </span>
              <span>{supportedMimeLabel || 'MediaRecorder WebM'}</span>
            </div>
          </div>
        </section>

        {/* Recording Settings Card */}
        <section className="xl:col-span-7 studio-surface rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-3">
            <div className="flex items-center gap-2">
              <Settings2 className="w-4 h-4 text-[var(--accent-ink)]" />
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {isAr ? 'إعدادات جودة التسجيل والحفظ التلقائي' : 'Recording Quality & Container Settings'}
              </h3>
            </div>
            <button
              type="button"
              disabled={!canManageRecordings}
              data-testid="recording-settings-save-btn"
              onClick={() => onSaveRecordingSettings(draftSettings)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl studio-btn-primary text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isAr ? 'حفظ الإعدادات' : 'Save Settings'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                {isAr ? 'صيغة الملف' : 'Output Container'}
              </label>
              <select
                value={draftSettings.format}
                onChange={(e) =>
                  setDraftSettings((s) => ({ ...s, format: e.target.value as StudioRecordingFormat }))
                }
                className="w-full px-2.5 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
              >
                <option value="webm">{isAr ? 'WebM (مباشر من المتصفح)' : 'WebM (Native Browser)'}</option>
                <option value="mp4_server">
                  {health.ffmpegAvailable
                    ? isAr
                      ? 'MP4 (تحويل تلقائي عبر FFmpeg)'
                      : 'MP4 (Server FFmpeg Transcode)'
                    : isAr
                    ? 'MP4 غير متاح (FFmpeg مفقود)'
                    : 'MP4 (FFmpeg unavailable)'}
                </option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                {isAr ? 'دقة التسجيل' : 'Recording Resolution'}
              </label>
              <select
                value={draftSettings.resolution}
                onChange={(e) =>
                  setDraftSettings((s) => ({ ...s, resolution: e.target.value as StudioResolution }))
                }
                className="w-full px-2.5 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
              >
                <option value="1280x720">1280×720 (HD 720p)</option>
                <option value="1920x1080">1920×1080 (Full HD 1080p)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                {isAr ? 'معدل الإطارات' : 'Frame Rate (FPS)'}
              </label>
              <select
                value={draftSettings.fps}
                onChange={(e) =>
                  setDraftSettings((s) => ({ ...s, fps: Number(e.target.value) as StudioFps }))
                }
                className="w-full px-2.5 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
              >
                <option value={24}>24 fps</option>
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                {isAr ? 'معدل البت للفيديو (kbps)' : 'Video Bitrate (kbps)'}
              </label>
              <input
                type="number"
                min={1000}
                max={12000}
                step={250}
                value={draftSettings.videoBitrateKbps}
                onChange={(e) =>
                  setDraftSettings((s) => ({ ...s, videoBitrateKbps: Number(e.target.value) || 3500 }))
                }
                className="w-full px-2.5 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                {isAr ? 'بادئة اسم الملف' : 'Filename Prefix'}
              </label>
              <input
                type="text"
                value={draftSettings.filenamePrefix}
                onChange={(e) => setDraftSettings((s) => ({ ...s, filenamePrefix: e.target.value }))}
                className="w-full px-2.5 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                {isAr ? 'النسخ الاحتياطي للأجزاء (ثانية)' : 'Chunk Flush Interval (sec)'}
              </label>
              <input
                type="number"
                min={5}
                max={60}
                value={draftSettings.autoChunkIntervalSec}
                onChange={(e) =>
                  setDraftSettings((s) => ({ ...s, autoChunkIntervalSec: Number(e.target.value) || 15 }))
                }
                className="w-full px-2.5 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={draftSettings.autoRecordWithStream}
              onChange={(e) => setDraftSettings((s) => ({ ...s, autoRecordWithStream: e.target.checked }))}
              className="accent-[var(--accent-primary)]"
            />
            <span>
              {isAr
                ? 'بدء التسجيل المحلي تلقائياً عند بدء البث المباشر'
                : 'Automatically start local recording when Live Stream starts'}
            </span>
          </label>
        </section>
      </div>

      {/* Recording Library & Broadcast Session History */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <section className="xl:col-span-7 studio-surface rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
            <div className="flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-[var(--accent-ink)]" />
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {isAr ? 'مكتبة التسجيلات' : 'Recording Library'} ({filteredRecordings.length})
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-2.5" />
                <input
                  type="text"
                  data-testid="recording-search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isAr ? 'بحث في التسجيلات...' : 'Search recordings...'}
                  className="ps-8 pe-2.5 py-1.5 rounded-lg studio-well text-xs w-44"
                />
              </div>
              <select
                value={formatFilter}
                onChange={(e) => setFormatFilter(e.target.value as typeof formatFilter)}
                className="px-2 py-1.5 rounded-lg studio-well text-xs"
              >
                <option value="all">{isAr ? 'الكل' : 'All'}</option>
                <option value="webm">WebM</option>
                <option value="mp4">MP4</option>
                <option value="recovered">{isAr ? 'مستردة' : 'Recovered'}</option>
              </select>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="px-2 py-1.5 rounded-lg studio-well text-xs"
              >
                <option value="newest">{isAr ? 'الأحدث' : 'Newest'}</option>
                <option value="oldest">{isAr ? 'الأقدم' : 'Oldest'}</option>
                <option value="largest">{isAr ? 'الأكبر حجماً' : 'Largest'}</option>
                <option value="longest">{isAr ? 'الأطول مدة' : 'Longest'}</option>
              </select>
            </div>
          </div>

          <div className="space-y-2.5 max-h-96 overflow-y-auto">
            {filteredRecordings.length === 0 ? (
              <div className="rounded-xl studio-well p-6 text-center text-xs text-[var(--text-muted)]">
                {isAr
                  ? 'لا توجد تسجيلات مطابقة. يمكنك التسجيل بشكل مستقل أو مع البث المباشر.'
                  : 'No matching recordings found. Record independently or simultaneously while streaming.'}
              </div>
            ) : (
              filteredRecordings.map((rec) => {
                const isRenaming = renamingId === rec.id;
                return (
                  <div
                    key={rec.id}
                    data-testid={`studio-recording-row-${rec.id}`}
                    className="rounded-xl studio-well p-3 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0">
                        <Film className="w-4 h-4 text-[var(--accent-ink)]" />
                      </div>
                      <div className="min-w-0 flex-1">
                        {isRenaming ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              data-testid={`recording-rename-input-${rec.id}`}
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              className="px-2 py-1 rounded-md bg-[var(--bg-surface)] border border-[var(--accent-primary)] text-xs w-full max-w-xs"
                            />
                            <button
                              type="button"
                              data-testid={`recording-rename-save-${rec.id}`}
                              onClick={async () => {
                                if (!renameDraft.trim()) return;
                                await onRenameRecording(rec.id, renameDraft.trim());
                                setRenamingId(null);
                              }}
                              className="p-1 rounded-md bg-[var(--semantic-success)] text-white cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingId(null)}
                              className="p-1 rounded-md studio-btn-secondary cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                              {rec.title}
                            </span>
                            <span
                              className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${
                                rec.status === 'recovered'
                                  ? 'bg-[var(--semantic-warning)]/20 text-[var(--semantic-warning)]'
                                  : 'bg-[var(--semantic-success)]/15 text-[var(--semantic-success)]'
                              }`}
                            >
                              {rec.status || 'completed'}
                            </span>
                          </div>
                        )}
                        <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                          {rec.format.toUpperCase()} · {formatStudioClock(rec.duration_sec)} ·{' '}
                          {formatStorageBytes(rec.file_size)} · {rec.resolution} ·{' '}
                          {new Date(rec.created_at).toLocaleString()}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        data-testid={`recording-play-${rec.id}`}
                        onClick={() => setPreviewRec(rec)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg studio-btn-secondary text-[11px] font-semibold cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        <span>{isAr ? 'تشغيل' : 'Play'}</span>
                      </button>
                      <a
                        href={rec.download_url}
                        download={rec.filename}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg studio-btn-secondary text-[11px] font-semibold"
                      >
                        <Download className="w-3 h-3" />
                        <span>{isAr ? 'تنزيل' : 'Download'}</span>
                      </a>
                      <button
                        type="button"
                        disabled={!canManageRecordings}
                        data-testid={`recording-rename-btn-${rec.id}`}
                        onClick={() => {
                          setRenamingId(rec.id);
                          setRenameDraft(rec.title);
                        }}
                        aria-label={`Rename recording ${rec.title}`}
                        className="p-1.5 rounded-lg studio-btn-secondary cursor-pointer disabled:opacity-50"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={!canManageRecordings}
                        data-testid={`recording-delete-${rec.id}`}
                        onClick={() => onDeleteRecording(rec.id)}
                        aria-label={`Delete recording ${rec.title}`}
                        className="p-1.5 rounded-lg text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger)]/10 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Broadcast Session History */}
        <section className="xl:col-span-5 studio-surface rounded-2xl p-4 space-y-4">
          <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] pb-3">
            <History className="w-4 h-4 text-[var(--accent-ink)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {isAr ? 'سجل جلسات البث' : 'Broadcast Session History'}
            </h3>
          </div>

          <div className="space-y-2.5 max-h-96 overflow-y-auto">
            {sessions.length === 0 ? (
              <div className="rounded-xl studio-well p-6 text-center text-xs text-[var(--text-muted)]">
                {isAr ? 'لم يتم تسجيل جلسات بث مباشر بعد.' : 'No live broadcast sessions recorded yet.'}
              </div>
            ) : (
              sessions.map((s) => (
                <div key={s.id} className="rounded-xl studio-well p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--text-primary)] truncate">{s.title}</span>
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                      {s.status}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                    {formatStudioClock(s.duration_sec)} · Avg {s.avg_bitrate_kbps} kbps · Peak {s.peak_bitrate_kbps} kbps
                  </div>
                  {s.destinations.length > 0 && (
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {s.destinations.map((d) => d.name).join(', ')}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Recording Video Preview Modal */}
      <AnimatedModal
        open={Boolean(previewRec)}
        onClose={() => setPreviewRec(null)}
        maxWidthClass="max-w-3xl"
        ariaLabel="Recording Playback Preview"
      >
        {previewRec && (
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2.5">
              <h4 className="text-sm font-bold text-[var(--text-primary)] truncate">{previewRec.title}</h4>
              <button
                type="button"
                onClick={() => setPreviewRec(null)}
                aria-label="Close playback modal"
                className="p-1.5 rounded-lg studio-btn-secondary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-xl overflow-hidden bg-[var(--bg-monitor)] border border-[var(--border-hairline)] aspect-video">
              <video src={previewRec.download_url} controls autoPlay className="w-full h-full object-contain" />
            </div>
          </div>
        )}
      </AnimatedModal>
    </div>
  );
};
