# AI Depth

_Composite_

Real depth from a neural model that runs on your own GPU, nothing is uploaded.

## How to use

1. Wire a picture into Picture.
2. For finer depth set Model to Large (a 352 MB download); for a face close to the camera set Passes to Two and raise Near range. Change Model size, Every N frames and Smoothing in time in the panel until it looks right. Every N frames: Run the model on every Nth frame and blend the frames in between. 2 to 4 is fine for slow footage and much faster.
3. Its outputs are Depth, Preview and Mask (near = white): wire the ones you need into the nodes that use them.

## Needs to be wired

- **Picture** _(needed)_: Wire a picture here.

## In more detail

Real depth from a neural model that runs on your own GPU, nothing is uploaded. Press Estimate depth once: it walks the clip, keeps the depth steady from frame to frame and stores it with the project. White = near, like Depth from Image, so it plugs into Image to Splats, Defocus, Depth Slice and Image to 3D. Needs a model you download yourself (Plugins, AI models): Small is 50 MB, Large is 352 MB and keeps much finer detail. Until it has run, the node shows the quick Depth from Image guess.

## Settings

- **Model**: Large keeps thin things and hard outlines (spokes, struts, fingers) far better. It is a 352 MB download, several times slower, and needs a computer with a graphics card. Choices: Small, fast; Large, fine detail. Starts as Small, fast.
- **Model size**: Long side of the picture given to the model. 392 is fastest, 518 is what the models were trained at, 700 adds fine detail and is slower, 1036 is finest and much slower. The Large model uses the nearest of 364, 518, 728 and 1036. Choices: 392 px, fast; 518 px, balanced; 700 px, detailed; 1036 px, finest. Starts as 518 px, balanced.
- **Passes**: For a close subject in front of a deep background (a face near the camera). Two runs the model once more on the near part alone, Three also on the middle distance, so each gets its own full look. Each pass adds about one model run per frame. Choices: One; Two, near again; Three, + middle. Starts as One.
- **Every N frames**: Run the model on every Nth frame and blend the frames in between. 2 to 4 is fine for slow footage and much faster. Starts at 1. Goes from 1 to 30, whole numbers only.
- **Smoothing in time**: Blends each frame with its neighbors so depth does not shimmer. It backs off where a pixel changes fast (moving edges). The overall near-to-far range is always kept steady across the clip. Starts at 0.5. Goes from 0 to 1.
- **Detail**: High detail also runs the model on overlapping parts of the picture, each at the full Model size, and lays their fine detail (hair, fingers, wires) over the whole-picture result. High is 4 more model runs per frame, Very high is 9 more, and the stored depth is 1.6 or 2.4 times larger per side. It helps most when the picture is larger than the Model size. Choices: Standard; High, 2 x 2 tiles; Very high, 3 x 3 tiles. Starts as Standard.
- **Near range**: Gives the near subject more of the black to white range and squeezes what is behind it, so a face is not nearly flat in a deep scene. 0 is off. It does not re-run the model; press Estimate depth once if the result was made before this setting existed. Starts at 0. Goes from 0 to 1.
- **Edge detail**: Moves the soft edges of the depth onto the edges of the picture, so outlines are crisp and sit where the picture has them. 0 is off: the plain enlarged depth. It never copies the picture into the depth, and changing it does not re-run the model. Starts at 1. Goes from 0 to 1.
- **Edge reach**: How far Edge detail looks for the matching edge of the picture, as a share of the long side. Raise it when edges are still soft or sit beside the outline, lower it when small parts take the depth of what is behind them. Starts at 1 percent. Goes from 0.2 to 4.
- **Near level**: Output value of the nearest depth. Move both levels toward each other for a shallower scene. Changing it does not re-run the model. Starts at 1. Goes from 0 to 1.
- **Far level**: Output value of the farthest depth. Starts at 0. Goes from 0 to 1.
- **Invert**: Black = near. A switch, off to start with.

## Wires in

- [Picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

- [Depth](../wires/image.md): A picture (one frame of a picture or video).
- [Preview](../wires/image.md): A picture (one frame of a picture or video).
- [Mask (near = white)](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).

## Known limitations

Needs a 50 MB model that you download once in the app.

The command line cannot run the AI model. It uses a result you already made in the app.

## Connect next

- [Depth from Image](depth-estimate.md)
- [Depth Remap](depth-convert.md)
- [Depth Slice](depth-slice.md)
