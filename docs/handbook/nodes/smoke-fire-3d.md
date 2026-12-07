# Smoke & Fire 3D

_Fire, Smoke & Water_

Fire and smoke that really flows: flames flicker and lick upward, smoke billows, rises and drifts in the wind. It shows a campfire as soon as you add it, with nothing wired.

## How to use

1. Add it. A small campfire already burns on the floor (y = -1, where a default 3D Object stands). Pick a Look: Campfire, Torch, Smoke column, Steam or Chimney smoke. Size makes it bigger, Amount is how much fuel it burns.
2. Wind strength blows it sideways; Wind direction says where to (0 = to the right, 90 = away from the camera). Source X and Source Z move where it burns. Quality sets how finely the air is simulated: Phone-friendly is light enough for real time.
3. To see it from another angle, wire a Camera into Camera. To put it behind or in front of 3D Objects, put them in a Stack with the same Camera. In the Advanced settings a switch adds a socket: wire a 3D Object's Depth into it and objects in front cover the smoke.
4. It is calculated live, one step per frame, and starts again every loop. For a heavy scene press "Cache simulation" in the panel, then set Simulation to Use cache for smooth playback; if you change the fire, press it again. Any result can also be baked with the Cache / Bake node.

## In more detail

Real-time 3D fire, smoke and steam. Add it and a small campfire burns on the floor, with smoke rising from it. Pick a Look (Campfire, Torch, Smoke column, Steam, Chimney smoke), blow wind through it, move the fire, make it bigger. Seen through the same Camera as 3D Objects, so it lines up with them in a Stack. Heavy scenes can be cached so they play smoothly.

## Settings

- **Look**: What is burning. Campfire is a wide flame with a little smoke. Torch is a thin tall flame. Smoke column is dark smoke with no flame. Steam is white and light. Chimney smoke is grey and narrow. Custom lets you choose the flame, smoke and size yourself. Choices: Campfire; Torch; Smoke column; Steam; Chimney smoke; Custom. Starts as Campfire.
- **Size**: How big the whole fire is. 1 is a small campfire next to a default 3D Object. Starts at 1. Goes from 0.2 to 5.
- **Amount**: How much it burns or smokes. Higher is a bigger, fiercer fire and thicker smoke. Lower is a small flame. Starts at 1. Goes from 0.2 to 2.
- **Wind**: How hard the wind blows it sideways. 0 is still air. Starts at 0. Goes from 0 to 4.
- **Wind direction**: 0 blows to the right, 90 away from the camera, 180 to the left, -90 toward the camera. Starts at 0 degrees. Goes from -180 to 180.
- **Source X**: Where it burns: left and right. 0 is the middle. Starts at 0. Goes from -4 to 4.
- **Source Z**: Where it burns: toward or away from the camera (away is positive). Starts at 0. Goes from -4 to 4.
- **Quality**: How finely the air is calculated. Phone-friendly (about 40 cells across) plays in real time on a phone. Normal (64) and High (96) look finer and swirlier but are slower to calculate. Choices: Phone-friendly; Normal; High. Starts as Phone-friendly.
- **Simulation**: Live calculates the fire as you play, one step per frame. Use cache plays back a stored calculation (press Cache simulation in the panel first): smooth even for heavy scenes, and the camera can still move. If the fire has changed since, it shows live again until you cache again. Choices: Live; Use cache. Starts as Live.
- **Rise** _(advanced)_: How strongly hot air lifts the flames and smoke. Lower is a lazy flame, higher is a roaring one. Starts at 1. Goes from 0 to 3.
- **Swirl** _(advanced)_: How much it twists and flickers. 0 is smooth and calm. Starts at 1. Goes from 0 to 3.
- **Cool-down** _(advanced)_: How fast the flame cools and goes out as it rises. Higher is a short flame, lower is a tall one. Starts at 1. Goes from 0.3 to 3.
- **Smoke darkness** _(advanced)_: How dark and thick the smoke looks. 0 is pale and thin, 2 is black and heavy. Starts at 1. Goes from 0 to 2.
- **Flame color** _(advanced)_: The color of the flame: natural orange, blue gas flame, green or purple. Choices: Natural; Blue; Green; Purple. Starts as Natural.
- **Box height** _(advanced)_: How tall the invisible box the fire lives in is (at Size 1). Smoke fades out at the top. Taller boxes use more cells. Starts at 3. Goes from 1 to 6.
- **Burning at start** _(advanced)_: On: the fire has been burning for a moment when the project starts, so the first picture already shows flames and smoke. Off: it starts from nothing. A switch, on to start with.
- **Flame**: How much flame. 0 is smoke only. Starts at 1. Goes from 0 to 2.
- **Smoke**: How much smoke comes off it. Starts at 0.5. Goes from 0 to 2.
- **Width** _(advanced)_: How wide the burning spot is, in scene units. Starts at 0.4. Goes from 0.1 to 1.5.
- **Smoke color** _(advanced)_: The color of the smoke. A color, starting at #33302e.
- **Hide behind** _(advanced)_: Show a socket where you wire the Depth of a 3D Object (made with the same Camera). Objects in front then cover the smoke and fire. A switch, off to start with.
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

- [Explosion 3D](explosion-3d.md)
- [Liquid 3D](liquid-3d.md)
- [Fog](fog-3d.md)
- [3D Object](object-3d.md)
- [Cache / Bake](cache.md)
