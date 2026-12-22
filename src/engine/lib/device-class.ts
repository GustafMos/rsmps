/**
 * Is this a phone or a weak computer? Told to the engine once by the app (or the web-game player) when it starts, like the preview scale: a
 * performance policy, not a wire. Only settings left on Automatic follow it, and a node left heavier says so. Never set = no (command line, tests).
 */
let light = false;

export function setLightDevice(value: boolean): void {
  light = value;
}

export const lightDevice = (): boolean => light;
