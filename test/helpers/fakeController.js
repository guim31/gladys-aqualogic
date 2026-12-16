// -----------------------------------------------------------------------------
// A simulated AquaLogic controller behind a simulated RS-485 converter: a TCP
// server on the loopback interface that either replays a real bus capture
// (test/fixtures/aqualogic, from the `aqualogic` library) or plays a live
// controller — keep-alives, LED frames, rotating display messages — and
// toggles a circuit when it receives its key press, like the real one.
// -----------------------------------------------------------------------------

import net from 'node:net';
import { readFile } from 'node:fs/promises';
import { FRAME_TYPES, FrameParser, KEYS, LEDS, encodeFrame } from '../../src/aqualogic/protocol.js';

export const fixture = (name) =>
  readFile(new URL(`../fixtures/aqualogic/${name}.bin`, import.meta.url));

const LED_OF_KEY = {
  [KEYS.FILTER]: LEDS.FILTER,
  [KEYS.LIGHTS]: LEDS.LIGHTS,
  [KEYS.AUX_1]: LEDS.AUX_1,
  [KEYS.AUX_2]: LEDS.AUX_2,
  [KEYS.AUX_3]: LEDS.AUX_3,
  [KEYS.AUX_4]: LEDS.AUX_4,
  [KEYS.AUX_5]: LEDS.AUX_5,
  [KEYS.AUX_6]: LEDS.AUX_6,
};

/** A DISPLAY frame body: two 16-character lines, NUL terminated (° is 0xdf). */
export function displayFrame(top, bottom = '') {
  const encode = (text) =>
    [...text.padEnd(16).slice(0, 16)].map((char) => (char === '°' ? 0xdf : char.charCodeAt(0)));
  return encodeFrame(FRAME_TYPES.DISPLAY, [...encode(top), ...encode(bottom), 0]);
}

export function ledsFrame(on, flashing = 0) {
  const data = Buffer.alloc(8);
  data.writeUInt32LE(on >>> 0, 0);
  data.writeUInt32LE(flashing >>> 0, 4);
  return encodeFrame(FRAME_TYPES.LEDS, data);
}

export class FakeController {
  /**
   * @param {object} [options]
   * @param {number} [options.leds] initial LED word
   * @param {Array<[string, string]>} [options.messages] display loop
   * @param {number} [options.tickMs] keep-alive period
   */
  constructor({
    leds = LEDS.POOL | LEDS.FILTER,
    messages = [
      ['Pool Temp  27°C', ''],
      ['Air Temp   24°C', ''],
      ['   Salt Level', '   3200 PPM'],
    ],
    tickMs = 10,
  } = {}) {
    this.leds = leds;
    this.flashing = 0;
    this.messages = messages;
    this.tickMs = tickMs;
    this.keys = []; // key words received
    this.ignoreKeys = false; // a controller that hears nothing
    this.sendLeds = true;
    this.silent = false;
    this.twoSpeedFilter = false; // off → high → low (flashing) → off
    this.replay = null;
    this.ledDelayMs = 0; // the LED follows a key this late
    this.onKeyHook = null; // called with each key received
    this.sockets = new Set();
    this.connections = 0;
    this.server = net.createServer((socket) => this.accept(socket));
  }

  async listen() {
    await new Promise((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.port = this.server.address().port;
    return this;
  }

  accept(socket) {
    this.connections += 1;
    this.sockets.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => this.sockets.delete(socket));
    const parser = new FrameParser();
    socket.on('data', (chunk) => {
      for (const frame of parser.push(chunk)) {
        if (frame.type === FRAME_TYPES.LOCAL_WIRED_KEY) {
          this.onKey(frame.data.readUInt16LE(0));
        }
      }
    });
    if (this.replay) {
      // A real capture, in small chunks as a converter relays it.
      const data = this.replay;
      for (let i = 0; i < data.length; i += 61) {
        socket.write(data.subarray(i, i + 61));
      }
    }
    let message = 0;
    let tick = 0;
    const timer = setInterval(() => {
      if (this.silent || socket.destroyed) {
        return;
      }
      tick += 1;
      socket.write(encodeFrame(FRAME_TYPES.KEEP_ALIVE));
      if (this.sendLeds && tick % 2 === 0) {
        socket.write(ledsFrame(this.leds, this.flashing));
      }
      if (this.messages.length > 0 && tick % 5 === 0) {
        const [top, bottom] = this.messages[message % this.messages.length];
        message += 1;
        socket.write(displayFrame(top, bottom));
      }
    }, this.tickMs);
    socket.on('close', () => clearInterval(timer));
  }

  onKey(key) {
    this.keys.push(key);
    this.onKeyHook?.(key);
    if (this.ignoreKeys) {
      return;
    }
    if (this.ledDelayMs > 0) {
      setTimeout(() => this.applyKey(key), this.ledDelayMs);
      return;
    }
    this.applyKey(key);
  }

  applyKey(key) {
    const led = LED_OF_KEY[key];
    if (!led) {
      return;
    }
    if (led === LEDS.FILTER && this.twoSpeedFilter) {
      const flashing = (this.flashing & LEDS.FILTER) !== 0;
      const on = (this.leds & LEDS.FILTER) !== 0;
      if (!on && !flashing) {
        this.leds |= LEDS.FILTER;
      } else if (on) {
        this.leds &= ~LEDS.FILTER;
        this.flashing |= LEDS.FILTER;
      } else {
        this.flashing &= ~LEDS.FILTER;
      }
      return;
    }
    this.leds ^= led;
  }

  /** Drop every connection (converter rebooting). */
  cut() {
    for (const socket of this.sockets) {
      socket.destroy();
    }
  }

  async close() {
    this.cut();
    await new Promise((resolve) => this.server.close(resolve));
  }
}
