import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Download,
  Edit3,
  Eye,
  FileText,
  Film,
  Folder,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  ListPlus,
  Maximize2,
  MonitorPlay,
  Music,
  Presentation,
  Search,
  Star,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  filterMediaItems,
  formatBytes,
  validateMediaUploadCandidate,
} from '../shared/mediaUtils';
import { PptxSlideRenderer } from './media/PptxSlideRenderer';
import { PdfCanvasPage, PdfViewerModal } from './media/PdfCanvasPage';
import { PowerPointViewer } from './media/PowerPointViewer';
import { ImageGalleryView } from './media/ImageGalleryView';
import { VideoPlayerView } from './media/VideoPlayerView';
import { AudioPlayerView, type ActiveAudioTrack, type HymnAudioExtended } from './media/AudioPlayerView';
import { ChurchPresentationModal } from './media/ChurchPresentationModal';
import type {
  MediaFolder,
  MediaItem,
  MediaPlaylist,
  MediaSearchFilters,
  MediaStorageStats,
  MediaType,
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
  const [hymnTracks, setHymnTracks] = useState<HymnAudioExtended[]>([]);
  const [stats, setStats] = useState<MediaStorageStats | null>(null);
  const [browserQuotaFree, setBrowserQuotaFree] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<MediaTab>(initialTab);
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);
  const [filters, setFilters] = useState<MediaSearchFilters>({
    q: '',
    mediaType: 'all',
    folderId: 'all',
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
  const [churchModeTarget, setChurchModeTarget] = useState<{ item: MediaItem; slideIdx: number } | null>(null);
  const [editingItem, setEditingItem] = useState<MediaItem | null>(null);
  const [editForm, setEditForm] = useState({ title: '', category: '', tags: '', description: '', folderId: '' });
  const [deleteTarget, setDeleteTarget] = useState<{ mode: 'single'; item: MediaItem } | { mode: 'bulk'; ids: number[] } | null>(null);

  // Folder creation & rename
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolder, setRenamingFolder] = useState<MediaFolder | null>(null);
  const [renameFolderText, setRenameFolderText] = useState('');

  const loadAll = async () => {
    try {
      const [mediaRes, folderRes, statsRes, playlistRes, hymnAudioRes] = await Promise.all([
        fetch('/api/media'),
        fetch('/api/media/folders'),
        fetch('/api/media/stats'),
        fetch('/api/media/playlists'),
        fetch('/api/media/hymn-audio'),
      ]);
      if (mediaRes.ok) {
        const d = await mediaRes.json();
        setItems(Array.isArray(d) ? d : d.items || []);
      }
      if (folderRes.ok) setFolders(await folderRes.json());
      if (statsRes.ok) setStats(await statsRes.json());
      if (playlistRes.ok) setPlaylists(await playlistRes.json());
      if (hymnAudioRes.ok) setHymnTracks(await hymnAudioRes.json());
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
  }, []);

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
          : 'image',
      title: item.title,
      subtitle: item.category,
      mediaId: item.id,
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
    if (item.media_type === 'presentation') {
      setOpenPptx(item);
    } else if (item.media_type === 'pdf') {
      setOpenPdf(item);
    } else if (item.media_type === 'image') {
      setActiveTab('image');
    } else if (item.media_type === 'video') {
      setActiveTab('video');
    } else {
      setActiveTab('audio');
    }
  };

  const categoryIcon = (type: MediaType) => {
    if (type === 'presentation') return <Presentation className="w-4 h-4 text-[#D6B56D]" />;
    if (type === 'pdf') return <FileText className="w-4 h-4 text-[#E36B70]" />;
    if (type === 'image') return <ImageIcon className="w-4 h-4 text-sky-400" />;
    if (type === 'video') return <Film className="w-4 h-4 text-emerald-400" />;
    return <Music className="w-4 h-4 text-amber-300" />;
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">
            {lang === 'ar' ? 'مركز الوسائط والعروض الكنسية' : 'Church Media Center'}
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            {lang === 'ar'
              ? 'إدارة وتشغيل وعرض ملفات الباوربوينت والصور والفيديوهات والصوتيات محلياً بالكامل.'
              : 'Upload, organize, play, and project PowerPoint decks, images, videos, and audio files locally.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {items.length > 0 && (
            <button
              type="button"
              onClick={() => setChurchModeTarget({ item: recentlyOpened[0] || items[0], slideIdx: 0 })}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-[#141F3D] border border-white/15 hover:border-[#D6B56D] text-slate-100 rounded-lg whitespace-nowrap"
            >
              <Maximize2 className="w-4 h-4 text-[#D6B56D]" />
              <span>{lang === 'ar' ? 'وضع عرض الكنيسة' : 'Church Presentation Mode'}</span>
            </button>
          )}

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pptx,.ppt,.pdf,application/pdf,.jpg,.jpeg,.png,.webp,.gif,.svg,.mp4,.webm,.mov,.mp3,.wav,.m4a,.aac,.ogg,.flac,.opus"
            onChange={(e) => {
              if (e.target.files) uploadFiles(e.target.files);
              e.target.value = '';
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded-lg hover:bg-amber-400 whitespace-nowrap"
          >
            <UploadCloud className="w-4 h-4" />
            <span>{lang === 'ar' ? 'رفع ملفات وسائط' : 'Upload Media'}</span>
          </button>
        </div>
      </div>

      {/* Dashboard Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-400">{lang === 'ar' ? 'إجمالي الملفات المرفوعة' : 'Total Uploaded Files'}</div>
          <div className="text-2xl font-bold font-mono-tabular text-slate-100">
            {stats?.totalFiles ?? items.length}
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            {lang === 'ar'
              ? `مفتوحة حديثاً: ${recentlyOpened.length} · ملفات الترانيم الصوتية: ${hymnTracks.length}`
              : `Recent opened: ${recentlyOpened.length} · Hymn audio: ${hymnTracks.length}`}
          </div>
        </div>

        <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-400 flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-[#D6B56D]" />
            <span>{lang === 'ar' ? 'مساحة التخزين المستخدمة' : 'Storage Usage'}</span>
          </div>
          <div className="text-2xl font-bold font-mono-tabular text-slate-100">
            {formatBytes(stats?.totalBytes || 0)}
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            {lang === 'ar' ? 'المتاح على القرص: ' : 'Disk available: '}
            {stats?.diskFreeBytes
              ? formatBytes(stats.diskFreeBytes)
              : browserQuotaFree
              ? formatBytes(browserQuotaFree)
              : '—'}
          </div>
        </div>

        <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-400">{lang === 'ar' ? 'تصنيفات الوسائط' : 'Media Categories'}</div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1 text-xs text-slate-200 tabular-nums">
            <span>{lang === 'ar' ? 'عروض:' : 'PPTX:'} {stats?.byType.presentation?.count || 0}</span>
            <span>{lang === 'ar' ? 'مستندات PDF:' : 'PDF:'} {stats?.byType.pdf?.count || 0}</span>
            <span>{lang === 'ar' ? 'صور:' : 'Images:'} {stats?.byType.image?.count || 0}</span>
            <span>{lang === 'ar' ? 'فيديو:' : 'Videos:'} {stats?.byType.video?.count || 0}</span>
            <span>{lang === 'ar' ? 'صوتيات:' : 'Audio:'} {stats?.byType.audio?.count || 0}</span>
          </div>
        </div>

        <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-400 flex items-center gap-1.5">
            <Star className="w-3.5 h-3.5 text-[#D6B56D]" />
            <span>{lang === 'ar' ? 'المفضلة وقوائم التشغيل' : 'Favorites & Playlists'}</span>
          </div>
          <div className="text-2xl font-bold font-mono-tabular text-slate-100">
            {stats?.favoritesCount ?? favoriteItems.length}
          </div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            {playlists.length} {lang === 'ar' ? 'قائمة تشغيل' : 'playlists'} · {folders.length}{' '}
            {lang === 'ar' ? 'مجلدات' : 'folders'}
          </div>
        </div>
      </div>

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
        className={`border-2 border-dashed rounded-xl p-5 transition-colors flex flex-wrap items-center justify-between gap-4 ${
          dragActive ? 'border-[#D6B56D] bg-[#D6B56D]/10' : 'border-white/15 bg-[#141F3D]/60'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <UploadCloud className="w-8 h-8 text-[#D6B56D] shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-100">
              {lang === 'ar'
                ? 'اسحب الملفات وأفلتها هنا للرفع المتعدد الفوري'
                : 'Drag and drop multiple files here to upload directly'}
            </div>
            <div className="text-xs text-slate-400 mt-0.5">
              {lang === 'ar'
                ? 'PPTX · PPT · PDF · JPG · PNG · WEBP · GIF · SVG · MP4 · WEBM · MOV · MP3 · WAV · M4A · OGG · FLAC'
                : 'Supports PPTX, PPT, PDF, JPG, PNG, WEBP, GIF, SVG, MP4, WEBM, MOV, MP3, WAV, M4A, AAC, OGG, FLAC (up to 500MB/file)'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="px-3.5 py-2 text-xs font-medium bg-[#101A38] border border-white/15 rounded-lg text-slate-200 hover:border-[#D6B56D]"
        >
          {lang === 'ar' ? 'اختيار عدة ملفات' : 'Browse Multiple Files'}
        </button>

        {uploading && (
          <div className="w-full space-y-1.5 pt-2">
            <div className="flex justify-between text-xs text-[#D6B56D] font-mono-tabular">
              <span>{lang === 'ar' ? 'جاري الرفع والمعالجة...' : 'Uploading & analyzing metadata...'}</span>
              <span>{uploadPct}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-[#101A38] overflow-hidden">
              <div className="h-full bg-[#D6B56D] transition-all" style={{ width: `${uploadPct}%` }} />
            </div>
          </div>
        )}
      </div>

      {uploadBanner && (
        <div
          role="status"
          className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            uploadBanner.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : 'bg-red-500/10 border-red-500/30 text-red-200'
          }`}
        >
          <span>{uploadBanner.text}</span>
          <button type="button" onClick={() => setUploadBanner(null)} aria-label="Dismiss notification">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Category Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[rgba(214,181,109,0.18)] pb-3">
        {(
          [
            { id: 'overview', label: lang === 'ar' ? 'الكل والنظرة العامة' : 'All & Overview', count: items.length },
            {
              id: 'presentation',
              label: lang === 'ar' ? 'العروض التقديمية' : 'Presentations',
              count: stats?.byType.presentation?.count || 0,
            },
            {
              id: 'pdf',
              label: lang === 'ar' ? 'مستندات PDF' : 'PDF Documents',
              count: stats?.byType.pdf?.count || 0,
            },
            { id: 'image', label: lang === 'ar' ? 'معرض الصور' : 'Images', count: stats?.byType.image?.count || 0 },
            { id: 'video', label: lang === 'ar' ? 'مشغل الفيديو' : 'Videos', count: stats?.byType.video?.count || 0 },
            { id: 'audio', label: lang === 'ar' ? 'مشغل الصوتيات' : 'Audio', count: stats?.byType.audio?.count || 0 },
          ] as Array<{ id: MediaTab; label: string; count: number }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-[#D6B56D] text-slate-950 font-semibold'
                : 'bg-[#141F3D] border border-[rgba(214,181,109,0.18)] text-slate-300 hover:text-white'
            }`}
          >
            <span>{tab.label}</span>
            <span className="font-mono-tabular opacity-80">({tab.count})</span>
          </button>
        ))}
      </div>

      {/* Unified Smart Search, Filters & Folders */}
      <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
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
              className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg ps-9 pe-3 py-2 text-xs text-slate-100 focus:border-[#D6B56D] focus:outline-none"
            />
          </div>

          {activeTab === 'overview' && (
            <select
              value={filters.mediaType}
              onChange={(e) => setFilters((f) => ({ ...f, mediaType: e.target.value as MediaType | 'all' }))}
              aria-label="Filter by media type"
              className="md:col-span-2 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-xs text-slate-200"
            >
              <option value="all">{lang === 'ar' ? 'كل الأنواع' : 'All Types'}</option>
              <option value="presentation">{lang === 'ar' ? 'عروض PPTX/PPT' : 'Presentations'}</option>
              <option value="pdf">{lang === 'ar' ? 'مستندات PDF' : 'PDF Documents'}</option>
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
            className="md:col-span-2 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-xs text-slate-200"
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
            className="md:col-span-2 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-xs text-slate-200"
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
            className="md:col-span-2 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-xs text-slate-200"
          >
            <option value="newest">{lang === 'ar' ? 'الأحدث رفعاً' : 'Newest First'}</option>
            <option value="oldest">{lang === 'ar' ? 'الأقدم رفعاً' : 'Oldest First'}</option>
            <option value="recent_opened">{lang === 'ar' ? 'المفتوحة حديثاً' : 'Recently Opened'}</option>
            <option value="name">{lang === 'ar' ? 'الاسم (أ-ي)' : 'Name (A-Z)'}</option>
            <option value="size">{lang === 'ar' ? 'الحجم (الأكبر)' : 'Largest Size'}</option>
          </select>
        </div>

        {/* Folder Strip + Favorites/Recent Toggles */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[rgba(214,181,109,0.18)]">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFilters((f) => ({ ...f, folderId: 'all' }))}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border ${
                filters.folderId === 'all'
                  ? 'bg-[#D6B56D]/15 border-[#D6B56D] text-[#D6B56D]'
                  : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] text-slate-300'
              }`}
            >
              <Folder className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'كل المجلدات' : 'All Folders'}</span>
            </button>
            <button
              type="button"
              onClick={() => setFilters((f) => ({ ...f, folderId: 'unfiled' }))}
              className={`px-2.5 py-1.5 rounded-lg text-xs border ${
                filters.folderId === 'unfiled'
                  ? 'bg-[#D6B56D]/15 border-[#D6B56D] text-[#D6B56D]'
                  : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] text-slate-300'
              }`}
            >
              {lang === 'ar' ? 'بدون مجلد' : 'Unfiled'}
            </button>

            {folders.map((fl) => (
              <div
                key={fl.id}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border ${
                  filters.folderId === fl.id
                    ? 'bg-[#D6B56D]/15 border-[#D6B56D] text-[#D6B56D]'
                    : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] text-slate-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setFilters((f) => ({ ...f, folderId: fl.id }))}
                  className="hover:text-white"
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
                  className="text-slate-400 hover:text-white"
                >
                  <Edit3 className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteFolder(fl.id)}
                  aria-label={`Delete folder ${fl.name}`}
                  className="text-slate-400 hover:text-red-400"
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
                className="w-32 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-2.5 py-1 text-xs text-slate-100"
              />
              <button
                type="submit"
                aria-label="Create folder"
                className="p-1.5 bg-[#101A38] border border-[rgba(214,181,109,0.18)] hover:border-[#D6B56D] rounded-lg text-[#D6B56D]"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFilters((f) => ({ ...f, favoriteOnly: !f.favoriteOnly }))}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border ${
                filters.favoriteOnly
                  ? 'bg-[#D6B56D] text-slate-950 border-[#D6B56D] font-semibold'
                  : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] text-slate-300'
              }`}
            >
              <Star className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'المفضلة' : 'Favorites'}</span>
            </button>
            <button
              type="button"
              onClick={() => setFilters((f) => ({ ...f, recentOnly: !f.recentOnly }))}
              className={`px-2.5 py-1.5 rounded-lg text-xs border ${
                filters.recentOnly
                  ? 'bg-[#D6B56D] text-slate-950 border-[#D6B56D] font-semibold'
                  : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] text-slate-300'
              }`}
            >
              {lang === 'ar' ? 'مفتوحة حديثاً' : 'Recent'}
            </button>
          </div>
        </div>
      </div>

      {/* Bulk Multi-Select Actions Bar */}
      {selectedIds.size > 0 && (
        <div className="bg-[#1C2B50] border border-[#D6B56D]/50 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-semibold text-[#D6B56D] inline-flex items-center gap-2 tabular-nums">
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
              className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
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
              className="px-3 py-1.5 text-xs font-medium bg-[#101A38] border border-white/15 rounded-lg text-slate-100 hover:border-[#D6B56D]"
            >
              {lang === 'ar' ? 'نقل المحدد' : 'Move Selected'}
            </button>
            <button
              type="button"
              onClick={() => setDeleteTarget({ mode: 'bulk', ids: Array.from(selectedIds) })}
              className="px-3 py-1.5 text-xs font-medium bg-red-500/15 border border-red-500/30 rounded-lg text-red-200 hover:bg-red-500/25"
            >
              {lang === 'ar' ? 'حذف المحدد' : 'Delete Selected'}
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="px-3 py-1.5 text-xs text-slate-400 hover:text-white"
            >
              {lang === 'ar' ? 'إلغاء التحديد' : 'Clear'}
            </button>
          </div>
        </div>
      )}

      {/* Active Tab Content */}
      {loading ? (
        <div className="py-12 text-center text-sm text-slate-400">
          {lang === 'ar' ? 'جاري تحميل مركز الوسائط...' : 'Loading Media Center...'}
        </div>
      ) : activeTab === 'overview' ? (
        <div className="space-y-6">
          {/* Dashboard Quick Strips (Recently Uploaded, Recently Opened, Favorites) */}
          {!filters.q && items.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-semibold text-slate-200">
                  {lang === 'ar' ? 'المرفوعة حديثاً' : 'Recently Uploaded'}
                </div>
                {recentlyUploaded.map((item) => (
                  <button
                    key={`ru-${item.id}`}
                    type="button"
                    onClick={() => openMediaItem(item)}
                    className="w-full flex items-center gap-2.5 p-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] hover:border-[#D6B56D]/50 text-start text-xs"
                  >
                    {categoryIcon(item.media_type)}
                    <span className="truncate flex-1 text-slate-200">{item.title}</span>
                    <span className="text-[10px] text-slate-500 font-mono-tabular">
                      {formatBytes(item.file_size)}
                    </span>
                  </button>
                ))}
              </div>

              <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-semibold text-slate-200">
                  {lang === 'ar' ? 'المفتوحة حديثاً' : 'Recently Opened'}
                </div>
                {recentlyOpened.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">
                    {lang === 'ar' ? 'لم تفتح ملفات بعد.' : 'No recently opened files yet.'}
                  </p>
                ) : (
                  recentlyOpened.map((item) => (
                    <button
                      key={`ro-${item.id}`}
                      type="button"
                      onClick={() => openMediaItem(item)}
                      className="w-full flex items-center gap-2.5 p-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] hover:border-[#D6B56D]/50 text-start text-xs"
                    >
                      {categoryIcon(item.media_type)}
                      <span className="truncate flex-1 text-slate-200">{item.title}</span>
                    </button>
                  ))
                )}
              </div>

              <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-semibold text-slate-200">
                  {lang === 'ar' ? 'الوسائط المفضلة' : 'Favorites'}
                </div>
                {favoriteItems.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">
                    {lang === 'ar' ? 'اضغط على النجمة لتمييز الملفات المهمة.' : 'Star any media file for quick worship access.'}
                  </p>
                ) : (
                  favoriteItems.map((item) => (
                    <button
                      key={`fav-${item.id}`}
                      type="button"
                      onClick={() => openMediaItem(item)}
                      className="w-full flex items-center gap-2.5 p-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] hover:border-[#D6B56D]/50 text-start text-xs"
                    >
                      {categoryIcon(item.media_type)}
                      <span className="truncate flex-1 text-slate-200">{item.title}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Unified Library Grid */}
          {filteredItems.length === 0 ? (
            <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-10 text-center text-sm text-slate-400">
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
                    className={`bg-[#141F3D] border rounded-xl overflow-hidden flex flex-col ${
                      checked ? 'border-[#D6B56D]' : 'border-[rgba(214,181,109,0.18)] hover:border-white/25'
                    }`}
                  >
                    {/* Preview Stage */}
                    <div className="relative aspect-video bg-[#101A38] flex items-center justify-center overflow-hidden">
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
                        ) : item.thumbnail_url || item.cover_url ? (
                          <img
                            src={item.thumbnail_url || item.cover_url || ''}
                            alt={item.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="flex flex-col items-center gap-2 text-slate-400">
                            {categoryIcon(item.media_type)}
                            <span className="text-[11px] font-mono-tabular uppercase">
                              {item.file_ext.replace('.', '')}
                            </span>
                          </div>
                        )}
                      </button>

                      <label className="absolute top-2.5 start-2.5 bg-black/75 rounded p-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelect(item.id)}
                          aria-label={`Select ${item.title}`}
                          className="w-4 h-4 accent-[#D6B56D] block"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => handleToggleFavorite(item)}
                        aria-label={`Favorite ${item.title}`}
                        className={`absolute top-2.5 end-2.5 p-1.5 rounded-lg bg-black/75 ${
                          item.is_favorite ? 'text-[#D6B56D]' : 'text-slate-300'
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
                          <h3 className="text-sm font-semibold text-slate-100 truncate">{item.title}</h3>
                        </div>
                        <div className="text-[11px] text-slate-400 tabular-nums truncate">
                          {item.category}
                          {item.folder_name ? ` · ${item.folder_name}` : ''} · {formatBytes(item.file_size)}
                          {item.media_type === 'presentation' && item.pptx_deck
                            ? ` · ${item.pptx_deck.slideCount} ${lang === 'ar' ? 'شريحة' : 'slides'}`
                            : item.media_type === 'pdf' && item.slide_count > 0
                            ? ` · ${item.slide_count} ${lang === 'ar' ? 'صفحة' : 'pages'}`
                            : ''}
                        </div>
                        {item.tags.length > 0 && (
                          <div className="text-[11px] text-slate-500 truncate">{item.tags.join(' · ')}</div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[rgba(214,181,109,0.18)]">
                        <button
                          type="button"
                          onClick={() => openMediaItem(item)}
                          className="px-2.5 py-1.5 text-xs font-medium bg-[#101A38] border border-[rgba(214,181,109,0.18)] hover:border-white/25 text-slate-200 rounded-lg"
                        >
                          {lang === 'ar' ? 'فتح' : 'Open'}
                        </button>

                        {(item.media_type === 'presentation' ||
                          item.media_type === 'pdf' ||
                          item.media_type === 'image' ||
                          item.media_type === 'video' ||
                          item.media_type === 'audio') && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleProjectMedia(item, 0)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded-lg hover:bg-amber-400 whitespace-nowrap shrink-0"
                            >
                              <MonitorPlay className="w-3.5 h-3.5" />
                              <span>{lang === 'ar' ? 'عرض' : 'Project'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handlePreviewMedia(item, 0)}
                              title={lang === 'ar' ? 'معاينة' : 'Preview'}
                              aria-label={`Preview ${item.title}`}
                              className="p-1.5 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg text-sky-300 hover:border-sky-400/50"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>

                            {onAddPlaylistCue && (
                              <button
                                type="button"
                                onClick={() => handleQueueMediaCue(item)}
                                title={lang === 'ar' ? 'إضافة لقائمة الاجتماع' : 'Add to Playlist'}
                                aria-label={`Queue ${item.title}`}
                                className="p-1.5 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg text-[#D6B56D] hover:border-[#D6B56D]/50"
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
                          className="p-1.5 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg text-[#D6B56D] hover:border-[#D6B56D]"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          aria-label={`Edit ${item.title}`}
                          className="p-1.5 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg text-slate-300 hover:text-white"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>

                        <a
                          href={item.download_url}
                          aria-label={`Download ${item.title}`}
                          className="p-1.5 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg text-slate-300 hover:text-white"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>

                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ mode: 'single', item })}
                          aria-label={`Delete ${item.title}`}
                          className="p-1.5 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg text-slate-400 hover:text-red-400 ms-auto"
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
          <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-200">
              {lang === 'ar' ? 'لا توجد عروض تقديمية مطابقة حالياً.' : 'No presentations uploaded or matching filters.'}
            </p>
            <p className="text-xs text-slate-400">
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
                  className={`bg-[#141F3D] border rounded-xl overflow-hidden flex flex-col ${
                    checked ? 'border-[#D6B56D]' : 'border-[rgba(214,181,109,0.18)] hover:border-white/25'
                  }`}
                >
                  <div className="relative aspect-video bg-[#101A38] overflow-hidden">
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
                          <Presentation className="w-10 h-10 text-[#D6B56D]" />
                        </div>
                      )}
                    </button>
                    <label className="absolute top-2.5 start-2.5 bg-black/75 rounded p-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(deckItem.id)}
                        aria-label={`Select ${deckItem.title}`}
                        className="w-4 h-4 accent-[#D6B56D] block"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => handleToggleFavorite(deckItem)}
                      aria-label={`Favorite ${deckItem.title}`}
                      className={`absolute top-2.5 end-2.5 p-1.5 rounded-lg bg-black/75 ${
                        deckItem.is_favorite ? 'text-[#D6B56D]' : 'text-slate-300'
                      }`}
                    >
                      <Star className="w-4 h-4" fill={deckItem.is_favorite ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                  <div className="p-4 space-y-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-100 truncate">{deckItem.title}</h3>
                      <p className="text-xs text-slate-400 tabular-nums mt-0.5">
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
                        className="flex-1 px-3 py-1.5 text-xs font-medium bg-[#101A38] border border-white/15 rounded-lg text-slate-100 hover:border-white/30 whitespace-nowrap"
                      >
                        {lang === 'ar' ? 'فتح العرض' : 'Open Viewer'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePreviewMedia(deckItem, 0)}
                        title={lang === 'ar' ? 'معاينة' : 'Preview'}
                        aria-label={`Preview ${deckItem.title}`}
                        className="p-1.5 bg-[#101A38] border border-white/15 rounded-lg text-sky-300 hover:border-sky-400/50"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      {onAddPlaylistCue && (
                        <button
                          type="button"
                          onClick={() => handleQueueMediaCue(deckItem)}
                          title={lang === 'ar' ? 'إضافة لقائمة الاجتماع' : 'Add to Playlist'}
                          aria-label={`Queue ${deckItem.title}`}
                          className="p-1.5 bg-[#101A38] border border-white/15 rounded-lg text-[#D6B56D] hover:border-[#D6B56D]/50"
                        >
                          <ListPlus className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleProjectMedia(deckItem, 0)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded-lg hover:bg-amber-400 whitespace-nowrap"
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
          <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-200">
              {lang === 'ar' ? 'لا توجد مستندات PDF مرفوعة أو مطابقة حالياً.' : 'No PDF documents uploaded or matching filters.'}
            </p>
            <p className="text-xs text-slate-400">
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
                  className={`bg-[#141F3D] border rounded-xl overflow-hidden flex flex-col ${
                    checked ? 'border-[#D6B56D]' : 'border-[rgba(214,181,109,0.18)] hover:border-white/25'
                  }`}
                >
                  <div className="relative aspect-video bg-[#090D18] overflow-hidden">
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
                    <label className="absolute top-2.5 start-2.5 bg-black/75 rounded p-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(pdfItem.id)}
                        aria-label={`Select ${pdfItem.title}`}
                        className="w-4 h-4 accent-[#D6B56D] block"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => handleToggleFavorite(pdfItem)}
                      aria-label={`Favorite ${pdfItem.title}`}
                      className={`absolute top-2.5 end-2.5 p-1.5 rounded-lg bg-black/75 ${
                        pdfItem.is_favorite ? 'text-[#D6B56D]' : 'text-slate-300'
                      }`}
                    >
                      <Star className="w-4 h-4" fill={pdfItem.is_favorite ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                  <div className="p-4 space-y-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-100 truncate">{pdfItem.title}</h3>
                      <p className="text-xs text-slate-400 tabular-nums mt-0.5">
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
                        className="flex-1 px-3 py-1.5 text-xs font-medium bg-[#101A38] border border-white/15 rounded-lg text-slate-100 hover:border-white/30 whitespace-nowrap"
                      >
                        {lang === 'ar' ? 'فتح PDF' : 'Open PDF'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePreviewMedia(pdfItem, 0)}
                        title={lang === 'ar' ? 'معاينة' : 'Preview'}
                        aria-label={`Preview ${pdfItem.title}`}
                        className="p-1.5 bg-[#101A38] border border-white/15 rounded-lg text-sky-300 hover:border-sky-400/50"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      {onAddPlaylistCue && (
                        <button
                          type="button"
                          onClick={() => handleQueueMediaCue(pdfItem)}
                          title={lang === 'ar' ? 'إضافة لقائمة الاجتماع' : 'Add to Playlist'}
                          aria-label={`Queue ${pdfItem.title}`}
                          className="p-1.5 bg-[#101A38] border border-white/15 rounded-lg text-[#D6B56D] hover:border-[#D6B56D]/50"
                        >
                          <ListPlus className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleProjectMedia(pdfItem, 0)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded-lg hover:bg-amber-400 whitespace-nowrap"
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
          hymnTracks={hymnTracks}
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

      {/* PowerPoint Viewer Modal */}
      {openPptx && (
        <PowerPointViewer
          item={openPptx}
          lang={lang}
          onClose={() => setOpenPptx(null)}
          onProjectToScreen={(deck, idx) => handleProjectMedia(deck, idx)}
          onOpenChurchMode={(deck, idx) => {
            setOpenPptx(null);
            setChurchModeTarget({ item: deck, slideIdx: idx });
          }}
        />
      )}

      {/* PDF Viewer Modal */}
      {openPdf && (
        <PdfViewerModal
          item={openPdf}
          lang={lang}
          onClose={() => setOpenPdf(null)}
          onProjectToScreen={(pdfItem, pageIdx) => handleProjectMedia(pdfItem, pageIdx)}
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
      {editingItem && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog">
          <form
            onSubmit={handleSaveMetadata}
            className="w-full max-w-md bg-[#141F3D] border border-white/15 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-100">
                {lang === 'ar' ? 'تعديل بيانات الملف' : 'Edit Media Metadata'}
              </h3>
              <button type="button" onClick={() => setEditingItem(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="text-slate-400">{lang === 'ar' ? 'العنوان' : 'Title'}</span>
                <input
                  type="text"
                  required
                  value={editForm.title}
                  onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
                  className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-slate-100"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-slate-400">{lang === 'ar' ? 'التصنيف' : 'Category'}</span>
                  <input
                    type="text"
                    value={editForm.category}
                    onChange={(e) => setEditForm((f) => ({ ...f, category: e.target.value }))}
                    className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-slate-100"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-slate-400">{lang === 'ar' ? 'المجلد' : 'Folder'}</span>
                  <select
                    value={editForm.folderId}
                    onChange={(e) => setEditForm((f) => ({ ...f, folderId: e.target.value }))}
                    className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-slate-100"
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
                <span className="text-slate-400">
                  {lang === 'ar' ? 'الوسوم (مفصولة بفاصلة)' : 'Tags (comma separated)'}
                </span>
                <input
                  type="text"
                  value={editForm.tags}
                  onChange={(e) => setEditForm((f) => ({ ...f, tags: e.target.value }))}
                  className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-slate-100"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-slate-400">{lang === 'ar' ? 'الوصف' : 'Description'}</span>
                <textarea
                  rows={3}
                  value={editForm.description}
                  onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-slate-100"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="px-3.5 py-2 text-xs bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg text-slate-300"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded-lg"
              >
                {lang === 'ar' ? 'حفظ التعديلات' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rename Folder Modal */}
      {renamingFolder && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog">
          <form
            onSubmit={handleRenameFolderSubmit}
            className="w-full max-w-sm bg-[#141F3D] border border-white/15 rounded-xl p-5 space-y-4"
          >
            <h3 className="text-sm font-bold text-slate-100">
              {lang === 'ar' ? 'إعادة تسمية المجلد' : 'Rename Folder'}
            </h3>
            <input
              type="text"
              required
              value={renameFolderText}
              onChange={(e) => setRenameFolderText(e.target.value)}
              className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-xs text-slate-100"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenamingFolder(null)}
                className="px-3 py-1.5 text-xs bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg text-slate-300"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded-lg">
                {lang === 'ar' ? 'حفظ' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog">
          <div className="w-full max-w-sm bg-[#141F3D] border border-white/15 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-red-200">
              {lang === 'ar' ? 'تأكيد الحذف' : 'Confirm Deletion'}
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              {deleteTarget.mode === 'single'
                ? lang === 'ar'
                  ? `هل تريد حذف "${deleteTarget.item.title}" نهائياً من مركز الوسائط؟`
                  : `Permanently delete "${deleteTarget.item.title}" from Media Center?`
                : lang === 'ar'
                ? `هل تريد حذف ${deleteTarget.ids.length} ملفات محددة نهائياً؟`
                : `Permanently delete ${deleteTarget.ids.length} selected files?`}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 text-xs bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg text-slate-300"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                className="px-4 py-2 text-xs font-semibold bg-red-600 hover:bg-red-500 text-white rounded-lg"
              >
                {lang === 'ar' ? 'حذف نهائياً' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
