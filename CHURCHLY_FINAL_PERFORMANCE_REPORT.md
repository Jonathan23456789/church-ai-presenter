# CHURCHLY — FINAL PERFORMANCE & SCALABILITY REPORT

**Measured Date:** 2026-12-24  
**Runtime Hardware (`container`):** Linux x64, 5 vCPU (`Intel Xeon @ 2.20 GHz`), `3,924 MB` RAM (`~2,491 MB` free), Node `v22+` + native `node:sqlite` (WAL mode).

---

## 1. Live Server & Database Telemetry (`/api/system/performance` & `/api/offline/manifest`)

| Metric | Measured Value | Threshold / Assessment |
|---|---|---|
| Node Process RSS Memory | `335.7 MB` | Healthy (`~8.5%` of host RAM) |
| V8 Heap Used / Total | `105.9 MB / 142.2 MB` | Low GC pressure; `< 7 MB` delta under load test |
| Host CPU Utilization | `8.7%` | Low idle & moderate request overhead |
| Event-Loop Lag | `1.25 ms` (idle) / `12.87 ms` (post-suite) | Responsive real-time WS delivery |
| SQLite Ping Latency | `0.07 ms – 0.09 ms` | Instantaneous FTS5/indexed lookups |
| Offline Manifest Query Latency (`62,202` verses) | `320.35 ms` | Full DB checksum & count sweep |
| Active API Rolling Stats (`sampleCount: 120`) | Avg `20.47 ms`, P95 `92.75 ms`, Errors `0%` | Well below 200ms P95 UI target |

---

## 2. Controlled Load Benchmarks (Executed After All Code Fixes)

### A. Core API & Multi-Client WebSocket Load (`tests/api_security_load.test.ts`)
- **HTTP Requests:** `250` concurrent requests (`concurrency = 25`)
- **Error Count / Rate:** `0` errors (**`0%`** failure rate)
- **Throughput:** **`52.2 req/sec`** (`4,788.9 ms` total)
- **Latency Distribution:**
  - `min`: `3.88 ms`
  - `median (P50)`: `416.27 ms`
  - `P95`: `833.02 ms`
  - `P99`: `1,042.59 ms`
  - `max`: `1,090.70 ms`
- **WebSocket Broadcast (5 Simultaneous Connected Clients, 5 Rounds):**
  - Average broadcast delivery: **`0.67 ms`**
  - `P95` broadcast delivery: **`1.25 ms`**
- **Test Runner Heap Delta:** `+6.98 MB`

### B. Ecosystem Concurrency Load (`tests/ecosystem_deep_qa.test.ts`)
- **HTTP Requests:** `100` concurrent ecosystem API calls (`concurrency = 20`)
- **Error Count:** `0` errors (**`0%`**)
- **Average Latency:** **`19.7 ms`**
- **P95 Latency:** **`34.0 ms`**

---

## 3. Browser Load & Production Bundle Metrics

### A. Real Chromium Navigation Timing (`tests/e2e_a11y_responsive.spec.ts`, `1024×768`)
- **TTFB:** `5 ms`
- **DOMContentLoaded (`DCL`):** `726 ms`
- **Load Event End:** `729 ms`
- **First Contentful Paint (`FCP`):** `876 ms`
- **Initial Document Transfer Size:** `1.7 KB`

### B. Vite Production Bundle Assets (`npm run build` -> `dist/`)
- Main SPA JavaScript bundle (`index-*.js`): `3.7 MB`
- Lazy-loaded PDF worker (`pdf.worker.min-*.mjs`): `1.3 MB`
- Code-split Live Studio module (`LiveStudioSection-*.js`): `442 KB`
- Compiled Tailwind v4 CSS (`index-*.css`): `127 KB`
- Dedicated AI NLU & Translation Web Workers: `58 KB` (`nluWorker`) + `3.6 KB` (`translationWorker`)

---

## 4. Scalability & Church-Operation Notes

1. **WebSocket Payload Caps:** `/ws` is capped at `2 MiB` and `/ws/broadcast` at `16 MiB`, preventing memory exhaustion from malformed or oversized client frames during live services.
2. **Recommended Local Sanctuary Tuning:** Running directly on a dedicated Windows/macOS/Linux sanctuary machine avoids container virtualization overhead; under heavy congregation polling/Q&A (`>100` concurrent phones on `/audience`), keeping Wi-Fi on a dedicated 5 GHz AP ensures sub-10ms WS synchronization.
3. **Long-Session Soak:** Automated concurrency bursts passed cleanly with zero leaked handles, though a 2–4 hour uninterrupted sanctuary dress rehearsal is recommended before Sunday live deployment (detailed in `/CHURCHLY_MANUAL_HARDWARE_TEST_CHECKLIST.md`).
