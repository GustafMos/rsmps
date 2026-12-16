# Export Terrain

_Terrain_

Turns the land into files for Blender, Unreal, Unity, Godot or other programs: a 16-bit height map, a 3D model (.glb or .obj), the colour picture and the splat map.

## How to use

1. Wire a terrain into Terrain. The viewer shows the land from above, with the tile lines drawn on it, and the node says what it will save.
2. Under For, pick the program you are saving for: it sets the sizes and the numbers in the readme. Pick Size and the Height map file (PNG, RAW or EXR). Add a 3D model if you want one. Tiles cuts a big land into pieces that join exactly.
3. Open the inspector and press Save files. You get one .zip with the files and a readme.txt that tells you the numbers to type into the other program (the real height and width).
4. Optional: wire a picture into Colors (for example from Terrain Colors) and a Splat Map into Splat map. They are saved too, and the colours are put on the 3D model.

## Needs to be wired

- **Terrain** _(needed)_: The land to save.

## In more detail

Saves the land as files for other programs: a clean 16-bit height map, a 3D model, a colour picture and a splat map, in one .zip. Can cut the land into tiles that join exactly. Pick what you use it for, then press Save files in the inspector.

## Settings

- **For**: The program you save for. It picks the sizes the program accepts (Unreal 1009, 2017, 4033, 8129; Unity one more than a power of two), the units of the 3D model and the numbers in the readme. Choices: Blender; Unreal; Unity; Godot; Other. Starts as Other.
- **Size**: How many points wide and tall each file is. 1K to 8K; the exact number depends on For. A device that cannot make a size uses the biggest it can. Choices: 1K; 2K; 4K; 8K. Starts as 2K.
- **Height map file**: 16-bit PNG opens everywhere. RAW 16-bit (.r16) is what Unreal and Unity import. 32-bit EXR holds the height in metres. Choices: 16-bit PNG; RAW 16-bit; 32-bit EXR; None. Starts as 16-bit PNG.
- **3D model**: Also save the land as a 3D model: .glb (one file, with the colours) or .obj. Choices: None; .glb; .obj. Starts as None.
- **Model detail**: How many points the 3D model has. More detail is a heavier file. Past 4 million triangles the model is made simpler on its own. Choices: Low; Medium; High; Full. Starts as Medium.
- **Tiles**: Cut the land into pieces, each its own file of the Size above. Touching tiles share their edge row of points, so they join exactly. Choices: One piece; 2 x 2; 4 x 4; 8 x 8. Starts as One piece.
- **Land width**: How wide the whole land is, in metres. Used for the 3D model and written in the readme. Starts at 2000. At least 10.
- **Land height**: How tall the land is from its lowest to its highest point, in metres. Used for the 3D model and written in the readme. Starts at 500. Goes from 1 to 20000.

## Wires in

- [Terrain](../wires/terrain.md) _(needed)_: A landscape height map.
- [Colors](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Splat map](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Preview](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Splat Map](terrain-splat.md)
- [Terrain Colors](land-colors.md)
- [Terrain Heightmap](terrain-height-map.md)
- [Mountains](terrain-mountains.md)
