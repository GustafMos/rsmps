/**
 * Time budgets in speed tests are written for a developer machine with a real graphics card. CI runs on shared two-core
 * runners and draws through a software Vulkan (lavapipe), which is several times slower; the code is the same, so the budget
 * is scaled, not dropped. `budget(150)` is 150 ms on a developer machine and a multiple of that on CI or on a software GPU.
 */
const SOFTWARE_GPU = /lvp|lavapipe/i.test(process.env.VK_ICD_FILENAMES ?? '');
export const SLOW_MACHINE_FACTOR = process.env.CI || SOFTWARE_GPU ? 4 : 1;

/** A time budget in milliseconds, scaled for a slow CI machine or a software GPU. */
export const budget = (ms: number): number => ms * SLOW_MACHINE_FACTOR;
