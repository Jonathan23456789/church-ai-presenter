import path from 'node:path';
import type { EmbedConfiguration, MediaAnalysisResult } from '../../../src/shared/types';
import { classifyMediaType, inferCanonicalMimeType } from '../../../src/shared/mediaUtils';
import { safeFetchBuffer, SafeImportError, safeStreamToFile } from '../safeNetwork';
import type { ImportExecutionOptions, MediaProvider, ProviderAuthStatus, ProviderImportResult } from '../types';

function extractFilename(url: URL, contentDisposition: string | undefined): string {
  if (contentDisposition) {
    const utfMatch = contentDisposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
    if (utfMatch) {
      try { return decodeURIComponent(utfMatch[1].trim()); } catch { return utfMatch[1].trim(); }
    }
    const plain = contentDisposition.match(/filename\s*=\s*"?([^";]+)"?/i);
    if (plain) return plain[1].trim();
  }
  const seg = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '');
  return seg || 'imported_media';
}

export const directUrlProvider: MediaProvider = {
  id: 'direct',
  displayName: 'Direct Media URL',
  capabilities: {
    id: 'direct',
    displayName: 'Direct Media URL',
    supportsDownload: true,
    supportsEmbed: false,
    supportsMetadata: true,
    requiresAuthForPrivate: false,
    envVars: [],
    notes: 'Imports permitted direct HTTP/HTTPS URLs pointing to videos, images, audio, PDFs, PPTX/PPT presentations, or DOCX documents with strict SSRF and magic-byte validation.',
  },

  canHandle(_url: URL): boolean {
    return true; // Fallback provider after specialized platform adapters
  },

  authenticate(): ProviderAuthStatus {
    return {
      authenticated: true,
      requiresAuthForPrivate: false,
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
    let contentType = '';
    let fileSizeBytes: number | null = null;
    let filename = extractFilename(url, undefined);
    const warnings: string[] = [];

    // Probe HEAD first (fast, zero payload)
    let headOk = false;
    try {
      const head = await safeFetchBuffer(url.toString(), { method: 'HEAD', timeoutMs: 10_000 });
      if (head.status === 401 || head.status === 403) {
        throw new SafeImportError({
          code: 'PRIVATE_OR_AUTH_REQUIRED',
          message: 'This direct URL requires authentication or denied access (HTTP ' + head.status + ').',
          messageAr: `الرابط يتطلب تسجيل الدخول أو يرفض الوصول (HTTP ${head.status}).`,
        });
      }
      if (head.status === 404 || head.status === 410) {
        throw new SafeImportError({
          code: 'NOT_FOUND_OR_EXPIRED',
          message: 'The target file was not found or the link has expired.',
          messageAr: 'الملف غير موجود أو انتهت صلاحية الرابط.',
        });
      }
      if (head.status >= 200 && head.status < 300) {
        headOk = true;
        contentType = String(head.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        const cl = Number(head.headers['content-length'] || 0);
        if (Number.isFinite(cl) && cl > 0) fileSizeBytes = cl;
        filename = extractFilename(url, String(head.headers['content-disposition'] || ''));
      }
    } catch (err) {
      if (err instanceof SafeImportError && (err.code === 'SSRF_BLOCKED' || err.code === 'PRIVATE_OR_AUTH_REQUIRED' || err.code === 'NOT_FOUND_OR_EXPIRED')) {
        throw err;
      }
      warnings.push('Server did not answer HEAD metadata check; content type will be verified during download.');
    }

    if (headOk && contentType === 'text/html') {
      throw new SafeImportError({
        code: 'UNSUPPORTED_PLATFORM',
        message: 'This URL points to a web page (text/html) rather than a direct media file or supported platform.',
        messageAr: 'هذا الرابط يشير إلى صفحة ويب عادية وليس إلى ملف وسائط مباشر أو منصة مدعومة.',
      });
    }

    const mediaType = classifyMediaType(filename, contentType);
    const ext = path.extname(filename).toLowerCase();

    if (headOk && !mediaType) {
      throw new SafeImportError({
        code: 'UNSUPPORTED_FORMAT',
        message: `Unsupported content type "${contentType || ext || 'unknown'}". Supported: video, image, audio, PDF, PPTX/PPT, DOCX.`,
        messageAr: `صيغة الملف "${contentType || ext || 'غير معروفة'}" غير مدعومة حالياً.`,
      });
    }

    if (ext === '.m3u8' || ext === '.mpd') {
      warnings.push(
        'Adaptive streaming playlists (HLS/DASH) are not natively downloaded as single files; use a direct MP4/WebM URL or an official embed.'
      );
    }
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
      provider: 'direct',
      providerName: 'Direct Media URL',
      mediaType,
      storageStatus: 'local',
      playbackStrategy,
      compatibilityStatus: mediaType ? 'READY_TO_IMPORT' : 'UNSUPPORTED',
      canDownload: true,
      canEmbed: false,
      requiresAuth: false,
      title: filename.replace(/\.[^.]+$/, '') || url.hostname,
      description: '',
      creator: url.hostname,
      thumbnailUrl: mediaType === 'image' ? url.toString() : null,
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

  async getPreview(url: URL) {
    const ext = path.extname(url.pathname).toLowerCase();
    const isImg = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext);
    return { thumbnailUrl: isImg ? url.toString() : null, embedUrl: null };
  },

  async importMedia(url: URL, options: ImportExecutionOptions): Promise<ProviderImportResult> {
    const tempPath = path.join(options.tempDir, `direct_${Date.now()}.bin`);
    options.onProgress?.({ status: 'downloading', stageLabel: 'Downloading file securely' });

    const dl = await safeStreamToFile(url.toString(), tempPath, {
      maxBytes: options.maxBytes,
      onProgress: (bytesDownloaded, totalBytes) => {
        options.onProgress?.({
          status: 'downloading',
          stageLabel: 'Downloading media file',
          bytesDownloaded,
          totalBytes,
        });
      },
    });

    const contentType = String(dl.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const filename = extractFilename(url, String(dl.headers['content-disposition'] || ''));
    const ext = path.extname(filename).toLowerCase();
    const mediaType = classifyMediaType(filename, contentType) || 'document';

    return {
      storageStatus: 'local',
      mediaType,
      title: filename.replace(/\.[^.]+$/, '') || url.hostname,
      description: '',
      creator: url.hostname,
      sourceUrl: url.toString(),
      normalizedUrl: dl.finalUrl || url.toString(),
      downloadedTempPath: tempPath,
      originalFilename: filename,
      mimeType: contentType || inferCanonicalMimeType(ext),
      fileExt: ext,
      warnings: [],
      sourceMetadata: { originalContentType: contentType },
    };
  },
};
