/**
 * Where the 3D Modeler's bars go, from the size of the whole viewer (toolbar + picture + dock, so the answer does not change when the bars
 * move): over the picture while it is large; under it, wrapped, in a smaller viewer; under it as one row scrolling sideways in a very short
 * one. A phone always docks them under the picture, except in the short strip above the inspector, where there is no room at all.
 */
export type ModelerLayout = 'over' | 'dock' | 'row' | 'phone' | 'none';

export function modelerLayout(phone: boolean, width: number, height: number): ModelerLayout {
  if (phone) return height < 400 ? 'none' : 'phone';
  if (height < 400) return 'row';
  return width < 640 || height < 520 ? 'dock' : 'over';
}
