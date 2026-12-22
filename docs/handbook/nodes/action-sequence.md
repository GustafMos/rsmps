# Action Sequence

_Generate_

Makes a person act out a little story: walk, stop, sink to the knees, fall and lie still.

## How to use

1. Add this node and wire "Body pose" into a 3D Character's "Body pose": it walks, stops and drops to its knees. Change the list in "Actions", one line each: the second it starts, then the move (walk, idle, kneel-down, kneel, fall-side, lie-side, or any move of Animation). Add blend=0.4 or speed=0.8 after it.
2. To walk somewhere, wire a Follow Path's Motion into both this node's "Motion" and the 3D Character's "Motion". The steps then match the ground covered, so the feet do not slide.
3. Turn up "Hurt" for short uneven steps, a limp, a bent back and a hanging head. "Hand on" lays a hand on the belly, side or chest; it lets go as the person falls.

## In more detail

A list of what a person does and when: walk, stand, drop to the knees, fall on the side, lie still, and any move of Animation. Wire the Body pose into a 3D Character. With a Motion wired the steps follow how fast it goes, and the feet do not slide.

## Settings

- **Actions**: One action a line: seconds, then the move. 0 walk, 9.5 idle, 12 kneel-down, 13.2 kneel, 18 fall-side, 19.7 lie-side. After a move: blend=0.4 (seconds of crossfade), speed=0.8. Text, starting as "0 walk
2.5 idle
3.5 kneel-down
4.7 kneel…".
- **Hurt**: 0 = fine. 1 = badly hurt: short uneven steps, a limp, bent over, the head down, small stumbles. Starts at 0. Goes from 0 to 1.
- **Hand on**: Holds a hand on a wound. It lets go when the person falls. Choices: Nothing; Belly; Side; Chest. Starts as Nothing.
- **Which hand**: The hand that holds, and the leg that limps. Choices: Right; Left. Starts as Right.
- **Body height** _(advanced)_: How tall the person is in metres, for how long the steps are. The Motion is read in metres. Starts at 1.75. Goes from 0.3 to 5.
- **Stumble pattern** _(advanced)_: Starts at 1. Goes from 0 to 9999, whole numbers only.
- **Ground rises ahead** _(advanced)_: The slope of the ground where the person kneels and lies, so the body rests on it. Starts at 0 degrees. Goes from -45 to 45.
- **Ground rises left** _(advanced)_: The same across, rising toward the person's left. Starts at 0 degrees. Goes from -45 to 45.

## Wires in

- [Motion](../wires/motion.md) _(optional)_: Where a 3D object is and how it is turned (position, rotation, size).

## Wires out

- [Body pose](../wires/body.md): Body poses found in the picture (where the head, arms and legs are).

## Connect next

- [3D Character](character-3d.md)
- [Follow Path](follow-path.md)
- [Animation](animation.md)
- [Locomotion](walk-run.md)
