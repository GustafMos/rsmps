import { defineNode } from '../../define';

/**
 * Terrain Placement: gives a terrain a size in the world and a spot, and sends it on with that attached. Terrain 3D draws it exactly there, and a
 * Walker wired to the same node walks on exactly that ground. It is the one place the land's size is set, so what you see and what the
 * person stands on cannot drift apart. Nothing here touches the heights: any edit (erosion, terraces, smoothing) goes in front of it.
 */
export default defineNode({
  id: 'terrain-place',
  title: 'Terrain Placement',
  category: 'terrain',
  description: 'Sets how big the land is and where it sits in the world. Wire it into Terrain 3D to draw it, and into a Walker so the person walks on exactly that ground.',
  guide: {
    does: 'Makes the land a real size in the world (a person is about 1.5 wide units tall) and keeps drawing and walking in step.',
    steps: [
      'Wire your land (Hills, Mountains, or after any edits) into Terrain.',
      'Set Width: 200 or more feels like a world to walk around in. Height sets how tall the hills are.',
      'Wire Terrain onward into Terrain 3D (to see it) and into a Walker (to walk on it).',
    ],
    needs: [{ input: 'terrain', hint: 'The land to place.' }],
    seeAlso: ['terrain-3d', 'walker', 'terrain-hills'],
  },
  keywords: ['terrain', 'land', 'place', 'size', 'scale', 'world', 'game', 'walk', 'width', 'height', 'position', 'Place the land'],
  inputs: { terrain: { type: 'terrain', required: true, label: 'Terrain' } },
  outputs: { terrain: { type: 'terrain', label: 'Terrain', hint: 'The land with its size and place. Wire it into Terrain 3D and into a Walker.' } },
  params: {
    width: { type: 'number', default: 200, min: 0.5, max: 1000, softMax: 400, step: 0.5, scrubSpan: 100, label: 'Width', hint: 'How wide the square of land is, in scene units. A person is about 1.5 units tall, so 200 is a big world.' },
    height: { type: 'number', default: 8, min: 0, max: 200, softMax: 40, step: 0.1, scrubSpan: 10, label: 'Height', hint: 'How tall the hills are, lowest ground to highest peak.' },
    moveX: { type: 'number', default: 0, min: -500, max: 500, softMax: 100, step: 0.1, scrubSpan: 20, label: 'Move X', group: 'Place', advanced: true },
    moveY: { type: 'number', default: 0, min: -200, max: 200, softMax: 20, step: 0.1, scrubSpan: 6, label: 'Move Y', group: 'Place', advanced: true, hint: 'Up is positive.' },
    moveZ: { type: 'number', default: 0, min: -500, max: 500, softMax: 100, step: 0.1, scrubSpan: 20, label: 'Move Z', group: 'Place', advanced: true, hint: 'Away from the camera is positive.' },
  },
  summary: (p, wired) => (wired && !wired.has('terrain') ? 'Wire a terrain in to place it' : `${p.width} wide, ${p.height} tall`),
  render(ctx) {
    const p = ctx.params;
    const t = ctx.in.terrain;
    return { terrain: { ...t, place: { width: p.width, height: p.height, moveX: p.moveX, moveY: p.moveY, moveZ: p.moveZ } } };
  },
});
