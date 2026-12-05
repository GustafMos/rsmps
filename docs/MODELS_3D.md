# Putting 3D models in one picture

A 3D Object, a 3D Character and a 3D Modeler each draw their own picture. To see several of them **together**, so that one stands in front of another and hides it correctly, use a **3D Scene**.

## How to use it

1. Add a 3D Object (a cube, say) and a 3D Character.
2. Select the cube and press **Put in a 3D Scene** (in the inspector, or right-click the node). A 3D Scene node appears with the cube wired in, and the picture that went to your Output now comes from the scene.
3. Select the character and press **Put in a 3D Scene** too. It joins the same scene. Now both are in one picture.
4. Move, turn or resize each one on its own node (Move X / Y / Z, Object scale, Rotate). The scene follows.
5. Want a different view? Wire a Camera into the scene's Camera. Without one, the scene frames all the models for you.

The light is set on the 3D Scene and lights every model the same. Ground shadow is there too.

## Wires

Each model node has a **3D Model** output (it shows when you use it). It carries the real shape, not a picture. A 3D Scene's **3D Models** input takes as many as you like (+ add model).

## Good to know

- 3D Object: your own model file travels as it is; the built-in shapes (cube, sphere, cylinder, cone, torus, pyramid, capsule, octahedron, plane) travel as real meshes. Edge bevel is not part of the shape and Deform is not carried.
- 3D Character: the pose and face of the current frame travel, so it moves inside the scene.
- 3D Modeler: your shape with Smooth applied.
- The scene does not use a model's Material wire yet; models keep their file colours or the Color you set on their node.
