/**
 * Is this a phone or a weak computer? Told to the engine once by the app (or the web-game player) when it starts, like the preview scale: a
 * performance policy, not a wire. Only settings left on Automatic follow it, and a node left heavier says so. Never set = no (command line, tests).
 */
let light = false;

export function setLightDevice(value: boolean): void {
  light = value;
}

export const lightDevice = (): boolean => light;

/**
 * Does this graphics device draw an exported live web page, which has to keep up while the visitor watches? Told by the live runtime
 * and by the export's shader trace about their own device, never about the app's. Soft things (bloom, shafts, sky, a layer behind)
 * are then worked out smaller and there are fewer particles.
 */
const liveDevices = new WeakSet<object>();

export function setLivePage(device: object, value: boolean): void {
  if (value) liveDevices.add(device);
  else liveDevices.delete(device);
}

export const livePage = (device: object): boolean => liveDevices.has(device);
