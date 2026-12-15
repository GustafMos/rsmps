import type { Try } from '../types';

export const TRIES: Try[] = [
  // Layers (pro overhaul, phase 5b PR B)
  {
    id: 'b90-29-attach-pick-layer',
    version: '0.90.0-beta.29',
    title: 'A picture that carries its depth',
    steps: [
      'Look at the picture: a sunset gradient with Depth from Picture beside it. Click Attach Layer. It says "Depth layer attached".',
      'Look at the viewer: the line above the picture says "+ Depth". The picture now carries a depth map, and Exposure after it keeps it.',
      'Click Pick Layer. Its Layer setting is Depth, and the picture it makes is the depth map: white is near, black is far.',
      'Change Layer in Pick Layer to Normals. The node says "This picture has no Normals layer" and shows nothing.',
    ],
    expect: 'The viewer shows the sunset with "+ Depth" next to its size. Pick Layer on Depth shows the grey depth map. On Normals it shows nothing and says there is no Normals layer.',
    nodes: [
      { id: 'sky', type: 'gradient', at: [0, 0], label: 'Sky', params: { kind: 'linear', angle: 90 } },
      { id: 'depth', type: 'depth-estimate', at: [390, 0], label: 'Guess how far away things are' },
      { id: 'attach', type: 'attach-layer', at: [780, 0], label: 'Put the depth on the picture', params: { layer: 'depth' } },
      { id: 'exposure', type: 'exposure', at: [1170, 0], label: 'Brighter, depth kept', params: { stops: 0.5 } },
      { id: 'pick', type: 'pick-layer', at: [1560, 0], label: 'Take the depth out again', params: { layer: 'depth' } },
      { id: 'out', type: 'image-out', at: [1950, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['sky>depth', 'sky>attach.image', 'depth.depth>attach.layerPicture', 'attach>exposure', 'exposure>pick', 'pick>out'],
    focus: 'out',
  },
  {
    id: 'b90-29-attach-depth-button',
    version: '0.90.0-beta.29',
    title: 'Attach depth in one step',
    steps: [
      'Click Depth from Picture and open Do more in the inspector.',
      'Press Attach as Depth layer. An Attach Layer appears to the right, already wired.',
      'Click the new Attach Layer. Image comes from the Sky and Layer picture comes from the depth.',
      'Press undo. The Attach Layer goes away in one step.',
    ],
    expect: 'One new Attach Layer, selected, wired from the sky and from Depth from Picture. Undo removes it.',
    nodes: [
      { id: 'sky', type: 'gradient', at: [0, 0], label: 'Sky', params: { kind: 'linear', angle: 90 } },
      { id: 'depth', type: 'depth-estimate', at: [390, 0], label: 'Guess how far away things are' },
      { id: 'out', type: 'image-out', at: [780, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['sky>depth', 'sky>out'],
    focus: 'out',
  },
  // 3D Scene: Output AOVs
  {
    id: 'b90-29-scene-output-aovs',
    version: '0.90.0-beta.29',
    title: '3D Scene sends its depth',
    steps: [
      'Look at the picture: a ball in a 3D Scene with Output AOVs switched on, followed by Pick Layer set to Depth.',
      'Look at the viewer: the line above the picture says "+ Depth" and "+ Normals" when you view the 3D Scene.',
      'Click Pick Layer. The picture it makes is the scene depth: the ball is a grey shape on black.',
      'Click the 3D Scene, tick Advanced settings, and switch Output AOVs off. Pick Layer now says the picture has no Depth layer.',
    ],
    expect: 'With Output AOVs on, Pick Layer shows the ball as a depth picture and the 3D Scene picture carries Depth and Normals. With it off the layers are gone.',
    nodes: [
      { id: 'ball', type: 'object-3d', at: [0, 0], label: 'Ball', params: { shape: 'sphere', rotX: 0, rotY: 0, rotZ: 0, objectScale: 0.8, colorMode: 'override', baseColor: [0.85, 0.4, 0.3, 1] } },
      { id: 'scene', type: 'scene-3d', at: [390, 0], label: '3D Scene', params: { sendLayers: true } },
      { id: 'pick', type: 'pick-layer', at: [780, 0], label: 'Take the depth out', params: { layer: 'depth' } },
      { id: 'out', type: 'image-out', at: [1170, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['ball.model>scene.models', 'scene>pick', 'pick>out'],
    focus: 'out',
  },
  // Depth nodes read the Depth layer (PR C)
  {
    id: 'b90-29-lens-blur-depth-layer',
    version: '0.90.0-beta.29',
    title: 'Lens Blur finds the depth on the picture',
    steps: [
      'Look at Lens Blur: its Depth socket has no wire.',
      'Click Lens Blur. The line under it says "Using the picture\'s Depth layer".',
      'Click Attach Layer and change Layer to Matte. Lens Blur now blurs the whole picture evenly and the line goes away.',
      'Set Layer back to Depth.',
    ],
    expect: 'With the Depth layer attached, Lens Blur keeps the focus band sharp and says it is using the picture\'s Depth layer, with nothing wired into its Depth socket.',
    nodes: [
      { id: 'sky', type: 'gradient', at: [0, 0], label: 'Sky', params: { kind: 'linear', angle: 90 } },
      { id: 'depth', type: 'depth-estimate', at: [390, 0], label: 'Guess how far away things are' },
      { id: 'attach', type: 'attach-layer', at: [780, 0], label: 'Put the depth on the picture', params: { layer: 'depth' } },
      { id: 'exposure', type: 'exposure', at: [1170, 0], label: 'Brighter, depth kept', params: { stops: 0.3 } },
      { id: 'lens', type: 'lens-blur', at: [1560, 0], label: 'Blur by distance', params: { radius: 20 } },
      { id: 'out', type: 'image-out', at: [1950, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['sky>depth', 'sky>attach.image', 'depth.depth>attach.layerPicture', 'attach>exposure', 'exposure>lens', 'lens>out'],
    focus: 'lens',
  },
];
