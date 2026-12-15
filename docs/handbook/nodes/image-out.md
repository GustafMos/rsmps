# Output

_Output_

Where the picture goes: save a file (picture, video, GIF, sprite sheet), and more files from the same picture with the Send to list.

## How to use

1. Wire a picture into Image.
2. Send to starts with Save a file. Pick what it saves in the panel (picture, video, GIF).
3. Tap + Add a destination for more files from the same picture, or a Display to show it full screen on a projector. Each row has its own switch.
4. Press Export for the files, or Start on the Display row to open its window.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## Settings

- **Include in export**: Untick to skip this output when exporting everything. You can still export it on its own. A switch, on to start with.
- **Send to**: More files made from the same picture, besides the first row (Save a file). Edit it in the panel: + Add a destination.
- **File name**: Tokens: {name} {index} {width} {height} {frame}. Text, starting as "{name}".
- **Export as**: Choices: Auto; Still image; Image sequence; Video; Sprite sheet; Print sheets. Starts as Auto.
- **Frame**: Aspect ratio presets keep the project short side, so the look and pixel size stay the same. Choices: Project canvas; 16:9; 9:16; 1:1; 4:3; 3:4; 4:5; 2:3; 21:9; Custom size. Starts as Project canvas.
- **Orientation**: One-click horizontal / vertical switch: swaps width and height when they disagree. Choices: As is; Landscape; Portrait. Starts as As is.
- **Frame width**: Starts at 1920. Goes from 1 to 16384, whole numbers only.
- **Frame height**: Starts at 1080. Goes from 1 to 16384, whole numbers only.
- **Pixel size** _(advanced)_: Render the whole graph on a grid this many times coarser, then enlarge with hard pixels. 4 on a 1920×1080 frame = 480×270 art pixels. The frame is rounded to a multiple of this. Starts at 1. Goes from 1 to 20, whole numbers only.
- **Art size** _(advanced)_: Export at art size, no enlargement. Sequences and sprite sheets: deliver the small native-resolution frames, e.g. for game engines. A switch, off to start with.
- **Image fit** _(advanced)_: What to do when the image arriving here is not the frame size (media-driven graphs). Choices: Auto; None; Fill; Fit; Stretch. Starts as Auto.
- **Crop anchor** _(advanced)_: Choices: Center; Top; Bottom; Left; Right. Starts as Center.
- **Image format**: Grouped by use. PNG, WebP and JPEG (and AVIF where your browser can write it) come from the browser; QOI, TIFF, TGA, BMP, OpenEXR, Radiance HDR, 16-bit TIFF, ICO and PPM are written by the app itself in every version; DPX and JPEG 2000 need the FFmpeg add-on of the desktop app. OpenEXR and Radiance HDR are written linear (the sRGB curve removed) and keep values above 1.0, which only graphs that produce high-range values have; everything else is 8-bit. JPEG, BMP, PPM and Radiance HDR have no transparency: the picture is placed over black. Choices: PNG; WebP; JPEG; AVIF; QOI; TIFF; TGA; BMP; OpenEXR; Radiance HDR; TIFF 16-bit; DPX; ICO icon; PPM; JPEG 2000. Starts as PNG.
- **Quality**: Starts at 0.92. Goes from 0.1 to 1.
- **For**: A starting point for where the video goes; it replaces the codec, bitrate and All key frames below (pick General to set them yourself). VJ software: DXV-compatible when the desktop app has an FFmpeg with a DXV encoder, else ProRes-compatible 422 HQ, else H.264 with every frame a key frame (then convert it with Resolume Alley for the best playback, or choose HAP yourself if your VJ software supports it: the preset never picks HAP). Editing: ProRes-compatible 422 HQ, else all key frames. Web / social: H.264 with audio as AAC. What was really used is listed in the export notes. Animated GIF, PNG, WebP and AVIF are never replaced by a preset: the codec you pick is the file you get. Choices: General; VJ software; Editing; Web / social. Starts as General.
- **Video codec**: Formats tagged "needs FFmpeg add-on" are written by the FFmpeg add-on of the desktop app and appear enabled only when your FFmpeg has the encoder; HAP, Motion JPEG, PNG and Uncompressed MOV, GIF and Animated PNG are written by the app itself in every version. The list is grouped by use. Names such as ProRes, DXV, DNxHR and CineForm are trademarks of their owners: -compatible files follow the format but are written by FFmpeg, not by that company software. DXV-compatible is the format Resolume plays natively (no transparency, large files, about 1 byte per pixel per frame, sizes padded to even numbers): test your file in Resolume before a show. ProRes-compatible 422 HQ is the safe alternative. H.264, H.265, VP9 and AV1 work everywhere. Choices: H.264 MP4; H.265 MP4; VP9 WebM; AV1 MP4; DXV-compatible; HAP; HAP Alpha; HAP Q; Motion JPEG MOV; ProRes-compatible Proxy; ProRes-compatible LT; ProRes-compatible 422; ProRes-compatible 422 HQ; ProRes-compatible 4444; ProRes-compatible XQ; DNxHR-compatible LB; DNxHR-compatible SQ; DNxHR-compatible HQ; DNxHR-compatible HQX; DNxHR-compatible 444; CineForm-compatible; CineForm-compat. alpha; Animation alpha MOV; PNG MOV lossless; Uncompressed MOV; FFV1 MKV lossless; UT Video AVI; Uncompressed 10-bit; Uncompressed RGBA AVI; H.264 FFmpeg quality; H.264 all-intra; H.265 FFmpeg quality; H.265 all-intra; AV1 FFmpeg quality; WebM VP9 with alpha; Animated GIF; Animated PNG; Animated WebP; Animated AVIF; VP8 WebM; MPEG-2 MPG; MPEG-4 AVI. Starts as H.264 MP4.
- **Auto bitrate** _(advanced)_: Measures how much the picture needs from the first frames of the export: busy pictures (grain, dither, analog noise) get more, calm ones less. The value used is shown in the progress line while exporting. Turn it off to set the bitrate yourself. Applies to the built-in MP4 and WebM codecs; formats written by FFmpeg use the Bitrate value. A switch, on to start with.
- **Bitrate Mbps** _(advanced)_: Used when Auto bitrate is off, and by formats written by FFmpeg. Starts at 12. Goes from 0.5 to 200.
- **All key frames** _(advanced)_: Every frame is stored whole. Use it for loops played in VJ software such as Resolume or for editing: the clip then loops and scrubs frame-exactly. Files get much larger, so raise the bitrate (3 to 5 times). Only for the built-in MP4 and WebM codecs. A switch, off to start with.
- **HAP quality** _(advanced)_: Fast compresses on the GPU in about a millisecond per frame. Better refines every block on the CPU: a little sharper, but 100 to 300 times slower (minutes for a short 1080p clip). Choices: Fast; Better. Starts as Fast.
- **Smaller files** _(advanced)_: Second-stage Snappy compression: files are usually a third to a half smaller and still play on the GPU. Turn it off for the fastest playback on slow machines. A switch, on to start with.
- **GIF palette** _(advanced)_: Per frame: every frame gets its own best 256 colors (exact for pixel art, larger files). Shared: one palette for the whole clip (smaller, colors can shift between frames; needs memory for every frame). Choices: Per frame; Shared. Starts as Per frame.
- **GIF dither** _(advanced)_: None keeps flat colors crisp; Ordered is a regular pattern that stays still between frames; Diffusion is smoothest on photos but shimmers in motion. Choices: None; Ordered; Diffusion. Starts as Ordered.
- **GIF colors** _(advanced)_: Most colors one frame (or the shared palette) may use. Starts at 256. Goes from 2 to 256, whole numbers only.
- **GIF loops** _(advanced)_: 0 = loop forever. Any other number plays that many extra times and stops. Starts at 0. Goes from 0 to 100, whole numbers only.
- **Upscale ×**: Makes the saved file this many times bigger. 1 leaves the size alone. For speed, use a Render Scale node: the enlarge choice changes the look, not the speed. Starts at 1. Goes from 1 to 16, whole numbers only.
- **Enlarge with** _(advanced)_: How the extra pixels are made. Sharp pixels keeps hard square pixels (best for pixel art). Smooth blends neighbours (bilinear). Soft is a smoother curve that keeps more detail (Catmull-Rom). Choices: Sharp pixels; Smooth; Soft. Starts as Sharp pixels.
- **Sheet columns** _(advanced)_: 0 = auto. Starts at 0. Goes from 0 to 64, whole numbers only.
- **Sheet padding** _(advanced)_: Gap between cells, texels. Starts at 0. Goes from 0 to 64, whole numbers only.
- **Sheet layout** _(advanced)_: Grid uses Sheet columns (0 = about square). Packed places the frames tightly with a deterministic shelf packer; combine it with Trim frames. Choices: Grid; Single row; Single column; Packed. Starts as Grid.
- **Trim frames** _(advanced)_: Cut away transparent borders. The offset is written to the metadata, so engines and Sprite Sheet put the frame back where it was. A switch, off to start with.
- **Extrude** _(advanced)_: Repeat the edge pixels of every frame this many texels outward, so texture filtering cannot pull in a neighboring frame. Starts at 0. Goes from 0 to 16, whole numbers only.
- **Power of two** _(advanced)_: Round every sheet up to 2, 4, 8 ... 1024 texels per side. A switch, off to start with.
- **Max sheet size** _(advanced)_: 0 = no limit. Otherwise frames that do not fit start another page: name_1.png, name_2.png ... Starts at 0. Goes from 0 to 16384, whole numbers only.
- **Metadata** _(advanced)_: Written next to the PNG. Generic JSON holds frame rectangles, durations, trim offsets, pivot and animation tags; Godot and Unity read it (see docs/GAME_ASSETS.md). Choices: Generic JSON; Aseprite JSON; TexturePacker JSON; CSS sprites; None. Starts as Generic JSON.
- **Sheet from** _(advanced)_: Each clip: one sheet per batch item holding its frames. All batch items: ONE sheet holding every item, one animation tag per item. Choices: Each clip; All batch items. Starts as Each clip.
- **Animation name** _(advanced)_: Name of the animation tag. Empty = the source file name. Text.
- **Write pivot** _(advanced)_: A switch, off to start with.
- **Pivot** _(advanced)_: Origin of every frame in the metadata: x right, y down, 0..1 of the original frame. Bottom center is 0.5, 1. Two numbers, starting at 0.5 and 1 of the picture size (0 to 1). Each goes from 0 to 1.
- **For** _(advanced)_: Starting points for a game engine: a preset overrides the sheet layout, power of two, padding, extrude, trim, bleed and metadata fields it lists (pick Generic to set them yourself). Files are PNG with straight alpha. See docs/GAME_ASSETS.md for what each one sets. Choices: Generic; Godot; Unity; GameMaker; RPG Maker; Web. Starts as Generic.
- **Bleed color** _(advanced)_: Under fully transparent pixels write the nearest opaque color instead of black. Stops dark fringes when an engine filters the texture. PNG only; the file is written with straight alpha. A switch, off to start with.
- **Paper** _(advanced)_: Choices: A4; A3; Letter; A5; Legal. Starts as A4.
- **Orientation** _(advanced)_: Choices: Portrait; Landscape. Starts as Portrait.
- **DPI** _(advanced)_: Starts at 300. Goes from 72 to 600, whole numbers only.
- **Frames across** _(advanced)_: 0 = auto. Starts at 3. Goes from 0 to 63, whole numbers only.
- **Frames down** _(advanced)_: 0 = auto. Starts at 4. Goes from 0 to 63, whole numbers only.
- **Frame width mm** _(advanced)_: Used when both across and down are 0. Starts at 50. Goes from 8 to 400.
- **Margin mm** _(advanced)_: Starts at 10. Goes from 5 to 40.
- **Gutter mm** _(advanced)_: Gap between frames; the + registration marks live here. Starts at 5. Goes from 3 to 20.
- **Frame guide** _(advanced)_: Choices: Full frames; Faded; Outlines only; Blank frames, marks only. Starts as Full frames.
- **Guide strength** _(advanced)_: Starts at 35 percent. Goes from 5 to 100, whole numbers only.
- **Output** _(advanced)_: Choices: PDF; PNG pages; PDF and PNG pages. Starts as PDF.
- **Every Nth frame** _(advanced)_: Starts at 1. Goes from 1 to 64, whole numbers only.
- **Picture style** _(advanced)_: Rotoscope sheets print the picture light enough that pencil or ink on top dominates. In the Scan tab, "Keep only what I drew" removes it again (blue by color; faint and outline by the original frame when it is wired in, else a threshold). Choices: Full; Rotoscope faint; Rotoscope outline; Rotoscope blue. Starts as Full.
- **Picture strength** _(advanced)_: Percent of the darkness of the picture that is printed (lower = lighter). Starts at 30 percent. Goes from 5 to 100, whole numbers only.
- **Outline color** _(advanced)_: Choices: Light gray; Non-photo blue. Starts as Light gray.
- **Boxes + numbers** _(advanced)_: A thin box and the frame number around every picture (blank sheets always have them). A switch, off to start with.
- **Paper layers** _(advanced)_: Each layer is printed as its own sheet set with the same frame boxes (foreground on one, background on another). The Scan tab keeps the layers apart and stacks them back with alpha. Starts at 1. Goes from 1 to 8, whole numbers only.
- **Picture on** _(advanced)_: Choices: Picture on layer 1 only; Picture on every layer. Starts as Picture on layer 1 only.
- **Layout** _(advanced)_: Flipbook and zine pages are print-only: they carry no scan markers. Choices: Grid; Flipbook; 8-page zine. Starts as Grid.
- **Binding side** _(advanced)_: Choices: Left; Right; Top. Starts as Left.
- **Binding mm** _(advanced)_: Starts at 10. Goes from 4 to 30.
- **Thumb index** _(advanced)_: A switch, off to start with.
- **Duplex** _(advanced)_: Print double-sided (flip on the long edge; short edge for top binding). The book reads both ways. A switch, off to start with.
- **Print as** _(advanced)_: Choices: Sheets; Ink plates; Pen plotter SVG. Starts as Sheets.
- **Inks** _(advanced)_: Plates / plotter pens. A picture that already has this many colors keeps them exactly; anything else is reduced by k-means. 1 pen = dark pixels only. Starts at 3. Goes from 1 to 8, whole numbers only.
- **Hatch fill** _(advanced)_: Fill the traced shapes with parallel pen lines. A switch, off to start with.
- **Hatch mm** _(advanced)_: Starts at 1. Goes from 0.3 to 5.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).

## Wires out

Nothing comes out: this node is an end point (it shows or saves what it gets).

## Connect next

- [Audio Output](audio-out.md)

## See it working

These templates use it. Open one and press play.

- **Pixel art with dither** (template): A soft gradient turned into chunky pixels and a 16-color dither. Swap the generator for your picture.
- **Retro green plasma** (template): Scrolling noise in the four greens of a handheld, with scanlines. Loops exactly.
- **Pixel art on a CRT** (template): Your pixel art or clip, cleaned and shown on a curved arcade monitor.
