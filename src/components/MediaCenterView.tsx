import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckSquare,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  Film,
  Folder,
  FolderPlus,
  Globe,
  HardDrive,
  Image as ImageIcon,
  ListPlus,
  Maximize2,
  MonitorPlay,
  Music,
  Plus,
  Presentation,
  Search,
  ShieldCheck,
  Sliders,
  Star,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  filterMediaItems,
  formatBytes,
  sanitizeExternalHttpUrlForBrowser,
  validateMediaUploadCandidate,
} from '../shared/mediaUtils';
import { compatibilityBadgeMeta } from '../shared/playbackEngine';
import { studioFetch } from '../utils/studioApi';
import { PptxSlideRenderer } from './media/PptxSlideRenderer';
import { PdfCanvasPage } from './media/PdfCanvasPage';
import { PdfWorkspaceModal } from './media/PdfWorkspaceModal';
import { PowerPointViewer } from './media/PowerPointViewer';
import { ImageGalleryView } from './media/ImageGalleryView';
import { VideoPlayerView } from './media/VideoPlayerView';
import { AudioPlayerView, type ActiveAudioTrack } from './media/AudioPlayerView';
import { ChurchPresentationModal } from './media/ChurchPresentationModal';
import { UniversalImportPanel } from './media/UniversalImportPanel';
import { UniversalMediaViewer } from './media/UniversalMediaViewer';
import { AnimatedModal, AnimatedTabBar, SectionTransition } from './ui/MotionPrimitives';
import type {
  MediaFolder,
  MediaItem,
  MediaPlaylist,
  MediaProviderId,
  MediaSearchFilters,
  MediaStorageStats,
  MediaStorageStatus,
  MediaType,
  MediaUsageReferences,
  PptxSlide,
  ServicePlaylistItem,
  UILanguage,
} from '../shared/types';

type MediaTab = 'overview' | MediaType;

interface MediaCenterViewProps {
  lang: UILanguage;
  initialTab?: MediaTab;
  onRefreshPresentation: () => void;
  onPreviewMedia?: (item: MediaItem, slideIndex?: number) => void;
  onAddPlaylistCue?: (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => void;
  onOpenMediaTools?: (mediaId: number) => void;
  // Persistent background audio controls managed in App
  activeAudioTrack: ActiveAudioTrack | null;
  audioPlaying: boolean;
  audioTime: number;
  audioDuration: number;
  audioVolume: number;
  audioMuted: boolean;
  audioRate: number;
  audioRepeat: 'off' | 'all' | 'one';
  audioShuffle: boolean;
  recentlyPlayedAudioKeys: string[];
  onPlayAudioTrack: (track: ActiveAudioTrack, queue: ActiveAudioTrack[]) => void;
  onToggleAudioPlay: () => void;
  onSeekAudio: (sec: number) => void;
  onVolumeAudio: (val: number) => void;
  onToggleAudioMute: () => void;
  onRateAudio: (rate: number) => void;
  onCycleAudioRepeat: () => void;
  onToggleAudioShuffle: () => void;
  onNextAudio: () => void;
  onPrevAudio: () => void;
}

export const MediaCenterView: React.FC<MediaCenterViewProps> = ({
  lang,
  initialTab = 'overview',
  onRefreshPresentation,
  onPreviewMedia,
  onAddPlaylistCue,
  onOpenMediaTools,
  activeAudioTrack,
  audioPlaying,
  audioTime,
  audioDuration,
  audioVolume,
  audioMuted,
  audioRate,
  audioRepeat,
  audioShuffle,
  recentlyPlayedAudioKeys,
  onPlayAudioTrack,
  onToggleAudioPlay,
  onSeekAudio,
  onVolumeAudio,
  onToggleAudioMute,
  onRateAudio,
  onCycleAudioRepeat,
  onToggleAudioShuffle,
  onNextAudio,
  onPrevAudio,
}) => {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [folders, setFolders] = useState<MediaFolder[]>([]);
  const [playlists, setPlaylists] = useState<MediaPlaylist[]>([]);
  const [stats, setStats] = useState<MediaStorageStats | null>(null);
  const [browserQuotaFree, setBrowserQuotaFree] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanningHealth, setScanningHealth] = useState(false);
  const [healthReport, setHealthReport] = useState<{
    totalItems: number;
    localOkCount: number;
    externalCount: number;
    missingFiles: Array<{ id: number; title: string; filePath: string; mediaType: string }>;
    duplicates: Array<{ signature: string; count: number; items: Array<{ id: number; title: string }> }>;
  } | null>(null);

  const [activeTab, setActiveTab] = useState<MediaTab>(initialTab);
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);
  const [filters, setFilters] = useState<MediaSearchFilters>({
    q: '',
    mediaType: 'all',
    folderId: 'all',
    provider: 'all',
    storageStatus: 'all',
    favoriteOnly: false,
    recentOnly: false,
    dateRange: 'all',
    sizeRange: 'all',
    sort: 'newest',
  });

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkTargetFolder, setBulkTargetFolder] = useState<string>('none');

  // Upload state
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadBanner, setUploadBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Modals & viewers
  const [openPptx, setOpenPptx] = useState<MediaItem | null>(null);
  const [openPdf, setOpenPdf] = useState<MediaItem | null>(null);
  const [universalViewerItem, setUniversalViewerItem] = useState<MediaItem | null>(null);
  const [churchModeTarget, setChurchModeTarget] = useState<{ item: MediaItem; slideIdx: number } | null>(null);
  const [editingItem, setEditingItem] = useState<MediaItem | null>(null);
  const [editForm, setEditForm] = useState({ title: '', category: '', tags: '', description: '', folderId: '' });
  const [deleteTarget, setDeleteTarget] = useState<{ mode: 'single'; item: MediaItem } | { mode: 'bulk'; ids: number[] } | null>(null);
  const [deleteRefs, setDeleteRefs] = useState<MediaUsageReferences | null>(null);

  // Create New PPTX Deck modal
  const [createDeckOpen, setCreateDeckOpen] = useState(false);
  const [newDeckTitle, setNewDeckTitle] = useState('');
  const [newDeckDir, setNewDeckDir] = useState<'rtl' | 'ltr'>(lang === 'ar' ? 'rtl' : 'ltr');
  const [newDeckBg, setNewDeckBg] = useState('#0D1F18');
  const [newDeckRawSlides, setNewDeckRawSlides] = useState('');
  const [creatingDeck, setCreatingDeck] = useState(false);

  // Folder creation & rename
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolder, setRenamingFolder] = useState<MediaFolder | null>(null);
  const [renameFolderText, setRenameFolderText] = useState('');

  // Server FFmpeg capability status (reusing existing /api/system/health endpoint)
  const [ffmpegStatus, setFfmpegStatus] = useState<{
    state: 'checking' | 'installed' | 'unavailable' | 'verification_failed';
    versionLabel?: string;
  }>({ state: 'checking' });

  const loadAll = async () => {
    try {
      const [mediaRes, folderRes, statsRes, playlistRes] = await Promise.all([
        fetch('/api/media'),
        fetch('/api/media/folders'),
        fetch('/api/media/stats'),
        fetch('/api/media/playlists'),
      ]);
      if (mediaRes.ok) {
        const d = await mediaRes.json();
        setItems(Array.isArray(d) ? d : d.items || []);
      }
      if (folderRes.ok) setFolders(await folderRes.json());
      if (statsRes.ok) setStats(await statsRes.json());
      if (playlistRes.ok) setPlaylists(await playlistRes.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    if (navigator.storage?.estimate) {
      navigator.storage
        .estimate()
        .then((est) => {
          if (typeof est.quota === 'number' && typeof est.usage === 'number') {
            setBrowserQuotaFree(Math.max(0, est.quota - est.usage));
          }
        })
        .catch(() => {});
    }
    let alive = true;
    studioFetch<{ ffmpeg?: { available?: boolean; version?: string | null } }>('/api/system/health')
      .then((diag) => {
        if (!alive) return;
        if (diag && typeof diag.ffmpeg?.available === 'boolean') {
          const rawVer = typeof diag.ffmpeg.version === 'string' ? diag.ffmpeg.version : '';
          const verMatch = rawVer.match(/\b(\d+\.\d+(?:\.\d+)?)\b/);
          setFfmpegStatus({
            state: diag.ffmpeg.available ? 'installed' : 'unavailable',
            versionLabel: verMatch ? verMatch[1] : undefined,
          });
        } else {
          setFfmpegStatus({ state: 'verification_failed' });
        }
      })
      .catch(() => {
        if (alive) setFfmpegStatus({ state: 'verification_failed' });
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!deleteTarget || deleteTarget.mode !== 'single') {
      setDeleteRefs(null);
      return;
    }
    fetch(`/api/media/${deleteTarget.item.id}/references`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: MediaUsageReferences | null) => {
        if (active) setDeleteRefs(data);
      })
      .catch(() => {
        if (active) setDeleteRefs(null);
      });
    return () => {
      active = false;
    };
  }, [deleteTarget]);

  const markOpened = async (item: MediaItem) => {
    try {
      await fetch(`/api/media/${item.id}/opened`, { method: 'POST' });
      loadAll();
    } catch {
      // ignore
    }
  };

  const handleToggleFavorite = async (item: MediaItem) => {
    await fetch(`/api/media/${item.id}/favorite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ favorite: !item.is_favorite }),
    });
    loadAll();
  };

  const handleProjectMedia = async (item: MediaItem, slideIndex = 0) => {
    await fetch(`/api/media/${item.id}/present`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slideIndex }),
    });
    markOpened(item);
    onRefreshPresentation();
    setUploadBanner({
      type: 'ok',
      text:
        lang === 'ar'
          ? `تم إرسال "${item.title}" إلى شاشة العرض الرئيسية.`
          : `Sent "${item.title}" to live projector screen.`,
    });
  };

  const handlePreviewMedia = async (item: MediaItem, slideIndex = 0) => {
    if (onPreviewMedia) {
      onPreviewMedia(item, slideIndex);
    } else {
      await fetch('/api/presentation/preview/media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mediaId: item.id, slideIndex }),
      });
      onRefreshPresentation();
    }
    setUploadBanner({
      type: 'ok',
      text:
        lang === 'ar'
          ? `تم تجهيز "${item.title}" في شاشة المعاينة.`
          : `Staged "${item.title}" in Preview deck.`,
    });
  };

  const handleQueueMediaCue = (item: MediaItem) => {
    if (!onAddPlaylistCue) return;
    onAddPlaylistCue({
      itemType:
        item.media_type === 'presentation'
          ? 'pptx'
          : item.media_type === 'pdf'
          ? 'pdf'
          : item.media_type === 'video'
          ? 'video'
          : item.media_type === 'audio'
          ? 'audio'
          : item.media_type === 'document'
          ? 'custom'
          : 'image',
      title: item.title,
      subtitle: item.category,
      mediaId: item.id,
      customSlide:
        item.media_type === 'document'
          ? {
              title: item.title,
              body: item.source_metadata?.docxPreviewText || item.description || item.title,
              direction: 'auto',
            }
          : undefined,
    });
    setUploadBanner({
      type: 'ok',
      text:
        lang === 'ar'
          ? `تمت إضافة "${item.title}" إلى قائمة الاجتماع.`
          : `Added "${item.title}" to Service Order.`,
    });
  };

  const uploadFiles = (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const validFiles: File[] = [];
    const errors: string[] = [];

    for (const f of files) {
      const check = validateMediaUploadCandidate({
        filename: f.name,
        mimeType: f.type,
        sizeBytes: f.size,
      });
      if (!check.ok) {
        errors.push(`${f.name}: ${lang === 'ar' ? check.errorAr : check.errorEn}`);
      } else {
        validFiles.push(f);
      }
    }

    if (validFiles.length === 0) {
      setUploadBanner({
        type: 'err',
        text: errors.join(' · '),
      });
      return;
    }

    const fd = new FormData();
    if (typeof filters.folderId === 'number') {
      fd.append('folderId', String(filters.folderId));
    }
    validFiles.forEach((f) => fd.append('files', f));

    setUploading(true);
    setUploadPct(0);
    setUploadBanner(null);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/media/upload');
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        setUploadPct(Math.round((ev.loaded / ev.total) * 100));
      }
    };
    xhr.onload = () => {
      setUploading(false);
      setUploadPct(100);
      try {
        const res = JSON.parse(xhr.responseText || '{}');
        const uploadedCount = (res.uploaded || []).length;
        const serverErrors = (res.errors || []).map(
          (r: { filename: string; error: string }) => `${r.filename}: ${r.error}`
        );
        const allErrors = [...errors, ...serverErrors];

        if (uploadedCount > 0 && allErrors.length === 0) {
          setUploadBanner({
            type: 'ok',
            text:
              lang === 'ar'
                ? `تم رفع ${uploadedCount} ملفات بنجاح إلى مركز الوسائط.`
                : `Successfully uploaded ${uploadedCount} file(s) to Media Center.`,
          });
        } else if (uploadedCount > 0) {
          setUploadBanner({
            type: 'err',
            text:
              lang === 'ar'
                ? `تم رفع ${uploadedCount} ملفات. تم رفض: ${allErrors.join(' · ')}`
                : `Uploaded ${uploadedCount} file(s). Rejected: ${allErrors.join(' · ')}`,
          });
        } else {
          setUploadBanner({
            type: 'err',
            text: allErrors.join(' · ') || res.error || (lang === 'ar' ? 'تعذر رفع الملفات.' : 'Upload failed.'),
          });
        }
        loadAll();
      } catch {
        setUploadBanner({
          type: 'err',
          text: lang === 'ar' ? 'حدث خطأ أثناء معالجة الرفع.' : 'Unexpected response while uploading.',
        });
      }
    };
    xhr.onerror = () => {
      setUploading(false);
      setUploadBanner({
        type: 'err',
        text: lang === 'ar' ? 'انقطع الاتصال أثناء رفع الملفات.' : 'Network error during file upload.',
      });
    };
    xhr.send(fd);
  };

  // Filtered view synchronized with activeTab & filters
  const effectiveFilters: MediaSearchFilters = useMemo(
    () => ({
      ...filters,
      mediaType: activeTab === 'overview' ? filters.mediaType : activeTab,
    }),
    [filters, activeTab]
  );

  const filteredItems = useMemo(() => filterMediaItems(items, effectiveFilters), [items, effectiveFilters]);
  const presentationItems = useMemo(
    () => filteredItems.filter((i) => i.media_type === 'presentation'),
    [filteredItems]
  );
  const pdfItems = useMemo(() => filteredItems.filter((i) => i.media_type === 'pdf'), [filteredItems]);
  const documentItems = useMemo(() => filteredItems.filter((i) => i.media_type === 'document'), [filteredItems]);
  const imageItems = useMemo(() => filteredItems.filter((i) => i.media_type === 'image'), [filteredItems]);
  const videoItems = useMemo(() => filteredItems.filter((i) => i.media_type === 'video'), [filteredItems]);
  const audioItems = useMemo(() => filteredItems.filter((i) => i.media_type === 'audio'), [filteredItems]);

  const recentlyUploaded = useMemo(() => items.slice(0, 5), [items]);
  const recentlyOpened = useMemo(
    () =>
      items
        .filter((i) => Boolean(i.last_opened_at))
        .sort((a, b) => (b.last_opened_at || '').localeCompare(a.last_opened_at || ''))
        .slice(0, 5),
    [items]
  );
  const favoriteItems = useMemo(() => items.filter((i) => i.is_favorite).slice(0, 5), [items]);

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    const res = await fetch('/api/media/folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newFolderName.trim() }),
    });
    if (res.ok) {
      setNewFolderName('');
      loadAll();
    }
  };

  const handleRenameFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingFolder || !renameFolderText.trim()) return;
    await fetch(`/api/media/folders/${renamingFolder.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: renameFolderText.trim() }),
    });
    setRenamingFolder(null);
    setRenameFolderText('');
    loadAll();
  };

  const handleDeleteFolder = async (id: number) => {
    await fetch(`/api/media/folders/${id}`, { method: 'DELETE' });
    if (filters.folderId === id) {
      setFilters((f) => ({ ...f, folderId: 'all' }));
    }
    loadAll();
  };

  const handleSaveMetadata = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    await fetch(`/api/media/${editingItem.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: editForm.title.trim(),
        category: editForm.category.trim(),
        tags: editForm.tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        description: editForm.description.trim(),
        folderId: editForm.folderId === '' ? null : Number(editForm.folderId),
      }),
    });
    setEditingItem(null);
    loadAll();
  };

  const handleCreateDeckSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDeckTitle.trim()) return;
    setCreatingDeck(true);
    try {
      const isRtl = newDeckDir === 'rtl';
      const chunks = (newDeckRawSlides.trim() || `${newDeckTitle.trim()}\n${lang === 'ar' ? 'شريحة افتتاحية' : 'Opening Slide'}`)
        .split(/\n\s*---\s*\n/)
        .map((s) => s.trim())
        .filter(Boolean);

      const slides: PptxSlide[] = chunks.map((block, idx) => {
        const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
        const sTitle = lines[0] || `${newDeckTitle.trim()} #${idx + 1}`;
        const sBody = lines.slice(1).join('\n') || '';
        const darkBg = newDeckBg.toUpperCase() !== '#F6F2EA';
        return {
          slideNumber: idx + 1,
          title: sTitle,
          backgroundColor: newDeckBg,
          notesText: '',
          plainText: [sTitle, sBody].filter(Boolean).join('\n'),
          elements: [
            {
              id: `new-title-${idx}`,
              kind: 'shape',
              xPct: 8,
              yPct: sBody ? 14 : 32,
              wPct: 84,
              hPct: 22,
              verticalAlign: 'middle',
              paragraphs: [
                {
                  align: isRtl ? 'right' : 'center',
                  rtl: isRtl,
                  runs: [{ text: sTitle, bold: true, fontSizePt: 30, color: darkBg ? '#D6B56D' : '#132019' }],
                },
              ],
            },
            ...(sBody
              ? [
                  {
                    id: `new-body-${idx}`,
                    kind: 'shape' as const,
                    xPct: 8,
                    yPct: 40,
                    wPct: 84,
                    hPct: 46,
                    verticalAlign: 'top' as const,
                    paragraphs: sBody.split('\n').map((line) => ({
                      align: (isRtl ? 'right' : 'center') as 'left' | 'center' | 'right',
                      rtl: isRtl,
                      runs: [{ text: line, fontSizePt: 20, color: darkBg ? '#F6F2EA' : '#26362E' }],
                    })),
                  },
                ]
              : []),
          ],
        };
      });

      const res = await studioFetch<{ ok: boolean; item: MediaItem }>('/api/media/pptx/create', {
        method: 'POST',
        body: JSON.stringify({
          title: newDeckTitle.trim(),
          slides,
          folderId: typeof filters.folderId === 'number' ? filters.folderId : null,
        }),
      });
      setCreateDeckOpen(false);
      setNewDeckTitle('');
      setNewDeckRawSlides('');
      await loadAll();
      setOpenPptx(res.item);
      setUploadBanner({
        type: 'ok',
        text:
          lang === 'ar'
            ? `تم إنشاء العرض "${res.item.title}" وحفظه كملف .pptx في المكتبة.`
            : `Created new deck "${res.item.title}" (.pptx) in library.`,
      });
    } catch (err) {
      setUploadBanner({
        type: 'err',
        text: (err as Error).message || 'Failed to create deck.',
      });
    } finally {
      setCreatingDeck(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    if (deleteTarget.mode === 'single') {
      await fetch(`/api/media/${deleteTarget.item.id}`, { method: 'DELETE' });
      setSelectedIds((prev) => {
        const n = new Set(prev);
        n.delete(deleteTarget.item.id);
        return n;
      });
    } else {
      await fetch('/api/media/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: deleteTarget.ids }),
      });
      setSelectedIds(new Set());
    }
    setDeleteTarget(null);
    setDeleteRefs(null);
    loadAll();
  };

  const handleBulkMove = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    await fetch('/api/media/bulk-move', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ids,
        folderId: bulkTargetFolder === 'none' ? null : Number(bulkTargetFolder),
      }),
    });
    setSelectedIds(new Set());
    loadAll();
  };

  const openEditModal = (item: MediaItem) => {
    setEditingItem(item);
    setEditForm({
      title: item.title,
      category: item.category,
      tags: item.tags.join(', '),
      description: item.description,
      folderId: item.folder_id ? String(item.folder_id) : '',
    });
  };

  const openMediaItem = (item: MediaItem) => {
    markOpened(item);
    setUniversalViewerItem(item);
  };

  const categoryIcon = (type: MediaType) => {
    if (type === 'presentation') return <Presentation className="w-4 h-4 text-[var(--accent-ink)]" />;
    if (type === 'pdf') return <FileText className="w-4 h-4 text-[var(--semantic-danger)]" />;
    if (type === 'document') return <FileText className="w-4 h-4 text-indigo-400" />;
    if (type === 'image') return <ImageIcon className="w-4 h-4 text-[var(--accent-secondary)]" />;
    if (type === 'video') return <Film className="w-4 h-4 text-[var(--semantic-success)]" />;
    return <Music className="w-4 h-4 text-[var(--semantic-warning)]" />;
  };

  const formatProviderBadge = (item: MediaItem) => {
    const provider = item.provider || 'local';
    const isEmbed = item.storage_status === 'external_embed';
    if (provider === 'local' && !isEmbed) return null;
    const labels: Record<string, string> = {
      youtube: 'YouTube',
      vimeo: 'Vimeo',
      facebook: 'Facebook',
      google_slides: 'Google Slides',
      google_drive: 'Google Drive',
      dropbox: 'Dropbox',
      onedrive: 'OneDrive',
      direct: 'Web',
      local: 'Local',
    };
    const label = labels[provider] || provider;
    return isEmbed ? `${label} · ${lang === 'ar' ? 'تضمين' : 'Embed'}` : label;
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            {lang === 'ar' ? 'مركز الوسائط والعروض الكنسية' : 'Church Media Center'}
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            {lang === 'ar'
              ? 'إدارة وتشغيل وعرض ملفات الباوربوينت والصور والفيديوهات والصوتيات محلياً بالكامل.'
              : 'Upload, organize, play, and project PowerPoint decks, images, videos, and audio files locally.'}
          </p>
          <div
            data-testid="media-ffmpeg-capability"
            role="status"
            aria-label={
              ffmpegStatus.state === 'installed'
                ? lang === 'ar'
                  ? 'أداة FFmpeg متاحة للقص والتحويل'
                  : 'FFmpeg available for video trimming and format conversion'
                : ffmpegStatus.state === 'unavailable'
                ? lang === 'ar'
                  ? 'أداة FFmpeg غير متاحة؛ القص والتحويل غير متاحين'
                  : 'FFmpeg unavailable; trim and convert operations are disabled'
                : ffmpegStatus.state === 'verification_failed'
                ? lang === 'ar'
                  ? 'تعذر التحقق من توفر FFmpeg'
                  : 'Unable to verify FFmpeg availability'
                : lang === 'ar'
                ? 'جاري التحقق من FFmpeg'
                : 'Checking FFmpeg availability'
            }
            className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]"
          >
            {ffmpegStatus.state === 'installed' ? (
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />
            ) : ffmpegStatus.state === 'unavailable' ? (
              <AlertTriangle className="w-3.5 h-3.5 text-[var(--semantic-warning)] shrink-0" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
            )}
            <span>
              {ffmpegStatus.state === 'installed'
                ? lang === 'ar'
                  ? `معالجة الفيديو (FFmpeg${ffmpegStatus.versionLabel ? ` ${ffmpegStatus.versionLabel}` : ''}) متاحة للقص والتحويل`
                  : `Video processing (FFmpeg${ffmpegStatus.versionLabel ? ` ${ffmpegStatus.versionLabel}` : ''}) ready for trim & convert`
                : ffmpegStatus.state === 'unavailable'
                ? lang === 'ar'
                  ? 'أداة FFmpeg غير مثبتة — عمليات قص وتحويل الفيديو غير متاحة حالياً'
                  : 'FFmpeg unavailable — server-side trim and format conversion are currently unavailable'
                : ffmpegStatus.state === 'verification_failed'
                ? lang === 'ar'
                  ? 'تعذر التحقق من حالة FFmpeg للقص والتحويل'
                  : 'Could not verify FFmpeg status for trim & convert'
                : lang === 'ar'
                ? 'جاري فحص جاهزية معالجة الفيديو...'
                : 'Checking video processing readiness...'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {items.length > 0 && (
            <button
              type="button"
              onClick={() => setChurchModeTarget({ item: recentlyOpened[0] || items[0], slideIdx: 0 })}
              className="studio-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs rounded-lg whitespace-nowrap"
            >
              <Maximize2 className="w-4 h-4 text-[var(--accent-ink)]" />
              <span>{lang === 'ar' ? 'وضع عرض الكنيسة' : 'Church Presentation Mode'}</span>
            </button>
          )}

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pptx,.ppt,.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.jpg,.jpeg,.png,.webp,.gif,.svg,.mp4,.webm,.mov,.mp3,.wav,.m4a,.aac,.ogg,.flac,.opus"
            onChange={(e) => {
              if (e.target.files) uploadFiles(e.target.files);
              e.target.value = '';
            }}
            className="hidden"
          />
          <button
            type="button"
            data-testid="media-health-scan-btn"
            disabled={scanningHealth}
            onClick={async () => {
              setScanningHealth(true);
              try {
                const res = await fetch('/api/media/health-scan');
                if (res.ok) setHealthReport(await res.json());
              } finally {
                setScanningHealth(false);
              }
            }}
            className="studio-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs rounded-lg whitespace-nowrap disabled:opacity-50 cursor-pointer"
          >
            <CheckSquare className="w-4 h-4 text-[var(--accent-ink)]" />
            <span>
              {scanningHealth
                ? lang === 'ar'
                  ? 'جاري الفحص...'
                  : 'Scanning...'
                : lang === 'ar'
                ? 'فحص الملفات والمكرر'
                : 'Health & Duplicate Scan'}
            </span>
          </button>

          <button
            type="button"
            data-testid="create-pptx-deck-btn"
            onClick={() => setCreateDeckOpen(true)}
            className="studio-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs rounded-lg whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4 text-[var(--accent-ink)]" />
            <span>{lang === 'ar' ? 'عرض شرائح جديد' : 'New Slide Deck'}</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="studio-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs rounded-lg whitespace-nowrap cursor-pointer"
          >
            <UploadCloud className="w-4 h-4" />
            <span>{lang === 'ar' ? 'رفع ملفات وسائط' : 'Upload Media'}</span>
          </button>
        </div>
      </div>

      {healthReport && (
        <div
          data-testid="media-health-scan-report"
          className="studio-surface rounded-xl px-4 py-3 text-xs space-y-1.5 border border-[var(--border-strong)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3 font-mono-tabular">
              <span className="font-semibold text-[var(--text-primary)]">
                {lang === 'ar' ? 'إجمالي:' : 'Total:'} {healthReport.totalItems}
              </span>
              <span className="text-[var(--semantic-success)]">
                {lang === 'ar' ? 'محلي سليم:' : 'Local OK:'} {healthReport.localOkCount}
              </span>
              <span className="text-[var(--text-secondary)]">
                {lang === 'ar' ? 'خارجي:' : 'External:'} {healthReport.externalCount}
              </span>
              <span className={healthReport.missingFiles.length > 0 ? 'text-[var(--semantic-danger)]' : 'text-[var(--text-secondary)]'}>
                {lang === 'ar' ? 'مفقود:' : 'Missing:'} {healthReport.missingFiles.length}
              </span>
              <span className={healthReport.duplicates.length > 0 ? 'text-[var(--semantic-warning)]' : 'text-[var(--text-secondary)]'}>
                {lang === 'ar' ? 'مجموعات مكررة:' : 'Duplicate groups:'} {healthReport.duplicates.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setHealthReport(null)}
              aria-label="Close health scan"
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {healthReport.missingFiles.length > 0 && (
            <div className="text-[11px] text-[var(--semantic-danger)]">
              {healthReport.missingFiles.map((m) => `${m.title} (#${m.id})`).join(' · ')}
            </div>
          )}
          {healthReport.duplicates.length > 0 && (
            <div className="text-[11px] text-[var(--semantic-warning)]">
              {healthReport.duplicates.map((g) => `${g.items.map((x) => x.title).join(' / ')} (${g.count}×)`).join(' · ')}
            </div>
          )}
        </div>
      )}

      {/* Dashboard Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="studio-surface rounded-2xl p-4 space-y-1">
          <div className="text-xs text-[var(--text-secondary)]">{lang === 'ar' ? 'إجمالي الملفات المرفوعة' : 'Total Uploaded Files'}</div>
          <div className="text-2xl font-bold font-mono-tabular text-[var(--text-primary)]">
            {stats?.totalFiles ?? items.length}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
            {lang === 'ar'
              ? `مفتوحة حديثاً: ${recentlyOpened.length}`
              : `Recent opened: ${recentlyOpened.length}`}
          </div>
        </div>

        <div className="studio-surface rounded-2xl p-4 space-y-1">
          <div className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
            <span>{lang === 'ar' ? 'مساحة التخزين المستخدمة' : 'Storage Usage'}</span>
          </div>
          <div className="text-2xl font-bold font-mono-tabular text-[var(--text-primary)]">
            {formatBytes(stats?.totalBytes || 0)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
            {lang === 'ar' ? 'المتاح على القرص: ' : 'Disk available: '}
            {stats?.diskFreeBytes
              ? formatBytes(stats.diskFreeBytes)
              : browserQuotaFree
              ? formatBytes(browserQuotaFree)
              : '—'}
          </div>
        </div>

        <div className="studio-surface rounded-2xl p-4 space-y-1">
          <div className="text-xs text-[var(--text-secondary)]">{lang === 'ar' ? 'تصنيفات الوسائط' : 'Media Categories'}</div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1 text-xs text-[var(--text-primary)] font-mono-tabular">
            <span>{lang === 'ar' ? 'عروض:' : 'PPTX:'} {stats?.byType.presentation?.count || 0}</span>
            <span>{lang === 'ar' ? 'PDF:' : 'PDF:'} {stats?.byType.pdf?.count || 0}</span>
            <span>{lang === 'ar' ? 'مستندات:' : 'DOCX:'} {stats?.byType.document?.count || 0}</span>
            <span>{lang === 'ar' ? 'صور:' : 'Images:'} {stats?.byType.image?.count || 0}</span>
            <span>{lang === 'ar' ? 'فيديو:' : 'Videos:'} {stats?.byType.video?.count || 0}</span>
            <span>{lang === 'ar' ? 'صوتيات:' : 'Audio:'} {stats?.byType.audio?.count || 0}</span>
          </div>
          {(stats?.externalEmbedCount || 0) > 0 && (
            <div className="text-[11px] text-[var(--accent-ink)] tabular-nums pt-0.5">
              {lang === 'ar'
                ? `محلي: ${stats?.localCount ?? 0} · تضمين خارجي: ${stats?.externalEmbedCount ?? 0}`
                : `Local: ${stats?.localCount ?? 0} · External embeds: ${stats?.externalEmbedCount ?? 0}`}
            </div>
          )}
        </div>

        <div className="studio-surface rounded-2xl p-4 space-y-1">
          <div className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5">
            <Star className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
            <span>{lang === 'ar' ? 'المفضلة وقوائم التشغيل' : 'Favorites & Playlists'}</span>
          </div>
          <div className="text-2xl font-bold font-mono-tabular text-[var(--text-primary)]">
            {stats?.favoritesCount ?? favoriteItems.length}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
            {playlists.length} {lang === 'ar' ? 'قائمة تشغيل' : 'playlists'} · {folders.length}{' '}
            {lang === 'ar' ? 'مجلدات' : 'folders'}
          </div>
        </div>
      </div>

      {/* Smart Link Import Panel (YouTube, Vimeo, Facebook, Google Slides/Drive, Dropbox, OneDrive, Direct URLs) */}
      <UniversalImportPanel
        lang={lang}
        folders={folders}
        defaultFolderId={typeof filters.folderId === 'number' ? filters.folderId : null}
        onImportComplete={(imported) => {
          loadAll();
          setUploadBanner({
            type: 'ok',
            text:
              lang === 'ar'
                ? `تمت إضافة "${imported.title}" بنجاح.`
                : `Imported "${imported.title}" to Media Center.`,
          });
        }}
        onOpenExistingItem={(mediaId) => {
          const found = items.find((i) => i.id === mediaId);
          if (found) openMediaItem(found);
        }}
      />

      {/* Drag & Drop Multi-File Upload Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          if (e.dataTransfer.files?.length) uploadFiles(e.dataTransfer.files);
        }}
        className={`border-2 border-dashed rounded-2xl p-5 transition-colors flex flex-wrap items-center justify-between gap-4 ${
          dragActive
            ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)]'
            : 'border-[var(--border-strong)] bg-[var(--bg-surface)]'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <UploadCloud className="w-8 h-8 text-[var(--accent-ink)] shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              {lang === 'ar'
                ? 'اسحب الملفات وأفلتها هنا للرفع المتعدد الفوري'
                : 'Drag and drop multiple files here to upload directly'}
            </div>
            <div className="text-xs text-[var(--text-secondary)] mt-0.5">
              {lang === 'ar'
                ? 'PPTX · PPT · PDF · JPG · PNG · WEBP · GIF · SVG · MP4 · WEBM · MOV · MP3 · WAV · M4A · OGG · FLAC'
                : 'Supports PPTX, PPT, PDF, JPG, PNG, WEBP, GIF, SVG, MP4, WEBM, MOV, MP3, WAV, M4A, AAC, OGG, FLAC (up to 500MB/file)'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="studio-btn-secondary px-3.5 py-2 text-xs rounded-lg"
        >
          {lang === 'ar' ? 'اختيار عدة ملفات' : 'Browse Multiple Files'}
        </button>

        {uploading && (
          <div className="w-full space-y-1.5 pt-2">
            <div className="flex justify-between text-xs text-[var(--accent-ink)] font-mono-tabular font-semibold">
              <span>{lang === 'ar' ? 'جاري الرفع والمعالجة...' : 'Uploading & analyzing metadata...'}</span>
              <span>{uploadPct}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-[var(--bg-surface-subtle)] overflow-hidden">
              <div className="h-full bg-[var(--accent-primary)] transition-all" style={{ width: `${uploadPct}%` }} />
            </div>
          </div>
        )}
      </div>

      {uploadBanner && (
        <div
          role="status"
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
            uploadBanner.type === 'ok'
              ? 'bg-[var(--semantic-success)]/12 border-[var(--semantic-success)]/35 text-[var(--semantic-success)]'
              : 'bg-[var(--semantic-danger)]/12 border-[var(--semantic-danger)]/35 text-[var(--semantic-danger)]'
          }`}
        >
          <span>{uploadBanner.text}</span>
          <button type="button" onClick={() => setUploadBanner(null)} aria-label="Dismiss notification">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Category Navigation Tabs */}
      <AnimatedTabBar
        layoutId={`churchly-media-center-tabs-${initialTab}`}
        activeId={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: 'overview', label: `${lang === 'ar' ? 'الكل والنظرة العامة' : 'All & Overview'} (${items.length})` },
          {
            id: 'presentation',
            label: `${lang === 'ar' ? 'العروض التقديمية' : 'Presentations'} (${stats?.byType.presentation?.count || 0})`,
          },
          {
            id: 'pdf',
            label: `${lang === 'ar' ? 'مستندات PDF' : 'PDF Documents'} (${stats?.byType.pdf?.count || 0})`,
          },
          {
            id: 'document',
            label: `${lang === 'ar' ? 'المستندات' : 'DOCX'} (${stats?.byType.document?.count || 0})`,
          },
          { id: 'image', label: `${lang === 'ar' ? 'معرض الصور' : 'Images'} (${stats?.byType.image?.count || 0})` },
          { id: 'video', label: `${lang === 'ar' ? 'مشغل الفيديو' : 'Videos'} (${stats?.byType.video?.count || 0})` },
          { id: 'audio', label: `${lang === 'ar' ? 'مشغل الصوتيات' : 'Audio'} (${stats?.byType.audio?.count || 0})` },
        ]}
      />

      {/* Unified Smart Search, Filters & Folders */}
      <div className="studio-surface rounded-2xl p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={filters.q || ''}
              onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
              placeholder={
                lang === 'ar'
                  ? 'ابحث بالاسم، الوسوم، التصنيف، أو نص شرائح الباوربوينت...'
                  : 'Search titles, filenames, tags, categories, or slide text...'
              }
              aria-label="Search all media"
              className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg ps-9 pe-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
          </div>

          {activeTab === 'overview' && (
            <select
              value={filters.mediaType}
              onChange={(e) => setFilters((f) => ({ ...f, mediaType: e.target.value as MediaType | 'all' }))}
              aria-label="Filter by media type"
              className="md:col-span-2 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
            >
              <option value="all">{lang === 'ar' ? 'كل الأنواع' : 'All Types'}</option>
              <option value="presentation">{lang === 'ar' ? 'عروض PPTX/PPT' : 'Presentations'}</option>
              <option value="pdf">{lang === 'ar' ? 'مستندات PDF' : 'PDF Documents'}</option>
              <option value="document">{lang === 'ar' ? 'مستندات DOCX' : 'DOCX Documents'}</option>
              <option value="image">{lang === 'ar' ? 'الصور' : 'Images'}</option>
              <option value="video">{lang === 'ar' ? 'الفيديوهات' : 'Videos'}</option>
              <option value="audio">{lang === 'ar' ? 'الصوتيات' : 'Audio'}</option>
            </select>
          )}

          <select
            value={filters.dateRange}
            onChange={(e) =>
              setFilters((f) => ({ ...f, dateRange: e.target.value as MediaSearchFilters['dateRange'] }))
            }
            aria-label="Filter by upload date"
            className="md:col-span-2 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
          >
            <option value="all">{lang === 'ar' ? 'كل التواريخ' : 'Any Upload Date'}</option>
            <option value="today">{lang === 'ar' ? 'اليوم' : 'Today'}</option>
            <option value="7d">{lang === 'ar' ? 'آخر ٧ أيام' : 'Last 7 Days'}</option>
            <option value="30d">{lang === 'ar' ? 'آخر ٣٠ يوماً' : 'Last 30 Days'}</option>
          </select>

          <select
            value={filters.sizeRange}
            onChange={(e) =>
              setFilters((f) => ({ ...f, sizeRange: e.target.value as MediaSearchFilters['sizeRange'] }))
            }
            aria-label="Filter by file size"
            className="md:col-span-2 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
          >
            <option value="all">{lang === 'ar' ? 'كل الأحجام' : 'Any Size'}</option>
            <option value="small">{lang === 'ar' ? 'أصغر من 1MB' : 'Under 1 MB'}</option>
            <option value="medium">{lang === 'ar' ? '1MB – 25MB' : '1 MB – 25 MB'}</option>
            <option value="large">{lang === 'ar' ? 'أكبر من 25MB' : 'Over 25 MB'}</option>
          </select>

          <select
            value={filters.sort || 'newest'}
            onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value as MediaSearchFilters['sort'] }))}
            aria-label="Sort media"
            className="md:col-span-2 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
          >
            <option value="newest">{lang === 'ar' ? 'الأحدث رفعاً' : 'Newest First'}</option>
            <option value="oldest">{lang === 'ar' ? 'الأقدم رفعاً' : 'Oldest First'}</option>
            <option value="recent_opened">{lang === 'ar' ? 'المفتوحة حديثاً' : 'Recently Opened'}</option>
            <option value="name">{lang === 'ar' ? 'الاسم (أ-ي)' : 'Name (A-Z)'}</option>
            <option value="size">{lang === 'ar' ? 'الحجم (الأكبر)' : 'Largest Size'}</option>
          </select>
        </div>

        {/* Provider & Storage Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filters.storageStatus || 'all'}
            onChange={(e) =>
              setFilters((f) => ({ ...f, storageStatus: e.target.value as MediaStorageStatus | 'all' }))
            }
            aria-label="Filter by storage status"
            className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
          >
            <option value="all">{lang === 'ar' ? 'كل مصادر التخزين' : 'All Storage'}</option>
            <option value="local">{lang === 'ar' ? 'ملفات محلية فقط' : 'Local Files'}</option>
            <option value="external_embed">{lang === 'ar' ? 'تضمين خارجي فقط' : 'External Embeds'}</option>
          </select>

          <select
            value={filters.provider || 'all'}
            onChange={(e) =>
              setFilters((f) => ({ ...f, provider: e.target.value as MediaProviderId | 'all' }))
            }
            aria-label="Filter by provider"
            className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
          >
            <option value="all">{lang === 'ar' ? 'كل المنصات' : 'All Providers'}</option>
            <option value="local">{lang === 'ar' ? 'رفع محلي' : 'Local Upload'}</option>
            <option value="direct">{lang === 'ar' ? 'رابط مباشر' : 'Direct URL'}</option>
            <option value="youtube">YouTube</option>
            <option value="vimeo">Vimeo</option>
            <option value="facebook">Facebook</option>
            <option value="google_slides">Google Slides</option>
            <option value="google_drive">Google Drive</option>
            <option value="dropbox">Dropbox</option>
            <option value="onedrive">OneDrive</option>
          </select>
        </div>

        {/* Folder Strip + Favorites/Recent Toggles */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-hairline)]">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFilters((f) => ({ ...f, folderId: 'all' }))}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border transition-colors ${
                filters.folderId === 'all'
                  ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)] font-semibold'
                  : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Folder className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'كل المجلدات' : 'All Folders'}</span>
            </button>
            <button
              type="button"
              onClick={() => setFilters((f) => ({ ...f, folderId: 'unfiled' }))}
              className={`px-2.5 py-1.5 rounded-lg text-xs border transition-colors ${
                filters.folderId === 'unfiled'
                  ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)] font-semibold'
                  : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {lang === 'ar' ? 'بدون مجلد' : 'Unfiled'}
            </button>

            {folders.map((fl) => (
              <div
                key={fl.id}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                  filters.folderId === fl.id
                    ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)] font-semibold'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setFilters((f) => ({ ...f, folderId: fl.id }))}
                  className="hover:text-[var(--text-primary)]"
                >
                  {fl.name} ({fl.item_count})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRenamingFolder(fl);
                    setRenameFolderText(fl.name);
                  }}
                  aria-label={`Rename folder ${fl.name}`}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <Edit3 className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteFolder(fl.id)}
                  aria-label={`Delete folder ${fl.name}`}
                  className="text-[var(--text-muted)] hover:text-[var(--semantic-danger)]"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}

            <form onSubmit={handleCreateFolder} className="inline-flex items-center gap-1">
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder={lang === 'ar' ? 'مجلد جديد...' : 'New folder...'}
                aria-label="New folder name"
                className="w-32 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
              />
              <button
                type="submit"
                aria-label="Create folder"
                className="studio-btn-secondary p-1.5 rounded-lg text-[var(--accent-ink)]"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFilters((f) => ({ ...f, favoriteOnly: !f.favoriteOnly }))}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border transition-colors ${
                filters.favoriteOnly
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] border-[var(--accent-primary)] font-semibold'
                  : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Star className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'المفضلة' : 'Favorites'}</span>
            </button>
            <button
              type="button"
              onClick={() => setFilters((f) => ({ ...f, recentOnly: !f.recentOnly }))}
              className={`px-2.5 py-1.5 rounded-lg text-xs border transition-colors ${
                filters.recentOnly
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] border-[var(--accent-primary)] font-semibold'
                  : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {lang === 'ar' ? 'مفتوحة حديثاً' : 'Recent'}
            </button>
          </div>
        </div>
      </div>

      {/* Bulk Multi-Select Actions Bar */}
      {selectedIds.size > 0 && (
        <div className="studio-surface rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 border-[var(--accent-primary)]/45 bg-[var(--accent-tint)]">
          <div className="text-xs font-semibold text-[var(--accent-ink)] inline-flex items-center gap-2 tabular-nums">
            <CheckSquare className="w-4 h-4" />
            <span>
              {selectedIds.size} {lang === 'ar' ? 'ملفات محددة' : 'file(s) selected'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkTargetFolder}
              onChange={(e) => setBulkTargetFolder(e.target.value)}
              aria-label="Destination folder"
              className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
            >
              <option value="none">{lang === 'ar' ? 'بدون مجلد' : 'Unfiled'}</option>
              {folders.map((fl) => (
                <option key={fl.id} value={String(fl.id)}>
                  {fl.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleBulkMove}
              className="studio-btn-secondary px-3 py-1.5 text-xs font-medium rounded-lg"
            >
              {lang === 'ar' ? 'نقل المحدد' : 'Move Selected'}
            </button>
            <button
              type="button"
              onClick={() => setDeleteTarget({ mode: 'bulk', ids: Array.from(selectedIds) })}
              className="px-3 py-1.5 text-xs font-medium bg-[var(--semantic-danger)]/10 border border-[var(--semantic-danger)]/35 rounded-lg text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger)]/20 transition-colors"
            >
              {lang === 'ar' ? 'حذف المحدد' : 'Delete Selected'}
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              {lang === 'ar' ? 'إلغاء التحديد' : 'Clear'}
            </button>
          </div>
        </div>
      )}

      {/* Active Tab Content */}
      {loading ? (
        <div className="py-12 text-center text-sm text-[var(--text-muted)]">
          {lang === 'ar' ? 'جاري تحميل مركز الوسائط...' : 'Loading Media Center...'}
        </div>
      ) : (
        <SectionTransition transitionKey={activeTab}>
          {activeTab === 'overview' ? (
        <div className="space-y-6">
          {/* Dashboard Quick Strips (Recently Uploaded, Recently Opened, Favorites) */}
          {!filters.q && items.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="studio-surface rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  {lang === 'ar' ? 'المرفوعة حديثاً' : 'Recently Uploaded'}
                </div>
                {recentlyUploaded.map((item) => (
                  <button
                    key={`ru-${item.id}`}
                    type="button"
                    onClick={() => openMediaItem(item)}
                    className="w-full flex items-center gap-2.5 p-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)] text-start text-xs transition-colors"
                  >
                    {categoryIcon(item.media_type)}
                    <span className="truncate flex-1 text-[var(--text-primary)] font-medium">{item.title}</span>
                    <span className="text-[11px] text-[var(--text-muted)] font-mono-tabular">
                      {item.storage_status === 'external_embed'
                        ? lang === 'ar' ? 'تضمين' : 'Embed'
                        : formatBytes(item.file_size)}
                    </span>
                  </button>
                ))}
              </div>

              <div className="studio-surface rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  {lang === 'ar' ? 'المفتوحة حديثاً' : 'Recently Opened'}
                </div>
                {recentlyOpened.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] py-4">
                    {lang === 'ar' ? 'لم تفتح ملفات بعد.' : 'No recently opened files yet.'}
                  </p>
                ) : (
                  recentlyOpened.map((item) => (
                    <button
                      key={`ro-${item.id}`}
                      type="button"
                      onClick={() => openMediaItem(item)}
                      className="w-full flex items-center gap-2.5 p-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)] text-start text-xs transition-colors"
                    >
                      {categoryIcon(item.media_type)}
                      <span className="truncate flex-1 text-[var(--text-primary)] font-medium">{item.title}</span>
                    </button>
                  ))
                )}
              </div>

              <div className="studio-surface rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  {lang === 'ar' ? 'الوسائط المفضلة' : 'Favorites'}
                </div>
                {favoriteItems.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] py-4">
                    {lang === 'ar' ? 'اضغط على النجمة لتمييز الملفات المهمة.' : 'Star any media file for quick worship access.'}
                  </p>
                ) : (
                  favoriteItems.map((item) => (
                    <button
                      key={`fav-${item.id}`}
                      type="button"
                      onClick={() => openMediaItem(item)}
                      className="w-full flex items-center gap-2.5 p-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)] text-start text-xs transition-colors"
                    >
                      {categoryIcon(item.media_type)}
                      <span className="truncate flex-1 text-[var(--text-primary)] font-medium">{item.title}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Unified Library Grid */}
          {filteredItems.length === 0 ? (
            <div className="studio-surface rounded-xl p-10 text-center text-sm text-[var(--text-muted)]">
              {items.length === 0
                ? lang === 'ar'
                  ? 'مركز الوسائط جاهز. ارفع عروض باوربوينت أو صوراً أو فيديو أو صوتيات للبدء.'
                  : 'Media Center is ready. Upload PPTX decks, images, videos, or audio files to begin.'
                : lang === 'ar'
                ? 'لا توجد ملفات مطابقة لمعايير البحث أو التصفية الحالية.'
                : 'No media items match your current search or filters.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredItems.map((item) => {
                const checked = selectedIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    className={`studio-surface rounded-xl overflow-hidden flex flex-col transition-colors ${
                      checked ? 'border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]/35' : 'hover:border-[var(--border-strong)]'
                    }`}
                  >
                    {/* Preview Stage (kept dark for faithful stage rendering) */}
                    <div className="relative aspect-video bg-[#0B0D10] flex items-center justify-center overflow-hidden border-b border-[var(--border-hairline)]">
                      <button
                        type="button"
                        onClick={() => openMediaItem(item)}
                        aria-label={`Open ${item.title}`}
                        className="w-full h-full flex items-center justify-center focus:outline-none"
                      >
                        {item.media_type === 'image' ? (
                          <img
                            src={item.stream_url}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : item.media_type === 'presentation' && item.pptx_deck?.slides?.[0] ? (
                          <div className="w-full h-full pointer-events-none">
                            <PptxSlideRenderer
                              slide={item.pptx_deck.slides[0]}
                              widthPt={item.pptx_deck.widthPt}
                              heightPt={item.pptx_deck.heightPt}
                            />
                          </div>
                        ) : item.media_type === 'pdf' ? (
                          <div className="w-full h-full pointer-events-none">
                            <PdfCanvasPage pdfUrl={item.stream_url} pageNumber={1} compact title={item.title} />
                          </div>
                        ) : item.thumbnail_url || item.cover_url || item.external_thumbnail_url ? (
                          <img
                            src={item.thumbnail_url || item.cover_url || item.external_thumbnail_url || ''}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="flex flex-col items-center gap-2 text-slate-300">
                            {categoryIcon(item.media_type)}
                            <span className="text-[11px] font-mono-tabular uppercase">
                              {item.file_ext ? item.file_ext.replace('.', '') : item.provider || item.media_type}
                            </span>
                          </div>
                        )}
                      </button>

                      {item.file_missing && (
                        <span
                          data-testid={`media-file-missing-badge-${item.id}`}
                          className="absolute bottom-2 start-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-red-950/90 border border-red-400/60 text-red-200 backdrop-blur-sm"
                        >
                          <AlertTriangle className="w-2.5 h-2.5" />
                          <span>{lang === 'ar' ? 'ملف مفقود' : 'File Missing'}</span>
                        </span>
                      )}

                      {!item.file_missing && formatProviderBadge(item) && (
                        <span
                          className={`absolute bottom-2 start-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold backdrop-blur-sm border ${
                            item.storage_status === 'external_embed'
                              ? 'bg-[#141E28]/85 border-[#F2A65A]/55 text-[#F2A65A]'
                              : 'bg-[#141E28]/85 border-[#20B8B0]/50 text-[#65D5CB]'
                          }`}
                        >
                          {item.storage_status === 'external_embed' ? (
                            <Globe className="w-2.5 h-2.5" />
                          ) : (
                            <HardDrive className="w-2.5 h-2.5" />
                          )}
                          <span>{formatProviderBadge(item)}</span>
                        </span>
                      )}

                      {item.storage_status === 'external_embed' &&
                        item.compatibility_status &&
                        item.compatibility_status !== 'READY_TO_EMBED' && (() => {
                          const compat = compatibilityBadgeMeta(item.compatibility_status, lang);
                          return (
                            <span
                              className={`absolute bottom-2 end-2 px-1.5 py-0.5 rounded-md text-[10px] font-semibold backdrop-blur-sm border ${compat.toneClass}`}
                            >
                              {compat.label}
                            </span>
                          );
                        })()}

                      <label className="absolute top-2.5 start-2.5 bg-black/75 rounded-md p-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelect(item.id)}
                          aria-label={`Select ${item.title}`}
                          className="w-4 h-4 accent-[var(--accent-primary)] block"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => handleToggleFavorite(item)}
                        aria-label={`Favorite ${item.title}`}
                        className={`absolute top-2.5 end-2.5 p-1.5 rounded-lg bg-black/75 ${
                          item.is_favorite ? 'text-amber-300' : 'text-slate-200'
                        }`}
                      >
                        <Star className="w-4 h-4" fill={item.is_favorite ? 'currentColor' : 'none'} />
                      </button>
                    </div>

                    {/* Metadata & Actions */}
                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          {categoryIcon(item.media_type)}
                          <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">{item.title}</h3>
                        </div>
                        <div className="text-xs text-[var(--text-secondary)] tabular-nums truncate">
                          {item.category}
                          {item.folder_name ? ` · ${item.folder_name}` : ''}
                          {item.storage_status === 'external_embed'
                            ? ` · ${item.creator || (lang === 'ar' ? 'تضمين خارجي' : 'External Embed')}`
                            : ` · ${formatBytes(item.file_size)}`}
                          {item.media_type === 'presentation' && item.pptx_deck
                            ? ` · ${item.pptx_deck.slideCount} ${lang === 'ar' ? 'شريحة' : 'slides'}`
                            : item.media_type === 'pdf' && item.slide_count > 0
                            ? ` · ${item.slide_count} ${lang === 'ar' ? 'صفحة' : 'pages'}`
                            : ''}
                        </div>
                        {item.tags.length > 0 && (
                          <div className="text-xs text-[var(--text-muted)] truncate">{item.tags.join(' · ')}</div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-[var(--border-hairline)]">
                        <button
                          type="button"
                          onClick={() => openMediaItem(item)}
                          className="studio-btn-secondary px-2.5 py-1.5 text-xs font-medium rounded-lg"
                        >
                          {lang === 'ar' ? 'فتح' : 'Open'}
                        </button>

                        {(item.media_type === 'presentation' ||
                          item.media_type === 'pdf' ||
                          item.media_type === 'document' ||
                          item.media_type === 'image' ||
                          item.media_type === 'video' ||
                          item.media_type === 'audio') && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleProjectMedia(item, 0)}
                              className="studio-btn-primary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
                            >
                              <MonitorPlay className="w-3.5 h-3.5" />
                              <span>{lang === 'ar' ? 'عرض' : 'Project'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handlePreviewMedia(item, 0)}
                              title={lang === 'ar' ? 'معاينة' : 'Preview'}
                              aria-label={`Preview ${item.title}`}
                              className="studio-btn-secondary p-1.5 rounded-lg text-[var(--accent-secondary)]"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>

                            {onAddPlaylistCue && (
                              <button
                                type="button"
                                onClick={() => handleQueueMediaCue(item)}
                                title={lang === 'ar' ? 'إضافة لقائمة الاجتماع' : 'Add to Playlist'}
                                aria-label={`Queue ${item.title}`}
                                className="studio-btn-secondary p-1.5 rounded-lg text-[var(--accent-ink)]"
                              >
                                <ListPlus className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            markOpened(item);
                            setChurchModeTarget({ item, slideIdx: 0 });
                          }}
                          aria-label={`Church mode ${item.title}`}
                          className="studio-btn-secondary p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--accent-ink)]"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          aria-label={`Edit ${item.title}`}
                          className="studio-btn-secondary p-1.5 rounded-lg text-[var(--text-secondary)]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>

                        {onOpenMediaTools &&
                          (item.media_type === 'video' || item.media_type === 'audio' || item.media_type === 'image' || item.media_type === 'pdf' || item.media_type === 'presentation') &&
                          (item.storage_status || 'local') === 'local' && (
                            <button
                              type="button"
                              data-testid={`media-open-tools-${item.id}`}
                              onClick={() => onOpenMediaTools(item.id)}
                              title={lang === 'ar' ? 'أدوات القص والترجمة والتحويل' : 'Editor, Trim & Subtitles'}
                              aria-label={`Media tools for ${item.title}`}
                              className="studio-btn-secondary p-1.5 rounded-lg text-[var(--accent-ink)]"
                            >
                              <Sliders className="w-3.5 h-3.5" />
                            </button>
                          )}

                        {(item.storage_status || 'local') === 'local' && item.download_url ? (
                          <a
                            href={item.download_url}
                            aria-label={`Download ${item.title}`}
                            className="studio-btn-secondary p-1.5 rounded-lg text-[var(--text-secondary)]"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                        ) : sanitizeExternalHttpUrlForBrowser(item.source_url) ? (
                          <a
                            href={sanitizeExternalHttpUrlForBrowser(item.source_url)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open source for ${item.title}`}
                            className="studio-btn-secondary p-1.5 rounded-lg text-[var(--accent-ink)]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        ) : null}

                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ mode: 'single', item })}
                          aria-label={`Delete ${item.title}`}
                          className="studio-btn-secondary p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--semantic-danger)] ms-auto"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : activeTab === 'presentation' ? (
        presentationItems.length === 0 ? (
          <div className="studio-surface rounded-xl p-10 text-center space-y-2">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {lang === 'ar' ? 'لا توجد عروض تقديمية مطابقة حالياً.' : 'No presentations uploaded or matching filters.'}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {lang === 'ar'
                ? 'ارفع عروض PPTX أو PPT لتصفح الشرائح وملاحظات المحاضر والوضع الكنسي.'
                : 'Upload PPTX or PPT decks for full slide viewing, zoom, presenter notes, and projection.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {presentationItems.map((deckItem) => {
              const checked = selectedIds.has(deckItem.id);
              const firstSlide = deckItem.pptx_deck?.slides?.[0];
              return (
                <div
                  key={deckItem.id}
                  className={`studio-surface rounded-xl overflow-hidden flex flex-col transition-colors ${
                    checked ? 'border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]/35' : 'hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="relative aspect-video bg-[#0B0D10] overflow-hidden border-b border-[var(--border-hairline)]">
                    <button
                      type="button"
                      onClick={() => {
                        markOpened(deckItem);
                        setOpenPptx(deckItem);
                      }}
                      className="w-full h-full block focus:outline-none"
                    >
                      {firstSlide ? (
                        <div className="w-full h-full pointer-events-none">
                          <PptxSlideRenderer
                            slide={firstSlide}
                            widthPt={deckItem.pptx_deck?.widthPt}
                            heightPt={deckItem.pptx_deck?.heightPt}
                          />
                        </div>
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <Presentation className="w-10 h-10 text-amber-300" />
                        </div>
                      )}
                    </button>
                    <label className="absolute top-2.5 start-2.5 bg-black/75 rounded-md p-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(deckItem.id)}
                        aria-label={`Select ${deckItem.title}`}
                        className="w-4 h-4 accent-[var(--accent-primary)] block"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => handleToggleFavorite(deckItem)}
                      aria-label={`Favorite ${deckItem.title}`}
                      className={`absolute top-2.5 end-2.5 p-1.5 rounded-lg bg-black/75 ${
                        deckItem.is_favorite ? 'text-amber-300' : 'text-slate-200'
                      }`}
                    >
                      <Star className="w-4 h-4" fill={deckItem.is_favorite ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                  <div className="p-4 space-y-3">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">{deckItem.title}</h3>
                        {deckItem.file_missing && (
                          <span
                            data-testid={`media-file-missing-badge-${deckItem.id}`}
                            className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[color-mix(in_srgb,var(--semantic-danger)_12%,transparent)] border border-[color-mix(in_srgb,var(--semantic-danger)_35%,transparent)] text-[10px] font-semibold text-[var(--semantic-danger)]"
                          >
                            <AlertCircle className="w-3 h-3" />
                            {lang === 'ar' ? 'ملف مفقود' : 'File Missing'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] tabular-nums mt-0.5">
                        {deckItem.pptx_deck?.slideCount || 0} {lang === 'ar' ? 'شريحة' : 'slides'} ·{' '}
                        {deckItem.file_ext.replace('.', '').toUpperCase()} · {formatBytes(deckItem.file_size)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          markOpened(deckItem);
                          setOpenPptx(deckItem);
                        }}
                        className="studio-btn-secondary flex-1 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap"
                      >
                        {lang === 'ar' ? 'فتح العرض' : 'Open Viewer'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePreviewMedia(deckItem, 0)}
                        title={lang === 'ar' ? 'معاينة' : 'Preview'}
                        aria-label={`Preview ${deckItem.title}`}
                        className="studio-btn-secondary p-1.5 rounded-lg text-[var(--accent-secondary)]"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      {onAddPlaylistCue && (
                        <button
                          type="button"
                          onClick={() => handleQueueMediaCue(deckItem)}
                          title={lang === 'ar' ? 'إضافة لقائمة الاجتماع' : 'Add to Playlist'}
                          aria-label={`Queue ${deckItem.title}`}
                          className="studio-btn-secondary p-1.5 rounded-lg text-[var(--accent-ink)]"
                        >
                          <ListPlus className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleProjectMedia(deckItem, 0)}
                        className="studio-btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap"
                      >
                        <MonitorPlay className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'عرض' : 'Project'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : activeTab === 'pdf' ? (
        pdfItems.length === 0 ? (
          <div className="studio-surface rounded-xl p-10 text-center space-y-2">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {lang === 'ar' ? 'لا توجد مستندات PDF مرفوعة أو مطابقة حالياً.' : 'No PDF documents uploaded or matching filters.'}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {lang === 'ar'
                ? 'ارفع ملفات PDF لتصفحها صفحة بصفحة وبثها مباشرة على شاشة الجمهور.'
                : 'Upload .pdf documents for real page-by-page rendering, previewing, and live projection.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {pdfItems.map((pdfItem) => {
              const checked = selectedIds.has(pdfItem.id);
              return (
                <div
                  key={pdfItem.id}
                  className={`studio-surface rounded-xl overflow-hidden flex flex-col transition-colors ${
                    checked ? 'border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]/35' : 'hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="relative aspect-video bg-[#0B0D10] overflow-hidden border-b border-[var(--border-hairline)]">
                    <button
                      type="button"
                      onClick={() => {
                        markOpened(pdfItem);
                        setOpenPdf(pdfItem);
                      }}
                      className="w-full h-full block focus:outline-none"
                    >
                      <div className="w-full h-full pointer-events-none">
                        <PdfCanvasPage pdfUrl={pdfItem.stream_url} pageNumber={1} compact title={pdfItem.title} />
                      </div>
                    </button>
                    {pdfItem.file_missing && (
                      <span className="absolute bottom-2 start-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-red-950/90 border border-red-400/60 text-red-200">
                        <AlertTriangle className="w-2.5 h-2.5" />
                        <span>{lang === 'ar' ? 'ملف مفقود' : 'File Missing'}</span>
                      </span>
                    )}
                    <label className="absolute top-2.5 start-2.5 bg-black/75 rounded-md p-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(pdfItem.id)}
                        aria-label={`Select ${pdfItem.title}`}
                        className="w-4 h-4 accent-[var(--accent-primary)] block"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => handleToggleFavorite(pdfItem)}
                      aria-label={`Favorite ${pdfItem.title}`}
                      className={`absolute top-2.5 end-2.5 p-1.5 rounded-lg bg-black/75 ${
                        pdfItem.is_favorite ? 'text-amber-300' : 'text-slate-200'
                      }`}
                    >
                      <Star className="w-4 h-4" fill={pdfItem.is_favorite ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                  <div className="p-4 space-y-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">{pdfItem.title}</h3>
                      <p className="text-xs text-[var(--text-secondary)] tabular-nums mt-0.5">
                        {pdfItem.slide_count || 1} {lang === 'ar' ? 'صفحة' : 'pages'} · PDF · {formatBytes(pdfItem.file_size)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          markOpened(pdfItem);
                          setOpenPdf(pdfItem);
                        }}
                        className="studio-btn-secondary flex-1 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap"
                      >
                        {lang === 'ar' ? 'فتح PDF' : 'Open PDF'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePreviewMedia(pdfItem, 0)}
                        title={lang === 'ar' ? 'معاينة' : 'Preview'}
                        aria-label={`Preview ${pdfItem.title}`}
                        className="studio-btn-secondary p-1.5 rounded-lg text-[var(--accent-secondary)]"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      {onAddPlaylistCue && (
                        <button
                          type="button"
                          onClick={() => handleQueueMediaCue(pdfItem)}
                          title={lang === 'ar' ? 'إضافة لقائمة الاجتماع' : 'Add to Playlist'}
                          aria-label={`Queue ${pdfItem.title}`}
                          className="studio-btn-secondary p-1.5 rounded-lg text-[var(--accent-ink)]"
                        >
                          <ListPlus className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleProjectMedia(pdfItem, 0)}
                        className="studio-btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap"
                      >
                        <MonitorPlay className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'عرض' : 'Project'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : activeTab === 'document' ? (
        documentItems.length === 0 ? (
          <div className="studio-surface rounded-xl p-10 text-center space-y-2">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {lang === 'ar' ? 'لا توجد مستندات DOCX مطابقة حالياً.' : 'No DOCX documents uploaded or matching filters.'}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {lang === 'ar'
                ? 'ارفع ملفات Word (.docx) أو استوردها من الروابط السحابية لمعاينة النص وعرضه.'
                : 'Upload .docx documents or import them from cloud links for safe text preview and projection.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {documentItems.map((docItem) => (
              <div
                key={docItem.id}
                className="studio-surface rounded-xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-5 h-5 text-indigo-400 shrink-0" />
                      <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">{docItem.title}</h3>
                    </div>
                    <span className="text-[10px] font-mono-tabular uppercase text-[var(--text-muted)] shrink-0">
                      {docItem.file_ext.replace('.', '')}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] line-clamp-3 whitespace-pre-line" dir="auto">
                    {docItem.source_metadata?.docxPreviewText ||
                      docItem.description ||
                      (lang === 'ar' ? 'مستند جاهز للمعاينة والتنزيل.' : 'Document ready for preview and download.')}
                  </p>
                  <div className="text-[11px] text-[var(--text-muted)] font-mono-tabular">
                    {formatBytes(docItem.file_size)}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-hairline)]">
                  <button
                    type="button"
                    onClick={() => openMediaItem(docItem)}
                    className="studio-btn-secondary flex-1 px-3 py-1.5 text-xs font-medium rounded-lg"
                  >
                    {lang === 'ar' ? 'معاينة المستند' : 'Open Document'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleProjectMedia(docItem, 0)}
                    className="studio-btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg"
                  >
                    <MonitorPlay className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'عرض' : 'Project'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget({ mode: 'single', item: docItem })}
                    aria-label={`Delete ${docItem.title}`}
                    className="studio-btn-secondary p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--semantic-danger)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : activeTab === 'image' ? (
        <ImageGalleryView
          items={imageItems}
          lang={lang}
          selectedIds={selectedIds}
          onToggleSelect={toggleSelect}
          onToggleFavorite={handleToggleFavorite}
          onProjectImage={(img) => handleProjectMedia(img, 0)}
          onPreviewImage={(img) => handlePreviewMedia(img, 0)}
          onAddPlaylistCue={onAddPlaylistCue ? (img) => handleQueueMediaCue(img) : undefined}
          onOpenChurchMode={(img) => setChurchModeTarget({ item: img, slideIdx: 0 })}
          onMarkOpened={markOpened}
        />
      ) : activeTab === 'video' ? (
        <VideoPlayerView
          items={videoItems}
          playlists={playlists}
          lang={lang}
          selectedIds={selectedIds}
          onToggleSelect={toggleSelect}
          onToggleFavorite={handleToggleFavorite}
          onProjectVideo={(vid) => handleProjectMedia(vid, 0)}
          onOpenChurchMode={(vid) => setChurchModeTarget({ item: vid, slideIdx: 0 })}
          onRefreshMedia={loadAll}
          onMarkOpened={markOpened}
        />
      ) : (
        <AudioPlayerView
          items={audioItems}
          playlists={playlists}
          lang={lang}
          selectedIds={selectedIds}
          onToggleSelect={toggleSelect}
          onToggleFavorite={handleToggleFavorite}
          onRefreshMedia={loadAll}
          onMarkOpened={markOpened}
          onProjectAudio={(aud) => handleProjectMedia(aud, 0)}
          onPreviewAudio={(aud) => handlePreviewMedia(aud, 0)}
          activeTrack={activeAudioTrack}
          isPlaying={audioPlaying}
          currentTime={audioTime}
          duration={audioDuration}
          volume={audioVolume}
          muted={audioMuted}
          playbackRate={audioRate}
          repeatMode={audioRepeat}
          shuffle={audioShuffle}
          recentlyPlayedKeys={recentlyPlayedAudioKeys}
          onPlayTrack={onPlayAudioTrack}
          onTogglePlay={onToggleAudioPlay}
          onSeek={onSeekAudio}
          onVolumeChange={onVolumeAudio}
          onToggleMute={onToggleAudioMute}
          onRateChange={onRateAudio}
          onCycleRepeat={onCycleAudioRepeat}
          onToggleShuffle={onToggleAudioShuffle}
          onNext={onNextAudio}
          onPrev={onPrevAudio}
        />
      )}
        </SectionTransition>
      )}

      {/* PowerPoint Viewer & Editor Modal */}
      {openPptx && (
        <PowerPointViewer
          item={openPptx}
          lang={lang}
          onClose={() => setOpenPptx(null)}
          onProjectToScreen={(deck, idx) => handleProjectMedia(deck, idx)}
          onPreviewDeck={(deck, idx) => handlePreviewMedia(deck, idx)}
          onAddToQueue={onAddPlaylistCue ? (deck) => handleQueueMediaCue(deck) : undefined}
          onRefreshLibrary={loadAll}
          onSavedCopy={(newDeck) => setOpenPptx(newDeck)}
          onOpenChurchMode={(deck, idx) => {
            setOpenPptx(null);
            setChurchModeTarget({ item: deck, slideIdx: idx });
          }}
        />
      )}

      {/* PDF Workspace Modal */}
      {openPdf && (
        <PdfWorkspaceModal
          item={openPdf}
          lang={lang}
          allPdfItems={items.filter((i) => i.media_type === 'pdf')}
          onClose={() => setOpenPdf(null)}
          onProjectToScreen={(pdfItem, pageIdx) => handleProjectMedia(pdfItem, pageIdx)}
          onPreviewMedia={(pdfItem, pageIdx) => handlePreviewMedia(pdfItem, pageIdx)}
          onAddToQueue={onAddPlaylistCue ? (cue) => onAddPlaylistCue(cue) : undefined}
          onRefreshPresentation={onRefreshPresentation}
          onRefreshLibrary={loadAll}
          onOpenMediaItem={(newItem) => setOpenPdf(newItem)}
        />
      )}

      {/* Universal Media Viewer Modal */}
      {universalViewerItem && (
        <UniversalMediaViewer
          item={universalViewerItem}
          lang={lang}
          allPdfItems={items.filter((i) => i.media_type === 'pdf')}
          onClose={() => setUniversalViewerItem(null)}
          onProjectToScreen={(it, idx) => handleProjectMedia(it, idx)}
          onPreviewMedia={(it, idx) => handlePreviewMedia(it, idx)}
          onAddToQueue={onAddPlaylistCue ? (it) => handleQueueMediaCue(it) : undefined}
          onAddPlaylistCue={onAddPlaylistCue}
          onRefreshLibrary={loadAll}
          onRefreshPresentation={onRefreshPresentation}
          onOpenChurchMode={(it, idx) => {
            setUniversalViewerItem(null);
            setChurchModeTarget({ item: it, slideIdx: idx || 0 });
          }}
        />
      )}

      {/* Church Presentation Mode Modal */}
      {churchModeTarget && (
        <ChurchPresentationModal
          initialItem={churchModeTarget.item}
          initialSlideIndex={churchModeTarget.slideIdx}
          allItems={items}
          recentItems={recentlyOpened}
          lang={lang}
          onMarkOpened={markOpened}
          onClose={() => setChurchModeTarget(null)}
        />
      )}

      {/* Edit Metadata Modal */}
      <AnimatedModal
        open={Boolean(editingItem)}
        onClose={() => setEditingItem(null)}
        ariaLabel={lang === 'ar' ? 'تعديل بيانات الملف' : 'Edit Media Metadata'}
        maxWidthClass="max-w-md"
      >
        {editingItem && (
          <form onSubmit={handleSaveMetadata} className="p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-3">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {lang === 'ar' ? 'تعديل بيانات الملف' : 'Edit Media Metadata'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
                className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="text-[var(--text-secondary)] font-medium">{lang === 'ar' ? 'العنوان' : 'Title'}</span>
                <input
                  type="text"
                  required
                  value={editForm.title}
                  onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
                  className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-[var(--text-primary)]"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)] font-medium">{lang === 'ar' ? 'التصنيف' : 'Category'}</span>
                  <input
                    type="text"
                    value={editForm.category}
                    onChange={(e) => setEditForm((f) => ({ ...f, category: e.target.value }))}
                    className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-[var(--text-primary)]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)] font-medium">{lang === 'ar' ? 'المجلد' : 'Folder'}</span>
                  <select
                    value={editForm.folderId}
                    onChange={(e) => setEditForm((f) => ({ ...f, folderId: e.target.value }))}
                    className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-[var(--text-primary)]"
                  >
                    <option value="">{lang === 'ar' ? 'بدون مجلد' : 'Unfiled'}</option>
                    {folders.map((fl) => (
                      <option key={fl.id} value={String(fl.id)}>
                        {fl.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[var(--text-secondary)] font-medium">
                  {lang === 'ar' ? 'الوسوم (مفصولة بفاصلة)' : 'Tags (comma separated)'}
                </span>
                <input
                  type="text"
                  value={editForm.tags}
                  onChange={(e) => setEditForm((f) => ({ ...f, tags: e.target.value }))}
                  className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-[var(--text-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[var(--text-secondary)] font-medium">{lang === 'ar' ? 'الوصف' : 'Description'}</span>
                <textarea
                  rows={3}
                  value={editForm.description}
                  onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-[var(--text-primary)]"
                />
              </label>

              {(editingItem.source_url || (editingItem.provider && editingItem.provider !== 'local')) && (
                <div className="rounded-lg p-3 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] space-y-1 text-[11px] text-[var(--text-secondary)]">
                  <div>
                    <strong className="text-[var(--text-primary)]">{lang === 'ar' ? 'المصدر: ' : 'Provider: '}</strong>
                    {(editingItem.provider || 'local').replace(/_/g, ' ').toUpperCase()} ·{' '}
                    {editingItem.storage_status === 'external_embed'
                      ? lang === 'ar' ? 'تضمين خارجي مصرح' : 'External Embed'
                      : lang === 'ar' ? 'نسخة محلية' : 'Local Copy'}
                  </div>
                  {editingItem.creator && (
                    <div>
                      <strong className="text-[var(--text-primary)]">{lang === 'ar' ? 'المنشئ: ' : 'Creator: '}</strong>
                      {editingItem.creator}
                    </div>
                  )}
                  {sanitizeExternalHttpUrlForBrowser(editingItem.source_url) && (
                    <a
                      href={sanitizeExternalHttpUrlForBrowser(editingItem.source_url)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      dir="ltr"
                      className="inline-flex items-center gap-1 text-[var(--accent-ink)] hover:underline break-all"
                    >
                      <ExternalLink className="w-3 h-3 shrink-0" />
                      <span className="truncate">{editingItem.source_url}</span>
                    </a>
                  )}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="studio-btn-secondary px-3.5 py-2 text-xs rounded-lg font-medium"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="studio-btn-primary px-4 py-2 text-xs font-semibold rounded-lg"
              >
                {lang === 'ar' ? 'حفظ التعديلات' : 'Save Changes'}
              </button>
            </div>
          </form>
        )}
      </AnimatedModal>

      {/* Rename Folder Modal */}
      <AnimatedModal
        open={Boolean(renamingFolder)}
        onClose={() => setRenamingFolder(null)}
        ariaLabel={lang === 'ar' ? 'إعادة تسمية المجلد' : 'Rename Folder'}
        maxWidthClass="max-w-sm"
      >
        {renamingFolder && (
          <form onSubmit={handleRenameFolderSubmit} className="p-5 space-y-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {lang === 'ar' ? 'إعادة تسمية المجلد' : 'Rename Folder'}
            </h3>
            <input
              type="text"
              required
              value={renameFolderText}
              onChange={(e) => setRenameFolderText(e.target.value)}
              className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenamingFolder(null)}
                className="studio-btn-secondary px-3 py-1.5 text-xs rounded-lg font-medium"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button type="submit" className="studio-btn-primary px-4 py-1.5 text-xs font-semibold rounded-lg">
                {lang === 'ar' ? 'حفظ' : 'Save'}
              </button>
            </div>
          </form>
        )}
      </AnimatedModal>

      {/* Create New Slide Deck Modal */}
      <AnimatedModal
        open={createDeckOpen}
        onClose={() => setCreateDeckOpen(false)}
        ariaLabel={lang === 'ar' ? 'إنشاء عرض شرائح PowerPoint جديد' : 'Create New PowerPoint Deck'}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleCreateDeckSubmit} className="p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-3">
            <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Presentation className="w-4 h-4 text-[var(--accent-ink)]" />
              <span>{lang === 'ar' ? 'إنشاء عرض PowerPoint (.pptx) جديد' : 'Create New PowerPoint (.pptx) Deck'}</span>
            </h3>
            <button
              type="button"
              onClick={() => setCreateDeckOpen(false)}
              aria-label="Close"
              className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <label className="block space-y-1">
              <span className="font-semibold text-[var(--text-secondary)]">
                {lang === 'ar' ? 'عنوان العرض التقديمي' : 'Presentation Title'}
              </span>
              <input
                type="text"
                required
                data-testid="new-deck-title-input"
                value={newDeckTitle}
                onChange={(e) => setNewDeckTitle(e.target.value)}
                placeholder={lang === 'ar' ? 'مثلاً: عظة أحد الرجاء' : 'e.g., Sunday Hope Sermon'}
                className="w-full studio-input rounded-lg px-3 py-2"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="font-semibold text-[var(--text-secondary)]">
                  {lang === 'ar' ? 'الاتجاه واللغة' : 'Direction'}
                </span>
                <select
                  value={newDeckDir}
                  onChange={(e) => setNewDeckDir(e.target.value === 'ltr' ? 'ltr' : 'rtl')}
                  className="w-full studio-input rounded-lg px-3 py-2"
                >
                  <option value="rtl">{lang === 'ar' ? 'عربي (RTL)' : 'Arabic (RTL)'}</option>
                  <option value="ltr">{lang === 'ar' ? 'إنجليزي (LTR)' : 'English (LTR)'}</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="font-semibold text-[var(--text-secondary)]">
                  {lang === 'ar' ? 'لون الخلفية' : 'Slide Theme'}
                </span>
                <select
                  value={newDeckBg}
                  onChange={(e) => setNewDeckBg(e.target.value)}
                  className="w-full studio-input rounded-lg px-3 py-2"
                >
                  <option value="#0D1F18">{lang === 'ar' ? 'زمردي داكن' : 'Luxury Emerald'}</option>
                  <option value="#0F172A">{lang === 'ar' ? 'أزرق ليلي' : 'Midnight Slate'}</option>
                  <option value="#262D1D">{lang === 'ar' ? 'زيتوني دافئ' : 'Warm Olive'}</option>
                  <option value="#F6F2EA">{lang === 'ar' ? 'عاجي فاتح' : 'Soft Ivory'}</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="font-semibold text-[var(--text-secondary)]">
                {lang === 'ar'
                  ? 'الشرائح الأولية (افصل بين كل شريحة بسطر يحتوي ---)'
                  : 'Initial Slides (separate slides with a line containing ---)'}
              </span>
              <textarea
                rows={6}
                dir="auto"
                data-testid="new-deck-slides-input"
                value={newDeckRawSlides}
                onChange={(e) => setNewDeckRawSlides(e.target.value)}
                placeholder={
                  lang === 'ar'
                    ? 'العنوان الرئيسي\nالنص الفرعي للشريحة الأولى\n---\nالنقطة الثانية\nتفاصيل الشريحة الثانية'
                    : 'Main Title\nOpening slide subtitle\n---\nSecond Point\nDetails for slide 2'
                }
                className="w-full studio-input rounded-lg px-3 py-2 leading-relaxed"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setCreateDeckOpen(false)}
              className="studio-btn-secondary px-3.5 py-2 text-xs rounded-lg font-medium cursor-pointer"
            >
              {lang === 'ar' ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              data-testid="new-deck-submit-btn"
              disabled={creatingDeck || !newDeckTitle.trim()}
              className="studio-btn-primary px-4 py-2 text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
            >
              {creatingDeck
                ? lang === 'ar' ? 'جاري الإنشاء...' : 'Creating...'
                : lang === 'ar' ? 'إنشاء وفتح المحرر' : 'Create & Open Editor'}
            </button>
          </div>
        </form>
      </AnimatedModal>

      {/* Delete Confirmation Modal */}
      <AnimatedModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        ariaLabel={lang === 'ar' ? 'تأكيد الحذف' : 'Confirm Deletion'}
        maxWidthClass="max-w-sm"
      >
        {deleteTarget && (
          <div className="p-5 space-y-4">
            <h3 className="text-sm font-bold text-[var(--semantic-danger)]">
              {lang === 'ar' ? 'تأكيد الحذف' : 'Confirm Deletion'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {deleteTarget.mode === 'single'
                ? lang === 'ar'
                  ? `هل تريد حذف "${deleteTarget.item.title}" نهائياً من مركز الوسائط؟`
                  : `Permanently delete "${deleteTarget.item.title}" from Media Center?`
                : lang === 'ar'
                ? `هل تريد حذف ${deleteTarget.ids.length} ملفات محددة نهائياً؟`
                : `Permanently delete ${deleteTarget.ids.length} selected files?`}
            </p>
            {deleteTarget.mode === 'single' && deleteRefs?.referenced && (
              <div
                data-testid="media-delete-references-warning"
                className="text-[11px] text-[var(--semantic-warning)] bg-[var(--semantic-warning)]/12 border border-[var(--semantic-warning)]/40 rounded-lg px-3 py-2 space-y-1"
              >
                <div className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {lang === 'ar'
                      ? 'تنبيه: هذا الملف مستخدم حالياً في الخدمة أو الخطط:'
                      : 'Warning: this file is currently referenced:'}
                  </span>
                </div>
                {deleteRefs.servicePlans.length > 0 && (
                  <div>
                    {lang === 'ar' ? 'خطط الخدمة: ' : 'Service Plans: '}
                    {deleteRefs.servicePlans.map((p) => p.name).join('، ')}
                  </div>
                )}
                {deleteRefs.playlists.length > 0 && (
                  <div>
                    {lang === 'ar' ? 'قوائم التشغيل: ' : 'Playlists: '}
                    {deleteRefs.playlists.map((p) => p.name).join('، ')}
                  </div>
                )}
                {deleteRefs.activeQueueCount > 0 && (
                  <div>
                    {lang === 'ar'
                      ? `موجود في قائمة الخدمة الحالية (${deleteRefs.activeQueueCount})`
                      : `In Active Service Queue (${deleteRefs.activeQueueCount} cue)`}
                  </div>
                )}
              </div>
            )}
            {deleteTarget.mode === 'single' && deleteTarget.item.storage_status === 'external_embed' && (
              <p className="text-[11px] text-[var(--accent-ink)] bg-[var(--accent-tint)] border border-[var(--accent-primary)]/30 rounded-lg px-3 py-2">
                {lang === 'ar'
                  ? 'سيتم إزالة هذا العنصر من مكتبة Churchly فقط؛ المحتوى الأصلي على المنصة الخارجية لن يتأثر.'
                  : 'Removes from Churchly Library only; original external content is unaffected.'}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="studio-btn-secondary px-3.5 py-2 text-xs rounded-lg font-medium"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                data-testid="media-delete-confirm-btn"
                onClick={confirmDelete}
                className="px-4 py-2 text-xs font-semibold bg-[var(--semantic-danger)] hover:opacity-90 text-white rounded-lg transition-opacity"
              >
                {lang === 'ar' ? 'حذف نهائياً' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        )}
      </AnimatedModal>
    </div>
  );
};
