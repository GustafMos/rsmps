# Custom Shader

_Stylize_

Write your own effect or generator in WGSL, the shader language of WebGPU (open standard, close to GLSL).

## How to use

1. It already works on its own. To feed it, wire a picture into Image.
2. Change Shader code, A and B in the panel until it looks right. A: Available in the code as u.a.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## In more detail

Write your own effect or generator in WGSL, the shader language of WebGPU (open standard, close to GLSL). Reads up to two images, four sliders and a color; animates in a perfect loop from the loop phase. For quick experiments: ship a polished effect as a plugin.

## Settings

- **Shader code**: // Body of: fn fx(uv: vec2f, px: vec2f) -> vec4f (WGSL). Return PREMULTIPLIED rgba. // uv 0..1 across the frame, (0,0) = top-left px pixel position // u.size output size in pixels u.time seconds u.phase 0..1 over the loop (use whole cycles: sin(u.phase * TAU)) // u.a u.b u.c u.d sliders 0..1 u.color the colour parameter (straight rgba) // src(uv) / src2(uv) sample Image / Image 2 (premultiplied; transparent when not wired) HAS_SRC / HAS_SRC2 true when wired // helpers: unpremul premul luma hash21 vnoise loopNoise rgbToHsv hsvToRgb PI TAU ... Text, starting as "// Animated glow. Works with or without …".
- **A**: Available in the code as u.a. Starts at 0.5. Goes from 0 to 1.
- **B**: u.b. Starts at 0.5. Goes from 0 to 1.
- **C**: u.c. Starts at 0.5. Goes from 0 to 1.
- **D**: u.d. Starts at 0.5. Goes from 0 to 1.
- **Color**: u.color (straight rgba) A color, starting at #59ccff.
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

- [Image](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Image 2](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Mask](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Image Expression](picture-formula.md)
- [ASCII Art](ascii-art.md)
