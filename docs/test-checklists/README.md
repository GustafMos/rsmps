# Testing a beta

Every beta comes with one test project. The node graph holds one try at a time, ready to try, with short steps.

## How to test a beta

1. Open the beta: the desktop app with Get beta updates on, or any browser or phone at https://gustafmos.github.io/rsmps/beta/ (it keeps its own projects, separate from the normal web app).
2. On the start screen open **Test this beta**.
3. Follow each try in order. The graph shows only the try you are on, in a frame, with an Output at the end that the viewer shows. Press **Next** (or pick another try in the list, or press **Show me**) and the graph changes to that try. Changes you make inside a try are not kept when you move on.
4. Mark it **Works**, **Broken** or **Idea**, or just write a note (notes are sent too, even without a mark). Some tries say they are for the desktop app, Chrome or a phone: skip the ones that do not fit your device.
5. Press **Send results**. Your results are copied and a GitHub page opens with them filled in. If its box is empty or shows old text, clear it and paste. Under the button you also get **Copy results**, **Open GitHub** and, on devices that have it, **Share**. Tick **Also save the full results file** to get `rsmps-<version>-test-results.json` (with each Broken try's test project) in your Downloads, and drag it into the page's box. Nothing is sent until you press Submit there.

For a full release the same drawer is called **What's new in 0.8** and lists everything that is new, with the same steps.

## For whoever makes a release

Every version in `package.json`, beta or full, needs `src/io/whats-new/tries/<version>.ts` (for example `tries/0.80.0-beta.9.ts`), written from that version's section of `CHANGELOG.md`. It exports a `TRIES` list of `Try` items (see `src/io/whats-new/types.ts`) and is added to `ALL_TRIES` in `src/io/whats-new/index.ts`. CI (`scripts/check-whats-new.mjs`) fails when the file is missing. A full release may have only a few tries of its own; if it has none, the file may be an empty list with the comment `// no changes since the last beta`.

Rules for each try:

- Opening the project runs nothing: the graph holds only the try being looked at (`buildTryProject` builds each try alone and adds one Output wired from its picture, with `enabled: false`, unless the try has its own Output), so a big project does not freeze when opened. Live sources (Microphone, Camera In, Screen Capture, Phone Camera, Stream In, ...) get `off: true` (they start bypassed; the first step says to switch them on with Bypass on the node header or B), and Audio / Image Outputs get `params: { enabled: false }` (not part of Export everything). Never put work in a try that runs on its own. `whats-new.test.ts` checks it with the app's own `enabledOutputs`, `micNodesOf` and the sound plan.
- Plain words, no jargon. Name buttons and settings exactly as the app shows them.
- Ready to try the moment the project opens: wire whatever is needed, use generator nodes (Noise, Gradient, Shape, Pattern) instead of user media, and where a clip is needed use a Media In and say so in the steps.
- 1 to 5 steps, one action each, and a short "You should see".
- Stable ids that are never reused: `b<beta number>-<what>` (for example `b9-feedback-live-trail`) or `r-<what>` for a full release. Results are remembered by id.
- Skip pure internal fixes nobody can see. Group small related changes into one try.
- A title of at most 40 characters, no trademarked product names.

`npx vitest run src/io/whats-new` checks the ids, the node and socket names, and that each try built alone holds only its own nodes plus one Output.
