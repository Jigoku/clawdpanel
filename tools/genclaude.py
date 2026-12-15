#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-2.0-or-later
# Copyright (C) 2026 Ricky Thomson
"""Generate the clawdpanel mascot: a blocky pixel critter in coral, like an
arcade space invader, with two dark eyes, stubby arms and four legs.

    python3 tools/genclaude.py [out dir]
        (default: src/assets/mascot)

Each animation state is a short loop of frames: a crab pose plus, beside
it, a small status icon drawn at twice the crab's resolution:

    idle         standing / mid step            (no icon)
    thinking     glancing side to side          egg timer, sand running
    working      arms pounding, eyes down       laptop, code scrolling
    waiting      waving                         question mark, bobbing
    attention    wide eyes, legs shaking        exclamation mark
    denied       shaking its head, no           red no-entry sign
    sleeping     lying low, eyes shut, breathing zZz drifting up
    compacting   squashed flat and back again   a page of text, squashed
    delegating   glancing at its helper         a tiny crab, hopping
    quota        tapping a foot                 clock, hand ticking
    celebrating  crouch and hop                 fireworks bursting

Every frame is written twice, so the panel never scales the art by a
fraction (which would blur it):

    <state>-<n>.png      2 px cells, 36x18  (panel scale 1)
    <state>-<n>@2x.png   4 px cells, 72x36  (panel scale 2)

The crab is drawn on a grid of 12x8 cells, the icons on half-cells, all
crisp (no smoothing), with a 1 px dark outline so it reads on any
background. Run it from the repository root after changing a pose:

    python3 tools/genclaude.py

Needs Pillow; the generated PNGs are committed, so the extension itself
never needs Python. This script is GPL-2.0-or-later, like the rest of the
code. For the art it draws, see src/assets/LICENSE: the crab character is
Anthropic's, not part of that dedication.
"""
import os
import sys

from PIL import Image, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "src", "assets", "mascot")
SCALES = {"": 2, "@2x": 4}  # file suffix -> cell size in px
COLS, ROWS = 12, 8
ICON_COLS = 5  # extra cells on the right for the status icon

# X body, L its lit top, S its shaded underside, E eye
CORAL = (217, 119, 87)
LIGHT = (238, 152, 120)
SHADE = (178, 88, 60)
EYE = (30, 20, 18)
LINE = (70, 30, 20)

POSES = {
    "idle": [
        "..LLLLLLLL..",
        "..XEXXXXEX..",
        "XXXEXXXXEXXX",
        "XXXXXXXXXXXX",
        "..XXXXXXXX..",
        "..SSSSSSSS..",
        "..X.X..X.X..",
        "..X.X..X.X..",
    ],
    "step": [
        "..LLLLLLLL..",
        "..XEXXXXEX..",
        "XXXEXXXXEXXX",
        "XXXXXXXXXXXX",
        "..XXXXXXXX..",
        "..SSSSSSSS..",
        "..X.X..X.X..",
        "....X....X..",
    ],
    # thinking: eyes glance left, then right
    "think-left": [
        "..LLLLLLLL..",
        "..EXXXXEXX..",
        "XXEXXXXEXXXX",
        "XXXXXXXXXXXX",
        "..XXXXXXXX..",
        "..SSSSSSSS..",
        "..X.X..X.X..",
        "..X.X..X.X..",
    ],
    "think-right": [
        "..LLLLLLLL..",
        "..XXEXXXXE..",
        "XXXXEXXXXEXX",
        "XXXXXXXXXXXX",
        "..XXXXXXXX..",
        "..SSSSSSSS..",
        "..X.X..X.X..",
        "..X.X..X.X..",
    ],
    # working: eyes down on the job, arms pounding in turn
    "work-left": [
        "L.LLLLLLLL..",
        "XXXXXXXXXX..",
        "..XEXXXXEX..",
        "..XEXXXXEXXX",
        "..XXXXXXXXXX",
        "..SSSSSSSS..",
        "..X.X..X.X..",
        "..X.X..X.X..",
    ],
    "work-right": [
        "..LLLLLLLL.L",
        "..XXXXXXXXXX",
        "..XEXXXXEX..",
        "XXXEXXXXEX..",
        "XXXXXXXXXX..",
        "..SSSSSSSS..",
        "..X.X..X.X..",
        "..X.X..X.X..",
    ],
    # waiting for the user: both arms up, waving (alternates with idle)
    "wave": [
        "L.LLLLLLLL.L",
        "XXXEXXXXEXXX",
        "..XEXXXXEX..",
        "..XXXXXXXX..",
        "..XXXXXXXX..",
        "..SSSSSSSS..",
        "..X.X..X.X..",
        "..X.X..X.X..",
    ],
    # attention: eyes wide open, legs shivering
    "alarm": [
        "..LLLLLLLL..",
        "..XEXXXXEX..",
        "XXXEXXXXEXXX",
        "XXXEXXXXEXXX",
        "..XXXXXXXX..",
        "..SSSSSSSS..",
        "..X.X..X.X..",
        "..X.X..X.X..",
    ],
    "alarm-shiver": [
        "..LLLLLLLL..",
        "..XEXXXXEX..",
        "XXXEXXXXEXXX",
        "XXXEXXXXEXXX",
        "..XXXXXXXX..",
        "..SSSSSSSS..",
        "..X.X..X.X..",
        ".X..X..X..X.",
    ],
    # denied: the body shakes no, left then right, over planted legs
    "deny-left": [
        ".LLLLLLLL...",
        ".XEXXXXEX...",
        "XXEXXXXEXXX.",
        "XXXXXXXXXXX.",
        ".XXXXXXXX...",
        ".SSSSSSSS...",
        "..X.X..X.X..",
        "..X.X..X.X..",
    ],
    "deny-right": [
        "...LLLLLLLL.",
        "...XEXXXXEX.",
        ".XXXEXXXXEXX",
        ".XXXXXXXXXXX",
        "...XXXXXXXX.",
        "...SSSSSSSS.",
        "..X.X..X.X..",
        "..X.X..X.X..",
    ],
    # sleeping: lying low with eyes shut, breathing in and out
    "sleep-out": [
        "............",
        "............",
        "..LLLLLLLL..",
        "..XXXXXXXX..",
        "XXEEXXXXEEXX",
        "XXXXXXXXXXXX",
        "..SSSSSSSS..",
        "..X.X..X.X..",
    ],
    "sleep-in": [
        "............",
        "..LLLLLLLL..",
        "..XXXXXXXX..",
        "..XXXXXXXX..",
        "XXEEXXXXEEXX",
        "XXXXXXXXXXXX",
        "..SSSSSSSS..",
        "..X.X..X.X..",
    ],
    # compacting: squashed flat (alternates with idle)
    "flat": [
        "............",
        "............",
        "............",
        "..LLLLLLLL..",
        "XXXEXXXXEXXX",
        "XXXXXXXXXXXX",
        "..SSSSSSSS..",
        "..X.X..X.X..",
    ],
    # celebrating: crouch, then hop
    "squash": [
        "............",
        "..LLLLLLLL..",
        ".XXEXXXXEXX.",
        "XXXEXXXXEXXX",
        "XXXXXXXXXXXX",
        "..XXXXXXXX..",
        "..SSSSSSSS..",
        "..X.X..X.X..",
    ],
    "jump": [
        "L.LLLLLLLL.L",
        "XXXEXXXXEXXX",
        "..XEXXXXEX..",
        "..XXXXXXXX..",
        "..XXXXXXXX..",
        "..SSSSSSSS..",
        ".X..X..X..X.",
        ".X..X..X..X.",
    ],
}
COLOURS = {"X": CORAL, "L": LIGHT, "S": SHADE, "E": EYE}

# Status icons, in half-cell units (7 wide at most, 16 tall at most).
ICON_COLOURS = {
    "F": (60, 120, 215),   # egg timer frame (blue)
    "G": (200, 225, 235),  # glass
    "Y": (245, 200, 80),   # sand / spark yellow
    "H": (185, 190, 200),  # laptop keyboard
    "K": (70, 75, 88),     # laptop bezel
    "B": (35, 55, 95),     # laptop screen
    "c": (130, 220, 150),  # code on the screen
    "Q": (245, 240, 225),  # question mark
    "A": (255, 196, 40),   # exclamation mark
    "P": (240, 110, 180),  # firework pink
    "C": (110, 210, 240),  # firework cyan
    "w": (255, 255, 240),  # firework white core
    "R": (220, 45, 45),    # no-entry sign red
    "W": (250, 245, 240),  # no-entry sign white
    "z": (190, 210, 250),  # sleepy z
    "p": (245, 240, 225),  # paper
    "g": (150, 150, 165),  # lines of text
    "a": (110, 210, 240),  # pressing arrow
    "D": (60, 60, 70),     # clock hands
    **COLOURS,             # the tiny crab
}
ICONS = {
    "timer-full": [
        "FFFFFFF",
        ".FYYYF.",
        ".FYYYF.",
        "..FYF..",
        "..FYF..",
        "..FGF..",
        ".FGGGF.",
        ".FGYGF.",
        "FFFFFFF",
    ],
    "timer-empty": [
        "FFFFFFF",
        ".FGGGF.",
        ".FGGGF.",
        "..FGF..",
        "..FYF..",
        "..FYF..",
        ".FGYGF.",
        ".FYYYF.",
        "FFFFFFF",
    ],
    # a laptop, the code on its screen scrolling up a line
    "laptop-a": [
        "KKKKKKKKK",
        "KBccccBBK",
        "KBBBBBBBK",
        "KBBcccBBK",
        "KBBBBBBBK",
        "KBcccccBK",
        "KKKKKKKKK",
        "HHHHHHHHH",
    ],
    "laptop-b": [
        "KKKKKKKKK",
        "KBBcccBBK",
        "KBBBBBBBK",
        "KBcccccBK",
        "KBBBBBBBK",
        "KBccBBBBK",
        "KKKKKKKKK",
        "HHHHHHHHH",
    ],
    "question": [
        ".QQQQ.",
        "QQ..QQ",
        "....QQ",
        "...QQ.",
        "..QQ..",
        "..QQ..",
        "......",
        "..QQ..",
        "..QQ..",
    ],
    "exclaim": [
        "AA",
        "AA",
        "AA",
        "AA",
        "AA",
        "..",
        "AA",
        "AA",
    ],
    # a no-entry sign: red ring, white face, struck through
    "no-entry": [
        "..RRRRR..",
        ".RRWWWRR.",
        "RRRRWWWRR",
        "RWWRRWWWR",
        "RWWWRRWWR",
        "RWWWWRRWR",
        "RRWWWWRRR",
        ".RRWWWRR.",
        "..RRRRR..",
    ],
    # zZz, drifting up and growing
    "snore-a": [
        "....zzzzz",
        ".......zz",
        "......zz.",
        ".....zz..",
        "....zzzzz",
        ".........",
        "zzzz.....",
        "..zz.....",
        ".zz......",
        "zzzz.....",
    ],
    "snore-b": [
        "....zzzzz",
        ".......zz",
        "......zz.",
        ".....zz..",
        "....zzzzz",
        ".........",
        "zzzz.....",
        "..zz.....",
        ".zz......",
        "zzzz.....",
    ],
    # a page of text, then the same page squashed flat under an arrow
    "page-tall": [
        "ppppppp",
        "pggggpp",
        "ppppppp",
        "pgggggp",
        "ppppppp",
        "pggggpp",
        "ppppppp",
        "pgggggp",
        "ppppppp",
        "pgggppp",
        "ppppppp",
    ],
    "page-flat": [
        "...aaa...",
        "...aaa...",
        ".aaaaaaa.",
        "..aaaaa..",
        "...aaa...",
        "....a....",
        ".........",
        "ppppppppp",
        "pgggggggp",
        "ppppppppp",
        "pgggggggp",
        "ppppppppp",
    ],
    # a tiny helper crab: arms out, then arms up mid hop
    "helper-a": [
        "..LLLL..",
        "XXEXXEXX",
        "..XXXX..",
        "..SSSS..",
        "..X..X..",
    ],
    "helper-b": [
        "L.LLLL.L",
        "XXEXXEXX",
        "..XXXX..",
        "..SSSS..",
        ".X....X.",
    ],
    # a clock, its hand ticking round
    "clock-a": [
        "..FFFFF..",
        ".FWWWWWF.",
        "FWWWDWWWF",
        "FWWWDWWWF",
        "FWWWDDDWF",
        "FWWWWWWWF",
        "FWWWWWWWF",
        ".FWWWWWF.",
        "..FFFFF..",
    ],
    "clock-b": [
        "..FFFFF..",
        ".FWWWWWF.",
        "FWWWWWWWF",
        "FWWWWWWWF",
        "FWWWDDDWF",
        "FWWWDWWWF",
        "FWWWDWWWF",
        ".FWWWWWF.",
        "..FFFFF..",
    ],
    "burst-small": [
        "...Y...",
        "..YwY..",
        "...Y...",
    ],
    "burst-big": [
        "P..C..P",
        ".P.C.P.",
        "..YYY..",
        "CCYwYCC",
        "..YYY..",
        ".P.C.P.",
        "P..C..P",
    ],
}

# state -> frames; a frame is (crab pose, [(icon, units down), ...])
STATES = {
    "idle": [("idle", []), ("step", [])],
    "thinking": [("think-left", [("timer-full", 2)]), ("think-right", [("timer-empty", 2)])],
    "working": [("work-left", [("laptop-a", 8)]), ("work-right", [("laptop-b", 8)])],
    "waiting": [("wave", [("question", 1)]), ("idle", [("question", 3)])],
    "attention": [("alarm", [("exclaim", 2)]), ("alarm-shiver", [("exclaim", 3)])],
    "denied": [("deny-left", [("no-entry", 3)]), ("deny-right", [("no-entry", 3)])],
    "sleeping": [("sleep-out", [("snore-a", 5)]), ("sleep-in", [("snore-b", 3)])],
    "compacting": [("idle", [("page-tall", 3)]), ("flat", [("page-flat", 3)])],
    "delegating": [("idle", [("helper-a", 10)]), ("think-right", [("helper-b", 9)])],
    "quota": [("idle", [("clock-a", 4)]), ("step", [("clock-b", 4)])],
    "celebrating": [("squash", [("burst-small", 9)]), ("jump", [("burst-big", 1)])],
}


def frame(pose, icons, cell):
    rows = POSES[pose]
    assert len(rows) == ROWS and all(len(r) == COLS for r in rows), pose
    unit = cell // 2
    m = cell // 2  # a margin for the outline, so @2x is exactly twice the size
    w, h = (COLS + ICON_COLS) * cell + 2 * m, ROWS * cell + 2 * m
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    mask = Image.new("L", (w, h), 0)

    def put(x, y, size, colour):
        box = (m + x, m + y, m + x + size, m + y + size)
        img.paste(colour + (255,), box)
        mask.paste(255, box)

    for r, row in enumerate(rows):
        for c, ch in enumerate(row):
            if ch in COLOURS:
                put(c * cell, r * cell, cell, COLOURS[ch])
    area = ICON_COLS * 2 - 1  # icon width in units, after a unit's gap
    for icon, dy in icons:
        grid = ICONS[icon]
        x0 = COLS * cell + unit + (area - len(grid[0])) // 2 * unit
        for r, row in enumerate(grid):
            for c, ch in enumerate(row):
                if ch in ICON_COLOURS:
                    put(x0 + c * unit, (dy + r) * unit, unit, ICON_COLOURS[ch])
    # the outline: the shape grown a pixel, under it
    line = Image.new("RGBA", (w, h), LINE + (255,))
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    out.paste(line, (0, 0), mask.filter(ImageFilter.MaxFilter(3)))
    out.alpha_composite(img)
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    for state, frames in STATES.items():
        for n, (pose, icons) in enumerate(frames):
            for suffix, cell in SCALES.items():
                name = "%s-%d%s.png" % (state, n, suffix)
                frame(pose, icons, cell).save(os.path.join(OUT, name))
    print("wrote", OUT)


if __name__ == "__main__":
    main()
