# Page Input

_Web_

Turns the scroll and pointer of a web page into numbers you can wire into anything.

## How to use

1. Add it. It plays a preview by itself: Position runs through the sections once per loop.
2. Wire Progress into Depth Flight, and Section into Media Switcher Index.
3. Set Sections to how many parts your page has. Choose Preview By hand to hold one moment.
4. Choose Moves: Fall, Step by step, Turn pages, Drive, Fall and steer, Look round or Roam (for Flower Net). Advanced outputs has Lane to steer with, and Open for projects beside.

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
- **Moves**: Choices: Fall (The live page drifts by itself and the visitor pushes it on); Step by step (The live page waits. One swipe, wheel notch, arrow key or button goes one section on); Drive (The live page goes forward by itself. Hold for gas, tap or wheel for a boost, drag sideways to steer. Wire Lane into the steering); Fall and steer (Up and down scrolls like a page, dragging sideways or Left and Right steers and stays. A tap only counts. Wire Lane, Taps and Tap X into Free Fall); Look round (The live page stays where it is: a drag or the wheel turns and raises the view, arrow keys pick things. Wire Look X and Look Y into the camera); Turn pages (The pages of a book: a finger takes a page along, the wheel holds it in the air, the sides and arrow keys turn one. Before the first section and after the last is the shut cover. Down and Watch are told: wire Brake, Watch and Watched project into Pop-up Book); Roam (A net of things, one open at a time: hover or tap opens, drag pans, turns or pulls, wheel and pinch zoom. Position is -1 while nothing is open. Wire into Flower Net). Starts as Fall.
- **Show by itself**: Project numbers, like 2 0 5 (0 = the first): they open one after another until the first touch. Empty = none. Text.
- **Show each for** _(advanced)_: Seconds each stays open. Starts at 2.9 seconds. Goes from 0.5 to 30.
- **Auto fall**: On the live page: sections per second while nobody touches it. 0 = it waits. Starts at 0.1. Goes from 0 to 1.
- **Feel**: How the live page answers the hand. Choices: Gentle (Short pushes; keys and taps glide to the next rest point); Momentum (Swipes, the wheel, keys and taps throw you on, two fingers pinch, and it coasts back to the creep). Starts as Gentle.
- **Snap to section**: A wheel or swipe carries over several sections and comes to rest on the nearest one. A switch, off to start with.
- **Hold to go on**: On the live page: sections per second while a finger or the mouse button is held still. 0 = holding only stops the page. With Drive: the gas speed, 0 = about three times Auto fall. Starts at 0. Goes from 0 to 1.
- **Turn by itself**: On the live page: after this many seconds at rest, one section on. 0 = never. Starts at 0 seconds. Goes from 0 to 60.
- **Rest at**: Progress at which the fall hangs: where your picture is sharp. Starts at 0.5. Goes from 0 to 0.9.
- **Rest**: How much the fall slows there. 0 = even speed. Starts at 0.72. Goes from 0 to 0.95.
- **Open: stay put** _(advanced)_: A project opening beside the picture leaves the page where it is, instead of going to its section. A switch, off to start with.
- **Swipe sideways** _(advanced)_: Only a quick sideways swipe turns the page: a finger dragging on the picture is left to the picture. A switch, off to start with.
- **Tap goes there** _(advanced)_: A tap on a thing in the picture that belongs to another section, or a mouse resting on it, goes there. A tap on the current one opens it. A switch, off to start with.
- **Loop round**: After the last section comes the first, so the page never ends. A switch, on to start with.
- **Section lengths** _(advanced)_: How long each section is compared with the others, like 1.35 1 1. Empty = all the same. Text.
- **Park at** _(advanced)_: Progress at which a project that opens is parked. -1 = at Rest at. Starts at -1. Goes from -1 to 0.99.
- **Phone tilt** _(advanced)_: Tilting the phone moves Pointer X and Y. A switch, on to start with.
- **Drag turns view** _(advanced)_: A sideways drag turns Pointer X from where it stands, like pulling the picture, on a quicker spring. A finger no longer points. A switch, off to start with.
- **Up goes forward** _(advanced)_: On the live page the Up arrow goes on and Down goes back. A switch, off to start with.
- **Finger looks round** _(advanced)_: Pointer X and Y follow a finger also while it swipes, and stay where it lifted. A switch, off to start with.
- **Tap opens** _(advanced)_: On the live page: a tap on the sharp picture opens its project. Before or after that moment it goes to the next sharp one. A switch, off to start with.
- **Tap turns to it** _(advanced)_: A tap on a thing that belongs to another section turns to it instead of opening it. A switch, off to start with.
- **Two fingers** _(advanced)_: Choices: Move along (With Momentum, a pinch moves along the sections); Zoom (A pinch, Ctrl and the wheel, or the + and - keys drive the Zoom output); Nothing (A second finger does nothing). Starts as Move along.
- **Throw drag** _(advanced)_: How quickly a throw slows down. Starts at 2.7. Goes from 0.1 to 20.
- **Throw top speed** _(advanced)_: The fastest a throw goes, in sections per second. Starts at 14. Goes from 1 to 60.
- **Landing stiffness** _(advanced)_: How firmly it settles on a section. Starts at 6. Goes from 1 to 20.
- **Wheel push** _(advanced)_: Speed the wheel gives for each pixel turned. Starts at 0.034. Goes from 0.001 to 0.5.
- **Drag per section** _(advanced)_: How far a finger drags for one section, in window heights (or widths, see Drag measured in). Starts at 0.28. Goes from 0.02 to 4.
- **Drag measured in** _(advanced)_: Choices: Window height; Window width (Good for pictures that move sideways. A window wider than 1120 pixels counts as that wide). Starts as Window height.
- **Drag direction** _(advanced)_: Choices: Both (Up and sideways both move the page); Up and down (Only up and down moves it); First stroke (The way a stroke starts is the way it counts). Starts as Both.
- **Advanced outputs**: Shows Scroll speed, Pointer X, Pointer Y, Finger X, Finger Y, Pointer speed, Press, Rest time, Open, Open project, Picture number, Hover, Drag, Lane, Gas, Brake, Taps, Tap X, Tap Y, Tapped thing, Look X, Look Y, Pan X, Pan Y, Zoom, Grab, Pointing, Watch, Watched project and Menu view. A switch, off to start with.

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
- [Pointer speed](../wires/number.md): A single number.
- [Press](../wires/number.md): A single number.
- [Rest time](../wires/number.md): A single number.
- [Open](../wires/number.md): A single number.
- [Open project](../wires/number.md): A single number.
- [Hover](../wires/number.md): A single number.
- [Picture number](../wires/number.md): A single number.
- [Drag](../wires/number.md): A single number.
- [Lane](../wires/number.md): A single number.
- [Gas](../wires/number.md): A single number.
- [Brake](../wires/number.md): A single number.
- [Taps](../wires/number.md): A single number.
- [Tap X](../wires/number.md): A single number.
- [Tap Y](../wires/number.md): A single number.
- [Tapped thing](../wires/number.md): A single number.
- [Look X](../wires/number.md): A single number.
- [Look Y](../wires/number.md): A single number.
- [Pan X](../wires/number.md): A single number.
- [Pan Y](../wires/number.md): A single number.
- [Zoom](../wires/number.md): A single number.
- [Grab](../wires/number.md): A single number.
- [Pointing](../wires/number.md): A single number.
- [Watch](../wires/number.md): A single number.
- [Watched project](../wires/number.md): A single number.
- [Menu view](../wires/number.md): A single number.

## Connect next

- [Media Switcher](media-pick.md)
- [Depth Flight](depth-flight.md)
- [Pointer Trail](pointer-trail.md)
- [Page](page.md)

## See it working

These templates use it. Open one and press play.

- **Fall through pictures** (template): Scroll down and fall through your pictures: cloud gathers, each turns sharp, and you fly through it into the next.
- **Live portfolio page** (template): A whole portfolio website you fall through: your name, your projects over the moving pictures, a page for each, a drifting index and an About page. Press Export website.
- **Two faces** (template): A website where a cloud of soft discs turns from one of your pictures into the next as you scroll. Press Export website.
