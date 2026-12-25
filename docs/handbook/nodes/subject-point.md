# Subject Points

_Web_

Keeps one place per picture, like where the face is, and hands out the one a number asks for.

## How to use

1. Add it, wire your Media Switcher Picture into Picture, and give both the same Index.
2. Look at this node and tap the subject. Change Index and tap the next one.
3. Wire Point into Depth Flight Fly through, and Across into its Tall screen focus.
4. Set Pictures to how many you have, so it wraps around with the Media Switcher.

## In more detail

Remembers where the subject is in each picture of a list and gives out that place for the picture a number asks for. Tap the picture to set it. Wire Point into Depth Flight Fly through, and Across into its Tall screen focus.

## Settings

- **Index**: Which picture: 0 is the first. It wraps around, and parts of a number are dropped. Starts at 0. At least -100000.
- **Points**: One per picture, from the left and from the top, 0 to 1: 0.53 0.27, 0.22 0.42, - (a dash is not set: the middle). Text.
- **Pictures** _(advanced)_: How many pictures there are. 0 = as many as the list has. Starts at 0. Goes from 0 to 1000, whole numbers only.

## Wires in

- [Picture](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Point](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [Across](../wires/number.md): A single number.
- [Next point](../wires/vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [Next across](../wires/number.md): A single number.
- [Preview](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Media Switcher](media-pick.md)
- [Depth Flight](depth-flight.md)
- [Page Input](page-input.md)

## See it working

These templates use it. Open one and press play.

- **Live portfolio page** (template): A whole portfolio website you fall through: your name, your projects over the moving pictures, a page for each, a drifting index and an About page. Press Export website.
