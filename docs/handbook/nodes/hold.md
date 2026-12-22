# Sample & Hold

_Math & Utility_

Update a number only now and then and keep it still in between: every few frames, or whenever a trigger number goes above 0.5 (for example a MIDI note).

## How to use

1. Wire a number into Number.
2. You can also wire a number into Trigger (optional).
3. Change Update, Every N frames and Look back in the panel until it does what you want. Look back: If no trigger happened this recently the value stays at what it was at the start of this window.
4. Use the Number output: wire it into the small socket beside any setting to make that setting follow it.

## Needs to be wired

- **Number** _(needed)_: Wire a number here.

## Settings

- **Update**: Choices: Every few frames; When the trigger fires. Starts as Every few frames.
- **Every N frames**: Starts at 4. At least 1.
- **Look back**: If no trigger happened this recently the value stays at what it was at the start of this window. Starts at 4 seconds. Goes from 0.1 to 60.
- **Loop with project**: Steps follow the loop and triggers wrap around it. Turn off for live signals. A switch, on to start with.
- **Live delay** _(advanced)_: On a live source: By pictures counts drawn pictures, so the delay grows when the computer is slow. By the clock keeps the delay the same in seconds and gets choppier instead. Choices: By pictures; By the clock. Starts as By pictures.

## Wires in

- [Number](../wires/number.md) _(needed)_: A single number.
- [Trigger](../wires/number.md) _(optional)_: A single number.

## Wires out

- [Number](../wires/number.md): A single number.

## Connect next

- [LFO](animate.md)
- [Beat Detector](beat-detect.md)
- [MIDI Trigger](midi-trigger.md)
