# Wire types

_Handbook_

Every wire carries one kind of thing. A wire only joins an output and an input of the same kind.

## All wire types

- [Picture wire](image.md): A picture (one frame of a picture or video).
- [Mask (one channel) wire](mask.md): A black and white picture that says where an effect applies (white = yes).
- [Color list wire](palette.md): A list of colors.
- [Number wire](number.md): A single number.
- [Color wire](color.md): One color.
- [Position (three numbers) wire](vector.md): Three numbers (x, y, z), such as a position or a direction in 3D.
- [Motion wire](motion.md): Where a 3D object is and how it is turned (position, rotation, size).
- [Regions wire](regions.md): Areas found in the picture (such as faces or objects), each with a box.
- [Camera wire](camera.md): A 3D camera: the point of view, field of view and what it carries with it.
- [Material wire](material.md): What the surface of a 3D object looks like (color, shine, texture).
- [3D shape (SDF) wire](sdf.md): A solid 3D shape made from math (it can be combined and carved).
- [Water wire](water.md): A water surface: its level, waves and tint.
- [Blast wire](blast.md): An explosion: where and when it goes off, how big and how hard it pushes.
- [Surface mask wire](surface.md): Which places of a 3D model are worn, dirty or overgrown (edges, corners, tops), worked out from its shape on whatever model it reaches.
- [Web page wire](page.md): A web page, from a Page node (wire it into another Page to make it a sub page).
- [Room wire](room.md): One room as settings, from a Room Set (wire it into Nested Rooms).
- [Plane (tracked surface) wire](plane.md): Where a flat surface (a screen, a wall) is in a video frame, from Planar Track.
- [Sound wire](audio.md): Sound.
- [Notes (MIDI) wire](midi.md): Musical notes (MIDI).
- [Body poses wire](body.md): Body poses found in the picture (where the head, arms and legs are).
- [Faces wire](face.md): Faces found in the picture, with their expressions.
- [3D model wire](model.md): A real 3D model made of meshes.
- [Landscape wire](terrain.md): A landscape height map.
- [Race road wire](track.md): A closed race road (its center line and width).
- [Ragdoll wire](ragdoll.md): When a 3D character goes limp and how hard it is knocked.
- [Path wire](path.md): A curve or route through space (drawn on the picture or a 3D path) that things can follow.
- [Block world wire](blocks.md): A 2D block world you can dig and build in.
- [Crowd wire](crowd.md): A crowd of moving things, such as enemies (their places and health).
- [Sky wire](sky.md): A sky and its light.
- [Animal poses wire](animal.md): Animal poses found in the picture (where the head, legs and tail are), for a 3D Animal to copy.
- [Curve wire](curve.md): A curve (the shape a Curves setting uses); Curve Keyframes makes one that changes over the loop.
- [Letter effects wire](letters.md): Effects for the letters of a Text node (typing in, moving letters, letter colors), chained one after another.
- [Points wire](points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
