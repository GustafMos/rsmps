# Dither

_Pixel Art_

Reduces an image to the wired palette with a dither pattern: ordered, pattern, palette-blend or error diffusion.

## How to use

1. Wire a picture into Image.
2. You can also wire a color list into Palette and a mask into Mask (optional).
3. Change Palette, Pixel size and Algorithm in the panel until it looks right.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **Image** _(needed)_: Wire a picture here.

## In more detail

Reduces an image to the wired palette with a dither pattern: ordered, pattern, palette-blend or error diffusion. Works on the pixel grid: after a (masked) Pixelate it follows that grid, and on a full-resolution image set Pixel size to dither in chunky, fast art pixels (e.g. footage + tracked mask -> Dither).

## Settings

- **Colors from**: Choices: Palette; Bits per color. Starts as Palette.
- **Bits per color**: Steps of red, green and blue: 5 is the 15-bit color of early 3D consoles, 3 is very coarse. Error diffusion methods use the Bayer 4x4 pattern here. Starts at 5. Goes from 1 to 8, whole numbers only.
- **Palette**: Used when none is connected. Used only when no palette is wired in. Wire a Palette node to use your own or an extracted one. Choices: PICO-8; Game Boy DMG; Sweetie 16; Endesga 32; DawnBringer 16; CGA 16; Grayscale 16; 1-bit Ink; Grayscale 4; Arne 16; Commodore 64. Starts as Sweetie 16.
- **Pixel size**: 0 = automatic: follow the incoming image (after a masked Pixelate the work happens on its pixel grid). Above 0 = work on a grid of this many px per art pixel, even on a full-resolution image. Chunky AND much faster, because the effect runs on the small grid and is scaled back up. Wire Pixelate's Pixel size in, or pick it under Same pixel size as..., to line effects up. Starts at 0 pixels. Goes from 0 to 256, whole numbers only.
- **Algorithm**: Choices: None · Nearest color; Ordered · Bayer 2×2; Ordered · Bayer 4×4; Ordered · Bayer 8×8; Ordered · Bayer 16×16; Ordered · Blue noise; Ordered · Cluster 4×4; Ordered · Cluster 8×8; Ordered · White noise; Pattern · Horizontal; Pattern · Vertical; Pattern · Diagonal; Pattern · Checkerboard; Pattern · Dot screen; Pattern · Crosshatch; Palette · Yliluoma; Diffusion · Floyd–Steinberg; Diffusion · False Floyd–Steinberg; Diffusion · Atkinson; Diffusion · Jarvis–Judice–Ninke; Diffusion · Stucki; Diffusion · Burkes; Diffusion · Sierra; Diffusion · Two-row Sierra; Diffusion · Sierra Lite; Diffusion · Shiau–Fan; Diffusion · Stevenson–Arce; Diffusion · Simple 2D; Diffusion · Riemersma. Starts as Ordered · Bayer 4×4.
- **Strength**: 0 = plain nearest color, 1 = full dithering. Starts at 1. Goes from 0 to 1.
- **Error amount**: Share of the quantisation error that is passed on. Below 1 reduces worm artifacts at the cost of tone accuracy. Starts at 1. Goes from 0 to 1.
- **Jitter**: Blue-noise threshold modulation. Breaks up worms and structured patterns in flat areas. Position-only, so it does not shimmer in video. Not used by serpentine / Riemersma. Starts at 0. Goes from 0 to 1.
- **Edge keep**: Stops error from spreading across strong edges of the source, keeping outlines crisp. Not used by serpentine / Riemersma. Starts at 0. Goes from 0 to 1.
- **Video stability**: Snaps source values to a coarse step (up to 15/255) before diffusing, so small frame-to-frame changes (noise, compression) give identical output instead of shimmering. All noise terms already depend on position only. Not used by serpentine / Riemersma. Starts at 0. Goes from 0 to 1.
- **Pattern scale**: Size of one pattern cell. 1 = one art pixel (one texel after Pixelate, or one grid cell when Pixel size is used). On other images it scales with the media. Always rounded to a whole number of texels, never below 1, so patterns stay even on coarse or fine render grids. Starts at 1 pixels. Goes from 1 to 64.
- **Color space**: Choices: OKLab; Linear RGB; RGB. Starts as OKLab.
- **Serpentine scan**: Alternate the scan direction each row. Exact but strictly sequential, so it is limited to 0.35 megapixels (Pixelate first); the default left-to-right scan runs in parallel at any size. A switch, off to start with.
- **Seed**: Starts at 0. Goes from 0 to 9999, whole numbers only.
- **Red**: A switch, on to start with.
- **Green**: A switch, on to start with.
- **Blue**: A switch, on to start with.
- **Alpha**: A switch, on to start with.
- **Brightness from**: 0 to 1 = everything. 0 to 0.3 = only the shadows. 0.7 to 1 = only the highlights. Starts at 0. Goes from 0 to 1.
- **Brightness to**: 0 to 1 = everything. 0 to 0.3 = only the shadows. Starts at 1. Goes from 0 to 1.
- **Softness**: How gently the edge of the brightness range fades. Starts at 0.05. Goes from 0 to 0.5.
- **Invert**: Flip what is affected: the brightness range and the mask. A switch, off to start with.
- **Mix**: Starts at 1. Goes from 0 to 1.

## Wires in

- [Image](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Palette](../wires/palette.md) _(optional)_: A list of colors.
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Known limitations

On very large pictures the error-diffusion methods switch to an ordered pattern.

## Connect next

- [Batch Palette](batch-palette.md)
- [Palette](palette.md)
- [Palette Lock](palette-lock.md)

## See it working

These templates use it. Open one and press play.

- **Pixel art with dither** (template): A soft gradient turned into chunky pixels and a 16-color dither. Swap the generator for your picture.
- **Pixel art on a CRT** (template): Your pixel art or clip, cleaned and shown on a curved arcade monitor.
