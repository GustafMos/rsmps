# Person Mask

_Mask_

Cuts the people out of a video or your live camera and gives you a mask of them. On Quality Fast it keeps up with a live camera on a computer or a phone; Better is cleaner but slower.

## How to use

1. Wire a video or a camera into Video or camera. The viewer shows the person cut out on a see-through background.
2. Gaps in an arm or bits of background showing? Set Quality to Better. If the edge is too rough or too soft, change Edge snap and Edge softness.
3. Wire Person (the mask) into Mix, Layer or any mask input to put something behind or only on the person. Wire Person cut out to use the cut-out picture itself.

## Needs to be wired

- **Video or camera** _(needed)_: The video or live camera to find people in.

## In more detail

Finds the people in a video or live camera and gives you a mask of them (1 = person), fast enough to follow you live. Wire the camera in and the person is cut out right away. It runs on your own device (nothing is uploaded). For anything that is not a person, or a finer cut on a still picture, use AI Mask.

## Settings

- **Quality**: Fast is a tiny model (250 KB) that keeps up with almost anything. Better is a bigger one (16 MB, loaded the first time you pick it) that should leave fewer gaps and stray patches, but works harder, so live video can run slower. Choices: Fast; Better. Starts as Fast.
- **Edge snap**: How closely the edge follows the real edge of the person in the picture. Higher is sharper; 0 is the model as it is. Starts at 0.6. Goes from 0 to 1.
- **Edge softness**: Blurs the edge of the cut-out a little. Starts at 1 pixels. Goes from 0 to 100.
- **Invert**: Everything except the person. A switch, off to start with.
- **Hold picture** _(advanced)_: On a live source the picture waits a few frames for this tracker, so its result fits the movement. Off: the picture is never late and the result trails a little. A switch, on to start with.
- **Steady** _(advanced)_: Calms flickering edges and bridges brief holes in the person. Movement is followed at once. 0 is the model as it is. Starts at 0.6. Goes from 0 to 1.
- **Fill holes** _(advanced)_: Fills gaps inside the person up to this share of their size. Keep it small so a real gap, like an arm on a hip, stays open. 0 is off. Starts at 0.03. Goes from 0 to 1.

## Wires in

- [Video or camera](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Person](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).
- [Person cut out](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [AI Mask](ai-mask.md)
- [Subject Mask](subject-mask.md)
- [Camera In](camera-in.md)
