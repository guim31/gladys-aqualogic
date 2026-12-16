// -----------------------------------------------------------------------------
// The AquaLogic hub: the link to the controller's display bus, the pool state
// read from its frames (LEDs, display messages), the states published to
// Gladys, the scene events, and the commands (key presses confirmed by the
// LEDs).
//
// The controller streams continuously: the LEDs several times a second, the
// display messages in a loop (water and air temperatures, salt, alerts…).
// The LED changes are sent to Gladys at once; a measured value at once too,
// then at most once per interval of the configuration. A timer at that
// interval re-sends everything, which the SDK reduces to the changes plus a
// heartbeat every 12 hours. Nothing is published while the bus is down: stale values
// would look fresh.
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import { BusConnection, KeyNotSent, LINK_STATES } from './aqualogic/connection.js';
import {
  FRAME_TYPES,
  KEYS,
  LEDS,
  encodeKeyFrame,
  parseDisplay,
  parseLeds,
  readDisplay,
} from './aqualogic/protocol.js';
import { buildDevice, deviceIds, featureKeyOf, featureKeys, CIRCUITS, NAMES } from './devices.js';
import {
  ACTION_TEXT,
  ActionFailure,
  CIRCUIT_TEXT,
  CONNECTION_TEXT,
  LINK_TEXT,
  ON_OFF_TEXT,
  REPORT_TEXT,
  pick,
} from './texts.js';

const logger = createLogger({ name: 'aqualogic-hub' });

export const WIDGET_KEY = 'pool';

// Scene trigger keys (manifest `scene_triggers`): permanent once published.
export const TRIGGERS = Object.freeze({
  CHECK_SYSTEM: 'check_system',
  OFFLINE: 'controller_offline',
  ONLINE: 'controller_online',
});

// The LED and key of each circuit Gladys can switch.
export const CIRCUIT_IO = Object.freeze({
  filter: { led: LEDS.FILTER, key: KEYS.FILTER },
  lights: { led: LEDS.LIGHTS, key: KEYS.LIGHTS },
  aux_1: { led: LEDS.AUX_1, key: KEYS.AUX_1 },
  aux_2: { led: LEDS.AUX_2, key: KEYS.AUX_2 },
  aux_3: { led: LEDS.AUX_3, key: KEYS.AUX_3 },
  aux_4: { led: LEDS.AUX_4, key: KEYS.AUX_4 },
  aux_5: { led: LEDS.AUX_5, key: KEYS.AUX_5 },
  aux_6: { led: LEDS.AUX_6, key: KEYS.AUX_6 },
});

export const HUB_TIMINGS = {
  // How long a key press is given to show on the LED before pressing again.
  confirmMs: 2_000,
  // Key presses at most per command (a two-speed pump goes high → low → off).
  maxPresses: 3,
  // The bus down this long fires "controller offline" and greys the badge.
  offlineAfterMs: 120_000,
  // After the Check System LED lights, wait this long for its message.
  checkMessageMs: 15_000,
  // Gladys waits 5 s for the answer to a device command: past this, the
  // command answers and goes on in the background (the LED tells the rest).
  setValueReplyMs: 4_000,
  // A temperature or salt reading not seen on the display for this long is
  // no longer published (the water temperature only shows while the pump runs).
  staleAfterMs: 30 * 60_000,
  // The link must stay up this long before an outage counts as over in the
  // logs (a flapping converter writes one warning, not one per cycle).
  stableMs: 60_000,
  // Re-send unchanged values this often (Gladys flags values older than 48 h).
  heartbeatMs: 12 * 60 * 60_000,
  // While connecting, "Test the connection" waits this long for the bus.
  testWaitMs: 10_000,
};

const emptyPool = () => ({
  leds: null,
  waterTemperature: null,
  body: null,
  airTemperature: null,
  salt: null,
  checkMessage: null,
  display: null,
  displays: 0,
  delayedAt: -1,
  seen: {},
  forgotten: {},
});

// Feature key → field of the pool state, for the values read on the display.
const MEASURES = [
  ['water_temperature', 'waterTemperature'],
  ['air_temperature', 'airTemperature'],
  ['salt', 'salt'],
];

const linkKey = (config) => JSON.stringify([config.host, config.port]);

export class AquaLogicHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {boolean} [options.timers] periodic timers (off in some tests)
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {object} [options.linkTimings] LINK_TIMINGS overrides
   * @param {Function} [options.createSocket] TCP seam
   * @param {() => number} [options.now] clock
   */
  constructor({ gladys, timers = true, timings, linkTimings, createSocket, now }) {
    this.gladys = gladys;
    this.now = now ?? (() => Date.now());
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.linkTimings = linkTimings;
    this.createSocket = createSocket;
    this.config = null;
    this.link = null;
    this.linkKey = null;
    this.pool = emptyPool();
    this.ledWaiters = new Set();
    this.commands = Promise.resolve();
    this.devicesKey = null;
    this.connection = null;
    this.transport = null;
    this.offline = false;
    this.offlineTimer = null;
    this.checkTimer = null;
    this.tickTimer = null;
    this.measuredTimer = null;
    this.measuredDirty = false;
    this.stopped = false;
    this.everConnected = false;
  }

  // --- Lifecycle -------------------------------------------------------------

  async start(config) {
    await this.reconfigure(config);
  }

  /** Gladys reconnected (it restarted): send everything again. */
  async resync(config) {
    this.devicesKey = null;
    this.connection = null;
    this.transport = null;
    this.gladys.forgetPublishedStates();
    await this.reconfigure(config);
  }

  async reconfigure(config) {
    const previous = this.config;
    this.config = config;
    if (linkKey(config) !== this.linkKey) {
      this.linkKey = linkKey(config);
      this.openLink();
    }
    await this.publishDevices();
    if (previous && previous.publishIntervalMs !== config.publishIntervalMs) {
      this.startTick();
    }
    await this.publishConnectionStatus();
    await this.publishAll();
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  openLink() {
    this.closeLink();
    this.pool = emptyPool();
    this.everConnected = false;
    if (!this.config.host || this.stopped) {
      return;
    }
    const link = new BusConnection({
      host: this.config.host,
      port: this.config.port,
      timings: this.linkTimings,
      createSocket: this.createSocket,
    });
    link.on('frame', (frame) => this.onFrame(frame));
    link.on('state', (event) => {
      this.onLinkState(event).catch((err) => logger.error('Link state handling failed', err));
    });
    this.link = link;
    link.start();
    this.startTick();
  }

  closeLink() {
    clearInterval(this.tickTimer);
    clearTimeout(this.offlineTimer);
    clearTimeout(this.checkTimer);
    clearTimeout(this.stableTimer);
    this.checkTimer = null;
    this.stableTimer = null;
    this.linkWarned = false;
    clearTimeout(this.measuredTimer);
    this.measuredTimer = null;
    this.measuredDirty = false;
    this.offlineTimer = null;
    if (this.link) {
      this.link.removeAllListeners();
      this.link.stop();
      this.link = null;
    }
  }

  startTick() {
    clearInterval(this.tickTimer);
    if (!this.timersEnabled || !this.link) {
      return;
    }
    this.tickTimer = setInterval(() => {
      this.publishAll().catch((err) => logger.error('Publishing failed', err));
    }, this.config.publishIntervalMs);
    this.tickTimer.unref?.();
  }

  async stop() {
    this.stopped = true;
    this.closeLink();
    await this.commands.catch(() => {});
  }

  get connected() {
    return this.link?.state === LINK_STATES.CONNECTED;
  }

  // --- The bus ---------------------------------------------------------------

  async onLinkState({ state, error }) {
    const where = `${this.config.host}:${this.config.port}`;
    if (state === LINK_STATES.CONNECTED) {
      clearTimeout(this.offlineTimer);
      this.offlineTimer = null;
      if (!this.everConnected) {
        logger.info(`Connected to the pool controller through ${where}`);
      } else if (this.linkWarned) {
        logger.debug(`Pool controller frames again through ${where}`);
        clearTimeout(this.stableTimer);
        this.stableTimer = setTimeout(() => {
          this.stableTimer = null;
          if (this.connected && this.linkWarned) {
            this.linkWarned = false;
            logger.info(`Pool controller back through ${where}`);
          }
        }, this.timings.stableMs);
        this.stableTimer.unref?.();
      }
      this.everConnected = true;
      if (this.offline) {
        this.offline = false;
        await this.fire(TRIGGERS.ONLINE, {});
      }
    } else if (state === LINK_STATES.DOWN) {
      clearTimeout(this.stableTimer);
      this.stableTimer = null;
      const line = `Pool controller link down (${error?.kind}${error?.detail ? `, ${error.detail}` : ''})`;
      if (this.linkWarned) {
        logger.debug(line);
      } else {
        this.linkWarned = true;
        logger.warn(line);
      }
      // The values of a controller we no longer hear are unknown: no command
      // may rely on them (a key toggles).
      this.pool.leds = null;
      this.wakeWaiters();
      if (!this.offline && !this.offlineTimer) {
        this.offlineTimer = setTimeout(() => {
          this.offlineTimer = null;
          if (!this.connected && !this.stopped) {
            this.offline = true;
            this.fire(TRIGGERS.OFFLINE, {})
              .then(() => this.publishTransport())
              .catch((err) => logger.error('Offline handling failed', err));
          }
        }, this.timings.offlineAfterMs);
        this.offlineTimer.unref?.();
      }
    }
    await this.publishConnectionStatus();
    await this.publishTransport();
    if (state === LINK_STATES.CONNECTED) {
      await this.publishAll();
    }
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  onFrame(frame) {
    if (frame.type === FRAME_TYPES.LEDS) {
      const leds = parseLeds(frame.data);
      if (!leds) {
        return;
      }
      const previous = this.pool.leds;
      this.pool.leds = leds;
      this.wakeWaiters();
      if (previous?.on === leds.on) {
        return;
      }
      logger.debug(`LEDs 0x${leds.on.toString(16)} (flashing 0x${leds.flashing.toString(16)})`);
      const wasAlert = previous ? (previous.on & LEDS.CHECK_SYSTEM) !== 0 : false;
      const isAlert = (leds.on & LEDS.CHECK_SYSTEM) !== 0;
      if (isAlert && !wasAlert && previous) {
        this.armCheckSystem();
      }
      if (!isAlert) {
        this.pool.checkMessage = null;
        clearTimeout(this.checkTimer);
        this.checkTimer = null;
      }
      this.publishLeds().catch((err) => logger.error('Publishing failed', err));
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
      return;
    }
    if (frame.type === FRAME_TYPES.DISPLAY) {
      const lines = parseDisplay(frame.data);
      this.pool.display = lines;
      this.pool.displays += 1;
      if (/\b\d+\s*sec\b|\bdelay\b|cool ?down/i.test(lines.join(' '))) {
        // "Filter Off 35sec": the controller delays the change on purpose.
        this.pool.delayedAt = this.pool.displays;
      }
      const seenAt = this.now();
      const values = readDisplay(lines);
      const before = [this.pool.waterTemperature, this.pool.airTemperature, this.pool.salt];
      if (values.waterTemperature !== undefined) {
        this.pool.waterTemperature = values.waterTemperature;
        this.pool.body = values.body;
        this.pool.seen.waterTemperature = seenAt;
      }
      if (values.airTemperature !== undefined) {
        this.pool.airTemperature = values.airTemperature;
        this.pool.seen.airTemperature = seenAt;
      }
      if (values.salt !== undefined) {
        this.pool.salt = values.salt;
        this.pool.seen.salt = seenAt;
      }
      const after = [this.pool.waterTemperature, this.pool.airTemperature, this.pool.salt];
      if (after.some((value, index) => value !== null && before[index] === null)) {
        // A first reading is sent at once, whatever the interval.
        this.publishAll().catch((err) => logger.error('Publishing failed', err));
      } else if (after.some((value, index) => value !== before[index])) {
        this.measuredChanged();
      }
      if (values.checkSystem !== undefined && values.checkSystem !== this.pool.checkMessage) {
        this.pool.checkMessage = values.checkSystem;
        if (this.alerting) {
          this.publishLeds().catch((err) => logger.error('Publishing failed', err));
        }
        if (this.checkTimer) {
          this.fireCheckSystem();
        }
      }
    }
  }

  /**
   * A measured value changed: sent at once, then at most once per interval
   * (the display cycles through its messages every few seconds).
   */
  measuredChanged() {
    if (this.measuredTimer) {
      this.measuredDirty = true;
      return;
    }
    this.publishAll().catch((err) => logger.error('Publishing failed', err));
    const cooldown = () => {
      this.measuredTimer = setTimeout(() => {
        this.measuredTimer = null;
        if (this.measuredDirty) {
          this.measuredDirty = false;
          this.publishAll().catch((err) => logger.error('Publishing failed', err));
          cooldown();
        }
      }, this.config.publishIntervalMs);
      this.measuredTimer.unref?.();
    };
    cooldown();
  }

  get alerting() {
    return Boolean(this.pool.leds && this.pool.leds.on & LEDS.CHECK_SYSTEM);
  }

  /** The Check System LED lit: announce it with its message (when it comes). */
  armCheckSystem() {
    clearTimeout(this.checkTimer);
    this.pool.checkMessage = null;
    this.checkTimer = setTimeout(() => this.fireCheckSystem(), this.timings.checkMessageMs);
    this.checkTimer.unref?.();
  }

  fireCheckSystem() {
    clearTimeout(this.checkTimer);
    this.checkTimer = null;
    const message = this.pool.checkMessage ?? 'Check System';
    logger.info(`Check System: ${message}`);
    this.fire(TRIGGERS.CHECK_SYSTEM, { message }).catch(() => {});
  }

  wakeWaiters() {
    for (const waiter of [...this.ledWaiters]) {
      waiter();
    }
  }

  // --- States ----------------------------------------------------------------

  /** The state of a circuit: true, false, or null when unknown. */
  circuitState(circuit) {
    const leds = this.pool.leds;
    return leds ? (leds.on & CIRCUIT_IO[circuit].led) !== 0 : null;
  }

  /** The states of the features, by feature key (unknown values left out). */
  featureStates() {
    const states = {};
    const pool = this.pool;
    if (pool.leds) {
      const on = (led) => ((pool.leds.on & led) !== 0 ? 1 : 0);
      for (const circuit of CIRCUITS) {
        states[circuit] = on(CIRCUIT_IO[circuit].led);
      }
      states.heater = on(LEDS.HEATER_1);
      if (pool.leds.on & (LEDS.SPA | LEDS.POOL)) {
        states.spa_mode = on(LEDS.SPA);
      }
      states.check_system = on(LEDS.CHECK_SYSTEM);
      states.status = this.alerting ? (pool.checkMessage ?? 'Check System') : 'OK';
    }
    for (const [key, field] of MEASURES) {
      const value = this.measure(field);
      if (value !== null) states[key] = value;
    }
    return states;
  }

  /** A measured value, null when unknown or not seen for too long. */
  measure(field) {
    const value = this.pool[field];
    const seen = this.pool.seen[field];
    if (value === null || seen === undefined) {
      return null;
    }
    return this.now() - seen > this.timings.staleAfterMs ? null : value;
  }

  async publish(keys) {
    if (!this.connected || !this.config) {
      return;
    }
    const ids = deviceIds(this.gladys);
    for (const [key, field] of MEASURES) {
      // A reading gone stale is forgotten, so that it is sent again when it
      // comes back, even with the same value.
      const stale = this.pool[field] !== null && this.measure(field) === null;
      if (stale && !this.pool.forgotten[field]) {
        this.pool.forgotten[field] = true;
        this.gladys.forgetPublishedStates(ids.feature(key));
      } else if (!stale) {
        this.pool.forgotten[field] = false;
      }
    }
    const values = this.featureStates();
    const states = keys
      .filter((key) => values[key] !== undefined)
      .map((key) =>
        typeof values[key] === 'string'
          ? { device_feature_external_id: ids.feature(key), text: values[key] }
          : { device_feature_external_id: ids.feature(key), state: values[key] },
      );
    if (states.length === 0) {
      return;
    }
    try {
      await this.gladys.publishChangedStates(states, { heartbeat: this.timings.heartbeatMs });
      if (this.statesFailed) {
        this.statesFailed = false;
        logger.info('States accepted again by Gladys');
      }
    } catch (err) {
      if (!this.statesFailed) {
        this.statesFailed = true;
        logger.warn(`States refused by Gladys: ${err.message}`);
      } else {
        logger.debug(`States refused by Gladys: ${err.message}`);
      }
    }
  }

  publishAll() {
    return this.publish(featureKeys(this.config));
  }

  publishLeds() {
    const measured = new Set(['water_temperature', 'air_temperature', 'salt']);
    return this.publish(featureKeys(this.config).filter((key) => !measured.has(key)));
  }

  async publishDevices() {
    const devices = this.config.host ? [buildDevice(this.gladys, this.config)] : [];
    const key = JSON.stringify(devices);
    if (key === this.devicesKey) {
      return;
    }
    try {
      await this.gladys.publishDiscoveredDevices(devices);
      this.devicesKey = key;
    } catch (err) {
      logger.warn(`Discovered devices refused: ${err.message}`);
    }
  }

  async publishTransport() {
    if (!this.config.host) {
      return;
    }
    const transport =
      this.connected || !this.offline ? DEVICE_TRANSPORTS.LOCAL : DEVICE_TRANSPORTS.UNREACHABLE;
    if (transport === this.transport) {
      return;
    }
    try {
      await this.gladys.publishTransports([
        { external_id: deviceIds(this.gladys).device, transport },
      ]);
      this.transport = transport;
    } catch (err) {
      logger.debug(`Transport refused: ${err.message}`);
    }
  }

  /** The status under the integration name. */
  connectionStatus() {
    if (!this.config.host) {
      return { connected: false, message: CONNECTION_TEXT.noAddress };
    }
    if (this.connected) {
      return { connected: true };
    }
    if (this.link?.error) {
      return { connected: false, message: LINK_TEXT[this.link.error.kind] };
    }
    return { connected: false, message: CONNECTION_TEXT.connecting };
  }

  async publishConnectionStatus() {
    const status = this.connectionStatus();
    const key = JSON.stringify(status);
    if (key === this.connection) {
      return;
    }
    try {
      await this.gladys.setConnectionStatus(status.connected, status.message);
      this.connection = key;
    } catch (err) {
      logger.debug(`Connection status refused: ${err.message}`);
    }
  }

  async fire(key, data) {
    try {
      await this.gladys.publishSceneEvent(key, { device: deviceIds(this.gladys).device, ...data });
    } catch (err) {
      logger.warn(`Scene event ${key} refused: ${err.message}`);
    }
  }

  /** The user added the device: the states sent before were dropped by Gladys. */
  async onDeviceCreated(device) {
    if (device.external_id !== deviceIds(this.gladys).device) {
      return;
    }
    this.gladys.forgetPublishedStates(device.external_id);
    await this.publishAll();
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  // --- Commands --------------------------------------------------------------

  /** The circuits enabled by the configuration. */
  circuits() {
    return CIRCUITS.filter(
      (circuit) => !circuit.startsWith('aux_') || this.config.aux.includes(circuit),
    );
  }

  /**
   * Switch a circuit on or off: a key press (the keys toggle), confirmed by
   * the LED. Never presses while the state is unknown. Commands run one at a
   * time. Resolves whether a key was pressed.
   */
  setCircuit(circuit, on) {
    const run = this.commands.then(() => this.switchCircuit(circuit, on));
    this.commands = run.catch(() => {});
    return run;
  }

  async switchCircuit(circuit, on) {
    if (!this.config.host) {
      throw new ActionFailure(ACTION_TEXT.noAddress);
    }
    if (!CIRCUIT_IO[circuit] || !this.circuits().includes(circuit)) {
      throw new ActionFailure(ACTION_TEXT.unknownCircuit);
    }
    if (!this.connected) {
      throw new ActionFailure(ACTION_TEXT.notConnected);
    }
    if (this.circuitState(circuit) === null) {
      throw new ActionFailure(ACTION_TEXT.unknownState);
    }
    for (let press = 0; press < this.timings.maxPresses; press += 1) {
      if (this.circuitState(circuit) === on) {
        return press > 0 ? this.switched(circuit, on) : false;
      }
      const frames = { leds: 0 };
      const count = () => {
        frames.leds += 1;
      };
      this.ledWaiters.add(count);
      try {
        try {
          await this.link.sendFrame(encodeKeyFrame(CIRCUIT_IO[circuit].key));
        } catch (err) {
          if (err instanceof KeyNotSent) {
            logger.warn(`${circuit}: key press not sent (${err.message})`);
            if (press > 0) {
              throw new ActionFailure(ACTION_TEXT.lostAfterPress);
            }
            throw new ActionFailure(
              this.connected ? ACTION_TEXT.notSent : ACTION_TEXT.notConnected,
            );
          }
          throw err;
        }
        frames.leds = 0;
        const displaysAtPress = this.pool.displays;
        await this.waitFor(() => this.circuitState(circuit) === on, this.timings.confirmMs);
        if (this.circuitState(circuit) === on) {
          continue; // confirmed: the loop resolves
        }
        if (this.circuitState(circuit) === null) {
          // The key was written, then the bus went silent: the state is unknown.
          throw new ActionFailure(ACTION_TEXT.lostAfterPress);
        }
        if (circuit === 'filter' && this.pool.delayedAt > displaysAtPress) {
          // The controller took the key but delays the pump (heater
          // cool-down, filter delay): pressing again would undo it.
          logger.info(`${circuit}: ${on ? 'on' : 'off'} accepted, delayed by the controller`);
          await this.publishLeds();
          return true;
        }
        if (frames.leds === 0) {
          // No LED frame since the press: pressing again blind could undo it.
          await this.waitFor(() => frames.leds > 0, this.timings.confirmMs);
          if (this.circuitState(circuit) === on) {
            continue;
          }
          if (this.circuitState(circuit) === null) {
            throw new ActionFailure(ACTION_TEXT.lostAfterPress);
          }
          if (frames.leds === 0) {
            throw new ActionFailure(ACTION_TEXT.notConfirmed);
          }
        }
      } finally {
        this.ledWaiters.delete(count);
      }
    }
    if (this.circuitState(circuit) === on) {
      return this.switched(circuit, on);
    }
    logger.warn(`${circuit}: the controller did not confirm ${on ? 'on' : 'off'}`);
    throw new ActionFailure(ACTION_TEXT.notConfirmed);
  }

  async switched(circuit, on) {
    logger.info(`${circuit} switched ${on ? 'on' : 'off'}`);
    await this.publishLeds();
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
    return true;
  }

  /** Resolves when `condition()` holds after a LED frame, or after `ms`. */
  waitFor(condition, ms) {
    if (condition()) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.ledWaiters.delete(check);
        resolve();
      };
      const check = () => {
        if (condition() || this.pool.leds === null) {
          done();
        }
      };
      const timer = setTimeout(done, ms);
      this.ledWaiters.add(check);
    });
  }

  /** A feature of the device was set in Gladys (dashboard, scene, assistant). */
  async setValue(device, feature, value) {
    const key = featureKeyOf(this.gladys, feature.external_id);
    if (!key || !CIRCUITS.includes(key)) {
      throw new ActionFailure(ACTION_TEXT.readOnly);
    }
    const run = this.setCircuit(key, Number(value) === 1);
    let timer;
    const late = new Promise((resolve) => {
      timer = setTimeout(() => resolve('late'), this.timings.setValueReplyMs);
    });
    try {
      const outcome = await Promise.race([run, late]);
      if (outcome === 'late') {
        // Gladys stops waiting at 5 s: answer, and let the presses finish.
        run.catch((err) => logger.warn(`${key}: ${err.message?.en ?? err.message}`));
      }
    } finally {
      clearTimeout(timer);
    }
  }

  /** The multi-language toast of a circuit switched (or already in that state). */
  switchedText(circuit, on, pressed = true) {
    return Object.fromEntries(
      Object.entries(REPORT_TEXT).map(([language, text]) => [
        language,
        text[pressed ? 'switched' : 'already'](
          this.circuitName(circuit, language),
          pick(ON_OFF_TEXT[on ? 'on' : 'off'], language),
        ),
      ]),
    );
  }

  /** The name of a circuit: its feature name in Gladys when the user renamed it. */
  circuitName(circuit, language) {
    const device = (this.gladys.devices ?? []).find(
      (entry) => entry.external_id === deviceIds(this.gladys).device,
    );
    const featureId = deviceIds(this.gladys).feature(circuit);
    const feature = device?.features?.find((entry) => entry.external_id === featureId);
    const generated = Object.values(NAMES).map((names) => names[circuit]);
    if (feature?.name && !generated.includes(feature.name)) {
      return feature.name;
    }
    return pick(CIRCUIT_TEXT[circuit], language);
  }

  // --- Reports ---------------------------------------------------------------

  /** "Test the connection": the state of the link and what the bus says. */
  async testConnection() {
    if (!this.config.host) {
      throw new ActionFailure(ACTION_TEXT.noAddress);
    }
    if (!this.connected) {
      const link = this.link;
      await new Promise((resolve) => {
        const done = () => {
          clearTimeout(timer);
          link?.off('state', done);
          resolve();
        };
        const timer = setTimeout(done, this.timings.testWaitMs);
        link?.on('state', done);
      });
    }
    if (!this.connected) {
      throw new ActionFailure(this.connectionStatus().message);
    }
    // Leave the controller a moment to send its LEDs.
    if (!this.pool.leds) {
      await this.waitFor(() => this.pool.leds !== null, this.timings.confirmMs);
    }
    const where = `${this.config.host}:${this.config.port}`;
    return Object.fromEntries(
      Object.entries(REPORT_TEXT).map(([language, text]) => {
        const lines = [text.connected(where)];
        const water = this.measure('waterTemperature');
        const air = this.measure('airTemperature');
        if (water !== null) lines.push(text.water(water));
        if (air !== null) lines.push(text.air(air));
        if (this.pool.leds) {
          const on = this.circuits()
            .filter((circuit) => this.circuitState(circuit))
            .map((circuit) => this.circuitName(circuit, language));
          lines.push(text.circuits(on.join(', ')));
        }
        return [language, lines.join('\n')];
      }),
    );
  }
}
