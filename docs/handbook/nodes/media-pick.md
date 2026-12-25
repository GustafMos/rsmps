# Media Switcher

_Input_

Shows one picture out of many, chosen by a number.

## How to use

1. Add it. Without files it shows made-up pictures.
2. Add your pictures to Media, then drag Index to step through them.
3. Press Make depth maps in the Inspector for a depth map of every picture, wired in where one is used.
4. Wire Page Input Section into Index, so every section of a page shows the next one.

## In more detail

Holds a list of pictures or videos and shows the one a number asks for. Next is the one after it, so a passage can prepare what comes. With no files it shows made-up pictures. Make depth maps makes a depth map for each picture (a video: of its first frame).

## Settings

- **Media**: Your own files: drop them on the node or choose them here.
- **Index**: Which one: 0 is the first. It wraps around, and parts of a number are dropped. Starts at 0. At least -100000.
- **Without files**: What shows while no files are added. Depth maps match the made-up pictures, for a second switcher that feeds a Depth map input. Choices: Made-up pictures; Made-up depth maps. Starts as Made-up pictures.
- **Full resolution**: Off: files larger than the project frame are read at project size. A switch, off to start with.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Picture](../wires/image.md): A picture (one frame of a picture or video).
- [Next](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Page Input](page-input.md)
- [Depth Flight](depth-flight.md)
- [Media In](media-in.md)
- [Subject Points](subject-point.md)

## See it working

These templates use it. Open one and press play.

- **Fall through pictures** (template): Scroll down and fall through your pictures: cloud gathers, each turns sharp, and you fly through it into the next.
- **Live portfolio page** (template): A whole portfolio website you fall through: your name, your projects over the moving pictures, a page for each, a drifting index and an About page. Press Export website.
- **Two faces** (template): A website where a cloud of soft discs turns from one of your pictures into the next as you scroll. Press Export website.
