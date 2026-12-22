/**
 * "Live delay": how a node that looks back in time measures the way back on a LIVE source (camera, screen, phone). A live source has no past
 * to draw, so the engine answers from the pictures it kept (`Engine.liveRings`): by counting them back ('pictures'), or by the time they were
 * drawn at ('clock'). Nothing but live sources is affected. Every node with this setting passes `liveBy: p.liveDelay` in its look-back pulls.
 */
import type { ParamDef } from '../types';

export const liveDelayParam = {
  type: 'enum',
  default: 'pictures',
  options: [
    { value: 'pictures', label: 'By pictures' },
    { value: 'clock', label: 'By the clock' },
  ],
  label: 'Live delay',
  advanced: true,
  hint: 'On a live source: By pictures counts drawn pictures, so the delay grows when the computer is slow. By the clock keeps the delay the same in seconds and gets choppier instead.',
} satisfies ParamDef;
