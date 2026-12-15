// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Ricky Thomson
//
// Steps through a state's frames on a timer. Knows nothing about drawing:
// it calls onFrame(state, frame) and the mascot paints. The timers are
// injectable so the tests can drive it without a main loop.

import GLib from 'gi://GLib';

export const FRAME_COUNT = 2;

// How long each frame of a state stays up, in ms, at normal speed.
export const FRAME_MS = {
    idle: [2600, 350],        // stands, with the occasional step
    thinking: [700, 700],     // glances side to side
    working: [260, 260],      // typing away
    waiting: [550, 550],      // waves
    attention: [220, 220],    // shivers
    denied: [300, 300],       // shakes its head
    celebrating: [280, 380],  // hops
    sleeping: [1400, 1400],   // breathes slowly, waiting at the prompt
    compacting: [450, 450],   // squashed flat and back
    delegating: [600, 400],   // its helper hops
    quota: [500, 500],        // taps a foot, clock ticking
};

export const SPEEDS = {slow: 1.5, normal: 1, fast: 0.7};

const glibTimers = {
    add(ms, fn) {
        return GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            fn();
            return GLib.SOURCE_REMOVE;
        });
    },
    remove(id) {
        GLib.source_remove(id);
    },
};

export class Animator {
    /**
     * @param {Function} onFrame called with (state, frame) to show a frame
     * @param {object} [timers] {add(ms, fn) -> id, remove(id)}
     */
    constructor(onFrame, timers = glibTimers) {
        this._onFrame = onFrame;
        this._timers = timers;
        this._state = 'idle';
        this._frame = 0;
        this._enabled = true;
        this._paused = false;
        this._speed = SPEEDS.normal;
        this._timerId = 0;
        this._restart();
    }

    get state() {
        return this._state;
    }

    /** Show a state; a state already showing carries on undisturbed. */
    setState(state) {
        if (!(state in FRAME_MS) || state === this._state)
            return;
        this._state = state;
        this._frame = 0;
        this._restart();
    }

    /** With animation off, each state shows its first frame, still. */
    setEnabled(enabled) {
        if (this._enabled === enabled)
            return;
        this._enabled = enabled;
        this._frame = 0;
        this._restart();
    }

    /** Pause while nobody can see the mascot (say, on the lock screen). */
    setPaused(paused) {
        if (this._paused === paused)
            return;
        this._paused = paused;
        this._restart();
    }

    setSpeed(name) {
        const speed = SPEEDS[name] ?? SPEEDS.normal;
        if (speed === this._speed)
            return;
        this._speed = speed;
        this._restart();
    }

    destroy() {
        this._cancel();
        this._onFrame = null;
    }

    _cancel() {
        if (this._timerId) {
            this._timers.remove(this._timerId);
            this._timerId = 0;
        }
    }

    _restart() {
        this._cancel();
        this._onFrame?.(this._state, this._frame);
        this._schedule();
    }

    _schedule() {
        if (!this._enabled || this._paused || !this._onFrame)
            return;
        const ms = Math.round(FRAME_MS[this._state][this._frame] * this._speed);
        this._timerId = this._timers.add(ms, () => {
            this._timerId = 0;
            this._frame = (this._frame + 1) % FRAME_COUNT;
            this._onFrame?.(this._state, this._frame);
            this._schedule();
        });
    }
}
