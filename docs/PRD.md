# Product Requirements Document (PRD) — atelier · SCORE

**Version:** 1.0  
**Status:** Commercial Release Specification  
**Brand:** `atelier · SCORE` (Atelier Score)  
**Category:** Multi-platform Smart TV Scoreboard & Venue Timer  
**Principle:** Local-First · Zero Cloud Cost · Quiet Luxury  

---

## 1. Product Positioning

**`atelier · SCORE`** is a commercial multi-platform scoreboard for Smart TVs and large-format displays, crafted at the intersection of three design disciplines:

- **10-Foot TV Ergonomics** — focus-driven card navigation, calm glass surfaces, instant legibility from 3–15 meters.
- **Dieter Rams** — honest functionality with zero visual clutter, maximizing clarity per square centimeter.
- **Swiss Chronometry** — strict modular grid, tabular numerals (`tabular-nums`), balanced spacing, and tactile acoustic feedback.

Key differentiator vs cluttered free scoreboards: **quiet-luxury aesthetics** that integrate naturally on 65–85" OLED/QLED panels inside club lounges, padel courts, and living rooms without turning the interior into a loud ad board.

### Color Architecture (Atelier Design Tokens)

| Token | Light Alabaster (Default) | Warm Charcoal (Dark Mode) |
| :--- | :--- | :--- |
| Canvas | `#EAE7E1` | `#1C1B19` |
| Panel | `#FAF8F5` | `#2C2A26` |
| Glass | `rgba(250, 248, 245, 0.84)` | `rgba(44, 42, 38, 0.84)` |
| Primary Ink | `#262523` | `#EFECE6` |
| Secondary Ink | `#6E6A63` | `#9E988E` |
| Hairline | `rgba(38, 37, 35, 0.11)` | `rgba(239, 236, 230, 0.11)` |

**Matte Pastel Team Accents:**
- Terracotta Clay `#C86D51` · Slate Mist Blue `#5B7C99` · Sage Olive `#6E8B74` · Warm Sand `#C5A880` · Lavender `#8A7CA8` · Matcha `#7E9C6B`

**Club Pro (Brushed Champagne):**
- Accent: `#A9814D` / `#D4B483`
- Gradient: `linear-gradient(135deg, #D4B483 0%, #A9814D 100%)`

---

## 2. Target Segments

| Segment | Use Cases | Core Value |
| :--- | :--- | :--- |
| **Padel / Tennis / Boxing / HIIT Clubs** | Round & rest timers, set/game counters, group sessions | Fast TV remote launch, resonant bronze gong & 3-2-1 countdown, gallery-grade look |
| **Basketball / Volleyball / Futsal** | Quarters & halves, fouls, timeouts, 24/14s shot clock, serve indicator | Large `tabular-nums` digits readable across the full court |
| **Billiards / Snooker Lounges** | Frame counters, breaks, match timer | Low-glare Warm Charcoal theme suited for dimly lit lounges |
| **Home Poker Tournaments** | Blind structure, antes, current/next level, breaks, player count, prize pool | Dealer controls the table from a phone via QR with zero internet; gentle blind-up chime |

---

## 3. Two-Tier 10-Foot UX Architecture (Smart TV)

Designed strictly for D-pad remote control (Up / Down / Left / Right, OK, Back, Menu) with no mouse or touchscreen required.

### Tier 1 — Primary Dashboard (10-Foot Home)
1. **Header Bar:**
   - `atelier · SCORE` wordmark and license badge (Free / Club Pro).
   - Local Wi-Fi remote status indicator (QR badge).
   - Theme switcher (`Alabaster` / `Charcoal`) and local system clock.
2. **Primary Cards Row (`1×4` Grid):**
   - Four focusable cards for 1-click remote launch:
     1. **Universal Scoreboard** (Score + venue timer)
     2. **Racket & Team Sports** (Padel, Tennis, Basketball, Volleyball, Futsal)
     3. **Intervals & Ring** (Boxing, HIIT, Tabata, EMOM)
     4. **Poker Director** (Blind levels, antes, break timer)
3. **Bottom Quick Presets & Remote Legend:**
   - Horizontal strip of featured presets for instant start without opening menus.
   - Concise remote hint bar (`Left/Right Select` · `OK Start` · `Menu All Modes` · `Q QR Remote`).

### Tier 2 — Secondary Slide-Over Drawer (3-Tab Drawer)
Opened via `Menu` / `Down` so the primary view stays uncluttered:
- **Tab 1 — Specialty Disciplines & Play-Off Bracket:** Extended modes (Snooker, Billiards, Table Tennis, Darts, Badminton, Water Polo) and tournament bracket view (4 / 8 / 16 participants).
- **Tab 2 — 20 Presets in 3 Columns:** Ready-to-play rule profiles (e.g., *Padel Bo3*, *Boxing 12×3 min*, *HIIT 40/20*, *Futsal 2×20 min*, *Basketball 4×10 min*, *Poker Turbo 10 min*) for instant launch.
- **Tab 3 — TV Settings:** Theme (Alabaster / Charcoal / Auto), pastel team color pair, WebAudio volume & sound preset, OLED burn-in protection (gentle pixel-shift), optional 4-digit Match PIN, and Club Pro subscription management.

---

## 4. Local Wi-Fi Referee & Dealer Remote ($0 Server Cost)

- **Entry Point:** The TV screen renders a QR code pointing to the local URL (`http://<LAN_IP>:<PORT>/remote.html`, or `./remote.html` in the web bundle).
- **Zero-Cloud Architecture:** All synchronization happens directly inside the local network (LAN) via the embedded lightweight server (`node server.js` using WebSocket/HTTP SSE) — **$0 cloud server cost**, zero dependency on external internet, sub-50 ms latency.
- **Access Control:** Optional **4-digit local Match PIN** configured on the TV so spectators cannot accidentally modify the score or reset the clock.
- **Phone Controls:**
  - `+1 / -1` scoring, set/quarter/round switching, timeouts, and fouls.
  - Timer start / pause / reset and next poker blind level.
  - Manual audio cues (gong, siren, whistle).
  - Haptic feedback and automatic theme sync with the TV.

---

## 5. Offline WebAudio Acoustic Engine

Built-in `Web Audio API` synthesizer generates signature venue sounds with zero external MP3/WAV downloads (100% offline):

| Cue | Acoustic Profile | Purpose |
| :--- | :--- | :--- |
| **Bronze Gong** | Harmonic bell resonance with smooth decay | Start & end of rounds in boxing, HIIT, CrossFit |
| **Basketball Siren** | Rich analog tone without harsh clipping | End of quarter / half / match |
| **Referee Whistle** | Modulated tone with crisp attack | Start/stop play, foul, timeout |
| **3-2-1 Countdown** | Dry Swiss chronometer pips | Final seconds of a round, serve, or rest |
| **Blind-Up Chime** | Soft two-note chime | Poker blind level increase |

---

## 6. Monetization & Conversion Funnel

### Pricing Plans

| Plan | Price | Trial | Purpose |
| :--- | :--- | :--- | :--- |
| **Free** | `$0` | — | Core scoreboard, basic cues, 1 preset per category, and basic Wi-Fi QR remote (`+1/-1` & timer start/pause) |
| **Personal Pro (Monthly)** | `$2.99/mo` | `7-day free trial` | Flexible access for personal use, coaches, and home tournaments |
| **Personal Pro (Annual)** | `$19.99/yr` | `7-day free trial` | Recommended personal plan (~44% savings vs monthly) |
| **Personal Pro (Lifetime)** | `$29.99` (one-time) | — | Permanent unlock for home TVs |
| **Commercial Venue** | `$49.99/screen` (one-time) | — | Commercial Club Pro license for a single venue screen with no recurring fees |
| **Atelier Venue Pack (Signage + Score)** | `$79.99` (up to 3 TVs) / `$99/yr` (up to 5 TVs) | — | Cross-product bundle combining **Atelier Signage + Atelier Score** for clubs, cafes, and sports arenas |

### Free vs Club Pro Comparison

| Capability | Free | Club Pro / Commercial Venue |
| :--- | :---: | :---: |
| Core scoreboard & 10-foot navigation | Yes | Yes |
| Light Alabaster & Warm Charcoal themes | Yes | Yes |
| Basic WebAudio (timer & 3-2-1 pips) | Yes | Yes |
| Basic Wi-Fi QR remote (`+1/-1` & timer start/pause) | **Yes** | Yes |
| Match PIN remote protection (4-digit PIN) | — | **Yes** |
| Hockey & 2-minute penalty timers | — | **Yes** |
| Custom match regulations | — | **Yes** |
| CSV match protocol export | — | **Yes** |
| All 20 presets, specialty sports & Play-Off Brackets | — | **Yes** |
| Poker Director (blind structure, antes & breaks) | — | **Yes** |
| Club branding (custom venue name, logo & color) | — | **Yes** |
| Commercial public-display rights | — | Commercial Venue / Venue Pack |

### Three-Step Value-First Conversion Funnel
1. **15-Second Fullscreen Live DEMO PRO:** Selecting a PRO mode lets the user experience the real screen in full fidelity (pastel accents, play-off bracket, club branding) for 15 seconds with no hard paywall.
2. **Floating Champagne Bar:** A subtle bottom bar in `#D4B483 → #A9814D` shows the live demo countdown and an `Unlock Club Pro` button.
3. **Free vs Club Pro Modal:** Clear plan comparison (`Personal Pro`: `$2.99/mo`, `$19.99/yr`, `$29.99` Lifetime; `Commercial Venue`: `$49.99/screen`; cross-bundle `Atelier Venue Pack`: `$79.99` up to 3 TVs / `$99/yr` up to 5 TVs) with transparent cancellation terms and native platform billing (Google Play / Direct).

---

## 7. Multi-Platform Matrix

| Platform | Tech Stack | Package Format | Billing | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Web / PWA** | Vanilla HTML/CSS/JS, WebAudio, Service Worker | Static bundle + `node server.js` (LAN QR) | Direct / Club License Key | Release 1.0 |
| **Android TV / Google TV / Fire TV** | Android SDK 35 (WebView / Leanback wrapper) | `.apk` / `.aab` | Google Play Billing `7.1.1` | Release 1.0 |
| **Samsung Tizen** | Tizen Web Application | `.wgt` | Samsung Checkout / Key | Release 1.0 |
| **LG webOS** | webOS Web App | `.ipk` | LG Seller Lounge / Key | Release 1.0 |
| **Roku** | BrightScript / SceneGraph | `.zip` | Roku Pay / Key | Planned 1.1 |

---

## 8. Non-Functional Requirements (NFR)

- **100% Local-First & Private:** Zero third-party analytics SDKs, zero cloud databases, zero CDN fonts or external scripts.
- **Performance:** Smooth 60 FPS on budget TV boxes and built-in Smart TV browsers; zero layout shift (`tabular-nums`).
- **Accessibility & Legibility:** High contrast (≥ 7:1 for score digits), full keyboard and D-pad focus navigation.
- **Offline Reliability:** Complete launch and operation of timers, acoustics, and presets without an internet connection.
