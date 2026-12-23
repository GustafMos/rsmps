# AI Style Transfer

_Filter_

A transition made by a real neural network that runs on your own computer, the "AI style transfer" look of music videos.

## How to use

1. Wire a picture into A (from).
2. You can also wire a picture into B (to) and a picture into Style (material) (optional).
3. Change Driven by, Start % and Length % in the panel until it looks right. Start %: Where the transition begins, percent of the project length.
4. Use the Image output: wire it into the next effect, or into Output to see the result.

## Needs to be wired

- **A (from)** _(needed)_: Wire a picture here.

## In more detail

A transition made by a real neural network that runs on your own computer, the "AI style transfer" look of music videos. Picture A is rebuilt from the material of picture B (or of a third picture wired to Style), its shapes dissolve and re-form as B. Looks go from Painterly (only colours and brush texture) to Hallucination (the picture is made of crawling pieces of the other one). Without B it repaints A the whole time, as a plain effect. It has to be rendered once (the Render button): until then the node shows a plain dissolve, afterwards the stored painting plays. Needs a 27 MB model you download yourself. Style Melt is the instant imitation without a network.

## Settings

- **Driven by**: When the transition happens. It is rendered ahead, so it follows the project’s frames and cannot be wired to a number. A part of the project: A before it, B after it, both untouched. Held: no transition, A is repainted with the Style picture (or with B) on every frame of the project. That is also what happens when nothing is wired to B. Choices: A to B over the loop; A to B and back; A part of the project; Held, no transition. Starts as A to B over the loop.
- **Start %**: Where the transition begins, percent of the project length. Starts at 25. Goes from 0 to 100.
- **Length %**: How long the transition is, percent of the project length. Only these frames are rendered. Starts at 50. Goes from 1 to 100.
- **Look**: Painterly: the picture gets the other picture’s colours and brush texture and stays itself (the mildest; one pass). Material: every small piece of the picture is replaced by the most similar piece of the other picture, so it is built from that picture’s material. Hallucination: the same, put through the network twice and with the pieces wandering from frame to frame; about three times slower. Custom: set the parts yourself. A strongly textured picture wired to Style gives by far the strongest result; a smooth photo has little material to give. Choices: Painterly; Material; Hallucination; Custom. Starts as Hallucination.
- **Material**: How much of the picture is replaced by pieces of the other picture (style swap). 0 = only its colours and brush texture are taken over (AdaIN), 1 = everything is built from its pieces. Starts at 1. Goes from 0 to 1.
- **Piece size**: Low: every small cell picks its own best match, a fine mosaic. High: neighbours carry on the same piece of the other picture, so larger recognisable parts of it arrive whole. Starts at 0.6. Goes from 0 to 1.
- **Style strength**: How far the other picture’s colours and contrast are applied. 1 = exactly; above 1 they are overdone, which gets harsh and acid. It acts on what Material leaves: with Material at 1 it changes nothing. Starts at 1. Goes from 0 to 2.
- **Passes**: How often the painting is fed through the network again. Every pass moves it further from the real picture and closer to pure material, and costs two more runs of the network per frame. Starts at 2. Goes from 1 to 3, whole numbers only.
- **Crawl**: Makes the choice of pieces wander from frame to frame, so the material swarms and boils instead of sticking to the picture. 0 = steady. It turns in whole cycles, so a loop still closes. Steady (below) is its opposite: it calms whatever flickers. Use a little of both for a slow crawl. Starts at 0.5. Goes from 0 to 1.
- **Texture size**: The size the other picture is looked at. Half: its details arrive at half their size and there are four times as many of them, a fine swarm. Double: large strokes and big pieces; only the middle of a wide picture is used then. This changes the look a lot. Choices: Half, fine; As it is; Double, coarse. Starts as As it is.
- **Longest side**: Size of the painting; it is enlarged to the frame afterwards. The network paints 512 px squares: a 16:9 frame is one square at 512 and two at 768 or 896, so those take twice as long. Larger also means finer brush strokes. Choices: 512 px, fastest; 768 px; 896 px, most detail. Starts as 512 px, fastest.
- **Steady**: The network repaints every frame from nothing, so the strokes flicker. This blends each painted frame with the one before. High values calm it down but fast motion leaves a smear. It is the opposite of Crawl, which makes the material move on purpose. Starts at 0.3. Goes from 0 to 0.9.
- **Painting**: How much of the network’s painting is shown in the middle of the transition; the rest is a plain dissolve (held: the plain picture A). Changing it does not need a new render. Starts at 1. Goes from 0 to 1.
- **Ends fade**: How much of the transition the painting takes to appear at the start and to give way to the real picture B at the end. Changing it does not need a new render. Starts at 0.15. Goes from 0.02 to 0.5.

## Wires in

- [A (from)](../wires/image.md) _(needed)_: A picture (one frame of a picture or video).
- [B (to)](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).
- [Style (material)](../wires/image.md) _(optional)_: A picture (one frame of a picture or video).

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Known limitations

Needs a 27 MB model that you download once in the app.

It is rendered ahead of time, so its Progress cannot follow a number wire.

The command line cannot run the AI model. It uses a result you already made in the app.

## Connect next

- [Style Melt](style-melt.md)
- [Morph / Transition (timed)](transition-auto.md)
- [Codec Datamosh](datamosh-real.md)
