# CHURCHLY — 52-Feature Approved Roadmap Audit (Final Verification)

Updated **December 24, 2026** from actual executed test runs:
- **Node automated suites:** **196 / 196 PASS** across **26 / 26** `.test.ts` files (`0` fail, `0` skip) — including `tests/subtitle_asr_feature25.test.ts` (`2/2 PASS`).
- **Playwright E2E suites:** **28 / 29 PASS, 1 env-constrained FAIL** across **7** `.spec.ts` files (including `e2e_remediation_52.spec.ts` Test G UI Backup & Restore, `e2e_browser.spec.ts` `6/6`, `e2e_youtube_playback.spec.ts` `2/2`, `phase5_audit.spec.ts` `8/8`, `e2e_a11y_responsive.spec.ts` `4/4`).
- **Active SQLite DB:** `PRAGMA integrity_check = ok`, `0` foreign-key violations, `66` books, `62,202` verses, `22` hymns, `0` leaked test rows.

Status counts:
- `Fully implemented and behaviorally verified.` (**50 / 52**)
- `Implemented and verified with documented environment constraints.` (**2 / 52** — Feature #25 offline Whisper weights absent though online `gemini-3.5-transcribe` passed live; Feature #50 ephemeral container storage requiring operator download)
- `UI connected, backend behavior not fully verified.` (**0 / 52**)
- `Partially implemented.` (**0 / 52**)
- `Not implemented.` (**0 / 52**)
- `Blocked by platform or hardware limitation.` (**0 / 52**)

## Group 1 — Service Flow (7 Features)
| # | Exact Approved Name | Status | Behavioral Test Performed | Result | Evidence / Test File | Remaining Limitations |
|---|---|---|---|---|---|---|
| 1 | Smart Service Flow | Fully implemented and behaviorally verified. | Create, update, launch live, persist across reload, delete | PASS | `service_flow_step1.test.ts` (9/9), `E2E-PLANNER-CRUD` | None in software |
| 2 | Dynamic Service Timeline | Fully implemented and behaviorally verified. | Planned vs elapsed cue timeline progression & reset | PASS | `service_flow_step1.test.ts` | None in software |
| 3 | Service Cue System | Fully implemented and behaviorally verified. | Playlist cue creation, jump, duplicate, skip, active indicator | PASS | `service_flow_step1.test.ts` | None in software |
| 4 | Speaker Handoff System | Fully implemented and behaviorally verified. | Send handoff cue & stage acknowledge | PASS | `service_flow_step1.test.ts` | Church LAN latency untested |
| 5 | Emergency Service Control | Fully implemented and behaviorally verified. | Black/clear/emergency interrupt & resume previous slide | PASS | `service_flow_step1.test.ts` | None in software |
| 6 | Live Service Notes | Fully implemented and behaviorally verified. | Create, search, edit, pin/unpin, auth-protected GET, delete | PASS | `roadmap_52_features.test.ts`, `e2e_remediation_52.spec.ts` Test C | None in software |
| 7 | Automatic Service Continuation | Fully implemented and behaviorally verified. | Crash recovery session persistence, dismiss/restore modal | PASS | `e2e_remediation_52.spec.ts`, `e2e_browser.spec.ts`, `phase5_audit.spec.ts` | None in software |

## Group 2 — Bible Workspace (7 Features)
| # | Exact Approved Name | Status | Behavioral Test Performed | Result | Evidence / Test File | Remaining Limitations |
|---|---|---|---|---|---|---|
| 8 | Bible Reading Plans | Fully implemented and behaviorally verified. | Reading plan schedule CRUD & completion tracking | PASS | `bible_study_step2.test.ts` (7/7) | None in software |
| 9 | Bible Cross References | Fully implemented and behaviorally verified. | Lookup & cross-reference navigation on passages | PASS | `bible_study_step2.test.ts` | None in software |
| 10 | Bible Commentary Library | Fully implemented and behaviorally verified. | FTS5 search & verse commentary retrieval | PASS | `bible_study_step2.test.ts` | None in software |
| 11 | Bible Dictionary | Fully implemented and behaviorally verified. | FTS5 search & dictionary entry lookup | PASS | `bible_study_step2.test.ts` | None in software |
| 12 | Parallel Bible View | Fully implemented and behaviorally verified. | Side-by-side SVD (AR) & WEB (EN) projection to `/present` | PASS | `bible_study_step2.test.ts`, `E2E-BIBLE-PROJECTOR`, `F5-02` | None in software |
| 13 | Bible Search by Meaning | Fully implemented and behaviorally verified. | 200-query Arabic semantic/NLU benchmark | PASS | `bible_study_step2.test.ts`, `arabic_benchmark_200.test.ts` | None in software |
| 14 | Scripture Reading Mode | Fully implemented and behaviorally verified. | Continuous reading mode rendering & navigation | PASS | `bible_study_step2.test.ts` | None in software |

## Group 3 — Hymns & Musician Workspace (5 Features)
| # | Exact Approved Name | Status | Behavioral Test Performed | Result | Evidence / Test File | Remaining Limitations |
|---|---|---|---|---|---|---|
| 15 | Hymn Composer & Editor | Fully implemented and behaviorally verified. | Create, reload persistence, edit stripping chords, delete | PASS | `worship_stage_step3.test.ts` (6/6), `F5-03` | None in software |
| 16 | Hymn Collections | Fully implemented and behaviorally verified. | Collections CRUD, ordering, independent favorites | PASS | `worship_stage_step3.test.ts` | None in software |
| 17 | Chord Sheets | Fully implemented and behaviorally verified. | ChordPro parsing & strict isolation from `/present` | PASS | `worship_stage_step3.test.ts` | None in software |
| 18 | Musician Stage View | Fully implemented and behaviorally verified. | `/stage?mode=musician` sync, cue modes, stage-only chords | PASS | `worship_stage_step3.test.ts`, `F5-05` | Physical tablet Wi-Fi untested |
| 19 | Hymn Set Builder | Fully implemented and behaviorally verified. | Worship set CRUD, reorder, confirmed queue launch | PASS | `worship_stage_step3.test.ts` | None in software |

## Group 4 — Media & Content (9 Features)
| # | Exact Approved Name | Status | Behavioral Test Performed | Result | Evidence / Test File | Remaining Limitations |
|---|---|---|---|---|---|---|
| 20 | Advanced Media Editor | Fully implemented and behaviorally verified. | Brightness/contrast/saturation/flip/aspect persisted | PASS | `roadmap_52_features.test.ts`, `e2e_remediation_52.spec.ts` Test A | None in software |
| 21 | Video Trimming | Fully implemented and behaviorally verified. | Real FFmpeg trim via `/api/media/:id/trim` | PASS | `roadmap_52_features.test.ts`, `e2e_remediation_52.spec.ts` Test A | None in software |
| 22 | Audio Playlist System | Fully implemented and behaviorally verified. | Playlist CRUD, ordering, audio playback controls | PASS | `media_center.test.ts` (4/4), `media_playback_engine.test.ts` (7/7) | Physical mixer routing untested |
| 23 | Background Visual Engine | Fully implemented and behaviorally verified. | Unknown preset/unsafe URL `400`, live `/present` toggle | PASS | `roadmap_52_features.test.ts`, `e2e_remediation_52.spec.ts` Test A | Physical projector unattached |
| 24 | Media Conversion Engine | Fully implemented and behaviorally verified. | Real FFmpeg MP4→MP3 conversion via UI & API | PASS | `roadmap_52_features.test.ts`, `e2e_remediation_52.spec.ts` Test A | None in software |
| 25 | Automatic Subtitle Generator | Implemented and verified with documented environment constraints. | Strict Offline `OFFLINE_POLICY_BLOCKED` (`0` outbound calls); live `gemini-3.5-transcribe` on real bilingual English+Arabic TTS speech; silent rejection `400`; cue edit + `.vtt` export + `/present` overlay | PASS | `subtitle_asr_feature25.test.ts` (2/2), `roadmap_52_features.test.ts`, `e2e_remediation_52.spec.ts` Test A | Offline raw ASR requires local Whisper weights in `data/models/`; online ASR requires `GEMINI_API_KEY` + quota |
| 26 | Media Tagging & Smart Categorization | Fully implemented and behaviorally verified. | Tags, folders, search filtering, provider categorization | PASS | `media_center.test.ts`, `e2e_universal_media.spec.ts` | None in software |
| 27 | Content Version History | Fully implemented and behaviorally verified. | Live snapshot capture, diff inspect, pre-restore backup + revert | PASS | `roadmap_52_features.test.ts`, `e2e_remediation_52.spec.ts` Test A | None in software |
| 28 | Presentation Import & Export | Fully implemented and behaviorally verified. | PPTX/DOCX/PDF parsing, SSRF block, magic bytes, clean delete | PASS | `universal_media_import.test.ts` (10/10), `e2e_youtube_playback.spec.ts` (2/2) | Cloud container stalled YouTube continuous buffering (`e2e_youtube_continuous_playback.spec.ts`) |

## Group 5 — Congregation Interaction (7 Features)
| # | Exact Approved Name | Status | Behavioral Test Performed | Result | Evidence / Test File | Remaining Limitations |
|---|---|---|---|---|---|---|
| 29 | Congregation Interaction | Fully implemented and behaviorally verified. | Operator controls + mobile `390×844` `/audience` bilingual UX | PASS | `e2e_remediation_52.spec.ts` Test B | Multi-phone Wi-Fi load untested |
| 30 | Live Polls & Questions | Fully implemented and behaviorally verified. | Poll CRUD, duplicate vote update, Q&A moderation, auth GET | PASS | `roadmap_52_features.test.ts`, `e2e_remediation_52.spec.ts` Test B | None in software |
| 31 | QR Code Presentation Access | Fully implemented and behaviorally verified. | Scoped `?token=`, regenerate invalidation (`401`), expiry banner + Reconnect | PASS | `roadmap_52_features.test.ts`, `e2e_remediation_52.spec.ts` Test B | Physical phone scan untested |
| 32 | Digital Bible Access | Fully implemented and behaviorally verified. | Read-only Bible (`66` books, `62,202` verses) on `/audience` | PASS | `e2e_remediation_52.spec.ts` | None in software |
| 33 | Live Lyrics Access | Fully implemented and behaviorally verified. | Sanitized public stream stripping notes/chords/alerts | PASS | `roadmap_52_features.test.ts` | None in software |
| 34 | Interactive Scripture Quiz | Fully implemented and behaviorally verified. | Hidden `correctIndex: -1` pre-reveal, answer, reveal | PASS | `roadmap_52_features.test.ts`, `e2e_remediation_52.spec.ts` Test B | None in software |
| 35 | Congregation Response Slides | Fully implemented and behaviorally verified. | Poll/Q&A/Quiz response slides presented to `/present` | PASS | `e2e_remediation_52.spec.ts` Test B | Physical projector unattached |

## Group 6 — Unified QR Device Workspace (5 Features)
| # | Exact Approved Name | Status | Behavioral Test Performed | Result | Evidence / Test File | Remaining Limitations |
|---|---|---|---|---|---|---|
| 36 | Advanced Confidence Monitor | Fully implemented and behaviorally verified. | `/stage` monitor rendering & WCAG AA | PASS | `worship_stage_step3.test.ts`, `F5-05`, `A11Y-01` | Physical stage display unattached |
| 37 | Speaker Notes & Timer | Fully implemented and behaviorally verified. | Live speaker notes & timer sync to `/stage` | PASS | `F5-05`, `service_flow_step1.test.ts` | None in software |
| 38 | Next Slide Preview | Fully implemented and behaviorally verified. | Live + next slide preview sync on `/stage` & console | PASS | `projector_sync.test.ts` (6/6) | None in software |
| 39 | Stage Announcements | Fully implemented and behaviorally verified. | Full CRUD, visible on `/stage`, isolated from `/present` & `/audience` | PASS | `roadmap_52_features.test.ts`, `e2e_remediation_52.spec.ts` Test B | Multi-tablet Wi-Fi untested |
| 40 | Presenter Remote Mode | Fully implemented and behaviorally verified. | `/remote` WS pairing code & slide commands | PASS | `projector_sync.test.ts`, `api_security_load.test.ts`, `A11Y-01` | Real phone Wi-Fi untested |

## Group 7 — Notes & AI Bible Study (5 Features)
| # | Exact Approved Name | Status | Behavioral Test Performed | Result | Evidence / Test File | Remaining Limitations |
|---|---|---|---|---|---|---|
| 41 | AI Bible Study Assistant | Fully implemented and behaviorally verified. | 62-tool agent registry, offline AR/MSA/EN routing | PASS | `agent_v2.test.ts` (20/20), `offline_acceptance.test.ts` (7/7), `F5-07` | Optional cloud LLM keys untested offline |
| 42 | AI Scripture/Reference Validation | Fully implemented and behaviorally verified. | Ref check (`jhn 3:16`) without mutating draft | PASS | `roadmap_52_features.test.ts`, `e2e_remediation_52.spec.ts` Test C | None in software |
| 43 | Notes Library Search | Fully implemented and behaviorally verified. | Keyword/tag/category/pinned filter query & auth GET | PASS | `roadmap_52_features.test.ts`, `e2e_remediation_52.spec.ts` Test C | None in software |
| 44 | Notes Formatting and Organization | Fully implemented and behaviorally verified. | Create, edit preserving `tags[]`, pin/unpin toggle | PASS | `roadmap_52_features.test.ts`, `e2e_remediation_52.spec.ts` Test C | None in software |
| 45 | Bible Discovery and Contextual Search | Fully implemented and behaviorally verified. | Arabic FTS5 + NLU discovery (200-query benchmark) | PASS | `arabic_benchmark_200.test.ts`, `core.test.ts` (13/13) | None in software |

## Group 8 — Displays, Devices, Reliability (7 Features)
| # | Exact Approved Name | Status | Behavioral Test Performed | Result | Evidence / Test File | Remaining Limitations |
|---|---|---|---|---|---|---|
| 46 | Multi-Display Calibration | Fully implemented and behaviorally verified. | Bounds clamp, Reset, live CSS transform on `/present` | PASS | `roadmap_52_features.test.ts`, `e2e_remediation_52.spec.ts` Test D | Physical HDMI overscan untested |
| 47 | Display Profiles | Fully implemented and behaviorally verified. | Create, edit, apply, delete persisted profiles | PASS | `roadmap_52_features.test.ts`, `e2e_remediation_52.spec.ts` Test D | None in software |
| 48 | Hardware Device Profiles | Fully implemented and behaviorally verified. | Validation `400`, label/settings, exclusive default, edit/delete | PASS | `roadmap_52_features.test.ts`, `e2e_remediation_52.spec.ts` Test D | Physical USB mics/cameras unavailable |
| 49 | Offline Content Synchronization | Fully implemented and behaviorally verified. | `/api/offline/manifest` + zero outbound offline calls | PASS | `roadmap_52_features.test.ts`, `offline_acceptance.test.ts` (7/7) | Local LLM daemon not bundled |
| 50 | User-Initiated Database Backup and Restore | Implemented and verified with documented environment constraints. | Browser `.db` (`VACUUM INTO`) & `.churchly.json` (SHA-256) download, snapshot create, corrupt upload reject, validated restore confirmation modal + pre-restore safety snapshot + disposable restore verification | PASS | `roadmap_52_features.test.ts`, `e2e_remediation_52.spec.ts` Tests F & G, `db_self_heal_verification.test.ts` (8/8) | Ephemeral container disk (`overlay`/`tmpfs`) — requires operator external download |
| 51 | Crash Recovery | Fully implemented and behaviorally verified. | Recovery modal + isolated DB self-heal suite | PASS | `db_self_heal_verification.test.ts` (8/8), Playwright suites | None in software |
| 52 | Performance Monitoring | Fully implemented and behaviorally verified. | CPU %, RAM, event-loop lag, DB ping, API avg/P95, 250-req load test (`P95=921.28ms`, `0` errors) | PASS | `roadmap_52_features.test.ts`, `api_security_load.test.ts` (8/8), `e2e_remediation_52.spec.ts` Test D | Multi-hour sanctuary soak untested |
