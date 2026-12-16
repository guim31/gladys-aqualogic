// -----------------------------------------------------------------------------
// The integration end to end, against the SDK's fake Gladys and a simulated
// converter on the loopback interface: a real bus capture replayed, a live
// controller that answers key presses, outages, alerts. No hardware here.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEYS, LEDS } from '../src/aqualogic/protocol.js';
import { TRIGGERS } from '../src/hub.js';
import { FakeController, fixture } from './helpers/fakeController.js';
import { createAll, createWorld, deviceId, featureId, until } from './helpers/world.js';

const state = (world, key) => world.fake.lastState(featureId(world, key));

test('a real capture replayed: temperatures, salt and circuits published', async (t) => {
  const controller = await new FakeController({ messages: [] }).listen();
  controller.replay = await fixture('pool_on');
  controller.sendLeds = false; // only the capture's LED frames
  const world = await createWorld({ controller });
  t.after(() => world.stop());
  await createAll(world);
  await until(() => state(world, 'salt') !== undefined, 2000, 'the salt level');
  assert.equal(state(world, 'water_temperature'), -7);
  assert.equal(state(world, 'air_temperature'), -6);
  assert.equal(state(world, 'salt'), 3100);
  assert.equal(state(world, 'filter'), 1);
  assert.equal(state(world, 'lights'), 0);
  assert.equal(state(world, 'spa_mode'), 0);
  assert.equal(state(world, 'heater'), 0);
  assert.equal(state(world, 'check_system'), 0);
  assert.equal(state(world, 'status'), 'OK');
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
});

test('the device is published once, should_poll false, with the configured aux', async (t) => {
  const world = await createWorld({ config: { aux: ['aux_1', 'aux_3'] } });
  t.after(() => world.stop());
  const [device] = world.fake.discoveredDevices;
  assert.equal(world.fake.discoveredDevices.length, 1);
  assert.equal(device.external_id, deviceId(world));
  assert.equal(device.should_poll, false);
  const keys = device.features.map((f) => f.external_id.split(':').at(-1));
  assert.deepEqual(keys, [
    'water_temperature',
    'air_temperature',
    'salt',
    'filter',
    'lights',
    'aux_1',
    'aux_3',
    'heater',
    'spa_mode',
    'check_system',
    'status',
  ]);
});

test('every state is sent again when the device is added, and on the timer', async (t) => {
  const world = await createWorld({ timings: {}, config: { publish_interval: '10' } });
  t.after(() => world.stop());
  await until(() => world.hub.pool.salt !== null, 2000, 'the salt level');
  await world.hub.publishAll();
  const before = world.fake.states.length;
  await createAll(world);
  const after = world.fake.states.slice(before).map((s) => s.device_feature_external_id);
  for (const key of ['water_temperature', 'air_temperature', 'salt', 'filter', 'status']) {
    assert.ok(after.includes(featureId(world, key)), `${key} re-sent`);
  }
  assert.equal(state(world, 'water_temperature'), 27);
  assert.equal(state(world, 'salt'), 3200);
});

test('switching a circuit presses its key once, and the LED confirms it', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  await createAll(world);
  const device = world.fake.discoveredDevices[0];
  const lights = device.features.find((f) => f.external_id === featureId(world, 'lights'));
  const ack = await world.fake.setValue(device, lights, 1);
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.deepEqual(world.controller.keys, [KEYS.LIGHTS]);
  assert.equal(state(world, 'lights'), 1);
  // Already on: no key press (a key toggles).
  assert.equal((await world.fake.setValue(device, lights, 1)).success, true);
  assert.deepEqual(world.controller.keys, [KEYS.LIGHTS]);
  const aux = device.features.find((f) => f.external_id === featureId(world, 'aux_2'));
  assert.equal((await world.fake.setValue(device, aux, 1)).success, true);
  assert.ok(world.controller.leds & LEDS.AUX_2);
});

test('a read-only feature or a disabled aux is refused in red', async (t) => {
  const world = await createWorld({ config: { aux: ['aux_1'] } });
  t.after(() => world.stop());
  const device = world.fake.discoveredDevices[0];
  const heater = device.features.find((f) => f.external_id === featureId(world, 'heater'));
  const ack = await world.fake.setValue(device, heater, 1);
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /ne peut pas être pilotée/);
  const sceneAck = await world.fake.sceneAction('set_circuits', {
    circuits: ['aux_4'],
    state: 'on',
  });
  assert.equal(sceneAck.success, false);
  assert.match(sceneAck.error.fr, /^Aux 4 : /);
  assert.deepEqual(world.controller.keys, []);
});

test('no key is pressed while the LEDs are unknown', async (t) => {
  const controller = await new FakeController().listen();
  controller.sendLeds = false;
  const world = await createWorld({ controller, waitLeds: false });
  t.after(() => world.stop());
  await until(() => world.hub.connected, 2000, 'the bus');
  const ack = await world.fake.sceneAction('set_circuits', { circuits: ['filter'], state: 'off' });
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /not known yet/);
  assert.deepEqual(controller.keys, []);
});

test('a key the controller ignores: a few presses at most, then an error', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  world.controller.ignoreKeys = true;
  const ack = await world.fake.sceneAction('set_circuits', { circuits: ['lights'], state: 'on' });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /n'a pas confirmé/);
  assert.equal(world.controller.keys.length, 3);
});

test('a two-speed filter pump: off from high speed takes two presses', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  world.controller.twoSpeedFilter = true;
  const ack = await world.fake.sceneAction('set_circuits', { circuits: ['filter'], state: 'off' });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.deepEqual(ack.data.outputs, { changed: 1 });
  assert.deepEqual(world.controller.keys, [KEYS.FILTER, KEYS.FILTER]);
  assert.equal(world.controller.leds & LEDS.FILTER, 0);
  assert.equal(world.controller.flashing & LEDS.FILTER, 0);
});

test('several circuits at once from a scene, already-off ones left alone', async (t) => {
  const world = await createWorld({
    controllerOptions: { leds: LEDS.POOL | LEDS.LIGHTS | LEDS.AUX_1 },
  });
  t.after(() => world.stop());
  const ack = await world.fake.sceneAction('set_circuits', {
    circuits: ['lights', 'aux_1', 'aux_2'],
    state: 'off',
  });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.deepEqual(ack.data.outputs, { changed: 2 });
  assert.deepEqual(world.controller.keys, [KEYS.LIGHTS, KEYS.AUX_1]);
});

test('an outage: status in red, commands refused, offline then online triggers', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  world.controller.silent = true;
  await until(() => !world.hub.connected, 2000, 'the outage');
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.en, /no data from the pool controller/);
  const ack = await world.fake.sceneAction('set_circuits', { circuits: ['lights'], state: 'on' });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /pas connecté/);
  await until(
    () => world.fake.sceneEvents.some((e) => e.key === TRIGGERS.OFFLINE),
    2000,
    'the offline trigger',
  );
  assert.equal(world.fake.transports.at(-1).transport, 'unreachable');
  world.controller.silent = false;
  await until(
    () => world.fake.sceneEvents.some((e) => e.key === TRIGGERS.ONLINE),
    3000,
    'the online trigger',
  );
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
  assert.equal(world.fake.transports.at(-1).transport, 'local');
});

test('a converter that refuses the connection: status in red, retried', async (t) => {
  const controller = await new FakeController().listen();
  const port = controller.port;
  await controller.close();
  const world = await createWorld({
    controller: { port, close: async () => {} },
    waitLeds: false,
  });
  t.after(() => world.stop());
  await until(() => world.fake.connectionStatus?.message?.en?.includes('does not answer'), 2000);
  assert.equal(world.fake.connectionStatus.connected, false);
  const ack = await world.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /ne répond pas/);
});

test('a short drop of the converter fires no offline trigger', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  const connections = world.controller.connections;
  world.controller.cut();
  await until(() => world.controller.connections > connections && world.hub.connected, 2000);
  assert.deepEqual(world.fake.sceneEvents, []);
});

test('Check System: LED, status message and trigger with the message', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  await createAll(world);
  world.controller.messages = [['  Check System  ', '   Low Salt     ']];
  world.controller.leds |= LEDS.CHECK_SYSTEM;
  await until(
    () => world.fake.sceneEvents.some((e) => e.key === TRIGGERS.CHECK_SYSTEM),
    2000,
    'the alert',
  );
  const event = world.fake.sceneEvents.find((e) => e.key === TRIGGERS.CHECK_SYSTEM);
  assert.deepEqual(event.data, { device: deviceId(world), message: 'Low Salt' });
  await until(() => state(world, 'status') === 'Low Salt', 2000, 'the status');
  assert.equal(state(world, 'check_system'), 1);
  world.controller.leds &= ~LEDS.CHECK_SYSTEM;
  await until(() => state(world, 'status') === 'OK', 2000, 'the status back');
});

test('"Test the connection" reports what the bus says', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  await until(() => world.hub.pool.airTemperature !== null, 2000);
  const ack = await world.fake.action('test_connection', {});
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.match(ack.data.message.en, /^Connected to the pool controller through 127\.0\.0\.1:\d+\./);
  assert.match(ack.data.message.fr, /Eau : 27 °C/);
  assert.match(ack.data.message.en, /Circuits on: Filter pump/);
});

test('no address: no device, a status asking for it, actions refused', async (t) => {
  const world = await createWorld({ config: { host: '' }, waitLeds: false });
  t.after(() => world.stop());
  assert.deepEqual(world.fake.discoveredDevices, []);
  assert.match(world.fake.connectionStatus.message.fr, /Saisissez l'adresse/);
  const ack = await world.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.de, /Gib die Adresse/);
});

test('a new address in the configuration reconnects', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  const other = await new FakeController({ messages: [['Pool Temp  30°C', '']] }).listen();
  t.after(() => other.close());
  await world.fake.configUpdated({ host: '127.0.0.1', port: other.port, language: 'en' });
  await until(() => world.hub.pool.waterTemperature === 30, 2000, 'the new controller');
  assert.equal(other.connections, 1);
});

test('concurrent commands run one at a time: one press for three "on"', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  const acks = await Promise.all(
    [1, 2, 3].map(() =>
      world.fake.sceneAction('set_circuits', { circuits: ['lights'], state: 'on' }),
    ),
  );
  assert.ok(acks.every((ack) => ack.success));
  assert.deepEqual(world.controller.keys, [KEYS.LIGHTS]);
  // Opposite directions: on then off, two presses, ends off.
  await Promise.all([
    world.fake.sceneAction('set_circuits', { circuits: ['aux_1'], state: 'on' }),
    world.fake.sceneAction('set_circuits', { circuits: ['aux_1'], state: 'off' }),
  ]);
  assert.deepEqual(world.controller.keys.slice(1), [KEYS.AUX_1, KEYS.AUX_1]);
  assert.equal(world.controller.leds & LEDS.AUX_1, 0);
});

test('a change the controller delays ("Filter Off 35sec") is not pressed again', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  world.controller.ignoreKeys = true;
  world.controller.onKeyHook = () => {
    world.controller.messages = [['   Pool Only', 'Filter Off 35sec']];
  };
  const ack = await world.fake.sceneAction('set_circuits', { circuits: ['filter'], state: 'off' });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.deepEqual(world.controller.keys, [KEYS.FILTER]);
});

test('the bus lost right after the press: the message says the key went out', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  world.controller.ignoreKeys = true;
  world.controller.onKeyHook = () => {
    world.controller.silent = true;
  };
  const ack = await world.fake.sceneAction('set_circuits', { circuits: ['lights'], state: 'on' });
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /lost after the key press/);
  assert.deepEqual(world.controller.keys, [KEYS.LIGHTS]);
});

test('after a reconnection, no key until the LEDs are read again', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  world.controller.sendLeds = false;
  const connections = world.controller.connections;
  world.controller.cut();
  await until(() => world.controller.connections > connections && world.hub.connected, 2000);
  const ack = await world.fake.sceneAction('set_circuits', { circuits: ['lights'], state: 'on' });
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /not known yet/);
  assert.deepEqual(world.controller.keys, []);
});

test('a slow device command answers Gladys within 5 s and goes on in the background', async (t) => {
  const world = await createWorld({ timings: { setValueReplyMs: 100, confirmMs: 300 } });
  t.after(() => world.stop());
  world.controller.ledDelayMs = 200;
  const device = world.fake.discoveredDevices[0];
  const lights = device.features.find((f) => f.external_id === featureId(world, 'lights'));
  const start = performance.now();
  const ack = await world.fake.setValue(device, lights, 1);
  assert.equal(ack.success, true);
  assert.ok(performance.now() - start < 250);
  await until(() => state(world, 'lights') === 1, 2000, 'the LED');
  assert.deepEqual(world.controller.keys, [KEYS.LIGHTS]);
});

test('a reading not seen for 30 minutes is no longer published', async (t) => {
  const clock = { time: Date.UTC(2026, 6, 1, 12) };
  const world = await createWorld({ now: () => clock.time });
  t.after(() => world.stop());
  await until(() => world.hub.featureStates().water_temperature === 27);
  world.controller.messages = [];
  clock.time += 31 * 60_000;
  const states = world.hub.featureStates();
  assert.equal(states.water_temperature, undefined);
  assert.equal(states.salt, undefined);
  assert.equal(states.filter, 1);
});
