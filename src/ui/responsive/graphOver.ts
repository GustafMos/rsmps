/** Whether the node graph floats over the picture: the saved choice, else on for touch screens (iPad) and off with a mouse. */
export function graphOverDefault(pref: boolean | undefined, coarse: boolean): boolean {
  return pref ?? coarse;
}
