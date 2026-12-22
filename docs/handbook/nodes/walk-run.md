# Locomotion

_Generate_

Makes a 3D Character stand, walk, run, jump and fall by itself, by looking at how fast the thing it follows is moving.

## How to use

1. Wire a Motion into "Motion", for example from a Walker (without it the character just stands), and wire this node's "Body pose" into a 3D Character's "Body pose".
2. Still: it stands. About "Walk speed": it walks. About "Run speed": it runs. In between it blends, and the feet follow the speed.
3. When the Motion says the character left the ground, it jumps, stays in the air pose and then lands. Above "Run speed" the run turns into a sprint.
4. Feet slide when your Walker moves faster or slower than "Walk speed" and "Run speed". Set them to the speeds your Walker really has.

## Needs to be wired

- **Motion** _(needed)_: A Motion with speed, for example from a Walker.

## In more detail

Picks the right move for a character from how fast it moves: standing still, walking, running, and jumping or falling when it is in the air. Wire a Motion in (for example from a Walker) and wire Body pose into a 3D Character.

## Settings

- **Walk speed**: How fast the character moves, in scene units per second, when it should walk at the normal pace. Starts at 1.6. Goes from 0.1 to 20.
- **Run speed**: How fast it moves when it should run (jog) at the normal pace. Starts at 4.5. Goes from 0.2 to 40.
- **Sprint speed** _(advanced)_: Faster than "Run speed" the run turns into a sprint, fully at this speed. Starts at 8. Goes from 0.3 to 60.
- **Standing** _(advanced)_: Choices: Stand still; Stand and talk; Hold a torch; Crouch; Walk; Formal walk; Jog; Sprint; Crouch walk; Swim; Float in water; Jump: take off; Jump: in the air; Jump: landing; Roll; Punch: jab; Punch: cross; Get ready to punch; Hold a sword; Sword attack; Spell: raise hand; Spell: hold; Spell: cast; Spell: lower hand; Hold a pistol; Aim pistol up; Aim pistol ahead; Aim pistol down; Shoot pistol; Reload pistol; Sit down; Sit; Sit and talk; Stand up from sitting; Pick up from a table; Push; Press or open; Fix something, kneeling; Drive; Hit in the chest; Hit in the head; Fall down; Dance; Float upright; Wave hello; Drop to knees; Kneel, breathing; Fall on the side; Lie on the side. Starts as Stand still.
- **Walking** _(advanced)_: Choices: Stand still; Stand and talk; Hold a torch; Crouch; Walk; Formal walk; Jog; Sprint; Crouch walk; Swim; Float in water; Jump: take off; Jump: in the air; Jump: landing; Roll; Punch: jab; Punch: cross; Get ready to punch; Hold a sword; Sword attack; Spell: raise hand; Spell: hold; Spell: cast; Spell: lower hand; Hold a pistol; Aim pistol up; Aim pistol ahead; Aim pistol down; Shoot pistol; Reload pistol; Sit down; Sit; Sit and talk; Stand up from sitting; Pick up from a table; Push; Press or open; Fix something, kneeling; Drive; Hit in the chest; Hit in the head; Fall down; Dance; Float upright; Wave hello; Drop to knees; Kneel, breathing; Fall on the side; Lie on the side. Starts as Walk.
- **Running** _(advanced)_: Choices: Stand still; Stand and talk; Hold a torch; Crouch; Walk; Formal walk; Jog; Sprint; Crouch walk; Swim; Float in water; Jump: take off; Jump: in the air; Jump: landing; Roll; Punch: jab; Punch: cross; Get ready to punch; Hold a sword; Sword attack; Spell: raise hand; Spell: hold; Spell: cast; Spell: lower hand; Hold a pistol; Aim pistol up; Aim pistol ahead; Aim pistol down; Shoot pistol; Reload pistol; Sit down; Sit; Sit and talk; Stand up from sitting; Pick up from a table; Push; Press or open; Fix something, kneeling; Drive; Hit in the chest; Hit in the head; Fall down; Dance; Float upright; Wave hello; Drop to knees; Kneel, breathing; Fall on the side; Lie on the side. Starts as Jog.
- **Sprinting** _(advanced)_: Choices: Stand still; Stand and talk; Hold a torch; Crouch; Walk; Formal walk; Jog; Sprint; Crouch walk; Swim; Float in water; Jump: take off; Jump: in the air; Jump: landing; Roll; Punch: jab; Punch: cross; Get ready to punch; Hold a sword; Sword attack; Spell: raise hand; Spell: hold; Spell: cast; Spell: lower hand; Hold a pistol; Aim pistol up; Aim pistol ahead; Aim pistol down; Shoot pistol; Reload pistol; Sit down; Sit; Sit and talk; Stand up from sitting; Pick up from a table; Push; Press or open; Fix something, kneeling; Drive; Hit in the chest; Hit in the head; Fall down; Dance; Float upright; Wave hello; Drop to knees; Kneel, breathing; Fall on the side; Lie on the side. Starts as Sprint.
- **Jumping** _(advanced)_: Choices: Stand still; Stand and talk; Hold a torch; Crouch; Walk; Formal walk; Jog; Sprint; Crouch walk; Swim; Float in water; Jump: take off; Jump: in the air; Jump: landing; Roll; Punch: jab; Punch: cross; Get ready to punch; Hold a sword; Sword attack; Spell: raise hand; Spell: hold; Spell: cast; Spell: lower hand; Hold a pistol; Aim pistol up; Aim pistol ahead; Aim pistol down; Shoot pistol; Reload pistol; Sit down; Sit; Sit and talk; Stand up from sitting; Pick up from a table; Push; Press or open; Fix something, kneeling; Drive; Hit in the chest; Hit in the head; Fall down; Dance; Float upright; Wave hello; Drop to knees; Kneel, breathing; Fall on the side; Lie on the side. Starts as Jump: take off.
- **In the air** _(advanced)_: Choices: Stand still; Stand and talk; Hold a torch; Crouch; Walk; Formal walk; Jog; Sprint; Crouch walk; Swim; Float in water; Jump: take off; Jump: in the air; Jump: landing; Roll; Punch: jab; Punch: cross; Get ready to punch; Hold a sword; Sword attack; Spell: raise hand; Spell: hold; Spell: cast; Spell: lower hand; Hold a pistol; Aim pistol up; Aim pistol ahead; Aim pistol down; Shoot pistol; Reload pistol; Sit down; Sit; Sit and talk; Stand up from sitting; Pick up from a table; Push; Press or open; Fix something, kneeling; Drive; Hit in the chest; Hit in the head; Fall down; Dance; Float upright; Wave hello; Drop to knees; Kneel, breathing; Fall on the side; Lie on the side. Starts as Jump: in the air.
- **Landing** _(advanced)_: Choices: Stand still; Stand and talk; Hold a torch; Crouch; Walk; Formal walk; Jog; Sprint; Crouch walk; Swim; Float in water; Jump: take off; Jump: in the air; Jump: landing; Roll; Punch: jab; Punch: cross; Get ready to punch; Hold a sword; Sword attack; Spell: raise hand; Spell: hold; Spell: cast; Spell: lower hand; Hold a pistol; Aim pistol up; Aim pistol ahead; Aim pistol down; Shoot pistol; Reload pistol; Sit down; Sit; Sit and talk; Stand up from sitting; Pick up from a table; Push; Press or open; Fix something, kneeling; Drive; Hit in the chest; Hit in the head; Fall down; Dance; Float upright; Wave hello; Drop to knees; Kneel, breathing; Fall on the side; Lie on the side. Starts as Jump: landing.

## Wires in

- [Motion](../wires/motion.md) _(optional)_: Where a 3D object is and how it is turned (position, rotation, size).

## Wires out

- [Body pose](../wires/body.md): Body poses found in the picture (where the head, arms and legs are).

## Connect next

- [3D Character](character-3d.md)
- [Animation](animation.md)

## See it working

These templates use it. Open one and press play.

- **Walk the hills** (template): Walk a person over hills with the camera behind them. Arrow keys or the on-screen stick walk, Shift runs, Space jumps.
