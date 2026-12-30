// © 2026 Jonathan. All Rights Reserved.
// Automatic, cryptographically secure server-issued sessions for Churchly Production OS.
// NO login screens, PIN dialogs, passwords, or user accounts.
// Security model:
//  - Opaque 256-bit random session IDs stored strictly as SHA-256 hashes server-side.
//  - Delivered exclusively via HttpOnly cookie (SameSite=None; Secure; Partitioned on HTTPS, SameSite=Lax on local HTTP).
//  - Per-session CSRF token verified via timingSafeEqual on all cookie-authenticated mutations.
//  - Client-supplied x-studio-role headers are NEVER trusted to elevate or override privileges.
//  - Unauthenticated / missing / expired / revoked / forged sessions are rejected (401/403).
import crypto from 'node:crypto';
import type express from 'express';
import type http from 'node:http';
import type { BroadcastRoleKey } from '../src/shared/studioTypes';

export const SESSION_COOKIE_NAME = 'churchly_session';
export const CSRF_HEADER_NAME = 'x-studio-csrf';

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const RENEW_THRESHOLD_MS = 6 * 60 * 60 * 1000; // sliding renewal below 6h remaining
const CLEANUP_INTERVAL_MS = 15 * 60 * 1000;

export interface StudioServerSession {
  idHash: string;
  role: BroadcastRoleKey;
  actorName: string;
  csrfToken: string;
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
  revoked: boolean;
  userAgentHash: string;
}

const sessions = new Map<string, StudioServerSession>();
const revokedHashes = new Set<string>();

function hashSecret(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a || '', 'utf8');
  const bufB = Buffer.from(b || '', 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Periodic expired session pruning
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [k, s] of sessions.entries()) {
    if (s.revoked || s.expiresAt <= now) {
      sessions.delete(k);
    }
  }
  if (revokedHashes.size > 5000) {
    revokedHashes.clear();
  }
}, CLEANUP_INTERVAL_MS);
cleanupTimer.unref?.();

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function isHttpsRequest(req: http.IncomingMessage | express.Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (proto === 'https') return true;
  if ('secure' in req && Boolean((req as express.Request).secure)) return true;
  return Boolean((req.socket as { encrypted?: boolean } | undefined)?.encrypted);
}

function getExpectedHost(req: http.IncomingMessage | express.Request): string {
  const host = String(req.headers.host || '').trim().toLowerCase();
  const sanitize = (h: string) => (/^[a-z0-9.\-:\[\]]+$/.test(h) ? h : '');
  // Match getTrustedClientIp(): only trust X-Forwarded-Host when explicit proxy trust is enabled.
  if (process.env.CHURCHLY_TRUST_PROXY === '1') {
    const fwdHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
    return sanitize(fwdHost) || sanitize(host);
  }
  return sanitize(host);
}

/** True ONLY for direct local socket connections with no reverse-proxy forwarding header. */
export function isDirectLoopbackRequest(req: http.IncomingMessage | express.Request): boolean {
  const hasForwardedFor = Boolean(String(req.headers['x-forwarded-for'] || '').trim());
  if (hasForwardedFor) return false;
  const remote = String(req.socket?.remoteAddress || '');
  return remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
}

/**
 * Resolves the caller IP for rate limiting without trusting spoofable X-Forwarded-For headers
 * unless Express trust proxy or CHURCHLY_TRUST_PROXY=1 is explicitly enabled.
 */
export function getTrustedClientIp(req: express.Request): string {
  const trustProxy = Boolean(
    process.env.CHURCHLY_TRUST_PROXY === '1' || req.app?.get?.('trust proxy')
  );
  if (trustProxy) {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (fwd) return fwd;
  }
  return String(req.ip || req.socket?.remoteAddress || 'anon').trim() || 'anon';
}

export function isSameOriginOrTrustedLocal(req: http.IncomingMessage | express.Request): boolean {
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
  if (secFetchSite === 'cross-site') {
    return false;
  }

  const originRaw = String(req.headers.origin || '').trim();
  const expectedHost = getExpectedHost(req);

  if (originRaw) {
    try {
      const originHost = new URL(originRaw).host.toLowerCase();
      if (!expectedHost || originHost !== expectedHost) {
        return false;
      }
    } catch {
      return false;
    }
  }

  const refererRaw = String(req.headers.referer || '').trim();
  if (!originRaw && refererRaw && secFetchSite !== 'none') {
    try {
      const refHost = new URL(refererRaw).host.toLowerCase();
      if (expectedHost && refHost !== expectedHost) {
        // Allow trusted AI Studio preview/app wrapper document navigation into iframe
        const secFetchDest = String(req.headers['sec-fetch-dest'] || '').toLowerCase();
        const isDocNav = secFetchDest === 'document' || secFetchDest === 'iframe';
        const isTrustedWrapper =
          refHost.endsWith('.google.com') ||
          refHost.endsWith('.ai.studio') ||
          refHost.endsWith('.run.app');
        if (!(isDocNav && isTrustedWrapper)) {
          return false;
        }
      }
    } catch {
      return false;
    }
  }

  return true;
}

function isPrivateLanAddress(rawAddress: string): boolean {
  const addr = String(rawAddress || '').trim().toLowerCase();
  const normalized = addr.startsWith('::ffff:') ? addr.slice(7) : addr;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(normalized)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(normalized)) return true;
  const m172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(normalized);
  if (m172) {
    const octet = Number(m172[1]);
    if (octet >= 16 && octet <= 31) return true;
  }
  if (/^(fc|fd)[0-9a-f]{2}:/.test(normalized) || /^fe80:/.test(normalized)) return true;
  return false;
}

/**
 * True ONLY when the request originates from a server-verified trusted church booth boundary:
 *  - Direct loopback socket with no X-Forwarded-For header, OR
 *  - Direct private LAN socket when CHURCHLY_TRUST_PRIVATE_LAN === '1' (no X-Forwarded-For), OR
 *  - Explicit isolated single-booth deployment opt-in (CHURCHLY_SINGLE_BOOTH_MODE === '1').
 * Browser headers (Sec-Fetch-*, Origin, Referer, Host) NEVER confer booth trust.
 */
export function isTrustedBoothRequest(req: http.IncomingMessage | express.Request): boolean {
  if (process.env.CHURCHLY_SINGLE_BOOTH_MODE === '1') {
    return true;
  }
  if (isDirectLoopbackRequest(req)) {
    return true;
  }
  if (process.env.CHURCHLY_TRUST_PRIVATE_LAN === '1') {
    const hasForwardedFor = Boolean(String(req.headers['x-forwarded-for'] || '').trim());
    if (!hasForwardedFor && isPrivateLanAddress(String(req.socket?.remoteAddress || ''))) {
      return true;
    }
  }
  return false;
}

export interface AutoBootstrapPolicy {
  allow: boolean;
  role: BroadcastRoleKey;
  actorName: string;
  trustTier: 'trusted_local_booth' | 'external_read_only' | 'denied';
}

export function resolveAutoBootstrapPolicy(
  req: http.IncomingMessage | express.Request,
  mode: 'document' | 'api' = 'api'
): AutoBootstrapPolicy {
  const denied: AutoBootstrapPolicy = { allow: false, role: 'viewer', actorName: '', trustTier: 'denied' };
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
  const secFetchDest = String(req.headers['sec-fetch-dest'] || '').trim().toLowerCase();

  // Explicit cross-site non-document API calls are never allowed to bootstrap any session.
  if (secFetchSite === 'cross-site' && secFetchDest !== 'document' && secFetchDest !== 'iframe') {
    return denied;
  }

  // If Origin is supplied, it MUST strictly match the trusted expected host.
  const originRaw = String(req.headers.origin || '').trim();
  const expectedHost = getExpectedHost(req);
  if (originRaw) {
    try {
      const originHost = new URL(originRaw).host.toLowerCase();
      if (!expectedHost || originHost !== expectedHost) {
        return denied;
      }
    } catch {
      return denied;
    }
  }

  // Trusted local church booth (or explicitly configured private LAN / single-booth deployment):
  // preserves zero-login Director workflow with no login screen, PIN, or password UX.
  if (isTrustedBoothRequest(req)) {
    return {
      allow: true,
      role: 'director',
      actorName: 'Church Studio Operator',
      trustTier: 'trusted_local_booth',
    };
  }

  // Untrusted / proxied / external network clients NEVER receive Director privileges.
  // Allow only a restricted read-only viewer session for genuine same-origin browser navigation/API calls.
  if (mode === 'api') {
    if (secFetchSite === 'same-origin' && isSameOriginOrTrustedLocal(req)) {
      return {
        allow: true,
        role: 'viewer',
        actorName: 'External Read-Only Viewer',
        trustTier: 'external_read_only',
      };
    }
    if (originRaw && expectedHost && isSameOriginOrTrustedLocal(req)) {
      return {
        allow: true,
        role: 'viewer',
        actorName: 'External Read-Only Viewer',
        trustTier: 'external_read_only',
      };
    }
    return denied;
  }

  if (
    (secFetchSite === 'same-origin' ||
      secFetchSite === 'none' ||
      secFetchDest === 'document' ||
      secFetchDest === 'iframe') &&
    isSameOriginOrTrustedLocal(req)
  ) {
    return {
      allow: true,
      role: 'viewer',
      actorName: 'External Read-Only Viewer',
      trustTier: 'external_read_only',
    };
  }

  return denied;
}

/**
 * True ONLY when the request is allowed to bootstrap a privileged Director studio session.
 * Never returns true for unauthenticated external/proxied visitors based solely on browser headers.
 */
export function isTrustedBootstrapRequest(
  req: http.IncomingMessage | express.Request,
  mode: 'document' | 'api' = 'api'
): boolean {
  const policy = resolveAutoBootstrapPolicy(req, mode);
  return policy.allow && policy.role === 'director';
}

function buildCookieHeader(rawToken: string, maxAgeSec: number, https: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`,
  ];
  if (https) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

export function setSessionCookie(
  res: express.Response,
  rawToken: string,
  req: express.Request,
  maxAgeSec = Math.floor(SESSION_TTL_MS / 1000)
): void {
  res.setHeader('Set-Cookie', buildCookieHeader(rawToken, maxAgeSec, isHttpsRequest(req)));
}

export function clearSessionCookie(res: express.Response, req: express.Request): void {
  res.setHeader('Set-Cookie', buildCookieHeader('', 0, isHttpsRequest(req)));
}

export function createStudioSession(params: {
  role?: BroadcastRoleKey;
  actorName?: string;
  userAgent?: string;
}): { rawToken: string; session: StudioServerSession } {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const idHash = hashSecret(rawToken);
  const csrfToken = crypto.randomBytes(24).toString('base64url');
  const now = Date.now();
  const session: StudioServerSession = {
    idHash,
    role: params.role || 'viewer',
    actorName: String(params.actorName || 'Church Studio Operator').slice(0, 64),
    csrfToken,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
    lastSeenAt: now,
    revoked: false,
    userAgentHash: hashSecret(params.userAgent || ''),
  };
  sessions.set(idHash, session);
  return { rawToken, session };
}

export function validateStudioSessionToken(
  rawToken: string | undefined,
  opts?: { allowRenew?: boolean }
): StudioServerSession | null {
  if (!rawToken || rawToken.length < 20) return null;
  const idHash = hashSecret(rawToken);
  if (revokedHashes.has(idHash)) return null;
  const session = sessions.get(idHash);
  if (!session || session.revoked) return null;

  const now = Date.now();
  if (session.expiresAt <= now) {
    sessions.delete(idHash);
    return null;
  }

  session.lastSeenAt = now;
  if (opts?.allowRenew !== false && session.expiresAt - now < RENEW_THRESHOLD_MS) {
    session.expiresAt = now + SESSION_TTL_MS;
  }
  return session;
}

export function getStudioSessionFromRequest(
  req: http.IncomingMessage | express.Request
): StudioServerSession | null {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  return validateStudioSessionToken(rawToken);
}

export function rotateStudioSession(
  oldRawToken: string | undefined,
  userAgent?: string
): { rawToken: string; session: StudioServerSession } | null {
  const existing = validateStudioSessionToken(oldRawToken, { allowRenew: false });
  if (!existing) return null;
  revokeStudioSessionToken(oldRawToken);
  return createStudioSession({
    role: existing.role,
    actorName: existing.actorName,
    userAgent,
  });
}

export function revokeStudioSessionToken(rawToken: string | undefined): boolean {
  if (!rawToken) return false;
  const idHash = hashSecret(rawToken);
  const existing = sessions.get(idHash);
  if (existing) {
    existing.revoked = true;
    sessions.delete(idHash);
  }
  revokedHashes.add(idHash);
  return Boolean(existing);
}

/** Test-only helper for expiring a session cleanly inside automated test suites. */
export function expireStudioSessionForTest(rawToken: string): boolean {
  const idHash = hashSecret(rawToken);
  const existing = sessions.get(idHash);
  if (!existing) return false;
  existing.expiresAt = Date.now() - 1000;
  return true;
}

export function verifyCsrfForMutation(
  req: express.Request,
  session: StudioServerSession
): { ok: boolean; reason?: string } {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return { ok: true };
  }
  if (!isSameOriginOrTrustedLocal(req)) {
    return { ok: false, reason: 'Cross-origin state-changing request rejected.' };
  }
  const supplied = String(req.headers[CSRF_HEADER_NAME] || '').trim();
  if (!supplied || !timingSafeMatch(supplied, session.csrfToken)) {
    return { ok: false, reason: 'Missing or invalid CSRF token.' };
  }
  return { ok: true };
}

export function ensureAutoSessionCookieOnDocument(
  req: express.Request,
  res: express.Response
): StudioServerSession | null {
  const existing = getStudioSessionFromRequest(req);
  if (existing) return existing;
  const policy = resolveAutoBootstrapPolicy(req, 'document');
  if (!policy.allow) return null;
  const { rawToken, session } = createStudioSession({
    role: policy.role,
    actorName: policy.actorName,
    userAgent: String(req.headers['user-agent'] || ''),
  });
  setSessionCookie(res, rawToken, req);
  return session;
}

export function sanitizeSessionResponse(session: StudioServerSession) {
  return {
    authenticated: true,
    role: session.role,
    actorName: session.actorName,
    csrfToken: session.csrfToken,
    expiresAt: session.expiresAt,
    sessionIssuedBy: 'server' as const,
  };
}

export function sanitizeHostHeader(raw: string | string[] | undefined): string {
  const first = Array.isArray(raw) ? raw[0] || '' : raw || '';
  const cleaned = String(first).split(',')[0].trim();
  if (!cleaned || cleaned.length > 253) return '';
  if (!/^[a-z0-9.\-:\[\]]+$/i.test(cleaned)) return '';
  if (cleaned.startsWith('.') || cleaned.includes('..')) return '';
  return cleaned;
}

export function getSafeRequestBaseUrl(req: express.Request, fallbackHost = 'localhost:3000'): string {
  const proto = isHttpsRequest(req) ? 'https' : 'http';
  const fwdHost = sanitizeHostHeader(req.headers['x-forwarded-host']);
  const hdrHost = sanitizeHostHeader(req.get('host') || req.headers.host);
  const safeFallback = sanitizeHostHeader(fallbackHost) || 'localhost:3000';
  return `${proto}://${fwdHost || hdrHost || safeFallback}`;
}
