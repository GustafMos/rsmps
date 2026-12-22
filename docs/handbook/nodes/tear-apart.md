# Tear Apart

_Points_

Tears a sheet apart. Alone, a printed card rips. Goo stretches into slime strands that snap; Stringy opens slowly like meat, its strands snapping one by one.

## How to use

1. Add it. A card is pulled apart and rips over about three seconds. Press play to watch.
2. Material: Paper rips with a ragged light edge, Goo stretches into strands, Stringy is tough like meat (slow, with strands that hold the halves together and snap one by one). How it tears: pulled apart, ripped from the top, or hanging.
3. Stringy: Strands says how many (few thick ones or many fine ones), Toughness how long they hold, Stretchiness how far the toughest stretch. Lower Pull speed for a slower tear in a longer project.
4. The view stands still; wire a Camera to choose it yourself. To tear your own picture or model, wire it into What to tear. Paper tears along its own wandering line (Raggedness is how much it wanders, a different Seed is a different line); to choose the line yourself, wire a drawing (white = weak) into Tear here. Wire Points into From Points or a 3D Scene to place the torn pieces in 3D.

## In more detail

Pulls a sheet apart until it tears. Paper rips with a ragged, light, fibrous edge; Goo stretches into sticky strands that thin, sag and snap; Stringy is tough and fibrous like meat: it opens slowly, strands hold the halves together and snap one by one, then the last ones let go. Add it and a printed card is torn at once. Wire a picture into What to tear to tear that instead.

## Settings

- **Material**: Paper: a stiff sheet that rips with a ragged, light edge. Goo: slime that stretches into sticky strands, thins, sags and snaps. Stringy: tough and fibrous, like meat. It opens slowly, strands hold the halves together and snap one by one, then the last ones let go all at once. Choices: Paper; Goo; Stringy. Starts as Paper.
- **How it tears**: What pulls it apart. Choices: Pulled apart (The left and right edges are held and pulled apart. Paper: a crack starts at the top and runs down a wandering line in the middle. Goo: it thins in the middle and snaps. Stringy: the line opens slowly and strands hold it); Ripped from the top (The two top corners are pulled apart and down, like ripping a page. Paper: the rip starts at the top middle and runs down a wandering line. Goo: it thins in the middle and snaps. Stringy: it opens slowly down the line and strands hold it); Hanging (Held by the top edge. Paper: the bottom right corner is pulled down and away, and a corner tears off along one crack. Goo: hangs from a patch at the top and a lump drops off under its own weight. Stringy: a corner is pulled off slowly on strands). Starts as Pulled apart.
- **Pull speed**: How fast it is pulled apart. Higher is faster: the tear runs quicker. Lower it for a slower tear in a longer project. Starts at 0.7. Goes from 0.05 to 4.
- **Toughness**: How hard it is to tear. Low: it gives way at once. High: it stretches and bulges first, and the tear runs slower. Starts at 1. Goes from 0.2 to 3.
- **Raggedness**: Paper: how uneven the rip is. 0 = a fairly straight edge, 1 = a wandering, fibrous one. Stringy: how uneven the torn edges are. Starts at 0.5. Goes from 0 to 1.
- **Stretchiness**: Goo: how many times its length a strand stretches before it snaps. High: long thin strands. Stringy: how far the toughest strands stretch before they snap. Starts at 7. Goes from 1.5 to 12.
- **Strands**: 0 = a few thick strands, 1 = many fine ones. Starts at 0.5. Goes from 0 to 1.
- **Sag**: How hard gravity pulls. 0 = it floats, 1 = normal, more = loose pieces and strands fall faster. Starts at 1. Goes from 0 to 3.
- **Follow the pieces**: On: the view backs away as the pieces spread. Off: the view stands still. It does nothing with a Camera wired. A switch, off to start with.
- **Slime color**: The color of the slime. Not used when a picture is wired in: the slime then takes the picture's colors. A color, starting at #66d938.
- **Detail** _(advanced)_: How many points across the sheet is made of. 0 = Auto (80 for paper, 60 for slime). More is finer tearing but slower, especially on a phone. Starts at 0. Goes from 0 to 160, whole numbers only.
- **Substeps** _(advanced)_: Calculation steps per frame. More is steadier but slower. Starts at 10. Goes from 2 to 20, whole numbers only.
- **Stiffness** _(advanced)_: How firmly the points hold together between steps. More is stiffer and slower. Starts at 1. Goes from 1 to 3, whole numbers only.
- **Start delay** _(advanced)_: Seconds the sheet stays whole before the pulling starts. Starts at 0.3 seconds. Goes from 0 to 10.
- **Seed** _(advanced)_: A different number tears a different way. Starts at 1. Goes from 0 to 9999, whole numbers only.

## Wires in

- [What to tear](../wires/points.md) _(optional)_: A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.
- [Tear here](../wires/mask.md) _(optional)_: A black and white picture that says where an effect applies (white = yes).
- [Camera](../wires/camera.md) _(optional)_: A 3D camera: the point of view, field of view and what it carries with it.

## Wires out

- [Picture](../wires/image.md): A picture (one frame of a picture or video).
- [Points](../wires/points.md): A list of points in 3D, each carrying named values (color, size and any value you name); 3D models, paths, landscapes and pictures can all become points.

## Connect next

- [Simulate Points](simulate-points.md)
- [Surface from Points](surface-from-points.md)
- [Draw Points](draw-points.md)

## See it working

These templates use it. Open one and press play.

- **Tear a picture** (template): A picture is ripped from the top like a page, with a ragged, light paper edge. Swap the pattern for your own picture, or change How it tears and Toughness on Tear Apart.
- **Pull slime apart** (template): A glossy lump of slime is pulled apart: it stretches into sticky strands that thin, sag and snap. Change Stretchiness and the color on Tear Apart.
