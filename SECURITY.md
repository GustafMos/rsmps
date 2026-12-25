# Security Policy

## Supported versions

We fix security problems in the **latest release** and the **latest beta**. Older versions do not get fixes, so please update first.

## How to report a problem (privately)

Please **never** report a security problem in a public issue, pull request or chat.

1. Open the Security tab of the repository and press **Report a vulnerability**, or go straight to: https://github.com/GustafMos/rsmps/security/advisories/new
2. Say what you found, how to see it happen, and which version and device you used.
3. Do not share the details anywhere else until it is fixed.

## What is in scope

Anything that lets a file, link or add-on reach the network, run code, read your local files, or crash the app. This covers:

- The desktop app (Electron) and the web app
- Project files and share links
- The CI and release workflows
- The MCP server
- Add-ons

## What to expect

This is a one-person project, so help is best effort. We aim to acknowledge your report within about 7 days. We will tell you when it is fixed and, if you like, credit you.

## Plugins and licence keys

- A plugin (a `.js` file or a `.rsmps-plugin` pack) is code that runs in the app page with the same access as the app. Only install plugins from people you trust. The app cannot sandbox them.
- A paid pack asks for a Gumroad licence key. The key is sent only to `api.gumroad.com` (to check it) and is kept in this browser or app, never in project files, share links or logs. It is a gate, not copy protection: JavaScript cannot be truly locked, and the gate is not a sandbox.
- A project file may list the plugins it uses (name, version and a shop address). The address must be https, is only shown, and is opened only when you tap Get it. Opening a project never installs or runs a plugin.
- Packs are limited in size and file count, and a path with `..` or an absolute path is refused.

## AI assistant connection (desktop app)

Off until you switch it on. It listens on this computer only (127.0.0.1) and has **no sign-in**: any program running on this
computer can use it while it is on. Requests from web pages are refused.

- **What it can write:** project, scene, picture and video files (`.rsmps.json`, `.rsmps.zip`, `.scene.json`, `.png`,
  `.mp4`, `.webm`, `.glb`) and exported websites, only inside the one folder you choose in Settings. Only you can set that
  folder, with the system's folder dialog. A website goes into a new folder.
- **What it can read:** `.json` and `.rsmps.zip` files and pictures, videos, sound and other media in that folder.
- **What it refuses:** paths outside the folder, links that lead out of it, hidden and device names (also reached through a link
  or a short Windows name), saving with less than 1 GB free, saving after you switch it off, and replacing a file it did
  not save itself. A media file over 512 MB, or over 2 GB in one project. A whole drive, your home folder, the app's own
  folders and (on Windows) system folders cannot be chosen.
- **Drawing:** what an assistant builds is drawn in hidden windows with no permissions, no downloads and no network. A
  website it exported is looked at in another such window, which can load only that website's own files.

## Opening project files from others

- Project files are data only. They cannot run scripts.
- Nodes that load from the internet (Stream In, Browser Source, Crowd Cameras) open switched off, and you are asked first.
- Share links remove their web addresses.
- A Custom Shader can still keep your graphics card very busy. Only open files from people you trust.
- If a file makes the app hang, start in **Safe mode**: hold Shift while starting, or add `?safe` to the web address.
