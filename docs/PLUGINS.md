# Plugins

A plugin adds nodes to RSMPS without rebuilding the app. Once installed it is stored in the browser
and behaves exactly like a built-in node: add menu, search, inspector, saving in project files.

There are two formats:

1. **A single `.js` file** (format 1) of node definitions: described first, below.
2. **A plugin pack, `.rsmps-plugin`** (format 2): a zip that can also add templates, "Do more" buttons, inspector panels, viewer tools,
   full-screen pages, pictures, models and sounds, and can ask for a licence key. See "Plugin packs" further down.

> **Security warning.** A plugin is JavaScript that runs inside the app page with **full page
> privileges**: it can read your imported media, your saved projects and anything else the page can
> reach, and it can make network requests. Only install plugin files you wrote yourself or trust
> completely. The app cannot sandbox them.

## What a plugin file looks like

- One plain ES module file (`.js` or `.mjs`).
- **No `import` statements.** Everything a node needs arrives through `ctx` in `render()`.
- The default export is a node definition object, or an array of them. It is the same object that
  `defineNode()` takes (see `docs/ENGINE.md`): `id`, `title`, `category`, `description`, `inputs`,
  `outputs`, `params`, `render(ctx)`, optional `summary`, `maskable`, `keywords`.
- The `id` must be **namespaced** with a slash: `myname/effect` (lowercase, digits, dashes). Built-in
  ids have no slash, so plugins can never replace them. An id already used by another plugin is rejected.
- The same rules as built-in nodes apply (`docs/ENGINE.md`): premultiplied RGBA8 textures,
  `unit: 'px'` for lengths, animate only from `ctx.time.phase` with whole cycles, no hidden state,
  no `Math.random()` (derive noise from a seed param and hashes), `maskable: true` instead of writing
  your own mask/mix.

If the file fails to load (syntax error, invalid definition, taken id), nothing is registered and the
Plugins panel shows the error next to the file.

## Complete example

`public/plugins/example-glitch.js` in this repository (served at `plugins/example-glitch.js`):

```js
export default {
  id: 'example/glitch',
  title: 'Glitch Bands',
  category: 'filter',
  description: 'Shifts horizontal bands of the image sideways, like a broken video signal.',
  keywords: ['glitch', 'shift', 'datamosh', 'vhs'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    amount: { type: 'number', default: 24, min: 0, max: 400, step: 1, unit: 'px', label: 'Shift' },
    bands: { type: 'number', default: 12, min: 2, max: 120, step: 1, integer: true, label: 'Bands' },
  },
  summary: (p) => `${p.bands} bands`,
  render(ctx) {
    const image = ctx.gpu.pass({
      label: 'example-glitch',
      size: ctx.in.image,
      textures: { src: ctx.in.image },
      uniforms: { amount: ctx.params.amount, bands: ctx.params.bands },
      wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let band = floor(uv.y * u.bands);
  let r = hash21(vec2f(band, 7.0)) * 2.0 - 1.0;
  let shift = select(0.0, r * u.amount / u.size.x, hash21(vec2f(band, 3.0)) > 0.5);
  return textureSampleLevel(src, smpNearest, vec2f(fract(uv.x + shift), uv.y), 0.0);
}`,
    });
    return { image };
  },
};
```

Things to notice: `amount` is a length (`unit: 'px'`), so `ctx.params.amount` is already in texels of
the input; the shader receives parameters as `u.<name>` and the output size as `u.size`; helpers such
as `hash21`, `unpremul`, `premul` come from the shader prelude (`src/engine/gpu/prelude.ts`).

## Installing, updating, removing

Install with the Plugins panel (choose the `.js` file). Installing a file with the same name
replaces the previous version. Removing a plugin unregisters its nodes; graphs that still use them
keep the nodes, which show an "Unknown node type (missing plugin?)" error until the plugin is
installed again. Installed plugins are re-registered automatically at every start-up.

## Custom Shader node vs a plugin

The built-in **Custom Shader** node (Stylize) lets you type a WGSL fragment shader straight into the
inspector. WGSL is the native, open-standard shading language of WebGPU (it reads like GLSL). The code is
either just the body of `fn fx(uv: vec2f, px: vec2f) -> vec4f`, or a full snippet that defines `fn fx`
(and helper functions) itself. Built-ins: `src(uv)` / `src2(uv)` (the two optional input images,
premultiplied), `HAS_SRC` / `HAS_SRC2`, `u.size`, `u.time` (seconds), `u.phase` (0..1 loop phase, use
whole cycles so it loops), `u.a` ... `u.d` (sliders, wire-able), `u.color`, plus the prelude helpers
(`unpremul`, `premul`, `luma`, `hash21`, `vnoise`, `loopNoise`, `hsvToRgb`, ...). Compile errors show on
the node with the line number of *your* code.

It is meant for quick experiments. The code lives in the project file as one text parameter and the node
has fixed inputs and sliders. To **ship** an effect (own name, own inputs, own labeled parameters, reuse
across projects), turn the shader into a plugin: copy the WGSL into the `wgsl` of a `ctx.gpu.pass(...)`
call as in the example above and give the plugin its own `params`.

## Group nodes vs a plugin

Most "new nodes" do not need a plugin. Select the nodes that make an effect and press **Ctrl+G**: they become one group node, wired exactly as
before. Expose the few parameters people should touch (right-click a parameter inside the group > Expose on group, or the Exposed list in the
inspector), give it a title, a color stripe and a description, then **Save as node...**: it appears in your add menu under the category you chose.
**Export node file...** writes a small `.rsmps-node.json` file anyone can drop on their graph.

| | Group node | Plugin |
| --- | --- | --- |
| Made of | existing nodes, wired | your own code (`render`, WGSL) |
| Runs code from the file | never: the file is data, validated on import | yes: the module is loaded and run |
| Needs | the node types it uses (a missing one is named on import) | nothing else |
| Speed | exactly the nodes inside: a group adds no pass | whatever the code does |
| Editing after adding | an editable copy (open it with a double-click) | change the source and reinstall |

Write a plugin when no combination of nodes can do it (a new shader, a new kind of analysis). A group can contain plugin nodes; whoever opens it
then needs that plugin installed too.

## Plugin packs (format 2)

A `.rsmps-plugin` file is a zip:

```
plugin.json     the manifest
main.js         one ES module, no imports; default export: function register(api) { ... } (may be async)
assets/**       pictures, models (.glb), sounds, fonts, json
```

Build one from a folder with `npm run plugin:pack -- <folder> [out-file]` (plain node, no extra tools). A small free example is in
`examples/plugin-pack/`. Install it in Plugins like a `.js` file. Installing the same pack id again replaces it (and keeps its licence key).

### plugin.json

```json
{
  "format": 2,
  "id": "rsmps-tabletop",
  "name": "RSMPS Tabletop",
  "version": "1.0.0",
  "author": "RSMPS",
  "description": "Tabletop RPG maps for phones lying on a table.",
  "minApp": "0.90.0",
  "entry": "main.js",
  "licence": { "kind": "gumroad", "productId": "abc123==", "buyUrl": "https://example.gumroad.com/l/tabletop" },
  "official": true
}
```

`id` is lowercase letters, digits and dashes and is the **namespace**: every id the pack registers (nodes, templates, actions, pages) must start
with `<id>/`, for example `rsmps-tabletop/token`. Anything else is refused, and if `register` throws, everything it added is rolled back and
the error is shown. `licence` and `official` are optional. `buyUrl` must be https. `official` only shows the Official badge when the licence
`productId` is also on the app's own list (`OFFICIAL_PRODUCTS` in `src/io/licence.ts`). Limits: 200 MB in total, 2000 files, `main.js` 8 MB, no
path with `..` or starting with `/`, assets only of the types picture, model, sound, font, json and txt.

### The api handed to register(api)

```ts
api.app = { version: string, isPhone(): boolean }
api.react                       // the app's own React (no imports needed)
api.ui = { Button, Toggle, Slider, Select, Section, Hint, useGraph, Preview, DisplayStart, ScreenJoin }   // the app's own small components

api.nodes.define(def | def[])   // same object as defineNode(); id must start with "<packId>/"
api.templates.add({ id, title, description, group, graph | build(ed) })
api.inspector.addAction({ id, nodeType, label, hint?, page: 'do-more', run(ed, nodeId) })
api.inspector.addPanel({ nodeType, Component })    // extra panel in that node type's inspector
api.viewer.addOverlay({ nodeType, Component })     // shown over the viewer while a node of that type is selected
api.pages.add({ id, title, icon?, Component })     // a full-screen page instead of the node graph
api.pages.open(id)                                  // show one of the pack's own pages now (a button or action can open it)
api.asset(path): string         // a blob address for assets/<path>
api.storage = { get(key), set(key, value), remove(key), keys() }   // small per-pack settings (1 MB), all async
api.editor(): PluginEditor
```

- **Templates** show in the templates list in their own `group` (for example "Tabletop"). `graph` is a project graph (`{ schema: 'rsmps/graph', version: 2, ... }`);
  `build(ed)` instead gets the editor of a fresh blank project and adds and wires nodes itself.
- **Actions** appear in the node's Do more tab under the pack's name. Everything `run` changes is ONE undo step.
- **Panels** get `{ node, nodeId, params, setParam(key, value), ed }`.
- **Overlays** get `{ node, nodeId, params, setParam, ed, width, height, box, toPicture(clientX, clientY) -> [u, v], toScreen(u, v) -> { x, y } }`:
  `width`/`height` are the picture in pixels, `box` is where the picture sits inside the overlay (CSS pixels), `toPicture` turns a pointer position into
  0..1 of the picture, `toScreen` turns a picture position back into overlay pixels. The overlay layer lets pointer events through: give your own handles
  `pointer-events: auto`.
- **Pages** get `{ ed, close() }`. They are listed under File > Pages (More > Pages on a phone) and in Plugins. The node graph keeps running underneath;
  a page changes nodes through `ed` like the inspector does. Back or Esc returns to the graph.
- **PluginEditor** (the only way to change the project): `addNodeAt(type, {x, y}, params?)`, `connect(from, to)`, `disconnect(edgeId)`, `setParam(nodeId, key, value)`,
  `setParams(nodeId, patch)`, `setParamQuiet(nodeId, key, value)` (a param with NO undo step, for momentary values and bookkeeping that are not something the user did; undo never takes it back), `importFiles(files)` (picture, sound and video files into the Media library, like the Media panel's import; resolves with `{ id, name, kind }` per file), `stateOf(nodeId)` (a read-only copy of what a live node last kept, see below), `playing()` / `setPlaying(on)` (is the playhead running; play or pause it from a tap, not an edit), `workMode()` / `setWorkMode('live' | 'render')` (the project's work mode, for one-step setups of live nodes), `select(ids)`, `batch(fn)` (everything inside is one undo step), `undo()`, `toast(text, kind?)`, `read()` (a copy of the shown nodes, wires
  and selection) and `subscribe(fn)`. Engine internals are not exposed. `api.ui.useGraph()` is the same as `read()` as a React hook.

### Live nodes and saved state

A pack's nodes may use `keepsState`, `keepsStateIf` (for example `(project) => project.workMode === 'live'`, so the node is a normal cached node in the other
work modes, like the Track node) and `persistState`, exactly as built-in nodes do (docs/ENGINE.md, "Game state"). `render` returns a reserved `state` (plain JSON)
and reads it back with `ctx.lastState()`. `persistState(state)` turns that state into a params patch; when the project is saved or autosaved the app writes the
patch into the node's params without an undo step, so the project reopens where the live session ended. Keep a signature of the params the state started from
inside the state so the node restarts when the user changes them (undo, inspector) but not from its own saved patch. Overlays and panels can draw live values with
`api.editor().stateOf(nodeId)`.

**`api.ui.DisplayStart`** (`<DisplayStart nodeId={outputId} />`) opens that Output in a window for a projector or second screen. **`api.ui.ScreenJoin`** (`<ScreenJoin nodeId={wallId} />`) is a Screen Wall's join panel (code, photo, screens). Both are missing before 0.90.1, so check before using them.

**Where a pack shows up.** Its templates and first page are on the start screen's **Plugins** tab. A template is on another tab too only if its `group` is named after one (`Games`, `3D`, `Live`...). While the project holds one of the pack's nodes, the pack's first page also has a button in the top bar.

**`api.ui.Preview`** shows one Output node (an Image Output) live inside a page: `<Preview nodeId={outputId} onTap={(u, v) => ...} />`. It reuses the
player's node feed (the one a Display window uses; it stops when the preview unmounts), so the node must be an Output and the project must be playing.
`onTap` gets a tap as 0..1 of the picture (u from the left, v from the top). Give the wrapper a definite height; the picture keeps its own aspect ratio.

**Sound from a page.** Audio lives on the node graph: a page never makes sound itself. It adds Audio File nodes (`importFiles`, `addNodeAt('audio-file', ...)`)
wired to an Audio Output with real wires, and then sets their params. An Audio File with `ownClock: true` ignores the playhead: a change of `playing` plays or pauses
it, and each change of `restart` starts it again from the beginning (a one-shot). A file with its own clock waits when the project opens, so loading a project never fires a sound.

`addNodeAt` adds a node and wires nothing (it never splices the node into the chain of the selected node, as the Add menu does); wire it yourself with `connect`.

A pack's pieces only touch what is wired to them. Wires are the only connections: do not add anything that changes nodes it is not wired to. If a
tool needs to wire things for the user, make real wires with `ed.connect` inside one `ed.batch`.

Removing or replacing a pack takes away everything it added: nodes, templates, buttons, panels, overlays, pages and the blob addresses.

### Licence keys (paid packs)

A pack whose `plugin.json` has a `licence` does **not run** until it has a valid key:

- Plugins shows it as **Needs a licence key** with a key box and a **Buy** link (`buyUrl`). In the Google Play build of the Android app (`?app=play`)
  the Buy link is hidden (Play forbids outside payment links); the key box still works.
- The key is checked with Gumroad (`POST https://api.gumroad.com/v2/licenses/verify`, fields `product_id`, `license_key`, `increment_uses_count`: true the
  first time on a device, false later). It is valid when Gumroad says success and the purchase is not refunded, disputed or charged back, and (for a
  membership) not ended, cancelled or failed.
- The app keeps the key, the time of the last good check, the buyer's email with only its first letter and domain (`m***@example.com`) and the use count.
- While online it checks again at most every 7 days (at start-up and when the device comes back online). **Offline it keeps working for 30 days** after the
  last good check; after that Plugins says "Connect to the internet once to check your licence" and the pack does not run (projects keep its nodes as
  "Needs the ... plugin").
- A refunded, disputed or disabled key stops the pack with a plain message. A reply that is not an answer (offline, server error) never counts as a bad key.
- The key is sent only to `api.gumroad.com`. It is never logged, never put in a project file or a share link.
- **Be honest about what this is:** JavaScript cannot be truly locked. The key is a gate that keeps the honest honest, not copy protection, and not a sandbox.

### Projects that use a plugin you do not have

A saved project lists the packs its nodes come from (`plugins: [{ id, name, version, buyUrl? }]`, only packs actually used, never a key). Opening it without
the pack (or without a licence) keeps every node and wire; those nodes say "Needs the <name> plugin" and, when the project knows the shop address, offer
**Get it**. The address must be https and is only opened when you tap the button. Other nodes are not affected.

### Security warning for packs

A pack is JavaScript that runs with **full page privileges**, exactly like a single `.js` plugin. The licence gate is not a sandbox, and the app cannot
check what a pack does. Only install packs from people you trust.
