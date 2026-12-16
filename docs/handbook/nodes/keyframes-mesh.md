# Mesh Keyframes

_Math & Utility_

Holds several shapes of a Mesh Warp grid at different times in the loop and flows between them, so the picture bends and morphs over time.

## How to use

1. On a Mesh Warp, press Key. This node appears, wired into its Mesh input, with the shape you have now at the play-head time.
2. Move the play-head, drag the points to a new shape, and the new shape is saved as a key there. Press Key to add a key without moving anything.
3. Use Ease for how it moves between keys. By default the last key flows back to the first, so the loop has no jump.

## In more detail

Animate the grid of a Mesh Warp (or the cage of a Mesh Warp 3D) over the loop: keep a few shapes of the mesh at different times and it flows from one to the next.

## Settings

- **Columns**: Points across. Kept in step with the Mesh Warp it feeds. Starts at 4. Goes from 2 to 12, whole numbers only.
- **Rows**: Points down. Kept in step with the Mesh Warp it feeds. Starts at 4. Goes from 2 to 12, whole numbers only.
- **Layers**: Points front to back of a Mesh Warp 3D cage (1 for a picture). Kept in step with the Mesh Warp 3D it feeds. Starts at 1. Goes from 1 to 6, whole numbers only.
- **Picture shape**: Height divided by width of the picture the mesh is for. Set for you. Starts at 1. Goes from 0.05 to 20.
- **Keys**: Each key: a place in the loop (0 to 1) and rows of [x, y] points (a Mesh Warp), or layers of rows of [x, y, z] points in scene units (a Mesh Warp 3D). Made by dragging points.
- **Ease**: How the mesh moves from one key to the next: Smooth eases in and out, Linear moves at an even pace, Hold stays on a key until the next one. Choices: Smooth; Linear; Hold. Starts as Smooth.
- **At the end**: When looping, the last key flows back into the first, so the loop has no jump. Choices: Follow project; Always loop; Never. Starts as Follow project.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Mesh](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Connect next

- [Mesh Warp](mesh-warp.md)
- [Mesh Warp 3D](mesh-warp-3d.md)
- [Keyframes](keyframes.md)
- [Motion Path](keyframes-xy.md)
