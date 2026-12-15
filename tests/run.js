// SPDX-License-Identifier: GPL-2.0-or-later
// Run all tests:  gjs -m tests/run.js

import System from 'system';
import {run} from './harness.js';

import './sessionState.test.js';
import './animator.test.js';
import './hookConfig.test.js';
import './hook.test.js';

const failed = await run();
System.exit(failed ? 1 : 0);
