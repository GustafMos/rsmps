# Liquid 3D

_Fire, Smoke & Water_

A real 3D liquid that pours, splashes and settles into a pool, drawn as glossy water (or honey, slime, lava, milk). It pours as soon as you add it, with nothing wired.

## How to use

1. Add it. Water already pours from above into an invisible box on the floor (y = -1, where a default 3D Object stands). Pick a Look (Water, Honey, Slime, Lava, Milk) and a Start (Pour from above, Drop a blob, Dam break, Rain). Rain falls over the whole box the entire time, as thin streaks that bead on things and run down upright sides; Amount sets how much falls and Slant makes wind drive it.
2. Amount is how much liquid. Container sets what holds it: a box, just the open floor, or nothing. Quality sets how many particles it uses: Phone-friendly is light enough for real time. Calculate on chooses the graphics card (fast) or the processor (slower, works everywhere).
3. To see it from another angle, wire a Camera into Camera; to layer it with 3D Objects or a Water Surface, put them in a Stack with the same Camera. Or press Put in a 3D Scene: the scene draws it with its own Camera, Sky and light, and Position X, Y and Z move the liquid's box. A 360 sky picture in Sky picture changes what it reflects.
4. To make a 3D Object float or sink in it, select the object and choose Floats or Sinks under Put in liquid. Liquid flows around it wires the object's 3D Model into Things in the liquid: the liquid meets the real shape of up to 32 parts (the largest), further parts and plain boxes count as boxes (up to 32), posed characters as capsules. Rain on it (on a 3D Object, 3D Modeler or 3D Scene) sets up rain over your models in one press. A liquid cannot loop: it starts again every loop, like Physics. Start at delays the pour.

## In more detail

A small 3D liquid that pours, splashes and settles: water, honey, slime, lava or milk, drawn as one smooth glossy surface. Add it and water pours from above into an invisible box standing on the floor. Pick a Look, or choose a different Start (drop a blob, dam break, rain). Seen through the same Camera as 3D Objects, so it lines up with them in a Stack. It starts again from the start every loop.

## Settings

- **Look**: What the liquid is. Water is thin and clear and splashes, Honey and Slime are thick and slow, Lava glows, Milk is white and creamy. Custom lets you choose the color and feel. Choices: Water; Honey; Slime; Lava; Milk; Custom. Starts as Water.
- **Start**: How the liquid begins. Pour from above: a stream falls in. Drop a blob: one big drop falls and splashes. Dam break: a block of liquid at one side is let go and sloshes across. Rain: drops fall from the Height all over Box width x Box depth, for the whole clip. Choices: Pour from above; Drop a blob; Dam break; Rain. Starts as Pour from above.
- **Amount**: How much liquid there is. 1 fills the default box about a quarter full. The same number of particles is spread over more or less liquid, so it stays smooth. For Rain it is how much falls at once; the drops stay small. Starts at 1. Goes from 0.2 to 3.
- **Fine drops** _(advanced)_: The mist of tiny drops that gathers on the things in the rain, seen in a 3D Scene. 0 is none. Starts at 1. Goes from 0 to 1.
- **Rain around** _(advanced)_: Rain falling all around the box, only to be seen: it never touches anything. 0 is none. Starts at 1. Goes from 0 to 1.
- **Slant**: How far the rain leans, as in wind. 0 falls straight down. Slanted rain hits upright things, like the lenses of glasses. Starts at 0 degrees. Goes from 0 to 60.
- **Slant direction** _(advanced)_: Which way the wind blows the rain. 0 is away from you, 90 to the right, -90 to the left, 180 toward you. Starts at 0 degrees. Goes from -180 to 180.
- **Pour X** _(advanced)_: Where the stream or blob is: left and right. 0 is the middle of the box. Starts at 0. Goes from -10 to 10.
- **Pour Z** _(advanced)_: Where the stream or blob is: toward or away from the camera (away is positive). Starts at 0. Goes from -10 to 10.
- **Height** _(advanced)_: How high above the floor the stream starts, or the blob hangs. Starts at 2. Goes from 0.3 to 10.
- **Container**: What holds the liquid. Box: invisible walls around the floor, so it fills up. Open floor: just the floor, so it spreads out. None: no floor, it falls forever. Choices: Box; Open floor; None. Starts as Box.
- **Box width** _(advanced)_: Left to right: the walls of the box, or how wide an area Rain falls on. The default 3D Object is about 2 wide. Starts at 2. Goes from 0.5 to 8.
- **Box depth** _(advanced)_: Toward and away from the camera: the walls of the box, or how deep an area Rain falls on. Starts at 2. Goes from 0.5 to 8.
- **Floor height** _(advanced)_: Up is positive. The default -1 is the bottom of a default 3D Object. Starts at -1. Goes from -50 to 50.
- **Position X**: Moves the whole liquid and its box: left and right. 0 keeps it where it is on its own. Moving it does not restart the liquid. Starts at 0. Goes from -100 to 100.
- **Position Y**: Moves the whole liquid and its box: up is positive. The box floor starts at the Floor height; raise this to stand it on a table or hill. Starts at 0. Goes from -100 to 100.
- **Position Z**: Moves the whole liquid and its box: toward or away from the camera (away is positive). Starts at 0. Goes from -100 to 100.
- **Gravity** _(advanced)_: How strongly the liquid falls. Lower is slow motion, 0 floats. Starts at 9.81. Goes from 0 to 60.
- **Start at**: When the liquid is let go, in seconds. Before this a blob or block waits where it starts. A liquid cannot carry on across the loop point, so every loop starts again from here. Starts at 0 seconds. Goes from 0 to 600.
- **Quality**: How many particles the liquid has. Phone-friendly (about 1,500) plays in real time on a phone. Normal (about 4,000) and High (about 8,000) look smoother and finer but are slower to calculate. Very high (about 30,000) and Ultra (about 100,000) are very smooth but need the graphics card: on the processor they use 8,000. Choices: Phone-friendly; Normal; High; Very high; Ultra. Starts as Phone-friendly.
- **Calculate on**: Where the liquid is worked out. The graphics card is much faster and is needed for Very high and Ultra. If the graphics card cannot do it, the processor is used automatically, which is slower and uses at most about 8,000 particles. The picture looks the same either way. Choices: Graphics card; Processor. Starts as Graphics card.
- **Color**: The color of the liquid. A color, starting at #4db3eb.
- **Thickness** _(advanced)_: How thick and syrupy it is. 0 is thin like water, 1 is thick like honey. Starts at 0.2. Goes from 0 to 1.
- **Glossiness** _(advanced)_: How shiny it is: the sky reflection and the little sun glints. Starts at 0.8. Goes from 0 to 1.
- **Clarity** _(advanced)_: 1 is clear like water, 0 is solid color like paint. Starts at 0.5. Goes from 0 to 1.
- **Shape of things** _(advanced)_: What the liquid meets of the things wired in. Real shape: it flows through holes and round curves (up to 32 parts). Boxes: a simple box round each part. Choices: Real shape; Boxes. Starts as Real shape.
- **Floating things**: Set it in the panel and watch what changes.
- **Light azimuth** _(advanced)_: Left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Light from camera** _(advanced)_: When the wired camera knows the light of the room (the World AR Camera), use it instead of the light above. A switch, on to start with.
- **Ambient light** _(advanced)_: Starts at 0.35. Goes from 0 to 1.

## Wires in

- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Sky picture (360°)](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Things in the liquid](../wires/model.md) _(optional)_: A real 3D model made of meshes. Takes several wires.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Depth](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.
- [Thing 1](../wires/motion.md): Where a 3D object is and how it is turned (position, rotation, size).
- [Thing 2](../wires/motion.md): Where a 3D object is and how it is turned (position, rotation, size).
- [Thing 3](../wires/motion.md): Where a 3D object is and how it is turned (position, rotation, size).
- [Thing 4](../wires/motion.md): Where a 3D object is and how it is turned (position, rotation, size).
- [Thing 5](../wires/motion.md): Where a 3D object is and how it is turned (position, rotation, size).
- [Thing 6](../wires/motion.md): Where a 3D object is and how it is turned (position, rotation, size).
- [Thing 7](../wires/motion.md): Where a 3D object is and how it is turned (position, rotation, size).
- [Thing 8](../wires/motion.md): Where a 3D object is and how it is turned (position, rotation, size).

## Known limitations

It cannot loop smoothly: it starts again at every loop.

Without a suitable graphics card it runs on the processor, slower and with at most about 8,000 particles.

## Connect next

- [3D Object](object-3d.md)
- [Water Surface](water-surface.md)
- [Physics](physics.md)
- [Fluid 2D](fluid-2d.md)

## See it working

These templates use it. Open one and press play.

- **Goggles in the rain** (template): Round goggles with frosted glass, a black frame and metal arms, with rain falling on them. Press play. Change the Materials, or the recipe on any 3D Modeler.
- **Liquid in a scene** (template): Water pours onto a floor next to a ball, with a sky and a camera, all drawn together in one 3D Scene. Move the Camera to look around, or change the Liquid look and Position.
- **Things floating in water** (template): A box of water with a cube that floats and a ball that sinks. Press play. Select the cube or the ball and open Put in liquid to change what it does.
