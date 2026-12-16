// -----------------------------------------------------------------------------
// The `pool` widget: content within the core's vocabulary and budget, the
// settings that hide each block, the buttons and their commands.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { KEYS, LEDS } from '../src/aqualogic/protocol.js';
import { WIDGET_KEY } from '../src/hub.js';
import { ACTIONS } from '../src/widgets.js';
import { createWorld, deviceId, featureId, until } from './helpers/world.js';

const get = async (world, settings = {}, language = 'fr') => {
  const ack = await world.fake.widgetGet(WIDGET_KEY, { settings, language });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  const { content } = ack.data;
  assert.deepEqual(validateWidgetContent(content), [], JSON.stringify(content));
  assert.ok(content.components.length <= 8);
  assert.ok(content.components.filter((c) => c.type === 'text').length <= 2);
  return content;
};

test('display, rows and buttons, in every language', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  await until(() => world.hub.pool.salt !== null && world.hub.pool.airTemperature !== null);
  for (const language of ['en', 'fr', 'de', 'es']) {
    const content = await get(world, {}, language);
    const [display, status, ...buttons] = content.components;
    assert.equal(display.type, 'text');
    assert.equal(status.type, 'status');
    assert.equal(status.items.length, 6);
    assert.deepEqual(
      buttons.map((button) => button.action.key),
      [ACTIONS.filter, ACTIONS.lights],
    );
  }
  const content = await get(world, {}, 'fr');
  const rows = Object.fromEntries(content.components[1].items.map((i) => [i.label, i.value]));
  assert.equal(rows.Eau, '27 °C');
  assert.equal(rows.Air, '24 °C');
  assert.equal(rows.Sel, '3 200 ppm'.replace(' ', ' '));
  assert.equal(rows.Mode, 'Piscine');
  assert.equal(rows['État'], 'OK');
  // The filter runs: check mark; the lights are off: their own icon.
  assert.equal(content.components[2].icon, 'check-circle');
  assert.equal(content.components[3].icon, 'sun');
});

test('every block can be hidden, and the budget holds with every button', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  const bare = await get(world, { show_display: false, rows: [], buttons: ['aux_1'] });
  assert.deepEqual(
    bare.components.map((c) => c.type),
    ['button'],
  );
  const full = await get(world, {
    buttons: ['filter', 'lights', 'aux_1', 'aux_2', 'aux_3', 'aux_4', 'aux_5', 'aux_6'],
  });
  assert.deepEqual(
    full.components.filter((c) => c.type === 'button').map((c) => c.action.key),
    [ACTIONS.filter, ACTIONS.lights, ACTIONS.aux_1, ACTIONS.aux_2],
  );
});

test('a button toggles its circuit and says so', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  const ack = await world.fake.widgetAction(WIDGET_KEY, ACTIONS.lights, {}, { settings: {} });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.equal(ack.data.message.fr, 'Éclairage : allumé.');
  assert.deepEqual(world.controller.keys, [KEYS.LIGHTS]);
  const off = await world.fake.widgetAction(WIDGET_KEY, ACTIONS.filter, {}, { settings: {} });
  assert.equal(off.data.message.en, 'Filter pump: off.');
  assert.equal(world.controller.leds & LEDS.FILTER, 0);
});

test('the name given in Gladys shows on the button', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  const device = structuredClone(world.fake.discoveredDevices[0]);
  device.features.find((f) => f.external_id === featureId(world, 'aux_1')).name = 'Waterfall';
  await world.fake.deviceCreated(device);
  assert.equal(world.gladys.devices[0].external_id, deviceId(world));
  const content = await get(world, { buttons: ['aux_1'] });
  assert.equal(content.components.at(-1).label, 'Waterfall');
});

test('bus down: a caption says why, the buttons answer in red', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  world.controller.silent = true;
  await until(() => !world.hub.connected);
  const content = await get(world, {}, 'en');
  assert.equal(content.components[0].variant, 'caption');
  assert.match(content.components[0].text, /no data from the pool controller/);
  const ack = await world.fake.widgetAction(WIDGET_KEY, ACTIONS.lights, {}, { settings: {} });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /pas connecté/);
});
