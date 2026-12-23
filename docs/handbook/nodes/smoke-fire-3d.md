# Smoke & Fire 3D

_Fire, Smoke & Water_

Fire and smoke that really flows: flames flicker and lick upward, smoke billows, rises and drifts in the wind. It shows a campfire as soon as you add it, with nothing wired.

## How to use

1. Add it. A small campfire already burns on the floor (y = -1, where a default 3D Object stands). Pick a Look: Campfire, Torch, Smoke column, Steam or Chimney smoke. Size makes it bigger, Amount is how much fuel it burns. Flame color changes the fire; Your own colors lets you pick a Core color (the hot middle) and an Edge color (the tips).
2. To put it among 3D Objects: right-click it and choose "Put in a 3D Scene". The fire then burns inside the scene: objects in front hide it, it hides what is behind it, and the scene's Camera and light are used. It also lights the 3D Objects near it with a warm flickering glow (switch "Lights the scene" off to stop that). (The older way still works: a Stack with the same Camera, and the Hide behind switch.)
3. To set something on fire: wire Points into "Burn from these points" (a Simulate Points cloud, or a model's skin from To Points), or right-click a node that makes points and choose "Set on fire". The campfire is then replaced: fire and smoke pour out of every point, where it is and as it moves. Bigger points burn more, brighter points burn hotter, and old points fade. The points must be inside the invisible box (2 wide at Size 1: raise Size for a bigger cloud). It is calculated live, one step per frame, and repeats every loop (Loop seam, under Quality, blends the end into the start). For a heavy scene press "Cache simulation" in the panel: it calculates every frame once and then plays from it; if you change the fire, press it again. In a project set to Live this happens by itself: a moment after you stop changing it, it caches in the background while everything else keeps playing, and shows a striped "Caching in the background" card until it is ready. Any result can also be baked with the Cache / Bake node.
4. Wind strength blows it sideways; Wind direction says where to (0 = to the right, 90 = away from the camera). Source X and Source Z move where it burns. Quality sets how finely the air is simulated: Phone-friendly is light enough for real time. To put things in the fire: select the fire and tick the objects standing in it (the list "Things in the fire"). The smoke and flames then flow round them instead of through them.

## In more detail

Real-time 3D fire, smoke and steam. Add it and a small campfire burns on the floor, with smoke rising from it. Pick a Look (Campfire, Torch, Smoke column, Steam, Chimney smoke), blow wind through it, move the fire, make it bigger. Seen through the same Camera as 3D Objects, so it lines up with them in a Stack. Heavy scenes can be cached so they play smoothly.

## Settings

- **Look**: What is burning. Campfire is a wide flame with a little smoke. Torch is a thin tall flame. Smoke column is dark smoke with no flame. Steam is white and light. Chimney smoke is grey and narrow. Custom lets you choose the flame, smoke and size yourself. Choices: Campfire; Torch; Smoke column; Steam; Chimney smoke; Custom. Starts as Campfire.
- **Size**: How big the whole fire is. 1 is a small campfire next to a default 3D Object. Starts at 1. Goes from 0.2 to 5.
- **Amount**: How much it burns or smokes. Higher is a bigger, fiercer fire and thicker smoke. Lower is a small flame. Starts at 1. Goes from 0.2 to 2.
- **Flame color**: The color of the flame: natural orange, blue, green, purple, or pick Your own colors to choose a Core color and an Edge color. Choices: Natural; Blue; Green; Purple; Your own colors. Starts as Natural.
- **Core color**: The color in the hottest middle of the flame. A color, starting at #ffcc40.
- **Edge color**: The color at the tips and edges of the flame. A color, starting at #ff4d0a.
- **Wind**: How hard the wind blows it sideways. 0 is still air. Starts at 0. Goes from 0 to 4.
- **Wind direction**: 0 blows to the right, 90 away from the camera, 180 to the left, -90 toward the camera. Starts at 0 degrees. Goes from -180 to 180.
- **Source X**: Where it burns: left and right. 0 is the middle. Starts at 0. Goes from -4 to 4.
- **Source Z**: Where it burns: toward or away from the camera (away is positive). Starts at 0. Goes from -4 to 4.
- **Quality**: How finely the air is calculated. Phone-friendly (about 40 cells across) plays in real time on a phone. Normal (64) and High (96) look finer and swirlier but are slower to calculate. Choices: Phone-friendly; Normal; High. Starts as Phone-friendly.
- **Loop seam** _(advanced)_: @@HINT@@. Choices: Blend; Start over. Starts as Blend.
- **Simulation**: Live calculates the fire as you play, one step per frame. Use cache plays back a stored calculation (pressing Cache simulation in the panel switches to it for you): smooth even for heavy scenes, and the camera can still move. If the fire has changed since, it shows live again until you cache again. Choices: Live; Use cache. Starts as Live.
- **Rise** _(advanced)_: How strongly hot air lifts the flames and smoke. Lower is a lazy flame, higher is a roaring one. Starts at 1. Goes from 0 to 3.
- **Swirl** _(advanced)_: How much it twists and flickers. 0 is smooth and calm. Starts at 1. Goes from 0 to 3.
- **Cool-down** _(advanced)_: How fast the flame cools and goes out as it rises. Higher is a short flame, lower is a tall one. Starts at 1. Goes from 0.3 to 3.
- **Smoke darkness** _(advanced)_: How dark and thick the smoke looks. 0 is pale and thin, 2 is black and heavy. Starts at 1. Goes from 0 to 2.
- **Box height** _(advanced)_: How tall the invisible box the fire lives in is (at Size 1). Smoke fades out at the top. Taller boxes use more cells. Starts at 3. Goes from 1 to 6.
- **Burning at start** _(advanced)_: On: the fire has been burning for a moment when the project starts, so the first picture already shows flames and smoke. Off: it starts from nothing. A switch, on to start with.
- **Flame**: How much flame. 0 is smoke only. Starts at 1. Goes from 0 to 2.
- **Smoke**: How much smoke comes off it. Starts at 0.5. Goes from 0 to 2.
- **Width** _(advanced)_: How wide the burning spot is, in scene units. Starts at 0.4. Goes from 0.1 to 1.5.
- **Smoke color** _(advanced)_: The color of the smoke. A color, starting at #33302e.
- **Lights the scene**: Inside a 3D Scene, the side of each 3D Object that faces the fire glows warm and flickers with the flames; the closer it is, the brighter. Smoke and fog alone give no light. Switch it off for an unlit scene. A switch, on to start with.
- **Hide behind** _(advanced)_: Show a socket where you wire the Depth of a 3D Object (made with the same Camera). Objects in front then cover the smoke and fire. A switch, off to start with.
- **Light azimuth** _(advanced)_: Left to right. Starts at -35 degrees. Goes from -180 to 180.
- **Light height** _(advanced)_: Starts at 40 degrees. Goes from -90 to 90.
- **Light from camera** _(advanced)_: When the wired camera knows the light of the room (the World AR Camera), use it instead of the light above. A switch, on to start with.
- **Ambient light** _(advanced)_: Starts at 0.35. Goes from 0 to 1.

## Wires in

- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.
- [Burn from these points](../wires/points.md) _(optional)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Things in the fire](../wires/model.md) _(optional)_: A real 3D model made of meshes. Takes several wires.
- [Hide behind (Depth)](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Depth](../wires/image.md): A picture (one frame of a picture or video).
- [3D Model](../wires/model.md): A real 3D model made of meshes.
- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Known limitations

Normal and High quality need a real graphics card to play in real time. Use Cache simulation for heavy scenes.

The smoke fades out near the sides and top of its invisible box, so strong wind pushes it into that fade.

The smoke does not flow around objects.

## Connect next

- [Simulate Points](simulate-points.md)
- [To Points](to-points.md)
- [Explosion 3D](explosion-3d.md)
- [Liquid 3D](liquid-3d.md)
- [Fog](fog-3d.md)
- [3D Object](object-3d.md)
- [Cache / Bake](cache.md)
