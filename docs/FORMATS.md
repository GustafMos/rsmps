# Output formats

RSMPS writes most of its output formats itself, so they work in the web version too. Others come from your browser's own encoders, and a few need FFmpeg (the optional add-on of the desktop app, or your own FFmpeg on the command line). The Output node's lists are grouped by use; a format that needs FFmpeg is tagged "needs FFmpeg add-on" until FFmpeg is set up.

<!-- formats:guide:start -->
| Family | Written by the app itself (every version) | Written by the browser | Needs FFmpeg (desktop add-on or command line) |
| --- | --- | --- | --- |
| Video and animated pictures | HAP, HAP Alpha, HAP Q, Motion JPEG MOV, PNG MOV lossless, Uncompressed MOV, Animated GIF, Animated PNG | H.264 MP4, H.265 MP4, VP9 WebM, AV1 MP4 | DXV-compatible, ProRes-compatible Proxy, ProRes-compatible LT, ProRes-compatible 422, ProRes-compatible 422 HQ, ProRes-compatible 4444, ProRes-compatible XQ, DNxHR-compatible LB, DNxHR-compatible SQ, DNxHR-compatible HQ, DNxHR-compatible HQX, DNxHR-compatible 444, CineForm-compatible, CineForm-compat. alpha, Animation alpha MOV, FFV1 MKV lossless, UT Video AVI, Uncompressed 10-bit, Uncompressed RGBA AVI, H.264 FFmpeg quality, H.264 all-intra, H.265 FFmpeg quality, H.265 all-intra, AV1 FFmpeg quality, WebM VP9 with alpha, Animated WebP, Animated AVIF, VP8 WebM, MPEG-2 MPG, MPEG-4 AVI |
| Pictures and image sequences | QOI, TIFF, TGA, BMP, OpenEXR, Radiance HDR, TIFF 16-bit, ICO icon, PPM | PNG, WebP, JPEG, AVIF | DPX, JPEG 2000 |
| Sound files | WAV 32-bit float, WAV 24-bit, WAV 16-bit, AIFF 24-bit, AIFF 16-bit, FLAC 24-bit, FLAC 16-bit | AAC M4A, Opus WebM | MP3, Opus OGG, Vorbis OGG, ALAC M4A |

70 formats in all: 24 written by the app itself, 10 by the browser's own encoders, 36 by FFmpeg.
<!-- formats:guide:end -->

Each format has one entry. When it could be written two ways the app chooses for you: formats with an encoder of their own are always written by the app, so they never depend on an add-on and give the same file everywhere (the web version, the desktop app and the command line).

## Video

**HAP, HAP Alpha, HAP Q** (QuickTime .mov). HAP is an open video format for live visuals: every frame is stored as a GPU texture, so playback costs almost no processor time and files scrub and loop smoothly. HAP is supported by many VJ and media-server applications; check your software's documentation for the exact variants it plays. Use HAP for opaque clips, HAP Alpha for overlays, HAP Q when color fidelity matters more than size. Files are large: about 1 MB per 1080p frame for HAP and 2 MB for the Alpha and Q variants before compression. "Smaller files" (on by default) adds Snappy compression, usually a third to a half smaller and still GPU-friendly. A 1080p frame takes about a millisecond to compress on the GPU. The "Better" quality refines every block on the processor: slightly sharper, but 100 to 300 times slower. The Output's "For" preset never picks HAP by itself; choose it explicitly.

**Motion JPEG MOV** is lossy, small, edits well and plays quickly. **PNG MOV** is lossless with transparency. **Uncompressed MOV** is lossless 32-bit with transparency and no decoding work, at 4 bytes per pixel per frame (a 1080p second is about 200 MB). All four are all-intra: every frame is a key frame, good for editing and layering. HAP, HAP Q and Motion JPEG have no transparency; the picture is placed over black.

**H.264, H.265, VP9, AV1** come from the browser's own encoders and work everywhere the browser can encode them. **ProRes-compatible, DXV-compatible, DNxHR-compatible, CineForm-compatible**, lossless codecs, constant-quality and all-intra H.26x, AV1 by quality, VP9 with alpha, VP8, MPEG-2 and MPEG-4 are written by FFmpeg; the "-compatible" files follow the format but are not made by those companies' software. DXV-compatible and ProRes-compatible are the ones to try in Resolume; test your file before a show.

Big files are written as they are made: the desktop app streams to the file you chose in the Save dialog, browsers with the File System Access API (Chrome, Edge) ask where to save, and otherwise the file is kept in memory with a plain refusal above about 1.5 GB ("Use a smaller size, HAP Smaller files, the desktop app, or an image sequence").

## Animated pictures

**Animated GIF** runs everywhere. A palette of up to 256 colors per frame (or one shared palette), so pixel art with up to 255 colors per frame is stored exactly. One level of transparency, no dithering, ordered or diffusion dithering, a loop count, and smaller files from storing only the changed area of each frame. Delays are in hundredths of a second; the app carries the rounding forward so the average speed is exact (24 fps alternates 4 and 5). Browsers play delays below 2 hundredths too slowly, so avoid rates above 50 fps. There is no second "FFmpeg GIF" entry: the app's own GIF is the one to use.

**Animated PNG** is full color with smooth transparency, lossless, and supported by current browsers. Larger than GIF for flat art, much better for gradients and soft edges. **Animated WebP and AVIF** need FFmpeg.

## Pictures and image sequences

The Output's Image format list is used for stills and for each frame of an image sequence.

| Format | Good for |
| --- | --- |
| **PNG**, **WebP**, **JPEG**, **AVIF** | the web. PNG is lossless with transparency; WebP and AVIF are small with transparency; JPEG has none. Quality applies to WebP, JPEG and AVIF. AVIF is offered only in browsers that can write it |
| **QOI** | fast lossless pixel art; small files for flat colors, few programs read it yet |
| **TIFF**, **TGA**, **BMP** | print, archive and game engines. TIFF and TGA keep transparency; BMP is 24-bit over black |
| **OpenEXR**, **Radiance HDR**, **TIFF 16-bit** | high dynamic range and compositing. EXR keeps transparency in half-float precision; HDR is RGBE without transparency; 16-bit TIFF keeps the picture as shown with 65,536 levels per channel |
| **ICO icon**, **PPM** | app icons (several sizes from one picture, hard pixel scaling by default) and the simplest format scripts can read |
| **DPX**, **JPEG 2000** | film and archive; need FFmpeg |

OpenEXR and Radiance HDR are written **linear**: the engine works in display (sRGB) encoding, so the curve is removed before the file is written, as compositing programs expect. They keep values above 1.0, but only a graph that produces such values (a bright glow, an exposure boost) has any; every other picture is 8-bit data in a bigger container. Formats without transparency (JPEG, BMP, PPM, HDR) place the picture over black.

## Terrain files (Export Terrain)

The Export Terrain node saves the land as one **.zip** with a `readme.txt` that gives the real height range and the numbers to type into the other program. Each tile is its own file; tiles share their edge row of points so they join exactly.

| File | Notes |
| --- | --- |
| **16-bit PNG** (`.png`) | grayscale, 65,536 height steps from the lowest point (black) to the highest (white), the same range for every tile. Colour type 0, bit depth 16 |
| **RAW 16-bit** (`.r16`) | the same steps as little-endian unsigned 16-bit numbers, row 0 = north edge, no header. What Unreal and Unity import |
| **32-bit EXR** (`.exr`) | one float channel (`Y`), no compression, the height in metres above the lowest point |
| **.glb** / **.obj** | a mesh of the height grid with UVs and normals, triangles facing up. Y up and metres, except For Unreal (Z up, centimetres). The colour picture becomes the texture (embedded in .glb; `.mtl` and a PNG next to the .obj). At most 4 million triangles in all: above that the model is made simpler and says so |
| `_colors.png`, `_splat.png` | the wired Colors picture (RGB) and Splat Map (RGBA: red grass, green rock, blue snow, alpha sand or wet) |

Sizes per file: Unreal 1009, 2017, 4033, 8129; Unity 1025, 2049, 4097, 8193; other programs 1024, 2048, 4096, 8192 (a device that cannot make a texture that big uses the next size down). The whole export is limited to about 1.6 GB (one download) and 4 GB per .zip.

## Sound files

The Audio Output's "Sound file" setting chooses the file made when it is exported on its own (a video gets its sound inside the video file). **WAV** (16-bit, 24-bit or 32-bit float), **AIFF** (16 or 24-bit) and **FLAC** (lossless, about half the size of WAV) are written by the app. **AAC** (M4A) and **Opus** (WebM) come from the browser where it can encode them. **MP3**, **Opus** and **Vorbis** (OGG) and **ALAC** need FFmpeg. If a format cannot be written, a 32-bit float WAV is written instead and the export notes say so.

## Project editions and upgrade steps

A project file (`.rsmps.json`, `GraphDoc`) keeps `version: 2`: that is the file layout, and older apps must still open new files. Two optional fields say which behaviour the project was made for:

- `edition` (whole number, 1 to 9999): the behaviour edition. Absent means 1, which is everything saved before editions existed. New projects (blank, templates, What's new projects) get the current edition. A project opened from an older edition keeps its edition until the person converts it.
- `madeWith` (short text such as `0.9.0`): the app version that last saved the file. Every save, export and share stamps it. Files come from strangers, so `parseGraph` keeps `edition` only if it is a whole number from 1 to 9999 and `madeWith` only if it matches `[0-9A-Za-z.+-]{1,40}`.

A project whose `edition` is higher than this app's is refused with "This project was made in a newer version of RSMPS (...). Update the app to open it." Nothing is converted inside `parseGraph`.

**Rule: a behaviour change needs a step, and the old behaviour stays for old editions.** If a release changes how a node or the project clock works so that an existing project would look or sound different, do not just change it. Add an upgrade step and keep the old behaviour alive for projects whose edition is lower.

**How to add a step** (code in `src/io/project-upgrade/`):

1. Add an `UpgradeStep` to `UPGRADE_STEPS`, oldest first: `from` is the current edition, `to` is `from + 1`, `title` is plain words such as `"0.9 to 1.0"`, `changes(doc)` returns plain-word lines of what will change in that project (an empty list means nothing visible), and `run(doc)` returns the converted document without changing its input. `mapNodesDeep(doc, fn)` rewrites nodes everywhere, also inside groups.
2. `currentEdition()` is 1 plus the number of steps, so adding the step raises the edition new projects are made in. Add the label of the edition you are leaving to `editionLabel`'s behaviour: it comes from the step title (the part before " to ").
3. Make the engine keep the old behaviour when `doc.edition` is lower than the new edition, so "Keep as it was" really keeps it.
4. Add unit tests for the step (changes and run), and a line to the changelog.

When a person opens an older project, a dialog offers "Keep as it was" (nothing changes), "Convert a copy" (the original stays) and "Convert" (a backup is saved first, and Undo works). A quiet "Older version" chip beside the project name reopens the question. A build made with `VITE_RSMPS_QA=1` adds one harmless demo step only when its page address has `?upgrade-demo`, so this can be tried; a normal build never has it, whatever the address says.

## What to expect

Measured on a plain 1080p test clip (your content will differ): HAP compresses at about 1 ms per frame on the GPU, and the decoded frames agree with the originals at more than 40 dB (PSNR) on typical pictures. GIF and APNG of flat art are tens of kilobytes per second; of photographs, megabytes.

## Playing HAP clips

HAP is also read, not only written: import a HAP `.mov` like any other clip. It works in every version of the app; it is aimed at the desktop app, where the graphics card does all the work.

**How it plays.** A HAP frame is a compressed texture, not a coded picture, so it does not go through a video decoder. The app reads the frame from the file, undoes the optional Snappy compression (2 to 4 ms for a 1080p frame) and hands it to the graphics card. Every frame stands alone: scrubbing, looping, playing backwards and time effects cost the same as playing forwards, and many clips can play at once because nothing waits for one of the few hardware video decoders.

- When the graphics card reads BC ("S3TC") textures, which desktop cards on Windows, macOS and Linux do, the frame is uploaded as it is and one small draw makes the picture (HAP Q is converted from its brightness and colour-difference form in that draw).
- When it does not (most phones and tablets), the frame is decoded on the processor instead: the same picture, but about 25 to 45 ms per 1080p frame, so use smaller clips there.

**What is read.** HAP, HAP Alpha, HAP Q and HAP Q Alpha, plain, Snappy-compressed or chunked (FFmpeg's `-chunks`), with sound in the same file. HAP Alpha-Only is shown as a grey picture. HAP R (BC7) plays only through the graphics card and has no thumbnail. HAP HDR (BC6) is not read. Tested against files written by FFmpeg and by this app, by comparing with FFmpeg's own decode.

**Making HAP copies (desktop app).** The Fast copy section of Media In offers HAP, HAP Q and HAP Alpha next to H.264 when the app's FFmpeg can write HAP. Not every FFmpeg build can (it needs the `hap` encoder, which small "essentials" builds often leave out); the app asks its FFmpeg, and when the answer is no the choice is simply not shown. Locate a fuller build under Plugins, Official add-ons to get it. Choose HAP when several clips play at once, when a clip has transparency (HAP Alpha keeps it, the H.264 fast copy cannot) or when you have a desktop graphics card; HAP Q has cleaner colours. Sound is kept as uncompressed PCM. The files are large: about 30 MB a second at 1080p and 30 frames a second for HAP, twice that for HAP Q and HAP Alpha (Snappy usually makes them smaller). The copy is stored with your media like every imported clip, so a clip that would pass about 6 GB is refused with advice to choose a smaller size or trim it first. Sizes are rounded to multiples of 4 pixels, which HAP needs. To write a HAP file to disk instead, export with a HAP codec (above).

## Licences and names

All the encoders the app writes itself are original code written from published specifications. HAP is an open specification (BSD 2-Clause, Vidvox). The patents on LZW (GIF) and S3TC (the texture compression inside HAP) have expired. Format names are trademarks of their owners and are used only to say which file is written; the "-compatible" names (ProRes, DXV, DNxHR, CineForm) mean the file follows the format and was written by FFmpeg.

## Edit lists from other editors

`src/io/edit-lists/` reads EDL (CMX 3600), Final Cut Pro 7 XML (`xmeml`), FCPXML and OpenTimelineIO (`.otio`) into one plain model (`model.ts`, seconds throughout), and `src/ui/lib/edit-list-import.ts` turns that into source nodes, wires and Media Timeline clips in one undo step.

- What comes across: cuts, tracks, timing, dissolves (as overlapping clips), fades, static volume and opacity, constant speed changes, freeze frames, muted clips. Everything else is counted and named in the dialog, never dropped silently.
- The files are text from strangers: size, clip count and nesting are limited (`LIMITS`), XML entities are never expanded, and only the file name of a path is kept.
- Media is matched by file name. A missing file gets an empty source node with its name; its sound clips carry `waits: true` until a file is chosen there.
- An EDL states no frame rate, and its source times are timecodes: `place.ts` moves them so they fall inside the file.
- Not read: `.fcpxmld` packages, `.otioz` / `.otiod`, AAF.

## Project with media (`name.rsmps.zip`)

A `.rsmps.json` project holds only asset ids; its pictures, clips and fonts stay in the browser's media library. **File > Save with media** writes one plain zip that moves to another computer; **Open** takes it like a project file and adds the files to Media.

- `project.rsmps.json`: the project, as Save writes it.
- `media.json`: `{ "format": "rsmps/media", "version": 1, "media": [{ "id", "name", "kind", "type", "file" }] }`. `id` is the asset id used in the project. An image sequence has `frames` (a list of files) and `fps` instead of `file`.
- `media/<n>-<name>`: the files, stored without compression.

Live catches of Freeze into Points and baked results are not included. A file already in Media with the same name and size is used again. When reading, only the files the list names are unpacked, sizes and counts are limited (1.5 GB, 5000 files) and the project gets the same checks as a `.rsmps.json`.

From the command line, for a project whose asset ids are file paths: `node scripts/pack-project.mjs project.rsmps.json out.rsmps.zip`.
