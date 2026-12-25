# Inflated Text

_Generate_

Blows words up into shiny chrome balloons. The colours you see are reflections: up to sixteen pictures hang around the letters like screens in a studio.

## How to use

1. It works as added: type your word into Text. An empty Text shows nothing.
2. Wire pictures or videos into Reflections (up to 16). Without any, made-up colour panels are used.
3. For several words or symbols, tick One word per line and wire a number into Word number.
4. To poke it, switch on Poke and wire numbers into Pointer X, Pointer Y and Press.

## In more detail

Soft balloon letters of liquid chrome that mirror a photo studio hung with your pictures. Melt them into drops, poke them with the pointer.

## Settings

- **Text**: Text, starting as "HELLO".
- **One word per line**: Each line of Text is shown on its own, chosen by Word number. A line such as :heart: is a symbol: fang, apple, wheel, car, glasses, orbit, flame, helmet, goose, target, note, heart, nodes, scorpion. A switch, off to start with.
- **Word number**: 0 is the first line. In between, the letters melt and come out as the next word. Starts at 0. At least -100000.
- **Stack when tall**: In an upright picture the letters stand under each other. A switch, on to start with.
- **Colors per word**: One line per word: two colors such as #ff2a10 #1d5cff, then 0 to 1 for Color walls. A missing line uses the settings below. Text.
- **Lettering**: Choices: Round balloon; A font. Starts as Round balloon.
- **Font**: Text, starting as "sans-serif".
- **Weight**: Starts at 800. Goes from 100 to 900, whole numbers only.
- **Italic**: A switch, off to start with.
- **Size**: Starts at 1. Goes from 0.2 to 2.
- **Thickness**: Starts at 1. Goes from 0.6 to 1.5.
- **Melt**: 0 = letters, 1 = a pool. With Springy letters: rising, they pour into a puddle along the bottom; falling, they spring back up. Starts at 0. Goes from 0 to 1.
- **Motion**: Letters sway and drops circle, this many times. 0 = still. Starts at 0 cycles per loop, or per second (the unit button). Goes from 0 to 8.
- **Tint**: White is plain chrome. Gold, pink or blue make coloured foil. A color, starting at #ffffff.
- **Roughness**: 0 = mirror, higher = brushed. Starts at 0. Goes from 0 to 1.
- **Rainbow rim** _(advanced)_: Starts at 1. Goes from 0 to 2.
- **Foil seam** _(advanced)_: Starts at 1. Goes from 0 to 2.
- **Droplets**: A switch, on to start with.
- **Floor**: Soft shadow, coloured bounce and a faint reflection. A switch, on to start with.
- **Transparent**: No background: lay the letters over another picture. A switch, off to start with.
- **Background**: A color, starting at #ffffff.
- **Panel color 1**: A color, starting at #ff2a10.
- **Panel color 2**: A color, starting at #1d5cff.
- **Color walls**: Paints the studio walls in the two panel colors, which tints the whole object. Starts at 0. Goes from 0 to 1.
- **Poke**: Shows the Pointer X, Pointer Y and Press inputs. A switch, off to start with.
- **Springy letters**: Balloons on springs: poke, grab and pull them apart, throw off drops, and words change with a spin through one blob. Moves by itself while time runs. A switch, off to start with.
- **Dent depth**: Starts at 1. Goes from 0 to 2.
- **Quality** _(advanced)_: Choices: Automatic; High; Medium; Low. Starts as Automatic.

## Wires in

- [Size from](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Reflections](../wires/image.md) _(optional)_: A picture (one frame of a picture or video). Takes several wires.
- [Next reflections](../wires/image.md) _(optional)_: A picture (one frame of a picture or video). Takes several wires.
- [Shape picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Pointer X](../wires/number.md) _(optional)_: A single number.
- [Pointer Y](../wires/number.md) _(optional)_: A single number.
- [Press](../wires/number.md) _(optional)_: A single number.
- [Finger X](../wires/number.md) _(optional)_: A single number.
- [Finger Y](../wires/number.md) _(optional)_: A single number.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Text](text.md)
- [Bloom](bloom.md)
- [Film Grain](grain.md)

## See it working

These templates use it. Open one and press play.

- **Chrome letters** (template): A word in liquid chrome balloons that sway and mirror colour panels, with a soft glow and film grain. Type your word and wire your own pictures into Reflections.
- **Chrome words page** (template): A website where chrome balloon words melt into one another as you scroll. Type your words, then press Export website.
