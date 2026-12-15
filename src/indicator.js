// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Ricky Thomson
//
// The panel button: the mascot, a session count badge, and a popup that
// lists the Claude Code sessions. Click it to open the popup.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {Animator} from './animator.js';
import {Mascot} from './mascot.js';
import {DISPLAY_PRIORITY, displayState, nextTimedChange, overallState} from './sessionState.js';

const STATE_TEXT = {
    idle: 'Idle',
    thinking: 'Thinking',
    working: 'Working',
    waiting: 'Waiting for you',
    attention: 'Needs attention',
    denied: 'Permission denied',
    celebrating: 'Finished',
    sleeping: 'Asleep',
    compacting: 'Compacting the conversation',
    delegating: 'Running subagents',
    quota: 'Usage limit reached, will resume',
};

const DETAIL_TEXT = {
    permission_prompt: 'permission needed',
    elicitation_dialog: 'question for you',
    elicitation_url_dialog: 'question for you',
    agent_needs_input: 'input needed',
    auth_storage_failure: 'sign-in problem',
    rate_limit: 'rate limited',
    authentication_failed: 'sign-in failed',
    billing_error: 'billing problem',
    server_error: 'server error',
    max_output_tokens: 'reply too long',
    quota_auto_resume_stale: 'press Enter to continue',
    quota_auto_resume_disabled: 'usage limit, not resuming',
};

function describe(state, rec) {
    const text = STATE_TEXT[state];
    if (state === 'delegating')
        return `${text} (${rec.agents.length})`;
    if (!rec.detail || state !== rec.state)
        return text;
    if (state === 'working')
        return `${text} (${rec.detail})`;
    if (state === 'waiting' && !(rec.detail in DETAIL_TEXT))
        return `${text} — permission for ${rec.detail}`; // a tool name
    if (state === 'denied')
        return `${text} — ${rec.detail}`; // a tool name
    return `${text} — ${DETAIL_TEXT[rec.detail] ?? rec.detail}`;
}

function ago(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    if (s < 45)
        return 'just now';
    const m = Math.round(s / 60);
    if (m < 60)
        return `${m} min ago`;
    const h = Math.round(m / 60);
    return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

export const ClawdIndicator = GObject.registerClass(
class ClawdIndicator extends PanelMenu.Button {
    /**
     * @param {object} extension the Extension, for its folder and preferences
     * @param {object} settings its Gio.Settings
     */
    _init(extension, settings) {
        super._init(0.5, 'clawdpanel', false);
        this._extension = extension;
        this._settings = settings;
        this._records = [];
        this._note = null;
        this._timerId = 0;

        const box = new St.BoxLayout({style_class: 'panel-status-indicators-box'});
        this._mascot = new Mascot(extension.dir.get_child('assets').get_child('mascot').get_path());
        this._badge = new St.Label({
            style_class: 'clawdpanel-badge',
            y_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        box.add_child(this._mascot);
        box.add_child(this._badge);
        this.add_child(box);

        this._animator = new Animator((state, frame) => this._mascot.setFrame(state, frame));
        this._mascot.connect('notify::mapped', () => this._animator.setPaused(!this._mascot.mapped));

        this._summary = new PopupMenu.PopupMenuItem('', {reactive: false, can_focus: false});
        this._summary.label.add_style_class_name('clawdpanel-summary');
        this.menu.addMenuItem(this._summary);
        this._sessionSection = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._sessionSection);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this.menu.addAction('Settings and Claude Code setup', () => extension.openPreferences());
        this.menu.connect('open-state-changed', (_menu, open) => {
            if (open)
                this._renderMenu();
        });

        const interface_ = St.Settings.get();
        interface_.connectObject('notify::enable-animations', () => this._applySettings(), this);
        settings.connectObject('changed', () => {
            this._applySettings();
            this._refresh();
        }, this);
        this._applySettings();
        this._refresh();
    }

    /**
     * Show a new set of sessions.
     *
     * @param {object[]} records the current session records
     * @param {string|null} note a problem or status to show in the popup
     */
    setSessions(records, note = null) {
        this._records = records;
        this._note = note;
        this._refresh();
    }

    _staleMs() {
        return this._settings.get_uint('stale-minutes') * 60 * 1000;
    }

    _applySettings() {
        this._animator.setEnabled(this._settings.get_boolean('animation-enabled') &&
            St.Settings.get().enable_animations);
        this._animator.setSpeed(this._settings.get_string('animation-speed'));
    }

    _refresh() {
        const now = Date.now(), staleMs = this._staleMs();
        const state = overallState(this._records, now, staleMs);
        this._animator.setState(state);

        const count = this._records.length;
        this._badge.text = String(count);
        this._badge.visible = count > 1 && this._settings.get_boolean('show-badge');

        let name = `clawdpanel: ${STATE_TEXT[state]}`;
        if (count)
            name += `, ${count} Claude Code session${count > 1 ? 's' : ''}`;
        this.accessible_name = name;

        if (this.menu.isOpen)
            this._renderMenu();

        // states that change with time alone: a celebration ending, a
        // session going stale
        if (this._timerId)
            GLib.source_remove(this._timerId);
        this._timerId = 0;
        const wait = nextTimedChange(this._records, now, staleMs);
        if (wait >= 0) {
            this._timerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, wait, () => {
                this._timerId = 0;
                this._refresh();
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _renderMenu() {
        const now = Date.now(), staleMs = this._staleMs();
        const sessions = this._records.map(rec => ({rec, state: displayState(rec, now, staleMs)}));
        sessions.sort((a, b) =>
            DISPLAY_PRIORITY.indexOf(a.state) - DISPLAY_PRIORITY.indexOf(b.state) ||
            b.rec.ts - a.rec.ts);

        const waiting = sessions.filter(s => s.state === 'waiting').length;
        if (this._note)
            this._summary.label.text = this._note;
        else if (!sessions.length)
            this._summary.label.text = 'No Claude Code sessions';
        else if (waiting)
            this._summary.label.text = `${waiting} of ${sessions.length} waiting for you`;
        else
            this._summary.label.text = `${sessions.length} Claude Code session${sessions.length > 1 ? 's' : ''}`;

        this._sessionSection.removeAll();
        for (const {rec, state} of sessions) {
            const item = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
            const column = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true});
            const project = GLib.path_get_basename(rec.cwd || '') || 'Unknown folder';
            column.add_child(new St.Label({text: project, style_class: 'clawdpanel-session-name'}));
            const detail = `${describe(state, rec)} · ${ago(now - rec.ts)}`;
            const label = new St.Label({text: detail, style_class: 'clawdpanel-session-state'});
            if (state === 'waiting' || state === 'attention')
                label.add_style_class_name('clawdpanel-session-alert');
            column.add_child(label);
            item.add_child(column);
            item.accessible_name = `${project}: ${detail}`;
            this._sessionSection.addMenuItem(item);
        }
    }

    destroy() {
        if (this._timerId)
            GLib.source_remove(this._timerId);
        this._timerId = 0;
        this._animator.destroy();
        super.destroy();
    }
});
