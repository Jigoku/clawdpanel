#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-2.0-or-later
# Copyright (C) 2026 Ricky Thomson
"""Make the animated mascot GIFs shown in README.md from the committed frames.

    python3 tools/readme-art.py
        (reads src/assets/mascot/, writes docs/)

GitHub ignores CSS in a README, so a small PNG drawn bigger would be
smoothed; these are scaled up here, pixel for pixel, instead. The frame
times match FRAME_MS in src/animator.js. Needs Pillow. The GIFs, like the
frames they are made from, are covered by src/assets/LICENSE
(the crab character is Anthropic's, not part of that dedication).
"""
import os

from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SRC = os.path.join(ROOT, "src", "assets", "mascot")
OUT = os.path.join(ROOT, "docs")

FRAME_MS = {
    "idle": [1300, 350],  # shorter than the panel's 2600, so it steps on screen
    "thinking": [700, 700],
    "working": [260, 260],
    "waiting": [550, 550],
    "attention": [220, 220],
    "denied": [300, 300],
    "celebrating": [280, 380],
    "sleeping": [1400, 1400],
    "compacting": [450, 450],
    "delegating": [600, 400],
    "quota": [500, 500],
}

# name -> (state, scale of the 72x36 @2x frames)
GIFS = {"%s.gif" % state: (state, 1) for state in FRAME_MS}
GIFS["hero.gif"] = ("working", 3)


def load(state, n, scale):
    img = Image.open(os.path.join(SRC, "%s-%d@2x.png" % (state, n))).convert("RGBA")
    return img.resize((img.width * scale, img.height * scale), Image.NEAREST)


def to_gif_frame(img):
    # The art's alpha is all or nothing: keep it as one transparent palette slot.
    alpha = img.getchannel("A")
    pal = img.convert("RGB").quantize(colors=255, method=Image.Quantize.MEDIANCUT)
    pal.paste(255, mask=alpha.point(lambda a: 255 if a < 128 else 0))
    return pal


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, (state, scale) in GIFS.items():
        frames = [to_gif_frame(load(state, n, scale)) for n in range(2)]
        frames[0].save(
            os.path.join(OUT, name), save_all=True, append_images=frames[1:],
            duration=FRAME_MS[state], loop=0, transparency=255, disposal=2,
            optimize=False)
    print("wrote", OUT)


if __name__ == "__main__":
    main()
