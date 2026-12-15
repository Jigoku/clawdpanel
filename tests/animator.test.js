// SPDX-License-Identifier: GPL-2.0-or-later
import {test, eq} from './harness.js';
import {Animator, FRAME_MS} from '../src/animator.js';

// timers the test fires by hand
function fakeTimers() {
    const pending = new Map();
    let next = 1;
    return {
        pending,
        add(ms, fn) {
            pending.set(next, {ms, fn});
            return next++;
        },
        remove(id) {
            pending.delete(id);
        },
        fire() {
            const [id, {ms, fn}] = [...pending][0];
            pending.delete(id);
            fn();
            return ms;
        },
    };
}

test('loops a state\'s frames with its timings', () => {
    const t = fakeTimers(), shown = [];
    const a = new Animator((s, f) => shown.push(`${s}-${f}`), t);
    a.setState('working');
    eq(t.fire(), FRAME_MS.working[0]);
    eq(t.fire(), FRAME_MS.working[1]);
    eq(shown, ['idle-0', 'working-0', 'working-1', 'working-0']);
    eq(t.pending.size, 1, 'one timer at a time');
});

test('the same state again does not restart the animation', () => {
    const t = fakeTimers(), shown = [];
    const a = new Animator((s, f) => shown.push(`${s}-${f}`), t);
    a.setState('thinking');
    t.fire();
    a.setState('thinking');
    eq(shown, ['idle-0', 'thinking-0', 'thinking-1']);
});

test('disabled or paused: first frame, no timers', () => {
    const t = fakeTimers(), shown = [];
    const a = new Animator((s, f) => shown.push(`${s}-${f}`), t);
    a.setEnabled(false);
    eq(t.pending.size, 0);
    a.setState('waiting');
    eq(shown.at(-1), 'waiting-0');
    eq(t.pending.size, 0);
    a.setEnabled(true);
    eq(t.pending.size, 1);
    a.setPaused(true);
    eq(t.pending.size, 0);
});

test('speed scales the frame time', () => {
    const t = fakeTimers();
    const a = new Animator(() => {}, t);
    a.setSpeed('slow');
    eq(t.fire(), Math.round(FRAME_MS.idle[0] * 1.5));
});

test('destroy cancels the timer', () => {
    const t = fakeTimers();
    const a = new Animator(() => {}, t);
    a.destroy();
    eq(t.pending.size, 0);
});
