# Frame Interleave

_Time_

Weave two or more videos frame by frame: frame 1 from video 1, frame 2 from video 2, and so on (flicker film, A/B strobe).

## How to use

1. It already works on its own. To feed it, wire a picture into Sources.
2. Change Mode, Timing and Set project length in the panel until it looks right.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## In more detail

Weave two or more videos frame by frame: frame 1 from video 1, frame 2 from video 2, and so on (flicker film, A/B strobe). Either every source keeps running in step with the project, or every frame of every source is shown, which makes the result as long as all of them together. Wire order is the order of the sources. No sound: take it from one source or a Media Timeline.

## Settings

- **Mode**: Alternate: output frame n shows source (n mod count) at its own frame n (v1 f1, v2 f2, v1 f3 ...), the length is unchanged. Every frame: v1 f1, v2 f1, v1 f2, v2 f2 ... nothing is skipped. Choices: Alternate; Every frame. Starts as Alternate.
- **Timing**: Longer: every source frame is shown, so the result holds the frames of all sources. Keep the length: all sources show the same moment within a cycle (v1 f1, v2 f1, v1 f3, v2 f3 ...) and time moves at normal speed. Choices: Longer; Same length. Starts as Longer.
- **Set project length**: The whole project becomes the length of one source times the number of sources (and the hold). Needs "Length of one source". A switch, off to start with.
- **Source length**: Filled in from the first wired Media In. Used for the project length and as the point where sources wrap. 0 = follow the project length. Starts at 0 seconds. Goes from 0 to 36000.
- **Pattern**: How many frames in a row each source holds per cycle, one number per source: "2,1" = two frames of source 1, then one of source 2. Empty = 1 each. Text.
- **Hold**: Show each step for this many frames (shoot on twos = 2). Starts at 1. Goes from 1 to 100, whole numbers only.
- **Start offsets**: Frames each source starts later, one number per source: "0,12". Text.
- **Loop sources**: A source past its length starts over (otherwise it stays on its last frame). A switch, on to start with.
- **Blend**: 0 = hard cuts. Above 0 each picture is mixed with the previous one (one extra evaluation and pass per frame). Starts at 0. Goes from 0 to 1.
- **Fit to frame**: For sources of different sizes. Sources that already have the frame size are never copied. Choices: As is; Fit inside; Fill; Stretch. Starts as Fit inside.
- **Sources**: Number of wires. Kept up to date by the editor. Starts at 0. Goes from 0 to 4096, whole numbers only.
- **Project frames**: Kept up to date by the editor (used for the loop hint). Starts at 0. At least 0.

## Wires in

- [Sources](../wires/image.md) _(optional)_: A picture (one frame of a picture or video). Takes several wires.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Known limitations

Picture only: take the sound from one of the clips.

## Connect next

- [Echo](echo.md)
- [Frame Array](frame-array.md)
- [Frame Blend](frame-blend.md)
