# AI Mask

_Mask_

Cuts out the thing you tap in the picture and gives you its mask, which you can wire into Mix, Layer or any mask input.

## How to use

1. Wire a picture or a clip into Picture. Download the AI Mask model once: press the button in the panel (21 MB, nothing is uploaded).
2. Select the node and tap the thing you want in the viewer. A green dot marks it and the cutout is tinted blue.
3. Missed a part or took too much? Switch Include points to Remove (or hold Alt) and tap what should not be included. Tap a dot to delete it. On a clip, press Track subject through clip: it follows the subject forwards and backwards from the frame you tapped on.
4. Wire Mask into Mix, Layer or Cutout to use it.

## Needs to be wired

- **Picture** _(needed)_: Wire a picture or a clip into Picture.

## In more detail

Tap the thing you want to cut out and get its mask (1 = what you chose). Select the node, then tap the picture in the viewer: a green dot adds, switch to Remove to take parts away. A neural model (SlimSAM, Apache-2.0) runs on your own GPU, nothing is uploaded; it is a 21 MB download you start yourself. On a clip, press Track subject through clip so the cutout follows the subject.

## Settings

- **Points**: [{ x, y (0..1), keep: boolean, frame? }]. Set by tapping the picture in the viewer.
- **Include points**: What a tap on the picture does. Keep adds the tapped thing to the cutout, Remove takes the tapped thing out. Hold Alt (or right-click) to use the other one for a single tap. Choices: Keep; Remove. Starts as Keep.
- **Edge snap**: How strongly the edge follows colour edges in the full-size picture. Starts at 0.6. Goes from 0 to 1.
- **Edge softness**: Starts at 0.5 pixels. Goes from 0 to 100.
- **Invert**: Everything except the chosen thing. A switch, off to start with.
- **Hold picture** _(advanced)_: On a live source the picture waits a few frames for this tracker, so its result fits the movement. Off: the picture is never late and the result trails a little. A switch, on to start with.

## Wires in

- [Picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).
- [Picture with mask](../wires/image.md): A picture (one frame of a picture or video).

## Known limitations

Needs a 21 MB model that you download once in the app.

## Connect next

- [Subject Mask](subject-mask.md)
- [Roto Paint](paint-mask.md)
