// SPDX-License-Identifier: GPL-2.0-or-later
// Runs the real hook helper, as Claude Code would, against a temporary
// runtime folder.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import {test, eq, ok} from './harness.js';
import {parseRecord} from '../src/sessionState.js';

const HOOK = GLib.build_filenamev([GLib.path_get_dirname(import.meta.url.replace('file://', '')),
    '..', 'src', 'hooks', 'clawdpanel-hook.js']);
const runtime = GLib.dir_make_tmp('clawdpanel-test-XXXXXX');
const dir = GLib.build_filenamev([runtime, 'clawdpanel', 'sessions']);

function runHook(input) {
    const launcher = new Gio.SubprocessLauncher({
        flags: Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE,
    });
    launcher.setenv('XDG_RUNTIME_DIR', runtime, true);
    const proc = launcher.spawnv(['gjs', '-m', HOOK]);
    const [, stdout] = proc.communicate_utf8(typeof input === 'string' ? input : JSON.stringify(input), null);
    return {stdout, status: proc.get_exit_status()};
}

function record(id) {
    try {
        const [, bytes] = Gio.File.new_for_path(`${dir}/${id}.json`).load_contents(null);
        return {text: new TextDecoder().decode(bytes), rec: parseRecord(new TextDecoder().decode(bytes))};
    } catch {
        return null;
    }
}

test('hook writes a private record, prints nothing, exits 0', () => {
    const r = runHook({hook_event_name: 'UserPromptSubmit', session_id: 'one', cwd: '/home/me/proj', prompt: 'TOP SECRET'});
    eq(r.stdout, '');
    eq(r.status, 0);
    const {text, rec} = record('one');
    eq(rec.state, 'thinking');
    eq(rec.cwd, '/home/me/proj');
    ok(!text.includes('TOP SECRET'), 'prompt must not be stored');
    const mode = Gio.File.new_for_path(`${dir}/one.json`).query_info('unix::mode', 0, null).get_attribute_uint32('unix::mode');
    eq(mode & 0o777, 0o600, 'file mode');
    const dmode = Gio.File.new_for_path(dir).query_info('unix::mode', 0, null).get_attribute_uint32('unix::mode');
    eq(dmode & 0o777, 0o700, 'folder mode');
});

test('two sessions keep separate records', () => {
    runHook({hook_event_name: 'PreToolUse', session_id: 'two', cwd: '/b', tool_name: 'Bash', tool_input: {command: 'ls -la'}});
    runHook({hook_event_name: 'PermissionRequest', session_id: 'one', cwd: '/home/me/proj', tool_name: 'Edit'});
    eq(record('one').rec.state, 'waiting');
    eq(record('two').rec.state, 'working');
    eq(record('two').rec.detail, 'Bash');
    ok(!record('two').text.includes('ls -la'), 'tool input must not be stored');
});

test('ignored events leave the record alone', () => {
    runHook({hook_event_name: 'Notification', session_id: 'two', notification_type: 'auth_success'});
    eq(record('two').rec.state, 'working');
});

test('subagents are tracked without changing the state', () => {
    const before = record('two').rec;
    runHook({hook_event_name: 'SubagentStart', session_id: 'two', agent_id: 'agent-a', agent_type: 'Explore'});
    runHook({hook_event_name: 'SubagentStart', session_id: 'two', agent_id: 'agent-b', agent_type: 'Plan'});
    let rec = record('two').rec;
    eq([rec.state, rec.ts, rec.agents], ['working', before.ts, ['agent-a', 'agent-b']]);
    runHook({hook_event_name: 'SubagentStop', session_id: 'two', agent_id: 'agent-a'});
    eq(record('two').rec.agents, ['agent-b']);
    runHook({hook_event_name: 'SubagentStop', session_id: 'two', agent_id: 'agent-b'});
    rec = record('two');
    eq(rec.rec.agents, []);
    ok(!rec.text.includes('agents'), 'no empty list written');
});

test('bad input is harmless', () => {
    for (const input of ['', 'not json', '[]', '{"hook_event_name":"Stop","session_id":"../../evil"}']) {
        const r = runHook(input);
        eq([r.stdout, r.status], ['', 0], input);
    }
    ok(!GLib.file_test(`${runtime}/evil.json`, GLib.FileTest.EXISTS), 'no path escape');
});

// Claude Code in VS Code gives the hook a socket, not a pipe, as stdin.
test('hook reads stdin from a socket', () => {
    const path = GLib.build_filenamev([runtime, 'stdin.sock']);
    const addr = Gio.UnixSocketAddress.new(path);
    const server = Gio.Socket.new(Gio.SocketFamily.UNIX, Gio.SocketType.STREAM, Gio.SocketProtocol.DEFAULT);
    server.bind(addr, true);
    server.listen();
    const client = Gio.Socket.new(Gio.SocketFamily.UNIX, Gio.SocketType.STREAM, Gio.SocketProtocol.DEFAULT);
    client.connect(addr, null);
    const peer = server.accept(null);
    peer.send(new TextEncoder().encode(JSON.stringify(
        {hook_event_name: 'UserPromptSubmit', session_id: 'sock', cwd: '/s'})), null);
    peer.shutdown(false, true);

    const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDOUT_PIPE});
    launcher.setenv('XDG_RUNTIME_DIR', runtime, true);
    // the launcher closes the fd it takes, so give it a copy
    const fds = new Gio.UnixFDList();
    fds.append(client.get_fd());
    launcher.take_stdin_fd(fds.steal_fds()[0]);
    const proc = launcher.spawnv(['gjs', '-m', HOOK]);
    proc.wait(null);
    launcher.close();
    for (const s of [peer, client, server])
        s.close();
    GLib.unlink(path);
    eq(record('sock')?.rec.state, 'thinking');
    runHook({hook_event_name: 'SessionEnd', session_id: 'sock', reason: 'other'});
});

test('SessionEnd removes the record', () => {
    runHook({hook_event_name: 'SessionEnd', session_id: 'two', reason: 'other'});
    eq(record('two'), null);
    runHook({hook_event_name: 'SessionEnd', session_id: 'one', reason: 'other'});
    eq(record('one'), null);
    GLib.rmdir(dir);
    GLib.rmdir(GLib.path_get_dirname(dir));
    GLib.rmdir(runtime);
});
