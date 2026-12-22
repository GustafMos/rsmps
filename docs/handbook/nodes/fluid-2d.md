# Fluid 2D

_Fire, Smoke & Water_

Animated smoke, ink, fire or paint that flows and curls like the real thing, on a transparent background. It shows smoke as soon as you add it, with nothing wired.

## How to use

1. Add it. Smoke already rises from the bottom middle.
2. Pick a Look: Smoke, Ink in water, Fire or Paint swirl. Use Amount, Rise or sink, Swirl and Fade to taste. For Fire, tick Advanced settings to give the fire your own colors.
3. To pour it off your own shapes, wire any picture (text, a shape, a video, a 3D object layer) into Paint with. The fluid comes off its shapes, in its colors.
4. Put it over a picture with Stack, or set a Background color. Wind blows it sideways.

## In more detail

A real fluid simulation: smoke that rises and curls, ink spreading in water, flames, swirling paint. Add it and soft smoke rises from the bottom middle on a transparent background. Wire any picture (text, a shape, a video, a 3D object) into Paint with and the fluid pours off its shapes in its colors. Loops seamlessly.

## Settings

- **Look**: What kind of fluid it is. Smoke rises and billows, Ink spreads and sinks slowly, Fire is hot and bright and flickers up, Paint swirl is colorful with strong curls. Custom lets you tune the details. Choices: Smoke; Ink in water; Fire; Paint swirl; Custom. Starts as Smoke.
- **Amount**: How much fluid is poured in. 1 is the look as designed, 0 stops pouring. Starts at 1. Goes from 0 to 4.
- **Rise or sink**: Added to what the look does. Positive: the fluid floats up (like hot smoke). Negative: it sinks (like heavy ink). 0 keeps the look as it is. Starts at 0. Goes from -3 to 3.
- **Swirl**: How many little curls and eddies. 0 is smooth and calm, higher is more curly and wild. Starts at 1. Goes from 0 to 4.
- **Fade**: How fast it disappears. 0 never fades (it fills up), higher thins out sooner. Starts at 1. Goes from 0 to 4.
- **Speed**: How fast time runs. 1 is natural, below 1 is slow motion. Starts at 1. Goes from 0.1 to 3.
- **Wind direction**: 0 = blowing up, 90 = blowing right, 180 = blowing down, -90 = blowing left. Starts at 90 degrees. Goes from -180 to 180.
- **Wind strength**: 0 = no wind. Starts at 0. Goes from 0 to 1.
- **Color**: The color of smoke and ink. Leave it white and Ink and Paint swirl use their own colors. Fire is colored by Flame color instead. A picture in Paint with brings its own colors. A color, starting at #ffffff.
- **Background**: Transparent by default, so it lays over whatever is behind it. Pick a color to fill the picture. A color, starting at #000000.
- **Source X**: Where the fluid comes from when no picture is wired into Paint with. 0 = left edge, 1 = right edge. Starts at 0.5 of the picture size (0 to 1). Goes from 0 to 1.
- **Source Y**: 0 = top edge, 1 = bottom edge. Starts at 0.92 of the picture size (0 to 1). Goes from 0 to 1.
- **Source size** _(advanced)_: How wide the soft source is, as a share of the picture height. Starts at 0.025 of the picture size (0 to 1). Goes from 0.005 to 0.4.
- **Quality** _(advanced)_: How fine the simulation is. Phone-friendly is light enough to play in real time on a phone and still looks soft and smooth. High shows more tiny curls and costs more. Choices: Phone-friendly; Normal; High. Starts as Phone-friendly.
- **Seamless loop** _(advanced)_: On: the picture is already full on the first frame and the end of the loop melts into the start, so a looping project shows no jump. Off: it starts empty and fills up. A switch, on to start with.
- **Flow around shapes** _(advanced)_: Shows a Walls input: wire a mask (white = solid) and the fluid flows around it instead of through it. A switch, off to start with.
- **Turbulence** _(advanced)_: Random kicks where the fluid enters. Starts at 0.5. Goes from 0 to 3.
- **Thickness** _(advanced)_: How quickly the fluid turns solid-looking. High is opaque ink, low is thin vapor. Starts at 2.4. Goes from 0.2 to 10.
- **Stickiness** _(advanced)_: Thick syrupy fluid stops moving quickly. 0 is slippery gas. Starts at 0.25. Goes from 0 to 3.
- **Cool-down** _(advanced)_: How fast the heat (the thing that makes it rise) is lost. High: it rises only a short way. Starts at 0.55. Goes from 0 to 6.
- **Light and shade** _(advanced)_: Soft shading that makes smoke look puffy. 0 is flat. Starts at 1. Goes from 0 to 2.
- **Flame colors** _(advanced)_: Show the heat as a flame (white, yellow, orange, red) instead of colored smoke. A switch, off to start with.
- **Flame color** _(advanced)_: The color of the flame: natural orange, blue, green, purple, or pick Your own colors to choose a Core color and an Edge color. Choices: Natural; Blue; Green; Purple; Your own colors. Starts as Natural.
- **Color ramp** _(advanced)_: Dye the fluid in a range of colors, thin wisps in the edge color and thick fluid in the core color, and it still swirls like smoke or ink. While on, it replaces the Color setting. Fire has its own Flame color. A picture in Paint with brings its own colors. Choices: Off; Orange; Blue; Green; Purple; Your own colors. Starts as Off.
- **Core color** _(advanced)_: The color in the hottest middle of the flame, or of the thickest fluid in a Color ramp. A color, starting at #ffcc40.
- **Edge color** _(advanced)_: The color at the tips and edges of the flame, or of the thinnest wisps in a Color ramp. A color, starting at #ff4d0a.

## Wires in

- [Paint with](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Walls](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Particles](particles.md)
- [Reaction Diffusion](reaction-diffusion.md)
- [Feedback](feedback.md)
