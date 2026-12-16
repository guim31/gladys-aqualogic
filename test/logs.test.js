// -----------------------------------------------------------------------------
// Quiet logs: a normal stream from the controller writes nothing at info
// level, an outage writes one line when it starts and one when it ends.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, until } from './helpers/world.js';

function captureLogs(t) {
  const lines = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
    t.mock.method(console, method, (...args) => lines.push(args.map(String).join(' ')));
  }
  t.mock.method(process.stdout, 'write', (chunk) => {
    lines.push(String(chunk));
    return true;
  });
  t.mock.method(process.stderr, 'write', (chunk) => {
    lines.push(String(chunk));
    return true;
  });
  return { lines };
}

test('a normal stream writes nothing at info level; an outage one line each way', async (t) => {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = 'info';
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  const world = await createWorld();
  t.after(() => world.stop());
  const { lines } = captureLogs(t);
  await new Promise((resolve) => setTimeout(resolve, 300));
  await world.hub.publishAll();
  assert.deepEqual(lines, []);

  world.controller.silent = true;
  await until(() => !world.hub.connected);
  // Several failed reconnections: still one warning.
  await new Promise((resolve) => setTimeout(resolve, 600));
  world.controller.silent = false;
  await until(() => world.hub.connected, 3000);
  // The outage counts as over once the link stayed up (stableMs).
  await new Promise((resolve) => setTimeout(resolve, 300));
  const all = lines.join('\n');
  assert.equal(lines.filter((line) => /WARN/i.test(line)).length, 1, all);
  assert.equal(lines.filter((line) => /back through/.test(line)).length, 1, all);
});
