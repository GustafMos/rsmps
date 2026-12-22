/**
 * Where the 3D Modeler's bars go, from the size of the whole viewer (toolbar + picture + dock, so the answer does not change when the bars
 * move): over the picture while it is large; under it, wrapped, in a smaller viewer (in a very short one without the hint and with less
 * room, scrolling up and down, never sideways). A phone always docks them under the picture, except in the short strip above the inspector, where there is no room at all.
 */
export type ModelerLayout = 'over' | 'dock' | 'short' | 'phone' | 'none';

export function modelerLayout(phone: boolean, width: number, height: number): ModelerLayout {
  if (phone) return height < 400 ? 'none' : 'phone';
  if (height < 400) return 'short';
  return width < 640 || height < 520 ? 'dock' : 'over';
}
