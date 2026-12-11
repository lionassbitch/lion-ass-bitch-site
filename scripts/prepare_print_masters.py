#!/usr/bin/env python3
"""Build 8K transparent print-on-demand masters from the poster sources.

Each master is an sRGB PNG at 300 ppi with a binary alpha channel (ink or
clear, no partial pixels). Direct-to-garment and direct-to-film printers
treat partial alpha as a foggy underbase, so edges are snapped to solid ink.

The warning poster ships from an AI 4x intermediate because its source is
only 784 px tall. Everything else is a 4x Lanczos scale of a clean graphic.
"""

from __future__ import annotations

import gc
from pathlib import Path

import numpy as np
from PIL import Image, ImageCms

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "print-ready" / "sources"
OUT = ROOT / "print-ready"
DPI = 300

# name, source, kind, crop (right, bottom) px removed before scale, scale
JOBS = [
    ("01-trust-no-one", "01-trust-no-one.jpg", "light", None, 4),
    ("02-ass-persistence", "02-ass-persistence.jpg", "light", None, 4),
    ("03-bitch-discernment", "03-bitch-discernment.jpg", "dark", (3, 3), 4),
    ("04-lion-authority", "04-lion-authority.jpg", "dark", (3, 3), 4),
    ("05-return-to-self", "05-return-to-self.jpg", "dark", (3, 3), 4),
    ("06-fuck-fake-lab", "06-fuck-fake-lab.jpg", "dark", None, 4),
    # AI 4x (3136x4672) then 2x -> 6272x9344, long edge above 8K.
    ("07-this-is-a-warning", "07-this-is-a-warning-ai-x4.png", "dark", None, 2),
]


def srgb_bytes() -> bytes:
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB"))
    return profile.tobytes()


def knockout(rgb: np.ndarray, kind: str) -> np.ndarray:
    """Return RGBA uint8. Alpha is only 0 or 255."""
    mx = rgb.max(axis=2)
    mn = rgb.min(axis=2)
    chroma = mx - mn
    out = np.zeros(rgb.shape[:2] + (4,), np.uint8)

    if kind == "light":
        border = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]], axis=0)
        bg = np.median(border, axis=0)
        dist = np.linalg.norm(rgb - bg, axis=2)
        low = chroma < 18
        # Gray JPEG fringe around black type becomes solid black ink.
        snap = low & (dist >= 34)
        a = np.clip((dist - 14.0) / 36.0, 0, 1)
        fg = (rgb - bg * (1.0 - a)[..., None]) / np.maximum(a[..., None], 0.25)
        fg = np.clip(fg, 0, 255)
        color_keep = (~low) & (a >= 0.5)
        out[snap, :3] = 0
        out[snap, 3] = 255
        out[color_keep, :3] = fg[color_keep].astype(np.uint8)
        out[color_keep, 3] = 255
        return out

    # Dark field. Low-chroma light pixels are white ink. Colored pixels stay.
    white = (chroma <= 22) & (mx >= 150)
    color = (chroma >= 16) & (mx >= 24)
    out[white, :3] = 255
    out[white, 3] = 255
    out[color, :3] = np.clip(rgb[color], 0, 255).astype(np.uint8)
    out[color, 3] = 255
    return out


def build_one(name: str, source: str, kind: str, crop, scale: int, icc: bytes) -> None:
    path = SRC / source
    im = Image.open(path).convert("RGB")
    if crop:
        im = im.crop((0, 0, im.width - crop[0], im.height - crop[1]))
    im = im.resize((im.width * scale, im.height * scale), Image.Resampling.LANCZOS)
    rgb = np.asarray(im, np.float32)
    del im
    rgba = knockout(rgb, kind)
    del rgb
    gc.collect()
    out = Image.fromarray(rgba, "RGBA")
    del rgba
    dest = OUT / f"{name}.png"
    out.save(
        dest,
        format="PNG",
        dpi=(DPI, DPI),
        icc_profile=icc,
        compress_level=6,
        optimize=False,
    )
    print(
        f"{dest.name} {out.size[0]}x{out.size[1]} "
        f"{out.size[0] / DPI:.2f}x{out.size[1] / DPI:.2f}in "
        f"{dest.stat().st_size / 1_048_576:.1f}MB",
        flush=True,
    )
    del out
    gc.collect()


def main() -> None:
    icc = srgb_bytes()
    OUT.mkdir(parents=True, exist_ok=True)
    for job in JOBS:
        build_one(*job, icc)


if __name__ == "__main__":
    main()
