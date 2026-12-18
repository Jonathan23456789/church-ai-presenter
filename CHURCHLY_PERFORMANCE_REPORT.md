# Churchly — Performance & Load Report

**Date:** 2026-12-18  
**Environment:** Linux x86_64 (`Node v22.24.0`, Express + `ws` + `node:sqlite` on `http://127.0.0.1:3000`)  
**Honesty Note:** `k6` and `lighthouse` CLI binaries are not installed in this container (`BLOCKED` due to tool absence); real HTTP/WebSocket concurrency load metrics were captured via Node's native `fetch` + `ws` + `performance.now()`, and frontend Navigation/Paint timing metrics were captured directly inside live Chromium (`tests/e2e_a11y_responsive.spec.ts`).

---

## 1. Controlled HTTP Concurrency Load Benchmark

**Source:** `tests/api_security_load.test.ts` (`Controlled HTTP & WebSocket Performance Load Benchmark`)  
**Workload:** `250` concurrent HTTP requests across `25` parallel workers rotating over 5 core endpoints (`/api/health`, `/api/database/stats`, `/api/bible/search?q=الله`, `/api/hymns`, `/api/agent/v2/search?q=مزمور`).

| Metric | Measured Value | Target / Threshold | Status |
|---|---:|---:|---|
| **Total Requests** | 250 | — | Measured |
| **Concurrency** | 25 workers | — | Measured |
| **HTTP Errors** | **0 (`0.0%`)** | `< 1%` | **PASS** |
| **Total Wall Duration** | 5,466.2 ms | — | Measured |
| **Throughput** | **45.7 req/s** | — | Measured |
| **Min Latency** | 13.57 ms | — | Measured |
| **Median Latency (P50)** | **502.34 ms** | — | Measured |
| **P95 Latency** | **1,009.97 ms** | `< 1,500 ms` | **PASS** |
| **P99 Latency** | 1,229.26 ms | — | Measured |
| **Max Latency** | 1,462.27 ms | — | Measured |

**Interpretation:** Under 25 simultaneous callers mixing FTS5 Bible queries (`62,202` verses) and Agent V2 unified search, the single-process Node server maintained `0%` errors cleanly. Single-threaded synchronous SQLite query execution serializes CPU-bound FTS searches at `25` concurrency (explaining `p50 ~502ms` under saturation while light requests stay near `13.5ms`). For normal church operation (1–3 operators + 2–5 mobile/display clients), headroom is wide.

---

## 2. Multi-Client WebSocket Broadcast Latency

**Workload:** 5 concurrent WebSocket clients (`1` operator + `4` projectors) dispatching `controls:update` and measuring end-to-end broadcast receipt (`state:sync`) across all 4 projector listeners over 5 rounds:

| Metric | Measured Value |
|---|---:|
| **Connected Clients** | 5 (1 Operator + 4 Projectors) |
| **Average Broadcast Round-Trip** | **0.95 ms** |
| **P95 Broadcast Latency** | **1.36 ms** |

**Interpretation:** Sub-2ms slide/stage state synchronization ensures instantaneous projector switching during live worship services.

---

## 3. Local Arabic NLU Benchmark Latency

**Source:** `tests/arabic_benchmark_200.test.ts` (`211` Arabic & Egyptian Arabic utterances)

| Metric | Measured Value |
|---|---:|
| **Evaluated Utterances** | 211 |
| **Intent & Entity Accuracy** | **100.0% / 100.0% (`0.0%` FP)** |
| **Average Inference Latency** | **6.154 ms** |
| **P95 Inference Latency** | **19.219 ms** |

---

## 4. Browser Navigation, Paint & Bundle Footprint

### 4.1 Real Chromium Navigation & Paint Timing (`1024x768`, `tests/e2e_a11y_responsive.spec.ts`)
- **TTFB (Dev Server):** `6 ms`
- **DOMContentLoaded:** `933 ms`
- **Full Load Event:** `936 ms`
- **First Contentful Paint (FCP):** `1,136 ms`
- **HTML Document Transfer Size:** `1.7 KB`

### 4.2 Production Bundle Size (`npm run build` -> `dist/assets/`)

| Artifact | Size on Disk | Notes |
|---|---:|---|
| `index--Zjt1mQs.js` | **3.0 MB** | Primary React 19 SPA bundle (candidates for lazy splitting identified) |
| `pdf.worker.min-CIqJB0yW.mjs` | 1.3 MB | On-demand PDF rendering worker |
| `LiveStudioSection-CrF6_vqP.js` | 405 KB | Already code-split Live Studio workspace chunk |
| `index-CVl3sgTp.css` | 109 KB | Compiled Tailwind CSS v4 bundle |
| `nluWorker-D8vKdXCl.js` | 48 KB | Offline browser Web Worker NLU |
| `translationWorker-CWsjboq-.js` | 3.6 KB | Offline translation Web Worker |

---

## 5. Optimization Recommendations

1. **Lazy-Load Heavy Operator Tabs:** Split `ServicePlannerView`, `PresentationControlView`, `MediaCenterView`, and `TemplatesStudioView` using `React.lazy()` to trim `index-*.js` from `3.0 MB` toward `< 1.0 MB` for instant startup on older parish laptops.
2. **FTS5 Prepared Statement Caching / Pagination Limits:** Keep Bible and universal FTS search `LIMIT` tight (`<= 50`) when multiple users hit search simultaneously on shared LAN setups.
