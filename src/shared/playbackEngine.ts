import { sanitizeExternalHttpUrlForBrowser } from './mediaUtils';
import type {
  MediaCompatibilityStatus,
  MediaItem,
  MediaPlaybackErrorCode,
  MediaPlaybackErrorInfo,
  MediaPlaybackPlan,
  MediaProviderId,
  PlaybackStrategy,
  PresentationSlide,
  UILanguage,
} from './types';

/**
 * Strict allowlist of approved external embed origins.
 * Never use wildcard '*' origin matching when handling postMessage events.
 */
export const ALLOWED_EMBED_ORIGINS = new Set<string>([
  'https://www.youtube-nocookie.com',
  'https://www.youtube.com',
  'https://youtube.com',
  'https://player.vimeo.com',
  'https://www.facebook.com',
  'https://docs.google.com',
  'https://drive.google.com',
]);

export const YOUTUBE_EMBED_ORIGINS = new Set<string>([
  'https://www.youtube-nocookie.com',
  'https://www.youtube.com',
  'https://youtube.com',
]);

export const VIMEO_EMBED_ORIGINS = new Set<string>(['https://player.vimeo.com']);

export const CSP_FRAME_SRC_ALLOWLIST = [
  "'self'",
  'https://www.youtube-nocookie.com',
  'https://www.youtube.com',
  'https://player.vimeo.com',
  'https://www.facebook.com',
  'https://docs.google.com',
  'https://drive.google.com',
  'blob:',
  'data:',
];

export const OFFICIAL_EMBED_ALLOW_ATTR =
  'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen';

export function isTrustedEmbedOrigin(origin: string | null | undefined, provider?: MediaProviderId): boolean {
  if (!origin || typeof origin !== 'string') return false;
  const trimmed = origin.trim();
  if (trimmed === '*' || trimmed === 'null') return false;
  try {
    const parsed = new URL(trimmed);
    const normalized = parsed.origin;
    if (provider === 'youtube') return YOUTUBE_EMBED_ORIGINS.has(normalized);
    if (provider === 'vimeo') return VIMEO_EMBED_ORIGINS.has(normalized);
    return ALLOWED_EMBED_ORIGINS.has(normalized);
  } catch {
    return false;
  }
}

export function isTrustedEmbedUrl(rawUrl: string | null | undefined): boolean {
  const safe = sanitizeExternalHttpUrlForBrowser(rawUrl);
  if (!safe) return false;
  try {
    const parsed = new URL(safe);
    return ALLOWED_EMBED_ORIGINS.has(parsed.origin);
  } catch {
    return false;
  }
}

export type YouTubeUrlKind = 'video' | 'shorts' | 'live' | 'embed' | 'playlist' | 'channel' | 'invalid';

export interface ParsedYouTubeUrl {
  valid: boolean;
  kind: YouTubeUrlKind;
  videoId: string | null;
  playlistId: string | null;
  startSeconds?: number;
  normalizedUrl: string | null;
  contentId: string | null;
  errorReasonEn?: string;
  errorReasonAr?: string;
}

const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const YOUTUBE_PLAYLIST_ID_RE = /^(?:PL|UU|LL|FL|OLAK5uy_|RD|RDMM|RDCLAK5uy_)[a-zA-Z0-9_-]{10,64}$/;

function parseYouTubeStartTime(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    const sec = Number(trimmed);
    return Number.isFinite(sec) && sec > 0 ? sec : undefined;
  }
  const m = trimmed.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i);
  if (!m) return undefined;
  const total = Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
  return total > 0 ? total : undefined;
}

/**
 * Parses YouTube watch, youtu.be, shorts, live, embed, and playlist URLs.
 * Explicitly identifies and rejects channel URLs and malformed IDs.
 */
export function parseYouTubeUrl(input: string | URL): ParsedYouTubeUrl {
  let url: URL;
  try {
    url = input instanceof URL ? input : new URL(String(input || '').trim());
  } catch {
    return {
      valid: false,
      kind: 'invalid',
      videoId: null,
      playlistId: null,
      normalizedUrl: null,
      contentId: null,
      errorReasonEn: 'Malformed YouTube URL.',
      errorReasonAr: 'رابط YouTube غير صحيح.',
    };
  }

  const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '').replace(/^music\./, '');
  if (host !== 'youtu.be' && host !== 'youtube.com' && host !== 'youtube-nocookie.com') {
    return {
      valid: false,
      kind: 'invalid',
      videoId: null,
      playlistId: null,
      normalizedUrl: null,
      contentId: null,
      errorReasonEn: 'URL is not a YouTube domain.',
      errorReasonAr: 'الرابط لا ينتمي إلى نطاق YouTube.',
    };
  }

  const parts = url.pathname.split('/').filter(Boolean);
  const startSeconds = parseYouTubeStartTime(url.searchParams.get('t') || url.searchParams.get('start'));
  const rawList = url.searchParams.get('list')?.trim() || '';
  const validList = rawList && YOUTUBE_PLAYLIST_ID_RE.test(rawList) ? rawList : null;

  // Reject channel URLs explicitly with helpful message
  if (
    host === 'youtube.com' &&
    parts.length > 0 &&
    (parts[0].startsWith('@') || parts[0] === 'channel' || parts[0] === 'c' || parts[0] === 'user')
  ) {
    return {
      valid: false,
      kind: 'channel',
      videoId: null,
      playlistId: null,
      normalizedUrl: null,
      contentId: null,
      errorReasonEn:
        'YouTube channel pages cannot be embedded as playable media. Paste a specific video, live stream, short, or playlist URL instead.',
      errorReasonAr:
        'لا يمكن تضمين صفحات قنوات YouTube كوسائط قابلة للتشغيل. يرجى لصق رابط فيديو محدد أو بث مباشر أو قائمة تشغيل.',
    };
  }

  // youtu.be/<id>
  if (host === 'youtu.be') {
    const id = parts[0] || '';
    if (YOUTUBE_VIDEO_ID_RE.test(id)) {
      const normalizedUrl = validList
        ? `https://www.youtube.com/watch?v=${id}&list=${encodeURIComponent(validList)}`
        : `https://www.youtube.com/watch?v=${id}`;
      return {
        valid: true,
        kind: 'video',
        videoId: id,
        playlistId: validList,
        startSeconds,
        normalizedUrl,
        contentId: id,
      };
    }
    return {
      valid: false,
      kind: 'invalid',
      videoId: null,
      playlistId: null,
      normalizedUrl: null,
      contentId: null,
      errorReasonEn: 'Could not find a valid 11-character YouTube video ID in this youtu.be link.',
      errorReasonAr: 'تعذر العثور على معرّف فيديو YouTube صالح في رابط youtu.be.',
    };
  }

  // /playlist?list=...
  if (parts[0] === 'playlist') {
    if (validList) {
      return {
        valid: true,
        kind: 'playlist',
        videoId: null,
        playlistId: validList,
        normalizedUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(validList)}`,
        contentId: validList,
      };
    }
    return {
      valid: false,
      kind: 'invalid',
      videoId: null,
      playlistId: null,
      normalizedUrl: null,
      contentId: null,
      errorReasonEn: 'Invalid or unsupported YouTube playlist ID.',
      errorReasonAr: 'معرّف قائمة تشغيل YouTube غير صالح.',
    };
  }

  // /embed/videoseries?list=...
  if (parts[0] === 'embed' && parts[1] === 'videoseries') {
    if (validList) {
      return {
        valid: true,
        kind: 'playlist',
        videoId: null,
        playlistId: validList,
        normalizedUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(validList)}`,
        contentId: validList,
      };
    }
  }

  // /watch?v=...
  const v = url.searchParams.get('v')?.trim() || '';
  if (v) {
    if (YOUTUBE_VIDEO_ID_RE.test(v)) {
      const normalizedUrl = validList
        ? `https://www.youtube.com/watch?v=${v}&list=${encodeURIComponent(validList)}`
        : `https://www.youtube.com/watch?v=${v}`;
      return {
        valid: true,
        kind: 'video',
        videoId: v,
        playlistId: validList,
        startSeconds,
        normalizedUrl,
        contentId: v,
      };
    }
    return {
      valid: false,
      kind: 'invalid',
      videoId: null,
      playlistId: null,
      normalizedUrl: null,
      contentId: null,
      errorReasonEn: 'The YouTube video ID in ?v= must be exactly 11 valid characters.',
      errorReasonAr: 'يجب أن يتكون معرّف فيديو YouTube من 11 حرفاً صالحاً.',
    };
  }

  // /embed/<id>, /shorts/<id>, /live/<id>
  if ((parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') && parts[1]) {
    const id = parts[1];
    if (YOUTUBE_VIDEO_ID_RE.test(id)) {
      const kind: YouTubeUrlKind =
        parts[0] === 'shorts' ? 'shorts' : parts[0] === 'live' ? 'live' : 'embed';
      const normalizedUrl = validList
        ? `https://www.youtube.com/watch?v=${id}&list=${encodeURIComponent(validList)}`
        : `https://www.youtube.com/watch?v=${id}`;
      return {
        valid: true,
        kind,
        videoId: id,
        playlistId: validList,
        startSeconds,
        normalizedUrl,
        contentId: id,
      };
    }
    return {
      valid: false,
      kind: 'invalid',
      videoId: null,
      playlistId: null,
      normalizedUrl: null,
      contentId: null,
      errorReasonEn: `Invalid YouTube ${parts[0]} video ID.`,
      errorReasonAr: `معرّف فيديو YouTube غير صالح.`,
    };
  }

  return {
    valid: false,
    kind: 'invalid',
    videoId: null,
    playlistId: null,
    normalizedUrl: null,
    contentId: null,
    errorReasonEn: 'Could not find a valid YouTube video or playlist ID in this URL.',
    errorReasonAr: 'تعذر العثور على معرّف فيديو أو قائمة تشغيل YouTube صالح في هذا الرابط.',
  };
}

export interface YouTubeEmbedOptions {
  playlistId?: string | null;
  origin?: string | null;
  autoplay?: boolean;
  muted?: boolean;
  controls?: boolean;
  startSeconds?: number;
  enableJsApi?: boolean;
}

/**
 * Builds an official privacy-enhanced YouTube embed URL with deduplicated parameters.
 */
export function buildOfficialYouTubeEmbedUrl(
  videoId: string | null,
  options: YouTubeEmbedOptions = {}
): string | null {
  const cleanVideoId = videoId && YOUTUBE_VIDEO_ID_RE.test(videoId) ? videoId : null;
  const cleanPlaylistId =
    options.playlistId && YOUTUBE_PLAYLIST_ID_RE.test(options.playlistId)
      ? options.playlistId
      : null;

  if (!cleanVideoId && !cleanPlaylistId) return null;

  const base = cleanVideoId
    ? `https://www.youtube-nocookie.com/embed/${cleanVideoId}`
    : `https://www.youtube-nocookie.com/embed/videoseries`;

  const params = new URLSearchParams();
  params.set('rel', '0');
  params.set('playsinline', '1');
  params.set('modestbranding', '1');
  if (options.enableJsApi !== false) {
    params.set('enablejsapi', '1');
  }
  if (options.origin && /^https?:\/\/[^/\s]+$/i.test(options.origin)) {
    params.set('origin', options.origin);
  }
  if (cleanPlaylistId) {
    params.set('list', cleanPlaylistId);
    if (!cleanVideoId) params.set('listType', 'playlist');
  }
  if (options.autoplay) params.set('autoplay', '1');
  if (options.muted) params.set('mute', '1');
  if (options.controls === false) params.set('controls', '0');
  if (options.startSeconds && options.startSeconds > 0) {
    params.set('start', String(Math.floor(options.startSeconds)));
  }

  return `${base}?${params.toString()}`;
}

export function extractVimeoIdFromUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (host !== 'vimeo.com' && host !== 'player.vimeo.com') return null;
    const match = url.pathname.match(/\/(?:video\/)?(\d{5,15})/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export function extractGoogleSlidesIdFromUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const url = new URL(rawUrl);
    if (url.hostname.toLowerCase() !== 'docs.google.com') return null;
    const m = url.pathname.match(/\/presentation\/d\/([a-zA-Z0-9_-]{10,})/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

export function extractGoogleDriveIdFromUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const url = new URL(rawUrl);
    if (url.hostname.toLowerCase() !== 'drive.google.com') return null;
    const pathMatch = url.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
    if (pathMatch) return pathMatch[1];
    const idParam = url.searchParams.get('id');
    return idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam) ? idParam : null;
  } catch {
    return null;
  }
}

export function formatProviderLabel(provider: MediaProviderId | undefined): string {
  switch (provider) {
    case 'youtube':
      return 'YouTube';
    case 'vimeo':
      return 'Vimeo';
    case 'facebook':
      return 'Facebook';
    case 'google_slides':
      return 'Google Slides';
    case 'google_drive':
      return 'Google Drive';
    case 'dropbox':
      return 'Dropbox';
    case 'onedrive':
      return 'OneDrive';
    case 'direct':
      return 'Direct URL';
    case 'local':
    default:
      return 'Local';
  }
}

export function classifyYouTubeError(code: number | string): MediaPlaybackErrorInfo {
  const num = Number(code);
  const now = new Date().toISOString();

  if (num === 2) {
    return {
      code: 'YOUTUBE_INVALID_PARAM',
      providerCode: num,
      provider: 'youtube',
      titleEn: 'Invalid YouTube video link',
      titleAr: 'رابط فيديو YouTube غير صالح',
      messageEn: 'YouTube rejected the video parameter or video ID. Check the original link and re-import if needed.',
      messageAr: 'رفض YouTube معرّف الفيديو أو معاملات الرابط. يرجى التحقق من الرابط الأصلي.',
      retryable: false,
      userActionRequired: true,
      compatibilityStatus: 'INVALID_URL',
      suggestedActions: ['open_source', 'copy_link', 'return_library'],
      occurredAt: now,
    };
  }
  if (num === 5) {
    return {
      code: 'YOUTUBE_HTML5_ERROR',
      providerCode: num,
      provider: 'youtube',
      titleEn: 'YouTube HTML5 player error',
      titleAr: 'خطأ في مشغل HTML5 من YouTube',
      messageEn: 'The embedded YouTube player could not decode this stream in the current browser session.',
      messageAr: 'تعذر على مشغل YouTube تشغيل الفيديو داخل هذه الجلسة.',
      retryable: true,
      userActionRequired: false,
      compatibilityStatus: 'TEMPORARILY_UNAVAILABLE',
      suggestedActions: ['retry', 'external_mode', 'open_source', 'copy_link'],
      occurredAt: now,
    };
  }
  if (num === 100) {
    return {
      code: 'YOUTUBE_VIDEO_UNAVAILABLE',
      providerCode: num,
      provider: 'youtube',
      titleEn: 'YouTube video unavailable',
      titleAr: 'فيديو YouTube غير متاح',
      messageEn: 'This video was removed, marked private, or cannot be found on YouTube.',
      messageAr: 'تم حذف هذا الفيديو أو جعله خاصاً أو تعذر العثور عليه في YouTube.',
      retryable: false,
      userActionRequired: true,
      compatibilityStatus: 'RESTRICTED',
      suggestedActions: ['recheck', 'open_source', 'copy_link', 'return_library'],
      occurredAt: now,
    };
  }
  if (num === 101 || num === 150) {
    return {
      code: 'YOUTUBE_EMBED_DISABLED',
      providerCode: num,
      provider: 'youtube',
      titleEn: 'Embedding disabled by video owner',
      titleAr: 'التضمين معطل من قِبل صاحب الفيديو',
      messageEn:
        'The video owner does not allow playback inside external apps. Open it directly on YouTube or switch to External Playback Mode.',
      messageAr:
        'لا يسمح مالك الفيديو بالتشغيل داخل تطبيقات أخرى. يمكنك فتحه مباشرة على YouTube أو استخدام وضع التشغيل الخارجي.',
      retryable: false,
      userActionRequired: true,
      compatibilityStatus: 'EMBEDDING_DISABLED',
      suggestedActions: ['open_source', 'external_mode', 'copy_link', 'return_library'],
      occurredAt: now,
    };
  }
  if (num === 153) {
    return {
      code: 'YOUTUBE_CONFIG_ERROR',
      providerCode: num,
      provider: 'youtube',
      titleEn: 'YouTube player configuration error',
      titleAr: 'خطأ في إعداد مشغل YouTube',
      messageEn:
        'YouTube blocked this embed request because referrer or origin verification failed (error 153). Try retrying or open directly on YouTube.',
      messageAr:
        'رفض YouTube طلب التضمين بسبب التحقق من المصدر (خطأ 153). حاول إعادة المحاولة أو الفتح مباشرة على YouTube.',
      retryable: true,
      userActionRequired: false,
      compatibilityStatus: 'TEMPORARILY_UNAVAILABLE',
      suggestedActions: ['retry', 'recheck', 'open_source', 'copy_link'],
      occurredAt: now,
    };
  }

  return {
    code: 'PLAYER_INITIALIZATION_FAILED',
    providerCode: code,
    provider: 'youtube',
    titleEn: 'YouTube playback could not start',
    titleAr: 'تعذر بدء تشغيل فيديو YouTube',
    messageEn: 'An unexpected error occurred in the official YouTube player. You can retry or open the original link.',
    messageAr: 'حدث خطأ غير متوقع في مشغل YouTube الرسمي. يمكنك إعادة المحاولة أو فتح الرابط الأصلي.',
    retryable: true,
    userActionRequired: false,
    compatibilityStatus: 'TEMPORARILY_UNAVAILABLE',
    suggestedActions: ['retry', 'recheck', 'open_source', 'copy_link', 'return_library'],
    occurredAt: now,
  };
}

export function classifyGenericMediaError(
  code: MediaPlaybackErrorCode,
  provider: MediaProviderId = 'local',
  customMessage?: string
): MediaPlaybackErrorInfo {
  const now = new Date().toISOString();
  switch (code) {
    case 'OFFLINE_EXTERNAL_MEDIA':
      return {
        code,
        provider,
        titleEn: 'Internet connection required',
        titleAr: 'يتطلب اتصالاً بالإنترنت',
        messageEn: `${formatProviderLabel(provider)} media streams online and is unavailable while offline. Local library files remain ready for projection.`,
        messageAr: `وسائط ${formatProviderLabel(provider)} تتطلب اتصالاً بالإنترنت وهي غير متاحة حالياً دون اتصال. ملفات المكتبة المحلية متاحة للعرض.`,
        retryable: true,
        userActionRequired: false,
        compatibilityStatus: 'TEMPORARILY_UNAVAILABLE',
        suggestedActions: ['retry', 'copy_link', 'return_library'],
        occurredAt: now,
      };
    case 'VIMEO_EMBED_RESTRICTED':
      return {
        code,
        provider,
        titleEn: 'Vimeo playback restricted',
        titleAr: 'تشغيل Vimeo مقيد',
        messageEn: customMessage || 'This Vimeo video may be private or restricted from embedding on this domain.',
        messageAr: customMessage || 'قد يكون فيديو Vimeo خاصاً أو مقيد التضمين على هذا النطاق.',
        retryable: false,
        userActionRequired: true,
        compatibilityStatus: 'RESTRICTED',
        suggestedActions: ['recheck', 'open_source', 'external_mode', 'copy_link', 'return_library'],
        occurredAt: now,
      };
    case 'PROVIDER_RESTRICTED':
      return {
        code,
        provider,
        titleEn: `${formatProviderLabel(provider)} requires access`,
        titleAr: `${formatProviderLabel(provider)} يتطلب صلاحية وصول`,
        messageEn:
          customMessage ||
          'Ensure sharing is enabled publicly or sign in directly in your browser.',
        messageAr:
          customMessage ||
          'تأكد من تفعيل المشاركة العامة أو قم بتسجيل الدخول مباشرة عبر المتصفح.',
        retryable: true,
        userActionRequired: true,
        compatibilityStatus: 'AUTHENTICATION_REQUIRED',
        suggestedActions: ['recheck', 'open_source', 'external_mode', 'copy_link', 'return_library'],
        occurredAt: now,
      };
    case 'UNTRUSTED_EMBED_URL':
      return {
        code,
        provider,
        titleEn: 'Blocked unapproved embed source',
        titleAr: 'تم حظر مصدر تضمين غير معتمد',
        messageEn: 'Churchly only renders embedded players from approved media providers.',
        messageAr: 'يسمح Churchly فقط بتشغيل التضمين من مزودي الوسائط المعتمدين.',
        retryable: false,
        userActionRequired: true,
        compatibilityStatus: 'UNSUPPORTED',
        suggestedActions: ['open_source', 'copy_link', 'return_library'],
        occurredAt: now,
      };
    case 'PLAYER_TIMEOUT':
      return {
        code,
        provider,
        titleEn: `${formatProviderLabel(provider)} player took too long to load`,
        titleAr: `استغرق مشغل ${formatProviderLabel(provider)} وقتاً طويلاً للتحميل`,
        messageEn:
          'The external player did not finish initializing. Check your connection, retry, or open the source directly.',
        messageAr:
          'لم يكتمل تحميل المشغل الخارجي. تحقق من الاتصال أو أعد المحاولة أو افتح الرابط مباشرة.',
        retryable: true,
        userActionRequired: false,
        compatibilityStatus: 'TEMPORARILY_UNAVAILABLE',
        suggestedActions: ['retry', 'recheck', 'open_source', 'external_mode', 'copy_link'],
        occurredAt: now,
      };
    default:
      return {
        code,
        provider,
        titleEn: 'Unable to play this media',
        titleAr: 'تعذر تشغيل هذه الوسائط',
        messageEn: customMessage || 'The media player encountered an error. You can retry or open the original source.',
        messageAr: customMessage || 'واجه مشغل الوسائط خطأً. يمكنك إعادة المحاولة أو فتح المصدر الأصلي.',
        retryable: true,
        userActionRequired: false,
        compatibilityStatus: 'TEMPORARILY_UNAVAILABLE',
        suggestedActions: ['retry', 'open_source', 'copy_link', 'return_library'],
        occurredAt: now,
      };
  }
}

export interface PlaybackPlanInput {
  provider?: MediaProviderId;
  storageStatus?: 'local' | 'external_embed' | 'external_link';
  playbackStrategy?: PlaybackStrategy;
  compatibilityStatus?: MediaCompatibilityStatus;
  mediaType?: MediaItem['media_type'];
  embedUrl?: string | null;
  sourceUrl?: string | null;
  streamUrl?: string | null;
  thumbnailUrl?: string | null;
  providerContentId?: string | null;
  origin?: string | null;
}

/**
 * Resolves a single authoritative playback plan from a MediaItem or PresentationSlide.
 */
export function resolvePlaybackPlan(input: PlaybackPlanInput): MediaPlaybackPlan {
  const provider: MediaProviderId = input.provider || 'local';
  const storageStatus = input.storageStatus || 'local';
  const safeSource = sanitizeExternalHttpUrlForBrowser(input.sourceUrl);
  const rawEmbed = sanitizeExternalHttpUrlForBrowser(input.embedUrl);
  const safeThumb = sanitizeExternalHttpUrlForBrowser(input.thumbnailUrl) || input.thumbnailUrl || null;
  const origin =
    input.origin || (typeof window !== 'undefined' ? window.location.origin : null);

  // External embed / cloud preview paths
  if (storageStatus === 'external_embed' || rawEmbed) {
    if (provider === 'youtube') {
      const parsed = parseYouTubeUrl(input.sourceUrl || rawEmbed || '');
      const videoId = input.providerContentId && YOUTUBE_VIDEO_ID_RE.test(input.providerContentId)
        ? input.providerContentId
        : parsed.videoId;
      const playlistId = parsed.playlistId || (!videoId ? input.providerContentId || null : null);
      const embedUrl =
        buildOfficialYouTubeEmbedUrl(videoId, {
          playlistId,
          origin,
          enableJsApi: true,
        }) || (rawEmbed && isTrustedEmbedUrl(rawEmbed) ? rawEmbed : null);

      return {
        strategy: input.playbackStrategy || 'OFFICIAL_EMBED',
        provider: 'youtube',
        providerLabel: 'YouTube',
        providerContentId: videoId || playlistId || null,
        playlistId: playlistId || null,
        mediaUrl: null,
        embedUrl,
        sourceUrl: safeSource || parsed.normalizedUrl,
        thumbnailUrl:
          safeThumb || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : null),
        isOfflineSafe: false,
        requiresOriginForApi: true,
        useOfficialYouTubeApi: Boolean(videoId || playlistId),
        useVimeoPostMessage: false,
        // Note: Official YouTube IFrame Player API requires scripts, same-origin, popups (for "Watch on YouTube") & presentation.
        sandbox: undefined,
        allow: OFFICIAL_EMBED_ALLOW_ATTR,
        compatibilityStatus: input.compatibilityStatus || (embedUrl ? 'READY_TO_EMBED' : 'INVALID_URL'),
      };
    }

    if (provider === 'vimeo') {
      const vimeoId = input.providerContentId || extractVimeoIdFromUrl(input.sourceUrl || rawEmbed);
      const embedUrl = vimeoId
        ? `https://player.vimeo.com/video/${vimeoId}?dnt=1`
        : rawEmbed && isTrustedEmbedUrl(rawEmbed)
        ? rawEmbed
        : null;
      return {
        strategy: input.playbackStrategy || 'OFFICIAL_EMBED',
        provider: 'vimeo',
        providerLabel: 'Vimeo',
        providerContentId: vimeoId,
        mediaUrl: null,
        embedUrl,
        sourceUrl: safeSource || (vimeoId ? `https://vimeo.com/${vimeoId}` : null),
        thumbnailUrl: safeThumb,
        isOfflineSafe: false,
        requiresOriginForApi: false,
        useOfficialYouTubeApi: false,
        useVimeoPostMessage: Boolean(embedUrl),
        sandbox: 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox',
        allow: OFFICIAL_EMBED_ALLOW_ATTR,
        compatibilityStatus: input.compatibilityStatus || (embedUrl ? 'READY_TO_EMBED' : 'INVALID_URL'),
      };
    }

    if (provider === 'google_slides' || provider === 'google_drive') {
      const contentId =
        input.providerContentId ||
        (provider === 'google_slides'
          ? extractGoogleSlidesIdFromUrl(input.sourceUrl || rawEmbed)
          : extractGoogleDriveIdFromUrl(input.sourceUrl || rawEmbed));
      const embedUrl = rawEmbed && isTrustedEmbedUrl(rawEmbed) ? rawEmbed : null;
      return {
        strategy: input.playbackStrategy || 'AUTHORIZED_CLOUD_PREVIEW',
        provider,
        providerLabel: formatProviderLabel(provider),
        providerContentId: contentId,
        mediaUrl: null,
        embedUrl,
        sourceUrl: safeSource,
        thumbnailUrl: safeThumb,
        isOfflineSafe: false,
        requiresOriginForApi: false,
        useOfficialYouTubeApi: false,
        useVimeoPostMessage: false,
        sandbox: 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox allow-forms',
        allow: OFFICIAL_EMBED_ALLOW_ATTR,
        compatibilityStatus: input.compatibilityStatus || (embedUrl ? 'READY_TO_EMBED' : 'AUTHENTICATION_REQUIRED'),
      };
    }

    if (provider === 'facebook') {
      const embedUrl = rawEmbed && isTrustedEmbedUrl(rawEmbed) ? rawEmbed : null;
      return {
        strategy: input.playbackStrategy || 'OFFICIAL_EMBED',
        provider: 'facebook',
        providerLabel: 'Facebook',
        providerContentId: input.providerContentId || null,
        mediaUrl: null,
        embedUrl,
        sourceUrl: safeSource,
        thumbnailUrl: safeThumb,
        isOfflineSafe: false,
        requiresOriginForApi: false,
        useOfficialYouTubeApi: false,
        useVimeoPostMessage: false,
        sandbox: 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox',
        allow: OFFICIAL_EMBED_ALLOW_ATTR,
        compatibilityStatus: input.compatibilityStatus || (embedUrl ? 'READY_TO_EMBED' : 'RESTRICTED'),
      };
    }

    // External link / unapproved embed fallback
    return {
      strategy: 'EXTERNAL_BROWSER_FALLBACK',
      provider,
      providerLabel: formatProviderLabel(provider),
      providerContentId: input.providerContentId || null,
      mediaUrl: null,
      embedUrl: rawEmbed && isTrustedEmbedUrl(rawEmbed) ? rawEmbed : null,
      sourceUrl: safeSource,
      thumbnailUrl: safeThumb,
      isOfflineSafe: false,
      requiresOriginForApi: false,
      useOfficialYouTubeApi: false,
      useVimeoPostMessage: false,
      allow: OFFICIAL_EMBED_ALLOW_ATTR,
      compatibilityStatus: input.compatibilityStatus || 'RESTRICTED',
    };
  }

  // Local media paths (100% offline-safe)
  const mediaType = input.mediaType || 'video';
  const strategy: PlaybackStrategy =
    input.playbackStrategy ||
    (mediaType === 'image'
      ? 'IMAGE_VIEWER'
      : mediaType === 'pdf'
      ? 'PDF_VIEWER'
      : mediaType === 'presentation'
      ? 'PRESENTATION_VIEWER'
      : 'NATIVE_VIDEO');

  return {
    strategy,
    provider,
    providerLabel: formatProviderLabel(provider),
    providerContentId: input.providerContentId || null,
    mediaUrl: input.streamUrl || null,
    embedUrl: null,
    sourceUrl: safeSource,
    thumbnailUrl: safeThumb,
    isOfflineSafe: true,
    requiresOriginForApi: false,
    useOfficialYouTubeApi: false,
    useVimeoPostMessage: false,
    allow: OFFICIAL_EMBED_ALLOW_ATTR,
    compatibilityStatus: input.compatibilityStatus || 'READY_TO_IMPORT',
  };
}

export function resolveSlidePlaybackPlan(slide: PresentationSlide): MediaPlaybackPlan {
  return resolvePlaybackPlan({
    provider: slide.provider || (slide.embedUrl ? 'direct' : 'local'),
    storageStatus: slide.storageStatus || (slide.embedUrl ? 'external_embed' : 'local'),
    playbackStrategy: slide.playbackStrategy,
    compatibilityStatus: slide.compatibilityStatus,
    mediaType:
      slide.itemType === 'image'
        ? 'image'
        : slide.itemType === 'pdf_page'
        ? 'pdf'
        : slide.itemType === 'pptx_slide'
        ? 'presentation'
        : slide.itemType === 'audio'
        ? 'audio'
        : 'video',
    embedUrl: slide.embedUrl,
    sourceUrl: slide.sourceUrl,
    streamUrl: slide.videoUrl || slide.audioUrl || slide.imageUrl || slide.pdfUrl,
    thumbnailUrl: slide.imageUrl,
    providerContentId: slide.providerContentId,
  });
}

export function compatibilityBadgeMeta(
  status: MediaCompatibilityStatus | undefined,
  lang: UILanguage
): { label: string; toneClass: string } {
  const isAr = lang === 'ar';
  switch (status) {
    case 'READY_TO_IMPORT':
      return {
        label: isAr ? 'جاهز للاستيراد' : 'Ready to Import',
        toneClass: 'bg-[var(--accent-secondary-tint)] text-[var(--accent-secondary)] border-[var(--accent-turquoise)]/35',
      };
    case 'READY_TO_EMBED':
      return {
        label: isAr ? 'جاهز للتشغيل' : 'Ready to Play',
        toneClass: 'bg-[var(--accent-secondary-tint)] text-[var(--accent-secondary)] border-[var(--accent-turquoise)]/35',
      };
    case 'AUTHENTICATION_REQUIRED':
      return {
        label: isAr ? 'يتطلب صلاحية' : 'Auth Required',
        toneClass: 'bg-amber-500/15 text-amber-200 border-amber-400/35',
      };
    case 'EMBEDDING_DISABLED':
      return {
        label: isAr ? 'تشغيل خارجي' : 'External Playback',
        toneClass: 'bg-amber-500/15 text-amber-200 border-amber-400/35',
      };
    case 'RESTRICTED':
      return {
        label: isAr ? 'مقيد' : 'Restricted',
        toneClass: 'bg-[color-mix(in_srgb,var(--semantic-danger)_18%,transparent)] text-[var(--semantic-danger)] border-[color-mix(in_srgb,var(--semantic-danger)_40%,transparent)]',
      };
    case 'TEMPORARILY_UNAVAILABLE':
      return {
        label: isAr ? 'غير متاح مؤقتاً' : 'Unavailable',
        toneClass: 'bg-amber-500/15 text-amber-200 border-amber-400/35',
      };
    case 'UNSUPPORTED':
    case 'INVALID_URL':
      return {
        label: isAr ? 'غير مدعوم' : 'Unsupported',
        toneClass: 'bg-[color-mix(in_srgb,var(--semantic-danger)_18%,transparent)] text-[var(--semantic-danger)] border-[color-mix(in_srgb,var(--semantic-danger)_40%,transparent)]',
      };
    default:
      return {
        label: isAr ? 'جاهز' : 'Ready',
        toneClass: 'bg-white/10 text-slate-200 border-white/15',
      };
  }
}

export const PLAYBACK_SPEED_OPTIONS: readonly number[] = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export function clampPlaybackSpeed(rate: number): number {
  if (!Number.isFinite(rate)) return 1;
  const clamped = Math.max(0.25, Math.min(2, rate));
  // Snap cleanly to supported steps if very close
  let nearest = 1;
  let minDiff = Infinity;
  for (const opt of PLAYBACK_SPEED_OPTIONS) {
    const diff = Math.abs(opt - clamped);
    if (diff < minDiff) {
      minDiff = diff;
      nearest = opt;
    }
  }
  return minDiff <= 0.03 ? nearest : Number(clamped.toFixed(2));
}

export function parseTimestampToSec(raw: string): number | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  // mm:ss or hh:mm:ss
  const colonMatch = s.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{1,2})$/);
  if (colonMatch) {
    const h = Number(colonMatch[1] || 0);
    const m = Number(colonMatch[2] || 0);
    const sec = Number(colonMatch[3] || 0);
    if (m < 60 && sec < 60) {
      return h * 3600 + m * 60 + sec;
    }
  }
  // Arabic/English textual durations: "1 minute 30 seconds", "دقيقتين ونص", "30 ثانية"
  const numOnly = s.match(/^(\d+(?:\.\d+)?)$/);
  if (numOnly) {
    const v = Number(numOnly[1]);
    return Number.isFinite(v) && v >= 0 ? v : null;
  }
  return null;
}

/**
 * Honest capability matrix per provider & playback strategy.
 * UI disables unsupported controls and explains why instead of faking behavior.
 */
export function getProviderCapabilities(
  provider: MediaProviderId | undefined,
  strategy: PlaybackStrategy | undefined,
  options?: { isLocalFile?: boolean; supportsPipApi?: boolean }
): import('./types').MediaProviderCapabilities {
  const resolvedProvider: MediaProviderId = provider || (options?.isLocalFile ? 'local' : 'direct');
  const resolvedStrategy: PlaybackStrategy =
    strategy ||
    (options?.isLocalFile || resolvedProvider === 'local'
      ? 'NATIVE_VIDEO'
      : resolvedProvider === 'youtube' || resolvedProvider === 'vimeo' || resolvedProvider === 'facebook'
      ? 'OFFICIAL_EMBED'
      : 'EXTERNAL_BROWSER_FALLBACK');

  // Local HTML5 <video> / <audio>
  if (resolvedStrategy === 'NATIVE_VIDEO' || resolvedProvider === 'local') {
    const pipSupported =
      options?.supportsPipApi !== undefined
        ? options.supportsPipApi
        : typeof document !== 'undefined' && Boolean((document as Document & { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled);
    return {
      provider: resolvedProvider,
      strategy: resolvedStrategy,
      playPause: true,
      stop: true,
      replay: true,
      seek: true,
      playbackRate: true,
      volume: true,
      mute: true,
      fullscreen: true,
      theater: true,
      pip: pipSupported,
      loop: true,
      stateReporting: true,
      supportedRates: [...PLAYBACK_SPEED_OPTIONS],
      limitationsEn: pipSupported
        ? {}
        : { pip: 'Picture-in-Picture is not supported by this browser.' },
      limitationsAr: pipSupported
        ? {}
        : { pip: 'خاصية صورة داخل صورة غير مدعومة في هذا المتصفح.' },
    };
  }

  // Official YouTube IFrame Player API
  if (resolvedProvider === 'youtube' && resolvedStrategy === 'OFFICIAL_EMBED') {
    return {
      provider: 'youtube',
      strategy: 'OFFICIAL_EMBED',
      playPause: true,
      stop: true,
      replay: true,
      seek: true,
      playbackRate: true,
      volume: true,
      mute: true,
      fullscreen: true,
      theater: true,
      pip: false,
      loop: true,
      stateReporting: true,
      supportedRates: [...PLAYBACK_SPEED_OPTIONS],
      limitationsEn: {
        pip: 'YouTube iframe sandboxing does not expose direct Picture-in-Picture control.',
      },
      limitationsAr: {
        pip: 'مشغل YouTube المدمج لا يتيح التحكم المباشر في وضع صورة داخل صورة.',
      },
    };
  }

  // Official Vimeo Player (postMessage API limited without SDK)
  if (resolvedProvider === 'vimeo' && resolvedStrategy === 'OFFICIAL_EMBED') {
    return {
      provider: 'vimeo',
      strategy: 'OFFICIAL_EMBED',
      playPause: true,
      stop: false,
      replay: false,
      seek: false,
      playbackRate: false,
      volume: false,
      mute: true,
      fullscreen: true,
      theater: true,
      pip: false,
      loop: false,
      stateReporting: true,
      supportedRates: [1],
      limitationsEn: {
        stop: 'Use the Vimeo player controls inside the frame for full stop/reset.',
        replay: 'Use the Vimeo player controls inside the frame to replay.',
        seek: 'Custom timeline seeking requires direct Vimeo Player SDK access; use the frame controls.',
        playbackRate: 'Speed control is handled inside the Vimeo embed.',
        volume: 'Use Vimeo frame volume or system audio.',
        pip: 'Picture-in-Picture is not exposed across this cross-origin frame.',
        loop: 'Looping is controlled inside the Vimeo embed settings.',
      },
      limitationsAr: {
        stop: 'استخدم أزرار مشغل Vimeo داخل الإطار للإيقاف الكامل.',
        replay: 'استخدم أزرار مشغل Vimeo داخل الإطار لإعادة التشغيل.',
        seek: 'التمرير المخصص للخط الزمني غير متاح عبر إطار Vimeo؛ استخدم شريط المشغل الداخلي.',
        playbackRate: 'سرعة التشغيل تُدار من داخل مشغل Vimeo.',
        volume: 'استخدم مستوى صوت Vimeo الداخلي أو صوت الجهاز.',
        pip: 'صورة داخل صورة غير متاحة لهذا الإطار الخارجي.',
        loop: 'التكرار يُدار من داخل إعدادات مشغل Vimeo.',
      },
    };
  }

  // Facebook / Google Drive / Google Slides / Generic cross-origin embeds
  return {
    provider: resolvedProvider,
    strategy: resolvedStrategy,
    playPause: false,
    stop: false,
    replay: false,
    seek: false,
    playbackRate: false,
    volume: false,
    mute: false,
    fullscreen: true,
    theater: true,
    pip: false,
    loop: false,
    stateReporting: false,
    supportedRates: [1],
    limitationsEn: {
      playPause: `${resolvedProvider} does not expose a remote play/pause API; use the embedded player or open the source.`,
      stop: `${resolvedProvider} does not expose a remote stop API.`,
      replay: `${resolvedProvider} does not expose a remote replay API.`,
      seek: `${resolvedProvider} does not expose remote timeline seeking.`,
      playbackRate: `${resolvedProvider} does not expose remote playback speed control.`,
      volume: `${resolvedProvider} does not expose remote volume control.`,
      mute: `${resolvedProvider} does not expose remote mute control.`,
      pip: `Picture-in-Picture is unavailable for ${resolvedProvider} embeds.`,
      loop: `${resolvedProvider} does not expose remote loop control.`,
    },
    limitationsAr: {
      playPause: `مزود ${resolvedProvider} لا يتيح واجهة تحكم عن بُعد في التشغيل؛ استخدم المشغل الداخلي أو افتح المصدر.`,
      stop: `مزود ${resolvedProvider} لا يتيح الإيقاف عن بُعد.`,
      replay: `مزود ${resolvedProvider} لا يتيح إعادة التشغيل عن بُعد.`,
      seek: `مزود ${resolvedProvider} لا يتيح التحكم عن بُعد في الخط الزمني.`,
      playbackRate: `مزود ${resolvedProvider} لا يتيح تغيير سرعة التشغيل عن بُعد.`,
      volume: `مزود ${resolvedProvider} لا يتيح التحكم عن بُعد في الصوت.`,
      mute: `مزود ${resolvedProvider} لا يتيح الكتم عن بُعد.`,
      pip: `صورة داخل صورة غير متاحة لتضمين ${resolvedProvider}.`,
      loop: `مزود ${resolvedProvider} لا يتيح التكرار عن بُعد.`,
    },
  };
}

