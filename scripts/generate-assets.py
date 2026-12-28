#!/usr/bin/env python3
"""
Generate 13 quiet-luxury Atelier Score ("atelier · SCORE") PNG assets via Pillow.

Palette:
  - Alabaster        #EAE7E1
  - Ivory            #FAF8F5
  - Warm Charcoal    #1C1B19
  - Ink              #262523
  - Brushed Champagne #A9814D / #D4B483
  - Terracotta       #C86D51
  - Slate            #5B7C99

All assets are rendered with 2x supersampling (4x for small icons) and
downsampled using Image.Resampling.LANCZOS for crisp anti-aliased geometry.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Tuple

from PIL import Image, ImageDraw, ImageFont

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "assets" / "icons"
FONT_DIR = Path(r"C:\Windows\Fonts")

# ---------------------------------------------------------------------------
# Atelier Palette (Zero Neon)
# ---------------------------------------------------------------------------
ALABASTER = (234, 231, 225)         # #EAE7E1
IVORY = (250, 248, 245)             # #FAF8F5
IVORY_SOFT = (244, 241, 236)        # #F4F1EC
CHARCOAL = (28, 27, 25)             # #1C1B19
CHARCOAL_SOFT = (42, 40, 37)        # #2A2825
INK = (38, 37, 35)                  # #262523
INK_MUTED = (108, 102, 94)          # #6C665E
INK_SUBTLE = (158, 151, 141)        # #9E978D
HAIRLINE_LIGHT = (212, 206, 196)    # #D4CEC4
HAIRLINE_DARK = (58, 55, 50)        # #3A3732
CHAMPAGNE = (169, 129, 77)          # #A9814D
CHAMPAGNE_LIGHT = (212, 180, 131)   # #D4B483
TERRACOTTA = (200, 109, 81)         # #C86D51
SLATE = (91, 124, 153)              # #5B7C99


def rgba(rgb: Tuple[int, int, int], alpha: int = 255) -> Tuple[int, int, int, int]:
    return (rgb[0], rgb[1], rgb[2], alpha)


# ---------------------------------------------------------------------------
# Font helpers
# ---------------------------------------------------------------------------
FONT_CANDIDATES = {
    "serif": ["georgia.ttf", "cambria.ttc", "times.ttf"],
    "serif_bold": ["georgiab.ttf", "cambriab.ttf", "timesbd.ttf"],
    "serif_italic": ["georgiai.ttf", "timesi.ttf"],
    "sans": ["segoeui.ttf", "calibri.ttf", "arial.ttf"],
    "sans_light": ["segoeuil.ttf", "calibril.ttf", "arial.ttf"],
    "sans_semi": ["seguisb.ttf", "bahnschrift.ttf", "calibrib.ttf", "arialbd.ttf"],
    "sans_bold": ["segoeuib.ttf", "calibrib.ttf", "arialbd.ttf"],
    "mono": ["consola.ttf", "arial.ttf"],
}


def load_font(style: str, size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for name in FONT_CANDIDATES.get(style, ["arial.ttf"]):
        candidate = FONT_DIR / name
        if candidate.exists():
            try:
                return ImageFont.truetype(str(candidate), size)
            except OSError:
                continue
    return ImageFont.load_default()


def text_size_tracked(
    draw: ImageDraw.ImageDraw,
    text: str,
    font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    tracking: float = 0.0,
) -> Tuple[int, int]:
    if not text:
        return (0, 0)
    total_w = 0.0
    max_h = 0
    for idx, ch in enumerate(text):
        bbox = draw.textbbox((0, 0), ch, font=font)
        cw = bbox[2] - bbox[0]
        ch_h = bbox[3] - bbox[1]
        total_w += cw
        if idx < len(text) - 1:
            total_w += tracking
        max_h = max(max_h, ch_h)
    return (int(round(total_w)), int(max_h))


def draw_text_tracked(
    draw: ImageDraw.ImageDraw,
    xy: Tuple[float, float],
    text: str,
    font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    fill: Tuple[int, int, int, int],
    tracking: float = 0.0,
    anchor: str = "lt",
) -> None:
    tw, th = text_size_tracked(draw, text, font, tracking)
    x, y = xy
    if "m" in anchor[0]:
        x -= tw / 2.0
    elif "r" in anchor[0]:
        x -= tw
    if len(anchor) > 1:
        if anchor[1] == "m":
            y -= th / 2.0
        elif anchor[1] == "b":
            y -= th

    # Align baseline consistently using the tallest glyph offset
    ref_bbox = draw.textbbox((0, 0), "Hg", font=font)
    top_offset = ref_bbox[1]

    cx = x
    for idx, ch in enumerate(text):
        bbox = draw.textbbox((0, 0), ch, font=font)
        draw.text((cx, y - top_offset), ch, font=font, fill=fill)
        cx += (bbox[2] - bbox[0]) + (tracking if idx < len(text) - 1 else 0.0)


# ---------------------------------------------------------------------------
# Background & Surface Helpers
# ---------------------------------------------------------------------------
def make_paper_canvas(width: int, height: int, base: Tuple[int, int, int], edge: Tuple[int, int, int]) -> Image.Image:
    """Create a subtle radial vignette surface (quiet luxury paper / anodized metal)."""
    img = Image.new("RGBA", (width, height), rgba(base))
    cx, cy = width * 0.5, height * 0.46
    max_d = math.hypot(max(cx, width - cx), max(cy, height - cy))

    # Build a small gradient map and upscale smoothly for speed
    gw, gh = max(64, width // 8), max(64, height // 8)
    grad = Image.new("RGBA", (gw, gh))
    px = grad.load()
    for y in range(gh):
        dy = (y / max(1, gh - 1)) * height - cy
        for x in range(gw):
            dx = (x / max(1, gw - 1)) * width - cx
            t = min(1.0, (math.hypot(dx, dy) / max_d) ** 1.65)
            r = int(base[0] * (1.0 - t) + edge[0] * t)
            g = int(base[1] * (1.0 - t) + edge[1] * t)
            b = int(base[2] * (1.0 - t) + edge[2] * t)
            px[x, y] = (r, g, b, 255)
    return grad.resize((width, height), Image.Resampling.BICUBIC)


def draw_hairline_frame(
    draw: ImageDraw.ImageDraw,
    w: int,
    h: int,
    inset: int,
    color: Tuple[int, int, int, int],
    width: int = 2,
    radius: int = 0,
) -> None:
    if radius > 0:
        draw.rounded_rectangle(
            [inset, inset, w - inset, h - inset],
            radius=radius,
            outline=color,
            width=width,
        )
    else:
        draw.rectangle([inset, inset, w - inset, h - inset], outline=color, width=width)


# ---------------------------------------------------------------------------
# Swiss Chronometer Dial Motif
# ---------------------------------------------------------------------------
def draw_chronometer_dial(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    radius: float,
    dark: bool = False,
    minimal: bool = False,
    minute_angle_deg: float = -30.0,   # ~10:10 aesthetic
    hour_angle_deg: float = -150.0,
    second_angle_deg: float = 35.0,
) -> None:
    """
    Draw a precision Swiss chronometer dial representing Atelier Score.
    Geometry uses classic watchmaking proportions: double bezel, recessed track,
    slate precision sector arc, baton indices, sculpted hands, terracotta sweep.
    """
    bezel_outer = CHAMPAGNE_LIGHT if dark else CHAMPAGNE
    bezel_inner = HAIRLINE_DARK if dark else HAIRLINE_LIGHT
    face_bg = CHARCOAL_SOFT if dark else IVORY
    face_ring = rgba(CHAMPAGNE_LIGHT if dark else CHARCOAL, 26)
    major_tick = IVORY if dark else CHARCOAL
    minor_tick = rgba(IVORY if dark else INK_MUTED, 115)
    hand_color = IVORY if dark else CHARCOAL
    center_cap_fill = CHAMPAGNE_LIGHT if dark else CHAMPAGNE
    center_pin_fill = CHARCOAL if dark else IVORY

    # Soft outer rim halo / shadow ring
    outer_r = radius * 1.00
    draw.ellipse(
        [cx - outer_r, cy - outer_r, cx + outer_r, cy + outer_r],
        fill=rgba(bezel_outer, 255),
    )

    # Inner recessed bezel step
    step_r = radius * 0.945
    draw.ellipse(
        [cx - step_r, cy - step_r, cx + step_r, cy + step_r],
        fill=rgba(face_bg, 255),
        outline=rgba(bezel_inner, 180),
        width=max(1, int(radius * 0.015)),
    )

    # Delicate inner ring
    track_r = radius * 0.855
    draw.ellipse(
        [cx - track_r, cy - track_r, cx + track_r, cy + track_r],
        outline=face_ring,
        width=max(1, int(radius * 0.010)),
    )

    # Quiet Slate precision sector arc (represents match set / round progress)
    arc_r = radius * 0.895
    arc_w = max(2, int(radius * 0.032))
    draw.arc(
        [cx - arc_r, cy - arc_r, cx + arc_r, cy + arc_r],
        start=270,
        end=342,
        fill=rgba(SLATE, 215 if dark else 195),
        width=arc_w,
    )

    # Subtle Terracotta split-second arc
    draw.arc(
        [cx - arc_r, cy - arc_r, cx + arc_r, cy + arc_r],
        start=342,
        end=358,
        fill=rgba(TERRACOTTA, 225),
        width=arc_w,
    )

    # Dial ticks (60 minute/second marks if not minimal, else 12 baton indices)
    tick_count = 12 if minimal else 60
    for i in range(tick_count):
        step = 360.0 / tick_count
        ang = math.radians(i * step - 90.0)
        is_cardinal = (i % (tick_count // 4) == 0)
        is_hour = True if minimal else (i % 5 == 0)

        r_out = radius * 0.84
        if is_cardinal:
            r_in = radius * 0.67
            lw = max(2, int(radius * 0.044))
            col = rgba(CHAMPAGNE_LIGHT if dark else CHAMPAGNE, 255) if i == 0 else rgba(major_tick, 245)
        elif is_hour:
            r_in = radius * 0.72
            lw = max(2, int(radius * 0.026))
            col = rgba(major_tick, 215)
        else:
            r_in = radius * 0.79
            lw = max(1, int(radius * 0.011))
            col = minor_tick

        x1, y1 = cx + math.cos(ang) * r_in, cy + math.sin(ang) * r_in
        x2, y2 = cx + math.cos(ang) * r_out, cy + math.sin(ang) * r_out
        draw.line([(x1, y1), (x2, y2)], fill=col, width=lw)

    # Optional subtle inner cross-hair & subdial accent for larger dials
    if not minimal:
        ch_r = radius * 0.42
        draw.ellipse(
            [cx - ch_r, cy - ch_r, cx + ch_r, cy + ch_r],
            outline=rgba(CHAMPAGNE_LIGHT if dark else CHAMPAGNE, 55),
            width=max(1, int(radius * 0.008)),
        )
        # Crown pill at 12 o'clock
        cw = radius * 0.09
        ch = radius * 0.036
        draw.rounded_rectangle(
            [cx - cw / 2, cy - radius * 0.99 - ch * 0.25, cx + cw / 2, cy - radius * 0.99 + ch * 0.75],
            radius=max(1, int(ch / 2)),
            fill=rgba(bezel_outer, 255),
        )

    # Helper to draw tapered watch hand
    def draw_hand(angle_deg: float, length: float, tail: float, width_px: float, color: Tuple[int, int, int, int]) -> None:
        rad = math.radians(angle_deg - 90.0)
        ux, uy = math.cos(rad), math.sin(rad)
        px, py = -uy, ux
        hw_base = width_px * 0.5
        hw_tip = max(1.0, width_px * 0.28)
        pts = [
            (cx - ux * tail + px * hw_base * 0.75, cy - uy * tail + py * hw_base * 0.75),
            (cx + ux * length + px * hw_tip, cy + uy * length + py * hw_tip),
            (cx + ux * (length + width_px * 0.45), cy + uy * (length + width_px * 0.45)),
            (cx + ux * length - px * hw_tip, cy + uy * length - py * hw_tip),
            (cx - ux * tail - px * hw_base * 0.75, cy - uy * tail - py * hw_base * 0.75),
        ]
        draw.polygon(pts, fill=color)

    # Hour hand (~10 o'clock)
    draw_hand(hour_angle_deg, radius * 0.46, radius * 0.11, max(3.0, radius * 0.064), rgba(hand_color, 255))
    # Minute hand (~2 o'clock -> 10:10 symmetry)
    draw_hand(minute_angle_deg + 90.0, radius * 0.67, radius * 0.14, max(2.2, radius * 0.044), rgba(hand_color, 245))

    # Terracotta sweep second hand with counterweight lollipop
    s_rad = math.radians(second_angle_deg + 115.0 - 90.0)
    s_ux, s_uy = math.cos(s_rad), math.sin(s_rad)
    s_len = radius * 0.76
    s_tail = radius * 0.20
    s_lw = max(1, int(radius * 0.018))
    draw.line(
        [(cx - s_ux * s_tail, cy - s_uy * s_tail), (cx + s_ux * s_len, cy + s_uy * s_len)],
        fill=rgba(TERRACOTTA, 255),
        width=s_lw,
    )
    # Counterweight ring
    cw_x = cx - s_ux * (s_tail * 0.68)
    cw_y = cy - s_uy * (s_tail * 0.68)
    cw_r = max(2.0, radius * 0.036)
    draw.ellipse([cw_x - cw_r, cw_y - cw_r, cw_x + cw_r, cw_y + cw_r], fill=rgba(TERRACOTTA, 255))

    # Center champagne cap & pin
    cap_r = max(3.0, radius * 0.072)
    draw.ellipse([cx - cap_r, cy - cap_r, cx + cap_r, cy + cap_r], fill=rgba(center_cap_fill, 255))
    pin_r = max(1.5, radius * 0.026)
    draw.ellipse([cx - pin_r, cy - pin_r, cx + pin_r, cy + pin_r], fill=rgba(center_pin_fill, 255))


def draw_wordmark(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    size_px: int,
    dark: bool = False,
    layout: str = "inline",  # "inline" or "stacked"
) -> None:
    """Render minimalist `atelier · SCORE` lockup."""
    ink_col = rgba(IVORY if dark else CHARCOAL, 255)
    sub_col = rgba(ALABASTER if dark else INK, 215)
    dot_col = rgba(CHAMPAGNE_LIGHT if dark else CHAMPAGNE, 255)

    serif_font = load_font("serif", size_px)
    if layout == "stacked":
        sub_font = load_font("sans_semi", max(10, int(size_px * 0.34)))
        tracking = size_px * 0.28
        draw_text_tracked(draw, (cx, cy - size_px * 0.34), "atelier", serif_font, ink_col, tracking=size_px * 0.02, anchor="mm")
        # Champagne divider line with centered dot
        line_w = size_px * 1.15
        line_y = cy + size_px * 0.16
        draw.line([(cx - line_w, line_y), (cx - size_px * 0.16, line_y)], fill=rgba(CHAMPAGNE_LIGHT if dark else CHAMPAGNE, 130), width=max(1, size_px // 28))
        draw.line([(cx + size_px * 0.16, line_y), (cx + line_w, line_y)], fill=rgba(CHAMPAGNE_LIGHT if dark else CHAMPAGNE, 130), width=max(1, size_px // 28))
        dr = max(2, int(size_px * 0.055))
        draw.ellipse([cx - dr, line_y - dr, cx + dr, line_y + dr], fill=dot_col)
        draw_text_tracked(draw, (cx, cy + size_px * 0.56), "SCORE", sub_font, sub_col, tracking=tracking, anchor="mm")
    else:
        sub_font = load_font("sans_semi", max(10, int(size_px * 0.56)))
        tracking = size_px * 0.22
        w1, _ = text_size_tracked(draw, "atelier", serif_font, size_px * 0.02)
        w2, _ = text_size_tracked(draw, "SCORE", sub_font, tracking)
        gap = size_px * 0.52
        total_w = w1 + gap + w2
        start_x = cx - total_w / 2.0
        draw_text_tracked(draw, (start_x, cy), "atelier", serif_font, ink_col, tracking=size_px * 0.02, anchor="lm")
        dot_x = start_x + w1 + gap * 0.5
        dr = max(2, int(size_px * 0.085))
        draw.ellipse([dot_x - dr, cy - dr, dot_x + dr, cy + dr], fill=dot_col)
        draw_text_tracked(draw, (start_x + w1 + gap, cy + size_px * 0.02), "SCORE", sub_font, sub_col, tracking=tracking, anchor="lm")


# ---------------------------------------------------------------------------
# Minimal Score Card Motif (used on wide banners)
# ---------------------------------------------------------------------------
def draw_score_card_strip(
    draw: ImageDraw.ImageDraw,
    x: float,
    y: float,
    w: float,
    h: float,
    dark: bool = False,
) -> None:
    """Draw a restrained architectural dual-score tablet representing a live scoreboard."""
    panel_bg = rgba(CHARCOAL_SOFT if dark else IVORY, 238)
    border = rgba(HAIRLINE_DARK if dark else HAIRLINE_LIGHT, 210)
    num_col = rgba(IVORY if dark else CHARCOAL, 255)
    lbl_col = rgba(CHAMPAGNE_LIGHT if dark else INK_MUTED, 220)
    mid_col = rgba(CHAMPAGNE_LIGHT if dark else CHAMPAGNE, 125)

    r = max(6, int(h * 0.12))
    draw.rounded_rectangle([x, y, x + w, y + h], radius=r, fill=panel_bg, outline=border, width=max(1, int(h * 0.012)))
    # Top accent bar
    bar_h = max(2, int(h * 0.04))
    draw.rounded_rectangle([x + w * 0.08, y + h * 0.12, x + w * 0.30, y + h * 0.12 + bar_h], radius=bar_h, fill=rgba(SLATE, 220))
    draw.rounded_rectangle([x + w * 0.70, y + h * 0.12, x + w * 0.92, y + h * 0.12 + bar_h], radius=bar_h, fill=rgba(TERRACOTTA, 220))
    # Vertical hairline divider
    draw.line([(x + w * 0.5, y + h * 0.16), (x + w * 0.5, y + h * 0.84)], fill=mid_col, width=max(1, int(h * 0.01)))

    num_font = load_font("sans_light", int(h * 0.36))
    lbl_font = load_font("sans_semi", max(8, int(h * 0.082)))

    draw_text_tracked(draw, (x + w * 0.25, y + h * 0.28), "NORTH", lbl_font, lbl_col, tracking=h * 0.018, anchor="mm")
    draw_text_tracked(draw, (x + w * 0.75, y + h * 0.28), "SOUTH", lbl_font, lbl_col, tracking=h * 0.018, anchor="mm")
    draw_text_tracked(draw, (x + w * 0.25, y + h * 0.60), "40", num_font, num_col, tracking=0, anchor="mm")
    draw_text_tracked(draw, (x + w * 0.75, y + h * 0.60), "30", num_font, num_col, tracking=0, anchor="mm")


# ---------------------------------------------------------------------------
# Generators
# ---------------------------------------------------------------------------
def build_square_icon(size: int, dark: bool = False, include_wordmark: bool = True, scale: int = 2) -> Image.Image:
    W = size * scale
    H = size * scale
    img = make_paper_canvas(W, H, CHARCOAL if dark else IVORY, (18, 17, 16) if dark else ALABASTER)
    draw = ImageDraw.Draw(img, "RGBA")

    # Subtle outer frame for larger icons
    if size >= 117:
        inset = int(W * 0.048)
        draw_hairline_frame(
            draw, W, H, inset=inset,
            color=rgba(CHAMPAGNE_LIGHT if dark else CHAMPAGNE, 110),
            width=max(2, int(W * 0.0055)),
            radius=int(W * 0.14),
        )

    minimal = size < 110
    if include_wordmark and size >= 130:
        dial_r = W * 0.275
        draw_chronometer_dial(draw, W * 0.5, H * 0.405, dial_r, dark=dark, minimal=minimal)
        draw_wordmark(draw, W * 0.5, H * 0.79, size_px=int(W * 0.095), dark=dark, layout="stacked")
    else:
        dial_r = W * (0.41 if size <= 64 else 0.37)
        draw_chronometer_dial(draw, W * 0.5, H * 0.5, dial_r, dark=dark, minimal=minimal)

    return img.resize((size, size), Image.Resampling.LANCZOS)


def build_banner(
    width: int,
    height: int,
    dark: bool = False,
    show_score_strip: bool = False,
    show_tagline: bool = False,
    tagline: str = "PRECISION SCOREBOARDS  ·  CHRONOMETER  ·  LOCAL REMOTE",
    scale: int = 2,
) -> Image.Image:
    W, H = width * scale, height * scale
    img = make_paper_canvas(W, H, CHARCOAL if dark else IVORY, (18, 17, 16) if dark else ALABASTER)
    draw = ImageDraw.Draw(img, "RGBA")

    # Architectural corner inset frame
    inset = int(min(W, H) * 0.055)
    draw_hairline_frame(
        draw, W, H, inset=inset,
        color=rgba(CHAMPAGNE_LIGHT if dark else CHAMPAGNE, 95),
        width=max(1, int(min(W, H) * 0.005)),
        radius=int(min(W, H) * 0.025),
    )

    # Top tiny accent ticks (left slate, right terracotta)
    bar_w = int(W * 0.065)
    bar_h = max(2, int(H * 0.007))
    draw.rectangle([inset + bar_w * 0.4, inset, inset + bar_w * 1.4, inset + bar_h], fill=rgba(SLATE, 220))
    draw.rectangle([W - inset - bar_w * 1.4, inset, W - inset - bar_w * 0.4, inset + bar_h], fill=rgba(TERRACOTTA, 220))

    ratio = width / float(height)
    if show_score_strip and ratio >= 1.9:
        # Three-zone quiet-luxury editorial composition: Dial | Wordmark | Live Score Tablet
        dial_r = H * 0.255
        draw_chronometer_dial(draw, W * 0.19, H * 0.45, dial_r, dark=dark, minimal=False)

        wm_size = int(H * 0.125)
        draw_wordmark(draw, W * 0.495, H * 0.45, size_px=wm_size, dark=dark, layout="stacked")
        if show_tagline:
            tag_font = load_font("sans_semi", max(12, int(H * 0.030)))
            draw_text_tracked(
                draw,
                (W * 0.50, H * 0.845),
                tagline,
                tag_font,
                rgba(CHAMPAGNE_LIGHT if dark else INK_MUTED, 215),
                tracking=H * 0.0085,
                anchor="mm",
            )

        strip_w = W * 0.22
        strip_h = H * 0.42
        draw_score_card_strip(draw, W * 0.725, H * 0.24, strip_w, strip_h, dark=dark)
    elif ratio >= 1.55:
        # Balanced horizontal TV banner / splash
        dial_r = H * (0.295 if width <= 400 else 0.24)
        dial_x = W * (0.25 if width <= 400 else 0.31)
        draw_chronometer_dial(draw, dial_x, H * 0.50, dial_r, dark=dark, minimal=(width <= 320))

        wm_x = W * (0.65 if width <= 400 else 0.61)
        wm_size = int(H * (0.19 if width <= 400 else 0.125))
        draw_wordmark(draw, wm_x, H * (0.50 if not show_tagline else 0.45), size_px=wm_size, dark=dark, layout="stacked")
        if show_tagline:
            tag_font = load_font("sans_semi", max(12, int(H * 0.026)))
            draw_text_tracked(
                draw,
                (wm_x, H * 0.67),
                tagline,
                tag_font,
                rgba(CHAMPAGNE_LIGHT if dark else INK_MUTED, 210),
                tracking=H * 0.007,
                anchor="mm",
            )
    else:
        # 4:3 Roku poster style (540x405, 290x218)
        dial_r = H * 0.25
        draw_chronometer_dial(draw, W * 0.50, H * 0.38, dial_r, dark=dark, minimal=(width <= 300))
        draw_wordmark(draw, W * 0.50, H * 0.77, size_px=int(H * 0.115), dark=dark, layout="stacked")

    return img.resize((width, height), Image.Resampling.LANCZOS)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    assets = [
        # (filename, image)
        ("icon-512.png", build_square_icon(512, dark=False, include_wordmark=True, scale=2)),
        ("icon-192.png", build_square_icon(192, dark=False, include_wordmark=True, scale=3)),
        ("apple-touch-icon-180.png", build_square_icon(180, dark=True, include_wordmark=True, scale=3)),
        ("favicon-64.png", build_square_icon(64, dark=True, include_wordmark=False, scale=4)),
        ("android-tv-banner-320x180.png", build_banner(320, 180, dark=True, show_score_strip=False, show_tagline=False, scale=3)),
        ("tizen-icon-117.png", build_square_icon(117, dark=False, include_wordmark=False, scale=4)),
        ("webos-icon-80.png", build_square_icon(80, dark=True, include_wordmark=False, scale=4)),
        ("webos-large-icon-130.png", build_square_icon(130, dark=False, include_wordmark=True, scale=3)),
        ("roku-poster-fhd-540x405.png", build_banner(540, 405, dark=False, show_score_strip=False, show_tagline=False, scale=2)),
        ("roku-poster-hd-290x218.png", build_banner(290, 218, dark=False, show_score_strip=False, show_tagline=False, scale=3)),
        ("roku-splash-fhd-1920x1080.png", build_banner(1920, 1080, dark=True, show_score_strip=False, show_tagline=True, tagline="PADEL  ·  TENNIS  ·  TEAM  ·  HIIT  ·  POKER", scale=1)),
        ("tvos-topshelf-1920x720.png", build_banner(1920, 720, dark=False, show_score_strip=True, show_tagline=True, tagline="SWISS CHRONOMETER  ·  ZERO-SETUP SCOREBOARDS", scale=1)),
        ("store-feature-1024x500.png", build_banner(1024, 500, dark=True, show_score_strip=True, show_tagline=True, tagline="QUIET-LUXURY TV SCOREBOARDS  ·  LAN REMOTE", scale=2)),
    ]

    print(f"Generating {len(assets)} Atelier Score PNG assets in {OUT_DIR}")
    for filename, img in assets:
        out_path = OUT_DIR / filename
        img.save(out_path, format="PNG", optimize=True)
        size_kb = out_path.stat().st_size / 1024.0
        print(f"  [OK] {filename:<32} {img.width:4d}x{img.height:<4d}  ({size_kb:6.1f} KB)")

    print("Done.")


if __name__ == "__main__":
    main()
