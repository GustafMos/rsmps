# 3D Character (a character with bones)

The **3D Character** node (Generate) shows a character with bones and makes it move like a person in front of a camera or in a video. It starts as a plain grey mannequin, so you see something the moment you add it.

## How to use it

1. Add **3D Character**. A mannequin appears.
2. Wire a **Body Pose** node into its **Body pose** socket. Give the Body Pose your camera or a video (see MOCAP.md). The mannequin now copies you.
3. To use your own character, drop a rigged **.glb** or **.vrm** file on **Character** in the inspector (or press Files).
4. If it copies you the wrong way round, switch **Mirror**. On (the default) works like a selfie: raise your right hand and the character raises the hand on the same side of the screen.

With nothing wired into Body pose, a file that has its own animation plays it over and over (**Animation number** picks which one, **Play animation** turns it off). A wired Body Pose always wins.

## Which files work

- Rigged humanoids saved as **.glb**, self-contained **.gltf** or **.vrm** (a VRM is a .glb with a list of bones).
- The model must have bones (a "skin") and at least: hips, both upper arms, both lower arms, both upper legs and both lower legs. Spine, chest, neck, head, hands, feet and toes are used when present.
- Files that are not skinned are shown standing still. A rigged file that is not a person can play its own animation but cannot copy a body pose; the node says so.
- Not supported: Draco or meshopt compressed files, files that need separate .bin or image files (export as one .glb), morph targets (face shapes).

## How bones are recognised

1. A VRM file's own bone list is used first (VRM 0.x and 1.0).
2. Otherwise bone **names** are read, ignoring upper and lower case: Mixamo (`mixamorig:LeftForeArm`), Blender and Rigify (`upper_arm.L`, `forearm.R`, `thigh.L`, `shin.R`), Unity and Unreal style (`upperarm_l`, `LeftUpperArm`, `calf_r`), `Left_Arm`, 3ds Max biped (`Bip01 L Thigh`) and VRoid (`J_Bip_L_UpperArm`). Fingers and twist helper bones are ignored.
3. If a name is not recognised, use a VRM, or rename the bones to one of those styles in your 3D tool.

The character's rest pose can be a T pose or an A pose. Every bone is turned from its own rest direction toward the direction of the matching body part, so the file's proportions are kept. The character stays in place: only rotations are copied, not where you stand. A body part that the camera cannot see well (low confidence) is left in the rest pose.

## Good to know

- Cameras, lights and position work like the 3D Object node: wire a **Camera**, or use the built-in one under Built-in camera.
- Up to about 30,000 points per frame is comfortable on a phone. Bigger meshes work but are slower, because the bones move the surface on the processor.
- The built-in mannequin is made in code: no files, no outside art.

## For developers

- `src/engine/lib/gen-gltf.ts` reads skins, bones and clips into the optional `rig`, `skin` and `clips` of `ParsedModel`; the unposed mesh is unchanged, so 3D Object / 3D Model draw as before.
- `character-skin.ts`: poses, world matrices, linear-blend skinning and clip sampling into reusable arrays.
- `humanoid-bones.ts`: bone slots (VRM names) from the VRM list or from names.
- `character-retarget.ts`: one `BodyPerson` to local bone rotations (frames for hips, chest and head; shortest-arc aiming with a twist from the body front for limbs).
- `character-mannequin.ts`: the built-in character.
- `model-render.ts` `renderModel(..., live)`: a `LiveModel` has its own GPU key, and `prepare()` writes the posed vertices right before submit, so characters never share a half-written buffer.
