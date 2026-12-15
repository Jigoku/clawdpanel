// SPDX-License-Identifier: GPL-2.0-or-later
import {test, eq} from './harness.js';
import {
    CELEBRATE_MS, DENIED_MS, displayState, nextTimedChange, overallState, parseRecord, updateForHook,
} from '../src/sessionState.js';

const hook = (event, extra = {}) => updateForHook({hook_event_name: event, session_id: 's', ...extra});

test('hook events map to session states', () => {
    eq(hook('SessionStart'), {state: 'idle'});
    eq(hook('UserPromptSubmit', {prompt: 'secret'}), {state: 'thinking'}, 'no prompt kept');
    eq(hook('PreToolUse', {tool_name: 'Bash', tool_input: {command: 'rm'}}), {state: 'working', detail: 'Bash'});
    eq(hook('PostToolUse'), {state: 'thinking'});
    eq(hook('PostToolUseFailure'), {state: 'thinking'});
    eq(hook('PermissionRequest', {tool_name: 'Edit'}), {state: 'waiting', detail: 'Edit'});
    eq(hook('PermissionDenied', {tool_name: 'Bash', tool_input: {command: 'rm'}}), {state: 'denied', detail: 'Bash'});
    eq(hook('Stop'), {state: 'done'});
    eq(hook('StopFailure', {error: 'rate_limit'}), {state: 'attention', detail: 'rate_limit'});
    eq(hook('Interrupt'), {state: 'idle'});
    eq(hook('SessionEnd'), {ended: true});
});

test('notifications: only the ones that need the user change state', () => {
    eq(hook('Notification', {notification_type: 'permission_prompt'}), {state: 'waiting', detail: 'permission_prompt'});
    eq(hook('Notification', {notification_type: 'auth_storage_failure'}), {state: 'attention', detail: 'auth_storage_failure'});
    eq(hook('Notification', {notification_type: 'idle_prompt'}), null);
    eq(hook('Notification', {}), null);
});

test('subagent and unknown events are ignored', () => {
    eq(hook('SubagentStop'), null);
    eq(hook('PreCompact'), null);
    eq(updateForHook(null), null);
    eq(updateForHook('x'), null);
});

test('parseRecord accepts records and rejects junk', () => {
    const good = {v: 1, id: 'abc-1', state: 'working', ts: 5, cwd: '/p', detail: 'Bash', pid: 9, pidStart: '77'};
    eq(parseRecord(JSON.stringify(good)), good);
    eq(parseRecord(JSON.stringify({...good, cwd: undefined, pid: undefined})).pid, 0);
    for (const bad of ['', '{', 'null', '[]',
        JSON.stringify({...good, v: 2}),
        JSON.stringify({...good, id: '../x'}),
        JSON.stringify({...good, state: 'dancing'}),
        JSON.stringify({...good, ts: 'now'})])
        eq(parseRecord(bad), null, bad);
});

const rec = (state, ts, id = 'a') => ({v: 1, id, state, ts, cwd: '', detail: '', pid: 0, pidStart: ''});
const STALE = 60000;

test('done celebrates briefly, then idles', () => {
    eq(displayState(rec('done', 1000), 1000 + CELEBRATE_MS - 1, STALE), 'celebrating');
    eq(displayState(rec('done', 1000), 1000 + CELEBRATE_MS, STALE), 'idle');
});

test('denied shakes its head briefly, then thinks, then goes stale', () => {
    eq(displayState(rec('denied', 1000), 1000 + DENIED_MS - 1, STALE), 'denied');
    eq(displayState(rec('denied', 1000), 1000 + DENIED_MS, STALE), 'thinking');
    eq(displayState(rec('denied', 1000), 1000 + STALE + 1, STALE), 'idle');
    eq(nextTimedChange([rec('denied', 0)], 100, STALE), DENIED_MS - 100);
    eq(nextTimedChange([rec('denied', 0)], DENIED_MS, STALE), STALE + 1 - DENIED_MS);
    eq(overallState([rec('working', 0, 'a'), rec('denied', 0, 'b')], 1, STALE), 'denied');
});

test('thinking and working go stale; waiting does not', () => {
    eq(displayState(rec('working', 0), STALE, STALE), 'working');
    eq(displayState(rec('working', 0), STALE + 1, STALE), 'idle');
    eq(displayState(rec('thinking', 0), STALE + 1, STALE), 'idle');
    eq(displayState(rec('waiting', 0), 10 * STALE, STALE), 'waiting');
});

test('the mascot shows the most important session', () => {
    eq(overallState([], 0, STALE), 'sleeping');
    eq(overallState([rec('idle', 0)], 0, STALE), 'idle');
    eq(overallState([rec('working', 0, 'a'), rec('waiting', 0, 'b'), rec('done', 0, 'c')], 1, STALE), 'waiting');
    eq(overallState([rec('done', 0, 'a'), rec('thinking', 0, 'b')], 1, STALE), 'thinking');
    eq(overallState([rec('done', 0, 'a'), rec('idle', 0, 'b')], 1, STALE), 'celebrating');
});

test('one session does not overwrite another', () => {
    const sessions = [rec('waiting', 0, 'a'), rec('idle', 5, 'b')];
    eq(sessions.map(r => displayState(r, 10, STALE)), ['waiting', 'idle']);
});

test('nextTimedChange finds the next celebration end or staleness', () => {
    eq(nextTimedChange([rec('idle', 0)], 0, STALE), -1);
    eq(nextTimedChange([rec('done', 0)], 100, STALE), CELEBRATE_MS - 100);
    eq(nextTimedChange([rec('working', 0), rec('done', 0, 'b')], 100, STALE), CELEBRATE_MS - 100);
    eq(nextTimedChange([rec('working', 0)], CELEBRATE_MS, STALE), STALE + 1 - CELEBRATE_MS);
    eq(nextTimedChange([rec('working', 0)], STALE + 5, STALE), -1);
});
