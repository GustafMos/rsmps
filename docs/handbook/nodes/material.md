# Material

_Generate_

Gives a 3D object a surface look: matte, plastic, metal, glass and more. "Soft" is for food, skin, wax, candles, soap and jelly: light seems to soak in and glow through the thin parts.

## How to use

1. Wire the Material output into the Material input of a 3D Object (or 3D Array, SDF 3D, Image to 3D).
2. Pick a look in Material. For food, skin, wax or candles pick Soft.
3. Set Color to the surface color, and Glow-through color to the warmer color the light turns inside (orange for dough, red for skin).
4. Drag Softness up for a waxier glow. Wire a Sky into the 3D Scene to light it from all round.

## In more detail

A surface look for 3D nodes: matte, clay, soft (food, skin, wax), plastic, metal, glass, toon, emissive, hologram, matcap or wireframe grid, with optional color, normal, roughness and emission pictures and an environment. Wire it into the Material input of 3D Object (shapes and imported models), 3D Array, Image to 3D, SDF 3D or Material 2D (the same look on a flat picture); one Material can feed several nodes. Without it they keep their plain look.

## Settings

- **Material**: Choices: Matte; Clay; Soft; Plastic; Metal; Custom; Glass; Toon; Emissive; Hologram; Matcap; Wire grid. Starts as Plastic.
- **Color**: The surface color. On SDF 3D and Image to 3D it multiplies the shapes’ / picture’s own colors; 3D Object ignores its own Color while a Material is wired. Multiplies the color map too. Wire a picture here to wrap it around the object, the same as the Color map input (which wins if both are wired). A color, starting at #e6e6f2.
- **Glow-through color**: The warm color light takes on as it soaks into the surface: orange for dough, red for skin, yellow for wax. A color, starting at #ff8c40.
- **Softness**: How far light spreads round the shape and soaks in. 0 = hard like matte; 1 = glowing like wax. Starts at 0.6. Goes from 0 to 1.
- **Shine** _(advanced)_: A soft, broad highlight. 0 = none. Starts at 0.3. Goes from 0 to 1.
- **Roughness**: Starts at 0.35. Goes from 0 to 1.
- **Metallic**: 0 = plastic or paint, 1 = bare metal that mirrors its surroundings in its own color. Starts at 0. Goes from 0 to 1.
- **Metal look**: 0 = plastic. Drag up to make it more and more like metal. Starts at 0. Goes from 0 to 1.
- **Metalness**: 1 = bare metal. Drag down for painted or coated metal. Starts at 1. Goes from 0 to 1.
- **Specular** _(advanced)_: Starts at 0.5. Goes from 0 to 1.
- **Opacity**: Glass: 1 = the most opaque glass; the edges are always more opaque. Starts at 1. Goes from 0 to 1.
- **Emission color** _(advanced)_: A color, starting at #ffcc66.
- **Emission**: Light the surface gives off. Emissive material: 0.4 plus this. Starts at 0. Goes from 0 to 4.
- **Rim color** _(advanced)_: A color, starting at #b3e6ff.
- **Rim / fresnel** _(advanced)_: Light on the edges facing away from the viewer. Hologram: the glow. Starts at 0. Goes from 0 to 2.
- **Rim width** _(advanced)_: Higher = thinner rim. Starts at 3. Goes from 0.5 to 8.
- **Toon bands**: Starts at 3. Goes from 2 to 8, whole numbers only.
- **Outline width** _(advanced)_: Dark edge where the surface turns away from the viewer. Starts at 0.25. Goes from 0 to 0.7.
- **Scanlines per unit** _(advanced)_: Starts at 10. Goes from 2 to 200.
- **Scan motion** _(advanced)_: 0 = still. Per loop it is whole cycles, so it loops exactly; or per second. Starts at 0 cycles per loop, or per second (the unit button). Goes from 0 to 8, whole numbers only.
- **Cells per unit** _(advanced)_: Starts at 5. Goes from 1 to 40.
- **Line width** _(advanced)_: Starts at 0.08. Goes from 0.005 to 0.3.
- **Refraction**: Starts at 0.12. Goes from 0 to 0.6.
- **See-through** _(advanced)_: In a 3D Scene, what stands behind the glass shows through it, blurred by Roughness. Raytraced glass always does. Off: it only mirrors and bends the sky. A switch, on to start with.
- **Sky top** _(advanced)_: Used for reflections and ambient light when no Environment picture is wired. A color, starting at #8cb3f2.
- **Sky horizon** _(advanced)_: A color, starting at #d9e0eb.
- **Sky ground** _(advanced)_: A color, starting at #403833.
- **Env ambient** _(advanced)_: Tints the ambient light with the sky or environment picture. Starts at 0. Goes from 0 to 1.
- **Texture scale** _(advanced)_: Starts at 0.5. Goes from 0.02 to 8.
- **Texture offset X** _(advanced)_: Starts at 0. Goes from -2 to 2.
- **Texture offset Y** _(advanced)_: Starts at 0. Goes from -2 to 2.
- **Triplanar mapping** _(advanced)_: Project the pictures from three sides: right for shapes without UV coordinates (SDF, extrusions). Off = projected from the front only. A switch, on to start with.
- **Normal strength** _(advanced)_: Starts at 1. Goes from 0 to 3.

## Wires in

- [Color map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Normal map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Roughness map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Emission map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Matcap](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Sky picture (360°)](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Background (for glass)](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Material](../wires/material.md): What the surface of a 3D object looks like (color, shine, texture).

## Connect next

- [3D Object](object-3d.md)
- [3D Scene](scene-3d.md)

## See it working

These templates use it. Open one and press play.

- **Projector Camera: map a box** (template): Light a real box from its 3D model. Select the Projector Camera, tap 6 corners in Pick, switch to Aim and drag each cross onto the real corner.
- **Donut with sprinkles** (template): A lumpy dough ring with pink icing, sprinkles on top, a plate, soft studio light and a blurred background. Change the colors and counts.
- **Goggles in the rain** (template): Round goggles with frosted glass, a black frame and metal arms, with rain falling on them. Press play. Change the Materials, or the recipe on any 3D Modeler.
