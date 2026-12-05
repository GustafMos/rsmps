# Motion capture from a camera or a video (Body Pose)

**Body Pose** finds a person in a video or your live camera and follows how they move: head, shoulders, arms, hips, legs, feet. No suit, no markers, no sensors. It works on your own computer (nothing is uploaded) and works offline. Wire it into a **3D Character** and the character moves like you.

## Capture from your camera

1. Start from the template **Camera motion capture** (start screen, 3D), or add a **Webcam** node, then a **Body Pose** node, and wire the Webcam into Body Pose.
2. Allow the camera when the browser asks. Step back until your whole body is in the picture. A stick figure appears on you.
3. Press **Move a 3D character with this** in Body Pose's inspector (or right-click the node). It adds a **3D Character** and wires Body pose into its Pose socket as one undo step.
4. Press play and move. If the character is mirrored the wrong way round, switch **Mirror** in the 3D Character.

## Capture from a video

Wire a **Media In** with your clip (instead of the Webcam) into Body Pose and do steps 3 and 4. To keep the motion, record the result with a Recorder or export as usual.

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

1. Start from the template **Face capture avatar** (start screen, 3D), or add a **Webcam**, then a **Face Capture**, and wire the Webcam into it. A light outline appears on your face.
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
