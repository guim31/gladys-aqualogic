// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `pool`.
//
// The use case: the tablet by the patio door, "is the water warm, is the pump
// running, lights on for the evening". So the widget shows the controller's
// display as it reads now, the water and air temperatures, salt, pool or spa,
// heater and alerts, and one button per chosen circuit, which toggles it
// (confirmed by the LED, like every command). A circuit that is on carries a
// check mark, never the `primary` style, invisible in dark mode.
//
// Settings: which buttons, which rows, and whether to show the display, each
// block can be hidden. Budget (8 components, 2 texts, 4 buttons): a caption
// when the bus is down, the display, one status list, four buttons.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { CIRCUITS } from './devices.js';
import { WIDGET_KEY } from './hub.js';
import { ACTION_TEXT, ActionFailure, CONNECTION_TEXT, pick } from './texts.js';

// Action keys of the buttons: permanent once published (unique, the core
// drops a button whose key is taken).
export const ACTIONS = Object.freeze(
  Object.fromEntries(CIRCUITS.map((circuit) => [circuit, `toggle_${circuit}`])),
);

export const ROWS = ['water', 'air', 'salt', 'mode', 'heater', 'status'];
export const DEFAULT_SETTINGS = {
  buttons: ['filter', 'lights'],
  rows: [...ROWS],
  show_display: true,
};

const BUTTON_ICONS = {
  filter: 'refresh-cw',
  lights: 'sun',
};
const ACTIVE_ICON = 'check-circle';
const MAX_COMPONENTS = 8;
// The core keeps four buttons per widget at most.
export const MAX_BUTTONS = 4;

export const TEXT = {
  noAddress: CONNECTION_TEXT.noAddress,
  waiting: {
    en: 'Waiting for the pool controller…',
    fr: 'En attente du contrôleur de piscine…',
    de: 'Warte auf das Poolsteuergerät…',
    es: 'Esperando al controlador de la piscina…',
  },
  water: { en: 'Water', fr: 'Eau', de: 'Wasser', es: 'Agua' },
  air: { en: 'Air', fr: 'Air', de: 'Luft', es: 'Aire' },
  salt: { en: 'Salt', fr: 'Sel', de: 'Salz', es: 'Sal' },
  mode: { en: 'Mode', fr: 'Mode', de: 'Modus', es: 'Modo' },
  pool: { en: 'Pool', fr: 'Piscine', de: 'Pool', es: 'Piscina' },
  spa: { en: 'Spa', fr: 'Spa', de: 'Spa', es: 'Spa' },
  heater: { en: 'Heater', fr: 'Chauffage', de: 'Heizung', es: 'Calentador' },
  heating: { en: 'On', fr: 'Activé', de: 'An', es: 'Activado' },
  idle: { en: 'Off', fr: 'Arrêt', de: 'Aus', es: 'Apagado' },
  status: { en: 'Status', fr: 'État', de: 'Status', es: 'Estado' },
  unknown: { en: '–', fr: '–', de: '–', es: '–' },
};

const fit = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const number = (value, language) =>
  new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(value);

function message(text, language) {
  return {
    ttl_seconds: 60,
    components: [{ type: 'text', variant: 'body', text: pick(text, language) }],
  };
}

const list = (value, fallback) => (Array.isArray(value) ? value : fallback);

/** The settings of a widget instance, defaults applied. */
export function widgetSettings(settings = {}) {
  return {
    buttons: list(settings?.buttons, DEFAULT_SETTINGS.buttons).filter((key) =>
      CIRCUITS.includes(key),
    ),
    rows: list(settings?.rows, DEFAULT_SETTINGS.rows).filter((key) => ROWS.includes(key)),
    show_display: settings?.show_display ?? DEFAULT_SETTINGS.show_display,
  };
}

function row(hub, key, language) {
  const t = (text) => pick(text, language);
  const unknown = t(TEXT.unknown);
  switch (key) {
    case 'water':
      return {
        label: t(TEXT.water),
        icon: 'droplet',
        value:
          hub.measure('waterTemperature') === null
            ? unknown
            : `${number(hub.measure('waterTemperature'), language)} °C`,
        color: WIDGET_COLORS.INFO,
      };
    case 'air':
      return {
        label: t(TEXT.air),
        icon: 'thermometer',
        value:
          hub.measure('airTemperature') === null
            ? unknown
            : `${number(hub.measure('airTemperature'), language)} °C`,
        color: WIDGET_COLORS.NEUTRAL,
      };
    case 'salt':
      return {
        label: t(TEXT.salt),
        icon: 'bar-chart-2',
        value:
          hub.measure('salt') === null ? unknown : `${number(hub.measure('salt'), language)} ppm`,
        color: WIDGET_COLORS.NEUTRAL,
      };
    case 'mode': {
      const states = hub.featureStates();
      return {
        label: t(TEXT.mode),
        icon: 'sliders',
        value: states.spa_mode === undefined ? unknown : t(states.spa_mode ? TEXT.spa : TEXT.pool),
        color: WIDGET_COLORS.NEUTRAL,
      };
    }
    case 'heater': {
      const states = hub.featureStates();
      return {
        label: t(TEXT.heater),
        icon: 'zap',
        value: states.heater === undefined ? unknown : t(states.heater ? TEXT.heating : TEXT.idle),
        color: states.heater ? WIDGET_COLORS.WARNING : WIDGET_COLORS.NEUTRAL,
      };
    }
    default: {
      const states = hub.featureStates();
      return {
        label: t(TEXT.status),
        icon: hub.alerting ? 'alert-triangle' : 'check',
        value: fit(states.status ?? unknown, 40),
        color: hub.alerting ? WIDGET_COLORS.DANGER : WIDGET_COLORS.SUCCESS,
      };
    }
  }
}

async function get(hub, { settings, language = 'fr' }) {
  if (!hub.config?.host) {
    return message(TEXT.noAddress, language);
  }
  const chosen = widgetSettings(settings);
  const components = [];
  if (!hub.connected) {
    const status = hub.connectionStatus();
    components.push({
      type: 'text',
      variant: 'caption',
      text: fit(pick(status.message ?? TEXT.waiting, language), 80),
    });
  }
  if (chosen.show_display && hub.connected && hub.pool.display) {
    const text = hub.pool.display
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('\n');
    if (text) {
      components.push({ type: 'text', variant: 'body', text: fit(text, 80) });
    }
  }
  if (chosen.rows.length > 0) {
    components.push({ type: 'status', items: chosen.rows.map((key) => row(hub, key, language)) });
  }
  const enabled = hub.circuits();
  const buttons = chosen.buttons.filter((key) => enabled.includes(key)).slice(0, MAX_BUTTONS);
  for (const circuit of buttons) {
    if (components.length >= MAX_COMPONENTS) {
      break;
    }
    const on = hub.circuitState(circuit);
    components.push({
      type: 'button',
      label: fit(hub.circuitName(circuit, language), 24),
      icon: on ? ACTIVE_ICON : (BUTTON_ICONS[circuit] ?? 'power'),
      style: 'secondary',
      action: { key: ACTIONS[circuit] },
    });
  }
  if (components.length === 0) {
    return message(TEXT.waiting, language);
  }
  return { ttl_seconds: 30, components };
}

async function action(hub, { actionKey }) {
  const circuit = CIRCUITS.find((key) => ACTIONS[key] === actionKey);
  if (!circuit) {
    throw new ActionFailure(ACTION_TEXT.unknownAction);
  }
  const current = hub.circuitState(circuit);
  if (current === null) {
    throw new ActionFailure(hub.connected ? ACTION_TEXT.unknownState : ACTION_TEXT.notConnected);
  }
  const pressed = await hub.setCircuit(circuit, !current);
  return { message: hub.switchedText(circuit, !current, pressed) };
}

export const WIDGETS = {
  [WIDGET_KEY]: { get, action },
};
