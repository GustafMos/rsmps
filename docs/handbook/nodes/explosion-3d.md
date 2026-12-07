# Explosion 3D

_Fire, Smoke & Water_

An explosion that really flows: a flash and fireball, then a billowing smoke cloud that rolls up and fades, with sparks flying out. It plays as soon as you add it, with nothing wired.

## How to use

1. Add it. A fireball goes off half a second in, above the floor (y = -1, where a default 3D Object stands). Pick a Look: Fireball (bright flame and dark smoke), Smoky blast or Dust burst.
2. Go off at is the second it explodes. Size makes it bigger. Power makes it fiercer and faster. Position X, Y and Z move where it goes off.
3. To see it from another angle, wire a Camera into Camera. To put it with 3D Objects, put them in a Stack and give them the same Camera. In the Advanced settings one switch adds a socket: wire a 3D Object's Depth into it and objects in front cover the cloud.
4. It is calculated live, one step per frame, and starts again every loop. For a heavy scene press "Cache simulation" in the panel, then set Simulation to Use cache for smooth playback. Any result can also be baked into pictures with the Cache / Bake node.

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
- **Simulation**: Live calculates the explosion as you play, one step per frame. Use cache plays back a stored calculation (press Cache simulation in the panel first): smooth even for heavy scenes, and the camera can still move. If the explosion has changed since, it shows live again until you cache again. Choices: Live; Use cache. Starts as Live.
- **Smoke linger** _(advanced)_: How long the smoke cloud hangs around before it fades. Higher stays longer. Starts at 1. Goes from 0.2 to 4.
- **Rise** _(advanced)_: How strongly the hot cloud lifts. Higher gives a taller mushroom. Starts at 1. Goes from 0 to 3.
- **Swirl** _(advanced)_: How much the cloud rolls and billows. 0 is smooth. Starts at 1. Goes from 0 to 3.
- **Flash brightness** _(advanced)_: How bright the flash is in the first moment. 0 is no flash. Starts at 1. Goes from 0 to 3.
- **Sparks** _(advanced)_: Hot specks that fly out and fall. 0 is none. Starts at 1. Goes from 0 to 1.2.
- **Fire**: How much flame. 0 is smoke only. Starts at 1. Goes from 0 to 2.
- **Smoke**: How much smoke. Starts at 1. Goes from 0 to 2.
- **Smoke color** _(advanced)_: The color of the smoke. A color, starting at #1f1d1c.
- **Hide behind** _(advanced)_: Show a socket where you wire the Depth of a 3D Object (made with the same Camera). Objects in front then cover the explosion. A switch, off to start with.
- **Light azimuth** _(advanced)_: Left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Light from camera** _(advanced)_: When the wired camera knows the light of the room (the World AR Camera), use it instead of the light above. A switch, on to start with.
- **Ambient light** _(advanced)_: Starts at 0.35. Goes from 0 to 1.

## Wires in

- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Hide behind (Depth)](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Depth](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Smoke & Fire 3D](smoke-fire-3d.md)
- [Liquid 3D](liquid-3d.md)
- [3D Object](object-3d.md)
- [Cache / Bake](cache.md)
