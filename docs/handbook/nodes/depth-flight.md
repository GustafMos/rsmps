# Depth Flight

_Filter_

Turns a picture into a relief you fall through, from cloud to sharp picture to smoke.

## How to use

1. Wire your picture into Picture. It is shown while still forming.
2. Drag Progress: at 0.47 it is exactly your picture, at 1 you have flown through it.
3. Give it a depth map so near things stand out: Make depth maps on a Media Switcher, or wire in AI Depth.
4. Wire Page Input Progress into Progress, and Cloud Tunnel after it for the sky.

## Needs to be wired

- **Picture** _(needed)_: Wire the picture to fall through.

## In more detail

A picture as a relief of its depth map that you fall through: soft cloud gathers, the shape stands, the picture turns sharp, a second picture melts in, then the camera flies through a point and it blows away. One Progress number plays all of it. Without a depth map a soft bowl is used.

## Settings

- **Progress**: Below 0 it gathers far off, 0.47 is the sharp picture, 1 has flown through. Starts at 0.2. Goes from -0.4 to 1.
- **Look X**: Wire a pointer here to look around. Starts at 0. Goes from -1 to 1.
- **Look Y**: Starts at 0. Goes from -1 to 1.
- **Fly through**: The place in the picture the camera passes through (from the left, from the top). Two numbers, starting at 0.55 and 0.45. Each goes from 0 to 1.
- **Relief**: 0 is flat. Starts at 1. Goes from 0 to 2.
- **Cloud size**: Starts at 1. Goes from 0 to 2.5.
- **Dust**: Starts at 1. Goes from 0 to 2.
- **Soft edge**: 0 = a straight border. Starts at 1. Goes from 0 to 2.
- **Camera sway** _(advanced)_: A slow drift, once per loop. It rests while the picture is sharp. Starts at 1. Goes from 0 to 2.
- **Formed at** _(advanced)_: Starts at 0.08. Goes from -0.2 to 0.3.
- **Sharp at** _(advanced)_: Starts at 0.27. Goes from 0.1 to 0.45.
- **Leaves at** _(advanced)_: Starts at 0.77. Goes from 0.55 to 0.8.
- **Gathered** _(advanced)_: Below 1 the shape has not fully formed yet. Ramp it up to make the first picture gather out of particles. Starts at 1. Goes from 0 to 1.
- **Second comes** _(advanced)_: Choices: With Progress (Melts in just after the sharp moment); By Second mix (Melts in as far as Second mix says, for example after a long rest). Starts as With Progress.
- **Second mix** _(advanced)_: How much of the second picture has melted in. Starts at 0. Goes from 0 to 1.
- **Alive at rest** _(advanced)_: 0 = the sharp picture holds still. 1 = the camera keeps swaying and loose dust stays. Starts at 0. Goes from 0 to 1.
- **Open** _(advanced)_: Wire Page Input Open: the world flattens, curves and moves aside while a project is open. Starts at 0. Goes from 0 to 1.
- **Tall screen focus** _(advanced)_: On a tall screen: which column of a wide picture stays in view. Starts at 0.5. Goes from 0 to 1.
- **Tall: show whole** _(advanced)_: On a tall screen: 1 makes a wide picture smaller until all of it shows, for lettering and screenshots. Starts at 0. Goes from 0 to 1.

## Wires in

- [Picture](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [Depth map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Second picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Second depth](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Push map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Behind](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Depth](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Page Input](page-input.md)
- [Cloud Tunnel](cloud-tunnel.md)
- [Media Switcher](media-pick.md)
- [Depth from Image](depth-estimate.md)
- [Particle Reveal](particle-reveal.md)
- [Subject Points](subject-point.md)

## See it working

These templates use it. Open one and press play.

- **Fall through pictures** (template): Scroll down and fall through your pictures: cloud gathers, each turns sharp, and you fly through it into the next.
- **Live portfolio page** (template): A whole portfolio website you fall through: your name, your projects over the moving pictures, a page for each, a drifting index and an About page. Press Export website.
