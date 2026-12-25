# Pop-up Book

_Generate_

Turns your projects into the spreads of a pop-up book.

## How to use

1. Add it: a made-up book appears. Drag Position to turn the pages.
2. Add files to Pictures, or write Spreads: a line "spread Title | By", then one line per paper part.
3. For a web page wire Page Input Position, Open and Open project, set Start page to 1, then its picture into a Page.

## In more detail

A paper book on a table whose pages turn and whose cut-outs rise as each spread opens, with your pictures as cards and stickers and a moving picture. A made-up book shows at once.

## Settings

- **Live tick**: Text.
- **Pictures**: The pictures of every spread, one spread after the other. See-through ones become stickers. Your own files: drop them on the node or choose them here.
- **Spreads**: A line "spread Title | By | #paper #label #ink dots", then lines like "card picture 2 x=-1.2 z=.3 h=1". Parts: v-fold, card, rider, floating, arch, movie. Empty = made for you. Text.
- **Position**: 0 is the shut book, whole numbers are spreads. Starts at 1. Goes from -4 to 1000.
- **Cover title**: Text, starting as "Pop-up Book".
- **Per item** _(advanced)_: How many pictures each spread has: "3 2 4". One number means all have that many. Empty = shared out. Text.
- **Start page** _(advanced)_: Added to Position. 1 makes a web page start on the first spread rather than on the cover. Starts at 0. Goes from -4 to 4, whole numbers only.
- **Open**: 1 lifts the moving picture and the view goes to it. Starts at 0. Goes from 0 to 1.
- **Open picture** _(advanced)_: Which spread Open looks at, 0 = the first. Starts at 0. Goes from 0 to 1000, whole numbers only.
- **Hover** _(advanced)_: The spread under the mouse, -1 for none. Starts at -1. Goes from -1 to 1000, whole numbers only.
- **Pointer X** _(advanced)_: Looks round the table. Starts at 0. Goes from -1 to 1.
- **Pointer Y** _(advanced)_: Starts at 0. Goes from -1 to 1.
- **Move aside** _(advanced)_: 1 moves the book over (up on a phone) for words that lie on it. Wire Page Input Open. Starts at 0. Goes from 0 to 1.
- **Pull tab** _(advanced)_: Live page: 1 pulls the tab of the spread. Wire Page Input Brake (the Down key). Starts at 0. Goes from 0 to 1.
- **Finger X** _(advanced)_: Live page: with Finger Y and Press the visitor takes hold of tabs and wheels. Starts at 0. Goes from -1 to 1.
- **Finger Y** _(advanced)_: Starts at 0. Goes from -1 to 1.
- **Press** _(advanced)_: Starts at 0. Goes from 0 to 1.
- **Taps** _(advanced)_: Live page: a tapped paper part hops, a tapped tab is pulled. Wire Page Input Taps, Tap X and Tap Y. Starts at 0. At least 0.
- **Tap X** _(advanced)_: Starts at 0. Goes from -1 to 1.
- **Tap Y** _(advanced)_: Starts at 0. Goes from -1 to 1.
- **Cover line** _(advanced)_: Small words under the cover title. Text.
- **Cover pictures** _(advanced)_: Up to two cut-outs on the lower half of the cover. Your own files: drop them on the node or choose them here.
- **Back cover** _(advanced)_: Words on the back of the shut book. Text.
- **Table colour**: A color, starting at #2249d6.
- **Page word** _(advanced)_: A small word printed on each right page, like Open. Text.
- **Title font** _(advanced)_: .woff2 or .ttf. Your own files: drop them on the node or choose them here.
- **Text font** _(advanced)_: Your own files: drop them on the node or choose them here.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Connect next

- [Page Input](page-input.md)
- [Page](page.md)
- [Disc Gallery](disc-gallery.md)

## See it working

These templates use it. Open one and press play.

- **Pop-up book** (template): A website where your projects stand up out of the pages of a real book, and a scroll turns the page. Press Export website.
