# CHURCHLY — Current State Forensic Audit

**Audit Timestamp:** 2026-12-23T05:42-08:00 (13:42 UTC)  
**Environment:** Linux container, Node.js v22, React 19 + Vite 8 + Express 4 + `node:sqlite`, FFmpeg + FFprobe available (`/usr/bin/ffmpeg`, `/usr/bin/ffprobe`).  
**Git State:** Not a git repository (`fatal: not a git repository`). Rollback relies exclusively on verified SQLite backups in `data/backups/`.

---

## 1. Concurrent Update & `Permission denied` Root-Cause Investigation

Observed errors from prior platform interruptions:
- `Permission denied. Please check your account permissions and project settings.`
- `There are concurrent updates.`
- Snapshot notice: `Deleted: data/database/church_presenter.db-journal`

**Forensic Finding:**
1. These are **platform snapshot/editor concurrency conflicts**, not a permanent OS permission corruption on the project files.
2. When the snapshot deleted `data/database/church_presenter.db-journal` / rolled back the DB file while `data/database/church_presenter.db-wal` (`4,152,992 B`) still held uncommitted state, opening `data/database/church_presenter.db` in read-only mode failed with: `invalid fts5 file format (found 0, expected 4) - run 'rebuild'`.
3. `server/db.ts` previously attempted `restoreDatabaseFromPackage()` using Python `execFileSync` with a 60s timeout and non-atomic `fs.writeFileSync` in `restoreDatabaseBuffer()`. It also preserved two fallback snapshots (`church_presenter.db.corrupt-1798032374942.bak`, `church_presenter.db.corrupt-1798033110208.bak`), each `385,024 B` (3 books, 3 `ar_svd` verses, 1 fallback hymn `'بارك يا نفس الرب'`).
4. **No live process** held port 3000 when this forensic pass began (`health_http:000`, verified via `ps aux`).

## 2. Database Recovery & Verification (Independent Forensic Results)

Before recovery, the interrupted active DB and sidecars were preserved to:
- `data/backups/church_presenter_pre_recovery_2026-12-23_1342.db` (+ `-wal` / `-shm`)

The verified backup `data/backups/church_presenter_2026-12-23_verified.db` (`42,098,688 B`, `journal_mode: delete`) was independently verified and atomically restored (`copy → fsync → SHA-256 match → integrity_check → os.replace → dir fsync`) to `data/database/church_presenter.db`:

| Check | Verified Value |
|---|---|
| Active DB path | `data/database/church_presenter.db` |
| File size | `42,098,688 bytes` |
| SHA-256 | `9755252795fda3b51754a3e304ef65b1379ee17e0325d4025ea43fb66e9a69bb` |
| `PRAGMA integrity_check` | `ok` |
| `PRAGMA foreign_key_check` | `0` errors |
| Tables | `90` |
| Bible books | `66` (`OT: 39`, `NT: 27`) |
| `SVD` verses | `31,104` (`66` books, `1,189` chapters) |
| `WEB` verses | `31,098` (`66` books, `1,189` chapters) |
| Empty verses | `0` |
| `verses_fts` rows | `62,202` |
| `hymns` rows | `22` (canonical public-domain corpus) |
| `hymn_slides` rows | `65` |
| `hymns_fts` rows | `22` |
| `hymn_audio_tracks` | `22` (with `22` melody profiles & `39,600` fingerprints) |
| Legacy `church_members` | `5` (preserved untouched) |
| Legacy `church_attendance` | `2` (preserved untouched) |

## 3. Resolution of the 22-vs-23 Hymn & 65-vs-66 Slide Discrepancy

**Confirmed Root Cause (100% Evidence):**
- `data/hymns/public_domain_hymns.json` contains **exactly 22 canonical public-domain hymns and 65 slides**.
- Both `.corrupt-*.bak` fallback snapshots contain **1 minimal stub hymn**: `(id=1, 'بارك يا نفس الرب', 'مكتبة كنيستنا', 'ar')` with **1 slide**.
- Earlier staging started from the minimal 3-book/1-hymn DB and imported the 22 public-domain hymns → `1 + 22 = 23` hymns and `1 + 65 = 66` slides.
- The cleanly rebuilt database imports directly from `data/hymns/public_domain_hymns.json` → **22 hymns / 65 slides / 22 WAV audio tracks**, where Psalm 103 is already canonically present as hymn #4 (`'باركي يا نفسي الرب (مزمور ١٠٣)'`).
- **Conclusion:** No hymn or slide is missing or lost from the index; `22 hymns / 65 slides / 22 audio tracks` is the clean canonical baseline.

## 4. Security & Automatic Session Boundary

Verified existing implementation in `server/studioSessionService.ts`, `server/studioRoutes.ts`, `server/productionOsRoutes.ts`, and `server.ts`:
- Zero login UI, PIN dialogs, passwords, or user accounts.
- Automatic `HttpOnly` session cookie (`churchly_session`), SHA-256 hashed server-side, per-session CSRF token (`x-studio-csrf`, `timingSafeEqual`).
- `isDirectLoopbackRequest()` checks socket `remoteAddress` AND absence of `x-forwarded-for` (never trusts spoofed `Host` / `X-Forwarded-Host`).
- `GET /api/studio/session` uses `'api'` bootstrap mode (rejects headerless proxied requests with `403`).
- Forged `x-studio-role` headers are never trusted; expired/revoked/forged cookies fail closed (`401`).
- `/ws/broadcast` validates origin (`403`) and session cookie (`401`), re-validating on every binary ingest frame.
- **Documented Trust Boundary:** Because direct zero-login browser access is explicitly required, any user/device permitted by the hosting/network layer to load the top-level HTML page receives an automatic `director` session. Production deployment must remain protected by a private LAN, VPN, or hosting access gate.

## 5. Known Code & Feature Gaps Identified

1. **`server/db.ts` `restoreDatabaseBuffer()`** uses non-atomic `fs.writeFileSync()` and raw `fs.copyFileSync()` for pre-restore backup instead of WAL-consistent `VACUUM INTO` + temp-file `fsync` + atomic `os.replace()`.
2. **Group 4 (Media & Content)** lacks true FFmpeg video trimming (#21), media format conversion (#24), background visual ambient engine presets (#23), advanced media editor metadata/crop/filter controls (#20), auto subtitle cue generation from text/lyrics (#25), and content version history (#27).
3. **Group 5 (Congregation Interaction, #29–#35)** is not yet implemented (no `/audience` route, live polls, Q&A, QR presentation access, digital Bible reader, live lyrics sync, scripture quiz, or response slides).
4. **Group 6 (Unified QR Device Workspace, #36–#40)** exists across `/stage`, `/stage?mode=musician`, and `/remote`, but needs a unified paired-device workspace switcher bar and live operator-to-stage announcements without leaking to `/present`.
5. **Group 7 (Notes & AI Bible Study, #41–#45)** needs enhanced Notes Library search/tagging/pinning/markdown preview (#43, #44) and exposed Scripture/Reference validation UI (#42).
6. **Group 8 (Displays, Devices, Reliability, #46–#52)** needs Multi-Display Calibration (#46), saved Display Profiles (#47), Hardware Device Profiles (#48), Offline Content Synchronization manifest/check (#49), atomic WAL-safe Backup/Restore (#50), and expanded Performance Monitoring metrics (#52).
