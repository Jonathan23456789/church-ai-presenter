# Walkthrough & Verification Summary

# Security Summary

During the final engineering and security audit of Churchly, three verified security and data-integrity gaps were remediated in server routing, SQLite schema bootstrapping, and backup/restore serialization, and regression coverage was added across all repaired paths:

1. **Broken CSRF Check on Backup Snapshot Deletion (`DELETE /api/backup/snapshot/:filename`):** The snapshot deletion route evaluated `if (!verifyCsrfForMutation(req, session))` against a `{ ok: boolean }` return object, which was always truthy in JavaScript and therefore allowed the CSRF validation result to be ignored even when `csrf.ok` was `false`. This was fixed to destructure `const csrf = verifyCsrfForMutation(req, session); if (!csrf.ok) return res.status(csrf.status || 403)...`.
2. **Missing Session and CSRF Checks on Database Restore Endpoints (`POST /api/database/restore` and `POST /api/backup/restore`):** Both endpoints previously executed destructive database restoration without verifying the server-issued `HttpOnly` operator session cookie or CSRF token / origin header. Both routes now enforce session authentication (`401`) and CSRF validation (`403`) before touching files or creating pre-restore backups.
3. **Unbounded WebSocket Payload Size on `/ws`:** The live synchronization `/ws` WebSocket server omitted an explicit `maxPayload` cap, risking excessive memory consumption on oversized client frames. It is now capped at `2 MiB` (`maxPayload: 2 * 1024 * 1024`), aligning with the `16 MiB` limit on `/ws/broadcast`.
4. **Backup Completeness & Schema Self-Heal Drift:** `verse_collection_items` in the SQLite fallback initializer (`server/db.ts`) defined a mismatched column (`verse` instead of `verse_start`, `verse_end`, `sort_order`), and `.churchly.json` backup bundles previously omitted the 7 ecosystem tables. Both schema definitions and backup/restore pipelines were unified with atomic transactions and backward compatibility for legacy v1 bundles.

## PoC Verification

All repaired security boundaries and backup integrity fixes were verified with live automated tests in `tests/audit_regressions.test.ts`:

- **Snapshot Deletion CSRF Closure (`DELETE /api/backup/snapshot/:filename`):**
  - Sending `DELETE /api/backup/snapshot/<name>` without a session cookie returns `401`.
  - Sending `DELETE` with a valid `churchly_session` cookie but missing or mismatched `x-studio-csrf` token returns `403`.
  - Sending `DELETE` with both valid `churchly_session` cookie and matching `x-studio-csrf` token returns `200` and removes only the targeted snapshot.
- **Database Restore Access Control (`POST /api/database/restore` and `POST /api/backup/restore`):**
  - Sending `POST` without a session cookie returns `401`.
  - Sending `POST` with a session cookie but missing `x-studio-csrf` or forged cross-origin `Origin: https://evil.example` returns `403`.
- **Self-Heal & Atomic `.churchly.json` Ecosystem Backup Round-Trip:**
  - Booting against an empty database self-heals all `verse_collection_items` columns (`verse_start`, `verse_end`, `sort_order`) cleanly, restores all ecosystem tables (`connect_publications`, `connect_notifications`, `bible_verse_highlights`, `bible_study_collections`, `bible_study_collection_items`, `church_rooms`, `ecosystem_templates`), preserves legacy v1 compatibility, and passes `PRAGMA integrity_check = ok` with `0` foreign-key errors.
- **Suite Verification:** **218 / 218** subtests across **29 / 29** Node test files passed, **32 / 33** Playwright browser checks passed (1 external cloud-IP YouTube video playback workflow blocked by YouTube datacenter blocking), **0** `axe-core` WCAG 2.1 AA critical/serious violations, and **0** dependency audit vulnerabilities across 315 packages.
