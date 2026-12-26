# Walkthrough & Verification Summary

# Security Summary

**Reviewed Files**: 42 server modules and 50+ frontend components and hooks  
**Issues Resolved**: 6 verified issues in this hardening pass (plus 4 previously verified baseline protections)

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Spoofable QR & Link Base URLs | `server/phase2Routes.ts`, `server/roadmap52Routes.ts`, `server.ts` | 54, 101, 4166 | QR code URLs and remote join links accepted unvalidated `Host` and `X-Forwarded-Host` header values directly into generated links. | Medium | Fixed | Added shared strict hostname sanitization (`getSafeRequestBaseUrl`) allowing only valid hostname/port characters and safe fallback defaults. |
| Missing Session & CSRF on Remote Code Reset | `server.ts`, `src/components/MobileRemoteSetupView.tsx` | 4189, 35 | Regenerating the mobile remote pairing code (`POST /api/remote/regenerate`) lacked server-side session and CSRF verification, allowing unauthorized pairing code resets. | Medium | Fixed | Enforced server session (`401`) and CSRF (`403`) checks on `POST /api/remote/regenerate` and upgraded the client button to send authenticated `studioFetch` requests. |
| Missing Session & CSRF on Disk Backup Snapshot | `server.ts` | 4083 | Creating manual backup snapshots on disk (`POST /api/backup/snapshot`) did not validate the operator session or CSRF token. | Medium | Fixed | Required valid `churchly_session` (`401`) and matching `x-studio-csrf` token (`403`) before creating backup files. |
| Unsafe Image Formats in PPTX Exporter | `server/phase3DocumentService.ts` | 349 | Local PPTX image assets were forwarded directly into the presentation exporter's transitive `image-size` dependency without checking magic bytes, leaving an exposure to two upstream high-severity parser DoS advisories (`JXL`/`HEIF`/`ICNS`). | High | Fixed | Enforced extension allowlisting (`.png`, `.jpg`, `.jpeg`, `.gif`, `.bmp`, `.webp`, `.svg`) plus strict file-header magic-byte verification (`isVerifiedSafePptxImageFile`) rejecting JXL, HEIF, and ICNS payloads before export. |
| WAL Sidecar Loss on Corrupt DB Boot | `server/db.ts` | 1868, 2388 | Corrupt database recovery previously closed SQLite and deleted `-wal`/`-shm` sidecars before preserving a forensic copy of uncommitted WAL frames. | Medium | Fixed | Preserved non-empty `-wal` and `-shm` sidecars alongside `.corrupt-*.bak` before SQLite connection cleanup, and required full hymn counts (`>= 20`) during candidate backup validation. |
| Transitive Dependency Advisories | `package.json` / `bun.lock` | — | `bun audit` flags two high-severity transitive advisories inside `pptxgenjs > image-size@1.2.1` (upstream `pptxgenjs@4.0.1` pins `^1.2.1`). | Medium | Mitigated in Code | Blocked untrusted/affected formats (`.jxl`, `.heif`, `.heic`, `.icns`) with magic-byte checks in `resolvePptxLocalImageAsset` so vulnerable parser paths are never reached. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Zero-Login Automatic Operator Session | `server/studioSessionService.ts` | Issues 256-bit random `HttpOnly` cookies (stored server-side as SHA-256 hashes only) with timing-safe `x-studio-csrf` verification and strict `Origin`/`Sec-Fetch-Site` checks. |
| Snapshot Deletion & Database Restore Auth | `server.ts` | `DELETE /api/backup/snapshot/:filename`, `POST /api/database/restore`, and `POST /api/backup/restore` enforce both server session authentication (`401`) and CSRF/origin verification (`403`). |
| Database Boot Protection & Self-Heal | `server/db.ts` | Protects existing 66-book databases from incomplete stub overwrites, preserves `.pre-restore.bak` immutably, deduplicates identical `.corrupt-*.bak` artifacts, and passes `PRAGMA integrity_check = ok`. |
| SSRF & SVG XSS Hardening | `server/universalHymnFinder.ts`, `src/shared/mediaUtils.ts` | Outbound hymn/media URL fetches block loopback, private, and cloud metadata IPs; SVG uploads and embedded PPTX vectors strip scripts, event handlers, `<foreignObject>`, and `javascript:` URIs. |
| WebSocket Origin & Payload Caps | `server.ts`, `server/studioRoutes.ts` | `/ws` caps frames at `2 MiB` and validates operator sessions or scoped pairing/QR tokens; `/ws/broadcast` caps frames at `16 MiB` and rejects unauthorized (`401`) or cross-origin (`403`) upgrades. |

## PoC Verification

### 1. Host Header Spoofing in QR & Join Links
#### Summary
| Field | Value |
|---|---|
| Issue Type | Untrusted Host / Forwarded-Host URL Construction |
| Impact | Medium |
| Affected File | `server.ts:4163`, `server/phase2Routes.ts:53`, `server/roadmap52Routes.ts:101` |
| Test Scenario | `GET /api/remote/info`, `GET /api/congregation/qr`, and `GET /api/phase2/qr/access-types` sent with `X-Forwarded-Host: evil.example/phish@127.0.0.1` |

#### How It Was Fixed
Added shared `sanitizeHostHeader` and `getSafeRequestBaseUrl` helpers that accept only strict hostname/port characters and fall back to verified server defaults whenever malformed headers are supplied.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Forged `X-Forwarded-Host: evil.example/phish@127.0.0.1` reaches `getSafeRequestBaseUrl(req)` | Enters header sanitizer |
| 2 | Regex `/^[a-z0-9.\-:\[\]]+$/i` rejects `/` and `@` inside `sanitizeHostHeader` | Forged header discarded |
| 3 | Response falls back to safe server host (`localhost:3000` / LAN IP) | **Handled Safely** |

#### Conclusion
**Fix Verified** — Verified in live HTTP regression test (`Audit Regression 5` in `tests/audit_regressions.test.ts`); QR payloads never contain injected external domains or path components.

---

### 2. Unauthenticated Pairing Regeneration & Disk Snapshots
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Session & CSRF Validation on State-Changing Routes |
| Impact | Medium |
| Affected File | `server.ts:4083,4189` & `src/components/MobileRemoteSetupView.tsx:35` |
| Test Scenario | `POST /api/remote/regenerate` and `POST /api/backup/snapshot` sent without session cookie, and with valid cookie but missing `x-studio-csrf` header |

#### How It Was Fixed
Added `getStudioSessionFromRequest` (`401`) and `verifyCsrfForMutation` (`403`) checks to both endpoints and updated `MobileRemoteSetupView` to send `studioFetch` requests.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated `POST` hits `/api/remote/regenerate` or `/api/backup/snapshot` | Returns `401 Unauthorized` |
| 2 | Authenticated `POST` without `x-studio-csrf` hits `verifyCsrfForMutation` | Returns `403 Forbidden` |
| 3 | UI button calls `studioFetch('/api/remote/regenerate')` with cookie + CSRF | Pairing code rotates safely (**Handled Safely**) |

#### Conclusion
**Fix Verified** — Confirmed via `Audit Regression 4` (`tests/audit_regressions.test.ts`) and live Playwright browser verification (`regeneratedOk: true`).

---

### 3. Malformed Image Asset Filtering Before PPTX Export
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unvalidated Image Format Passed to Parser Dependency |
| Impact | High |
| Affected File | `server/phase3DocumentService.ts:349` |
| Test Scenario | PPTX export deck referencing disguised `.png`/`.jpg`/`.icns` assets carrying `icns` and `ftypheic` magic headers |

#### How It Was Fixed
`isVerifiedSafePptxImageFile` validates both file extension allowlist and header magic bytes, rejecting ICNS, JXL, and ISO-BMFF HEIF payloads before `pptxgenjs` / `image-size` reads the file.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Disguised asset enters `resolvePptxLocalImageAsset` during PPTX export | Checked before `pptxgenjs` |
| 2 | Magic-byte inspection detects `icns` / `ftyp` container | Returns `false` (`null` path) |
| 3 | Deck exports cleanly without invoking vulnerable parser branches | **Handled Safely** |

#### Conclusion
**Fix Verified** — Confirmed via `Audit Regression 6` (`tests/audit_regressions.test.ts`).

---

### Overall Suite Verification Summary
- **Backend & Security Node Tests**: **242 / 242** subtests passing across **32 / 32** `.test.ts` files (`100%`).
- **Core UI/E2E Playwright Tests**: **35 / 35** browser tests passing across **8 / 8** core `.spec.ts` files (including **0** `axe-core` WCAG 2.1 AA critical/serious/moderate/minor violations across all 9 tested routes/views and **0** console/page/5xx errors).
- **External YouTube Container Environment**: `1 / 1` continuous stability spec passed (`0` console errors); `1 / 2` live embed workflow specs blocked strictly by YouTube container-IP Error `150` (with fallback UI verified passing cleanly).
- **SQLite Integrity & Scripture Dataset**: **66 / 66** Bible books (**62,202** verses across SVD & WEB), **22** hymns, `PRAGMA integrity_check = ok`, `PRAGMA foreign_key_check = 0`, Boot Protection `HEALTHY`.
