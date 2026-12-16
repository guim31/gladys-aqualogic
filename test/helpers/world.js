// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, a simulated controller on the
// loopback interface, and the integration wired on top through
// registerHandlers, with short timings.
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { FakeController } from './fakeController.js';

// The integration logs its lifecycle; keep the test output readable.
process.env.LOG_LEVEL ??= 'silent';

export const TIMINGS = {
  confirmMs: 150,
  offlineAfterMs: 300,
  checkMessageMs: 200,
  testWaitMs: 500,
  stableMs: 100,
  setValueReplyMs: 4000,
};
export const LINK_TIMINGS = {
  connectTimeoutMs: 500,
  frameTimeoutMs: 250,
  keyTimeoutMs: 250,
  retryDelaysMs: [30, 60],
  stableMs: 100,
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Resolves once `condition()` holds; throws after `ms`. */
export async function until(condition, ms = 2000, what = 'condition') {
  const start = performance.now();
  while (!(await condition())) {
    if (performance.now() - start > ms) {
      throw new Error(`timed out waiting for ${what}`);
    }
    await sleep(5);
  }
}

export async function createWorld({
  controller,
  controllerOptions,
  config = {},
  devices = [],
  waitLeds = true,
  timings = {},
  now,
} = {}) {
  const pool = controller ?? (await new FakeController(controllerOptions).listen());
  const gladys = createFakeGladys({
    config: { host: '127.0.0.1', port: pool.port, language: 'en', ...config },
    devices,
  });
  const app = registerHandlers(gladys, {
    timings: { ...TIMINGS, ...timings },
    linkTimings: LINK_TIMINGS,
    now,
  });
  await gladys.connect();
  await app.ready;
  if (waitLeds && config.host !== '') {
    await until(() => app.hub.connected && app.hub.pool.leds !== null, 2000, 'the LEDs');
  }
  const world = {
    gladys,
    fake: gladys.fake,
    controller: pool,
    app,
    hub: app.hub,
    async stop() {
      await app.stop();
      await pool.close();
    },
  };
  return world;
}

export const featureId = (world, key) =>
  world.gladys.externalIds('controller', 'main').feature(key);
export const deviceId = (world) => world.gladys.externalIds('controller', 'main').device;

/** Add the discovered device in Gladys, as the user would. */
export async function createAll(world) {
  for (const device of world.fake.discoveredDevices) {
    await world.fake.deviceCreated(device);
  }
}
