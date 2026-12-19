import path from 'node:path';
import type { EmbedConfiguration, MediaAnalysisResult } from '../../../src/shared/types';
import { classifyMediaType, inferCanonicalMimeType } from '../../../src/shared/mediaUtils';
import { safeFetchBuffer, SafeImportError, safeStreamToFile } from '../safeNetwork';
import type { ImportExecutionOptions, MediaProvider, ProviderAuthStatus, ProviderImportResult } from '../types';

function extractGoogleDriveFileId(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (host !== 'drive.google.com') return null;
  const pathMatch = url.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
  if (pathMatch) return pathMatch[1];
  const idParam = url.searchParams.get('id');
  if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) return idParam;
  return null;
}

function parseContentDispositionFilename(headerVal: string | undefined): string | null {
  if (!headerVal) return null;
  const utfMatch = headerVal.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utfMatch) {
    try {
      return decodeURIComponent(utfMatch[1].trim());
    } catch {
      return utfMatch[1].trim();
    }
  }
  const plainMatch = headerVal.match(/filename\s*=\s*"?([^";]+)"?/i);
  return plainMatch ? plainMatch[1].trim() : null;
}

export const googleDriveProvider: MediaProvider = {
  id: 'google_drive',
  displayName: 'Google Drive',
  capabilities: {
    id: 'google_drive',
    displayName: 'Google Drive',
    supportsDownload: true,
    supportsEmbed: true,
    supportsMetadata: true,
    requiresAuthForPrivate: true,
    envVars: [{ name: 'GOOGLE_DRIVE_API_KEY', configured: Boolean(process.env.GOOGLE_DRIVE_API_KEY), optional: true }],
    notes: 'Supports publicly shared Google Drive files ("Anyone with the link") for direct import or authorized /preview embed. Private files require Google sign-in and are never scraped.',
  },

  canHandle(url: URL): boolean {
    return url.hostname.toLowerCase() === 'drive.google.com';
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
    const id = extractGoogleDriveFileId(url);
    if (!id) {
      return {
        valid: false,
        normalizedUrl: url.toString(),
        errorCode: 'INVALID_URL' as const,
        errorMessage: 'Could not find a Google Drive file ID in this URL (use /file/d/<ID>/view or ?id=<ID>).',
        errorMessageAr: 'تعذر العثور على معرّف ملف Google Drive في هذا الرابط.',
      };
    }
    return { valid: true, normalizedUrl: `https://drive.google.com/file/d/${id}/view` };
  },

  getEmbedConfiguration(url: URL): EmbedConfiguration | null {
    const id = extractGoogleDriveFileId(url);
    if (!id) return null;
    return {
      embedUrl: `https://drive.google.com/file/d/${id}/preview`,
      provider: 'google_drive',
      providerName: 'Google Drive',
      viewerKind: 'embed_video',
      aspectRatio: '16:9',
      allowFullscreen: true,
      referrerPolicy: 'strict-origin-when-cross-origin',
    };
  },

  async getMetadata(url: URL): Promise<MediaAnalysisResult> {
    const id = extractGoogleDriveFileId(url);
    if (!id) {
      throw new SafeImportError({
        code: 'INVALID_URL',
        message: 'Invalid Google Drive file URL.',
        messageAr: 'رابط ملف Google Drive غير صالح.',
      });
    }
    const normalizedUrl = `https://drive.google.com/file/d/${id}/view`;
    const embedConfig = this.getEmbedConfiguration(url)!;
    const warnings: string[] = [];

    let title = `Google Drive File (${id.slice(0, 8)})`;
    let mimeType = '';
    let fileSizeBytes: number | null = null;
    let canDownload = true;

    const apiKey = process.env.GOOGLE_DRIVE_API_KEY?.trim();
    if (apiKey) {
      try {
        const metaUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=name,mimeType,size&key=${encodeURIComponent(apiKey)}`;
        const res = await safeFetchBuffer(metaUrl, { timeoutMs: 8000, maxBytes: 128 * 1024 });
        if (res.status === 200) {
          const data = JSON.parse(res.body.toString('utf8')) as { name?: string; mimeType?: string; size?: string };
          if (data.name) title = data.name;
          if (data.mimeType) mimeType = data.mimeType;
          if (data.size) fileSizeBytes = Number(data.size);
        } else if (res.status === 403 || res.status === 404) {
          canDownload = false;
          warnings.push('File may be private or restricted. Authorized preview embed is still available if you are signed in to Google.');
        }
      } catch {
        warnings.push('Could not query Google Drive metadata API; will attempt public download or embed fallback.');
      }
    } else {
      warnings.push('Only publicly shared Google Drive files can be downloaded directly without GOOGLE_DRIVE_API_KEY.');
    }

    const mediaType = classifyMediaType(title, mimeType) || 'video';
    const ext = path.extname(title).toLowerCase() || (mediaType === 'image' ? '.jpg' : mediaType === 'pdf' ? '.pdf' : mediaType === 'presentation' ? '.pptx' : '.mp4');

    const playbackStrategy = canDownload
      ? mediaType === 'image'
        ? 'IMAGE_VIEWER'
        : mediaType === 'pdf'
        ? 'PDF_VIEWER'
        : mediaType === 'presentation'
        ? 'PRESENTATION_VIEWER'
        : 'NATIVE_VIDEO'
      : 'AUTHORIZED_CLOUD_PREVIEW';
    const compatibilityStatus = canDownload ? 'READY_TO_IMPORT' : 'AUTHENTICATION_REQUIRED';

    return {
      ok: true,
      originalUrl: url.toString(),
      normalizedUrl,
      provider: 'google_drive',
      providerName: 'Google Drive',
      mediaType,
      storageStatus: canDownload ? 'local' : 'external_embed',
      providerContentId: id,
      playbackStrategy,
      compatibilityStatus,
      canDownload,
      canEmbed: true,
      requiresAuth: !canDownload,
      title,
      description: '',
      creator: 'Google Drive',
      thumbnailUrl: null,
      embedConfig,
      mimeType: mimeType || inferCanonicalMimeType(ext),
      fileExt: ext,
      fileSizeBytes,
      durationMs: 0,
      width: 0,
      height: 0,
      warnings,
      canEmbedFallback: true,
    };
  },

  async getPreview(url: URL) {
    const embed = this.getEmbedConfiguration(url);
    return { thumbnailUrl: null, embedUrl: embed?.embedUrl || null };
  },

  async importMedia(url: URL, options: ImportExecutionOptions): Promise<ProviderImportResult> {
    const id = extractGoogleDriveFileId(url);
    if (!id) {
      throw new SafeImportError({
        code: 'INVALID_URL',
        message: 'Invalid Google Drive file URL.',
        messageAr: 'رابط Google Drive غير صالح.',
      });
    }

    const embedConfig = this.getEmbedConfiguration(url)!;
    const normalizedUrl = `https://drive.google.com/file/d/${id}/view`;

    if (options.preferEmbed) {
      return {
        storageStatus: 'external_embed',
        mediaType: 'video',
        title: `Google Drive File (${id.slice(0, 8)})`,
        description: '',
        creator: 'Google Drive',
        sourceUrl: url.toString(),
        originalUrl: url.toString(),
        normalizedUrl,
        providerContentId: id,
        playbackStrategy: 'AUTHORIZED_CLOUD_PREVIEW',
        compatibilityStatus: 'READY_TO_EMBED',
        embedUrl: embedConfig.embedUrl,
        mimeType: 'text/html',
        fileExt: '.embed',
        warnings: ['Added as authorized Google Drive preview embed.'],
        sourceMetadata: { providerVideoId: id, embedProviderName: 'Google Drive' },
      };
    }

    options.onProgress?.({ status: 'downloading', stageLabel: 'Downloading permitted Google Drive file' });
    const apiKey = process.env.GOOGLE_DRIVE_API_KEY?.trim();
    const downloadUrl = apiKey
      ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media&key=${encodeURIComponent(apiKey)}`
      : `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`;

    const tempPath = path.join(options.tempDir, `gdrive_${Date.now()}_${id.slice(0, 8)}.bin`);
    const dl = await safeStreamToFile(downloadUrl, tempPath, {
      maxBytes: options.maxBytes,
      onProgress: (bytesDownloaded, totalBytes) => {
        options.onProgress?.({
          status: 'downloading',
          stageLabel: 'Downloading from Google Drive',
          bytesDownloaded,
          totalBytes,
        });
      },
    });

    const contentType = String(dl.headers['content-type'] || '').toLowerCase();
    if (contentType.includes('text/html')) {
      try { if (dl.bytesDownloaded >= 0) await import('node:fs').then((f) => f.rmSync(tempPath, { force: true })); } catch { /* ignore */ }
      throw new SafeImportError({
        code: 'PRIVATE_OR_AUTH_REQUIRED',
        message: 'Google Drive returned a login or virus-scan confirmation page instead of the raw file. Set the link to "Anyone with the link" or add it as an authorized embed preview.',
        messageAr: 'أرجع Google Drive صفحة تسجيل دخول أو تأكيد بدلاً من الملف المباشر. اجعل المشاركة عامة أو أضفه كمعاينة مضمنة.',
        canEmbedFallback: true,
      });
    }

    const headerFilename = parseContentDispositionFilename(String(dl.headers['content-disposition'] || ''));
    const filename = headerFilename || `gdrive_${id.slice(0, 8)}`;
    const mediaType = classifyMediaType(filename, contentType) || 'video';
    const ext = path.extname(filename).toLowerCase() || '';

    return {
      storageStatus: 'local',
      mediaType,
      title: filename.replace(/\.[^.]+$/, '') || `Google Drive File`,
      description: '',
      creator: 'Google Drive',
      sourceUrl: url.toString(),
      normalizedUrl,
      downloadedTempPath: tempPath,
      originalFilename: filename,
      mimeType: contentType.split(';')[0] || inferCanonicalMimeType(ext),
      fileExt: ext,
      warnings: [],
      sourceMetadata: { providerVideoId: id, originalContentType: contentType },
    };
  },
};
