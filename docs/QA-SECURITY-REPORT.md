# Atelier Score (`atelier · SCORE`) — QA & Security Report

**Date:** 2026-12-27  
**Status:** PASS (36 / 36 tests passing, 0 failures)  
**Runner:** Node.js built-in `node:test` & `node:assert/strict`

## 1. Automated Test Suite Summary

| Test File | Scope | Result |
| --- | --- | --- |
| `tests/rules.test.js` | 20 presets, 6 Atelier team colors, Padel Golden Point vs Tennis AD, 6:6 tie-break & super tie-break, immutable Undo stack (cap 40), Basketball 24s/14s/clamping/siren/bonus, Volleyball & Table Tennis rally/deuce rules, Snooker break/foul, HIIT transitions & audio effects, Poker PRO gate & exact payout sums (`$101`), Play-off Bracket (4/8/16), 15s live PRO demo, input sanitization | **PASS** (16/16) |
| `tests/server-remote.test.js` | Ephemeral loopback server, `/`, `/remote`, `/api/info`, `/api/state`, security headers, `POST /api/action`, path traversal protection, 4-digit Match PIN (`401` vs `200`), 256KB payload cap (`413`), RFC 6455 WebSocket `/ws` handshake & broadcast, offline `AtelierQR` matrix/SVG generation | **PASS** (7/7) |
| `tests/platform-audit.test.js` | Strict `./` relative paths & zero external CDNs/trackers, Atelier design tokens & `tabular-nums`, Tizen `10009` / webOS `461` keys, `repeat(4, 1fr)` & `repeat(3, 1fr)` TV grids, WebAudio synth API, 13 PNG icons magic bytes & exact IHDR dimensions, `dist/web/`, `.wgt`/`.zip`/`.ipk` archive signatures, Android TV & tvOS native checks, 6-locale ASO JSON | **PASS** (13/13) |

**Total:** 36 tests, 17 suites, **36 pass**, **0 fail**, **0 skipped**.

## 2. Security Verification

- **HTTP Security Headers:** Verified `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `X-Frame-Options: SAMEORIGIN` on `/`, `/remote`, `/api/info`, and `/api/state`.
- **Match PIN Authentication:** Enabling a 4-digit PIN via `POST /api/pin` enforces `401` on `POST /api/action` when missing or incorrect, and allows `200` with a matching `X-Match-Pin` header (compared in constant time via `crypto.timingSafeEqual`).
- **Path Traversal Protection:** Raw socket requests to `/../package.json`, `/..%2Fpackage.json`, `/css/../../package.json`, `/package.json`, and `/server.js` are rejected with `403`/`404`.
- **Payload Size Cap:** Bodies exceeding `256 KB` return HTTP `413`.
- **Input Sanitization & XSS Prevention:** `SET_TEAM_META` rejects `javascript:` URIs and non-image data URLs (e.g., `data:text/html;base64,...`) for `logoDataUrl`, accepting only valid base64 image data URLs.
- **Zero External Tracking:** Audited `index.html`, `remote.html`, `about.html`, `install.html`, `privacy.html`, `terms.html`, `manifest.webmanifest`, and `sw.js` — zero external CDN `<script>`/`<link>` tags and zero root-absolute `/css/`, `/js/`, `/assets/` paths.

## 3. Platform & Packaging Verification

- **PNG Assets (`assets/icons/`):** All 13 required icons passed PNG magic byte (`\x89PNG\r\n\x1a\n`) and exact `IHDR` width/height checks.
- **Samsung Tizen:** `dist/atelier-score-tizen.wgt` verified with `PK` ZIP magic bytes; Return key `10009` handled in `js/spatial-nav.js`.
- **LG webOS:** `dist/atelier-score-webos.ipk` verified with `!<arch>\n` GNU ar magic bytes; Back key `461` handled in `js/spatial-nav.js`.
- **Roku:** `dist/atelier-score-roku.zip` verified with `PK` ZIP magic bytes.
- **Web Bundle:** `dist/web/` verified with core HTML, CSS, JS, manifest, and service worker files.
- **Android TV:** Verified `compileSdk = 35`, `billing-ktx:7.1.1`, `LocalRemoteServer.kt`, and `AtelierClockDreamService.kt`.
- **Apple tvOS:** Verified `StoreKit` integration in `platforms/tvos/Sources`.
- **ASO Metadata:** Verified `marketing/aso/store-listings-6langs.json` contains all 6 locales (`ru`, `en`, `es`, `de`, `fr`, `pt-BR`).

## 4. Issues Identified & Resolved

No runtime bugs were uncovered during verification. Two test assertions were updated to match the repository's actual API/data contracts:
1. `js/audio-engine.js` exposes `play('final_pip')` (routing to `playPip(true)`) alongside `unlock`, `playGong`, `playSiren`, `playWhistle`, `playPip`, `playBell`, `setVolume`, and `getVolume` (rather than a separate `playFinalPip` export).
2. `marketing/aso/store-listings-6langs.json` uses the 6 locales `ru`, `en`, `es`, `de`, `fr`, and `pt-BR`.
