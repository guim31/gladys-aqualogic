// -----------------------------------------------------------------------------
// Texts sent from the container (connection status, action errors, reports),
// in the four languages of the Gladys interface. German says "du", Spanish
// "usted". The language is the one chosen in the configuration: Gladys does
// not tell a device integration or a scene action the user's language.
// -----------------------------------------------------------------------------

import { LINK_ERRORS } from './aqualogic/connection.js';

export const pick = (text, language) => text?.[language] ?? text?.fr ?? text?.en ?? '';

/** Maps every language of a table of functions to a multi-language text. */
export const render = (table, ...args) =>
  Object.fromEntries(Object.entries(table).map(([language, fn]) => [language, fn(...args)]));

/**
 * A failure of an action, a scene action, a widget button or a command:
 * Gladys shows in red what a handler throws, and the multi-language message
 * reaches it as is.
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const INIT_FAILED = {
  en: 'The integration could not start: see its logs.',
  fr: "L'intégration n'a pas pu démarrer : voir ses journaux.",
  de: 'Die Integration konnte nicht starten: Sieh dir ihre Protokolle an.',
  es: 'La integración no ha podido iniciarse: consulte sus registros.',
};

export const CONNECTION_TEXT = {
  noAddress: {
    en: 'Enter the address of the RS-485 converter in the configuration.',
    fr: "Saisissez l'adresse du convertisseur RS-485 dans la configuration.",
    de: 'Gib die Adresse des RS-485-Wandlers in der Konfiguration ein.',
    es: 'Introduzca la dirección del convertidor RS-485 en la configuración.',
  },
  connecting: {
    en: 'Connecting to the RS-485 converter…',
    fr: 'Connexion au convertisseur RS-485…',
    de: 'Verbindung zum RS-485-Wandler…',
    es: 'Conectando con el convertidor RS-485…',
  },
};

// Why the bus cannot be read (connection status, test report), ≤ 100 characters.
export const LINK_TEXT = {
  [LINK_ERRORS.UNREACHABLE]: {
    en: 'The RS-485 converter does not answer at this address and port.',
    fr: 'Le convertisseur RS-485 ne répond pas à cette adresse et ce port.',
    de: 'Der RS-485-Wandler antwortet nicht unter dieser Adresse und diesem Port.',
    es: 'El convertidor RS-485 no responde en esta dirección y puerto.',
  },
  [LINK_ERRORS.SILENT]: {
    en: 'Connected to the converter, but no data from the pool controller.',
    fr: 'Connecté au convertisseur, mais aucune donnée du contrôleur de piscine.',
    de: 'Mit dem Wandler verbunden, aber keine Daten vom Poolsteuergerät.',
    es: 'Conectado al convertidor, pero sin datos del controlador de la piscina.',
  },
  [LINK_ERRORS.CLOSED]: {
    en: 'The RS-485 converter closed the connection.',
    fr: 'Le convertisseur RS-485 a fermé la connexion.',
    de: 'Der RS-485-Wandler hat die Verbindung geschlossen.',
    es: 'El convertidor RS-485 ha cerrado la conexión.',
  },
};

// Errors of a command (scene action, widget, device), ≤ 200 characters.
export const ACTION_TEXT = {
  noAddress: CONNECTION_TEXT.noAddress,
  notConnected: {
    en: 'The pool controller is not connected: nothing was sent.',
    fr: "Le contrôleur de piscine n'est pas connecté : rien n'a été envoyé.",
    de: 'Das Poolsteuergerät ist nicht verbunden: Nichts wurde gesendet.',
    es: 'El controlador de la piscina no está conectado: no se ha enviado nada.',
  },
  unknownState: {
    en: 'The state of this circuit is not known yet: no key was pressed (a key toggles).',
    fr: "L'état de ce circuit n'est pas encore connu : aucune touche n'a été pressée (une touche bascule).",
    de: 'Der Zustand dieses Kreises ist noch unbekannt: Keine Taste wurde gedrückt (eine Taste schaltet um).',
    es: 'El estado de este circuito aún no se conoce: no se ha pulsado ninguna tecla (una tecla conmuta).',
  },
  notConfirmed: {
    en: 'The controller did not confirm the change: check the circuit on the panel.',
    fr: "Le contrôleur n'a pas confirmé le changement : vérifiez le circuit sur le panneau.",
    de: 'Das Steuergerät hat die Änderung nicht bestätigt: Prüfe den Kreis am Bedienteil.',
    es: 'El controlador no ha confirmado el cambio: compruebe el circuito en el panel.',
  },
  notSent: {
    en: 'The key press could not be sent to the controller.',
    fr: "L'appui de touche n'a pas pu être envoyé au contrôleur.",
    de: 'Der Tastendruck konnte nicht an das Steuergerät gesendet werden.',
    es: 'No se ha podido enviar la pulsación de tecla al controlador.',
  },
  lostAfterPress: {
    en: 'The connection was lost after the key press: check the circuit on the panel.',
    fr: "La connexion a été perdue après l'appui de touche : vérifiez le circuit sur le panneau.",
    de: 'Die Verbindung ging nach dem Tastendruck verloren: Prüfe den Kreis am Bedienteil.',
    es: 'Se perdió la conexión tras la pulsación de tecla: compruebe el circuito en el panel.',
  },
  unknownAction: {
    en: 'Unknown button: edit the widget.',
    fr: 'Bouton inconnu : modifiez le widget.',
    de: 'Unbekannte Taste: Bearbeite das Widget.',
    es: 'Botón desconocido: edite el widget.',
  },
  unknownCircuit: {
    en: 'This circuit is not enabled in the configuration of the integration.',
    fr: "Ce circuit n'est pas activé dans la configuration de l'intégration.",
    de: 'Dieser Kreis ist in der Konfiguration der Integration nicht aktiviert.',
    es: 'Este circuito no está activado en la configuración de la integración.',
  },
  noCircuit: {
    en: 'Choose at least one circuit.',
    fr: 'Choisissez au moins un circuit.',
    de: 'Wähle mindestens einen Kreis.',
    es: 'Elija al menos un circuito.',
  },
  readOnly: {
    en: 'This feature cannot be controlled.',
    fr: 'Cette fonctionnalité ne peut pas être pilotée.',
    de: 'Diese Funktion lässt sich nicht steuern.',
    es: 'Esta función no se puede controlar.',
  },
};

// Circuit names for the reports, the widget and the toasts (≤ 24 characters).
export const CIRCUIT_TEXT = {
  filter: { en: 'Filter pump', fr: 'Filtration', de: 'Filterpumpe', es: 'Filtración' },
  lights: { en: 'Lights', fr: 'Éclairage', de: 'Beleuchtung', es: 'Iluminación' },
  aux_1: { en: 'Aux 1', fr: 'Aux 1', de: 'Aux 1', es: 'Aux 1' },
  aux_2: { en: 'Aux 2', fr: 'Aux 2', de: 'Aux 2', es: 'Aux 2' },
  aux_3: { en: 'Aux 3', fr: 'Aux 3', de: 'Aux 3', es: 'Aux 3' },
  aux_4: { en: 'Aux 4', fr: 'Aux 4', de: 'Aux 4', es: 'Aux 4' },
  aux_5: { en: 'Aux 5', fr: 'Aux 5', de: 'Aux 5', es: 'Aux 5' },
  aux_6: { en: 'Aux 6', fr: 'Aux 6', de: 'Aux 6', es: 'Aux 6' },
};

export const ON_OFF_TEXT = {
  on: { en: 'on', fr: 'allumé', de: 'an', es: 'encendido' },
  off: { en: 'off', fr: 'éteint', de: 'aus', es: 'apagado' },
};

// "Test the connection" report and command toasts.
export const REPORT_TEXT = {
  en: {
    connected: (where) => `Connected to the pool controller through ${where}.`,
    water: (value) => `Water: ${value} °C`,
    air: (value) => `Air: ${value} °C`,
    circuits: (list) => `Circuits on: ${list || 'none'}`,
    switched: (name, state) => `${name}: ${state}.`,
    already: (name, state) => `${name}: already ${state}.`,
  },
  fr: {
    connected: (where) => `Connecté au contrôleur de piscine via ${where}.`,
    water: (value) => `Eau : ${value} °C`,
    air: (value) => `Air : ${value} °C`,
    circuits: (list) => `Circuits allumés : ${list || 'aucun'}`,
    switched: (name, state) => `${name} : ${state}.`,
    already: (name, state) => `${name} : déjà ${state}.`,
  },
  de: {
    connected: (where) => `Mit dem Poolsteuergerät über ${where} verbunden.`,
    water: (value) => `Wasser: ${value} °C`,
    air: (value) => `Luft: ${value} °C`,
    circuits: (list) => `Eingeschaltete Kreise: ${list || 'keine'}`,
    switched: (name, state) => `${name}: ${state}.`,
    already: (name, state) => `${name}: schon ${state}.`,
  },
  es: {
    connected: (where) => `Conectado al controlador de la piscina a través de ${where}.`,
    water: (value) => `Agua: ${value} °C`,
    air: (value) => `Aire: ${value} °C`,
    circuits: (list) => `Circuitos encendidos: ${list || 'ninguno'}`,
    switched: (name, state) => `${name}: ${state}.`,
    already: (name, state) => `${name}: ya ${state}.`,
  },
};
