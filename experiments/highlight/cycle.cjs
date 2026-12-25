const assert = require('node:assert/strict');
const fs = require('node:fs');

const answer = 'memory';
const day = 86400000;
const button = (page, name) => page.getByRole('button', { name, exact: true });

function card(state, parent) {
  const matches = Object.values(state.nodesById).filter(
    (n) => n.parentNodeId === parent.id && n.anchorLink?.kind === 'cloze'
  );
  assert.equal(matches.length, 1);
  const item = matches[0];
  assert.equal(item.content, parent.content.replace(answer, '[...]'));
  assert.equal(item.reveal, answer);
  return item;
}

async function create(page, editor, select, dir, readState, parent) {
  await select(page, editor, answer, 'Cloze');
  await page.waitForTimeout(800);
  await page.keyboard.press('Escape');
  await page.screenshot({ path: dir + '/cloze.png' });
  assert.equal(card(readState(), parent).review.reps, 0);
}

function active(state, id) {
  return state.browserDailyFlow.rows.some(
    (row) =>
      row.node_id === id &&
      row.kind === 'review' &&
      row.active &&
      !row.handled &&
      row.cohort === 'queue'
  );
}

async function flow(page, editor, item, due) {
  await button(page, 'Enter Flow').click();
  await button(page, 'Exit Flow').waitFor();
  if (due) {
    await button(page, 'Show Answer').waitFor();
    assert.equal((await editor.innerText()).trim(), item.content);
    await button(page, 'Toggle left panel').click();
    await button(page, 'Toggle right sidebar').click();
  }
  await page.waitForTimeout(850);
}

async function grade(page, editor, item, dir, readState) {
  await flow(page, editor, item, true);
  assert.equal(readState().reviewSession.currentNodeId, item.id);
  assert.ok(active(readState(), item.id));
  await page.screenshot({ path: dir + '/question.png' });
  await button(page, 'Show Answer').click();
  await page.getByText(answer, { exact: true }).first().waitFor();
  await page.screenshot({ path: dir + '/answer.png' });
  await button(page, 'Good').click();
  await page.waitForTimeout(900);
  await page.screenshot({ path: dir + '/graded.png' });
  await button(page, 'Exit Flow').click();
  await page.waitForTimeout(500);
}

function events(state, id) {
  return Object.values(state.browserDailyFlow.reviewEvents)
    .filter((row) => row.nodeId === id)
    .map((row) => row.event);
}

async function verify({ visit, readState, dir, chromium, firefox }, parent) {
  const item = card(readState(), parent);
  const at = new Date(Date.parse(item.review.due) + 3600000).toISOString();
  console.log('Cloze', item.id, 'first due', item.review.due);
  await visit(chromium, 'grade', at, async (p, editor, loaded) => {
    assert.deepEqual(card(loaded, parent), item);
    await grade(p, editor, item, dir, readState);
  });
  const state = readState();
  const graded = card(state, parent);
  const log = events(state, item.id);
  assert.equal(log.length, 1);
  assert.equal(log[0].grade, 3);
  assert.equal(log[0].kind, 'review');
  assert.equal(graded.review.reps, 1);
  assert.equal(graded.review.lastReviewAt, at);
  const next = Date.parse(graded.review.due);
  assert.ok(next > Date.parse(at) + day);
  console.log('Good', at, 'next due', graded.review.due);
  const checks = [];
  for (const [engine, stage, time, due] of [
    [firefox, 'early', next - day, false],
    [chromium, 'due', next + 60000, true]
  ]) {
    await visit(engine, stage, time, async (p, editor, loaded) => {
      assert.deepEqual(card(loaded, parent).review, graded.review);
      assert.deepEqual(events(loaded, item.id), log);
      await flow(p, editor, item, due);
      const current = readState();
      assert.equal(active(current, item.id), due);
      assert.equal(current.reviewSession.currentNodeId === item.id, due);
      assert.deepEqual(events(current, item.id), log);
      await p.screenshot({ path: dir + '/' + stage + '.png' });
      checks.push({
        engine: engine.name(),
        time: new Date(time),
        due,
        active: active(current, item.id)
      });
      console.log(stage, checks.at(-1));
      if (!due) {
        await button(p, 'Exit Flow').click();
        await p.waitForTimeout(500);
      }
    });
  }
  assert.deepEqual(events(readState(), item.id), log);
  fs.writeFileSync(
    dir + '/cycle.json',
    JSON.stringify(
      {
        id: item.id,
        question: item.content,
        answer,
        initial: item.review,
        graded: graded.review,
        log,
        checks
      },
      null,
      2
    )
  );
}
module.exports = { create, verify };
