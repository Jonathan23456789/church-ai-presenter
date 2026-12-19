import type {
  EmbedConfiguration,
  MediaAnalysisResult,
  MediaCompatibilityStatus,
} from '../../../src/shared/types';
import {
  buildOfficialYouTubeEmbedUrl,
  parseYouTubeUrl,
} from '../../../src/shared/playbackEngine';
import { safeFetchBuffer, SafeImportError } from '../safeNetwork';
import type { ImportExecutionOptions, MediaProvider, ProviderAuthStatus, ProviderImportResult } from '../types';

function parseIsoDurationMs(iso: string): number {
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!m) return 0;
  const h = Number(m[1] || 0);
  const min = Number(m[2] || 0);
  const s = Number(m[3] || 0);
  return (h * 3600 + min * 60 + s) * 1000;
}

export const youtubeProvider: MediaProvider = {
  id: 'youtube',
  displayName: 'YouTube',
  capabilities: {
    id: 'youtube',
    displayName: 'YouTube',
    supportsDownload: false,
    supportsEmbed: true,
    supportsMetadata: true,
    requiresAuthForPrivate: false,
    envVars: [{ name: 'YOUTUBE_API_KEY', configured: Boolean(process.env.YOUTUBE_API_KEY), optional: true }],
    notes:
      'Uses official YouTube IFrame Player API & oEmbed with privacy-enhanced youtube-nocookie.com embeds. Supports watch, youtu.be, shorts, live, embed, and playlist URLs. Channel pages cannot be embedded. Downloading is intentionally disabled to comply with YouTube Terms.',
  },

  canHandle(url: URL): boolean {
    const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '').replace(/^music\./, '');
    return host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com';
  },

  authenticate(): ProviderAuthStatus {
    const hasKey = Boolean(process.env.YOUTUBE_API_KEY);
    return {
      authenticated: true,
      requiresAuthForPrivate: false,
      configuredEnvVars: hasKey ? ['YOUTUBE_API_KEY'] : [],
      missingEnvVars: hasKey ? [] : ['YOUTUBE_API_KEY'],
    };
  },

  async validate(url: URL) {
    const parsed = parseYouTubeUrl(url);
    if (!parsed.valid || !parsed.normalizedUrl) {
      return {
        valid: false,
        normalizedUrl: url.toString(),
        errorCode: (parsed.kind === 'channel' ? 'UNSUPPORTED_PLATFORM' : 'INVALID_URL') as
          | 'UNSUPPORTED_PLATFORM'
          | 'INVALID_URL',
        errorMessage: parsed.errorReasonEn || 'Could not find a valid YouTube video or playlist ID in this URL.',
        errorMessageAr: parsed.errorReasonAr || 'تعذر العثور على معرّف فيديو أو قائمة تشغيل YouTube صالح في هذا الرابط.',
      };
    }
    return {
      valid: true,
      normalizedUrl: parsed.normalizedUrl,
    };
  },

  getEmbedConfiguration(url: URL): EmbedConfiguration | null {
    const parsed = parseYouTubeUrl(url);
    if (!parsed.valid) return null;
    const embedUrl = buildOfficialYouTubeEmbedUrl(parsed.videoId, {
      playlistId: parsed.playlistId,
      startSeconds: parsed.startSeconds,
      enableJsApi: true,
    });
    if (!embedUrl) return null;
    return {
      embedUrl,
      provider: 'youtube',
      providerName: 'YouTube',
      viewerKind: 'embed_video',
      aspectRatio: '16:9',
      allowFullscreen: true,
      referrerPolicy: 'strict-origin-when-cross-origin',
    };
  },

  async getMetadata(url: URL): Promise<MediaAnalysisResult> {
    const parsed = parseYouTubeUrl(url);
    if (!parsed.valid || !parsed.normalizedUrl) {
      throw new SafeImportError({
        code: parsed.kind === 'channel' ? 'UNSUPPORTED_PLATFORM' : 'INVALID_URL',
        message: parsed.errorReasonEn || 'Invalid YouTube URL.',
        messageAr: parsed.errorReasonAr || 'رابط YouTube غير صالح.',
      });
    }

    const embedConfig = this.getEmbedConfiguration(url);
    if (!embedConfig) {
      throw new SafeImportError({
        code: 'INVALID_URL',
        message: 'Could not construct an official YouTube embed URL.',
        messageAr: 'تعذر إنشاء رابط التضمين الرسمي لـ YouTube.',
      });
    }

    const warnings: string[] = [
      'YouTube videos are played via the official privacy-enhanced YouTube IFrame Player API (not downloaded locally).',
    ];
    let compatibilityStatus: MediaCompatibilityStatus = 'READY_TO_EMBED';
    let canEmbed = true;
    let requiresAuth = false;

    const videoId = parsed.videoId;
    const isPlaylistOnly = parsed.kind === 'playlist' && !videoId;
    let title = isPlaylistOnly
      ? `YouTube Playlist (${parsed.playlistId?.slice(0, 12)})`
      : `YouTube Video (${videoId})`;
    let creator = '';
    let description = '';
    let durationMs = 0;
    let width = 1280;
    let height = 720;
    let thumbnailUrl: string | null = videoId
      ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
      : null;

    // Official oEmbed lookup (no API key required) — gives accurate embeddability signal
    try {
      const oembedTarget = parsed.normalizedUrl;
      const oembedUrl = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(oembedTarget)}`;
      const res = await safeFetchBuffer(oembedUrl, { timeoutMs: 8000, maxBytes: 256 * 1024 });
      if (res.status === 200) {
        const data = JSON.parse(res.body.toString('utf8')) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
          width?: number;
          height?: number;
        };
        if (data.title) title = data.title;
        if (data.author_name) creator = data.author_name;
        if (data.thumbnail_url && /^https:\/\//i.test(data.thumbnail_url)) thumbnailUrl = data.thumbnail_url;
        if (data.width) width = Number(data.width);
        if (data.height) height = Number(data.height);
        compatibilityStatus = 'READY_TO_EMBED';
      } else if (res.status === 401 || res.status === 403) {
        compatibilityStatus = 'EMBEDDING_DISABLED';
        canEmbed = false;
        requiresAuth = res.status === 401;
        warnings.push(
          'YouTube reported that embedding may be disabled or this video is private/restricted. You can still save the link and open it on YouTube.'
        );
      } else if (res.status === 404) {
        compatibilityStatus = 'RESTRICTED';
        canEmbed = false;
        warnings.push(
          'YouTube oEmbed returned 404 — this video/playlist may have been removed, made private, or the ID may not exist.'
        );
      } else {
        compatibilityStatus = 'TEMPORARILY_UNAVAILABLE';
        warnings.push(`YouTube metadata check returned HTTP ${res.status}. Embed playback may still work.`);
      }
    } catch {
      compatibilityStatus = 'TEMPORARILY_UNAVAILABLE';
      warnings.push(
        'Could not reach YouTube oEmbed metadata service (offline or temporarily unavailable). Link saved with official embed configuration.'
      );
    }

    // Optional Data API v3 enrichment when YOUTUBE_API_KEY is configured server-side
    const apiKey = process.env.YOUTUBE_API_KEY?.trim();
    if (apiKey && videoId) {
      try {
        const apiUrl = `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,status&id=${encodeURIComponent(videoId)}&key=${encodeURIComponent(apiKey)}`;
        const apiRes = await safeFetchBuffer(apiUrl, { timeoutMs: 8000, maxBytes: 512 * 1024 });
        if (apiRes.status === 200) {
          const parsedApi = JSON.parse(apiRes.body.toString('utf8')) as {
            items?: Array<{
              snippet?: { title?: string; description?: string; channelTitle?: string };
              contentDetails?: { duration?: string; caption?: string };
              status?: { embeddable?: boolean; privacyStatus?: string };
            }>;
          };
          const v = parsedApi.items?.[0];
          if (v?.snippet?.title) title = v.snippet.title;
          if (v?.snippet?.description) description = v.snippet.description.slice(0, 1200);
          if (v?.snippet?.channelTitle) creator = v.snippet.channelTitle;
          if (v?.contentDetails?.duration) durationMs = parseIsoDurationMs(v.contentDetails.duration);
          if (v?.status?.embeddable === false) {
            compatibilityStatus = 'EMBEDDING_DISABLED';
            canEmbed = false;
            warnings.push('YouTube Data API reports that embedding is disabled by the uploader.');
          } else if (v?.status?.privacyStatus === 'private') {
            compatibilityStatus = 'AUTHENTICATION_REQUIRED';
            canEmbed = false;
            requiresAuth = true;
            warnings.push('YouTube Data API reports that this video is private.');
          }
        }
      } catch {
        // graceful fallback to oEmbed metadata
      }
    }

    return {
      ok: true,
      originalUrl: url.toString(),
      normalizedUrl: parsed.normalizedUrl,
      provider: 'youtube',
      providerName: 'YouTube',
      mediaType: 'video',
      storageStatus: 'external_embed',
      providerContentId: parsed.contentId,
      playbackStrategy: 'OFFICIAL_EMBED',
      compatibilityStatus,
      canDownload: false,
      canEmbed,
      requiresAuth,
      title,
      description,
      creator,
      thumbnailUrl,
      embedConfig,
      mimeType: 'video/youtube-embed',
      fileExt: '.embed',
      fileSizeBytes: null,
      durationMs,
      width,
      height,
      warnings,
      canEmbedFallback: true,
    };
  },

  async getPreview(url: URL) {
    const meta = await this.getMetadata(url);
    return {
      thumbnailUrl: meta.thumbnailUrl,
      embedUrl: meta.embedConfig?.embedUrl || null,
    };
  },

  async importMedia(url: URL, options: ImportExecutionOptions): Promise<ProviderImportResult> {
    options.onProgress?.({ status: 'fetching_metadata', stageLabel: 'Verifying YouTube availability & metadata' });
    const meta = await this.getMetadata(url);
    return {
      storageStatus: 'external_embed',
      mediaType: 'video',
      title: meta.title,
      description: meta.description,
      creator: meta.creator,
      sourceUrl: meta.originalUrl,
      originalUrl: meta.originalUrl,
      normalizedUrl: meta.normalizedUrl,
      providerContentId: meta.providerContentId || null,
      playbackStrategy: 'OFFICIAL_EMBED',
      compatibilityStatus: meta.compatibilityStatus || 'READY_TO_EMBED',
      embedUrl: meta.embedConfig!.embedUrl,
      externalThumbnailUrl: meta.thumbnailUrl,
      mimeType: 'video/youtube-embed',
      fileExt: '.embed',
      durationMs: meta.durationMs,
      width: meta.width,
      height: meta.height,
      warnings: meta.warnings,
      sourceMetadata: {
        providerVideoId: meta.providerContentId || undefined,
        embedProviderName: 'YouTube',
        warnings: meta.warnings,
      },
    };
  },
};
