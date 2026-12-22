# Animation

_Generate_

Gives a 3D Character a ready-made move to play, with no camera or video needed.

## How to use

1. Add this node, then wire its "Body pose" into a 3D Character's "Body pose". (Or right-click the 3D Character and choose "Add an animation": it does the wire for you.)
2. Pick the move in "Move": walk, jog, sprint, jump, sit, punch, dance and more, listed in groups. "Speed" plays it faster or slower. "Start at" waits that many seconds before the move begins.
3. Walk, jog, stand, sit and dance repeat over and over. Jump, punch, sit down and similar moves play once and then hold their last pose. Crouching, sitting and rolling lower the whole body by themselves.
4. Leave "Mirror" on in the 3D Character (it is on by default): then the moves use the character's own left and right. To pick the move from how something moves (stand, walk or run by speed), use Locomotion instead.

## In more detail

Plays one ready-made human move (stand, walk, jog, sprint, jump, crouch, sit, punch, dance and about forty more) as a Body pose. Wire it into a 3D Character's Body pose and the character does the move. Works with the mannequin and with your own .glb or .vrm character.

## Settings

- **Move**: Which move to play. Choices: Stand still; Stand and talk; Hold a torch; Crouch; Walk; Formal walk; Jog; Sprint; Crouch walk; Swim; Float in water; Jump: take off; Jump: in the air; Jump: landing; Roll; Punch: jab; Punch: cross; Get ready to punch; Hold a sword; Sword attack; Spell: raise hand; Spell: hold; Spell: cast; Spell: lower hand; Hold a pistol; Aim pistol up; Aim pistol ahead; Aim pistol down; Shoot pistol; Reload pistol; Sit down; Sit; Sit and talk; Stand up from sitting; Pick up from a table; Push; Press or open; Fix something, kneeling; Drive; Hit in the chest; Hit in the head; Fall down; Dance; Float upright; Wave hello; Drop to knees; Kneel, breathing; Fall on the side; Lie on the side. Starts as Walk.
- **Speed**: 1 is the normal speed. 2 is twice as fast. Starts at 1. Goes from 0.1 to 4.
- **Start at**: Seconds to wait before the move begins. Until then the first pose is held. Starts at 0 seconds. Goes from 0 to 600.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Body pose](../wires/body.md): Body poses found in the picture (where the head, arms and legs are).

## Connect next

- [3D Character](character-3d.md)
- [Locomotion](walk-run.md)
- [Body Pose](body-pose.md)
