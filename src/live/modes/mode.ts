/**
 * A way of moving (Page Input "Moves") that is not the fall or step by step. The Visitor (input.ts) listens to the window and
 * hands on what the hand does; while a mode is active it owns the position. To add one: a file in this folder that exports a
 * `ModeMaker`, and a line in `MODES` of input.ts.
 *
 * The Visitor keeps doing, for every mode: the project that opens and closes (spring, pictures), things in the picture and taps
 * (`taps`, `tapX`, `tapY`, `tapItem`), pointer X / Y and their weight, tilt, press, finger X / Y, pinch `zoom`, `clock`, `drag`
 * (a wired Drag takes sideways strokes before the mode sees them), pause and hold. A second finger is never given to a mode.
 *
 * What a mode gets, all optional but `drags`, `step`:
 *  - `step(dt)`: once a frame while no project is open: move `host.position` (in sections; the host keeps it in bounds or lets it
 *    go round). Speed is measured from the position, so never report it; a jump that is not speed goes through `host.jump`.
 *    `host.pressed` is the finger or button that is down on the picture (its age in seconds grows), else null.
 *  - `down(p)` / `move(p)` / `up(p, tap)`: a press on the picture, not while a project is open. `up` always ends it (also when it
 *    is cancelled); `tap` is true for a tap that opened nothing. What counts as a tap is `tap` (default 450 ms, 9 px).
 *  - `hover(x, y)`: a mouse over the picture with no button down. `tilt(gamma)`: the phone leans (not while touched).
 *  - `wheel(dx, dy, e)` in pixels, already `preventDefault`ed. A pinch of a touchpad (Ctrl) is not handed on.
 *  - `key(key, down)`: every key press and release (not from fields and buttons; presses not while a project is open); true = used.
 *  - `go(position)`: go there by yourself (page arrows, Home and End, a tap that turns to a thing).
 *  - `park(goal)` + `parkStep(dt)`: a project opens and the mode drives there itself (without them a spring does it).
 *  - `closed()`: the project closed. `reset()`: forget held keys (pause, the window lost focus).
 *  - `signals()`: the `page.input` numbers this mode sets (`lane`, `gas`, `brake`, `lookX`, `lookY`, `panX`, `panY`, `zoom`);
 *    what it does not return rests at 0 (`zoom` stays the pinch's).
 *  - `drags`: dragging the picture does something (the mouse shows a grabbing hand). `noMenu`: no long press menu on the picture.
 *  - `closes`: with a project open, a drag over 40 px or a wheel turn closes it (the host calls its `onClose`).
 */
import type { PageInput } from '../host';
import type { InputOptions } from '../input';

export interface ModeHost {
  readonly opts: InputOptions;
  readonly view: Window;
  /** Sections; writing it keeps it in bounds. */
  position: number;
  /** Put the page there at once: this is not speed. */
  jump(position: number): void;
  /** The visitor has moved the page. */
  acted(): void;
  readonly pressed: ModePress | null;
  /** A project is open beside the picture. */
  readonly sitting: boolean;
  /** Where the things of the picture stand (window pixels), the one picked with the keys (-1 none), pick one, open one. */
  things?(): { item: number; x: number; y: number }[];
  /** The thing under this window point, or -1. */
  hit?(x: number, y: number): number;
  readonly picked?: number;
  select?(item: number): void;
  /** The thing under this window point, or -1. */
  hit?(x: number, y: number): number;
  open?(item: number): boolean;
}

export interface ModePress {
  /** Where it went down, and where it is now (css pixels). */
  x: number;
  y: number;
  cx: number;
  cy: number;
  /** Farthest it has been from where it went down. */
  far: number;
  /** Seconds it has been down. */
  age: number;
  touch?: boolean;
  /** It went down on a link or a button. */
  link?: boolean;
}

export interface Mode {
  readonly drags: boolean;
  readonly noMenu?: boolean;
  readonly closes?: boolean;
  /** A finger does not turn Pointer X / Y: the mode moves the view with it. */
  readonly ownsFinger?: boolean;
  readonly tap?: { ms: number; far: number };
  step(dt: number): void;
  /** The position may leave the sections by this much (a book's shut covers), and where it starts. */
  readonly bounds?: { lo: number; hi: number };
  readonly start?: number;
  /** One on (1) or back (-1): a page arrow (without it, `go` to the next rest point). */
  turn?(dir: number): void;
  down?(p: ModePress): void;
  move?(p: ModePress): void;
  /** A `free` mode is also told what was tapped, and may answer with the project to open. */
  up?(p: ModePress, tap: boolean, item?: number): number | void;
  /** The mode's position is not held to the sections (-1 may mean nothing), and what a tap opens is its own business. */
  readonly free?: boolean;
  /** The mouse left the window. */
  leave?(): void;
  /** Two fingers (or a touchpad's pinch): how much farther apart they are than a moment ago. */
  pinch?(ratio: number): void;
  wheel?(dx: number, dy: number, e: WheelEvent): void;
  /** A mouse moving over the picture with no button down, in window pixels. */
  hover?(x: number, y: number): void;
  /** The phone's sideways lean, degrees. */
  tilt?(gamma: number): void;
  key?(key: string, down: boolean): boolean;
  go?(position: number): void;
  park?(goal: number): void;
  parkStep?(dt: number): void;
  closed?(): void;
  reset?(): void;
  signals?(): Partial<Pick<PageInput, 'lane' | 'gas' | 'brake' | 'lookX' | 'lookY' | 'panX' | 'panY' | 'zoom' | 'grab' | 'pointing'>>;
}

export type ModeMaker = (host: ModeHost) => Mode;
