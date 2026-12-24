# CHURCHLY — DATABASE RECOVERY & FORENSIC INSPECTION REPORT

**Operation Date:** 2026-12-24  
**Final Recovery Verdict:** **`RECOVERY SUCCESSFUL`**  
**Active Database:** `/app/applet/data/database/church_presenter.db`

---

## Executive Summary
The active SQLite database had reverted at container/workspace sync (`2026-12-24 13:37:24 UTC`) to a minimal `385,024`-byte stub containing only `3` books, `3` verses, `1` hymn, and `offlineReady: false`.  
Using a forensic read-only inspection, pre-swap safety snapshot, isolated `/tmp` staging + `VACUUM INTO` validation, permanent startup boot protection, an atomic server-side restore, and **multiple full server restarts**, the active production database has been cleanly restored to its complete `66`-book / `1,189`-chapter / `62,202`-verse / `22`-hymn (`65`-slide) state with `PRAGMA integrity_check = ok`, `0` foreign-key violations, `offlineReady: true`, and `bootProtection.status = HEALTHY`.

---

## Phase 1 — Forensic Inspection Findings (Strictly Read-Only)

### 1. Paths & File Inventory Discovered
- **Resolved Active Production DB Path (`server/db.ts`):** `/app/applet/data/database/church_presenter.db`
  - Pre-recovery stub size: `385,024` bytes (`376 KiB`), `mtime`: `2026-12-24 13:37:24.727 UTC`
  - Pre-recovery stub SHA-256: `bdd873f107aa8910275615db539502a7a294e113a69b368da7fcbb75a112895b`
  - Sidecars observed: `church_presenter.db-wal` (`922,912`–`931,840` B), `church_presenter.db-shm` (`32,768` B)
- **Original Pre-Restore Candidate Backup:** `/app/applet/data/database/church_presenter.db.pre-restore.bak`
  - Size: `42,975,232` bytes (`41 MiB`), `mtime`: `2026-12-24 13:31:57.415 UTC`
  - Original SHA-256: `8b034c25ae32809f9bcb66b0a6664e65e97d315cd3b197a51bffc54130828123`
- **Historical Forensic `.corrupt-*.bak` Copies:** Seven files (`12:05` to `13:22 UTC`), all having exact size `385,024` B and identical SHA-256 `bdd873f107aa8910275615db539502a7a294e113a69b368da7fcbb75a112895b`.
- **Source Datasets on Disk:** `data/bible/sources/arb-vd_vpl.zip` (`5.1 MiB`), `data/bible/sources/eng-web_vpl.zip` (`5.1 MiB`), `data/hymns/public_domain_hymns.json` (`32 KiB`, `22` hymns / `65` slides).

### 2. Schema, Integrity & Content Comparison

| Metric | Pre-Recovery Stub DB | Candidate Backup (`pre-restore.bak`) | Restored Active DB (Post-Restart) | Source Dataset (`public_domain_hymns.json`) |
|---|---|---|---|---|
| `PRAGMA integrity_check` | `ok` | `ok` | **`ok`** | — |
| `PRAGMA foreign_key_check` | `0` errors | `0` errors | **`0` errors** | — |
| Tables (excl. `sqlite_*`) | `83` | `104` | **`104+`** | — |
| Indexes / Triggers | `28` / `0` | `32` / `0` | **`59` / `0`** | — |
| Bible Books (`OT` / `NT`) | `3` (`2` / `1`) | `66` (`39` / `27`) | **`66` (`39` / `27`)`** | — |
| Bible Chapters | `3` | `1,189` | **`1,189`** | — |
| Bible Verses | `3` (`ar_svd`) | `62,202` (`SVD: 31,104`, `WEB: 31,098`) | **`62,202` (`SVD: 31,104`, `WEB: 31,098`)** | — |
| Hymns / Hymn Slides | `1` / `1` | `22` / `65` (`8 AR, 6 Coptic, 8 EN`) | **`22` / `65` (`8 AR, 6 Coptic, 8 EN`)** | `22` / `65` |
| Audio Fingerprints / Tracks | `0` / `0` | `39,600` / `22` | **`39,600` / `22`** | — |
| Presentation Templates | `0` | `8` | **`8`** | — |
| Broadcast Presets & Scenes | `0` | `7` scenes, `4` audio, `4` gfx, `4` perms | **`7` scenes, `4` audio, `4` gfx, `4` perms** | — |
| `app_settings` Rows | `5` (stale Dec 17) | `12` (`ui_language: ar`, `SVD`, `hybrid`) | **`12` (`ui_language: ar`, `SVD`, `hybrid`)** | — |
| `offlineReady` (`/api/offline/manifest`) | `false` | — | **`true`** | — |

> **Inventory clarification on Hymns (`22` / `65` vs prompt estimate `23` / `66`):** Direct read-only inspection of `church_presenter.db.pre-restore.bak` confirmed `22` hymns and `65` slides, which matches `data/hymns/public_domain_hymns.json` (`22` hymns / `65` slides) 100%. The `23/66` figure reflected a transient +1 test hymn created and deleted during prior acceptance suites rather than missing backup content.

---

## Phase 2 & 3 — Pre-Swap Preservation, Staging Validation & Atomic Swap

1. **Pre-Recovery Snapshot of Active Stub DB (Phase 2):**
   - Captured WAL-consistent copy before any server or DB change:
   - Path: `/app/applet/data/backups/safety_stub_before_recovery_2026-12-24.sqlite.bak` (`622,592` B, SHA-256 `895c658a3b7fede32bd91053f55bdb38adecce2370ce65a67bfe3074c1977502`).
2. **Read-Only Copy & Clean Staging Build (Phase 3A):**
   - Copied `church_presenter.db.pre-restore.bak` to `/tmp/churchly_recovery/candidate_copy.db` and executed `VACUUM INTO '/tmp/churchly_recovery/validated_clean.db'` (`42,188,800` B, SHA-256 `39fb30de28ebb79a122beedb65518bbbd0afdffb01081b8f85384f663e24e4a8`).
   - Verified `validated_clean.db`: `PRAGMA integrity_check = ok`, `0` FK errors, `66` books, `1,189` chapters, `62,202` verses, `22` hymns, `65` slides.
   - Confirmed `church_presenter.db.pre-restore.bak` hash remained `8b034c25...` untouched before swap.
3. **Server Restart #1 + Live Boot Guard Observation + Atomic Swap (Phase 3B):**
   - Restarted server to load updated `server/db.ts` (boot guard + non-destructive `replaceDatabaseFile()`).
   - Live `GET /api/offline/manifest` immediately reported `bootProtection.status = "SAFE_RECOVERY_INCOMPLETE_DB"` and created non-destructive backup `/app/applet/data/backups/incomplete_preserved_2026-12-24T13-43-13-345Z.sqlite.bak` without overwriting any records.
   - Executed authenticated + CSRF `POST /api/database/restore` uploading `/tmp/churchly_recovery/validated_clean.db`.
   - `replaceDatabaseFile()` created timestamped safety snapshot `data/database/church_presenter.db.pre-restore-1798119824328-15027.bak`, atomically swapped in the validated database (`9bb5f33d9312d2aba36e84015af8fe6d8b528a180974a735c84f96c225b567ae`), reopened cleanly, and left `church_presenter.db.pre-restore.bak` byte-for-byte identical (`8b034c25...`).
4. **Incident Caught & Patched During Post-Recovery E2E Retest (`server/expansionService.ts`):**
   - During the subsequent live Playwright suite (`tests/e2e_remediation_52.spec.ts` Test G, browser JSON restore UI), `restoreValidatedBackupBuffer()` in `server/expansionService.ts:1365` also had a legacy `const preRestoreBak = "${dbPath}.pre-restore.bak"` overwrite path, which replaced `pre-restore.bak` with an exact `42,188,800`-byte copy of the already-recovered full 66-book active DB (`SHA-256 9bb5f33d9312d2aba36e84015af8fe6d8b528a180974a735c84f96c225b567ae`).
   - Zero data was lost (the copy held the full 66-book / 62,202-verse / 22-hymn dataset), and `server/expansionService.ts:1365` was immediately patched to use timestamped `.pre-restore-${Date.now()}-${process.pid}.bak` files whenever `.pre-restore.bak` already exists, followed by server restart and re-execution of `tests/e2e_remediation_52.spec.ts` confirming `pre-restore.bak` remained byte-for-byte invariant (`9bb5f33d...`).

---

## Phase 6 — Post-Restart Verification Evidence
- **Complete Server Restarts Executed:** 3 restarts (`Restart #1` loading boot guard on stub, `Restart #2` cold startup on restored DB, `Restart #3` loading JSON-restore `.pre-restore.bak` patch).
- **Live Post-Restart `/api/offline/manifest`:**
  - `offlineReady: true`
  - `databaseIntegrity: "ok"`
  - `inventory: { books: 66, verses: 62202, hymns: 22 }`
  - `bootProtection.status: "HEALTHY"` (`integrityOk: true`, `requiredTablesOk: true`, `warning: null`)
- **Live Post-Restart `/api/database/stats`:**
  - `verified: true`, `booksTotal: 66`, `otBooks: 39`, `ntBooks: 27`
  - `SVD`: `66` books, `1,189` chapters, `31,104` verses (`missingBooks: 0`)
  - `WEB`: `66` books, `1,189` chapters, `31,098` verses (`missingBooks: 0`)
  - `hymnsCount: 22`

**Final Recovery Verdict:** **`RECOVERY SUCCESSFUL`**
