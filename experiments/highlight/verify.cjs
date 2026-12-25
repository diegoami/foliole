const { chromium, firefox } = require('playwright');
const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const dir = fs.mkdtempSync('.tmp/artifacts/highlight/run-');
const file = dir + '/workspace.db';
const phrase = 'All programs have to manage the way they use a computer’s memory while running.';
const port = '18764';
const url = 'http://127.0.0.1:' + port;
console.log(dir);
function inspect() {
  const query =
    'import sqlite3,sys; print(sqlite3.connect(sys.argv[1]).execute("select body from workspace").fetchone()[0].decode())';
  const state = JSON.parse(execFileSync('python3', ['-c', query, file])).state;
  const nodes = Object.values(state.nodesById);
  const parent = nodes.find((n) => n.title === '4.1-what-is-ownership');
  assert.equal(nodes.filter((n) => /^4\.[123]-/.test(n.title)).length, 3);
  const children = nodes.filter(
    (n) =>
      n.parentNodeId === parent.id && n.anchorLink?.kind === 'highlight' && n.content === phrase
  );
  return children;
}
async function highlight(p, editor) {
  const coords = await editor.evaluate((e, text) => {
    const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const node = w.currentNode,
        i = node.data.indexOf(text);
      if (i < 0) continue;
      const range = new Range();
      range.setStart(node, i);
      range.setEnd(node, i + text.length);
      return Array.from(range.getClientRects(), (r) => [r.x + 1, r.y + r.height / 2, r.right - 1]);
    }
  }, phrase);
  await p.mouse.move(coords[0][0], coords[0][1]);
  await p.mouse.down();
  await p.mouse.move(coords.at(-1)[2], coords.at(-1)[1], { steps: 12 });
  await p.mouse.up();
  assert.equal(await p.evaluate(() => getSelection().toString()), phrase);
  await p.getByRole('button', { name: 'Highlight', exact: true }).click();
}
async function run(engine) {
  const writer = engine === chromium;
  const server = spawn(
    'python3',
    ['experiments/highlight/server.py', process.argv[2], file, '--port', port],
    { stdio: ['ignore', 'pipe', fs.openSync(dir + '/' + engine.name() + '.log', 'w')] }
  );
  let browser;
  try {
    await Promise.race([
      once(server.stdout, 'data'),
      once(server, 'exit').then(() => {
        throw Error('Server failed to start, check log');
      })
    ]);
    browser = await engine.launch(
      writer ? { executablePath: process.env.CHROMIUM || '/usr/bin/chromium' } : {}
    );
    const p = await browser.newPage({ viewport: { width: 1440, height: 940 } });
    p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => console.log(e.message.slice(0, 150)));
    if (!writer) await p.route('**/chapter', (route) => route.abort());
    await p.goto(url + '/en/demo/', { waitUntil: 'domcontentloaded' });
    const editor = p.locator('.cm-content:visible').first();
    await editor.getByText(phrase, { exact: false }).first().waitFor();
    await p.waitForTimeout(900);
    assert.equal(await p.evaluate(() => localStorage.getItem('foliole-workspace-v1')), null);
    if (writer) {
      assert.equal(inspect().length, 0);
      await p.screenshot({ path: dir + '/before.png' });
      await highlight(p, editor);
    }
    const mark = editor.getByText(phrase, { exact: true }).first();
    await mark.waitFor();
    await p.waitForTimeout(700);
    assert.ok(await mark.evaluate((e) => e.classList.contains('cm-md-highlight')));
    console.log(
      engine.name(),
      await p.locator('output').allInnerTexts(),
      await mark.evaluate((e) => e.className)
    );
    await p.screenshot({ path: dir + '/' + engine.name() + '.png' });
    assert.equal(inspect().length, 1);
    if (!writer) {
      const response = await fetch(url + '/workspace');
      const stale = await fetch(url + '/workspace', {
        method: 'PUT',
        body: await response.text(),
        headers: { Origin: url, 'Content-Type': 'application/json', 'If-Match': '"0"' }
      });
      assert.equal(stale.status, 412);
      console.log('Stale save rejected', stale.status);
      await mark.click();
      await p.getByRole('button', { name: 'Open', exact: true }).click();
      await p.waitForFunction(
        (t) => document.querySelector('.cm-content')?.innerText.trim() === t,
        phrase
      );
      await p.screenshot({ path: dir + '/excerpt.png' });
    }
  } finally {
    await browser?.close();
    if (server.exitCode === null && server.signalCode === null) {
      const stopped = once(server, 'exit');
      server.kill();
      await stopped;
    }
  }
}
(async () => {
  await run(chromium);
  const [a] = inspect();
  console.log('Persisted', a.id, a.content);
  await run(firefox);
  assert.equal(inspect()[0].id, a.id);
  console.log('PASS', a.id);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
