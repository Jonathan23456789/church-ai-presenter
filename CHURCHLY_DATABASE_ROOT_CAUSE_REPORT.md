# CHURCHLY — DATABASE ROOT CAUSE REPORT

**Incident Date:** 2026-12-24  
**Affected Database:** `/app/applet/data/database/church_presenter.db`  
**Status:** Resolved & Guarded at Startup

---

## 1. Summary of Root Cause
The active SQLite database (`data/database/church_presenter.db`) did **not** regress due to application corruption or a destructive `DROP TABLE` bug inside Churchly's HTTP APIs. Instead:
1. A container/workspace snapshot restore at **`2026-12-24 13:37:24 UTC`** (one second prior to server restart at `13:37:25 UTC`) overwrote the on-disk `data/database/church_presenter.db` file with the legacy Dec 17 minimal template database (`385,024` bytes, `SHA-256 bdd873f107aa8910275615db539502a7a294e113a69b368da7fcbb75a112895b`).
2. When Churchly booted at `13:37:25 UTC`, `server/db.ts` (`getDb()`) only checked whether SQLite could open and whether a single table (`SELECT name FROM sqlite_master WHERE name='books'`) existed. Because the legacy stub had `books`, `verses`, `hymns`, and `app_settings` schemas populated with `3` books, `3` verses, and `1` hymn, startup treated the stub as a valid production database without raising a warning or checking Scripture/Hymn completeness thresholds (`66` books / `62,202` verses / `>= 20` hymns).
3. As a result, the application booted silently into `offlineReady: false` with only `3` Bible verses and `1` hymn visible, while the complete `41 MiB` (`42,975,232` B) backup remained sitting untouched at `data/database/church_presenter.db.pre-restore.bak` (`13:31:57 UTC`).

---

## 2. Exact Forensic Timeline

| Timestamp (UTC) | Evidence Source | Event Observed |
|---|---|---|
| `2026-12-17T14:27:10.002Z` | `app_settings` inside stub (`agent_v2_permissions_json`) | Original creation date of the minimal `3`-book / `3`-verse / `1`-hymn template stub (`385,024` B). |
| `2026-12-24 12:05` – `13:22` | `church_presenter.db.corrupt-*.bak` (7 files) | Earlier workspace/test lock & reset events captured exact copies of that same `385,024`-B stub (`SHA-256 bdd873f1...`). |
| `2026-12-24 13:22:50` – `13:29:25` | `translations.imported_at` & `app_settings` in `pre-restore.bak` | Full Bible (`SVD` 31,104 + `WEB` 31,098), `22` hymns / `65` slides, `39,600` audio fingerprints, templates, and broadcast scenes existed cleanly in the DB. |
| `2026-12-24 13:31:57.415` | `church_presenter.db.pre-restore.bak` | Full `42,975,232`-byte backup snapshot captured (`SHA-256 8b034c25ae32809f9bcb66b0a6664e65e97d315cd3b197a51bffc54130828123`). |
| `2026-12-24 13:34:31` | Active DB state prior to revert | Active DB still measured `43,077,632` B with full 66-book data. |
| `2026-12-24 13:37:24.727` | `church_presenter.db` `mtime` | Workspace file sync/reset replaced active `church_presenter.db` on disk with the `385,024`-B Dec 17 stub (`SHA-256 bdd873f1...`). |
| `2026-12-24 13:37:25` | Server boot log / API | Express restarted against the replaced stub and reported `offlineReady: false` (`books: 3, verses: 3, hymns: 1`). |

---

## 3. Secondary Latent Defects Identified & Resolved

1. **Missing Startup Completeness Gate (`server/db.ts`):**
   - `getDb()` previously checked only single-table existence (`books`) and not required core tables or row-count health (`books = 66`, `verses >= 62000`, `hymns >= 20`). An externally substituted minimal stub booted silently without entering safe recovery mode or preserving an automatic snapshot.
2. **Permissive In-Memory Stub Seed (`restoreDatabaseFromPackage` in `server/db.ts`):**
   - `restoreDatabaseFromPackage()` could overwrite an existing database path using the 3-book TypeScript fallback even if non-stub data existed. Now hardened to refuse overwriting an existing database with a 3-book minimal stub unless no healthy DB/backup exists, and to validate backup candidates (`PRAGMA integrity_check`, `PRAGMA foreign_key_check`, `books >= 66`, `verses >= 62000`) before replacing active files.
3. **Destructive `.pre-restore.bak` Overwrite Risk (`server/db.ts` & `server/expansionService.ts`):**
   - Both `replaceDatabaseFile()` (`server/db.ts`) and JSON-bundle restore (`server/expansionService.ts:1365`) previously wrote unconditionally to `${dbPath}.pre-restore.bak`. Had a restore been attempted against a live DB while a valid `pre-restore.bak` sat beside it, the recovery source itself would have been overwritten.
   - During post-recovery testing (`tests/e2e_remediation_52.spec.ts` Test G), `server/expansionService.ts:1365` triggered this exact path after the active DB was already restored (`9bb5f33d...`), replacing `pre-restore.bak` with a fresh full-DB copy (`9bb5f33d...`). Immediately fixed in `server/expansionService.ts` so both binary SQLite and JSON restores now create timestamped `.pre-restore-${Date.now()}-${process.pid}.bak` snapshots whenever `.pre-restore.bak` already exists.
4. **Telemetry Visibility Gap (`server/deviceReliabilityService.ts`):**
   - `/api/offline/manifest` reported `offlineReady: false` but did not expose structured startup boot-protection diagnostics (`bootProtection`). Added `bootProtection` state export directly to `buildOfflineSyncManifest()`.
