// -----------------------------------------------------------------------------
// The Gladys device of the pool: one per integration (one controller behind
// one converter).
//
// Identity: the RS-485 bus has no serial number, so the device id is fixed
// ("controller:main"): changing the converter or its address keeps the same
// device, its history and its scenes.
//
// Features (category/type couples of the core table, see
// test/gladys-rules.test.js):
//   - water and air temperatures: temperature-sensor/decimal, °C (the
//     controller's °F readings are converted; Gladys shows the user's unit);
//   - salt level: unknown/unknown in ppm (Gladys has no salinity category;
//     the controller's g/L readings are converted);
//   - filter pump, auxiliary circuits: switch/binary, writable; lights:
//     light/binary, writable. A command is a key press confirmed by the LED;
//   - heater: water-heater/heating, read only. The heater is never commanded
//     (the controller keeps its own thermostat and safeties);
//   - spa mode (1 spa, 0 pool) and "Check System" LED: unknown/binary, read
//     only. The pool/spa valves are not commanded from Gladys: turning them
//     while the pump runs is left to the panel;
//   - status: text/text, "OK" or the "Check System" message of the display.
//
// The device is published with should_poll: false: the controller streams
// its state continuously, the integration pushes the changes.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';

export const DEVICE_TYPE = 'controller';
export const DEVICE_ID = 'main';

// Suffixes of the feature external ids: permanent once published.
export const FEATURE_KEYS = Object.freeze({
  WATER_TEMPERATURE: 'water_temperature',
  AIR_TEMPERATURE: 'air_temperature',
  SALT: 'salt',
  FILTER: 'filter',
  LIGHTS: 'lights',
  AUX_1: 'aux_1',
  AUX_2: 'aux_2',
  AUX_3: 'aux_3',
  AUX_4: 'aux_4',
  AUX_5: 'aux_5',
  AUX_6: 'aux_6',
  HEATER: 'heater',
  SPA_MODE: 'spa_mode',
  CHECK_SYSTEM: 'check_system',
  STATUS: 'status',
});

// The circuits Gladys can switch (feature key = circuit key).
export const CIRCUITS = ['filter', 'lights', 'aux_1', 'aux_2', 'aux_3', 'aux_4', 'aux_5', 'aux_6'];

const aux = (n, word) => ({ [`aux_${n}`]: `${word} ${n}` });
const auxNames = (word) => Object.assign({}, ...[1, 2, 3, 4, 5, 6].map((n) => aux(n, word)));

// Feature and device names, in the language chosen in the configuration
// (Gladys does not tell a device integration the user's language). Frozen at
// creation in Gladys, where the user can rename them (Aux 3 → "Waterfall").
export const NAMES = {
  en: {
    device: 'Pool',
    water_temperature: 'Water temperature',
    air_temperature: 'Air temperature',
    salt: 'Salt level',
    filter: 'Filter pump',
    lights: 'Lights',
    ...auxNames('Aux'),
    heater: 'Heater',
    spa_mode: 'Spa mode',
    check_system: 'Check system',
    status: 'Status',
  },
  fr: {
    device: 'Piscine',
    water_temperature: "Température de l'eau",
    air_temperature: "Température de l'air",
    salt: 'Taux de sel',
    filter: 'Filtration',
    lights: 'Éclairage',
    ...auxNames('Aux'),
    heater: 'Chauffage',
    spa_mode: 'Mode spa',
    check_system: 'Alerte système',
    status: 'État',
  },
  de: {
    device: 'Pool',
    water_temperature: 'Wassertemperatur',
    air_temperature: 'Lufttemperatur',
    salt: 'Salzgehalt',
    filter: 'Filterpumpe',
    lights: 'Beleuchtung',
    ...auxNames('Aux'),
    heater: 'Heizung',
    spa_mode: 'Spa-Modus',
    check_system: 'Systemwarnung',
    status: 'Status',
  },
  es: {
    device: 'Piscina',
    water_temperature: 'Temperatura del agua',
    air_temperature: 'Temperatura del aire',
    salt: 'Nivel de sal',
    filter: 'Bomba de filtración',
    lights: 'Iluminación',
    ...auxNames('Aux'),
    heater: 'Calentador',
    spa_mode: 'Modo spa',
    check_system: 'Alerta del sistema',
    status: 'Estado',
  },
};

const binary = (category, type, writable) => ({
  category,
  type,
  read_only: !writable,
  has_feedback: writable,
  keep_history: true,
  min: 0,
  max: 1,
});

const temperature = (min, max) => ({
  category: DEVICE_FEATURE_CATEGORIES.TEMPERATURE_SENSOR,
  type: DEVICE_FEATURE_TYPES.SENSOR.DECIMAL,
  unit: DEVICE_FEATURE_UNITS.CELSIUS,
  read_only: true,
  has_feedback: false,
  keep_history: true,
  min,
  max,
});

const SWITCH = () =>
  binary(DEVICE_FEATURE_CATEGORIES.SWITCH, DEVICE_FEATURE_TYPES.SWITCH.BINARY, true);
const UNKNOWN_BINARY = () =>
  binary(DEVICE_FEATURE_CATEGORIES.UNKNOWN, DEVICE_FEATURE_TYPES.SWITCH.BINARY, false);

/** The feature definitions, in display order, for the configured aux circuits. */
function featureDefinitions(auxCircuits) {
  return [
    { key: FEATURE_KEYS.WATER_TEMPERATURE, definition: temperature(-10, 50) },
    { key: FEATURE_KEYS.AIR_TEMPERATURE, definition: temperature(-40, 60) },
    {
      key: FEATURE_KEYS.SALT,
      definition: {
        category: DEVICE_FEATURE_CATEGORIES.UNKNOWN,
        type: DEVICE_FEATURE_TYPES.UNKNOWN.UNKNOWN,
        unit: DEVICE_FEATURE_UNITS.PPM,
        read_only: true,
        has_feedback: false,
        keep_history: true,
        min: 0,
        max: 10000,
      },
    },
    { key: FEATURE_KEYS.FILTER, definition: SWITCH() },
    {
      key: FEATURE_KEYS.LIGHTS,
      definition: binary(DEVICE_FEATURE_CATEGORIES.LIGHT, DEVICE_FEATURE_TYPES.LIGHT.BINARY, true),
    },
    ...auxCircuits.map((key) => ({ key, definition: SWITCH() })),
    {
      key: FEATURE_KEYS.HEATER,
      definition: binary(
        DEVICE_FEATURE_CATEGORIES.WATER_HEATER,
        DEVICE_FEATURE_TYPES.WATER_HEATER.HEATING,
        false,
      ),
    },
    { key: FEATURE_KEYS.SPA_MODE, definition: UNKNOWN_BINARY() },
    { key: FEATURE_KEYS.CHECK_SYSTEM, definition: UNKNOWN_BINARY() },
    {
      key: FEATURE_KEYS.STATUS,
      definition: {
        category: DEVICE_FEATURE_CATEGORIES.TEXT,
        type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
        read_only: true,
        has_feedback: false,
        keep_history: true,
        min: 0,
        max: 0,
      },
    },
  ];
}

/** External ids of the pool device and its features. */
export const deviceIds = (gladys) => gladys.externalIds(DEVICE_TYPE, DEVICE_ID);

/**
 * The discovery payload of the pool.
 * @param {object} gladys SDK client
 * @param {{ aux: string[], language: string }} config normalized configuration
 */
export function buildDevice(gladys, config) {
  const ids = deviceIds(gladys);
  const names = NAMES[config.language] ?? NAMES.fr;
  return {
    name: names.device,
    external_id: ids.device,
    should_poll: false,
    params: [{ name: 'CONTROLLER', value: 'AquaLogic / ProLogic' }],
    features: featureDefinitions(config.aux).map(({ key, definition }) => ({
      ...definition,
      name: names[key],
      external_id: ids.feature(key),
    })),
  };
}

/** The feature keys published for this configuration. */
export const featureKeys = (config) => featureDefinitions(config.aux).map(({ key }) => key);

/** The feature key of one of our feature external ids, null otherwise. */
export function featureKeyOf(gladys, featureExternalId) {
  const ids = deviceIds(gladys);
  return Object.values(FEATURE_KEYS).find((key) => ids.feature(key) === featureExternalId) ?? null;
}
