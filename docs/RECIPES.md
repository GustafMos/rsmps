# Recipes

Ready-made graphs live in `src/io/presets/*.json` and appear in the app's preset list. Each one has an empty
**Media In**: drop your own picture or footage onto it. This page explains how the looks are built, so you can
make your own variants by hand.

## The neon bands color look (Color Cycle)

The look: flat bands of neon green, pink, violet and orange that flow across your clip. Quickest way: start screen > Templates > Color > **Neon color cycle** (or **Neon flow background**, which needs no clip). By hand:

1. **Media In**: drop your clip.
2. **Blur** (radius about 6): this makes the bands soft and liquid instead of speckled. More blur = bigger, smoother shapes.
3. **Color Cycle**: Colors = Neon bands, Hard bands on. **Bands** is how many stripes you get (try 2 to 6), **Shift** slides the colors, **Moves per loop** sets how fast they flow (0 = still). Mix lets some of the original show through.
4. **Bloom** (threshold 0.5, intensity 0.6) for the glow, then **Grain** (amount 0.12), then **Output**.

For your own colors set Colors to **My colors** and edit the list; the last color blends back into the first, so there is no seam.

## Blue scan glow (the electric-blue line figure)

The look: a subject drawn only in glowing horizontal lines (fat where it is bright, thin where it is dark),
scattered soft orbs, wavy dashed vertical lines down the left, a field of fine speckle on the right, all blue on black.
The preset is called **Blue scan glow**. To build it by hand:

1. **Media In**: your footage, ideally a person against a plain background. Set the project to 1080 x 1920 for a portrait look.
2. **Subject Mask** then **Cutout**: removes the background so only the subject is drawn. (Skip both if the background is already black.)
3. **Levels** (black point 0.15, white point 0.95): spreads the subject's shading over the full range. This matters:
   the line thickness comes from brightness, so a flat gray subject gives flat lines.
4. **Line Displacement** (`line-modulation`): the heart of the look. Line count 130, thickness 3.4 px, displacement 9 px,
   smoothing 3 px, *Bright = thicker* 1, *Light lines* 1, glow 0.9, line color electric blue
   (0.12, 0.45, 1), background black. More lines = finer; thicker lines = raise Thickness (and lower Line count).
5. **Bloom** (threshold 0.3, radius 16, intensity 1.2): gives the lines their halo.
6. **Particles** twice (type Fireflies, own colors blue/light blue): one layer of 9 large orbs (size 90) and one of 45 small ones (size 22).
   Merge them over a black **Solid** with blend *Add*. They loop exactly.
7. Dashed wavy verticals: **Pattern** (Stripes, angle 90, cell 54, width 2, blue) multiplied by a second **Pattern**
   (Stripes, angle 0, cell 18, width 8, black/white) in a **Merge** set to *Multiply*: that cuts the lines into dashes.
   Feed that into **Turbulent Displace** (amount 26, feature size 220, evolution 1) to make them wave, then merge it with *Add*
   and a **Gradient Mask** that is 1 at the left edge and 0 in the middle, so it only shows on the left.
8. Speckle field: **Noise** (scale 2, 1 octave) into **Threshold** (level 0.86, light color blue, dark color black): sparse blue dots.
   Merge with *Add* through a **Gradient Mask** that is 0 in the middle and 1 on the right.
9. Final **Bloom** (threshold 0.2, radius 40, intensity 1.0) over everything so the orbs and lines share one soft glow, then **Output**.

For a different color change the line color (step 4), the Particles colors, the Pattern color and the Threshold light color
(and the Bloom tint). For a warmer, more "oscilloscope" look use white or green lines with less glow.
Everything that moves (orbs, wavy lines) is driven by the project loop, so the result loops when the project loops.

## Other presets

**Pixel art + CRT**: Pixelate to 180 rows, extract a 16-color palette from the result, dither it (Bayer 4x4) and send it through
CRT Display (arcade). CRT Display enlarges small pictures by a whole number so the phosphor mask has room to show.

**Game Boy handheld**: grayscale, pixelate to 144 rows, dither to the four-green Game Boy palette, then CRT Display in its
flat LCD look with a little ghosting (phosphor persistence) like the slow LCD of the original.

**VHS tape**: Analog Video (VHS preset, animated) for color bleed, tracking noise and dropouts, plus a touch of chromatic
aberration, scan lines, film grain and a vignette.

**Composite console (NTSC)**: Pixelate to 224 rows, then Analog Video (console preset) which turns dither patterns into the
rainbow fringes of a real composite cable, then CRT Display (consumer TV).

**Halftone print**: a little extra contrast and saturation, then CMYK Halftone with 8 px dots at 25 degrees.

**Scan line relief**: the same Line Displacement node as above in a cyan-on-black style with a soft bloom. Try raising the
displacement for a mountain-range look, or turn on *Occlusion* for a ridge-line plot.

**Echo trails**: Feedback Warp with ten fading echoes, each a little smaller, shifted and hue-turned. With moving footage the echoes
come from earlier frames; on a still image they are copies of it.

**Parallax from one image**: Subject Mask finds the main subject, Split Layers cuts it from the background (and fills the hole behind it),
and Parallax moves the two at different speeds in a gentle loop.

**Sprite outline + palette swap**: Pixelate, cut the subject out, draw a one-pixel dark outline around it, then swap the sprite's own
(extracted) colors for the PICO-8 palette.

**Scanned drawing clean-up**: Paper Clean (flatten light, whiten paper, fade pale guides), Despeckle (remove dust), Line Art (crisp
solid lines) and Upscale (edge-sharpened 2x). Put the **Scan** frames in through Media In.

## Morph between two clips on the beat

1. Add two **Media In** nodes and drop clip A on one and clip B on the other.
2. Add **Morph / Transition** (`transition`). Wire clip A into **A** and clip B into **B**. Pick a style: for a dither look use
   *Dither · Ordered 4×4*, *Blue-noise dissolve* or *Halftone dots grow*; *Pattern size* sets how big the dither cells are.
3. Drive **Progress** (it is also a socket) from the music: add **Envelope Follower** (`audio-level`) on your audio and wire its
   *Loudness* (or *Bass*) into a **Smooth** node, then the Smooth output into Progress. Set Envelope Follower *From* 0 and *To* 1 so a loud
   beat pushes the picture toward B and silence falls back to A. With **MIDI Trigger** (`midi-trigger`) from a drum track instead, each hit
   flicks the morph, and Smooth's attack and release shape the flick.
4. For a morph that needs no music, wire an **LFO** node (Sine, 1 repeat per loop) into Progress: A turns into B and back, looping exactly.
   **Morph / Transition (timed)** does the same with its own start, length, hold and ping-pong controls.
5. B is fitted to A's frame, so clips of different sizes work. Progress 0 is exactly A and progress 1 is exactly B in every style.

## ASCII video with terminal glow

1. **Media In** with a clip, then optionally **Color Correct** (contrast 1.15) so there is more range for the characters to show.
2. **ASCII Art** (`ascii-art`): Characters *Classic ramp*, Character width 8 px, *Match by* **Shape** (edges become `/ \ | _`),
   Color **Terminal** (green phosphor), Contrast 1.5, Glow 0.8. Raise Character width for chunkier text, or pick *Braille dots* with
   a small width for a fine, almost photographic look.
3. For a crisp export, set *Output size* to **Exact character grid**: the picture is exactly columns × font width pixels, so the
   text is pixel-perfect (the second output, *Glyph mask*, is the text shapes alone, for compositing).
4. Add **CRT Display** (Trinitron or consumer preset) after it for scan lines and a curved screen. The finished chain is the
   **ASCII terminal** preset.

## Edit several clips into one video

1. Add a **Media Timeline** (`media-timeline`, category Time). Wire each clip into its **Clips** input: a **Media In** with a video, a
   generator, or a whole effect chain: anything that produces a picture. Every new wire is added at the end of the timeline, with the
   file's own length (5 s when it is not known), so three wires already make a playable sequence. A file with sound also gets a linked
   sound clip.
2. Select the node and press **Open editor** in the inspector: a strip opens under the graph. Drag a clip to move it (also to another
   track: higher tracks are in front), drag its edges to trim, drag the corner handles to fade, **S** splits at the playhead, **Del**
   deletes, edges snap to other clips and the playhead (hold **Alt** to move freely). Double-click a clip for opacity / volume and
   exact fades. Clips that overlap on the same track cross-dissolve over the overlap.
3. Tick **Set project length** (in the strip or the inspector) so playback and export are exactly as long as the edit. The Length field
   in the transport is then locked to it.
4. For sound, wire the node's **Sound** output into an **Audio Output**; that is what you hear and what is exported with the video. Sound
   from a wired source that is not a file (a synth, for example) goes into the **Sounds** input: it is gated and faded by its clip but
   cannot be moved in time.

Only the clips visible at the current frame are evaluated, so a long edit of heavy sources costs the same as one clip.
Fit decides how clips of another shape sit in the frame (Fit inside, Fill, Stretch); the Background color shows where no clip is.

## Picture from one video, sound from another

Two Media In nodes: one supplies the picture, the other only its sound.

```
Media In (video A).Image ─► (effects) ─► Output
Media In (video B).Sound ─► (Volume, Reverb ...) ─► Audio Output
```

1. Add a **Media In** with video A and wire its **Image** into the Output (through any effects).
2. Add a second **Media In** with video B. Leave its Image unconnected and wire its **Sound** into an **Audio Output**.
3. Press play: you see A and hear B. The exported video carries B's sound; exporting the Audio Output on its own writes a
   sound file (WAV by default).

Each Media In has its own In / out trim, Start offset and Loop video, so the sound can start later or loop under a longer
picture. Video A's own sound is not in the export: with an Audio Output in the graph, only what is wired into it is exported.
To keep both, wire A's Sound into the same Audio Output as well (the wires are mixed).

## Use the app as a microphone or a camera for other programs

A web page (and the desktop app as it is today) cannot add a microphone or a camera to your computer by itself: that takes a
driver. Two free helper programs close the gap.

**Your processed voice as a microphone** (a call, a stream, a recorder):

1. Install a virtual audio cable: VB-Cable (Windows), BlackHole (macOS), or a PipeWire / PulseAudio null sink (Linux).
2. Build the sound: **Microphone** > effects (**Pitch Correction**, Compressor, Reverb ...) > **Audio Output**. On the Microphone turn
   "Hear myself" on, so its sound goes into the mix.
3. Press **Enable audio**, then in the transport set **Play to** to the cable ("CABLE Input", "BlackHole 2ch").
4. In the other program choose the cable as the microphone ("CABLE Output", "BlackHole 2ch").

The other program now hears exactly what the Audio Output plays. You do not hear it yourself while Play to is on the cable; to
monitor, use the cable's own listen / multi-output option. Play to appears in Chrome and Edge on a computer and in the desktop
app; phones and Safari cannot choose an output device. For talking live, set Pitch Correction to **Low delay**.

**Your processed picture as a camera**:

1. Build the picture: **Camera In** > effects > **Output**, and open the **Output window** (the interface-free window for a projector).
2. In OBS Studio add that window as a Window Capture and press **Start Virtual Camera**.
3. In the other program choose "OBS Virtual Camera".

## Record a live take (Recorder node)

To keep what you do live (a camera through effects, a performance with a MIDI controller, sliders moved by hand):

1. Add a **Recorder** (category Time) where the picture you want passes: before the Output for the finished look, right after the
   Camera In for the raw camera. It passes the picture on unchanged.
2. Select it and press **Record** (or the Record button in the corner of the viewer). The viewer switches to that node, playback
   starts, and the take is recorded with the sound that is playing (press Enable audio first for sound).
3. Press **Stop**: the clip is saved to Media. Use it with a Media In, or export it.

**Quality** decides how the clip is made:

- **As seen, instant** records exactly what the viewer shows. The clip is there the moment you stop, and everything you do while
  recording (sliders, a MIDI controller) is in it. It is only as smooth as the preview: when the device cannot keep up with the
  effects, the clip stutters the same way. Raise the preview scale for a sharp clip, and keep the window visible.
- **Smooth, effects after** records the camera itself (every Camera In, Phone Camera or Stream In that feeds the Recorder, inside
  groups too) at its own frame rate, which costs almost nothing, together with the sound as you hear it. The preview may stutter
  while you record; that does not matter. When you stop, the effects are rendered onto the recording frame by frame, each frame at
  the moment it was seen at, so the clip is smooth however slow the device is. The rendering takes a while (on a phone often longer
  than the take itself): the Recorder shows "Rendering 42%" with the time left and a **Cancel**. Keep the page open and on screen.
- **Automatic** (the default) is the smooth way on a phone or tablet and the instant way on a computer.

A smooth recording, in detail:

- The clip has the project frame rate and the frame of the Output (the long side at most **Clip size**), like an export. If the
  camera runs at another rate than the project, the Recorder says so while recording: set the project frame rate to the camera's
  (25 or 30) and every camera picture becomes one frame of the clip.
- The sound is the recording of what was heard (the sound wired into the Recorder, else what the Audio Output plays). It is not
  rendered again, so a microphone, a live synth or a hand on a fader sound exactly as they did.
- The raw camera clips go to Media as "Webcam raw take ..." (the first one carries the sound) and stay there with **Keep raw
  clips** on: put one in a Media In to try other effects on the same take. If the rendering fails or you cancel it, they are
  always kept, the message says where they are, and **Render again** on the Recorder makes the clip from them, with the effects
  as they are at that moment.
- The clip is rendered with the settings as they are when you stop. Changes made by hand DURING the take are not replayed as a
  performance: for that, use "As seen".
- Recorded along with the picture: motion sensors (Phone Motion and AR Camera nodes that feed the Recorder record a take for the
  clip; a project that loops gets the motion of its first pass only) and the values pictures take from live sound (Sound to
  Numbers on a microphone, for example, needs Enable audio). Not recorded: a Camera In's **Freeze** (the raw clip keeps running),
  and a live picture that is not upstream of the Recorder.
- Pausing ends the take, as does the end of a project that neither loops nor runs on. Do not move the playhead while recording.
- Up to 4 live pictures are recorded side by side; a phone is comfortable with one or two. With nothing live upstream (a video clip
  with effects) there is nothing to record separately, so the Recorder records as seen and says so: use **Export** for a smooth
  file of a clip with effects.
- Storage: a raw clip takes about 25 MB a minute at 1280 x 720 and 55 MB a minute at 1920 x 1080 (30 pictures a second), the
  rendered clip about as much again, and both are held in memory until they are saved. A take ends by itself after 30 minutes
  or 1.5 GB. On a phone, takes of a few minutes are a sensible size.
- Nothing in the project is changed: the rendering works on a copy, and the viewer goes back to what it showed.

**While recording** decides what the clock does. **Time runs on** (the default): time keeps going until you stop, so effects keep
changing instead of repeating every loop; the project plays with Loop off for the take. Movements that are a cycle by nature (a
spin, a wobble) still come round. **Loop the project**: plays as usual, repeating at the project length. A smooth recording is
rendered with the same clock, frame by frame.

**Export is always smooth.** Exporting an Output does not record the preview: it renders every frame of the project in full, one
after the other, and writes each at its exact place in time. On a slow device only the waiting is longer (the bar shows the frame
it is on and the time left); the file plays at the right speed with no frame missing.

## Go live on Twitch or YouTube (desktop app)

The desktop app can stream its output, with the sound, straight to a streaming service. No OBS.

1. Install the **FFmpeg** add-on (Plugins > Official add-ons) if it is not there yet.
2. Build the picture (for example **Camera In** > effects > **Output**) and the sound (**Microphone** > **Pitch Correction** > **Audio Output**),
   and press **Enable audio**.
3. Press **Go live** in the transport. Choose Twitch or YouTube and paste your stream key (Twitch: Creator Dashboard > Settings > Stream;
   YouTube Studio: Go live > Stream). "Other (RTMP)" takes the address of any service or server that accepts RTMP.
4. Pick a size and press **Go live**. The button turns into a red **LIVE** clock; click it for the state of the stream or to end it.

What is streamed is the Output (the viewer is only your private preview), fitted into the chosen size with black bars where the shape differs, so press play and
keep the app window visible (a minimised window stops drawing). The stream key is used only by FFmpeg on your computer and is
stored only if you tick "Remember the key". If the dialog says the computer is not keeping up, choose a smaller size or a lower
bitrate. The web version cannot go live: a web page is not allowed to open the kind of connection streaming services use.

## Weave several clips frame by frame

Add a **Frame Interleave** (`frame-interleave`, category Time) and wire two or more videos into **Sources**; the wire order is the order of the sources (reorder the wires like layers). Only the one source that the current frame needs is evaluated, so the node costs one source evaluation per frame (two with Blend) and, with Blend 0 and sources of the project's size, no GPU pass at all: it hands on the picture it pulled. It has no sound: take that from one source or from a Media Timeline.

"v2f3" below = source 2, its frame 3. These are the first 12 output frames (they are the node's tests, word for word).

**Alternate** (mode *in-step*): output frame n shows source (n mod count) at its own frame n. The length is unchanged; each source is seen every Nth frame.

| sources | frames 1 to 12 |
| --- | --- |
| 2 | v1f1 v2f2 v1f3 v2f4 v1f5 v2f6 v1f7 v2f8 v1f9 v2f10 v1f11 v2f12 |
| 3 | v1f1 v2f2 v3f3 v1f4 v2f5 v3f6 v1f7 v2f8 v3f9 v1f10 v2f11 v3f12 |
| 5 | v1f1 v2f2 v3f3 v4f4 v5f5 v1f6 v2f7 v3f8 v4f9 v5f10 v1f11 v2f12 |

**Every frame of every source, longer** (mode *every-frame*, Timing *Make it longer*): nothing is skipped, the result holds the frames of all sources combined, so it is N times as long. Tick **Set project length** and fill in **Source length** (filled in for you from the first wired Media In) to make the project that long.

| sources | frames 1 to 12 |
| --- | --- |
| 2 | v1f1 v2f1 v1f2 v2f2 v1f3 v2f3 v1f4 v2f4 v1f5 v2f5 v1f6 v2f6 |
| 3 | v1f1 v2f1 v3f1 v1f2 v2f2 v3f2 v1f3 v2f3 v3f3 v1f4 v2f4 v3f4 |
| 5 | v1f1 v2f1 v3f1 v4f1 v5f1 v1f2 v2f2 v3f2 v4f2 v5f2 v1f3 v2f3 |

**Every frame, keep the length** (Timing *Keep the length*): every source shows the same moment within a cycle and time moves at normal speed. This differs from the alternate mode: there source 2 shows frame 2 where here it shows frame 1.

| sources | frames 1 to 12 |
| --- | --- |
| 2 | v1f1 v2f1 v1f3 v2f3 v1f5 v2f5 v1f7 v2f7 v1f9 v2f9 v1f11 v2f11 |
| 3 | v1f1 v2f1 v3f1 v1f4 v2f4 v3f4 v1f7 v2f7 v3f7 v1f10 v2f10 v3f10 |
| 5 | v1f1 v2f1 v3f1 v4f1 v5f1 v1f6 v2f6 v3f6 v4f6 v5f6 v1f11 v2f11 |

**Pattern**: one number per source, how many frames in a row it holds per cycle (empty = 1 each; a list of the wrong length or a bad number falls back to 1 each and the node says so).

| case | frames 1 to 12 |
| --- | --- |
| 2 sources, pattern 2,1, alternate | v1f1 v1f2 v2f3 v1f4 v1f5 v2f6 v1f7 v1f8 v2f9 v1f10 v1f11 v2f12 |
| 2 sources, pattern 2,1, longer | v1f1 v1f2 v2f1 v1f3 v1f4 v2f2 v1f5 v1f6 v2f3 v1f7 v1f8 v2f4 |
| 2 sources, pattern 2,1, keep length | v1f1 v1f2 v2f1 v1f4 v1f5 v2f4 v1f7 v1f8 v2f7 v1f10 v1f11 v2f10 |
| 3 sources, pattern 1,1,3, alternate | v1f1 v2f2 v3f3 v3f4 v3f5 v1f6 v2f7 v3f8 v3f9 v3f10 v1f11 v2f12 |
| 3 sources, pattern 1,1,3, longer | v1f1 v2f1 v3f1 v3f2 v3f3 v1f2 v2f2 v3f4 v3f5 v3f6 v1f3 v2f3 |
| 3 sources, pattern 1,1,3, keep length | v1f1 v2f1 v3f1 v3f2 v3f3 v1f6 v2f6 v3f6 v3f7 v3f8 v1f11 v2f11 |

**Hold** shows each step for that many frames (shoot on twos), after the pattern; **Start offsets** (frames, one per source) move a source in time.

| case | frames 1 to 12 |
| --- | --- |
| 2 sources, hold 2, alternate | v1f1 v1f2 v2f3 v2f4 v1f5 v1f6 v2f7 v2f8 v1f9 v1f10 v2f11 v2f12 |
| 2 sources, hold 2, longer | v1f1 v1f1 v2f1 v2f1 v1f2 v1f2 v2f2 v2f2 v1f3 v1f3 v2f3 v2f3 |
| 2 sources, hold 2, keep length | v1f1 v1f1 v2f1 v2f1 v1f5 v1f5 v2f5 v2f5 v1f9 v1f9 v2f9 v2f9 |
| 3 sources, hold 3, longer | v1f1 v1f1 v1f1 v2f1 v2f1 v2f1 v3f1 v3f1 v3f1 v1f2 v1f2 v1f2 |
| 2 sources, pattern 2,1, hold 2, longer | v1f1 v1f1 v1f2 v1f2 v2f1 v2f1 v1f3 v1f3 v1f4 v1f4 v2f2 v2f2 |
| 2 sources, offsets 0,2, alternate | v1f1 v2f4 v1f3 v2f6 v1f5 v2f8 v1f7 v2f10 v1f9 v2f12 v1f11 v2f14 |
| 2 sources, offsets 0,3, longer | v1f1 v2f4 v1f2 v2f5 v1f3 v2f6 v1f4 v2f7 v1f5 v2f8 v1f6 v2f9 |

A source past its length starts over (**Loop sources**, on by default; the length is *Source length*, or the project length when that is 0) or stays on its last frame.
**Blend** above 0 mixes each picture with the previous one (one more source evaluation and one pass per frame). **Fit to frame** is for sources of other sizes
(Fit inside is the default; sources that already have the frame size are never copied).
With Loop on, the project length should be a whole number of cycles (cycle = sum of the pattern x hold); otherwise the last cycle is cut and the node's summary says
"cycle of 5 does not divide 96 frames".

## More presets

**ASCII terminal**: Color Correct, then ASCII Art in green terminal colors with glow.

**Dither morph (two clips)**: two empty Media In nodes (A and B) feed Morph / Transition in an ordered-dither style; an LFO node drives
its Progress with one smooth A to B to A cycle per loop.

## Video feedback and time tricks

Time nodes ask their input for other frames, so they need moving footage (a still picture comes back unchanged and costs nothing). Costs below are per
frame while playing forward.

- **Tunnel / trails (Feedback, Time)**: Media In, then Feedback with Zoom 1.03, Turn 2 deg, Hue shift 4, Gain 0.93, Memory 30. The trail is a bounded fold over
  Memory to twice Memory frames (so any frame renders alone and a looping project loops); playing forward the previous result is reused: 1 pass and 1 input
  evaluation per frame. After a jump in time the first frame replays up to 2x Memory frames. Wire a noise image to Warp to make the trail wobble.
- **Slit scan (Slit Scan, Filter) / Time Displace (Time)**: every row shows a different moment, or a map picture chooses the moment per pixel (black = now, white =
  Range seconds away). A horizontal gradient map gives a column scan, noise gives ghostly melting time. N slices = ceil(N / 8) passes and one input
  evaluation per distinct frame, never more than the frames in the range.
- **Optical Flow (Detect & Track)**: outputs `flow` (rg = motion as a fraction of the picture per frame, right and down positive; use it with any node that reads
  an image as a displacement) and a color wheel (hue = direction). About 11 small passes at half resolution; lower Flow resolution to make it cheaper.
- **Motion Smear (Time), the datamosh look**: Media In straight into Motion Smear, New key frame every 24, Block size 16, Bleed 1.2. Each key frame is held and then
  dragged along the clip's measured motion, so shapes bleed and melt until the next key frame. Choose a refresh interval that divides the loop length
  so the loop seam lands on a key frame. Wire a second clip to Held frame to drag that picture along the first clip's motion.
- **Codec Datamosh (Filter), the real datamosh**: Motion Smear and Datamosh imitate the look live; this one compresses the picture with a real video
  codec (H.264; VP9 where the browser has no H.264 encoder), damages the compressed stream and decodes it again, so the blocks and smears are the codec's own.
  It cannot be calculated live: until you press **Mosh** in the inspector the picture passes through unchanged; afterwards the stored result plays and the
  nodes before it cost nothing. Classic cut mosh: two clips after each other (Media Timeline, or a Switch) into Codec Datamosh, Damage = Remove key frames,
  Remove keys = At cuts, then Mosh. The second clip's motion now drags the first clip's picture around. The panel says how many cuts were found; raise Cut
  sensitivity if it found none, or list the frames by hand (a dissolve is not a cut). Bloom: Damage = Both, Bloom starts = After each removed key, Bloom
  repeats 12 to 40: the first motion of the new shot is applied again and again and the picture smears in that direction. Key frame every 48 lets the
  picture heal twice a loop of 96 frames. Compression towards 1 and a smaller Longest side give coarser blocks. Change a setting and the node says it is
  out of date and keeps showing the old mosh until you press Mosh again. An export asks for the mosh first if it is missing or out of date.

## Fall into a logo forever (Infinite Zoom)

A black logo that contains a smaller copy of itself in its hole, forever, with a different color on each pass, falling in a perfect loop.

1. **Media In** (your logo with transparency, or a drawing: put it through **Recolor** in Ink mode first so the paper becomes transparent).
2. **Infinite Zoom** after it. Set **Next center** to the middle of a hole or counter of the logo (drag the Center until the little copy lands inside it)
   and **Copy scale** so that copy fits inside that hole (the lens of an O: about 0.55; the loop is clean for any picture, but the tunnel looks best when the copy fits).
3. **Recolor each level**: Fill. Edit **Level colors** (the palette) to the colors you want; level 1 takes the first color, level 2 the second, round and round.
   Wire a Palette Extract node into the Level colors socket to take them from another picture.
4. **Levels per loop**: set it to the palette length (4 colors, 4) so colors loop too. With **Colors stay with each copy** off, the colors belong to the depth on
   screen instead and any whole number loops. Add **Turn per level** (e.g. 20) and **Spiral twist** (1) for the spiral fall; **Fade per level** darkens the deep end.
5. Optional: wire a second picture into **Inner picture** to morph into it as it falls; put **Array** (Infinite grid, brick offset, Scroll X/Y, Hue shift per copy) behind it as a
   self-recoloring wallpaper, or **3D Array** (Tunnel, Travel 2, Depth fog, Color steps follow: depth) for cards flying at you.

Cost: Infinite Zoom is one pass whose work is the levels still visible; Array and Kaleidoscope are one pass whatever the copy count; 3D Array is one instanced draw.

## 3D from pictures, blobs and materials (Image to 3D, SDF 3D, Material, Deform)

**A pixel-art sprite as a chunky voxel object.** Pixelate a picture (or use a sprite with transparent background) and wire it into **Image to 3D**. Pixel art keeps its
art grid, so the silhouette is traced pixel by pixel: every wall takes the color of the pixel at that edge (*Side walls: Edge pixels*), holes stay holes. Thickness 0.4-0.6,
a slow *Spin Y* of 1 turn per loop, **Soft shadows** and **Ambient occlusion** on, *Cel shading* for the console look. *Quality: High* when it is for export.

**A logo as a coin or a card.** Wire the logo into **Image to 3D** (*Edge style: Smooth*), thickness 0.15, and a **Back image** so the other side shows its own picture.
For embossing, wire a depth map (a blurred copy of the logo, or a gradient) into **Depth map** and raise **Relief** to 0.2-0.4: the front is displaced, the walls follow.
*Side walls: Edge pixels, darkened* gives a metal rim; add a **Material** (Metal) for the shine.

**A vase from a drawing.** Draw (or cut out) half a bottle, set **Mode: Lathe**: the silhouette is spun around the vertical axis. Wire a texture into **Side image** and set
*Side walls: Side image* to wrap it around.

**A liquid blob that morphs.** **SDF 3D** with two or three spheres, shape 2 and 3 *Union* with Smoothness 0.5-0.8: metaballs with blended colors. **Gooeyness** scales every
blend at once, so one number wired to sound makes the whole blob more or less liquid. Move shape 3's Y with **LFO** (sine, whole cycles) to make it orbit. For a morph between
two forms turn on *Morph 1 to 2* (sphere into box, say) and animate **Morph amount** with a **Keyframes** node. A 2D logo or a tracked mask wired into **2D shape**
becomes an extruded shape of its own (set a shape to *2D picture*) that blends smoothly with the primitives.

**An endless world.** One rounded box, **Repeat X/Y/Z** with spacing 1.5-3, a **3D Camera** with *Dolly* motion: the camera flies through copies that never run out. *Mirror* and
*Kaleidoscope* turn one shape into a pattern. Cost is the number of march steps, so keep *Quality: Normal* and few shapes.

**Wobble, melt, explode.** The **Deform** group on 3D Object, Image to 3D and SDF 3D: *Noise displace* 0.15 with *Noise animation* 1 cycle makes the surface crawl in a perfect loop;
*Melt* sags it, *Twist/Bend/Taper* shape it, *Morph to sphere* inflates anything into a ball, *Explode* splits it into blocks that fly apart and (with *cycles* 1) reassemble.
Wire a picture into **Displace map** to push the surface by brightness. *Low-fi vertices* snaps geometry to a coarse grid for the early-3D-console look. All amounts are
sockets: wire audio loudness into *Noise displace* and it pulses with the music.

**Materials.** **Material** makes a surface look (matte, clay, plastic, metal, glass, toon, emissive, hologram, matcap, wire grid) from a color, roughness, rim light and optional
pictures: color map, normal map, roughness map, emission map, matcap, a 360° environment for reflections. Wire its output into the **Material** input of 3D Object, Image to 3D
SDF 3D, a custom model (an imported .glb / .gltf / .obj uses the model's own UVs for color and normal maps and falls back to triplanar projection when it has none), 3D Array (every card is lit with its own
normal and the Material's normal map; the light is set on the node) or **Material 2D** (below); one Material can feed several nodes. Glass refracts a picture wired into *Background*. Hologram scanlines move in whole
cycles per loop. Without a Material connected, the 3D nodes look exactly as before.

**Fog and depth of field.** Every 3D node has a **Depth** output: distance from the camera (in scene units) in all three color channels, alpha 1 where the object is. Feed it to a
**Gradient Map** or **Levels** to turn it into a mask, then blur or fade the picture with it. It is only rendered when something is wired to it.

Cost (1920x1080, headless GPU, default settings, warm shader): 3D Object about 2 ms; Image to 3D 6-8 ms (about half is the 10-pass silhouette field); SDF 3D with two spheres about
4 ms, 8 spheres about 9 ms; shadows add 3 ms, noise displacement 4 ms, High quality about doubles, an infinite 3-axis repeat is the most expensive thing here (about 20 ms).

## Materials on flat pictures (Material 2D, Normal Map, Displace)

**Make a flat logo look like metal.** Put the logo on a transparent background (any color, black is fine), add **Material 2D** (Stylize) and wire a **Material** node (*Metal*) into its Material input.
The logo's transparency is the object: it gets a rounded bevel (*Bevel width* 10-30 px, *Bevel profile* Round, Chisel, Pillow or Flat with edge) and real lighting from the Material: the top of the bevel reflects the sky,
the bottom the ground, with a highlight from the light you aim with *Light angle* and *Light height*. Gold = Metal with a gold color; Plastic, Clay, Glass, Toon, Hologram and Wire grid (contour lines of the height) work the same way.
*Color from: Automatic* uses the Material's color when one is wired (so a black logo becomes chrome) and the picture's own colors when none is. Wire a picture into **Environment** to reflect your own scene; **Fill light**, **Light color** and a
soft **Shadow** (small distance = contact shadow, large = drop shadow) finish it. *Light sweep* 1 circles the light around the logo once per loop; nothing animates by default. The bevel needs one jump-flood distance field per
render (about 11 small passes, roughly 3 ms at 1920x1080 for a re-lit still or a new video frame; *Field detail: Draft* is cheaper); sliders never compile anything.

**Lit pixel sprites.** Pixelate the sprite (or use a sprite that carries a pixel grid) and wire it into **Material 2D**: lighting is computed per art pixel, so edges stay crisp. Turn on *Posterize light* with 3-4 *Light steps* for the
console look (a "pixel bevel"), keep *Bevel width* around 1-2 art pixels, and use *Surface shape: Brightness* with *Fine detail* to light the sprite's own shading. For game assets or hand-lit looks, make the normals first:
**Normal Map** turns the sprite (brightness), its silhouette (*Height from: Shape bevel*) or a height picture into a normal map, per art pixel, with *Tilt directions: 8 directions / 4 directions* for clean sprite normals. Wire it into the
**Normal map** input of Material 2D (or of a Material node) and the light follows the relief. *Green channel* picks OpenGL (Y up, what Material 2D and most tools use) or DirectX (Y down); a map that looks lit from the wrong
vertical side needs the other one. Material 2D also outputs the normal map and height it used (only rendered when something is wired to them).

**Refract footage through a shape.** Wire the footage into Material 2D's **Background** (and into the Material node's Background if you like), put the shape (a logo on transparent) into Image, and use a *Glass* Material. Inside the shape
the footage shows through, bent by the bevel (*Refraction* on the Material, *Depth* and *Bevel profile: Pillow* on Material 2D). For other bends use **Displace**: its *Brightness slope* mode pushes pixels along the slope of any picture (wire
Material 2D's **Height** output into it for a lens), *Red and green* is the classic displacement map (mid gray = no move), *Normal map* uses the tilt of a normal map, and *Optical flow* moves pixels along the motion of an Optical Flow node.
*Prism split* separates the color channels for a glassy fringe, *Map scroll* slides the map in whole cycles for heat haze, and on pixel art *Snap to art pixels* keeps every move a whole number of art pixels.

## Steer a 3D object and the camera with your phone

Needs the phone link (see `docs/LIVE_INPUT.md`): the desktop app, or `npm run dev:lan`.

1. Add a **Phone Motion** node and press **Link a phone** in its inspector; scan the QR code. On the phone press **Start motion**. The panel shows a small cube that follows the phone.
   Hold the phone upright the way you will use it and press **Recenter**.
2. Add a **3D Object**. Wire Phone Motion's **Object rotate X / Y / Z** into the object's **Rotate X / Y / Z** (the sockets next to each slider). The object now copies the phone's orientation.
   One wire instead of three: drag Phone Motion's **Object rotate XYZ** output (at the bottom of the node) onto the 3D Object and pick **Rotate XYZ**. The same works for **Position XYZ** into **Move XYZ**.
   A number wired into one of the three (say Rotate Y) still wins for that one.
   If an axis feels mirrored tick **Invert X / Y / Z** on Phone Motion.
3. To look around a scene instead: add a **Phone 3D Camera Rig**, wire **Yaw / Pitch / Roll** from Phone Motion into it and its **Camera** output into the 3D Object's **Camera** input. Turn on **Orbit mode** to swing
   the camera round the object with the phone, **Lock roll** to keep the horizon level.
4. Move through the scene: wire **Position X / Y / Z** into the rig's **Move X / Y / Z** and set *Units per meter*. With nothing else on, position comes from the touch pad: tick **Touch pad** on the phone and drag with two fingers.
5. Record it: press **Record motion** in the inspector, play the move, press **Stop**. The node switches to **Source: Recorded take**, so the move plays back without the phone and exports exactly. Raise
   **Take smoothing** (with **Keep fast moves**) to calm a shaky take and press **Smooth take** to keep it.

## A 3D object that stays put in the room (phone or tablet)

Open the app on the phone itself (Android Chrome, or Safari on iPhone / iPad). No second device is needed.

1. Add a **Camera In**: on a phone it opens the back camera. Allow the camera.
2. Add an **AR Camera**. Its inspector shows **This device's motion**; on iPhone and iPad press **Allow motion sensors** and answer the question (Android asks nothing). The small cube follows the phone.
3. Add a **3D Object** and wire **AR Camera > Camera** into its **Camera** input (the object is drawn on a transparent background).
4. Add a **Merge**: the Camera In is the background, the 3D Object goes on top. View the Merge.
5. Hold the phone upright, point it where the object should be and press **Recenter**. Turn around: the object stays where it was, and comes back when you look there again.
6. If the object slides against the camera picture while you turn, change **Field of view** (about 40 for wide video, about 52 for 4:3) until it sticks. Lower **Smoothing** if it trails behind.
7. **Distance** moves the object nearer or farther; **Eye height** above 0 puts it lower, as if it stood on the floor.
8. To export: press **Record motion** on the AR Camera and record the camera picture in the same go (the Camera In's Record button, or a Recorder node). Then use the recorded clip instead of
   the live Camera In and set the AR Camera's **Source** to *Recorded take*.

It follows turning only: if you walk, the object walks with you. More of the phone's sensors as numbers (tilt, shake, jolt, gravity, compass): add a **Phone Motion** node; on a phone it reads
this device too. Wire **Gravity X / Y** into an object's position to make it fall towards the low side of the screen.

## An object standing on a marker (walk round it)

The AR Camera above follows turning only. For an object that is really anchored, so you can walk round it, come close and step back, use a printed marker. The start screen has this graph
ready: **An object standing on a marker** (3D).

1. Add a **Marker Camera** (Detect & Track). In its panel choose a size and press **Print marker**. Print the PDF at 100% (actual size, not "fit to page") and lay the sheet flat on a table
   or the floor. No printer: on a tablet or a second phone add an **Tracking Marker** node, view it full screen and lay that device down.
2. Add a **Camera In** (on a phone it opens the back camera) and wire it into the Marker Camera's **Picture in**.
3. Add a **3D Object**. Wire **Marker Camera > Camera** into its **Camera** input and **Marker Camera > Picture** into its **Size from**.
4. Add a **Merge**: **Marker Camera > Picture** is the background, the 3D Object goes on top. View the Merge.
5. Point the camera at the marker: the object stands on it. Walk round it. The paper is the ground of the scene: x is the marker's right, z is where its top edge points, y is up, so the
   object's **Move X / Y / Z** place it on and above the paper. **Object size** scales the scene against the marker (at 1 the black square is 2 scene units wide). **Floor height** is the
   height of the paper in the scene: the default suits the standard cube; a ball needs -0.95.
6. If the object leans or slides as you move round, change **Field of view** (about 40 for wide video, about 52 for 4:3) until a tall object stands straight from every side.
7. Turn on **Show what is found** to see what the node sees: a green outline with a yellow dot on the marker's top-left corner, the three axes, and a red rim when the marker is not found.
8. When the marker is covered or leaves the picture the object holds for a moment and then fades or hides (**When lost**). For a soft fade wire **Found** into the Merge's **Opacity**.
9. Hide the marker under the object with **Cover the marker**, or lay a picture flat on it: wire any picture into **Flat picture** and merge the **Flat picture on marker** output over the
   camera picture.
10. To export: record the camera picture first (the Camera In's Record button), put the recorded clip in place of the Camera In and press **Analyze clip** on the Marker Camera. The export is then
    exactly what the viewer shows. The same works for any clip filmed with the marker in view.

Tips: a larger marker and good, even light give a calmer object; the marker should be at least a tenth of the picture wide. Glossy paper and screens at full brightness can reflect or bloom:
matte paper is best. Several markers in view: pick one by number with **Marker**.

## Gaussian splats (Gaussian Splat, Image to Splats)

**View a scan.** Import a `.ply` from a 3D Gaussian Splatting trainer (or a `.splat` file; compressed `.ply` / `.spz` are not supported) into the library, add a **Gaussian Splat** node and choose the file in its *Splat file* field. *Fit to view* centers and scales the scan (floaters are
ignored). Many scans are upside down: *Which way is up* is **Automatic** (a guess: a note in the file, else the ground plane of a flat scene, else the trainer's y-down frame); pick *Y points down* or *Z points up* if it is wrong. Wire a **Camera** (orbit with *Motion: Orbit around*, 1 cycle) for a
perfect turntable loop, or use *Spin Y* on the node itself. Remove floaters with **Crop** (box or sphere, keep inside or outside) and **Min opacity**.

**Chunky pixel-art splats.** *Splat shape: Square* (screen-aligned squares) or *Sharp* (hard ellipses), *Splat size* 1.5-3, then **Pixelate** and **Quantize** after it. Few, big squares read as voxels. *Blending: Draft* gives a flat, unsorted look.

**Fast or exact.** *Blending: Sorted* is exact and is re-sorted only when the camera moves (about 25 ms per frame at 1 M splats, a few ms for typical scans; a still camera costs nothing extra). *Draft* has no sort and is a little off in dense areas; *Automatic* uses Sorted for export and still
preview and Draft only while playing at a reduced proxy. *Max splats* keeps the largest, most opaque splats (the same ones every time). Memory is about 100 bytes per splat.

**Soft 2.5D parallax from any photo.** Wire a picture into **Image to Splats** and a **3D Camera** into its *Camera (view)*: a slow *Dolly* or *Orbit* of a few degrees gives a painterly parallax move. With no depth the shape is a GUESS (default: a dome bulging at the center); for real relief wire a depth
map (from a depth-estimation tool, or hand-painted: white = near) into **Depth** and set *Near / Far distance* (the further apart, the stronger the parallax). **Edge break** (0.4-0.7) shrinks or drops the splats that would smear across a depth jump; 0 shows the full rubber-sheet look.
*Splats across* 640 (about 230,000 splats) is instant; video works every frame because the splats are made on the GPU from each frame and need no sorting.

**Parallax from a 3D render with its exact depth.** **3D Object** (or **SDF 3D**, **Image to 3D**) has a **Depth** output. Wire its **Image** into Image to Splats' *Picture* and its **Depth** into *Depth*, set *Depth picture is: From 3D nodes*, wire the SAME **Camera** into the 3D node's *Camera* and into
Image to Splats' *Capture camera*, and wire a second **3D Camera** (orbiting, or any move) into *Camera (view)*. You now fly around a single render, with exact depth, without re-rendering the 3D scene; the further the view moves from the original, the more of the missing back side shows.

**Depth of a splat scene.** Gaussian Splat's **Depth** output (alpha-weighted distance along the view ray, the same encoding as the 3D nodes) feeds **Gradient Map** / **Levels** for fog and depth-of-field masks, exactly like the Depth of 3D Object.

Cost (1920x1080, headless GPU, warm): Gaussian Splat 100k / 500k / 1M splats sorted with the camera still 2 / 9 / 14 ms, with the camera moving (re-sort every frame) 4 / 19 / 33 ms, Draft 2 / 14 / 14 ms. Image to Splats at the default 640 across (230,400 splats) about 2 ms,
921,600 splats about 3 ms, with the Depth output about 4 ms. Parsing a 1 M splat `.ply` (65 MB) takes about 0.35 s once per file.

## Scan a scene from a phone video (Splat from Video, desktop app)

1. Film a **20-60 second walk around a still, textured subject**: slow and steady, the camera always moving sideways (not just turning),
   plenty of light, no zoom, locked exposure if your phone allows. Import the clip.
2. Install **COLMAP** and **Brush** once in Plugins > Official add-ons (large downloads; nothing is fetched until you press Install).
3. **Media In** > **Splat from Video**. Leave *Frames* at 80, *Quality preset* at **Draft** for a first look, press **Reconstruct** in the
   inspector. The clip keeps playing while COLMAP and Brush run (Draft: a few minutes on a recent graphics card).
4. Fly through it: wire a **3D Camera** into the node's *Camera* (orbit, dolly), or use *Spin Y*. Crop floaters with **Crop** and **Min opacity**.
5. **Match-move:** wire the node's *Solved camera* output into another 3D node's *Camera* (3D Object, SDF 3D, Gaussian Splat) and composite it
   over the original clip with **Merge**: the 3D object stays glued to the filmed scene. Wire it into the node's own *Camera* to see the
   reconstructed scene from the original camera move.
6. Happy with the cameras but want more detail: set *Quality preset* to **Normal** or **High** and Reconstruct again; with *Keep poses* on the
   camera solving is skipped.

Anything upstream applies before reconstruction (a Crop, a color grade, a stabilizer), and a **photo set** works too: choose the photos in
*Photos* instead of wiring a clip. What fails and why: docs/SPLATS.md.

## Give a photo depth (Depth from Image)

**Give a photo depth.** Wire a picture into **Depth from Image**, then wire its **Depth** output into **Image to Splats** (*Depth*), **Defocus** (*Depth*), **Depth Slice** (*Depth map*) or **Image to 3D** (*Depth map*, with *Relief* above 0). It is a fast guess made from cheap cues, not a measurement: white = near, black = far, the same convention every depth consumer reads, so nothing needs inverting. In Image to 3D, *Depth jumps: Cut* leaves a gap between a near thing and what is behind it (put a picture behind to fill it); *Join* makes one solid block with a slope, right for coins and logos.
Start with a **Look** (Portrait, Landscape, Room, Graphic, Moving camera, Flat with subject), then dial the cue sliders (0 = off; they are relative weights). Wire **Preview** (a colored near / far tint over the picture) to see what it decided. In **Image to Splats**, set *Near / Far distance* 3.5 / 5.5 and a slow camera move: the subject and the foreground now slide against the background instead of bending as one sheet.
Fix mistakes by hand: paint a **Roto Paint** over what should be nearer and wire it to *Nearer paint* (or over what should be farther into *Farther paint*); its brush softness is the falloff. For video turn **Stabilize** on (the range is measured once, at *Analyze at*, so it never flickers) and, for a moving camera over a still scene, wire an **Optical Flow** node into *Flow* and raise *Motion*.
A distance picture from a 3D node (its **Depth** output) is a different convention: put it through **Depth Remap** (*3D distance to depth map*) before it goes into Defocus, Depth Slice or Image to 3D. Image to Splats reads it directly with *Depth picture is: From 3D nodes*.

## A neural style transfer transition (AI Style Transfer)

**Shot A repainted in the style of shot B, melting into B.** Wire the outgoing shot into **AI Style Transfer** (*A (from)*) and the incoming shot into *B (to)*. This is the real thing, a neural network (AdaIN, MIT) that runs on your own computer, nothing uploaded; **Style Melt** is the instant imitation without a network and takes the same two wires. The model is a one-time download of two files, 27 MB together: press **Download the model** in the node's panel (or open **Plugins**, **AI models**). Nothing is fetched until you do.
Choose **Driven by**: *A to B over the loop*, *A to B and back* (loops by itself), or *A part of the project* with **Start %** and **Length %** (A before it and B after it stay untouched, at full quality and for free). It follows the project's frames; it cannot be wired to a number, because it is rendered ahead.
Press **Render** once. The network is far too slow to run while playing, so every frame of the transition is painted in a job and stored with the project; until then the node shows a plain dissolve with the same timing. The panel shows progress and the time left, and says so when settings or the shots before it changed afterwards (it never restarts by itself). What happens in a frame: B's colours and brush texture arrive first, then A's shapes melt into B's, and at both ends the painting gives way to the real pictures, so the first frame is exactly A and the last exactly B.
**Look** decides how far it goes. *Painterly*: A only gets B's colours and brush texture (AdaIN) and stays itself, the mildest. *Material*: every small piece of the picture is replaced by the most similar piece of the other picture (style swap), so it is built from that picture's material. *Hallucination* (the default for a new node): the same, put through the network twice and with the pieces wandering from frame to frame, about three times slower. *Custom* shows the parts: **Material**, **Piece size**, **Style strength** (above 1 overdoes it), **Passes**, **Crawl**. **Texture size** looks at the other picture at half or double size, for a fine swarm or big pieces. Projects made before looks existed keep *Painterly*.
**For the strong, hallucinatory version wire a third picture into *Style (material)***: a strongly textured still (feathers, eyes, scales, cells, a painting). A and B are then both rebuilt from it in the middle of the transition: A, the style's dream, B. A smooth photo as B has little material to give, so without a Style picture the strong looks stay murky. With **Driven by: Held, no transition** (or with nothing wired to B) the node repaints A on every frame of the project, as a plain effect. This is feed-forward style transfer on one layer of the network; it gets into the territory of the optimised style transfer of music videos around 2017 (pieces of the style picture swarming over the shot) but it is not that method, and its strokes are softer.
**Longest side** is the size of the painting (it is enlarged to the frame afterwards): 512 is one square of the network for a 16:9 frame, 768 and 896 are two squares, twice the time, with finer strokes. **Steady** blends each painted frame with the one before, because the network repaints every frame from nothing and the strokes flicker; high values calm it but fast motion leaves a smear. **Painting** and **Ends fade** act on the stored result and cost nothing: how much of the painting is shown in the middle, and how long it takes to appear and to give way.
Cost, measured: one square is three runs of the network (five with *Hallucination*, plus about half a second of matching). On a processor without WebGPU that is about 5 s per frame with four threads and about 15 s per frame in a browser tab without threads (double for two squares); a 2 second transition at 24 fps is 48 frames. With WebGPU it is far faster; a phone is slower. Try a short *Length %* first. The command line cannot run the model: it uses the stored result, or stops with the list of processes an export still needs.

## Real depth for a clip (AI Depth)

**Cut out a chosen subject (AI Mask).** Wire a picture or clip into **AI Mask**, select the node and tap the thing you want in the viewer: a green dot marks it and the cutout is tinted blue. Missed a part? Switch **Include points** to Remove (or hold Alt) and tap what should not be included; tap a dot to delete it. Wire **Mask** into **Mix**, **Layer** or **Cutout**. On a clip press **Track subject through clip**: it follows the subject forwards and backwards from the frame you tapped on. It is a neural model (SlimSAM, Apache-2.0) that runs on your own computer, nothing uploaded; a one-time 21 MB download from the node's panel (or Plugins, AI models). To let the computer guess the subject by colour instead, use **Subject Mask**.

**Real depth for a clip.** **AI Depth** is the measured-looking sibling of Depth from Image: a small neural model (Depth Anything V2 Small, Apache-2.0) that runs on your own GPU, nothing uploaded. It needs a one-time 50 MB download: open **Plugins**, find **AI models**, press **Download** (or press **Get the AI model** in the node's panel, which opens the same place). Nothing is fetched until you do.
Wire the picture or clip into **AI Depth** and its **Depth** output into **Image to Splats** (*Depth*), **Defocus** (*Depth*), **Depth Slice** (*Depth map*) or **Image to 3D** (*Depth map*). The output convention is exactly Depth from Image's (white = near), so it is a drop-in, and until the model has run the node shows the quick Depth from Image guess so the graph keeps working.
Press **Estimate depth** once. It walks the clip, shows progress and the time left, and keeps the depth steady from frame to frame: the model's numbers float in scale and offset for every frame, so each frame is fitted onto the previous one on the pixels that did not change, and one range maps the whole clip to 0 to 1. The result is stored with the project (16 bit, no banding in Defocus) and used by exports; editing the picture before it, or *Model size*, *Every N frames* or *Smoothing in time*, makes it stale (it says so; nothing restarts by itself). *Near level*, *Far level* and *Invert* act on the stored depth and cost nothing.
For a long clip set **Every N frames** to 2 to 4: the model runs on every Nth frame and the frames between are blended. **Model size** 392 is fastest, 518 is what the model was trained at, 700 adds a little fine detail. **Smoothing in time** blends neighboring frames and backs off where a pixel changes fast; it has no motion tracking, so a fast-moving object is simply not smoothed. A still picture costs one model run.
In **Image to Splats** set *Near / Far distance* 3.5 / 5.5 and move the camera slowly: with real depth the foreground slides against the background. Speed on an RTX 3080: about 40 ms per frame at 518 on the GPU, about 3 s per frame on the processor if the browser has no WebGPU (the job says so). The command line cannot run the model: it uses the stored result, or stops with the list of processes an export still needs.

## Keep the look of the playback preview (Render Scale)

While a heavy graph plays, RSMPS renders the WHOLE graph at a lower resolution (the viewer shows "Preview 25%") and enlarges it. Effects are computed on fewer pixels, so the picture comes out softer and grainier than the export,
and sometimes you like it better. To keep that look in the export:

1. Play the project until the toolbar says e.g. **Preview 25%** (or just press the button: with the preview at 100% it uses the last preview scale you saw, else 25%).
2. Press **Keep this look** in the viewer toolbar. A **Render Scale** node (Transform) appears right before the Output (or after the viewed node, if it is not an Output), set to that percentage with the **Smooth** filter. One undo step; pressing it again only changes the percentage.
3. Export as usual. A 4K project stays 4K: everything before the node is rendered at the lower resolution (about scale squared as much work), then enlarged back to the full frame. Raise **Render at** for a finer look, choose **Sharp pixels** for hard blocks or **Soft** for a gentler enlarge.

- **Render at** is a share of the full resolution (presets 100, 75, 50, 33, 25, 12.5; any value from 5). 100% does nothing.
- **Match preview**: during playback at a coarser proxy the node does not go finer than that proxy, so it stays fast; paused and in exports you always get exactly the percentage. Switch it off to see the exact export look while playing (slower).
- **Mix** blends with the true full-resolution picture (the graph is then rendered twice).
- Two Render Scale nodes in a row do not multiply: the coarser one wins.
- **Full res** (Shift+R) in the viewer renders just the current frame at full quality, to check details without leaving the preview; it goes away when you change frame, edit, or press play.

## Captions for vertical video (Subtitles)

The **Subtitles** node (Generate) turns an `.srt` / `.vtt` file, or lines you type, into a caption overlay on a TRANSPARENT picture the size of the project. It is a normal picture, so anything can follow it.

1. Drop the `.srt` / `.vtt` onto the graph (a Subtitles node appears with the file), or add **Subtitles** and type one caption per line in *Text*. A line can start with `[1.5-3.0]` (seconds or m:ss.s); lines without times share the project length.
2. Put the result over the footage: **Merge** with the video as *Background* and Subtitles as *Foreground* (*Top size: Stretch*).
3. Pick a **Look**: Classic, Bold caption (word pop), Karaoke highlight, Typewriter, Pixel 8-bit, Pixel dithered, Boxed word, Big single word, Lyric wave. A look only overrides the controls it lists; **Custom** uses every control as set (a new node starts on Bold caption). In a 9:16 project set **Safe area** to TikTok, Reels or Shorts to keep clear of the app's buttons (approximate guides, only applied to portrait frames).
4. Timing: **Offset** delays the captions, **Speed** fits a retimed clip, **Loop** makes captions pushed past the end come back at the start (a seamless loop). Without a VTT word timestamp, a caption's duration is shared over its words by letter count, with a longer pause after `, ; : . ! ?`.

**Pixel-art lettering.** *Pixel size* above 0 draws the text on a grid of that many pixels per art pixel and enlarges it crisply; *Snap to the grid*, *1-bit edges* and *1 px outline* keep a pixel font sharp. The picture carries the grid (docs/ENGINE.md rule 28), so a **Dither** or **Quantize** after it works on the same pixels. The *Dithered gradient* fill dithers between two colors inside the node. Dithering the merged picture (Merge, then Dither) gives the captions the same palette as the footage.

**Letters filled with video.** Wire any picture into **Fill**: the letters show it (the outline and box keep their own colors). **Word colors** takes a palette: word *n* uses color *n* of it. **Text mask** outputs the letters' coverage; **Cue showing**, **Cue progress** and **Word index** are numbers for driving other nodes (a flash on every word, a zoom on the cue).

Cost: each distinct word is drawn once into an atlas (with its distance field) per 24 captions of the file; playing a frame then costs one small instanced draw and no rasterizing, whatever the file length (atlases are kept in a bounded cache, 8 pages / 128 MB). Known limits: emoji come out as single-color silhouettes, no letter spacing control (the host's text call has none), CJK text without spaces is one "word" per caption.

## Game assets (sprite sheets, tiles, shared palettes)

The whole guide, with the tile templates and metadata formats, is docs/GAME_ASSETS.md. The short recipes:

**A sheet in, a clean sheet out.** Sprite Sheet (grid or the JSON of Aseprite / TexturePacker) > Pixel Cleanup > Pixel Outline > Output kind Sprite sheet. Set the project length to the number of cells divided by the frame rate and the project loop on; the Output writes a trimmed, packed, extruded sheet and the JSON.

**Every sprite of a folder in one atlas.** Media In with all the sprites > look chain > Output: Export as Sprite sheet, Sheet from All batch items, Sheet layout Packed, Trim frames, Extrude 1, Power of two, Metadata Aseprite (or Generic). One PNG, one JSON with a tag per file.

**One palette for a character set.** Batch Palette: Sprites = the same files as Media In, Color count 16, press Extract shared palette. Wire its palette into Palette Lock (Snap) at the end of the look chain. Add a second Palette Lock in Report only mode behind it and the command line `--report json` lists the off-palette fraction of every exported file.

**An outline that matches the sprite.** Pixel Outline, Color from Darker neighbor (selective outline), Corners 8-connected. For a drop-shadow style edge turn Top and Left off. A second outline in white gives a sticker look.

**Normal-mapped sprites.** Sprite look chain > Normal Map (4 / 8 direction pixel-art normals) > the engine's lighting, or Material 2D with per-art-pixel lighting (see "Materials on flat pictures" above).

**A seamless ground texture.** Make Tileable (Offset blend, or Pixel art on for hard dither) > Array (Grid, 3 x 3, Gap 0, Output size Same as input) to check the repeat. There is no separate Tile Preview node: Array does it, with a Brick offset for staggered tiles.

**A terrain tileset and a painted map.** Draw the five pieces in a row (center, edge, outer corner, inner corner, single) > Autotile (47 tile blob) > a tileset PNG. Paint a white-on-black mask > Tilemap with that tileset: the terrain picture with correct edges. Use the 16 tile edge layout for simple tilemaps.

## Fall into a logo, recolored at each pass (Repeat group)

The look: a logo that keeps appearing smaller and smaller inside itself, each copy in another color, like falling into it.

1. **Media In** with your logo (a transparent PNG works best), then a **Transform** (scale 1) and a **Color Correct** after it.
2. Select the Transform and the Color Correct and choose **Repeat** (right-click > Repeat, or the Repeat button in the inspector): they become one
   Repeat group. In the inspector set **Mode** to *Accumulate* (every pass starts from the original logo and is laid over the passes before it),
   **Count** 8, **Blend** *Normal*.
3. Double-click the group to open it. Add an **Iteration** node (Math & Utility). Wire *Fraction* (0 for the first pass, 1 for the last) through a
   **Remap** (0..1 to 1..0.15) into the Transform's *Scale*: each pass is smaller. Wire *Index* through a **Math** (multiply by 40) into the Color
   Adjust's *Hue*: each pass is 40 degrees further round the color wheel.
4. Right-click *Hue* (or any parameter you want to tweak from outside) and choose **Expose on group**; press Esc to close the group. The
   exposed parameter now sits on the group node and can be wired or animated like any other.
5. To make it fall: drive the Remap's output range with an **LFO** node (whole cycles), or wire an animated number into **Count** (each frame
   unrolls that many passes; above 64 it is clamped and the node says so).

Each pass is cached on its own, so changing something that only the later passes use re-renders only those. Save the group with **Save as node...**
to find it in the add menu next time, or **Export node file...** to share it as a `.rsmps-node.json` file (drop it on the graph to add it).

## Freeze a finished part of the graph (cache regions)

When part of the graph is done, select those nodes and press **Ctrl+Shift+B** (Bake selection). They become one group named *Baked region* and its
outputs are rendered once and stored: from then on nothing inside the group, and nothing that only feeds it, is calculated, and the region stays a
single tidy node you can collapse, rename and reopen (double-click). Edit anything inside or before it and the group goes back to live calculation
and says *stale* until you press Bake again; it never re-bakes by itself, and an export never waits for it (the live inside is exactly what it
computes). Clear in the inspector deletes the stored frames. The older way, a Cache / Bake node after the nodes, is still there (right-click >
Bake with Cache nodes) and old projects keep working.

## Compare before and after (snapshots and A/B)

1. View the node you are working on. Press **Shift+S** (or the **Snapshot** button): the picture on screen is stored in the strip at the bottom of the viewer (12 per project, the one you
   used least goes first). The pixels are the ones shown, at the current preview scale; press Shift+R first for a full-resolution snapshot.
2. Change something. Click the snapshot, then pick a mode under **A/B**: **Wipe** (drag the line; the angle slider tilts it), **Side by side**, **Toggle** (hold **Q** to flip to the snapshot),
   **Onion** (blend) or **Difference** (black means identical; raise the gain to see small changes).
3. **Node...** compares the view with another node at this frame. The first entry, "Selected node vs its input", answers "what did this node change" in one click. The other node is rendered once
   (the viewer shows it for a moment), so it is exact when paused and not live during playback.

Zoom and pan are linked in Wipe, Toggle, Onion and Difference. Side by side shows both pictures fitted into halves and refreshes the live side when paused.

## Render several projects overnight (queue)

1. Open each project and choose **Export > Add to render queue** (or File > Render queue... > Add... for other open tabs and saved `.rsmps.json` files).
2. In the queue, switch outputs on or off per job, add a file name pattern if you want, duplicate a job to render the same project with other outputs, and reorder.
3. Choose a folder once (Chromium browsers and the desktop app where available; otherwise each job downloads as one zip), then **Start queue**. Pause waits for the running job to finish.
   Jobs are saved: after a crash or reload a job that was running shows "interrupted" and can be retried. Processes the outputs depend on run first, automatically.
4. The app does not put the computer to sleep or shut it down when the queue ends.

Without the window, the command line batches the same way: `npm run build:cli`, then one `node dist-cli/rsmps.mjs render project.rsmps.json --out folder` per project, for example in a
shell loop or a scheduled task (see docs/CLI.md).

## Share a look

**File > Share this look...** saves the graph without media as a small `.rsmps.json` file, or copies a link. The link holds the whole look after the `#` (compressed), so it is never sent to a
server; above about 8 kB it warns, and a look too large for a link is offered as a file. Whoever opens it sees a confirmation (node types, "contains a custom shader", plugins it needs) and gets
a new tab with empty media slots labeled "Drop ... here". Media is never included; plugins are never installed for you.
A game saved to a file opens again as a game, with its Play button.

## Stop-motion

See docs/LIVE_INPUT.md, "Stop-motion capture". Put a camera on a tripod, capture on twos, check the onion skin, then **Save and open** to animate the sequence in the graph.

## Cut on the beat (Beat Detector)

1. Put a clip with music on a **Media In** (or an Audio File for the soundtrack and a picture clip beside it). Add **Beat Detector** and wire the sound into its **Sound** input.
2. For exact beats, choose the music under *Sound file* and press **Analyze sound file** once. Skip this to listen live instead.
3. Two or more clips into **Switch**: wire **Beat count** into the Switch's *Index*. The picture changes on every beat. Use *Half time* (analyzed) to change on every second beat.
4. For a glitch on the snare: **Snare** into the Glitch node's *Trigger*. For a flash on the kick: **Kick** through a Remap into an Exposure or Color Correct setting.
5. Or right-click any number setting and use **React to sound**. The presets Pulse with the beat, Glitch on snare, Hue cycle per bar, Strobe cut on beats and Zoom punch per beat are built this way.
6. If the cuts sit a little early or late, move *Offset ms*. If the tempo is half or double what you feel, use *Half time* or *Double time*.

## Play samples from the keyboard (Sampler)

1. Add a **Sampler** and wire a **MIDI Keyboard** (it plays from the computer keyboard) into its MIDI input; wire the Sampler's audio to an **Audio Output**.
2. *Sound*: pick an audio file, or one you recorded with the Audio Timeline's record button (a take is an ordinary sound file).
3. **Pitched hold** plays the sound across the keyboard around *Root note*; **Pitched one-shot** ignores the key release.
4. **Slices** chops the sound into equal pieces on consecutive keys from *First key*: drop a drum loop in and play it back in any order.
5. **One sound per key** is a drum kit: pick several files in the *Sound* list (the first is on *First key*, the next on the next key). *Choke group size* of 2 makes pairs of keys cut each other, for an open and a closed hat.
6. *Reverse*, *Start / End*, the envelope and *Notes at once* shape every sound.

## Perform with a MIDI controller and record it

1. Right-click the settings you want under your hands (a Blur radius, a Hue shift, a Zoom) and pick **MIDI learn**, then move a knob. Open **Output > MIDI mappings...** to set ranges and curves.
2. Open the **Output** window on the projector and press F in it. Use Alt+B for blackout and Alt+F to freeze it.
3. Turn Loop on, choose **Record** next to a mapping, and play the knob for one pass of the loop. A **Keyframes** node appears, wired to the setting, with your movement as editable keys.
4. Export as usual: the keyframes (or the values you set) are in the project, so the export matches what you played.

## A cube with more than three dimensions (Hypercube)

1. Add **Hypercube** (Generate) and wire it to the output. The default is a 5D cube: 32 corners and 80 edges, turning slowly.
2. *Dimensions* picks the cube: 3D, 4D (tesseract), 5D or 6D. *Motion* picks how it turns: **Slow tumble**, **Inside out** (the inner cube swells and swaps places with the outer one),
   **Through itself**, **Chaos**, or **Custom** with one setting per kind of turn. Every turn is a whole number per loop, so the loop always joins; *Speed* multiplies them all.
3. *Color*: **By dimension** gives the edges that run along the fourth, fifth and sixth direction their own color, which is what lets the eye pick the nested cubes apart. **By depth** shades from near to far.
4. *Depth* is the strength of the perspective. At 0 the cubes land exactly on top of each other; raise it and the far ones shrink inside the near ones. *Fold angle* turns the shape a fixed amount into the higher dimensions.
5. *Faces* fills every square face with a little light; *Corner dots*, *Glow* and *Line thickness* (a share of the picture height, so it looks the same at any resolution) shape the lines.
6. To put it over a clip, set the *Background* alpha to 0 and put it over the clip with **Merge**. Or wire a picture or clip into **Picture**: it is drawn on the six faces of the inner or outer cube, or behind the lines.

## See a clip's frames standing in space (Frame Array)

A clip has width, height and time. **Frame Array** (Time) shows time as a third direction: many frames at once, as panes in a 3D scene.

1. Wire a clip into **Frame Array**. The default is a **Stack**: ten panes one behind the other, the present frame in front with a bright border, later frames behind it.
2. *Time* decides what moves:
   - **Frames flow past**: every pane holds one frame and the panes travel toward the front, so the clip plays at one fixed spot, like film through a gate.
   - **Every pane plays**: the panes stay put and each plays the clip, a little later than the one before.
   - **Still frames, playhead**: nothing moves but the highlight, like a contact sheet with a cursor.
   - **Custom travel**: choose how many steps the panes move per loop.
3. *Time span* is the share of the loop the panes cover between them (negative looks back in time). *Present moment at* puts "now" on the first pane or the middle one.
4. *Layout*: **Row**, **Ring** (a carousel; with *Time span* 1 it is the whole loop going round), **Helix** (raise *Arc* to 720 for two turns), **Grid 3D** (columns x rows x layers) and
   **Tunnel** (the four walls of a corridor; set *View from side*, *View from above* and *Swing* to 0 and *Distance* near 0.45 to stand inside it).
5. Camera: *Swing* rocks it from side to side, *Orbit* takes it all the way around, both a whole number of times per loop. *Distance* 1 always fits the whole layout.
6. *Pane opacity* below 1 with *Blend* **Add** turns a stack into layers of light. *Dim other panes* and *Fade with distance* keep the present frame the brightest.
7. Cost: every pane makes whatever feeds the node render once more per frame (a still picture costs nothing extra), so keep *Panes* low on a heavy chain, or freeze the chain in front first (see "Freeze a finished part of the graph").

## Pixelate the moving things, or put effects on tracked regions (Effects On Regions)

You want an effect on only some things in a clip: the things that move, the bright spots, one color. Three parts do it: a **detector** (Detect Motion, Blob Tracker, Color Tracker) finds the things and gives their boxes ("regions"), **Track** makes each box keep its number from frame to frame, and **Effects On Regions** applies the effect inside the boxes.

### The quick way: one step

Select the node that makes your picture (your clip, a camera, any picture node), right-click it and pick **Regions**, or open the Add menu with it selected and use the **Regions** buttons at the top:

- **Effect on moving things**: Detect Motion, Track, Effects On Regions. Pixelates whatever moves.
- **Effect on bright or colored things**: the same with Blob Tracker.
- **Boxes and labels on things**: Detect Motion, Track, Region Overlay.
- **Blur everything except the things**: keeps the moving things sharp and blurs the rest (Invert on).

The whole chain is added and wired after your node in one undo step, and you see the result at once. Everything that used to come out of your node now comes out of the new last node.

### Built-in effects, no wiring

Each of the four effects (A to D) is a dropdown: **Pixelate**, **Blur**, **Invert**, **Black and white**, **Tint**, **Brighten**, **Darken**, **Outline**, **Hide, see through**, **Solid color**, each with one *amount* slider (and a color for Tint and Solid color). A new node starts with Effect A = Pixelate and the others off. Choose a second effect and the *Give effects* choice appears, which decides who gets what.

For a look that is not built in, make it the ordinary way (clip into Pixelate, Invert, a blur, any chain) and wire it into *Effect A picture* (or B, C, D). A wired picture always takes over from the built-in effect of its slot. Older projects whose effects were all wired render exactly as before.

### Sharing the effects out

*Give effects* decides who gets what. **All regions get A**; **Take turns by region** (A, B, C, D in order of the tracked ids, so a region keeps its effect while it lives); **By size** (largest gets A); **Left to right**; **Top to bottom**; **By label or id** (type labels or ids per effect, like `person, 12`); **Random per region** (stable per region; change *Seed* for another draw). Effects that are not in use are skipped, and a region that gets no effect shows the original. The line under the dropdown explains the choice with an example.

*Shape* is Box, Rounded box or Ellipse. *Grow* makes the areas bigger (or smaller with a negative number), in percent of each region's own size. *Feather* softens the edge. *Invert* turns it round: the effect shows everywhere except inside the regions (only Effect A is used). *Mix* fades all effects in and out together. Where regions overlap, the smallest region wins, so a small region inside a large one keeps its own effect. Optionally wire a mask into *Shape mask* to get a precise outline: the effect then shows only where the mask is white and inside a region's box. The *Area* output is a mask of everything that got an effect, to drive other nodes.

### When a node says it needs something

A node with an empty required socket (no picture, no regions) shows a small "needs ..." tag beside that socket and says what is missing on its summary line. Select it: the **How to use** box at the top of the inspector lists what is still empty, with a button that fixes it (for example "Add Blob Tracker" adds a detector fed by the same picture and wires it in). The **?** button shows or hides the steps. Many other nodes have the same box (every region node, Recorder, Stop Motion, Marker Camera, Stabilize, Fake 360, Sweep 360, SDF Boolean, Media Timeline). The templates **Different effects on tracked regions** and **Boxes on moving things** are ready-made starting points.

To keep only some regions first (the largest few, one label, a list of ids) use **Filter Regions** in front.
