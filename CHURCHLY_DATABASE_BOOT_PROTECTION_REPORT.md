# CHURCHLY — PERMANENT DATABASE BOOT PROTECTION REPORT

**Date:** 2026-12-24  
**Protected Modules:** `server/db.ts`, `server/expansionService.ts`, `server/deviceReliabilityService.ts`  
**Regression Test Suite:** `tests/db_boot_protection.test.ts` (5/5 passing)

---

## 1. Protection Architecture Implemented

### A. Startup Schema, Integrity & Completeness Guard (`server/db.ts`)
1. **Required Core Table + Quick Integrity Validation at Boot (`getDb()`):**
   - Verifies that SQLite opens cleanly, passes `PRAGMA quick_check(1)`, and contains all core required tables:
     - `translations`, `books`, `verses`, `hymns`, `hymn_slides`, `app_settings`.
2. **Minimum Inventory & Safe Recovery Mode (`evaluateBootProtection()`):**
   - Inspects `books`, `verses`, and `hymns` counts at startup on the production database (`!isCustomTestPath`, or explicitly enforced via `CHURCHLY_ENFORCE_BOOT_PROTECTION=1`).
   - Defines healthy production thresholds: `books >= 66`, `verses >= 62000`, `hymns >= 20`, plus `integrityOk === true` and `requiredTablesOk === true`.
   - **If unexpected stub/incomplete counts occur (`books < 66 || verses < 62000 || hymns < 20`):**
     - **NEVER overwrites or resets** the existing database or any user data (`service_plans`, `announcements`, `app_settings`, etc.).
     - Automatically captures an isolated WAL-consistent safety snapshot via `VACUUM INTO` at `data/backups/incomplete_preserved_<ISO>.sqlite.bak`.
     - Records structured state `status: "SAFE_RECOVERY_INCOMPLETE_DB"` with actionable diagnostics and logs `[DB BOOT PROTECTION]` to stderr.
   - **If all thresholds pass:** sets `status: "HEALTHY"`.
3. **Seeded / Fallback Guard (`restoreDatabaseFromPackage()`):**
   - Rejects copying any backup candidate whose `PRAGMA integrity_check !== 'ok'`, `PRAGMA foreign_key_check` is non-empty, or `books < 66 || verses < 62000`.
   - Refuses to overwrite an existing on-disk database with the minimal 3-book TypeScript fallback when an active file already exists cleanly.

### B. Immutable `.pre-restore.bak` Preservation (`server/db.ts` & `server/expansionService.ts`)
- **`replaceDatabaseFile()` (`server/db.ts`):** When `${dbPath}.pre-restore.bak` already exists, never unlinks or overwrites it; writes any new pre-restore safety copy to `${dbPath}.pre-restore-${Date.now()}-${process.pid}.bak`. Runs pre-swap validation (`PRAGMA integrity_check`, `PRAGMA foreign_key_check`, required tables), closes the active SQLite handle, purges stale `-wal`/`-shm` sidecars, fsyncs temp bytes, performs atomic `renameSync`, and reopens cleanly.
- **`restoreValidatedBackupBuffer()` (`server/expansionService.ts`):** On JSON bundle restores (`kind === 'json_bundle'`), applies the exact same non-destructive check so existing `.pre-restore.bak` files are never overwritten (`${dbPath}.pre-restore-${Date.now()}-${process.pid}.bak`).

### C. Manifest Diagnostic Exposure (`server/deviceReliabilityService.ts`)
- Exported `getDatabaseBootProtectionState()` and attached `bootProtection` inside `buildOfflineSyncManifest()` (`GET /api/offline/manifest`) so operators and E2E probes can inspect `status`, `integrityOk`, `requiredTablesOk`, `booksCount`, `versesCount`, `hymnsCount`, `preservedBackupPath`, and `warning`.

---

## 2. Live Verification Evidence

| Scenario | Environment | Observed Result |
|---|---|---|
| Live stub detection on Restart #1 | Real `server.ts` + stub DB (`books=3, verses=3, hymns=1`) | `/api/offline/manifest` returned `bootProtection.status: "SAFE_RECOVERY_INCOMPLETE_DB"`, created `data/backups/incomplete_preserved_2026-12-24T13-43-13-345Z.sqlite.bak`, preserved existing rows without stub overwrite. |
| Atomic restore via `POST /api/database/restore` | Live server + `validated_clean.db` | Created timestamped `church_presenter.db.pre-restore-1798119824328-15027.bak`, left existing `pre-restore.bak` untouched (`8b034c25...`), returned `booksTotal: 66, verses: 62202, hymnsCount: 22`. |
| Cold Restart #2 & #3 on recovered DB | Real `server.ts` + restored DB | `/api/offline/manifest` returned `offlineReady: true`, `databaseIntegrity: "ok"`, `bootProtection.status: "HEALTHY"`. |
| Automated regression suite (`tests/db_boot_protection.test.ts`) | Isolated `/tmp` DBs (`CHURCHLY_ENFORCE_BOOT_PROTECTION=1`) | **5/5 subtests passed:** (1) stub detected -> `SAFE_RECOVERY_INCOMPLETE_DB` & custom settings preserved; (2) `replaceDatabaseFile` preserves `.pre-restore.bak` byte-for-byte; (3) recovered 66-book DB boots as `HEALTHY` with 0 FK errors; (4) `restoreValidatedBackupBuffer` (`json_bundle`) preserves `.pre-restore.bak` byte-for-byte. |
| Pre-restore preservation during live UI E2E | `tests/e2e_remediation_52.spec.ts` (Test G) post-patch | **7/7 passed**; `data/database/church_presenter.db.pre-restore.bak` SHA-256 stayed byte-for-byte invariant (`9bb5f33d9312d2aba36e84015af8fe6d8b528a180974a735c84f96c225b567ae`). |
