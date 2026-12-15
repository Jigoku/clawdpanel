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
// briefly, then thinks, since Claude carries on without the tool.
export const SESSION_STATES = ['idle', 'thinking', 'working', 'waiting', 'attention', 'denied', 'done'];

// What the mascot can show, most important first: the panel shows the
// highest of all sessions' display states.
export const DISPLAY_PRIORITY = ['waiting', 'attention', 'denied', 'working', 'thinking', 'celebrating', 'idle'];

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
]);

/**
 * Map a Claude Code hook payload to what the session is now doing.
 *
 * @param {object} payload the hook's JSON input
 * @returns {{state: string, detail?: string}|{ended: true}|null} the new
 *   state (with a short, non-sensitive detail), `{ended: true}` when the
 *   session is over, or null when the event changes nothing
 */
export function updateForHook(payload) {
    if (!payload || typeof payload !== 'object')
        return null;
    const str = v => (typeof v === 'string' ? v.slice(0, 80) : undefined);

    switch (payload.hook_event_name) {
    case 'SessionStart':
    case 'Interrupt':
        return {state: 'idle'};
    case 'UserPromptSubmit':
    case 'PostToolUse':
    case 'PostToolUseFailure':
        return {state: 'thinking'};
    case 'PermissionDenied':
        return {state: 'denied', detail: str(payload.tool_name)};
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
        return null;
    }
    case 'Stop':
        return {state: 'done'};
    case 'StopFailure':
        return {state: 'attention', detail: str(payload.error) ?? 'error'};
    case 'SessionEnd':
        return {ended: true};
    default:
        return null;
    }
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
    if (rec.state === 'denied')
        return age > staleMs ? 'idle' : 'thinking';
    if ((rec.state === 'thinking' || rec.state === 'working') && age > staleMs)
        return 'idle';
    return rec.state;
}

/**
 * The mascot's state for all sessions: the most important one, or
 * `sleeping` when no session is open (the last one has ended).
 *
 * @param {object[]} records parsed records
 * @param {number} now milliseconds since the epoch
 * @param {number} staleMs see displayState
 * @returns {string} one of DISPLAY_PRIORITY, or `sleeping`
 */
export function overallState(records, now, staleMs) {
    if (!records.length)
        return 'sleeping';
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
        else if (rec.state === 'thinking' || rec.state === 'working')
            consider(rec.ts + staleMs + 1);
        else if (rec.state === 'denied')
            [rec.ts + DENIED_MS, rec.ts + staleMs + 1].forEach(consider);
    }
    return next;
}
