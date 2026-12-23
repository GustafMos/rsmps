# 3D Scene

_Generate_

Draws several 3D models together, in one picture, as real 3D: a model in front hides the one behind it.

## How to use

1. On a 3D Object, Image to 3D, 3D Character, 3D Modeler, Flag, Cape or Cloth, press Put in a 3D Scene. It adds this node and wires the model in for you. (By hand: turn on the 3D Model output of that node and wire it into 3D Models.)
2. Add more models with + add model, or press Put in a 3D Scene on another node. Each keeps its own place, size and turn: move it on its own node. Wire a Camera into Camera to look from somewhere else, and a Sky into Sky to light the models from all around and give shiny ones something to reflect.
3. Set the light here (for lamps, add a Light: Add a light on this node does it. Turn on Shadows for real shadows between the models; with a Smoke & Fire 3D in the scene the smoke then shades the floor and models behind it). It lights every model in the scene the same. For depth of field, wire the Depth output into Depth Remap and that into the Depth input of Defocus.
4. For real light, tick Raytraced under Lighting (on a computer). Orbiting shows a small quick picture; when you stop it sharpens to the Viewport samples. A High quality render uses the Render samples.

## Needs to be wired

- **3D Models** _(needed)_: Wire the 3D Model output of a 3D Object, 3D Character or 3D Modeler in.

## In more detail

Puts several 3D models in one picture so they hide behind each other correctly. Wire the 3D Model output of 3D Objects, 3D Characters and 3D Modelers into it.

## Settings

- **Frame X**: Ignored when a Camera is wired in. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame Y**: Position in the frame (built-in camera only). Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Frame size**: How much of the frame all the models fill together. Ignored when a Camera is wired in. Starts at 0.8 of the picture size (0 to 1). Goes from 0.02 to 3.
- **Built-in camera**: Choices: Perspective; Orthographic. Starts as Perspective.
- **Perspective**: Higher = camera closer, stronger perspective. Starts at 30 degrees. Goes from 5 to 90.
- **Sky behind**: Only used when a Sky is wired in: shows it as the background. Turn off to keep the background see-through. A switch, on to start with.
- **Sun glow**: The sun in the background is bright white with a soft glow instead of a flat spot. A switch, on to start with.
- **Sun disc**: Draws a round sun with a glow in the background, where the light comes from (Light azimuth and elevation), behind everything in the scene. 0 = none. Starts at 0 degrees. Goes from 0 to 30.
- **Light azimuth** _(advanced)_: Left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Ambient light** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Shininess** _(advanced)_: Starts at 0.35. Goes from 0 to 1.
- **Highlight focus** _(advanced)_: Starts at 32. Goes from 2 to 256.
- **Cel shading** _(advanced)_: Posterises the light into a few flat bands. Great for pixel art. A switch, off to start with.
- **Shading bands** _(advanced)_: Starts at 3. Goes from 2 to 8, whole numbers only.
- **Sunlight** _(advanced)_: How strongly the sun (the light set by azimuth and height) shines. Turn down to 0 for a night scene lit by 3D Lights; Ambient light sets how dark the shadows are. Starts at 1. Goes from 0 to 1.
- **Sun color** _(advanced)_: The colour of the sun: orange for a sunrise, pale blue for moonlight. It tints what the sun lights, the sun disc and its glow. Shadows keep the colour of the ambient light. A color, starting at #ffffff.
- **Light from camera** _(advanced)_: When the wired camera knows the light of the room (the World AR Camera with "Match the room's light"), use it instead of the light below. No effect with other cameras. A switch, on to start with.
- **Light in the air** _(advanced)_: Haze that shows the light of the Light nodes: a glow around each lamp and the beam of a spot. Things in front of a lamp hide it. A Sun makes none. Starts at 0. Goes from 0 to 1.
- **Raytraced**: Real light: soft shadows, light bouncing between things, true reflections. Slower: the picture sharpens while you wait. Smoke and fire take part in the real light: they cast shadows and are lit by the Sky and the fire. Toon, Hologram, Matcap and Wire looks and fog are drawn on top the normal way. A switch, off to start with.
- **Viewport samples**: How many samples the picture takes while you work. More is cleaner and slower: it sharpens for longer after you stop moving. While you orbit or drag, a small quick picture shows instead. Starts at 16. Goes from 1 to 4096, whole numbers only.
- **Render samples**: How many samples a final render or export takes. Use a high number here (256 is clean, 1024 is very clean); the picture on screen stays quick. Starts at 256. Goes from 1 to 4096, whole numbers only.
- **Raytrace quality** _(advanced)_: Old setting, replaced by Viewport samples and Render samples. Choices: Quick; Good; Best. Starts as Good.
- **Antialiasing**: Smooth edges, highlights and fine textures. Automatic: quick while you work, sharpens while the view stands still, High in a render. High draws the picture 4 times, Best 16 times: slower, cleanest. Choices: Automatic; Fast; High; Best. Starts as Automatic.
- **Shadows**: Real shadows from the light: models shadow each other and themselves, and fall on a model used as the floor. Turn on for a table under a donut. A switch, off to start with.
- **Shadow softness** _(advanced)_: How blurry the edge of the shadows is. With Raytraced: the size of the sun. Starts at 0.5. Goes from 0 to 1.
- **Contact shading**: A soft darkening where things meet, so they look like they stand on each other and not float. 0.5 suits most scenes. Starts at 0. Goes from 0 to 1.
- **Firm contact** _(advanced)_: Contact shading also darkens right under things that curve away from where they touch: a cup with a rounded foot, a ball. A switch, on to start with.
- **Shadow detail** _(advanced)_: Sharp: extra shadow detail where the camera looks, so small things touch their shadow, and edges soften with distance. Classic: the older, single shadow map. Choices: Classic; Sharp. Starts as Sharp.
- **Sky light** _(advanced)_: How a wired Sky lights materials. Matched: about as bright as the raytraced picture. Classic: the flatter, older look. Choices: Classic; Matched. Starts as Classic.
- **Reflections**: The largest flat, glossy surface mirrors what stands on it: a polished floor, a wet street, a sea. Its Material decides: plastic or metal with Roughness under 0.45. Choices: Off; Flat floor, water. Starts as Flat floor, water.
- **Fire shadows**: Things near a fire in the scene throw flickering shadows away from it. Has no effect without a fire. A switch, on to start with.
- **Vertex snap** _(advanced)_: Corners of the models snap to a grid of this many lines of the picture, so they wobble when things or the camera move. 0 = off, 240 is the classic. Starts at 0. Goes from 0 to 1080, whole numbers only.
- **Texture warp** _(advanced)_: Textures ignore perspective, so they bend and swim on large faces seen at an angle. Starts at 0. Goes from 0 to 1.
- **Vertex light** _(advanced)_: Light is worked out at the corners and blended between them, without highlights. Looks chunky on large faces. A switch, off to start with.
- **Hard pixels** _(advanced)_: Blocky textures and jagged edges: no smoothing at all, whatever Antialiasing says. A switch, off to start with.
- **Pixel lines** _(advanced)_: Draws the picture this many lines high, so it comes out small (0 = full size). Scale it back up at the end with Resize set to Sharp; the Retro 3D look button does that. Starts at 0. Goes from 0 to 1080, whole numbers only.
- **Ground shadow** _(advanced)_: The object casts a shadow on an invisible floor under it. Over a photo or the AR camera it darkens the real floor. A switch, off to start with.
- **Shadow strength** _(advanced)_: 0 = no shadow, 1 = fully black. Starts at 0.6. Goes from 0 to 1.
- **Shadow softness** _(advanced)_: Sharp to very soft edge. With Raytraced: Shadow softness under Lighting sets it. Starts at 0.35. Goes from 0 to 1.
- **Ground height** _(advanced)_: 0 puts the floor at the lowest point of the object (in AR: on the surface you placed it on). Positive raises it, negative lowers it. Starts at 0. Goes from -10 to 10.
- **Output AOVs** _(advanced)_: Adds the scene's depth and normals to the picture so Defocus, Depth Slice and Pick Layer can use them. A switch, off to start with.

## Wires in

- [3D Models](../wires/model.md) _(optional)_: A real 3D model made of meshes. Takes several wires.
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Sky light](../wires/sky.md) _(optional)_: A sky and its light.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Depth](../wires/image.md): A picture (one frame of a picture or video).

## Known limitations

Raytraced: no focus blur, and no bright light patterns behind glass.

Raytraced: at most 16 pictures on models, each read at 1024 pixels.

Raytraced: Toon, Matcap, Hologram and Wire materials get no raytraced shadows on themselves.

## Connect next

- [Light](light-3d.md)
- [Relight](relight.md)
- [Sky](sky.md)
- [3D Object](object-3d.md)
- [3D Character](character-3d.md)
- [3D Modeler](modeler-3d.md)
- [3D Camera](camera.md)
- [Depth Remap](depth-convert.md)
- [Defocus](lens-blur.md)

## See it working

These templates use it. Open one and press play.

- **Projector Camera: map a box** (template): Light a real box from its 3D model. Select the Projector Camera, tap 6 corners in Pick, switch to Aim and drag each cross onto the real corner.
- **Bead Ball** (template): A ball of shiny beads drops, bounces and wobbles like jelly. Change Stiffness on Bouncy jelly.
- **Explosion in your footage** (template): Drop in a clip you filmed while moving, press Track on Camera Tracker, and an explosion goes off on the floor of your shot, lighting it and throwing shadows.
