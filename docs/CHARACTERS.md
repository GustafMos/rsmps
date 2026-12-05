# 3D Character (a character with bones)

The **3D Character** node (Generate) shows a character with bones and makes it move like a person in front of a camera or in a video. It starts as a plain grey mannequin, so you see something the moment you add it.

## How to use it

1. Add **3D Character**. A mannequin appears.
2. Wire a **Body Pose** node into its **Body pose** socket. Give the Body Pose your camera or a video (see MOCAP.md). The mannequin now copies you.
3. To use your own character, drop a rigged **.glb** or **.vrm** file on **Character** in the inspector (or press Files).
4. If it copies you the wrong way round, switch **Mirror**. On (the default) works like a selfie: raise your right hand and the character raises the hand on the same side of the screen.

With nothing wired into Body pose, a file that has its own animation plays it over and over (**Animation number** picks which one, **Play animation** turns it off). A wired Body Pose always wins.

## Copying a face

Wire a **Face Capture** node (see MOCAP.md) into **Face**. The mannequin has eyes and a mouth and copies you at once: blinking, mouth open, smile and head turn. Mirror also swaps left and right here (wink your right eye, the character winks on the same side of the screen). With only a face wired the body stays in its rest pose; with a Body Pose too, the face takes over the head.

Your own character shows a face when its file has **face shapes** (also called shape keys or blend shapes), in any of these ways:

1. Shapes named like the 52 standard ones (`eyeBlinkLeft`, `jawOpen`, `mouthSmileRight` ...). Upper or lower case, prefixes such as `blendShape1.` or `ARKit_` and `_` are ignored. These are copied one to one.
2. **VRM expressions** (VRM 1.0 and 0.x): `aa ih ou ee oh`, `blink`, `blinkLeft`, `blinkRight`, `happy`, `angry`, `sad`, `surprised`, and the look directions. They are worked out from your face (blink from the eyelids, `aa` from the jaw, `ou` from puckering, `happy` from the smile, `surprised` from raised brows and wide eyes). VRM "Perfect Sync" avatars, whose custom expressions carry the 52 names, are copied one to one.
3. **Eye bones** (`leftEye` / `rightEye` of a VRM, or bones like `eye.L`) turn up to 30 degrees from the eye look weights.

The head turn goes to the neck (40 %) and the head. A file with no face shapes still turns its head. A file's own shapes also play from its animation clips.

## Ragdolls (going limp and falling)

A **Ragdoll** node makes the character go limp at a moment you choose and fall to the floor with real physics. No setup in a 3D tool: the ragdoll is built from the character's own bones. Before its start time it does nothing at all, so the file's animation (or your Body Pose) plays exactly as before; then the character collapses from the pose and the speed it had at that moment.

1. Add a **Ragdoll** node and wire its **Ragdoll** output into the **Ragdoll** socket of the 3D Character.
2. Set **Start at** (seconds). You can put a key on it. Press play: the character goes limp then and falls. Without a hit it just drops.
3. To knock it, turn on **Hit**: pick **Hit where** (head, chest, left shoulder, right knee ...; left and right are the character's own sides), the push direction and **Strength** (6 is a hard shove, 20 a bullet). The picture on the Ragdoll node shows the red dot and the arrow.
4. **Floppiness** low keeps the joints stiff, high lets everything flop. **Advanced settings** has the floor (by default under the standing character's feet, or the ground of a wired Camera), gravity, bounce, friction and a **Start now** socket: the ragdoll starts at the first frame that number goes above 0 (for example the Hits output of a Physics node).

Works with the mannequin and any file that has the bones above (it needs a hips, both arms and both legs; spine, neck, head, hands and feet are used when present). Elbows and knees bend only the natural way (0 to 150 degrees); other joints turn within a soft limit. Fingers, toes and eyes keep the pose they had when it started, and face shapes keep working. Every loop starts again from the start pose, and scrubbing or exporting always gives the same frames.

## Which files work

- Rigged humanoids saved as **.glb**, self-contained **.gltf** or **.vrm** (a VRM is a .glb with a list of bones).
- The model must have bones (a "skin") and at least: hips, both upper arms, both lower arms, both upper legs and both lower legs. Spine, chest, neck, head, hands, feet and toes are used when present.
- Files that are not skinned are shown standing still. A rigged file that is not a person can play its own animation but cannot copy a body pose; the node says so.
- Not supported: Draco or meshopt compressed files, files that need separate .bin or image files (export as one .glb).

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
- `character-face.ts`: face to character: standard names, VRM presets worked out from the 52 weights, eye bones, head split, mirror; `driveFace` writes weights into `pose.w` and head, neck and eye rotations.
- `character-skin.ts` `applyMorphs`: face shapes are added to the unposed vertices on the processor BEFORE skinning (only shapes with a weight cost anything). `gen-gltf.ts` reads them into `ParsedModel.morph` (sparse offsets, names from `extras.targetNames`, default weights, VRM expression binds, "weights" animation channels).
- `character-mannequin.ts`: the built-in character, with a face (second dark material, shapes `eyeBlinkLeft/Right`, `jawOpen`, `mouthSmileLeft/Right`).
- `model-render.ts` `renderModel(..., live)`: a `LiveModel` has its own GPU key, and `prepare()` writes the posed vertices right before submit, so characters never share a half-written buffer.
- `lib/ragdoll/` (the Ragdoll node is only data, `RagdollValue` in `types.ts`): `frames.ts` is the one map between glTF space and scene space (the same maths as the Solid); `build.ts` makes capsules, joints and the start state (pose at the start frame and one frame earlier give every piece its speed) from the bones and `solidRigOf` radii; `sim.ts` runs Rapier (deterministic build) with a per-frame cache like `lib/physics/sim.ts`; `index.ts` `ragdollPose` is the single call from the 3D Character and `applyRagdoll` writes the bones. Rapier 0.21 has real limits only on hinges (elbows, knees); ball joints get soft spring limits and springs toward the start pose (the more, the less floppy) applied as torques each step. Hit directions are in the character's own frame: +x its left, +y up, +z the way it faces.
