// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Ricky Thomson
//
// The Claude Code settings that connect it to clawdpanel. Pure JavaScript,
// shared by the preferences window and the tests.

// The hook events clawdpanel listens to. `Interrupt` (Esc) needs Claude
// Code 2.1.335 or later; on older versions an interrupted session simply
// goes idle after the stale timeout.
export const HOOK_EVENTS = [
    'SessionStart',
    'UserPromptSubmit',
    'PreToolUse',
    'PostToolUse',
    'PostToolUseFailure',
    'PermissionRequest',
    'PermissionDenied',
    'Notification',
    'PreCompact',
    'PostCompact',
    'SubagentStart',
    'SubagentStop',
    'Stop',
    'StopFailure',
    'SessionEnd',
];
export const OPTIONAL_EVENTS = ['Interrupt'];

/** Quote a string for a POSIX shell. */
export function shellQuote(s) {
    return `'${s.replaceAll("'", "'\\''")}'`;
}

/**
 * The hook command line Claude Code should run.
 *
 * @param {string} gjsPath absolute path of gjs
 * @param {string} hookPath absolute path of hooks/clawdpanel-hook.js
 */
export function hookCommand(gjsPath, hookPath) {
    return `${shellQuote(gjsPath)} -m ${shellQuote(hookPath)}`;
}

/**
 * The "hooks" settings block for ~/.claude/settings.json.
 *
 * @param {string} command from hookCommand
 * @param {string[]} [events] the events to listen to
 * @returns {object} {hooks: {Event: [{hooks: [...]}]}}
 */
export function hookSettings(command, events = HOOK_EVENTS) {
    const hooks = {};
    for (const event of events)
        hooks[event] = [{hooks: [{type: 'command', command, timeout: 5}]}];
    return {hooks};
}
