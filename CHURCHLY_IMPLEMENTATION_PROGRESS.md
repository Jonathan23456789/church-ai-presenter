# CHURCHLY IMPLEMENTATION PROGRESS

**Baseline Recorded:** 2026-12-22T02:33:30-08:00  
**Scope:** Master Implementation Prompt 1 — Core Church Experience (Features #1–#16, #18–#20; explicitly excluding cancelled #17 Hymn Key & Transposition and #21 Audio Practice Mode).  
**Git Status:** No `.git` repository exists in `/app/applet`. Recovery checkpoint exists at `data/backups/church_presenter_baseline_2026-12-22T10-28-18Z.db`.

---

## 1. Baseline Audit Summary

- **Restored Workspace:** Pre-ERP baseline snapshot (`2026-12-19T13:53:55.662043Z`), zero Church Administration / ERP files (`churchAdmin*` absent).
- **Typecheck (`npm run lint`):** PASS (`0` TypeScript errors).
- **Production Build (`npm run build`):** PASS (`dist/` built in `1.77s`).
- **Active Database (`data/database/church_presenter.db`):**
  - `PRAGMA quick_check`: `ok`
  - Table count: `58`
  - Pre-existing baseline data: `books = 3` (`GEN`, `PSA`, `JHN`), `verses = 3`, `translations = [ar_svd]`, `hymns = 1`, `hymn_collections = 0`, `service_plans = 0`, `service_playlist_cues = 0`.
  - Local source archives available on disk (`data/bible/sources/arb-vd_vpl.zip`, `data/bible/sources/eng-web_vpl.zip`, `data/hymns/public_domain_hymns.json`).
  - **Protection Rule:** Active user DB will only receive strictly additive `CREATE TABLE IF NOT EXISTS` migrations; isolated temp DBs (`CHURCHLY_DB_PATH`) will be used for destructive/full-dataset automated tests.
- **Pre-existing Test Baseline (before any new changes):**
  - `tests/core.test.ts`, `tests/security_audit.test.ts`, `tests/offline_translation.test.ts`, `tests/audio_search.test.ts`: PASS.
  - `tests/transitions.test.ts` (1 subtest), `tests/projector_sync.test.ts` (1 subtest), `tests/expansion.test.ts` (1 subtest): Pre-existing failures caused by minimal 3-verse DB state on `'SVD'`/`'WEB'` chapter lookups.

---

## 2. Requirements Matrix (19 Approved Group 1 Features)

| # | Feature | Baseline Status | Affected Areas / Target Files |
|---|---|---|---|
| 1 | Smart Service Flow | Complete (Verified) | `src/shared/types.ts`, `src/shared/servicePlannerUtils.ts`, `ServicePlannerView.tsx`, `ServicePlaylistPanel.tsx`, `presentationState.ts` |
| 2 | Dynamic Service Timeline | Complete (Verified) | `src/shared/servicePlannerUtils.ts`, `presentationState.ts`, `ServiceFlowPanel.tsx` |
| 3 | Service Cue System | Complete (Verified) | `presentationState.ts`, `server.ts`, `ServiceFlowPanel.tsx` |
| 4 | Speaker Handoff System | Complete (Verified) | `presentationState.ts`, `server.ts`, `ServiceFlowPanel.tsx`, `StageDisplayPage.tsx` |
| 5 | Emergency Service Control | Complete (Verified) | `presentationState.ts`, `server.ts`, `ServiceFlowPanel.tsx` |
| 6 | Live Service Notes | Complete (Verified) | `server/db.ts`, `server/serviceFlowService.ts`, `server.ts`, `ServiceFlowPanel.tsx` |
| 7 | Automatic Service Continuation & Crash Recovery | Complete (Verified) | `server/db.ts`, `server/serviceFlowService.ts`, `presentationState.ts`, `server.ts`, `src/App.tsx` |
| 8 | Bible Reading Plans | Complete (Verified) | `server/db.ts`, `server/bibleStudyService.ts`, `server.ts`, `src/components/bible/BibleReadingPlansModal.tsx` |
| 9 | Bible Cross References | Complete (Verified) | `server/db.ts`, `server/bibleStudyService.ts`, `server.ts`, `src/components/bible/BibleStudyDrawer.tsx` |
| 10 | Bible Commentary Library | Complete (Verified) | `server/db.ts`, `server/bibleStudyService.ts`, `server.ts`, `src/components/bible/BibleStudyDrawer.tsx` |
| 11 | Bible Dictionary | Complete (Verified) | `server/db.ts`, `server/bibleStudyService.ts`, `server.ts`, `src/components/bible/BibleStudyDrawer.tsx` |
| 12 | Parallel Bible View (**High Priority**) | Complete (Verified) | `server/bibleStudyService.ts`, `server.ts`, `src/components/bible/ParallelBibleView.tsx` |
| 13 | Bible Search by Meaning | Complete (Verified) | `server/bibleStudyService.ts`, `server.ts`, `BibleLibraryView.tsx` |
| 14 | Scripture Reading Mode | Complete (Verified) | `src/components/bible/ScriptureReadingMode.tsx`, `BibleLibraryView.tsx` |
| 15 | Hymn Composer & Editor | Mostly Complete | `server/hymnService.ts`, `HymnLibraryView.tsx` |
| 16 | Hymn Collections | Partial | `server/hymnService.ts`, `server.ts`, `HymnLibraryView.tsx` |
| 18 | Chord Sheets | Missing | `server/db.ts`, `server/worshipService.ts`, `src/shared/chordProUtils.ts`, `HymnLibraryView.tsx` |
| 19 | Musician Stage View (**High Priority**) | Missing | `server/presentationState.ts`, `StageDisplayPage.tsx`, `MultiDisplayPanel.tsx` |
| 20 | Hymn Set Builder | Partial | `server/db.ts`, `server/worshipService.ts`, `server.ts`, `HymnLibraryView.tsx` |
| 17, 21 | Hymn Key & Transposition / Audio Practice Mode | **CANCELLED** | Never implement |

---

## 3. Execution Log

- **STEP 0 (Baseline & Matrix):** Completed.
- **STEP 1 (Service Flow & Live Control #1–#7):** Completed & verified (`npm run lint` PASS; `npx tsx --test tests/service_flow_step1.test.ts` 8/8 subtests PASS against isolated temp DB). Added `live_service_notes` & single-row `service_recovery_sessions` tables, skip-aware timeline metrics, operator cues, speaker handoff synced to `/stage` with acknowledgment, emergency skip/jump/unscheduled insert/return & confirmed blackout, private autosaved live notes, crash recovery boot modal without hardware/media auto-restart, and strict projector payload privacy filtering.
- **STEP 2 (Bible Reading & Study #8–#14):** Completed & verified (`npm run lint` PASS; `npx tsx --test tests/bible_study_step2.test.ts` 6/6 subtests PASS against isolated temp DB). Added `bible_reading_plans`, `bible_reading_plan_entries`, `bible_cross_references`, `bible_commentaries` (+FTS5), `bible_dictionary` (+FTS5); built `ParallelBibleView` (multi-column add/remove/reorder/sync-scroll/typography & strict explicit missing indicators), `ScriptureReadingMode` (continuous distraction-free reader preserving position & prefs), `BibleStudyDrawer` (Cross Refs + history back stack, Commentary with explicit `NOT SCRIPTURE` & attribution metadata, AR/EN Dictionary), `BibleReadingPlansView`, and `searchBibleByMeaning` with exact/phrase/semantic explanations.
- **Next Action:** Begin **STEP 3 — Worship, Hymns, Chord Sheets & Musician Stage View (#15, #16, #18, #19, #20)** while keeping #17 & #21 completely excluded.
