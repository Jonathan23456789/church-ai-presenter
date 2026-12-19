import fs from 'node:fs';
import path from 'node:path';
import type { EmbedConfiguration, MediaAnalysisResult } from '../../../src/shared/types';
import { classifyMediaType, inferCanonicalMimeType } from '../../../src/shared/mediaUtils';
import { safeFetchBuffer, SafeImportError, safeStreamToFile } from '../safeNetwork';
import type { ImportExecutionOptions, MediaProvider, ProviderAuthStatus, ProviderImportResult } from '../types';

function toOneDriveDownloadUrl(url: URL): string {
  const copy = new URL(url.toString());
  if (copy.hostname.toLowerCase().includes('onedrive.live.com') || copy.hostname.toLowerCase().endsWith('.sharepoint.com')) {
    copy.searchParams.set('download', '1');
  }
  return copy.toString();
}

export const onedriveProvider: MediaProvider = {
  id: 'onedrive',
  displayName: 'OneDrive / SharePoint',
  capabilities: {
    id: 'onedrive',
    displayName: 'OneDrive / SharePoint',
    supportsDownload: true,
    supportsEmbed: false,
    supportsMetadata: true,
    requiresAuthForPrivate: true,
    envVars: [{ name: 'ONEDRIVE_CLIENT_ID', configured: Boolean(process.env.ONEDRIVE_CLIENT_ID), optional: true }],
    notes: 'Supports direct download from publicly shared OneDrive links. Protected organization/SharePoint files require Microsoft Graph OAuth (ONEDRIVE_CLIENT_ID).',
  },

  canHandle(url: URL): boolean {
    const host = url.hostname.toLowerCase();
    return host === '1drv.ms' || host === 'onedrive.live.com' || host.endsWith('.sharepoint.com');
  },

  authenticate(): ProviderAuthStatus {
    const configured = Boolean(process.env.ONEDRIVE_CLIENT_ID);
    return {
      authenticated: configured,
      requiresAuthForPrivate: true,
      configuredEnvVars: configured ? ['ONEDRIVE_CLIENT_ID'] : [],
      missingEnvVars: configured ? [] : ['ONEDRIVE_CLIENT_ID'],
    };
  },

  async validate(url: URL) {
    return { valid: true, normalizedUrl: url.toString() };
  },

  getEmbedConfiguration(_url: URL): EmbedConfiguration | null {
    return null;
  },

  async getMetadata(url: URL): Promise<MediaAnalysisResult> {
    const dlUrl = toOneDriveDownloadUrl(url);
    const warnings = [
      'OneDrive/SharePoint downloads work only for publicly accessible links. Private links require Microsoft Graph authorization.',
    ];
    let title = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || 'OneDrive File');
    let contentType = '';
    let fileSizeBytes: number | null = null;

    try {
      const head = await safeFetchBuffer(dlUrl, { method: 'HEAD', timeoutMs: 8000 });
      if (head.status >= 200 && head.status < 300) {
        contentType = String(head.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        const cl = Number(head.headers['content-length'] || 0);
        if (Number.isFinite(cl) && cl > 0) fileSizeBytes = cl;
      }
    } catch {
      // safe fallback
    }

    const mediaType = classifyMediaType(title, contentType);
    const ext = path.extname(title).toLowerCase();

    const playbackStrategy =
      mediaType === 'image'
        ? 'IMAGE_VIEWER'
        : mediaType === 'pdf'
        ? 'PDF_VIEWER'
        : mediaType === 'presentation'
        ? 'PRESENTATION_VIEWER'
        : mediaType === 'video' || mediaType === 'audio'
        ? 'NATIVE_VIDEO'
        : 'EXTERNAL_BROWSER_FALLBACK';

    return {
      ok: true,
      originalUrl: url.toString(),
      normalizedUrl: url.toString(),
      provider: 'onedrive',
      providerName: 'OneDrive / SharePoint',
      mediaType,
      storageStatus: 'local',
      playbackStrategy,
      compatibilityStatus: mediaType ? 'READY_TO_IMPORT' : 'AUTHENTICATION_REQUIRED',
      canDownload: true,
      canEmbed: false,
      requiresAuth: false,
      title: title.replace(/\.[^.]+$/, '') || 'OneDrive File',
      description: '',
      creator: 'OneDrive',
      thumbnailUrl: null,
      embedConfig: null,
      mimeType: contentType || inferCanonicalMimeType(ext),
      fileExt: ext,
      fileSizeBytes,
      durationMs: 0,
      width: 0,
      height: 0,
      warnings,
    };
  },

  async getPreview(_url: URL) {
    return { thumbnailUrl: null, embedUrl: null };
  },

  async importMedia(url: URL, options: ImportExecutionOptions): Promise<ProviderImportResult> {
    const dlUrl = toOneDriveDownloadUrl(url);
    const tempPath = path.join(options.tempDir, `onedrive_${Date.now()}.bin`);
    options.onProgress?.({ status: 'downloading', stageLabel: 'Downloading shared OneDrive file' });

    const dl = await safeStreamToFile(dlUrl, tempPath, {
      maxBytes: options.maxBytes,
      onProgress: (bytesDownloaded, totalBytes) => {
        options.onProgress?.({
          status: 'downloading',
          stageLabel: 'Downloading from OneDrive',
          bytesDownloaded,
          totalBytes,
        });
      },
    });

    const contentType = String(dl.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (contentType.includes('text/html')) {
      fs.rmSync(tempPath, { force: true });
      throw new SafeImportError({
        code: 'PRIVATE_OR_AUTH_REQUIRED',
        message: 'OneDrive returned a sign-in or viewer page instead of the downloadable file. Share publicly or configure ONEDRIVE_CLIENT_ID.',
        messageAr: 'أرجع OneDrive صفحة تسجيل دخول بدلاً من الملف القابل للتنزيل.',
      });
    }

    const disp = String(dl.headers['content-disposition'] || '');
    const m = disp.match(/filename\s*=\s*"?([^";]+)"?/i);
    const filename = (m && m[1]) || decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || 'onedrive_media');
    const ext = path.extname(filename).toLowerCase();
    const mediaType = classifyMediaType(filename, contentType) || 'document';

    return {
      storageStatus: 'local',
      mediaType,
      title: filename.replace(/\.[^.]+$/, '') || 'OneDrive File',
      description: '',
      creator: 'OneDrive',
      sourceUrl: url.toString(),
      normalizedUrl: url.toString(),
      downloadedTempPath: tempPath,
      originalFilename: filename,
      mimeType: contentType || inferCanonicalMimeType(ext),
      fileExt: ext,
      warnings: [],
      sourceMetadata: { originalContentType: contentType },
    };
  },
};
