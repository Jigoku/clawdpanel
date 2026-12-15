// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Ricky Thomson
//
// clawdpanel's Claude Code hook. Claude Code runs it for each configured
// hook event, as:
//
//     gjs -m /path/to/clawdpanel@jigoku.github.io/hooks/clawdpanel-hook.js
//
// It reads the event's JSON from stdin and writes the session's current
// state to $XDG_RUNTIME_DIR/clawdpanel/sessions/<session id>.json, which
// the extension watches. It keeps only the state, the working directory,
// a tool name or error type, and the Claude Code process id: never prompts,
// tool input or output.
//
// It prints nothing (Claude Code would add stdout to the conversation for
// some events), always exits 0 and returns at once: a problem here must
// never get in Claude Code's way.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';

import {
    RECORD_VERSION, SESSION_ID_RE, SESSIONS_SUBDIR, applyUpdate, parseRecord, updateForHook,
} from '../sessionState.js';

function readFile(path) {
    try {
        const [, bytes] = Gio.File.new_for_path(path).load_contents(null);
        return new TextDecoder().decode(bytes);
    } catch {
        return null;
    }
}

// Read all of stdin from fd 0. Not by opening /dev/stdin: Claude Code in VS
// Code passes a socket, and a socket cannot be opened through /proc (ENXIO).
function readStdin() {
    try {
        const stream = new GioUnix.InputStream({fd: 0, closeFd: false});
        const chunks = [];
        let length = 0;
        for (;;) {
            const bytes = stream.read_bytes(65536, null);
            if (bytes.get_size() === 0)
                break;
            const chunk = bytes.toArray();
            chunks.push(chunk);
            length += chunk.length;
            if (length > 16 * 1024 * 1024)
                return null;
        }
        const all = new Uint8Array(length);
        let at = 0;
        for (const chunk of chunks) {
            all.set(chunk, at);
            at += chunk.length;
        }
        return new TextDecoder().decode(all);
    } catch {
        return null;
    }
}

// The process id and start time of the Claude Code process that ran us, so
// the extension can tell when a session has gone without a SessionEnd (a
// crash or a kill). Claude Code may run hooks through a shell, so walk up.
function claudeProcess() {
    let pid = 'self';
    for (let depth = 0; depth < 6; depth++) {
        const stat = readFile(`/proc/${pid}/stat`);
        if (!stat)
            return null;
        // pid (comm) state ppid ... starttime is field 22; comm may hold spaces
        const close = stat.lastIndexOf(')');
        const comm = stat.slice(stat.indexOf('(') + 1, close);
        const fields = stat.slice(close + 2).split(' ');
        if (depth > 0 && (comm === 'claude' || comm === 'node'))
            return {pid: Number(pid), start: fields[19]};
        pid = fields[1];
        if (pid === '0' || pid === '1')
            return null;
    }
    return null;
}

function main() {
    const input = readStdin();
    if (!input)
        return;
    let payload;
    try {
        payload = JSON.parse(input);
    } catch {
        return;
    }
    const update = updateForHook(payload);
    const id = payload?.session_id;
    if (!update || typeof id !== 'string' || !SESSION_ID_RE.test(id))
        return;

    const dir = GLib.build_filenamev([GLib.get_user_runtime_dir(), ...SESSIONS_SUBDIR]);
    const path = GLib.build_filenamev([dir, `${id}.json`]);
    if (update.ended) {
        try {
            Gio.File.new_for_path(path).delete(null);
        } catch {}
        return;
    }
    if (GLib.mkdir_with_parents(dir, 0o700) !== 0)
        return;

    const previous = parseRecord(readFile(path) ?? '');
    const proc = previous?.pid ? {pid: previous.pid, start: previous.pidStart} : claudeProcess();
    const {state, ts, detail, agents} = applyUpdate(previous, update, Date.now());
    const record = {
        v: RECORD_VERSION,
        id,
        state,
        ts,
        cwd: typeof payload.cwd === 'string' ? payload.cwd : (previous?.cwd ?? ''),
    };
    if (detail)
        record.detail = detail;
    if (agents.length)
        record.agents = agents;
    if (proc) {
        record.pid = proc.pid;
        record.pidStart = proc.start;
    }
    // written to a temporary file and renamed into place, so the extension
    // never reads half a record
    GLib.file_set_contents_full(path, JSON.stringify(record),
        GLib.FileSetContentsFlags.CONSISTENT, 0o600);
}

try {
    main();
} catch {
    // never disturb Claude Code
}
