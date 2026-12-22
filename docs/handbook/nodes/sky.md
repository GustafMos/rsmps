# Sky

_Generate_

Gives a 3D Scene a sky to be lit by: soft light from all around, reflections on shiny things, and optionally the sky itself as the background.

## How to use

1. Add this node and pick a sky. Studio is a dark room with big soft light panels: a good start for any object. The picture you see here is the whole sky, laid out flat.
2. Wire the Sky light output into the Sky light socket of a 3D Scene. The models in that scene are now lit by it.
3. Brightness makes the light stronger or weaker. Turn moves the sky around, so the bright part lands where you want it.
4. Need the sky as a picture? Sky picture (360°) is the same sky laid out flat, for anything that asks for a 360° picture (Material, Water Surface, Liquid 3D). For your own sky, pick Your own picture and wire any 360° picture in.

## In more detail

A 360° picture of light for 3D scenes: pick a built-in sky (a studio with soft light panels, sunset, sunrise, night, a quarry, a city bridge) or use your own 360° picture, and wire its Sky light output into a 3D Scene. Its Sky picture (360°) output is the same sky as a flat picture, for nodes that ask for a 360° picture. The models are then lit from all around and shiny ones reflect it. Built-in skies: Poly Haven, CC0.

## Settings

- **Sky**: Choices: Studio; Sunset over water; Quarry; Sunrise field; Beach sunrise; Night; City bridge; Your own picture. Starts as Studio.
- **Brightness**: How strong the light is. Above 1 is brighter than the picture. Starts at 1. Goes from 0 to 8.
- **Turn**: Turns the sky around the scene. Starts at 0 degrees. Goes from -180 to 180.

## Wires in

- [360° picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Sky light](../wires/sky.md): A sky and its light.
- [Sky picture (360°)](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [3D Scene](scene-3d.md)
- [Material](material.md)
- [3D Object](object-3d.md)

## See it working

These templates use it. Open one and press play.

- **Donut with sprinkles** (template): A lumpy dough ring with pink icing, sprinkles on top, a plate, soft studio light and a blurred background. Change the colors and counts.
- **Goggles in the rain** (template): Round goggles with frosted glass, a black frame and metal arms, with rain falling on them. Press play. Change the Materials, or the recipe on any 3D Modeler.
- **Liquid in a scene** (template): Water pours onto a floor next to a ball, with a sky and a camera, all drawn together in one 3D Scene. Move the Camera to look around, or change the Liquid look and Position.
