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

## Opening project files from others

- Project files are data only. They cannot run scripts.
- Nodes that load from the internet (Stream In, Browser Source, Crowd Cameras) open switched off, and you are asked first.
- Share links remove their web addresses.
- A Custom Shader can still keep your graphics card very busy. Only open files from people you trust.
- If a file makes the app hang, start in **Safe mode**: hold Shift while starting, or add `?safe` to the web address.
