// -----------------------------------------------------------------------------
// Configuration normalization: blanks, pasted addresses, unknown values.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig } from '../src/config.js';

test('defaults when nothing is set', () => {
  assert.deepEqual(normalizeConfig(), {
    host: '',
    port: 8899,
    aux: ['aux_1', 'aux_2', 'aux_3', 'aux_4', 'aux_5', 'aux_6'],
    publishIntervalMs: 30_000,
    language: 'fr',
  });
});

test('an address pasted with its port wins over the port field', () => {
  const config = normalizeConfig({ host: ' tcp://192.0.2.5:4196/ ', port: 8899 });
  assert.equal(config.host, '192.0.2.5');
  assert.equal(config.port, 4196);
  assert.equal(normalizeConfig({ host: '192.0.2.5', port: '502' }).port, 502);
});

test('unknown values fall back to the defaults', () => {
  const config = normalizeConfig({
    port: 70000,
    aux: ['aux_9', 'aux_2'],
    publish_interval: 7,
    language: 'it',
  });
  assert.equal(config.port, 8899);
  assert.deepEqual(config.aux, ['aux_2']);
  assert.equal(config.publishIntervalMs, 30_000);
  assert.equal(config.language, 'fr');
});
