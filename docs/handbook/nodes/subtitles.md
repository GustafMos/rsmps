# Subtitles

_Generate_

Turns an .srt / .vtt file (or lines you type) into a styled caption overlay on a transparent image: word-by-word pops, karaoke, typewriter, pixel-art and dithered lettering.

## How to use

1. It already works on its own. To feed it, wire a picture into Fill (picture in the letters).
2. Choose your file in File. Change Text, Look and Position in the panel until it looks right.
3. Its outputs are Image, Text mask, Cue showing (0/1), Cue progress and Word index: wire the ones you need into the nodes that use them.

## In more detail

Turns an .srt / .vtt file (or lines you type) into a styled caption overlay on a transparent image: word-by-word pops, karaoke, typewriter, pixel-art and dithered lettering. Put it over the video with Merge, or run it through Pixelate, Dither, CRT, Recolor or a Custom Shader first. Needs the app to rasterize fonts (empty in headless runs).

## Settings

- **File**: A SubRip or WebVTT file. With several files, each batch item uses its own. With none, the lines below are used. Your own files: drop them on the node or choose them here.
- **Text**: One caption per line. Prefix a line with [1.5-3.0] (seconds, or m:ss.s) to time it. With no times at all the lines share the project length equally. Write \n for a line break inside a caption. Text, starting as "Captions that keep people watching
Words…".
- **Offset** _(advanced)_: Delay the subtitles by this many seconds (negative = earlier). Starts at 0 seconds. Goes from -3600 to 3600.
- **Speed** _(advanced)_: Subtitle time runs this many times faster than the project (use it when the clip was retimed). Starts at 1. Goes from 0.1 to 10.
- **Loop** _(advanced)_: The (offset) timeline wraps at the project length, so captions pushed past the end come back at the start: a seamless loop. A switch, off to start with.
- **Look**: A preset overrides the controls it lists (layout, style, animation, pixel look). Choose Custom to use every control as set. Choices: Custom; Classic; Bold caption; Karaoke highlight; Typewriter; Pixel 8-bit; Pixel dithered; Boxed word; Big single word; Lyric wave. Starts as Bold caption.
- **Show as** _(advanced)_: Choices: Lines; Chunks; One word at a time; Karaoke; Typewriter; Build up. Starts as Lines.
- **Words per chunk** _(advanced)_: Starts at 3. Goes from 1 to 12, whole numbers only.
- **Position**: Choices: Bottom; Lower third; Center; Top; Free. Starts as Bottom.
- **Free X** _(advanced)_: Center of the caption block. Starts at 0.5 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Free Y** _(advanced)_: Starts at 0.8 of the picture size (0 to 1). Goes from -0.5 to 1.5.
- **Safe area** _(advanced)_: Keeps captions clear of the app interface. APPROXIMATE guides from the platforms' published templates (they change the layout now and then): a starting point, not a promise. Only applies to portrait frames. Choices: None; TikTok; Reels; Shorts. Starts as None.
- **Margin** _(advanced)_: Extra space from the edges (and the safe area), as a fraction of the frame's short side. Starts at 0.04 of the picture size (0 to 1). Goes from 0 to 0.4.
- **Max width** _(advanced)_: Widest a line may be, as a fraction of the space inside the margins. Starts at 0.9 of the picture size (0 to 1). Goes from 0.1 to 1.
- **Max lines** _(advanced)_: More lines than this shrinks the text to fit (never below 40%). Starts at 2. Goes from 1 to 8, whole numbers only.
- **Balance lines** _(advanced)_: Break long captions into lines of similar length. A switch, on to start with.
- **Alignment** _(advanced)_: Choices: Left; Center; Right. Starts as Center.
- **UPPERCASE** _(advanced)_: A switch, off to start with.
- **File positions** _(advanced)_: {\an8} (top) and similar tags, or a VTT "line:" setting, move that caption to the top / center. A switch, on to start with.
- **Line height** _(advanced)_: Starts at 1.15. Goes from 0.6 to 2.5.
- **Extra word spacing** _(advanced)_: Starts at 0 pixels. Goes from -50 to 200.
- **Font**: Pick a font, or type the name of any font installed on this computer. A pixel font stays crisp with Pixel size above 0. Text, starting as "sans-serif".
- **Size**: Starts at 64 pixels. Goes from 4 to 800.
- **Weight** _(advanced)_: 400 = regular, 700 = bold, 900 = black. Starts at 800. Goes from 100 to 900, whole numbers only.
- **Italic** _(advanced)_: A switch, off to start with.
- **Color**: Wire a picture here to fill the letters with it, stretched over the whole frame (the same as the Fill picture). A color, starting at #ffffff.
- **Fill** _(advanced)_: A picture wired to Fill always wins. Dither = an ordered dither between the two colors, on the pixel grid. Choices: Solid; Gradient; Dithered gradient. Starts as Solid.
- **Second color** _(advanced)_: A color, starting at #ff7333.
- **Gradient angle** _(advanced)_: 0 = left to right, 90 = top to bottom. Starts at 90 degrees. Goes from -180 to 180.
- **Highlight word** _(advanced)_: Karaoke always does. A switch, off to start with.
- **Highlight color** _(advanced)_: A color, starting at #ffd91a.
- **Stroke width**: Drawn outside the letters. At most about a quarter of the text size. Starts at 6 pixels. Goes from 0 to 100.
- **Stroke color**: A color, starting at #000000.
- **Shadow color** _(advanced)_: The alpha is the strength: 0 = no shadow. A color, starting at #000000.
- **Shadow X** _(advanced)_: Starts at 0 pixels. Goes from -100 to 100.
- **Shadow Y** _(advanced)_: Starts at 4 pixels. Goes from -100 to 100.
- **Shadow blur** _(advanced)_: Starts at 6 pixels. Goes from 0 to 60.
- **Box behind**: Choices: None; The whole caption; Line pill; The spoken word. Starts as None.
- **Box color** _(advanced)_: A color, starting at #000000.
- **Padding** _(advanced)_: Starts at 18 pixels. Goes from 0 to 200.
- **Corner radius** _(advanced)_: Starts at 14 pixels. Goes from 0 to 200.
- **In**: Choices: None; Fade; Pop; Slide; Bounce; Blur in; Wipe; Shake; Wave; Jitter; Flicker. Starts as Fade.
- **Out**: Choices: None; Fade; Pop; Slide; Bounce; Blur in; Wipe; Shake; Wave; Jitter; Flicker. Starts as Fade.
- **Duration** _(advanced)_: Length of the in and out transitions (squeezed when a caption is shorter). Starts at 0.15 seconds. Goes from 0 to 2.
- **Stagger per word** _(advanced)_: Each word starts this much later than the one before. Starts at 0 seconds. Goes from 0 to 0.5.
- **Stagger per letter** _(advanced)_: Fade / wipe ripple across the letters of each word (0 = the word moves as one). Starts at 0. Goes from 0 to 3.
- **Easing** _(advanced)_: Choices: Linear; Smooth; Ease out; Overshoot; Bounce; Elastic. Starts as Ease out.
- **Slide direction** _(advanced)_: Choices: Up; Down; Left; Right. Starts as Up.
- **While shown** _(advanced)_: Choices: Still; Wave; Float; Jitter; Shake; Flicker. Starts as Still.
- **Motion amount** _(advanced)_: Fraction of the text size. Starts at 0.1. Goes from 0 to 0.6.
- **Motion speed** _(advanced)_: Cycles per second of subtitle time (not whole loop cycles). Starts at 1 Hz. Goes from 0 to 8.
- **Spoken-word pulse** _(advanced)_: The spoken word swells by this much while it is said. Starts at 0. Goes from 0 to 0.6.
- **Pixel size** _(advanced)_: 0 = off. Above 0 the lettering is drawn on a grid of this many unit pixels per art pixel and enlarged crisply; the output carries the pixel grid, so a Dither or Quantize after it works on the same grid. Starts at 0 pixels. Goes from 0 to 64, whole numbers only.
- **Snap to the grid** _(advanced)_: Whole-pixel positions, so pixel fonts stay crisp. A switch, on to start with.
- **1-bit edges** _(advanced)_: No anti-aliasing: every pixel is on or off. A switch, off to start with.
- **Threshold** _(advanced)_: Starts at 0.5. Goes from 0.05 to 0.95.
- **1 px outline** _(advanced)_: Uses a one art-pixel outline (the stroke color) instead of the stroke width. A switch, off to start with.

## Wires in

- [Fill (picture in the letters)](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Word colors](../wires/palette.md) _(optional)_: A list of colors.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).
- [Text mask](../wires/mask.md): A black and white picture that says where an effect applies (white = yes).
- [Cue showing (0/1)](../wires/number.md): A single number.
- [Cue progress](../wires/number.md): A single number.
- [Word index](../wires/number.md): A single number.

## Connect next

- [Text](text.md)

## See it working

These templates use it. Open one and press play.

- **Karaoke captions** (template): Word-by-word highlighted captions over a gradient. Type your lines in the Captions node or load a subtitle file.
