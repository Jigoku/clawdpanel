// SPDX-License-Identifier: GPL-2.0-or-later
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import {test, eq, ok} from './harness.js';
import {HOOK_EVENTS, hookCommand, hookSettings, shellQuote} from '../src/hookConfig.js';
import {updateForHook} from '../src/sessionState.js';

test('shellQuote survives quotes and spaces', () => {
    eq(shellQuote("it's here"), "'it'\\''s here'");
});

test('hookSettings has an entry per event, with no matcher', () => {
    const cmd = hookCommand('/usr/bin/gjs', '/x/hooks/clawdpanel-hook.js');
    const s = hookSettings(cmd);
    eq(Object.keys(s.hooks), HOOK_EVENTS);
    eq(s.hooks.Stop, [{hooks: [{type: 'command', command: cmd, timeout: 5}]}]);
});

test('every configured event is one the hook understands', () => {
    for (const event of HOOK_EVENTS)
        ok(updateForHook({hook_event_name: event, notification_type: 'permission_prompt', agent_id: 'agent-1'}), event);
});

test('docs/claude-hooks.json matches hookSettings', () => {
    const here = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
    const file = Gio.File.new_for_path(GLib.build_filenamev([here, '..', 'docs', 'claude-hooks.json']));
    const [, bytes] = file.load_contents(null);
    const cmd = 'gjs -m ~/.local/share/gnome-shell/extensions/clawdpanel@jigoku.github.io/hooks/clawdpanel-hook.js';
    eq(JSON.parse(new TextDecoder().decode(bytes)), hookSettings(cmd),
        'docs/claude-hooks.json is out of date with src/hookConfig.js');
});
