// -----------------------------------------------------------------------------
// The TCP link to the RS-485 converter (Elfin EW11, USR-W610, USR-TCP232…)
// wired on the controller's display bus.
//
// - Reconnects by itself, with a growing delay, after a refused connection, a
//   dropped one, or a bus that went silent (a converter that accepts the TCP
//   connection but relays nothing: wrong wiring, wrong serial settings).
// - Key presses are queued and written right after a keep-alive frame of the
//   controller: it listens to the panels just after it, which avoids
//   colliding with its own frames on the half-duplex bus.
// -----------------------------------------------------------------------------

import { EventEmitter } from 'node:events';
import net from 'node:net';
import { FRAME_TYPES, FrameParser } from './protocol.js';

export const LINK_STATES = Object.freeze({
  CONNECTING: 'connecting',
  CONNECTED: 'connected',
  DOWN: 'down',
});

// Why the link is down.
export const LINK_ERRORS = Object.freeze({
  UNREACHABLE: 'unreachable', // TCP connection refused, timed out, host unknown
  SILENT: 'silent', // TCP connected, but no valid frame from the bus
  CLOSED: 'closed', // the converter closed the connection
});

export const LINK_TIMINGS = {
  connectTimeoutMs: 10_000,
  // The controller sends keep-alives several times a second: this long
  // without a valid frame means the bus is not reaching us.
  frameTimeoutMs: 15_000,
  // A queued key press is given up when no keep-alive comes this long.
  keyTimeoutMs: 5_000,
  retryDelaysMs: [2_000, 5_000, 10_000, 30_000, 60_000],
  // The retry delay starts over only after the link stayed up this long.
  stableMs: 60_000,
};

export class KeyNotSent extends Error {}

export class BusConnection extends EventEmitter {
  /**
   * @param {object} options
   * @param {string} options.host
   * @param {number} options.port
   * @param {object} [options.timings] LINK_TIMINGS overrides
   * @param {(options: object) => import('node:net').Socket} [options.createSocket]
   */
  constructor({ host, port, timings, createSocket }) {
    super();
    this.host = host;
    this.port = port;
    this.timings = { ...LINK_TIMINGS, ...timings };
    this.createSocket = createSocket ?? ((options) => net.createConnection(options));
    this.state = LINK_STATES.CONNECTING;
    this.error = null;
    this.socket = null;
    this.parser = new FrameParser();
    this.queue = [];
    this.attempt = 0;
    this.retryTimer = null;
    this.watchdog = null;
    this.stopped = true;
  }

  start() {
    if (!this.stopped) {
      return;
    }
    this.stopped = false;
    this.open();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    clearTimeout(this.watchdog);
    clearTimeout(this.stableTimer);
    this.rejectQueue(new KeyNotSent('connection stopped'));
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.on('error', () => {});
      this.socket.destroy();
      this.socket = null;
    }
  }

  open() {
    if (this.stopped) {
      return;
    }
    this.parser.reset();
    const socket = this.createSocket({ host: this.host, port: this.port });
    this.socket = socket;
    socket.setNoDelay?.(true);
    socket.setTimeout?.(this.timings.connectTimeoutMs);
    socket.once('connect', () => {
      socket.setTimeout?.(0);
      // Connected to the converter; the link is up once the bus speaks.
      this.armWatchdog();
    });
    socket.on('timeout', () =>
      socket.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })),
    );
    socket.on('data', (chunk) => this.onData(chunk));
    socket.on('error', (err) => {
      this.lastSocketError = err;
    });
    socket.on('close', () => {
      if (this.socket !== socket) {
        return;
      }
      const connected = socket.connectedOnce;
      const err = this.lastSocketError;
      this.lastSocketError = null;
      this.socket = null;
      clearTimeout(this.watchdog);
      const kind = this.silent
        ? LINK_ERRORS.SILENT
        : connected || !err
          ? LINK_ERRORS.CLOSED
          : LINK_ERRORS.UNREACHABLE;
      this.silent = false;
      this.down(kind, err?.code ?? err?.message ?? null);
    });
    socket.once('connect', () => {
      socket.connectedOnce = true;
    });
  }

  armWatchdog() {
    clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => {
      this.silent = true;
      this.socket?.destroy();
    }, this.timings.frameTimeoutMs);
    this.watchdog.unref?.();
  }

  onData(chunk) {
    const frames = this.parser.push(chunk);
    for (const frame of frames) {
      this.armWatchdog();
      if (this.state !== LINK_STATES.CONNECTED) {
        clearTimeout(this.stableTimer);
        this.stableTimer = setTimeout(() => {
          this.attempt = 0;
        }, this.timings.stableMs);
        this.stableTimer.unref?.();
        this.setState(LINK_STATES.CONNECTED, null);
      }
      if (frame.type === FRAME_TYPES.KEEP_ALIVE) {
        this.flushOne();
      }
      this.emit('frame', frame);
    }
  }

  down(kind, detail) {
    clearTimeout(this.stableTimer);
    this.rejectQueue(new KeyNotSent(`link down (${kind})`));
    this.setState(LINK_STATES.DOWN, { kind, detail });
    if (this.stopped) {
      return;
    }
    const delays = this.timings.retryDelaysMs;
    const delay = delays[Math.min(this.attempt, delays.length - 1)];
    this.attempt += 1;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.open(), delay);
    this.retryTimer.unref?.();
  }

  setState(state, error) {
    const changed = state !== this.state || error?.kind !== this.error?.kind;
    this.state = state;
    this.error = error;
    if (changed) {
      this.emit('state', { state, error });
    }
  }

  /**
   * Queue a key frame; resolves once written on the bus (after a keep-alive).
   * @param {Buffer} frame
   */
  sendFrame(frame) {
    if (this.state !== LINK_STATES.CONNECTED || !this.socket) {
      return Promise.reject(new KeyNotSent('link down'));
    }
    return new Promise((resolve, reject) => {
      const entry = { frame, resolve, reject };
      entry.timer = setTimeout(() => {
        this.queue = this.queue.filter((item) => item !== entry);
        reject(new KeyNotSent('no keep-alive from the controller'));
      }, this.timings.keyTimeoutMs);
      entry.timer.unref?.();
      this.queue.push(entry);
    });
  }

  flushOne() {
    const entry = this.queue.shift();
    if (!entry) {
      return;
    }
    clearTimeout(entry.timer);
    this.socket.write(entry.frame, (err) => (err ? entry.reject(err) : entry.resolve()));
  }

  rejectQueue(err) {
    const queue = this.queue;
    this.queue = [];
    for (const entry of queue) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
  }
}
