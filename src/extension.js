// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Ricky Thomson
//
// clawdpanel: a pixel crab in the top panel that shows what your Claude
// Code sessions are doing.

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {ClawdIndicator} from './indicator.js';
import {SessionWatcher} from './sessionWatcher.js';

export default class ClawdPanelExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._indicator = new ClawdIndicator(this, this._settings);
        Main.panel.addToStatusArea(this.uuid, this._indicator);
        this._settings.connectObject('changed::integration-enabled', () => this._syncIntegration(), this);
        this._syncIntegration();
    }

    _syncIntegration() {
        const enabled = this._settings.get_boolean('integration-enabled');
        if (enabled && !this._watcher) {
            this._watcher = new SessionWatcher((records, error) =>
                this._indicator?.setSessions(records, error));
            this._watcher.start();
        } else if (!enabled) {
            this._watcher?.stop();
            this._watcher = null;
            this._indicator.setSessions([], 'Claude Code integration is off');
        }
    }

    disable() {
        this._settings.disconnectObject(this);
        this._watcher?.stop();
        this._watcher = null;
        this._indicator.destroy();
        this._indicator = null;
        this._settings = null;
    }
}
