# UI rules

Every new screen, panel, node face, menu and editor follows these rules. They come from the 0.9 UI audit (December 2026,
desktop 1440x900 and 1280x720, phone 390x844, one project per discipline: motion, graphic, 3D, games, video, sound,
live) and from the owner's standing rules in CLAUDE.md ("How features must be designed", "Wires are the only
connections"). Where this file and CLAUDE.md differ, CLAUDE.md wins.

The owner is an artist who works mostly on a phone. Judge every screen as a newcomer holding a phone.

## Direction in one paragraph

Quiet chrome, loud picture. The interface is greyscale with one blue accent; the picture, the wires and the socket
colours are the only colourful things on screen. Each place shows one main thing and the one obvious next step.
Explanations, keyboard hints and rare actions sit one tap away (a small `?`, a `...` menu, an "Advanced" section), not
on screen by default. On a phone, one thing fills the screen at a time and nothing floats over the picture.

### The "Floating cards" look (owner's pick, 2026-12-16, tested from 0.90 beta 35)

Settings > Appearance > Look. It lives in `src/ui/look-float.css`, everything behind `html[data-look='float']`; the classic look
must stay unchanged while both exist. In this look the rules of section 1 read: the graph is a dark dotted canvas, panels are
rounded cards on it, and the one accent is white (`--accent` / `--on`: things that are on, Play, the selected node; owner, 2026-12-16). Export is a
quiet grey pill with a thin outline, and takes the accent only while an Output node is selected. No turquoise, violet or orange. It is flat (owner, 2026-12-16): solid colours, no gradients, no grain, no glows. Panel titles use the UI font, sentence case. It must stay cheap
on the GPU: no `backdrop-filter`, no blur, static shadows, and the only motion is on the wires (`src/ui/graph/wireFlow.ts`:
capped, stepped, and stopped when idle, hidden, off screen, switched off, or under reduced motion).

## 1. Look

- Use only the tokens in `src/ui/tokens.css`. No new colours, sizes or fonts in component CSS. If a token is missing,
  add it to tokens.css in its own commit.
- Chromatic colour is for meaning only: `--accent` = the main action or the selected choice; `--select`/`--yellow` =
  selection and "this is on / live"; `--danger` = deletes and errors; socket colours = wires and sockets. Never use a
  colour for decoration.
- One primary (accent-filled) button per area. Everything else is a plain button.
- The pixel font (`--font-pixel`) is for panel titles only. Buttons, values and labels use `--font-ui`.
- Text is sentence case except panel titles. No internal ids on screen (node type ids like `object-3d`, param keys,
  file-format jargon); keep those for tooltips of advanced users or dev builds. Names (node titles, setting and option labels, menus)
  use the terms professionals use (owner, 2026-12-15); the plain words go in `keywords` / `aka` so search finds them, and descriptions, hints
  and guides explain in plain words.

## 2. Quiet by default

- A panel shows at most one hint line by default. Longer help goes behind the node's `?` / "What's this?" (handbook)
  or a small `i`.
- Keyboard hints ("Shift+A add", "Expand (H)") show on desktop only, in tooltips or a hint strip. Never on touch.
- Buttons that can't do anything right now are hidden, unless seeing them teaches the next step; then they say why in
  their tooltip / one line ("Reset position: nothing moved yet").
- Rare and node-specific actions go into a submenu or the "Do more" page, never the first screen of a menu.

## 3. Touch and phone

- Every tap target on a phone is at least 40x40 CSS px (44 preferred), at any graph zoom. If the drawn element must be
  smaller, give it a bigger invisible hit area. `scripts/screenshots/responsive.mjs` prints targets under 40 px: a new
  feature adds zero of them on phone.
  Setting rows on a node are smaller when the graph is zoomed out: the Inspector is the full-size place to change them.
- Nothing depends on hover, right-click, a keyboard or a double-click on a phone. Each has a visible tap equivalent;
  long-press is a shortcut, never the only way.
- One thing at a time: editors (timeline, keyframes, modeler / 3D workspace, curve, piano roll, Data view, layers)
  open full screen on a phone with a title, the picture as a small preview if needed, and a clear "Done" at the top.
  No half-height strips squeezed between other panels.
- Nothing floats over the picture on a phone. Tool rows (Move / Turn / Size, Orbit view, viewer toolbars) dock in a
  bar under the picture. The docked strip grows by that row's height. The picture never shrinks below about a third of the screen height while it is the thing
  being edited.
- Messages on a phone show one at a time at the top, never over the picture or the bottom bars. They are short and close with a
  tap on the text, the support prompt is one such row that waits for dialogs and full-screen editors, and the wiring bar goes over
  the graph toolbar, not over the nodes.
- The one exception is the Graph tab, where the nodes lie over the picture on purpose (the owner's choice); the eye button hides them.
- Sheets fit the screen: a bottom sheet holds the common actions without scrolling (about 7 rows); the rest go into
  "More...".
- The phone never changes the user's project behind their back (for example collapsing every node on first open).

## 4. Nodes and the graph

- Node face: title, the sockets in use, the few main settings, and a summary line. Hidden inputs open on request or
  while a wire is dragged near (0.9 plan). Advanced settings stay behind "Advanced settings".
- Collapsed nodes must be obvious to reopen: the whole title bar reopens on tap, and the expand arrow is a real target
  (rule 3).
- The selection toolbar never covers other nodes on a phone; it docks at the bottom of the graph.
- Wire colour = family, mark inside the dot = exact kind (`src/engine/families.ts`, tokens `--fam-*`). A new wire kind picks
  an existing family and a free mark in that table; it never gets its own colour. A new family needs the owner's OK.
  A node's colour strip is the family of its first output (`nodeFamily`); Terrain stays black, the single exception.
  Conversions show as a small chip on the wire (0.9 wiring rulebook).
- While a wire is dragged (or pending on a phone) every socket on the other side is in one of three states: fits (same kind, lit), fits with a
  change (the rulebook converts it: lit, with a small chip naming the change on the socket under the pointer) or does not fit (dimmed; dropping
  or tapping on it says why in one plain line, with an "Add <node> between" button when `bridgeFor` knows a node). Never a silent refusal.
- Rule from CLAUDE.md, repeated because UI tends to break it: no hidden connections. A UI shortcut creates real,
  visible wires in one undo step.

## 5. Direct manipulation (gizmos)

- One handle language for 2D and 3D: the same Move / Rotate / Scale / Pivot row in the same place (top of the picture on
  desktop, the docked bar under the picture on phone), and the same slim handles: thin 1.5 px lines over a soft dark
  stroke (`--giz-shadow`) so they read on any picture, X red / Y green / Z blue from the `--giz-x/y/z` tokens, white
  (`--giz`) for everything neutral, grey dashed (`--giz-off`) when a wire drives the setting. No yellow on the picture.
  The visuals stay small (8 px corner squares, 9 px arrowheads, a 6 px centre ring); the hit zones stay big and
  invisible: 44 px on touch, at least 14 px with a mouse. Hovering thickens the line; while one handle is dragged the
  others fade to a quarter. Shared pieces live in `GizmoShapes.tsx` and the `.rs-giz__*` classes in `viewer.css`.
- Side handles (6 px squares, mid-edge) and the crop frame are the same handle language: 1 px white frame over the `--giz-shadow` stroke, small white squares, flat 45 % dim (`--crop-dim`) outside the frame, thirds lines only while dragging. A side square is hidden on an edge shorter than 48 px (72 px on touch); the corners win.
- Axis toggles are buttons with a label ("X", "Y", "Z" at button size); the letters take the axis colours of the handles.
- Instructions for a handle show once in the tool row's `?`, not as text over the picture.

## 6. Menus

- Menus and popovers stay inside the window: flip or clamp; never open off-screen or under another panel's edge.
- Order: what the user most likely wants (View, Rename, Duplicate, Delete), then node-specific one-step setups under a
  single "Set up in one step..." row, then the rest.
- Same actions, same words, on desktop right-click and phone long-press (`menuRegistry`).

## 7. Panels and editors

- New panels use the shared panel frame (`src/ui/panels/PanelFrame.tsx`) so they dock, pop out and close like the
  others. A new editor also gets the phone full-screen shell (rule 3) rather than its own layout.
- Desktop must still work at 1280x720 with Media, Inspector and Outputs open: nothing clipped at the right of the
  transport bar or the top bar.

## 8. Checklist before a UI change is reported

1. Screenshots at desktop 1440x900, desktop 1280x720 and phone 390x844 (touch), of the first-use state and the main
   state, judged as a newcomer.
2. `responsive.mjs` measurements: no new horizontal overflow, no new phone tap targets under 40 px, no text under 12 px.
3. No new colours, fonts or sizes outside tokens.css; no type ids on screen; names are pro terms with the plain explanation in the hint.
4. Every action reachable by tap on a phone.
