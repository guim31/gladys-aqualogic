// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// The auxiliary circuits a panel can drive (AquaLogic: Aux 1 to 6).
export const AUX_CIRCUITS = ['aux_1', 'aux_2', 'aux_3', 'aux_4', 'aux_5', 'aux_6'];

// How often the measured values (temperatures, salt) are sent to Gladys at
// most, in seconds. The LEDs (circuits) are always sent at once.
export const PUBLISH_INTERVALS = ['10', '30', '60', '300'];

// The default TCP port of most RS-485 to Wi-Fi/Ethernet converters (Elfin EW11, USR-W610).
export const DEFAULT_PORT = 8899;

export const DEFAULT_CONFIG = {
  host: '',
  port: DEFAULT_PORT,
  aux: [...AUX_CIRCUITS],
  publish_interval: '30',
  language: 'fr',
};

function normalizeHost(value) {
  if (typeof value !== 'string') {
    return '';
  }
  // Accept "tcp://host:port" or "host:port" pasted from the converter's page.
  const host = value
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/\/.*$/, '');
  const withPort = host.match(/^([^:[\]]+):(\d+)$/);
  return withPort ? withPort[1] : host;
}

function portFromHost(value) {
  const match = typeof value === 'string' ? value.trim().match(/:(\d+)\/?$/) : null;
  return match ? Number(match[1]) : null;
}

const validPort = (value) => Number.isInteger(value) && value >= 1 && value <= 65535;

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const port = Number(source.port);
  const pastedPort = portFromHost(source.host);
  const interval =
    source.publish_interval === undefined || source.publish_interval === null
      ? ''
      : String(source.publish_interval);
  const aux = Array.isArray(source.aux)
    ? AUX_CIRCUITS.filter((circuit) => source.aux.includes(circuit))
    : [...DEFAULT_CONFIG.aux];
  return {
    host: normalizeHost(source.host),
    // A port pasted with the address wins: the port field always holds its default.
    port: validPort(pastedPort) ? pastedPort : validPort(port) ? port : DEFAULT_PORT,
    aux,
    publishIntervalMs:
      Number(PUBLISH_INTERVALS.includes(interval) ? interval : DEFAULT_CONFIG.publish_interval) *
      1000,
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}
