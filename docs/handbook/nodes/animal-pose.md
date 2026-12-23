# Animal Pose

_Detect & Track_

Finds a cat, a dog or another four-legged animal in a video, live camera or picture and shows its skeleton, every leg down to the paws. It works best seen from the side.

## How to use

1. Wire a video, a camera or a picture into Video or camera. A skeleton appears on the animal.
2. If it jumps about, raise Steady tracking. If it lags behind quick moves, lower it.
3. To draw on the animal, follow it or cut it out, wire Animals into Region Overlay, Trails, Track or Crop. Wire Animal pose into a 3D Animal to make a 3D animal copy the moves.
4. For only the lines on a see-through background, use the Animal drawing output. Line color, Line width and Soft lines under Drawing change how they look.

## Needs to be wired

- **Video or camera** _(needed)_: The video, live camera or picture to look for animals in.

## In more detail

Finds cats, dogs and other four-legged animals in a video, live camera or picture, and draws their skeleton: eyes, nose, neck, tail, and each leg to the paw. Wire Animals into Region Overlay, Trails or Track to draw, follow or crop the animal.

## Settings

- **Animals**: Which animals to look for. "All four-legged" also finds horses, cows, sheep, bears, elephants, zebras and giraffes. Choices: All four-legged; Cats only; Dogs only. Starts as All four-legged.
- **How many**: How many animals to follow at once. Starts at 1. Goes from 1 to 4, whole numbers only.
- **Steady tracking**: Higher takes out the shaking but follows quick moves a little later. 0 is off. Starts at 0.5. Goes from 0 to 1.
- **Draw skeleton**: Shows the skeleton on the picture. Turn off to see the plain picture; the Animals output is the same either way. A switch, on to start with.
- **Line color**: Tints the skeleton lines. White keeps the colors: head yellow, back teal, front legs blue, back legs pink. A color, starting at #ffffff.
- **Line width**: How thick the skeleton lines are. 1 is normal. Starts at 1. Goes from 0.25 to 4.
- **Soft lines**: Makes the edges of the lines soft and blurry. 0 is crisp. This is only how the lines look; it does not change the tracking. Starts at 0. Goes from 0 to 1.
- **Detection interval**: While playing, the animal finder looks for animals on every this-many pictures; in between the skeleton just follows the animal. Higher is smoother on a slow computer but notices a new animal later. 1 looks at every picture. Paused and exported pictures always look fully. Starts at 6. Goes from 1 to 30, whole numbers only.
- **Min confidence**: How sure the finder must be that it sees an animal. Raise it if it finds animals that are not there; lower it if it misses real ones. Starts at 0.4. Goes from 0 to 1.
- **Hold picture** _(advanced)_: On a live source the picture waits a few frames for this tracker, so its result fits the movement. Off: the picture is never late and the result trails a little. A switch, on to start with.

## Wires in

- [Video or camera](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Animal pose](../wires/animal.md): Animal poses found in the picture (where the head, legs and tail are), for a 3D Animal to copy.
- [Animals](../wires/regions.md): Areas found in the picture (such as faces or objects), each with a box.
- [Picture with skeleton](../wires/image.md): A picture (one frame of a picture or video).
- [Animal drawing](../wires/image.md): A picture (one frame of a picture or video).

## Known limitations

2D only: positions in the picture, with no depth.

Works best from the side. Fur hides joints, so elbows and knees are guesses.

Animals that are small, curled up or mostly hidden may be missed.

The command line cannot run it: it finds no animals there.

## Connect next

- [3D Animal](animal-3d.md)
- [Body Pose](body-pose.md)
- [Region Overlay](region-overlay.md)
- [Region Trails](region-trails.md)
- [Tracker](track.md)
- [Camera In](camera-in.md)

## See it working

These templates use it. Open one and press play.

- **Cat copies a cat** (template): A 3D cat copies the moves of a real cat or dog. Drop your own cat video or photo on the Media In node.
