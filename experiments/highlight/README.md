# Chapter 4 browser persistence experiment

This is an isolated, single-user test on loopback. Use a disposable database and a dedicated browser profile. Never point it at a Foliole desktop library. There is no login, TLS or live collaboration. Do not expose it to a network.

## Reproduce

Apply the patch from the evidence archive to a clean checkout of diegoami/foliole at 6bc04e10a3adb255147ef18780b1d60528fe9203. Use the repository's Node version, Python 3.11+, SQLite 3.35+, Chromium and Playwright Firefox on Linux. From the fork root run

```bash
npm ci
node_modules/.bin/playwright install firefox
mkdir -p .tmp/artifacts/highlight
VITE_SQLITE_EXPERIMENT=1 node_modules/.bin/vite build --config vite.demo.config.ts --outDir "$PWD/.tmp/artifacts/highlight/site"
node experiments/highlight/verify.cjs ../learning_lab/courses/rust/chapter-04
```

Set CHROMIUM if the executable is outside /usr/bin/chromium. The last argument can also be the extracted chapter-04 directory from the archive. Port 18764 must be available. The runner prints a new directory containing screenshots, database and HTTP logs.

## Manual run

```bash
python3 experiments/highlight/server.py ../learning_lab/courses/rust/chapter-04 .tmp/artifacts/highlight/manual.db
```

Visit http://127.0.0.1:18761/en/demo/ in Chromium. Select a sentence in section 4.1 and choose Highlight. Wait for the SQLite saved indicator. Close Chromium, stop the Python process and restart it with the same database. Open the URL in Firefox, find the colored text and choose Open. Reload before switching writers.

## Scope

Only the flagged build takes this path. The first client imports all three Markdown sections using Foliole's demo importer. The server stores one versioned JSON workspace in SQLite. The client keeps the current state in memory and sends serialized conditional PUTs. A stale revision gets HTTP 412. A failed save needs manual recovery. Closing before acknowledgement can lose edits.

The test checks the actual highlighted element, parent topic, exact text, one persistent child ID and opening that child. Firefox is denied chapter seeding. Both clients check that the normal workspace localStorage key is absent. This tests the initial browser handoff only. The demo reset flow, embedded image delivery, mobile layout, offline use and full scheduling are outside scope. The server sends no SVG files. See the fork's AGPL-3.0-only license and the chapter's included MIT license.
