// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Ricky Thomson
//
// clawdpanel's preferences: animation options, and the Claude Code hook
// setup with a check that the mascot is listening.

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {HOOK_EVENTS, OPTIONAL_EVENTS, hookCommand, hookSettings} from './hookConfig.js';
import {SESSIONS_SUBDIR} from './sessionState.js';

const SPEEDS = ['slow', 'normal', 'fast'];
const TEST_SESSION = 'clawdpanel-test';

export default class ClawdPanelPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.add(this._generalPage(settings));
        window.add(this._claudePage(settings, window));
    }

    _generalPage(settings) {
        const page = new Adw.PreferencesPage({title: 'General', icon_name: 'preferences-system-symbolic'});

        const mascot = new Adw.PreferencesGroup({title: 'Mascot'});
        page.add(mascot);
        const animate = new Adw.SwitchRow({
            title: 'Animate',
            subtitle: 'Off, or with GNOME’s animations off, the mascot holds still',
        });
        settings.bind('animation-enabled', animate, 'active', Gio.SettingsBindFlags.DEFAULT);
        mascot.add(animate);

        const speed = new Adw.ComboRow({
            title: 'Animation speed',
            model: Gtk.StringList.new(['Slow', 'Normal', 'Fast']),
        });
        const syncSpeed = () => {
            speed.selected = Math.max(0, SPEEDS.indexOf(settings.get_string('animation-speed')));
        };
        syncSpeed();
        settings.connect('changed::animation-speed', syncSpeed);
        speed.connect('notify::selected', () =>
            settings.set_string('animation-speed', SPEEDS[speed.selected] ?? 'normal'));
        mascot.add(speed);

        const badge = new Adw.SwitchRow({
            title: 'Session count badge',
            subtitle: 'Show how many sessions there are when there is more than one',
        });
        settings.bind('show-badge', badge, 'active', Gio.SettingsBindFlags.DEFAULT);
        mascot.add(badge);

        const sessions = new Adw.PreferencesGroup({title: 'Sessions'});
        page.add(sessions);
        const stale = new Adw.SpinRow({
            title: 'Stale after (minutes)',
            subtitle: 'A session thinking or working with no news this long is shown as idle',
            adjustment: new Gtk.Adjustment({lower: 1, upper: 240, step_increment: 1, page_increment: 10}),
        });
        settings.bind('stale-minutes', stale, 'value', Gio.SettingsBindFlags.DEFAULT);
        sessions.add(stale);
        return page;
    }

    _claudePage(settings, window) {
        const page = new Adw.PreferencesPage({title: 'Claude Code', icon_name: 'utilities-terminal-symbolic'});
        const hookPath = GLib.build_filenamev([this.path, 'hooks', 'clawdpanel-hook.js']);
        const gjs = GLib.find_program_in_path('gjs');

        // on/off
        const integration = new Adw.PreferencesGroup({title: 'Integration'});
        page.add(integration);
        const enabled = new Adw.SwitchRow({
            title: 'Follow Claude Code sessions',
            subtitle: 'Off, the mascot just idles',
        });
        settings.bind('integration-enabled', enabled, 'active', Gio.SettingsBindFlags.DEFAULT);
        integration.add(enabled);

        // setup
        const setup = new Adw.PreferencesGroup({
            title: 'Set up',
            description:
                'Claude Code tells clawdpanel what it is doing through hooks, which you add to ' +
                'its settings yourself; clawdpanel never changes them.\n\n' +
                '1. Open ~/.claude/settings.json (create it if it does not exist).\n' +
                '2. If it has no "hooks" key, add the "hooks" block below to it. If it already ' +
                'has one, add each event’s entry below to the list under that event, next to ' +
                'your own hooks, rather than replacing the block.\n' +
                '3. Start a new Claude Code session; /hooks in Claude Code lists what it loaded.\n\n' +
                'Only the session’s state, folder, tool name and Claude Code’s process id are ' +
                `kept, in ${GLib.build_filenamev([GLib.get_user_runtime_dir(), ...SESSIONS_SUBDIR])}; ` +
                'never prompts, files or command output.',
        });
        page.add(setup);

        if (!gjs) {
            setup.add(new Adw.ActionRow({
                title: 'gjs was not found',
                subtitle: 'The hook needs the gjs command, which comes with GNOME Shell.',
            }));
            return page;
        }

        const snippet = JSON.stringify(hookSettings(hookCommand(gjs, hookPath)), null, 2);
        const view = new Gtk.TextView({
            editable: false,
            monospace: true,
            wrap_mode: Gtk.WrapMode.NONE,
            top_margin: 8, bottom_margin: 8, left_margin: 8, right_margin: 8,
        });
        view.buffer.text = snippet;
        const scroller = new Gtk.ScrolledWindow({
            child: view,
            min_content_height: 220,
            hscrollbar_policy: Gtk.PolicyType.AUTOMATIC,
        });
        scroller.add_css_class('card');
        setup.add(scroller);

        const copy = new Adw.ActionRow({
            title: 'Copy the hooks block',
            subtitle: `Claude Code 2.1.335 and later can also report Esc: add an “${OPTIONAL_EVENTS[0]}” entry like the others`,
        });
        const copyButton = new Gtk.Button({label: 'Copy', valign: Gtk.Align.CENTER});
        copyButton.connect('clicked', () => {
            Gdk.Display.get_default().get_clipboard().set(snippet);
            window.add_toast(new Adw.Toast({title: 'Hooks block copied'}));
        });
        copy.add_suffix(copyButton);
        setup.add(copy);

        // check
        const check = new Adw.PreferencesGroup({
            title: 'Check',
            description: 'Runs the hook with made-up events: the mascot should wave, celebrate, then idle.',
        });
        page.add(check);
        const test = new Adw.ActionRow({title: 'Send a test session'});
        const testButton = new Gtk.Button({label: 'Test', valign: Gtk.Align.CENTER});
        testButton.connect('clicked', () => this._runTest(gjs, hookPath, window, testButton));
        test.add_suffix(testButton);
        check.add(test);

        // removal
        const remove = new Adw.PreferencesGroup({
            title: 'Remove',
            description:
                `To disconnect, delete the entries that run ${hookPath} from the "hooks" ` +
                'block in ~/.claude/settings.json, leaving your other hooks alone. Uninstalling ' +
                'clawdpanel without doing so leaves Claude Code running a missing script, which ' +
                'it reports as a hook error but otherwise ignores.',
        });
        page.add(remove);
        remove.add(new Adw.ActionRow({
            title: `Listens to: ${HOOK_EVENTS.join(', ')}`,
            subtitle_selectable: true,
        }));
        return page;
    }

    async _runTest(gjs, hookPath, window, button) {
        button.sensitive = false;
        const send = payload => new Promise((resolve, reject) => {
            const proc = Gio.Subprocess.new([gjs, '-m', hookPath],
                Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
            proc.communicate_utf8_async(JSON.stringify({
                session_id: TEST_SESSION,
                cwd: GLib.get_home_dir(),
                ...payload,
            }), null, (p, res) => {
                try {
                    const [, , stderr] = p.communicate_utf8_finish(res);
                    if (p.get_successful())
                        resolve();
                    else
                        reject(new Error(stderr || 'the hook failed'));
                } catch (e) {
                    reject(e);
                }
            });
        });
        const pause = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            resolve();
            return GLib.SOURCE_REMOVE;
        }));
        try {
            await send({hook_event_name: 'Notification', notification_type: 'permission_prompt'});
            window.add_toast(new Adw.Toast({title: 'Test session sent: look at the panel'}));
            await pause(4000);
            await send({hook_event_name: 'Stop'});
            await pause(4000);
            await send({hook_event_name: 'SessionEnd', reason: 'other'});
        } catch (e) {
            window.add_toast(new Adw.Toast({title: `The hook failed: ${e.message}`, timeout: 0}));
        } finally {
            button.sensitive = true;
        }
    }
}
