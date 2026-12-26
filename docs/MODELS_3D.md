# Putting 3D models in one picture

A 3D Object, a 3D Character and a 3D Modeler each draw their own picture. To see several of them **together**, so that one stands in front of another and hides it correctly, use a **3D Scene**.

## How to use it

1. Add a 3D Object (a cube, say) and a 3D Character.
2. Select the cube and press **Put in a 3D Scene** (in the inspector, or right-click the node). A 3D Scene node appears with the cube wired in, and the picture that went to your Output now comes from the scene.
3. Select the character and press **Put in a 3D Scene** too. It joins the same scene. Now both are in one picture.
4. Move, turn or resize each one on its own node (Move X / Y / Z, Object scale, Rotate). The scene follows.
5. Want a different view? Wire a Camera into the scene's Camera. Without one, the scene frames all the models for you.

The light is set on the 3D Scene and lights every model the same. Ground shadow is there too.

## Looking around while you work (Orbit view)

Any picture drawn by 3D nodes can be looked at from other sides without touching your project.

1. Press **Orbit view** at the top right of the viewer (or just hold the middle mouse button and drag on the picture).
2. Turn around with a middle-drag (or Alt + drag on a laptop). Shift + middle-drag slides the view. The wheel zooms (Ctrl + wheel still zooms the picture itself). On a trackpad, two fingers turn the view, Shift + two fingers slide it and a pinch zooms. On a phone: one finger turns, two fingers pinch to zoom and slide together.
3. The bar at the top says the final picture still uses the scene camera: exports, the Render queue and the saved project never see this view. **Back to scene camera** leaves Orbit view.
4. Like the angle? **Use as scene camera** (**Keep this view** on a phone) puts it into the nodes in one undo step: it moves the 3D Camera wired into your objects, or adds one 3D Camera and wires it into all of them. A camera of another kind (Path Camera, tracked camera) is left alone, and the message says so.

Inside, the viewer shows a copy of the graph in which a hidden Viewport Camera node sits in front of each 3D node's Camera input (`src/ui/viewer/orbitView.ts`); only wires change what a node draws. The handles and the 3D Modeler's points use the same view while it is on.

## A shape written as text (recipes)

On a 3D Modeler, choose **Start from: Recipe**, tick **Advanced settings** and write the shape in **Recipe**, for example:

```
body = tube 0.5 0.07 1                      # a hollow cylinder
base = cyl 0.48 0.1 | at 0 -0.45 0
body | join (base) | bevel sharp 0.02
```

Each line is a shape, then steps after `|`: move, turn, mirror, copy, cut, join, and every tool of the editor (extrude, inset,
bevel...). A mistake is shown with its line and column and the node draws a plain cube until it is fixed. Once you edit the shape
by hand your edit is kept; **Start over** goes back to the recipe. `rsmps model help` prints the whole language, and
`rsmps model check part.recipe --preview part.png` measures a recipe without opening the app (docs/CLI.md).

## Wires

Each model node has a **3D Model** output (it shows when you use it). It carries the real shape, not a picture. A 3D Scene's **3D Models** input takes as many as you like (+ add model).

## Save as .glb

Select a 3D Scene, or any node with a **3D Model** output, and press **Save as .glb** in the Inspector (or in the node's menu). One file holds the shape, the part names, the materials and the movement; it opens in Blender, on web pages and in game engines. A material is named after the Material node or preset that made it, or keeps its name from the loaded file. A loaded character's own normal, roughness, metal and glow pictures stay in the file, although RSMPS doesn't draw them.

- A part is named after its node.
- Real size: a scene made by an assistant with a unit (metres, centimetres...) is saved in metres. In your own project, set **Unit in metres** (advanced, on Group 3D) on the group the models go through. Without it, one scene unit is written as one metre.
- **File's own size.** When one loaded model goes into the file, tick **File's own size** to give it the size and origin it has in its own file. Off (the default), it is saved as it stands in the scene.
- A **3D Character** with no character file is saved as the built-in figure, and a note says so.
- **Movement.** With **With movement** ticked (it is by default) what moves over the project's time is saved as one animation: one loop with Loop on, else the whole length, one step per frame (at most 30 a second). Untick it for one pose, as the picture stands now.
- **Bones.** A posed **3D Character** or **Animal 3D** is saved with its skeleton, so another program can pose it further. Face shapes that are used come along.
- What the file cannot hold is listed under the button after saving: lights, liquids, smoke, toon and other drawn looks; the layers of a posed or rigged model (it keeps the material underneath); shapes that change (cloth, water, jelly, bent models), saved as they are at the start; colours and Material settings that change over time; cameras; and the bones of a rigged model that no 3D Character poses. Wear, rust, dirt and moss placed by a Wear Mask are saved: each still model with layers gets pictures of its own, up to 2048 pixels, with all layers blended into them.

## Good to know

- 3D Object: your own model file travels as it is; the built-in shapes (cube, sphere, cylinder, cone, torus, pyramid, capsule, octahedron, plane) travel as real meshes. Edge bevel is not part of the shape and Deform is not carried.
- 3D Character: the pose and face travel with a skeleton (see Save as .glb).
- 3D Modeler: your shape with Smooth applied.
- A Material wired into a model is used by the scene; the node's own Color is then not used (on 3D Object shapes and the 3D Modeler).
- Glass shows what is behind it, frosted when rough. Up to 4 layers of glass are told apart (farther ones share one). Water, smoke and the Ground shadow are not seen through glass unless Raytraced is on. Glass saved before this keeps hiding what is behind it: turn on **See-through** in the Material's Advanced settings.

## Wear, dirt and growth

Worn paint, dirt, moss and ivy are placed by the model's shape, so the same setup fits whatever model you put it on. All of it is ordinary nodes and wires.

- **Wear Mask** works out the places: outer edges, inner corners, faces looking up, near the ground or under ledges. **Only within** keeps one mask inside another, and **Show on** previews it on your model. **Other objects too** (inner corners and under ledges) also counts the other still, solid objects of the same 3D Scene, so dirt gathers where a cap stone or a floor meets the wall.
- **Where** on a Mix Material takes the mask: material B shows only in the white places. **Edge height** above 0 makes B lie on top, like moss; below 0 it lies deeper, like chipped paint. Stack several Mix Materials for several kinds of wear.
- **Where** on a Scatter on Surface grows the copies only there.
- One-step setups: select a Material that is wired into something and press **Worn edges**, **Dirt in corners**, **Moss on top** or **Grime below ledges**. On a model that stands in a 3D Scene, **Grow ivy on it** adds a Climbing Plant.
- **Climbing Plant** creeps over the model in **Climbs on**. Animate Growth to watch it spread. Wire window glass into **Keep off**. To cover several models, join them with a Group 3D and wire that in.

A mask reads only the model it is on. A cap stone that is its own model leaves no dirt on the wall under it: a corner counts only where both sides belong to the same model.

For walls of brick or stone, pick **Fit to pieces** on the Material (the brick presets already do): every separate piece (wall, pier, ledge, sill, cap) is laid on its own, with whole courses from its bottom edge to its top and bricks turning its corners. Set **Tiles across** and **Tiles up** to the bricks and courses one copy of the picture holds. A hand-set alternative: **Wrapped box**, with the wall whole stones long and whole courses high and Texture scale and Offset set so a mortar joint sits on the ground and on the corners. The **Ivy on a wall** template is built that way.
