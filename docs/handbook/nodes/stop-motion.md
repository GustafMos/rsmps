# Stop Motion

_Input_

Builds a stop motion or time-lapse animation from single shots taken with a camera.

## How to use

1. Wire a Camera In (or any live picture) into Picture.
2. Open its settings and press Take picture for each frame, or Auto shoot for a time-lapse.
3. The shots play back as a looping animation. The previous shot shows faintly so you can line up the next.

## Needs to be wired

- **Picture** _(needed)_: The live camera picture to take shots from.

## In more detail

Make stop motion or a time-lapse: wire in a Camera In, press Take picture for each frame (or Auto shoot for a time-lapse), and the shots play back as a looping animation. Shows the previous shot faintly over the live picture so you can line up the next one. For a smooth hyperlapse put a Stabilize node after it.

## Settings

- **Shots**: Set it in the panel and watch what changes.
- **Show**: Automatic: the live picture while this node is selected, the animation otherwise. Or force one of them. Choices: Automatic; Live with onion skin; The animation. Starts as Automatic.
- **Frames per second**: How fast the animation plays. 6 to 12 looks like classic stop motion, 24 like film. Starts at 12 Hz. Goes from 1 to 60.
- **Onion skin**: Show the previous shot faintly over the live picture so you can line things up. A switch, on to start with.
- **Onion strength**: Starts at 0.4. Goes from 0 to 1.
- **Onion shots**: How many previous shots show through (each one fainter). Starts at 1. Goes from 1 to 3.
- **Shot size**: How large new shots are stored. Smaller shots use much less memory and storage: good for a long time-lapse with hundreds of shots. Choices: Full size of the camera; 1080 on the longer side; 720 on the longer side. Starts as Full size of the camera.
- **Auto shoot every**: Seconds between pictures when Auto shoot is running (time-lapse, hyperlapse). Handheld shots this far apart jump around: put a Stabilize node after this one and press Analyse to smooth them. Starts at 2 seconds. Goes from 0.2 to 600.
- **Stop after shots**: Auto shoot stops by itself after this many pictures. 0 = keep going until you stop it. Starts at 0. Goes from 0 to 9999.
- **Set project length**: The project (playback and export) becomes exactly as long as the animation, so it loops on it. If other nodes also set the length the longest one wins. A switch, on to start with.
- **Shoot view**: Text.

## Wires in

- [Picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Shots](../wires/number.md): A single number.
- [Shot](../wires/number.md): A single number.

## Connect next

- [Camera In](camera-in.md)
- [Stabilize](stabilize.md)
