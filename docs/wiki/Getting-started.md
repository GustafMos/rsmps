## 1. Open it

Use the [web app](https://gustafmos.github.io/rsmps/) in a current Chrome or Edge; there is nothing to install. RSMPS needs WebGPU, so a browser or computer without it cannot run the app.

The [desktop app](https://ripscorpy.itch.io/rsmps) is the same app and works offline. It adds what a web page cannot do, such as streaming to Twitch and more video formats.

## 2. Make your first picture

1. On the start screen, open a **template**. Or start empty and add a **[Media In](node:media-in)** node, then drop a picture or video on it.
2. Press **Shift+Space** to add a node. Try **[Pixelate](node:pixelate)** or **[CRT Display](node:crt-display)**.
3. Drag a wire from the output of one node to the input of the next.
4. Click a node and change its settings. The viewer shows the result right away.
5. End with an **[Output](node:image-out)** node and press **Export**.

On a phone, use the add button instead of the keyboard, and tap an output, then a node, to connect them.

## 3. Useful keys

| Key | |
| --- | --- |
| Shift+Space | Add a node |
| B | Switch the selected nodes off and on |
| L | Tidy the graph |
| F | Fit the graph in view |
| Ctrl+G | Bundle the selected nodes into one |
| ? | All shortcuts |

Next: [How the graph works](wiki:How-the-graph-works).
