1. Wire your picture into an **[Output](node:image-out)** node.
2. Pick what to save: picture, video, GIF, image sequence or sprite sheet.
3. Press **Export**.

For sound, wire it into **[Audio Output](node:audio-out)**.

## Which format?

| For | Use |
| --- | --- |
| The web and social media | H.264 |
| VJ software | HAP, or DXV-compatible with the FFmpeg add-on |
| Editing | ProRes-compatible with the FFmpeg add-on |
| Pixel art loops | GIF or animated PNG |
| Game engines | Sprite sheet or PNG sequence |

All of them, with sizes and what writes each one: [Output formats](wiki:Output-formats).

## More ways

- **Many files, one look:** put them all in one Media In. The graph runs once per file.
- **Several projects in a row:** use the [render queue](wiki:Recipes#render-several-projects-overnight-queue).
- **Send someone your look:** [share a link or a small file](wiki:Recipes#share-a-look). Your media is not included.
- **Without opening the app:** the [command line](wiki:Command-line).
