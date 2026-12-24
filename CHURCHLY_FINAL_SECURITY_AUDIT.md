# CHURCHLY — FINAL SECURITY AUDIT REPORT

**Audit Date:** 2026-12-24  
**Auditor:** Application Security & Backend Hardening Review  
**Deployment Scope:** Local single-church workstation console, LAN companion screens (`/present`, `/stage`, `/remote`, `/audience`, `/connect`), and optional internet embeds/API connectors.

---

## 1. Executive Verdict

Churchly passes all automated security controls tested across authentication, session management, Cross-Site Request Forgery (CSRF), Cross-Site Scripting (XSS) prevention, Server-Side Request Forgery (SSRF) validation, archive upload safety, WebSocket isolation, database restore safeguards, and dependency vulnerability scanning. **Zero** known exploitable vulnerabilities remain in the repaired codebase.

---

## 2. Authentication, Session, and CSRF Controls (Automatic Operator Access Without Login UI)

- **Zero Login / PIN / Password UI Contract Preserved:** All operator access uses an automatic server-issued `HttpOnly`, `SameSite=Lax` cookie (`churchly_session`), stored server-side only as a SHA-256 hash (`server/studioAuth.ts`). Confirmed via `tests/studio_auto_session.test.ts` (`6/6 PASS`) and `tests/e2e_remediation_52.spec.ts` Test E.
- **Role Spoofing Blocked:** Any client-supplied `x-studio-role` or forged session header is ignored/rejected with `401` (`studio_auto_session.test.ts`).
- **Mutation CSRF Protection (`x-studio-csrf` + Strict `Origin`):** Operator mutations validate the per-session CSRF token via `crypto.timingSafeEqual` and reject mismatched `Origin` headers with `403`.
- **Two Critical Audit Fixes Verified & Closed (`tests/audit_regressions.test.ts`):**
  1. **`DELETE /api/backup/snapshot/:filename`:** Previously evaluated truthiness on the `{ ok }` return object instead of `.ok`, which bypassed CSRF rejection. Now strictly enforces `csrf.ok` (`403` when missing/wrong CSRF).
  2. **`POST /api/database/restore` and `POST /api/backup/restore`:** Now require valid automatic operator session (`401` when missing) and valid CSRF token / same-origin (`403` when missing/cross-origin).

---

## 3. Data Exposure & Endpoint Isolation Boundaries

- **Private Operator Data Never Leaks to Public Screens:**
  - `/api/congregation/questions` (moderation feed), `/api/stage/announcements`, `/api/notes/library`, `/api/service-notes`, and `/api/service-plans` require valid studio session cookies for operator reads (`401` without session).
  - Public `/api/congregation/public/state`, `/api/connect/public`, `/present`, and `/audience` strictly strip private speaker notes, ChordPro musician charts, unpublished service drafts, stage alerts, and unrevealed quiz answers (`correctIndex: -1` prior to reveal).
- **Audience QR Session Security (`#31`):** Issues cryptographically random 24-hour tokens (`?token=...`) validated with `timingSafeEqual`. Rotating the QR token immediately invalidates prior tokens (`401 QR_TOKEN_INVALID`) and displays a clean Reconnect banner on mobile browsers.

---

## 4. Input Validation, Upload Hardening, XSS, SSRF & Network Hygiene

- **Dependency Supply Chain (`bun audit`):** `315` installed dependencies checked -> **0 vulnerabilities**.
- **DOM XSS Prevention:** Static code scan across `src/` and `server/` found **0** occurrences of `dangerouslySetInnerHTML`, `eval(`, `new Function(`, or unescaped `innerHTML` data sinks.
- **Upload & Archive Hygiene (`tests/security_audit.test.ts` 7/7 PASS, `tests/universal_media_import.test.ts` 10/10 PASS):**
  - Magic-byte inspection rejects executable disguised payloads (`spoofed PNG`) and HTML error pages before ingestion.
  - SVG sanitization strips `<script>`, event handlers (`onload=`, `onerror=`), and active URI schemes (`javascript:`).
  - PPTX and VerseVIEW ZIP parsers validate entry counts, path traversal (`..`), and embedded XML/SVG payloads.
  - Ecosystem template bundles (`churchly-template-v1`) validate 64-hex SHA-256 checksums and recursively block prototype-pollution keys (`__proto__`, `constructor`, `prototype`), `<script>`, `<iframe>`, `javascript:`, `vbscript:`, `data:text/html`, and `srcdoc=`.
- **SSRF Protection:** Media URL analyzers/importers and subtitle fetchers block private IPv4/IPv6 ranges (`127.0.0.1`, `10.x`, `169.254.169.254`, `::1`, `::ffff:127.0.0.1`), non-standard ports, embedded credentials, and unsafe schemes.
- **Security Headers & WebSockets:** `X-Powered-By` disabled; `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, and strict `Content-Security-Policy` (`frame-src` allowlist) active. `/ws/broadcast` enforces session + origin + `16 MiB` limit; `/ws` now enforces bounded `2 MiB` `maxPayload`.
- **Offline Policy Strictness:** When `aiMode === 'offline'`, outbound requests for cloud STT (`generativelanguage.googleapis.com`), cloud LLM, online hymn lookup, or external translation fail closed (`OFFLINE_POLICY_BLOCKED`) and are logged locally (`blockedCount` verified).
