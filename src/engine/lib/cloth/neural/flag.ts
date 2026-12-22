/**
 * The one switch for Neural cloth. It is off: on the owner's phone it was far too slow, froze the app and looked worse than the normal
 * cloth (2026-12-16). While off, the Solver setting is hidden, every project (also those saved with Solver = Neural) runs the normal XPBD
 * cloth, and nothing neural runs or downloads. All neural code and its unit tests stay; set this to true to bring it back.
 */
export const NEURAL_CLOTH_ENABLED = false;

let forced: boolean | null = null;

/** Is Neural cloth switched on? (Always `NEURAL_CLOTH_ENABLED`, except in tests that force it with `forceNeuralClothForTests`.) */
export const neuralClothEnabled = (): boolean => forced ?? NEURAL_CLOTH_ENABLED;

/** Test hook: force the switch on or off; `null` goes back to `NEURAL_CLOTH_ENABLED`. */
export const forceNeuralClothForTests = (on: boolean | null): void => { forced = on; };
