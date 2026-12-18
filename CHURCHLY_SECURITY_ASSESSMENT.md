# Churchly — Security Assessment Report

**Date:** 2026-12-18  
**Methodology:** Static & dynamic security code review (`securecoder-persona` baseline + OWASP ASVS/Top 10 categories), live HTTP/WebSocket exploit probing (`tests/api_security_load.test.ts`, `tests/security_audit.test.ts`), and dependency vulnerability audit (`bun audit`).  
**Honesty Note:** `semgrep`, `trivy`, and `OWASP ZAP` CLI binaries are not installed in this Linux container (`BLOCKED` due to tool absence); security findings below are backed by direct source inspection, `bun audit`, and live automated HTTP/WS PoC tests executed against the running server on port `3000`.

---

## 1. Security Posture Summary

- **Dependency Supply Chain (`bun audit`):** `0` known vulnerabilities across `313` audited lockfile packages (`bun v1.4.5`).
- **Authentication & Authorization Controls:**
  - Live Studio actions enforce PIN-verified `operator` / `director` roles (`x-studio-role` / `x-studio-pin` via `studio_roles` table) when configured, denying `viewer` uploads with `HTTP 403` and deleting unaccepted multipart temp files immediately.
  - Mobile Remote (`/api/remote/pair`, `/api/remote/command`, `ws://.../ws?role=remote&code=...`) requires valid pairing code; invalid attempts return `HTTP 401` or WS close code `4001`.
  - WebSocket `/ws` enforces role-based frame allowlists: `projector` and `stage` clients cannot broadcast arbitrary control/operator state mutations (`Forbidden` error returned cleanly).
- **Injection, XSS & File Upload Hardening:**
  - Parameterized SQL queries (`node:sqlite` prepared statements) used across core modules; dynamic SQLite table inspection in VerseVIEW `.db` importer escapes identifiers (`"..."`).
  - Uploaded `.svg` logos, media SVGs, and embedded PPTX `.svg` assets pass through hardened `sanitizeSvgContent()` stripping `<script>`, `<!DOCTYPE>`/`<!ENTITY>`, `<foreignObject>`, `on*` event attributes, and `javascript:`/`vbscript:`/`data:text/html` URIs, and are served with `X-Content-Type-Options: nosniff` + `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`.
  - Uploaded raster images (`.png`, `.jpg`, `.gif`, `.webp`) are validated against binary magic-byte signatures (`hasValidRasterImageSignature`) before disk write.
- **SSRF, Path Traversal & Archive DoS:**
  - All external hymn fetchers in `server/universalHymnFinder.ts` pass through `fetchText()` -> `assertSafeExternalHttpUrl()`, rejecting `localhost`, `127.0.0.1`, IPv6 loopback/mapped IPv4 (`::ffff:127.0.0.1`), RFC1918 private IPs, `169.254.169.254` metadata IPs, and non-HTTP schemes.
  - Archive importers (`pptxParser.ts`, `verseviewImporter.ts`) cap entry counts, unpacked byte sizes, nesting depth, and enforce directory confinement.
  - All `/api/*` routes return structured JSON `404` on unknown/normalized traversal paths instead of falling through to SPA HTML, and `server/mediaService.ts` / `server/studioRoutes.ts` / `server/expansionService.ts` validate filenames safely.
- **HTTP Security Headers & Error Handling:**
  - Global middleware sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Cross-Origin-Opener-Policy: same-origin` (without blocking localhost LAN access).
  - Global Express error handler catches malformed JSON and oversized Multer uploads (`HTTP 400` / `413` JSON) with zero stack trace disclosure.
- **Secrets & Offline Privacy:**
  - No secrets or API keys exist in client code or repository tracked files; optional cloud providers (`GEMINI_API_KEY`, etc.) run strictly server-side behind explicit engine selection with zero silent fallback, and AI memory redacts credential-like patterns before SQLite persistence.

---

## 2. Live Exploit & PoC Verification Matrix

| Security Check | Attack Vector Tested | Expected Outcome | Observed Result | Test Evidence |
|---|---|---|---|---|
| **SVG Stored XSS (Logo + Media)** | Multipart `.svg` containing `<script>alert(2)</script>` and `onload="alert(1)"` | Stripped on disk + served with `nosniff` + sandbox CSP | Scripts & `onload` stripped; CSP `default-src 'none'` + `nosniff` present | `security_audit.test.ts`, `api_security_load.test.ts` #3, `phase5_audit.spec.ts` `F5-06` |
| **Spoofed Image Extension** | `<script>alert(1)</script>` uploaded as `spoof.png` (`image/png`) | Rejected with `HTTP 400` before write | Rejected with `HTTP 400` | `api_security_load.test.ts` #3 |
| **Path Traversal & API Fallthrough** | Requests to `/api/studio/logos/file/..%2F..%2Fpackage.json`, `/api/media/pptx-asset/..%2F/..%2F/package.json`, `/api/backup/snapshot/..%2F..%2Fpackage.json/download` | `HTTP 400` or JSON `404` (never `200` / never file contents) | All 3 returned `400`/`404` JSON | `api_security_load.test.ts` #2 |
| **SSRF Injection** | `169.254.169.254`, `127.0.0.1`, `[::ffff:127.0.0.1]`, `file://`, RFC1918 URLs in hymn extractor | Blocked before outbound socket | Blocked immediately | `core.test.ts` #8, `qa_audit.test.ts` #18, `security_audit.test.ts` |
| **ZIP Bomb & Hostile SQLite Table** | >500 ZIP entries, >25MB entry, >2 recursion depth, table name `"Songs\"; DROP TABLE hymns; --"` | Clean rejection or isolated quoted query | `hymns` table intact; bombs rejected | `security_audit.test.ts` |
| **Agent RBAC Bypass** | `POST /api/agent/execute` `{ category: "delete_files" }` without approval/confirmation | `HTTP 403` blocked | `HTTP 403` blocked | `phase5_audit.spec.ts` `F5-07` |
| **WS Role Escalation** | `ws://.../ws?role=projector` sending `{ type: 'stage:update', ... }` | Rejected with `Forbidden` error frame; state unmodified | Received `{ type: 'error', message: 'Forbidden: ...' }` | `api_security_load.test.ts` #4 |
| **Mobile Remote Unauth** | `/api/remote/pair` & `/api/remote/command` with wrong code; WS `code=WRONG` | `401` HTTP / WS close `4001` | Returned `401` / WS `4001` | `api_security_load.test.ts` #4 |
| **Unauthorized Upload Temp Leak** | `POST /api/studio/recording/upload` with `x-studio-role: viewer` | `403` + zero leftover files in `os.tmpdir()` | `403` + `afterFiles === beforeFiles` | `api_security_load.test.ts` #5 |
| **Malformed JSON Error Leak** | `POST /api/settings` with `{"broken_json": ` | `400` JSON with zero stack traces | `400` JSON; no `node:internal`/`at ` frames | `api_security_load.test.ts` #1 |

---

## 3. Residual Risk & Deployment Guidance

- **Local Church LAN Design Assumption:** The operator console (`/`) and administrative APIs bind for trusted local sanctuary/church LAN operators by default (consistent with ProPresenter/EasyWorship local deployments), while Mobile Remote and Live Studio provide optional PIN/pairing gating. If Churchly is ever exposed on an untrusted public WAN or multi-tenant network, place it behind a reverse proxy with TLS + network authentication.
- **Tool-Absence Note:** Automated SAST/DAST scanners (`semgrep`, `trivy`, `OWASP ZAP`) should be run in CI once container images/binaries are provisioned.
