# Churchly — Production Readiness Report

**Date:** 2026-12-18  
**Release Candidate Decision:** **APPROVED FOR LOCAL SANCTUARY / CHURCH LAN PRODUCTION DEPLOYMENT** (with Windows hardware smoke verification recommended before wide Windows distribution).

---

## 1. Release Gate Scorecard

| Gate | Criterion | Result | Evidence |
|---|---|---|---|
| **Build & Type Integrity** | Clean TypeScript & Vite build (`tsc --noEmit`, `vite build`) | **PASS** | Zero errors; production `dist/` generated |
| **Python Backend Integrity** | Valid Python syntax across FastAPI & helper scripts | **PASS** | `py_compile` exit `0`; `/api/database/verify` returns `verified: true` |
| **Functional Regression** | 100% pass across all 16 Node suites & 3 Playwright Chromium suites | **PASS** | `134/134` Node tests + `211/211` Arabic NLU cases + `18/18` Chromium E2E tests |
| **Database Safety & Baseline** | Pure-TS self-heal, atomic Windows-safe restore, clean Bible/Hymn baseline | **PASS** | `7/7` DB self-heal scenarios PASS; live DB intact (`66` books, `62,202` verses, `22` hymns, `0` test clutter) |
| **Security & Input Hardening** | Dependency audit, SVG XSS, raster magic bytes, WS RBAC, SSRF, path traversal, `/api/*` 404 | **PASS** | `0` lockfile CVEs (`bun audit`); all live exploit checks in `api_security_load.test.ts` & `security_audit.test.ts` PASS |
| **Accessibility (WCAG 2.1 AA)** | `axe-core` scan across all 7 workspace tabs + `/stage` + `/remote` | **PASS (0 Critical)** | `0` critical violations across all 9 routes (`Settings` remediated to `0` critical / `0` serious) |
| **Performance & Concurrency** | 25-worker HTTP load + 5-client WebSocket broadcast + Chromium paint | **PASS** | `0%` errors across 250 concurrent requests (`p95 1009.97ms`); WS broadcast `0.95ms avg`; FCP `1.13s` |
| **Offline-First Guarantee** | Zero mandatory internet dependency; local Bible/Hymn/NLU/Translation | **PASS** | Verified in `offline_acceptance.test.ts`, `offline_translation.test.ts`, and `api_security_load.test.ts` |

---

## 2. Deployment & Operational Checklist

1. **Linux / macOS Server Launch:** Run `npm install && npm run build && npm start` -> serves UI, API, and WebSockets on port `3000`.
2. **Windows Sanctuary PC Launch:** Run `install.bat`, then `start.bat` (updated to invoke `npm run start:win` cleanly under Windows `cmd.exe`). Run `backup.bat` for database snapshots.
3. **Optional Environment Variables:** Configure `GEMINI_API_KEY`, `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY` only in server environment if cloud AI mode is explicitly enabled by the church operator. Never expose secrets in `VITE_*`.
4. **Hardware Manual Acceptance Before First Sunday Service:**
   - Verify dual-monitor HDMI / extended display window placement for `/present` and `/stage`.
   - Verify physical USB webcam / audio interface selection and target RTMP stream key on the church's broadcast PC.
   - Smoke-test `start.bat` once on target Windows 10/11 machine.
