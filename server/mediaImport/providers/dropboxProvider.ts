import fs from 'node:fs';
import path from 'node:path';
import type { EmbedConfiguration, MediaAnalysisResult } from '../../../src/shared/types';
import { classifyMediaType, inferCanonicalMimeType } from '../../../src/shared/mediaUtils';
import { safeFetchBuffer, SafeImportError, safeStreamToFile } from '../safeNetwork';
import type { ImportExecutionOptions, MediaProvider, ProviderAuthStatus, ProviderImportResult } from '../types';

function toDropboxDirectDownloadUrl(url: URL): string {
  const copy = new URL(url.toString());
  if (copy.hostname.toLowerCase() === 'www.dropbox.com' || copy.hostname.toLowerCase() === 'dropbox.com') {
    copy.searchParams.set('dl', '1');
    copy.searchParams.delete('raw');
  }
  return copy.toString();
}

function parseFilenameFromUrlOrHeader(url: URL, disposition: string | undefined): string {
  if (disposition) {
    const utfMatch = disposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
    if (utfMatch) {
      try { return decodeURIComponent(utfMatch[1].trim()); } catch { return utfMatch[1].trim(); }
    }
    const plain = disposition.match(/filename\s*=\s*"?([^";]+)"?/i);
    if (plain) return plain[1].trim();
  }
  const seg = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || 'dropbox_media');
  return seg || 'dropbox_media';
}

export const dropboxProvider: MediaProvider = {
  id: 'dropbox',
  displayName: 'Dropbox',
  capabilities: {
    id: 'dropbox',
    displayName: 'Dropbox',
    supportsDownload: true,
    supportsEmbed: false,
    supportsMetadata: true,
    requiresAuthForPrivate: true,
    envVars: [],
    notes: 'Supports public Dropbox shared links converted to direct download (dl=1). Private links requiring sign-in are rejected cleanly.',
  },

  canHandle(url: URL): boolean {
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    return host === 'dropbox.com' || host === 'dl.dropboxusercontent.com';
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
    return { valid: true, normalizedUrl: url.toString() };
  },

  getEmbedConfiguration(_url: URL): EmbedConfiguration | null {
    return null;
  },

  async getMetadata(url: URL): Promise<MediaAnalysisResult> {
    const dlUrl = toDropboxDirectDownloadUrl(url);
    const warnings: string[] = [];
    let filename = parseFilenameFromUrlOrHeader(url, undefined);
    let contentType = '';
    let fileSizeBytes: number | null = null;

    try {
      const head = await safeFetchBuffer(dlUrl, { method: 'HEAD', timeoutMs: 8000 });
      if (head.status >= 200 && head.status < 300) {
        contentType = String(head.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        const cl = Number(head.headers['content-length'] || 0);
        if (Number.isFinite(cl) && cl > 0) fileSizeBytes = cl;
        filename = parseFilenameFromUrlOrHeader(url, String(head.headers['content-disposition'] || ''));
        if (contentType.includes('text/html')) {
          warnings.push('Dropbox returned an HTML page; verify that this link is publicly shared.');
        }
      } else if (head.status === 401 || head.status === 403) {
        throw new SafeImportError({
          code: 'PRIVATE_OR_AUTH_REQUIRED',
          message: 'This Dropbox link is private or requires sign-in.',
          messageAr: 'رابط Dropbox خاص أو يتطلب تسجيل الدخول.',
        });
      }
    } catch (err) {
      if (err instanceof SafeImportError && err.code === 'PRIVATE_OR_AUTH_REQUIRED') throw err;
      warnings.push('Could not inspect Dropbox file headers ahead of time; will verify upon download.');
    }

    const mediaType = classifyMediaType(filename, contentType);
    const ext = path.extname(filename).toLowerCase();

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
      provider: 'dropbox',
      providerName: 'Dropbox',
      mediaType,
      storageStatus: 'local',
      playbackStrategy,
      compatibilityStatus: mediaType ? 'READY_TO_IMPORT' : 'UNSUPPORTED',
      canDownload: true,
      canEmbed: false,
      requiresAuth: false,
      title: filename.replace(/\.[^.]+$/, '') || 'Dropbox Media',
      description: '',
      creator: 'Dropbox',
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
    const dlUrl = toDropboxDirectDownloadUrl(url);
    const tempPath = path.join(options.tempDir, `dropbox_${Date.now()}.bin`);
    options.onProgress?.({ status: 'downloading', stageLabel: 'Downloading shared file from Dropbox' });

    const dl = await safeStreamToFile(dlUrl, tempPath, {
      maxBytes: options.maxBytes,
      onProgress: (bytesDownloaded, totalBytes) => {
        options.onProgress?.({
          status: 'downloading',
          stageLabel: 'Downloading from Dropbox',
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
        message: 'Dropbox returned a web/login page instead of the file. Ensure the link is publicly shared.',
        messageAr: 'أرجع Dropbox صفحة ويب أو تسجيل دخول بدلاً من الملف. تأكد من أن الرابط مشارك للجميع.',
      });
    }

    const filename = parseFilenameFromUrlOrHeader(url, String(dl.headers['content-disposition'] || ''));
    const ext = path.extname(filename).toLowerCase();
    const mediaType = classifyMediaType(filename, contentType) || 'video';

    return {
      storageStatus: 'local',
      mediaType,
      title: filename.replace(/\.[^.]+$/, '') || 'Dropbox Media',
      description: '',
      creator: 'Dropbox',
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
