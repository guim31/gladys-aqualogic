// -----------------------------------------------------------------------------
// The AquaLogic / ProLogic RS-485 bus protocol, as documented by Hayward's
// AQ-CO-SERIAL manual and implemented by the `aqualogic` Python library of
// Sean Wilson (MIT), which the Home Assistant integration uses.
//
// Framing: DLE STX <type (2 bytes)> <data> <checksum (2 bytes, big endian)>
// DLE ETX. The checksum is the sum of DLE, STX, type and data bytes. A data or
// checksum byte equal to DLE is followed by a NUL on the wire, which the
// receiver drops.
//
// The controller talks to its display panels: it sends keep-alives, the LED
// states and the text of the two-line display; the panels send key presses.
// The integration listens like a panel and presses keys like a wired panel.
// -----------------------------------------------------------------------------

export const DLE = 0x10;
export const STX = 0x02;
export const ETX = 0x03;

export const FRAME_TYPES = Object.freeze({
  KEEP_ALIVE: 0x0101,
  LEDS: 0x0102,
  DISPLAY: 0x0103,
  LONG_DISPLAY: 0x040a,
  LOCAL_WIRED_KEY: 0x0002,
  REMOTE_WIRED_KEY: 0x0003,
  WIRELESS_KEY: 0x0083,
  PUMP_SPEED_REQUEST: 0x0c01,
  PUMP_STATUS: 0x000c,
});

// LED bits of the LEDS frame (little endian, 4 bytes on, 4 bytes flashing).
export const LEDS = Object.freeze({
  HEATER_1: 1 << 0,
  VALVE_3: 1 << 1,
  CHECK_SYSTEM: 1 << 2,
  POOL: 1 << 3,
  SPA: 1 << 4,
  FILTER: 1 << 5,
  LIGHTS: 1 << 6,
  AUX_1: 1 << 7,
  AUX_2: 1 << 8,
  SERVICE: 1 << 9,
  AUX_3: 1 << 10,
  AUX_4: 1 << 11,
  AUX_5: 1 << 12,
  AUX_6: 1 << 13,
  VALVE_4: 1 << 14,
  SPILLOVER: 1 << 15,
  SYSTEM_OFF: 1 << 16,
  SUPER_CHLORINATE: 1 << 25,
});

// Keys of a wired panel (the same 16-bit word twice in the key frame).
export const KEYS = Object.freeze({
  RIGHT: 0x0001,
  MENU: 0x0002,
  LEFT: 0x0004,
  SERVICE: 0x0008,
  MINUS: 0x0010,
  PLUS: 0x0020,
  POOL_SPA: 0x0040,
  FILTER: 0x0080,
  LIGHTS: 0x0100,
  AUX_1: 0x0200,
  AUX_2: 0x0400,
  AUX_3: 0x0800,
  AUX_4: 0x1000,
  AUX_5: 0x2000,
  AUX_6: 0x4000,
});

// Longest frame body the manual allows (type + data + checksum), with margin:
// past it, the stream lost its framing and the parser starts over.
const MAX_BODY = 128;

/**
 * Incremental frame parser: feed it the bytes as they come from the socket,
 * it returns the complete frames with a valid checksum. Bad checksums and
 * broken escapes are counted, never thrown.
 */
export class FrameParser {
  constructor() {
    this.reset();
    this.badFrames = 0;
  }

  reset() {
    this.state = 'idle';
    this.body = [];
  }

  /**
   * @param {Uint8Array} chunk
   * @returns {Array<{ type: number, data: Buffer }>}
   */
  push(chunk) {
    const frames = [];
    for (const byte of chunk) {
      switch (this.state) {
        case 'idle':
          if (byte === DLE) {
            this.state = 'start';
          }
          break;
        case 'start':
          if (byte === STX) {
            this.state = 'body';
            this.body = [];
          } else {
            this.state = byte === DLE ? 'start' : 'idle';
          }
          break;
        case 'body':
          if (byte === DLE) {
            this.state = 'escape';
          } else {
            this.append(byte);
          }
          break;
        case 'escape':
          if (byte === ETX) {
            const frame = this.finish();
            if (frame) {
              frames.push(frame);
            }
            this.reset();
          } else if (byte === 0x00) {
            this.state = 'body';
            this.append(DLE);
          } else if (byte === STX) {
            // A new frame started before this one ended: drop this one.
            this.badFrames += 1;
            this.state = 'body';
            this.body = [];
          } else {
            this.badFrames += 1;
            this.reset();
          }
          break;
        default:
          this.reset();
      }
    }
    return frames;
  }

  append(byte) {
    this.body.push(byte);
    if (this.body.length > MAX_BODY) {
      this.badFrames += 1;
      this.reset();
    }
  }

  finish() {
    const body = this.body;
    if (body.length < 4) {
      this.badFrames += 1;
      return null;
    }
    const expected = (body[body.length - 2] << 8) | body[body.length - 1];
    let sum = DLE + STX;
    for (let i = 0; i < body.length - 2; i += 1) {
      sum += body[i];
    }
    if ((sum & 0xffff) !== expected) {
      this.badFrames += 1;
      return null;
    }
    return {
      type: (body[0] << 8) | body[1],
      data: Buffer.from(body.slice(2, body.length - 2)),
    };
  }
}

function pushEscaped(out, bytes) {
  for (const byte of bytes) {
    out.push(byte);
    if (byte === DLE) {
      out.push(0x00);
    }
  }
}

/**
 * A complete frame, escaped, ready for the wire.
 * @param {number} type frame type (2 bytes)
 * @param {Iterable<number>} data
 */
export function encodeFrame(type, data = []) {
  const raw = [(type >> 8) & 0xff, type & 0xff, ...data];
  let sum = DLE + STX;
  for (const byte of raw) {
    sum += byte;
  }
  const out = [DLE, STX];
  pushEscaped(out, raw);
  pushEscaped(out, [(sum >> 8) & 0xff, sum & 0xff]);
  out.push(DLE, ETX);
  return Buffer.from(out);
}

/** The frame of a wired-panel key press. */
export function encodeKeyFrame(key) {
  const low = key & 0xff;
  const high = (key >> 8) & 0xff;
  return encodeFrame(FRAME_TYPES.LOCAL_WIRED_KEY, [low, high, low, high]);
}

/**
 * The LED word of a LEDS frame: a flashing LED counts as on (the filter LED
 * flashes when a two-speed pump runs at low speed).
 * @returns {{ on: number, flashing: number } | null}
 */
export function parseLeds(data) {
  if (data.length < 8) {
    return null;
  }
  const flashing = data.readUInt32LE(4);
  return { on: (data.readUInt32LE(0) | flashing) >>> 0, flashing };
}

// Characters of the Hitachi-like display that are not ASCII.
const LCD_CHARACTERS = { 0xdf: '°' };

function lcdText(bytes) {
  let text = '';
  for (const byte of bytes) {
    if (byte >= 0x20 && byte <= 0x7f) {
      text += String.fromCharCode(byte);
    } else if (LCD_CHARACTERS[byte]) {
      text += LCD_CHARACTERS[byte];
    }
  }
  return text;
}

/**
 * The two lines of a DISPLAY frame (NUL terminated, the two halves of the
 * data being the two lines).
 * @returns {[string, string]}
 */
export function parseDisplay(data) {
  const end = data.length > 0 && data[data.length - 1] === 0 ? data.length - 1 : data.length;
  const half = Math.floor(end / 2);
  return [lcdText(data.subarray(0, half)), lcdText(data.subarray(half, end))];
}

const fahrenheitToCelsius = (value) => Math.round(((value - 32) * 50) / 9) / 10;

/**
 * The values a display message carries, normalized: temperatures in °C, salt
 * in ppm. The controller cycles through these messages on its default menu.
 * @param {[string, string]} lines
 * @returns {object} some of { waterTemperature, body, airTemperature, salt, checkSystem }
 */
export function readDisplay(lines) {
  const text = lines.join(' ').replace(/\s+/g, ' ').trim();
  let match = text.match(/^(Pool|Spa|Air) Temp (-?\d+)°([CF])$/);
  if (match) {
    const value = Number(match[2]);
    const celsius = match[3] === 'C' ? value : fahrenheitToCelsius(value);
    return match[1] === 'Air'
      ? { airTemperature: celsius }
      : { waterTemperature: celsius, body: match[1].toLowerCase() };
  }
  match = text.match(/^Salt Level (\d+(?:\.\d+)?) (g\/L|PPM)$/i);
  if (match) {
    const value = Number(match[1]);
    return { salt: Math.round(match[2].toUpperCase() === 'PPM' ? value : value * 1000) };
  }
  match = text.match(/^Check System (.+)$/);
  if (match) {
    return { checkSystem: match[1] };
  }
  return {};
}
