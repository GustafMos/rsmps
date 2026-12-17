// Example RSMPS plugin pack (format 2). One ES module, no imports.
// The default export is register(api); everything is added through `api`. Every id starts with the pack id and a slash.
export default function register(api) {
  api.nodes.define({
    id: 'example-pack/tint',
    title: 'Warm / Cool Tint',
    category: 'color',
    description: 'Pushes the picture towards warm (orange) or cool (blue).',
    keywords: ['tint', 'warm', 'cool', 'white balance'],
    inputs: { image: { type: 'image', required: true, label: 'Image' } },
    outputs: { image: { type: 'image', label: 'Image' } },
    maskable: true,
    params: {
      warmth: { type: 'number', default: 0.4, min: -1, max: 1, step: 0.01, label: 'Warmth' },
      amount: { type: 'number', default: 0.8, min: 0, max: 1, step: 0.01, label: 'Amount' },
    },
    summary: (p) => (p.warmth >= 0 ? 'warm' : 'cool') + ' ' + Math.round(p.amount * 100) + '%',
    render(ctx) {
      const image = ctx.gpu.pass({
        label: 'example-pack-tint',
        size: ctx.in.image,
        textures: { src: ctx.in.image },
        uniforms: { warmth: ctx.params.warmth, amount: ctx.params.amount },
        wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = unpremul(textureSampleLevel(src, smpLinear, uv, 0.0));
  let tint = vec3f(1.0 + 0.25 * u.warmth, 1.0, 1.0 - 0.25 * u.warmth);
  return premul(vec4f(mix(c.rgb, c.rgb * tint, u.amount), c.a));
}`,
      });
      return { image };
    },
  });

  api.templates.add({
    id: 'example-pack/warm-field',
    title: 'Warm field (example pack)',
    description: 'A colourful field run through the pack\'s Warm / Cool Tint node.',
    group: 'Color',
    graph: {
      schema: 'rsmps/graph',
      version: 2,
      name: 'Warm field',
      project: { width: 1280, height: 720, fps: 25, duration: 4, loop: true },
      nodes: [
        { id: 'src', type: 'voronoi', x: 0, y: 0, params: { mode: 'cells', scale: 160, motion: 0 } },
        { id: 'tint', type: 'example-pack/tint', x: 260, y: 0, params: { warmth: 0.6, amount: 0.8 } },
        { id: 'out', type: 'image-out', x: 520, y: 0, params: {} },
      ],
      edges: [
        { id: 'e1', from: { node: 'src', port: 'image' }, to: { node: 'tint', port: 'image' } },
        { id: 'e2', from: { node: 'tint', port: 'image' }, to: { node: 'out', port: 'image' } },
      ],
    },
  });

  // A "Do more" button on the pack's own node: reads a look from assets/presets.json and sets it in ONE undo step.
  let next = 0;
  api.inspector.addAction({
    id: 'example-pack/next-look',
    nodeType: 'example-pack/tint',
    label: 'Try the next look',
    hint: 'Cycles Warm, Cool and Neutral. One undo step each.',
    page: 'do-more',
    async run(ed, nodeId) {
      const res = await fetch(api.asset('presets.json'));
      const looks = (await res.json()).looks;
      const look = looks[next++ % looks.length];
      ed.batch(() => ed.setParams(nodeId, { warmth: look.warmth, amount: look.amount }));
      ed.toast('Look: ' + look.name, 'ok');
    },
  });
}
