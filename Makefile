# SPDX-License-Identifier: GPL-2.0-or-later
UUID    = clawdpanel@jigoku.github.io
ZIP     = dist/$(UUID).shell-extension.zip
EXTRA   = animator.js hookConfig.js indicator.js mascot.js sessionState.js sessionWatcher.js \
          assets hooks ../LICENSE

.PHONY: all test pack install sprites clean

all: test pack

test:
	gjs -m tests/run.js

sprites:
	python3 tools/genclaude.py
	python3 tools/readme-art.py

pack:
	mkdir -p dist
	glib-compile-schemas --strict --dry-run src/schemas
	gnome-extensions pack src --force --out-dir=dist $(addprefix --extra-source=,$(EXTRA))

install: pack
	gnome-extensions install --force $(ZIP)
	@echo "Installed. Log out and back in (Wayland), then: gnome-extensions enable $(UUID)"

clean:
	rm -rf dist src/schemas/gschemas.compiled
