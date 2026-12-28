# Atelier Score (`atelier · SCORE`)

Quiet-luxury multi-sport Smart TV scoreboard and zero-dependency local Wi-Fi referee remote. Engineered for 15-meter legibility, deterministic rules, offline WebAudio synthesis, and strict zero-tracker privacy.

## Quick Start

```powershell
# Start the local Wi-Fi TV scoreboard & QR remote server
node server.js

# Build multi-platform packages (Web, Tizen .wgt, webOS .ipk, Roku .zip)
node scripts/build-all.js

# Run the automated QA & security test suite
npm.cmd test
```

- **TV Display:** `http://localhost:8787/`
- **Phone Remote Pad:** `http://localhost:8787/remote`
- **Optional 4-Digit Match PIN:** `$env:MATCH_PIN="1234"; node server.js`

## Architecture Overview

```text
TABLO/
├── index.html, remote.html       # 10-foot TV display & mobile referee pad (./ relative paths)
├── about.html, install.html      # Offline documentation & setup guides
├── privacy.html, terms.html      # Legal pages (zero external tracking)
├── manifest.webmanifest, sw.js   # PWA manifest & offline service worker
├── server.js                     # Zero-dep HTTP + RFC 6455 WebSocket + SSE local server
├── css/
│   ├── atelier.css               # TV design system & 10-foot grids (4x1 home, 3-col presets)
│   └── remote.css                # Mobile referee pad styles
├── js/
│   ├── presets.js                # 20 curated regulations + 6 Atelier team color tokens
│   ├── rules-engine.js           # Pure immutable state machine, Undo (40), Poker, Brackets
│   ├── audio-engine.js           # Offline WebAudio synthesizer (gong, siren, whistle, pip, bell)
│   ├── qr-generator.js           # Offline ISO/IEC 18004 QR matrix & SVG generator
│   ├── spatial-nav.js            # D-pad focus nav + Tizen (10009) / webOS (461) Back handling
│   ├── i18n.js                   # Bilingual Ru/En strings
│   ├── tv-app.js                 # TV renderer & state sync
│   └── remote-app.js             # Mobile remote controller
├── assets/icons/                 # 13 platform PNG icons & store graphics
├── platforms/                    # android-tv, tvos, tizen, webos, roku native projects
├── dist/                         # Built packages (web/, .wgt, .ipk, .zip)
├── scripts/build-all.js          # Multi-platform bundler & packager
├── marketing/aso/                # Store listings (ru, en, es, de, fr, pt-BR)
├── tests/                        # node:test QA, remote API & platform audit suites
└── docs/                         # PRD, Product Spec & QA-SECURITY-REPORT.md
```

## Atelier Palette Tokens

| Role | Token |
| --- | --- |
| Warm Alabaster Canvas | `#EAE7E1` |
| Soft Surface | `#FAF8F5` |
| Warm Charcoal Ink | `#262523` |
| Deep Graphite Canvas | `#1C1B19` |
| Graphite Surface | `#2C2A26` |
| Warm Light Ink | `#EFECE6` |
| Burnished Brass Accent | `#A9814D` |
| Champagne Brass Highlight | `#D4B483` |
| Numeric Typography | `font-variant-numeric: tabular-nums` |

Team accents: `terracotta`, `slate`, `sage`, `sand`, `lavender`, `matcha`.

## Multi-Platform Packaging

| Platform | Artifact / Source | Verification |
| --- | --- | --- |
| **Web / PWA** | `dist/web/` | Relative `./` paths, offline SW |
| **Samsung Tizen** | `dist/atelier-score-tizen.wgt` | ZIP (`PK`) archive, Return key `10009` |
| **LG webOS** | `dist/atelier-score-webos.ipk` | GNU `ar` (`!<arch>\n`) archive, Back key `461` |
| **Roku** | `dist/atelier-score-roku.zip` | ZIP (`PK`) archive |
| **Android TV** | `platforms/android-tv/` | `compileSdk = 35`, `billing-ktx:7.1.1`, `LocalRemoteServer.kt`, `AtelierClockDreamService.kt` |
| **Apple tvOS** | `platforms/tvos/` | Native `StoreKit` integration |

## Security & Verification

See [docs/QA-SECURITY-REPORT.md](file:///c:/Project/TABLO/docs/QA-SECURITY-REPORT.md) for the latest automated verification report (`36 pass, 0 fail`).
