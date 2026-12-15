<p align="center">
  <img src="docs/hero.gif" width="216" height="108" alt="The clawdpanel crab typing at its laptop">
</p>

<h1 align="center">clawdpanel</h1>

<p align="center">
  <a href="https://github.com/Jigoku/clawdpanel/releases/latest"><img src="https://img.shields.io/github/v/release/Jigoku/clawdpanel" alt="Latest release"></a>
  <a href="https://www.gnome.org"><img src="https://img.shields.io/badge/GNOME_Shell-50-4A86CF?logo=gnome&logoColor=white" alt="GNOME Shell 50"></a>
  <a href="https://code.claude.com"><img src="https://img.shields.io/badge/Claude_Code-hooks-D97757?logo=claude&logoColor=white" alt="Claude Code hooks"></a>
  <a href="https://gjs.guide"><img src="https://img.shields.io/badge/GJS-JavaScript-F7DF1E?logo=javascript&logoColor=black" alt="GJS"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-GPL--2.0--or--later-blue" alt="Licence: GPL-2.0-or-later"></a>
  <a href="src/assets/LICENSE"><img src="https://img.shields.io/badge/art-CC0_1.0-lightgrey?logo=creativecommons&logoColor=white" alt="Art: CC0 1.0 (status icons)"></a>
</p>

A GNOME Shell extension that puts a small pixel-art crab in the top panel and
shows what your [Claude Code](https://code.claude.com) sessions are doing:

| | State | When | The crab |
|---|---|---|---|
| <img src="docs/idle.gif" width="72" height="36" alt=""> | idle | no session open, or none busy | stands, now and then takes a step |
| <img src="docs/thinking.gif" width="72" height="36" alt=""> | thinking | after your prompt, between tools | glances about, egg timer running |
| <img src="docs/working.gif" width="72" height="36" alt=""> | working | a tool is running | types at a laptop |
| <img src="docs/delegating.gif" width="72" height="36" alt=""> | delegating | subagents are running | glances at a tiny helper crab |
| <img src="docs/compacting.gif" width="72" height="36" alt=""> | compacting | the conversation is being compacted | squashed flat, a page squashed too |
| <img src="docs/waiting.gif" width="72" height="36" alt=""> | waiting | Claude Code needs your permission or input | waves, question mark |
| <img src="docs/attention.gif" width="72" height="36" alt=""> | attention | an API error or sign-in problem | shakes, exclamation mark |
| <img src="docs/denied.gif" width="72" height="36" alt=""> | denied | a tool call was refused | shakes its head, no-entry sign |
| <img src="docs/quota.gif" width="72" height="36" alt=""> | quota | a usage limit was hit; Claude Code will resume | taps a foot, clock ticking |
| <img src="docs/celebrating.gif" width="72" height="36" alt=""> | celebrating | a turn has just finished | hops, fireworks |
| <img src="docs/sleeping.gif" width="72" height="36" alt=""> | sleeping | Claude Code has waited at the prompt for a minute | lies low, breathing, zZz |

With several sessions, the crab shows the most urgent one (waiting first), a
badge counts them, and clicking the crab lists each session with its folder
and state.

Without Claude Code, or before you set up the hooks, it is simply an idle crab.

Requires GNOME Shell 50.

## Install

Download the latest release and install it:

```sh
wget https://github.com/Jigoku/clawdpanel/releases/latest/download/clawdpanel.shell-extension.zip
gnome-extensions install --force clawdpanel.shell-extension.zip
```

Log out and back in (on Wayland GNOME Shell cannot reload extensions), then
enable it, in the Extensions app or with:

```sh
gnome-extensions enable clawdpanel@jigoku.github.io
```

Then [connect Claude Code](#connect-claude-code), below. To update, run the
same two commands again and log out and back in.

From a clone of this repository, `make install` builds and installs the
current source instead.

## Connect Claude Code

Claude Code reports its activity through
[hooks](https://code.claude.com/docs/en/hooks): commands it runs at each step
of a session. You add them to its settings yourself; clawdpanel never edits
them. This works the same in the terminal and in the VS Code extension, which
reads the same settings.

### 1. Add the hooks

Copy the `"hooks"` block from
**[docs/claude-hooks.json](docs/claude-hooks.json)** into
`~/.claude/settings.json` (create the file if it does not exist). It runs
clawdpanel's hook from where `make install` puts it.

- **The file has other settings:** put `"hooks"` beside them, with a comma
  between them.
- **It already has a `"hooks"` key:** don't add a second one. Under each
  event, add clawdpanel's entry to the list already there, or add the event
  if it is missing.

Installed somewhere else? The extension's preferences (click the crab, then
**Settings and Claude Code setup**, then **Claude Code**) show the same block
with your installed paths, and a button to copy it.

### 2. Optional: Esc

Claude Code 2.1.335 and later also report pressing Esc, through an
`Interrupt` event: add an `"Interrupt"` entry like the others. Without it,
an interrupted session shows as idle after the stale timeout (10 minutes by
default).

### 3. Check it works

Start a **new** Claude Code session (running sessions keep the hooks they
started with) and send a prompt: the crab should start thinking. Or press
**Test** in the preferences, which sends a made-up session through the hook.
While a session is running, its state is in a file here:

```sh
cat $XDG_RUNTIME_DIR/clawdpanel/sessions/*.json
```

If nothing appears, run `/hooks` in Claude Code to see that the hooks were
loaded, and check that `gjs --version` works in a terminal.

To disconnect, delete clawdpanel's entries from `~/.claude/settings.json`.

## Privacy

Everything stays on your machine: no network, no daemon. The hook
(`hooks/clawdpanel-hook.js`, run by `gjs` for a few milliseconds per event)
writes one small file per session to
`$XDG_RUNTIME_DIR/clawdpanel/sessions/`, readable only by you, holding the
session's state, its working folder, the current tool's name or error type,
and the Claude Code process id (to notice a session that died). Prompts,
tool input and output are never stored. The files go when the session ends,
and with the runtime folder at logout.

## Development

```sh
make test       # unit tests and a run of the real hook, under plain gjs
make pack       # build the zip in dist/
make sprites    # regenerate src/assets/mascot/ and the README's docs/*.gif after changing tools/genclaude.py
```

`src/` is the extension as installed. `sessionState.js`, `animator.js` and
`hookConfig.js` have no GNOME Shell imports, so the tests can use them; the
hook shares `sessionState.js` with the extension.

The mascot is drawn by `tools/genclaude.py` (needs Pillow): a crab pose plus a
status icon per frame, two frames per state, at 36×18 and 72×36 (@2x). The
generated PNGs are committed, so the extension needs no Python.
`tools/readme-art.py` turns them into the animated GIFs in `docs/` shown
here.

To try changes without logging out, run a nested shell:

```sh
dbus-run-session gnome-shell --devkit --wayland
```

## Licence

The code, including the scripts in `tools/`, is GPL-2.0-or-later, see
[LICENSE](LICENSE).

The mascot art those scripts generate, `src/assets/mascot/*.png` and
`docs/*.gif`, is a fan rendition of Clawd, Anthropic's Claude Code mascot.
The character is Anthropic's and is not licensed here, in any pose. The
status icons drawn around the crab are dedicated to the public domain under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), see
[src/assets/LICENSE](src/assets/LICENSE).

clawdpanel is an unofficial community project, not affiliated with or
endorsed by Anthropic. Claude, Claude Code and Clawd are Anthropic's.
