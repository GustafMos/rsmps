# Ragdoll

_Generate_

Makes a 3D Character go limp at a moment you choose and fall to the floor, optionally knocked by a hit.

## How to use

1. Select a 3D Character and press "Make it a ragdoll": this node is added and wired in for you. Or wire this node's Ragdoll output into the Ragdoll socket of a 3D Character.
2. Set "Start at" to the second where the character should go limp. Before that moment nothing changes. You can animate it with a key.
3. Turn on "Hit" to knock the character: pick the body part, the push direction and the strength. The picture on this node shows where and which way.
4. Press play. The character keeps its animation or body pose, then collapses from the pose and speed it had. Floppiness: low keeps the joints stiff, high lets everything flop.

## In more detail

Makes a 3D Character go limp and fall like a ragdoll, with real physics, from the pose it was in. Before the start time it does nothing: the animation or body pose plays as normal. Turn on Hit to knock it at a body part: a shot in the shoulder, a shove in the back. Wire its Ragdoll output into the Ragdoll socket of a 3D Character.

## Settings

- **Start at**: Before this moment the ragdoll does nothing: the animation or body pose plays as normal. Then the character goes limp. You can keyframe it. Starts at 1 seconds. Goes from 0 to 600.
- **Hit**: Knock the character at the start, like a shot or a shove. Off: it just goes limp and falls. A switch, off to start with.
- **Hit where**: The body part that gets hit. Left and right are the character's own sides. Choices: Head; Chest; Belly; Hips; Left shoulder; Right shoulder; Left arm; Right arm; Left hand; Right hand; Left leg; Right leg; Left knee; Right knee; Left foot; Right foot. Starts as Chest.
- **Hit direction**: Which way the hit pushes, as x, y, z in the character's own directions: x toward its left, y up, z the way it faces. 0, 0, -1 pushes it over backward.
- **Strength**: How hard: the speed the hit gives, in units per second. 6 is a hard shove, 20 a bullet. Starts at 6. Goes from 0 to 100.
- **Floppiness**: 0 keeps the joints stiff and springing back to the pose, 1 lets the whole body flop. Starts at 0.7. Goes from 0 to 1.
- **Advanced settings**: Shows the floor, gravity, bounce, friction and the Start now socket. A switch, off to start with.
- **Floor**: Under the feet: the floor is where the standing character's feet are (or the ground of a wired camera). Custom height: use the number below. Off: it falls for ever. Choices: Under the feet; Custom height; Off. Starts as Under the feet.
- **Floor height**: Up is positive. Starts at -1. Goes from -50 to 50.
- **Gravity**: In scene units per second squared. Starts at 9.81. Goes from 0 to 100.
- **Bounce**: Starts at 0.1. Goes from 0 to 1.
- **Friction**: How much the body grips the floor. 0 is ice. Starts at 0.8. Goes from 0 to 3.

## Wires in

- [Start now](../wires/number.md) _(optional)_: A single number.

## Wires out

- [Ragdoll](../wires/ragdoll.md): When a 3D character goes limp and how hard it is knocked.
- [Preview](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [3D Character](character-3d.md)
- [Physics](physics.md)

## See it working

These templates use it. Open one and press play.

- **Ragdoll fall** (template): The built-in mannequin is hit in the left shoulder from the front one second in, goes limp and falls. Change Start at, or drag the red dot and arrow on the Ragdoll node. Press play.
