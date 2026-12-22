# Solid Color

_Generate_

Folded into the Color node: Color now fills the frame when you plug it into a picture input. This one stays so older projects look the same. It can still take its size from a picture.

## How to use

1. It already works on its own. To feed it, wire a picture into Size from.
2. Change Color in the panel until it looks right.
3. Use the Image output: wire it into the next effect, or into Output to see the result.

## Settings

- **Color**: A color, starting at #2e3347.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Color](color.md)
- [Gradient](gradient.md)
- [Bend 3D](bend-3d.md)
- [Displace 3D](bumpy-3d.md)

## See it working

These templates use it. Open one and press play.

- **Paint out a passer-by** (template): Something crosses a wall and Paint Out removes it, using what other frames show there. Click the Before node to see it with the ball. Swap in your video and a mask that moves with the thing.
- **Things floating in water** (template): A box of water with a cube that floats and a ball that sinks. Press play. Select the cube or the ball and open Put in liquid to change what it does.
- **Neon tube drawing on** (template): A glowing neon tube draws itself along a spiral, over and over. Change the shape on 3D Path, the thickness and color on Tube Along Path, or draw your own path.
