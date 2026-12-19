import dns from 'node:dns/promises';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import type { MediaImportErrorCode } from '../../src/shared/types';

export const DEFAULT_IMPORT_TIMEOUT_MS = 15_000;
export const DEFAULT_DOWNLOAD_TIMEOUT_MS = 120_000;
export const MAX_REDIRECT_HOPS = 5;
export const MAX_METADATA_BYTES = 2 * 1024 * 1024; // 2 MB cap for HTML/oEmbed/HEAD JSON

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'access_token',
  'auth',
  'authorization',
  'key',
  'api_key',
  'apikey',
  'sig',
  'signature',
  'password',
  'secret',
  'x-amz-signature',
  'x-amz-credential',
  'x-amz-security-token',
  'expires',
]);

export class SafeImportError extends Error {
  code: MediaImportErrorCode;
  messageAr: string;
  canEmbedFallback: boolean;
  httpStatus?: number;

  constructor(params: {
    code: MediaImportErrorCode;
    message: string;
    messageAr?: string;
    canEmbedFallback?: boolean;
    httpStatus?: number;
  }) {
    super(params.message);
    this.name = 'SafeImportError';
    this.code = params.code;
    this.messageAr = params.messageAr || params.message;
    this.canEmbedFallback = Boolean(params.canEmbedFallback);
    this.httpStatus = params.httpStatus;
  }
}

export function isIpPrivateOrReserved(ipRaw: string): boolean {
  const clean = (ipRaw || '').trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (!clean) return true;

  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // RFC1918
    if (a === 127) return true; // Loopback
    if (a === 169 && b === 254) return true; // Link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
    if (a === 192 && b === 168) return true; // RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  // Unwrap IPv4-mapped IPv6 dotted (::ffff:127.0.0.1) or compact hex (::ffff:7f00:1)
  if (clean.startsWith('::ffff:')) {
    const tail = clean.slice('::ffff:'.length);
    if (net.isIPv4(tail)) {
      return isIpPrivateOrReserved(tail);
    }
    const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isIpPrivateOrReserved(v4);
    }
    return true;
  }

  return (
    clean === '::1' ||
    clean === '::' ||
    clean.startsWith('fc') ||
    clean.startsWith('fd') ||
    clean.startsWith('fe80:') ||
    clean.startsWith('fe80::') ||
    clean.startsWith('fe9') ||
    clean.startsWith('fea') ||
    clean.startsWith('feb') ||
    clean.startsWith('ff')
  );
}

export function redactUrlForLogging(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    for (const key of Array.from(u.searchParams.keys())) {
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
        u.searchParams.set(key, '[REDACTED]');
      }
    }
    u.username = '';
    u.password = '';
    return u.toString();
  } catch {
    return '[invalid-url]';
  }
}

export interface ValidatedTarget {
  url: URL;
  pinnedAddress: string;
  pinnedFamily: 4 | 6;
}

export async function validateAndResolveSafeUrl(rawUrl: string): Promise<ValidatedTarget> {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    throw new SafeImportError({
      code: 'INVALID_URL',
      message: 'Please enter a valid http:// or https:// URL.',
      messageAr: 'يرجى إدخال رابط http:// أو https:// صالح.',
    });
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new SafeImportError({
      code: 'INVALID_URL',
      message: 'The URL format is invalid.',
      messageAr: 'صيغة الرابط غير صالحة.',
    });
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new SafeImportError({
      code: 'SSRF_BLOCKED',
      message: 'Only http:// and https:// URLs are permitted.',
      messageAr: 'يُسمح فقط بروابط http:// و https://.',
    });
  }

  if (parsed.username || parsed.password) {
    throw new SafeImportError({
      code: 'SSRF_BLOCKED',
      message: 'URLs containing embedded credentials are blocked.',
      messageAr: 'تم حظر الروابط التي تحتوي على بيانات اعتماد مدمجة.',
    });
  }

  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new SafeImportError({
      code: 'SSRF_BLOCKED',
      message: 'Only standard HTTP/HTTPS ports (80 and 443) are allowed.',
      messageAr: 'يُسمح فقط بالمنافذ القياسية (80 و 443).',
    });
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    throw new SafeImportError({
      code: 'SSRF_BLOCKED',
      message: 'Access to localhost or internal network hosts is blocked.',
      messageAr: 'تم حظر الوصول إلى الشبكة المحلية أو العناوين الداخلية.',
    });
  }

  if (net.isIP(host)) {
    if (isIpPrivateOrReserved(host)) {
      throw new SafeImportError({
        code: 'SSRF_BLOCKED',
        message: 'Access to private, loopback, or reserved IP addresses is blocked.',
        messageAr: 'تم حظر الوصول إلى عناوين IP الخاصة أو المحلية.',
      });
    }
    return {
      url: parsed,
      pinnedAddress: host,
      pinnedFamily: net.isIPv6(host) ? 6 : 4,
    };
  }

  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await dns.lookup(host, { all: true });
  } catch {
    throw new SafeImportError({
      code: 'NETWORK_ERROR',
      message: `Could not resolve hostname "${host}". Check your internet connection or URL.`,
      messageAr: `تعذر الوصول إلى النطاق "${host}". تحقق من الرابط أو الاتصال بالإنترنت.`,
    });
  }

  if (!resolved.length || resolved.some((r) => isIpPrivateOrReserved(r.address))) {
    throw new SafeImportError({
      code: 'SSRF_BLOCKED',
      message: 'Target hostname resolves to a private or restricted IP address.',
      messageAr: 'النطاق المستهدف يشير إلى عنوان IP خاص أو محظور.',
    });
  }

  const chosen = resolved[0];
  return {
    url: parsed,
    pinnedAddress: chosen.address,
    pinnedFamily: chosen.family === 6 ? 6 : 4,
  };
}

/**
 * Node http/https request bound directly to the validated pinned IP address,
 * eliminating TOCTOU DNS rebinding vulnerabilities.
 */
function openPinnedRequest(
  target: ValidatedTarget,
  options: {
    method: 'GET' | 'HEAD';
    headers?: Record<string, string>;
    timeoutMs: number;
  }
): Promise<http.IncomingMessage> {
  const isHttps = target.url.protocol === 'https:';
  const transport = isHttps ? https : http;
  const reqOptions: https.RequestOptions = {
    protocol: target.url.protocol,
    hostname: target.url.hostname.replace(/^\[|\]$/g, ''),
    port: target.url.port || (isHttps ? 443 : 80),
    path: `${target.url.pathname}${target.url.search}`,
    method: options.method,
    headers: {
      'User-Agent': 'ChurchlyMediaImporter/1.0 (+https://churchly.local)',
      Accept: '*/*',
      ...options.headers,
    },
    timeout: options.timeoutMs,
    // Bind socket DNS lookup strictly to the previously verified public IP
    lookup: (_hostname, _opts, cb) => {
      cb(null, target.pinnedAddress, target.pinnedFamily);
    },
  };

  return new Promise((resolve, reject) => {
    const req = transport.request(reqOptions, (res) => resolve(res));
    req.on('timeout', () => {
      req.destroy(
        new SafeImportError({
          code: 'NETWORK_ERROR',
          message: 'Connection timed out while contacting the media host.',
          messageAr: 'انتهت مهلة الاتصال بالخادم المستضيف للملف.',
        })
      );
    });
    req.on('error', (err) => {
      if (err instanceof SafeImportError) {
        reject(err);
      } else {
        reject(
          new SafeImportError({
            code: 'NETWORK_ERROR',
            message: `Network error: ${err.message}`,
            messageAr: `خطأ في الشبكة: ${err.message}`,
          })
        );
      }
    });
    req.end();
  });
}

export interface SafeHttpResponse {
  finalUrl: string;
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

export async function safeFetchBuffer(
  rawUrl: string,
  options?: {
    method?: 'GET' | 'HEAD';
    headers?: Record<string, string>;
    timeoutMs?: number;
    maxBytes?: number;
  }
): Promise<SafeHttpResponse> {
  const method = options?.method || 'GET';
  const timeoutMs = options?.timeoutMs || DEFAULT_IMPORT_TIMEOUT_MS;
  const maxBytes = options?.maxBytes || MAX_METADATA_BYTES;

  let currentUrl = rawUrl;
  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    const target = await validateAndResolveSafeUrl(currentUrl);
    const res = await openPinnedRequest(target, {
      method,
      headers: options?.headers,
      timeoutMs,
    });
    const status = res.statusCode || 0;

    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      if (hop === MAX_REDIRECT_HOPS) {
        throw new SafeImportError({
          code: 'NETWORK_ERROR',
          message: 'Too many redirects while resolving the media URL.',
          messageAr: 'تم تجاوز الحد الأقصى لعمليات إعادة التوجيه.',
        });
      }
      currentUrl = new URL(res.headers.location, currentUrl).toString();
      continue;
    }

    if (method === 'HEAD') {
      res.resume();
      return {
        finalUrl: target.url.toString(),
        status,
        headers: res.headers,
        body: Buffer.alloc(0),
      };
    }

    const declaredLen = Number(res.headers['content-length'] || 0);
    if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
      res.destroy();
      throw new SafeImportError({
        code: 'FILE_TOO_LARGE',
        message: `Response exceeds the maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
        messageAr: 'حجم الاستجابة يتجاوز الحد الأقصى المسموح به.',
      });
    }

    const chunks: Buffer[] = [];
    let total = 0;
    await new Promise<void>((resolve, reject) => {
      res.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > maxBytes) {
          res.destroy();
          reject(
            new SafeImportError({
              code: 'FILE_TOO_LARGE',
              message: 'Response exceeded allowed size limit during download.',
              messageAr: 'تجاوز حجم الملف الحد الأقصى أثناء التنزيل.',
            })
          );
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => resolve());
      res.on('error', (err) =>
        reject(
          new SafeImportError({
            code: 'NETWORK_ERROR',
            message: err.message,
            messageAr: `انقطع التنزيل: ${err.message}`,
          })
        )
      );
    });

    return {
      finalUrl: target.url.toString(),
      status,
      headers: res.headers,
      body: Buffer.concat(chunks),
    };
  }

  throw new SafeImportError({
    code: 'NETWORK_ERROR',
    message: 'Too many redirects.',
    messageAr: 'عدد كبير جداً من عمليات إعادة التوجيه.',
  });
}

export async function safeStreamToFile(
  rawUrl: string,
  destFilePath: string,
  options: {
    maxBytes: number;
    timeoutMs?: number;
    headers?: Record<string, string>;
    onProgress?: (bytesDownloaded: number, totalBytes: number | null) => void;
  }
): Promise<{
  finalUrl: string;
  status: number;
  headers: http.IncomingHttpHeaders;
  bytesDownloaded: number;
  totalBytes: number | null;
}> {
  const timeoutMs = options.timeoutMs || DEFAULT_DOWNLOAD_TIMEOUT_MS;
  fs.mkdirSync(path.dirname(destFilePath), { recursive: true });

  let currentUrl = rawUrl;
  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    const target = await validateAndResolveSafeUrl(currentUrl);
    const res = await openPinnedRequest(target, {
      method: 'GET',
      headers: options.headers,
      timeoutMs,
    });
    const status = res.statusCode || 0;

    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      if (hop === MAX_REDIRECT_HOPS) {
        throw new SafeImportError({
          code: 'NETWORK_ERROR',
          message: 'Too many redirects while downloading media.',
          messageAr: 'عدد كبير جداً من عمليات إعادة التوجيه أثناء التنزيل.',
        });
      }
      currentUrl = new URL(res.headers.location, currentUrl).toString();
      continue;
    }

    if (status === 401 || status === 403) {
      res.resume();
      throw new SafeImportError({
        code: 'PRIVATE_OR_AUTH_REQUIRED',
        message: 'This resource is private or requires authentication to download.',
        messageAr: 'هذا المحتوى خاص أو يتطلب تسجيل الدخول لتنزيله.',
        httpStatus: status,
      });
    }
    if (status === 404 || status === 410) {
      res.resume();
      throw new SafeImportError({
        code: 'NOT_FOUND_OR_EXPIRED',
        message: 'The link appears to be broken, removed, or expired.',
        messageAr: 'يبدو أن الرابط غير موجود أو تم حذفه أو انتهت صلاحيته.',
        httpStatus: status,
      });
    }
    if (status < 200 || status >= 300) {
      res.resume();
      throw new SafeImportError({
        code: 'NETWORK_ERROR',
        message: `Media host returned HTTP ${status}.`,
        messageAr: `أرجع الخادم رمز خطأ HTTP ${status}.`,
        httpStatus: status,
      });
    }

    const declaredLenRaw = Number(res.headers['content-length'] || 0);
    const totalBytes = Number.isFinite(declaredLenRaw) && declaredLenRaw > 0 ? declaredLenRaw : null;
    if (totalBytes && totalBytes > options.maxBytes) {
      res.destroy();
      throw new SafeImportError({
        code: 'FILE_TOO_LARGE',
        message: `File size (${Math.round(totalBytes / (1024 * 1024))} MB) exceeds the 500 MB limit.`,
        messageAr: 'حجم الملف يتجاوز الحد الأقصى المسموح (500 ميجابايت).',
      });
    }

    const ws = fs.createWriteStream(destFilePath);
    let bytesDownloaded = 0;
    let lastEmit = 0;

    try {
      await new Promise<void>((resolve, reject) => {
        res.on('data', (chunk: Buffer) => {
          bytesDownloaded += chunk.length;
          if (bytesDownloaded > options.maxBytes) {
            res.destroy();
            ws.destroy();
            reject(
              new SafeImportError({
                code: 'FILE_TOO_LARGE',
                message: 'Downloaded file exceeded the 500 MB limit.',
                messageAr: 'تجاوز الملف المنزّل حد 500 ميجابايت.',
              })
            );
            return;
          }
          const ok = ws.write(chunk);
          if (!ok) {
            res.pause();
            ws.once('drain', () => res.resume());
          }
          const now = Date.now();
          if (options.onProgress && now - lastEmit >= 200) {
            lastEmit = now;
            options.onProgress(bytesDownloaded, totalBytes);
          }
        });
        res.on('end', () => {
          ws.end(() => resolve());
        });
        res.on('error', (err) => {
          ws.destroy();
          reject(
            new SafeImportError({
              code: 'NETWORK_ERROR',
              message: `Download interrupted: ${err.message}`,
              messageAr: `انقطع تنزيل الملف: ${err.message}`,
            })
          );
        });
        ws.on('error', (err) => {
          res.destroy();
          reject(
            new SafeImportError({
              code: 'STORAGE_ERROR',
              message: `Failed writing downloaded file: ${err.message}`,
              messageAr: `تعذر حفظ الملف على القرص: ${err.message}`,
            })
          );
        });
      });

      options.onProgress?.(bytesDownloaded, totalBytes);
      return {
        finalUrl: target.url.toString(),
        status,
        headers: res.headers,
        bytesDownloaded,
        totalBytes,
      };
    } catch (err) {
      if (fs.existsSync(destFilePath)) {
        try { fs.unlinkSync(destFilePath); } catch { /* ignore */ }
      }
      throw err;
    }
  }

  throw new SafeImportError({
    code: 'NETWORK_ERROR',
    message: 'Too many redirects.',
    messageAr: 'عدد كبير جداً من عمليات إعادة التوجيه.',
  });
}

/**
 * Simple in-memory sliding-window rate limiter keyed by client IP.
 */
export function createSlidingWindowRateLimiter(params: { windowMs: number; maxRequests: number }) {
  const buckets = new Map<string, number[]>();

  return function checkRateLimit(clientKey: string): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    const cutoff = now - params.windowMs;
    const prev = buckets.get(clientKey) || [];
    const recent = prev.filter((ts) => ts > cutoff);

    if (recent.length >= params.maxRequests) {
      const oldest = recent[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + params.windowMs - now) / 1000));
      buckets.set(clientKey, recent);
      return { allowed: false, retryAfterSec };
    }

    recent.push(now);
    buckets.set(clientKey, recent);

    // Opportunistic pruning so map stays bounded
    if (buckets.size > 500) {
      for (const [k, arr] of buckets.entries()) {
        if (!arr.some((ts) => ts > cutoff)) buckets.delete(k);
      }
    }

    return { allowed: true, retryAfterSec: 0 };
  };
}
