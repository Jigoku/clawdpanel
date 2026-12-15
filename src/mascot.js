// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Ricky Thomson
//
// The panel mascot: paints one frame of pixel art, crisp at any scale.

import Cairo from 'gi://cairo';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

// Logical size of a frame; the @2x files are exactly twice this.
export const WIDTH = 36;
export const HEIGHT = 18;

export const Mascot = GObject.registerClass(
class Mascot extends St.DrawingArea {
    /**
     * @param {string} dir the folder holding <state>-<n>[@2x].png
     */
    _init(dir) {
        super._init({
            style_class: 'clawdpanel-mascot',
            width: WIDTH,
            height: HEIGHT,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._dir = dir;
        this._surfaces = new Map();
        this._name = 'idle-0';
        this.connect('destroy', () => this._surfaces.clear());
    }

    setFrame(state, frame) {
        const name = `${state}-${frame}`;
        if (name === this._name)
            return;
        this._name = name;
        this.queue_repaint();
    }

    _surface(file) {
        if (!this._surfaces.has(file)) {
            let surface = null;
            try {
                surface = Cairo.ImageSurface.createFromPNG(GLib.build_filenamev([this._dir, file]));
            } catch (e) {
                console.warn(`clawdpanel: cannot load ${file}: ${e.message}`);
            }
            this._surfaces.set(file, surface);
        }
        return this._surfaces.get(file);
    }

    vfunc_repaint() {
        const [w, h] = this.get_surface_size(); // device pixels
        const cr = this.get_context();
        if (w > 0 && h > 0) {
            // Prefer the source that fills the most height at a whole-number
            // scale: whole numbers keep every art pixel the same size.
            const k1 = Math.floor(h / HEIGHT), k2 = Math.floor(h / (2 * HEIGHT));
            const big = k2 >= 1 && 2 * k2 >= k1;
            const surface = this._surface(`${this._name}${big ? '@2x' : ''}.png`);
            if (surface) {
                const iw = surface.getWidth(), ih = surface.getHeight();
                const fit = Math.min(w / iw, h / ih);
                const k = fit >= 1 ? Math.floor(fit) : fit;
                cr.translate(Math.floor((w - iw * k) / 2), Math.floor((h - ih * k) / 2));
                cr.scale(k, k);
                const pattern = new Cairo.SurfacePattern(surface);
                pattern.setFilter(Cairo.Filter.NEAREST);
                cr.setSource(pattern);
                cr.paint();
            }
        }
        cr.$dispose();
    }
});
