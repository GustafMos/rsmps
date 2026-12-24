# Page Input

_Web_

Turns the scroll and pointer of a web page into numbers you can wire into anything.

## How to use

1. Add it. It plays a preview by itself: Position runs through the sections once per loop.
2. Wire Progress into Depth Flight, and Section into Media Switcher Index.
3. Set Sections to how many parts your page has. Choose Preview By hand to hold one moment.
4. Choose Moves: Fall or Step by step. With Projects open Beside on the Page, Advanced outputs has Open to wire.

## In more detail

What a visitor of your web page does, as numbers: how far they have scrolled, in sections, and where the pointer is. In the editor it plays a preview, so the whole picture moves before the page exists.

## Settings

- **Live tick**: Text.
- **Sections**: How many parts the page has: one per picture. Starts at 3. Goes from 1 to 1000, whole numbers only.
- **Preview**: Choices: By time (Runs through all sections once per loop); By hand (Holds the Position you set). Starts as By time.
- **Position**: Starts at 0.47. Goes from 0 to 1000.
- **Open** _(advanced)_: By hand: how far a project is open beside the picture. Starts at 0. Goes from 0 to 1.
- **Picture** _(advanced)_: By hand: which picture of the open project shows. Starts at 0. Goes from 0 to 1000, whole numbers only.
- **Preview start** _(advanced)_: Starts at 0.1. Goes from 0 to 1000.
- **Moves**: Choices: Fall (The live page drifts by itself and the visitor pushes it on); Step by step (The live page waits. One swipe, wheel notch, arrow key or button goes one section on). Starts as Fall.
- **Auto fall**: On the live page: sections per second while nobody touches it. 0 = it waits. Starts at 0.1. Goes from 0 to 1.
- **Feel**: How the live page answers the hand. Choices: Gentle (Short pushes; keys and taps glide to the next rest point); Momentum (Swipes, the wheel, keys and taps throw you on, two fingers pinch, and it coasts back to the creep). Starts as Gentle.
- **Snap to section**: A wheel or swipe carries over several sections and comes to rest on the nearest one. A switch, off to start with.
- **Hold to go on**: On the live page: sections per second while a finger or the mouse button is held still. 0 = holding only stops the page. Starts at 0. Goes from 0 to 1.
- **Rest at**: Progress at which the fall hangs: where your picture is sharp. Starts at 0.5. Goes from 0 to 0.9.
- **Rest**: How much the fall slows there. 0 = even speed. Starts at 0.72. Goes from 0 to 0.95.
- **Open: stay put** _(advanced)_: A project opening beside the picture leaves the page where it is, instead of going to its section. A switch, off to start with.
- **Swipe sideways** _(advanced)_: Only a quick sideways swipe turns the page: a finger dragging on the picture is left to the picture. A switch, off to start with.
- **Tap goes there** _(advanced)_: A tap on a thing in the picture that belongs to another section, or a mouse resting on it, goes there. A tap on the current one opens it. A switch, off to start with.
- **Loop round**: After the last section comes the first, so the page never ends. A switch, on to start with.
- **Advanced outputs**: Shows Scroll speed, Pointer X, Pointer Y, Finger X, Finger Y, Press, Rest time, Open, Open project, Picture number, Hover and Drag. A switch, off to start with.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Section](../wires/number.md): A single number.
- [Progress](../wires/number.md): A single number.
- [Position](../wires/number.md): A single number.
- [Scroll speed](../wires/number.md): A single number.
- [Pointer X](../wires/number.md): A single number.
- [Pointer Y](../wires/number.md): A single number.
- [Finger X](../wires/number.md): A single number.
- [Finger Y](../wires/number.md): A single number.
- [Press](../wires/number.md): A single number.
- [Rest time](../wires/number.md): A single number.
- [Open](../wires/number.md): A single number.
- [Open project](../wires/number.md): A single number.
- [Hover](../wires/number.md): A single number.
- [Picture number](../wires/number.md): A single number.
- [Drag](../wires/number.md): A single number.

## Connect next

- [Media Switcher](media-pick.md)
- [Depth Flight](depth-flight.md)
- [Pointer Trail](pointer-trail.md)
- [Page](page.md)

## See it working

These templates use it. Open one and press play.

- **Fall through pictures** (template): Scroll down and fall through your pictures: cloud gathers, each turns sharp, and you fly through it into the next.
- **Live portfolio page** (template): A whole portfolio website you fall through: your name, your projects over the moving pictures, a page for each and an index. Press Export website.
- **Two faces** (template): A website where a cloud of soft discs turns from one of your pictures into the next as you scroll. Press Export website.
