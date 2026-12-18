# Churchly — Engineering Changelog

**Release Cycle:** Full Testing, Security Hardening, Accessibility & Production Readiness Wave  
**Date:** 2026-12-18

---

## 1. Security & Server Hardening Changes

- **`server.ts`:**
  - Added global HTTP security headers middleware setting `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`.
  - Added explicit `X-Content-Type-Options: nosniff` on database ZIP export, media audio streaming, thumbnail, cover, and subtitle endpoints.
  - Enforced role-based WebSocket `/ws` command allowlisting (`projector` limited to slide navigation, controls sync, and video telemetry; `stage` limited to slide navigation and stage timer), returning `{ type: 'error', message: 'Forbidden: ...' }` on unauthorized mutating frames.
  - Added unmatched `app.all('/api/*', ...)` JSON `404` catch-all handler prior to offline `/models`, `/vendor`, and Vite/SPA fallback middleware so normalized path traversal probes never fall through to `200 text/html`.
- **`server/mediaService.ts`:**
  - Added binary raster magic-byte header validation (`hasValidRasterImageSignature()`) across `.png`, `.jpg/.jpeg`, `.gif`, and `.webp` uploads in `ingestUploadedMediaFile()`, `saveMediaThumbnail()`, and `saveMediaCover()` to block HTML/script payloads spoofed with image extensions.
- **`server/studioRoutes.ts`:**
  - Closed unauthenticated multipart temporary file leak on `POST /api/studio/recording/upload` by removing `req.file.path` whenever `requireStudioPermission()` denies access (`403`).

## 2. Accessibility & Cross-Platform Changes

- **`src/components/SettingsView.tsx`:**
  - Added explicit `<label htmlFor>` + `<select id>` + `aria-label` associations on `settings-ai-mode-select`, `settings-ai-model-select`, and `settings-role-select`, eliminating all 3 WCAG 2.1 AA critical `select-name` violations flagged by `axe-core`.
- **`package.json` & `start.bat`:**
  - Added `"start:win": "set NODE_ENV=production&& tsx server.ts"` script (preserving POSIX `"start"`), added `where node` runtime check, and switched `start.bat` to invoke `call npm run start:win` for Windows `cmd.exe` compatibility.
  - Added `@axe-core/playwright` (`devDependencies`) via `install_applet_package` to support automated WCAG 2.1 AA browser audits.

## 3. Automated Testing Additions

- **`tests/api_security_load.test.ts` (New):** Added 6 security/integration subtests (headers, malformed JSON/invalid IDs, path traversal on logos/PPTX/backups, spoofed PNG rejection + sanitized SVG XSS + cleanup, Mobile Remote `401`/WS `4001` + WS role RBAC, unauthorized recording temp cleanup, expansion/local AI/Python DB verify endpoints) plus a 25-concurrency 250-request HTTP + 5-client WebSocket load benchmark.
- **`tests/e2e_a11y_responsive.spec.ts` (New):** Added `@axe-core/playwright` WCAG 2.1 AA audit across 7 main workspace views + `/stage` + `/remote`, `1024x768` responsive & `Ctrl+K` keyboard shortcut test with Chromium Performance API timings, Bible John 3:16 -> `/present` live projector test, and Service Planner create -> reload persistence -> cleanup E2E test.

## 4. Cumulative Prior Remediation Preserved & Re-Verified

- Retained and re-verified all prior fixes across `src/shared/mediaUtils.ts` (SVG XSS sanitization), `server/agentEngine.ts` (`/api/agent/execute` permission gate & SQL fix), `server/pptxParser.ts` & `server/verseviewImporter.ts` (ZIP caps & identifier escaping), `server/universalHymnFinder.ts` (SSRF guards), `server/db.ts` (EBUSY-safe atomic database restore & boot lock self-heal guard), `server/presentationState.ts` & `src/components/ServicePlannerView.tsx` (Stage note/timer sync), and `src/shared/slideTransitions.ts` (reverse backward transition direction).
