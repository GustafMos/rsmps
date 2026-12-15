import { defineNode } from '../../define';
import { DEPTH_PARAMS, renderDepthHeuristic, type DepthHeuristicCtx, type DepthHeuristicParams } from '../../lib/depth-heuristic';

/**
 * Depth from Image: an instant, no-download GUESS of how far away every part of a picture is, built from cheap visual cues.
 * Output convention (lib/depth.ts): white = near, black = far, r = g = b in 0..1, rgba16float. Not a measurement: a layered
 * depth that makes Image to Splats / Defocus / Depth Slice / Image to 3D relief look plausible. The optional AI Depth node
 * (`depth-ai`) plugs into the same sockets and uses this very estimate as its stand-in until its model has run.
 *
 * The pipeline, the cue presets and the parameter schema live in `lib/depth-heuristic.ts` (shared with AI Depth).
 */
export default defineNode({
  id: 'depth-estimate',
  title: 'Depth from Image',
  category: 'composite',
  description:
    'Guesses how far away every part of a picture is from cheap visual cues (lower in frame is nearer, sharp is nearer, the subject is nearer, haze is farther, motion, brightness, color) and makes a depth map: white = near, black = far. Instant, nothing to download. It is a layered GUESS, not a measurement: good enough to give Image to Splats, Lens Blur, Depth Slice or Image to 3D relief believable depth from one photo. For depth from a neural model, use AI Depth (optional download, runs on your own GPU).',
  guide: {
    does: 'Guesses how far away every part of a picture is from cheap visual cues (lower in frame is nearer, sharp is nearer, the subject is nearer, haze is farther, motion, brightness, color).',
    steps: [
      'Wire a picture into Picture.',
      'You can also wire a mask into Subject mask and a mask into Nearer paint (optional).',
      'Change Look, Work size and Ground in the panel until it looks right. Look: A preset overrides the cue controls it lists. Choose Custom to use every control as set.',
      'Its outputs are Depth, Preview and Mask (near = white): wire the ones you need into the nodes that use them.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['depth-ai', 'depth-convert', 'depth-slice'],
  },
  keywords: ['depth map', 'z depth', 'estimate', '2.5d', 'parallax', 'monocular', 'guess', 'distance', 'depth', 'photo to 3d', 'near far', 'relief', 'midas', 'depth anything', 'Depth from Picture'],
  cpu: true,
  inputs: {
    image: { type: 'image', required: true, label: 'Picture' },
    subjectMask: { type: 'mask', label: 'Subject mask' },
    nearer: { type: 'mask', label: 'Nearer paint' },
    farther: { type: 'mask', label: 'Farther paint' },
    flow: { type: 'image', label: 'Flow' },
  },
  outputs: { depth: { type: 'image', label: 'Depth' }, preview: { type: 'image', label: 'Preview' }, mask: { type: 'mask', label: 'Mask (near = white)' } },
  optionalOutputs: ['preview', 'mask'],
  params: DEPTH_PARAMS,
  summary: (p, wired) => `${p.preset !== 'custom' ? p.preset : 'custom cues'}${wired?.has('flow') && p.motion > 0 ? ' + motion' : ''}`,
  async render(ctx) {
    return renderDepthHeuristic(ctx as unknown as DepthHeuristicCtx, ctx.params as unknown as DepthHeuristicParams);
  },
});
