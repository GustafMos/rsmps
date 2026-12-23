# Material

_Generate_

Gives a 3D object a surface look. Physical covers plastic, metal, glass, paint, fabric and skin with a few sliders; the other kinds are ready styles such as Toon, Hologram or Soft (food, wax, jelly).

## How to use

1. Wire the Material output into the Material input of a 3D Object (or 3D Array, SDF 3D, Image to 3D).
2. Set Color, then Metallic (bare metal or not) and Roughness (mirror to matte). Transmission turns it into glass.
3. Physical: wire a picture or mask (Voronoi, Noise) into Roughness, Metallic or Height map. Height does = Displacement makes the height real in a 3D Scene.
4. Tick Advanced settings for varnish, fabric glow, soap bubble colors and light that soaks in. A Sky in the 3D Scene gives the surface something to reflect.

## In more detail

A surface look for 3D nodes: a physical surface (color, metallic, roughness, glass-like transmission, glow, and behind Advanced settings coat, sheen, thin film, subsurface and more), or a ready style: matte, clay, soft (food, skin, wax), plastic, metal, glass, toon, emissive, hologram, matcap or wireframe grid, with optional color, normal, roughness and emission pictures and an environment. In Physical, pictures or masks can also paint its sliders and give height. Wire it into the Material input of 3D Object (shapes and imported models), 3D Array, Image to 3D, SDF 3D or Material 2D (the same look on a flat picture); one Material can feed several nodes. Without it they keep their plain look.

## Settings

- **Material**: Choices: Physical; Matte; Clay; Soft; Plastic; Metal; Custom; Glass; Toon; Emissive; Hologram; Matcap; Wire grid. Starts as Physical.
- **Color**: The surface color. On SDF 3D and Image to 3D it multiplies the shapes’ / picture’s own colors; 3D Object ignores its own Color while a Material is wired. Multiplies the color map too. Wire a picture here to wrap it around the object, the same as the Color map input (which wins if both are wired). A color, starting at #e6e6f2.
- **Glow-through color**: The warm color light takes on as it soaks into the surface: orange for dough, red for skin, yellow for wax. A color, starting at #ff8c40.
- **Softness**: How far light spreads round the shape and soaks in. 0 = hard like matte; 1 = glowing like wax. Starts at 0.6. Goes from 0 to 1.
- **Shine** _(advanced)_: A soft, broad highlight. 0 = none. Starts at 0.3. Goes from 0 to 1.
- **Roughness**: A picture or mask wired here replaces the slider, pixel by pixel: black = lowest, white = highest. Physical only. Starts at 0.35. Goes from 0 to 1.
- **Metallic**: 0 = plastic or paint, 1 = bare metal that mirrors its surroundings in its own color. A picture or mask wired here replaces the slider, pixel by pixel: black = lowest, white = highest. Physical only. Starts at 0. Goes from 0 to 1.
- **Metal look**: 0 = plastic. Drag up to make it more and more like metal. Starts at 0. Goes from 0 to 1.
- **Metalness**: 1 = bare metal. Drag down for painted or coated metal. Starts at 1. Goes from 0 to 1.
- **Specular** _(advanced)_: Starts at 0.5. Goes from 0 to 1.
- **Opacity**: Glass: 1 = the most opaque glass; the edges are always more opaque. A picture or mask wired here replaces the slider, pixel by pixel: black = lowest, white = highest. Physical only. Starts at 1. Goes from 0 to 1.
- **Transmission**: 0 = solid, 1 = clear like glass or water: what is behind shows through, bent by the IOR and blurred by Roughness. Color tints it. A picture or mask wired here replaces the slider, pixel by pixel: black = lowest, white = highest. Physical only. Starts at 0. Goes from 0 to 1.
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
- **IOR** _(advanced)_: How strongly the surface bends and mirrors light. Water 1.33, plastic 1.46, glass 1.5, gem 2.4. Starts at 1.5. Goes from 1 to 3.
- **Specular level** _(advanced)_: 0.5 = what the IOR says, 0 = no highlight, 1 = twice as much. A picture or mask wired here replaces the slider, pixel by pixel: black = lowest, white = highest. Physical only. Starts at 0.5. Goes from 0 to 1.
- **Specular tint** _(advanced)_: Colors the highlight. On metal: the color toward the edges. A color, starting at #ffffff.
- **Anisotropy** _(advanced)_: Stretches the highlight as on brushed metal. Needs some Roughness. A picture or mask wired here replaces the slider, pixel by pixel: black = lowest, white = highest. Physical only. Starts at 0. Goes from 0 to 1.
- **Anisotropy angle** _(advanced)_: Turns the brush direction. Starts at 0 degrees. Goes from 0 to 360.
- **Absorption color** _(advanced)_: The color white light has turned into after crossing Absorption depth of this material: thick parts are deeper in color. A color, starting at #ffffff.
- **Absorption depth** _(advanced)_: In scene units. Smaller = color builds up sooner. Starts at 1. Goes from 0.001 to 10.
- **Subsurface** _(advanced)_: Light soaks into the surface and comes out nearby: skin, wax, marble, leaves. A picture or mask wired here replaces the slider, pixel by pixel: black = lowest, white = highest. Physical only. Starts at 0. Goes from 0 to 1.
- **Scatter radius** _(advanced)_: How far each of red, green and blue travels inside (brighter = farther). A color, starting at #ff5933.
- **Subsurface scale** _(advanced)_: The scatter radius in scene units. Starts at 0.1. Goes from 0 to 2.
- **Coat** _(advanced)_: A clear glossy layer on top: car paint, lacquered wood. A picture or mask wired here replaces the slider, pixel by pixel: black = lowest, white = highest. Physical only. Starts at 0. Goes from 0 to 1.
- **Coat roughness** _(advanced)_: A picture or mask wired here replaces the slider, pixel by pixel: black = lowest, white = highest. Physical only. Starts at 0.05. Goes from 0 to 1.
- **Coat IOR** _(advanced)_: Starts at 1.5. Goes from 1 to 3.
- **Coat tint** _(advanced)_: A color, starting at #ffffff.
- **Sheen** _(advanced)_: A soft glow toward the edges, as on velvet and other fabric. A picture or mask wired here replaces the slider, pixel by pixel: black = lowest, white = highest. Physical only. Starts at 0. Goes from 0 to 1.
- **Sheen roughness** _(advanced)_: Starts at 0.3. Goes from 0 to 1.
- **Sheen tint** _(advanced)_: A color, starting at #ffffff.
- **Film thickness** _(advanced)_: In nanometres; 0 = none. Soap bubble and oil colors: 200 to 800. Starts at 0. Goes from 0 to 1500.
- **Film IOR** _(advanced)_: Starts at 1.33. Goes from 1 to 3.
- **Texture scale** _(advanced)_: Copies per scene unit: 2 = one copy every 0.5 units. Starts at 0.5. Goes from 0.02 to 100.
- **Texture offset X** _(advanced)_: Starts at 0. Goes from -2 to 2.
- **Texture offset Y** _(advanced)_: Starts at 0. Goes from -2 to 2.
- **Triplanar mapping** _(advanced)_: Project the pictures from three sides: right for shapes without UV coordinates (SDF, extrusions). Off = projected from the front only. A switch, on to start with.
- **Texture runs along**: Which way the picture's left-to-right runs (wood grain, brush marks): along an axis of the object. Each piece: along the longest side of every separate piece, for things built of boards and beams. Choices: X; Y; Z; Each piece. Starts as X.
- **Texture size from** _(advanced)_: Scene: the picture keeps its real size (1 copy every 1 / Texture scale units) however big the object is. Object: it grows with the object. Choices: Scene; Object. Starts as Scene.
- **Texture placed by** _(advanced)_: Wrapped box: the pictures run round the corners of the upright sides. Box: each side on its own. Fit to pieces (brick and stone): every separate piece is laid on its own, whole courses from bottom to top, the bricks turning its corners. Model UVs: the model's own layout (Box where it has none). Front: from the front only. Choices: Wrapped box; Box; Fit to pieces; Model UVs; Front. Starts as Wrapped box.
- **Tiles across** _(advanced)_: How many bricks (or stones) one copy of the picture holds side by side: Texture Tiles’ Columns. Starts at 4. Goes from 1 to 256, whole numbers only.
- **Tiles up** _(advanced)_: How many courses (rows) one copy of the picture holds: Texture Tiles’ Rows. Starts at 8. Goes from 1 to 256, whole numbers only.
- **Texture turn** _(advanced)_: Starts at 0 degrees. Goes from 0 to 360.
- **Bump height**: How far the white parts of the Height map stand above the black ones, in scene units. Height does says whether this only shades or moves the surface. Starts at 0.01. Goes from 0 to 0.2.
- **Relief scale** _(advanced)_: Multiplies Bump height and Height level. 2 = twice as deep, for pictures shown twice as big. Starts at 1. Goes from 0 to 1000.
- **Height does**: Bump only shades. Displacement moves the surface in a 3D Scene, so the outline and shadows follow. Both adds fine bump on top. Choices: Bump; Displacement; Both. Starts as Bump.
- **Height level** _(advanced)_: Where mid grey sits, in scene units: 0 = on the shape, lower sinks the whole relief into it. Starts at 0. Goes from -0.2 to 0.2.
- **Steepest slope** _(advanced)_: How steep the sides of the moved surface may be. Higher = crisper steps, but the pictures stretch more on the sides. Starts at 56 degrees. Goes from 30 to 85.
- **Worn edges** _(advanced)_: Rounds and chips the sharp outer edges of a moved surface, as on old brick or stone. 0 = square edges. Starts at 0. Goes from 0 to 0.1.
- **Normal strength** _(advanced)_: Starts at 1. Goes from 0 to 3.

## Wires in

- [Color map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Normal map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Height map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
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
- **Worn and mossy** (template): A stone block with moss and small leaves on top and dirt in its corners, placed by its shape. Change the shape on the 3D Modeler and the moss follows.
- **Ivy on a wall** (template): Ivy creeping over a stone wall with a window. Animate Growth to watch it spread, or change the wall: the ivy finds its way over the new shape.
