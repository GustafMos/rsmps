# Motion capture from a camera or a video (Body Pose)

**Body Pose** finds a person in a video or your live camera and follows how they move: head, shoulders, arms, hips, legs, feet. No suit, no markers, no sensors. It works on your own computer (nothing is uploaded) and works offline. Wire it into a **3D Character** and the character moves like you.

## Capture from your camera

1. Start from the template **Camera motion capture** (start screen, 3D), or add a **Camera In** node, then a **Body Pose** node, and wire the Camera In into Body Pose.
2. Allow the camera when the browser asks. Step back until your whole body is in the picture. A stick figure appears on you.
3. Press **Move a 3D character with this** in Body Pose's inspector (or right-click the node). It adds a **3D Character** and wires Body pose into its Pose socket as one undo step.
4. Press play and move. If the character is mirrored the wrong way round, switch **Mirror** in the 3D Character.

## Capture from a video

Wire a **Media In** with your clip (instead of the Camera In) into Body Pose and do steps 3 and 4. To keep the motion, record the result with a Recorder or export as usual.

## Settings

- **People**: how many people to follow (1 to 4). One is faster and steadier.
- **Smoothing**: higher takes out shaking but follows quick moves a little later. 0 is off.
- **Draw skeleton**: shows the stick figure on the picture. Turn it off to see the plain picture; the Body pose wire is the same either way.
- **Min confidence**: how sure the finder must be. Raise it if it finds people that are not there, lower it if it misses real ones.

## Tips

- Show the whole body, head to feet, with a little room around you.
- Good, even light on you. Backlight (a window behind you) is the usual reason for bad results.
- A plain background and clothes that differ from it help. Very loose clothes hide the legs and elbows.
- Face the camera, or turn at most about a quarter. Turned fully sideways, the far arm and leg are guesses.
- Keep the camera still. Moving the camera looks like the person moving.

## Good to know

- The first time a Body Pose node runs it loads the finder (about 25 MB, included with the app, no download). That takes a few seconds; after that it keeps up with the video as far as the computer can. It uses the graphics card where it can, otherwise the processor.
- Points that are hidden (behind the body, out of the picture) are guessed.
- Distance from the camera is not measured: the pose is the shape of the body, not where in the room it stands.
- The command line app cannot run the finder: Body Pose then outputs nobody.

## For developers

The node outputs a `body` wire (`BodyValue` in `src/engine/types.ts`): per person 33 points in BlazePose order, `world` in metres from the middle of the hips (x right in the picture, y up, z toward the camera), `image` in 0..1 picture coordinates, and a `visibility` per point. The finder is Google's pose landmarker (Apache-2.0) run with `@mediapipe/tasks-vision`; see `src/engine/lib/body-pose-bridge.ts` (engine side), `src/io/body-pose.ts` (runtime) and THIRD_PARTY_NOTICES.md.

# Face capture (Face Capture)

**Face Capture** finds a face in a video or your live camera and follows it: blinks, smiles, an open mouth, raised brows, where the eyes look, and how the head turns. Wire its **Face** output into a **3D Character** and the character's face and head move like yours (a VTuber style avatar). It works on your own computer (nothing is uploaded) and works offline.

## Quick start

1. Start from the template **Face capture avatar** (start screen, 3D), or add a **Camera In**, then a **Face Capture**, and wire the Camera In into it. A light outline appears on your face.
2. Press **Move a 3D character's face with this** in Face Capture's inspector (or right-click the node). It adds a **3D Character** and wires Face into its Face socket as one undo step. If a 3D Character already copies a Body Pose that looks at the same picture, Face Capture is wired into that one instead, so one character gets body and face.
3. Press play and make faces.

## Tips

- Face the camera, with the light on your face (a window or lamp in front of you, not behind). Keep the whole face in the picture.
- Shaky? Raise **Steady tracking**. Blinks or quick moves arrive late? Lower it.
- **Face drawing** is a second picture output (it appears when you wire it): only the face lines on a see-through background, no picture underneath. **Line color**, **Line width** and **Soft lines** (under Drawing) change the lines on both the outlined picture and Face drawing.
- **Strength** (under Expressions) makes every expression bigger or smaller; use more if the character's face looks too calm.
- More than one face? Raise **Faces**.

## Limits

- The first time a Face Capture node runs it loads the finder (about 4 MB plus the shared runtime Body Pose uses, included with the app, no download).
- Distance from the camera is not measured; the head turn is measured, the position in the room is not.
- The command line app cannot run the finder: Face Capture then outputs no faces.

## For developers

The node outputs a `face` wire (`FaceValue` in `src/engine/types.ts`): per face 52 expression weights under the standard blend shape names (`FACE_EXPRESSIONS` in `src/engine/lib/face-capture.ts`; "Left" is the PERSON's left), the head turn as a quaternion in scene axes (identity = looking into the camera, upright), a box and the 478 mesh points. The finder is Google's face landmarker (Apache-2.0) run with `@mediapipe/tasks-vision` (blend shapes and the facial transformation matrix enabled); see `src/engine/lib/face-capture-bridge.ts`, `src/io/face-capture.ts` and THIRD_PARTY_NOTICES.md. The WebAssembly is the same files Body Pose uses.

Checked on real photos (the tracker's own test portraits): a face looking straight at the camera gives a head close to identity (about 3 degrees off); a portrait turned 90 degrees clockwise gives a rotation of -90 degrees about +z (+z toward the camera), so roll matches the contract; a nose pointing to the picture's right gives a positive turn about +y. Painting one eye shut on a photo raised `eyeBlinkRight` when the eye on the picture's LEFT was closed and `eyeBlinkLeft` for the eye on the picture's right, so the names follow the person (the person's right eye is on the picture's left in an unmirrored camera frame). The tracker's matrix is already in the contract's axes (x right, y up, z toward the camera); only its scale is removed.

# Animals (Animal Pose)

**Animal Pose** finds a cat, a dog or another four-legged animal in a video, your live camera or a picture and draws its skeleton: eyes, nose, neck, root of the tail, and each leg to the paw. It runs on your own computer and works offline.

## Quick start

1. Add an **Animal Pose** node (Track) and wire a video, a camera or a picture into **Video or camera**. The skeleton appears on the animal. If there is none, the node says "No animal found in this frame".
2. Under **Animals** choose "Cats only", "Dogs only" or "All four-legged" (also horses, cows, sheep, bears, elephants, zebras and giraffes). **How many** follows up to four animals.
3. Wire **Animals** into **Region Overlay**, **Trails**, **Track** or **Crop** to draw on the animal, follow its movement or cut it out. The 17 points ride along as the region's points (see below).
4. For only the lines on a see-through background use the **Animal drawing** output. **Line color**, **Line width** and **Soft lines** (group Drawing) change how they look.

If it shakes, raise **Steady tracking**; if it lags behind quick moves, lower it.

## Limits

- 2D only: you get positions in the picture, not in the room. No 3D and no depth.
- It works best when the animal is seen from the side and fills a good part of the picture. From straight in front or behind, legs hide each other.
- Fur hides the joints, so elbows and knees are guesses. Points the model is unsure of are drawn fainter.
- Small or very far animals get a rough skeleton. Animals that curl up or are mostly hidden may get no box at all.
- The first run loads two small models (about 4.6 MB for the finder plus the skeleton model, included with the app, no download).
- The command line app cannot run the finder: Animal Pose then outputs no animals.

## Make a 3D animal copy it (3D Animal)

**3D Animal** (Generate) is a 3D cat or dog with bones, made inside the app. Add it and a ginger cat walks on the spot straight away, so you see something before you wire anything.

1. On an **Animal Pose** press **Make a 3D animal** (or right-click it). A 3D Animal is added and **Animal pose** is wired into it. Or wire it yourself: **Animal pose** (brown wire) from an Animal Pose into the **Animal pose** socket of a 3D Animal.
2. Press play. The 3D animal copies the real one: which way it looks, how its body leans, each leg and its head.
3. Pick **Cat** or **Dog** under **Animal** and change **Color**. **Which animal** picks one when several are found.
4. **3D Model** puts it in a 3D Scene with other models, like the 3D Character.

A template, **Cat copies a cat**, wires it all. It copies the pose as the camera sees it, like a puppet from the side: a picture is flat, so how far things are from the camera is guessed. It works best with the animal seen from the side. A leg or the head the finder is not sure of rests in a neutral pose instead of guessing, and the animal always stands on the floor.

## For developers

The node outputs a `regions` wire: one `Region` per animal with `box`, `label` ('cat', 'dog', 'horse', ...), `score` and 17 `points` in AP-10K order (`ANIMAL_POINTS` in `src/engine/lib/animal-pose.ts`; "left" is the ANIMAL's left), plus the optional `pointScores` (heatmap peak, 0..1). All 17 points are always present. Two models run in the app (`src/io/animal-pose.ts`, seam `src/engine/lib/animal-pose-bridge.ts`): Google's EfficientDet-Lite0 (Apache-2.0) through `@mediapipe/tasks-vision` finds the box, then our own model (`scripts/animal-pose/`) through onnxruntime-web reads the crop (box padded 25 % to a square, grey fill, 224 x 224, ImageNet mean and std; heatmaps 17 x 56 x 56, argmax with a quarter-cell nudge). The same smoothing and the same per-node-path module memory exception to rule 9 as Body Pose apply (One Euro per animal, reset when time jumps back).

The node also outputs an `animal` wire (`AnimalValue` in types.ts: per animal `points` (17, normalised, y down), `scores`, `box`, `score` and the picture's `aspect`), from the same smoothed result. `animal-3d` (nodes/generate) copies it as a side-view puppet: `lib/animal-retarget.ts` reads the angles (facing from nose vs tail root, body lean from tail root to neck, upper and lower leg bone angles in the side plane with `aspect` un-squashing the picture, head tilt from neck to nose, head turn from eye spacing; points under 0.3 leave their bone at rest) and poses the built-in cat or dog of `lib/animal-mannequin.ts` (rounded capsules skinned to a small bone tree, drawn through the `LiveModel` path like the 3D Character). Nothing is remembered between frames; with nothing wired it walks a whole number of steps per project loop.

Credits: the skeleton model was trained on **AP-10K** (CC BY 4.0, <https://github.com/AlexTheBad/AP-10K>) from **DINOv2** (Apache-2.0); the finder is **EfficientDet-Lite0** (Apache-2.0). See THIRD_PARTY_NOTICES.md and CREDITS.md.
