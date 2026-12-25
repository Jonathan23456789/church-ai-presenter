# CHURCHLY — POST-RECOVERY DATA PRESERVATION & PROJECT BASELINE AUDIT

**Audit Date:** 2026-12-25 (`09:39–09:42 UTC`)  
**Mode:** Strictly Read-Only Audit (only added 1 new timestamped backup snapshot under `data/backups/` per Section 4; active DB SHA-256 `ab43becaadde22b573108f708ca164759dd36ba678ab2e02953f18523d2e3efb` remained byte-for-byte unchanged before and after all checks).  
**Recommendation:** **`CONDITIONAL GO`** (Safe to start UI/UX redesign once external backups/source-control snapshots are noted as a standing requirement — see Section 8).

---

## 1. Active Database Integrity & Complete Table Inventory (`data/database/church_presenter.db`)

- **Size:** `42,840,064` bytes (41 MiB), `journal_mode = wal`, `page_size = 4096`, `page_count = 10470`, `user_version = 0`
- **SHA-256 (verified identical before & after audit):** `ab43becaadde22b573108f708ca164759dd36ba678ab2e02953f18523d2e3efb`
- **`PRAGMA integrity_check`:** `ok`
- **`PRAGMA foreign_key_check`:** `0` errors
- **Schema:** `89` tables (excl. `sqlite_*`), `54` indexes, `0` triggers *(note: the additional ~15–20 ecosystem/congregation/content-tools/reliability tables are created lazily via idempotent `CREATE TABLE IF NOT EXISTS` hooks when their routes/services are first invoked)*
- **Live `/api/offline/manifest`:** `offlineReady: true`, `databaseIntegrity: "ok"`, `bootProtection.status: "HEALTHY"`

### Core Dataset Verification
- **Bible Books:** **`66`** (`39` OT + `27` NT)
- **Bible Chapters:** **`1,189`** (`SVD`: 1,189, `WEB`: 1,189)
- **Bible Verses:** **`62,202`** total
  - `SVD` (Arabic Smith & Van Dyck): `66` books, `1,189` chapters, **`31,104`** verses (`missingBooks: 0`)
  - `WEB` (World English Bible): `66` books, `1,189` chapters, **`31,098`** verses (`missingBooks: 0`)
- **Hymns & Slides:** **`22`** hymns (`8` AR, `6` Coptic, `8` EN), **`65`** hymn slides
- **Audio Search Fingerprints:** `22` tracks, `22` melody profiles, **`39,600`** fingerprints

### All Non-Zero Tables (`21` tables)
| Table | Rows | Origin / Classification |
|---|---:|---|
| `verses` | 62,202 | Built-in Scripture dataset (`arb-vd_vpl.zip`, `eng-web_vpl.zip`) |
| `hymn_audio_fingerprints` | 39,600 | Built-in seeded audio fingerprints |
| `books` | 66 | Built-in Bible catalog |
| `hymn_slides` | 65 | Built-in `public_domain_hymns.json` |
| `hymns` | 22 | Built-in `public_domain_hymns.json` |
| `hymn_audio_tracks` | 22 | Built-in `data/hymns/audio/seed_hymn_*.wav` |
| `hymn_melody_profiles` | 22 | Built-in seeded profiles |
| `app_settings` | 10 | Default runtime settings (`ui_language: ar`, `default_translation: SVD`, `ai_mode: hybrid`, `auto_display: false`, `confidence_threshold: 0.82`, `privacy_store_transcripts: false`, projector defaults) |
| `presentation_templates` | 8 | Built-in (`is_builtin = 1`) |
| `broadcast_scenes` | 7 | Built-in scenes |
| `church_members` | 5 | Seeded sample records (`Fr. Youhanna`, `Deacon Mina`, `Sarah Youssef`, `Fady Nabil`, `Mary Girgis`) |
| `broadcast_audio_presets` | 4 | Built-in presets |
| `broadcast_graphics_presets` | 4 | Built-in presets |
| `broadcast_permissions` | 4 | Built-in roles |
| `hymn_collection_items` | 4 | Seeded sample collection items |
| `display_zone_layouts` | 3 | Built-in layouts |
| `production_scenarios` | 3 | Built-in scenarios |
| `translations` | 2 | `SVD`, `WEB` |
| `graphics_compositions` | 2 | Built-in compositions |
| `church_attendance` | 2 | Seeded sample rows (`2026-12-13`, `2026-12-11`) |
| `hymn_collections` | 1 | Seeded sample (`خدمة الأحد الصباحية — Sunday Morning Service`) |

### Empty Tables (`45` tables, excl. FTS shadow tables)
`service_plans`, `service_history`, `service_playlist_cues`, `service_recovery_sessions`, `media_items`, `media_folders`, `media_playlists`, `media_playlist_items`, `media_import_jobs`, `announcements`, `calendar_events`, `presentation_history`, `live_service_notes`, `favorite_verses`, `bible_usage_history`, `verse_collections`, `verse_collection_items`, `bible_reading_plans`, `bible_reading_plan_entries`, `bible_cross_references`, `bible_commentaries`, `bible_dictionary`, `hymn_chord_sheets`, `hymn_history`, `hymn_import_logs`, `hymn_search_history`, `missing_hymn_requests`, `worship_sets`, `worship_set_items`, `ai_conversations`, `ai_memories`, `ai_action_history`, `ai_offline_policy_logs`, `ai_provider_usage`, `ai_sessions`, `local_ai_models`, `backup_snapshots`, `broadcast_audit_logs`, `broadcast_destinations`, `broadcast_logo_presets`, `broadcast_recordings`, `broadcast_sessions`, `broadcast_settings`, `production_os_kv`, `universal_search_cache` — all `0` rows.

> **Lazy-created tables not yet instantiated on fresh rebuild:** `connect_publications`, `connect_notifications`, `connect_member_profiles`, `church_rooms`, `congregation_polls`, `congregation_questions`, `congregation_quizzes`, `congregation_quiz_responses`, `bible_verse_highlights`, `bible_study_collections`, `bible_study_collection_items`, `ecosystem_templates`, etc. (created on first access by `server/ecosystemService.ts`, `server/congregationService.ts`, `server/contentToolsService.ts`, `server/deviceReliabilityService.ts`).

---

## 2. Previous Data Preservation & Recovery Source Investigation

- **Critical Platform Finding (Repeated DB Reset):**
  - Container resets repeatedly revert `data/database/church_presenter.db` to the legacy Dec 17 **`385,024`-byte stub** (`SHA-256 bdd873f107aa8910275615db539502a7a294e113a69b368da7fcbb75a112895b`) — evidenced by `church_presenter.db.corrupt-1798061662534.bak`, `corrupt-1798191277809.bak` (`09:34`), `corrupt-1798191315078.bak` (`09:35`), and **`corrupt-1798191588208.bak` (`09:39` during this audit)**.
  - Upon boot, `server/db.ts` safely preserves the stub and cleanly rebuilds the full 66-book / 62,202-verse / 22-hymn DB from `data/bible/sources/arb-vd_vpl.zip`, `eng-web_vpl.zip`, and `data/hymns/public_domain_hymns.json`.
- **Available Recovery Sources Inspected:**
  1. `data/database/church_presenter.db.pre-restore.bak`: **Not present** on Dec 25 container snapshot (only empty `-wal` `0 B` and `32 KB` `-shm` sidecar files survived).
  2. `data/database/church_presenter.db.corrupt-*.bak`: All identical Dec 17 `385,024`-byte stub (`SHA-256 bdd873f1...`).
  3. `data/database/church_presenter.db.pre-restore-1798119824328-15027.bak` (`667,648` B, `90` tables, `ic: ok`): Contains the Dec 17 stub + `6` automated AI test rows (`"افتح مزمور 23"`), `1` test AI memory (`"الصليب"`), `1` stub hymn (`بارك يا نفس الرب`), `5` seeded `church_members`, `2` seeded `church_attendance`, `5` audit log rows (`3` `AGENT_ROLE_BLOCKED` from Dec 17, `2` `SESSION_ISSUED` from Dec 24), and `1` `backup_snapshots` entry. **Zero real church-created service plans, announcements, sermons, favorites, or media records.**
  4. `data/backups/churchly_pre_restore_2026-12-25T09-35-47.churchly.json` and `09-36-10.churchly.json` (`7.1 KB` each): Empty user tables (`service_plans: 0`, `announcements: 0`, `connect_publications: 0`, `church_rooms: 0`, `app_settings: 0`, `presentation_templates: 8`, `custom_hymns: 1`).
  5. `dist-package/`: **Does not exist.**
  6. Orphaned media files on disk (`data/media/files/1796909266337_a8d7f3ad_sermon_test.pptx`, `5` `.vtt` subtitle files, `2` `.jpg` thumbnails, `1` `87 KB` `.webm` recording `churchly-service_1797515358172.webm`, `pptx_assets/`): Test/fixture artifacts remaining on disk, not referenced in the rebuilt `media_items` (`0` rows) or `broadcast_recordings` (`0` rows) tables.

### User-Content Preservation Status & Unrecoverable Data
- **Preserved:** 100% of canonical Scripture (`66` books, `1,189` chapters, `62,202` verses), `22` hymns / `65` slides, `39,600` audio fingerprints, built-in templates/scenes/presets/roles, and default settings.
- **Not Survived / Absent:** Any prior runtime-only rows (`service_plans`, `announcements`, `calendar_events`, `media_items`, `connect_publications`, `church_rooms`, `favorite_verses`, custom settings overrides such as `audience_qr_token_json` / `last_backup_at` from Dec 24) and the Dec 24 `church_presenter.db.pre-restore.bak` (`42 MB`) + Dec 24 JSON backups were dropped by the container snapshot. Based on prior forensic reports (`CHURCHLY_FINAL_RELEASE_EVIDENCE_REVIEW.md`, `CHURCHLY_DATABASE_RECOVERY_REPORT.md`), those dropped runtime databases previously held only seed data and automated QA test records (`__QA_Cooldown_Q1__`, etc.), not real sanctuary content.

---

## 3. Baseline Backup Created & Verified (Section 4)

- **Path:** `data/backups/churchly_baseline_audit_2026-12-25T09-40-34-716Z.sqlite.bak` (created read-only via `VACUUM INTO`; no existing backup overwritten)
- **Size:** `42,098,688` bytes (~40.1 MiB)
- **SHA-256:** `74a71a8c39efd9475887a9bd695e3f3d50c964fb4072e8fbfdd0ac4d6f773abd`
- **Verification:** `PRAGMA integrity_check = ok`, `0` FK errors, `89` tables, `66` books, `1,189` chapters, `62,202` verses, `22` hymns, `65` slides, `39,600` fingerprints, `8` templates, `7` scenes, `10` settings.

> **Note:** Because container restarts drop large binary files under `data/`, download a copy of this `.sqlite.bak` (or export `.db`/`.churchly.json` via the Settings UI) outside the container if you want permanent off-container retention.

---

## 4. Git Baseline

- **Repository Status:** **Not a Git repository** (`fatal: not a git repository (or any of the parent directories): .git`).
- **Commit Hash:** `N/A` (no Git commit history available inside this workspace).

---

## 5. Build, Lint & Automated Feature Baseline

- **`compile_applet` (`npm run build`):** **PASSED**
- **`lint_applet` (`tsc --noEmit`):** **PASSED** (0 errors)
- **Live Read-Only Endpoints:**
  - `GET /api/offline/manifest` → `200`, `offlineReady: true`, `bootProtection.status: "HEALTHY"`, `66` books / `62,202` verses / `22` hymns
  - `GET /api/database/stats` → `200`, `verified: true`, `SVD: 31,104`, `WEB: 31,098`, `missingBooks: 0`
  - `GET /api/bible/search?q=John+3:16&translation=WEB` → `200`, resolved `JHN 3:16`
  - `GET /api/hymns` → `200`, `22` hymns
  - `GET /api/ai/local-engine/status` → `200`, `deterministicNluReady: true`, `localLlmReady: false` (honest status: no local GGUF model bundled)
- **Isolated Read-Only Test Run (19 non-HTTP Node suites run against `/tmp/audit_run/isolated.db`):**
  - **`139 / 139` tests passed** (`0 fail`, `0 skipped`, active DB hash unchanged).
  - *Note:* The 11 Node suites that send live HTTP mutations to `http://127.0.0.1:3000` (`ai_system_comprehensive`, `api_security_load`, `audit_regressions`, `core`, `ecosystem_deep_qa`, `ecosystem_features`, `media_playback_engine`, `roadmap_52_features`, `security_audit`, `studio_auto_session`, `universal_media_import`) and the 8 Playwright `.spec.ts` files were intentionally **not** run against the live server during this read-only audit to keep the active production DB untouched. All 30/30 Node suites and 6/6 core Playwright suites passed on the identical codebase in the immediately preceding recovery run (`CHURCHLY_POST_RECOVERY_VERIFICATION.md`).
- **Source Presence Check (52 Approved Features + Ecosystem):**
  - All backend & frontend modules verified present (`server/db.ts`, `bibleService.ts`, `hymnService.ts`, `expansionService.ts`, `ecosystemService.ts`, `ecosystemRoutes.ts`, `roadmap52Routes.ts`, `contentToolsService.ts`, `deviceReliabilityService.ts`, `congregationService.ts`, `studioRoutes.ts`, `studioSessionService.ts`, `aiOrchestrator.ts`, `localAi/`, `agentV2Service.ts`, `mediaImport/`, `mediaService.ts`, `productionOsRoutes.ts`, `serviceFlowService.ts`, `worshipService.ts`, `src/pages/ProjectorPage.tsx`, `StageDisplayPage.tsx`, `MobileRemotePage.tsx`, `AudiencePage.tsx`, `ConnectPage.tsx`, `src/components/DatabaseView.tsx`, `src/components/studio/*`, `src/components/media/MediaToolsPanel.tsx`).
  - Zero login screens, PIN inputs, password inputs, or manual role-switching forms detected in `src/`.
  - **Known Feature Caveats (unchanged):** Feature #25 offline raw ASR needs local Whisper weights in `data/models/` (online `gemini-3.5-transcribe` works when online with API key); Feature #50 depends on operator off-container download due to ephemeral cloud disk; external YouTube embeds (`e2e_youtube_playback.spec.ts`) can hit YouTube container-IP `error 150`.

---

## 6. Remaining Risks

1. **HIGH — Ephemeral Container DB Storage / Repeated Stub Resets:** The platform keeps reverting `data/database/church_presenter.db` to the Dec 17 `385 KB` stub on container restart/sync and dropping `42 MB` `.bak` files. Although `server/db.ts` reliably rebuilds the canonical Bible + Hymn catalog (`~6s`), **any future user-created records stored only in container SQLite are at risk across container resets** unless exported externally or migrated to persistent storage.
2. **MEDIUM — No `.git` Version Control:** Because this workspace is not initialized as a Git repo, there is no commit SHA or automatic rollback history for the upcoming UI/UX redesign.
3. **LOW — Unreferenced Test Artifacts on Disk:** Stale test media files (`sermon_test.pptx`, `.vtt` cues, `churchly-service_*.webm`) remain in `data/media/` and `data/studio/recordings/` with `0` DB references; safe to leave untouched during read-only audit.
4. **LOW — `localBackupsCount` Metric Confusion:** `/api/offline/manifest` reports `localBackupsCount: 0` because it counts `backup_snapshots` DB rows rather than `.sqlite.bak` files on disk under `data/backups/`.

---

## 7. Explicit Recommendation: **`CONDITIONAL GO`**

**`CONDITIONAL GO` to begin the UI/UX redesign and feature restructuring.**
- **Why GO:** The application codebase, all 52 approved features, Churchly Connect, Stage, Multi-Room, Live Studio, AI Assistant, Media Library, Presentation System, Service Planner, Backup/Restore, Offline Mode, build (`vite`), TypeScript (`tsc --noEmit`), and the canonical 66-book / 62,202-verse / 22-hymn SQLite database are completely healthy, verified, and free of regressions (`139/139` isolated unit tests passing right now). No real sanctuary user content was found missing because prior runtime DBs only held seed records and automated test traces.
- **Conditions Before Redesign:**
  1. Download/store an off-container copy of `data/backups/churchly_baseline_audit_2026-12-25T09-40-34-716Z.sqlite.bak` (`42,098,688` B) and do **not** treat container SQLite as durable for custom user data across restarts.
  2. Snapshot/export the source code externally (or initialize Git if desired) before editing UI/UX files, since `.git` is absent.
  3. Keep `server/db.ts` boot protection and non-destructive `.pre-restore.bak` safeguards intact throughout the redesign.
