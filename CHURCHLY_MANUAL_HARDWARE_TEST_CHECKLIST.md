# CHURCHLY — MANUAL HARDWARE & SANCTUARY FIELD TEST CHECKLIST

This checklist covers all physical sanctuary hardware, live external internet, and multi-device church LAN behaviors that **cannot** be physically executed inside a headless sandbox container and **must** be verified on-site by the media/AV team before first Sunday service use.

---

## Pre-Check Safety Rule
- [ ] **Download Off-Container Backup:** Open **Settings -> Database -> Export Full Backup (`.db`)** and **Export Portable Bundle (`.churchly.json`)**, and save both files to external church storage (USB drive / church NAS / cloud folder) before live testing.

---

## 1. Extended Projector & Dual-Display Hardware (HDMI / DisplayPort)
- [ ] Connect the sanctuary projector (HDMI/DisplayPort) and configure OS Extend Desktop mode (not mirror).
- [ ] Open `/present` in a borderless/fullscreen browser window dragged onto the sanctuary projector screen; confirm `F` enters clean fullscreen with **zero** cursor/toolbar/scrollbars.
- [ ] Open `/present?channel=secondary` on an overflow/cry-room display (if used) and verify `independent` vs `mirror` display mode switching.
- [ ] Adjust **Settings -> Display Calibration** (`marginPct`, `scalePct`, `offsetX`, `offsetY`) to eliminate physical projector bezel clipping/overscan and confirm alignment holds across browser reloads.

---

## 2. Mobile & Tablet Church Wi-Fi Devices (`/remote`, `/stage`, `/audience`, `/connect`)
- [ ] Connect at least 2 smartphones (iOS Safari + Android Chrome) and 1 stage tablet to the **same church Wi-Fi / LAN** as the host PC.
- [ ] Scan the **Congregation QR Code** (`/audience?token=...`) from a phone:
  - [ ] Submit a live poll vote, a Q&A question, and a scripture quiz answer; confirm `< 1s` arrival in operator Studio and projection onto `/present`.
  - [ ] Rotate the QR token in Studio and confirm old phone tabs display the **Reconnect** recovery banner instead of silent errors.
- [ ] Open `/connect` on a phone: confirm published announcements/events appear cleanly in Arabic RTL and English LTR while private operator service notes never appear.
- [ ] Open `/stage` and `/stage?mode=musician` on the pulpit/worship tablet: trigger speaker handoff, timer start/pause, stage announcement, and ChordPro hymn slide; confirm chords appear **only** on `/stage?mode=musician` and **never** on `/present` or `/audience`.
- [ ] Open `/remote` on an operator phone using the pairing code and test slide Next/Prev, Black screen, and Video Play/Pause.

---

## 3. External Internet Links & YouTube Embeds (From Church ISP)
- [ ] Import a public church worship video URL (`https://www.youtube.com/watch?v=...`) via **Media Center -> Import URL**.
- [ ] Project it live on `/present`: verify smooth video & audio playback through the sanctuary projector and sound system **without** `error 150` (container datacenter IPs trigger YouTube anti-bot blocks; verify on your real church internet connection).
- [ ] Test switching away from the YouTube slide to a Scripture slide and back again cleanly.
- [ ] Test switching **Offline Mode ON** mid-session: verify pre-imported local MP4/MP3/images/PPTX project uninterruptedly with **zero** network dependency.

---

## 4. Microphones, Mixers, Cameras & Live Stream RTMP (Live Studio)
- [ ] Connect sanctuary USB audio interface / soundboard feed and camera/capture card to the operator PC.
- [ ] In **Live Studio**: grant OS browser microphone & camera permissions once; verify VU audio meters react accurately to live speech/singing with acceptable latency and no feedback loop.
- [ ] Record a short 30-second test clip (`Start Recording` -> `Stop`) and confirm playback of the saved MP4/WebM recording with synchronized audio.
- [ ] Enter a private/unlisted test stream key for **YouTube Live** or **Facebook Live** RTMP output:
  - [ ] Run a 5-minute test stream (`1080p` and `720p`) and verify audio-video sync, dropped-frame rate `< 1%`, and bitrate stability on the receiving platform.
- [ ] **Subtitle Generator (#25) Verification:**
  - [ ] Test live online Gemini transcription (`gemini-3.5-transcribe`) on an Arabic & English audio clip when `GEMINI_API_KEY` is configured and Online Mode is enabled.
  - [ ] *(Optional offline setup)* If full offline speech-to-text transcription is required without internet, place local Whisper binary + GGUF model weights inside `data/models/` and test offline generation.

---

## 5. Multi-Hour Pre-Service Soak Test
- [ ] Leave the sanctuary console running continuously for **2–4 hours** with `/present`, `/stage`, `/audience`, and `/connect` open, executing periodic slide advances, Bible lookups, and theme transitions.
- [ ] Check **Settings -> Performance Monitoring** after the soak: verify stable memory RSS (`< 1 GB`), low SQLite ping (`< 5 ms`), zero UI freezes, and run a final `.db` backup before Sunday worship.
