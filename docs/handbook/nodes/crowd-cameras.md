# Crowd Cameras

_Input_

Shows a big QR code for the audience, then puts the phones you let in on screen: one, a grid, or switching by itself.

## How to use

1. In the desktop app there is nothing to set up: phones on the same Wi-Fi as this computer just work (they show a "not secure" warning once: tap Advanced, then Continue). For phones on other networks, or in the web version, select this node and follow the two setup steps once (press Deploy to Cloudflare, wait about a minute, paste the address it shows, press Connect). It is free; the Deploy page asks you for nothing. Phones on mobile data need a free TURN key, with steps in this node's panel.
2. Wire Image to the screen (or an Output node). It shows the big QR code right away: people scan it with their phone camera and press Start.
3. Select this node: every phone that joins appears in a list with a small live preview. Press Let in for the ones you want. Nothing reaches the screen before you do.
4. Press Show now on a phone to put it on screen, or set Show to Grid of phones or Switch automatically. Press Remove to send someone away.

## In more detail

Let the audience send you their phone cameras. People scan a QR code (shown by this node on the big screen), their phone camera comes into the app live, and you choose which phone, or a grid, goes on screen. Nothing is shown before you let a phone in. In the desktop app it works right away on your Wi-Fi (this computer is the relay); a free Cloudflare relay of your own is only needed for phones on other networks, and for the web version (one-time setup in the inspector).

## Settings

- **Show**: What is on screen: the code people scan, one phone, all let-in phones in a grid, or one phone at a time. Choices: QR code to join; One phone; Grid of phones; Switch automatically. Starts as QR code to join.
- **Switch every**: Seconds each phone stays on screen. Starts at 5 seconds. Goes from 1 to 600.
- **Fit**: Fill: the picture covers its space (the edges may be cut). Fit: the whole picture is shown, with bars. Choices: Fill; Fit. Starts as Fill.
- **More options**: Shows who may join without asking, how many phones the grid shows, and the relay address. A switch, off to start with.
- **New phones**: Ask me first: a phone waits (you see a small preview, the screen does not) until you let it in. Let everyone in: every new phone may be shown at once. Choices: Ask me first; Let everyone in. Starts as Ask me first.
- **Most phones shown**: The grid shows at most this many phones. A laptop copes with about 12 to 16. Starts at 9. Goes from 1 to 30, whole numbers only.
- **Relay address**: Your relay (set up once, free). Filled in for you when you connect it. Looks like https://rsmps-crowd.yourname.workers.dev. Text.
- **Room**: Text.
- **Picked phone**: Text.
- **Live tick**: Text.

## Wires in

Nothing goes in: this node makes its result by itself.

## Wires out

- [Image](../wires/image.md): A picture (one frame of a picture or video).

## Known limitations

Live preview only: an export has no live picture. Record it first, then use the clip in a Media In.

Needs a small free relay that you put online once on your own Cloudflare account.

## Connect next

- [Phone Link](phone-link.md)
- [Stream In](url-in.md)
