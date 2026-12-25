/**
 * The Visitor wire: everything a visitor of a web page does, on one wire. Page Input's `visitor` output carries these numbers; a node
 * says in `NodeDef.visitor` which of its settings each one drives. Pure data.
 */

/** The keys of `VisitorValue.numbers`: every number output of Page Input, plus `aim` and `aimPress`. */
export const VISITOR_NUMBERS = [
  'section', 'progress', 'position', 'speed', 'pointerX', 'pointerY', 'fingerX', 'fingerY', 'pointerSpeed', 'press', 'restTime',
  'open', 'openItem', 'hover', 'picture', 'drag', 'side', 'lane', 'gas', 'brake', 'taps', 'tapX', 'tapY', 'tapItem', 'lookX', 'lookY',
  'panX', 'panY', 'zoom', 'grab', 'pointing', 'watch', 'watchItem', 'menuView', 'pageOver', 'windowHeight',
  // Pointer X and Press, but 0 while Page Input's Moves is Drive or Fall and steer (there Lane steers)
  'aim', 'aimPress',
] as const;

export type VisitorNumber = (typeof VISITOR_NUMBERS)[number];

export const VISITOR_HINT = 'One wire from Page Input: scrolling, pointer, taps and open projects.';
