# Let an AI assistant build your look

Tell Claude what you want ("make my clip look like a worn VHS tape with glow on the bright parts") and it builds
the node graph for you. It hands back a **link**. Open the link, press **Open in a new tab**, and the finished,
wired-up graph is there, ready for you to drop your clip into and tweak.

Nothing is uploaded. The link carries the graph itself (never your media), and every wire in it is a real, visible
wire you can follow, move or delete.

The installed app also brings the `rsmps` command, so `rsmps mcp` works without Node.js or a copy of the repository ([CLI.md](CLI.md#with-the-desktop-app)).

## Desktop app: one switch and one folder

In the RSMPS desktop app there is nothing to install.

1. Open **Settings** (the gear at the top).
2. Find **AI assistant** and turn on **Let AI assistants use RSMPS**.
3. Under **Folder for assistants**, press **Choose folder** and pick (or make) a folder. Put the pictures and videos
   the assistant may use in it.
4. For Claude Code, paste this into a terminal once:

   `claude mcp add --transport http rsmps http://127.0.0.1:47832/mcp`

It only works on this computer, and only while RSMPS is open and the switch is on. The setup below still works for
other cases, for example when you do not use the desktop app.

The assistant can then draw pictures and videos, save projects, pictures, videos and websites into that folder, and use
the pictures and videos that are in it. It can read media and save nowhere else: a path or a link that leads out of the
folder is refused, and so are hidden files. It never replaces a file it did not save itself (it saves "card 2.png" beside
yours, also when another program is holding its own file open). It does not start a save with less than 1 GB free on
that disk. A file may be 512 MB at most, the media of a project 2 GB. Without a folder it can still draw and show you
pictures. **Stop saving** forgets the folder and deletes nothing.

- "Make a title card that says WINTER SHOW and save the picture as `card`."
- "Save a 5 second video of it too."
- "Make a website from the road trip look with the pictures in my `trip` folder, and show it to me on a phone."

Things to know:

- Name your files by where they are in the folder (`a.jpg`, `trip/1.jpg`). To keep them in a project, the assistant saves
  it ending in `.rsmps.zip`; **Open** in the app opens it with its media.
- A website goes into a new folder. It is written again only if nothing in it changed and RSMPS has not been restarted
  since; otherwise the assistant takes a new name.
- A video the assistant stops half way is not saved. Nothing more is saved once you switch the connection off.
- The sizes of terrain and imported 3D model nodes are estimated.
- Drawing uses your graphics card, so turn the switch off during a live show.

## Set it up (once)

You need [Node.js](https://nodejs.org) 20 or newer and a copy of this repository (the folder with `package.json`).

1. In a terminal, open the repository folder and run `npm install`, then `npm run build:cli`.
2. Connect it to your assistant:

**Claude desktop**

1. Open Settings, then Developer, then Edit Config. This opens the file `claude_desktop_config.json`.
2. Add the `rsmps` part (change the path to where the repository is on your computer):

   ```json
   {
     "mcpServers": {
       "rsmps": {
         "command": "node",
         "args": ["/full/path/to/rsmps/dist-cli/rsmps.mjs", "mcp"]
       }
     }
   }
   ```

3. Quit Claude desktop completely and start it again. You should see "rsmps" in the tools list.

**Claude Code**

1. In a terminal run (with your own path):

   ```
   claude mcp add rsmps -- node /full/path/to/rsmps/dist-cli/rsmps.mjs mcp
   ```

2. Start `claude` and type `/mcp` to check that `rsmps` is connected.

## Things to ask

- "Make my clip look like a worn VHS tape with glow on the bright parts."
- "Turn a photo into 16-color pixel art with a dither, then show it on an old arcade monitor."
- "What looks do you have for pixel art?" (it lists the ready-made looks)
- "Take the look you just made and add film grain, and make the glow weaker."
- "Here is a link someone sent me. What does it do?" (paste the link)

## What you get back

1. **A link.** Open it in your browser. The app asks "Open shared graph?"; choose **Open in a new tab**.
2. **A short explanation of each step**, in plain words.
3. **What to drop where.** The graph arrives without media: drop your clip or picture on the node called
   "Drop your media here".
4. **One to three settings to play with**, and where they are.

If something in the request cannot work (an effect that does not exist, a setting outside its range, a wire that
does not fit), the assistant is told every problem at once and fixes it before giving you a link.

You can also ask it to save a `.rsmps.json` file on your computer (in the desktop app: in the folder you chose);
open it with **Open** in the app.

## Games

Ask for a game ("make a small kart game with a Play button") and the assistant builds it as a game: the link opens
a game tab with a **Play** button instead of a plain graph. The ready-made games show up in the list of looks.

## Settings you do not see at first

Some effects hide their finer settings until you tick **Advanced settings** on the node. If the assistant changes
one of them, it ticks that box for you, so you can see exactly what was changed.

## What the assistant can do

| Tool | What it is for |
| --- | --- |
| `find_nodes` | Search the effects by what they do ("glow", "film grain") |
| `describe_node` | Inputs, outputs, settings with their limits, and the "How to use" text of one effect |
| `handbook` | The node handbook as text: one effect's or wire type's page (what it does, how to use it, every setting in plain words, wires, what to connect next). No arguments gives the index; `query` searches |
| `list_looks`, `get_look` | The ready-made looks, and one as a starting point |
| `build_graph` | Check a graph and make the link (`name`, `project`, `nodes`, `wires`, optional `save_to`) |
| `edit_graph` | Change a graph or a link: add or remove nodes, set settings, add or remove wires |
| `edit_projects` | Change, add, remove or reorder single projects of a website (its Project List), without sending the whole list |
| `check_graph` | Check a graph or link and describe it, without changing anything |
| `check_model` | Build 3D shapes written as recipes and report their sizes, volumes and the gaps between them, with an optional small picture |
| `make_scene` | A whole 3D scene from one request (shapes, terrain, groups, copies, moving things, lamps, sea, camera), with sizes and a picture |
| `render_picture` | A PNG of any graph at one or a few times; `save_to` keeps it as a file, `raytraced` draws its 3D scenes raytraced. Only when the server runs on your computer |
| `export_website` | The live page of a graph as a folder ready for a web host; `media` puts your own files in. Only in the desktop app, or when the server runs from a copy of the repository |
| `screenshot_website` | A picture of an exported page at a window size (such as a phone's) and scroll position, or of one of its pages (`about`, `index`) |

Both website tools work in the desktop app as it is installed. From a copy of the repository they need Playwright with
its Chromium for the screenshots, and a graphics card (WebGPU) for the export.

### Keeping your pictures

With the local (stdio) server, and in the desktop app once a folder is chosen, `build_graph`, `edit_graph` and
`edit_projects` take `media` (`{ node: ["/path/a.jpg"] }`), `edit_projects` also takes `pictures` per project, and a
`save_to` ending in `.rsmps.zip` keeps those files in one project the app can open. Every tool that reads a graph by path
opens such a file. A file path written inside a graph itself is not read: media comes from `media`, `pictures` or a
`.rsmps.zip`. In the desktop app all of these are names inside the chosen folder. A hosted server has none of this.

Some pictures take longer than a tool call may. The desktop app and the local (stdio) server render those in the background: `"picture": "best"`
(raytraced, up to 256 samples or 10 minutes) or `"clip": true` (an mp4 next to `save_to`, or `{seconds, fps, size, raytraced}`)
on `make_scene` or `render_picture` answers at once with a job id and the normal view. `render_picture {"job": 1}` waits up
to 50 s and returns what there is; `{"job": 1, "stop": true}` ends it (a clip that is not finished is not saved). One job at
a time, and it ends with the server.
In the desktop app the video is made by the app's own exporter and saved in the chosen folder (`clip.mp4` when no
name is given; `.webm` where the computer cannot make H.264).

A graph is described as nodes with short names and wires like `"clip.image -> tape.image"`. The server only creates
the wires that are written down: nothing is connected for you behind the scenes.

## A 3D object in one request

"I want goggles with frosted glass, metal arms and water falling on them" is one `make_scene` call:

```json
{ "parts": { "frame": { "recipe": "...", "look": "black plastic" }, "lenses": { "recipe": "...", "look": "frosted glass" } },
  "water": "rain" }
```

Recipes may be in any unit (millimetres, say): the server measures the parts, scales the whole to fit, centres it, sets up
materials, light and camera, and returns an editable link, the sizes in your units and a picture. Also: `jelly`, `view`
(`front`, `threeQuarter`, `side`, `top`), `light`, `raytraced`, `picture` (`none`, `quick`, `good`), `save_to`.
Looks are words ("frosted glass", "chrome", "red plastic", "glowing blue"...) or `{ "base": "metal", "color": "#336699", "roughness": 0.4 }`.

### Whole scenes

The same tool takes a scene, all in one unit of your choice: parts that are groups, other parts again, any 3D model node or
terrain; copies (list, row, grid, ring, scatter) that can stand on another part; wear on a part (worn edges, rust, dirt, moss, snow, grime, damp) and ivy; paths that vehicles ride with their wheels on
the ramp; floating things; lamps (also inside a part), sun, sky, sea, haze, rain, camera moves, depth of field and finish. The
answer says how big each part is and where it ended up, and warns about what looks wrong. It is all ordinary nodes. Ask for
`handbook` page `scene` for every word and two full examples. To change a scene send only the difference:
`{ "change": "last", "lights": { "lamp": { "brightness": 2 } } }` (or the path of the saved `.scene.json`). Limits: 200 parts,
24 lamps, 512 KB. `edit_graph` can also draw the result (`picture`, `times`).

Pictures need WebGPU on the computer the server runs on. Without it everything else still works (sizes of
terrain and model nodes are then estimated). One picture is drawn at a time, with a 60 second limit.

## 3D shapes from text

A 3D Modeler can build its shape from a few lines of text, a *recipe* (the language: `handbook` page `recipe`, or
`rsmps model help`). The assistant tries the parts with `check_model`:

```json
{ "parts": { "frame": "r = slab (ellipse 52 40) 4 | cut (slab (ellipse 46 34) 8) | at 32 0 0\nr | mirror x | join (pipe 1.6 (path -9,7,0 0,11,0 9,7,0) 10)",
             "lens": "slab (ellipse 45.6 33.6) 2 | at 32 0 0 | mirror x" },
  "gaps": [["lens", "frame"]], "preview": "iso" }
```

and then builds the graph: one 3D Modeler per part, each with its own Material, all wired into one 3D Scene. Recipes use
scene coordinates, so leave the parts unturned and unscaled:

```json
{ "nodes": [
    { "id": "frame", "type": "modeler-3d", "params": { "startShape": "recipe", "recipe": "...", "rotX": 0, "rotY": 0, "objectScale": 1 } },
    { "id": "lens",  "type": "modeler-3d", "params": { "startShape": "recipe", "recipe": "...", "rotX": 0, "rotY": 0, "objectScale": 1 } },
    { "id": "metal", "type": "material" }, { "id": "glass", "type": "material" },
    { "id": "scene", "type": "scene-3d" }, { "id": "out", "type": "image-out" } ],
  "wires": [ "metal.material -> frame.material", "glass.material -> lens.material",
             "frame.model -> scene.models", "lens.model -> scene.models", "scene.image -> out.image" ] }
```

## Options

```
rsmps mcp                       talk to one assistant on this computer (stdio, the default)
rsmps mcp --app-url <url>       which copy of the app the links open (default https://gustafmos.github.io/rsmps/)
rsmps mcp --http <port>         serve over HTTP instead (see below)
```

If you run the app yourself (`npm run dev`), use `--app-url http://localhost:5173/` so links open your copy.

## Host it online (optional)

`rsmps mcp --http 8787` serves the same tools at `http://127.0.0.1:8787/mcp` using the MCP "Streamable HTTP"
transport, in stateless mode: every request is independent, so you can put several copies behind a load balancer.
Use `--host 0.0.0.0` to listen on all addresses. It never reads or writes files (`save_to` is ignored), draws no pictures and has no
sign-in of its own: put it behind your own HTTPS proxy and access control before exposing it to the internet.

## For people who add things to the app

The server keeps up by itself. A test (`src/mcp/coverage.test.ts`) runs every node and every template through the
assistant's tools, so:

- New nodes and templates appear automatically. If one cannot be described, built or shared, the test fails.
- A new wire type or media kind needs one line of plain words in `src/mcp/tools.ts` (`SOCKET_WORDS` or
  `ACCEPT_WORDS`), or the type check fails.
- A new setting type must be handled in `checkParam` and `describeParam`, or the type check fails.
