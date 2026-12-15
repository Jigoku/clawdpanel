// SPDX-License-Identifier: GPL-2.0-or-later
import {test, eq} from './harness.js';
import {
    CELEBRATE_MS, DENIED_MS, MAX_AGENTS, applyUpdate, displayState, nextTimedChange, overallState, parseRecord, updateForHook,
} from '../src/sessionState.js';

const hook = (event, extra = {}) => updateForHook({hook_event_name: event, session_id: 's', ...extra});

test('hook events map to session states', () => {
    eq(hook('SessionStart'), {state: 'idle', resetAgents: true});
    eq(hook('UserPromptSubmit', {prompt: 'secret'}), {state: 'thinking'}, 'no prompt kept');
    eq(hook('PreToolUse', {tool_name: 'Bash', tool_input: {command: 'rm'}}), {state: 'working', detail: 'Bash'});
    eq(hook('PostToolUse'), {state: 'thinking'});
    eq(hook('PostToolUseFailure'), {state: 'thinking'});
    eq(hook('PermissionRequest', {tool_name: 'Edit'}), {state: 'waiting', detail: 'Edit'});
    eq(hook('PermissionDenied', {tool_name: 'Bash', tool_input: {command: 'rm'}}), {state: 'denied', detail: 'Bash'});
    eq(hook('Stop'), {state: 'done'});
    eq(hook('StopFailure', {error: 'server_error'}), {state: 'attention', detail: 'server_error'});
    eq(hook('StopFailure', {error: 'rate_limit'}), {state: 'quota'});
    eq(hook('PreCompact', {trigger: 'auto'}), {state: 'compacting'});
    eq(hook('PostCompact', {trigger: 'auto'}), {state: 'thinking'});
    eq(hook('PostCompact', {trigger: 'manual'}), {state: 'idle'});
    eq(hook('SubagentStart', {agent_id: 'agent-1'}), {agentStart: 'agent-1'});
    eq(hook('SubagentStop', {agent_id: 'agent-1'}), {agentStop: 'agent-1'});
    eq(hook('SubagentStart', {agent_id: '../x'}), null);
    eq(hook('Interrupt'), {state: 'idle', resetAgents: true});
    eq(hook('SessionEnd'), {ended: true});
});

test('notifications: only the ones that need the user change state', () => {
    eq(hook('Notification', {notification_type: 'permission_prompt'}), {state: 'waiting', detail: 'permission_prompt'});
    eq(hook('Notification', {notification_type: 'auth_storage_failure'}), {state: 'attention', detail: 'auth_storage_failure'});
    eq(hook('Notification', {notification_type: 'idle_prompt'}), {state: 'sleeping'});
    eq(hook('Notification', {notification_type: 'quota_auto_resume_fired'}), {state: 'thinking'});
    eq(hook('Notification', {notification_type: 'quota_auto_resume_stale'}), {state: 'waiting', detail: 'quota_auto_resume_stale'});
    eq(hook('Notification', {notification_type: 'quota_auto_resume_disabled'}), {state: 'attention', detail: 'quota_auto_resume_disabled'});
    eq(hook('Notification', {notification_type: 'auth_success'}), null);
    eq(hook('Notification', {}), null);
});

test('subagent and unknown events are ignored', () => {
    eq(hook('SubagentStop'), null, 'no agent id');
    eq(updateForHook(null), null);
    eq(updateForHook('x'), null);
});

test('parseRecord accepts records and rejects junk', () => {
    const good = {v: 1, id: 'abc-1', state: 'working', ts: 5, cwd: '/p', detail: 'Bash', pid: 9, pidStart: '77'};
    eq(parseRecord(JSON.stringify(good)), {...good, agents: []});
    eq(parseRecord(JSON.stringify({...good, agents: ['a1', 7, '../x', 'a2']})).agents, ['a1', 'a2']);
    eq(parseRecord(JSON.stringify({...good, cwd: undefined, pid: undefined})).pid, 0);
    for (const bad of ['', '{', 'null', '[]',
        JSON.stringify({...good, v: 2}),
        JSON.stringify({...good, id: '../x'}),
        JSON.stringify({...good, state: 'dancing'}),
        JSON.stringify({...good, ts: 'now'})])
        eq(parseRecord(bad), null, bad);
});

const rec = (state, ts, id = 'a', agents = []) => ({v: 1, id, state, ts, cwd: '', detail: '', pid: 0, pidStart: '', agents});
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

test('applyUpdate tracks subagents and keeps the state they leave alone', () => {
    const prev = rec('done', 5);
    eq(applyUpdate(prev, {state: 'thinking'}, 9), {state: 'thinking', ts: 9, detail: '', agents: []});
    let r = applyUpdate(prev, {agentStart: 'x'}, 9);
    eq(r, {state: 'done', ts: 5, detail: '', agents: ['x']});
    r = applyUpdate({...prev, agents: r.agents}, {agentStart: 'x'}, 9);
    eq(r.agents, ['x'], 'no duplicates');
    eq(applyUpdate({...prev, agents: ['x', 'y']}, {agentStop: 'x'}, 9).agents, ['y']);
    eq(applyUpdate({...prev, agents: ['x']}, {state: 'idle', resetAgents: true}, 9).agents, []);
    eq(applyUpdate(null, {agentStart: 'x'}, 9), {state: 'working', ts: 9, detail: '', agents: ['x']});
    const many = Array.from({length: MAX_AGENTS}, (_, i) => `a${i}`);
    eq(applyUpdate({...prev, agents: many}, {agentStart: 'new'}, 9).agents.length, MAX_AGENTS);
});

test('busy sessions with subagents show as delegating', () => {
    eq(displayState(rec('working', 0, 'a', ['x']), 1, STALE), 'delegating');
    eq(displayState(rec('thinking', 0, 'a', ['x']), 1, STALE), 'delegating');
    eq(displayState(rec('waiting', 0, 'a', ['x']), 1, STALE), 'waiting');
    eq(displayState(rec('working', 0, 'a', ['x']), STALE + 1, STALE), 'idle');
});

test('compacting goes stale; quota and sleeping do not', () => {
    eq(displayState(rec('compacting', 0), STALE, STALE), 'compacting');
    eq(displayState(rec('compacting', 0), STALE + 1, STALE), 'idle');
    eq(nextTimedChange([rec('compacting', 0)], 0, STALE), STALE + 1);
    eq(displayState(rec('quota', 0), 10 * STALE, STALE), 'quota');
    eq(displayState(rec('sleeping', 0), 10 * STALE, STALE), 'sleeping');
});

test('thinking and working go stale; waiting does not', () => {
    eq(displayState(rec('working', 0), STALE, STALE), 'working');
    eq(displayState(rec('working', 0), STALE + 1, STALE), 'idle');
    eq(displayState(rec('thinking', 0), STALE + 1, STALE), 'idle');
    eq(displayState(rec('waiting', 0), 10 * STALE, STALE), 'waiting');
});

test('the mascot shows the most important session', () => {
    eq(overallState([], 0, STALE), 'idle');
    eq(overallState([rec('sleeping', 0, 'a')], 0, STALE), 'sleeping');
    eq(overallState([rec('sleeping', 0, 'a'), rec('idle', 0, 'b')], 0, STALE), 'idle');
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
