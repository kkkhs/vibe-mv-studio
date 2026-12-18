#!/usr/bin/env python3
"""Slice, chroma-key, despill, and foot-anchor align hand-drawn animation sprite sheets.

Supports solid magenta (#FF00FF), green (#00FF00), white (#FFFFFF), or auto-detected
backgrounds across arbitrary cols x rows sprite grids or single cutouts (1x1).
"""
from __future__ import annotations

import argparse
from collections import deque
import json
import math
from pathlib import Path
from typing import Any

from PIL import Image


def detect_cell_bg(cell: Image.Image, mode: str) -> tuple[int, int, int]:
    if mode == "magenta":
        return (255, 0, 255)
    if mode == "green":
        return (0, 255, 0)
    if mode == "white":
        return (255, 255, 255)
    px = cell.load()
    w, h = cell.size
    samples: list[tuple[int, int, int]] = []
    for x, y in (
        (1, 1),
        (w - 2, 1),
        (1, h - 2),
        (w - 2, h - 2),
        (w // 2, 1),
        (1, h // 2),
        (w - 2, h // 2),
    ):
        cx = max(0, min(w - 1, x))
        cy = max(0, min(h - 1, y))
        r, g, b = px[cx, cy][:3]
        samples.append((r, g, b))
    rs = sorted(s[0] for s in samples)
    gs = sorted(s[1] for s in samples)
    bs = sorted(s[2] for s in samples)
    mid = len(samples) // 2
    return (rs[mid], gs[mid], bs[mid])


def infer_effective_mode(bg: tuple[int, int, int], requested: str) -> str:
    if requested != "auto":
        return requested
    r, g, b = bg
    if min(r, b) - g > 45:
        return "magenta"
    if g - max(r, b) > 45:
        return "green"
    if r > 230 and g > 230 and b > 230:
        return "white"
    return "rgb"


def pixel_bg_score(r: int, g: int, b: int, bg: tuple[int, int, int], mode: str, tol: float) -> float:
    """Return distance to background (0 = pure bg, >tol = foreground)."""
    dist = math.sqrt((r - bg[0]) ** 2 + (g - bg[1]) ** 2 + (b - bg[2]) ** 2)
    if mode == "magenta":
        # Magenta excess is strong on purple/pink screen while near zero on black, grey, white, or teal.
        excess = min(r, b) - g
        if excess > 35:
            return max(0.0, dist * 0.55 - (excess - 35) * 0.25)
        return max(dist, tol * 1.8)
    if mode == "green":
        excess = g - max(r, b)
        if excess > 35:
            return max(0.0, dist * 0.55 - (excess - 35) * 0.25)
        return max(dist, tol * 1.8)
    return dist


def key_and_despill(cell: Image.Image, bg_mode: str, tol: float) -> Image.Image:
    rgb = cell.convert("RGB")
    w, h = rgb.size
    bg = detect_cell_bg(rgb, bg_mode)
    eff_mode = infer_effective_mode(bg, bg_mode)
    px = rgb.load()

    # Step 1: Edge-seeded BFS flood fill of connected exterior background
    visited = bytearray(w * h)
    is_bg = bytearray(w * h)
    q: deque[tuple[int, int]] = deque()
    flood_limit = tol * 1.38

    def try_seed(x: int, y: int) -> None:
        idx = y * w + x
        if visited[idx]:
            return
        visited[idx] = 1
        r, g, b = px[x, y]
        if pixel_bg_score(r, g, b, bg, eff_mode, tol) <= flood_limit:
            is_bg[idx] = 1
            q.append((x, y))

    for x in range(w):
        try_seed(x, 0)
        try_seed(x, h - 1)
    for y in range(h):
        try_seed(0, y)
        try_seed(w - 1, y)

    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                nidx = ny * w + nx
                if not visited[nidx]:
                    visited[nidx] = 1
                    r, g, b = px[nx, ny]
                    if pixel_bg_score(r, g, b, bg, eff_mode, tol) <= flood_limit:
                        is_bg[nidx] = 1
                        q.append((nx, ny))

    # Step 2: Strong global chroma cleanup for interior enclosed holes (arms/legs loops)
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    opx = out.load()
    hard_lo = tol * 0.65
    soft_hi = tol * 1.48

    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            idx = y * w + x
            score = pixel_bg_score(r, g, b, bg, eff_mode, tol)

            if is_bg[idx]:
                if score <= hard_lo:
                    alpha = 0
                elif score >= soft_hi:
                    alpha = 255
                else:
                    alpha = int(round(255.0 * (score - hard_lo) / max(1.0, soft_hi - hard_lo)))
            elif eff_mode in ("magenta", "green") and score <= tol * 0.58:
                alpha = 0
            else:
                alpha = 255

            # Chroma despill on edges and semi-transparent fringe pixels
            nr, ng, nb = r, g, b
            if eff_mode == "magenta" and r > g and b > g and (alpha < 255 or min(r, b) - g > 28):
                cap = max(g + 8, int(g * 1.12))
                if alpha < 255:
                    nr = min(r, cap)
                    nb = min(b, cap)
                else:
                    # Gentle edge despill
                    blend = min(1.0, max(0.0, (min(r, b) - g - 28) / 80.0))
                    nr = int(round(r * (1 - 0.5 * blend) + cap * (0.5 * blend)))
                    nb = int(round(b * (1 - 0.5 * blend) + cap * (0.5 * blend)))
            elif eff_mode == "green" and g > max(r, b) and (alpha < 255 or g - max(r, b) > 28):
                cap = max(r, b)
                if alpha < 255:
                    ng = min(g, cap)
                else:
                    blend = min(1.0, max(0.0, (g - max(r, b) - 28) / 80.0))
                    ng = int(round(g * (1 - 0.5 * blend) + cap * (0.5 * blend)))

            opx[x, y] = (nr, ng, nb, alpha)

    return out


def crop_tight_alpha(im: Image.Image, alpha_thresh: int = 20) -> Image.Image:
    a = im.getchannel("A")
    mask = a.point(lambda v: 255 if v >= alpha_thresh else 0)
    bbox = mask.getbbox()
    if not bbox:
        return im
    return im.crop(bbox)


def process_sprite_sheet(
    in_path: Path,
    out_path: Path,
    cols: int,
    rows: int,
    bg_mode: str = "auto",
    tolerance: float = 58.0,
    pad: int = 16,
    frames_dir: Path | None = None,
) -> dict[str, Any]:
    src = Image.open(in_path).convert("RGBA")
    sw, sh = src.size
    cw = sw // cols
    ch = sh // rows
    trim_x = max(2, int(round(cw * 0.015)))
    trim_y = max(2, int(round(ch * 0.015)))

    cutouts: list[Image.Image] = []
    for r in range(rows):
        for c in range(cols):
            x0 = c * cw + (trim_x if cols > 1 else 0)
            y0 = r * ch + (trim_y if rows > 1 else 0)
            x1 = (c + 1) * cw - (trim_x if cols > 1 else 0)
            y1 = (r + 1) * ch - (trim_y if rows > 1 else 0)
            cell = src.crop((x0, y0, x1, y1))
            keyed = key_and_despill(cell, bg_mode, tolerance)
            tight = crop_tight_alpha(keyed)
            cutouts.append(tight)

    # Gently normalize height across multiple cells while preserving squat/tall silhouettes
    heights = sorted(im.height for im in cutouts)
    median_h = heights[len(heights) // 2] if heights else 1
    normalized: list[Image.Image] = []
    for im in cutouts:
        if len(cutouts) > 1 and im.height > 0:
            ratio = median_h / im.height
            scale = max(0.92, min(1.08, ratio))
            if abs(scale - 1.0) > 0.01:
                nw = max(1, int(round(im.width * scale)))
                nh = max(1, int(round(im.height * scale)))
                im = im.resize((nw, nh), Image.Resampling.LANCZOS)
        normalized.append(im)

    cell_w = max(im.width for im in normalized) + pad * 2
    cell_h = max(im.height for im in normalized) + pad * 2
    sheet = Image.new("RGBA", (cell_w * cols, cell_h * rows), (0, 0, 0, 0))

    if frames_dir:
        frames_dir.mkdir(parents=True, exist_ok=True)

    for idx, im in enumerate(normalized):
        col = idx % cols
        row = idx // cols
        canvas = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
        paste_x = (cell_w - im.width) // 2
        paste_y = cell_h - pad - im.height  # Bottom-center foot anchor
        canvas.paste(im, (paste_x, paste_y), im)
        sheet.paste(canvas, (col * cell_w, row * cell_h), canvas)
        if frames_dir:
            canvas.save(frames_dir / f"frame_{idx + 1:02d}.png")

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path)
    return {
        "ok": True,
        "out": str(out_path),
        "cols": cols,
        "rows": rows,
        "frames": len(normalized),
        "cellWidth": cell_w,
        "cellHeight": cell_h,
        "totalWidth": sheet.width,
        "totalHeight": sheet.height,
        "cellAspectRatio": round(cell_w / max(1, cell_h), 4),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare chroma-keyed aligned cel sprite sheets")
    parser.add_argument("--in", required=True, dest="in_file", help="Raw sprite sheet or cutout image")
    parser.add_argument("--out", required=True, help="Output aligned RGBA PNG path")
    parser.add_argument("--cols", type=int, default=2, help="Sprite columns (default: 2)")
    parser.add_argument("--rows", type=int, default=2, help="Sprite rows (default: 2)")
    parser.add_argument("--bg", choices=["auto", "magenta", "green", "white"], default="auto", help="Key background color")
    parser.add_argument("--tolerance", type=float, default=58.0, help="Chroma tolerance (default: 58)")
    parser.add_argument("--pad", type=int, default=16, help="Transparent cell padding pixels")
    parser.add_argument("--frames-dir", default=None, help="Optional directory to also write frame_01.png..")
    parser.add_argument("--json", action="store_true", dest="json_out", help="Print strict JSON output")
    args = parser.parse_args()

    res = process_sprite_sheet(
        in_path=Path(args.in_file).expanduser().resolve(),
        out_path=Path(args.out).expanduser().resolve(),
        cols=max(1, args.cols),
        rows=max(1, args.rows),
        bg_mode=args.bg,
        tolerance=args.tolerance,
        pad=args.pad,
        frames_dir=Path(args.frames_dir).expanduser().resolve() if args.frames_dir else None,
    )
    print(json.dumps(res, ensure_ascii=False, indent=None if args.json_out else 2))


if __name__ == "__main__":
    main()
