// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Ricky Thomson
//
// Session states and records, shared by the hook helper and the extension.
// Pure JavaScript (no GNOME Shell imports), so it runs under plain gjs and
// in the tests.

export const RECORD_VERSION = 1;

// Where records live, under the user's runtime directory ($XDG_RUNTIME_DIR).
export const SESSIONS_SUBDIR = ['clawdpanel', 'sessions'];

// What a session can be doing, as stored in its record. `done` means its
// last turn finished; the mascot celebrates it briefly, then idles.
// `denied` means a tool call was just refused; the mascot shakes its head
// briefly, then thinks, since Claude carries on without the tool. `quota`
// means a turn hit a usage limit; Claude Code may resume it on its own.
// `sleeping` means Claude Code has waited at the prompt for a minute.
export const SESSION_STATES = [
    'idle', 'thinking', 'working', 'compacting', 'waiting', 'attention', 'denied', 'quota', 'sleeping', 'done',
];

// What the mascot can show, most important first: the panel shows the
// highest of all sessions' display states. `delegating` is a busy session
// with subagents running.
export const DISPLAY_PRIORITY = [
    'waiting', 'attention', 'denied', 'quota', 'compacting', 'delegating',
    'working', 'thinking', 'celebrating', 'idle', 'sleeping',
];

// States that go stale: Claude Code does not report every interruption.
const BUSY_STATES = new Set(['thinking', 'working', 'compacting']);

// At most this many subagent ids are kept in a record.
export const MAX_AGENTS = 32;

export const CELEBRATE_MS = 2400;
export const DENIED_MS = 2400;

// Claude Code session ids are UUIDs; accept nothing that could leave the
// sessions directory as a file name.
export const SESSION_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

const WAITING_NOTIFICATIONS = new Set([
    'permission_prompt',
    'elicitation_dialog',
    'elicitation_url_dialog',
    'agent_needs_input',
]);
const ATTENTION_NOTIFICATIONS = new Set([
    'auth_storage_failure',
    'quota_auto_resume_disabled', // gave up waiting for the usage limit
]);

/**
 * Map a Claude Code hook payload to what the session is now doing.
 *
 * @param {object} payload the hook's JSON input
 * @returns {object|null} `{state, detail?}`: the new state, with a short,
 *   non-sensitive detail; `{agentStart}` or `{agentStop}`: a subagent's id,
 *   the state unchanged; `{ended: true}` when the session is over; or null
 *   when the event changes nothing. `resetAgents` forgets all subagents.
 */
export function updateForHook(payload) {
    if (!payload || typeof payload !== 'object')
        return null;
    const str = v => (typeof v === 'string' ? v.slice(0, 80) : undefined);

    switch (payload.hook_event_name) {
    case 'SessionStart':
    case 'Interrupt':
        return {state: 'idle', resetAgents: true};
    case 'UserPromptSubmit':
    case 'PostToolUse':
    case 'PostToolUseFailure':
        return {state: 'thinking'};
    case 'PermissionDenied':
        return {state: 'denied', detail: str(payload.tool_name)};
    case 'PreCompact':
        return {state: 'compacting'};
    case 'PostCompact':
        // a /compact at the prompt leaves Claude idle; mid-turn, it carries on
        return {state: payload.trigger === 'manual' ? 'idle' : 'thinking'};
    case 'SubagentStart':
    case 'SubagentStop': {
        const agent = payload.agent_id;
        if (typeof agent !== 'string' || !SESSION_ID_RE.test(agent))
            return null;
        return payload.hook_event_name === 'SubagentStart' ? {agentStart: agent} : {agentStop: agent};
    }
    case 'PreToolUse':
        return {state: 'working', detail: str(payload.tool_name)};
    case 'PermissionRequest':
        return {state: 'waiting', detail: str(payload.tool_name)};
    case 'Notification': {
        const type = payload.notification_type;
        if (WAITING_NOTIFICATIONS.has(type))
            return {state: 'waiting', detail: type};
        if (ATTENTION_NOTIFICATIONS.has(type))
            return {state: 'attention', detail: type};
        if (type === 'idle_prompt')
            return {state: 'sleeping'};
        if (type === 'quota_auto_resume_fired')
            return {state: 'thinking'};
        if (type === 'quota_auto_resume_stale') // waits for Enter
            return {state: 'waiting', detail: type};
        return null;
    }
    case 'Stop':
        return {state: 'done'};
    case 'StopFailure':
        if (payload.error === 'rate_limit')
            return {state: 'quota'};
        return {state: 'attention', detail: str(payload.error) ?? 'error'};
    case 'SessionEnd':
        return {ended: true};
    default:
        return null;
    }
}

/**
 * The record fields after an update, given the previous record.
 *
 * @param {object|null} previous the parsed record, if there is one
 * @param {object} update from updateForHook (not `ended`)
 * @param {number} now milliseconds since the epoch
 * @returns {{state: string, ts: number, detail: string, agents: string[]}}
 */
export function applyUpdate(previous, update, now) {
    let agents = update.resetAgents ? [] : (previous?.agents ?? []);
    if (update.agentStart && !agents.includes(update.agentStart))
        agents = [...agents, update.agentStart].slice(-MAX_AGENTS);
    if (update.agentStop)
        agents = agents.filter(a => a !== update.agentStop);
    if (update.state)
        return {state: update.state, ts: now, detail: update.detail ?? '', agents};
    if (previous) // a subagent came or went: what the session does is unchanged
        return {state: previous.state, ts: previous.ts, detail: previous.detail, agents};
    return {state: 'working', ts: now, detail: '', agents};
}

/**
 * Validate a session record read from disk.
 *
 * @param {string} text the file's contents
 * @returns {object|null} the record, or null when it is not one
 */
export function parseRecord(text) {
    let rec;
    try {
        rec = JSON.parse(text);
    } catch {
        return null;
    }
    if (!rec || typeof rec !== 'object' || rec.v !== RECORD_VERSION)
        return null;
    if (typeof rec.id !== 'string' || !SESSION_ID_RE.test(rec.id))
        return null;
    if (!SESSION_STATES.includes(rec.state) || !Number.isFinite(rec.ts))
        return null;
    return {
        v: rec.v,
        id: rec.id,
        state: rec.state,
        ts: rec.ts,
        cwd: typeof rec.cwd === 'string' ? rec.cwd : '',
        detail: typeof rec.detail === 'string' ? rec.detail : '',
        pid: Number.isInteger(rec.pid) ? rec.pid : 0,
        pidStart: typeof rec.pidStart === 'string' ? rec.pidStart : '',
        agents: Array.isArray(rec.agents)
            ? rec.agents.filter(a => typeof a === 'string' && SESSION_ID_RE.test(a)).slice(-MAX_AGENTS)
            : [],
    };
}

/**
 * What the mascot should show for one session at a given time.
 *
 * @param {object} rec a parsed record
 * @param {number} now milliseconds since the epoch
 * @param {number} staleMs after this long without an event, a thinking or
 *   working session is assumed to have stopped (Claude Code does not report
 *   every interruption)
 * @returns {string} one of DISPLAY_PRIORITY
 */
export function displayState(rec, now, staleMs) {
    const age = now - rec.ts;
    if (rec.state === 'done')
        return age < CELEBRATE_MS ? 'celebrating' : 'idle';
    if (rec.state === 'denied' && age < DENIED_MS)
        return 'denied';
    const state = rec.state === 'denied' ? 'thinking' : rec.state;
    if (BUSY_STATES.has(state) && age > staleMs)
        return 'idle';
    if ((state === 'thinking' || state === 'working') && rec.agents?.length)
        return 'delegating';
    return state;
}

/**
 * The mascot's state for all sessions: the most important one, or `idle`
 * when no session is open.
 *
 * @param {object[]} records parsed records
 * @param {number} now milliseconds since the epoch
 * @param {number} staleMs see displayState
 * @returns {string} one of DISPLAY_PRIORITY
 */
export function overallState(records, now, staleMs) {
    if (!records.length)
        return 'idle';
    let best = DISPLAY_PRIORITY.length - 1;
    for (const rec of records)
        best = Math.min(best, DISPLAY_PRIORITY.indexOf(displayState(rec, now, staleMs)));
    return DISPLAY_PRIORITY[best];
}

/**
 * How long until some session's display state changes with time alone.
 *
 * @param {object[]} records parsed records
 * @param {number} now milliseconds since the epoch
 * @param {number} staleMs see displayState
 * @returns {number} milliseconds, or -1 when nothing will change
 */
export function nextTimedChange(records, now, staleMs) {
    let next = -1;
    const consider = at => {
        if (at > now && (next < 0 || at - now < next))
            next = at - now;
    };
    for (const rec of records) {
        if (rec.state === 'done')
            consider(rec.ts + CELEBRATE_MS);
        else if (BUSY_STATES.has(rec.state))
            consider(rec.ts + staleMs + 1);
        else if (rec.state === 'denied')
            [rec.ts + DENIED_MS, rec.ts + staleMs + 1].forEach(consider);
    }
    return next;
}
