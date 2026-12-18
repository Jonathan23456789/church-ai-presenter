# Churchly — Module & Test Coverage Report

**Date:** 2026-12-18  
**Automated Inventory:** 16 Node test suites (`134/134` tests + `211` NLU benchmark cases) + 3 Playwright Chromium suites (`18/18` E2E/A11y/Responsive browser tests).

---

## 1. Module-by-Module Functional & Verification Matrix

| # | Module / Capability | Primary Implementation Files | Automated Tests Covering Module | Execution Result | Honest Caveat / Remaining Gap |
|---|---|---|---|---|---|
| 1 | **Dashboard / Live Control** | `DashboardView.tsx`, `LiveControlSection.tsx`, `QuickServiceWorkspace.tsx` | `e2e_browser.spec.ts` (`TC-01`..`TC-05`), `phase5_audit.spec.ts` (`F5-01`), `e2e_a11y_responsive.spec.ts` (`A11Y-01`, `RESP-1024`) | **PASS** | Physical dual-HDMI screen projection `NEEDS MANUAL ACCEPTANCE` |
| 2 | **Live Studio** | `LiveStudioSection.tsx`, 9 components in `src/components/studio/`, `server/studioService.ts`, `server/studioRoutes.ts` | `live_studio.test.ts`, `live_studio_upgrade.test.ts`, `api_security_load.test.ts` (#2, #5), `phase5_audit.spec.ts` (`F5-06`), `A11Y-01` | **PASS** | Real webcam/mic & external RTMP ingest `NEEDS MANUAL ACCEPTANCE`; 6 `axe-core` serious contrast hints in studio mixer |
| 3 | **Bible Library** | `BibleLibraryView.tsx`, `server/bibleService.ts`, `server/db.ts` | `core.test.ts`, `phase5_audit.spec.ts` (`F5-02`, `F5-08`), `e2e_a11y_responsive.spec.ts` (`E2E-BIBLE-PROJECTOR`) | **PASS** | Full `66` books, `62,202` verses (`SVD: 31,104`, `WEB: 31,098`) verified live |
| 4 | **Hymns Library & Universal Finder** | `HymnLibraryView.tsx`, `UniversalHymnFinderView.tsx`, `server/hymnService.ts`, `server/universalHymnFinder.ts`, `server/hymnSearchEngine.ts` | `core.test.ts`, `qa_audit.test.ts`, `security_audit.test.ts`, `audio_search.test.ts`, `phase5_audit.spec.ts` (`F5-03`) | **PASS** | External web scraping depends on network availability when toggled on; offline search verified |
| 5 | **Presentations & Slide Transitions** | `PresentationControlView.tsx`, `TransitionSettingsPanel.tsx`, `server/presentationState.ts`, `src/shared/slideTransitions.ts` | `projector_sync.test.ts`, `transitions.test.ts`, `qa_audit.test.ts`, `phase5_audit.spec.ts` (`F5-01`), `A11Y-01` | **PASS** | All 20 transitions & reverse backward delta verified |
| 6 | **Media Library & File Viewing** | `MediaCenterView.tsx`, `src/components/media/*`, `server/mediaService.ts`, `server/pptxParser.ts` | `media_center.test.ts`, `projector_sync.test.ts`, `qa_audit.test.ts`, `api_security_load.test.ts` (#2, #3), `phase5_audit.spec.ts` (`F5-04`) | **PASS** | — |
| 7 | **Service Planner** | `ServicePlannerView.tsx`, `server/expansionService.ts` | `expansion.test.ts`, `phase5_audit.spec.ts` (`F5-05`), `e2e_a11y_responsive.spec.ts` (`E2E-PLANNER-CRUD`) | **PASS** | Full UI create -> reload persist -> API delete cleanup verified |
| 8 | **Stage Display (`/stage`)** | `StageDisplay.tsx`, `server/presentationState.ts` | `phase5_audit.spec.ts` (`F5-05`), `e2e_browser.spec.ts` (`TC-06`), `e2e_a11y_responsive.spec.ts` (`A11Y-01`) | **PASS** | `0` critical, `0` serious WCAG violations on `/stage` |
| 9 | **Projector Output (`/present`)** | `AudienceDisplay.tsx`, `MultiDisplayPanel.tsx`, `server.ts` `/ws` | `projector_sync.test.ts`, `e2e_browser.spec.ts` (`TC-06`), `phase5_audit.spec.ts` (`F5-01`), `E2E-BIBLE-PROJECTOR` | **PASS** | Cross-tab WebSocket sync verified in Chromium |
| 10 | **Mobile Remote (`/remote`)** | `MobileRemoteView.tsx`, `MobileRemoteSetupView.tsx`, `server.ts` | `e2e_browser.spec.ts` (`TC-06`), `api_security_load.test.ts` (#4), `A11Y-01` | **PASS** | Pairing auth `401` / WS `4001` & `0` WCAG critical/serious verified |
| 11 | **AI Assistant & Agent V2** | `VoiceAssistantView.tsx`, `src/components/agent/*`, `server/agentEngine.ts`, `server/agentV2Service.ts`, `server/memoryService.ts` | `agent_v2.test.ts`, `arabic_benchmark_200.test.ts`, `ai_system_comprehensive.test.ts`, `phase5_audit.spec.ts` (`F5-07`) | **PASS** | Live external cloud LLMs (`GEMINI_API_KEY`, etc.) `NOT TESTED` offline |
| 12 | **Local AI / Model Management** | `SettingsView.tsx`, `server/localAi/*` | `offline_acceptance.test.ts`, `offline_translation.test.ts`, `ai_system_comprehensive.test.ts`, `api_security_load.test.ts` (#6) | **PASS** | Local `ollama` daemon binary `NOT TESTED` (probed safely offline) |
| 13 | **Church Members** | `server/db.ts`, `server/expansionService.ts`, `server.ts`, `server/agentV2Service.ts` | `expansion.test.ts`, `agent_v2.test.ts`, `api_security_load.test.ts` (#6) | **PASS (API/AI)** | No standalone top-level React GUI tab (operated via AI Assistant & REST `/api/members`) |
| 14 | **Attendance Tracking** | `server/db.ts`, `server/expansionService.ts`, `server.ts`, `server/agentV2Service.ts` | `expansion.test.ts`, `agent_v2.test.ts`, `api_security_load.test.ts` (#6) | **PASS (API/AI)** | No standalone top-level React GUI tab (operated via AI Assistant & REST `/api/attendance`) |
| 15 | **Church Calendar** | `ChurchCalendarView.tsx`, `server/expansionService.ts` | `expansion.test.ts`, `api_security_load.test.ts` (#6) | **PASS** | ICS export (`BEGIN:VCALENDAR`) verified live |
| 16 | **Announcements** | `AnnouncementsView.tsx`, `server/expansionService.ts` | `expansion.test.ts`, `api_security_load.test.ts` (#6) | **PASS** | Full HTTP `POST -> PATCH -> DELETE` round-trip verified |
| 17 | **Service History & Reports** | `HistoryView.tsx`, `ReportsAnalyticsView.tsx`, `server/db.ts` | `expansion.test.ts`, `agent_v2.test.ts`, `e2e_browser.spec.ts` | **PASS** | — |
| 18 | **Audio / Video Playback** | `AudioPlayerView.tsx`, `VideoPlayerView.tsx`, `AudioSearchPanel.tsx`, `server/mediaService.ts` | `audio_search.test.ts`, `media_center.test.ts`, `projector_sync.test.ts` | **PASS** | Multi-track audio cues & range headers verified |
| 19 | **Templates** | `TemplatesStudioView.tsx`, `server/expansionService.ts` | `expansion.test.ts`, `api_security_load.test.ts` (#6), `db_self_heal_verification.test.ts` | **PASS** | Idempotent seed & template listing verified |
| 20 | **Permissions / RBAC** | `StudioPermissionsTab.tsx`, `AgentPermissionsPanel.tsx`, `SettingsView.tsx`, `server.ts` `/ws` | `live_studio_upgrade.test.ts`, `agent_v2.test.ts`, `api_security_load.test.ts` (#4, #5), `phase5_audit.spec.ts` (`F5-07`) | **PASS** | WS role frame allowlist + Studio recording `403` + Agent gate verified |
| 21 | **Settings** | `SettingsView.tsx`, `SettingsManagementSection.tsx` | `phase5_audit.spec.ts` (`F5-08`), `e2e_a11y_responsive.spec.ts` (`A11Y-01`), `api_security_load.test.ts` (#1) | **PASS** | All 3 `<select>` labels wired for WCAG 2.1 AA (`0` violations) |
| 22 | **Backup, Restore & Database** | `DatabaseView.tsx`, `server/db.ts`, `server/expansionService.ts`, `scripts/verify_bible.py`, `scripts/package_zip.py` | `db_self_heal_verification.test.ts`, `api_security_load.test.ts` (#2, #6) | **PASS** | Portable backup export/validate, ZIP export, Python integrity check, atomic handle-closing restore verified |
| 23 | **Cross-Platform Startup & Python** | `start.bat`, `install.bat`, `backup.bat`, `package.json`, `python-backend/*` | `python3 -m py_compile`, `package.json` (`start:win`) | **PASS (Linux) / NEEDS MANUAL ACCEPTANCE (Windows)** | `.bat` execution requires physical Windows test run |

---

## 2. Test Inventory & Line-of-Proof Counts

- **Node.js Test Files (`16` files):** `134` top-level `test()` assertions (`0` failures, `0` skipped) + `211` Arabic NLU benchmark utterances (`100%` intent & entity accuracy).
- **Playwright Chromium Files (`3` files):** `18` real-browser test cases (`0` failures, `0` skipped) spanning desktop, laptop, tablet, mobile, compact mobile, WCAG 2.1 AA scanning, Bible-to-Projector live flow, Service Planner CRUD persistence, Stage timer/note sync, Hymn CRUD persistence, Media folder CRUD, Live Studio SVG upload, and Settings DB verification.
