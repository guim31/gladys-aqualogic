// -----------------------------------------------------------------------------
// The bus protocol against real captures (test/fixtures/aqualogic): the values
// the `aqualogic` Python library reads from the same files (its own tests and
// a run of its parser), byte for byte the key frames it writes, and the
// framing edge cases (escapes, bad checksums, split chunks).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FRAME_TYPES,
  FrameParser,
  KEYS,
  LEDS,
  encodeFrame,
  encodeKeyFrame,
  parseDisplay,
  parseLeds,
  readDisplay,
} from '../src/aqualogic/protocol.js';
import { fixture } from './helpers/fakeController.js';

/** Replays a capture like the hub does: the values, the last LEDs, the frame counts. */
async function read(name, chunkSize = 37) {
  const data = await fixture(name);
  const parser = new FrameParser();
  const values = {};
  const ledHistory = [];
  const displays = [];
  const types = new Map();
  for (let i = 0; i < data.length; i += chunkSize) {
    for (const frame of parser.push(data.subarray(i, i + chunkSize))) {
      types.set(frame.type, (types.get(frame.type) ?? 0) + 1);
      if (frame.type === FRAME_TYPES.LEDS) {
        const leds = parseLeds(frame.data);
        if (ledHistory.at(-1) !== leds.on) ledHistory.push(leds.on);
      } else if (frame.type === FRAME_TYPES.DISPLAY) {
        const lines = parseDisplay(frame.data);
        displays.push(lines);
        Object.assign(values, readDisplay(lines));
      }
    }
  }
  return { values, ledHistory, displays, types, badFrames: parser.badFrames };
}

const has = (word, led) => (word & led) !== 0;

test('idle.bin: the values the Python library reads (pool 0 °C, air 1 °C, pool + filter)', async () => {
  const { values, ledHistory, badFrames, types } = await read('idle');
  assert.equal(badFrames, 0);
  assert.equal(types.get(FRAME_TYPES.KEEP_ALIVE), 271);
  assert.deepEqual(values, { waterTemperature: 0, body: 'pool', airTemperature: 1 });
  const leds = ledHistory.at(-1);
  assert.ok(has(leds, LEDS.POOL) && has(leds, LEDS.FILTER));
  assert.ok(!has(leds, LEDS.SPA) && !has(leds, LEDS.LIGHTS) && !has(leds, LEDS.CHECK_SYSTEM));
});

test('pool_on.bin: salt 3.1 g/L read as 3100 ppm, spa → pool, filter off then on', async () => {
  const { values, ledHistory } = await read('pool_on', 61);
  assert.deepEqual(values, {
    salt: 3100,
    airTemperature: -6,
    waterTemperature: -7,
    body: 'pool',
  });
  assert.ok(has(ledHistory[0], LEDS.SPA) && has(ledHistory[0], LEDS.FILTER));
  assert.ok(has(ledHistory[1], LEDS.POOL) && !has(ledHistory[1], LEDS.FILTER));
  assert.ok(has(ledHistory[2], LEDS.POOL) && has(ledHistory[2], LEDS.FILTER));
});

test('spa_on.bin: the spa temperature is the water temperature, spa LED on', async () => {
  const { values, ledHistory } = await read('spa_on');
  assert.equal(values.waterTemperature, -7);
  assert.equal(values.body, 'spa');
  assert.equal(values.airTemperature, -6);
  assert.ok(has(ledHistory.at(-1), LEDS.SPA) && !has(ledHistory.at(-1), LEDS.POOL));
});

test('lights and aux captures: the LED follows the key', async () => {
  assert.ok(has((await read('lights_on')).ledHistory.at(-1), LEDS.LIGHTS));
  const aux1 = (await read('aux1_on_off')).ledHistory;
  assert.deepEqual(
    aux1.map((word) => has(word, LEDS.AUX_1)),
    [false, true, false],
  );
  const aux2 = (await read('aux2_on_off')).ledHistory;
  assert.deepEqual(
    aux2.map((word) => has(word, LEDS.AUX_2)),
    [false, true, false],
  );
  const lights = (await read('lights_on_off')).ledHistory;
  assert.deepEqual(
    lights.map((word) => has(word, LEDS.LIGHTS)),
    [false, false, true, false],
  );
});

test('the display text: the two lines, the degree sign, the menus read nothing', async () => {
  const { displays, values } = await read('settings_menu');
  assert.deepEqual(displays[0], ['    Default     ', '      Menu      ']);
  assert.ok(displays.some(([top, bottom]) => top === 'Pool Temp  -7°C ' && bottom.trim() === ''));
  // Heater and chlorinator settings ("Pool Heater1 Off", "0%   Off") are not readings.
  assert.deepEqual(values, { waterTemperature: -7, body: 'pool', airTemperature: -5 });
});

test('readDisplay: °F converted to °C, ppm kept, Check System message', () => {
  assert.deepEqual(readDisplay(['Pool Temp  80°F ', '']), {
    waterTemperature: 26.7,
    body: 'pool',
  });
  assert.deepEqual(readDisplay(['Air Temp   32°F ', '']), { airTemperature: 0 });
  assert.deepEqual(readDisplay(['   Salt Level   ', '   3200 PPM     ']), { salt: 3200 });
  assert.deepEqual(readDisplay(['  Check System  ', '   Low Salt     ']), {
    checkSystem: 'Low Salt',
  });
  assert.deepEqual(readDisplay(['     Monday     ', '      3:40P     ']), {});
});

test('key frames are byte for byte those of the Python library', () => {
  assert.equal(encodeKeyFrame(KEYS.AUX_1).toString('hex'), '100200020002000200181003');
  assert.equal(encodeKeyFrame(KEYS.FILTER).toString('hex'), '100200028000800001141003');
  // A DLE (0x10) in the data is followed by a NUL on the wire.
  assert.equal(encodeKeyFrame(KEYS.AUX_4).toString('hex'), '1002000200100000100000341003');
});

test('framing: escapes, bad checksums and garbage between frames', () => {
  const parser = new FrameParser();
  const good = encodeFrame(FRAME_TYPES.LEDS, [0x10, 0, 0, 0, 0, 0, 0, 0]);
  const bad = Buffer.from(good);
  bad[bad.length - 3] ^= 0xff; // checksum byte
  const frames = parser.push(Buffer.concat([Buffer.from([0x55, 0x10, 0x99]), bad, good]));
  assert.equal(frames.length, 1);
  assert.equal(parseLeds(frames[0].data).on, 0x10);
  assert.equal(parser.badFrames, 1);
  // Byte by byte gives the same result.
  const slow = new FrameParser();
  const out = [];
  for (const byte of good) out.push(...slow.push([byte]));
  assert.equal(out.length, 1);
});
