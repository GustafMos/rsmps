# Explosion 3D

_Fire, Smoke & Water_

An explosion that really flows: a flash and fireball, then a billowing smoke cloud that rolls up and fades, with sparks flying out. It plays as soon as you add it, with nothing wired.

## How to use

1. Add it. A fireball goes off half a second in, above the floor (y = -1, where a default 3D Object stands). Pick a Look: Fireball (bright flame and dark smoke), Smoky blast or Dust burst.
2. Go off at is the second it explodes. Size makes it bigger. Power makes it fiercer and faster. Position X, Y and Z move where it goes off. Flame color changes the fire and sparks; Your own colors lets you pick a Core color and an Edge color.
3. To put it among 3D Objects: right-click it and choose "Put in a 3D Scene". The blast then goes off inside the scene: objects in front hide it, it hides what is behind it, and the scene's Camera and light are used. It also lights the 3D Objects near it with a warm flickering glow (switch "Lights the scene" off to stop that). To blow objects away, select the explosion and tick them in the "Blows these away" list: they fall under Physics and fly off when it goes off (Push, in the advanced settings, is how hard). To make the fire and smoke flow round solid objects, tick them in the "Things in the blast" list.
4. It is calculated live, one step per frame, and goes off again every loop (Loop seam, under Quality, fades the leftover smoke out first). For a heavy scene press "Cache simulation" in the panel: it calculates every frame once and then plays from it. In a project set to Live this happens by itself: a moment after you stop changing it, it caches in the background while everything else keeps playing, and shows a striped "Caching in the background" card until it is ready. Any result can also be baked into pictures with the Cache / Bake node.

## In more detail

A real-time 3D explosion: a fireball bursts out, rises and turns into a rolling cloud of dark smoke that fades. Add it and a fireball goes off half a second in. Pick a Look (Fireball, Smoky blast, Dust burst), how big and how powerful, and when it goes off. Seen through the same Camera as 3D Objects, so it lines up with them in a Stack.

## Settings

- **Look**: What kind of blast. Fireball is bright flame and dark smoke. Smoky blast is mostly thick dark smoke. Dust burst is a cloud of dust with no fire. Custom lets you choose. Choices: Fireball; Smoky blast; Dust burst; Custom. Starts as Fireball.
- **Size**: How big the explosion is. 1 fills the view next to a default 3D Object. Starts at 1. Goes from 0.2 to 4.
- **Power**: How violent it is: a fiercer, faster, bigger fireball. Lower is a small puff. Starts at 1. Goes from 0.3 to 2.
- **Go off at**: The second the explosion goes off. Before it the picture is empty. With Loop on it goes off again every loop. Starts at 0.5 seconds. Goes from 0 to 600.
- **Position X**: Where it goes off: left and right. 0 is the middle. Starts at 0. Goes from -4 to 4.
- **Position Y**: How high it goes off. -1 is the floor, where a default 3D Object stands. Starts at -0.4. Goes from -1 to 4.
- **Position Z**: Toward or away from the camera (away is positive). Starts at 0. Goes from -4 to 4.
- **Quality**: How finely the air is calculated. Phone-friendly (about 40 cells across) plays in real time on a phone. Normal (64) and High (96) look finer and swirlier but are slower to calculate. Choices: Phone-friendly; Normal; High. Starts as Phone-friendly.
- **Loop seam** _(advanced)_: What happens when Loop brings you back to the start. Blend: whatever smoke is left fades away over the last moments, then the explosion goes off again. Start over: it vanishes at once. No effect with Loop off. Choices: Blend; Start over. Starts as Blend.
- **Simulation**: Live calculates the explosion as you play, one step per frame. Use cache plays back a stored calculation (pressing Cache simulation in the panel switches to it for you): smooth even for heavy scenes, and the camera can still move. If the explosion has changed since, it shows live again until you cache again. Choices: Live; Use cache. Starts as Live.
- **Smoke linger** _(advanced)_: How long the smoke cloud hangs around before it fades. Higher stays longer. Starts at 1. Goes from 0.2 to 4.
- **Rise** _(advanced)_: How strongly the hot cloud lifts. Higher gives a taller mushroom. Starts at 1. Goes from 0 to 3.
- **Swirl** _(advanced)_: How much the cloud rolls and billows. 0 is smooth. Starts at 1. Goes from 0 to 3.
- **Flash brightness** _(advanced)_: How bright the flash is in the first moment. 0 is no flash. Starts at 1. Goes from 0 to 3.
- **Sparks** _(advanced)_: Hot specks that fly out and fall. 0 is none. Starts at 1. Goes from 0 to 1.2.
- **Flame color**: The color of the flame: natural orange, blue, green, purple, or pick Your own colors to choose a Core color and an Edge color. Choices: Natural; Blue; Green; Purple; Your own colors. Starts as Natural.
- **Core color**: The color in the hottest middle of the flame. A color, starting at #ffcc40.
- **Edge color**: The color at the tips and edges of the flame. A color, starting at #ff4d0a.
- **Fire**: How much flame. 0 is smoke only. Starts at 1. Goes from 0 to 2.
- **Smoke**: How much smoke. Starts at 1. Goes from 0 to 2.
- **Smoke color** _(advanced)_: The color of the smoke. A color, starting at #1f1d1c.
- **Lights the scene**: Inside a 3D Scene, the side of each 3D Object that faces the explosion glows warm and flickers with the flames; the closer it is, the brighter. Smoke and fog alone give no light. Switch it off for an unlit scene. A switch, on to start with.
- **Push** _(advanced)_: How hard the explosion throws Physics objects away (when wired into a Physics node). 0 pushes nothing, 3 is a very hard shove. Starts at 1. Goes from 0 to 3.
- **Hide behind** _(advanced)_: Show a socket where you wire the Depth of a 3D Object (made with the same Camera). Objects in front then cover the explosion. A switch, off to start with.
- **Light azimuth** _(advanced)_: Left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Light from camera** _(advanced)_: When the wired camera knows the light of the room (the World AR Camera), use it instead of the light above. A switch, on to start with.
- **Ambient light** _(advanced)_: Starts at 0.35. Goes from 0 to 1.

## Wires in

- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Things in blast](../wires/model.md) _(optional)_: A real 3D model made of meshes. Takes several wires.
- [Hide behind (Depth)](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Depth](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.
- [Blast](../wires/blast.md): An explosion: where and when it goes off, how big and how hard it pushes.
- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Known limitations

Normal and High quality need a real graphics card to play in real time. Use Cache simulation for heavy scenes.

The smoke fades out near the sides and top of its invisible box, so strong wind pushes it into that fade.

## Connect next

- [Physics](physics.md)
- [Smoke & Fire 3D](smoke-fire-3d.md)
- [Liquid 3D](liquid-3d.md)
- [3D Object](object-3d.md)
- [Cache / Bake](cache.md)

## See it working

These templates use it. Open one and press play.

- **Explosion in your footage** (template): Drop in a clip you filmed while moving, press Track on Camera Tracker, and an explosion goes off on the floor of your shot, lighting it and throwing shadows.
