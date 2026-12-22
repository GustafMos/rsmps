# Frame Array

_Time_

Shows many frames of a clip at once as panes standing in 3D space, so time becomes a direction you can look along: a stack, a row, a ring, a spiral staircase, a block or a corridor of.

## How to use

1. Wire a picture into Image.
2. Change Layout, Panes and Spacing in the panel until it looks right. Layout: Stack: one behind the other, time runs into the screen. Grid 3D: a block of panes. Tunnel: the four walls of a corridor.
3. Use the Image output: wire it into the next effect, or into Output to see the result.
4. To turn around it, drag on the picture with the middle mouse button. On a phone, press Orbit view, then drag.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Shows many frames of a clip at once as panes standing in 3D space, so time becomes a direction you can look along: a stack, a row, a ring, a spiral staircase, a block or a corridor of frames, with a camera that swings or orbits around it.

## Settings

- **Layout**: Stack: one behind the other, time runs into the screen. Grid 3D: a block of panes. Tunnel: the four walls of a corridor. Choices: Stack; Row; Ring; Helix; Grid 3D; Tunnel. Starts as Stack.
- **Panes**: Every pane makes whatever feeds this node render one more time per frame, so a heavy chain gets slow quickly. A still picture costs nothing extra. Starts at 10. Goes from 2 to 32, whole numbers only.
- **Columns** _(advanced)_: Starts at 3. Goes from 1 to 8, whole numbers only.
- **Rows** _(advanced)_: Starts at 2. Goes from 1 to 8, whole numbers only.
- **Layers** _(advanced)_: Columns x rows x layers panes, 32 at most: every pane makes whatever feeds this node render one more time per frame. Starts at 3. Goes from 1 to 8, whole numbers only.
- **Spacing**: 1 = the usual distance between panes for this layout. Starts at 1. Goes from 0.2 to 4.
- **Arc** _(advanced)_: How far around the panes go. 360 = once around; more winds the helix further. Starts at 360 degrees. Goes from 10 to 1440.
- **Fan out** _(advanced)_: Shifts each pane sideways and upward from the one in front, like a fanned deck of cards. In pane heights. Two numbers, starting at 0.1 and 0.06. Each goes from -1 to 1.
- **Time**: Frames flow past: each pane holds one frame and the panes travel, so the clip plays at one fixed spot. Every pane plays: panes stay put and play one after the other. Still frames, playhead: nothing moves but the highlight. Choices: Frames flow past; Every pane plays; Still frames, playhead; Custom travel. Starts as Frames flow past.
- **Time span**: Share of the loop the panes cover between them. Negative = earlier moments instead of later ones. With "Frames flow past" it is rounded so the loop joins up. Starts at 1. Goes from -1 to 1.
- **Present moment at** _(advanced)_: Which place shows the frame that is playing right now. Choices: First pane; Middle pane. Starts as First pane.
- **Travel** _(advanced)_: Whole steps the panes move along the layout per loop. Starts at 1. Goes from -16 to 16, whole numbers only.
- **View from side**: 0 = straight from the front. Starts at -34 degrees. Goes from -180 to 180.
- **View from above**: Starts at 14 degrees. Goes from -89 to 89.
- **Distance**: 1 = far enough to see the whole layout from any side. Small values go inside it. Starts at 0.85. Goes from 0.05 to 4.
- **Field of view**: Wide = strong perspective. Starts at 30 degrees. Goes from 10 to 120.
- **Orbit** _(advanced)_: Whole trips of the camera around the layout per loop. Starts at 0. Goes from -8 to 8, whole numbers only.
- **Swing** _(advanced)_: The camera swings this far to each side and back. Starts at 18 degrees. Goes from 0 to 180.
- **Swings per loop** _(advanced)_: Starts at 1. Goes from 0 to 8, whole numbers only.
- **Hand sway** _(advanced)_: The camera wanders by up to this much, as if held in the hand. Starts at 0 degrees. Goes from 0 to 30.
- **Pane opacity**: Below 1 you see the frames behind through the ones in front. Starts at 1. Goes from 0 to 1.
- **Fade with distance** _(advanced)_: Panes far from the camera are fainter. Starts at 0.3. Goes from 0 to 1.
- **Dim other panes** _(advanced)_: Darkens every pane except the one showing the present moment, so that one is the brightest. Starts at 0.3. Goes from 0 to 1.
- **Border** _(advanced)_: Width of the frame around each pane, as a share of its height. Starts at 0.012. Goes from 0 to 0.1.
- **Border color** _(advanced)_: A color, starting at #d9e0f2.
- **Present border** _(advanced)_: Border of the pane showing the present moment. A color, starting at #ffd94d.
- **Blend** _(advanced)_: Add: panes are light on light, like projections on glass. Choices: Normal; Add. Starts as Normal.
- **Background**: Wire a picture to paint it pixel by pixel. Lower its alpha to 0 to put the panes over another picture. A color, starting at #08080d.
- **Live delay** _(advanced)_: On a live source: By pictures counts drawn pictures, so the delay grows when the computer is slow. By the clock keeps the delay the same in seconds and gets choppier instead. Choices: By pictures; By the clock. Starts as By pictures.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Echo](echo.md)
- [Feedback](feedback.md)
- [Frame Blend](frame-blend.md)
