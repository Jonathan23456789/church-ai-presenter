import type { EmbedConfiguration, MediaAnalysisResult } from '../../../src/shared/types';
import { SafeImportError } from '../safeNetwork';
import type { ImportExecutionOptions, MediaProvider, ProviderAuthStatus, ProviderImportResult } from '../types';

function isFacebookVideoUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  if (host === 'fb.watch') return true;
  if (host === 'facebook.com' || host === 'web.facebook.com') {
    return /\/(videos|reel|watch|share\/v)\b/i.test(url.pathname) || Boolean(url.searchParams.get('v'));
  }
  return false;
}

export const facebookProvider: MediaProvider = {
  id: 'facebook',
  displayName: 'Facebook Video',
  capabilities: {
    id: 'facebook',
    displayName: 'Facebook Video',
    supportsDownload: false,
    supportsEmbed: true,
    supportsMetadata: false,
    requiresAuthForPrivate: true,
    envVars: [],
    notes: 'Uses official Facebook Video Plugin embed for public videos. Private/group videos require viewers to be signed in to Facebook; Churchly never scrapes or downloads private Facebook media.',
  },

  canHandle(url: URL): boolean {
    const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    return host === 'fb.watch' || host === 'facebook.com' || host === 'web.facebook.com';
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
    if (!isFacebookVideoUrl(url)) {
      return {
        valid: false,
        normalizedUrl: url.toString(),
        errorCode: 'UNSUPPORTED_FORMAT' as const,
        errorMessage: 'Please provide a direct Facebook video, reel, watch, or fb.watch URL.',
        errorMessageAr: 'يرجى إدخال رابط مباشر لفيديو أو ريلز Facebook.',
      };
    }
    return { valid: true, normalizedUrl: url.toString() };
  },

  getEmbedConfiguration(url: URL): EmbedConfiguration | null {
    if (!isFacebookVideoUrl(url)) return null;
    const embedUrl = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url.toString())}&show_text=0`;
    return {
      embedUrl,
      provider: 'facebook',
      providerName: 'Facebook Video',
      viewerKind: 'embed_video',
      aspectRatio: '16:9',
      allowFullscreen: true,
      referrerPolicy: 'strict-origin-when-cross-origin',
    };
  },

  async getMetadata(url: URL): Promise<MediaAnalysisResult> {
    if (!isFacebookVideoUrl(url)) {
      throw new SafeImportError({
        code: 'UNSUPPORTED_FORMAT',
        message: 'Only public Facebook video links can be embedded.',
        messageAr: 'يمكن تضمين روابط فيديو Facebook العامة فقط.',
      });
    }
    const embedConfig = this.getEmbedConfiguration(url)!;
    const warnings = [
      'Facebook videos are added as authorized external embeds. Only public Facebook videos play without signing in.',
    ];
    return {
      ok: true,
      originalUrl: url.toString(),
      normalizedUrl: url.toString(),
      provider: 'facebook',
      providerName: 'Facebook Video',
      mediaType: 'video',
      storageStatus: 'external_embed',
      providerContentId: url.searchParams.get('v') || null,
      playbackStrategy: 'OFFICIAL_EMBED',
      compatibilityStatus: 'READY_TO_EMBED',
      canDownload: false,
      canEmbed: true,
      requiresAuth: false,
      title: 'Facebook Video',
      description: '',
      creator: '',
      thumbnailUrl: null,
      embedConfig,
      mimeType: 'video/facebook-embed',
      fileExt: '.embed',
      fileSizeBytes: null,
      durationMs: 0,
      width: 1280,
      height: 720,
      warnings,
      canEmbedFallback: true,
    };
  },

  async getPreview(url: URL) {
    const embed = this.getEmbedConfiguration(url);
    return { thumbnailUrl: null, embedUrl: embed?.embedUrl || null };
  },

  async importMedia(url: URL, options: ImportExecutionOptions): Promise<ProviderImportResult> {
    options.onProgress?.({ status: 'fetching_metadata', stageLabel: 'Preparing Facebook Video embed' });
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
      externalThumbnailUrl: null,
      mimeType: 'video/facebook-embed',
      fileExt: '.embed',
      durationMs: 0,
      width: 1280,
      height: 720,
      warnings: meta.warnings,
      sourceMetadata: {
        embedProviderName: 'Facebook Video',
        warnings: meta.warnings,
      },
    };
  },
};
