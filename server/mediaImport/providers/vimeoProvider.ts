import type {
  EmbedConfiguration,
  MediaAnalysisResult,
  MediaCompatibilityStatus,
} from '../../../src/shared/types';
import { extractVimeoIdFromUrl } from '../../../src/shared/playbackEngine';
import { safeFetchBuffer, SafeImportError } from '../safeNetwork';
import type { ImportExecutionOptions, MediaProvider, ProviderAuthStatus, ProviderImportResult } from '../types';

export const vimeoProvider: MediaProvider = {
  id: 'vimeo',
  displayName: 'Vimeo',
  capabilities: {
    id: 'vimeo',
    displayName: 'Vimeo',
    supportsDownload: false,
    supportsEmbed: true,
    supportsMetadata: true,
    requiresAuthForPrivate: true,
    envVars: [],
    notes: 'Uses official Vimeo oEmbed metadata and authorized player.vimeo.com embed playback with domain-privacy detection.',
  },

  canHandle(url: URL): boolean {
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    return host === 'vimeo.com' || host === 'player.vimeo.com';
  },

  authenticate(): ProviderAuthStatus {
    return {
      authenticated: true,
      requiresAuthForPrivate: true,
      configuredEnvVars: [],
      missingEnvVars: [],
    };
  },

  async validate(url: URL) {
    const id = extractVimeoIdFromUrl(url.toString());
    if (!id) {
      return {
        valid: false,
        normalizedUrl: url.toString(),
        errorCode: 'INVALID_URL' as const,
        errorMessage: 'Could not extract a valid Vimeo video ID from this URL.',
        errorMessageAr: 'تعذر استخراج معرّف فيديو Vimeo صالح من هذا الرابط.',
      };
    }
    return { valid: true, normalizedUrl: `https://vimeo.com/${id}` };
  },

  getEmbedConfiguration(url: URL): EmbedConfiguration | null {
    const id = extractVimeoIdFromUrl(url.toString());
    if (!id) return null;
    return {
      embedUrl: `https://player.vimeo.com/video/${id}?dnt=1`,
      provider: 'vimeo',
      providerName: 'Vimeo',
      viewerKind: 'embed_video',
      aspectRatio: '16:9',
      allowFullscreen: true,
      referrerPolicy: 'strict-origin-when-cross-origin',
    };
  },

  async getMetadata(url: URL): Promise<MediaAnalysisResult> {
    const id = extractVimeoIdFromUrl(url.toString());
    if (!id) {
      throw new SafeImportError({
        code: 'INVALID_URL',
        message: 'Invalid Vimeo video URL.',
        messageAr: 'رابط فيديو Vimeo غير صالح.',
      });
    }
    const normalizedUrl = `https://vimeo.com/${id}`;
    const embedConfig = this.getEmbedConfiguration(url)!;
    const warnings: string[] = [
      'Vimeo videos are stored as authorized external embeds (not downloaded locally).',
    ];

    let title = `Vimeo Video (${id})`;
    let creator = '';
    let description = '';
    let durationMs = 0;
    let width = 1280;
    let height = 720;
    let thumbnailUrl: string | null = null;
    let compatibilityStatus: MediaCompatibilityStatus = 'READY_TO_EMBED';
    let canEmbed = true;
    let requiresAuth = false;

    try {
      const oembed = `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(normalizedUrl)}`;
      const res = await safeFetchBuffer(oembed, { timeoutMs: 8000, maxBytes: 256 * 1024 });
      if (res.status === 200) {
        const data = JSON.parse(res.body.toString('utf8')) as {
          title?: string;
          author_name?: string;
          description?: string;
          duration?: number;
          width?: number;
          height?: number;
          thumbnail_url?: string;
        };
        if (data.title) title = data.title;
        if (data.author_name) creator = data.author_name;
        if (data.description) description = data.description.slice(0, 1200);
        if (data.duration) durationMs = Math.round(Number(data.duration) * 1000);
        if (data.width) width = Number(data.width);
        if (data.height) height = Number(data.height);
        if (data.thumbnail_url && /^https:\/\//i.test(data.thumbnail_url)) thumbnailUrl = data.thumbnail_url;
        compatibilityStatus = 'READY_TO_EMBED';
      } else if (res.status === 401) {
        compatibilityStatus = 'AUTHENTICATION_REQUIRED';
        canEmbed = false;
        requiresAuth = true;
        warnings.push('This Vimeo video is private or password-protected.');
      } else if (res.status === 403) {
        compatibilityStatus = 'EMBEDDING_DISABLED';
        canEmbed = false;
        warnings.push('This Vimeo video restricts embedding on external domains.');
      } else if (res.status === 404) {
        compatibilityStatus = 'RESTRICTED';
        canEmbed = false;
        warnings.push('Vimeo returned 404 — video may be deleted or unlisted.');
      } else {
        compatibilityStatus = 'TEMPORARILY_UNAVAILABLE';
        warnings.push(`Vimeo metadata returned HTTP ${res.status}.`);
      }
    } catch {
      compatibilityStatus = 'TEMPORARILY_UNAVAILABLE';
      warnings.push('Could not reach Vimeo oEmbed metadata service; authorized embed link preserved.');
    }

    return {
      ok: true,
      originalUrl: url.toString(),
      normalizedUrl,
      provider: 'vimeo',
      providerName: 'Vimeo',
      mediaType: 'video',
      storageStatus: 'external_embed',
      providerContentId: id,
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
      mimeType: 'video/vimeo-embed',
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
    options.onProgress?.({ status: 'fetching_metadata', stageLabel: 'Retrieving Vimeo metadata' });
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
      mimeType: 'video/vimeo-embed',
      fileExt: '.embed',
      durationMs: meta.durationMs,
      width: meta.width,
      height: meta.height,
      warnings: meta.warnings,
      sourceMetadata: {
        providerVideoId: meta.providerContentId || undefined,
        embedProviderName: 'Vimeo',
        warnings: meta.warnings,
      },
    };
  },
};
