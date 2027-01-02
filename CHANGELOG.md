# Changelog

All notable changes to RipScorpy Media Processing Suite (formerly PixelArtify Studio) are documented here.

## [Unreleased]

## [0.90.1] - 2027-01-02

RSMPS 0.9.1: **Match Cut**, **Hand Tracking**, a start page tab for plugins, and fixes for phones and videos.

### Added
- **Match Cut** node: cuts fast through many pictures and videos with one pattern held in the same spot. Add the node and press Play to see it on made-up circles, then press **Add pictures** in its settings (or wire them into **Pictures**), pick a pattern (circle, color, face, object, or a box you draw; with Object, "cat face" or "dog face" lines up on the animal's face) and press **Process**. The cuts run in the order of the curve you choose. **Rotate per cut** turns each new picture further than the last, **Hold** counts in seconds or frames, and **Set length** makes the project just long enough to show each match once. **Start on this** and **End on this** make the cuts move gradually from one picture to another.
- **Hand Tracking** node: finds your hands and fingers in a camera or video. Wire **Finger frame** into the Mask of any effect and the effect shows only inside your thumbs and index fingers. New template **Effect in a finger frame**.
- A **Plugins** tab on the start page with every installed pack, and a button in the top bar that takes you back to a pack's page while the project uses it. Plugin pages can show the projector and phone-join controls.

### Changed
- **Depth Fire & Smoke**: Zoom now starts at 1, so the picture is a little bigger in a new node. Saved projects look the same.

### Fixed
- Working with many videos could end in a "codec" or "cannot play" error until restart. Clips not in use are now given back, a failed clip or picture is tried again, and the message names the file that cannot be read.
- **Typing a number on a phone**: tapping a value opens the keyboard again instead of the setting's menu. Press and hold the setting's **name** for the menu (wires, keys, Audio Reactive).
- Long menus on a phone have a **✕** to close them and are shorter: **Audio Reactive** opens as its own page.
- The **Now** button is only on settings that are a moment, such as **Start at** or **Freeze at**, not on lengths like **Hold**.
- A Display window or plugin preview showing the same Output as the viewer is no longer blurry while playing.

### Not tested everywhere yet
- Match Cut has not been tried on a large set of real photos or on a real phone.
- Hand Tracking has not been tried on a real phone.
- The plugin projector and phone controls have not been tried with a real projector or phones.

## [0.90.0] - 2026-12-28

RSMPS 0.9, the first full release since 0.80.1: points by the million, raytraced 3D, fire, smoke and water, live depth, layers and drawing, websites built from nodes, and effects you can make yourself.

If you have the desktop app on a Mac, **install this version by hand once** (download the .dmg and move RSMPS into Applications), unless you are already on 0.90.0-beta.59 or later.

Everything below is new since 0.80.1. The beta sections further down list every change one by one.

### Points and simulation
- Turn pictures, 3D models, smoke and fire into points, millions of them, moving on the graphics card: pick, shape, join, tear apart, and turn them back into pictures, masks, landscapes or solids.
- Simulate liquid, sand, snow, jelly, metal and foam that meet 3D objects, and draw liquid as one glossy surface.
- **To Points takes a Depth picture**, so a photo becomes points in 3D. New template **Photo to 3D points**.

### 3D
- A full-size 3D workspace, groups and arrays of models, paths they can ride, and water, clouds, terrain and rain around them.
- **Raytraced** pictures with glass, sky light, smoke, fire and water.
- Physical materials, 42 ready-made ones built from nodes, mixed and worn by place, and ivy that climbs a model.
- Lamps for 3D scenes, and **Relight** for new light on a video, photo or camera.
- **Save as .glb** for Blender, web pages and game engines.
- 3D Character: lists of actions, your own body parts, footprints, drips and snow.

### Live and depth
- **Live Depth** from a camera or playing video, with smoke, fire and rain that land on what is in the picture.
- Projection mapping (corner pin, mesh warp, edge blend) and Screen Wall on several monitors, with touch.
- Virtual camera and microphone for other apps, and a sharper Go live stream.

### Video, pictures and design
- **Layers panel** with effect layers, masks and groups.
- **Draw** on the picture with a pen and shapes, and open or save SVG files.
- Media Timeline transitions, drag and drop, and fitting an edit to the loop.
- One-click grading, Color Match, High precision, a PAL decode look, and Crop to 9:16, 4:5, 1:1 or 16:9.
- AI Depth: a Large model, Passes and Near range for faces.

### Websites, your own effects and AI assistants
- Build a website from nodes that runs live, with website templates and export.
- Write your own effects with **Picture Formula**, save groups as your own nodes, and add plugin packs.
- AI assistants can build whole 3D scenes and websites, draw pictures and videos, and save them in a folder you choose. The desktop app comes with the `rsmps` command.

### The app
- A new start page with templates, floating cards, one menu bar on desktop, and much better phone screens (also sideways).
- The Mac app updates itself, installs COLMAP and FFmpeg with a button, and remembers camera and microphone permission.
- Trackpad: two fingers move, a pinch zooms.

### Fixed since beta 60
- On a beta with **Get beta updates** off, Check for updates no longer says you have the latest version: it says beta updates are off and has **Turn on and check**.

### Not tested everywhere yet
- The large depth model, Passes and To Points with depth have not run on a real graphics card.
- One-click updating on a Mac has not been tried on a Mac in daily use.

## [0.90.0-beta.60] - 2026-12-27

Cut a vertical picture out of a camera or video, send the picture to other apps on a Mac, and a Mac that stops asking for the camera and microphone again and again.

### Fixed
- **Mac: microphone and camera permission is remembered.** macOS asked again every time, because the app carried no signature it could tie the answer to. After installing this version it asks once more, then not again, updates included.
- **A refused microphone is no longer asked for again on every edit.** RSMPS tries again when you press play.

### Added
- Desktop app on a Mac: **Camera for other apps** now works, through the camera that comes with the free OBS app. Switch it on in OBS once; OBS stays closed after that. Pick **OBS Virtual Camera** in Zoom, Discord and others. The microphone works through BlackHole as before.
- **Crop has a Shape setting**: Free (as before), 9:16 vertical, 4:5, 1:1 or 16:9. The frame on the picture keeps that shape while you drag and size it, so you can cut a vertical picture out of a horizontal camera or video. With a shape, the result comes out at 1080 px on its short side (1080 x 1920 for 9:16), so effects after the Crop work at that size; Output size "As cut" keeps the slice's own pixels.

## [0.90.0-beta.59] - 2026-12-27

The Mac app can now update itself.

On a Mac, **install this version by hand once** (download the .dmg and move RSMPS into Applications). Updating with a click works from the version after this one.

### Added
- **The Mac app updates itself.** A newer version downloads inside RSMPS and installs on **Restart now** or when you quit. It follows **Settings, General, Get beta updates**: on for betas, off for full releases only. Tested on GitHub's Mac, not yet on a Mac in daily use.

## [0.90.0-beta.58] - 2026-12-27

Cached fire and smoke no longer flash, AI Depth can look closer at a face, and FFmpeg installs on a Mac.

### Added
- **AI Depth has a new setting Model: Small** (as before) **or Large** (Depth Anything 3 Mono Large, Apache-2.0, a 352 MB download from Plugins, AI models). Finer depth on thin things and outlines, and slower. There is also a new Model size, 1036 px. Saved projects keep the small model and their look. Not tried on a real graphics card or on video yet.
- **AI Depth "Passes" and "Near range"**, for a face in front of a deep background. Passes Two runs the model again on the near part (Three also on the middle), and Near range gives the near subject more of the black to white range. Not tried on video yet.

### Fixed
- **AI Depth lost contrast over a long clip**, so the later frames came out flatter than the first ones. Press Estimate depth again to get the new result; stored results stay as they are.
- **The screen flashed because saved frames were out of order.** With Depth Fire & Smoke, or a Depth Stabilizer, Depth Smoke or Rain on Depth over a moving depth picture, the picture builds on the frames before it, but Fill cache and playback saved frames from different runs and played them side by side. Now only one unbroken run from the first frame is played back. **Fill cache** draws it from the first frame in one pass while paused.
- Desktop app on a Mac: **FFmpeg** has an Install button under Plugins, Official add-ons, as on Windows.

## [0.90.0-beta.57] - 2026-12-26

Build a website from nodes, turn anyone into smoke and fire, walk around the rain, and install COLMAP on a Mac.

### Added
- **Websites that run live from your node graph.** The Page node's layout "Live, full screen" runs the graph behind real, selectable words and follows scrolling, the pointer and taps. **Export website** writes a folder for any web host; it works in browsers without WebGPU, shows sharp stills at once and keeps working on stills where the live picture cannot run.
- **A website** on the start screen (also New website... in the menus) and a Websites tab in the templates: finished looks such as Road trip, Pop-up book, Flower net, Picture river, TV wall, Free fall, Two faces, Endless rooms, Chrome words page and Live portfolio page.
- New website nodes: Page Input (one **Visitor** wire carries scrolling, pointer, taps and open projects), Project List (your projects written once), Endless Road, Free Fall, TV Wall, Disc Gallery, Pop-up Book, Flower Net, Turning Discs, Room Set, Nested Rooms, Picture Column, Look Slider, Depth Flight, Subject Points, Media Switcher, Pointer Trail, Light Shafts, Cloud Tunnel, Particle Reveal and Inflated Text. Big nodes hand their settings to small **Parts** ("+ Car", or Split into parts).
- **Media Switcher: Make depth maps** makes a depth map for every picture in the list and wires them in.
- **Save with media:** a project and all its files as one zip. Open reads it.
- AI assistants can build a whole website: add and change projects, export it and look at it.
- **Depth Fire & Smoke** (new node): whatever a depth picture sees gives off heavy smoke as a real gas in 3D, and can be set on fire. One step on any picture source: **Turn into fire and smoke**. On a Depth Smoke: **Set it on fire**. Template: **Burning portrait**. Speed on a real graphics card is not measured yet.
- **Depth Stabilizer** (new node): calms a flickering depth picture and fills the black holes a depth camera leaves. One step on Live Depth and AI Depth: **Steady this depth**.
- **Carrier Loss** shows a picture as a failing video signal: vertical streaks, blue light leaking over the dark, shredded half tones and torn lines, while light areas stay clean. New template **Broken Broadcast**.
- **Turn Mandelbulb, Hypercube and Frame Array by dragging the picture**, and look around in Fake 360 and Sweep 360 the same way. A 3D Camera can be wired into each.
- **Walk around the rain.** Drag on a Rain picture and it stands up in 3D from its depth, with a soft guess of what was behind people and things.

### Changed
- New Rain nodes have thin, see-through drops and fine spray where they land. **Splash detail** (Advanced settings) sets the spray. Saved projects keep their look.
- Desktop app: the **Folder for assistants** can now also be read, so an assistant can use the pictures and videos in it. It still reads and writes nowhere else.
- Desktop app: an assistant's first raytraced picture after each start of the app comes sooner.
- Desktop app, Go live: a sharper stream. It is recorded and encoded at higher quality, which adds about a second of delay.

### Fixed
- Trackpad (Mac and laptops): sliding two fingers now moves the node graph, the viewer, the 3D workspace and the curve editor, and a pinch zooms. A mouse wheel zooms as before; Cmd or Ctrl + scroll also zooms.
- Desktop app on a Mac: **COLMAP** installs (it stopped with "does not contain the expected program"). The add-ons list no longer shows Windows warnings or the NVIDIA version of COLMAP there.
- Nodes on a phone: X and Y fields no longer cover the settings above and below them.
- Phone: the Orbit view bar fits, so Keep this view is on screen.
- Desktop app, Go live: a small viewer or a low Preview quality no longer makes the stream blurry.

## [0.90.0-beta.56] - 2026-12-24

Rain wets your 3D models, bricks fit every piece of a wall, and the phone layout is tidied up, also sideways.

### Added
- **Rain on 3D models looks wet.** In a 3D Scene the drops of Liquid 3D (Start: Rain) lie flat on the surface, merge, run down and leave trails. On glass they act as small lenses. Fine mist gathers on everything, drops splash where they hit, water drips off rims, and the rain has near and far. It works with lamps and Raytraced. **Fine drops** and **Rain around** (Advanced settings) switch each part off at 0. Saved projects with this rain get the new look too.
- Material: **Texture placed by: Fit to pieces.** Whole bricks and courses on every separate piece of a model, with bricks turning the corners. The brick, plaster and Stone setts presets use it.
- Material: **Worn edges** (Advanced settings) rounds and chips the corners of displaced surfaces. On in Brick, Mossy brick, Mossy wall, Old plaster and Rock.
- Old plaster: **Damp**, a stain that climbs from the ground, and **Rain streaks** under sills.
- New material preset: **Worn tabletop**, a flat wooden desk with fine fibres, a dull uneven sheen and hairline scratches.
- Save as .glb: **File's own size** gives a loaded character or model the size and origin it has in its own file.
- Save as .glb: materials and copies have names, a loaded character keeps its own normal, roughness, metal and glow pictures, and wear, rust, dirt, moss and snow from a Wear Mask are saved in the part's own pictures (still models only).
- Command line: `rsmps model save` loads character files, takes `--input "Node=file"`, and has `--own-size`.
- Phone: **Share this look** is in More, under Export. It shares your nodes and settings without your pictures and videos.

### Changed
- Oak, Walnut and Maple are flat with fine pores: no more dents in their reflections.
- Wear Mask: dirt under ledges is softer and browner, with clean gaps between the runs.
- Scenes with a moving sky play faster: a Sky made of a moving picture or moving Clouds is worked out on the graphics card.
- 3D Scene: the first Raytraced picture is ready sooner.
- Phone: messages such as "Closed ... Reopen" are shorter and close with a tap. The support message is one line and waits until an editor is closed.

### Fixed
- AI assistants: asking for a raytraced picture of any graph works, and a picture without a 3D scene no longer gets advice about its sky and sun.
- Phone and tablet: tapping an output and then an input connects them again, and long press on the graph always works. When the app started slowly, the graph missed its touch controls.
- Phone: messages now show one at a time at the top, so they no longer cover the picture, the play bar or the tabs. Opening a template from a blank project no longer says a project was closed.
- Phone, sideways: Media and Outputs scroll together, video and sound editing have more height with Undo and Redo beside Done, and the tabs, play bar and support card stay in their places.
- Phone: output rows and the Export window show names in full more often, and a new project's nodes open large enough to read.
- Phone: the eye button no longer sits on the selection bar, Undo and Redo step aside while you name a project, and node search shows two lines of description.
- Phone: tapping an output to wire it no longer adds a second message on top of the connect bar, and opening a shared look closes the Share box.
- Media: files added just before the page reloads or closes are no longer lost without a word. The app asks before you leave while files are still being saved, names any file that did not make it on the next start, and says so when the browser has no room to save one.
- Media Timeline: dragging the round **+** on a cut now trims the clip on that side. A click still adds a transition.
- Media Timeline: the next clip is made ready before its cut, so playback waits less at cuts and at the loop restart.
- Sound starts in step with the picture, and no longer jumps or clicks when the project loop restarts.
- Phone: Frame shows all nodes when they fit, also with the phone sideways, where the second node used to end up off the screen.
- Phone: tapping an output and then an input connects the dot you tapped, not the one below it, and the "Tap an input to connect" bar no longer covers the nodes.
- Phone, sideways: the Test this beta bar no longer covers the tabs and the tracks.
- 3D Scene: smoke in a Raytraced picture keeps the color of the lamp behind it. A warm lamp used to burn out to white.
- 3D Modeler: a recipe shape no longer turns into a plain cube when another program rewrites the project file.
- Save as .glb: a 3D Character without a character file says that the built-in figure was saved.
- AI assistant: parts of a scene with short names keep them.

## [0.90.0-beta.55] - 2026-12-23

Take your 3D models out of the app with their materials on. Wood grain follows every board, water fills the joints between stones, edges wear and ivy climbs, and an AI assistant can save pictures and videos for you.

### Added
- **Save as .glb**: a 3D Scene, and every node with a 3D Model, saves as one file with its shape, part names and materials, for Blender, web pages and game engines. The button is in the Inspector and in the node's menu.
- Save as .glb: **With movement.** What moves in the project is saved as an animation, and a 3D Character or Animal 3D keeps its bones and the face shapes it uses. Untick it for one pose. Cloth, water and other shapes that change are saved as they are at the start. Lights and cameras are not saved.
- Group 3D: **Unit in metres** (Advanced settings) gives a saved .glb its real size.
- Material: **Texture runs along: Each piece.** Wood grain runs along the longest side of every separate board or beam, tilted ones too, and no two boards look the same. Oak, Walnut and Maple do this by themselves when you add them.
- **Wear Mask** (new node): finds a model's worn edges, inner corners, upward faces, the places near the ground and under ledges, from its shape. Wire it into **Where**. Inner corners and under ledges also see the other objects of the same 3D Scene (**Other objects too**), so dirt gathers where they meet.
- **Layered materials:** several Mix Materials can lie on one another, each in its own places. A 3D Scene draws them, also Raytraced.
- **Where** on Mix Material (two materials by place, with Edge height for moss on top or chipped paint) and on Scatter on Surface (copies grow only there).
- One-step setups on a Material: **Worn edges**, **Dirt in corners**, **Moss on top**, **Grime below ledges**. **Choose where they grow** on a Scatter on Surface, **Grow ivy on it** on a model in a 3D Scene.
- **Climbing Plant** (new node): ivy that creeps over a 3D model, round corners and over ledges. Animate Growth to watch it spread.
- New material presets: **Wood planks**, **Stone setts** (flat city paving in tight rows) and **Old plaster** (a brick wall with its plaster coming off, with sliders for how much has fallen, the cracks and the raised edge).
- Mix Material: **Fill low spots.** The second material lies like water, sand or snow: joints and dents fill first, the tops stay dry longest. **Puddles mirror** makes puddles smooth, still water while the ground between them keeps its look.
- Material: Relief scale (Advanced settings) makes all of its relief deeper or flatter at once.
- 3D Scene: **Firm contact**, stronger contact shadows under round shapes, so a ball no longer seems to float. Saved scenes keep theirs.
- Defocus: Smooth falloff. Depth Remap: Lens spacing.
- Desktop app: the **rsmps command** comes with it. A terminal or another program can render, check graphs, build 3D projects and run the assistant server without Node.js. The Windows installer adds it; elsewhere press Install in Settings, AI assistant, Command line.
- Desktop app: **Folder for assistants** (Settings, AI assistant). Choose a folder and an AI assistant can save projects there. It can save nowhere else and never replaces your files.
- Desktop app: AI assistants can now draw pictures and videos, and save them in that folder.
- AI assistant: every material preset works by name in a scene, takes a color and comes out in real-world size. New: real background blur from a camera f-stop, copies along a path, puddle size, copies that glow or turn to dark glass by chance (lit windows), and parts that keep their own names.
- AI assistant: a part of a scene can have wear (worn edges, rust, dirt, moss, snow, grime, damp) and ivy.
- Command line: `--input` loads 3D models (.glb, .gltf, .vrm, .obj), .cube LUTs, splats and subtitles, for example `--input "Hero=hero.glb"`. A file the node cannot take is named instead of dropped.
- Command line: `rsmps model save project.rsmps.json --out car.glb` saves a model (`--still` leaves the movement out), and `rsmps render --range 23.5-34` writes only a part of the timeline.
- **Wiki.** Short guides and a page for every node (what it does, when it was added and last changed, known limitations) at https://github.com/GustafMos/rsmps/wiki.
- Help: node pages list the node's known limitations.

### Changed
- Desktop app: the download is about 57 MB bigger on Windows, 72 MB on Linux and 95 MB on Mac, because the rsmps command comes with it.
- Graphics memory: when the browser hides the graphics card's name, a computer now gets 1024 MB instead of 384 MB.
- 3D Modeler: its Save as .glb is now the same button as everywhere else, with materials. Save as .obj stays.
- **Ivy on a wall** template: the wall is built like a real one, with whole stones, cap stones, a stone sill and a lintel.
- Material presets: the depth follows the Size setting. Leather has a finer, real-size grain.
- Footprints and Drip Trail no longer slow down as a scene gets longer (up to 8 times faster after 40 seconds).
- AI assistant: a scene in the Studio light stands before plain grey, the white lamp panels only show in reflections. A scene too long for a link is saved as a file, a heavy picture steps down in quality and says so, and all mistakes come in one answer.

### Fixed
- **Settings changed on a group or preset node, such as Brick color, were lost** in a shared file, a share link and a scene saved by an AI assistant. Files made before this fix need those settings set again.
- 3D Character: files that keep the body in centimetres and the bones in metres get their real size (Correct size, in Advanced settings; off in saved projects, so nothing already placed changes).
- 3D Character: every skin of a file moves, and a helmet or sword that hangs on a bone goes with it.
- A setting that goes by a wire, such as Edge height on Mix Material, now shows or hides on the node as it does in the settings panel.
- Body Pose and Face Capture behind a live camera no longer freeze the picture for about a second each time the loop restarts.
- Sky: light from a moving picture follows it on every frame of a render. It froze at the first frame.
- Desktop app: the AI assistant connection works again in the installed app. Settings said this version had none.
- AI assistant: tipped shapes keep the direction of their pattern when a group has many shapes, and a look written with the wrong word says so instead of coming out white.
- Command line: videos 1920, 1280 or 640 pixels wide can be read again, and upright phone videos are read upright with newer ffmpeg versions.
- Help: the first line of 16 node pages, such as CRT Display, no longer stops in the middle of a sentence.

## [0.90.0-beta.54] - 2026-12-23

Keep the preview light and still get the best clip, then open what you recorded as a project of its own. People in 3D scenes can act, and it can snow on them.

### Added
- **Recorder: Render quality.** Best makes the clip with every node at its finest settings, however low you set them to keep the preview smooth. The Recorder lists what it raises: switch a node off when its low quality is the look. Same as preview uses the settings you have now. The Export window has the same switches.
- **Recorder: Open as new project.** After a camera recording, this opens a copy of the project where the camera is replaced by the clip it recorded. Set When you stop to Open new project to go there right away, without rendering first.
- Recorder: **Render again** also works after a finished clip, with the effects and quality you have now.
- **Action Sequence** (new node): a list of actions for a 3D Character, such as walk, kneel down or fall on the side. It fades from one to the next and keeps the feet planted. Hurt makes the person limp and bend over, Hand on holds a hand on the belly, side or chest.
- 3D Character: build the body from your own 3D models (Body parts), and attach a lamp or a camera to a hand or the head (Bone motion).
- **Snowfall** (new node): flakes in 3D around the camera, with wind and swirl, hidden behind what stands in the scene.
- **Drip Trail** (new node): drops fall from a moving point and leave stains and pools. **Footprints** (new node): prints under a walking character.
- **Spirit** (new node): a figure of small stars rises out of a body, with fainter copies trailing behind it.
- **Camera Cut** (new node): a list of times and cameras. Echo, Frame Blend, Motion Blur and Motion Smear do not smear across a cut.
- 3D Scene: **Retro 3D**, the look of old game consoles: wobbling corners, warped textures, hard pixels. The Retro 3D look button sets it up in one step. Dither has Bits per color.
- 3D Scene: Sun disc, a sun you can see rise, and Sun color.
- Group 3D: Speckle, a square pixel grain on models and land. Terrain to Mesh: the look Plain, so land can wear a Material's own color.
- On a phone, a heavy Depth Smoke or Live Depth setting shows "Heavy for a phone" with a **Use Automatic** button, on the node, in the node list and under the picture. Live Depth says where its model runs.
- AI assistant: people that act, camera cuts, snow, drips, footprints and spirits, the retro look, and light, camera aim and weather that change over time.

### Changed
- High quality renders now also raise Live Depth, Depth Smoke and Person Mask.

### Fixed
- **The timeline line stays inside its bar.** With Keep going on, or while live, it ran on over the Loop and "…" buttons once the time passed the project's length. It now stays full.
- A paused 3D Scene gets sharper again while you look at it. In some projects it never did.

## [0.90.0-beta.53] - 2026-12-22

Materials that behave like real ones, 42 ready to use, and bricks you can feel. Big 3D scenes open and play much faster.

### Added
- **Material: new kind Physical.** Color, Metallic, Roughness and Transmission are enough for plastic, metal, glass, wood or stone. Advanced settings has IOR, Coat, Sheen, Subsurface, Anisotropy and Thin film. It looks the same in the normal view and Raytraced, and a picture or mask can be wired into the main sliders.
- **42 ready materials**: wood, leather, fabrics, stone, brick, metals, glass, grip tape and more. Every one is made of nodes: **Place on node graph** opens it as a group you can edit.
- **Height does** on a Material: Bump only shades, Displacement moves the surface in a 3D Scene so the outline and shadows follow, Both does both. Height level and Steepest slope shape it. Displacement needs a 3D Scene and a model that keeps its shape.
- **Mix Material** (new node): two materials in one, by a slider or place by place with a mask. With Blend by height the higher one breaks through at the edges: moss on brick, rust on steel.
- Five new seamless textures: Texture Noise, Texture Tiles, Texture Wave, Texture Weave and Texture Scratches.
- 3D Scene: Reflections also work on flat Physical floors.
- Model Array: **Height variety**, and **Color choices**: list colors per part (walls, roof, door) and each copy takes one, never the same as its neighbor. 3D Modeler has a Part name so Color choices can find it.
- A notice, "Graphics memory is full, so playback is slow", with a Memory settings button, when the limit is too small for the project.
- AI assistant: it can list the ready materials and use them by name in a scene, and copies can differ in color, size, turn and height.

### Changed
- **3D scenes with many modeled shapes open and play much faster.** Shapes are built once and kept, a 3D Modeler that only feeds a scene no longer draws a picture nobody sees, and the big 3D shaders are prepared side by side.
- **Live Depth and Depth Smoke run lighter on phones.** Speed and Quality have a new Automatic default: Fast and Phone on a phone, Medium and Normal on a computer. Projects saved before keep their settings; set both to Automatic to get the lighter ones.
- **Graphics memory**: a strong graphics card now gets 2048 MB by default. It could land on 384 MB when the browser hid the real amount of memory, and heavy 3D scenes then played at a few pictures a second. Playing also borrows memory nothing else is using.
- Material textures keep their real size on every object and stay on it when it moves. With Wrapped box, bricks and grain run around the corners of a box. Saved projects keep their look.
- **Rain looks like rain.** New Rain nodes have thin, see-through drops that pick up the light around them, and fine spray where they land instead of white beads. Splash detail (Advanced settings) sets the spray. Saved projects keep their look.

### Fixed
- The preview no longer starts playback at 25% after the viewer was small for a moment (page load, or enlarging a small viewer): it follows the viewer's size back up at once.

## [0.90.0-beta.52] - 2026-12-22

Hide parts of any layer with a mask, pack layers into groups, and walk around the rain. 3D scenes get reflections and smoother edges.

### Added
- Layers: a **Mask** on any layer, also on an effect layer. Paint it, or use a shape, a gradient, a person, the subject, brightness or a color. A small picture of the mask sits next to the layer; tap it to change the mask, or invert, replace and remove it.
- Layers: **Group with layer below** packs layers into one row with its own opacity, blend mode, mask and eye. Open shows the layers inside, Ungroup puts them back. Inside a group, blend modes and effect layers only see the layers of that group.
- **Walk around the rain.** Drag on a Rain picture with the middle mouse button (phone: Orbit view, then one finger) and the picture stands up in 3D from its depth, with the rain falling around it. Best up to about 45 degrees, because a camera never saw the back. Relief (Advanced settings, once a camera is wired) sets how deep it is. A 3D Camera can be wired into Camera.
- Behind people and things in that rain you see a soft guess of the wall or floor instead of black, and the picture's edge fades out. On a live camera it remembers what it really saw there.
- The Preview label in the viewer says why the preview is small ("small view", "for speed", "low memory", "your choice") and opens Preview quality when tapped. The zoom hint and the 100% button now say Zoom.
- 3D Scene: **Reflections**. The largest flat glossy floor, street or sea mirrors what stands on it, also without Raytraced. Saved scenes stay Off.
- 3D Scene: **Antialiasing** (Automatic, Fast, High, Best). Renders average many slightly shifted samples per pixel, and a still view keeps sharpening. Shiny spots and fine textures shimmer less. Saved scenes keep Fast.
- 3D Scene: **Sun glow**, a white sun with a soft glow instead of a flat spot. The sea takes its color from the sky and fades into it at the horizon.
- Depth of Field: **Clean edges**, no light halo around sharp things in front of a blurred background.
- Water Surface: Ripples, fine waves that fade with distance, and smaller waves.
- Rain in a 3D scene: thin streaks lit by nearby lamps, also through a wired camera, rings on wet ground, and settings for size, angle and splashes.
- Terrain: Cliffs has **Breaks** for cracked, uneven rock, and the land colors can paint steep walls as rock.
- Group 3D: Spin in steps, like a ticking clock hand. Follow Path: both axles of a car ride a curved ramp exactly.
- AI assistant: long raytraced pictures and mp4 clips made in the background, wet streets with puddles, bigger scenes with fewer nodes, a building kit (window, door, wall with openings, roof, stairs, awning, railing, bricks), and a faster check for things that clip or hover.

### Changed
- **One menu bar in the desktop app.** On Windows and Linux the second bar (File, Edit, View, Phone, Window, Help) above the app's own menus is gone. What only it had is now in the app's menus: zoom, full screen, reload and developer tools in View; Phone link and Quit in File; Documentation and Source code in File > Help. The keys are the same. On a Mac it is the other way round: the bar at the top of the screen now holds the app's full File, Edit and View, and the window has no second set.
- Phone: the brush bar of Roto Paint sits under the picture instead of over it.
- Raytraced: softer edges, and what lies under glass stays clean at few samples.
- Contact shading no longer leaves smudges on walls with flat trim. This also changes saved scenes that use it.

### Fixed
- The automatic preview size no longer gets stuck at 25%: it grows back when there is room in the time budget, and it no longer shrinks when a smaller preview would not be faster (live depth and other model nodes cost the same at any size).
- To Points: Pixel spacing no longer changes with the preview size.

## [0.90.0-beta.51] - 2026-12-22

Draw on the picture: a new Draw node with a pen, shapes and an eraser. Import and save SVG files.

### Added
- **Draw** (new node): draw on the picture with a finger, pen or mouse. Pen, Eraser, Line, Rectangle and Ellipse, with color, width and Fill; a pen's pressure sets the thickness. Lines stay sharp at any size, and every stroke is one undo.
- **Move** drags, sizes and turns the whole drawing. Tap one stroke to change only that one: move it, size it, turn it, give it another color or width, duplicate it or send it to the back.
- **Drawn** goes from 0 to 1: animate it and the drawing draws itself. The Path output gives the lines to Follow Path and other path nodes.
- Layers: **+ Layer, Drawing** adds an empty drawing with the Pen ready, so you can draw over your picture.
- **Import SVG** on a Draw node brings in a logo or an illustration as sharp shapes; **Save SVG** saves the drawing as a file other programs can open. Text and filters are left out, and a gradient becomes one color.
- Templates: **Poster in layers**, **Sticker sheet** and **Hand-drawn title**, a handwritten word that draws itself.
- **Depth Smoke**: a new **Detail** slider makes small features like a nose, lips and brows stand out, so a face reads when you orbit to the side. Projects saved before keep it at 0.
- **Person Mask**: a new **Quality** setting. Fast is the small model as before. Better is a larger one (16 MB, loaded only when you pick it), meant to leave fewer gaps in arms and fewer stray blobs. While it loads the node shows Fast and says so.
- **Turn Mandelbulb, Hypercube and Frame Array by dragging the picture.** Hold the middle mouse button and drag; the wheel comes closer, Shift slides. On a phone press Orbit view and drag with one finger. "Keep this view" adds a real 3D Camera. Each also has a Camera input (Advanced settings) for a 3D Camera. Their own circling keeps running while you look from another side.
- **Look around in Fake 360 and Sweep 360 by dragging**, with Output set to Look around. The picture follows the pointer and the wheel zooms the lens. Sweep 360 keeps what it has painted while you look.
- **Live Depth**: when the depth model is not downloaded, the viewer now says so under the picture with a **Get the model** button, and nodes fed by it (Depth Smoke, Rain) say "Depth is a quick guess". When the model arrives the real depth shows by itself, also on a paused picture.

### Fixed
- Phone: the Orbit view bar fits, so Keep this view is on screen.

## [0.90.0-beta.50] - 2026-12-22

A Layers panel with effect layers, groups and copies for 3D models, a cloud sky around the camera, and rain that lands on the model.

### Added
- **Layers panel.** Every Stack Layers opens as a list of layers with a thumbnail, an eye, Blend and Opacity: drag a layer by its dots to change the order. Open layers on a Stack (panel or menu), or View > Panels > Layers; on a phone More > Layers, full screen with the picture on top. The panel only shows and changes the wires on the graph, every step can be undone.
- **+ Layer** adds a picture or video, Text, Shape, Solid color or Gradient as a new layer, already wired. **Start layers** on an empty graph or a selected picture sets it all up, Output included.
- **Effect layers.** + Layer > Effect layer puts an effect (Blur, Glow, Color Wheels, Glass, Film Grain or any other) over everything below it. Drag it up or down to choose what it changes; its Opacity fades it. On the graph it is an ordinary effect node between two Stacks.
- Stack Layers: new blend mode **Replace**, which swaps what is below for the layer, see-through parts included.
- **Group 3D** (new node): several 3D models become one thing to move, turn, size, roll like a wheel, ride a path or float on water. Groups can go inside groups.
- **Model Array** (new node): copies of a model in a row, a grid, a ring or scattered, also standing on another model or floating one by one.
- **Follow Path** learned to drive: Ease with Gravity, Wheelbase for ramps, Friction, wait and stop times, extra tilts and hops, and a Body motion output that dips and leans on springs. 3D Path can be made from exact points.
- **Clouds**: wire a Camera to see a real cloud sky around it, and use Sky picture 360 to light a scene.
- Water Surface: 3D Model output, so the sea is part of a 3D Scene with reflections.
- 3D Scene: **Shadow detail** Sharp keeps shadows under small things in a big scene (saved projects keep Classic), and **Contact shading** softly darkens where things touch.
- Camera and Path Camera: **Focus on** follows a moving thing, and Focus distance goes to Defocus.
- 3D Modeler: **Auto smooth**, soft shading that keeps real edges sharp, and more recipes, such as text, ring, sweep, loft, bend and twist.
- Terrain to Mesh: Material input, crisp detail and Edge slope. Terrain Stamp: Land width.
- AI assistant: it can build whole 3D scenes in one go (rooms, land, sea, groups, copies, lamps, camera moves), in any unit, and says when parts cut into each other or float.
- Liquid 3D, Start Rain: new settings **Slant** and **Slant direction**.
- 3D Modeler: a **Crease** tool for chosen edges, and crease settings for Smooth. New recipes: subd, crease, soft joins and flowing pipes.
- Image to 3D: new advanced setting **Edge depth**. Loose strips no longer hang behind arms and legs of a cut-out, and its rim is clean (0 = the old behaviour).
- Live Depth: new advanced setting **Hold picture**, on by default. The picture waits for its depth, so Relight, rain and relief line up on fast movement.

### Changed
- **Subdivision** (was Smooth 3D) now makes a true Catmull-Clark surface: separate levels for work and export, a crease angle that keeps edges crisp, and crease sharpness. Old projects keep the old method.
- AI assistant: its 3D scenes get enough sides for their size and slightly rounded edges.
- 3D Scene: Contact shading has a second, wider shade.
- Rain and other loose drops in Liquid 3D show as small clear lenses of mixed sizes, half sunk into what they sit on. Pools keep their smooth surface.
- Liquid 3D: Rain on it adds a Sky when it makes a new 3D Scene, and rains wider than the model. The built-in camera of a 3D Scene frames the models, not the shower.
- **Depth Smoke**: light passes through the smoke, so a lamp behind it glows at the edges and the face stays readable. The smoke is soft instead of grainy, has a back and an inside when you turn it, and takes Light nodes. New advanced settings Glow through, Shadows and Back.
- Person Mask is steadier: edges no longer flicker, short dropouts in the middle of a person do not show, and small holes are filled. New advanced settings Steady and Fill holes (set both to 0 for the old behaviour).
- Rain in Liquid 3D looks like rain: falling drops are thin streaks, they bead on things and run down upright sides. In the template Goggles in the rain it falls at a slant and hits the lenses.
- Phone: the note that the preview is scaled down no longer covers the picture.

### Fixed
- Depth Smoke: Orbit view works, a wired Camera is always used, and the lights stay in place while the camera moves.
- Raindrops no longer stop in empty air beside a model.
- **The picture stays big enough on a phone.** With a 3D node, Clouds or another node with a tool row open in the Inspector, the picture shrank to a thumbnail. The tool row now gets its own room.
- **Easier to tap on a phone.** The arrow that folds a node, the export tick boxes, the "?" in the Inspector and the links on the start screen are now thumb size. A node's title shows Bypass and View only when they are on: both are in the bar at the bottom when you tap a node.
- Running from source with `npm run dev:lan`: the phone QR code now points to the https address phones can open. It pointed to the plain address of the computer's own page.
- Smoke keeps the colors of strong lights instead of going white. Playback goes on by itself when you let go of a light on the picture.
- Live masks and trackers sit exactly on the picture they were found in, also with Mirror off, the back camera, screen and browser sources. Before, many frames were one picture off.
- Stack Layers failed when two layers came from identical nodes, such as a duplicated Gradient with a Blur on one of them.
- Live Depth no longer leaves ghost copies behind moving things. Steadiness now calms flicker only where nothing moves, so Relight, rain and smoke on live depth lose the rings around fast movement.
- Rain lands on the model itself, never on an invisible box around it. Also in older projects, for up to 32 parts, and for stretched or moving models.
- Shared links lost some settings, such as See-through on a Material and Shape of things on Liquid 3D, so a project looked older on the other side.
- Image to 3D: with Depth jumps on Join, steep relief no longer shows dark rings and smeared bands on the walls. With Cut, the cut lines flicker less on a noisy live depth map.
- rsmps render: a render that stops early now says so.

## [0.90.0-beta.49] - 2026-12-22

Lamps for 3D scenes and for video, a new Scan back screen, and live sound that keeps moving in a loop.

### Added
- **Light** (new node): a lamp you wire into a 3D Scene or a Relight. Point, Spot, Area or Sun, with color, brightness, soft shadows and flicker. Use as many as you like (up to 24 count in one scene, 4 of them with shadows in the normal picture, all of them in Raytraced). Show lamp draws a glowing bulb or panel.
- **Relight** (new node): new light on a video, photo or live camera, from its depth. Lamps shade the picture, cast shadows, and can stand behind a person for a rim of light. Original light turns the picture's own light down; Light in the air adds glow. An extra Light pass output gives the added light alone.
- **Drag lamps on the picture.** Every Light that lights the viewed picture shows as a small sun. Drag it to move it, drag the arrow beside it (or pinch, or the wheel) to take it nearer or behind the subject. Spot, Area and Sun have a ring for where they aim.
- One-step setups: **Relight this** on a camera, video or picture, **Add a light** and **Three-point light** on 3D Scene and Relight, **Light with lamps** on a 3D model.
- Templates: **Relight a video** and **Three-point light**.
- Scan back: **Try sample sheets** opens a ready photographed sheet, so you can try the screen without printing.
- 3D Scene: **Sunlight** (0 = night, only your lamps) and **Light in the air** (the beam of a spot, glow around lamps).
- **Smoke and fire take your lamps.** In a 3D Scene, smoke from Smoke & Fire 3D takes the color of each Light, is shaded by its own thickness and by models in the way, and thin smoke glows when the light is behind it.

### Changed
- **The CRT screens move.** CRT Display and CRT Basic have a Movement setting: a soft refresh band rolls down the tube, the brightness flickers slightly and the lines shake; CRT Display also gets signal grain. Refresh roll sets how strong the rolling band is; 0 switches it off and keeps the rest. Line jitter sets how much the lines shake; above about 0.6 the set starts to misbehave, with glitches that come and go: tearing, a bent top and a picture that rolls round and catches again (CRT Display also gets red and blue jumping apart and streaks of static). On CRT Display each of these glitches also has its own slider under Advanced, so you can layer them one by one; Contrast and Saturation moved to Advanced. New nodes start with it on. Saved projects stay still until you raise Movement. The Clean LCD look stays still.
- Scan back is redesigned. First use is one calm card (Choose photos, Use my phone's camera, and quiet links for blank sheets, paper texture and how to print). After a scan the picture comes first: a large flip-book with a row of frames (tap one to see it, set how long a drawing is held under the row), and a settings column: Status, Timing, Export, Use it. Pages open by themselves only when one needs a fix. On a phone it is one column with the Export button docked at the bottom. Print next round opens in a dialog (a full-screen sheet on a phone), and Print settings, Replace all photos and Start over moved into the ... menu.
- Exporting a scan gives the raw render by default: the frames as scanned, straightened, at the full detail of the photos, lossless, with nothing else applied. Choose Full scan or Printed size, and Even out lighting (removes room shadows, not your drawing) is a checkbox, ticked by default. Phone: the top bar on the scan screen shows the scan's name and no longer has a second Export button. Drawing only moved to Advanced. Cleaning up (paper, contrast, upscale) is the second step, Clean up in nodes, whose button is now called Export cleaned-up.

### Fixed
- Lights: the handles on the picture follow a moving camera while it plays; in Relight a light far behind draws a soft rim round the subject, and strong colored lights keep their color instead of going white.
- Smoke in a 3D Scene follows Sunlight (0 = no sun on the smoke), and glows when the sun is behind it. Smoke lit from the front or the side looks as before.
- A Light no longer turns dark Materials nearly white: it lights the Material's own color and color map, as Raytraced does.
- **Live sound no longer freezes in a loop.** With Loop on, a microphone drawn through Infinite Zoom, Echo or any other effect that looks back in time moved once per loop and then stood still, up to the whole length of the loop. It now follows the sound on every frame, and the older lines carry on over the loop point instead of being drawn again.
- Text on highlighted buttons (the scan steps, timeline and inspector switches) is readable again: it was white on white.

## [0.90.0-beta.48] - 2026-12-22

Blend, opacity and hide for each layer of Stack Layers.

### Added
- **Blend, Opacity and Hide for each layer in Stack Layers.** Every row of the Layers list in the panel now has an eye, a Blend mode (Normal, Add, Multiply, Screen, Overlay, Darken, Lighten, Difference) and an Opacity slider. The bottom row has the eye and Opacity. The settings stay with their layer when you reorder or remove layers.
- **Top mask on Stack Layers.** Wire a mask (or a picture) into Top mask to limit where the top layer shows.

### Changed
- Stack Layers' old Opacity setting is now called **Upper opacity**: it applies to every layer above the bottom one that has no opacity of its own. Projects saved before look the same.

## [0.90.0-beta.47] - 2026-12-22

One cover, three results for a record; simulations that loop without a jump; Image to 3D cuts at depth jumps.

### Added
- **Album cover kit.** New template (Motion & graphics > Web pages): one moving cover with a title gives a 3000 x 3000 still picture, a square 6 second looping video and the record's web page. Change the words and colours, press Export, then Export website.
- One step on any picture: **Make a cover kit** (right-click, Set up in one step) adds the still and loop Outputs and a Web page, all wired from that picture.
- **Image to 3D cuts at depth jumps.** With a Depth map and Relief, a person and the wall behind them are now separate sheets with a real gap between them, instead of one stretched skin. Depth jumps: Join gives the solid block (right for coins and logos). Projects saved before keep it.
- **The 3D Model output of Image to 3D has the relief** when Depth jumps is Cut. Before, it was always flat.
- **Known height on Freeze into Points.** Set Place by to Known height and type how tall the thing really is: the points then stand at the right distance and size. Automatic still guesses.

### Changed
- **Simulations blend over the loop seam.** Simulate Points, Smoke & Fire 3D, Flag and Cape no longer jump when the loop starts over, and an Explosion's last smoke fades out. What starts from nothing, or has already faded, simply starts from empty. Loop seam: Start over (Advanced settings) gives the old restart; projects saved before keep it.
- The short pause when a loop of Simulate Points or Smoke & Fire 3D starts over is gone: the start is remembered instead of calculated again.

## [0.90.0-beta.46] - 2026-12-22

Turn a project into a web page, every speed per loop or per second, Paint Out, and live rain and smoke on depth.

### Added
- **Website export.** New Page node (Add > Page, or Output > Add a destination > Web page): heading, text, picture or video, button and music blocks, previewed in the viewer, Dark or Light with one accent colour. Press Export website for a zip with a plain web page that runs anywhere: text stays real text, moving pictures become looping videos, music gets a player, and it needs no JavaScript and loads nothing from the internet. A second Page wired into Sub page makes a two-page site.
- **Templates: One-page site and Album page** (Motion & graphics > Web pages).
- **Per loop or per second.** Every speed setting now has a small button: "/ loop" or "/ s". Per loop is what you had (whole numbers, loops cleanly). Per second takes any number, ignores the project's Loop length and keeps running; if it does not fit the project a note says "jumps at the loop point".
- Switching keeps the same speed (to per loop it rounds to a whole number). One undo takes it back. Also in the right-click / long-press menu of the setting.
- New node **Paint Out** (Composite): removes a masked thing from a video by borrowing what other frames show behind it; only what no frame shows is inpainted. For a moving camera, wire the Plane of a Planar Track into Surface behind.
- One-step setups: **Paint out this area** on a mask, **Paint a person out** on a Planar Track (Person Mask, moving camera).
- New template **Paint out a passer-by**.
- **Rain** (new node, Fire, Smoke & Water): live rain that lands on what is in your picture. Wire a Depth map in and drops splash on the tops of things, run down them, pour off the edges and hide behind people. It rains as soon as you add it. Amount, Slow motion, Wind and Drop size on the node. One step on any picture source: **Rain in this scene** (adds Live Depth and Rain, wired). Template: **Rain on your camera**.
- **Depth Smoke** (new node, Fire, Smoke & Water): whatever a depth map sees turns into 3D smoke, live. The front keeps enough detail to read a face. Nearest and Farthest pick which depth smokes (for example only you), Turn orbits around it, Wind and Wind direction blow it, Light direction shapes it. Optional "Only here" mask. One step on any picture source: **Turn into smoke**. Template: **Smoke portrait**.
- **Sound loops with a Loop Group.** Drop a sound or MIDI wire on a Loop Group: it gets a Sound input and output, and the sound starts over together with the pictures, at its own speed and pitch. The same sound wired straight to the Audio Output keeps playing through. Microphone, camera, phone and MIDI keyboard sound cannot be looped and passes straight through. Sound wired through an ordinary group was silent; now it plays.
- **Screen Wall has a Touches output.** Wire it into a Screen Touch (or Draw Points, or Copies on Points): what follows a finger can go straight back into the wall's picture. A Screen Touch added next to your only Screen Wall is wired for you, and picking a wall in its panel makes the wire. "Add touch input" and the Touch the wall template use it too. Older projects keep working as before, with a "Use a wire" button. Shared looks made earlier get the wire when they are opened.
- **Average Color node.** Turns a whole picture (or mask) into its one average color, for any color setting.

- **Import edit list**: open an edit from another editor on the Media Timeline. Reads EDL, Final Cut Pro 7 XML, FCPXML and OpenTimelineIO (.otio). Cuts, tracks, dissolves, fades, volume, opacity, constant speed and freeze frames come across; the dialog names what was changed or left out (effects, titles, nested sequences).
- It shows which media files the edit needs and which are missing. A missing file gets an empty node with its name: choose the file there later and the edit completes itself, sound included.
- Where: File > Import edit list, the Media Timeline (inspector, Add clip on desktop, "..." on the phone), or drop the file on the graph.

### Changed
- Shorter names, since the unit is now the button: Levels per loop is "Zoom speed", Moves per loop is "Speed", Laps per loop is "Laps", Cycles per loop is "Speed", Repeats per loop is "Repeats".
- A picture wired into a color by hand now paints it pixel by pixel on many more settings: Wave Lines, Clouds, Water Surface (Custom look), Fluid 2D (background and flame colors), Test Pattern, Draw Arena, Draw Blocks (character), the Animal Pose and Face Capture lines, Text on Path and 3D Path. Where a setting can only take one color (Color Mix, for example), an Average Color node is added between them, so you can see it. One Undo takes both back. Older projects keep their look.
- While playing, effects that look back in time (Echo, Time Offset, Infinite Zoom delay, Frame Blend) show the exact frame, the same as paused and in exports. New "Live delay" under Advanced settings on them: By pictures or By the clock, for live sources.
- Live masks and trackers now fit fast movement: on a live source the picture waits a few frames for Person Mask, AI Mask, Body Pose, Face Capture, Detect Faces, Animal Pose, Find Objects and Marker Camera, instead of the result trailing behind. New advanced setting "Hold picture" on each of them (on by default; off = the picture is never late and the result trails a little).

- **Simulate Points**: Bump into picture now follows the picture as it changes (a moving shape, a video, a live camera) instead of using it as it was at the start. A still picture behaves and costs exactly as before. Re-run Cache simulation on projects that cached with a moving picture.
- **Simulate Points**: a camera, video or moving shape wired into Born from, Slow down on picture or Pull into shape now feeds the running simulation. Points that are alive carry on and new ones are born where the source is now. Before, a live source restarted the whole simulation on every frame, which was very slow. Changing a setting, or going back in time, still restarts it. Projects with an animated source in these inputs will look different, because the source used to be taken as it was at the start.

### Fixed
- Blur of 16 px and more was narrower sideways than up and down. Big blurs, Bloom and Glow are now even, so they look a little wider sideways.
- Contour Lines in "subject" mode draws round rings at big Ring reach values.

## [0.90.0-beta.45] - 2026-12-22

Big point clouds keep their selections and formulas on the graphics card.

### Added
- **Loops inside loops tell you the length that fits.** Select a Repeat or a Loop Group, or open Project settings: when there are loops inside, one line says whether they all fit, or how often they line up, with a button that sets that Loop length (one Undo takes it back).
- **Keyframes for color curves.** Every curve of Curves (Master, Red, Hue vs Sat and the rest) has the Key button. The first press makes a Curve Keyframes node wired into that curve; move the play head, change the curve, and one shape blends into the next.
- **Tear Apart takes a Camera**, and Orbit view works on it. "Follow the pieces" turns the old backing-away view on.
- **Freeze into Points has a View from input:** wire a 3D Camera there to look at the frozen points from another side.
- **Forget button for your relay.** Screen Wall and Crowd Cameras now show your relay address at the top of their panel with a Forget button (before, it was only in Settings). If phones or screens are connected, it asks first. It replaces the "Use this computer instead" link in the desktop app.
- **Scale X / Y / Z** on 3D Object, Model, 3D Modeler and Model Part (Advanced, next to Size). In the 3D workspace, Scale has a red, green and blue handle per direction, and the X / Y / Z chips (or keys) lock a drag to one direction, like Move. One drag is one undo.
- **Split into parts** on 3D Object with a custom model: a glTF, GLB or OBJ file becomes one part per object, named as in the file, each can Pop out. On for new objects; older projects keep one part until you switch it on.
- **Things in blast** on Explosion 3D: tick solid objects in the scene and the explosion's fire and smoke go round them, live and in Cache simulation.
- Loop Group: select nodes and choose Loop Group (Inspector or the node's "..." menu). They become one node with its own Loop length, Speed and Keep running, for pictures, values, points and 3D alike. It starts at half the project's loop, so it closes with the project. Sound inside is not looped.
- Export LUT: on a node inside a Grade frame (Do more, or the node menu), or on a selected line of color nodes. Saves the whole look as one 33-point .cube file and adds it to the media, ready for a LUT node or another app. It says why when a grade cannot be a LUT (a mask, Color Match, a blur).
- Planar Track: follows a flat surface (a screen, a wall, a sign) through a clip. Put four corners on it, press Track once. No AI, nothing leaves the device.
- Match Move: sticks a picture or a mask to the tracked surface, or shows the surface seen face-on (Flatten). Optional motion blur.
- One-step setups: "Put a picture on it" on Planar Track, "Follow a surface" on a Shape Mask or Paint Mask, "Track a surface" on a video.
- Template: Replace a screen.
- 3D Modeler: Proportional editing (O key). Nearby points follow what you move, fading with distance. Mouse wheel or pinch sets the radius; pick the falloff shape.
- 3D Modeler: Orientation for Move / Rotate / Scale locks: Global, Local or Normal. Scale accepts X / Y / Z locks.
- 3D Modeler: new tools Bevel (Ctrl+B), Loop Cut (Ctrl+R), and under More tools: Bridge, Mirror, Solidify, Spin, Merge, Weld by Distance, Fill, Flip Normals, Triangulate, Dissolve, Select Loop / Ring (Alt+click an edge), grow and shrink selection.
- 3D Modeler: every tool with a number shows a slider and number fields; Done keeps it, one undo step.
- 3D Modeler: Start from Recipe. A short text describes the shape (solids, outlines, paths, bevel, cut / join) in exact numbers; hand edits still win and Start over goes back to the recipe.
- AI assistant: new check_model tool measures recipe parts (size, closed, volume, gaps between parts) and returns a small preview picture, with no GPU. Also `rsmps model check` on the command line.
- New dependency manifold-3d (Apache-2.0) for cut / join / common, loaded only when a recipe uses them.
- **Live Depth** (new node): a depth map of your camera or a playing video that keeps up live, with no button to press. White is near. The picture and the depth stay on the graphics card. Needs the AI depth model from Plugins, AI models; until then it shows a quick guess. For a video file you will export, AI Depth is still the steadier choice.
- **Auto level on the Oscilloscope.** A quiet phone microphone draws as big a wave as a song. On for new Oscilloscopes and in the Scope Waterfall template; saved projects keep their look.

### Changed
- Fragment Grid's Glass tiles are panes of beveled glass: sharp ground edges that bend the picture and split its colors a little, light at the top left, shade at the bottom right, a reflection across the middle. The glass also shows over see-through parts. It looked like soft gradients before.
- Infinite Zoom with a Delay per level does far less work for the same picture (about 4 times faster in a browser drawing in software), which is what held back the Scope Waterfall.
- Speed on a new Repeat or Loop Group no longer shortens its loop: it starts over every Loop length seconds, and a faster speed just plays more inside that time. Repeats and Loop Groups in older projects keep their timing (the new "Hold loop length" switch, under Advanced settings, is off on them). The line on the node now says how often it really starts over.
- Tear Apart's view now stands still while the pieces come apart. Strands and pieces can leave the picture.
- Without a Shot camera, frozen points stand in the middle of the room facing the camera, so a normal 3D Camera sees them. The Camera input is now called Shot camera.
- A picture wired into a mask by hand now uses its see-through parts when it has any, and its brightness otherwise ("auto → mask" on the wire). Projects made before keep their brightness masks.
- A sound dropped on a number (or a number dragged to a sound) now connects: an Envelope Follower is added between them and its loudness drives the number. One Undo takes it back.
- Screen Touch's Position follows the finger that went down last. When it lifts, the newest finger still down takes over.
- A wire keeps how it turns one kind into another (for example "alpha → mask") when you insert a node on it, splice a node into the chain, or delete a node and the chain heals. Before, the mask quietly became brightness.
- The 3D handles work on animated and wired settings. On keyed settings a drag, a typed G / R / S value or Reset sets a key at the play head. On a setting driven by another node (LFO, Math, a vector wire), dragging adds a visible Add node on top of the wire and your drag changes its number; one Undo takes it back. Motion wires (Physics) stay locked. The 2D handles are unchanged.
- **Faster points with selections.** Group Points, Transform Points and "Only selected" on Jitter, Noise Move, Attractor, Set Attribute and Blend now stay on the graphics card for big clouds (50,000 points and more), along with up to 8 numbers of your own per point (normals, uv, id, groups). Before, a selection sent the whole cloud back to the processor.
- **Point Expression runs on the graphics card** for big clouds, with the same results as before. Very short clouds, very many custom values and a few rare cases still run on the processor.
- 3D parts carry real names: Cube, Torus, Cloth, Cape, the character's file name, and Copies as "<name> 1, 2, 3…" instead of "Part N".
- Neural cloth (still switched off, experimental): stiffer bending and more small steps per frame, so it no longer crumples or passes through itself.
- Changing FPS keeps the look: settings that count frames (Feedback's zoom per frame, "Every N frames", trail lengths and so on) are adjusted in the same undo step, and a message says how many. Existing projects do not change until you change their FPS. Baked nodes are left alone. Known limits: Glitch look presets and Datamosh's typed frame list are not adjusted.
- 3D Modeler: the shaping tools now always fit inside the viewer; on a small viewer and on phones they sit under the picture. New Full view button gives the picture the whole window.
- Speed: Dither is about 5 times cheaper on the graphics card, Mosaic about 8 times, Pixelate 2 to 4 times, Particles about 2 times; Shape Dither, Brush Strokes, Pixel Sort, Datamosh, Glass, Motion Blur and Motion Smear are lighter too. Pictures are unchanged.
- CRT Display: the glow is blurred at half size by default (about 2.5 times cheaper). New advanced setting "Glow quality": Fast or Precise.
- Image to 3D: on a live picture the automatic outline grid stops at 256 cells (about 4 times cheaper). Type a number under Silhouette grid for more precise outlines.

### Fixed
- The Speed panel on a phone starts as one small line at the bottom of the view, opens to a small panel, and can be moved and resized (it covered the whole view). On a computer it can be resized too.
- Mesh Warp with Proportional Edit: a long pull pushes only the points in its way. The rest of the picture stays in place instead of sliding off the viewer.
- Fluid 2D hides Color while a Color ramp or flame colors replace it (changing it did nothing).
- Icing from Coating and sprinkles from Scatter on Surface now turn with the model instead of sliding round to face up. They also no longer rebuild while the model spins, turns, moves or grows evenly, so it is lighter. For snow that should always lie on top, set "Top is: Straight up" (the old way; on Scatter on Surface it is under advanced). Existing projects with a turned model will look different until you switch.
- A new Decal stays on its spot when the model turns, instead of sliding over it. Decals in projects you already saved keep their old behavior, so no sticker moves; to switch one, set "Moves with" to "The model" under Advanced settings.
- Orbit view turns around frozen points instead of catching them again from the new side, and starts from the view you already see on Draw Points, Freeze into Points and Tear Apart.
- Color curves, Curve Remap and the Rearrange Pixels speed curve no longer show a playhead or frame numbers: the bottom line is the input value (or the color wheel).
- The chosen segment type in the curve editor is readable again (it was white on white).
- Test comments from a phone are no longer lost: notes are saved as you type, notes without a Works or Broken mark are sent too, and Send results also copies your results so you can paste them if the GitHub page comes up empty.
- Blend no longer drops the custom values of a big point cloud.
- Phone, Floating cards look: wires end exactly on their dots again (every dot sat 9 px too low).
- CRT Basic: a wire into Mask no longer ends down at the "RGB phosphor mask" setting, and that setting stays editable.
- Phone: after a one-step setup from the Inspector, the Graph tab opens on the new nodes at a readable size instead of a tiny graph in the corner.
- Adding a LUT file no longer renames an Untitled project.
- A camera, screen capture or other live picture inside a Repeat or Loop Group was copied to the graphics card twice per frame and could come out delayed. Echo, Time Offset and Infinite Zoom delay inside such a loop no longer redraw their input for every past frame.

## [0.90.0-beta.44] - 2026-12-21

Drop files onto the Media Timeline, fit an edit to the loop, and sound that crossfades across transitions.

### Added
- **Drop files onto the Media Timeline.** Drag pictures, videos or sounds from your computer or from the Media panel into the editor. On a track they land at that moment and on that track (they snap to clip edges, the playhead and whole loops; hold Alt for no snapping), and a thin line shows where. Anywhere else in the editor, or on the Media Timeline node on the graph, they are added at the end. Each file gets its own node wired into Clips or Sounds, and one Undo takes the whole drop back. A dropped sound plays from its own start and is as long as the file.
- **Fit to loop.** When the project has its own Loop length, the Media Timeline editor has a "Fit to loop" switch (on a phone in the "..." menu): the project becomes the whole number of loops nearest to your edit. The editor shows the length and the number of loops, says how much is cut off or left empty, and draws a line at every loop that clips snap to.
- **Sound crossfade across transitions.** Where two clips with sound meet in a transition, one sound now fades out while the other fades in.
- **Template: Cut with a custom transition.** Two clips on a Media Timeline with an iris transition already built on the cut.

### Changed
- Turning "Set project length" off also turns "Fit to loop" off.
- A transition now sits as a tab over the top of its cut, so you can still drag the two clips' edges underneath it (on the phone that lane is taller).
- Very short transitions stay easy to tap and resize, and the block shows its length when there is room.
- The transition's settings now sit at the bottom of the editor instead of covering the tracks.
- A custom transition now follows the clips' opacity: half-transparent clips stay half-transparent while it runs.

## [0.90.0-beta.43] - 2026-12-21

Transitions between clips in the Media Timeline, built as nodes you can change.

### Added
- **Transitions in the Media Timeline editor.** Between two clips on the same track, a small + sits on the cut. Tap it and choose "Add transition": a block appears on the cut and, in one undo step, a frame called "Transition" is built on the graph next to the editor, holding one Morph / Transition node already wired. Drag either edge of the block to set its length (it is centred on the cut, at least 0.1 s, and stays inside both clips). Tap the block to see its length, which frame draws it (when you have several), "Open on the graph" (closes the editor and shows the frame's nodes, where you change the style) and "Remove" (the frame stays). A second cut can "Use" the same frame or make a "New transition". "Add transition before this clip" is also in a clip's menu. A transition covered by another one on a lower track at the same time is drawn hatched and says a cross-dissolve is used there. Cuts without a transition behave exactly as before.
- **Make your own transition from the Media Timeline** (the earlier node part). The Media Timeline has a Transitions input and three outputs that show only once wired: Outgoing and Incoming (the two clips around a cut) and Progress (0 to 1 across the transition). Build anything from them and wire the result into Transitions; the edit's transition blocks pick which wire draws them. Without a transition the node looks and behaves as before.

## [0.90.0-beta.42] - 2026-12-21

Make any setting follow the music, and five new art-look templates.

### Added
- **Audio Reactive on every number setting.** Right-click a setting (long-press on a phone) and pick Audio Reactive > Loudness, Beat pulse, Kick, Snare, Hat, Any hit or Beat ramp. It wires the project's sound through a Beat Detector and a Remap into the setting, in one undo step. A project with no sound gets a Microphone added for you (switch it on to hear it). "Stop reacting" takes it out again.
- **Five art-look templates**: Melting Sun (a glowing sun that drips), Oscilloscope Portrait (a face drawn in glowing green wave lines on an old screen), Tape Decay Loop (a worn video tape look with PAL Decode), Crumbling Statue (a figure that turns to sand and slumps into a pile) and Bead Ball (a jelly ball of shiny beads that drops and wobbles).

### Changed
- The React to sound items moved out of "Live controls" up into the setting's own menu, renamed Audio Reactive.

## [0.90.0-beta.41] - 2026-12-21

A real PAL decode look, four new looks for found things, Optical Flow driving Feedback, and a fix for project files with a wire loop.

### Added
- **PAL Decode** (Stylize): the colour errors of a real PAL analog TV decode. Phase Error turns the colours, and with Delay Line off every other line shifts the other way, giving the classic Hanover bars; Chroma Bandwidth smears the colour sideways. Advanced: Line Noise, Cross-Color, Lines, Seed.
- **Region Effects: Dither, Oil Slick, Smear and Voxels** built-in looks. Pick one for Effect A to D; no wiring needed. Oil Slick swirls once per loop.
- **Feedback: Warp Mode > Motion Vectors.** Wire the Flow output of Optical Flow into Feedback's Warp and pick Motion Vectors: the trail is pushed along the movement in the picture.

### Fixed
- Safety: a project or shared look with a wire loop no longer freezes the app. The nodes on it say "Cycle in graph", and opening the file removes the wire that closes the loop.

## [0.90.0-beta.40] - 2026-12-21

Touch the screens of a Screen Wall, and plugin packs with licence keys for paid plugins.

### Added
- **Screen Touch**: touch the phones, tablets or touch monitors of a Screen Wall and the computer knows where, across every screen. New Input node with Position, Touching and Tap (advanced: every finger as points, finger count). Screen Wall > Do more > Add touch input sets up a ring that follows your finger. Template "Touch the wall".
- **Plugin packs (`.rsmps-plugin`)**: a plugin can now be a zip with a `plugin.json`, a `main.js` and an `assets` folder, and add nodes, templates, "Do more" buttons, inspector panels, viewer tools, full-screen pages (open them from File > Pages, or More > Pages on a phone), pictures, models and sounds. Install it in Plugins like a `.js` file; single `.js` plugins keep working. `npm run plugin:pack -- <folder>` zips a folder, `examples/plugin-pack/` is a tiny free example. See docs/PLUGINS.md.
- **Licence keys for paid plugins**: a pack can ask for a Gumroad licence key. It stays off until the key is entered (Plugins shows "Needs a licence key", a Buy link and a key box), is checked again at most every 7 days, keeps working offline for 30 days after the last good check, and stops when the key is refunded or disputed. The key goes only to Gumroad, never into project files or share links. This is a gate, not copy protection.
- **A project that uses a missing plugin says so**: its nodes show "Needs the <name> plugin" and, when the project remembers where the plugin is sold, a Get it button (never opened by itself). The project file now lists the plugins it uses (name, version, shop address, never a key). Other nodes keep working.

### Changed
- Audio File has an own clock (Advanced): it can play, pause and start again by itself, so a control page can run a music player or a sound board.

### Relay update needed
- A Cloudflare relay of your own needs Deploy again for touch. The built-in desktop relay works at once.

## [0.90.0-beta.39] - 2026-12-17

Slim, standard on-picture handles (no more yellow), side stretch and crop on the picture.

### Added
- **Stretch one direction with the side squares, and crop on the picture.** Select a Transform or Shape node: besides the corner squares there is now a small square in the middle of each side. Drag a side to stretch only that direction (Transform changes Stretch left-right or up-down; Shape changes only its Width or its Height). To crop: wire a picture into a Crop node, select it and view it (or press "Crop" under "Do more" on a Transform, which adds a Crop in front of it for you). The whole picture shows with a frame: drag the corners or sides to choose what to keep, drag inside the frame to slide it. Press "Edit crop" to see the cropped result, and again for the frame; "Reset" shows the whole picture; the size of the result is shown beside them. The numbers in the panel change as you drag, and one drag is one undo. While the Output window is open, you are live or recording, the frame is off and the viewer shows exactly what leaves the app.

### Changed
- **On-picture handles are slim and standard now, like Blender or Maya**: no more thick yellow circle, four-arrow cross and fat knobs. Move shows a red, green and blue arrow: drag one to move along that one direction, drag the small ring in the middle (or the object itself) to move freely. When a direction points at you, a small dot beside the ring pushes the object away (drag up) or pulls it closer (drag down). Rotate (was Turn) shows a red, green and blue ring: drag one to rotate about that one axis only, drag the white outer ring to roll, or drag the object to turn it freely; the half of a ring behind the object is faint. Scale (was Size) is a thin circle with four small squares: drag one outwards to make the object larger. Pivot is a small ring with a cross-hair. Boxes on a Transform, Shape or Text are a thin outline with small corner squares and a small round turn handle. Lines have a soft dark edge so they read on light and dark pictures, the handle you drag stays bright while the others fade, a handle driven by a wire is grey and dashed, and hit areas stay large and invisible (44 px on a touch screen). Warp, Mesh Warp, Projection Map, Edge Blend and Screen Wall points use the same look, and so does the 3D workspace.
- **Modeler, Sculpt, Points and Mesh Warp key marks use the same slim white handles** (selected = solid white, others = dark with a white edge), no more yellow on the picture.

## [0.90.0-beta.38] - 2026-12-17

Screen Wall on wired monitors and placed by hand, Viewer and Speed panel in their own windows, glass Fragment Grid tiles, and smoother Animal Pose.

### Added
- **Screen Wall screens pass the picture on**: with more than 4 screens, the extra ones get the picture from another screen on the same Wi-Fi instead of from this computer (each screen feeds at most two others), so a big wall no longer needs this computer to send to every screen. A screen with a poor link is moved to another screen or back to this computer by itself, all screens wait for the slowest so the wall stays in step, and the screen list says "via Screen 2 · 80 ms". In the node's Advanced settings, **Routing** (Automatic, Direct only, Pass along) and **Direct feeds** (default 4) set it.
- **Screen Wall: wired displays.** "Add a wired display" in the Screen Wall panel puts the wall on a monitor plugged into the computer (Display 2, 3, ...). It shows a code like the phones do and joins the same photo. Wired displays need no relay and no internet, and a wall can mix them with phones.
- **Screen Wall: Place by hand.** A screen the photo missed, or the phone that took the photo, gets "Place by hand": it drops onto the picture at its real shape, and you move, turn and size it there. "Add a screen by hand" makes a new one. Hand-placed screens follow along when you take a new photo.
- **Screen page: full screen on iPad.** The page has a Full screen button that works in iPad Safari. On iPhone, where Safari allows no page full screen, it shows how to get it: Share, Add to Home Screen, open from there.
- **Fragment Grid can look like glass** (#377): set Tile material to Glass and every tile bends the picture a little, like cut or reeded glass, with a bright top-left edge, a soft dark bottom-right edge and a faint shine. Refraction and Bevel appear when Glass is picked. Flat stays the default, so old projects look the same.
- The Viewer can pop out into its own window, like Inspector and Outputs: the pop-out button in the Viewer head or View > Pop out Viewer. The graph gets the whole centre meanwhile (desktop only).

### Changed
- Mesh Warp: with Proportional Edit on, a pull past the point where the picture would fold no longer stops. The neighbours are pushed along, so the point goes where you drag it and the picture still never folds. With Proportional Edit off a point still stops before a fold.
- The Speed panel can be dragged anywhere by its title row, folded to one line, and popped out into its own window.
- Screen Wall outlines on the picture now match the wall's real shape (a wide wall no longer shows stretched screens).
- **Animal Pose stays smooth while playing**: it looks for the animal only every 6th picture and follows its skeleton in between (Advanced, "Detection interval"), and a slow computer no longer drops back to waiting for every picture. Paused and exported pictures look fully, as before.
- Popped-out panels stay above the main window: always in the desktop app; in Chrome and Edge the first one you pop out (the browser allows one), and the others say so; Firefox and Safari cannot.

### Fixed
- Floating cards look: wires keep their glow and moving dots for as long as you play (they stopped when frames came from the cache). Wire motion off stops the dots and keeps the glow. The glow next to a bake is visible at normal zoom.
- A switched-off node that passes its picture on keeps its wire colour, dimmed and dashed, and the dots move through it.
- Fill cache is a clear switch in the Floating cards look.
- Works, Broken and Idea are green, red and yellow again, and so are recording (red) and a paused render (yellow).
- Floating cards look: with the graph over the picture, the picture has square corners.
- **Fluid 2D in fire colors looks like a fluid**: smoke, ink and paint now have a Color ramp (Advanced): pick orange, blue, green, purple or your own Core and Edge colors and the fluid still curls and swirls like smoke, in those colors. Only the Fire look is shaped like a flame.
- In the desktop app the Data panel and the Speed panel could not open in their own window.
- Phone, Floating cards look: Add is a + in a white circle; the folded try bar leaves room for the try's name and marks Works, Broken and Idea in green, red and yellow; More lists open projects by name with a close button each, Close all projects (they stay saved under Recent) and Reopen a closed project.

### Relay update needed
- If you deployed your own relay, press Deploy again: the screen page changed (wired displays, full screen, passing the picture on) and the TURN safety cap is new.

## [0.90.0-beta.37] - 2026-12-16

Floating cards fixed after the first test (flat, white accent), faster playback in Firefox, and Crowd Cameras and Screen Wall on your Wi-Fi with no Cloudflare setup.

### Added
- **Crowd Cameras and Screen Wall show each phone's route and delay** ("Wi-Fi · 40 ms", "Internet · 120 ms", "Cloudflare · 90 ms") and switch a slow link to Cloudflare TURN by themselves when you have a key (within the safe data cap), and back to a direct link when they can. No extra traffic: it reads the video connection's own reports.

### Fixed
- **Floating cards look**, from the first test: the look is flat now, with solid colours and no gradients or grain; white marks what is on instead of violet, and Export is a quiet grey pill that turns white while an Output node is selected; Export is one pill again instead of a cut-off arrow; the tick in the Output's Send to list is a normal small checkbox; project tabs are separate pills and their preview no longer stays after the pointer leaves; trim handles on node faces are slim bars that no longer look like sockets; the single pulse on still wires is gone.
- With the graph over the picture, the centre is an open canvas instead of a box, and its corner button pops the picture out as a viewer card (and back).
- **Fill cache** on a still picture no longer leaves gaps in the green bar: once nothing moves, the whole bar is green and it stays "Nothing moves here" (before, the check was sometimes lost between rounds and a few frames were drawn).
- The graph no longer opens zoomed out so far that nodes are unreadable in the Floating cards look (never below 70% on its own).
- Scope Waterfall and other setups where a video's Sound drives a picture played far too slowly. A Sound wire made the video decode a whole picture every time the picture node was drawn; with Infinite Zoom's "frames older per level" that was 17 video pictures per frame. A Sound wire no longer draws the source's picture.
- While playing, effects that look back in time (Infinite Zoom with older levels, Echo, Frame Blend, Motion Smear and others) reuse the pictures that were really drawn instead of drawing each earlier frame again. Frames that playback skipped no longer make it slower still. Paused pictures and exports are exact, as before.
- Playback in Firefox was held to about 10 pictures per second on every project: Firefox only tells the page that the graphics card is done every 100 ms. While the page waits for that (or for a picture read back from the graphics card), it now keeps the card busy with empty submits so Firefox answers at once. Chrome and Edge answer in a few milliseconds and are not affected. If a browser still reports slowly, the Speed panel now says so in plain words instead of blaming the effects.

### Changed
- **Crowd Cameras and Screen Wall** in the desktop app work right away on your Wi-Fi with no Cloudflare account: this computer is the relay (it opens the same port as the phone link, after the same OK, and closes it when you are done). Phones and screens on the same Wi-Fi scan the QR code; they show a "not secure" warning once (Tailscale in Settings removes it). A Cloudflare relay of your own is optional, for phones on other networks, and "Use this computer instead" switches back.
- **Crowd Cameras**: the Deploy to Cloudflare page for your relay no longer asks for a TURN key, so it goes through. The node's panel shows whether phones on mobile data can connect and, if not, how to add a free TURN key later (and a Check again button). TURN is only used for phones that cannot connect directly and stops at a safety cap (default 500 GB per 30 days) so it never leaves the free tier.

## [0.90.0-beta.36] - 2026-12-16

Fill cache no longer works through every frame of a still picture.

### Fixed
- **Fill cache** on a project where nothing moves (for example one photo into the Output) no longer draws and stores the same picture for every frame of the timeline. It says "Nothing moves here: it is one picture, so there is nothing to cache" and does no work. As soon as something moves, it caches as before.

## [0.90.0-beta.35] - 2026-12-16

A new look: floating cards, and wires that show what the graph is doing.

### Added
- **Floating cards look** (being tested): the graph is a dark dotted canvas and the viewer, Inspector, Media, Outputs, top bar and playback bar lie on it as rounded cards. Violet marks what is on, Export and the selected node. On desktop the viewer is a card over the graph: drag its bottom-right corner to resize it. The phone gets the same cards. Settings > Appearance > Look switches back to Classic.
- **Wires show what the graph is doing** (Floating cards look): a wire glows and small dots drift along it while its node is producing frames, turns into marching dots while its node is working on a job, glows steadily after a bake, pulses once when a still picture changed, and is grey dashes next to a switched-off node. Settings > Appearance > Wire motion turns the movement off.

### Changed
- The playback bar is slimmer in the Floating cards look, with the played part of the scrub bar filled in.

### Known limits
- The Floating cards look is new: scan, the timeline editors, the 3D workspace and the live panels only got its colours, not a full pass. Wire motion is not measured on a real phone.

## [0.90.0-beta.34] - 2026-12-16

Mesh Warp in 3D, Proportional Edit and mesh keyframes.

### Added
- **Mesh Warp 3D**: a picture becomes a sheet in 3D with a grid of points. Drag points in the view, pull them towards or away from you with Depth, and turn on Orbit view to look around: the sheet can fold over itself with real depth. Wire a 3D model (or points) in instead and the grid becomes a cage that bends the model. Proportional Edit and Key work as in Mesh Warp; its 3D Model output goes into a 3D Scene.
- **Continue in 3D** on Mesh Warp (Do more): swaps in a Mesh Warp 3D with the same points and keyframes.
- Template "Mesh Warp 3D: fold a picture".
- **Proportional Edit** in Mesh Warp: dragging a point softly pulls the points near it. Falloff Radius and Falloff shape (Smooth, Sphere, Root, Sharp, Linear, Constant, Random); the O key toggles it, and the mouse wheel or a two-finger pinch during a drag changes the radius.
- **Mesh Keyframes**: press Key on a Mesh Warp to keyframe its points. A Mesh Keyframes node is wired into the Mesh Warp; move the play-head, drag a point, and a new key is set. Any points node can also drive the mesh through the new Mesh input.

### Changed
- **Edge Blend** zones go up to 100%, and the four blend edges can be dragged on the picture.
- **Mesh Warp** points stop before the picture would fold over itself (old projects that already fold look as before).
- Mesh Keyframes also holds 3D cages. The raw Mesh / Cage rows are no longer shown in the Inspector (Reset in the viewer clears them).

### Known limits
- Mesh Warp 3D is not tested on a real phone. Bending a heavy model every frame costs about 30 ms per 100,000 points.

## [0.90.0-beta.33] - 2026-12-16

Test results from phones reach GitHub, and an Idea button.

### Changed
- Send results now puts your marked tries (Broken, Idea, Works) with title, id, version and your note straight into the GitHub issue, plus app version, browser and GPU. The results file is optional ("Also save the full results file").
- New Idea button beside Works and Broken ("What would you like?"), counted separately.
- On a phone the Inspector's Settings / Do more tabs now sit at the top, and Do more starts right under the tabs.
- Neural cloth is switched off for now: it was too slow and could freeze phones. Flag, Cape and Cloth use the normal cloth again, also in projects saved with Neural.

## [0.90.0-beta.32] - 2026-12-16

Orbit view is lighter, Screen Wall and Projector Camera.

### Added
- **Screen Wall node** (Transform): turn phones, tablets and old monitors into one big screen. Wire a picture in, let every device scan the QR code and tap once, and each shows its own square code. Take one photo of them all (with any joined phone, or drop a photo in) and the app works out where every screen is, how big and which way round. The picture then runs across all of them, live. Move a phone and take the photo again. Fill or Stretch, picture size up to 3840 px, drag a screen on the picture to fine-tune, up to 48 screens. New template "Screen Wall".
- **Projector Camera**: project onto a real object from its 3D model. Pick corners on the model, aim each numbered cross at the real corner, and the node finds where the projector stands, its lens angle and lens shift. Wire its Camera into a 3D Scene and the picture lands on the object. Four points are enough; six or more also find the lens shift.
- **Calibrate Projector** on a 3D Scene's Do more page: adds the Projector Camera, wires the scene's model and camera, and lays the guides over the scene in one step.
- Template "Projector Camera: map a box".

### Changed
- Orbit view is much lighter on scenes built from parts: while you look around, only the 3D Scene is drawn again. Before, every part wired into it (Smoke & Fire, 3D Object, Character and so on) also drew its own picture again on each mouse move, although nobody saw it.
- 3D parts no longer draw a picture that nothing uses. A Smoke & Fire 3D, Explosion 3D, 3D Object, 3D Character, Animal, Cape, Cloth or Flag that only gives its 3D Model to a 3D Scene skips its own picture; looking at the part itself, or wiring its Image, draws it as before.

### Fixed
- The Speed panel no longer shows the internal name "__wc0": the viewer's hidden cameras show as one row called "Orbit view".

### Known limits
- Screen Wall is not tested on real phones, iOS Safari, mobile data (TURN) or a real deployed relay. Projector Camera is not tested with a real projector and a real object, or pinch zoom in Pick on a real phone.

### Relay update needed for Screen Wall
- Screen Wall uses the same small relay as Crowd Cameras. If you run your own relay, deploy it again (same Deploy button): a relay deployed before this version is too old, and the node tells you when yours is. Crowd Cameras keeps working with old and new relays.

## [0.90.0-beta.31] - 2026-12-16

Raytraced keeps up while you orbit, and Projection Map.

### Added
- **Raytraced is quick to work with**: while you orbit the camera or drag something in a 3D Scene with Raytraced ticked, it shows a small, quick, smoothed picture that keeps up with your hand (the node line says "Raytraced · moving"). When you let go it sharpens at full size to the samples you chose, then stops: a finished still picture does nothing more. A heavy scene (smoke and fire on a big picture) no longer holds the page for seconds at a time while it sharpens.
- **Viewport samples and Render samples** on the 3D Scene (Lighting, with Raytraced ticked): Viewport samples (16 to start) is how clean the picture gets while you work; Render samples (256 to start) is for a final render or export, and a High quality render uses it.
- **Projection Map (new node, Transform)**: lay out everything one projector lights in one node. A list of surfaces, each showing its own slice of a picture, warped onto its place as a quad or a mesh. Tap a surface on the picture to select it, drag its corners, drag inside to move it; corners snap to neighbouring surfaces. Up to four source pictures, per-surface opacity, brightness and soft edge, Highlight to find the selected surface on the wall, Show Guides, Copy mapping and Paste mapping. New template "Projection Map: three surfaces" and **Add Projection Map** on the Output's Do more page.
- **Projectors side by side** (Output, Do more): pick 2 to 4 projectors and an overlap, and one press builds a Crop, Edge Blend, Corner Pin and Output with a Display row for each projector, so one wide picture runs across all of them with soft seams.

### Changed
- Old projects look the same: the old Raytrace quality (Quick, Good, Best) is turned into its sample count (16, 64, 256).

### Fixed
- A still, paused raytraced picture no longer keeps the page busy; each step is short.

### Known limits
- Projection Map and Projectors side by side are not tested on real projectors.

## [0.90.0-beta.30] - 2026-12-15

Neural cloth for finer folds, and projection mapping.

### Added
- **Neural cloth (Solver setting)**: Flag, Cape and Cloth have a new setting, Solver, under Advanced settings. XPBD is the normal cloth and stays the default, so old projects look exactly as before. Neural makes finer, more natural folds, is much slower, and works the cloth out first, then plays. The node says what it is doing on its face: "XPBD cloth · Neural needs a 0.5 MB download", then "Neural · simulating 42 of 300", then "Neural · done, 0.4 s per frame". After that, scrubbing and playing cost nothing. To try it, add a Flag, tick Advanced settings, set Solver to Neural (Quality Phone on a phone), press Download Neural solver the first time, wait for "Neural · done" and press play.
- The small model file (0.5 MB, Apache-2.0, from the NeDO authors) is optional and downloaded only when you press Download Neural solver (in the node's panel, or Plugins > AI models). It comes from raw.githubusercontent.com. The Privacy page, README, notices and credits are updated.
- New template "Neural cloth flag" (3D): a Flag already set to Neural at Phone quality, with its Advanced settings open.
- **Corner Pin (new node, Transform)**: drag the four corners of a picture, right on the picture, to fit it onto a wall, a screen or the side of a box, with true perspective. Arrow keys nudge the selected corner one pixel. Show Guides draws a grid and corner marks into the picture so you can line it up on the real surface. Unpin does the opposite and pulls a photographed screen flat.
- **Mesh Warp (new node, Transform)**: a grid of points on the picture, up to 12 by 12, to bend it over curved or uneven surfaces. Smooth or straight between points.
- **Edge Blend (new node, Transform)**: fades the chosen edges of a picture with a projector-corrected curve, so two overlapping projectors give one even picture. Guides show where each blend zone ends.
- **Test Pattern (new node, Generate)**: Alignment Grid, Color Bars, Grey Ramp, Full White and Pixel Check, for lining up and checking a projector or screen.
- New template "Projection Mapping" (Video art), and **Add Corner Pin** on the Output's Do more page, which puts a Corner Pin on the wire into the Output in one step.
- **Display in the Output's Send to list**: every Output can own a window on a projector or second screen. Add a Display row, pick the display and press Start. Several Outputs can each show on their own display at once. The Outputs panel gets Start all displays, Stop all, Blackout and Identify (shows each display's number for a moment). In the desktop app the window opens borderless and full screen on the chosen display; Esc leaves full screen. Which display an Output uses is remembered on this device, not in the project file, and nothing opens by itself when a project opens.

### Changed
- Naming pass 3: about 100 more names are now the pro term: 60 node titles and about 40 setting labels. The old words still find them in search and show under "Also called". Saved projects open as before (ids and keys are unchanged). For example: Webcam is now Camera In, Animate is now LFO, Lens Blur is now Defocus, Track Camera is now Camera Tracker, Detect Faces is now Face Tracker, Web Page is now Browser Source. The handbook node pages list every name.
  - Audio and MIDI: Volume & Pan -> Gain & Pan, Pitch Correct -> Pitch Correction, Beat Detect -> Beat Detector, Note Pulse -> MIDI Trigger, Notes to Points -> MIDI to Points, Outlines/Points/Sound to ... -> Outlines to Audio, Points to Audio, Audio to Points, Basic Drums -> Drum Synth, Plucked String -> Pluck Synth.
  - Color and picture: Color Adjust -> Color Correct, Saturation / Vibrance -> Saturation, Polygon Mask -> Roto Shape, Paint Mask -> Roto Paint, Mix Colors -> Color Mix, Kaleidoscope / Mirror -> Kaleidoscope, Lens Blur -> Defocus, Glints -> Star Glow, Warped Echo -> Feedback Warp, Datamosh Span -> Datamosh, Scan Line Relief -> Line Displacement, CRT (simple) -> CRT Basic, Paper / Texture Overlay -> Texture Overlay, Sprite Outline -> Outline, Sprite Shadow -> Drop Shadow, Text On Path -> Text on Path.
  - Depth, tracking and inputs: Webcam -> Camera In, Controller -> Gamepad, URL / Stream -> Stream In, Web Page -> Browser Source, Depth Convert -> Depth Remap, Depth from Picture -> Depth from Image, Track -> Tracker, Track Camera -> Camera Tracker, Detect Blobs/Color/Faces -> Blob Tracker, Color Tracker, Face Tracker, Find Objects -> Object Detection, AR Marker -> Tracking Marker, Work Camera -> Viewport Camera.
  - Values: Animate -> LFO, Number -> Value, Delay Number -> Delay Value, From last frame -> Previous Value, Smooth / Interpolate -> Smooth.
  - 3D, points and terrain: Walk and Run -> Locomotion, Lumpy 3D -> Noise Deform 3D, Bumpy 3D -> Displace 3D, Round 3D -> Bevel 3D, SDF Combine -> SDF Boolean, Attract -> Attractor, Fog from Points -> Volume from Points, Join Nearby Points -> Connect Points, Merge Close Points -> Fuse Points, Select Points -> Group Points, Simulate Materials -> Material Solver, Stick to Surface -> Snap to Surface, Height Map Picture -> Terrain Heightmap, Land Colors -> Terrain Colors, Place the land -> Terrain Placement.

### Fixed
- Desktop app: the Output window's display choice. Choosing display 1, 2 or 3 in Settings was ignored and always acted like Auto. It now opens on the chosen display.

### Known limits
- Neural cloth can still pass through itself for now (self contact comes in a later version).
- Neural is much slower than XPBD: a few frames per second at best on a good graphics card, seconds per frame on a phone. A live project warns "Neural cloth is worked out ahead of time and will not keep up live. Pick XPBD."
- Neural needs a graphics device (WebGPU). Without one, or without the file, the node shows XPBD and says so. The setting stays Neural.
- The run-up before frame 0 is shorter for Neural (6 frames), so a Neural flag or cape may start slightly less settled than the XPBD one.
- The network was trained on garments on bodies; flags and big sheets in strong wind are outside what it was trained for, and wind is our own addition.
- A High quality render does not switch XPBD to Neural by itself.
- Projection mapping and Display windows are not tested on a real projector, a real second display or in the built desktop app.

## [0.90.0-beta.29] - 2026-12-15

Layers: pictures can now carry their depth and normals along the wire.

### Added
- **Attach Layer (new node)**: put a depth map, normals, an object matte or motion on a picture so the extra picture travels with it along the wire. Colour nodes such as Exposure keep it. A layer of another size is resized to the picture once.
- **Pick Layer (new node)**: take a Depth, Normals, Matte or Motion layer off a picture as a normal picture. A picture without that layer shows nothing and the node says so ("This picture has no Depth layer").
- The line above the viewer shows the layers the picture carries ("+ Depth"). Tap it and pick a layer: a Pick Layer is added below the node, wired, in one undo step.
- Depth from Picture and AI Depth: "Attach as Depth layer" on the Do more page adds an Attach Layer already wired from the picture and the depth.
- **3D Scene: Output AOVs** (Advanced settings, off by default): adds the scene's depth (a depth map, white = near) and normals to its picture as layers, so Lens Blur, Depth Slice and Pick Layer can use them. It also works with Raytraced on. To try it, tick Advanced settings on a 3D Scene, switch on Output AOVs, and add a Pick Layer (Depth) after it.
- Lens Blur, Depth Slice and Depth Scan: when Depth is not wired and the picture on Image carries a Depth layer (Attach Layer), the node uses that layer as its depth and says "Using the picture's Depth layer". A wired Depth always wins. Depth Scan with neither says what it needs.

## [0.90.0-beta.28] - 2026-12-15

High precision for grading, and raytracing tells you its speed.

### Added
- **High precision**: a new switch in Project settings (Canvas) draws every picture in 16-bit float instead of 8-bit. Gradients stop banding and color work (Exposure, Curves, grading) keeps its fine steps. It uses about twice the memory and is slower on phones, so it is off by default; best for grading and for footage you will export. Devices that cannot do it show the switch greyed with a line saying so, and projects that have it on still open there (in 8-bit). To try it, open Project settings, find Canvas and switch High precision on.
- A Grade frame made by "Add grade" offers a one-click "Turn on High precision" on its first node while the project is in 8-bit.
- **Raytraced: the node line now reports speed.** When the traced picture is finished it reads "Raytraced · done · 64 passes · 38 ms each · 256 px tiles" (passes, milliseconds per pass measured on your card, and the tile size the card settled on). To try it, tick Raytraced on a 3D Scene and wait. Send that line when asking about speed.
- New page docs/RAYTRACING.md: what Raytraced does, how to use it in 4 steps, what is traced, the known limits and how it is built.

### Fixed
- Raytraced no longer freezes the picture and breaks the app on Windows (Firefox and Edge). The raytracing program had grown so large that some graphics cards spent far too long preparing it and then reset. It is now much smaller to prepare, starts with small pieces of the picture, and if a graphics card still cannot do it, the 3D Scene keeps showing the normal picture with a plain note ("Raytraced could not start on this graphics card" or "Raytraced stopped: the graphics card reset. Untick and tick to try again.") instead of breaking the page. While the raytracing program is being prepared the 3D Scene shows the normal picture with "Raytraced · preparing".

### Known limits
- Raytraced: no focus blur in the traced picture (the Camera has no focus value; depth of field still works with Depth, Depth Convert and Lens Blur).
- High precision uses about twice the memory and is slower on phones.

## [0.90.0-beta.27] - 2026-12-15

Raytracing now traces smoke, fire and water, and grading is one click.

### Added
- **Raytraced: smoke, fire and Liquid 3D now take part in the real light.** Smoke casts a soft shadow on the scene and on the Ground shadow floor, is lit by the Sky, the sun and the fire, and smoke and flames show in mirrors and behind glass. Water bends what is behind it, mirrors the Sky, gets deeper in colour where it is thick and casts a tinted shadow; honey, slime, milk and lava are glossy, and lava glows and lights the scene. To try it, right-click a Smoke & Fire 3D or a Liquid 3D, choose "Put in a 3D Scene", add a floor, tick Raytraced and wait for the picture to sharpen.
- **Add grade**: on any node that makes a picture, "Add grade" (Do more page, Color section, and the right-click / long-press menu) adds White Balance, Exposure, Color Wheels and Curves after it, wired, in one frame called Grade. The Color Wheels settings open at once. Nothing changes until you move something. One undo step.
- New node Color Match (Color): wire a picture into Image and another into "Reference" and the first takes on the overall brightness and colors of the second. Amount, Match brightness, Match color.
- New template "Grade a clip" (Color).

### Changed
- **Names now use the terms pros use; the old plain words still find things in search.** About 110 node titles and labels were renamed (ids and saved settings are unchanged, so old projects open as before). Typing an old name in the Add menu still finds the node, and a setting's "i" note ends with "Also called: ..." (for example Cycles: Plays per loop). Search keywords no longer include other software's names.
  - Color Wheels are headed Lift, Gamma, Gain and Offset, with Shadows, Midtones, Highlights and Everything under them. Color Crush -> Bit Crush. Match Colors -> Color Match ("Look like this" -> "Reference"). Picture Math -> Image Math ("Keep from 0 to 1" -> "Clamp", "Also change alpha" -> "Affect alpha"). Compare Pictures -> Image Compare ("Where A is" -> "Test", "How close" -> "Tolerance", "Soft edge" -> "Softness").
  - Loop Sync: "Plays per loop" -> "Cycles", "How to fit" -> "Fit", "Change its speed" -> "Stretch", "Fade the ends" / "Fade length" -> "Crossfade", "There and back" -> "Ping-pong". Make Loop: "Blend length" -> "Crossfade", "Fade shape" -> "Curve". "Grade this" -> "Add grade". Wire chips: "see-through -> mask" -> "alpha -> mask", "picture -> mask" -> "luma -> mask".
  - Nodes: Audio Echo -> Delay, Tone Generator -> Oscillator, Sound to Numbers -> Envelope Follower, Film Stock -> Film Emulation, Terrain to 3D Model -> Terrain to Mesh, Displace by Map -> Displace, Noise Displace -> Turbulent Displace, Specks / Dropouts -> Dust & Scratches, Picture to Splats -> Image to Splats, Picture on Surface -> Decal, Block World -> Voxel World, Sprite Sheet In -> Sprite Sheet, Similar Color -> Color Range, Key Luma -> Luma Key, Grow / Shrink Mask -> Dilate / Erode, Random Number -> Random, Remap Range -> Remap, Sample & Hold / Steps -> Sample & Hold, Make Seamless -> Make Tileable, Tileset Map -> Tilemap, Move / Turn / Scale Points -> Transform Points, Set Value -> Set Attribute, Point Formula -> Point Expression, Copy From Nearby -> Attribute Transfer, Copies on Points -> Copy to Points, Blobs from Points -> Metaballs, Scene Output -> SDF Render, SDF Move -> SDF Transform, Oil Paint (Kuwahara) -> Kuwahara, Picture Formula -> Image Expression, Chiptune -> Chip Synth, Keyboard -> MIDI Keyboard, Transpose -> MIDI Transpose, Stamp into Terrain -> Terrain Stamp, Picture to Terrain -> Image to Terrain, Smooth Terrain -> Terrain Smooth, Frame Echo -> Echo, Retime -> Time Remap, Droste Spiral -> Droste.
  - Settings (a selection): Delay: Time from tempo -> Sync, Repeats -> Feedback. Equalizer: Bass at / Treble at -> Low freq / High freq. Noise Gate: Opens above -> Threshold. Reverb: Room size -> Size, Decay time -> Decay. Chorus, Flanger: Speed -> Rate. Levels: Midtones -> Gamma. Posterize: Steps per channel -> Levels. Color Space: From / To -> Input space / Output space. Combine Shapes: Cut out / Join / Keep overlap / Keep non-overlap -> Subtract / Union / Intersect / Exclude. Lens Blur: Focus depth -> Focal distance, In-focus range -> Depth of field. Lens Distortion: Add the bend / Straighten footage -> Distort / Undistort. Auto Transition: Starts at / Takes -> Start / Duration. Time Remap: Play backwards -> Reverse. Many more follow the same pattern (Sidechain, Threshold, Gamma, Rate, Samples, Tint, Rays).
- The Raytraced hint on the 3D Scene now says smoke and fire are part of the real light, and that Toon, Hologram, Matcap and Wire looks and fog are still drawn on top the normal way.
- No scene switches back to the normal picture because of a Liquid 3D any more.

### Fixed
- Things behind or under glass were lit too brightly by the Sky and the sun in raytraced pictures (a floor under a glass pane could read much brighter than without it). Side effect: the sun's bright disc is no longer seen directly through a glass pane.
- A raytraced Ground shadow (or a "Catch light and shadows" floor) on a clear background is smooth much sooner; before, its shadow stayed grainy for a long time.
- Smoke and gaps with no surface behind them (the Sky, or nothing) also smooth out as the picture sharpens instead of staying grainy.

### Known limits
- Smoke and fire: at most 4 boxes are traced, the biggest first (a fifth is drawn on top as before and casts no shadow); they are not in the Depth output; Toon, Hologram, Matcap and Wire objects are drawn over smoke in front of them and get no fire light; fog is still drawn on top (not in mirrors); a scene with only smoke, fog, Hologram or Wire is still drawn the normal way.
- Liquid: built from the particles, so a little smoother or lumpier than the normal picture's; no foam; milk and slime are not see-through; very fine spray can vanish; a shadow through two different liquids takes the colour of the last one; Cel shading still switches the picture back to the normal one.

## [0.90.0-beta.26] - 2026-12-15

Raytracing gets glass, sky light and fire, and projects decide by their outputs.

### Added
- **Raytraced: real glass, Soft light, maps and Rim.** Things behind a Glass material now bend (Refraction sets how much; 0 = none), the glass colour tints the shadow it casts, and a rough glass blurs. Soft materials let light through thin parts (the sun behind a thin Soft shape glows on the camera side). Normal, roughness and emission maps and Rim now show in the raytraced picture, and the Material's Texture scale and offset are honoured.
- **Raytraced: Ground shadow and "Catch light and shadows" now work.** A soft, real shadow on the invisible floor under your models (and on any model set to catch shadows), also over a photo or the AR camera. Strength is honoured; the shadow's softness follows the sun size (Shadow softness under Lighting).
- **Raytraced: a Sky picture with a bright sun or lamp sharpens much sooner.** The bright parts of the Sky are aimed at directly instead of waiting for light to find them by chance.
- **Raytraced now works together with the Toon, Hologram, Matcap and Wire looks, smoke, fire and fog:** they are drawn on top of the raytraced picture and hidden behind things as they should be; a fire lights the raytraced scene around it. A Toon or Matcap object also casts a real shadow in the raytraced picture and shows, matte, in mirrors.
- New start page question, "What do you want to make?": a video or picture file, a live show or stream, a game, or just explore (empty).
- Project settings now says what your outputs make ("This project makes a file"). The old choice is still there under "Set it by hand" and wins when you use it. Older projects open and behave as before.
- Some nodes now say what they are made for. A Web Page, Screen Capture, Webcam or URL / Stream in a project set by hand to "Making a file", or a game node in a project that has no game controller, shows one line such as "Made for games. Add a game controller to play."
- The Output's Send to list now has two more rows: Go live and Virtual camera (the camera row only where the desktop app offers it). A row is a plan: it never starts anything, and opening a project never starts anything. Each row has the same switch as a file row and a short status ("Not live" / "On air", "Off" / "On"). Keys, addresses and device names stay in the app settings, never in the project file or a share link. Export skips these rows.
- A Webcam, Screen Capture or Web Page in a project that is set to "Making a file" (or whose Go live row is switched off) shows "Made for live shows. This project only makes a file." in its inspector, with one button: "Add Go live to the Output". It adds the row to the Output the node feeds.
- A picture can now be wired straight into any Mask socket (including the Mask socket every effect has under "Only affect"). The wire gets a "picture → mask" chip; tap it to use the see-through part, red, green or blue instead of brightness, or to insert an Image to Mask node.
- New node Picture Math (Color): combine two pictures, or a picture and a number, pixel by pixel: add, subtract, multiply, divide, difference, smaller, larger, power, average. Added alone and left as it is, it passes the picture through unchanged.
- New node Compare Pictures (Mask): a mask of where picture A is brighter than, darker than or about the same as picture B, or a number.

### Changed
- A project no longer asks up front what it is for. What it can do comes from what is in it: game nodes make it playable (a game controller, Drive, Platformer or Arena Walker gives it the Play bar, the game nodes in the Add menu and web game export), and Project settings tells you what your outputs make.
- Go live and the Virtual camera now use the Output that has their row switched on. With one such Output it is used; with none, the active Output as before; with several, the active one if it is among them, otherwise the first, and the dialog says which. The stream, the virtual camera and the Recorder's "As seen" all read this one choice.
- Pressing Go live (or switching the Virtual camera on) when the Output has no such row adds it, switched on, in one undo step, so the node shows what the app is doing.
- Start card "A live show or stream": its Output has Go live on and its own Save a file switched off; the project no longer stores a hand-set mode, and Project settings says "This project goes live."
- Terrain 3D, Scatter on Terrain and Terrain to 3D Model no longer stop every frame to read the land back from the graphics card when the land does not change. Playback with a still terrain is much smoother. Set Value and Select Points do the same for a still gradient or mask.
- Exporting is faster: GIFs up to about three times with dithering on, HAP and MOV movies about four times in the picture packing step, and Stabilize analyses motion about one and a half times faster. These run in Rust now and give the same files and results as before.

### Fixed
- Raytraced pictures read model pictures the way the normal picture does: a Material without Triplanar on a model with no UVs now projects the picture from the front (it was drawn from three sides), Texture scale and offset count, and a model with UVs always uses them.

### Limits
- Raytraced glass: no light patterns focused by glass (no bright spot behind a glass ball); a light path crosses at most 8 glass surfaces.
- Ground "Shadow softness" has no effect with Raytraced (hidden then); a catcher is not seen through glass or in mirrors. With Depth wired, the Ground shadow's floor shows up in the depth picture (the normal picture leaves it out).
- Toon, Matcap, Hologram, Wire and smoke take no raytraced shadows on themselves; Hologram and Wire cast none; smoke does not shadow the raytraced scene yet; Liquid and Cel shading still switch the picture back to the normal one.

## [0.90.0-beta.25] - 2026-12-15

Raytraced 3D, and one loop for the whole project.

### Added
- **Raytraced (3D Scene, on a computer)**: tick Raytraced under Lighting in a 3D Scene for real light: soft shadows, light bouncing between things (a red box tints the floor next to it), a glowing box that lights its surroundings, and true reflections of the Sky in shiny things. The normal picture shows at once and sharpens over a few seconds; "Raytrace quality" (Quick, Good, Best) sets how far. Shadow softness sets the size of the sun. Exports always draw every pass.
- A steady note on a node face (for example "Raytraced pictures are made on a computer. Showing the normal picture.") and settings that are hidden on a phone, so a project with Raytraced ticked still looks right there.
- New node Loop Sync (Project section of the Add menu): makes a clip or animation fit the project's loop. It plays a whole number of times per loop ("Plays per loop") and is back at its first frame exactly when the loop starts over. Choose how it fits: change its speed, keep its speed and fade the ends, or play it there and back. Its summary line says it in plain words ("Plays 2x per loop, 1.5x faster").
- "Fit to the loop" on a Media In with a video (Do more tab in the Inspector, and the node's right-click / long-press menu): adds a Loop Sync after the video, wired for you, with Clip length already filled in from the video. One undo step. Nothing else to wire.

### Changed
- Every setting that counts repeats per loop ("Cycles per loop", "Spin", "Animate", "Scroll", ...) now shows one speed control: it reads like `x2`, with the plain time beside it ("every 2 s", "still" for 0, "every 2 s, backwards" for negative values), and the time follows the project's Loop. You can still type, drag and use the plus and minus buttons. The "cycles" unit text is gone. Nothing in the pictures changed.
- The setting's menu (right-click, long-press on a phone, or the small "..." button in the Inspector) offers "Give it its own loop" on settings of nodes that make a picture: slower than the loop, or never starting over.
- The Add menu has a new Project section right after Input: Clock, Output, Audio Output, Recorder, Cache / Bake, Repeat, Make Loop, Retime and Time Offset. They no longer appear under Time or Output. Search still finds them and says "Project" as their section; the Inspector and the phone node list say it too.
- The Time node is now called Clock (old projects open unchanged, and searching "time" still finds it). Its colour strip is the Project colour. Tick "More numbers" to also get Loop length, Frame rate and Length (the project's length).
- Paper Texture's summary line now says how often the boil really changes a pose, and when the last one is shorter so the loop closes.
- Repeat gives something its own loop; Loop Sync makes it follow the project's loop. The help for Repeat, Make Loop and Retime now points to it. Make Loop's cross-fade is unchanged.

### Fixed
- Fill cache keeps its "is there spare time" estimate honest while a node is still sharpening.
- Sound that loops with the project now follows the master loop (Loop length), not the project length: the Filter sweep, the Drum Machine when set to fit the project, the Timeline's project loop, the Beat Detect grid and the Drum Machine's step highlight. Projects without a separate loop length sound exactly the same as before.
- Phone: when two sockets do not fit together, the reason and the "Add ... between" button now appear inside the connect bar, so Cancel stays visible. The eye button hides while you connect.
- Cache this shot: a failed or canceled run now shows one message instead of two.
- Cache this shot: its progress bar sits above the export bar when both run, instead of on top of it.
- Cache this shot: the new Cache node is placed between the shot and the first node after it when there is room.

### Limits
- Raytraced is a first version and for computers only, not phones: on a phone the normal picture is drawn. The picture sharpens while you wait.
- Also not drawn for Liquid, very uneven models, pictures above 4K, and more than 16 pictures on models. No bending glass yet; pictures on models are sampled at 1024 px; a very large floor under small things can lose the thin contact shadow.

## [0.90.0-beta.24] - 2026-12-15

Make your own nodes, turn sound into points, and cache a whole shot.

### Added
- **Make it a node**: select two or more nodes and tap "Make it a node" on the bar above them (on a phone: the blue button at the bottom; or right-click / long-press and choose "Make it a node…"). One sheet opens (full screen on a phone): give it a name, a category (the add-menu drawer it goes in, and its color), an icon, a one-line "How to use" and up to four short steps. Then tap "Make node": the selection turns into one node in the same place, wired the same way, the picture does not change, and it is kept in the add menu under My nodes. "Make node without saving" puts it in this project only. One undo takes it back.
- **Choose which settings show on the node**: the sheet lists every setting of the selected nodes, grouped by node. The ones you changed are already ticked. For each ticked setting you can type a new name (names that would clash get the node's name in front) and set it to Main or Advanced; Advanced ones stay hidden until "Advanced settings" is ticked on the node, like on the big built-in nodes. A setting that a wire drives is shown as "driven by a wire" and cannot also be set on the node.
- **Inputs and outputs** of the new node come from the wires that cross your selection, and you can rename them in the same sheet.
- **Your icon, color and how-to on the node**: the node shows your icon in its title bar and your category color, your line as its description, and your steps under its ? button. Saved node files (.rsmps-node.json) carry them too, together with the Main / Advanced split; older files still open.
- **Show how it's built**: four ready-made looks on the start page under "Build your own": RGB split, VHS tear, Block glitch and Scan jitter. Each is one node with a few settings on its face; open it (Open in the panel, or double-click) to see the small nodes it is made from.
- **Sound to Points**: turns a sound into points that move with it, so music can drive Draw Points, Copies on Points, Point Trails and every other points node. Pick a Shape: a wave line, a circle (the wave wrapped round a ring), a left/right drawing, or a spectrum (low pitches left, high right). Every point carries `level` and `band` values. It shows a small preview picture on its own.
- **Notes to Points**: one point for every key you hold down, across by pitch and up by how hard you pressed. Pressing keys makes points appear, letting go makes them vanish. Values `pitch`, `velocity` and `held` (seconds).
- **Points to Sound**: plays points as a sound that draws them on an oscilloscope (left sound = across, right sound = up), in the order of the points. Pitch is how many times a second the drawing is traced. Sound to Points set to Left/right drawing turns it back into points.
- Cache this shot: one press on Stack Layers, 3D Scene or Track Camera (Do more page, or right-click > Set up in one step) puts a Cache / Bake node after the shot, finishes any fire or explosion that is still calculating, then stores every frame so the shot plays smoothly. One progress bar shows "Caching the shot · step 2 of 3 · 40%" with Cancel; if a step fails it says which node. The new Cache / Bake node stays on the graph: delete it to undo.
- The project clock is split in two: the Loop (how long one loop is) and the Length (how long the project runs). The transport bar now reads `Loop 4 s · FPS 25 · Length 1 loop`. Length is counted in loops: set it to 3 loops and everything simply repeats three times; set Loop to 2 s and everything runs twice as fast and still closes. Changing FPS changes no speed. Frames moved into the "..." menu next to the fields.
- Everything that repeats (animated nodes, Make Loop, Echo, Frame Blend, simulations that start over, keyframe curves and the Key button) follows the Loop. The project Length only decides how long the project plays and exports.
- Old projects are unchanged: a project without a separate Loop behaves exactly as before (same pictures, same saved caches). The "Loops" number for exports stays in the export dialog and multiplies the Length; the transport shows it as "Export x" only when an old project has it set.

### Changed
- The group panel is shorter: name and Open / Ungroup / Save as node at the top, then the node's own settings. Color, inputs, bake and the list of shown settings are behind "Edit this node: color, settings, inputs, bake". In that list each shown setting can be switched between Main and Advanced.
- Files from other people are checked more closely when they are added as a node: icon names that are not in the list and category names that do not exist are dropped, and names, descriptions and steps are cut to a sensible length.
- The wiring notes for sound and notes wires now point to these three nodes ("live stream; use Sound to Points / Points to Sound / Notes to Points"). The Oscilloscope's pitch-bar maths is shared with Sound to Points (no change in how it looks).
- The Cache / Bake node now says "cached · plays from memory" when stored, "not cached yet" when empty, and "Out of date: ... Tap Bake to cache again" when something before it changed.
- Dragging a wire (or tapping an output on a phone) now shows what connects to what: sockets that fit light up, sockets that fit with a change light up and show a small chip ("mask → picture") when you hover them, and sockets that do not fit dim.
- Typing a Loop length in a 1-loop project changes the Length too (the old habit still works); in a 3-loop project it keeps 3 loops.
- A project length that is not a whole number of loops (older projects, or a Media Timeline that sets the length) is shown in seconds, with a note in the field's tooltip.
- Live pictures run much smoother with "look back" effects. Echo, Frame Blend, Motion Smear, trails, Smooth, Delay and other effects that use earlier frames no longer redo everything before them once per earlier frame when the picture comes from a camera, a screen, a phone or a live address. The picture is drawn once per frame and the earlier ones are remembered.
- Finders no longer hold up live frames. Behind a camera, a screen, a phone or a live address, Detect Blobs, Detect Color, Detect Motion and Regions From Mask used to stop every frame until the graphics card answered. They now carry on with the newest answer, so boxes follow a frame or two behind. Video files, exports and stepping through frames are exact, as before.
- Person Mask, Detect Faces, AI Mask and Marker Camera had the same wait behind a camera, screen, phone or live address (they only skipped it for video files). They now skip it there too.
- Flags, capes and cloth simulate about one and a half times faster, shapes are found two to three times faster in the finders, and Scatter on Surface prepares big models faster. These parts now run in Rust (compiled into the app, nothing to install) and give exactly the same pictures as before.

### Fixed
- Dropping a wire on a socket of another kind no longer fails silently: a line says why ("A sound cannot go into a picture input.") and, when a node exists that bridges the two, an "Add <node> between" button adds it and both wires in one undo step.

## [0.90.0-beta.23] - 2026-12-15

Write your own effects, and calmer wire colours.

### Added
- **Picture Formula** (new node, Stylize): write a few short lines that say how every pixel gets its color, for example `r = mix(r, b, 0.5)`. It uses the same little language as Point Formula, so learning one teaches the other. Change the pixel's color (`r g b a`), read where it is (`x y`), how light it is (`bright`), the time, and four sliders (Value 1 to 4). Look at the picture somewhere else with `redA(x, y)`, `greenA`, `blueA`, `alphaA`, `brightA`; wire more pictures into B, C and D (Show all inputs) and use `redB(x, y)` and so on. It shows an effect as soon as it is added (red and blue swap in the dark parts). A wrong line is named with its line number and the picture goes through unchanged.
- **Recipes** in the Picture Formula editor: RGB split, Scan lines, Wave, Threshold, Posterize, Swap red and blue in the darks, Tearing rows, Mirror left half. One tap replaces the lines (one undo step).
- **Tap buttons for writing formulas**: a row of small buttons (letters, signs, sin( mix( ...) under the lines of Picture Formula and Point Formula adds a word where the cursor is.
- Projects now remember which version of RSMPS made them. Every save, export and share link carries the version, and new projects are marked with the current "edition".
- When a later version changes how something works, old projects will open as they were. Opening an older project shows one question: "Keep as it was" (nothing changes), "Convert a copy" (the original stays), or "Convert" (a backup is saved first and Undo works). Nothing converts unless you choose it.
- While an older project is open, a small "Older version" tag beside the project name brings the question back.
- A project made in a newer version than the app now says so plainly and asks you to update, instead of opening wrongly.

### Changed
- On a phone, the lines of a formula (and of Custom Shader) open in a full-screen editor with a Done button and the tap buttons above the keyboard.
- Point Formula and Picture Formula accept `//` as well as `#` for notes in the lines.
- Formula editors show the line problem straight under the lines, and the Examples menu can have its own name (Recipes).
- One colour per kind of wire family. Wires and sockets now use eight colours instead of twenty-seven: amber for pictures, grey for numbers and colours, orange for motion, teal for sound, purple for 3D, pale yellow for points, red for things found in a picture. A small mark inside the dot tells the exact kind within a colour (a plain dot for a picture, a ring for a mask, a target for a position, and so on). Hover a socket to read it in words, for example "Mask (one channel) · Picture family". Terrain keeps its black wire.
- A node's colour strip now shows what the node makes (picture, sound, 3D...), the same colours as the wires. Nodes that deal with the project itself (outputs, Recorder, Cache, Repeat, Loop, Retime, Time Offset) are near white. The Add menu keeps its sections; each item's chip uses the same colours.
- The socket picker shows the kind of each socket, and groups sockets by family when they are of different kinds.
- Sockets are drawn 14 px wide instead of 12 so the marks can be read; the tap area is unchanged.

## [0.90.0-beta.22] - 2026-12-15

Smoke and fire that cast shadows, push things around and flow round them.

### Added
- Smoke shadows (3D Scene): with Shadows on, smoke in the scene darkens the floor and the models behind it, and models throw soft shadow shafts into the smoke.
- Fire shadows (3D Scene, Lighting): things near a fire throw flickering shadows away from it. A new switch, on by default; it does nothing without a fire.
- Things in the fire (Smoke & Fire 3D): select the fire and tick the objects standing in it. The smoke and flames then flow round them instead of through them.
- Explosion 3D blows Physics objects away: select it and tick objects in the "Blows these away" list. They fall under Physics and fly off when it goes off. A new Blast output wires into Physics' Explosion input, and Push (advanced) sets how hard.
- Track Camera has a new Room points output, and a "Room points" setup on the Do more page: dots that stay stuck to the room, shown with Draw Points.

## [0.90.0-beta.21] - 2026-12-15

Find things in the picture, freeze them into 3D, and full-quality recordings.

### Added
- Find Objects (Track): finds everyday things in a video or live camera (people, cups, bowls, food, animals) and gives each one a box, a name and its real outline. It needs no download. Wire its Objects output into Track, Effects On Regions or Region Overlay.
- Find Objects has one-step setups on the Do more page: "Give each thing its own look", "Name tags on things" and "Freeze one object into 3D".
- Template "Every thing its own look" (Video art): five colorful shapes, each found and given its own look and name tag. Move the wire from Detect Blobs to Find Objects to use a camera or clip.
- Freeze into Points (Points): catches a thing at the moments you choose and leaves it standing in the room as cubes while the video and the camera move on. Press Freeze now at any moment.
- Draw Points has a new Look, "Solid cubes": a little solid box for each point, near ones hiding far ones.
- One-step setups for freezing on the Do more page: "Freeze this person into 3D" on Person Mask, "Freeze something in this shot" on Track Camera, "Freeze things in the room" on World AR Camera.
- Template "Frozen in space" (3D): a cube glides through a 3D scene while the camera sways, and cube statues are left behind where it was.
- World AR Camera has a Depth output (in Advanced outputs, on Android phones that sense depth). A new Freeze button in the AR bar, and Freeze now on a live camera, keep the catch in the project. Share links leave catches out and say so.
- Effects On Regions has "Cut to": Automatic, Box or Object shape. Effects now follow each thing's real outline (Detect Blobs, Detect Color, Detect Motion and Regions From Mask give outlines). Regions To Mask has "Object shape" too.

### Changed
- Track Camera's camera now carries the spots it saw in the room, so AI Depth and Freeze into Points get the real size of the room.
- Find Objects draws real outlines. The outline model comes with the app, so there is nothing to download, and the app is about 70 MB bigger. If it cannot start on a device, Find Objects falls back to boxes and says so.

### Fixed
- Phone: dragging can no longer zoom or shift the whole page. If it ever happens (the app drawn small with black space, or pushed aside), the layout snaps back by itself. Searching for nodes with the keyboard up no longer pushes the page aside either.
- Cameras left on Resolution "Auto" now open at up to 1920 × 1080. Before, the browser opened them at 640 × 480, so the picture and every recording of it looked soft and noisy.
- Recorder clips are full quality and steady. Automatic now records the camera itself and adds the effects when you stop, at full size and every frame, on a computer too (before, a computer recorded the preview, which is smaller and skips frames when the project runs slow). Clips get more data, so they look clean instead of noisy, and each camera picture is taken once, so no frame is doubled or skipped. When "As seen" records a preview that is smaller than the clip, the Recorder says so.
- Track keeps ids live in a Live project without looking at earlier frames again. Before, a live camera with Track ran at about 1 picture every 10 seconds.

## [0.90.0-beta.20] - 2026-12-14

Build your own effects, part 2: small pieces for your own glitches.

### Added
- Shift (Transform): moves a picture sideways or up and down by a number of pixels, and the edge can wrap round, stretch or stay empty. Wire a gray picture into Map and every row, block or pixel moves by its own amount (gray stays, lighter goes one way, darker the other). With "Only affect" you can move just one color, for a color split.
- Bands (Generate): a gray picture of stripes, each stripe a random gray that changes every few frames. Wire it into the Map of a Shift to tear a picture row by row. Choose rows or columns, how many, thick and thin mixes, and how many are lit.
- Cells (Generate): a grid of blocks where a few are lit, picked again every few frames. Wire its Mask output into the Mask of Pixelate (or any effect) and only the lit blocks are changed.
- Random Bursts (Math): a number that is 0 most of the time and 1 for a few frames now and then, at random moments. Wire it into any setting to make it come and go like a glitch. Repeatable from its Seed and loops with the project.
- Hold Frame (Time): freezes the picture for as long as a number is above 0.5, on the frame it had when the number went up: a stutter. Wire Random Bursts into it, or tick Hold to freeze it yourself.
- Template "Build your own glitch": the five parts above wired into a real glitch (color split, torn rows, blocky patches, random bursts, stutter), each part labeled 1 to 5 so you can change or remove it.

## [0.90.0-beta.19] - 2026-12-14

Build your own effects, part 1: choose what an effect may change.

### Added
- **Only affect on every picture effect.** Open the new "Only affect" section on any color, filter, stylize, pixel, transform or time effect to limit what it changes: pick which colors it may change (Red, Green, Blue, Alpha), limit it to the shadows, the highlights or any brightness range (with a soft edge), flip the choice with Invert, blend it back with Mix, or wire a mask into the Mask socket. The section starts folded and nothing changes until you use it; then the node says what is limited ("Red only", "Shadows only", "Masked", "Mix 50%").
- **Split Channels and Join Channels.** Take a picture apart into red, green, blue and alpha (or into brightness and two color differences), work on one of them, and put them back together. Taking apart and putting back gives the original picture.
- **"Split into channels" on a picture wire.** Right-click a picture wire (press and hold on a phone) and choose "Split into channels": a Split Channels and a Join Channels node appear on the wire with the four channels wired through, so you can change just one. The picture stays the same until you do.

### Changed
- Mix now sits in the "Only affect" section together with the new settings, on the effects that already had it. Nothing about how they look changed.
- The Mask socket on effects that did not have one stays out of sight until you wire it, open "Show all inputs on the node", or drag a wire close to the node; the Mask row in "Only affect" shows it too.

## [0.90.0-beta.18] - 2026-12-14

Fire from points, and points back out of smoke and fog.

### Added
- Smoke & Fire 3D has a "Burn from these points" input: flames and smoke rise from wherever the points are, and follow them as they move.
- "Set on fire" on any node with points (Do more page, or right-click): adds a Smoke & Fire 3D wired to those points in one step. "Show the fire" if it already burns.
- Points output on Smoke & Fire 3D, Explosion 3D, Fog 3D, Fog from Points and Blobs from Points: a point wherever the cloud is thick, colored like it, moving with the smoke. A 3D Model with smoke or fog in it also turns into points when wired into a points input.
- 3D workspace: lock a move or turn to one axis (X, Y or Z keys, or the X / Y / Z buttons; press again to free it), move the pivot (Pivot tool: drag the dot, or Middle / Bottom), and Alt + scroll to push the object away or pull it closer. On a phone the controls sit in a Settings sheet at the bottom instead of over the picture.
- Parts by name: Model Part's Part setting is a dropdown of the wired model's part names (you can still type a number).
- Tear Apart has a third Material, Stringy: a tough, fibrous slab like raw meat. The line opens slowly, strands of every thickness stretch across the gap and snap one by one, and the last ones let go together with a recoil. New setting Strands, from a few thick ones to many fine ones.

### Changed
- Tearing is slower and easier to follow. Paper's tear travels down the line over about two seconds in a few jerks, and Goo snaps at about 3.5 seconds.

## [0.90.0-beta.17] - 2026-12-14

3D in your own footage, and parts of a 3D model you can pull out.

### Added
- Catch shadows on 3D Object: the object becomes invisible but catches shadows and fire light from the scene, so a ground plane lays real-looking shadows onto your footage.
- Light Wrap (Composite): lets the footage's light bleed around the edges of what you put over it. Width and Strength.
- Match Grain (Stylize): gives your 3D the same grain as your footage. Wire the 3D into Picture and the clip into Footage to match; Amount 1 matches it. No footage: plain film grain.
- Lens Distortion takes a Camera: it gives your 3D the same lens bend Track Camera found in the footage, or straightens the footage ("Camera mode").
- Template "Explosion in your footage", and on Track Camera "Add 3D to this shot": a 3D Scene on the tracked camera, a shadow-catching floor and Light Wrap, wired in one step.
- Model Part (3D): pulls one part out of a 3D model (Part and Rest outputs) to move, turn or size it on its own. In the 3D workspace, a model's parts are listed: Pop out pulls one out, Merge back puts it back. One undo step each.

## [0.90.0-beta.16] - 2026-12-14

A full-size 3D workspace, and lighter glow and smoke.

### Added
- 3D workspace: double-click a 3D Scene, 3D Object, 3D Model or 3D Modeler (phone: the 3D workspace button, or long-press > Open 3D workspace) to work on it full size. The view renders at the workspace's own size, drag to look around, Shift-drag to slide, wheel or pinch to zoom. The left list shows what's in the scene; tap an object in the list or in the picture to pick it, then Move, Turn or Size it with handles. The usual settings sit on the right (phone: Settings). Every drag is one undo step and changes the object's own settings, so wires stay the only connections. Esc or Close goes back.

### Changed
- Bloom and Glow draw with fewer passes for the same picture.
- Smoke & Fire 3D and Explosion 3D send up to 16 simulation steps to the graphics card at once.

## [0.90.0-beta.15] - 2026-12-14

Press a 3D model into a landscape, and big node graphs that stay smooth.

### Added
- Stamp into Terrain (Terrain group): presses a 3D model into a landscape. Land and 3D Model are optional (no model: a boulder; no land: flat land). Use Raise up or Press down, Join Raise / Carve / Replace, Position, Turn, Size, Height offset, Edge blend. Erosion and Terrain 3D take its output.
- 3D Object and Rock: "Stamp into a landscape" sets it up in one step.
- New template: "Mountain from a model".

### Changed
- Big node graphs stay smooth: the graph only draws the nodes and wires on screen (panning a 600-node graph went from about 44 s to 1.6 s of work over 60 frames).
- Stabilize works out the shake in the background, so the app keeps responding while it analyses a clip.

## [0.90.0-beta.14] - 2026-12-12

Pictures as colour stops in more effects, points that turn into solids, smoke and tails, and exports that no longer freeze the app.

### Added
- Picture stops in Gradient Map: a picture wired to a colour's row shows in that brightness range.
- Picture stops in Voronoi (Colored cells): a cell can be a picture.
- Picture stops in Chroma Smear: a Band colors stop can be a picture (needs Palette mix above 0).
- Blobs from Points: melts points into one soft, blobby solid shape you can see at once, light, and combine with other shapes (up to 20,000 points; more are thinned out evenly). Size and Smoothness settings.
- Fog from Points: turns points into a cloud of smoke for a 3D Scene, coloured by the points' colours. Can be put in a scene with the usual "put in scene" button.
- To Points can now make points from a solid shape (SDF Shape, SDF Combine): on its skin or filling its inside.
- Wires: a solid shape wired into a Points socket becomes dots on its skin; points wired into a shape socket become blobs.
- Point Trails: every moving point gets a tail of where it was over the last frames (Length in frames, up to 120). Shows as lines straight away (thin and dark toward the end of the tail, colored like the points), comes out as a 3D Model for a scene, and as a string of points (each knows how far back it is, its speed and its point number). Follows each point by its id, so it works after Simulate Points and Noise Move, and it loops with the project.
- Stick to Surface: points land on a 3D model. Closest spot, Straight down onto it, or Along its facing. Amount blends from where they were, Lift off keeps them above the surface, they turn to face away from it, and can take the model's colors. Only selected works.
- Surface from Points: a skin over a cloud of points, as a 3D Model. Flat sheet joins neighbouring points into triangles (the points of a picture become a sheet; it picks the flattest side by itself), Wrap around shrink wraps the whole cloud. Keeps the points' colors and directions. Its Points output carries the faces, so a Points wire into a 3D Model socket gives the surface.
- New Tear Apart node (Points): tears things apart with points held together by links that break. Paper rips along one ragged line with a thin white fibre edge; Goo stretches into a neck, sags and snaps, and drips when Hanging. Add it alone and a printed card rips at once.
- How it tears: Pulled apart, Ripped from the top or Hanging. Wire your own picture (or points, or a 3D model) into "What to tear", and a mask with a white line into "Tear here" to steer the rip.
- The Points output carries the torn pieces on to From Points and 3D Scene.
- New templates: "Tear a picture" and "Pull slime apart".
- Rearrange Pixels: Speed curve is now in the main settings, with "Draw my own" to shape the move with a curve.
- Rearrange Pixels: With video (Advanced). A video or camera is laid out once, from the frame you pick in Match at frame, and then plays through that layout live, so it is fast and the pixels flow smoothly.

### Changed
- GIF, APNG and PNG exports are encoded in the background, so the app keeps responding while they save.
- Liquid 3D plays without waiting for the graphics card every frame: it works a few frames ahead in one go (preview only; exports are unchanged).
- Motion Blur on Automatic no longer pauses playback to re-check the motion.
- Wires: points that carry faces (from Surface from Points) now turn into one surface when wired into a 3D Model socket, instead of a small shape per point.
- Rearrange Pixels: pixels glide into place instead of swinging past their spot and back. The swing is still there as Bounce (Advanced): 1 gives the earlier look.

## [0.90.0-beta.13] - 2026-12-12

Keyframes you can split and merge, one Output that saves several files, and steadier graphics on phones.

### Added
- Keyframes split and merge. Right-click a Keyframes node that animates several settings and choose Split into one node per setting: each curve gets its own node and keeps its wire. Select several Keyframes nodes and choose Merge keyframes to join them again. Nothing changes in the picture, and each is one undo step. Also on the selection toolbar and in the Inspector.
- Output "Send to": one Output node can save several files from the same picture. Add a destination (Picture, Video, Looping GIF, Numbered pictures, Sprite sheet), each with its own on/off switch, format and file name. The Outputs panel and the Export button count every switched-on destination. Old projects are unchanged.

### Changed
- A new Output shows only its Image socket; its settings get wire dots when you ask for them.

### Fixed
- Long effect chains and Feedback no longer give a phone's graphics card one very long batch of work: batches are cut after about 32 effects, so the phone does not reset the card and freeze the picture.

## [0.90.0-beta.12] - 2026-12-12

Points get a big toolbox: they turn back into pictures, masks, landscapes and more, you can pick some of them, put 3D copies on them, run a formula on them, and work with their neighbours.

### Added
- Points now turn back into pictures. Wire any Points output into a picture input and the chip reads "points → picture". Points that came from a picture rebuild that picture, so a moved or shaken point carries its colour to its new spot; any other points are drawn as round dots seen from the front.
- Masks turn into points ("mask → points") and back ("points → mask"). Points that came from a mask rebuild the same mask.
- Points turn into a landscape ("points → landscape"). Points that came from a landscape bring the land back with their moved heights; other points are dropped onto a grid (the highest point wins, gaps are filled smoothly).
- Colour lists, detected boxes, body poses, face points and animal poses now turn into points and back (chips "colours → points", "boxes → points", "body → points", "face → points", "animal → points", and the same the other way). Wire any of them into a points node (Jitter, Noise Move, Attract, Set Value...) and on into an input of the same kind: moved points move the joints, boxes or colours, and nothing that was not moved changes.
- Colours: one point per colour in a row. Boxes: one point per box centre with width and height values (w, h). Body: one point per joint in 3D. Face: 478 points. Animal: 17 points per animal.
- Points that did not come from these (any other points) still work into the wire: points → colours gives their colours, points → boxes gives a small box each, and every 33 / 478 / 17 points make one person / face / animal.
- A check that every wire kind either has a points form or has a written reason why not.
- Select Points: picks some of the points (inside a ball or box, a random share, by a value, by a mask picture, facing a direction, every few points, or the top or bottom part) and shows them in blue, the rest grey. Combine picks (add, take away, keep only where both agree), flip a pick, give it a soft edge, or keep several picks under different names.
- Move / Turn / Scale Points: moves, turns and resizes a set of points around their middle (or the centre of the scene), and turns the points' facing with them.
- "Only selected" (under Advanced) on Jitter, Noise Move, Attract, Set Value, Blend Points and Move / Turn / Scale Points: only the points picked with Select Points change, the others stay exactly as they were. A soft pick changes points less.
- Delete by Rule has a new rule, Selected points.
- Copies on Points: puts a copy of a 3D model on every point. Wire Points in and you see a small cube on each point straight away; wire a 3D Model to copy that instead (+ add shape to mix several shapes). Each copy is sized by its point (times Size), turned the way the point faces (or upright, or any way), and takes the point's colour. Points that carry `turn`, `scale3`, `up` or `variant` values use them. "Only selected" puts copies only on points picked with Select Points. Shows its own picture, and the 3D Model output goes into a 3D Scene. Up to 100,000 copies; they share the model's meshes, so the 3D Scene draws them in one go.
- Point Formula: type a few short lines that run for every point, like `y = y + sin(x * 3 + phase * tau) * 0.2`, to move, colour or size them. It already makes a wave when you add it; the Examples menu in its editor fills in Wave, Twist, Grow from the middle, Rainbow by height, Breathe, Random colours and Blue to red by height, and you can change the text. You can change x y z (place), r g b a (colour), size, nx ny nz (direction), age, or make a value of your own by giving it a new small-letter name; names starting with _ are helpers that are not kept. You can read the point number (index, id), count, time, frame, phase, height01 / width01 / depth01 and selected. Words with brackets: sin cos tan abs floor ceil round sqrt exp log fract sign min max pow atan2 step clamp mix smoothstep length dist rand noise. "Only selected" works like on the other point nodes. A mistake never breaks anything: the points pass through unchanged and the editor and the node face say which line and what is wrong ("Line 2: I don't know the word 'sinn'. Did you mean sin?"). Runs on the processor, up to 1,000,000 points. The text is read by a small reader of its own (it is never run as code), with limits on length (2,000 letters), lines (40) and nesting.
- Copy From Nearby: gives each point the colour (or size, direction, or values of your own, listed with commas) of the nearest point of a second set wired into From. The copy fades out with distance (Soft edge), Reach 0 works the distance out for you, and Strength / Average nearest are under Advanced. Without From wired the face says "Wire the points that give into From".
- Smooth Points: evens points out by averaging with their neighbours. Smooth the places (a jittered ball becomes round again without the points bunching up), the colours, the sizes or a value of your own; Strength and Times say how much. "Only selected" works like the other point nodes.
- Merge Close Points: points closer than a distance become one point at the average place with the average colour and values. Triangles are renumbered and any that fold flat are removed. A "How many left" number output tells how many points remain.
- Count Nearby: stores how many other points are close to each point as the value `nearby`, and a 0 to 1 `crowded`, so Set Value, Select Points (By a value) and Point Formula can use how packed the points are. Its picture shows crowded places warm and lonely ones cool.
- Join Nearby Points: draws a thin line from each point to its nearest few (Links per point, Longest line), the constellation / network look. The lines are a real 3D Model (a path can only hold one line), shown as a picture straight away and ready for Glow, or wire the 3D Model output into a 3D Scene. Lines can take each point's colour. Up to 120,000 lines.
- Template "Lines between nearby dots" (3D): a ball of dots joined by glowing lines over a night backdrop.
- Under the hood: a fast neighbour finder for points (a grid), used by all five neighbour nodes; 200,000 points answer in well under a second.

### Changed
- A node that only makes points (Delete by Rule, Jitter Points, Noise Move...) now shows its points in the viewer instead of "This node has no image to show yet". Preview only; nothing is wired.
- Effects hand their work to the graphics card in one go per frame instead of once per effect: a chain of 50 effects went from 50 hand-offs to 1, so long chains run smoother, especially on phones.
- Points that carry a pick are handled on the processor by Jitter, Noise Move, Attract and Set Value, so very large clouds (50,000+) with a pick no longer use the card's fast path.
- The code editor in the Inspector (used by Custom Shader) can now show a plain "what is wrong" line under the text, in red. Point Formula uses it for its line-numbered messages.
- Sound (audio, MIDI) and letter effects still have no points form; the check lists why.

## [0.90.0-beta.11] - 2026-12-11

Feedback that loops through your own effects, your own saved nodes in the Add menu, and a faster node graph.

### Added
- Feedback can loop through other nodes. It has a new Last result output and a Loop back input: wire Last result into any chain of effects (Blur, Hue shift, Displace…) and the end of the chain into Loop back, and the trail passes through those effects every frame, so the damage builds up. Do more, Loop through an effect sets it up with a Blur in one click. Memory and Loop still work: a looping project closes its seam and any frame renders the same in any order. Viewing Last result shows the frame before.
- My nodes: the Add menu has a My nodes section at the top with every group you saved. Each entry has Rename, Share (downloads a node file) and Delete with Undo. Save as node now asks only for a name; More shows category, keywords and description.

### Changed
- The node graph is faster on big graphs: on a 250-node graph, moving a slider redraws about twice as fast and adding wires two to four times as fast, because only the nodes and wires that changed are redrawn.
- A saved node or a dropped node file opens nodes that load from the internet switched off, the same as opening a project.

## [0.90.0-beta.10] - 2026-12-11

Turn any picture into any other by moving its pixels, and simulations that survive leaving the app.

### Added
- Rearrange Pixels (Transform): turns any picture into any other picture by moving its pixels. Every pixel of the first picture finds a new spot so that together they form the second, then they fly there like a crowd, pushing past each other, and settle. The picture never shows gaps. With nothing wired it plays an example; template "Turn one picture into another". Idea from Spu7Nix's open-source app (MIT), credited in Credits.
- Simulate Materials: "Rest when still" (Advanced, off by default). Material that has been still for a moment goes to sleep and costs almost nothing until something knocks into it. It is a big saving when most of the picture sits still, for example a settled pile.

### Fixed
- Leaving the app on a phone no longer throws away a simulation's progress. Cache simulation saves every 30 frames and continues from there ("Continuing at frame N of M"), even after the phone takes the graphics card away or the page reloads.
- Background work (Cache simulation, Fill cache, catching up) pauses while the app is in the background on a phone, and Fill cache keeps the frames it already stored.

## [0.90.0-beta.9] - 2026-12-11

Pick the parts of a picture that face a direction: glow only on the undersides, light only the tops.

### Added
- New node Facing Mask (Mask group): picks the parts of a picture that face a direction, from a normal map. Choose Down for the undersides of things, Up for their tops, Left or Right for the sides, Toward you for the parts that face the viewer, or Custom with your own Direction and Toward you angle. Width sets how wide the range of directions is and Softness how gently its edge fades. Flat areas are left out unless you pick Toward you. Under Format, Green channel (OpenGL or DirectX) matches the Normal Map that made the picture. Wire its Mask output into the Mask socket of any effect to use that effect only on those parts.
- Mask by facing direction: on picture sources (Media In, Camera, URL, Screen and the like), the Do more page has four buttons (Down, Up, Left, Right). One press adds Depth from Picture, Normal Map (set to Depth map) and Facing Mask to the right of the node, wires them from its picture, and selects the Facing Mask. Everything is real wires and one undo step.
- Make a normal map: on Depth from Picture and AI Depth, one button adds a Normal Map set to Depth map and wires the depth into it.
- New template Glow on the undersides: your picture, a guessed depth, a normal map and a Facing Mask set to Down, whose mask limits a glow to the bottoms of things. Change Facing to Up, Left or Right to move the glow.

### Changed
- Normal Map has a new Height from choice, Depth map, made for a depth picture from Depth from Picture or AI Depth. It reads the Height picture if one is wired, otherwise the Image. Strength scales with the picture size, so it looks the same at any resolution, and it has its own Smoothing that starts higher to even out the stair steps of a depth map. The other choices and every old project are unchanged.

### Fixed
- Simulate Materials no longer keeps the graphics card at full load: a live simulation and Fill cache leave the card short rests, so phones stay cooler and the page stays responsive.
- Jumping ahead or pressing Play far from where a simulation was no longer freezes the app: it catches up in small pieces and shows the newest finished frame, with "Catching up · frame k of N" on the node.
- Jumping ahead in a simulation starts from the nearest saved point instead of from the beginning.

## [0.90.0-beta.8] - 2026-12-11

Sand and liquid meet 3D objects: piles on them, flows around them, gets pushed by them.

### Added
- Simulate Materials: 3D objects can now be in the way. Click Simulate Materials and tick a 3D Object or 3D Model under Things in the way (up to 8): sand piles up on it, liquid flows around it and fills a cup, and an object that moves (a ball rolling through sand, a paddle stirring water) pushes the material along. Each tick is a real wire from the object's 3D Model into the new Things in the way socket, so the material only meets what you wire in. Unticking takes the wire away; All and None do the whole list at once, in one undo step.
- Open shapes (a cup, a plane) count as thin walls about one and a half grid cells thick, so they still hold material. Two new settings appear when something is wired in: Grip (0 = the material slides off, 1 = it sticks) and, under Advanced, Push strength (0 = things only block, 1 = a moving thing pushes as fast as it goes).
- New template Ball through sand: a red ball rolls sideways through a pile of sand and pushes it aside. Scrubbing the timeline gives the same picture as playing it, also with moving things, and Cache simulation works with them too.

### Changed
- Simulate Materials works only where material is, so wide scenes keep their detail.

## [0.90.0-beta.7] - 2026-12-11

Metal and Foam, materials that melt or crumble, and liquid drawn as a smooth surface.

### Added
- New materials in Set Material: Metal (stiff and heavy; it dents and bends and stays bent instead of springing back, with Stiffness and Give) and Foam (light, airy and sticky like shaving foam; it clumps, holds a heap for a while and floats on liquid, with Stiffness and Stickiness).
- Set Material has a new section Changes into: pick what each point turns into (Liquid, Sand, Snow, Jelly, Metal or Foam) and when: After a while, When moving fast, When stretched or When hit hard. Spread (under Advanced) gives every point its own limit, so a melt or a crumble happens bit by bit instead of all at once. The points take the color of the new material, and the summary line says it in words, for example "Snow: loose snow, melts into liquid after 1.5 s".
- Turn into on a 3D Object has two new buttons: Crumbles (a firm jelly that keeps its shape until it lands, then breaks up into sand) and Melts (snow that goes runny after a moment). Six buttons now, in two columns.
- New node Liquid Surface (Points group): draws liquid points as one smooth, glossy liquid surface (Water, Honey, Slime, Lava, Milk or your own Color, with Smoothness) instead of separate dots. It reads the points straight from the graphics card, so a Simulate Materials liquid looks like water and not like a cloud of dots.
- Simulate Materials has two extra outputs, Liquid only and Everything else (switch on Split liquid from the rest under Advanced settings). Wire Liquid only into Liquid Surface and Everything else into Draw Points to see sand and snow as dots and the water as a surface. A point that changes material while it plays (Melts, Crumbles) moves from one output to the other by itself. The description, guide and summary of Simulate Materials now name all six materials: liquid, sand, snow, jelly, metal and foam.
- Turn into Liquid on a 3D Object now ends in Liquid Surface instead of Draw Points; pressing a solid material afterwards swaps it back to Draw Points. The Sand and water template shows the sand as dots and the water as a surface, layered through one Camera.

### Fixed
- Sand and water no longer freezes phones. The simulation sends its work to the graphics card in small pieces and lets the page breathe in between, and Fill cache waits until the first picture is on screen.
- After the graphics card resets (which phones do under heavy load), a frame that was still being drawn is drawn again on the new card. Before, it showed "[Invalid TextureView] is associated with [Device]".
- Sand and water, Turn into and the Simulate Materials demo are much lighter (Draft detail, about 10,000 points), so they open smoothly on phones.

## [0.90.0-beta.6] - 2026-12-11

Flow through a picture, points that slow down on bright parts, and no more white rim around glowing clouds.

### Added
- **Flow through this picture.** Right-click a picture, choose Set up in one step, then Flow through this picture: the picture becomes a glowing dot portrait, points are born across it, drift down through it, slow down and gather on the bright parts and outlines, and fall out the bottom. Rain onto this picture stays as the second choice.
- **Slow down on picture** on Simulate Points, with **Hold on bright** to say how strongly bright parts hold points back.
- To Points: new choice **Brighter parts more** puts more points where the picture is bright.
- Drip: **Speed**. A negative speed drips back up, and the loop ends on the clean picture.
- Draw Points: **Glow mixing**. Soft (the new default) keeps the colour where glows overlap instead of burning to white. Add light is the old look, kept for older projects.

### Fixed
- **White rim around dense point clouds.** The soft glow keeps their colour.
- **On phones a big simulation (2 million points) no longer throws away its cache and rebuilds it every second** when it needs more memory than the phone allows.
- **The "picture blowing apart into dust" try no longer turns to a side view.** It now has a flat camera.
- **Phone: the play bar is no longer hidden under the Test this beta bar** (PR 259).

## [0.90.0-beta.5] - 2026-12-10

Simulate Materials, colors from your own gradient, and a steadier picture for points.

### Added
- **Set Value "Colors from".** Wire a Gradient, your own colors or picture stops into Set Value to color points by height, age or speed with them.
- New node Simulate Materials: liquid, sand, snow and jelly points move and touch each other, all calculated on the graphics card. Add it and a demo plays right away (blue liquid falling beside a pile of sand). Wire points in, with Set Material to say what each is made of, to simulate your own. Points with no material count as sand.
- Simulate Materials works with any spacing of points: it measures how close they are and sets up its grid to match, so liquid, sand, snow and jelly behave the same whether you give it 5 000 points or 500 000.
- Simulate Materials has Gravity, Floor and Floor height, Detail (Draft, Good, Fine) and Simulation (Live or Use cache), plus Speed of time, Floor friction and Walls with a Box size. Cache simulation stores every frame for smooth playback.
- New one-step setup on a 3D Object: in Do more, Turn into Sand, Liquid, Snow or Jelly. It adds To Points (Fill the inside), Set Material, Simulate Materials and Draw Points, wires them, and puts the picture where the object's picture went. Press another choice to change the material.
- New template Sand and water: a cube of sand and a ball of water fall onto each other.
- Set Material: Liquid has Splashiness (calm and smooth to lively spray) and Thickness (water to honey).
- To Points on a 3D model: new Where on model choice Fill the inside, a solid block of points through the whole model, which is what sand, snow and water need.

### Changed
- **New projects start at 25 fps.** Saved projects keep their own.
- **Fill cache fills back to back while paused**, and the line beside it says what it is doing.
- **Cached full-quality frames play at full quality** instead of dropping to preview.

### Fixed
- **Points made from a picture no longer zoom in and out on their own.** Simulations with no Camera keep a still view (Draw Points used to re-fit every frame).
- **Moving one object in the fog and fire tries no longer moves the whole picture.** The tries now have a fixed Camera.
- **3D Scenes with moving pictures in material maps, Image to 3D or Picture on Surface now cache every frame** (also in 0.80.1). They used to show one cached picture for every frame.

## [0.90.0-beta.4] - 2026-12-10

Fire, smoke and fog inside a 3D Scene, fire that lights what is near it, and a way to join point sets.

### Added
- **Fire, smoke, explosions and fog inside a 3D Scene.** Right-click Smoke & Fire, Explosion or Fog and choose Put in a 3D Scene. They are then drawn together with your 3D Objects: objects in front of the fire hide it, objects behind it are hidden by it, and the scene's camera and sun are used.
- **Fire lights the scene.** Nearby objects in the scene glow warm and flicker with the flames. Switch it off with Lights the scene on the fire. Up to 8 fires light one scene.
- **Combine Points.** Joins any number of point sets into one. Every point keeps its own values; sets that lack a value get white and size 1.
- **Blend Points.** Turns one shape of points into another (a 3D model works too): wire a shape into From and one into To, then animate Amount from 0 to 1. Neat paths sends neighbours to neighbours.
- **Pull into shape on Simulate Points.** Wire points into the new Pull into shape socket and the simulated points are drawn into that shape. Animate Pull into shape from 0 to 1 and back to form the shape and let it fall apart again with gravity.

### Changed
- **Phone:** the Inspector page shows fully again, and dragging nodes by their title works as before.

### Fixed
- **Cached points played in the wrong order.** Anything after Simulate Points (Draw Points and so on) showed pictures from other frames once cached, so playback jumped back and forth. Every frame now caches its own picture.

## [0.90.0-beta.3] - 2026-12-10

Speed: the first round of fixes from the performance audit, and point nodes on the graphics card.

### Changed
- **Big point clouds are quicker to pass along.** A wire carrying 1 million points used to cost 35-50 ms of bookkeeping every frame; now it is under 1 ms. Settings and wiring checks are remembered instead of redone every frame.
- **Jitter, Noise Move, Attract and Set Value run on the graphics card** when the points are already there or there are 50,000 or more of them. On 1 million points Jitter went from about half a second to an eighth, Noise Move from a second to about a tenth.
- **Less waiting on the graphics card while playing.** Person Mask, AI Mask, Detect Faces, Marker Camera, Depth Slice and Motion Blur no longer stop the whole frame to read results back. While playing, their tracking can lag one frame behind the picture; paused, scrubbed and exported frames are exact. Motion Blur keeps its "is anything moving?" choice for 12 frames in preview.
- **Calmer screen updates.** Node timings, the memory meter and the level meters on nodes refresh a few times a second in one shared loop instead of every frame per node.

## [0.90.0-beta.2] - 2026-12-10

Points simulation: millions of moving points on the graphics card.

### Added
- **Simulate Points.** Add it and a fountain of points sprays up at once (put a Draw Points after it to see them). Points are born from whatever you wire into Born from (a picture, a 3D model, a ball of points), all at the start or a number per second, and live for a Lifespan. Gravity, Swirl, Wind, a Vortex, Attract to a point and a Floor to bounce on move them. Up to 4 million points. Scrubbing and export give the same frames as playing; press Cache simulation for heavy scenes.
- **Bump into picture.** Wire a picture into Simulate Points and its shape becomes solid: falling points land on it, slow down, creep along its edges and spill off. Grip sets how much they stick, Rest distance how thick the layer gets, and Leave at the edge lets them disappear at the bottom.
- **Rain onto this picture**, a one-step setup: right-click any picture node, Set up in one step, Rain onto this picture. It builds the whole look in one go: the picture as warm glowing dots on black, with glowing points raining from its top edges and gathering on its ledges.
- **To Points: Top edges and Edges.** Points can now be born only on a picture's outline, or only on the parts of it that face up.
- **Set Value: By age and By speed.** Color or size points by how old or how fast they are, for example young points yellow and old ones dark red.

### Changed
- **Draw Points draws straight from the graphics card**, so 2 million points are drawn without copying them back first.
- **Inspector:** on long settings pages the first, unnamed settings are no longer folded away with no way to open them.

## [0.90.0-beta.1] - 2026-12-10

The first beta of 0.9, "Foundations": points, and one rulebook for joining wires.

### Added
- **Points.** A new kind of wire (pale dotted yellow) and a new Points section in the Add menu. Points are dots in 3D that each carry values: color, size and any value you name. **To Points** turns a picture (one dot per few pixels), a 3D model, a path or a landscape into points; with nothing wired it shows a ball of points to play with. **Draw Points** shows them as round dots, squares or a picture of your choice, with Glow and fade with distance. **Jitter**, **Noise Move**, **Attract**, **Set Value** and **Delete by Rule** change them, and **From Points** turns them back into a 3D model. A 3D model plugged straight into any points node becomes points by itself, and keeps its surface: Jitter on a 3D Object, then From Points, gives a shaking object.
- **Data view.** Right-click (long-press on a phone) any node and choose Show its data, or open View, Panels, Data: a table of every point and its values (position, color, size...). Full screen with a Done button on a phone.
- **Chips on wires.** When a wire joins two different kinds of things (a color into a picture, a picture into a color setting, a 3D model into points), a small chip in the middle of the wire says what happens, for example "color → layer". Tap it to choose another way, such as "average color" instead of reading the picture pixel by pixel. Every rule lives in one table, also shown in the handbook.
- **Wave Lines:** redraws a picture as lines that wiggle faster where it is brighter; straight, down, rings or a spiral. Shows lines at once with nothing wired.
- **Drip:** pulls the picture down in uneven streaks like wet paint; the drips grow over the loop.
- **Generation Loss:** copies the picture again and again through worn tape, compressed video or a photocopier; more Generations, more damage.
- **Color Wheels.** The Lift Gamma Gain node is now called Color Wheels, and its panel has four real color wheels: Shadows, Midtones, Highlights and Everything. Press anywhere on a wheel and drag to tint that part of the picture. The dot follows your finger instead of jumping under it. A Brightness bar under each wheel makes that part darker or brighter. Double-tap a wheel or bar to reset it, or press Reset all wheels. One drag is one Undo step. Old projects look exactly the same.

## [0.81.0-beta.2] - 2026-12-10

### Fixed
- **Fire in a Live project kept caching while the loop plays.** On a slower graphics card the background cache stopped as soon as you pressed play, because every frame used up all the time. Now it still gets a small turn about twice a second, so it finishes; playback may skip a frame now and then until it is done.
- **Preview quality set to Full no longer drops to about 35% when you press play.** If the graphics card ran out of memory a few times, the app quietly lowered the preview by 30% each time and kept it lowered until you restarted. Now your chosen Preview quality is used, and the lowering is cleared when you pick a quality again, press play or pause, or open another project. If the card really is full, the viewer says so ("Lowered to 34%: the graphics card ran out of memory") instead of changing silently.

### Changed
- **Phone graph is easier to touch.** Projects no longer open with every node folded, node buttons and the fold arrow are bigger, and the selection bar sits at the bottom of the graph instead of over the nodes.
- **Phone video and sound editors open full screen** with a Done button: the Media Timeline, the sound Timeline and the Piano Roll. Tracks and labels are readable, trim, fade and note handles are finger-sized, and tapping a track's name shows Mute, Solo, Record, Gain and Pan.
- **Add sound / Add clip** buttons in the sound Timeline and Media Timeline list your project's media of the right kind plus Import from device. A video clip comes in as a Media In node wired into Clips, so the wiring stays visible.
- **Move / Turn / Size buttons sit under the picture on a phone**, with X, Y, Z as real buttons, so nothing covers the picture.
- **Node menus are shorter:** common actions first, one-step setups under "Set up in one step…", rare ones under "More…". Menus stay inside the window.
- **Quieter top bar and inspector:** plain-words tooltips, grouped buttons, and the inspector shows the node's name instead of its internal id. The play bar folds Frames and Loops behind "…" when it is narrow.

## [0.81.0-beta.1] - 2026-12-10

### Added
- **Fill cache switch on the timeline.** Next to the green bar under the timeline there is now a **FILL CACHE** switch (a **Fill** button on a phone). Turn it on and the app draws every frame that is missing, once, in spare time, until the whole bar is green. A note beside it says "Caching N of M frames", then "All M frames cached", or tells you when memory is full. Playback is smooth once the bar is green.
- **Heavy fire caches itself in Live projects.** In Project settings set "How you'll use this project" to Live. Then Smoke & Fire 3D and Explosion 3D calculate themselves in the background about a second and a half after you stop changing them. Meanwhile the node shows "Caching in the background" with a percentage (or its old cache), everything else keeps playing, and when it is ready Simulation switches to Use cache and it plays from the cache.

### Changed
- **A calmer start page, with a Recent tab and template tabs.** A new empty project now opens a page of its own instead of an empty editor: a Project basics column (name, how you'll use it, size, frame rate, length) next to Start empty, Only an Output and the templates, with no timeline, inspector or Media panel behind it. On a phone it is a full page too, with Project basics folded into one line you can tap open. Templates are sorted into tabs (Video, Motion & graphics, 3D, Games, Sound, Live) after the Test this beta tab. A Recent tab comes first once you have projects: tap one to jump back into it. The tab you used last stays selected.

## [0.80.1] - 2026-12-10

### Fixed
- **3D Scenes with a moving picture played the wrong frames once saved.** A moving picture on an Image to 3D, a Picture on Surface, or a Material's Normal, Roughness, Emission or Matcap map showed in a 3D Scene as one remembered frame, or frames out of order, once playback used saved frames, so it looked jittery and jumped back and forth. Each frame now keeps its own picture.

## [0.80.0] - 2026-12-10

RSMPS 0.8, "Stable base". This release fixes a lot of bugs and makes everyday work smoother. It also adds a few new things. When you open the app after updating, the **What's new in 0.8** project shows each change on the node graph, ready to try.

### Highlights
- **Right-click anything** (long-press on a phone) for a real menu. **What's this?** in every menu opens that node's page in the new Node handbook.
- **Animate any setting with one tap.** Tap the diamond (Key) beside a setting to set a key. Move the play head, change the value and tap again.
- **Move, turn and size in the viewer.** Drag the box of a Transform, Shape or Text with the mouse or a finger.
- **Pictures in colors.** Wire a picture into a color row of Gradient or Color Cycle to blend or flip between pictures. **Picture fit** chooses Stretch, Fill or Fit inside.
- **Cleaner nodes.** Nodes open with only their basic wire dots, and **Show all inputs** shows the rest. While you drag a wire, the inputs that can take it light up.
- **Fire in your own colors** for Smoke & Fire 3D, Explosion 3D and Fluid 2D.
- **Image to 3D in 3D Scenes.** Stand a picture-made object next to other 3D objects in one scene.
- **Microphone and sound work on phones**, with a Mic / Sound button in the bottom bar.

### New
- **Fragment Grid** cuts a picture or a word into a grid of shifted tiles, like fragmented lettering on a poster.
- **Feedback: Live trail** smears what you change into the trail while it plays, like a video mixer.
- **Pull a wire out of a setting** onto empty graph, and a wired Color, Number or Vector node appears.
- **Color** has a **Size from** input. Adding a picture maker (Color, Noise, Gradient…) while a picture node is selected stacks it on top of that picture.
- **Import files** is in the File menu (Ctrl+I). A new **View** menu lists the panels and can reopen or pop them out.
- **Straight wires** (Settings > Appearance) now turn at right angles, like a circuit board.

### Workflow
- **Color acts as a layer.** Drop a Color onto a picture and you get Stack Layers.
- Color settings in many nodes read a wired picture pixel by pixel and respect opacity. A gradient to clear works as a mask.
- **3D Object** shows Position and Rotation as one X, Y, Z row each.
- **A quieter interface.** Hints show on hover (on a phone, tap the small i). The selection bar is now a small tab on the selected node. A closed panel leaves a button to bring it back.
- **Cache simulation** on fire and explosions now plays straight from the cache.
- Every node has a shorter, plainer **How to use** guide.

### Phone
- Tap a collapsed node's title to open it.
- The video editor fits the screen, and trimming and moving clips with a finger works.
- Walk Controls work by touch.
- Try new features early in the browser at https://gustafmos.github.io/rsmps/beta/ . It keeps its own projects.

### Speed
- Big graphs edit faster, because adding a node or wire no longer redraws unrelated nodes.
- Fluid 2D starts at Phone-friendly and does less work per frame. Animal Pose is faster and skips pictures that didn't change.
- Fire stays smooth and saved frames fill in, even when sound nodes sit elsewhere in the project.
- Playback recovers after a frame rate change (for example 120 fps back to 25).

### Fixes
- Microphone and all sound failed in projects with a color setting in the sound part, such as an Oscilloscope.
- In Stack Layers, a Color through a Transform now covers a portrait picture fully, not a 16:9 band.
- The move, size and turn handles work on settings that have keys.
- Turning one object in a 3D Scene no longer makes the view jump.
- Screen recordings have sound again, and Screen Capture says when it has none.
- The viewer no longer freezes after a graphics error.
- Object 3D with a Displace map picture draws again.
- Clearer headings on the fire nodes: Source on Smoke & Fire 3D, Position on Explosion 3D.

### For testers
- Desktop: **Settings > General > Get beta updates** brings new betas early. The **Test this beta** project and its Send results button make reporting easy. Join the Discord: https://discord.gg/C7T4VwdD88

Every change in detail, beta by beta: [CHANGELOG](https://github.com/GustafMos/rsmps/blob/main/CHANGELOG.md#0800---2026-12-10)

## [0.80.0-beta.15] - 2026-12-10

### Fixed
- **Cache simulation now makes playback use the cache.** On Smoke & Fire 3D and Explosion 3D, pressing Cache simulation used to change nothing until you also set Simulation to Use cache. Now the press does both: when it finishes, Simulation switches to Use cache by itself, and the fire plays from the stored calculation.
- **Saved frames and smooth fire when sound nodes sit elsewhere in the project.** A sound node in one branch (a Recorder, for example) used to make the whole project act as if it needed live sound: the green saved-frames bar on the timeline never filled, and Smoke & Fire 3D started over from empty on every loop, which made it lag. Now only what is actually wired to a sound-to-numbers node cares about live sound; everything else is saved and plays smoothly.
- **The test project shows one try at a time.** It used to put every try on the graph at once, which was heavy. Now the graph holds only the try you are on, with an Output at the end showing its picture. Press Next, pick a row or press Show me and the graph changes to that try. Changes you make inside a try are not kept when you move on.

### Changed
- **Send results also gives us your test project.** When you mark a try Broken, the project as it was is kept with your result. Send results then saves one file, `rsmps-<version>-test-results.json`, to your Downloads (your marks, notes, browser and graphics card, and the project of each Broken try), and the GitHub page starts with a line asking you to drag that file into the box. The file holds nothing else about you.

## [0.80.0-beta.14] - 2026-12-10

### Added
- **Import files is in the File menu.** **File > Import files…** (or Ctrl+I) opens the file picker and adds your pictures, videos, sounds and 3D files to Media, even when the Media panel is closed. It then opens the Media panel so you can see them. On a phone it is in the More tab.
- **Panels are in the menus.** A new **View** menu in the top bar (and File > Panels) lists Media, Inspector and Outputs with a tick for each one that is showing, lets you pop one out into its own window, and resets the layout.

### Changed
- **A closed panel shows a button to bring it back.** Close the Inspector or Outputs and a slim strip with their names appears at the edge of the window; if other panels are still open on that side, a **Show Outputs** button sits under them. Pressing the X also tells you where the way back is.

## [0.80.0-beta.13] - 2026-12-10

### Changed
- **Straight wires turn at right angles.** In Settings > Appearance > Wires, Straight now draws wires like a circuit board: only horizontal and vertical lines with sharp corners. They still go around the nodes that are in their way, just like Curved ones do. Curved is unchanged.

## [0.80.0-beta.12] - 2026-12-10

### Added
- **Fire in your own colors.** Smoke & Fire 3D, Explosion 3D and Fluid 2D's Fire have a **Flame color** choice: Natural, Blue, Green, Purple or **Your own colors**, which adds a **Core color** (the hot middle) and an **Edge color** (the tips) to pick from. Explosion sparks follow the same colors. Smoke & Fire 3D's Flame color moved out of Advanced; on Fluid 2D it sits under Advanced settings. Projects made before keep their look, and a cached simulation stays valid when you change only the colors.

## [0.80.0-beta.11] - 2026-12-10

### Added
- **Image to 3D has a 3D Model output.** Turn it on and wire it into a 3D Scene (or Scatter on Surface, Picture on Surface and the other nodes that take a 3D Model) to stand your picture-made object next to other 3D objects in one scene. Press **Put in a 3D Scene** on an Image to 3D to do it in one tap. The model keeps the picture on the front and back, the thickness, the walls (picture edge, darker edge, one color or a Side image), the Back face choices, Lathe, and Move, Object scale, Rotate and Spin. Bevel, Relief from a Depth map, the Displace map and the Deform effects only show in the Image output.

## [0.80.0-beta.10] - 2026-12-09

### Added
- **Fragment Grid.** A new picture effect that cuts a picture, or a word from a Text node, into a grid of tiles, each showing its own shifted and squeezed copy so the subject repeats in steps, like fragmented lettering on a poster. Wire a picture or text into it, then change Tiles across, Squeeze and Grid shift; Rotate tiles, Random motion and Speed make it move.

### Fixed
- **Walk Controls on a phone.** Pressing Walking (or Walk around) now opens the picture full size with the joystick, instead of a thin strip above the settings; the zoom hint no longer covers the joystick.

## [0.80.0-beta.9] - 2026-12-09

### Added
- **Test this beta, right on the node graph.** On the start screen (and in New from template…, Help and the phone's More menu) a new drawer opens one project where everything new in this beta sits in its own frame, ready to try. A panel beside the graph gives each try a few short steps and what you should see, with **Show me**, **Works** and **Broken** buttons and a note box. **Send results** opens a GitHub page with your marks filled in (only the app version, browser and graphics card are added; nothing is sent until you press Submit there). For a broken try, **Copy a picture of the viewer** puts the picture on the clipboard to paste in. Full releases get the same project as "What's new". It replaces the separate test checklists.
- **Feedback: Live trail.** A switch that smears what you change into the trail while it plays, like a video mixer.

### Changed
- **Animal Pose is faster and steadier.** It runs in the background so the app never freezes, uses the graphics card where it can, and follows the animal between searches.

## [0.80.0-beta.8] - 2026-12-08

### Fixed
- **The viewer froze after a graphics error.** When the graphics card reported an error (seen in Firefox while pulling faces in the 3D Modeler: "Texture with '' label is invalid"), the broken picture was kept and reused, so every frame after failed, the model vanished and the handles stayed stuck. The app now rebuilds its graphics by itself after such an error and the picture comes back within a moment (at most three times a minute, so a node that keeps failing still shows its message). The message shown is now the first error, which names the cause, instead of the last follow-up.

## [0.80.0-beta.7] - 2026-12-08

### Fixed
- **Screen recordings had no sound.** Pressing Record on a Recorder now switches the sound on by itself, so the clip carries the sound wired into it (before, it was picture only until Enable audio was pressed). The Record button in a Screen Capture's own settings now records the capture's sound too when Include sound is ticked.
- **Screen Capture says when it has no sound.** The node shows "no sound" under its name, and its settings say why in plain words: Firefox and Safari can't share sound at all (use Chrome, Edge or the desktop app), a single app window has no sound, and Entire screen needs "Also share system audio" switched on in the browser's list. Chrome 141 and newer can also share a window's sound.

## [0.80.0-beta.6] - 2026-12-08

### Fixed
- **Playback stayed slow or blurry after a frame rate change.** Raising the project to a high frame rate (such as 120 fps) and going back (such as 25 fps) now gives the full picture quality back right away, and the Output window's live refresh follows the new frame rate.

## [0.80.0-beta.5] - 2026-12-08

### Added
- **Picture fit for pictures in colors.** Gradient and Color Cycle get a **Picture fit** choice (under Advanced settings) for pictures wired into their colors: **Stretch** (as before), **Fill** (keeps its shape, crops the rest) or **Fit inside**, which keeps the picture's shape and leaves the uncovered area clear, so the original shows through instead of the plain color.

## [0.80.0-beta.4] - 2026-12-08

### Changed
- **Color stops are rows with their own dots.** In Gradient and Color Cycle every color is a row on the node, and each row has its own input dot: wire a picture (or a color) into any row and that stop uses it. No more separate "Stop picture" sockets or + step. Up to 32 pictures per list (was 4). Moving, sorting or removing a color takes its wire along.

## [0.80.0-beta.3] - 2026-12-08

### Added
- **Web beta on its own address:** try betas in any browser or on a phone at https://gustafmos.github.io/rsmps/beta/ . The main web address stays on the last full release. The web beta keeps its own projects and settings, separate from the main web app.
- **Color has Size from:** wire a picture into it and Color gives a picture of that size.
- **Adding a picture maker while a node is selected** (Color, Noise, Gradient, 3D Object, …) now puts it on top of the selected picture in a Stack Layers, sized to match, instead of chaining it after.
- **Phone: Mic / Sound button** in the bottom bar turns sound and the microphone on with one tap.

### Changed
- **The selection bar** (copy, delete, bypass, …) is now a small tab on the selected node, so it no longer covers other nodes.
- **The Microphone node** says "Listening" only when the microphone is really open, and otherwise what to do.

### Fixed
- **Microphone (and all sound) did not work** in projects with a color setting in the sound part of the graph, such as an Oscilloscope: the sound engine stopped while starting. Also on desktop Chrome.
- **Stack Layers:** a Color (or a generator) through a Transform on top of a portrait picture now covers the whole picture, not a 16:9 band.
- **Move, turn and size handles** work again after a setting gets a key: dragging sets a key at the play head.

## [0.80.0-beta.2] - 2026-12-07

Second beta of RSMPS 0.8. Most of 0.8 is in it. Try it with the test checklists (links below).

### Added
- **Right-click anything (long-press on a phone)** for a real menu: the graph, nodes, wires, sockets, the viewer, settings, clips, panels. The browser's own menu no longer pops up (text boxes keep it for copy and paste).
- **What's this?** in every menu opens the new **Node handbook**: a page for every node with what it does, how to use it, every setting in plain words and what to connect next. Also in File > Help > Node handbook (phone: More > Node handbook). Every node now has a How to use guide.
- **Key button.** Tap the diamond beside a setting to animate it: the first tap makes a Keyframes node, wired in, with your first key. Move the play head, change the value, tap again for the next key. Keying a second setting adds a curve to the same Keyframes node (Settings > General can switch that off).
- **Move, turn and size in the viewer.** Select a Transform, Shape or Text node and drag the box: corners size it, the round handle turns it, the centre dot is the pivot (Transform). Works with a finger. A picture with no Transform gets a **Move this** button.
- **Pull a wire out of a setting** onto empty graph and let go: a Color, Number or Vector node appears, wired in and set to the current value.
- **Pictures in Gradient and Color Cycle.** Tap the small + on a color stop and wire a picture into it: Gradient dissolves between pictures, Color Cycle flips between them. **Blend through** picks how: Mix, Hue, Lightness, Saturation or Grainy dissolve.
- **Speed report and golden projects** (behind the scenes): every change is checked against 24 saved projects, and each release gets a speed report.

### Changed
- **Nodes show fewer wire dots.** Each node opens with its basic inputs. **Show all inputs** opens the rest; a dot you turn on stays on, and a wired dot never hides. While you drag a wire, nodes that can take it light up and the matching input opens as you get close.
- **3D Object** shows Position and Rotation as one X, Y, Z row each, with one dot that takes a whole position. Spin Y moved to Advanced settings.
- **Color behaves as a layer:** drop a Color output onto a picture output (or the other way round) and you get Stack Layers, like two pictures.
- **Color settings read pictures pixel by pixel** in Color Wheels, White Balance, Recolor, Transition, Specks, Draw Path, Score Text and Solid, and they respect a color's opacity. A Gradient from a color to fully clear works as a mask.
- **Quieter inspector:** setting hints show on hover (on a phone, tap the small i), and long descriptions fold to one line.
- **Big graphs edit faster:** adding a node or wire no longer re-draws unrelated nodes.

### Fixed
- **Phone:** tap a collapsed node's title to open it. The video editor fits the screen, and trimming and moving clips with a finger works.

## [0.80.0-beta.1] - 2026-12-07

The first beta of RSMPS 0.8 ("0.8" is numbered 0.80 so updates know it is newer than 0.74).

### Added
- **Get beta updates.** In Settings > General (desktop app), turn on **Get beta updates** to get each new 0.8 test build as soon as it is ready. It is off by default. Turn it off again and you move to the next full release when it comes out.
- **Beta problem form.** On GitHub, New issue > **Beta problem** asks the few things needed to fix a beta bug.
- **Join the Discord.** Want to help shape RSMPS? File > **Join the Discord** (on a phone: More > Help), also on the start screen.

### Fixed
- **Object 3D with a Displace map picture** no longer fails to draw when Displace map is above 0.
- **Image Out:** "Enlarge with" moved to Advanced settings, so the main list stays short.
- Many **How to use** guides are shorter and easier to follow.
- The command line tool no longer cuts off long listings (`rsmps nodes --json`).

## [0.74.7] - 2026-12-05

### Added
- **Speed panel: see what makes your project slow.** In the viewer's **…** menu, choose **Speed…** (or tap the "Rendering…" chip). It shows how many pictures per second you really get against your project's speed, the 5 slowest effects (tap one to jump to it in the graph), and one plain sentence about what holds it back. Turn on **Include graphics card time** to count the graphics card's work too (playback gets a little slower while it is on).
- **Node times are coloured.** The ms on each node is now amber when it costs 2 ms or more, and red on the slowest node.

### Changed
- **Body Pose and Face Capture no longer slow down live playback.** Their AI now runs in the background, away from the picture. While playing, the picture never waits for it: they use the newest result and the smoothing keeps the motion fluid (the tracking trails the camera by a few frames). When both get the same camera, the picture is copied off the graphics card only once. Exports still wait for each frame's own result, so files are exact.
- **Image to 3D is about a quarter cheaper per frame**, with the same look.

### Fixed
- **Node times were wrong for some nodes.** Render Scale, Repeat and other nodes that ask for their input themselves showed the time of everything before them, so the "slowest node" hint pointed at the wrong node. Each node now shows only its own time.

## [0.74.6] - 2026-12-05

### Fixed
- **The stream always shows your Output, whatever node you select.** Selecting another node to preview it no longer turns the stream black. The virtual camera and the Output window also always show your Output now, not the node you are looking at.
- **Wiring the Web Page node's Sound no longer silences everything.** As soon as the page's sound arrived, a mistake in the Web Page (and Screen Capture) sound made the whole mix go quiet. Their sound now plays, and if one sound node ever fails again, only that node goes quiet: everything else keeps playing.

## [0.74.5] - 2026-12-05

### Added
- **Web Page node: stream alert overlays inside RSMPS (desktop app).** Add **Web Page**, paste your overlay link (for example the animated stream alerts page from your tipping site) into URL, and it shows as a live picture. A page with a see-through background stays see-through, so wire **Image** into a Merge over your Webcam. Wire **Sound** to an Audio Output and the alert sounds go on the stream; the page makes no sound on the computer outside RSMPS. Settings: Size (Match project, 1280 x 720, 1920 x 1080, or Custom), Frame rate, **Reload page**, Freeze, and under Advanced Custom CSS, Zoom, Transparent and Sound level. A new template, **Stream alerts over your camera**, sets it all up. In the browser version the node says plainly that web pages need the desktop app. To test an alert, use the "send test alert" button on the site that made the overlay.
- **URL / Stream tells you when an address is a web page.** An overlay or alert link no longer gives a confusing CORS message: it says "This address is a web page, not a picture or video. Use the Web Page node (desktop app) for overlays and alerts." and, in the node's **Do more** page, a button **Use a Web Page node instead** turns the node into a Web Page with the same address, keeping what its Image is wired to.

### Changed
- **Microphones work without hearing yourself.** The Microphone's sound always goes through your effects to the Audio Output, the stream and recordings. **Hear it** only decides whether it also plays on your speakers. The Go live microphone picker is gone: wire a Microphone to the Audio Output instead.

## [0.74.4] - 2026-12-05

### Added
- **Render quality: Proxy or High quality.** The Export dialog has a new **Render quality** choice. **High quality** renders with the best settings of heavy nodes (Liquid 3D, Smoke & Fire 3D, cloth, Lens Blur...) for that render only and lists what it raises; your project is not changed. **Proxy (fast check)** renders at half size inside and still writes the full size. The command line has `--render-quality proxy|high`.
- **How you'll use this project.** In Project settings pick **Making a file**, **Live (stream, show, VJ)** or **Both**. In a Live project, nodes that will not keep up live show a warning on the node and in the inspector, and Go live lists them.
- **Keep going.** A switch next to Loop in the bar at the bottom: time keeps running and never starts over, so a Repeat with Keep running really keeps running, while other Repeats loop on their own.
- **Oscilloscope: tilt the 3D waterfall.** In 3D waterfall style, Tilt changes how high you look down on it and Turn looks at it from the side. Both start at 0, the old look.
- **Use RSMPS in other apps (desktop app).** Press **Camera & mic** next to Go live: your Output becomes a camera called **RSMPS Camera** and a microphone that Zoom, Discord, OBS and browsers can pick. Both start switched off and nothing is installed until you ask. Windows sets the camera up with one permission prompt; Linux needs a free virtual camera add-on (the steps are shown); Mac has no camera yet. For the microphone, Windows and Mac need a free virtual audio cable (VB-CABLE or BlackHole); Linux needs nothing. Go live and the camera can run at the same time.
- **Settings.** A gear at the top (More > Settings on a phone, or Ctrl+,) opens the app's settings, kept apart from each project's own Project settings: start screen, theme (Dark, Black, Dim), accent colour, text size, wire style, default microphone, sound output and camera, the Output window, the size, frame rate and length new projects start with, preview quality and memory limits, the graphics card, Go live defaults, the phone link options, and in the desktop app one switch that lets AI assistants on this computer use RSMPS.

### Changed
- **Crowd Cameras: you set up your own relay, once, free.** There is no shared relay any more. The first time you add a Crowd Cameras node its picture says "Set up your relay first (one time, free): select this node", and the inspector shows two steps: press **Deploy to Cloudflare** (a free Cloudflare account; wait about a minute), then paste the address it shows (ends in .workers.dev) and press **Connect**. The app checks it, remembers it for every Crowd Cameras node you add later (it is written into the node's visible **Relay address**), and makes the room. **Change relay** redoes it. Projects you share never carry your relay or room. The relay's folder (`crowd-relay/`) is now fully self-contained so the button can deploy it. `npm run dev` still has a built-in relay that needs no setup.

### Fixed
- **Repeat with Keep running** no longer freezes nodes that build on earlier frames (the Oscilloscope's 3D waterfall showed one line repeated). Repeat also no longer draws what is wired into it a second time per frame.
- **Go live stutter.** The stream no longer draws the Output twice: when the viewer shows the Output, the stream reuses its picture, and while you preview another node the stream gets its frame first, at the stream's own size.
- **Screen Capture: choosing a screen or window works.** The app refused the capture after you picked one ("nothing was chosen").

## [0.74.3] - 2026-12-05

### Added
- **Repeat node: each thing its own loop.** Wire anything that moves into Repeat and set its Loop length and Speed: it repeats on its own, whatever the length of the project, and changing the speed no longer changes the loop length. Use one Repeat for each thing, so different things loop at different lengths. Tick Keep running for things that should never start over. Select a node and press Give it its own loop to add one in a single step. Music tip: set the project Length to the length of the song (or go live, where time keeps running) and put the looping pictures through Repeat, so the music plays all the way through while the pictures loop. Projects without a Repeat behave exactly as before.
- **Faders on the viewer.** Right-click (or long-press) any number setting and choose Show as a fader on the viewer: a slider for it appears along the bottom of the viewer, so you can move it while streaming without opening the inspector. The fader is saved with the project; the x removes it. The Morph / Transition node has a Fader on the viewer button, and the Switch node has Fade between sources with a fader, which adds a Crossfade between its first two pictures in one step.

## [0.74.2] - 2026-12-05

### Fixed
- **Desktop app: microphone and camera were refused.** The app's own permission check misread its address, so a microphone or camera request was turned down before Windows or macOS was asked. The Microphone node now asks for the microphone and lists your microphones.

## [0.74.1] - 2026-12-05

### Added
- **3D Animal node (a 3D cat or dog that copies a real one).** Add it and a ginger cat walks on the spot straight away. On an **Animal Pose** press **Make a 3D animal** (or wire the new brown **Animal pose** output into the 3D Animal) and the 3D animal copies the real cat or dog like a puppet seen from the side: which way it looks, how its body leans, every leg and its head. Pick **Cat** or **Dog**, change its **Color**, choose **Which animal** when several are found. It has a **3D Model** output for the 3D Scene. New template **Cat copies a cat**. The built-in animal is made inside the app. See [docs/MOCAP.md](docs/MOCAP.md).
- **Wire colours.** The Body pose wire is now bone white instead of yellow, so it no longer looks like a picture wire. The new Animal pose wire is fur brown.
- **Screen Capture node.** Brings your screen or one app window in as a live picture. **URL / Stream** also plays live .m3u8 streams.

### Changed
- **Go live sends the Output.** The stream always shows your Output, never the node you are looking at. The viewer is your private preview while you are live: click any node to look at it, and nothing goes on air. A small red **ON AIR** badge in the viewer tells you whether you are looking at the picture that is on air. (If the viewer is not showing the Output, the app draws the Output a second time in the background for the stream, so a heavy project works a bit harder.)

## [0.74.0] - 2026-12-05

### Added
- **Go live to several places at once.** In Go live, press **+ Add another place** to stream to Twitch, YouTube, TikTok and any other RTMP address at the same time (up to 4). TikTok gets a vertical picture cut from the middle; each place shows whether it is live, and one failing does not stop the others. TikTok gives its Server URL and Stream key in LIVE Producer to accounts that can stream that way.
- **Live mode for streaming.** On by default in Go live: time keeps running instead of looping, so animations carry on.
- **Microphone in the stream.** Pick a microphone in Go live: your voice goes into the stream only, so there is no echo.
- **Games saved to a file open as games again.** A game saved with File > Save (or shared as a file or link) now opens with its Play button when you open it, so a game from a friend or a tutorial can be played. Ordinary projects are unchanged and old files open as before.
- **Animal Pose node (cats, dogs and other four-legged animals).** Wire a video, camera or photo in and it finds each animal and draws its skeleton: eyes, nose, neck, tail root and every leg down to the paws. The **Animals** output works with all the region nodes (Region Overlay, Trails, Crop, Track...). **Animals** picks cats only, dogs only or all four-legged animals. The skeleton model is our own, trained on the AP-10K photo set (CC BY 4.0) on top of DINOv2 (Apache-2.0); the training script is in `scripts/animal-pose/`. Runs on your device; nothing is uploaded.
- **Cape and Cloth nodes.** **Cape** puts a cape on a 3D Character: press **Add a cape** on the character and the cape hangs from the shoulders, moves with the body and flutters in the wind, without going through the body, legs or arms (**Cape picture**, **Length**, **Width**, **Fabric**, **Wind**, **Gusts**, **Quality**). **Cloth** drops a square sheet that drapes over a ball (straight away, nothing to wire), over any 3D Models you wire into **Drape over**, or hangs as a curtain or tent (**Hold by**). Both work with **Put in a 3D Scene**. New templates: **Flag in the wind** and **Caped hero**. A 3D Character's 3D Model now also carries its body shape for nodes like these. See [docs/CLOTH.md](docs/CLOTH.md).
- **Flag node (cloth).** A flag on a pole that waves in the wind the moment you add it, as real cloth that moves the same way every time you play or export. Wire any picture or video into **Flag picture** to print it on the flag (it takes the picture's shape); **Wind**, **Wind direction**, **Gusts**, **Fabric**, **Width**, **Pole** and **Quality** (Phone / Normal / High) shape it, and **Put in a 3D Scene** stands it next to other models with its picture. The 3D Model wire can now carry a picture on a part. See [docs/CLOTH.md](docs/CLOTH.md).
- **3D shape tools: one job per node.** New nodes that each take a **Solid** and give one back with ONE change: **Transform 3D** (move, turn, scale, spin as one piece), **Twist 3D**, **Bend 3D**, **Mirror 3D**, **Repeat 3D**, **Round 3D**, **Hollow 3D** and **Bumpy 3D**. They work on the main graph and inside an SDF Scene, and each draws its result right where you add it. Chain: 3D Object (Solid) to 3D Boolean to Transform 3D, so a cut result moves, turns or spins as one. On a 3D Boolean press **Move / spin the result as one** to add the Transform 3D for you. The old **SDF Modify** node leaves the Add menu (old projects still load it).
- **3D models travel as real 3D.** A new **3D Model** wire carries the real mesh (not a flat picture and not a rounded Solid). **3D Object**, **3D Character** and **3D Modeler** have a 3D Model output. **3D Array** takes it and makes real 3D copies (even of a moving character); the Picture input still works for cheap flat cards. The new **3D Scene** node draws several 3D Models together so they hide behind each other correctly; **Put in a 3D Scene** wires it for you. See [docs/MODELS_3D.md](docs/MODELS_3D.md).
- **Face Capture: Face drawing output.** Just the face lines on a transparent background, with **Line color**, **Line width** and **Soft lines** settings. The tracking smoothing is now called **Steady tracking**.
- **3D Character has a Solid output.** Next to its picture, the 3D Character now gives a **Solid**: a rounded stand-in of the body that follows the pose (from Body Pose, Face Capture or the file's own animation). Wire it into **3D Boolean** or the other solid nodes to cut, join or reshape the character in 3D. Use the picture output when a flat picture is enough; it is cheaper.
- **Person Mask node (Mask).** A fast, live cut-out of the people in a video or your camera, the kind video calls use, for desktop and phone. Wire a camera or video into **Video or camera** and the person is cut out at once (the viewer shows them on a see-through background). Wire **Person** into Mix, Layer or any mask input; **Edge snap** and **Edge softness** tidy the edge, **Invert** gives everything except the person. It is small (250 KB), runs on your own device and nothing is uploaded. Best with people fairly close to the camera; for any other object or a finer cut use AI Mask.
- **Face motion capture (VTuber style).** The new **Face Capture** node finds a face in a webcam or video and reads its expressions (blinks, mouth, smile, brows, where the eyes look) and how the head is turned. Press **Move a 3D character's face with this** and the **3D Character** copies it: the built-in mannequin now has eyes and a mouth, and avatar files with face shapes (most .vrm avatars, and files with the 52 standard face shape names) move their whole face. Works together with Body Pose. New template **Face capture avatar**. Runs on your device; nothing is uploaded.
- **3D Modeler node.** Build your own 3D shape on the picture. Add it, select it, and you see its edges and points. Tap a face to pick it (tap again to unpick; Points, Edges and Faces change what a tap picks), then drag the yellow arrow to pull it out, or press **Extrude**, **Inset** or **Cut into 4**. **Move** drags what you picked anywhere on the picture (X, Y, Z lock the direction), **Delete** removes it, **Start over** begins again from a cube, plane, cylinder or sphere. **Move whole object** (or Tab) switches to the usual move, turn and size handles. On a computer: G, R, S, E, I, A, 1 2 3, Delete, with typed numbers, Enter to keep and Esc to cancel. **Smooth** rounds the shape off without losing your edits. The inspector counts the faces and saves the shape as **.glb** or **.obj**.
- **Camera motion capture and 3D characters with bones.** Add a **3D Character** and a grey mannequin shows up right away; choose your own rigged .glb or .vrm file to use your character instead (its own animation plays when nothing is wired). Wire a webcam or a video into the new **Body Pose** node and it finds the person's body (you see a skeleton drawn over them); press **Move a 3D character with this** and the character copies the movement. **Mirror (like a selfie)** is on by default. New template **Camera motion capture**. Everything runs on your own device; nothing is uploaded. See [docs/MOCAP.md](docs/MOCAP.md) and [docs/CHARACTERS.md](docs/CHARACTERS.md).
- **Outlines to Sound node.** Turns the outlines of any picture (a 3D Object, a Shape, Text, a video) into a sound: the left sound is across and the right sound is up and down, so an oscilloscope set to XY draws the picture, and a moving picture moves on the scope. Select a 3D Object, Shape or Text and press **Draw on oscilloscope** to add and wire everything (Outlines to Sound, an Oscilloscope and an Audio Out) in one step, then press Play. **Draw speed** is how many times a second the drawing is drawn (lower: more detail but more flicker; it is also the pitch you hear). Exports (video with sound, or sound only) use the picture of every frame. New template **Draw a spinning cube on an oscilloscope**.
- **Interlace node.** Makes video look like old interlaced TV footage: every other band of lines shows a slightly earlier moment, so anything that moves gets comb-like tearing on its edges. Wire a video or anything that moves into **Image**. **Line thickness** makes the lines bigger (easier to see on a phone), **Time between lines** makes the tearing wider, **Darken old lines** adds a scanline look. Under More, **Line order** and **Swap every frame** change which lines are newest.
- **Pictures can go into colors.** Drag a picture (or a mask) onto almost any color setting and the picture paints it pixel by pixel: a gradient, a texture or a video can fill a shape, color text, lines, outlines, glows, backgrounds and borders. The setting then says "painted by ...". On 3D objects (3D Object, SDF 3D, Image to 3D walls and back, Material) the picture wraps the object like a Material Color map. Key Color, Despill and Color Range take a picture as a clean plate: each pixel is compared with the picture at the same spot. A few settings that are one color by nature (Color to find, White Balance, Color Wheels, the room light, 3D Array card colors, wireframe colors, some Subtitles colors, Custom Shader) take the picture's average color and say "average color of ...".
- **Colors can go into picture inputs.** Drag a Color onto any picture input and it fills the whole frame with that color, like a flat background.
- **Cut shapes with shapes.** Select a **Shape** or a **3D Object** and press **Cut with another shape**: a second shape (a circle, or a sphere in 3D) is added and wired into a boolean node in one undo step, already taking a bite out of the first. Move the second shape to change the cut. Two new nodes do the work and can also be wired by hand: **Combine Shapes** (2D: any two pictures by their transparency, also text or cutouts) and **3D Boolean** (wire the new **Solid** output of two 3D Objects into it; its own result can feed another 3D Boolean). Both offer **Cut out**, **Join** and **Keep overlap** (2D also **Keep non-overlap**); 3D Boolean also has **Round the seam**. Imported models can't be cut yet, and the cut ignores deform and edge bevel.
- **Crowd Cameras node (audience phones).** At a concert, show the audience a big QR code on the screen: they scan it with their phone camera, press Start, and their camera comes into the app live. Add the node, wire **Image** to the screen and the big QR code is already there. Select the node to see every phone that joined as a small live picture: **Let in** the ones you want (nothing reaches the screen before you do), **Show now** to put one on screen, **Remove** to send someone away, **Let everyone in** when several wait. **Show** switches between the QR code, One phone, a Grid of phones and Switch automatically (every few seconds). Advanced: let everyone in without asking, most phones in the grid, relay address. Needs a relay (built into the dev server; a hosted one is described in crowd-relay/README.md). See [docs/LIVE_INPUT.md](docs/LIVE_INPUT.md).
- **RSMPS for Android.** The web app can now be installed from the browser (Add to Home screen / Install app) and opens offline after the first visit. It also has an Android app (a thin wrapper around the web app, built automatically with each release as an APK for GitHub and itch.io and a bundle for Google Play). In the Google Play build the Support links are hidden, as Google requires; everything else is the same. A privacy policy is published at `privacy.html`. See [docs/ANDROID.md](docs/ANDROID.md).
- **Color Cycle node.** Repaints a picture in bands of repeating colors, like After Effects Colorama, and the colors flow by themselves. Pick **Colors** (Wrapped neon, Rainbow, Fire, Ocean, Acid, Black & white bands or My colors), choose what they follow (brightness, hue...), and set **Bands**, **Shift** and **Moves per loop**. **Hard bands** gives flat poster stripes, off gives a smooth blend. Mix lets the original show through. New templates **Wrapped color cycle** (your clip) and **Wrapped neon background** (no clip needed).
- **Glow node.** Puts a soft glow around shapes, text and lines, in the picture's own colours or one colour you pick (a neon look). Unlike Bloom it does not need bright spots: text and cutouts get a halo around the outside, a normal photo or video gets glowing outlines. **Glow from** can also be set to Around the shape, Along edges or Whole picture; Size and Strength set how wide and bright it is.
- **Motion Blur node.** Real camera-style motion blur: whatever moves is blurred along the way it moves, and things that stand still stay sharp (Motion Smear is a datamosh effect, Frame Blend mixes whole frames). Wire anything moving in and it works. For animation made in RSMPS it renders the moments in between frames; for video footage it measures the motion. **Shutter angle** sets how much: 180° is the classic film look, 360° blurs across a whole frame. Raise **Quality** if very fast movement shows stripes.
- **Track Camera node (desktop app).** Works out where the camera was in your footage, so a 3D object can stay put on the floor of the shot. Wire a clip in and press **Track** (needs the COLMAP add-on; Brush is not needed). The picture comes out as the footage, with the 3D points it locked onto drawn as dots (switch **Show track points**), and a **Camera** output follows the camera at the current time. The floor is found automatically; **Floor height**, **Turn** and **Scale** under Adjust fix it if it looks off. **Every 2nd frame** is faster for long clips. **Put a 3D object in this shot** adds a cube standing on the floor, wired to the camera and laid over the footage, in one undo step. **Save for Blender (.glb)** (button and right-click) writes the camera path and the points for Blender. See [docs/CAMERA_TRACK.md](docs/CAMERA_TRACK.md).

### Changed
- **One Color node.** Color now lives in Generate, works as a color setting and as a flat picture, and replaces Solid Color in the Add menu. Older projects with Solid Color open and look exactly the same. The built-in templates use Color for their backgrounds.
- **Official add-ons on the web or a phone** now name what needs the desktop app: ProRes and HAP video export, 3D model training, camera tracking and live streaming.
- **The 3D Scan node makes its own 3D model.** Select a 3D Scan that has photos and press **Make 3D** (desktop app; COLMAP and Brush from Plugins > Official add-ons). It takes minutes, uses the camera positions the phone saved, and afterwards the node shows the 3D scene instead of the photo slideshow. Wire a Camera into it to look through your own camera; Depth and Solved camera outputs appear when you ask for them. A room scan starts inside the room, and Refine cameras is Automatic: on for rooms, off for objects. On a phone or the web, Make 3D says to send the scan to the computer (Scan with a linked phone, or Save scan for a computer and Load scan file). The summary line says what is next: "room · 3 of 3 spots · press Make 3D", "42 photos · 3D ready".
- **Splat from Video no longer has a scan picker.** Its inspector now says "3D Scans now make their own 3D: select the 3D Scan node and press Make 3D." (projects that already chose a scan keep working), and warns when its Clip is wired from a 3D Scan, because that is only a slideshow and the phone's camera positions are lost.
- **Room scans match every pair of photos** (up to 300) so turning all the way round closes the loop; object scans are unchanged.

### Fixed
- **Streams had no sound** when audio was not turned on before pressing Go live. Go live now turns sound on by itself, and sound that starts later still joins the stream.
- **Smoother video playback.** Playing a video no longer stutters at a few pictures a second while the timecode runs on: the video reader decoded the next frame before the one on screen and then had to jump back and decode again, nearly every frame. Videos the browser plays itself (some phone formats) no longer jump back and forth while playing, and a frame is no longer shown one frame late.

## [0.73.0] - 2026-12-02

### Added
- **RSMPS updates itself on Windows and Linux.** The installed Windows app and the Linux AppImage now download a new version in the background and install it the next time you close RSMPS. When it is ready you get a note, "RSMPS X.Y.Z is ready. It installs when you close RSMPS.", with **Restart now** if you would rather do it straight away and **What's new**. File > Check for updates says "Downloading RSMPS X.Y.Z…" and then shows the same note, or "You have the latest version". The once-a-day check, "Skip this version" and the "Check for new versions on start" switch work as before.
- **On a Mac, in the portable Windows zip and in other Linux packages** RSMPS cannot replace itself, so you still get the "RSMPS X.Y.Z is available" notice with **Get it**.
- **Installers are now published on the GitHub Release** of every version (Windows, Mac and Linux, with checksums). They are built automatically when a new version is released.
- **A thank-you box after each install or update** (desktop app only): "Thanks for using RSMPS X.Y.Z. RSMPS is free. One-time or monthly support keeps it going." The box "Open the support page (fund.scorpy.rip)" is ticked; **Continue** opens the page in your browser, or just carries on if you unticked it. Closing the box with Esc or the X opens nothing. It appears once per version. **File > Support RSMPS…** (and the same row in the phone menu) opens the page any time.
- **Shape Dither node.** Turns a picture into a grid of shapes whose shape and size follow brightness, coloured by the picture. Wire a picture in and it looks right straight away: dark parts empty, mid tones dots, bright parts hearts. The **Tones** editor sets a shape per brightness range (circle, square, rounded square, octagon, diamond, triangle, star, 4-point star, plus, heart or empty) with its own size and width; **Add band**, **Even out** and **Reverse** rearrange them. Also Cell size, Shape size, Tone scaling, Square or Offset rows, Rotation, Random rotation, Soft edges, Swap dark and light, picture or single colour, and a background colour.
- **Your own shapes in Shape Dither.** Wire any picture, such as a Shape node, a drawing or a logo, into Shape A to D and pick it for a tone; only its drawn part is used. **Use a Shape node** on a tone adds a Shape node and wires it in for you.
- **Brush Strokes node.** Repaints a picture as visible brush strokes that follow the forms and stop at edges. Brush size, Sharpness, Passes (finer brushes over detail) and Edge sensitivity; More controls adds stroke length and width, brush growth, bristle texture and seed.
- **Shape Dither** and **Painted** templates.
- **Ask an AI assistant to build a look for you.** A new `rsmps mcp` command runs an MCP server, so Claude desktop or Claude Code can find the right effects, wire them up and hand back a link. Opening the link shows the usual "Open shared graph?" question and then the finished graph in a new tab, with the nodes named and laid out left to right, and the empty Media In saying where to drop your clip. Example: "make my clip look like a worn VHS tape with glow on the bright parts". The assistant can also start from the ready-made looks, change a link you already have, and check a graph. Every problem in a request (unknown effect, setting out of range, wrong wire, missing Output) is reported at once in plain words, and only real, visible wires are made. `rsmps mcp --http <port>` serves the same tools over HTTP so it can be hosted online. Setup steps are in [docs/MCP.md](docs/MCP.md).

## [0.72.2] - 2026-12-01

### Fixed
- **Add menu: the Regions one-step setups no longer take over every search.** The block of four setup buttons appeared above the results for any search containing words like "pixel", "blur" or "box", and whenever nothing was typed. The setups now show in full only under the Detect & Track tab, which carries a small "1-step setups" tag; while searching, a setup appears only when the typed words match it, as an ordinary row after the first few node results.

## [0.72.1] - 2026-12-01

### Fixed
- **Threshold: a see-through colour is now really see-through.** Lowering the alpha of Dark color or Light color was ignored, so the result was always solid black and white.
- **Effects On Regions: see-through parts of an effect show the original picture.** An effect wired into Effect A to D is now laid over the picture inside its regions instead of replacing it, so transparent parts no longer turn dark. The built-in Solid color does the same with a see-through colour. Fully solid effects look as before; "Hide, see through" still cuts a hole.

## [0.72.0] - 2026-12-01

### Changed
- **Wires go around nodes.** A wire that would pass behind a node it is not connected to now bends around it with a small gap, and a wire going backwards loops around its own two nodes, so it is clear what is wired to what. Wires that cross nothing keep their old shape. Wires sharing a path are spaced slightly apart, a wire keeps its side while a node is dragged across it, and tapping a wire, cutting wires and dropping a node onto a wire follow the new path. Where no clear route exists (for example a node sitting on top of a wire's own end), the wire is drawn above the nodes with an outline.

## [0.71.0] - 2026-12-01

### Added
- **One pixel size for all pixel effects.** Pixelate and Mosaic have a **Pixel size** output: the true size of one art pixel in their picture, whatever size mode is chosen. Every pixel effect has a size setting that means the same thing on the same grid from the top-left corner: Pixelate, Mosaic, Dither, Quantize, Halftone, Dot Screen, ASCII Art, Glitch, Datamosh, Motion Smear, Pattern, Oscilloscope, Pixel Reveal and others.
- **"Same pixel size as…"** under each of those settings lists the Pixelate and Mosaic nodes and makes the real wire for you; "Own value" removes it and keeps the number. Right-click several selected effects and choose **Use one pixel size** to wire them all to the selected Pixelate or Mosaic, or to a new Number node named "Pixel size" when none is selected.
- **On the pixel grid** switch on Mosaic, Halftone and ASCII Art (off by default, switched on by the dropdown) lines their cells up exactly with the art pixels; ASCII Art gains "Pixels per letter" and Glitch "Pixels per block".

### Changed
- Existing projects render as before: the new switches are off until you use them.

## [0.70.0] - 2026-12-01

### Added
- **Pixel Reveal node.** Brings a picture in, or dissolves it out, in blocky steps on a see-through background so it can be stacked over anything. **Play**: In, Out, In then out, Out then in, or By hand with an Amount to animate. **Direction**: any side or corner, from or to the center, or Random for a scattered pixel dissolve. The moving edge can be dither checks, a dithered picture (half dissolve), a fade or hard blocks, with clusters of dots around the border. Everything sits on one **Pixel size** grid from the top-left corner, so a picture pixelated at the same size lines up. Background transparent or a colour.
- **Pixel Reveal template** (Video art): plays as soon as it opens.

## [0.69.0] - 2026-12-01

### Added
- **3D Scan: your photos hover where you took them.** Each photo appears in the AR view as a small see-through card at the place the phone was, turned the way it looked, with a thin spike showing the direction. Cards right in front of the phone fade out. A **Show photos** button turns them off. Object and Room scans.
- **3D Scan, Room: floor, walls and ceiling are found and tinted.** The scan looks for the room's flat surfaces (from the phone's own surface finding when it offers it, otherwise from its depth picture) and outlines them. Parts no photo has seen are tinted red, parts seen from one spot faintly amber, and parts seen from two spots are clear with a green edge. A line "Walls 88% · Floor 75% · Ceiling 72% seen" joins the readout, the advice names what is missing ("The wall on your left is still red: point the phone at it"), and Auto shoot also fires when the view is mostly unphotographed. When no surfaces can be found the ring guide works as before. The found surfaces are saved with the scan.

## [0.68.0] - 2026-12-01

### Added
- **Turn around point (pivot) for 3D objects and splats.** 3D Object, 3D models, Gaussian Splat, Splat from Video and Picture to Splats can turn and scale about any point instead of their middle: a door about its hinge, a room about where you stand. A **Pivot** button on the viewer handles lets you drag the point (the object stays put; a dashed line shows its middle), and the inspector has "Turn around point" with Move pivot in viewer, Center, Bottom and Reset pivot. Changing the pivot never moves the object. Pivot X/Y/Z can be wired as one bundle. Not on SDF nodes yet.
- **Splats are handled as 3D objects.** Picture to Splats gains Move, Rotate, Spin, Scale and the viewer handles. Splat from Video now appears in the Camera section, the cameras' object lists and Show in AR. Gaussian Splat and Splat from Video get a collider for Physics (Falls / Stays put), Gaussian Splat shows its file name in its title, and all three have a How to use guide.
- **3D Scan: scan a room.** The 3D Scan inspector offers **Scan an object** or **Scan a room**. In a room scan you stand inside and turn: a ring fills in green as each direction is photographed, with rows for ceiling and floor, then it asks for a step to a second and third spot. The readout says "Room 40% covered · 1 of 3 spots". Photos are taken automatically. A room result opens from inside the room. Room scans use the phone's own AR view; scanning over a linked phone stays object-only for now.

### Fixed
- The Infinite Zoom "How to use" text was too long for its box.

## [0.67.0] - 2026-12-01

### Added
- **Save splat file.** Gaussian Splat, Splat from Video and Picture to Splats have a "Save splat file" section in the inspector (and a right-click item). File type .ply (the standard most splat apps read) or the compact .splat. With "Apply my changes" on, the file matches what the node shows: placement, crop, size, colour and the faint splats it hides; off, it is the data as loaded. Spin, Max splats and the splat shape are not saved. View-dependent colour is kept only when nothing is turned or recoloured. Large files are built in steps with progress and Cancel.

## [0.66.0] - 2026-12-01

### Added
- **Phone Link node.** One node, one QR code and one connection bring in everything from a phone at once: the camera picture (Image), a ready 3D camera driven by the phone's movement (Camera, with "Look around" or "Swing round" style), and, under Advanced outputs, every movement value and the phone's sound. The code appears as soon as the node is selected; the node's line says what is arriving ("Picture + movement", "Movement only: camera not allowed on the phone", and so on). On the phone, one Start button asks for the camera and for motion together, with a choice of front or back camera; if one is refused the other still works.

### Changed
- **Phone Camera, Phone Motion and Phone 3D Camera Rig are replaced by Phone Link.** They keep working in existing projects but no longer appear in the add menu.

## [0.65.0] - 2026-12-01

### Added
- **ASCII Art: Motion.** A Motion setting animates the characters: **Rain** (falling streams with a bright head and a fading tail, the picture showing through by the "Picture shows" amount), **Scroll** (the grid slides in any direction), **Type on** (characters appear in reading order behind a cursor), **Shuffle** (characters flip at random and settle on the picture) and **Wave** (brightness ripples). Each has a Speed, and with Loop on the speed is rounded so the loop closes. Still, the default, renders as before.
- **Matrix Rain template** (Video art): moves as soon as it opens; replace the placeholder with your clip.

### Changed
- The ASCII Art node shows Motion and Speed on its face.

## [0.64.0] - 2026-12-01

### Added
- **Dot Screen node.** Turns a picture into a glowing dot-matrix screen: a square grid of round dots in two or three tones (screen colour, mid dots, bright dots) with a glow. Settings: Dot spacing, Tones, Contrast, Glow and the three colours.
- **Screen Frame node.** Draws a thin technical frame over a picture, or alone on a transparent picture: corner brackets, a dotted or solid border, tick marks, crosshairs and two small labels (top right, bottom left) in the built-in blocky font.
- **Templates "Dot Screen" and "Glow Blobs"** (Video art): drop a clip in to get the dot-matrix look or the soft glowing-blob look with scan lines, each inside a labelled frame.

## [0.63.0] - 2026-11-27

### Added
- **Infinite Zoom: Delay per level.** Each nested copy can show the picture a few frames older than the copy in front of it, so a moving picture leaves its history stacked behind it. With an Oscilloscope as the input this gives the "waterfall" of scope lines. Works with live sound and cameras. At most 64 frames back in total; the summary says when the delay was cut to fit.
- **Scope Waterfall template** (Audio-reactive): Oscilloscope into Infinite Zoom, ready to play; replace the tone with your own sound.

### Changed
- **Infinite Zoom: Copy scale can reach 1.** At 1 the copies keep their size and are only shifted towards "Next center", which gives a flat stack; the spiral twist fades out close to 1.

## [0.62.1] - 2026-11-27

### Changed
- **World AR: steadying no longer acts while the phone is held still.** The movement prediction added in 0.61.0 roughly doubled the small wobble of raised or off-centre objects when standing still. A new **Steadying** setting on the World AR Camera has Automatic (the default: no prediction while the phone only trembles or moves slowly, prediction when you walk), "Off, as before" and "Predict movement". In a simulated hand-held test Automatic matches Off when still and halves the error when walking.
- The phone is asked to estimate the room's light only when "Match room light" is on, and the estimate is read about ten times a second instead of every frame.

### Added
- **Copy AR report.** After an AR session the World AR Camera's inspector has a button that copies the session's numbers as text: frames per second, object pictures per second, render time and how far behind the object picture was (average and worst), plus which options were on. The AR readout also shows the steadying mode.

## [0.62.0] - 2026-11-27

### Added
- **World AR: move one object on its own.** A "Move: Everything / One object" switch appears in the AR view when there is a choice (several objects on the camera, a Physics node, or an SDF Scene with several shapes). In One object mode, tap an object in the picture to select it: the view names it ("Moving: 3D Object Cube") and marks it with a ring. Drag moves only that object along the surface, the Height strip or a two-finger vertical drag raises it, two fingers turn or resize it; each gesture is one undo step and the change stays after leaving AR. For an object under physics the gestures set where it starts: it is held while you move it and drops from there when you let go. An object moved by a wire says so and is left alone. The mode is switched off while recording, so saved videos match what was seen. Everything mode works as before. Tested with a simulated AR session and simulated touches only.

## [0.61.0] - 2026-11-27

### Fixed
- **World AR: objects slide less while you move.** The object's picture is always drawn a little late, and the correction for that treated everything in it as being at the distance of the placed spot, so anything raised, falling or away from the spot slid across the room as the phone moved. The picture is now rendered for where the phone is about to be, judged from its recent movement and how late pictures are arriving, which removes most of the slide at any distance. In a simulated walk with pictures a tenth of a second late, the error fell from up to 14 pixels to under 4. Saved videos were never affected and are unchanged.
- **World AR view layout on phones.** The readout and the Experimental badge no longer sit on top of the Zoom and Height strips, and the buttons no longer run under them.

### Added
- The AR readout shows "object picture is N ms behind", so the delay on a real phone can be reported.

## [0.60.0] - 2026-11-27

### Fixed
- **World AR: physics no longer jumps back every few seconds.** In the AR view the simulation followed the project's loop, so every time the loop wrapped (every 4 seconds by default) the objects snapped back to their start and fell again, and they had already started falling before being placed. Physics in the AR view now runs on its own clock that starts when you place the object and never wraps; it starts again when you place again, raise or resize the object, or press the new **Restart physics** button. The clock is recorded, so Save as video shows the same fall.
- **World AR: raising the object no longer raises the physics floor.** A Physics node made before the automatic floor kept a fixed floor that moved up with the Height strip. With an AR camera connected it now uses the real surface, so a raised object drops onto the real floor; a custom height you set yourself is kept, and the Physics panel offers **Use the real floor** in one tap.

### Changed
- In the AR view, Reset is now called **Place again** (placing on a table makes the table the physics floor), and a note says "Raised: the objects drop from here." while the object is raised.

## [0.59.0] - 2026-11-27

### Added
- **Cameras pick their objects, without dragging wires.** The World AR Camera's inspector has an "Objects in AR" list of the 3D objects in the graph: tick one and the real Camera wire is made, untick and it is removed, with All and None buttons. An object on another camera says so and asks before switching. The ordinary 3D Camera has the same list. A camera still only affects the objects wired to it, so several cameras with their own objects, field of view and light stay independent.
- **A Camera section on every 3D object.** A dropdown lists Built-in and every camera in the graph and creates or moves the wire. **Show in AR** adds a World AR Camera if there is none, wires this object to it, turns its Ground shadow on and views it; a second object joins with one tap. Several selected objects can be put in AR together from the right-click menu.
- **Light per camera.** The 3D Camera node has an optional "Light for objects" group (off by default) whose light applies to every object wired to that camera, the way the AR camera's room light does.

### Changed
- **The room light needs no wiring, and now says so.** The World AR Camera's five light outputs and Zoom are hidden unless wired or switched on under Advanced outputs. Its inspector says that the room's light reaches every object wired to the camera, and each row of the list has a Light tick. On an object lit by its camera, the light sliders are greyed with a note "Lit by the room (from this camera)" and a switch to take the light back.

## [0.58.0] - 2026-11-27

### Fixed
- **Physics in AR: objects stand on the real floor, at the placed spot.** Wiring the World AR Camera into the Physics node and Physics into a 3D Object left the object floating in front of the phone, because the camera only steered the Physics preview and never reached the object. A camera wired into Physics is now passed on to every object it drives (an object's own camera wire still wins), so the object uses the placed spot, the real up direction, the room light and the ground shadow.

### Changed
- **The physics floor is automatic.** Floor is now Automatic, Custom height or Off. Automatic uses the real surface from the AR camera, also after the object is raised, and the old made-up floor otherwise. Existing projects keep their floor.
- Choosing Falls or Stays put on an object that already has a camera also connects that camera to Physics. If the graph has an AR camera that Physics does not use, the Physics panel and the object's Physics section say so with a **Use the AR camera** button. The Physics node's camera socket is now called "AR camera" and is shown by default, and the node has a "How to use" guide.
Checked with simulated AR frames: a falling ball comes to rest with its bottom on the placed surface, at the tapped spot. Not yet tried on a real AR device.

## [0.57.0] - 2026-11-27

### Added
- **Regions, set up in one step.** Right-click (long-press on a phone) a picture node, or use the Regions button at the top of the Add menu: "Effect on moving things", "Effect on bright or colored things", "Boxes and labels on things" and "Blur everything except the things" each build and wire the whole chain after that node, in one undo step.
- **Built-in effects in Effects On Regions.** Each effect has a dropdown: Pixelate, Blur, Invert, Black and white, Tint, Brighten, Darken, Outline, Hide, Solid color, with one amount slider, so no extra effect branch is needed. A new node pixelates straight away; wiring your own picture into an effect still takes over. Effects B to D appear as you use them. Existing projects render the same.
- **"How to use" on nodes.** The inspector shows in one sentence what a node does, lists what is still missing, and offers a button to fix each gap (for example "Regions is empty: Add Detect Blobs"). On the node, an empty input that is needed is marked "needed", and the summary line says what is missing. All region nodes have this, as do Recorder, Stop Motion, Marker Camera, Stabilize, Fake 360, Sweep 360, SDF Combine and Media Timeline.
- A new template, "Boxes on moving things"; "Different effects on tracked regions" now uses the built-in effects.

### Changed
- Clearer socket names on the region nodes, such as "Picture", "Regions (boxes)" and "Regions to follow".

## [0.56.0] - 2026-11-27

### Changed
- **Physics is set up from the object, with no wiring.** Every 3D Object and SDF shape has a **Physics** section in its inspector: Off, Falls or Stays put. Choosing one creates the Physics node if there is none (inside the same SDF Scene when the object is in one), gives the object a matching shape for bumping and its current position as the start, and connects it, in one undo step. Bounciness, Grip, Weight and "Start here" are in the same section.
- **One wire per object.** A new Motion wire carries position and rotation together, and every node with Move and Rotate settings has one Motion input. The Physics node now shows one output per object, named after the object it drives ("→ SDF Shape Sphere"), plus a summary such as "2 objects · floor on". The number outputs and the extra inputs are hidden until wired or switched on under Advanced.
- **The Physics panel is rewritten in plain words**: what the node does, the list of objects, "Add an object…", then floor, gravity and walls. "Match AR floor" sets the floor to the real surface when a World AR Camera is present. Viewing the Physics node shows its bodies and floor as outlines without wiring anything.
- At the start of the animation, dragging a physics-driven object in the viewer sets where it starts; at other times the handles say it is driven by Physics.
Projects made with the first Physics node keep working; "Tidy wiring" converts their two wires per object into one. The "Falling shapes" template uses the new wiring.

## [0.55.0] - 2026-11-27

### Added
- **Ground shadow.** SDF Scene, SDF 3D and 3D Object have a new "Ground shadow" group: a toggle with Shadow strength, Shadow softness and Ground height. The object casts a soft shadow onto an invisible floor, which darkens whatever is behind it (the camera picture in AR, a clip, another layer). Off by default, so existing projects are unchanged. Half-transparent materials such as the hologram cast a lighter shadow.
- **World AR: the shadow lands on the real floor, and the light can match the room.** In the AR view the shadow's floor is the surface the object was placed on, also when the object is raised. Where the phone reports the room's light, "Match room light" on the World AR Camera (on by default) makes 3D objects with "Light from camera" follow its direction, and the light is recorded so saved videos match. The AR readout says "light: yes" or "light: no". Not yet tried on a real AR device.
- **Anti-aliasing for SDF Scene and SDF 3D.** A new setting: Off, Edges only (as before, the default), 2x, 4x, and 4x when paused or export. Existing SDF Scenes show the new settings without being rebuilt.

### Fixed
- **Shimmering material patterns on SDF shapes.** Hologram scan lines, wire lines and toon bands were drawn without smoothing and flickered or formed moire when fine on screen; they now fade smoothly, and material pictures are filtered when small.
- **Phone: the Presets dialog could not scroll.** The Presets, Plugins, Shortcuts, Blank sheets and Keymap dialogs were laid out taller than the screen with nothing to scroll, so most of their content and their buttons were out of reach.

## [0.54.0] - 2026-11-27

### Added
- **Physics.** A new **Physics** node simulates up to 16 rigid bodies (sphere, box, capsule, cylinder) that fall, collide, bounce and settle on a floor, with optional walls, gravity strength and direction, air drag and time scale. Each body can fall, be fixed in place, or be moved by wires so it shoves the others. The node outputs every body's position and rotation as vector wires; **Drive** in its inspector wires a body to a 3D node's Move XYZ and Rotate XYZ in one step, and Copy size matches the collider to an SDF Shape. Gravity XYZ can be wired (for example from Phone Motion), and Push now kicks the bodies when its input rises. A Physics node can sit inside an SDF Scene and drive its shapes directly; the new template "Falling shapes" shows this. The simulation gives exactly the same result every time, so scrubbing and export match what you saw, and it starts again at each loop. It uses the Rapier engine, loaded only when a Physics node is used. In AR, set Floor height to minus the World AR Camera's Lift so the physics floor is the real surface. There is no live, free-running mode yet. Not yet tried on a phone.

## [0.53.1] - 2026-11-27

### Fixed
- **Animations no longer wobble once cached.** While playing, the preview size adjusts itself during the first loop, and frames were saved at whatever size was in use at that moment. From the second loop on, saved frames of different sizes were replayed next to each other, so the picture jumped in size and sharpness from frame to frame. Playback now only replays saved frames of exactly the size currently in use, and a frame of that size replaces a sharper one. Saved frames are also stored at higher quality. The copied performance report has three new lines to tell remaining problems apart: saved frames shown at a different size, frame order errors, and the longest gap between new pictures.

## [0.53.0] - 2026-11-27

### Changed
- **One rule for joining wires, for pictures, sound and SDF shapes.** Dropping an output onto another node's **output** always makes a new combining node (Stack Layers, Mixer or SDF Combine), also when the target is already one, so merges can be merged again. Dropping an output onto the **node itself** adds it to that node: a new top layer on a Stack, a new input on a Mixer, a new shape on an SDF Combine, and likewise on other nodes that take several wires. While dragging, the output shows its join badge and the node shows "+ add layer", "+ add input" or "+ add shape". On touch: tap an output, then another output to join, or a node to add. This replaces dropping onto a Stack's output to add a layer.

### Fixed
- On touch, joining two outputs could press a button of the toolbar that appeared under the finger.

## [0.52.0] - 2026-11-27

### Added
- **Joining two SDF outputs makes an SDF Combine.** Inside an SDF Scene, dragging one SDF output onto another creates an SDF Combine between them, the way two pictures make a Stack. The shape you drop onto is input 1 (the base) and the one you pulled is input 2, so with Subtract the pulled shape is cut out. It starts as Union and is selected, with its Operation dropdown on the node. Dropping another SDF output onto a Combine's output adds it as one more input.
- **Node names say what they are.** SDF Shape and 3D Object show their shape ("SDF Shape Torus", "3D Object Torus"); a 3D Object or Model 3D showing an imported model shows the first 7 letters of the model's file name; SDF Combine shows its operation and SDF Modify its modifier. The name updates on the node, in the inspector, in the viewer and in the phone's List view. A node you renamed yourself keeps your name.

## [0.51.0] - 2026-11-27

### Added
- **Move each SDF shape separately in the viewer.** Inside an SDF Scene, select an SDF Shape or SDF Move node and the viewer's Move, Turn and Size handles act on that node only, following the finger even when the shape sits under a rotated or scaled SDF Move or in a rotated scene. A dashed outline shows which shape the handles belong to. Selecting the scene node itself still moves the whole scene.
- **Tap a shape to select it.** In the viewer, tap a shape in an SDF Scene's picture to select its node; tap the background to deselect. From outside, the first tap selects the scene and a second tap goes inside and selects the shape.
- While you are inside an SDF Scene the viewer keeps showing the scene's picture, whichever inner node is viewed. The inspector's Reset position / rotation section is there for SDF Shape and SDF Move too.
Under Mirror, Repeat, Twist or Bend the handles belong to the original, first copy. Tested in code and with simulated drags; not yet on a real graphics card in the browser or on a phone.

## [0.50.0] - 2026-11-27

### Added
- **Convert to SDF Scene.** An SDF 3D node can be turned into an SDF Scene with one separate shape node per slot, from the "SDF Scene" section of its inspector or its right-click menu ("Convert a copy" keeps the original). Shapes, positions, rotations, sizes, colours, the combine order with its smoothness, mirror, shell, twist, bend, the camera, lights, shadows, spin and material carry over and render the same picture; wires are re-attached, and one undo brings the SDF 3D node back. Features an SDF Scene does not have are listed after converting instead of being dropped silently: endless repeat becomes a fixed number of copies, morph becomes two separate shapes, noise displace has a different pattern, and kaleidoscope, texture, displace map, taper, melt, explode and low-fi snap are not carried over.

## [0.49.0] - 2026-11-27

### Changed
- **Smoother playback on phones.** While playing, the picture is no longer rendered finer than the viewer can show: a 1080 x 1920 clip in a phone-sized viewer now plays at half size instead of full size through every effect (paused frames and exports stay full size). The saved-frame cache now keeps the frames the playhead needs next instead of throwing out the oldest, so a clip longer than the cache no longer recomputes everything on every loop. The next video frame is decoded ahead while playing. Region Overlay draws in one pass when glow is off.

### Added
- **Performance readout.** Off by default; turn it on from the viewer's "..." menu or the More tab. While playing it shows frames per second against the project rate, time waiting for video frames, time in effects with the slowest nodes named, the size being rendered, how many frames are saved, frames skipped, and how the video is decoded. **Copy performance report** copies these as text for bug reports. The times are estimates measured on the processor side.

## [0.48.0] - 2026-11-27

### Added
- **Effects On Regions.** One node to put different effects on different regions. Wire in the original picture, the regions, and up to four processed versions of the picture (Effect A to D, for example one pixelated and one inverted): each region shows its effect and everything else stays original. **Give effects** decides which region gets which: all the same, take turns, by size, left to right, top to bottom, by label or id, or random but stable per region. Regions can be boxes, rounded boxes or ellipses, with Grow and Feather; Invert puts the effect everywhere except inside the regions; an optional shape mask limits the effect inside each box. It also outputs the affected area as a mask. Up to 64 regions in one pass. A new template, "Different effects on tracked regions", shows the wiring.

## [0.47.0] - 2026-11-27

### Added
- **SDF Scene: modelling from separate shapes.** A new **SDF Scene** node is a group you open by double-clicking. Inside, every shape is its own node: **SDF Shape** (sphere, box, rounded box, torus, capsule, cylinder, cone, plane, octahedron, extruded picture) with its own position, rotation, size and colour; **SDF Combine** (union, subtract, intersect, with smoothness); **SDF Move** to move a set of shapes together; and **SDF Modify** (mirror, repeat, round, shell, twist, bend, displace by noise). SDF nodes can only be added inside an SDF Scene. A scene has a shape output as well as its picture and depth, so one scene can be wired into another and combined there. Up to 96 shapes per scene instead of 8. The scene carries the camera, light, shadow and quality settings, and a single sphere renders exactly as in SDF 3D. The existing SDF 3D node is unchanged. Moving single shapes with the viewer handles comes next.

### Changed
- **Region Overlay labels are cheaper.** Label text is no longer redrawn every frame at the full width of the picture.

## [0.46.2] - 2026-11-26

### Changed
- **Stop Motion shows the live picture only while it is selected.** With Show on Automatic, the node gives the camera picture (with the onion skin, or plain when Onion skin is off) only while the Stop Motion node is selected and the project is paused. Otherwise, paused or playing, it gives the animation at the current time, so a paused project shows the current stop-motion frame instead of a camera feed. The viewer's Take picture and Auto buttons appear only while a Stop Motion node is selected. Auto shoot keeps running when you select something else, and the camera is no longer kept in use while the node shows the animation.

## [0.46.1] - 2026-11-26

### Fixed
- **Take turns: the visited camera now gets its picture on real phones.** A visit asked for the second camera once, 60 ms after closing the first; a phone needs longer to let go of a camera, so the visit was refused every time and the visited camera stayed empty. A visit now retries for about 3.5 seconds, waits up to 5 seconds for the first picture and detects it in more than one way, falls back to a simpler camera request when the asked size is refused, and always brings the main camera back.
- **Failed visits are no longer silent.** The Webcam inspector says what happened ("the last 4 visits failed: the camera could not be opened (busy), next try in 20 s"), and a new **Copy camera report** button copies a short log of what the cameras did, for bug reports.

## [0.46.0] - 2026-11-26

### Added
- **Cameras take turns when the browser allows only one at a time.** Some phone browsers refuse a second camera at any size. Two Webcam nodes (for example Back and Front into Fake 360) now keep working: one camera is the main one and stays live, and the other gets a short visit every few seconds for a fresh picture while the main one pauses for a moment. Each Webcam node shows its last picture between visits, so the graph no longer fails. New Webcam settings: **When cameras clash** (Take turns, Always take turns, Stop with a message), **Role** (Automatic, Main camera, Visited camera), **Refresh every** and **Settle frames**, plus a **Refresh now** button; the inspector shows how long a visit takes. Test cameras together now ends with a plain conclusion. Tested with a simulated one-camera phone only.

## [0.45.0] - 2026-11-26

### Fixed
- **The camera comes back after leaving the browser.** When the phone takes the camera away while the page is in the background, the picture used to stay frozen until the whole site was reloaded, and restarting the camera did nothing. Each camera is now checked when you return and whenever it stops delivering new pictures: it is restarted properly, with zoom and the other camera controls re-applied, and the nodes stay wired. A new **Restart camera** button forces a full restart whatever state the camera is in.
- **Front and back cameras together.** When a second camera is refused while another is running, the app now retries at smaller picture sizes (1280 x 720, then 640 x 480) and, if needed, lowers the camera that is already on; phones that can run two cameras only allow it at reduced sizes. The inspector says when a camera runs smaller for that reason, and says plainly when the browser cannot run the two together at any size. **Test cameras together** lists which front and back pairs work at which size.

### Changed
- **Camera names say what the phone reports**, for example "Back 1 · zoom 0.6x-10x · 12 MP", instead of "Camera 1". **Measure cameras** fills these in, and **Name this camera** lets you give each camera your own name (browsers do not tell a page which lens a camera is). The first entry of the Camera list is now "Automatic", and the Webcam node's summary shows the side and current zoom, such as "back · 1x".
Not yet tried on a real phone.

## [0.44.0] - 2026-11-26

### Changed
- **Joining two picture outputs now makes a Stack Layers node** instead of a Merge. The output you drop onto is the bottom layer and the one you pulled is the top layer. Dropping another output onto a Stack's output adds it as a new top layer of that Stack. Merge is still there as a node and through "Convert to…"; joining two sounds still makes a Mixer.
- **Stack Layers lists its layers the way picture editors do.** The top row is the top layer: rows read Top, 2, 3 and "Bottom · sets size", with "+ add on top" above them. Existing projects render the same; only the list and its labels changed.
- Other nodes with several wires on one input (Media Timeline, Switch, Frame Interleave, Parallax, Region Stamp) now list them 1, 2, 3 downward in wire order.

## [0.43.0] - 2026-11-26

### Added
- **3D Scan with a linked phone (experimental).** With RSMPS on the computer (desktop app or LAN mode) and a phone linked over the local network, the 3D Scan panel has **Scan with a linked phone**. The phone runs the same scan as before (tap, fit the dome, walk round, watch the coverage) and the photos and camera positions arrive in the computer's project while you shoot, with the coverage, map and guidance mirrored on the computer. Photos are sent one at a time, checked, and resent after a dropped connection; if the link stays down, what arrived is kept. The result is the same kind of scan as a local one, so Save scan for a computer and Splat from Video work with it. Tested with simulated links and a simulated AR session only.

## [0.42.0] - 2026-11-26

### Added
- **Stop Motion with a linked phone.** With RSMPS on the computer (desktop app or LAN mode) and a phone linked over the local network, the Stop Motion panel has **Shoot with a linked phone**: the phone becomes the capture rig, with a live view, a shutter, the onion skin of the previous shots, auto shoot for time-lapse, and a tick on each shot once the computer has stored it. The computer's own Take picture, Undo last and Auto shoot buttons drive the phone. Shots are sent in order, checked, and resent after a dropped connection; settings stay in sync both ways. Record snippet does not go over the link. Tested with simulated links only.

## [0.41.0] - 2026-11-26

### Added
- **3D Scan: Save scan for a computer.** The 3D Scan panel can save a scan as one zip file that standard tools open directly: the photos, the known camera positions as a COLMAP model and as a transforms.json (nerfstudio / instant-ngp style), the raw scan, and a README with copy-paste commands. The object sits at the origin, y up, in metres. Where the phone stored depth, a rough point cloud is included for viewers. **Load scan file** opens such a zip in RSMPS on another device.
- **Splat from Video can use a 3D Scan (desktop app).** Pick a scan under "From a 3D Scan" and Reconstruct uses the saved camera positions instead of solving them, with an optional "Refine cameras"; if the saved positions do not fit the photos it says so and solves them from the pictures as before. The camera conventions are proven by tests, but this path has not been run against the real COLMAP and Brush tools yet.

## [0.40.0] - 2026-11-26

### Added
- **Stabilize.** A new node that steadies shaky footage and hyperlapses. Press **Analyse** once: it measures how the camera moved between frames (shift, rotation and optionally zoom) on the device itself, with no download, and stores the result with the project. Then each frame is moved to cancel the shake, identically in the viewer and in export. Mode: Smooth camera (keeps intended pans and walking) or Locked off (holds the first framing). Settings: Smoothness, Strength, Fix rotation, Fix zoom, Edges (zoom in to hide, mirror, stretch, transparent, fill from nearby frames), Max zoom and Show track. Works after a Stop Motion node (held shots are analysed once) and on ordinary video. It reports how many frames it was unsure about. Tested on synthetic shake only; there is no live mode for the Webcam.
- **3D Scan (experimental).** A new node for capturing a 3D scan with the phone's AR view (Android Chrome). Start scan, tap the surface next to the object, fit the dome around it, and walk round: photos are taken automatically when you are at a new angle, aimed at the object and holding steady, and blurry ones are rejected. The dome's patches turn green as they are covered, with a coverage percentage, a small coverage map and one line of guidance (Move slower, Go lower, Walk to the left). Every photo is stored in Media with where the phone was and how its lens was set, and the node shows a quality verdict afterwards. Where the phone provides depth in AR, a small depth map is stored with each photo. Built without an AR phone to test on.

## [0.39.0] - 2026-11-26

### Added
- **Stop Motion.** A new node for real stop motion, time-lapse and hyperlapse. Wire a Webcam (or any picture) into it and press **Take picture**, in the inspector or on the button in the viewer corner; each press adds one shot. **Onion skin** shows the previous shot (up to three) faintly over the live picture so the next one can be lined up. The shots play back as a looping animation that grows as you shoot, at the Frames per second you choose, and each shot can be held for 1 to 4 frames. **Record snippet** adds a short live clip as one shot. **Auto shoot** takes a picture every N seconds until stopped or after a set number of shots, keeping the screen awake where the device allows it. The strip in the inspector lets you undo the last shot, delete, move, duplicate or retake any shot, and clear all. Shots are stored in Media (Shot size: Full, 1080 or 720), so they survive a reload and export without the camera. While paused the node shows the live picture with the onion skin, and while playing it shows the animation; the Show setting can force either. It can set the project length.
- **Stop Motion in a Media Timeline.** Wired into a Media Timeline, every shot becomes its own cut, in order; new shots are added as cuts automatically, and the timeline has an "Update cuts from Stop Motion" button.
Not yet tried with a real camera.

## [0.38.0] - 2026-11-26

### Added
- **World AR: zoom.** A "Zoom" strip on the left edge of the AR view zooms from 1x to 4x: drag up to zoom in, down to zoom out, double-tap for 1x. It is a digital zoom (the camera picture and the object are enlarged together, so the object stays locked to the room) and needs a phone that hands the camera picture over in AR. The zoom is recorded, and Save as video reproduces it; the stored camera clip stays un-zoomed at full quality. The World AR Camera node has a new Zoom number output.
- **World AR: Recording rate.** Match project (as before), 24, 25, 30 or 60 per second for AR recordings and their saved video. If the phone's AR camera delivers less than asked, the recording uses what it delivers and says so.
Both are tested against a simulated AR session only.

## [0.37.0] - 2026-11-26

### Added
- **Webcam: zoom, frame rate and camera controls.** The Webcam node has a **Zoom** setting that uses the camera's own zoom where the device offers it and a digital zoom otherwise; it can be wired, so another node can drive it. **Frame rate** can be Auto, Match project, 24, 25, 30, 50 or 60; changing it does not restart the camera, and the inspector shows the rate the camera actually delivers (the picture is shown at the project frame rate at most). A new **Camera controls** section in the inspector lists whatever the camera reports it can do: torch, focus, exposure and exposure compensation, white balance and colour temperature, ISO, brightness, contrast, saturation and sharpness, with a Reset button. Exposure compensation, focus distance and colour temperature can be wired too. Not yet tried on a real phone camera.

## [0.36.0] - 2026-11-26

### Added
- **World AR: move the object up and down.** In the AR view, drag two fingers up or down together to lift or lower the placed object; turning (twist) and resizing (pinch) still work and are kept apart from lifting. A "Height" strip on the right edge does the same with one thumb and shows the height in centimetres while it changes; double-tap the strip, or press Reset, to put the object back on the surface. Dragging along the floor keeps the height, and the height is recorded, so Save as video shows it as it was live. Tested against a simulated AR session only.

## [0.35.2] - 2026-11-26

### Fixed
- **World AR "Save as video" now includes the node tree when an Output node was being viewed.** If the AR view was started while an Output node had the eye, the saved video contained only the camera clip: the video was built from the Output node's own picture, and an Output node has none. It now follows the wire into the Output node and renders what feeds it, as the live AR view does. Existing recordings work: press Save as video again.

## [0.35.1] - 2026-11-26

### Fixed
- **World AR: the finished video is now made after recording.** Leaving the AR view right after pressing Stop could report the view as closed before the recording had been stored, so the automatic "Save video" never started and nothing was said about it. Closing now waits for the recording to be stored; a message "Making the finished video now…" appears when the render starts, and a plain message appears whenever it cannot start. The finished file is named "AR video take …" and the untouched camera clip "AR camera clip take …" (kept in Media only), so they cannot be mixed up. The Save as video button is shown whenever the node holds a recording.

## [0.35.0] - 2026-11-26

### Added
- **World AR recordings can be saved as a video file.** After recording in the AR view, the recorded camera clip is rendered with the viewed graph's picture on top, following the recorded camera movement, and downloaded as a file and added to Media, the same way the Recorder's "effects after" mode works. With the new "Save video" switch on (the default) this starts by itself when the AR view is closed; the World AR panel also has a **Save as video** button with progress, time left and Cancel. The recording and its camera clip are kept, so the graph can be changed and the video saved again. A recording without a camera picture can be saved as the object alone. Recordings made before this version do not remember their camera clip and need recording again. Experimental: tested against a simulated AR session only.

## [0.34.0] - 2026-11-26

### Added
- **World AR Camera has a Picture output.** The live camera picture is now available from the World AR Camera node itself, so it can be wired into a Material's colour map (the room as a texture on the object) or into any effect while the AR view is open. Outside the AR view the same output gives the normal back camera, so the graph can be built and previewed in the viewer. On phones that do not hand the camera picture over in AR the output is see-through and the panel says so. Experimental: tested against a simulated AR session only.

## [0.33.1] - 2026-11-26

### Fixed
- **World AR Camera no longer stalls on "Waiting for the camera…".** While the AR view is open the phone's AR system owns the camera, so a Webcam node in the viewed graph could not get a picture and nothing was drawn. Webcam nodes now give a see-through picture during AR, so a graph such as Webcam, Merge and 3D Object shows just the object over the real camera view. The app's own camera is released when Start AR is pressed and comes back after Exit. The message shown when a picture cannot be rendered now says what to do, and sits below the phone's status bar.

## [0.33.0] - 2026-11-26

### Added
- **Sweep 360.** A new node that builds a 360 panorama over time: wire a Webcam into it and Phone Motion's Yaw, Pitch and Roll (Sensors from: This device), then turn around and each camera frame is painted where the phone is pointing, like a photo sphere. Settings: View angle (the camera's field of view), Edge softness, Paint (Always, Only new areas, Paused), Fade old, Empty look (Black, Transparent, Blurred fill), Mirror picture, Canvas height, and Clear (wire a tap to it to wipe). Output as a panorama, Tiny planet, Look around, or **Follow phone**, which shows the live picture surrounded by what was painted before. It relies on the phone's motion sensors, so it drifts, and only the area being pointed at is live; a sweep is live state and is not rebuilt by scrubbing or export. Tested with a simulated sweep only.

## [0.32.0] - 2026-11-26

### Added
- **Fake 360.** A new node that builds a full 360 panorama from one or two ordinary pictures, for example a phone's front and back cameras. The pictures are placed exactly where the cameras look (set each camera's view angle), and the rest of the sphere is filled: Mirror, Stretch edges, Blur out or Blend both. With only a front picture wired, it is reused for the back. Output as a 2:1 panorama, a **Tiny planet**, or **Look around** (an ordinary view into the panorama whose Look turn and Look tilt can be wired to Phone Motion). It is a fake: only the parts the cameras see are real.

## [0.31.0] - 2026-11-26

### Added
- **World AR Camera (experimental): the phone's own AR tracking.** A new node that uses the browser's built-in AR (WebXR, on phones that support it, in Chrome on Android) so 3D objects stay fixed in the room. Wire its Camera output into a 3D Object or Model 3D, view that node, select the World AR Camera and press **Start AR**. Move the phone until a ring appears on the floor or a table, tap to place; drag moves the object, two fingers turn and resize it; Reset, Record and Exit are on screen. On a device or browser without AR the button is greyed out with the reason, and the rest of the app is unaffected. This has only been tested against a simulated AR session, never on a real device: a small readout at the bottom right of the AR view shows numbers worth reporting back.

## [0.30.0] - 2026-11-26

### Added
- **Marker AR: objects that stay put on a printed marker.** The new **Marker Camera** node finds a printed square marker in the camera picture and works out where the camera is, so a 3D Object or Model 3D wired to its Camera output stands on the marker as you move around it. Print the marker from the node's inspector (PDF or picture, A4 or Letter, at 100% size) or show the new **AR Marker** node on a second screen. Settings: Field of view (45 degrees by default; change it if the object leans or slides), what to do when the marker is lost (keep, hide or fade), smoothing, and "Show what is found" to draw the outline and axes. Outputs include the camera, found, distance, and position / turn as vector wires. The template "An object standing on a marker" sets the wiring up. Tested on synthetic pictures only, not yet with a real camera.

## [0.29.0] - 2026-11-26

### Added
- **Vector wires: one cable for X, Y and Z.** A new wire type carries three numbers together. Wherever a node has X / Y / Z settings (Move, Rotate, Spin on the 3D nodes and many others) it also has one bundled socket, such as "Rotate XYZ", that drives all of them; two-value settings such as a centre point accept a vector wire too. The bundled sockets are an option: they stay hidden until wired, until you expand the node, or while you are placing a vector wire. A wire on a single setting still wins for that setting, and the single sockets work as before.
- **New nodes: Combine XYZ, Separate XYZ, Vector and Vector Math** (add, subtract, multiply, scale, mix, length, normalize, cross, dot). Smooth and Delay Value take vectors as well as numbers.
- **Vector outputs on Phone Motion, Motion Path and Region Info**, so for example the phone's tilt can drive an object's rotation with one wire.

## [0.28.0] - 2026-11-26

### Added
- **Move and turn 3D objects by dragging in the viewer.** Select an Object 3D, Model 3D, Shape 3D, Image to 3D or splat node and the viewer shows a small bar with **Move**, **Turn** and **Size**. Move: drag the circle; the knob beside it pushes the object away or pulls it closer. Turn: drag on the object to turn it freely, drag the outer ring to roll it. Size: drag the corner knob. Works with a finger or a mouse; one drag is one undo step; press the lit button again to put the handles away. Settings driven by a wire are left alone.
- **Reset buttons for 3D placement.** The inspector has a "Place in 3D" section with Reset position, Reset rotation (every angle to exactly 0) and Reset all, and the viewer bar has a Reset for the current mode. Glass and Hypercube get the reset buttons too.

## [0.27.0] - 2026-11-26

### Added
- **Smooth recording: effects are applied after you stop.** The Recorder has a new "Quality" setting. **Smooth, effects after** records the live pictures themselves (Webcam, Phone Camera, URL / Stream) at the camera's full frame rate, together with the sound, the live sound values and the phone's motion sensors, and renders the effects onto them frame by frame when you stop. The clip is smooth even when the preview stutters on a slow device. **As seen, instant** is the recording as before. **Automatic** (the default) uses smooth on phones and tablets. While the effects are rendered the Recorder shows progress, the time left and Cancel; the page must stay open. The untouched camera clips stay in Media ("Keep raw clips"), so the same take can be tried with other effects, and "Render again" appears if rendering was cancelled or failed. Not yet tried on a real phone.

## [0.26.1] - 2026-11-26

### Added
- **3D objects can spin around their own axes.** Object 3D, Model 3D, Shape 3D, Image to 3D and the splat viewer have a new "Spin around" setting next to Spin X / Y / Z: **The object's own axes** (the default for new nodes) or The scene's axes. On its own axes an object spins about itself however it is tilted: tilt a disc with Rotate X and Z, set Spin Y to 1, and it turns on its own tilted spindle like a record. Before, the spin was added to the rotation angles, so a tilted object wobbled round the scene's upright axis. Nodes in existing projects keep spinning the way they did until you change the setting.

## [0.26.0] - 2026-11-26

### Added
- **Hypercube node** (Generate): a cube of 3, 4, 5 or 6 dimensions (4D, the tesseract, by default) turning in its higher dimensions, drawn as glowing lines with faint glass faces. Motion looks (Slow tumble, Inside out, Through itself, Chaos, Custom), all in whole turns per loop; colours by dimension or by depth; corner dots; a transparent background to sit over a picture. A wired picture is shown on the faces of the inner or outer cube, or behind the lines.
- **Frame Array node** (Time): many frames of a clip shown at once as panes standing in 3D space, so time becomes depth. Layouts Stack, Row, Ring, Helix, Grid 3D and Tunnel; the frames can flow past a fixed "now", every pane can play, or the panes can hold still frames with a moving highlight; a swinging or orbiting camera; pane opacity, borders, fade with distance. Every pane is one more evaluation of what is wired in (10 by default, 32 at most).
- **Phone Motion: the sensors of this device.** A new "Sensors from" setting: Linked phone (as before, through the QR link) or **This device**, the phone or tablet the app is running on. A node added on a phone starts on This device. Orientation (yaw, pitch, roll), rotation rate, acceleration, shake, tilt and compass heading come from the device's own sensors, turned so "left" is left however the phone is held. The sensors are listened to only while something uses them. An **Allow motion sensors** button in the node's settings asks for permission where the browser needs it (iPhone, iPad) and shows whether values are arriving.
- **Phone Motion: Jolt and Gravity outputs.** Jolt gives a short pulse per bump; Gravity X / Y say which way is down on the screen (-1..1), for making things fall or slide. They work for a linked phone too.
- **AR Camera node** (Input): a 3D camera that follows the phone's orientation, so a 3D object stays put in the room while you turn the phone (turning only: it does not follow you walking). Wire it into a 3D object's Camera input and merge the result over the Webcam's back camera. Recenter sets straight ahead; Field of view (across the shorter side, 45 by default) is adjusted until the object stops sliding against the camera picture. Recording a take works as on Phone Motion, so an export is repeatable.
- Not included: touch on the viewer as an input (one finger already pans the view and two zoom it, so it needs its own mode), and battery, light and location.

## [0.25.0] - 2026-11-25

### Added
- **Droste Spiral: more shapes.** Copy shape now offers Picture frame, Round, Square, Diamond, Hexagon, Triangle, Star, Flower and Heart (with a Points setting for star and flower). **Petals** scallops every turn of the spiral into a flower or a cog (with depth and a spin per loop), and **Whirl** turns the copies more the further in they are, so even straight nesting becomes a whirlpool.
- **Droste Spiral: a Driver input.** Wire any picture in (Noise, an Oscilloscope, a clip) and its bright and dark parts push the spiral in and out ("Driver push") and round its middle ("Driver turn"). The push happens at every size at once, so the whole tunnel breathes with the driver. "Driver reads" chooses whether the driver lies over the frame or is wrapped along the spiral so the same disturbance repeats in every copy. Mid-grey leaves the spiral alone. Number settings such as Shrink, Rotate and Whirl can still be wired to numbers (a sound level, for example).

## [0.24.0] - 2026-11-25

### Added
- **AI Style Transfer: much stronger looks.** A new **Look** setting: Painterly (the result so far), **Material** (the picture is rebuilt out of actual pieces of the other picture, arranged along its own shapes), **Hallucination** (material, repainted twice, with the pieces crawling; the default for new nodes) and Custom, which shows Material, Piece size, Style strength (up to 2), Passes (up to 3) and Crawl.
- **A Style input.** Wire any third picture in and it becomes the material both shots dissolve into in the middle of the transition: A, then the style's hallucination, then B. A strongly textured picture (eyes, scales, feathers, cells) gives by far the strongest result; two smooth photos painted with each other stay murky.
- **Texture size** (Half / As it is / Double): how coarse the borrowed material is. Half gives a dense swarm, Double big strokes.
- **Held, no transition** under "Driven by": repaints a whole clip with the Style picture (or B) instead of making a transition. This is also what happens when B is not wired.
- **Crawl** makes the pieces reshuffle from frame to frame; Steady is its opposite. Nodes saved before this version keep the Painterly look and their stored results.

## [0.23.0] - 2026-11-25

### Added
- **AI Depth: Edge detail** (on by default). The depth map is enlarged with the picture as a guide, so its soft, blobby edges snap onto the real edges of the picture (hair lines, rims, ropes). It only moves depth edges where the picture has an edge and never copies the picture's texture into the depth. "Edge detail" 0 gives the old result exactly; "Edge reach" sets how far an edge may move. It works on the stored result, so changing it does not run the model again. AI depth in existing projects looks crisper after this update.
- **AI Depth: Detail** (Standard / High, 2 x 2 tiles / Very high, 3 x 3 tiles). The model also looks at overlapping close-ups of the picture and their fine detail is merged into the whole-picture depth, which recovers things the single run loses entirely: strands of hair, bicycle spokes, thin ropes. 4 or 9 more model runs per frame, and a larger stored result.
- No new depth model: Depth Anything V2 Base and Large, Distill-Any-Depth, Depth Pro and others were tried or checked. At the same input size none is visibly sharper at its edges than the current model (they share the same patch grid), and the better-known larger ones are licensed for non-commercial use only.

## [0.22.0] - 2026-11-25

### Added
- **Depth Scan node** (Filter): scanner effects that move through the depth of a picture. Wire the picture into Image and a depth map (AI Depth, Depth Estimate, or any grey picture) into Depth. Styles: **Scan wave** (a sheet of light at one distance, sweeping from near to far and outlining everything it passes, with an afterglow), **Contours** (lines of equal distance flowing through the scene), **Grid**, **Dots** (a laser-scanner point cloud, larger where the scene is near) and **Scanlines** (thicker where the scene is near), the last three pushed aside by the depth so they wrap round the shapes. Sweeps per loop in either direction, or a Position you can wire a number into (a sound level, for example); number of waves, line thickness, afterglow, density, depth push, colour, colour by depth, glow. The picture can stay, be dimmed, be hidden, or be **revealed** by the wave as it passes. For lines drawn in relief by a depth map, Scan Line Relief already takes one in its Height input.

## [0.21.1] - 2026-11-21

### Fixed
- **Webcam: its microphone was never opened unless the project also had a Microphone node.** The check "does this project need a microphone at all" only looked for Microphone nodes, so a Webcam on its own stayed silent whatever was wired and whether or not Hear myself was on. Both checks now use one list. The "Enable audio" button also says "+ mic" when a Webcam's sound is wired.

## [0.21.0] - 2026-11-21

### Added
- **Recorder: a Sound input.** Wire any sound into the Recorder and that is what the clip carries, whether or not you also hear it (it no longer has to reach an Audio Output to be recorded). The Recorder passes the sound on through a Sound output, so it can sit in a sound chain the way it sits in a picture chain. With nothing wired in it records the sound that is playing, as before, and says so.
- **Webcam: sound outputs.** The Webcam node has a Sound output and a Silent tap, fed by a microphone of your choice (new Sound settings: Microphone, Input gain, Hear myself, Noise gate). The microphone is opened, and its permission asked for, only once one of those outputs is wired. Wire the Silent tap into a Recorder to record the camera with its sound without hearing yourself.
- **Record button in the viewer.** While the project has a Recorder node, a Record / Stop button sits in the top right corner of the viewer: it works the Recorder you are viewing, or the first one.

### Fixed
- The audio node list check in the test suite had been failing since the Oscilloscope was added (its category was not on the list).

## [0.20.0] - 2026-11-20

### Added
- **AI Style Transfer node** (Filter): the real neural version of the style-transfer transition. Picture A is repainted by a neural network in the texture and colours of picture B and becomes B. It runs in your browser (nothing is uploaded) with the AdaIN model: two files, 27 MB together, downloaded once after you press "Download the model", checked against a fingerprint, MIT licensed (the encoder is the first layers of VGG-19). It cannot run live: press **Render** in the node's settings to paint the transition once and store it, like Codec Datamosh; before that the node shows a plain dissolve from A to B with the same timing. Driven by: A to B over the loop, A to B and back, or a part of the project. Longest side 512, 768 or 896 (larger = more squares per frame = slower), Steady (blends each painted frame with the one before, against flicker), and Painting and Ends fade, which act on the stored result without rendering again. Expect several seconds per frame on a computer's processor and more on a phone. Style Melt remains as the instant, non-AI imitation.

## [0.19.0] - 2026-11-20

### Added
- **Mandelbulb: a picture or video as its texture** (a first test of pictures as surface inputs). Wire anything into the new Texture input and it is wrapped round the bulb like a map round a globe: Texture amount mixes it with the colour set, Texture repeats and Texture spin place and turn it, and **Relief** lets the picture's bright and dark push the surface out and in, so a video makes the bulb itself move.

## [0.18.3] - 2026-11-20

### Added
- **Start screen: "Start empty" and "Only an Output" are the first and largest choices.** Start empty keeps the usual Media In wired to an Output; Only an Output starts with nothing but the Output node, for generators, text, 3D or sound.

### Fixed
- **Noise: a square with a hard corner in the picture on some graphics cards.** The corners of a noise square were numbered in a way a graphics driver may round a hair differently from one square to the next, and the noise's hash turns a hair into a completely different value: one corner then had two values. The corners are now numbered with whole numbers, which cannot round. This is in the shared noise, so it also covers Liquid Warp, Light Leak, Style Melt, Reaction Diffusion and every other node built on it. Pictures are unchanged where they were already right.
- **The start screen no longer comes back when you empty a project.** Opening a template and deleting everything but the Output threw you back to the template picker. It now only shows for a project nothing has been done to yet.

## [0.18.2] - 2026-11-20

### Fixed
- **Glass: the sparkling lines along the strip joints, and the effect being too weak after 0.18.1.** The strips are now fused into one piece of glass with a stepped face, so light no longer crosses thin air gaps between them. A new **Edges** setting follows several rays per pixel (Smooth = 4, the default; Best = 9; Fast = 1), which turns what is left at the edges of any glass shape into clean lines. The strips are strong again by default (Wedge 16 degrees, range up to 40; more colour split; the picture stands further behind the glass), this time without the noise.

## [0.18.1] - 2026-11-20

### Fixed
- **Glass: coloured pixel noise in the strips and in reeded glass.** The tilted strips were far too steep a wedge, and steeper the more strips there were, so almost every ray was trapped inside the glass and came out somewhere different for every pixel. The wedge is now an angle of its own (new **Wedge** setting, 8 degrees by default, 0 = flat strips), the pane ends on a whole strip instead of part-way through one, and reeded glass is a pane with gentle ridges instead of whole round rods. A ray that is still trapped after two bounces now shows what lies straight behind instead of noise. Projects that used the strips will look calmer: raise Wedge for a stronger throw.

## [0.18.0] - 2026-11-20

### Added
- **Glass node** (Filter): a piece of glass held in front of the picture, with light followed through it. For every pixel a ray is bent on the way into the glass, walked through it and bent again on the way out, separately for red, green and blue, so the picture is thrown aside and split into colour fringes the way real glass does it; the surface also mirrors (more at grazing angles) and glints. 14 shapes: tilted strips (wedge strips that each show a shifted copy), reeded glass, prism, sphere, cube, diamond, long crystal, lens, ring, cylinder, hexagon bar, flat pane, wavy pane, pyramid. Size, position, strip count and angle, thickness; tilt, turn and roll with a whole-turn spin on each; hand sway and drift, as if the glass were held in front of the lens (loops with the project); bending strength, colour split, picture distance, reflection, glint, frosting and glass colour. Outside the glass the picture is untouched.

## [0.17.0] - 2026-11-20

### Added
- **Style Melt node** (Filter): a transition in the manner of the "AI style transfer" transitions of late-2010s music videos. Picture A is first repainted with the colours and texture of picture B (in shuffled patches that run along A's outlines), then its shapes melt into B's, and B settles into itself; progress 0 is exactly A and 1 is exactly B. Drive it with the Progress setting (wire a number to animate it) or let it run A to B, or A to B and back, over the loop. Strength, patch size, shuffle, follow outlines, texture size, texture boost and churn. It is made without a neural network: it rearranges the texture that is there instead of inventing new texture, so it is the same family of look, not the same thing.

## [0.16.0] - 2026-11-19

### Added
- **Droste Spiral node** (Transform): the picture inside itself, for ever. Shrink ratio, spiral arms (0 = straight nesting, 1 = the classic spiral, more or negative for other windings), picture-frame or round copies, and an endless zoom in or out that loops exactly, plus spin.
- **Hyperbolic Tiling node** (Transform): tiles a disc with copies of the picture that shrink toward the rim, like Escher's Circle Limit. Sides per tile and tiles per corner (raised by itself when the pair does not fit), picture zoom, disc size, spin, a drift that slides the middle of the disc out and back, picture spin, tile edges, and black, transparent or mirrored outside.
- **Liquid Warp node** (Filter): melts the picture into flowing swirls. Looks: Under water, Melting, Marble, Acid trip and Custom (amount, swirl count, folds); strength, flow per loop, and a colour swirl like oil on water.
- **Mandelbulb node** (Generate): a fractal in three dimensions that the camera circles while its shape breathes. Power, morph, camera distance, orbit, turn and height, the fractal colour sets, background (alpha 0 for transparent), detail, steps, and a Resolution setting (half by default) because it is heavy.
- **Reaction Diffusion node** (Generate): living patterns like leopard spots, zebra stripes and coral that slowly morph. Pattern size, spots-to-maze, rounds, flow, two colours and an edge colour. Wire a picture in and the pattern grows along its shapes. Every frame is grown from scratch, so it loops and exports like any other node.

## [0.15.0] - 2026-11-19

### Added
- **Fractal node** (Generate): Mandelbrot, Julia, Burning ship, Tricorn, Newton and Phoenix. Move, zoom (each step doubles; about 17 steps before the numbers run out of digits), rotate, detail, power (more arms), eight colour sets, colour bands, and motion that loops by construction: colour cycles, spin, zoom breathing and a Julia number that circles so the shape morphs. Wire a picture in and it is stamped along the fractal's own shapes.
- **Fractal Mirror node** (Transform): folds, turns and enlarges your picture again and again, so it becomes a kaleidoscope inside a kaleidoscope. Rounds, enlarge, turn, shift, optional rosette petals, spin and breathing.
- **Kaleidoscope Regions node** (Transform): cuts the picture into squares, hexagons, irregular cells or rings and makes every region its own kaleidoscope. Each region shows its own place (the picture stays readable, broken into facets) or the same spot (a wall of identical jewels); mirrors per region, zoom, turn, random turn, spin with neighbours turning opposite ways, dark facet edges.

## [0.14.0] - 2026-11-19

### Added
- **Oscilloscope node** (Generate): draws the wave of a sound as a glowing line, like the screen of a sampler or a lab scope. Wire any sound in (a clip, the microphone, a synth, the output of effects). Time shown (2 to 250 ms), Steady (a held note stands still), styles Line, Filled, Mirrored and Dots, left to right or top to bottom, thickness, glow, line and glow colors, a background whose alpha lets it sit over another picture, and Pixel size for the blocky look of a small low-resolution screen. Works in exports like the other sound-to-picture nodes.

## [0.13.0] - 2026-11-19

### Added
- **Codec Datamosh node** (Filter): real datamoshing. The picture is compressed with a real video codec in the browser (H.264, or VP9 where that fails), the compressed stream is damaged on purpose and decoded again, so every block, smear and colour bleed is the codec's own. Remove key frames at cuts (found automatically) or at listed frames, so the new shot's motion moves the old shot's picture; Bloom repeats one delta frame so its motion piles up; "Key frame every" lets the picture heal; Compression makes the artefacts chunkier. It cannot be calculated live: press **Mosh** in the node's settings to render, mosh and store the whole project once (like a bake). Until then the picture passes through unchanged; after a change it says it is out of date and keeps showing the old mosh until you mosh again. Datamosh Span and Motion Smear remain as the live imitations.
- **HAP clips play.** HAP, HAP Alpha, HAP Q and HAP Q Alpha `.mov` files import and play like any clip. On a graphics card that reads the compressed textures directly (desktop cards) each frame is unwrapped and handed to the card as it is; elsewhere the frames are decoded on the processor, which works but is slow. Every frame is independent, so scrubbing and time effects cost one frame each.
- **Desktop app: HAP in "Make fast copy".** When the desktop app's FFmpeg has the HAP encoder, Media In's Fast copy offers HAP, HAP Q and HAP Alpha next to H.264 (sound kept as PCM). Worth it for several clips at once or clips with transparency on a desktop graphics card; the files are large. The web version is unchanged. The FFmpeg from the add-on catalogue may not include the HAP encoder: then the choice does not appear until a fuller FFmpeg build is located in the add-on settings.

### Fixed
- Camera Shake looks with steps (Walking, Running, Shoulder camera, Car ride, Earthquake) now join exactly at the end of a loop: the left-right tilt of steps needed an even number of steps per loop.

## [0.12.0] - 2026-11-19

### Added
- **Media In: "Make fast copy".** Converts a video clip to the form that plays quickest in this app and switches the node to it: H.264 (decoded by the graphics chip on phones and computers; VP9 or VP8 where the browser has no H.264 encoder) with every frame a key frame, at 720p, 1080p or the original size. Camera and phone clips store a full picture only every second or two, so scrubbing, the loop wrapping round, playing backwards and effects that read several moments (Datamosh, Motion Smear, Echo, Time Displace, Retime) have to decode many frames to show one; in a fast copy every frame costs one decode. The file is larger than the original at the same size; the original stays in Media, and the sound is kept.

## [0.11.2] - 2026-11-19

### Added
- **CRT Display: "Curved screen" switch** (Geometry). Off gives a flat picture that fills the whole frame: no curvature, no rounded corners, no dark edge cut out. It works with every preset (before, the curvature of a preset could only be removed by switching to Custom and setting everything by hand); scanlines, mask, glow and colour stay as they are.

## [0.11.1] - 2026-11-19

### Fixed
- **Retime's stop-motion now works on a live camera.** A webcam, phone camera or network stream wired into Retime with "Stop-motion fps" set looked exactly the same as without it: stop-motion asks its input for the same held moment on several frames, and a live source only ever answered with the present. Live sources now keep the picture they took for a held moment until another moment is asked for, so the camera picture steps at the stop-motion rate. Playback has to be running, since time has to move for the picture to step.

## [0.11.0] - 2026-11-19

### Added
- **Camera Shake node** (Transform): the movement of a camera in real hands: slow wander, quick tremor, tilt, the bob of steps and a slow in-and-out drift, with the motion blur a real shutter records (0.5 = a 180 degree shutter). Looks: Tripod breathing, Handheld steady, Handheld, Shoulder camera, Walking, Running, Long lens, Car ride, Documentary nervous, Earthquake, and Custom. Zooms in just enough to hide the edges (or mirror, repeat, transparent). Loops with the project.
- **Gate Weave node** (Stylize): the unsteadiness of film in the machine, moving once per film frame: slow drift along the film, a jump every frame, a trace of tilt, wavering exposure, and on worn machines frames that slip and show the frame line. Looks: 35mm camera, 35mm projector, 16mm, Super 8, Worn projector, Hand cranked, Losing the loop, and Custom. Film speed can be the project rate or 24, 18, 16 or 12 frames a second.
- **Light Leak node** (Stylize): warm glows creeping in from the edges that wander, swell and fade. Looks: Subtle warm, Warm leak, Red burn, End of the roll, Cool blue, Prism, Flash frames, and Custom.
- **Film templates** on the start screen: Super 8 home movie, 16mm documentary and 35mm cinema, each a full chain (Camera Shake, Film Stock, Halation, Film Gauge, Gate Weave, and Light Leak for Super 8).
- Film Gauge has a "Gate weave" switch, to turn its simple weave off when a Gate Weave node follows.

## [0.10.0] - 2026-11-19

### Added
- **Halation node** (Filter): the red-orange glow film makes around bright lights. The default is modelled on 35mm film: it works on light (not display values), gives clipped whites their brightness back, spreads the light that bounces off the back of the film and adds it mostly to the red layer; an even surface is left untouched. Looks for 16mm, Super 8, 65mm, film without a backing layer and black-and-white film, and unrealistic ones (Neon city, Blood moon, Toxic, Ice, Fever dream, Meltdown). Custom shows light returned, spread, highlight stops, wide share and halo color.
- **Film Stock node** (Color): 18 stocks from a model of how film layers answer light (layer mixing, per-layer speed and contrast, an S-curve with a soft shoulder, colour as dye density, a black that is not black): portrait, vivid, golden and cool green negatives, cinema tungsten and daylight, two slide films, bleach bypass, cross processed, expired, redscale, purple shift, infrared color and four black-and-white stocks. Exposure in stops, contrast, saturation, fade and strength. It is a parametric model tuned by eye, not measured data of real stocks.
- **Film Gauge node** (Stylize): the feel of a film format and its projector: Super 8, 16mm, Super 16, 35mm, 65mm, plus Home movie and Lost reel. Softness, grain, gate weave, flicker, dust and hairs, scratches, dark corners and the rounded gate edge, all sized as a share of the picture so a look is the same at every resolution. "Change every N" gives the stutter of film shot at a lower frame rate.
- For a full film look, chain them: Film Stock, then Halation, then Film Gauge.

## [0.9.3] - 2026-11-19

### Added
- **Recorder: the clip is also saved as a file.** When you stop a recording, the clip is downloaded to this device as a video file (the Downloads folder) as well as added to Media. The new "Save as a file" setting on the Recorder node turns this off. "Save last clip as file" in the node's settings saves the last recording of this session again.

## [0.9.2] - 2026-11-19

### Changed
- **Lens Distortion is much stronger and has looks.** A new Look setting with ready-made lenses: Wide lens, Action camera, Fisheye (the default), Extreme fisheye, Door peephole, Pincushion, and two corrections (Fix: phone wide lens, Fix: action camera). Custom shows mode, amount, zoom and the rest. The Amount range now reaches a full fisheye bulge; before, even the maximum was a mild bend that was hard to see on a real picture. Projects that used the node in 0.9.0 or 0.9.1 show the Fisheye look until Look is set to Custom.

## [0.9.1] - 2026-11-19

### Added
- **Webcam: "Allow camera" button.** The Webcam node's settings show whether the camera is allowed for this site and a button that makes the browser ask right now. If the camera is blocked, it says where to unblock it.

### Fixed
- **The camera permission question no longer appears at random moments.** The camera was closed and opened again whenever the graphics device was reset (phones do this, for example after the tab was in the background); it now stays open. A camera that was refused is not asked for again until you press "Allow camera", and a camera that fails for another reason (in use, unplugged) is retried every 5 seconds instead of on every frame.

## [0.9.0] - 2026-11-19

### Added
- **Lens Distortion node** (Filter): bends the picture like a lens (barrel / fisheye above 0, pincushion below), or, in Undistort mode, removes that bend from footage so straight lines are straight again. Undistort with the same amount exactly undoes Distort. Center, zoom, "Fill the frame" (zooms in just enough that no empty edge shows) and a choice of what shows outside the picture (transparent, repeated edge, mirror).
- **Glints node** (Filter): star-shaped rays from the brightest points, like a star filter on a lens. Threshold, number of star points (2 = one anamorphic streak, 4 = cross, 6, 8 ...), length, angle, intensity, ray color and "Rays only" for blending them yourself. (Round bokeh discs were already there: Lens Blur, with its highlight gain.)
- **Phone: the Graph tab shows the picture behind the nodes.** The picture fills the whole tab, the nodes float over it, and an eye button in the corner hides and shows the nodes. With the nodes hidden, touches reach the picture (zoom, pan, on-picture handles). Play and the time bar stay at the bottom.
- **Phone: the viewer strip above the Inspector can be resized**: drag the grip on its lower edge. The height is remembered.

## [0.8.0] - 2026-11-19

### Added
- **Beta notice.** A Beta badge next to the name, a note on the start screen and a section in About say that RSMPS is in early development and that many features are not fully tested, with a link to report a bug.
- **Every version is released.** When the version number in `package.json` changes on the main branch, a GitHub Release with that version's notes from this file is made automatically.
- **Recorder node** (Time): wire a picture through it and press Record in its settings: it shows that node in the viewer, starts playback and records what flows through it, with the sound that is playing, into a clip in Media (H.264 MP4, up to 30 minutes). It passes the picture on unchanged, so it can sit anywhere in a chain. "While recording": **Time runs on** (the clock keeps going until you stop, so effects keep changing instead of repeating every loop) or **Loop the project**.
- **Time can run on past the project length.** With Loop off the loop progress keeps counting past 1 instead of jumping back, which the Recorder uses while recording; inside the project length nothing changes.
- **Go live** (desktop app): stream the output with its sound to Twitch, YouTube or any RTMP address, from a button in the transport. The app records what the viewer shows together with the sound mix and FFmpeg (the add-on) sends it as H.264 + AAC at the size and bitrate you choose; a red LIVE clock shows the state and ends the stream. The stream key stays on the computer and is stored only on request. Not in the web version: a web page cannot open the connection streaming services use.
- **Play to** in the transport: choose the output device the sound plays through. Pointed at a virtual audio cable (VB-Cable, BlackHole), the processed sound becomes the microphone of another program, such as a call or a stream. Chrome and Edge on a computer and the desktop app; the choice is remembered. Recipe: "Use the app as a microphone or a camera for other programs".
- **Pitch Correct** (audio effect): tunes a voice or a single instrument to the nearest note of a scale and key, from gentle correction to the hard robotic effect (Retune 0 ms). It rebuilds the sound from pieces of the voice's own wave, so the voice keeps its character when tuned or shifted by whole semitones (no chipmunk effect); consonants and noise pass unchanged. Amount, Shift, Mix for doubling, and Low delay for singing live.
- **The camera of the phone the app runs on.** The Webcam node has a Side setting (back / front camera) for phones and tablets; on a phone a new Webcam starts on the back camera, unmirrored, and choosing Phone Camera on the website adds a Webcam instead (Phone Camera links a second phone to a computer).
- **Any picture into a mask input.** Dropping a picture wire (a gradient, noise, text, a depth map, a photo) on a mask input now adds an Image to Mask node in between, in one undo step: its brightness is the mask, or its alpha or one color. Mask sockets are no longer dimmed while dragging a picture wire.
- **Depth as a mask.** Depth from Picture, AI Depth and Depth Convert have a Mask output (near = white) that goes straight into any mask input: limit an effect to the foreground, fade it with distance. Mask Invert selects the background, Mask Levels narrows it to a band of depth.
- **Particles from a picture.** The Particles node has a Particle picture input: wire an image with transparency, a Shape or Text and every particle is drawn as that, moving exactly like the chosen type (same paths, life, fades, sizes and loop). Turn: like the type (confetti tumbles and flips, rain and sparks point along their path, the others stay upright), upright, point where it goes, or spin. "Color it" multiplies the picture by the particle colors.
- **Chords in a key.** The Chord node has "In key: triad" and "In key: seventh": pick a scale and key and every note gets the chord that belongs to it (in C major: C major, D minor, E minor ...). With Audio to MIDI in front, singing a melody plays its harmony.
- **Samsung Log** in the Color Space and LUT nodes ("Samsung Log Rec.2020"): the transfer function of the Samsung Log White Paper (2025) with its BT.2020 gamut, so From: Samsung Log, To: sRGB is the complete conversion of Galaxy log footage. Checked against the paper's table of encoded values.
- **Enable audio wires the sound.** When the picture comes from a video with sound and no Audio Output plays anything, Enable audio adds an Audio Output wired to that clip's Sound (one undo step), so what you hear is what is exported. With audio already on, a "Hear the clip" button does the same.
- **The export dialog says what sound the video gets:** what is wired into the Audio Output, the clip's own sound (with a button to add an Audio Output for it), or none and why.
- **The project takes the frame rate of its first video.** Adding the first video to a project that still has the default 24 fps sets the project to the clip's rate (25 for a 25 fps clip), in the same undo step. A rate you set yourself is never changed.
- **Record on live picture inputs.** Webcam, Phone Camera and URL / Stream nodes have a Record button: the incoming picture is saved as a clip in Media (picture only, up to 30 minutes).
- **Auto bitrate** on the Output for the built-in MP4 and WebM codecs: the first frames of an export are measured and the bitrate is set to what the picture needs. On by default; projects with a bitrate set by hand keep it.
- **Frames** field next to Length in the transport: set the project length in frames.

### Fixed
- **"Rendering was paused" when nothing was rendering.** The watchdog started a 15-second countdown at every edit, also one that needs no new picture (moving a node, a change in a branch that is not on screen, edits while an export or a scan holds the renderer, a tab in the background), and paused rendering when no new frame arrived. It now times the frame that is actually being rendered: an idle app is never paused, time in a background tab is not counted, and only one frame that takes more than 15 seconds pauses rendering.
- **Scan: leaving the scan tab no longer cancels or restarts the scan.** A scan project keeps its pages and a running scan while you work in another tab, says when it is ready, and shows the result at once when you return; before, leaving cancelled it and coming back analysed every photo again. The pages are released when the scan project is closed.
- **Scan: the progress bar no longer stands at 100 % while the frames are still being put together.** Once every photo is read it shows a moving bar and says so.
- **Audio to MIDI played many notes that were not sung.** Wide vibrato trilled between neighbouring notes, a slide or a scoop into a note played every note it passed, and the pitch dropping as a note died away started a new one. Notes now follow the settled pitch: a note starts when the voice holds still, and changes only when the voice holds another note and the centre of the pitch has moved there too. One sung note is one note (vibrato up to a semitone and a half, slides, scoops, fall-offs).
- Adding a sound effect with a Media In (or any node with a picture and a sound output) selected now inserts it into the sound chain, like picture effects join the picture chain. Before it was left unwired.
- **Ticking instead of sound** from videos recorded with uncompressed (Linear PCM) sound by phone apps such as Blackmagic Camera, in the preview and in every export. These files store the sound one recorded buffer per table entry; only one sample of each buffer was read. PCM sound in MP4 and MOV is now read from the file's own tables, which also fixes packed 24-bit sound that a file labels as 32-bit.
- Sound in MP4 and M4A exports is handed to the browser's audio encoder in whole AAC frames. In browsers whose encoder pads each call with silence, the uneven pieces sent before were heard as a regular ticking.
- Exported sound of a video was silent (and waveforms and Beat Detect went empty) after the clip had been played in the preview, when the file's sample rate equals the sound card's (usually 48 kHz): the player handed the library's decoded sound to the audio thread instead of a copy.
- Sound of 5.1 and other surround files is folded down to stereo with the centre and surround channels; before only front left and right were used, so speech was missing.
- Command line: with several batch items every exported video got the sound of the first item; a trimmed or speed-changed Media In now maps its sound exactly as the app does.
- H.264 exports from Firefox no longer start clean and turn blocky after about two seconds on busy pictures (grain, dither, analog noise).
- The "Use this value" button of the large-number warning did nothing in some fields.
- The memory bar froze while rendering was off.
- `npm run dev:lan` now keeps the app at `http://localhost:5173`, so it shows the same projects as `npm run dev`; the phone gets an https address of its own on the next port.

## [0.7.1] - 2026-11-17

### Added

- **One format registry, and the app writes most formats itself.** Every output format is one row of `src/io/export-codecs.ts` with a route: the app's own encoder, the browser's encoder or FFmpeg, and the Output node's lists, the dropdown tags, the command line and the docs are generated from or checked against it. A format that could be written two ways has one entry and the app picks the route. **HAP, HAP Alpha, HAP Q, Motion JPEG MOV, PNG MOV, a new Uncompressed MOV, animated GIF and animated PNG are now written by the app itself**, in the web version too, with no FFmpeg. HAP is compressed on the GPU (about a millisecond for a 1080p frame; the Output's "HAP quality: Better" refines on the processor, slowly) and has a "Smaller files" (Snappy) option; GIF has palette (per frame or shared), dither, colors and loop settings. The "For: VJ software" preset still never picks HAP by itself.
- **More picture formats.** The Output node's Image format (stills and image sequences) now lists, in groups, Web (PNG, WebP, JPEG, AVIF where the browser can write it), Lossless (QOI, TIFF, TGA, BMP), High dynamic range (OpenEXR, Radiance HDR, 16-bit TIFF, DPX) and Other (ICO, PPM, JPEG 2000). DPX and JPEG 2000 need FFmpeg; the rest are written by the app. OpenEXR and Radiance HDR keep values above 1.0 and are written linear (new `Gpu.readFloat`: half-float readback of the engine's rgba16float images).
- **More sound formats.** The Audio Output has a "Sound file" setting for its stand-alone export: WAV 16 / 24 / 32-bit float, AIFF and FLAC 16 / 24-bit (written by the app), AAC and Opus WebM (the browser), MP3, Opus OGG, Vorbis and ALAC (FFmpeg). A format that cannot be written falls back to 32-bit float WAV with a note in the export notes.
- **Big files stream.** MOV files the app writes are written as they are made (index at the end of the file): the desktop app writes straight to the file you chose through new `/__rsmps/export/file/` endpoints, Chrome and Edge ask where to save (File System Access API), and other browsers keep the file in memory with a plain refusal above about 1.5 GB. A 4K, 100-frame HAP export (790 MB) peaked at about 220 MB of process memory in the command line, and a 25-frame 4K export (200 MB) at 128 MB of JavaScript heap in the browser.
- **Command line:** `rsmps formats` lists every format with its route and whether it works on this machine; `--format` takes the new picture and sound formats, `--codec` the new ids (`raw-mov`), and the app's own formats need no FFmpeg. `--set Out.hapQuality=better`, `hapSnappy`, `gifDither` and the other new Output params work. `scripts/check-formats.mjs` exports and validates every available format through the real export code, and `scripts/gen-format-docs.mjs` regenerates the tables in docs/CLI.md and docs/FORMATS.md. docs/FORMATS.md is now the user-facing format guide.
- **DXV-compatible and many more video formats through FFmpeg.** One table (`src/io/export-codecs.ts`) now drives the Output node's codec list, the dropdown tags, the desktop and CLI
  FFmpeg arguments and the docs. New: DXV-compatible, HAP, HAP Alpha, HAP Q, Motion JPEG MOV, ProRes-compatible Proxy / LT / 422 / XQ, DNxHR-compatible LB to 444, CineForm-compatible (with an alpha
  variant), FFV1, UT Video, uncompressed 10-bit and RGBA, H.264 / H.265 by quality or all-intra, AV1 by quality, VP8, MPEG-2, MPEG-4, and animated WebP and AVIF.
  The dropdown is grouped (General, VJ software, Editing, Lossless, Delivery, Animated picture, Legacy). These are written by your own FFmpeg; trademarked names use the "-compatible" wording.
- **The app asks your FFmpeg what it can do.** `ffmpeg -hide_banner -encoders` is read once per FFmpeg and reported with its add-on status; a format whose encoder is missing is shown disabled with
  "not in this FFmpeg", and exporting one fails early with a plain message. The command line does the same.
- **"For" preset for video** (General, VJ software, Editing, Web / social). It resolves against what is really available (DXV-compatible, else ProRes-compatible, else all-key-frame H.264) and lists any fallback in the
  export notes. Command line: `--for vj|editing|web`, `--codec dxv|hap|hap-alpha` and the rest of the table.
- `scripts/check-ffmpeg-codecs.mjs <ffmpeg>` encodes a one-second test clip with every row of the table, re-reads it and checks alpha where claimed.
- The image sequence and audio-only formats of the table are now wired into the exporter (see above); DPX, JPEG 2000, MP3, Opus, Vorbis and ALAC go through the FFmpeg add-on in the desktop app (new `export/ffmpeg/still` and `export/ffmpeg/sound` endpoints) and through the command line's FFmpeg.

### Changed

- Bitrate and All key frames are hidden for formats that do not use them (ProRes-compatible, DXV-compatible, HAP, lossless, quality-based).
- The Output node's video codec hint, the About box and the README name Resolume, DXV, DNxHR and CineForm as trademarks of their owners.
- The viewer toolbar folds its secondary buttons step by step (pixel size, snap, magnifier and background, then frame and batch, then Snapshot / A/B / Node…, then Output) into one "…" menu when the pane is narrow, so it stays on one row at 1440 px and at most two at 1024 px. On a phone it shows only the node name and the preview scale ("Output · 25%"); everything else is in the viewer header's "…".
- "Compare with node…" evaluates the other node off screen at the current frame and preview scale, so the viewer no longer jumps to that node for a moment, and a slow node is waited for. Renaming a snapshot is an inline field instead of a browser prompt.
- Node-body labels were shortened (Top size, Input space, Output space, Edge style, Outside map, Clip fit, Image fit, Record audio and others), rows show their full text as a tooltip, and the Outputs list in the media panel no longer cuts names for the size.
- Image format and Quality only show for the Output kinds that use them. The Scan tab start screen has one set of buttons, and its title shows the tab name. The Phone Motion "not linked" note is a note, not an error; empty data fields say what is missing ("No take recorded") instead of "null". The MIDI mappings dialog is compact when empty, multi-line text fields use the normal font.
- "Sprite sheet" is the one spelling in labels and docs. Start-screen template tiles show a neutral tile with the group icon until the picture is ready (and in safe mode) instead of a black box.
- SDF 3D: the groups of shapes that are on start open again (a broken pattern kept every group closed).

## [0.7.0] - 2026-11-17

### Added

- **Beat Detect (Math and utility):** a sound in, beat numbers out: hit and beat pulses, beat and bar ramps, tempo, kick, snare and hat hits, loudness and a beat count (to step a Switch or Frame Interleave).
  Live (microphone, phone) it is a causal detector that locks onto the tempo in a few seconds; for a sound file, "Analyze sound file" listens to the whole file once and stores exact hits and beats, with
  offset, fixed tempo, double / half time and snap to loop. Exports reproduce it exactly.
- **React to sound:** right-click any number setting to wire it to loudness, the beat, kick, snare or hat in one undo step (Beat Detect and a Remap Range are added, the look does not jump); Stop reacting undoes it.
  Five new presets: Pulse with the beat, Glitch on snare, Hue cycle per bar, Strobe cut on beats, Zoom punch per beat.
- **MIDI learn on any setting:** right-click a number, switch or choice, then move a knob or press a pad. Range, curve, invert, button mode (toggle, momentary, step through), pick-up or jump takeover, several controls per
  setting, a dot on mapped settings, a MIDI mappings dialog, and Record automation (a pass of a knob becomes a Keyframes node). Mappings are saved in the project and written into the settings, so exports match.
- **Output window (performance mode):** a second, interface-free window with the viewer's picture for a projector or second monitor; full screen with F or a double-click, hidden cursor, fit / fill / 1:1, sharp pixels,
  background color, clean feed, Blackout and Freeze (rebindable keys). The desktop app opens it on a chosen or the second display.
- **Sampler:** a new "One sound per key" mode (a drum kit from a list of sounds), choke groups and Reverse.
- **Snapshots and A/B compare in the viewer:** Shift+S stores what the viewer shows (up to 12 per project, the least recently used goes first, cleared with the project). Click one to compare it with the live image:
  Wipe (draggable line with an angle), Side by side, Toggle (hold Q), Onion and Difference with gain. "Node..." compares the view with another node at this frame, and the default
  suggestion is the node's own input ("what did this node change"). Zoom and pan are linked; comparing while playing can lower the frame rate.
- **Render queue:** File > Render queue... or Export > Add to render queue. Add this project, another open tab or a saved `.rsmps.json` file; switch outputs on and off per job, give a
  file name pattern, reorder, duplicate, skip, pause, cancel, retry. Jobs survive a reload (a job that was running comes back as "interrupted"). Processes that must run first run
  before each job. Files go into a folder you choose once (browsers with the File System Access API) or download as one zip per job. Nothing shuts the computer down.
- **Start screen and templates:** an empty project shows tiles by group (Pixel art, Video art, 3D, Paper & scan, Audio-reactive, Color, Captions) and your recent projects; File > New from
  template... opens the same gallery. 14 templates in the preset format, tested against the real node registry; most need no media.
- **Share a look by file or link:** File > Share this look... writes the graph without media as a small `.rsmps.json` file or copies a link (the data sits after the `#`, so it is never sent
  to a server). Opening a shared file or link asks first, shows what is inside (node types, custom shader, plugins it needs) and opens it in a new tab. It is treated as untrusted data:
  size and depth limits, an inflation cap, unsafe keys removed, live camera and web sources removed, groups validated.
- **Stop-motion capture (File > Stop-motion capture...):** camera in, a big capture button (Space or Enter), onion skin of the last 1 to 3 pictures with opacity and a difference ghost,
  a filmstrip with delete, reorder, duplicate and per-drawing holds, shoot on ones, twos or threes, preview at the project frame rate, timelapse, grid and level, best-effort exposure
  and focus lock. The result is a picture sequence in the media library. (Using the phone itself as the tripod camera is not done yet.)
- **Splat from Video (desktop app, optional add-ons):** a clip or a photo set in, a 3D Gaussian splat scene out, plus the camera move of the original
  shot as a Camera output (match-moving: render the scene, or other 3D nodes, from the real camera path). The node picks frames along the camera
  movement (sharpest in each stretch), then its Reconstruct process runs two separate open-source programs on your computer: COLMAP (BSD-3-Clause)
  finds the cameras and Brush (Apache-2.0) trains the splats. Neither is bundled: Plugins > Official add-ons downloads them from their GitHub releases
  only when you press Install (pinned version, size and SHA-256, license shown; a NVIDIA-accelerated COLMAP is a separate choice; Locate uses
  copies you already have, the only way on Linux for COLMAP). Draft / Normal / High training presets, sequential or exhaustive matching, incremental
  or global solving, solved cameras kept for re-training. Everything runs locally; nothing is uploaded. See docs/SPLATS.md.
- **Gaussian Splat:** "Fade tiny splats" is now off by default. Files from standard trainers (Brush, the original 3DGS) are not trained with that
  compensation; with it on they looked washed out and see-through (measured on a trained scene: 2.6 dB lower PSNR, SSIM 0.82 instead of 0.90).
- **Group nodes:** select nodes and press Ctrl+G: they become one node wired exactly as before (Ctrl+Shift+G puts them back). Double-click (or Tab) opens a group in the same graph view with a
  breadcrumb and Group Input / Output markers (drop a wire on their "+" to add a port); Esc closes it. Expose inner parameters on the group (right-click > Expose on group, or the Exposed list
  in the inspector: search, rename, reorder), set its title, color stripe and description, rename its ports. Groups nest, save, undo, copy and paste like any node, and cost nothing: the
  engine flattens them, so a grouped graph renders the same pixels with the same work. Frames moved to Shift+G.
- **Repeat groups:** apply a chain of nodes N times (Chain: each pass on the previous one; Accumulate: each pass on the original, blended over the result so far). The Iteration node gives
  the pass number so any parameter can change per pass; Count can be wired or animated (up to 64). See "Fall into a logo, recolored at each pass" in docs/RECIPES.md.
- **Cache regions:** Bake selection (Ctrl+Shift+B) now groups the selection and bakes the group: a named region that costs nothing once baked, goes live again when anything inside or
  before it changes, and never re-bakes by itself. Cache / Bake nodes still work (right-click > Bake with Cache nodes).
- **Saved nodes:** "Save as node..." keeps a group in your add menu (with a name, category, keywords and description); Export node file writes a small `.rsmps-node.json` that anyone can drop
  on their graph. Files are data only and are checked on import (known node types, nesting, size). Adding one makes an editable copy, not a live link. `io.nodePresets` is the API.

- **Materials on flat pictures:** Material 2D (a picture's transparency becomes a bevelled object lit by any Material node: chrome, gold, plastic, clay, glass that refracts a Background, toon, hologram, wire contours; aimable and
  sweepable light, fill light, shadow, per-art-pixel lighting for pixel sprites, optional Normal map and Height outputs), Normal Map (brightness, silhouette bevel or a height picture to a normal map, OpenGL / DirectX, tileable, 4 / 8
  direction pixel-art normals) and Displace by Map (red / green, brightness gradient, normal map or optical-flow driven warp with edge modes, prism split, whole-cycle map scroll and art-grid snapping).
- **Materials everywhere in 3D:** the Material input now works on custom 3D models (the model's own UVs for color and normal maps, triplanar when it has none) and on 3D Array (lit cards, with the Material's normal map and new light
  settings on the node). Graphs without a Material render exactly as before.
- **AI Depth (optional):** real depth maps from a small neural model (Depth Anything V2 Small, Apache-2.0) that runs on your own
  GPU, in the browser and the desktop app; nothing is uploaded. The 50 MB model is not included and is never downloaded by
  itself: Plugins > AI models has a Download button (pinned version, SHA-256 checked, license and source shown, Remove). The
  AI Depth node is a process node: it shows the quick Depth from Picture guess until you press Estimate depth, then stores a
  steady 16-bit depth for the whole clip (each frame fitted onto the previous one, one range for the clip, optional smoothing
  in time, Every N frames, 392 / 518 / 700 model size). Same output convention as Depth from Picture, so Picture to Splats,
  Lens Blur, Depth Slice and Image to 3D take it unchanged. Without WebGPU it runs on the processor, slowly, and says so.
  The command line cannot run the model; it uses a stored result or the usual process export gate.
- **Game assets (docs/GAME_ASSETS.md):** Sprite Sheet In (a sheet from a wired picture or a file, sliced by grid, by the gaps between sprites or by pasted Aseprite / TexturePacker JSON with trimmed frames, durations and animation tags; plays as an animation or as batch items, with trim, anchor, ping-pong and frame lists).
  The Output's sprite sheet got layouts (grid, single row / column, shelf-packed), trim, padding, extrude, power of two, a maximum page size with several pages, per-frame pivot, one sheet from every batch item with a tag per item, metadata as generic JSON (the old keys are
  all still there), Aseprite JSON, TexturePacker JSON or CSS sprites, a "For" preset (Godot, Unity, GameMaker, RPG Maker, Web: starting points) and a Bleed color option that writes straight-alpha PNGs with the nearest opaque color under transparent pixels. The same from the command line
  (`--for`, `--sheet-layout`, `--trim`, `--extrude`, `--pot`, `--max-sheet`, `--sheet-meta`, `--sheet-from`, `--bleed`) plus `--report json|text` (size, colors, frames and off-palette fraction per file).
- **Pixel look tools:** Pixel Outline (inside / outside, 4 or 8 connected, selective darker-neighbor or palette color, per side, second outline), Sprite Shadow (drop, ground, contact; solid or dithered), Pixel Cleanup (hard alpha, stray pixels, 1 px holes, edge colors, elbow trimming),
  Palette Lock (snap / highlight / report with off-palette and color counts) and Batch Palette (one shared palette for a whole set, read by a process job). Tiles: Make Seamless (offset blend, mirror, edge match, pixel-art mode), Autotile (the 47 tile blob set or the 16 tile edge set from five pieces) and Tileset Map (paint a terrain mask with that set, one GPU pass).

### Fixed

- Video export in Firefox: H.264 files stored their frames out of order with timing that strict players cannot honor, which
  showed as a stutter or a held frame at the loop point (seen in Resolume). The export now measures the browser's encoder with
  a few tiny frames first and keeps every frame in order, starting at time 0; in Firefox that means the H.264 Baseline profile.
- The export says so when the browser cannot encode the chosen codec and another one was used, and every exported video is
  checked after writing (frame count, order, start time).
- Output: new "All key frames" option for loops played in VJ software and for editing.
- The GPU memory budget can be raised up to 24 GB (was 4 GB).

- **Screenshot QA pass over the desktop layout:** inspector labels wrap instead of being cut off, the viewer status chip keeps the node name when the toolbar wraps, the selection toolbar no longer hides under the graph toolbar, long inspectors (SDF 3D) start with their groups closed, the AI Depth and Splat from Video panels no longer overflow, group ports no longer break onto two lines, "1 keys" is "1 key", and user-visible text uses US spelling (color, gray, center, analyze). The Logo fall template now shows its effect (a letter with a hole, which Infinite Zoom needs).

- A duplicated or pasted node no longer shares its bake or analysis result with the original (the copy starts unprocessed), and stored results that nothing references any more are
  removed when the project is loaded.
- The "run processes before export" question uses the app's own dialog instead of the browser's.

## [0.6.0] - 2026-11-16

### Added

- **Arrays:** Array (grid, line, ring, endless tiling, per-copy steps and time offset), Infinite Zoom (fall into a picture
  forever, recoloured per level), 3D Array (cards in a grid, tunnel, ring or helix), Scatter, Kaleidoscope.
- **Time:** Feedback, Time Displace, Optical Flow, Motion Smear, Frame Interleave (weave several clips frame by frame),
  Render Scale (compute everything before it at a lower resolution and enlarge it back: the look of the playback preview).
- **3D:** Image to 3D (extrude or lathe any picture, walls from the edge pixels, depth-map relief), SDF 3D (blended shapes,
  morph, repetition), a shared Deform group (noise, twist, bend, melt, explode, morph), a Material node with eleven looks,
  and a depth output on the 3D nodes.
- **Gaussian splats:** a Gaussian Splat node for .ply and .splat files, and Picture to Splats (a picture plus a depth map
  becomes a splat cloud, on video too).
- **Colour grading:** White Balance (linear light), Saturation / Vibrance (luminance preserving), Lift Gamma Gain with
  ASC CDL, Curves with hue curves, Exposure, Colour Space, LUT (.cube), Qualifier (colour key to mask), Scope.
- **Paper:** blank sheets for drawn animation, onion-skin rounds, exposure sheet, holds, rotoscope sheets (faint, outline,
  blue) with guide removal, paper layers, flipbook and zine layouts, ink separations, SVG for pen plotters, a scanned
  texture shelf with a Paper / Texture Overlay node.
- **Phone:** motion sensors (orientation, shake, touch pad) as a Phone Motion node with a camera rig, recorded takes with
  smoothing; Scan with phone (shoot sheets straight into the Scan tab and preview the result on the phone); the phone can
  link without a camera.
- **Process mode:** nodes can run long jobs in the background behind a stand-in; Bake and Track (Analyse clip) use it; a
  Processes list; exports run pending jobs first.
- **Subtitles** node: .srt and .vtt (or typed lines) as styled, animated captions with chunk, karaoke and typewriter
  layouts, safe areas for vertical video and a built-in pixel-art look.
- **Depth from Picture** (an instant depth guess from simple cues, with paint corrections) and Depth Convert.
- **Media panel:** collapses to a rail, bins saved with the project, type filters, search, list view, usage badges.
- Specks / Dropouts node; type selector to convert between Merge, Mix, Stack and Switch; full-resolution frame button and
  preview scale readout in the viewer; desktop update notice.

### Fixed

- Joining two outputs: every wire of both outputs now follows the new Merge.
- Number fields no longer jump to huge values when clicked.
- Analog Video dropouts no longer line up in columns; they are now editable specks.
- Digital Glitch is rebuilt around abrupt, bursty events of ten kinds; graphs that used the old node load with a different look.

### Changed

- Sheets are scanned in parallel and each photo scans about twice as fast.
- No two nodes share a name (3D Camera, Webcam, Audio Echo, Frame Echo, Audio Timeline and others were renamed; old names
  still work in search), names and labels use one spelling (Color, Gray, Center), and parameter labels are short.

## [0.5.0] - 2026-11-16

### Added

- **Media Timeline** node: a small video editor inside the graph. Wire in any number of picture and sound sources, arrange
  them as clips on tracks (move, trim, split, fades, cross-dissolve) and get one picture and one sound output. It can set
  the length of the whole project.
- **Custom Shader** node: write a WGSL effect in the inspector, with examples, wire-able sliders and compile errors shown
  on the node.
- **Recolor** node: fill (a black logo becomes white, transparency kept), ink on paper, swap one colour, duotone.
- 3D Object: "Custom model…" in the shape list loads a .glb, .gltf or .obj; the primitives stay the default.
- Pixelate takes a mask and can keep the source size. Dither and Quantize have a Pixel size, so a masked or tracked
  region of full-resolution footage is dithered on a coarse grid in one node.
- Cache / Bake: bake a node or a selection to stored frames from the inspector, the selection toolbar, the context menu
  or Ctrl+Shift+B; baked regions are dimmed and marked stale when something upstream changes.
- Safe mode and crash recovery: after an unclean exit the app starts with rendering paused and offers to undo the last
  change or open a backup. Rolling backups per project (File > Backups), a Pause rendering switch, an error screen
  instead of a blank page, and in the desktop app a reload-in-safe-mode path when the window or GPU process dies.
- Memory popover with a real breakdown, a RAM budget and cache quality.
- CLI: `print` output kind. Touch: pinch-zoom and two-finger pan on the graph. About dialog.

### Fixed

- Any edit anywhere dropped every cached playback frame; only edits that feed the viewed node do now.
- Heavy graphs never filled the playback cache, so loops re-rendered on every pass.
- Tracking repeated detection for frames it had already analysed.
- Pixel Sort used several gigabytes of GPU memory at 4K.
- Dither on masked regions ran per source pixel (slow and too fine).

### Changed

- A version tag now publishes a source-only GitHub Release; desktop installers are built by a manually started workflow.
- README showcase uses the author's own footage and scans.

## [0.4.0] - 2026-11-15

A ground-up rewrite. Graphs and presets saved by earlier versions do not load.

### Changed

- New engine: every node is a self-contained file that receives real data on its sockets and returns real data. Node order
  is honoured everywhere, including on video. The old fixed pipeline is gone.
- Rendering runs on a single WebGPU device; WebGL2 and the CPU fallback are removed. WebGPU is required.
- Lengths are authored in unit pixels and scaled per image, so mixed-resolution batches and the playback proxy match.
- Animation loops by construction when Loop is on; nothing animates by default.
- New interface generated from node definitions: categorised add menu, inline controls on nodes, built-in colour picker,
  Palette Studio, rebindable shortcuts and per-node hotkeys, layer lists, chain insertion.

### Added

- More than 160 nodes across Generate, Color, Filter, Stylize, Pixel Art, Transform, Composite, Mask, Layers, Detect & Track,
  Time, Math, Audio Source, Audio Effects and Synth & MIDI.
- Audio and MIDI pipeline in the same graph: microphone, pitch to MIDI, synths, effects, mixing; sound can drive any
  number parameter.
- Camera node (perspective, orthographic, isometric, fisheye, panoramic, cylindrical) for 3D objects.
- Subject mask, edge-fill inpainting, layer splitting and looping parallax.
- Detect & Track nodes with regions-to-mask, overlays, trails, follow-crop and stamping.
- Print sheets with machine-readable markers, and a Scan tab that rebuilds frames from photos of the printed sheets.
- Headless CLI on the same engine, with PNG sequences and ProRes 4444 with alpha.
- Plugins are single-file node definitions, stored in the browser and restored on reload.
- Safe mode (`?safe`) to open a project without rendering.

### Fixed

- The last group of dither algorithms (pattern, palette-blend, Riemersma), blue noise and Shiau–Fan were incorrect and
  have been rebuilt.

### Removed

- The old engine (`src/core`), interface (`src/app`) and CLI.

## [0.2.1] - 2026-11-13

### Fixed

- Self-contained Animate/Timeline graphs no longer ask for a Media input when
  rendering animation. The Output inspector now shows **Render animation** and
  renders the composited node tree directly; the video-input button is hidden
  when no video source exists. The video button also delegates to the animation
  renderer if a self-contained animation is present.
- Animation export estimate and output frame count now follow the Animate or
  Timeline fps.

## [0.2.0] - 2026-11-13

### Added

- **Background node** — solid colour, linear/radial gradients, checkerboard,
  stripes, grid, dots and noise. Connect media to place the pattern behind it,
  or use it as a standalone generated image.
- **3D object node** — cube, sphere, cylinder, cone, torus and pyramid rendered
  with an orthographic camera, z-buffer and Lambert shading. Rotate, move,
  scale, zoom and light the object; composite it over media or a background.
- **Animate node** — formula-driven continuous motion with a Motion output.
  Drive 3D objects and backgrounds with `t`, `frame`, `lt`, trig, interpolation
  and clamping functions. Includes duration/fps/loop controls and horizontal or
  two-axis wrap modes, plus a viewer timeline with play/pause and scrubbing.
- **Timeline node** — stretches still media across a chosen duration and frame
  rate so animated effects, grain and overlays can play over an image.
- **Retime node** — stop-motion sampling down to a lower frame rate, and a
  block-matching optical-flow mode that interpolates new frames for smoother
  output. Applied during video/spritesheet export; stop motion also previews
  with a quantised video clock.
- **Animated film grain and noise displacement** — enable **Animate** on either
  effect in the Pre-process or Post-process inspector.
- **Timeline animation export** — the Output inspector can render Animate or
  Timeline graphs to video, spritesheet or both.
- **Node groups** — Ctrl/Cmd-click nodes, then group them. Groups can collapse
  to a single box with combined input/output dots, be duplicated as a whole
  (including internal wires and input assets), or be ungrouped.
- **GPU layer compositing** — the final Compose layers blend now runs through a
  WebGL2 ping-pong compositor with automatic CPU fallback.
- **GPU edge maps** — Sobel/chroma gradients and non-maximum suppression now run
  on the GPU inside the sampler.
- **Preset CPU warnings** — the preset browser shows an amber `!` and the exact
  CPU-heavy stages used by a preset.
- **Direct-canvas playback** — video and animation playback paint straight to
  the preview canvas without PNG encoding or a React render per frame.
- GPU layers badge and improved CPU warning text for layer inpainting and
  detail high-pass layers.

### Changed

- Processing before a generator is now baked before the generated pixels are
  added. A 3D object added near the end of a graph is no longer re-pixelated,
  dithered or post-processed by nodes that came before it; only downstream
  nodes affect it.
- Adding an Output node now makes it the active preview.
- Small-art working supersampling was reduced to 2×.
- Version bumped to 0.2.0.

### Fixed

- Playback freeze caused by `requestAnimationFrame` throttling when the page
  lacked focus.
- Duplicate React keys in the asset rail after applying presets.
- Stale preview image encoding during playback.
- Frame-rate and duration handling for stop-motion and interpolation exports.

## [0.1.0] - 2026-11-11

- Initial public release: node graph, edge-aware pixelation, palettes, dithering,
  preprocessing/postprocessing, layers and inpainting, magic mask tracking, GPU
  sampler/dither/resize/effects, presets, batch/video/spritesheet/A4 export,
  CLI and documentation.
