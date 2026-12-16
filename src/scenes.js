// -----------------------------------------------------------------------------
// Scene action handlers (manifest `scene_actions`, Gladys 5.1+).
//
// "Control a device" already switches one circuit; this one switches several
// at once ("at midnight, lights and every aux off"), each key press confirmed
// by its LED, and works before the device is added to Gladys. The fields
// arrive resolved, defaults applied.
// -----------------------------------------------------------------------------

import { ACTION_TEXT, ActionFailure, pick } from './texts.js';

export const SCENE_ACTIONS = {
  async set_circuits(hub, { fields = {} }) {
    const circuits = Array.isArray(fields.circuits)
      ? fields.circuits
      : fields.circuits
        ? [fields.circuits]
        : [];
    if (circuits.length === 0) {
      throw new ActionFailure(ACTION_TEXT.noCircuit);
    }
    const on = fields.state === 'on';
    let changed = 0;
    let failure = null;
    for (const circuit of circuits) {
      try {
        if (await hub.setCircuit(circuit, on)) {
          changed += 1;
        }
      } catch (err) {
        if (!(err instanceof ActionFailure)) {
          throw err;
        }
        failure ??= { circuit, text: err.message };
      }
    }
    if (failure) {
      // "<circuit>: <reason>", in every language.
      throw new ActionFailure(
        Object.fromEntries(
          ['en', 'fr', 'de', 'es'].map((language) => [
            language,
            `${hub.circuitName(failure.circuit, language)}${language === 'fr' ? ' : ' : ': '}${pick(failure.text, language)}`.slice(
              0,
              200,
            ),
          ]),
        ),
      );
    }
    return { changed };
  },
};
