// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Ricky Thomson
//
// Watches the folder the hook writes session records to, and reports the
// current set of sessions whenever it changes. The records are a handful
// of tiny files on a tmpfs ($XDG_RUNTIME_DIR), so reading them all on each
// change is cheaper than tracking them one by one.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import {SESSIONS_SUBDIR, parseRecord} from './sessionState.js';

const RESCAN_SECONDS = 30;          // to notice sessions that died silently
const ORPHAN_MS = 24 * 3600 * 1000; // records with no process to check

export function sessionsDir() {
    return GLib.build_filenamev([GLib.get_user_runtime_dir(), ...SESSIONS_SUBDIR]);
}

function readText(file) {
    try {
        const [, bytes] = file.load_contents(null);
        return new TextDecoder().decode(bytes);
    } catch {
        return null;
    }
}

// Is the Claude Code process that wrote the record still running? The
// start time guards against the pid having been reused.
function processAlive(rec) {
    const stat = readText(Gio.File.new_for_path(`/proc/${rec.pid}/stat`));
    if (!stat)
        return false;
    if (!rec.pidStart)
        return true;
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return fields[19] === rec.pidStart;
}

export class SessionWatcher {
    /**
     * @param {Function} onUpdate called with (records, error): the current
     *   session records, and an error message when the folder is unusable
     */
    constructor(onUpdate) {
        this._onUpdate = onUpdate;
        this._path = sessionsDir();
        this._monitor = null;
        this._scanId = 0;
        this._pollId = 0;
    }

    get path() {
        return this._path;
    }

    start() {
        if (GLib.mkdir_with_parents(this._path, 0o700) !== 0) {
            this._onUpdate([], `Cannot create ${this._path}`);
            return;
        }
        const dir = Gio.File.new_for_path(this._path);
        try {
            this._monitor = dir.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
            this._monitor.connect('changed', () => this._queueScan());
        } catch (e) {
            console.warn(`ClawdPanel: cannot watch ${this._path}: ${e.message}`);
        }
        this._pollId = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, RESCAN_SECONDS, () => {
            this._scan();
            return GLib.SOURCE_CONTINUE;
        });
        this._scan();
    }

    stop() {
        this._monitor?.cancel();
        this._monitor = null;
        if (this._scanId)
            GLib.source_remove(this._scanId);
        if (this._pollId)
            GLib.source_remove(this._pollId);
        this._scanId = this._pollId = 0;
        this._onUpdate = null;
    }

    // a hook's write shows up as several monitor events: read once after
    _queueScan() {
        if (this._scanId)
            return;
        this._scanId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
            this._scanId = 0;
            this._scan();
            return GLib.SOURCE_REMOVE;
        });
    }

    _scan() {
        if (!this._onUpdate)
            return;
        const dir = Gio.File.new_for_path(this._path);
        const records = [];
        const now = Date.now();
        try {
            const children = dir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
            let info;
            while ((info = children.next_file(null))) {
                const name = info.get_name();
                if (!name.endsWith('.json'))
                    continue; // e.g. a hook's temporary file, mid-write
                const file = dir.get_child(name);
                const rec = parseRecord(readText(file) ?? '');
                if (!rec)
                    continue;
                const gone = rec.pid ? !processAlive(rec) : now - rec.ts > ORPHAN_MS;
                if (gone || name !== `${rec.id}.json`) {
                    try {
                        file.delete(null);
                    } catch {}
                    continue;
                }
                records.push(rec);
            }
            children.close(null);
        } catch (e) {
            this._onUpdate([], `Cannot read ${this._path}: ${e.message}`);
            return;
        }
        this._onUpdate(records, null);
    }
}
