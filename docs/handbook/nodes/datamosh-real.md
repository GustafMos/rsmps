# Codec Datamosh

_Filter_

A real datamosh: the picture is compressed with a real video codec, the compressed stream is damaged on purpose and decoded again.

## How to use

1. It already works on its own. To feed it, wire a picture into Image.
2. Change Damage, Remove keys and Cut sensitivity in the panel until it looks right. Remove keys: Cuts are found by comparing each frame with the one before. A dissolve is not a cut: list its frame by hand.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## In more detail

A real datamosh: the picture is compressed with a real video codec, the compressed stream is damaged on purpose and decoded again. Removed key frames make a new shot drag the old shot’s pixels around; a repeated frame makes the picture bloom in the direction it moves. It has to be moshed once (the Mosh button): until then the picture passes through unchanged, afterwards the stored result plays and the nodes before it cost nothing. Needs motion, and for key frame removal a cut: put two clips after each other before this node.

## Settings

- **Damage**: Remove key frames: at a cut the new shot’s motion is applied to the old shot’s picture. Bloom: one frame is repeated, so its motion is applied again and again. Choices: Remove key frames; Bloom; Both. Starts as Remove key frames.
- **Remove keys**: Cuts are found by comparing each frame with the one before. A dissolve is not a cut: list its frame by hand. Choices: At cuts; At listed frames; Cuts and listed frames. Starts as At cuts.
- **Cut sensitivity**: Higher finds softer cuts, and fast motion may then count as one. After moshing, the panel says how many were found. Starts at 0.5. Goes from 0 to 1.
- **Frames**: Frame numbers as the transport shows them, separated by commas or spaces, for example 25, 49. The key frame of each is left out. Text.
- **Key frame every**: 0 = only the first frame is whole, the damage never heals. Otherwise the picture snaps back to the real frame this often. Starts at 0. Goes from 0 to 2000, whole numbers only.
- **Bloom starts**: After each removed key: the first motion of the new shot is the one that is repeated, the classic look. Choices: After each removed key; At one frame. Starts as After each removed key.
- **Bloom at frame**: The frame that is repeated, as the transport counts. Pick one with clear motion: a frame where nothing moves blooms into nothing. Starts at 12. At least 1.
- **Bloom repeats**: How many times the frame is repeated. The repeats take the place of the frames after it, so the length stays the same. Starts at 12. Goes from 0 to 600, whole numbers only.
- **Compression**: 0 = clean video, 1 = starved: coarse blocks that smear visibly. The coarseness is part of the look. Starts at 0.5. Goes from 0 to 1.
- **Longest side**: The video is compressed at most this large and enlarged again afterwards. Every frame is compressed and decoded once, so this is what it costs; smaller also gives larger blocks. Starts at 1280. Goes from 16 to 4096, whole numbers only.

## Wires in

- [Image](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Datamosh Span](datamosh.md)
- [Pixel Sort](pixel-sort.md)
- [Digital Glitch](glitch.md)
