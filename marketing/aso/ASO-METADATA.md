# Atelier Score (`atelier · SCORE`) — ASO Metadata Summary

Companion human-readable reference for [`store-listings-6langs.json`](./store-listings-6langs.json).  
All store character limits have been programmatically validated with Node.js.

## 1. Pricing & IAP Matrix

| Product ID | Type | Price | Label | Positioning |
| :--- | :--- | :--- | :--- | :--- |
| `atelier_club_pro_monthly` | Auto-renewable subscription (`P1M`) | **$2.99/mo** | Personal Pro Monthly | Low-friction trial for coaches, tournament nights & pop-up events |
| `atelier_club_pro_yearly` | Auto-renewable subscription (`P1Y`) | **$19.99/yr** | Personal Pro Yearly | 44% savings vs monthly; default personal & home-arena plan |
| `atelier_club_pro_lifetime` | Non-consumable (one-time) | **$29.99** | Personal Pro Lifetime | Zero-subscription permanent unlock for home TVs |
| `atelier_commercial_venue` | Non-consumable (per screen) | **$49.99/screen** | Commercial Venue | Permanent Club Pro license with commercial public-display rights |
| `atelier_venue_pack_3tv` | Bundle (one-time / annual) | **$79.99** (up to 3 TVs) / **$99/yr** (up to 5 TVs) | Atelier Venue Pack (Signage + Score) | Cross-product bundle combining Atelier Signage + Atelier Score |

### Free vs Club Pro Split (Aligned with PRD)
- **Free:** Core scoreboard, 10-foot UI, Light Alabaster & Warm Charcoal themes, basic WebAudio cues, and **basic Wi-Fi QR remote (`+1/-1` score & timer start/pause)**.
- **Club Pro / Commercial Venue:** Match PIN protection, hockey & 2-min penalties, custom match regulations, CSV protocol export, tournament brackets, full Poker Director blinds/antes, and club branding.

## 2. Store Listing Copy & Character Budgets (6 Languages)

| Locale | Title (`<=30`) | Subtitle (`<=30`) | Short Description (`<=80`) | Keywords (`<=100`) | Promo Text (`<=170`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`ru`** | `Atelier Score — ТВ Табло` (24/30) | `Тихая роскошь для арены` (23/30) | `Дизайнерское ТВ-табло: падел, баскетбол 24/14с, покер, бокс и QR-пульт по Wi-Fi.` (80/80) | `табло,падел,теннис,баскетбол,24с,бокс,хиит,покер,бильярд,таймер,счёт,qr пульт,гонг,клуб` (87/100) | `166/170` |
| **`en`** | `Atelier Score — TV Scoreboard` (29/30) | `Quiet luxury for every court` (28/30) | `Refined TV scoreboard: padel, 24/14s hoops, poker, boxing & Wi-Fi QR remote.` (76/80) | `scoreboard,padel,tennis,basketball,shotclock,poker,boxing,hiit,timer,billiards,qr,remote,club,gong` (98/100) | `167/170` |
| **`es`** | `Atelier Score — Marcador TV` (27/30) | `Lujo discreto para cada pista` (29/30) | `Marcador TV de diseño: pádel, baloncesto 24/14s, póker, boxeo y mando QR.` (73/80) | `marcador,padel,tenis,baloncesto,24s,poker,boxeo,hiit,billar,reloj,qr,mando,gong,club,torneo` (91/100) | `165/170` |
| **`de`** | `Atelier Score — Anzeigetafel` (28/30) | `Ruhige Eleganz für jedes Spiel` (30/30) | `Edle TV-Anzeigetafel: Padel, Basketball 24/14s, Poker, Boxen & QR-Steuerung.` (76/80) | `anzeigetafel,padel,tennis,basketball,24s,poker,boxen,hiit,billard,timer,qr,gong,club,uhr` (88/100) | `157/170` |
| **`fr`** | `Atelier Score — Tableau TV` (26/30) | `Le luxe discret du score` (24/30) | `Tableau TV épuré : padel, basket 24/14s, poker, boxe et télécommande QR Wi-Fi.` (78/80) | `tableau,score,padel,tennis,basket,24s,poker,boxe,hiit,billard,chrono,qr,gong,club,tv` (84/100) | `163/170` |
| **`pt-BR`** | `Atelier Score — Placar TV` (25/30) | `Luxo discreto em cada quadra` (28/30) | `Placar TV premium: padel, basquete 24/14s, pôquer, boxe e controle QR Wi-Fi.` (76/80) | `placar,padel,tenis,basquete,24s,poker,boxe,hiit,sinuca,timer,qr,controle,gongo,clube` (84/100) | `162/170` |

## 3. Localized Promotional Text

- **`ru` (166/170):** Превратите любой Smart TV в эталонное табло с читаемостью с 15 метров. QR-пульт по Wi-Fi за 0 ₽, офлайн-гонг WebAudio и режимы для падела, баскетбола, покера и бокса.
- **`en` (167/170):** Turn any Smart TV into a gallery-grade scoreboard readable from 15m. Free Wi-Fi QR phone remote, offline WebAudio gong, and pro modes for padel, hoops, poker & boxing.
- **`es` (165/170):** Convierte tu Smart TV en un marcador elegante legible a 15 metros. Mando QR por Wi-Fi gratis, gong WebAudio sin conexión y modos de pádel, baloncesto, póker y boxeo.
- **`de` (157/170):** Ihr Smart TV wird zur edlen Anzeigetafel mit 15 m Lesbarkeit. Gratis Wi-Fi-QR-Steuerung, Offline-WebAudio-Gong & Modi für Padel, Basketball, Poker und Boxen.
- **`fr` (163/170):** Transformez votre Smart TV en tableau de score lisible à 15 mètres. Télécommande QR Wi-Fi gratuite, gong WebAudio hors ligne et modes padel, basket, poker et boxe.
- **`pt-BR` (162/170):** Transforme sua Smart TV em um placar elegante legível a 15 metros. Controle QR por Wi-Fi grátis, gongo WebAudio offline e modos de padel, basquete, pôquer e boxe.

## 4. Localized IAP Titles

| Locale | `atelier_club_pro_monthly` ($2.99) | `atelier_club_pro_yearly` ($19.99) | `atelier_club_pro_lifetime` ($29.99) | `atelier_commercial_venue` ($49.99) |
| :--- | :--- | :--- | :--- | :--- |
| **`ru`** | Personal Pro — Месяц | Personal Pro — Год | Personal Pro — Навсегда | Commercial Venue (1 экран) |
| **`en`** | Personal Pro Monthly | Personal Pro Yearly | Personal Pro Lifetime | Commercial Venue (1 screen) |
| **`es`** | Personal Pro Mensual | Personal Pro Anual | Personal Pro Lifetime | Commercial Venue (1 pantalla) |
| **`de`** | Personal Pro Monat | Personal Pro Jahr | Personal Pro Lifetime | Commercial Venue (1 Display) |
| **`fr`** | Personal Pro Mensuel | Personal Pro Annuel | Personal Pro Lifetime | Commercial Venue (1 écran) |
| **`pt-BR`** | Personal Pro Mensal | Personal Pro Anual | Personal Pro Lifetime | Commercial Venue (1 tela) |

## 5. Target TV Storefronts

| Platform Key | Storefront | Key Conversion Focus |
| :--- | :--- | :--- |
| `apple_tvos` | Apple App Store (tvOS) | Quiet-luxury Apple tvOS × Dieter Rams craft, Siri Remote focus nav, 4K OLED dark contrast |
| `google_play_tv` | Google Play (Android TV / Google TV) | Leanback D-pad UX, 80-char short description, instant local Wi-Fi QR phone remote |
| `amazon_fire_tv` | Amazon Appstore (Fire TV) | Zero-account setup, Fire TV remote speed, 100% offline WebAudio gong/siren reliability |
| `samsung_tizen` | Samsung Smart Hub (Tizen) | High contrast for sunlit glass padel courts and lounges, crisp large-format typography |
| `lg_webos` | LG Content Store (webOS) | Magic Remote & D-pad support, architectural polish for boutique studios & billiards lounges |
| `roku` | Roku Channel Store | Plug-and-play setup, phone-as-remote via QR code, ad-free professional screen presence |

## 6. Core Differentiators Emphasized Across All Locales

1. **Aesthetic:** Quiet luxury — Apple tvOS × Dieter Rams industrial clarity (zero arcade clutter, zero ads).
2. **15-Meter Legibility:** Balanced proportions, high-contrast typography, instant phase color cues.
3. **Sport Depth:** Padel/Tennis (Golden Point & Advantage), Basketball (24/14s shot clock), Poker Director PRO, Boxing/HIIT, Billiards.
4. **Offline Acoustics:** Built-in synthesized WebAudio gong, buzzer & siren (zero audio downloads, zero latency).
5. **$0 Local Wi-Fi QR Remote:** Scan from any smartphone on the same Wi-Fi network — no cloud account, no extra hardware.
6. **Transparent Pricing Ladder:** Basic Wi-Fi QR remote (`+1/-1`, timer start/pause) is **Free**. `Personal Pro` is `$2.99/mo`, `$19.99/yr` (44% savings), or `$29.99` Lifetime. `Commercial Venue` is `$49.99/screen`. Cross-bundle `Atelier Venue Pack (Signage + Score)` is `$79.99` (up to 3 TVs) / `$99/yr` (up to 5 TVs).
