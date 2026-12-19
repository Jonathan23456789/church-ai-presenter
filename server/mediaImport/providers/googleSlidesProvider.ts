import type { EmbedConfiguration, MediaAnalysisResult } from '../../../src/shared/types';
import { SafeImportError } from '../safeNetwork';
import type { ImportExecutionOptions, MediaProvider, ProviderAuthStatus, ProviderImportResult } from '../types';

function extractGoogleSlidesId(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (host !== 'docs.google.com') return null;
  const m = url.pathname.match(/\/presentation\/d\/([a-zA-Z0-9_-]{10,})/);
  return m ? m[1] : null;
}

export const googleSlidesProvider: MediaProvider = {
  id: 'google_slides',
  displayName: 'Google Slides',
  capabilities: {
    id: 'google_slides',
    displayName: 'Google Slides',
    supportsDownload: false,
    supportsEmbed: true,
    supportsMetadata: false,
    requiresAuthForPrivate: true,
    envVars: [{ name: 'GOOGLE_DRIVE_API_KEY', configured: Boolean(process.env.GOOGLE_DRIVE_API_KEY), optional: true }],
    notes: 'Uses authorized Google Slides embed view for shared presentations ("Anyone with the link" or published to web). Private slides require Google account access.',
  },

  canHandle(url: URL): boolean {
    return url.hostname.toLowerCase() === 'docs.google.com' && url.pathname.includes('/presentation/');
  },

  authenticate(): ProviderAuthStatus {
    const hasKey = Boolean(process.env.GOOGLE_DRIVE_API_KEY);
    return {
      authenticated: true,
      requiresAuthForPrivate: true,
      configuredEnvVars: hasKey ? ['GOOGLE_DRIVE_API_KEY'] : [],
      missingEnvVars: hasKey ? [] : ['GOOGLE_DRIVE_API_KEY'],
    };
  },

  async validate(url: URL) {
    const id = extractGoogleSlidesId(url);
    if (!id) {
      return {
        valid: false,
        normalizedUrl: url.toString(),
        errorCode: 'INVALID_URL' as const,
        errorMessage: 'Could not extract a Google Slides presentation ID from this URL.',
        errorMessageAr: 'تعذر استخراج معرّف عرض Google Slides من هذا الرابط.',
      };
    }
    return { valid: true, normalizedUrl: `https://docs.google.com/presentation/d/${id}/view` };
  },

  getEmbedConfiguration(url: URL): EmbedConfiguration | null {
    const id = extractGoogleSlidesId(url);
    if (!id) return null;
    return {
      embedUrl: `https://docs.google.com/presentation/d/${id}/embed?start=false&loop=false&delayms=5000`,
      provider: 'google_slides',
      providerName: 'Google Slides',
      viewerKind: 'embed_presentation',
      aspectRatio: '16:9',
      allowFullscreen: true,
      referrerPolicy: 'strict-origin-when-cross-origin',
    };
  },

  async getMetadata(url: URL): Promise<MediaAnalysisResult> {
    const id = extractGoogleSlidesId(url);
    if (!id) {
      throw new SafeImportError({
        code: 'INVALID_URL',
        message: 'Invalid Google Slides URL.',
        messageAr: 'رابط Google Slides غير صالح.',
      });
    }
    const embedConfig = this.getEmbedConfiguration(url)!;
    return {
      ok: true,
      originalUrl: url.toString(),
      normalizedUrl: `https://docs.google.com/presentation/d/${id}/view`,
      provider: 'google_slides',
      providerName: 'Google Slides',
      mediaType: 'presentation',
      storageStatus: 'external_embed',
      providerContentId: id,
      playbackStrategy: 'AUTHORIZED_CLOUD_PREVIEW',
      compatibilityStatus: 'READY_TO_EMBED',
      canDownload: false,
      canEmbed: true,
      requiresAuth: false,
      title: `Google Slides Presentation`,
      description: '',
      creator: 'Google Slides',
      thumbnailUrl: null,
      embedConfig,
      mimeType: 'application/vnd.google-apps.presentation',
      fileExt: '.gslides',
      fileSizeBytes: null,
      durationMs: 0,
      width: 1280,
      height: 720,
      warnings: [
        'Ensure sharing is set to "Anyone with the link can view" or "Publish to web" for projector display.',
      ],
      canEmbedFallback: true,
    };
  },

  async getPreview(url: URL) {
    const embed = this.getEmbedConfiguration(url);
    return { thumbnailUrl: null, embedUrl: embed?.embedUrl || null };
  },

  async importMedia(url: URL, options: ImportExecutionOptions): Promise<ProviderImportResult> {
    options.onProgress?.({ status: 'fetching_metadata', stageLabel: 'Preparing Google Slides embed' });
    const meta = await this.getMetadata(url);
    return {
      storageStatus: 'external_embed',
      mediaType: 'presentation',
      title: meta.title,
      description: meta.description,
      creator: meta.creator,
      sourceUrl: meta.originalUrl,
      originalUrl: meta.originalUrl,
      normalizedUrl: meta.normalizedUrl,
      providerContentId: meta.providerContentId || null,
      playbackStrategy: 'AUTHORIZED_CLOUD_PREVIEW',
      compatibilityStatus: 'READY_TO_EMBED',
      embedUrl: meta.embedConfig!.embedUrl,
      externalThumbnailUrl: null,
      mimeType: 'application/vnd.google-apps.presentation',
      fileExt: '.gslides',
      width: 1280,
      height: 720,
      warnings: meta.warnings,
      sourceMetadata: {
        providerVideoId: meta.providerContentId || undefined,
        embedProviderName: 'Google Slides',
        warnings: meta.warnings,
      },
    };
  },
};
